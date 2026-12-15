#define _POSIX_C_SOURCE 200809L
#include "transport.h"
#include "protocol.h"
#include <arpa/inet.h>
#include <errno.h>
#include <netdb.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/select.h>
#include <sys/socket.h>
#include <time.h>
#include <unistd.h>

static int send_all(int fd, const char *data, size_t len) {
    size_t sent = 0;
    while (sent < len) {
        ssize_t n = send(fd, data + sent, len - sent, 0);
        if (n < 0) {
            if (errno == EINTR) continue;
            return -1;
        }
        if (n == 0) return -1;
        sent += (size_t)n;
    }
    return 0;
}

static int connect_host_tcp(const char *host, uint16_t port) {
    struct addrinfo hints;
    struct addrinfo *res = NULL;
    char port_str[16];
    memset(&hints, 0, sizeof(hints));
    hints.ai_family = AF_UNSPEC;
    hints.ai_socktype = SOCK_STREAM;
    snprintf(port_str, sizeof(port_str), "%u", (unsigned)port);

    if (getaddrinfo(host, port_str, &hints, &res) != 0) {
        return -1;
    }

    int fd = -1;
    for (struct addrinfo *rp = res; rp != NULL; rp = rp->ai_next) {
        fd = socket(rp->ai_family, rp->ai_socktype, rp->ai_protocol);
        if (fd < 0) continue;
        if (connect(fd, rp->ai_addr, rp->ai_addrlen) == 0) {
            break;
        }
        close(fd);
        fd = -1;
    }
    freeaddrinfo(res);
    return fd;
}

static void handle_inbound_command(tv_transport_t *tr, const char *line) {
    char cmd_id[64] = {0};
    const char *id_pos = strstr(line, "\"commandId\":\"");
    if (id_pos) {
        id_pos += 13;
        size_t i = 0;
        while (id_pos[i] && id_pos[i] != '"' && i + 1 < sizeof(cmd_id)) {
            cmd_id[i] = id_pos[i];
            i++;
        }
    }

    bool accepted = true;
    const char *msg = "Executed";
    if (strstr(line, "\"action\":\"pause_recording\"")) {
        tv_recorder_set_state(tr->recorder, TV_REC_PAUSED);
        tv_recorder_record(tr->recorder, TV_EVT_RECORDER_PAUSED, "T-WDOG", NULL, 63,
                           NULL, NULL, NULL, 0, false, 0, 0, false, "Recorder paused by host");
    } else if (strstr(line, "\"action\":\"start_recording\"")) {
        tv_recorder_set_state(tr->recorder, TV_REC_RECORDING);
        tv_recorder_record(tr->recorder, TV_EVT_RECORDER_STARTED, "T-WDOG", NULL, 63,
                           NULL, NULL, NULL, 0, false, 0, 0, false, "Recorder started by host");
    } else if (strstr(line, "\"action\":\"stop_recording\"")) {
        tv_recorder_set_state(tr->recorder, TV_REC_STOPPED);
        tv_recorder_record(tr->recorder, TV_EVT_RECORDER_STOPPED, "T-WDOG", NULL, 63,
                           NULL, NULL, NULL, 0, false, 0, 0, false, "Recorder stopped by host");
    } else if (strstr(line, "\"action\":\"reset_recording\"")) {
        tv_cb_clear(&tr->recorder->ring);
        tv_dm_reset(tr->task_manager->deadline_monitor);
        tv_recorder_set_state(tr->recorder, TV_REC_RECORDING);
    } else if (strstr(line, "\"action\":\"reset_fault\"")) {
        tv_fi_reset(tr->fault_injector);
    } else if (strstr(line, "\"action\":\"inject_fault\"")) {
        tv_fault_params_t fp;
        memset(&fp, 0, sizeof(fp));
        fp.high_priority = 60;
        fp.medium_priority = 35;
        fp.low_priority = 15;
        fp.resource_hold_us = 450;
        fp.deadline_us = 600;
        fp.competing_tasks = 5;
        fp.workload_duration_us = 860;
        fp.ipc_delay_us = 760;
        fp.extra_delay_us = 490;
        if (strstr(line, "cpu_overload")) fp.active_scenario = TV_FAULT_CPU_CONTENTION;
        else if (strstr(line, "ipc_timeout")) fp.active_scenario = TV_FAULT_IPC_TIMEOUT;
        else if (strstr(line, "execution_delay")) fp.active_scenario = TV_FAULT_EXECUTION_DELAY;
        else fp.active_scenario = TV_FAULT_PRIORITY_INVERSION;

        char err[96] = {0};
        if (tv_fi_trigger(tr->fault_injector, &fp, err, sizeof(err)) != 0) {
            accepted = false;
            msg = err[0] ? err : "Fault injection failed";
        }
    }

    char ack_buf[1024];
    int n = tv_proto_format_command_ack(
        ack_buf, sizeof(ack_buf),
        tr->recorder->target_id, tr->recorder->session_id,
        tr->tx_seq++, cmd_id, accepted,
        tv_recorder_state_name(tv_recorder_get_state(tr->recorder)),
        msg
    );
    if (n > 0 && tr->sock_fd >= 0) {
        send_all(tr->sock_fd, ack_buf, (size_t)n);
    }
}

