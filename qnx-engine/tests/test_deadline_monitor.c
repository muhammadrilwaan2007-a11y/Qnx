#include "deadline_monitor.h"
#include <assert.h>
#include <stdio.h>
#include <string.h>

static int incident_callbacks = 0;
static tv_incident_snapshot_t last_snap;

static void on_incident_cb(const tv_incident_snapshot_t *snap, void *ctx) {
    (void)ctx;
    incident_callbacks++;
    memcpy(&last_snap, snap, sizeof(*snap));
}

int main(void) {
    tv_recorder_t rec;
    tv_deadline_monitor_t dm;
    assert(tv_recorder_init(&rec, "QNX-TEST-01", "SESS-DM", 128) == 0);
    tv_recorder_set_state(&rec, TV_REC_RECORDING);
    assert(tv_dm_init(&dm) == 0);

    /* 1. On-time & exact-at-deadline jobs */
    assert(tv_dm_register_release(&dm, "TSK-CTRL", "J1", 1000, 400, 60) == 0);
    assert(!tv_dm_report_complete(&dm, &rec, "TSK-CTRL", "J1", 1400,
                                  "execution_delay", on_incident_cb, NULL));
    assert(incident_callbacks == 0);

    /* 2. Late completion job */
    assert(tv_dm_register_release(&dm, "TSK-CTRL", "J2", 2000, 400, 60) == 0);
    bool missed2 = tv_dm_report_complete(&dm, &rec, "TSK-CTRL", "J2", 2650,
                                         "priority_inversion", on_incident_cb, NULL);
    assert(missed2 && incident_callbacks == 1 && last_snap.overrun_us == 250);

    /* 3. Unfinished job past deadline followed by eventual late completion (no duplicate incident) */
    tv_dm_reset(&dm);
    assert(tv_dm_register_release(&dm, "TSK-IPC", "J3", 3000, 500, 45) == 0);
    assert(tv_dm_check_unfinished(&dm, &rec, 3700, on_incident_cb, NULL) == 1);
    assert(incident_callbacks == 2 && !last_snap.has_completion);

    assert(tv_dm_report_complete(&dm, &rec, "TSK-IPC", "J3", 3900,
                                 "execution_delay", on_incident_cb, NULL));
    assert(incident_callbacks == 2); /* duplicate incident prevented */
    tv_dm_stats_t stats;
    tv_dm_get_stats(&dm, &stats);
    assert(stats.active_jobs == 0 && stats.timed_out_jobs == 0 && stats.late_completions == 1);

    /* 4. > 32 concurrent ACTIVE jobs: must NOT silently evict active jobs */
    tv_dm_reset(&dm);
    for (int i = 0; i < TV_MAX_TRACKED_JOBS; i++) {
        char jid[32];
        snprintf(jid, sizeof(jid), "J-ACT-%d", i);
        assert(tv_dm_register_release(&dm, "TSK-CTRL", jid, (uint64_t)(1000 + i), 5000, 50) == 0);
    }
    int rc_overflow = tv_dm_register_release(&dm, "TSK-CTRL", "J-ACT-33", 2000, 5000, 50);
    assert(rc_overflow == TV_DM_ERR_TABLE_FULL);
    tv_dm_get_stats(&dm, &stats);
    assert(stats.active_jobs == TV_MAX_TRACKED_JOBS);
    assert(stats.table_overflows == 1);
    assert(stats.dropped_active_registrations == 1);
    /* Active job #0 must still be intact */
    assert(!tv_dm_report_complete(&dm, &rec, "TSK-CTRL", "J-ACT-0", 1500,
                                  "execution_delay", NULL, NULL));

    /* 5. > 32 TIMED-OUT jobs: recycles oldest timed-out slot safely without permanent lockup */
    tv_dm_reset(&dm);
    for (int i = 0; i < TV_MAX_TRACKED_JOBS; i++) {
        char jid[32];
        snprintf(jid, sizeof(jid), "J-TO-%d", i);
        assert(tv_dm_register_release(&dm, "TSK-CTRL", jid, (uint64_t)(1000 + i * 10), 200, 50) == 0);
    }
    assert(tv_dm_check_unfinished(&dm, &rec, 5000, NULL, NULL) == TV_MAX_TRACKED_JOBS);

    int rc33 = tv_dm_register_release(&dm, "TSK-CTRL", "J-NEW-33", 6000, 400, 50);
    assert(rc33 == 1);
    tv_dm_get_stats(&dm, &stats);
    assert(stats.table_overflows == 1 && stats.retired_timed_out_jobs == 1 && stats.active_jobs == 1);
    assert(!tv_dm_report_complete(&dm, &rec, "TSK-CTRL", "J-NEW-33", 6300,
                                  "execution_delay", NULL, NULL));

    assert(tv_dm_retire_stale(&dm, 10000, 4000) == TV_MAX_TRACKED_JOBS - 1);
    tv_dm_get_stats(&dm, &stats);
    assert(stats.timed_out_jobs == 0);

    /* 6. uint64_t arithmetic overflow saturation guard */
    tv_dm_reset(&dm);
    assert(tv_dm_register_release(&dm, "TSK-CTRL", "J-MAX", UINT64_MAX - 10ULL, 500ULL, 60) == 0);
    assert(dm.jobs[0].absolute_deadline_us == UINT64_MAX);
    assert(!tv_dm_report_complete(&dm, &rec, "TSK-CTRL", "J-MAX", UINT64_MAX,
                                  "execution_delay", NULL, NULL));

    tv_dm_destroy(&dm);
    tv_recorder_destroy(&rec);
    printf("test_deadline_monitor: ALL PASSED\n");
    return 0;
}
