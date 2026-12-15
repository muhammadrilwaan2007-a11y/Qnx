#ifndef TIMEVAULT_RECORDER_H
#define TIMEVAULT_RECORDER_H

#include "circular_buffer.h"
#include "timing.h"
#include <stdint.h>
#include <stdbool.h>

#ifdef __cplusplus
extern "C" {
#endif

#define TV_SNAPSHOT_MAX_EVENTS 256

typedef enum {
    TV_REC_STOPPED = 0,
    TV_REC_RECORDING,
    TV_REC_PAUSED,
    TV_REC_FROZEN
} tv_recorder_state_t;

typedef struct {
    char incident_id[32];
    char session_id[TV_MAX_ID_LEN];
    char target_id[TV_MAX_ID_LEN];
    char fault_type[32];
    char affected_task_id[TV_MAX_ID_LEN];
    char affected_job_id[TV_MAX_ID_LEN];
    uint64_t expected_deadline_us;
    bool has_completion;
    uint64_t actual_completion_us;
    bool has_overrun;
    uint64_t overrun_us;
    size_t event_count;
    tv_event_t events[TV_SNAPSHOT_MAX_EVENTS];
    size_t buffer_capacity;
    size_t buffer_stored;
    uint64_t buffer_overwritten;
    uint64_t clock_frequency_hz;
    bool finalized;
} tv_incident_snapshot_t;

typedef struct {
    tv_circular_buffer_t ring;
    tv_clock_info_t clock_info;
    char target_id[TV_MAX_ID_LEN];
    char session_id[TV_MAX_ID_LEN];
    tv_recorder_state_t state;
    uint64_t seq_counter;
    uint64_t incident_counter;
    pthread_mutex_t state_lock;
} tv_recorder_t;

int tv_recorder_init(tv_recorder_t *rec, const char *target_id, const char *session_id, size_t capacity);
void tv_recorder_destroy(tv_recorder_t *rec);
void tv_recorder_set_state(tv_recorder_t *rec, tv_recorder_state_t new_state);
tv_recorder_state_t tv_recorder_get_state(tv_recorder_t *rec);
const char *tv_recorder_state_name(tv_recorder_state_t state);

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
                            const char *detail);

int tv_recorder_freeze_snapshot(tv_recorder_t *rec,
                                tv_incident_snapshot_t *snapshot,
                                const char *fault_type,
                                const char *affected_task_id,
                                const char *affected_job_id,
                                uint64_t expected_deadline_us,
                                bool has_completion,
                                uint64_t actual_completion_us,
                                bool has_overrun,
                                uint64_t overrun_us);

#ifdef __cplusplus
}
#endif

#endif /* TIMEVAULT_RECORDER_H */
