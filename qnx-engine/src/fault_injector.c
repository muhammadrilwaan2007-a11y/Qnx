#define _POSIX_C_SOURCE 200809L
#include "fault_injector.h"
#include <stdio.h>
#include <string.h>
#include <time.h>

typedef struct {
    tv_fault_injector_t *fi;
    tv_fault_params_t params;
} tv_pi_ctx_t;

static int validate_params(const tv_fault_params_t *p, char *err, size_t err_len) {
    if (!p) {
        snprintf(err, err_len, "Null fault parameters");
        return -1;
    }
    if (p->deadline_us < 50 || p->deadline_us > 100000) {
        snprintf(err, err_len, "Deadline must be between 50 and 100000 us");
        return -1;
    }
    if (p->resource_hold_us > 50000 || p->workload_duration_us > 100000 ||
        p->ipc_delay_us > 100000 || p->extra_delay_us > 100000) {
        snprintf(err, err_len, "Fault delay/workload exceeds maximum safety bound");
        return -1;
    }
    if (p->competing_tasks > 16) {
        snprintf(err, err_len, "Competing task count exceeds limit (max 16)");
        return -1;
    }
    return 0;
}

typedef struct {
    tv_task_manager_t *tm;
    pthread_mutex_t *mtx;
    uint32_t hold_us;
    uint32_t delay_us;
    uint8_t prio;
    volatile bool low_acquired;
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
    w->low_acquired = true;
    tv_busy_work_us(&w->tm->recorder->clock_info, w->hold_us);
    pthread_mutex_unlock(w->mtx);
    tv_recorder_record(w->tm->recorder, TV_EVT_MUTEX_RELEASED, "T-LOG", "J-PI-LOW",
                       w->prio, "MTX-CALIB", NULL, "FAULT-PI",
                       0, false, 0, 0, false, "Low-priority task released MTX-CALIB");
    tv_recorder_record(w->tm->recorder, TV_EVT_TASK_COMPLETE, "T-LOG", "J-PI-LOW",
                       w->prio, NULL, NULL, "FAULT-PI",
                       w->hold_us, true, 0, 0, false, "Low-priority task finished");
    return NULL;
}

