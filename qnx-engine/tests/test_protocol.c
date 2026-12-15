#include "protocol.h"
#include <assert.h>
#include <stdio.h>
#include <string.h>

int main(void) {
    char buf[32768];
    tv_clock_info_t clk;
    memset(&clk, 0, sizeof(clk));
    clk.cycles_per_sec = 2400000000ULL;
    clk.uses_qnx_clock_cycles = true;
    snprintf(clk.clock_source, sizeof(clk.clock_source), "QNX_ClockCycles");

    tv_task_descriptor_t tasks[1];
    memset(tasks, 0, sizeof(tasks));
    snprintf(tasks[0].id, sizeof(tasks[0].id), "TSK-CTRL");
    snprintf(tasks[0].name, sizeof(tasks[0].name), "Control\tLoop\n\"RT\"");
    tasks[0].priority = 60;
    tasks[0].deadline_us = 400;
    snprintf(tasks[0].sched_note, sizeof(tasks[0].sched_note), "Line1\nLine2\\end\x07");

    int n1 = tv_proto_format_hello(buf, sizeof(buf), "QNX-800-NODE-01", "SESS-1",
                                   1, "secret\"tok\\1\t\n", &clk, 4096, tasks, 1);
    assert(n1 > 0);
    assert(strstr(buf, "\"type\":\"hello\"") != NULL);
    assert(strstr(buf, "secret\\\"tok\\\\1\\t\\n") != NULL);
    assert(strstr(buf, "Line1\\nLine2\\\\end\\u0007") != NULL);
    assert(buf[n1 - 1] == '\n');

    /* Empty string & special chars in command_ack */
    int n2 = tv_proto_format_command_ack(buf, sizeof(buf), "QNX-800-NODE-01", "SESS-1",
                                         2, "", true, "recording", "");
    assert(n2 > 0 && strstr(buf, "\"commandId\":\"\"") != NULL);

    /* Event escaping: quotes, backslashes, newlines, tabs, control chars, long detail */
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
    memset(evt.detail, 'A', sizeof(evt.detail) - 1);
    evt.detail[0] = '"';
    evt.detail[1] = '\\';
    evt.detail[2] = '\n';
    evt.detail[3] = '\r';
    evt.detail[4] = '\t';
    evt.detail[5] = 0x05;

    int n3 = tv_proto_format_event_batch(buf, sizeof(buf), "QNX-800-NODE-01", "SESS-1",
                                         3, &evt, 1);
    assert(n3 > 0);
    assert(strstr(buf, "\\\"\\\\\\n\\r\\t\\u0005") != NULL);
    assert(buf[n3 - 1] == '\n');

    /* Incident escaping */
    tv_incident_snapshot_t snap;
    memset(&snap, 0, sizeof(snap));
    snprintf(snap.incident_id, sizeof(snap.incident_id), "INC-\"1\"");
    snprintf(snap.fault_type, sizeof(snap.fault_type), "execution_delay");
    snprintf(snap.affected_task_id, sizeof(snap.affected_task_id), "T-CTRL");
    snprintf(snap.affected_job_id, sizeof(snap.affected_job_id), "J\\7");
    snap.expected_deadline_us = 600;
    snap.event_count = 1;
    snap.events[0] = evt;

    int n4 = tv_proto_format_incident(buf, sizeof(buf), "QNX-1", "SESS-1", 4, &snap);
    assert(n4 > 0 && strstr(buf, "\"id\":\"INC-\\\"1\\\"\"") != NULL);

    printf("test_protocol: ALL PASSED\n");
    return 0;
}
