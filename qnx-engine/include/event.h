#ifndef TIMEVAULT_EVENT_H
#define TIMEVAULT_EVENT_H

#include <stdint.h>
#include <stdbool.h>

#ifdef __cplusplus
extern "C" {
#endif

#define TV_MAX_ID_LEN       32
#define TV_MAX_DETAIL_LEN   96
#define TV_MAX_RELATED_IDS  4

typedef enum {
    TV_EVT_TASK_RELEASE = 0,
    TV_EVT_TASK_START,
    TV_EVT_TASK_COMPLETE,
    TV_EVT_TASK_BLOCKED,
    TV_EVT_TASK_RESUMED,
    TV_EVT_IPC_SEND,
    TV_EVT_IPC_RECEIVE,
    TV_EVT_IPC_REPLY,
    TV_EVT_IPC_TIMEOUT,
    TV_EVT_MUTEX_WAIT,
    TV_EVT_MUTEX_ACQUIRED,
    TV_EVT_MUTEX_RELEASED,
    TV_EVT_DEADLINE_MISS,
    TV_EVT_WATCHDOG_TIMEOUT,
    TV_EVT_FAULT_INJECTED,
    TV_EVT_INCIDENT_CAPTURED,
    TV_EVT_RECORDER_STARTED,
    TV_EVT_RECORDER_PAUSED,
    TV_EVT_RECORDER_STOPPED,
    TV_EVT_BUFFER_OVERFLOW
} tv_event_type_t;

/* Compact fixed-size native event structure (no heap allocations in critical path) */
typedef struct {
    uint64_t sequence_number;
    uint64_t monotonic_ns;
    uint64_t timestamp_us;
    uint64_t cycle_count;
    uint64_t duration_us;
    uint64_t relative_deadline_us;
    uint64_t absolute_deadline_us;
    tv_event_type_t type;
    uint8_t priority;
    bool has_duration;
    bool has_deadline;
    char session_id[TV_MAX_ID_LEN];
    char task_id[TV_MAX_ID_LEN];
    char job_id[TV_MAX_ID_LEN];
    char resource_id[TV_MAX_ID_LEN];
    char channel_id[TV_MAX_ID_LEN];
    char fault_id[TV_MAX_ID_LEN];
    uint64_t related_seq[TV_MAX_RELATED_IDS];
    uint8_t related_count;
    char detail[TV_MAX_DETAIL_LEN];
} tv_event_t;

const char *tv_event_type_name(tv_event_type_t type);

#ifdef __cplusplus
}
#endif

#endif /* TIMEVAULT_EVENT_H */
