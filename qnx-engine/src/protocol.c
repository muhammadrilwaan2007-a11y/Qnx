#define _POSIX_C_SOURCE 200809L
#include "protocol.h"
#include <stdarg.h>
#include <stdio.h>
#include <string.h>

static int append_fmt(char *buf, size_t len, size_t *pos, const char *fmt, ...) {
    if (!buf || !pos || *pos >= len) return -1;
    va_list args;
    va_start(args, fmt);
    int written = vsnprintf(buf + *pos, len - *pos, fmt, args);
    va_end(args);
    if (written < 0 || (size_t)written >= len - *pos) return -1;
    *pos += (size_t)written;
    return 0;
}

/* Complete RFC 8259 JSON string escaping (returns -1 on buffer exhaustion) */
static int append_json_escaped(char *dst, size_t dst_len, size_t *pos, const char *src) {
    if (!dst || !pos || *pos >= dst_len) return -1;
    if (!src) {
        dst[*pos] = '\0';
        return 0;
    }

    for (size_t i = 0; src[i] != '\0'; i++) {
        unsigned char c = (unsigned char)src[i];
        const char *esc = NULL;
        switch (c) {
            case '"':  esc = "\\\""; break;
            case '\\': esc = "\\\\"; break;
            case '\b': esc = "\\b";  break;
            case '\f': esc = "\\f";  break;
            case '\n': esc = "\\n";  break;
            case '\r': esc = "\\r";  break;
            case '\t': esc = "\\t";  break;
            default:   break;
        }

        if (esc) {
            if (*pos + 2 >= dst_len) return -1;
            dst[(*pos)++] = esc[0];
            dst[(*pos)++] = esc[1];
        } else if (c < 0x20) {
            if (*pos + 6 >= dst_len) return -1;
            if (append_fmt(dst, dst_len, pos, "\\u%04x", (unsigned)c) != 0) return -1;
        } else {
            if (*pos + 1 >= dst_len) return -1;
            dst[(*pos)++] = (char)c;
        }
    }

    dst[*pos] = '\0';
    return 0;
}

static int append_json_string_field(char *buf, size_t len, size_t *pos, const char *val) {
    return append_json_escaped(buf, len, pos, val ? val : "");
}

static int append_event_json(char *buf, size_t len, size_t *pos, const tv_event_t *ev) {
    if (append_fmt(buf, len, pos,
                   "{\"id\":\"QNX-%llu\",\"sequenceNumber\":%llu,\"sessionId\":\"",
                   (unsigned long long)ev->sequence_number,
                   (unsigned long long)ev->sequence_number) != 0) return -1;
    if (append_json_string_field(buf, len, pos, ev->session_id) != 0) return -1;

    if (append_fmt(buf, len, pos, "\",\"taskId\":\"") != 0) return -1;
    if (append_json_string_field(buf, len, pos, ev->task_id) != 0) return -1;

    if (ev->job_id[0]) {
        if (append_fmt(buf, len, pos, "\",\"jobId\":\"") != 0) return -1;
        if (append_json_string_field(buf, len, pos, ev->job_id) != 0) return -1;
    }

    if (append_fmt(buf, len, pos,
                   "\",\"timestampUs\":%llu,\"monotonicNs\":%llu,\"cycleCount\":%llu,\"type\":\"%s\",\"priority\":%u",
                   (unsigned long long)ev->timestamp_us,
                   (unsigned long long)ev->monotonic_ns,
                   (unsigned long long)ev->cycle_count,
                   tv_event_type_name(ev->type),
                   (unsigned)ev->priority) != 0) return -1;

    if (ev->has_duration) {
        if (append_fmt(buf, len, pos, ",\"durationUs\":%llu",
                       (unsigned long long)ev->duration_us) != 0) return -1;
    }
    if (ev->has_deadline) {
        if (append_fmt(buf, len, pos, ",\"relativeDeadlineUs\":%llu,\"absoluteDeadlineUs\":%llu",
                       (unsigned long long)ev->relative_deadline_us,
                       (unsigned long long)ev->absolute_deadline_us) != 0) return -1;
    }
    if (ev->resource_id[0]) {
        if (append_fmt(buf, len, pos, ",\"resourceId\":\"") != 0) return -1;
        if (append_json_string_field(buf, len, pos, ev->resource_id) != 0) return -1;
        if (append_fmt(buf, len, pos, "\"") != 0) return -1;
    }
    if (ev->channel_id[0]) {
        if (append_fmt(buf, len, pos, ",\"channelId\":\"") != 0) return -1;
        if (append_json_string_field(buf, len, pos, ev->channel_id) != 0) return -1;
        if (append_fmt(buf, len, pos, "\"") != 0) return -1;
    }
    if (ev->fault_id[0]) {
        if (append_fmt(buf, len, pos, ",\"faultId\":\"") != 0) return -1;
        if (append_json_string_field(buf, len, pos, ev->fault_id) != 0) return -1;
        if (append_fmt(buf, len, pos, "\"") != 0) return -1;
    }
    if (ev->detail[0]) {
        if (append_fmt(buf, len, pos, ",\"detail\":\"") != 0) return -1;
        if (append_json_string_field(buf, len, pos, ev->detail) != 0) return -1;
        if (append_fmt(buf, len, pos, "\"") != 0) return -1;
    }
    if (append_fmt(buf, len, pos, ",\"source\":\"qnx\"}") != 0) return -1;
    return 0;
}

