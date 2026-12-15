#ifndef TIMEVAULT_DEADLINE_MONITOR_H
#define TIMEVAULT_DEADLINE_MONITOR_H

#include "recorder.h"
#include <pthread.h>
#include <stdint.h>
#include <stdbool.h>

#ifdef __cplusplus
extern "C" {
#endif

#define TV_MAX_TRACKED_JOBS 32

typedef struct {
    bool active;
    bool violated;
    char task_id[TV_MAX_ID_LEN];
    char job_id[TV_MAX_ID_LEN];
    uint64_t release_us;
    uint64_t relative_deadline_us;
    uint64_t absolute_deadline_us;
    uint8_t priority;
} tv_tracked_job_t;

typedef struct {
    tv_tracked_job_t jobs[TV_MAX_TRACKED_JOBS];
    pthread_mutex_t lock;
} tv_deadline_monitor_t;

typedef void (*tv_incident_callback_t)(const tv_incident_snapshot_t *snapshot, void *ctx);

int tv_dm_init(tv_deadline_monitor_t *dm);
void tv_dm_destroy(tv_deadline_monitor_t *dm);
void tv_dm_reset(tv_deadline_monitor_t *dm);

void tv_dm_register_release(tv_deadline_monitor_t *dm,
                            const char *task_id,
                            const char *job_id,
                            uint64_t release_us,
                            uint64_t relative_deadline_us,
                            uint8_t priority);

bool tv_dm_report_complete(tv_deadline_monitor_t *dm,
                           tv_recorder_t *rec,
                           const char *task_id,
                           const char *job_id,
                           uint64_t completion_us,
                           const char *fault_type,
                           tv_incident_callback_t on_incident,
                           void *cb_ctx);

size_t tv_dm_check_unfinished(tv_deadline_monitor_t *dm,
                              tv_recorder_t *rec,
                              uint64_t now_us,
                              tv_incident_callback_t on_incident,
                              void *cb_ctx);

#ifdef __cplusplus
}
#endif

#endif /* TIMEVAULT_DEADLINE_MONITOR_H */
