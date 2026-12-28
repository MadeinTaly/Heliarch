#include "seasons.h"
#include <cassert>
#include <cmath>
#include <cstdio>
#include <cstdlib>

static bool near(float a, float b, float by = 0.01f) { return std::fabs(a - b) <= by; }

int main() {
  cfg = lamp();
  assert(cfg.nYear == 4 && !configError(cfg, cfg.chip) && cfg.year[3].day == 354 && cfg.moon[2] == 2);
  assert(yearDay(1, 1) == 0 && yearDay(2, 29) == yearDay(3, 1) && yearDay(12, 31) == 364);

  // the same light as the simulator, all year round
  uint32_t d0, len; litWindow(cfg.day, cfg.nDay, d0, len);
  float worst = 0;
  for (const YearRow &r : SIMULATED) {
    const Season s = seasonAt(cfg.year, cfg.nYear, r.day);
    for (int i = 0; i < 144; i++) {
      const Color c = scaled(scheduleAt(cfg.day, cfg.nDay, seasonSec(i * 600, d0, len, s.lightMin * 60)), s.intensity / 100);
      for (int k = 0; k < cfg.n; k++) worst = std::fmax(worst, std::fabs(c.v[k] - r.v[i][k]));
    }
  }
  std::printf("seasons: at most %.2f points from the simulator\n", worst);
  assert(worst < 1);

  // the entries themselves, half way between two, and across new year
  assert(near(seasonAt(cfg.year, 4, 354).lightMin, 540) && near(seasonAt(cfg.year, 4, 171).intensity, 100));
  const Season y[] = {{100, 600, 50}, {300, 800, 100}};
  assert(near(seasonAt(y, 2, 200).lightMin, 700) && near(seasonAt(y, 2, 0).lightMin, 800 - 200 * 65 / 165.0f, 0.1f) && near(seasonAt(y, 2, 99).intensity, 50 + 50 / 165.0f, 0.1f));

  // as long as it is written = untouched; the longest and the shortest day; no light at all, or never dark
  for (uint32_t s = 0; s < DAY; s += 777) assert(std::labs((long)seasonSec(s, d0, len, len) - (long)s) <= 1 && seasonSec(s, d0, 0, 3600) == s);
  auto lit = [&](float want) { int n = 0; for (int m = 0; m < 1440; m++) n += bright(scheduleAt(cfg.day, cfg.nDay, seasonSec(m * 60, d0, len, want * 60))) >= 8; return n; };
  assert(lit(0) <= 2 && lit(1440) >= 1438 && std::abs(lit(300) - 300) <= 2 && std::abs(lit(900) - 900) <= 2);
  // a day that crosses midnight keeps its middle
  assert(seasonSec(0, 20 * 3600, 8 * 3600, 4 * 3600) == 0 && seasonSec(23 * 3600, 20 * 3600, 8 * 3600, 4 * 3600) == 22 * 3600);

  // a dim light all night, written as a "moon" slot or not, is not day
  Step night[] = {{8 * 3600, 12 * 3600, {50, 50, 50}, {50, 50, 50}}, {20 * 3600, 12 * 3600, {0, 0, 4}, {0, 0, 4}}};
  litWindow(night, 2, d0, len); assert(d0 == 8 * 3600 && len == 12 * 3600);
  // a "moon" slot begins and ends at the level of the season, and never goes below 0; in between it is the moon alone
  const uint32_t L = 11 * 3600;
  for (double age : {0.0, 5.0, SYNODIC / 2, 25.0}) for (float k : {0.0f, 0.75f, 1.0f}) for (bool known : {true, false}) {
    assert(near(moonSlotK(age, known, 0, L, k), k) && near(moonSlotK(age, known, L - 1, L, k), k));
    for (uint32_t p = 0; p < L; p += 60) { const float m = moonSlotK(age, known, p, L, k); assert(m >= 0 && m <= 1 && std::fabs(moonSlotK(age, known, p + 60, L, k) - m) < 0.07f); }
    assert(near(moonSlotK(age, known, L / 2, L, k), known ? moonFactor(age, L / 2, L) : 1));
  }
  assert(near(moonLit(0), 0) && near(moonLit(SYNODIC / 2), 1) && near(moonLit(SYNODIC / 4), 0.5f));

  // the driver that starts late: off stays off, any light is above its threshold, the top does not move
  assert(dutyFor(0, 2.2f, 40, 1023) == 0 && dutyFor(1, 2.2f, 40, 1023) == 1023 && dutyFor(0.001f, 2.2f, 40, 1023) >= 40);
  assert(near(dutyFor(0.5f, 1, 0, 1000), 500) && near(dutyFor(0.5f, 1, 100, 1000), 550));

  // a light is found by id or key, in any case
  assert(lightNamed(cfg, "white") == 0 && lightNamed(cfg, "RED") == 1 && lightNamed(cfg, "green") == -1 && lightNamed(cfg, "") == -1);

  // what is wrong is refused
  auto refused = [](const char *why, void (*f)(Config &)) { Config c = lamp(); f(c); const char *e = configError(c, c.chip); assert(e && strstr(e, why)); };
  refused("year", [](Config &c) { c.nYear = 1; });
  refused("year", [](Config &c) { c.year[1].day = c.year[0].day; });
  refused("year", [](Config &c) { c.year[0].lightMin = 1441; });
  refused("year", [](Config &c) { c.year[0].intensity = NAN; });
  refused("moon", [](Config &c) { c.moon[0] = 101; });
  refused("min", [](Config &c) { c.light[0].minDuty = 51; });
  refused("min", [](Config &c) { c.maxDuty = 4; });
  std::printf("test_year OK\n");
}
