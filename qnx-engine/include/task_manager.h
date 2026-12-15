#ifndef TIMEVAULT_TASK_MANAGER_H
#define TIMEVAULT_TASK_MANAGER_H

#include "recorder.h"
#include "deadline_monitor.h"
#include <pthread.h>
#include <stdbool.h>
#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

#ifdef __QNXNTO__
#include <sys/neutrino.h>
#endif

typedef struct {
    char id[TV_MAX_ID_LEN];
    char name[48];
    int priority;
    uint64_t period_us;
    uint64_t deadline_us;
    bool rt_sched_applied;
    char sched_note[96];
} tv_task_descriptor_t;

typedef struct {
    tv_recorder_t *recorder;
    tv_deadline_monitor_t *deadline_monitor;
    volatile bool running;
    int ipc_chid;
    int ipc_coid;
    pthread_t sensor_thread;
    pthread_t control_thread;
    pthread_t ipc_thread;
    pthread_t logger_thread;
    pthread_t watchdog_thread;
    tv_task_descriptor_t tasks[5];
    uint64_t watchdog_timeout_us;
    uint64_t last_control_heartbeat_us;
    pthread_mutex_t shared_calib_mutex;
    bool calib_mutex_prio_inherit;
    volatile uint32_t ipc_reply_delay_us;
    volatile uint32_t control_extra_delay_us;
    tv_incident_callback_t on_incident;
    void *incident_ctx;
} tv_task_manager_t;

int tv_tm_init(tv_task_manager_t *tm,
               tv_recorder_t *rec,
               tv_deadline_monitor_t *dm,
               tv_incident_callback_t on_incident,
               void *incident_ctx);

int tv_tm_start(tv_task_manager_t *tm);
void tv_tm_stop(tv_task_manager_t *tm);
void tv_tm_destroy(tv_task_manager_t *tm);

int tv_tm_configure_thread_attr(pthread_attr_t *attr, int priority, bool *out_rt_applied,
                                char *note_buf, size_t note_len);

#ifdef __cplusplus
}
#endif

#endif /* TIMEVAULT_TASK_MANAGER_H */
