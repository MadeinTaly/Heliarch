#include "core.h"
#include <cassert>
#include <cmath>
#include <cstdio>

// Order of the treatments in the profile.
enum { TR_CYANO, TR_DINO };

static bool near(float a, float b) { return std::fabs(a - b) < 0.01f; }

int main() {
  // civil dates round trip
  long d = civilDays(2026, 12, 13); int y, m, dd; civilFromDays(d, y, m, dd);
  assert(y == 2026 && m == 12 && dd == 13 && civilDays(1970, 1, 1) == 0 && civilDays(2024, 3, 1) - civilDays(2024, 2, 28) == 2);
  assert(cycleDay(d, d) == 1 && cycleDay(d, d + 3) == 4 && cycleDay(d, d - 5) == 1);

  // acclimation: start factor on day one, 100% from the last day on
  assert(near(accFactor(4, 30, 1), 0.3f) && near(accFactor(4, 30, 28), 1) && near(accFactor(4, 30, 40), 1));
  assert(near(accFactor(4, 30, 15), 0.3f + 0.7f * 14 / 27));

  // cyano: 3 dark days, 4 of recovery, 2 h cut fading to 0
  assert(trFactor(TR_CYANO, 3) == 0 && near(trFactor(TR_CYANO, 4), 0) && near(trFactor(TR_CYANO, 7), 1) && trPhase(TR_CYANO, 8) == TR_DONE);
  assert(trCutSec(TR_CYANO, 3) == 0 && trCutSec(TR_CYANO, 4) == 7200 && trCutSec(TR_CYANO, 7) == 0);
  // dino: recovery 50 -> 100 in 7 days, 4 h cut
  assert(near(trFactor(TR_DINO, 4), 0.5f) && near(trFactor(TR_DINO, 10), 1) && trCutSec(TR_DINO, 4) == 14400 && trPhase(TR_DINO, 11) == TR_DONE);

  // resuming: paused days do not count
  assert(cycleDay(resumeStart(101, 105, 115), 115) == 5 && resumeStart(0, 0, 200) == 200 && resumeStart(101, 0, 115) == 101);

  // light window: moonlight is not day
  uint32_t d0, len; litWindow(DEFAULT_STEPS, DEFAULT_N, d0, len);
  assert(d0 >= 34200 && d0 < 34500 && d0 + len > 71000 && d0 + len <= 73800);
  // without a cut the warp is the identity; with 2 h sunrise is one hour later and sunset one earlier
  assert(warpSec(40000, d0, len, 0) == 40000);
  uint32_t cut = 7200;
  assert(bright(scheduleAt(DEFAULT_STEPS, DEFAULT_N, warpSec(d0 + 1800, d0, len, cut))) < 10);
  assert(bright(scheduleAt(DEFAULT_STEPS, DEFAULT_N, warpSec(d0 + len - 1800, d0, len, cut))) < 10);
  assert(warpSec(d0 + 3600, d0, len, cut) == d0 && warpSec(d0 + len - 3600 - 1, d0, len, cut) >= d0 + len - 2);
  assert(warpSec(3 * 3600, d0, len, cut) == 3 * 3600);
  assert((long)warpSec(d0 + len / 2, d0, len, cut) - (long)(d0 + len / 2) < 2);
  Step moonlit[] = {{32400, 36000, {20, 100, 80}, {20, 100, 80}}, {68400, 50400, {0, 4, 2}, {0, 4, 2}}};
  litWindow(moonlit, 2, d0, len);
  assert(d0 == 32400 && len == 36000);
  // window across midnight
  Step night[] = {{79200, 14400, {50, 50, 50}, {50, 50, 50}}, {7200, 72000, {0, 0, 0}, {0, 0, 0}}};
  litWindow(night, 2, d0, len);
  assert(d0 == 79200 && len == 14400 && warpSec(79200 + 1000, d0, len, 7200) == 79140);
  puts("test_exp ok");
}
