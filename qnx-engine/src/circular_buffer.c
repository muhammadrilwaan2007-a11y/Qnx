#define _POSIX_C_SOURCE 200809L
#include "circular_buffer.h"
#include <stdlib.h>
#include <string.h>

int tv_cb_init(tv_circular_buffer_t *cb, size_t capacity) {
    if (!cb || capacity == 0) return -1;
    memset(cb, 0, sizeof(*cb));

    cb->events = (tv_event_t *)calloc(capacity, sizeof(tv_event_t));
    if (!cb->events) return -1;

    cb->capacity = capacity;
    cb->write_pos = 0;
    cb->read_pos = 0;
    cb->stored_count = 0;
    cb->overwritten_count = 0;
    cb->total_inserted = 0;
    cb->tx_acked_index = 0;
    cb->tx_dropped_overwritten = 0;
    cb->generation = 1;
    cb->prio_inherit_enabled = false;

    pthread_mutexattr_t attr;
    if (pthread_mutexattr_init(&attr) == 0) {
#ifdef PTHREAD_PRIO_INHERIT
        if (pthread_mutexattr_setprotocol(&attr, PTHREAD_PRIO_INHERIT) == 0) {
            cb->prio_inherit_enabled = true;
        }
#endif
        if (pthread_mutex_init(&cb->lock, &attr) != 0) {
            pthread_mutexattr_destroy(&attr);
            free(cb->events);
            cb->events = NULL;
            return -1;
        }
        pthread_mutexattr_destroy(&attr);
    } else {
        if (pthread_mutex_init(&cb->lock, NULL) != 0) {
            free(cb->events);
            cb->events = NULL;
            return -1;
        }
    }

    return 0;
}

void tv_cb_destroy(tv_circular_buffer_t *cb) {
    if (!cb) return;
    pthread_mutex_destroy(&cb->lock);
    free(cb->events);
    cb->events = NULL;
    cb->capacity = 0;
}

void tv_cb_clear(tv_circular_buffer_t *cb) {
    if (!cb) return;
    pthread_mutex_lock(&cb->lock);
    cb->write_pos = 0;
    cb->read_pos = 0;
    cb->stored_count = 0;
    cb->overwritten_count = 0;
    cb->total_inserted = 0;
    cb->tx_acked_index = 0;
    cb->tx_dropped_overwritten = 0;
    cb->generation += 1;
    pthread_mutex_unlock(&cb->lock);
}

bool tv_cb_push(tv_circular_buffer_t *cb, const tv_event_t *evt) {
    if (!cb || !cb->events || !evt) return false;

    bool overwritten = false;
    pthread_mutex_lock(&cb->lock);

    cb->events[cb->write_pos] = *evt;
    cb->write_pos = (cb->write_pos + 1) % cb->capacity;
    cb->total_inserted += 1;

    if (cb->stored_count == cb->capacity) {
        cb->read_pos = (cb->read_pos + 1) % cb->capacity;
        cb->overwritten_count += 1;
        overwritten = true;

        uint64_t oldest_avail = cb->total_inserted - (uint64_t)cb->capacity;
        if (cb->tx_acked_index < oldest_avail) {
            cb->tx_dropped_overwritten += (oldest_avail - cb->tx_acked_index);
            cb->tx_acked_index = oldest_avail;
        }
    } else {
        cb->stored_count += 1;
    }

    pthread_mutex_unlock(&cb->lock);
    return !overwritten;
}

