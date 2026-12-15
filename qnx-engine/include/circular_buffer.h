#ifndef TIMEVAULT_CIRCULAR_BUFFER_H
#define TIMEVAULT_CIRCULAR_BUFFER_H

#include "event.h"
#include <pthread.h>
#include <stddef.h>
#include <stdint.h>
#include <stdbool.h>

#ifdef __cplusplus
extern "C" {
#endif

#ifndef TV_DEFAULT_BUFFER_CAPACITY
#define TV_DEFAULT_BUFFER_CAPACITY 4096
#endif

typedef struct {
    tv_event_t *events;
    size_t capacity;
    size_t write_pos;
    size_t read_pos;
    size_t stored_count;
    uint64_t overwritten_count;
    uint64_t total_inserted;
    pthread_mutex_t lock;
    bool prio_inherit_enabled;
} tv_circular_buffer_t;

int tv_cb_init(tv_circular_buffer_t *cb, size_t capacity);
void tv_cb_destroy(tv_circular_buffer_t *cb);
void tv_cb_clear(tv_circular_buffer_t *cb);
bool tv_cb_push(tv_circular_buffer_t *cb, const tv_event_t *evt);
size_t tv_cb_drain_batch(tv_circular_buffer_t *cb, tv_event_t *out_events, size_t max_events);
size_t tv_cb_snapshot(tv_circular_buffer_t *cb, tv_event_t *out_events, size_t max_events,
                      size_t *out_stored, uint64_t *out_overwritten);

#ifdef __cplusplus
}
#endif

#endif /* TIMEVAULT_CIRCULAR_BUFFER_H */
