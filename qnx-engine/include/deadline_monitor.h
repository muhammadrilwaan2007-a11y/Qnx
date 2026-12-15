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
#define TV_DM_ERR_INVALID   -1
#define TV_DM_ERR_TABLE_FULL -2

typedef enum {
    TV_JOB_FREE = 0,
    TV_JOB_ACTIVE = 1,
    TV_JOB_TIMED_OUT = 2
} tv_job_state_t;

typedef struct {
    tv_job_state_t state;
    bool active;
    bool violated;
    char task_id[TV_MAX_ID_LEN];
    char job_id[TV_MAX_ID_LEN];
    uint64_t release_us;
    uint64_t relative_deadline_us;
    uint64_t absolute_deadline_us;
    uint64_t timeout_reported_us;
    uint8_t priority;
} tv_tracked_job_t;

typedef struct {
    size_t active_jobs;
    size_t timed_out_jobs;
    uint64_t table_overflows;
    uint64_t dropped_active_registrations;
    uint64_t retired_timed_out_jobs;
    uint64_t late_completions;
} tv_dm_stats_t;

typedef struct {
    tv_tracked_job_t jobs[TV_MAX_TRACKED_JOBS];
    uint64_t table_overflows;
    uint64_t dropped_active_registrations;
    uint64_t retired_timed_out_jobs;
    uint64_t late_completions;
    pthread_mutex_t lock;
} tv_deadline_monitor_t;

typedef void (*tv_incident_callback_t)(const tv_incident_snapshot_t *snapshot, void *ctx);

int tv_dm_init(tv_deadline_monitor_t *dm);
void tv_dm_destroy(tv_deadline_monitor_t *dm);
void tv_dm_reset(tv_deadline_monitor_t *dm);

/*
 * Registers a periodic job release.
 * Never silently evicts a still-active (non-timed-out) deadline job.
 * Returns:
 *    0 -> inserted cleanly into free or matching slot
 *    1 -> recycled oldest TV_JOB_TIMED_OUT slot (capacity pressure)
 *   -2 -> TV_DM_ERR_TABLE_FULL (all 32 slots are TV_JOB_ACTIVE; table_overflows incremented)
 *   -1 -> TV_DM_ERR_INVALID
 */
int tv_dm_register_release(tv_deadline_monitor_t *dm,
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

size_t tv_dm_retire_stale(tv_deadline_monitor_t *dm,
                          uint64_t now_us,
                          uint64_t retention_grace_us);

void tv_dm_get_stats(tv_deadline_monitor_t *dm, tv_dm_stats_t *out_stats);

#ifdef __cplusplus
}
#endif

#endif /* TIMEVAULT_DEADLINE_MONITOR_H */
