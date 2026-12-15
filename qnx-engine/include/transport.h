#ifndef TIMEVAULT_TRANSPORT_H
#define TIMEVAULT_TRANSPORT_H

#include "recorder.h"
#include "task_manager.h"
#include "fault_injector.h"
#include <pthread.h>
#include <stdatomic.h>
#include <stdbool.h>
#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

#define TV_INCIDENT_QUEUE_CAP 16
#define TV_INCIDENT_DEDUP_CAP 32

typedef struct {
    char host[128];
    uint16_t port;
    char auth_token[128];
    uint32_t reconnect_base_ms;
    tv_recorder_t *recorder;
    tv_task_manager_t *task_manager;
    tv_fault_injector_t *fault_injector;

    int sock_fd;
    atomic_bool running;
    atomic_bool connected;
    bool worker_started;
    bool queue_lock_initialized;
    uint64_t tx_seq;
    uint64_t dropped_batches;
    uint64_t dropped_incidents;

    tv_incident_snapshot_t incident_queue[TV_INCIDENT_QUEUE_CAP];
    size_t inc_head;
    size_t inc_tail;
    size_t inc_count;

    char recent_incident_ids[TV_INCIDENT_DEDUP_CAP][32];
    size_t recent_inc_pos;

    pthread_mutex_t queue_lock;
    pthread_t worker_thread;
} tv_transport_t;

int tv_transport_init(tv_transport_t *tr,
                      const char *host,
                      uint16_t port,
                      const char *auth_token,
                      tv_recorder_t *rec,
                      tv_task_manager_t *tm,
                      tv_fault_injector_t *fi);

int tv_transport_start(tv_transport_t *tr);
void tv_transport_stop(tv_transport_t *tr);
void tv_transport_destroy(tv_transport_t *tr);
bool tv_transport_enqueue_incident(tv_transport_t *tr, const tv_incident_snapshot_t *snap);

#ifdef __cplusplus
}
#endif

#endif /* TIMEVAULT_TRANSPORT_H */
