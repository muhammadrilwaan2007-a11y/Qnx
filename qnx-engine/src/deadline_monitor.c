#define _POSIX_C_SOURCE 200809L
#include "deadline_monitor.h"
#include <stdio.h>
#include <string.h>

static uint64_t safe_add_u64(uint64_t a, uint64_t b) {
    return (a > UINT64_MAX - b) ? UINT64_MAX : (a + b);
}

int tv_dm_init(tv_deadline_monitor_t *dm) {
    if (!dm) return -1;
    memset(dm, 0, sizeof(*dm));
    return pthread_mutex_init(&dm->lock, NULL);
}

void tv_dm_destroy(tv_deadline_monitor_t *dm) {
    if (!dm) return;
    pthread_mutex_destroy(&dm->lock);
}

void tv_dm_reset(tv_deadline_monitor_t *dm) {
    if (!dm) return;
    pthread_mutex_lock(&dm->lock);
    memset(dm->jobs, 0, sizeof(dm->jobs));
    dm->table_overflows = 0;
    dm->dropped_active_registrations = 0;
    dm->retired_timed_out_jobs = 0;
    dm->late_completions = 0;
    pthread_mutex_unlock(&dm->lock);
}

int tv_dm_register_release(tv_deadline_monitor_t *dm,
                           const char *task_id,
                           const char *job_id,
                           uint64_t release_us,
                           uint64_t relative_deadline_us,
                           uint8_t priority) {
    if (!dm || !task_id || !job_id) return TV_DM_ERR_INVALID;
    pthread_mutex_lock(&dm->lock);

    int match_idx = -1;
    int free_idx = -1;
    int oldest_timed_out_idx = -1;

    for (int i = 0; i < TV_MAX_TRACKED_JOBS; i++) {
        tv_tracked_job_t *slot = &dm->jobs[i];
        if (slot->state != TV_JOB_FREE &&
            strcmp(slot->task_id, task_id) == 0 &&
            strcmp(slot->job_id, job_id) == 0) {
            match_idx = i;
            break;
        }
        if (slot->state == TV_JOB_FREE) {
            if (free_idx == -1) free_idx = i;
        } else if (slot->state == TV_JOB_TIMED_OUT) {
            if (oldest_timed_out_idx == -1 ||
                slot->timeout_reported_us < dm->jobs[oldest_timed_out_idx].timeout_reported_us) {
                oldest_timed_out_idx = i;
            }
        }
    }

    int result_code = 0;
    int target_idx = match_idx >= 0 ? match_idx : free_idx;

    if (target_idx < 0) {
        dm->table_overflows++;
        if (oldest_timed_out_idx >= 0) {
            /* Safe retirement of oldest already-timed-out job */
            target_idx = oldest_timed_out_idx;
            dm->retired_timed_out_jobs++;
            result_code = 1;
        } else {
            /* All 32 slots are genuinely TV_JOB_ACTIVE: never silently evict an active job */
            dm->dropped_active_registrations++;
            pthread_mutex_unlock(&dm->lock);
            return TV_DM_ERR_TABLE_FULL;
        }
    }

    tv_tracked_job_t *j = &dm->jobs[target_idx];
    memset(j, 0, sizeof(*j));
    j->state = TV_JOB_ACTIVE;
    j->active = true;
    j->violated = false;
    snprintf(j->task_id, sizeof(j->task_id), "%s", task_id);
    snprintf(j->job_id, sizeof(j->job_id), "%s", job_id);
    j->release_us = release_us;
    j->relative_deadline_us = relative_deadline_us;
    j->absolute_deadline_us = safe_add_u64(release_us, relative_deadline_us);
    j->timeout_reported_us = 0;
    j->priority = priority;

    pthread_mutex_unlock(&dm->lock);
    return result_code;
}

