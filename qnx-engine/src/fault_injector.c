#define _POSIX_C_SOURCE 200809L
#include "fault_injector.h"
#include <errno.h>
#include <stdio.h>
#include <string.h>
#include <time.h>

static int validate_params(const tv_fault_params_t *p, char *err, size_t err_len) {
    if (!p) {
        if (err && err_len > 0) snprintf(err, err_len, "Null fault parameters");
        return -1;
    }
    if (p->deadline_us < 50 || p->deadline_us > 100000) {
        if (err && err_len > 0) snprintf(err, err_len, "Deadline must be between 50 and 100000 us");
        return -1;
    }
    if (p->resource_hold_us > 50000 || p->workload_duration_us > 100000 ||
        p->ipc_delay_us > 100000 || p->extra_delay_us > 100000) {
        if (err && err_len > 0) snprintf(err, err_len, "Fault delay/workload exceeds maximum safety bound");
        return -1;
    }
    if (p->competing_tasks > 16) {
        if (err && err_len > 0) snprintf(err, err_len, "Competing task count exceeds limit (max 16)");
        return -1;
    }
    return 0;
}

typedef struct {
    tv_fault_injector_t *fi;
    tv_task_manager_t *tm;
    pthread_mutex_t *mtx;
    uint32_t hold_us;
    uint32_t delay_us;
    uint8_t prio;

    pthread_mutex_t sync_lock;
    pthread_cond_t sync_cond;
    bool low_acquired;
    bool low_finished;
} pi_worker_arg_t;

static void *pi_low_thread(void *arg) {
    pi_worker_arg_t *w = (pi_worker_arg_t *)arg;
    tv_recorder_record(w->tm->recorder, TV_EVT_TASK_START, "T-LOG", "J-PI-LOW",
                       w->prio, NULL, NULL, "FAULT-PI",
                       0, false, 0, 0, false, "Low-priority task started");
    pthread_mutex_lock(w->mtx);
    tv_recorder_record(w->tm->recorder, TV_EVT_MUTEX_ACQUIRED, "T-LOG", "J-PI-LOW",
                       w->prio, "MTX-CALIB", NULL, "FAULT-PI",
                       0, false, 0, 0, false, "Low-priority task acquired MTX-CALIB");

    pthread_mutex_lock(&w->sync_lock);
    w->low_acquired = true;
    pthread_cond_broadcast(&w->sync_cond);
    pthread_mutex_unlock(&w->sync_lock);

    if (!atomic_load(&w->fi->cancel_requested)) {
        tv_busy_work_us(&w->tm->recorder->clock_info, w->hold_us);
    }

    pthread_mutex_unlock(w->mtx);
    tv_recorder_record(w->tm->recorder, TV_EVT_MUTEX_RELEASED, "T-LOG", "J-PI-LOW",
                       w->prio, "MTX-CALIB", NULL, "FAULT-PI",
                       0, false, 0, 0, false, "Low-priority task released MTX-CALIB");
    tv_recorder_record(w->tm->recorder, TV_EVT_TASK_COMPLETE, "T-LOG", "J-PI-LOW",
                       w->prio, NULL, NULL, "FAULT-PI",
                       w->hold_us, true, 0, 0, false, "Low-priority task finished");

    pthread_mutex_lock(&w->sync_lock);
    w->low_finished = true;
    pthread_cond_broadcast(&w->sync_cond);
    pthread_mutex_unlock(&w->sync_lock);
    return NULL;
}

static void *pi_med_thread(void *arg) {
    pi_worker_arg_t *w = (pi_worker_arg_t *)arg;
    tv_recorder_record(w->tm->recorder, TV_EVT_TASK_START, "T-IPC", "J-PI-MED",
                       w->prio, NULL, NULL, "FAULT-PI",
                       0, false, 0, 0, false, "Medium-priority competing burst started");
    if (!atomic_load(&w->fi->cancel_requested)) {
        tv_busy_work_us(&w->tm->recorder->clock_info, w->delay_us);
    }
    tv_recorder_record(w->tm->recorder, TV_EVT_TASK_COMPLETE, "T-IPC", "J-PI-MED",
                       w->prio, NULL, NULL, "FAULT-PI",
                       w->delay_us, true, 0, 0, false, "Medium-priority competing burst finished");
    return NULL;
}