static bool is_duplicate_incident_locked(const tv_transport_t *tr, const char *incident_id) {
    if (!incident_id || !incident_id[0]) return false;

    for (size_t i = 0; i < tr->inc_count; i++) {
        size_t idx = (tr->inc_head + i) % TV_INCIDENT_QUEUE_CAP;
        if (strcmp(tr->incident_queue[idx].incident_id, incident_id) == 0) {
            return true;
        }
    }
    for (size_t i = 0; i < TV_INCIDENT_DEDUP_CAP; i++) {
        if (tr->recent_incident_ids[i][0] &&
            strcmp(tr->recent_incident_ids[i], incident_id) == 0) {
            return true;
        }
    }
    return false;
}

static void record_sent_incident_id_locked(tv_transport_t *tr, const char *incident_id) {
    if (!incident_id || !incident_id[0]) return;
    snprintf(tr->recent_incident_ids[tr->recent_inc_pos],
             sizeof(tr->recent_incident_ids[tr->recent_inc_pos]), "%s", incident_id);
    tr->recent_inc_pos = (tr->recent_inc_pos + 1) % TV_INCIDENT_DEDUP_CAP;
}

static void *transport_worker_fn(void *arg) {
    tv_transport_t *tr = (tv_transport_t *)arg;
    char *tx_buf = (char *)malloc(TV_MAX_NDJSON_LINE);
    tv_event_t batch[32];
    char rx_accum[4096];
    size_t rx_len = 0;
    if (!tx_buf) return NULL;

    uint32_t backoff_ms = tr->reconnect_base_ms;
    uint64_t ticks = 0;

    while (atomic_load(&tr->running)) {
        if (tr->sock_fd < 0) {
            rx_len = 0;
            tr->sock_fd = connect_host_tcp(tr->host, tr->port);
            if (tr->sock_fd < 0) {
                struct timespec wait_ts = {
                    .tv_sec = backoff_ms / 1000,
                    .tv_nsec = (long)((backoff_ms % 1000) * 1000000L)
                };
                nanosleep(&wait_ts, NULL);
                backoff_ms = backoff_ms < 8000 ? backoff_ms * 2 : 8000;
                continue;
            }

            atomic_store(&tr->connected, true);
            backoff_ms = tr->reconnect_base_ms;

            size_t cap = 0;
            tv_cb_get_stats(&tr->recorder->ring, NULL, &cap, NULL, NULL);

            int hn = tv_proto_format_hello(
                tx_buf, TV_MAX_NDJSON_LINE,
                tr->recorder->target_id, tr->recorder->session_id,
                tr->tx_seq++, tr->auth_token,
                &tr->recorder->clock_info,
                cap,
                tr->task_manager->tasks, TV_TASK_COUNT
            );
            if (hn <= 0 || send_all(tr->sock_fd, tx_buf, (size_t)hn) != 0) {
                close(tr->sock_fd);
                tr->sock_fd = -1;
                atomic_store(&tr->connected, false);
                continue;
            }
        }

        /* 1. Prioritize incident snapshot delivery (peek first, pop ONLY after send_all succeeds) */
        while (atomic_load(&tr->running) && atomic_load(&tr->connected)) {
            tv_incident_snapshot_t snap;
            bool has_snap = false;
            pthread_mutex_lock(&tr->queue_lock);
            if (tr->inc_count > 0) {
                snap = tr->incident_queue[tr->inc_head];
                has_snap = true;
            }
            pthread_mutex_unlock(&tr->queue_lock);

            if (!has_snap) break;
            int in = tv_proto_format_incident(
                tx_buf, TV_MAX_NDJSON_LINE,
                tr->recorder->target_id, tr->recorder->session_id,
                tr->tx_seq++, &snap
            );
            if (in <= 0) {
                pthread_mutex_lock(&tr->queue_lock);
                if (tr->inc_count > 0 &&
                    strcmp(tr->incident_queue[tr->inc_head].incident_id, snap.incident_id) == 0) {
                    tr->inc_head = (tr->inc_head + 1) % TV_INCIDENT_QUEUE_CAP;
                    tr->inc_count--;
                }
                tr->dropped_incidents++;
                pthread_mutex_unlock(&tr->queue_lock);
                continue;
            }

            if (send_all(tr->sock_fd, tx_buf, (size_t)in) != 0) {
                close(tr->sock_fd);
                tr->sock_fd = -1;
                atomic_store(&tr->connected, false);
                break;
            }

            pthread_mutex_lock(&tr->queue_lock);
            if (tr->inc_count > 0 &&
                strcmp(tr->incident_queue[tr->inc_head].incident_id, snap.incident_id) == 0) {
                tr->inc_head = (tr->inc_head + 1) % TV_INCIDENT_QUEUE_CAP;
                tr->inc_count--;
            }
            record_sent_incident_id_locked(tr, snap.incident_id);
            pthread_mutex_unlock(&tr->queue_lock);
        }

        if (!atomic_load(&tr->connected)) continue;

        /* 2. Non-destructive event batch peek + generation-checked commit ONLY on send_all success */
        uint64_t batch_start_idx = 0;
        uint64_t batch_gen = 0;
        uint64_t skipped_overwritten = 0;
        size_t peeked = tv_cb_peek_tx_batch(
            &tr->recorder->ring,
            batch,
            32,
            &batch_start_idx,
            &batch_gen,
            &skipped_overwritten
        );
        if (peeked > 0) {
            size_t send_count = peeked;
            int bn = tv_proto_format_event_batch(
                tx_buf, TV_MAX_NDJSON_LINE,
                tr->recorder->target_id, tr->recorder->session_id,
                tr->tx_seq++, batch, send_count
            );
            while (bn <= 0 && send_count > 1) {
                send_count /= 2;
                bn = tv_proto_format_event_batch(
                    tx_buf, TV_MAX_NDJSON_LINE,
                    tr->recorder->target_id, tr->recorder->session_id,
                    tr->tx_seq++, batch, send_count
                );
            }

            if (bn <= 0) {
                tv_cb_commit_tx(&tr->recorder->ring, batch_start_idx, batch_gen, 1);
                tr->dropped_batches++;
            } else if (send_all(tr->sock_fd, tx_buf, (size_t)bn) != 0) {
                close(tr->sock_fd);
                tr->sock_fd = -1;
                atomic_store(&tr->connected, false);
                continue;
            } else {
                tv_cb_commit_tx(&tr->recorder->ring, batch_start_idx, batch_gen, send_count);
            }
        }

        /* 3. Periodic heartbeat every ~1s using mutex-protected ring stats */
        if ((ticks % 20) == 0) {
            size_t stored = 0;
            size_t capacity = 0;
            uint64_t overwritten = 0;
            uint64_t tx_dropped = 0;
            tv_cb_get_stats(&tr->recorder->ring, &stored, &capacity, &overwritten, &tx_dropped);

            int hbn = tv_proto_format_heartbeat(
                tx_buf, TV_MAX_NDJSON_LINE,
                tr->recorder->target_id, tr->recorder->session_id,
                tr->tx_seq++,
                tv_recorder_state_name(tv_recorder_get_state(tr->recorder)),
                stored,
                capacity,
                tx_dropped + tr->dropped_batches
            );
            if (hbn > 0 && send_all(tr->sock_fd, tx_buf, (size_t)hbn) != 0) {
                close(tr->sock_fd);
                tr->sock_fd = -1;
                atomic_store(&tr->connected, false);
                continue;
            }
        }

        /* 4. Non-blocking NDJSON line-framed poll for inbound commands from host backend */
        fd_set rfds;
        FD_ZERO(&rfds);
        FD_SET(tr->sock_fd, &rfds);
        struct timeval tv = { .tv_sec = 0, .tv_usec = 50000 };
        int sel = select(tr->sock_fd + 1, &rfds, NULL, NULL, &tv);
        if (sel > 0 && FD_ISSET(tr->sock_fd, &rfds)) {
            if (rx_len >= sizeof(rx_accum) - 1) {
                rx_len = 0;
            }
            ssize_t r = recv(tr->sock_fd, rx_accum + rx_len, sizeof(rx_accum) - 1 - rx_len, 0);
            if (r <= 0) {
                close(tr->sock_fd);
                tr->sock_fd = -1;
                atomic_store(&tr->connected, false);
                continue;
            }
            rx_len += (size_t)r;
            rx_accum[rx_len] = '\0';

            char *line_start = rx_accum;
            char *nl = NULL;
            while ((nl = strchr(line_start, '\n')) != NULL) {
                *nl = '\0';
                if (strstr(line_start, "\"type\":\"command\"")) {
                    handle_inbound_command(tr, line_start);
                }
                line_start = nl + 1;
            }
            size_t rem = strlen(line_start);
            if (rem > 0) {
                memmove(rx_accum, line_start, rem);
            }
            rx_len = rem;
        }

        ticks++;
    }

    if (tr->sock_fd >= 0) {
        close(tr->sock_fd);
        tr->sock_fd = -1;
    }
    atomic_store(&tr->connected, false);
    free(tx_buf);
    return NULL;
}

