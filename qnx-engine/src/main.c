#define _POSIX_C_SOURCE 200809L
#include "recorder.h"
#include "deadline_monitor.h"
#include "task_manager.h"
#include "fault_injector.h"
#include "transport.h"

#include <signal.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>
#include <unistd.h>

static volatile sig_atomic_t g_keep_running = 1;

static void on_signal(int sig) {
    (void)sig;
    g_keep_running = 0;
}

static void on_incident_captured(const tv_incident_snapshot_t *snap, void *ctx) {
    tv_transport_t *tr = (tv_transport_t *)ctx;
    tv_transport_enqueue_incident(tr, snap);
}

static void print_usage(const char *prog) {
    fprintf(stderr,
            "Usage: %s --host <ip> [--port 7000] [--target-id QNX-800-NODE-01] [--token <secret>] [--fault none|priority_inversion|cpu_overload|ipc_timeout|execution_delay]\n",
            prog);
}

int main(int argc, char **argv) {
    const char *host = "192.168.122.1";
    uint16_t port = 7000;
    const char *target_id = "QNX-800-NODE-01";
    const char *token = "replace_with_local_secret";
    const char *initial_fault = "none";

    for (int i = 1; i < argc; i++) {
        if (strcmp(argv[i], "--host") == 0 && i + 1 < argc) {
            host = argv[++i];
        } else if (strcmp(argv[i], "--port") == 0 && i + 1 < argc) {
            port = (uint16_t)atoi(argv[++i]);
        } else if (strcmp(argv[i], "--target-id") == 0 && i + 1 < argc) {
            target_id = argv[++i];
        } else if (strcmp(argv[i], "--token") == 0 && i + 1 < argc) {
            token = argv[++i];
        } else if (strcmp(argv[i], "--fault") == 0 && i + 1 < argc) {
            initial_fault = argv[++i];
        } else if (strcmp(argv[i], "--help") == 0) {
            print_usage(argv[0]);
            return 0;
        }
    }

    signal(SIGINT, on_signal);
    signal(SIGTERM, on_signal);

    char session_id[TV_MAX_ID_LEN];
    snprintf(session_id, sizeof(session_id), "QNX-SES-%ld", (long)time(NULL));

    tv_recorder_t recorder;
    tv_deadline_monitor_t dm;
    tv_task_manager_t tm;
    tv_fault_injector_t fi;
    tv_transport_t transport;

    bool rec_ok = false, dm_ok = false, tm_ok = false, fi_ok = false, tr_ok = false;
    int exit_code = 1;

    if (tv_recorder_init(&recorder, target_id, session_id, TV_DEFAULT_BUFFER_CAPACITY) != 0) {
        fprintf(stderr, "Failed to initialize TimeVault recorder\n");
        goto cleanup;
    }
    rec_ok = true;

    if (tv_dm_init(&dm) != 0) {
        fprintf(stderr, "Failed to initialize deadline monitor\n");
        goto cleanup;
    }
    dm_ok = true;

    if (tv_tm_init(&tm, &recorder, &dm, on_incident_captured, &transport) != 0) {
        fprintf(stderr, "Failed to initialize task manager\n");
        goto cleanup;
    }
    tm_ok = true;

    if (tv_fi_init(&fi, &tm) != 0) {
        fprintf(stderr, "Failed to initialize fault injector\n");
        goto cleanup;
    }
    fi_ok = true;

    if (tv_transport_init(&transport, host, port, token, &recorder, &tm, &fi) != 0) {
        fprintf(stderr, "Failed to initialize transport worker\n");
        goto cleanup;
    }
    tr_ok = true;

    printf("TimeVault RT native agent starting...\n");
    printf("  Target ID     : %s\n", target_id);
    printf("  Session ID    : %s\n", session_id);
    printf("  Clock Source  : %s (%llu Hz)\n",
           recorder.clock_info.clock_source,
           (unsigned long long)recorder.clock_info.cycles_per_sec);
    printf("  Host Backend  : %s:%u\n", host, (unsigned)port);

    if (tv_transport_start(&transport) != 0) {
        fprintf(stderr, "Failed to start transport worker\n");
        goto cleanup;
    }

    if (tv_tm_start(&tm) != 0) {
        fprintf(stderr, "Failed to start real-time task threads\n");
        goto cleanup;
    }

    for (int i = 0; i < TV_TASK_COUNT; i++) {
        printf("  Task %-8s : %s\n", tm.tasks[i].id, tm.tasks[i].sched_note);
    }

    if (strcmp(initial_fault, "none") != 0) {
        struct timespec delay = { .tv_sec = 1, .tv_nsec = 0 };
        nanosleep(&delay, NULL);

        tv_fault_params_t fp;
        memset(&fp, 0, sizeof(fp));
        fp.high_priority = 60;
        fp.medium_priority = 35;
        fp.low_priority = 15;
        fp.resource_hold_us = 480;
        fp.deadline_us = 600;
        fp.competing_tasks = 5;
        fp.workload_duration_us = 860;
        fp.ipc_delay_us = 760;
        fp.extra_delay_us = 490;

        if (strcmp(initial_fault, "priority_inversion") == 0) fp.active_scenario = TV_FAULT_PRIORITY_INVERSION;
        else if (strcmp(initial_fault, "cpu_overload") == 0) fp.active_scenario = TV_FAULT_CPU_CONTENTION;
        else if (strcmp(initial_fault, "ipc_timeout") == 0) fp.active_scenario = TV_FAULT_IPC_TIMEOUT;
        else if (strcmp(initial_fault, "execution_delay") == 0) fp.active_scenario = TV_FAULT_EXECUTION_DELAY;

        char err[96] = {0};
        if (tv_fi_trigger(&fi, &fp, err, sizeof(err)) != 0) {
            fprintf(stderr, "Initial fault trigger error: %s\n", err);
        }
    }

    exit_code = 0;
    struct timespec sleep_ts = { .tv_sec = 0, .tv_nsec = 200000000L };
    while (g_keep_running) {
        nanosleep(&sleep_ts, NULL);
    }

cleanup:
    printf("\nShutting down TimeVault RT native agent...\n");
    if (fi_ok) tv_fi_destroy(&fi);
    if (tm_ok) tv_tm_destroy(&tm);
    if (tr_ok) tv_transport_destroy(&transport);
    if (dm_ok) tv_dm_destroy(&dm);
    if (rec_ok) tv_recorder_destroy(&recorder);
    return exit_code;
}