static void *pi_high_thread(void *arg) {
    pi_worker_arg_t *w = (pi_worker_arg_t *)arg;
    uint64_t rel_us = tv_elapsed_us(&w->tm->recorder->clock_info, NULL, NULL);
    tv_dm_register_release(w->tm->deadline_monitor, "T-CTRL", "J-PI-HIGH",
                           rel_us, w->hold_us, w->prio);
    tv_recorder_record(w->tm->recorder, TV_EVT_TASK_START, "T-CTRL", "J-PI-HIGH",
                       w->prio, NULL, NULL, "FAULT-PI",
                       0, false, w->hold_us, rel_us + w->hold_us, true,
                       "High-priority Control Loop dispatched");
    tv_recorder_record(w->tm->recorder, TV_EVT_TASK_BLOCKED, "T-CTRL", "J-PI-HIGH",
                       w->prio, "MTX-CALIB", NULL, "FAULT-PI",
                       0, false, w->hold_us, rel_us + w->hold_us, true,
                       "Waiting on MTX-CALIB");
    pthread_mutex_lock(w->mtx);
    tv_recorder_record(w->tm->recorder, TV_EVT_MUTEX_ACQUIRED, "T-CTRL", "J-PI-HIGH",
                       w->prio, "MTX-CALIB", NULL, "FAULT-PI",
                       0, false, 0, 0, false, "High-priority task acquired MTX-CALIB");
    if (!atomic_load(&w->fi->cancel_requested)) {
        tv_busy_work_us(&w->tm->recorder->clock_info, 140);
    }
    pthread_mutex_unlock(w->mtx);

    uint64_t done_us = tv_elapsed_us(&w->tm->recorder->clock_info, NULL, NULL);
    uint64_t dur = done_us >= rel_us ? (done_us - rel_us) : 0;
    tv_recorder_record(w->tm->recorder, TV_EVT_TASK_COMPLETE, "T-CTRL", "J-PI-HIGH",
                       w->prio, NULL, NULL, "FAULT-PI",
                       dur, true, w->hold_us, rel_us + w->hold_us, true,
                       "High-priority job completed");
    tv_dm_report_complete(w->tm->deadline_monitor, w->tm->recorder, "T-CTRL", "J-PI-HIGH",
                          done_us, "priority_inversion", w->tm->on_incident, w->tm->incident_ctx);
    return NULL;
}

static int spawn_fi_thread(pthread_t *out, int priority, void *(*fn)(void *), void *arg) {
    pthread_attr_t attr;
    bool rt_ok = false;
    char note[96];
    bool attr_ok = (tv_tm_configure_thread_attr(&attr, priority, &rt_ok, note, sizeof(note)) == 0);
    int rc = attr_ok ? pthread_create(out, &attr, fn, arg) : EINVAL;
    if (attr_ok) pthread_attr_destroy(&attr);
    if (rc != 0) {
        rc = pthread_create(out, NULL, fn, arg);
    }
    return rc;
}

