#include "lamp.h"
#include <cassert>
#include <cmath>
#include <cstdio>
#include <initializer_list>
int main() {
  cfg = lamp();
  Color day{80, 100, 70}, night{0, 3, 0};
  // deterministic: same seed and time, same colour
  for (int id = 0; id < FX_COUNT; id++) {
    FxOut a = applyFx(id, day, 42, 123456, 60, 50, 0, 1), b = applyFx(id, day, 42, 123456, 60, 50, 0, 1);
    assert(a.c.v[0] == b.c.v[0] && a.c.v[2] == b.c.v[2] && a.flash == b.flash);
  }
  // always within 0..100
  int flashes = 0, nightFlashes = 0;
  for (int id = 0; id < FX_COUNT; id++)
    for (uint32_t ms = 0; ms < 3600000; ms += 37) {
      FxOut o = applyFx(id, day, 7, ms, 100, 100, 3600000, 1);
      const float *v = o.c.v;
      for (int k = 0; k < 3; k++) assert(v[k] >= 0 && v[k] <= 100);
      if (o.flash) { flashes++; assert(o.flashPeak > 0 && o.flashPeak <= 1); }
      if (applyFx(id, night, 7, ms, 100, 100, 0, 1).flash) nightFlashes++;
    }
  assert(flashes > 0);
  assert(nightFlashes == 0);
  // strikes at least 4 s apart
  uint32_t lastStart = 0; bool prev = false; int strikes = 0;
  for (uint32_t ms = 0; ms < 3600000; ms += 5) {
    float pk; bool f = lightningAt(11, ms, 8000, 100, [](uint32_t) { return Mood{1, 0.3f}; }, pk);
    if (f && !prev) { if (strikes && ms - lastStart > 1500) assert(ms - lastStart >= 4000); if (!strikes || ms - lastStart > 1500) { lastStart = ms; strikes++; } }
    prev = f;
  }
  assert(strikes > 50);
  // no visible steps between two rendered frames
  for (int id = 0; id < FX_COUNT; id++) for (int sp : {0, 50, 100}) {
    const uint32_t D = 1200000; float prev = -1, worst = 0;
    for (uint32_t ms = 0; ms < D; ms += 5) { float w = applyFx(id, day, 9, ms, 100, sp, D, 1).c.v[2]; if (prev >= 0) worst = std::fmax(worst, std::fabs(w - prev)); prev = w; }
    if (worst > 1) std::printf("effect %d speed %d: step %.2f\n", id, sp, worst);
    assert(worst <= 1);
  }
  // clouds alternate shade and full sun; more intensity covers more
  auto shadow = [&](int in) { int n = 0; for (uint32_t ms = 0; ms < 7200000; ms += 1000) n += applyFx(FX_CLOUDS, day, 5, ms, in, 50, 0, 1).c.v[2] < day.v[2] * 0.9f; return n / 7200.0f; };
  assert(shadow(20) > 0.1f && shadow(100) < 0.85f && shadow(100) > shadow(20));
  // a flash adds to the base, never above the cap, never darker
  assert(flashDuty(40, 0.1f, 100) > 40 && flashDuty(40, 1, 100) == 100 && flashDuty(40, 0, 100) == 40 && flashDuty(40, 1, 20) == 40);
  // fog moves, and has lifted by the end
  { float lo = 1e9f, hi = 0; for (uint32_t ms = 0; ms < 1800000; ms += 1000) { float w = applyFx(FX_FOG, day, 5, ms, 60, 50, 0, 1).c.v[1]; lo = std::fmin(lo, w); hi = std::fmax(hi, w); }
    assert(hi - lo > 10 && std::fabs(applyFx(FX_FOG, day, 5, 777000, 60, 50, 777000, 1).c.v[1] - day.v[1]) < 0.01f); }
  // endless storm: each 20 min wave starts and ends on the base light
  for (uint32_t k = 0; k < 5; k++) for (uint32_t ms : {k * 1200000u, k * 1200000u + 1199999u})
    assert(std::fabs(applyFx(FX_STORM, day, 3, ms, 100, 50, 0, 1).c.v[2] - day.v[2]) < 0.1f);
  assert(applyFx(FX_STORM, day, 3, 576000, 80, 50, 0, 1).c.v[2] < day.v[2] * 0.6f);
  // whole strikes, 4 s apart, at most 3 peaks per second
  int bolts = 0;
  for (int id : {FX_LIGHTNING, FX_STORM}) for (int in : {30, 100}) for (uint32_t seed = 1; seed <= 12; seed++) {
    float pk = 0, p2 = 0, low = 0; bool rising = false; uint32_t end = 0, tops[3] = {0, 0, 0}; bool any = false;
    for (uint32_t ms = 0; ms < 1200000; ms += 5) {
      FxOut o = applyFx(id, day, seed, ms, in, 100, 1200000, 1); float p = o.flash ? o.flashPeak : 0;
      if (p > 0 && pk == 0 && (!any || ms - end > 1500)) { if (any) assert(ms - end > 2500); any = true; bolts++; }
      if (p > 0) end = ms;
      if (ms > 4000 && p == 0) assert(pk < 0.06f);
      if (p < pk && rising && pk - low > 0.05f) { if (tops[0]) assert(ms - tops[0] >= 330); tops[0] = tops[1]; tops[1] = tops[2]; tops[2] = ms; }
      if (p > pk) { if (!rising) low = pk; rising = true; } else if (p < pk) rising = false;
      p2 = pk; pk = p;
    }
    (void)p2;
  }
  assert(bolts > 200);
  // neither clouds nor storm move more than half the light in one second
  for (int id : {FX_CLOUDS, FX_STORM}) for (uint32_t seed = 1; seed < 6; seed++) for (uint32_t ms = 5000; ms < 1200000; ms += 100)
    assert(std::fabs(applyFx(id, day, seed, ms, 100, 100, 1200000, 1).c.v[2] - applyFx(id, day, seed, ms + 1000, 100, 100, 1200000, 1).c.v[2]) < day.v[2] * 0.5f);
  // mix 0 = base untouched
  FxOut z = applyFx(FX_CLOUDS, day, 1, 99999, 100, 100, 0, 0);
  assert(z.c.v[2] == day.v[2] && !z.flash);
  // ripple stays continuous near the wrap of ms
  { float mx = 0, lo = 1e9f, hi = 0, prev = applyFx(FX_RIPPLE, day, 1, 4000000000u, 100, 100, 0, 1).c.v[2];
    for (uint32_t ms = 4000000005u; ms < 4000020000u; ms += 5) {
      float w = applyFx(FX_RIPPLE, day, 1, ms, 100, 100, 0, 1).c.v[2];
      mx = std::fmax(mx, std::fabs(w - prev)); lo = std::fmin(lo, w); hi = std::fmax(hi, w); prev = w;
    }
    assert(mx < 1 && hi - lo > 2);
  }
  // past the duration only the base is left
  assert(std::fabs(applyFx(FX_STORM, day, 3, 700000, 80, 50, 600000, 1).c.v[2] - day.v[2]) < 0.01f);
  // mean moon phase against a real full and new moon
  assert(std::fabs(moonAge(1706205240) - SYNODIC / 2) < 0.8 && (moonAge(1704974220) < 0.8 || moonAge(1704974220) > SYNODIC - 0.8));
  const uint32_t L = 13 * 3600, H = 3600;
  const double half = SYNODIC / 2;
  // full: lit all night; new: dark except for the blended edges
  for (uint32_t p = 0; p < L; p += 600) assert(moonFactor(half, p, L) > 0.99f);
  for (uint32_t p = 1800; p <= L - 1800; p += 600) assert(moonFactor(0, p, L) == 0);
  assert(moonFactor(0, 0, L) == 1 && moonFactor(0, 900, L) > 0.49f && moonFactor(0, 900, L) < 0.51f);
  // first quarter lights the first half of the night, last quarter the second
  assert(std::fabs(moonFactor(half / 2, 3 * H, L) - 0.5f) < 0.01f && moonFactor(half / 2, 10 * H, L) == 0);
  assert(moonFactor(1.5 * half, 3 * H, L) == 0 && std::fabs(moonFactor(1.5 * half, 10 * H, L) - 0.5f) < 0.01f);
  // the fuller the moon, the fewer dark hours
  auto dark = [&](double age) { int n = 0; for (uint32_t p = 0; p < L; p += 60) n += moonFactor(age, p, L) == 0; return n; };
  assert(dark(0) > dark(half / 2) && dark(half / 2) > dark(0.9 * half) && dark(half) == 0 && dark(half / 2) == dark(1.5 * half));
  std::printf("moon: dark %d/%d/%d/%d min (new, quarter, nearly full, full)\n", dark(0), dark(half / 2), dark(0.9 * half), dark(half));
  std::printf("test_fx OK (%d flash samples, %d strikes/h)\n", flashes, strikes);
  return 0;
}
