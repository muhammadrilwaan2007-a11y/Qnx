#include "recorder.h"
#include "deadline_monitor.h"
#include "task_manager.h"
#include "fault_injector.h"
#include "transport.h"
#include <assert.h>
#include <stdio.h>
#include <string.h>

int main(void) {
    tv_recorder_t rec;
    tv_deadline_monitor_t dm;
    tv_task_manager_t tm;
    tv_fault_injector_t fi;
    tv_transport_t tr;

    assert(tv_recorder_init(&rec, "QNX-LIFE-01", "SESS-LIFE", 128) == 0);
    assert(tv_dm_init(&dm) == 0);
    assert(tv_tm_init(&tm, &rec, &dm, NULL, NULL) == 0);
    assert(tv_fi_init(&fi, &tm) == 0);
    assert(tv_transport_init(&tr, "127.0.0.1", 0, "tok", &rec, &tm, &fi) == 0);

    /* Calling stop/destroy before start must not join invalid threads */
    tv_tm_stop(&tm);
    tv_transport_stop(&tr);

    /* Start and cleanly shutdown task manager */
    assert(tv_tm_start(&tm) == 0);
    tv_fault_params_t fp;
    memset(&fp, 0, sizeof(fp));
    fp.active_scenario = TV_FAULT_EXECUTION_DELAY;
    fp.deadline_us = 600;
    fp.extra_delay_us = 200;
    char err[64] = {0};
    assert(tv_fi_trigger(&fi, &fp, err, sizeof(err)) == 0);

    /* Destroy in strict reverse dependency order: fi joins runner BEFORE tm/rec destroy */
    tv_fi_destroy(&fi);
    tv_tm_destroy(&tm);
    tv_transport_destroy(&tr);
    tv_dm_destroy(&dm);
    tv_recorder_destroy(&rec);

    printf("test_lifecycle: ALL PASSED\n");
    return 0;
}
