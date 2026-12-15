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
    assert(tv_recorder_init(&rec, "QNX-TEST-01", "SESS-DM", 64) == 0);
    tv_recorder_set_state(&rec, TV_REC_RECORDING);
    assert(tv_dm_init(&dm) == 0);

    /* On-time job */
    tv_dm_register_release(&dm, "TSK-CTRL", "J1", 1000, 400, 60);
    tv_recorder_record(&rec, TV_EVT_TASK_START, "TSK-CTRL", "J1", 60,
                       NULL, NULL, NULL, 0, false, 400, 1400, true, "start J1");
    bool missed1 = tv_dm_report_complete(&dm, &rec, "TSK-CTRL", "J1", 1300,
                                         "execution_delay", on_incident_cb, NULL);
    assert(!missed1);
    assert(incident_callbacks == 0);

    /* Late completion job */
    tv_dm_register_release(&dm, "TSK-CTRL", "J2", 2000, 400, 60);
    tv_recorder_record(&rec, TV_EVT_TASK_START, "TSK-CTRL", "J2", 60,
                       NULL, NULL, NULL, 0, false, 400, 2400, true, "start J2");
    bool missed2 = tv_dm_report_complete(&dm, &rec, "TSK-CTRL", "J2", 2650,
                                         "priority_inversion", on_incident_cb, NULL);
    assert(missed2);
    assert(incident_callbacks == 1);
    assert(last_snap.has_completion);
    assert(last_snap.has_overrun);
    assert(last_snap.overrun_us == 250);
    assert(last_snap.finalized);

    /* Reset recorder from FROZEN back to RECORDING and check unfinished past deadline */
    tv_dm_reset(&dm);
    tv_recorder_set_state(&rec, TV_REC_RECORDING);
    tv_dm_register_release(&dm, "TSK-IPC", "J3", 3000, 500, 45);
    size_t overdue = tv_dm_check_unfinished(&dm, &rec, 3700, on_incident_cb, NULL);
    assert(overdue == 1);
    assert(incident_callbacks == 2);
    assert(!last_snap.has_completion);

    tv_dm_destroy(&dm);
    tv_recorder_destroy(&rec);
    printf("test_deadline_monitor: ALL PASSED\n");
    return 0;
}
