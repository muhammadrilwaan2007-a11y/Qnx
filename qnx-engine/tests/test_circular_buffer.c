#include "circular_buffer.h"
#include <assert.h>
#include <stdio.h>
#include <string.h>

static void make_event(tv_event_t *evt, uint64_t seq, tv_event_type_t type, const char *task) {
    memset(evt, 0, sizeof(*evt));
    evt->sequence_number = seq;
    evt->type = type;
    evt->timestamp_us = seq * 100;
    evt->monotonic_ns = evt->timestamp_us * 1000ULL;
    snprintf(evt->task_id, sizeof(evt->task_id), "%s", task);
    snprintf(evt->session_id, sizeof(evt->session_id), "SESS-TEST");
}

int main(void) {
    tv_circular_buffer_t cb;
    assert(tv_cb_init(&cb, 4) == 0);

    for (uint64_t i = 1; i <= 6; i++) {
        tv_event_t e;
        make_event(&e, i, TV_EVT_TASK_START, "TSK-CTRL");
        bool overwrote = tv_cb_push(&cb, &e);
        if (i <= 4) {
            assert(!overwrote);
        } else {
            assert(overwrote);
        }
    }

    tv_event_t snap[8];
    size_t stored = 0;
    uint64_t overwritten = 0;
    size_t copied = tv_cb_snapshot(&cb, snap, 8, &stored, &overwritten);
    assert(copied == 4);
    assert(stored == 4);
    assert(overwritten == 2);
    /* Chronological order preserved: sequences 3, 4, 5, 6 */
    assert(snap[0].sequence_number == 3);
    assert(snap[1].sequence_number == 4);
    assert(snap[2].sequence_number == 5);
    assert(snap[3].sequence_number == 6);

    tv_event_t drained[2];
    size_t d1 = tv_cb_drain_batch(&cb, drained, 2);
    assert(d1 == 2);
    assert(drained[0].sequence_number == 3);
    assert(drained[1].sequence_number == 4);

    size_t d2 = tv_cb_drain_batch(&cb, drained, 2);
    assert(d2 == 2);
    assert(drained[0].sequence_number == 5);
    assert(drained[1].sequence_number == 6);

    tv_cb_clear(&cb);
    assert(cb.stored_count == 0);
    assert(cb.overwritten_count == 0);

    tv_cb_destroy(&cb);
    printf("test_circular_buffer: ALL PASSED\n");
    return 0;
}