static void *pi_med_thread(void *arg) {
    pi_worker_arg_t *w = (pi_worker_arg_t *)arg;
    tv_recorder_record(w->tm->recorder, TV_EVT_TASK_START, "T-IPC", "J-PI-MED",
                       w->prio, NULL, NULL, "FAULT-PI",
                       0, false, 0, 0, false, "Medium-priority competing burst started");
    tv_busy_work_us(&w->tm->recorder->clock_info, w->delay_us);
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
    tv_busy_work_us(&w->tm->recorder->clock_info, 140);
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

static void *fault_runner_thread(void *arg) {
    tv_pi_ctx_t *ctx = (tv_pi_ctx_t *)arg;
    tv_fault_injector_t *fi = ctx->fi;
    tv_fault_params_t p = ctx->params;

    tv_recorder_record(fi->tm->recorder, TV_EVT_FAULT_INJECTED, "T-CTRL", NULL,
                       50, NULL, NULL, "FAULT-SCENARIO",
                       0, false, 0, 0, false, "Controlled native fault scenario started");

    if (p.active_scenario == TV_FAULT_PRIORITY_INVERSION) {
        pthread_mutex_t test_mtx;
        pthread_mutexattr_t mattr;
        pthread_mutexattr_init(&mattr);
#ifdef PTHREAD_PRIO_INHERIT
        pthread_mutexattr_setprotocol(&mattr,
            p.use_prio_inherit ? PTHREAD_PRIO_INHERIT : PTHREAD_PRIO_NONE);
#endif
        pthread_mutex_init(&test_mtx, &mattr);
        pthread_mutexattr_destroy(&mattr);

        pi_worker_arg_t low_arg = {
            .tm = fi->tm, .mtx = &test_mtx,
            .hold_us = p.resource_hold_us, .prio = (uint8_t)p.low_priority, .low_acquired = false
        };
        pi_worker_arg_t med_arg = {
            .tm = fi->tm, .mtx = &test_mtx,
            .delay_us = p.resource_hold_us, .prio = (uint8_t)p.medium_priority
        };
        pi_worker_arg_t high_arg = {
            .tm = fi->tm, .mtx = &test_mtx,
            .hold_us = p.deadline_us, .prio = (uint8_t)p.high_priority
        };

        pthread_t t_low, t_med, t_high;
        pthread_attr_t a_low, a_med, a_high;
        bool rt1, rt2, rt3;
        char note[96];
        tv_tm_configure_thread_attr(&a_low, (int)p.low_priority, &rt1, note, sizeof(note));
        tv_tm_configure_thread_attr(&a_med, (int)p.medium_priority, &rt2, note, sizeof(note));
        tv_tm_configure_thread_attr(&a_high, (int)p.high_priority, &rt3, note, sizeof(note));

        if (pthread_create(&t_low, &a_low, pi_low_thread, &low_arg) != 0) {
            pthread_create(&t_low, NULL, pi_low_thread, &low_arg);
        }
        struct timespec wait_ts = { .tv_sec = 0, .tv_nsec = 100000L };
        while (!low_arg.low_acquired) nanosleep(&wait_ts, NULL);

        if (pthread_create(&t_high, &a_high, pi_high_thread, &high_arg) != 0) {
            pthread_create(&t_high, NULL, pi_high_thread, &high_arg);
        }
        if (pthread_create(&t_med, &a_med, pi_med_thread, &med_arg) != 0) {
            pthread_create(&t_med, NULL, pi_med_thread, &med_arg);
        }

        pthread_join(t_low, NULL);
        pthread_join(t_med, NULL);
        pthread_join(t_high, NULL);

        pthread_attr_destroy(&a_low);
        pthread_attr_destroy(&a_med);
        pthread_attr_destroy(&a_high);
        pthread_mutex_destroy(&test_mtx);
    } else if (p.active_scenario == TV_FAULT_CPU_CONTENTION) {
        /* Bounded competing workload bursts */
        uint32_t tasks = p.competing_tasks > 0 ? p.competing_tasks : 4;
        uint32_t per_task = p.workload_duration_us / tasks;
        for (uint32_t i = 0; i < tasks; i++) {
            tv_recorder_record(fi->tm->recorder, TV_EVT_TASK_START, "T-IPC", "J-CPU-BURST",
                               40, NULL, NULL, "FAULT-CPU",
                               0, false, 0, 0, false, "Competing CPU contention burst");
            tv_busy_work_us(&fi->tm->recorder->clock_info, per_task);
            tv_recorder_record(fi->tm->recorder, TV_EVT_TASK_COMPLETE, "T-IPC", "J-CPU-BURST",
                               40, NULL, NULL, "FAULT-CPU",
                               per_task, true, 0, 0, false, "Competing CPU burst complete");
        }
        fi->tm->control_extra_delay_us = p.workload_duration_us;
        struct timespec hold = { .tv_sec = 0, .tv_nsec = 50000000L };
        nanosleep(&hold, NULL);
        fi->tm->control_extra_delay_us = 0;
    } else if (p.active_scenario == TV_FAULT_IPC_TIMEOUT) {
        fi->tm->ipc_reply_delay_us = p.ipc_delay_us;
        struct timespec hold = { .tv_sec = 0, .tv_nsec = 60000000L };
        nanosleep(&hold, NULL);
        fi->tm->ipc_reply_delay_us = 0;
    } else if (p.active_scenario == TV_FAULT_EXECUTION_DELAY) {
        fi->tm->control_extra_delay_us = p.extra_delay_us;
        struct timespec hold = { .tv_sec = 0, .tv_nsec = 50000000L };
        nanosleep(&hold, NULL);
        fi->tm->control_extra_delay_us = 0;
    }

    pthread_mutex_lock(&fi->lock);
    fi->active = false;
    fi->current_scenario = TV_FAULT_NONE;
    pthread_mutex_unlock(&fi->lock);
    return NULL;
}

int tv_fi_init(tv_fault_injector_t *fi, tv_task_manager_t *tm) {
    if (!fi || !tm) return -1;
    memset(fi, 0, sizeof(*fi));
    fi->tm = tm;
    fi->active = false;
    fi->current_scenario = TV_FAULT_NONE;
    return pthread_mutex_init(&fi->lock, NULL);
}

void tv_fi_destroy(tv_fault_injector_t *fi) {
    if (!fi) return;
    tv_fi_reset(fi);
    pthread_mutex_destroy(&fi->lock);
}

int tv_fi_trigger(tv_fault_injector_t *fi, const tv_fault_params_t *params,
                  char *err_buf, size_t err_len) {
    if (!fi || !params) return -1;
    if (validate_params(params, err_buf, err_len) != 0) return -1;

    pthread_mutex_lock(&fi->lock);
    if (fi->active) {
        pthread_mutex_unlock(&fi->lock);
        snprintf(err_buf, err_len, "Another fault scenario is already active");
        return -1;
    }
    fi->active = true;
    fi->current_scenario = params->active_scenario;
    pthread_mutex_unlock(&fi->lock);

    static tv_pi_ctx_t ctx;
    ctx.fi = fi;
    ctx.params = *params;

    pthread_t runner;
    if (pthread_create(&runner, NULL, fault_runner_thread, &ctx) != 0) {
        pthread_mutex_lock(&fi->lock);
        fi->active = false;
        fi->current_scenario = TV_FAULT_NONE;
        pthread_mutex_unlock(&fi->lock);
        snprintf(err_buf, err_len, "Failed to spawn fault runner thread");
        return -1;
    }
    pthread_detach(runner);
    return 0;
}

void tv_fi_reset(tv_fault_injector_t *fi) {
    if (!fi) return;
    pthread_mutex_lock(&fi->lock);
    fi->tm->control_extra_delay_us = 0;
    fi->tm->ipc_reply_delay_us = 0;
    fi->active = false;
    fi->current_scenario = TV_FAULT_NONE;
    pthread_mutex_unlock(&fi->lock);
}