bool tv_dm_report_complete(tv_deadline_monitor_t *dm,
                           tv_recorder_t *rec,
                           const char *task_id,
                           const char *job_id,
                           uint64_t completion_us,
                           const char *fault_type,
                           tv_incident_callback_t on_incident,
                           void *cb_ctx) {
    if (!dm || !rec || !task_id || !job_id) return false;

    bool found = false;
    bool violated = false;
    bool already_reported = false;
    uint64_t rel_dl = 0;
    uint64_t abs_dl = 0;
    uint64_t response_us = 0;
    uint64_t overrun_us = 0;
    uint8_t priority = 0;

    pthread_mutex_lock(&dm->lock);
    for (int i = 0; i < TV_MAX_TRACKED_JOBS; i++) {
        tv_tracked_job_t *j = &dm->jobs[i];
        if (j->state != TV_JOB_FREE &&
            strcmp(j->task_id, task_id) == 0 &&
            strcmp(j->job_id, job_id) == 0) {
            found = true;
            rel_dl = j->relative_deadline_us;
            abs_dl = j->absolute_deadline_us;
            priority = j->priority;
            response_us = completion_us >= j->release_us ? (completion_us - j->release_us) : 0;

            if (completion_us > j->absolute_deadline_us) {
                violated = true;
                overrun_us = completion_us - j->absolute_deadline_us;
                already_reported = (j->state == TV_JOB_TIMED_OUT) || j->violated;
            } else if (j->state == TV_JOB_TIMED_OUT || j->violated) {
                violated = true;
                already_reported = true;
            }

            if (already_reported) {
                dm->late_completions++;
            }

            j->state = TV_JOB_FREE;
            j->active = false;
            j->violated = false;
            break;
        }
    }
    pthread_mutex_unlock(&dm->lock);

    if (!found) {
        return false;
    }

    if (violated && already_reported) {
        char detail[TV_MAX_DETAIL_LEN];
        snprintf(detail, sizeof(detail),
                 "Late completion observed for timed-out job %s (response=%llu us, overrun=+%llu us)",
                 job_id, (unsigned long long)response_us, (unsigned long long)overrun_us);
        tv_recorder_record(rec, TV_EVT_TASK_COMPLETE, task_id, job_id, priority,
                           NULL, NULL, NULL,
                           response_us, true, rel_dl, abs_dl, true, detail);
        return true;
    }

    if (violated && !already_reported) {
        char detail[TV_MAX_DETAIL_LEN];
        snprintf(detail, sizeof(detail), "Job %s missed %llu us deadline by +%llu us",
                 job_id, (unsigned long long)rel_dl, (unsigned long long)overrun_us);

        tv_recorder_record(rec, TV_EVT_DEADLINE_MISS, task_id, job_id, priority,
                           NULL, NULL, NULL,
                           response_us, true, rel_dl, abs_dl, true, detail);

        tv_incident_snapshot_t snap;
        if (tv_recorder_freeze_snapshot(rec, &snap, fault_type, task_id, job_id,
                                        rel_dl, true, response_us, true, overrun_us) == 0) {
            tv_recorder_record(rec, TV_EVT_INCIDENT_CAPTURED, task_id, job_id, priority,
                               NULL, NULL, snap.incident_id,
                               0, false, rel_dl, abs_dl, true, "Incident snapshot preserved");
            if (on_incident) {
                on_incident(&snap, cb_ctx);
            }
        }
        return true;
    }

    return false;
}

