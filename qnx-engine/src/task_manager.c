#define _POSIX_C_SOURCE 200809L
#include "task_manager.h"
#include <errno.h>
#include <sched.h>
#include <stdio.h>
#include <string.h>
#include <time.h>

#ifdef __QNXNTO__
#include <sys/neutrino.h>
#include <sys/netmgr.h>
#endif

typedef struct {
    uint64_t seq;
    uint32_t delay_us;
    char sender_id[TV_MAX_ID_LEN];
} tv_ipc_msg_t;

typedef struct {
    uint64_t seq;
    int status;
} tv_ipc_reply_t;

static void add_ns_to_timespec(struct timespec *ts, uint64_t ns) {
    ts->tv_nsec += (long)(ns % 1000000000ULL);
    ts->tv_sec += (time_t)(ns / 1000000000ULL);
    if (ts->tv_nsec >= 1000000000L) {
        ts->tv_sec += 1;
        ts->tv_nsec -= 1000000000L;
    }
}

int tv_tm_configure_thread_attr(pthread_attr_t *attr, int priority, bool *out_rt_applied,
                                char *note_buf, size_t note_len) {
    if (!attr) return -1;
    if (out_rt_applied) *out_rt_applied = false;

    if (pthread_attr_init(attr) != 0) return -1;

    int policy = SCHED_FIFO;
    int max_p = sched_get_priority_max(policy);
    int min_p = sched_get_priority_min(policy);
    int clamped = priority;
    if (max_p > 0 && min_p >= 0) {
        if (clamped > max_p) clamped = max_p;
        if (clamped < min_p) clamped = min_p;
    }

    struct sched_param sp;
    memset(&sp, 0, sizeof(sp));
    sp.sched_priority = clamped;

    int rc1 = pthread_attr_setinheritsched(attr, PTHREAD_EXPLICIT_SCHED);
    int rc2 = pthread_attr_setschedpolicy(attr, policy);
    int rc3 = pthread_attr_setschedparam(attr, &sp);

    if (rc1 == 0 && rc2 == 0 && rc3 == 0) {
        if (out_rt_applied) *out_rt_applied = true;
        if (note_buf) {
            snprintf(note_buf, note_len, "SCHED_FIFO priority %d configured", clamped);
        }
    } else {
        if (note_buf) {
            snprintf(note_buf, note_len,
                     "SCHED_FIFO requested (P%d) but rejected (rc=%d/%d/%d); using inherited policy",
                     clamped, rc1, rc2, rc3);
        }
    }
    return 0;
}

static int create_thread_with_fallback(pthread_t *thread, void *(*fn)(void *), void *arg,
                                       tv_task_descriptor_t *desc) {
    pthread_attr_t attr;
    bool rt_req = false;
    bool attr_ok = (tv_tm_configure_thread_attr(&attr, desc->priority, &rt_req,
                                                desc->sched_note, sizeof(desc->sched_note)) == 0);

    int rc = attr_ok ? pthread_create(thread, &attr, fn, arg) : EINVAL;
    if (attr_ok) {
        pthread_attr_destroy(&attr);
    }

    if (rc == EPERM || rc == EINVAL || !attr_ok) {
        desc->rt_sched_applied = false;
        snprintf(desc->sched_note, sizeof(desc->sched_note),
                 "EPERM/EINVAL for SCHED_FIFO P%d; fallback to default thread policy",
                 desc->priority);
        rc = pthread_create(thread, NULL, fn, arg);
    } else if (rc == 0) {
        desc->rt_sched_applied = rt_req;
    }
    return rc;
}

