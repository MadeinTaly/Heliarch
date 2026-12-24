#include "lamp.h"
#include <cassert>
#include <cmath>
#include <cstdio>

static bool near(float a, float b) { return std::fabs(a - b) < 0.01f; }
static Step st(uint32_t h, uint32_t m, uint32_t delta, float f, float t) {
  return Step{h * 3600 + m * 60, delta, {f, f, f}, {t, t, t}};
}

int main() {
  cfg = lamp();
  assert(near(scheduleAt(nullptr, 0, 1000).v[1], 0));

  // linear ramp
  Step lin[] = {st(0, 0, DAY, 0, 100)};
  assert(near(scheduleAt(lin, 1, DAY / 2).v[0], 50) && near(scheduleAt(lin, 1, DAY / 4).v[1], 25));

  Step a[] = {st(9, 0, 3600, 0, 100), st(10, 0, 8 * 3600, 100, 100), st(18, 0, 15 * 3600, 5, 5)};
  assert(near(scheduleAt(a, 3, 9 * 3600 + 1800).v[2], 50));
  assert(near(scheduleAt(a, 3, 14 * 3600).v[0], 100));
  assert(near(scheduleAt(a, 3, 18 * 3600 - 1).v[0], 100));
  assert(near(scheduleAt(a, 3, 18 * 3600).v[0], 5));
  assert(near(scheduleAt(a, 3, 3 * 3600).v[1], 5));
  assert(near(scheduleAt(a, 3, 0).v[1], 5));

  // gap: holds the end colour of the last finished step
  Step g[] = {st(8, 0, 3600, 0, 80), st(20, 0, 3600, 80, 10)};
  assert(near(scheduleAt(g, 2, 12 * 3600).v[0], 80));
  assert(near(scheduleAt(g, 2, 23 * 3600).v[0], 10));
  assert(near(scheduleAt(g, 2, 2 * 3600).v[0], 10));

  // ramp across midnight
  Step w[] = {st(23, 0, 3 * 3600, 0, 60), st(2, 0, 21 * 3600, 60, 60)};
  assert(near(scheduleAt(w, 2, 0).v[2], 20));
  assert(near(scheduleAt(w, 2, 3600).v[2], 40));

  Step f[] = {st(0, 0, DAY, 10, 90)};
  assert(near(scheduleAt(f, 1, 12 * 3600).v[0], 50));
  assert(near(scheduleAt(f, 1, 0).v[0], 10));

  assert(near(scheduleAt(a, 3, DAY + 9 * 3600 + 1800).v[2], 50));

  // points become steps that cover the whole day
  Point pts[] = {{20 * 3600, 2 * 3600, {5, 5, 5}}, {8 * 3600, 3600, {100, 100, 100}}};
  Step out[8];
  int k = pointsToSteps(pts, 2, out, 8);
  assert(k == 4);
  assert(near(scheduleAt(out, k, 8 * 3600 + 1800).v[0], 52.5f));
  assert(near(scheduleAt(out, k, 12 * 3600).v[0], 100));
  assert(near(scheduleAt(out, k, 21 * 3600).v[0], 52.5f));
  assert(near(scheduleAt(out, k, 3 * 3600).v[0], 5));
  uint32_t tot = 0; for (int i = 0; i < k; i++) tot += out[i].delta;
  assert(tot == DAY);
  Point one[] = {{0, 0, {7, 7, 7}}};
  k = pointsToSteps(one, 1, out, 8);
  assert(k == 1 && near(scheduleAt(out, k, 50000).v[1], 7));
  Point lng[] = {{0, 20 * 3600, {0, 0, 0}}, {6 * 3600, 0, {50, 50, 50}}};
  k = pointsToSteps(lng, 2, out, 8);
  tot = 0; for (int i = 0; i < k; i++) tot += out[i].delta;
  assert(tot == DAY);

  assert(httpDateToEpoch("Wed, 02 Dec 2026 16:55:28 GMT") == 1796230528LL);
  assert(httpDateToEpoch("Thu, 01 Jan 1970 00:00:00 GMT") == 0);
  assert(httpDateToEpoch("Sun, 29 Feb 2032 12:00:00 GMT") == 1961668800LL);
  assert(httpDateToEpoch("garbage") == -1);

  assert(foldPower(80, 50) == 40 && foldPower(100, 100) == 100 && foldPower(33, 0) == 0 && foldPower(70, 20) == 14);

  Step fr[] = {Step{0, DAY, {0, 0.3f, 0}, {0, 0.3f, 0}}};
  assert(near(scheduleAt(fr, 1, 5000).v[1], 0.3f));

  // manual expiry: never set nor reached without a valid time
  assert(manualExpiryEpoch(30, true, 1000) == 1000 + 1800 && manualExpiryEpoch(30, false, 1000) == 0 && manualExpiryEpoch(0, true, 1000) == 0);
  assert(!manualExpired(2800, true, 2799) && manualExpired(2800, true, 2800) && !manualExpired(2800, false, 9999) && !manualExpired(0, true, 9999));

  // no valid time: dark at first, then the internal clock
  assert(baseSource(false, 0, 5) == BASE_DARK && baseSource(false, TIME_FALLBACK_MS - 1, 5) == BASE_DARK);
  assert(baseSource(false, TIME_FALLBACK_MS, 5) == BASE_SCHEDULE && baseSource(true, TIME_FALLBACK_MS * 10, 5) == BASE_SCHEDULE);
  assert(virtualSec(86000, 1000000) == 600 && virtualSec(3600, 0) == 3600);
  // past the 49.7 days of millis()
  const uint64_t D50 = 50ULL * 86400 * 1000;
  assert(baseSource(false, D50, 5) == BASE_SCHEDULE && baseSource(false, (1ULL << 32) + 10, 5) == BASE_SCHEDULE);
  assert(virtualSec(3600, D50 + 1000) == 3601);
  Color sp = scheduleAt(cfg.day, cfg.nDay, 13 * 3600), sn = scheduleAt(cfg.day, cfg.nDay, 2 * 3600), sa = scheduleAt(cfg.day, cfg.nDay, 9 * 3600);
  assert(near(sp.v[0], 100) && near(sp.v[2], 80) && near(sn.v[1], 0.3f) && near(sn.v[0], 0) && near(sa.v[1], 0.3f));
  assert(baseSource(false, TIME_FALLBACK_MS * 10, 0) == BASE_LAST && baseSource(true, 0, 0) == BASE_LAST);

  // fan: 0 = off, otherwise at least cfg.fanMinOn; forced wins except over the failsafe
  assert(fanPctFor(FAN_AUTO, 0, 0, -1, false) == 0 && fanPctFor(FAN_AUTO, 30, 0, -1, false) == 0);
  assert(fanPctFor(FAN_AUTO, 0, 10, -1, false) == 35 && fanPctFor(FAN_AUTO, 0, 55, -1, false) == 55 && fanPctFor(FAN_AUTO, 0, 150, -1, false) == 100);
  assert(fanPctFor(FAN_MARGIN, 20, 50, -1, false) == 70 && fanPctFor(FAN_MARGIN, 60, 70, -1, false) == 100);
  assert(fanPctFor(FAN_MARGIN, 0, 0, -1, false) == 0 && fanPctFor(FAN_MARGIN, 10, 0, -1, false) == 35);
  assert(fanPctFor(FAN_AUTO, 0, 80, 0, false) == 0 && fanPctFor(FAN_AUTO, 0, 0, 20, false) == 35 && fanPctFor(FAN_MARGIN, 30, 0, 50, false) == 50);
  // failsafe: always 100, even when forced to 0
  assert(fanPctFor(FAN_AUTO, 0, 0, 0, true) == 100 && fanPctFor(FAN_AUTO, 0, 0, -1, true) == 100 && fanPctFor(FAN_MARGIN, 0, 0, 0, true) == 100);

  // time zone: no quotes, nothing empty or too long
  assert(tzRuleOk("CET-1CEST,M3.5.0,M10.5.0/3") && tzRuleOk("<+0530>-5:30") && tzNameOk("America/Port-au-Prince"));
  assert(!tzRuleOk("Europe/Rome") && !tzRuleOk("abc") && !tzRuleOk("<+01-1"));
  assert(!tzRuleOk("") && !tzRuleOk("CET\"-1") && !tzNameOk("Europe/Rome\"") && !tzRuleOk("<+01>-1<+02>,M3.5.0/2,M10.5.0/3,M3.5.0/2,M10.5.0/3,M3.5.0/2,M10.5.0/3"));

  // TC664 register: clamped at both ends
  assert(fanReg(30) == 0 && fanReg(35) == 1 && fanReg(50) == 5 && fanReg(75) == 10 && fanReg(100) == 15 && fanReg(10) == 0 && fanReg(120) == 15);
  assert(fanRegPct(0) == 30 && fanRegPct(1) == 35 && fanRegPct(15) == 100);

  // five level thermal model
  float kc[5] = {35, 25, 18, 12, 8};
  assert(fanKFull(kc) && fanKValid(kc));
  float kl[5] = {15, 12, 10, 7, 5};
  assert(fanModelLevel(kl, 22, 10, 40) == 0);
  assert(fanModelLevel(kc, 22, 10, 40) == 0 && fanModelLevel(kc, 22, 100, 40) == 50 && fanModelLevel(kc, 30, 100, 40) == 100);
  assert(fanModelLevel(kc, 22, 100, 47) == 35 && fanModelLevel(kc, 22, 100, 60) == 0);
  assert(near(fanKAt(kc, 42), 25 + (18 - 25) * 7.0f / 15) && near(fanKAt(kc, 0), 35) && near(fanKAt(kc, 100), 8));
  float kp[5] = {NAN, NAN, 18, 12, 8};
  assert(!fanKFull(kp) && fanKValid(kp) && near(fanKAt(kp, 20), 18) && near(fanKAt(kp, 62), 18 - 6 * 12 / 25.0f));
  float kb[5] = {10, 25, 18, 12, 8};
  assert(!fanKValid(kb));

  // thermal failsafe: last step on the duty, wins over everything
  const int DM = 15564;
  // PWM: every frequency fits the clock, classic ESP32 (80 MHz) and C3 (40 MHz); a high one only if the profile asks for it
  assert(pwmBits(80000000, 1000) == 14 && pwmBits(80000000, 4800) == 14 && pwmBits(80000000, 19531) == 12);
  assert(pwmBits(40000000, 1000) == 14 && pwmBits(40000000, 4800) == 13 && pwmBits(40000000, 19531) == 11);
  for (uint32_t clock : {40000000u, 80000000u}) for (int hz = 100; hz <= 40000; hz++) assert(((uint64_t)hz << pwmBits(clock, hz)) <= clock);
  // relay: on at once, off only after 10 s of dark, also across the wrap of millis()
  { uint32_t at = 0, t = 4294965000u; bool on = false; assert(!relayNext(on, false, 5, at)); on = relayNext(on, true, t, at); assert(on);
    assert(relayNext(on, false, t + 9999, at) && !relayNext(on, false, t + 10000, at) && !relayNext(false, false, t + 1, at)); }
  assert(pwmHzMax(1000) == 4800 && pwmHzMax(19531) == 19531);
  assert(thermalDuty(DM, DM, true, false, 0) == 0 && thermalDuty(DM, DM, true, true, 0) == 0);
  assert(thermalDuty(DM, DM, true, false, 0.5f) == DM / 2 && thermalDuty(100, DM, true, false, 1) == 100);
  assert(thermalDuty(DM, DM, false, true, 0.5f) == DM / 2 && thermalDuty(100, DM, false, true, 0.5f) == 100 && thermalDuty(DM, DM, false, false, 1) == DM);
  assert(thermalDuty(DM, DM, false, true, 1) == DM / 2 && thermalDuty(DM, DM, false, true, 0) == 0);
  // recovery: fast down, gentle up, back to exactly 1
  float tk = 1; for (int i = 0; i < 40; i++) tk = thermStep(tk, 0, 0.1f);
  assert(tk == 0);
  tk = thermStep(tk, 1, 1.0f); assert(tk > 0.3f && tk < 0.6f);
  for (int i = 0; i < 150; i++) { float n = thermStep(tk, 1, 0.1f); assert(n >= tk); tk = n; }
  assert(tk == 1);

  // thermal lock: cleared only 24 h after the LAST trip
  { int c = 0; long long last = 0; const long long H = 3600;
    long long t1[] = {0 * H + 1000, 20 * H + 1000, 40 * H + 1000};
    for (long long t : t1) { c = tripCountNext(c, last, true, t, true); last = t; }
    assert(c == cfg.trips);
    c = 0; last = 0;
    long long t2[] = {1000, 25 * H + 1000, 30 * H + 1000};
    int exp[] = {1, 1, 2};
    for (int i = 0; i < 3; i++) { c = tripCountNext(c, last, true, t2[i], true); last = t2[i]; assert(c == exp[i]); }
    assert(tripCountNext(2, 1000, true, 500, false) == 3);
    assert(tripCountNext(2, 3000000, false, 100, false) == 1);
    assert(tripCountNext(1, 1000, false, 2000, false) == 2);
  }

  // history from the broker: before the new samples, no duplicates, oldest dropped
  { const uint32_t T = 1800000000u;
    auto row = [&](uint32_t i) { return HistRow{T + i * 600, {}, 0, 0, -1, false}; };
    HistRow ring[4] = {row(5), row(6)}, old[5] = {row(1), row(2), row(3), row(4), row(5)};
    uint32_t seq = 2; old[3].fx = 99;
    assert(histMerge(ring, 4, seq, old, 5) == 2 && seq == 4);
    for (int i = 0; i < 4; i++) assert(ring[i].at == T + (3 + i) * 600);
    assert(ring[1].fx == -1);
    assert(histMerge(ring, 4, seq, old, 5) == 0 && seq == 4);
    HistRow empty[4], bad[2] = {row(2), row(1)}; seq = 0;
    assert(histMerge(empty, 4, seq, bad, 2) == 0 && seq == 0);
    assert(histMerge(empty, 4, seq, old, 5) == 4 && empty[3].at == T + 3000);
  }

  std::puts("test_core OK");
  return 0;
}