int tv_proto_format_hello(char *buf, size_t buf_len,
                          const char *target_id, const char *session_id,
                          uint64_t seq, const char *auth_token,
                          const tv_clock_info_t *clock_info,
                          size_t buffer_capacity,
                          const tv_task_descriptor_t *tasks, size_t task_count) {
    size_t pos = 0;
    if (append_fmt(buf, buf_len, &pos, "{\"protocolVersion\":\"%s\",\"type\":\"hello\",\"targetId\":\"", TV_PROTOCOL_VERSION) != 0) return -1;
    if (append_json_string_field(buf, buf_len, &pos, target_id) != 0) return -1;
    if (append_fmt(buf, buf_len, &pos, "\",\"sessionId\":\"") != 0) return -1;
    if (append_json_string_field(buf, buf_len, &pos, session_id) != 0) return -1;
    if (append_fmt(buf, buf_len, &pos, "\",\"sequenceNumber\":%llu,\"payload\":{\"token\":\"", (unsigned long long)seq) != 0) return -1;
    if (append_json_string_field(buf, buf_len, &pos, auth_token) != 0) return -1;
    if (append_fmt(buf, buf_len, &pos,
                   "\",\"osVersion\":\"QNX Neutrino 8.0.0\",\"architecture\":\"x86_64\",\"clockFrequency\":%llu,\"bufferCapacity\":%zu,\"capabilities\":[\"ClockCycles\",\"CLOCK_MONOTONIC\",\"MsgSend\",\"PTHREAD_PRIO_INHERIT\",\"circular_buffer\"],\"tasks\":[",
                   (unsigned long long)(clock_info ? clock_info->cycles_per_sec : 0ULL),
                   buffer_capacity) != 0) return -1;

    for (size_t i = 0; i < task_count; i++) {
        if (i > 0 && append_fmt(buf, buf_len, &pos, ",") != 0) return -1;
        if (append_fmt(buf, buf_len, &pos, "{\"id\":\"") != 0) return -1;
        if (append_json_string_field(buf, buf_len, &pos, tasks[i].id) != 0) return -1;
        if (append_fmt(buf, buf_len, &pos, "\",\"name\":\"") != 0) return -1;
        if (append_json_string_field(buf, buf_len, &pos, tasks[i].name) != 0) return -1;
        if (append_fmt(buf, buf_len, &pos, "\",\"priority\":%d,\"deadlineUs\":%llu,\"description\":\"",
                       tasks[i].priority, (unsigned long long)tasks[i].deadline_us) != 0) return -1;
        if (append_json_string_field(buf, buf_len, &pos, tasks[i].sched_note) != 0) return -1;
        if (append_fmt(buf, buf_len, &pos, "\"}") != 0) return -1;
    }

    if (append_fmt(buf, buf_len, &pos, "]}}\n") != 0) return -1;
    return (int)pos;
}