static void *sensor_task_fn(void *arg) {
    tv_task_manager_t *tm = (tv_task_manager_t *)arg;
    struct timespec next_wakeup;
    clock_gettime(CLOCK_MONOTONIC, &next_wakeup);

    uint64_t job_seq = 1;
    while (atomic_load(&tm->running)) {
        char job_id[TV_MAX_ID_LEN];
        snprintf(job_id, sizeof(job_id), "J-SENS-%llu", (unsigned long long)job_seq++);

        uint64_t rel_us = tv_elapsed_us(&tm->recorder->clock_info, NULL, NULL);
        tv_dm_register_release(tm->deadline_monitor, "T-SENS", job_id, rel_us,
                               tm->tasks[1].deadline_us, (uint8_t)tm->tasks[1].priority);
        tv_recorder_record(tm->recorder, TV_EVT_TASK_RELEASE, "T-SENS", job_id,
                           (uint8_t)tm->tasks[1].priority, NULL, NULL, NULL,
                           0, false, tm->tasks[1].deadline_us,
                           rel_us + tm->tasks[1].deadline_us, true, "Sensor periodic release");

        tv_recorder_record(tm->recorder, TV_EVT_TASK_START, "T-SENS", job_id,
                           (uint8_t)tm->tasks[1].priority, NULL, NULL, NULL,
                           0, false, tm->tasks[1].deadline_us,
                           rel_us + tm->tasks[1].deadline_us, true, "Sampling simulated IMU");

        tv_busy_work_us(&tm->recorder->clock_info, 120);

        uint64_t done_us = tv_elapsed_us(&tm->recorder->clock_info, NULL, NULL);
        uint64_t dur = done_us >= rel_us ? (done_us - rel_us) : 0;
        tv_recorder_record(tm->recorder, TV_EVT_TASK_COMPLETE, "T-SENS", job_id,
                           (uint8_t)tm->tasks[1].priority, NULL, NULL, NULL,
                           dur, true, tm->tasks[1].deadline_us,
                           rel_us + tm->tasks[1].deadline_us, true, "Sensor frame ready");

        tv_dm_report_complete(tm->deadline_monitor, tm->recorder, "T-SENS", job_id,
                              done_us, "execution_delay", tm->on_incident, tm->incident_ctx);

        add_ns_to_timespec(&next_wakeup, tm->tasks[1].period_us * 1000ULL);
        clock_nanosleep(CLOCK_MONOTONIC, TIMER_ABSTIME, &next_wakeup, NULL);
    }
    return NULL;
}

