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
    cb->prio_inherit_enabled = false;

    pthread_mutexattr_t attr;
    if (pthread_mutexattr_init(&attr) == 0) {
#ifdef PTHREAD_PRIO_INHERIT
        if (pthread_mutexattr_setprotocol(&attr, PTHREAD_PRIO_INHERIT) == 0) {
            cb->prio_inherit_enabled = true;
        }
#endif
        pthread_mutex_init(&cb->lock, &attr);
        pthread_mutexattr_destroy(&attr);
    } else {
        pthread_mutex_init(&cb->lock, NULL);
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
    } else {
        cb->stored_count += 1;
    }

    pthread_mutex_unlock(&cb->lock);
    return !overwritten;
}

size_t tv_cb_drain_batch(tv_circular_buffer_t *cb, tv_event_t *out_events, size_t max_events) {
    if (!cb || !cb->events || !out_events || max_events == 0) return 0;

    pthread_mutex_lock(&cb->lock);
    size_t count = cb->stored_count < max_events ? cb->stored_count : max_events;
    for (size_t i = 0; i < count; i++) {
        out_events[i] = cb->events[cb->read_pos];
        cb->read_pos = (cb->read_pos + 1) % cb->capacity;
        cb->stored_count -= 1;
    }
    pthread_mutex_unlock(&cb->lock);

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
