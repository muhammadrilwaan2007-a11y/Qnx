#include "circular_buffer.h"
#include "recorder.h"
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
        bool no_overwrite = tv_cb_push(&cb, &e);
        if (i <= 4) assert(no_overwrite);
        else assert(!no_overwrite);
    }

    tv_event_t snap[8];
    size_t stored = 0;
    uint64_t overwritten = 0;
    size_t copied = tv_cb_snapshot(&cb, snap, 8, &stored, &overwritten);
    assert(copied == 4 && stored == 4 && overwritten == 2);
    assert(snap[0].sequence_number == 3 && snap[3].sequence_number == 6);

    tv_event_t drained[2];
    assert(tv_cb_drain_batch(&cb, drained, 2) == 2);
    assert(drained[0].sequence_number == 3 && drained[1].sequence_number == 4);
    assert(tv_cb_drain_batch(&cb, drained, 2) == 2);
    assert(drained[0].sequence_number == 5 && drained[1].sequence_number == 6);

    /* Non-destructive drain: historical events 3..6 remain in snapshot */
    assert(tv_cb_snapshot(&cb, snap, 8, &stored, &overwritten) == 4);
    assert(snap[0].sequence_number == 3 && snap[3].sequence_number == 6);

    /* Failed TX retry + wraparound accounting + generation safety */
    tv_cb_clear(&cb);
    for (uint64_t i = 1; i <= 4; i++) {
        tv_event_t e;
        make_event(&e, i, TV_EVT_TASK_START, "TSK-CTRL");
        assert(tv_cb_push(&cb, &e));
    }
    uint64_t start_idx = 0, gen = 0, skipped = 0;
    tv_event_t peeked[4];
    size_t p1 = tv_cb_peek_tx_batch(&cb, peeked, 2, &start_idx, &gen, &skipped);
    assert(p1 == 2 && skipped == 0 && peeked[0].sequence_number == 1);

    /* Simulate TCP send failure -> do NOT commit -> push 3 more (overwrites seq 1..3) */
    for (uint64_t i = 5; i <= 7; i++) {
        tv_event_t e;
        make_event(&e, i, TV_EVT_TASK_START, "TSK-CTRL");
        assert(!tv_cb_push(&cb, &e));
    }
    size_t p2 = tv_cb_peek_tx_batch(&cb, peeked, 4, &start_idx, &gen, &skipped);
    assert(p2 == 4 && peeked[0].sequence_number == 4);
    uint64_t ov_now = 0, tx_drop = 0;
    tv_cb_get_stats(&cb, NULL, NULL, &ov_now, &tx_drop);
    assert(ov_now == 3 && tx_drop == 3);

    /* Generation mismatch after tv_cb_clear must ignore stale commit */
    uint64_t old_gen = gen;
    tv_cb_clear(&cb);
    tv_event_t post_clear;
    make_event(&post_clear, 99, TV_EVT_TASK_START, "TSK-CTRL");
    assert(tv_cb_push(&cb, &post_clear));
    tv_cb_commit_tx(&cb, start_idx, old_gen, p2); /* stale generation: ignored */
    assert(tv_cb_peek_tx_batch(&cb, peeked, 4, &start_idx, &gen, &skipped) == 1);
    assert(peeked[0].sequence_number == 99);
    tv_cb_commit_tx(&cb, start_idx, gen, 1);

    tv_cb_destroy(&cb);

    /* Phase 1 Task 2 regression test: push 20 events, transmit 15, freeze incident snapshot */
    tv_recorder_t rec;
    assert(tv_recorder_init(&rec, "QNX-TEST-01", "SESS-SNAP", 64) == 0);
    tv_recorder_set_state(&rec, TV_REC_RECORDING);

    for (int i = 1; i <= 20; i++) {
        uint64_t seq = tv_recorder_record(&rec, TV_EVT_TASK_START, "T-CTRL", "J-20", 50,
                                          NULL, NULL, NULL, 100, true, 600, 1000, true,
                                          "Historical execution event");
        assert(seq == (uint64_t)i);
    }

    tv_event_t tx_batch[15];
    uint64_t tx_start = 0, tx_gen = 0;
    size_t tx_peeked = tv_cb_peek_tx_batch(&rec.ring, tx_batch, 15, &tx_start, &tx_gen, NULL);
    assert(tx_peeked == 15);
    tv_cb_commit_tx(&rec.ring, tx_start, tx_gen, tx_peeked);

    tv_incident_snapshot_t inc_snap;
    assert(tv_recorder_freeze_snapshot(&rec, &inc_snap, "execution_delay", "T-CTRL", "J-20",
                                       600, true, 750, true, 150) == 0);
    assert(inc_snap.event_count == 20);
    assert(inc_snap.events[0].sequence_number == 1);
    assert(inc_snap.events[14].sequence_number == 15);
    assert(inc_snap.events[19].sequence_number == 20);

    tv_recorder_destroy(&rec);
    printf("test_circular_buffer: ALL PASSED\n");
    return 0;
}