static void *control_task_fn(void *arg) {
    tv_task_manager_t *tm = (tv_task_manager_t *)arg;
    struct timespec next_wakeup;
    clock_gettime(CLOCK_MONOTONIC, &next_wakeup);

    uint64_t job_seq = 1;
    while (atomic_load(&tm->running)) {
        char job_id[TV_MAX_ID_LEN];
        snprintf(job_id, sizeof(job_id), "J-CTRL-%llu", (unsigned long long)job_seq++);

        uint64_t rel_us = tv_elapsed_us(&tm->recorder->clock_info, NULL, NULL);
        atomic_store(&tm->last_control_heartbeat_us, rel_us);

        tv_dm_register_release(tm->deadline_monitor, "T-CTRL", job_id, rel_us,
                               tm->tasks[2].deadline_us, (uint8_t)tm->tasks[2].priority);
        tv_recorder_record(tm->recorder, TV_EVT_TASK_RELEASE, "T-CTRL", job_id,
                           (uint8_t)tm->tasks[2].priority, NULL, NULL, NULL,
                           0, false, tm->tasks[2].deadline_us,
                           rel_us + tm->tasks[2].deadline_us, true, "Control Loop release");

        tv_recorder_record(tm->recorder, TV_EVT_TASK_START, "T-CTRL", job_id,
                           (uint8_t)tm->tasks[2].priority, NULL, NULL, NULL,
                           0, false, tm->tasks[2].deadline_us,
                           rel_us + tm->tasks[2].deadline_us, true, "Control solver start");

        tv_recorder_record(tm->recorder, TV_EVT_MUTEX_WAIT, "T-CTRL", job_id,
                           (uint8_t)tm->tasks[2].priority, "MTX-CALIB", NULL, NULL,
                           0, false, 0, 0, false, "Acquiring MTX-CALIB");
        pthread_mutex_lock(&tm->shared_calib_mutex);
        tv_recorder_record(tm->recorder, TV_EVT_MUTEX_ACQUIRED, "T-CTRL", job_id,
                           (uint8_t)tm->tasks[2].priority, "MTX-CALIB", NULL, NULL,
                           0, false, 0, 0, false, "Acquired MTX-CALIB");

        uint32_t extra_delay = atomic_load(&tm->control_extra_delay_us);
        uint64_t work_us = 180 + (uint64_t)extra_delay;
        tv_busy_work_us(&tm->recorder->clock_info, work_us);

        pthread_mutex_unlock(&tm->shared_calib_mutex);
        tv_recorder_record(tm->recorder, TV_EVT_MUTEX_RELEASED, "T-CTRL", job_id,
                           (uint8_t)tm->tasks[2].priority, "MTX-CALIB", NULL, NULL,
                           0, false, 0, 0, false, "Released MTX-CALIB");

        uint32_t ipc_delay = atomic_load(&tm->ipc_reply_delay_us);
#ifdef __QNXNTO__
        if (tm->ipc_coid != -1) {
            tv_ipc_msg_t req;
            tv_ipc_reply_t rep;
            memset(&req, 0, sizeof(req));
            req.seq = job_seq;
            req.delay_us = ipc_delay;
            snprintf(req.sender_id, sizeof(req.sender_id), "T-CTRL");

            uint64_t send_us = tv_elapsed_us(&tm->recorder->clock_info, NULL, NULL);
            tv_recorder_record(tm->recorder, TV_EVT_IPC_SEND, "T-CTRL", job_id,
                               (uint8_t)tm->tasks[2].priority, NULL, "CH-QNX-SYNC", NULL,
                               0, false, 0, 0, false, "MsgSend to T-IPC");

            uint64_t timeout_ns = 1500000ULL;
            TimerTimeout(CLOCK_MONOTONIC, _NTO_TIMEOUT_SEND | _NTO_TIMEOUT_REPLY,
                         NULL, &timeout_ns, NULL);
            int rc = MsgSend(tm->ipc_coid, &req, sizeof(req), &rep, sizeof(rep));
            uint64_t recv_us = tv_elapsed_us(&tm->recorder->clock_info, NULL, NULL);
            uint64_t ipc_dur = recv_us >= send_us ? (recv_us - send_us) : 0;

            if (rc == -1 && errno == ETIMEDOUT) {
                tv_recorder_record(tm->recorder, TV_EVT_IPC_TIMEOUT, "T-CTRL", job_id,
                                   (uint8_t)tm->tasks[2].priority, NULL, "CH-QNX-SYNC", NULL,
                                   ipc_dur, true, 0, 0, false, "MsgSend TimerTimeout expired");
            } else if (rc >= 0) {
                tv_recorder_record(tm->recorder, TV_EVT_IPC_REPLY, "T-CTRL", job_id,
                                   (uint8_t)tm->tasks[2].priority, NULL, "CH-QNX-SYNC", NULL,
                                   ipc_dur, true, 0, 0, false, "MsgSend reply received");
            }
        }
#endif

        uint64_t done_us = tv_elapsed_us(&tm->recorder->clock_info, NULL, NULL);
        uint64_t dur = done_us >= rel_us ? (done_us - rel_us) : 0;
        tv_recorder_record(tm->recorder, TV_EVT_TASK_COMPLETE, "T-CTRL", job_id,
                           (uint8_t)tm->tasks[2].priority, NULL, NULL, NULL,
                           dur, true, tm->tasks[2].deadline_us,
                           rel_us + tm->tasks[2].deadline_us, true, "Control Loop cycle complete");

        tv_dm_report_complete(tm->deadline_monitor, tm->recorder, "T-CTRL", job_id,
                              done_us,
                              ipc_delay > 0 ? "ipc_timeout" : "execution_delay",
                              tm->on_incident, tm->incident_ctx);

        add_ns_to_timespec(&next_wakeup, tm->tasks[2].period_us * 1000ULL);
        clock_nanosleep(CLOCK_MONOTONIC, TIMER_ABSTIME, &next_wakeup, NULL);
    }
    return NULL;
}

static void *ipc_worker_task_fn(void *arg) {
    tv_task_manager_t *tm = (tv_task_manager_t *)arg;
#ifdef __QNXNTO__
    while (atomic_load(&tm->running) && tm->ipc_chid != -1) {
        tv_ipc_msg_t msg;
        struct _msg_info info;
        uint64_t timeout_ns = 100000000ULL;
        TimerTimeout(CLOCK_MONOTONIC, _NTO_TIMEOUT_RECEIVE, NULL, &timeout_ns, NULL);
        int rcvid = MsgReceive(tm->ipc_chid, &msg, sizeof(msg), &info);
        if (rcvid > 0) {
            tv_recorder_record(tm->recorder, TV_EVT_IPC_RECEIVE, "T-IPC", NULL,
                               (uint8_t)tm->tasks[3].priority, NULL, "CH-QNX-SYNC", NULL,
                               0, false, 0, 0, false, "MsgReceive request");
            if (msg.delay_us > 0) {
                tv_busy_work_us(&tm->recorder->clock_info, msg.delay_us);
            }
            tv_ipc_reply_t rep = { .seq = msg.seq, .status = 0 };
            MsgReply(rcvid, 0, &rep, sizeof(rep));
        }
    }
#else
    struct timespec ts = { .tv_sec = 0, .tv_nsec = 50000000L };
    while (atomic_load(&tm->running)) {
        nanosleep(&ts, NULL);
    }
#endif
    return NULL;
}