int tv_proto_format_heartbeat(char *buf, size_t buf_len,
                              const char *target_id, const char *session_id,
                              uint64_t seq, const char *rec_state,
                              size_t stored, size_t capacity, uint64_t dropped) {
    size_t pos = 0;
    if (append_fmt(buf, buf_len, &pos, "{\"protocolVersion\":\"%s\",\"type\":\"heartbeat\",\"targetId\":\"", TV_PROTOCOL_VERSION) != 0) return -1;
    if (append_json_string_field(buf, buf_len, &pos, target_id) != 0) return -1;
    if (append_fmt(buf, buf_len, &pos, "\",\"sessionId\":\"") != 0) return -1;
    if (append_json_string_field(buf, buf_len, &pos, session_id) != 0) return -1;
    if (append_fmt(buf, buf_len, &pos, "\",\"sequenceNumber\":%llu,\"payload\":{\"recordingState\":\"", (unsigned long long)seq) != 0) return -1;
    if (append_json_string_field(buf, buf_len, &pos, rec_state ? rec_state : "stopped") != 0) return -1;
    if (append_fmt(buf, buf_len, &pos,
                   "\",\"bufferStored\":%zu,\"bufferCapacity\":%zu,\"droppedEvents\":%llu}}\n",
                   stored, capacity, (unsigned long long)dropped) != 0) return -1;
    return (int)pos;
}

int tv_proto_format_event_batch(char *buf, size_t buf_len,
                                const char *target_id, const char *session_id,
                                uint64_t seq, const tv_event_t *events, size_t count) {
    size_t pos = 0;
    if (append_fmt(buf, buf_len, &pos, "{\"protocolVersion\":\"%s\",\"type\":\"event_batch\",\"targetId\":\"", TV_PROTOCOL_VERSION) != 0) return -1;
    if (append_json_string_field(buf, buf_len, &pos, target_id) != 0) return -1;
    if (append_fmt(buf, buf_len, &pos, "\",\"sessionId\":\"") != 0) return -1;
    if (append_json_string_field(buf, buf_len, &pos, session_id) != 0) return -1;
    if (append_fmt(buf, buf_len, &pos,
                   "\",\"sequenceNumber\":%llu,\"payload\":{\"nativeDeadlineDetection\":true,\"events\":[",
                   (unsigned long long)seq) != 0) return -1;

    for (size_t i = 0; i < count; i++) {
        if (i > 0 && append_fmt(buf, buf_len, &pos, ",") != 0) return -1;
        if (append_event_json(buf, buf_len, &pos, &events[i]) != 0) return -1;
    }

    if (append_fmt(buf, buf_len, &pos, "]}}\n") != 0) return -1;
    return (int)pos;
}