static void *fault_runner_thread(void *arg) {
    tv_fault_injector_t *fi = (tv_fault_injector_t *)arg;
    pthread_mutex_lock(&fi->lock);
    tv_fault_params_t p = fi->active_params;
    pthread_mutex_unlock(&fi->lock);

    tv_recorder_record(fi->tm->recorder, TV_EVT_FAULT_INJECTED, "T-CTRL", NULL,
                       50, NULL, NULL, "FAULT-SCENARIO",
                       0, false, 0, 0, false, "Controlled native fault scenario started");

    if (p.active_scenario == TV_FAULT_PRIORITY_INVERSION) {
        pthread_mutex_t test_mtx;
        pthread_mutexattr_t mattr;
        bool mattr_ok = (pthread_mutexattr_init(&mattr) == 0);
#ifdef PTHREAD_PRIO_INHERIT
        if (mattr_ok) {
            pthread_mutexattr_setprotocol(&mattr,
                p.use_prio_inherit ? PTHREAD_PRIO_INHERIT : PTHREAD_PRIO_NONE);
        }
#endif
        if (pthread_mutex_init(&test_mtx, mattr_ok ? &mattr : NULL) == 0) {
            if (mattr_ok) pthread_mutexattr_destroy(&mattr);

            pi_worker_arg_t shared_arg = {
                .fi = fi,
                .tm = fi->tm,
                .mtx = &test_mtx,
                .hold_us = p.resource_hold_us,
                .delay_us = p.resource_hold_us,
                .prio = (uint8_t)p.low_priority,
                .low_acquired = false,
                .low_finished = false
            };
            pi_worker_arg_t med_arg = shared_arg;
            med_arg.prio = (uint8_t)p.medium_priority;
            pi_worker_arg_t high_arg = shared_arg;
            high_arg.hold_us = p.deadline_us;
            high_arg.prio = (uint8_t)p.high_priority;

            bool sync_ok = (pthread_mutex_init(&shared_arg.sync_lock, NULL) == 0) &&
                           (pthread_cond_init(&shared_arg.sync_cond, NULL) == 0);

            pthread_t t_low, t_med, t_high;
            bool low_started = (spawn_fi_thread(&t_low, (int)p.low_priority, pi_low_thread, &shared_arg) == 0);
            bool high_started = false;
            bool med_started = false;

            if (low_started && sync_ok) {
                /* Bounded wait for low_acquired instead of an infinite busy-wait loop */
                struct timespec ts;
                clock_gettime(CLOCK_REALTIME, &ts);
                ts.tv_sec += 1;

                pthread_mutex_lock(&shared_arg.sync_lock);
                while (!shared_arg.low_acquired && !shared_arg.low_finished &&
                       !atomic_load(&fi->cancel_requested)) {
                    if (pthread_cond_timedwait(&shared_arg.sync_cond, &shared_arg.sync_lock, &ts) == ETIMEDOUT) {
                        break;
                    }
                }
                bool can_contend = shared_arg.low_acquired && !atomic_load(&fi->cancel_requested);
                pthread_mutex_unlock(&shared_arg.sync_lock);

                if (can_contend) {
                    high_started = (spawn_fi_thread(&t_high, (int)p.high_priority, pi_high_thread, &high_arg) == 0);
                    med_started = (spawn_fi_thread(&t_med, (int)p.medium_priority, pi_med_thread, &med_arg) == 0);
                }
            }

            if (low_started) pthread_join(t_low, NULL);
            if (med_started) pthread_join(t_med, NULL);
            if (high_started) pthread_join(t_high, NULL);

            if (sync_ok) {
                pthread_cond_destroy(&shared_arg.sync_cond);
                pthread_mutex_destroy(&shared_arg.sync_lock);
            }
            pthread_mutex_destroy(&test_mtx);
        } else if (mattr_ok) {
            pthread_mutexattr_destroy(&mattr);
        }
    } else if (p.active_scenario == TV_FAULT_CPU_CONTENTION) {
        uint32_t tasks = p.competing_tasks > 0 ? p.competing_tasks : 4;
        uint32_t per_task = p.workload_duration_us / tasks;
        for (uint32_t i = 0; i < tasks && !atomic_load(&fi->cancel_requested); i++) {
            tv_recorder_record(fi->tm->recorder, TV_EVT_TASK_START, "T-IPC", "J-CPU-BURST",
                               40, NULL, NULL, "FAULT-CPU",
                               0, false, 0, 0, false, "Competing CPU contention burst");
            tv_busy_work_us(&fi->tm->recorder->clock_info, per_task);
            tv_recorder_record(fi->tm->recorder, TV_EVT_TASK_COMPLETE, "T-IPC", "J-CPU-BURST",
                               40, NULL, NULL, "FAULT-CPU",
                               per_task, true, 0, 0, false, "Competing CPU burst complete");
        }
        atomic_store(&fi->tm->control_extra_delay_us, p.workload_duration_us);
        struct timespec hold = { .tv_sec = 0, .tv_nsec = 50000000L };
        if (!atomic_load(&fi->cancel_requested)) nanosleep(&hold, NULL);
        atomic_store(&fi->tm->control_extra_delay_us, 0);
    } else if (p.active_scenario == TV_FAULT_IPC_TIMEOUT) {
        atomic_store(&fi->tm->ipc_reply_delay_us, p.ipc_delay_us);
        struct timespec hold = { .tv_sec = 0, .tv_nsec = 60000000L };
        if (!atomic_load(&fi->cancel_requested)) nanosleep(&hold, NULL);
        atomic_store(&fi->tm->ipc_reply_delay_us, 0);
    } else if (p.active_scenario == TV_FAULT_EXECUTION_DELAY) {
        atomic_store(&fi->tm->control_extra_delay_us, p.extra_delay_us);
        struct timespec hold = { .tv_sec = 0, .tv_nsec = 50000000L };
        if (!atomic_load(&fi->cancel_requested)) nanosleep(&hold, NULL);
        atomic_store(&fi->tm->control_extra_delay_us, 0);
    }

    pthread_mutex_lock(&fi->lock);
    fi->current_scenario = TV_FAULT_NONE;
    atomic_store(&fi->active, false);
    pthread_mutex_unlock(&fi->lock);
    return NULL;
}