int tv_transport_init(tv_transport_t *tr,
                      const char *host,
                      uint16_t port,
                      const char *auth_token,
                      tv_recorder_t *rec,
                      tv_task_manager_t *tm,
                      tv_fault_injector_t *fi) {
    if (!tr || !host || !auth_token || !rec || !tm || !fi) return -1;
    memset(tr, 0, sizeof(*tr));
    snprintf(tr->host, sizeof(tr->host), "%s", host);
    tr->port = port;
    snprintf(tr->auth_token, sizeof(tr->auth_token), "%s", auth_token);
    tr->reconnect_base_ms = 500;
    tr->recorder = rec;
    tr->task_manager = tm;
    tr->fault_injector = fi;
    tr->sock_fd = -1;
    tr->tx_seq = 1;
    atomic_init(&tr->running, false);
    atomic_init(&tr->connected, false);
    tr->worker_started = false;
    if (pthread_mutex_init(&tr->queue_lock, NULL) != 0) {
        return -1;
    }
    tr->queue_lock_initialized = true;
    return 0;
}

int tv_transport_start(tv_transport_t *tr) {
    if (!tr || !tr->queue_lock_initialized || tr->worker_started) return -1;
    atomic_store(&tr->running, true);
    if (pthread_create(&tr->worker_thread, NULL, transport_worker_fn, tr) != 0) {
        atomic_store(&tr->running, false);
        return -1;
    }
    tr->worker_started = true;
    return 0;
}

