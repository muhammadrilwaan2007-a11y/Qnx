#include "protocol.h"
#include <assert.h>
#include <stdio.h>
#include <string.h>

int main(void) {
    char buf[16384];
    tv_clock_info_t clk;
    memset(&clk, 0, sizeof(clk));
    clk.cycles_per_sec = 2400000000ULL;
    clk.uses_qnx_clock_cycles = true;
    snprintf(clk.clock_source, sizeof(clk.clock_source), "QNX_ClockCycles");

    tv_task_descriptor_t tasks[1];
    memset(tasks, 0, sizeof(tasks));
    snprintf(tasks[0].task_id, sizeof(tasks[0].task_id), "TSK-CTRL");
    snprintf(tasks[0].name, sizeof(tasks[0].name), "Control Loop");
    tasks[0].priority = 60;
    tasks[0].deadline_us = 400;
    snprintf(tasks[0].color, sizeof(tasks[0].color), "#F56835");
    snprintf(tasks[0].description, sizeof(tasks[0].description), "Control task");

    int n1 = tv_proto_format_hello(buf, sizeof(buf), "QNX-800-NODE-01", "SESS-1",
                                   1, "secret-tok", &clk, 4096, tasks, 1);
    assert(n1 > 0);
    assert(strstr(buf, "\"kind\":\"hello\"") != NULL);
    assert(strstr(buf, "\"protocolVersion\":\"1.0\"") != NULL);
    assert(buf[n1 - 1] == '\n');

    int n2 = tv_proto_format_heartbeat(buf, sizeof(buf), "QNX-800-NODE-01", "SESS-1",
                                       2, "recording", 12, 4096, 0);
    assert(n2 > 0);
    assert(strstr(buf, "\"kind\":\"heartbeat\"") != NULL);
    assert(strstr(buf, "\"recordingState\":\"recording\"") != NULL);

    tv_event_t evt;
    memset(&evt, 0, sizeof(evt));
    evt.sequence_number = 7;
    evt.monotonic_ns = 1234567;
    evt.timestamp_us = 1234;
    evt.cycle_count = 2962960;
    evt.type = TV_EVT_DEADLINE_MISS;
    evt.priority = 60;
    evt.has_deadline = true;
    evt.relative_deadline_us = 400;
    snprintf(evt.task_id, sizeof(evt.task_id), "TSK-CTRL");
    snprintf(evt.job_id, sizeof(evt.job_id), "J7");
    snprintf(evt.detail, sizeof(evt.detail), "Quoted \"test\" detail\\path");

    int n3 = tv_proto_format_event_batch(buf, sizeof(buf), "QNX-800-NODE-01", "SESS-1",
                                         3, &evt, 1);
    assert(n3 > 0);
    assert(strstr(buf, "\"kind\":\"event_batch\"") != NULL);
    assert(strstr(buf, "\"DEADLINE_MISS\"") != NULL);
    assert(strstr(buf, "\\\"test\\\"") != NULL);

    printf("test_protocol: ALL PASSED\n");
    return 0;
}