int tv_fi_init(tv_fault_injector_t *fi, tv_task_manager_t *tm) {
    if (!fi || !tm) return -1;
    memset(fi, 0, sizeof(*fi));
    fi->tm = tm;
    atomic_init(&fi->active, false);
    atomic_init(&fi->cancel_requested, false);
    fi->current_scenario = TV_FAULT_NONE;
    fi->runner_needs_join = false;
    if (pthread_mutex_init(&fi->lock, NULL) != 0) {
        return -1;
    }
    fi->lock_initialized = true;
    return 0;
}

void tv_fi_destroy(tv_fault_injector_t *fi) {
    if (!fi) return;
    atomic_store(&fi->cancel_requested, true);

    if (fi->lock_initialized) {
        pthread_mutex_lock(&fi->lock);
        bool join_needed = fi->runner_needs_join;
        pthread_t runner = fi->runner_thread;
        fi->runner_needs_join = false;
        pthread_mutex_unlock(&fi->lock);

        if (join_needed) {
            pthread_join(runner, NULL);
        }
    }

    tv_fi_reset(fi);

    if (fi->lock_initialized) {
        pthread_mutex_destroy(&fi->lock);
        fi->lock_initialized = false;
    }
}

int tv_fi_trigger(tv_fault_injector_t *fi, const tv_fault_params_t *params,
                  char *err_buf, size_t err_len) {
    if (!fi || !fi->lock_initialized || !params) return -1;
    if (validate_params(params, err_buf, err_len) != 0) return -1;

    pthread_mutex_lock(&fi->lock);
    if (atomic_load(&fi->active)) {
        pthread_mutex_unlock(&fi->lock);
        if (err_buf && err_len > 0) snprintf(err_buf, err_len, "Another fault scenario is already active");
        return -1;
    }

    bool prev_join = fi->runner_needs_join;
    pthread_t prev_thread = fi->runner_thread;
    fi->runner_needs_join = false;
    pthread_mutex_unlock(&fi->lock);

    if (prev_join) {
        pthread_join(prev_thread, NULL);
    }

    pthread_mutex_lock(&fi->lock);
    if (atomic_load(&fi->active)) {
        pthread_mutex_unlock(&fi->lock);
        if (err_buf && err_len > 0) snprintf(err_buf, err_len, "Another fault scenario is already active");
        return -1;
    }
    atomic_store(&fi->active, true);
    atomic_store(&fi->cancel_requested, false);
    fi->current_scenario = params->active_scenario;
    fi->active_params = *params;

    if (pthread_create(&fi->runner_thread, NULL, fault_runner_thread, fi) != 0) {
        atomic_store(&fi->active, false);
        fi->current_scenario = TV_FAULT_NONE;
        pthread_mutex_unlock(&fi->lock);
        if (err_buf && err_len > 0) snprintf(err_buf, err_len, "Failed to spawn fault runner thread");
        return -1;
    }
    fi->runner_needs_join = true;
    pthread_mutex_unlock(&fi->lock);
    return 0;
}

void tv_fi_reset(tv_fault_injector_t *fi) {
    if (!fi || !fi->lock_initialized) return;
    pthread_mutex_lock(&fi->lock);
    atomic_store(&fi->cancel_requested, true);
    if (fi->tm) {
        atomic_store(&fi->tm->control_extra_delay_us, 0);
        atomic_store(&fi->tm->ipc_reply_delay_us, 0);
    }
    atomic_store(&fi->active, false);
    fi->current_scenario = TV_FAULT_NONE;
    pthread_mutex_unlock(&fi->lock);
}
