#ifndef TIMEVAULT_PROTOCOL_H
#define TIMEVAULT_PROTOCOL_H

#include "recorder.h"
#include "task_manager.h"
#include <stddef.h>
#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

#define TV_PROTOCOL_VERSION "1.0"
#define TV_MAX_NDJSON_LINE  (256 * 1024)

int tv_proto_format_hello(char *buf, size_t buf_len,
                          const char *target_id, const char *session_id,
                          uint64_t seq, const char *auth_token,
                          const tv_clock_info_t *clock_info,
                          size_t buffer_capacity,
                          const tv_task_descriptor_t *tasks, size_t task_count);

int tv_proto_format_heartbeat(char *buf, size_t buf_len,
                              const char *target_id, const char *session_id,
                              uint64_t seq, const char *rec_state,
                              size_t stored, size_t capacity, uint64_t dropped);

int tv_proto_format_event_batch(char *buf, size_t buf_len,
                                const char *target_id, const char *session_id,
                                uint64_t seq, const tv_event_t *events, size_t count);

int tv_proto_format_incident(char *buf, size_t buf_len,
                             const char *target_id, const char *session_id,
                             uint64_t seq, const tv_incident_snapshot_t *snap);

int tv_proto_format_command_ack(char *buf, size_t buf_len,
                                const char *target_id, const char *session_id,
                                uint64_t seq, const char *command_id,
                                bool accepted, const char *rec_state, const char *message);

#ifdef __cplusplus
}
#endif

#endif /* TIMEVAULT_PROTOCOL_H */
