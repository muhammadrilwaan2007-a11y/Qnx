#ifndef TIMEVAULT_TIMING_H
#define TIMEVAULT_TIMING_H

#include <stdint.h>
#include <stdbool.h>

#ifdef __cplusplus
extern "C" {
#endif

typedef struct {
    uint64_t cycles_per_sec;
    uint64_t start_cycles;
    uint64_t start_monotonic_ns;
    bool uses_qnx_clock_cycles;
    char clock_source[32];
} tv_clock_info_t;

int tv_timing_init(tv_clock_info_t *info);
uint64_t tv_read_cycles(void);
uint64_t tv_read_monotonic_ns(void);
uint64_t tv_elapsed_us(const tv_clock_info_t *info, uint64_t *out_cycles, uint64_t *out_mono_ns);
uint64_t tv_cycles_to_ns(uint64_t delta_cycles, uint64_t cycles_per_sec);
uint64_t tv_cycles_to_us(uint64_t delta_cycles, uint64_t cycles_per_sec);
void tv_busy_work_us(const tv_clock_info_t *info, uint64_t duration_us);

#ifdef __cplusplus
}
#endif

#endif /* TIMEVAULT_TIMING_H */
