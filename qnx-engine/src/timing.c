#define _POSIX_C_SOURCE 200809L
#include "timing.h"
#include <string.h>
#include <time.h>

#ifdef __QNXNTO__
#include <sys/neutrino.h>
#include <sys/syspage.h>
#endif

uint64_t tv_read_monotonic_ns(void) {
    struct timespec ts;
    if (clock_gettime(CLOCK_MONOTONIC, &ts) != 0) {
        return 0;
    }
    return ((uint64_t)ts.tv_sec * 1000000000ULL) + (uint64_t)ts.tv_nsec;
}

uint64_t tv_read_cycles(void) {
#ifdef __QNXNTO__
    return ClockCycles();
#else
    return tv_read_monotonic_ns();
#endif
}

int tv_timing_init(tv_clock_info_t *info) {
    if (!info) return -1;
    memset(info, 0, sizeof(*info));

#ifdef __QNXNTO__
    uint64_t cps = SYSPAGE_ENTRY(qtime)->cycles_per_sec;
    if (cps > 0) {
        info->cycles_per_sec = cps;
        info->uses_qnx_clock_cycles = true;
        strncpy(info->clock_source, "QNX_ClockCycles", sizeof(info->clock_source) - 1);
    } else {
        info->cycles_per_sec = 1000000000ULL;
        info->uses_qnx_clock_cycles = false;
        strncpy(info->clock_source, "CLOCK_MONOTONIC", sizeof(info->clock_source) - 1);
    }
#else
    info->cycles_per_sec = 1000000000ULL;
    info->uses_qnx_clock_cycles = false;
    strncpy(info->clock_source, "CLOCK_MONOTONIC", sizeof(info->clock_source) - 1);
#endif

    info->start_cycles = tv_read_cycles();
    info->start_monotonic_ns = tv_read_monotonic_ns();
    return 0;
}

/* Overflow-safe conversion using quotient + remainder decomposition */
uint64_t tv_cycles_to_ns(uint64_t delta_cycles, uint64_t cycles_per_sec) {
    if (cycles_per_sec == 0) return 0;
    uint64_t sec = delta_cycles / cycles_per_sec;
    uint64_t rem = delta_cycles % cycles_per_sec;
    return (sec * 1000000000ULL) + ((rem * 1000000000ULL) / cycles_per_sec);
}

uint64_t tv_cycles_to_us(uint64_t delta_cycles, uint64_t cycles_per_sec) {
    if (cycles_per_sec == 0) return 0;
    uint64_t sec = delta_cycles / cycles_per_sec;
    uint64_t rem = delta_cycles % cycles_per_sec;
    return (sec * 1000000ULL) + ((rem * 1000000ULL) / cycles_per_sec);
}

uint64_t tv_elapsed_us(const tv_clock_info_t *info, uint64_t *out_cycles, uint64_t *out_mono_ns) {
    uint64_t mono_ns = tv_read_monotonic_ns();
    uint64_t cycles = tv_read_cycles();

    if (out_cycles) *out_cycles = cycles;
    if (out_mono_ns) *out_mono_ns = mono_ns;

    if (!info) return 0;

    if (info->uses_qnx_clock_cycles && info->cycles_per_sec > 0 && cycles >= info->start_cycles) {
        return tv_cycles_to_us(cycles - info->start_cycles, info->cycles_per_sec);
    }
    if (mono_ns >= info->start_monotonic_ns) {
        return (mono_ns - info->start_monotonic_ns) / 1000ULL;
    }
    return 0;
}

void tv_busy_work_us(const tv_clock_info_t *info, uint64_t duration_us) {
    uint64_t start_us = tv_elapsed_us(info, NULL, NULL);
    while (tv_elapsed_us(info, NULL, NULL) - start_us < duration_us) {
        /* Bounded CPU spin for deterministic workload demonstration */
    }
}