void tv_transport_stop(tv_transport_t *tr) {
    if (!tr) return;
    atomic_store(&tr->running, false);
    if (tr->worker_started) {
        pthread_join(tr->worker_thread, NULL);
        tr->worker_started = false;
    }
    if (tr->sock_fd >= 0) {
        close(tr->sock_fd);
        tr->sock_fd = -1;
    }
    atomic_store(&tr->connected, false);
}

void tv_transport_destroy(tv_transport_t *tr) {
    if (!tr) return;
    tv_transport_stop(tr);
    if (tr->queue_lock_initialized) {
        pthread_mutex_destroy(&tr->queue_lock);
        tr->queue_lock_initialized = false;
    }
}

bool tv_transport_enqueue_incident(tv_transport_t *tr, const tv_incident_snapshot_t *snap) {
    if (!tr || !tr->queue_lock_initialized || !snap) return false;
    bool enqueued = false;
    pthread_mutex_lock(&tr->queue_lock);
    if (is_duplicate_incident_locked(tr, snap->incident_id)) {
        pthread_mutex_unlock(&tr->queue_lock);
        return false;
    }
    if (tr->inc_count < TV_INCIDENT_QUEUE_CAP) {
        tr->incident_queue[tr->inc_tail] = *snap;
        tr->inc_tail = (tr->inc_tail + 1) % TV_INCIDENT_QUEUE_CAP;
        tr->inc_count++;
        enqueued = true;
    } else {
        tr->dropped_incidents++;
    }
    pthread_mutex_unlock(&tr->queue_lock);
    return enqueued;
}
