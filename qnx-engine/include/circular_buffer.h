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

    /* Separate non-destructive TCP transmit cursor (logical monotonic index + reset generation) */
    uint64_t tx_acked_index;
    uint64_t tx_dropped_overwritten;
    uint64_t generation;

    pthread_mutex_t lock;
    bool prio_inherit_enabled;
} tv_circular_buffer_t;

int tv_cb_init(tv_circular_buffer_t *cb, size_t capacity);
void tv_cb_destroy(tv_circular_buffer_t *cb);
void tv_cb_clear(tv_circular_buffer_t *cb);

/* Returns true if inserted without overwriting an older retained event, false on wraparound overwrite */
bool tv_cb_push(tv_circular_buffer_t *cb, const tv_event_t *evt);

/* Non-destructive transmit peek + generation-checked explicit commit */
size_t tv_cb_peek_tx_batch(tv_circular_buffer_t *cb,
                           tv_event_t *out_events,
                           size_t max_events,
                           uint64_t *out_start_index,
                           uint64_t *out_generation,
                           uint64_t *out_skipped_overwritten);
void tv_cb_commit_tx(tv_circular_buffer_t *cb, uint64_t start_index, uint64_t generation, size_t count);

/* Convenience helper: peeks and commits transmit cursor while keeping ring history intact */
size_t tv_cb_drain_batch(tv_circular_buffer_t *cb, tv_event_t *out_events, size_t max_events);

/* Copies up to max_events newest retained events in chronological order without modifying ring */
size_t tv_cb_snapshot(tv_circular_buffer_t *cb, tv_event_t *out_events, size_t max_events,
                      size_t *out_stored, uint64_t *out_overwritten);

void tv_cb_get_stats(tv_circular_buffer_t *cb,
                     size_t *out_stored,
                     size_t *out_capacity,
                     uint64_t *out_overwritten,
                     uint64_t *out_tx_dropped);

#ifdef __cplusplus
}
#endif

#endif /* TIMEVAULT_CIRCULAR_BUFFER_H */
