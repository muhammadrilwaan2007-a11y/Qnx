#ifndef TIMEVAULT_FAULT_INJECTOR_H
#define TIMEVAULT_FAULT_INJECTOR_H

#include "task_manager.h"
#include <pthread.h>
#include <stdatomic.h>
#include <stdbool.h>
#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

typedef enum {
    TV_FAULT_NONE = 0,
    TV_FAULT_PRIORITY_INVERSION,
    TV_FAULT_CPU_CONTENTION,
    TV_FAULT_IPC_TIMEOUT,
    TV_FAULT_EXECUTION_DELAY
} tv_fault_scenario_t;

typedef struct {
    tv_fault_scenario_t active_scenario;
    uint32_t high_priority;
    uint32_t medium_priority;
    uint32_t low_priority;
    uint32_t resource_hold_us;
    uint32_t deadline_us;
    bool use_prio_inherit;
    uint32_t competing_tasks;
    uint32_t workload_duration_us;
    uint32_t ipc_delay_us;
    uint32_t ipc_timeout_us;
    uint32_t extra_delay_us;
} tv_fault_params_t;

typedef struct {
    tv_task_manager_t *tm;
    pthread_mutex_t lock;
    bool lock_initialized;
    atomic_bool active;
    atomic_bool cancel_requested;
    pthread_t runner_thread;
    bool runner_needs_join;
    tv_fault_scenario_t current_scenario;
    tv_fault_params_t active_params;
} tv_fault_injector_t;

int tv_fi_init(tv_fault_injector_t *fi, tv_task_manager_t *tm);
void tv_fi_destroy(tv_fault_injector_t *fi);
int tv_fi_trigger(tv_fault_injector_t *fi, const tv_fault_params_t *params, char *err_buf, size_t err_len);
void tv_fi_reset(tv_fault_injector_t *fi);

#ifdef __cplusplus
}
#endif

#endif /* TIMEVAULT_FAULT_INJECTOR_H */