size_t tv_cb_peek_tx_batch(tv_circular_buffer_t *cb,
                           tv_event_t *out_events,
                           size_t max_events,
                           uint64_t *out_start_index,
                           uint64_t *out_generation,
                           uint64_t *out_skipped_overwritten) {
    if (!cb || !cb->events || !out_events || max_events == 0) return 0;

    pthread_mutex_lock(&cb->lock);

    uint64_t oldest_avail = cb->total_inserted > (uint64_t)cb->capacity
        ? cb->total_inserted - (uint64_t)cb->capacity
        : 0ULL;

    uint64_t skipped = 0;
    if (cb->tx_acked_index < oldest_avail) {
        skipped = oldest_avail - cb->tx_acked_index;
        cb->tx_dropped_overwritten += skipped;
        cb->tx_acked_index = oldest_avail;
    }

    uint64_t avail = cb->total_inserted > cb->tx_acked_index
        ? cb->total_inserted - cb->tx_acked_index
        : 0ULL;
    size_t count = avail < (uint64_t)max_events ? (size_t)avail : max_events;

    for (size_t i = 0; i < count; i++) {
        size_t phys_idx = (size_t)((cb->tx_acked_index + (uint64_t)i) % (uint64_t)cb->capacity);
        out_events[i] = cb->events[phys_idx];
    }

    if (out_start_index) *out_start_index = cb->tx_acked_index;
    if (out_generation) *out_generation = cb->generation;
    if (out_skipped_overwritten) *out_skipped_overwritten = skipped;

    pthread_mutex_unlock(&cb->lock);
    return count;
}

void tv_cb_commit_tx(tv_circular_buffer_t *cb, uint64_t start_index, uint64_t generation, size_t count) {
    if (!cb || !cb->events || count == 0) return;

    pthread_mutex_lock(&cb->lock);
    if (generation != cb->generation) {
        /* Buffer was cleared since peek; ignore stale commit */
        pthread_mutex_unlock(&cb->lock);
        return;
    }

    uint64_t new_ack = start_index + (uint64_t)count;
    if (new_ack > cb->total_inserted) {
        new_ack = cb->total_inserted;
    }
    uint64_t oldest_avail = cb->total_inserted > (uint64_t)cb->capacity
        ? cb->total_inserted - (uint64_t)cb->capacity
        : 0ULL;
    if (new_ack < oldest_avail) {
        new_ack = oldest_avail;
    }
    if (new_ack > cb->tx_acked_index) {
        cb->tx_acked_index = new_ack;
    }
    pthread_mutex_unlock(&cb->lock);
}

size_t tv_cb_drain_batch(tv_circular_buffer_t *cb, tv_event_t *out_events, size_t max_events) {
    uint64_t start_idx = 0;
    uint64_t gen = 0;
    size_t count = tv_cb_peek_tx_batch(cb, out_events, max_events, &start_idx, &gen, NULL);
    if (count > 0) {
        tv_cb_commit_tx(cb, start_idx, gen, count);
    }
    return count;
}

size_t tv_cb_snapshot(tv_circular_buffer_t *cb, tv_event_t *out_events, size_t max_events,
                      size_t *out_stored, uint64_t *out_overwritten) {
    if (!cb || !cb->events || !out_events || max_events == 0) return 0;

    pthread_mutex_lock(&cb->lock);
    size_t total = cb->stored_count;
    size_t copy_count = total < max_events ? total : max_events;
    size_t skip = total - copy_count;
    size_t start_idx = (cb->read_pos + skip) % cb->capacity;

    for (size_t i = 0; i < copy_count; i++) {
        size_t idx = (start_idx + i) % cb->capacity;
        out_events[i] = cb->events[idx];
    }

    if (out_stored) *out_stored = total;
    if (out_overwritten) *out_overwritten = cb->overwritten_count;
    pthread_mutex_unlock(&cb->lock);

    return copy_count;
}

void tv_cb_get_stats(tv_circular_buffer_t *cb,
                     size_t *out_stored,
                     size_t *out_capacity,
                     uint64_t *out_overwritten,
                     uint64_t *out_tx_dropped) {
    if (!cb) return;
    pthread_mutex_lock(&cb->lock);
    if (out_stored) *out_stored = cb->stored_count;
    if (out_capacity) *out_capacity = cb->capacity;
    if (out_overwritten) *out_overwritten = cb->overwritten_count;
    if (out_tx_dropped) *out_tx_dropped = cb->tx_dropped_overwritten;
    pthread_mutex_unlock(&cb->lock);
}