static void *logger_task_fn(void *arg) {
    tv_task_manager_t *tm = (tv_task_manager_t *)arg;
    struct timespec next_wakeup;
    clock_gettime(CLOCK_MONOTONIC, &next_wakeup);

    uint64_t job_seq = 1;
    while (atomic_load(&tm->running)) {
        char job_id[TV_MAX_ID_LEN];
        snprintf(job_id, sizeof(job_id), "J-LOG-%llu", (unsigned long long)job_seq++);

        uint64_t start_us = tv_elapsed_us(&tm->recorder->clock_info, NULL, NULL);
        tv_recorder_record(tm->recorder, TV_EVT_TASK_START, "T-LOG", job_id,
                           (uint8_t)tm->tasks[4].priority, NULL, NULL, NULL,
                           0, false, tm->tasks[4].deadline_us,
                           start_us + tm->tasks[4].deadline_us, true, "Background diagnostic tick");
        tv_busy_work_us(&tm->recorder->clock_info, 100);
        uint64_t done_us = tv_elapsed_us(&tm->recorder->clock_info, NULL, NULL);
        tv_recorder_record(tm->recorder, TV_EVT_TASK_COMPLETE, "T-LOG", job_id,
                           (uint8_t)tm->tasks[4].priority, NULL, NULL, NULL,
                           done_us >= start_us ? (done_us - start_us) : 0, true,
                           tm->tasks[4].deadline_us, start_us + tm->tasks[4].deadline_us, true,
                           "Background diagnostic tick done");

        add_ns_to_timespec(&next_wakeup, tm->tasks[4].period_us * 1000ULL);
        clock_nanosleep(CLOCK_MONOTONIC, TIMER_ABSTIME, &next_wakeup, NULL);
    }
    return NULL;
}

static void *watchdog_task_fn(void *arg) {
    tv_task_manager_t *tm = (tv_task_manager_t *)arg;
    struct timespec next_wakeup;
    clock_gettime(CLOCK_MONOTONIC, &next_wakeup);

    while (atomic_load(&tm->running)) {
        uint64_t now_us = tv_elapsed_us(&tm->recorder->clock_info, NULL, NULL);
        tv_dm_check_unfinished(tm->deadline_monitor, tm->recorder, now_us,
                               tm->on_incident, tm->incident_ctx);

        uint64_t hb_us = atomic_load(&tm->last_control_heartbeat_us);
        if (hb_us > 0 && now_us > hb_us + tm->watchdog_timeout_us) {
            tv_recorder_record(tm->recorder, TV_EVT_WATCHDOG_TIMEOUT, "T-WDOG", NULL,
                               (uint8_t)tm->tasks[0].priority, NULL, NULL, NULL,
                               now_us - hb_us, true,
                               tm->watchdog_timeout_us, 0, false,
                               "Watchdog detected Control Loop progress timeout");
            atomic_store(&tm->last_control_heartbeat_us, now_us);
        }

        add_ns_to_timespec(&next_wakeup, tm->tasks[0].period_us * 1000ULL);
        clock_nanosleep(CLOCK_MONOTONIC, TIMER_ABSTIME, &next_wakeup, NULL);
    }
    return NULL;
}

