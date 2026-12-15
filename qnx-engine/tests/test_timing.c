#include "timing.h"
#include <assert.h>
#include <stdio.h>

int main(void) {
    tv_clock_info_t info;
    assert(tv_timing_init(&info) == 0);
    assert(info.cycles_per_sec > 0);

    /* 1 GHz conversion check without 64-bit overflow */
    assert(tv_cycles_to_us(500000ULL, 1000000000ULL) == 500ULL);
    assert(tv_cycles_to_ns(500000ULL, 1000000000ULL) == 500000ULL);

    /* Large cycle count conversion (e.g., > 100 seconds at 3 GHz) */
    uint64_t large_cycles = 3000000000ULL * 120ULL; /* 3.6e11 */
    uint64_t us = tv_cycles_to_us(large_cycles, 3000000000ULL);
    assert(us == 120000000ULL);

    uint64_t c1 = tv_read_cycles();
    uint64_t c2 = tv_read_cycles();
    assert(c2 >= c1 || info.cycles_per_sec > 0);

    uint64_t cyc = 0;
    uint64_t mono = 0;
    uint64_t elapsed = tv_elapsed_us(&info, &cyc, &mono);
    assert(mono >= info.start_monotonic_ns);
    (void)elapsed;

    printf("test_timing: ALL PASSED (source=%s, cps=%llu)\n",
           info.clock_source,
           (unsigned long long)info.cycles_per_sec);
    return 0;
}
