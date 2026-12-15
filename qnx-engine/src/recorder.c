#define _POSIX_C_SOURCE 200809L
#include "recorder.h"
#include <stdio.h>
#include <string.h>

const char *tv_event_type_name(tv_event_type_t type) {
    switch (type) {
        case TV_EVT_TASK_RELEASE:      return "TASK_RELEASE";
        case TV_EVT_TASK_START:        return "TASK_START";
        case TV_EVT_TASK_COMPLETE:     return "TASK_COMPLETE";
        case TV_EVT_TASK_BLOCKED:      return "TASK_BLOCKED";
        case TV_EVT_TASK_RESUMED:      return "TASK_RESUMED";
        case TV_EVT_IPC_SEND:          return "IPC_SEND";
        case TV_EVT_IPC_RECEIVE:       return "IPC_RECEIVE";
        case TV_EVT_IPC_REPLY:         return "IPC_REPLY";
        case TV_EVT_IPC_TIMEOUT:       return "IPC_TIMEOUT";
        case TV_EVT_MUTEX_WAIT:        return "MUTEX_WAIT";
        case TV_EVT_MUTEX_ACQUIRED:    return "MUTEX_ACQUIRED";
        case TV_EVT_MUTEX_RELEASED:    return "MUTEX_RELEASED";
        case TV_EVT_DEADLINE_MISS:     return "DEADLINE_MISS";
        case TV_EVT_WATCHDOG_TIMEOUT:  return "WATCHDOG_TIMEOUT";
        case TV_EVT_FAULT_INJECTED:    return "FAULT_INJECTED";
        case TV_EVT_INCIDENT_CAPTURED: return "INCIDENT_CAPTURED";
        case TV_EVT_RECORDER_STARTED:  return "RECORDER_STARTED";
        case TV_EVT_RECORDER_PAUSED:   return "RECORDER_PAUSED";
        case TV_EVT_RECORDER_STOPPED:  return "RECORDER_STOPPED";
        case TV_EVT_BUFFER_OVERFLOW:   return "BUFFER_OVERFLOW";
        default:                       return "UNKNOWN";
    }
}

const char *tv_recorder_state_name(tv_recorder_state_t state) {
    switch (state) {
        case TV_REC_RECORDING: return "recording";
        case TV_REC_PAUSED:    return "paused";
        case TV_REC_FROZEN:    return "frozen";
        case TV_REC_STOPPED:
        default:               return "stopped";
    }
}

int tv_recorder_init(tv_recorder_t *rec, const char *target_id, const char *session_id, size_t capacity) {
    if (!rec || !target_id || !session_id) return -1;
    memset(rec, 0, sizeof(*rec));

    if (tv_timing_init(&rec->clock_info) != 0) return -1;
    if (tv_cb_init(&rec->ring, capacity > 0 ? capacity : TV_DEFAULT_BUFFER_CAPACITY) != 0) {
        return -1;
    }

    strncpy(rec->target_id, target_id, sizeof(rec->target_id) - 1);
    strncpy(rec->session_id, session_id, sizeof(rec->session_id) - 1);
    rec->state = TV_REC_RECORDING;
    rec->seq_counter = 1;
    rec->incident_counter = 1;
    if (pthread_mutex_init(&rec->state_lock, NULL) != 0) {
        tv_cb_destroy(&rec->ring);
        return -1;
    }

    return 0;
}

void tv_recorder_destroy(tv_recorder_t *rec) {
    if (!rec) return;
    pthread_mutex_destroy(&rec->state_lock);
    tv_cb_destroy(&rec->ring);
}

void tv_recorder_set_state(tv_recorder_t *rec, tv_recorder_state_t new_state) {
    if (!rec) return;
    pthread_mutex_lock(&rec->state_lock);
    rec->state = new_state;
    pthread_mutex_unlock(&rec->state_lock);
}

tv_recorder_state_t tv_recorder_get_state(tv_recorder_t *rec) {
    if (!rec) return TV_REC_STOPPED;
    pthread_mutex_lock(&rec->state_lock);
    tv_recorder_state_t st = rec->state;
    pthread_mutex_unlock(&rec->state_lock);
    return st;
}