int tv_tm_init(tv_task_manager_t *tm,
               tv_recorder_t *rec,
               tv_deadline_monitor_t *dm,
               tv_incident_callback_t on_incident,
               void *incident_ctx) {
    if (!tm || !rec || !dm) return -1;
    memset(tm, 0, sizeof(*tm));

    atomic_init(&tm->running, false);
    atomic_init(&tm->last_control_heartbeat_us, 0);
    atomic_init(&tm->ipc_reply_delay_us, 0);
    atomic_init(&tm->control_extra_delay_us, 0);

    tm->recorder = rec;
    tm->deadline_monitor = dm;
    tm->on_incident = on_incident;
    tm->incident_ctx = incident_ctx;
    tm->ipc_chid = -1;
    tm->ipc_coid = -1;
    tm->watchdog_timeout_us = 250000ULL;

    snprintf(tm->tasks[0].id, TV_MAX_ID_LEN, "T-WDOG");
    snprintf(tm->tasks[0].name, 48, "Watchdog");
    tm->tasks[0].priority = 63;
    tm->tasks[0].period_us = 25000ULL;
    tm->tasks[0].deadline_us = 300ULL;

    snprintf(tm->tasks[1].id, TV_MAX_ID_LEN, "T-SENS");
    snprintf(tm->tasks[1].name, 48, "Sensor Acquisition");
    tm->tasks[1].priority = 60;
    tm->tasks[1].period_us = 20000ULL;
    tm->tasks[1].deadline_us = 450ULL;

    snprintf(tm->tasks[2].id, TV_MAX_ID_LEN, "T-CTRL");
    snprintf(tm->tasks[2].name, 48, "Control Loop");
    tm->tasks[2].priority = 50;
    tm->tasks[2].period_us = 20000ULL;
    tm->tasks[2].deadline_us = 600ULL;

    snprintf(tm->tasks[3].id, TV_MAX_ID_LEN, "T-IPC");
    snprintf(tm->tasks[3].name, 48, "IPC Worker");
    tm->tasks[3].priority = 35;
    tm->tasks[3].period_us = 25000ULL;
    tm->tasks[3].deadline_us = 800ULL;

    snprintf(tm->tasks[4].id, TV_MAX_ID_LEN, "T-LOG");
    snprintf(tm->tasks[4].name, 48, "Background Logger");
    tm->tasks[4].priority = 15;
    tm->tasks[4].period_us = 50000ULL;
    tm->tasks[4].deadline_us = 1500ULL;

    pthread_mutexattr_t mattr;
    bool attr_ok = (pthread_mutexattr_init(&mattr) == 0);
#ifdef PTHREAD_PRIO_INHERIT
    if (attr_ok && pthread_mutexattr_setprotocol(&mattr, PTHREAD_PRIO_INHERIT) == 0) {
        tm->calib_mutex_prio_inherit = true;
    }
#endif
    int mrc = pthread_mutex_init(&tm->shared_calib_mutex, attr_ok ? &mattr : NULL);
    if (attr_ok) {
        pthread_mutexattr_destroy(&mattr);
    }
    if (mrc != 0) {
        return -1;
    }
    tm->calib_mutex_initialized = true;

#ifdef __QNXNTO__
    tm->ipc_chid = ChannelCreate(0);
    if (tm->ipc_chid != -1) {
        tm->ipc_coid = ConnectAttach(ND_LOCAL_NODE, 0, tm->ipc_chid, _NTO_SIDE_CHANNEL, 0);
    }
#endif

    return 0;
}

int tv_tm_start(tv_task_manager_t *tm) {
    if (!tm || atomic_load(&tm->running)) return -1;

    static void *(*const fns[TV_TASK_COUNT])(void *) = {
        watchdog_task_fn,
        sensor_task_fn,
        control_task_fn,
        ipc_worker_task_fn,
        logger_task_fn
    };
    static const int start_order[TV_TASK_COUNT] = { 3, 1, 2, 4, 0 };

    atomic_store(&tm->running, true);

    for (int k = 0; k < TV_TASK_COUNT; k++) {
        int idx = start_order[k];
        if (create_thread_with_fallback(&tm->threads[idx], fns[idx], tm, &tm->tasks[idx]) != 0) {
            /* Partial startup failure: stop and join ONLY threads that actually started */
            tv_tm_stop(tm);
            return -1;
        }
        tm->thread_started[idx] = true;
    }

    return 0;
}

void tv_tm_stop(tv_task_manager_t *tm) {
    if (!tm) return;
    atomic_store(&tm->running, false);

    for (int i = 0; i < TV_TASK_COUNT; i++) {
        if (tm->thread_started[i]) {
            pthread_join(tm->threads[i], NULL);
            tm->thread_started[i] = false;
        }
    }
}

void tv_tm_destroy(tv_task_manager_t *tm) {
    if (!tm) return;
    tv_tm_stop(tm);
#ifdef __QNXNTO__
    if (tm->ipc_coid != -1) {
        ConnectDetach(tm->ipc_coid);
        tm->ipc_coid = -1;
    }
    if (tm->ipc_chid != -1) {
        ChannelDestroy(tm->ipc_chid);
        tm->ipc_chid = -1;
    }
#endif
    if (tm->calib_mutex_initialized) {
        pthread_mutex_destroy(&tm->shared_calib_mutex);
        tm->calib_mutex_initialized = false;
    }
}