size_t tv_dm_check_unfinished(tv_deadline_monitor_t *dm,
                              tv_recorder_t *rec,
                              uint64_t now_us,
                              tv_incident_callback_t on_incident,
                              void *cb_ctx) {
    if (!dm || !rec) return 0;

    typedef struct {
        char task_id[TV_MAX_ID_LEN];
        char job_id[TV_MAX_ID_LEN];
        uint64_t rel_dl;
        uint64_t abs_dl;
        uint8_t prio;
    } pending_miss_t;

    pending_miss_t misses[TV_MAX_TRACKED_JOBS];
    size_t miss_count = 0;

    pthread_mutex_lock(&dm->lock);
    for (int i = 0; i < TV_MAX_TRACKED_JOBS; i++) {
        tv_tracked_job_t *j = &dm->jobs[i];
        if (j->state == TV_JOB_ACTIVE && !j->violated && now_us > j->absolute_deadline_us) {
            j->state = TV_JOB_TIMED_OUT;
            j->violated = true;
            j->timeout_reported_us = now_us;
            snprintf(misses[miss_count].task_id, TV_MAX_ID_LEN, "%s", j->task_id);
            snprintf(misses[miss_count].job_id, TV_MAX_ID_LEN, "%s", j->job_id);
            misses[miss_count].rel_dl = j->relative_deadline_us;
            misses[miss_count].abs_dl = j->absolute_deadline_us;
            misses[miss_count].prio = j->priority;
            miss_count++;
        }
    }
    pthread_mutex_unlock(&dm->lock);

    for (size_t i = 0; i < miss_count; i++) {
        tv_recorder_record(rec, TV_EVT_DEADLINE_MISS, misses[i].task_id, misses[i].job_id,
                           misses[i].prio, NULL, NULL, NULL,
                           0, false, misses[i].rel_dl, misses[i].abs_dl, true,
                           "Job unfinished past absolute deadline (completion unknown)");

        tv_incident_snapshot_t snap;
        if (tv_recorder_freeze_snapshot(rec, &snap, "execution_delay",
                                        misses[i].task_id, misses[i].job_id,
                                        misses[i].rel_dl, false, 0, false, 0) == 0) {
            tv_recorder_record(rec, TV_EVT_INCIDENT_CAPTURED, misses[i].task_id, misses[i].job_id,
                               misses[i].prio, NULL, NULL, snap.incident_id,
                               0, false, misses[i].rel_dl, misses[i].abs_dl, true,
                               "Unfinished job incident snapshot preserved");
            if (on_incident) {
                on_incident(&snap, cb_ctx);
            }
        }
    }

    return miss_count;
}

size_t tv_dm_retire_stale(tv_deadline_monitor_t *dm,
                          uint64_t now_us,
                          uint64_t retention_grace_us) {
    if (!dm) return 0;
    size_t retired = 0;

    pthread_mutex_lock(&dm->lock);
    for (int i = 0; i < TV_MAX_TRACKED_JOBS; i++) {
        tv_tracked_job_t *j = &dm->jobs[i];
        if (j->state == TV_JOB_TIMED_OUT &&
            now_us >= j->timeout_reported_us &&
            (now_us - j->timeout_reported_us) >= retention_grace_us) {
            memset(j, 0, sizeof(*j));
            j->state = TV_JOB_FREE;
            dm->retired_timed_out_jobs++;
            retired++;
        }
    }
    pthread_mutex_unlock(&dm->lock);

    return retired;
}

void tv_dm_get_stats(tv_deadline_monitor_t *dm, tv_dm_stats_t *out_stats) {
    if (!dm || !out_stats) return;
    memset(out_stats, 0, sizeof(*out_stats));

    pthread_mutex_lock(&dm->lock);
    for (int i = 0; i < TV_MAX_TRACKED_JOBS; i++) {
        if (dm->jobs[i].state == TV_JOB_ACTIVE) {
            out_stats->active_jobs++;
        } else if (dm->jobs[i].state == TV_JOB_TIMED_OUT) {
            out_stats->timed_out_jobs++;
        }
    }
    out_stats->table_overflows = dm->table_overflows;
    out_stats->dropped_active_registrations = dm->dropped_active_registrations;
    out_stats->retired_timed_out_jobs = dm->retired_timed_out_jobs;
    out_stats->late_completions = dm->late_completions;
    pthread_mutex_unlock(&dm->lock);
}