uint64_t tv_recorder_record(tv_recorder_t *rec,
                            tv_event_type_t type,
                            const char *task_id,
                            const char *job_id,
                            uint8_t priority,
                            const char *resource_id,
                            const char *channel_id,
                            const char *fault_id,
                            uint64_t duration_us,
                            bool has_duration,
                            uint64_t rel_deadline_us,
                            uint64_t abs_deadline_us,
                            bool has_deadline,
                            const char *detail) {
    if (!rec) return 0;

    pthread_mutex_lock(&rec->state_lock);
    tv_recorder_state_t st = rec->state;
    if (st != TV_REC_RECORDING &&
        type != TV_EVT_INCIDENT_CAPTURED &&
        type != TV_EVT_RECORDER_PAUSED &&
        type != TV_EVT_RECORDER_STOPPED &&
        type != TV_EVT_RECORDER_STARTED) {
        pthread_mutex_unlock(&rec->state_lock);
        return 0;
    }
    uint64_t seq = rec->seq_counter++;
    pthread_mutex_unlock(&rec->state_lock);

    tv_event_t evt;
    memset(&evt, 0, sizeof(evt));
    evt.sequence_number = seq;
    evt.timestamp_us = tv_elapsed_us(&rec->clock_info, &evt.cycle_count, &evt.monotonic_ns);
    evt.type = type;
    evt.priority = priority;
    evt.has_duration = has_duration;
    evt.duration_us = duration_us;
    evt.has_deadline = has_deadline;
    evt.relative_deadline_us = rel_deadline_us;
    evt.absolute_deadline_us = abs_deadline_us;

    snprintf(evt.session_id, sizeof(evt.session_id), "%s", rec->session_id);
    if (task_id) snprintf(evt.task_id, sizeof(evt.task_id), "%s", task_id);
    if (job_id) snprintf(evt.job_id, sizeof(evt.job_id), "%s", job_id);
    if (resource_id) snprintf(evt.resource_id, sizeof(evt.resource_id), "%s", resource_id);
    if (channel_id) snprintf(evt.channel_id, sizeof(evt.channel_id), "%s", channel_id);
    if (fault_id) snprintf(evt.fault_id, sizeof(evt.fault_id), "%s", fault_id);
    if (detail) snprintf(evt.detail, sizeof(evt.detail), "%s", detail);

    tv_cb_push(&rec->ring, &evt);
    return seq;
}

int tv_recorder_freeze_snapshot(tv_recorder_t *rec,
                                tv_incident_snapshot_t *snapshot,
                                const char *fault_type,
                                const char *affected_task_id,
                                const char *affected_job_id,
                                uint64_t expected_deadline_us,
                                bool has_completion,
                                uint64_t actual_completion_us,
                                bool has_overrun,
                                uint64_t overrun_us) {
    if (!rec || !snapshot) return -1;
    memset(snapshot, 0, sizeof(*snapshot));

    pthread_mutex_lock(&rec->state_lock);
    uint64_t inc_num = rec->incident_counter++;
    pthread_mutex_unlock(&rec->state_lock);

    snprintf(snapshot->incident_id, sizeof(snapshot->incident_id), "QNX-TV-%04llu",
             (unsigned long long)inc_num);
    snprintf(snapshot->session_id, sizeof(snapshot->session_id), "%s", rec->session_id);
    snprintf(snapshot->target_id, sizeof(snapshot->target_id), "%s", rec->target_id);
    snprintf(snapshot->fault_type, sizeof(snapshot->fault_type), "%s",
             fault_type ? fault_type : "execution_delay");
    snprintf(snapshot->affected_task_id, sizeof(snapshot->affected_task_id), "%s",
             affected_task_id ? affected_task_id : "T-CTRL");
    if (affected_job_id) {
        snprintf(snapshot->affected_job_id, sizeof(snapshot->affected_job_id), "%s", affected_job_id);
    }

    snapshot->expected_deadline_us = expected_deadline_us;
    snapshot->has_completion = has_completion;
    snapshot->actual_completion_us = actual_completion_us;
    snapshot->has_overrun = has_overrun;
    snapshot->overrun_us = overrun_us;
    snapshot->clock_frequency_hz = rec->clock_info.cycles_per_sec;

    tv_cb_get_stats(&rec->ring, NULL, &snapshot->buffer_capacity, NULL, NULL);

    snapshot->event_count = tv_cb_snapshot(
        &rec->ring,
        snapshot->events,
        TV_SNAPSHOT_MAX_EVENTS,
        &snapshot->buffer_stored,
        &snapshot->buffer_overwritten
    );
    snapshot->finalized = true;
    return 0;
}