int tv_proto_format_incident(char *buf, size_t buf_len,
                             const char *target_id, const char *session_id,
                             uint64_t seq, const tv_incident_snapshot_t *snap) {
    if (!snap) return -1;
    size_t pos = 0;
    if (append_fmt(buf, buf_len, &pos, "{\"protocolVersion\":\"%s\",\"type\":\"incident\",\"targetId\":\"", TV_PROTOCOL_VERSION) != 0) return -1;
    if (append_json_string_field(buf, buf_len, &pos, target_id) != 0) return -1;
    if (append_fmt(buf, buf_len, &pos, "\",\"sessionId\":\"") != 0) return -1;
    if (append_json_string_field(buf, buf_len, &pos, session_id) != 0) return -1;
    if (append_fmt(buf, buf_len, &pos, "\",\"sequenceNumber\":%llu,\"payload\":{\"id\":\"", (unsigned long long)seq) != 0) return -1;
    if (append_json_string_field(buf, buf_len, &pos, snap->incident_id) != 0) return -1;
    if (append_fmt(buf, buf_len, &pos, "\",\"faultType\":\"") != 0) return -1;
    if (append_json_string_field(buf, buf_len, &pos, snap->fault_type) != 0) return -1;
    if (append_fmt(buf, buf_len, &pos, "\",\"affectedTaskId\":\"") != 0) return -1;
    if (append_json_string_field(buf, buf_len, &pos, snap->affected_task_id) != 0) return -1;
    if (append_fmt(buf, buf_len, &pos, "\",\"affectedJobId\":\"") != 0) return -1;
    if (append_json_string_field(buf, buf_len, &pos, snap->affected_job_id) != 0) return -1;
    if (append_fmt(buf, buf_len, &pos, "\",\"expectedDeadlineUs\":%llu,",
                   (unsigned long long)snap->expected_deadline_us) != 0) return -1;

    if (snap->has_completion) {
        if (append_fmt(buf, buf_len, &pos, "\"actualCompletionUs\":%llu,",
                       (unsigned long long)snap->actual_completion_us) != 0) return -1;
    } else {
        if (append_fmt(buf, buf_len, &pos, "\"actualCompletionUs\":null,") != 0) return -1;
    }

    if (snap->has_overrun) {
        if (append_fmt(buf, buf_len, &pos, "\"overrunUs\":%llu,",
                       (unsigned long long)snap->overrun_us) != 0) return -1;
    } else {
        if (append_fmt(buf, buf_len, &pos, "\"overrunUs\":null,") != 0) return -1;
    }

    if (append_fmt(buf, buf_len, &pos,
                   "\"overflowStats\":{\"capacity\":%zu,\"storedEvents\":%zu,\"overwrittenEvents\":%llu},\"clockInfo\":{\"cyclesPerSec\":%llu,\"clockSource\":\"QNX_ClockCycles\"},\"events\":[",
                   snap->buffer_capacity, snap->buffer_stored,
                   (unsigned long long)snap->buffer_overwritten,
                   (unsigned long long)snap->clock_frequency_hz) != 0) {
        return -1;
    }

    for (size_t i = 0; i < snap->event_count; i++) {
        if (i > 0 && append_fmt(buf, buf_len, &pos, ",") != 0) return -1;
        if (append_event_json(buf, buf_len, &pos, &snap->events[i]) != 0) return -1;
    }

    if (append_fmt(buf, buf_len, &pos, "]}}\n") != 0) return -1;
    return (int)pos;
}

int tv_proto_format_command_ack(char *buf, size_t buf_len,
                                const char *target_id, const char *session_id,
                                uint64_t seq, const char *command_id,
                                bool accepted, const char *rec_state, const char *message) {
    size_t pos = 0;
    if (append_fmt(buf, buf_len, &pos, "{\"protocolVersion\":\"%s\",\"type\":\"command_ack\",\"targetId\":\"", TV_PROTOCOL_VERSION) != 0) return -1;
    if (append_json_string_field(buf, buf_len, &pos, target_id) != 0) return -1;
    if (append_fmt(buf, buf_len, &pos, "\",\"sessionId\":\"") != 0) return -1;
    if (append_json_string_field(buf, buf_len, &pos, session_id) != 0) return -1;
    if (append_fmt(buf, buf_len, &pos, "\",\"sequenceNumber\":%llu,\"payload\":{\"commandId\":\"", (unsigned long long)seq) != 0) return -1;
    if (append_json_string_field(buf, buf_len, &pos, command_id) != 0) return -1;
    if (append_fmt(buf, buf_len, &pos, "\",\"accepted\":%s,\"recordingState\":\"",
                   accepted ? "true" : "false") != 0) return -1;
    if (append_json_string_field(buf, buf_len, &pos, rec_state ? rec_state : "stopped") != 0) return -1;
    if (append_fmt(buf, buf_len, &pos, "\",\"message\":\"") != 0) return -1;
    if (append_json_string_field(buf, buf_len, &pos, message) != 0) return -1;
    if (append_fmt(buf, buf_len, &pos, "\"}}\n") != 0) return -1;
    return (int)pos;
}
