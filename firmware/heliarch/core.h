// Pure logic, no Arduino: it compiles and is tested on a computer. profile.h is generated from the YAML profile.
#pragma once
#include <stdint.h>
#include <stdio.h>
#include <string.h>
#include <math.h>
#include "profile.h"

struct Color { float v[NCH]; };
inline Color scaled(Color c, float k) { for (float &x : c.v) x *= k; return c; }

// Step comes from profile.h: start and delta in local seconds, colours 0..100. It is also the format saved in memory.
static const uint32_t DAY = 86400;

// Linear ramp per channel.
inline Color lerpStep(const Step &s, float t) {
  Color c;
  for (int k = 0; k < NCH; k++) c.v[k] = s.from[k] + (s.to[k] - s.from[k]) * t;
  return c;
}

// Old clients still send Power: it is folded into the channel and not stored.
inline float foldPower(float ch, float power) { return ch * power / 100; }

// Manual with a hold: expiry as epoch; 0 = none (or the time was unknown when the command came).
inline uint32_t manualExpiryEpoch(int holdMin, bool timeOk, long long now) { return holdMin > 0 && timeOk ? (uint32_t)(now + holdMin * 60LL) : 0; }
inline bool manualExpired(uint32_t expiry, bool timeOk, long long now) { return expiry && timeOk && now >= (long long)expiry; }

// Without a valid time: dark for TIME_FALLBACK_MS while Wi-Fi/NTP recover, then the schedule runs on the internal clock
// restarted from the time saved before power-off.
static const uint32_t TIME_FALLBACK_MS = 60000;
enum BaseSrc { BASE_SCHEDULE, BASE_LAST, BASE_DARK };
inline BaseSrc baseSource(bool timeOk, uint64_t msSinceBoot, int nSteps) {
  if (nSteps <= 0) return BASE_LAST;
  if (timeOk || msSinceBoot >= TIME_FALLBACK_MS) return BASE_SCHEDULE;
  return BASE_DARK;
}
inline uint32_t virtualSec(uint32_t savedSec, uint64_t msSinceBoot) { return (uint32_t)((savedSec + msSinceBoot / 1000) % DAY); }

// Active step = start <= sec < start+delta (wrapping at midnight); if more than one matches, the most recent wins.
// None active: the end colour of the last finished step. The day repeats every 24 h.
inline Color scheduleAt(const Step *s, int n, uint32_t sec) {
  if (n <= 0) return Color{};
  sec %= DAY;
  int best = -1; uint32_t bestOff = DAY;
  for (int i = 0; i < n; i++) {
    if (!s[i].delta) continue;
    uint32_t off = (sec + DAY - s[i].start % DAY) % DAY;
    if ((off < s[i].delta || s[i].delta >= DAY) && off < bestOff) { best = i; bestOff = off; }
  }
  if (best >= 0) {
    uint32_t d = s[best].delta >= DAY ? DAY : s[best].delta;
    return lerpStep(s[best], (float)bestOff / d);
  }
  int last = 0; uint32_t since = DAY + 1;
  for (int i = 0; i < n; i++) {
    uint32_t end = (s[i].start + s[i].delta) % DAY;
    uint32_t e = (sec + DAY - end) % DAY;
    if (e < since) { since = e; last = i; }
  }
  return lerpStep(s[last], 1.0f);
}

// A point means "at `at`, ramp to `c` in `ramp` seconds, then hold until the next point".
struct Point { uint32_t at, ramp; float c[NCH]; };

// Turns points (any order) into steps: ramp from the previous point's colour, then hold. Returns the number of steps.
inline int pointsToSteps(Point *p, int n, Step *out, int maxOut) {
  for (int i = 1; i < n; i++) for (int j = i; j > 0 && p[j].at < p[j - 1].at; j--) { Point t = p[j]; p[j] = p[j - 1]; p[j - 1] = t; }
  int k = 0;
  for (int i = 0; i < n && k + 2 <= maxOut; i++) {
    const Point &cur = p[i], &prev = p[(i + n - 1) % n], &next = p[(i + 1) % n];
    uint32_t dur = n == 1 ? DAY : (next.at + DAY - cur.at) % DAY;
    if (!dur) dur = DAY;
    uint32_t r = cur.ramp < dur ? cur.ramp : dur;
    if (r) { Step s{cur.at % DAY, r, {}, {}}; for (int c = 0; c < NCH; c++) { s.from[c] = prev.c[c]; s.to[c] = cur.c[c]; } out[k++] = s; }
    if (dur > r) { Step s{(cur.at + r) % DAY, dur - r, {}, {}}; for (int c = 0; c < NCH; c++) s.from[c] = s.to[c] = cur.c[c]; out[k++] = s; }
  }
  return k;
}

// Time zone: only allowed characters (it ends up in hand-written JSON and in the system TZ) and limited length.
inline bool tzCharsOk(const char *s, const char *extra, size_t maxLen) {
  size_t n = strlen(s);
  if (n < 3 || n > maxLen) return false;
  for (; *s; s++) if (!((*s >= '0' && *s <= '9') || (*s >= 'A' && *s <= 'Z') || (*s >= 'a' && *s <= 'z') || strchr(extra, *s))) return false;
  return true;
}
// Must start with a name (letters or <..>) and an offset: an unreadable rule would silently mean UTC.
inline bool tzRuleOk(const char *s) {
  if (!tzCharsOk(s, "<>+-,./:", 63)) return false;
  const char *p = s;
  if (*p == '<') { p = strchr(p, '>'); if (!p || p - s < 4) return false; p++; }
  else { while ((*p >= 'A' && *p <= 'Z') || (*p >= 'a' && *p <= 'z')) p++; if (p - s < 3) return false; }
  if (*p == '+' || *p == '-') p++;
  return *p >= '0' && *p <= '9';
}
inline bool tzNameOk(const char *s) { return tzCharsOk(s, "/_+-", 47); }

// Civil days since 1970.
inline long civilDays(int y, int m, int d) {
  y -= m <= 2;
  long era = (y >= 0 ? y : y - 399) / 400, yoe = y - era * 400, doy = (153 * (m + (m > 2 ? -3 : 9)) + 2) / 5 + d - 1;
  return era * 146097 + yoe * 365 + yoe / 4 - yoe / 100 + doy - 719468;
}

// "Wed, 02 Dec 2026 16:55:28 GMT" (HTTP Date header) -> UTC epoch; -1 if invalid.
inline long long httpDateToEpoch(const char *d) {
  char mon[4] = {0}; int day, y, h, mi, s;
  const char *c = strchr(d, ',');
  if (!c || sscanf(c + 1, " %d %3s %d %d:%d:%d", &day, mon, &y, &h, &mi, &s) != 6) return -1;
  const char *M = "JanFebMarAprMayJunJulAugSepOctNovDec";
  const char *f = strstr(M, mon);
  if (!f || (f - M) % 3) return -1;
  int m = (int)(f - M) / 3 + 1;
  return civilDays(y, m, day) * 86400LL + h * 3600 + mi * 60 + s;
}

// ---------- effects ----------
// A layer over the base. Deterministic (seed + time): same input, same light, so it can be tested.
enum FxId { FX_CLOUDS, FX_RAIN, FX_LIGHTNING, FX_STORM, FX_RIPPLE, FX_FOG, FX_COUNT,
            FX_MOON = FX_COUNT };  // not an animated effect: a factor on the base of the "moon" slot

// Moon phase: age in days since the reference new moon (2000-01-06 18:14 UTC).
static const double SYNODIC = 29.530588853;
inline double moonAge(long long epoch) {
  double d = fmod((epoch - 947182440LL) / 86400.0, SYNODIC);
  return d < 0 ? d + SYNODIC : d;
}
// Moon within the night window [0, len): light = lit fraction; waxing is up from the evening for age/half-cycle
// of the night, waning from (age-half)/half until morning (full = all night, new = dark).
// Rises and sets in 30 min; in the first and last 30 min of the window it blends with the full colour, so ramps between slots stay smooth.
inline float moonFactor(double age, uint32_t pos, uint32_t len) {
  if (!len) return 1;
  const double half = SYNODIC / 2, FADE = 1800;
  float illum = (1 - cos(6.283185307 * age / SYNODIC)) / 2;
  double up0 = age < half ? 0 : (age - half) / half * len, up1 = age < half ? age / half * len : len;
  double up = pos < up0 ? 0 : pos >= up1 ? 0 : 1;
  if (up && up0 > 0 && pos - up0 < FADE) up = (pos - up0) / FADE;
  if (up && up1 < len && up1 - pos < FADE) up = fmin(up, (up1 - pos) / FADE);
  double edge = fmax(1 - (double)pos / FADE, 1 - (double)(len - pos) / FADE);
  edge = edge < 0 ? 0 : edge;
  float m = illum * up;
  return m > edge ? m : edge;
}

struct FxOut { Color c; bool flash; float flashPeak; };  // flash: a strike to show at its peak, outside master/gamma

inline uint32_t hash32(uint32_t x) { x ^= x >> 16; x *= 0x7feb352d; x ^= x >> 15; x *= 0x846ca68b; x ^= x >> 16; return x; }
inline float rnd01(uint32_t seed, uint32_t i) { return (hash32(seed * 0x9E3779B9u + i) & 0xFFFFFF) / 16777215.0f; }
inline float smooth(float t) { return t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t); }
// 1D value noise: a node every `period` ms, smoothstep interpolation
inline float vnoise(uint32_t seed, uint32_t ms, uint32_t period) {
  uint32_t i = ms / period; float f = (float)(ms % period) / period;
  float a = rnd01(seed, i), b = rnd01(seed, i + 1);
  return a + (b - a) * smooth(f);
}
inline float lerpf(float a, float b, float t) { return a + (b - a) * t; }
// speed 0..100 -> time factor: 0 = slow (x2), 50 = normal, 100 = fast (x0.3)
inline float speedK(int speed) { return speed <= 50 ? lerpf(2.0f, 1.0f, speed / 50.0f) : lerpf(1.0f, 0.3f, (speed - 50) / 50.0f); }
inline float bright(const Color &c) { float m = c.v[0]; for (float x : c.v) if (x > m) m = x; return m; }

// One possible cloud per window: arrives, covers, passes. It may spill into the next window. Returns the shadow 0..1.
// The "weather" changes in groups: minutes with many clouds, then clear spells.
inline float cloudShade(uint32_t seed, uint32_t ms, float cover, int sp) {
  const uint32_t P = (uint32_t)fmaxf(18000, 36000 * speedK(sp)), w = ms / P;
  float open = 1;
  for (uint32_t j = 0; j < 2 && j <= w; j++) {
    const uint32_t c = w - j, r = c * 8;
    if (rnd01(seed, r) > cover * (0.45f + 1.1f * vnoise(seed + 91, c, 5))) continue;
    float t = (float)(ms % P) / P + j - rnd01(seed, r + 1);  // in windows, since the cloud arrived
    float len = 0.3f + 0.65f * rnd01(seed, r + 2), in = fmaxf(2800.0f / P, 0.1f + 0.12f * rnd01(seed, r + 3)), out = fmaxf(2800.0f / P, 0.1f + 0.14f * rnd01(seed, r + 4));
    if (t <= 0 || t >= len) continue;
    float edge = smooth(t / in) * smooth((len - t) / out);
    float body = 1 - 0.35f * vnoise(seed + 13 + c, ms, P / 9 + 1);  // uneven thickness
    open *= 1 - edge * body * (0.55f + 0.45f * rnd01(seed, r + 5));
  }
  return 1 - open;
}
inline Color shadeSky(Color b, float dim) {  // under clouds less light gets through, and it is cooler
  for (int c = 0; c < NCH; c++) b.v[c] *= 1 - fminf(1, dim * CH_SHADE[c]);
  return b;
}
inline Color fxClouds(Color b, uint32_t seed, uint32_t ms, int in, int sp) {
  float k = in / 100.0f;
  return shadeSky(b, (0.32f + 0.4f * k) * cloudShade(seed, ms, 0.5f + 0.5f * k, sp));
}
// Overcast sky, showers that grow and fade, gusts, a veil of slow movement (fast would tire the eye). q 0..1 = how much rain.
inline Color fxRain(Color b, uint32_t seed, uint32_t ms, int in, int sp, float q = 1) {
  const float K = speedK(sp);
  float pour = smooth((vnoise(seed + 3, ms, (uint32_t)(45000 * K)) * 0.75f + vnoise(seed + 4, ms, (uint32_t)(11000 * K)) * 0.25f - 0.15f) / 0.7f);
  float wet = in / 100.0f * (0.35f + 0.65f * pour);
  b = shadeSky(b, q * (0.18f + 0.5f * wet));
  float drops = (vnoise(seed + 5, ms, 700) - 0.5f) + (vnoise(seed + 6, ms, 300) - 0.5f) * 0.6f;
  float fl = 1 + q * drops * (0.005f + 0.025f * wet);
  return scaled(b, fl);
}
// Ripples that focus the light: an almost still background and short glints, in waves. Only below the base, so 100% never clips.
inline Color fxRipple(Color b, uint32_t seed, uint32_t ms, int in, int sp) {
  // phase from ms % period: with a large ms the float ms/1000 loses its decimals and the wave jumps
  const float f[3] = {0.19f, 0.37f, 0.71f}, o[3] = {0, 1.3f, 2.1f};
  const float K = fmaxf(0.5f, speedK(sp));  // any faster would be unpleasant
  float s = 0;
  for (int i = 0; i < 3; i++) { uint32_t p = (uint32_t)(1000 * K / f[i]); s += sinf((float)(ms % p) / p * 6.2832f + o[i]); }
  float glint = (expf(2 * s / 3) - 0.1353f) / 7.2538f;  // 0..1, almost always low, narrow peaks
  float swell = 0.6f + 0.4f * vnoise(seed + 21, ms, (uint32_t)(9000 * K));
  float a = (0.08f + 0.3f * in / 100) * swell * (1 - glint);
  for (int c = 0; c < NCH; c++) b.v[c] *= 1 - a * CH_RIPPLE[c];
  return b;
}
// Banks that pass in minutes: they dim and blend the colours. It lifts in the last 30% of the duration.
inline Color fxFog(Color b, uint32_t seed, uint32_t ms, int in, int sp, float phase) {
  const float K = speedK(sp);
  float bank = vnoise(seed + 31, ms, (uint32_t)(75000 * K)) * 0.7f + vnoise(seed + 32, ms, (uint32_t)(23000 * K)) * 0.3f;
  float d = (0.25f + 0.75f * smooth((bank - 0.15f) / 0.7f)) * (0.35f + 0.65f * in / 100) * (1 - smooth((phase - 0.7f) / 0.3f));
  float m = 0;
  for (float x : b.v) m += x;
  m /= NCH;
  const float k = 0.75f * d, dim = 1 - 0.5f * d;
  for (float &x : b.v) x = lerpf(x, m, k) * dim;
  return b;
}
// Lightning: time is split into windows of win ms; each may hold one strike, in groups. At least 4 s between strikes.
// mood(ms) says how active the storm is (near 0..1) and how distant (far 0..1): read once, at the start of the window,
// so a strike that has begun never changes type or gets cut.
// Near = a sharp discharge with at most 3 peaks (a cautious limit for photosensitive people); far = a low glow in the clouds.
struct Mood { float near, far; };
template <class F> inline bool lightningAt(uint32_t seed, uint32_t ms, uint32_t win, int in, F mood, float &peak) {
  if (win < 8000) win = 8000;  // the strike falls in the first half of the window -> at least win/2 = 4 s between two
  const uint32_t w = ms / win, off = ms % win, r = w * 32;
  const Mood md = mood(w * win);
  const float far = md.far;
  if (rnd01(seed, r) >= md.near * (0.3f + 0.6f * in / 100) * (0.5f + vnoise(seed + 41, w, 4))) return false;
  uint32_t start = (uint32_t)(rnd01(seed, r + 1) * (win / 2 - 1500));
  if (off < start) return false;
  uint32_t t = off - start;
  if (rnd01(seed, r + 2) < 0.15f + 0.8f * far) {
    uint32_t len = 350 + (uint32_t)(rnd01(seed, r + 3) * 650);
    if (t >= len) return false;
    float x = (float)t / len;
    peak = (0.45f - 0.25f * far) * (0.6f + 0.4f * rnd01(seed, r + 4)) * smooth(x / 0.2f) * smooth((1 - x) / 0.6f) * (0.55f + 0.45f * vnoise(seed + w, ms, 170)) * (0.4f + 0.6f * md.near);
    return peak > 0.01f;
  }
  const int n = 1 + (int)(rnd01(seed, r + 5) * 2.99f);
  float e = 0; uint32_t at = 0;
  for (int k = 0; k < n && t >= at; k++) {
    float dt = (float)(t - at), a = k ? 0.4f + 0.5f * rnd01(seed, r + 8 + k) : 1, tau = 30 + 55 * rnd01(seed, r + 14 + k);
    e = fmaxf(e, a * (dt < 10 ? (dt + 1) / 11 : expf(-(dt - 10) / tau)));
    at += 120 + (uint32_t)(rnd01(seed, r + 20 + k) * 200);
  }
  peak = e * (1 - 0.5f * far) * (0.4f + 0.6f * md.near);
  return peak > 0.03f;
}

// in = 0..100, sp = 0..100, dur = duration in ms (0 = endless: the storm returns in 20 minute waves, the fog stays).
// mix 0..1 = fade in/out.
inline FxOut applyFx(int id, Color base, uint32_t seed, uint32_t ms, int in, int sp, uint32_t dur, float mix) {
  FxOut o{base, false, 0};
  Color e = base;
  if (id == FX_STORM && !dur) { dur = 1200000; seed += ms / dur * 101; ms %= dur; }
  const float phase = dur ? fminf(1, (float)ms / dur) : 0.5f;
  bool night = bright(base) < 5;  // no lightning at night: fish in the dark get frightened
  float pk = 0;
  switch (id) {
    case FX_CLOUDS: e = fxClouds(base, seed, ms, in, sp); break;
    case FX_RAIN: e = fxRain(base, seed, ms, in, sp); break;
    case FX_RIPPLE: e = fxRipple(base, seed, ms, in, sp); break;
    case FX_FOG: e = fxFog(base, seed, ms, in, sp, phase); break;
    case FX_LIGHTNING:  // a dark sky moving slowly, strikes at different distances
      e = shadeSky(base, in / 100.0f * (0.5f + 0.2f * vnoise(seed + 51, ms, 20000)));
      if (!night && lightningAt(seed, ms, (uint32_t)(lerpf(40000, 14000, in / 100.0f) * speedK(sp)), in, [&](uint32_t t) { return Mood{1, vnoise(seed + 52, t, 90000)}; }, pk)) { o.flash = true; o.flashPeak = pk; }
      break;
    case FX_STORM: {
      // clouds with the wind, the front that suddenly closes the sky, a downpour with approaching lightning, then it moves away and clears
      float clouds = smooth(phase / 0.08f) * (1 - smooth((phase - 0.88f) / 0.12f));
      float front = smooth((phase - 0.18f) / 0.025f) * (1 - smooth((phase - 0.7f) / 0.2f));
      float rain = smooth((phase - 0.21f) / 0.1f) * (1 - smooth((phase - 0.66f) / 0.16f));
      auto mood = [&](uint32_t t) {
        float p = fminf(1, (float)t / dur);
        return Mood{smooth((p - 0.1f) / 0.2f) * (1 - smooth((p - 0.72f) / 0.18f)), fminf(1, fabsf(p - 0.48f) / 0.32f)};
      };
      e = shadeSky(base, clouds * (1 - front) * (0.32f + 0.3f * in / 100) * cloudShade(seed, ms, 0.95f, sp));
      e = shadeSky(e, front * (0.2f + 0.25f * in / 100));
      e = fxRain(e, seed, ms, in, sp, rain);
      if (!night && lightningAt(seed + 1, ms, (uint32_t)(lerpf(25000, 8000, in / 100.0f) * speedK(sp)), in, mood, pk)) { o.flash = true; o.flashPeak = pk; }
      break;
    }
    default: break;
  }
  for (int i = 0; i < NCH; i++) { float v = lerpf(base.v[i], e.v[i], mix); o.c.v[i] = v < 0 ? 0 : v > 100 ? 100 : v; }
  if (o.flash) o.flashPeak *= mix;
  return o;
}
// The strike adds to the light already there, up to the cap: even a distant glow is visible by day.
inline float flashDuty(float duty, float peak, float top) { return top > duty ? duty + (top - duty) * peak : duty; }

// ---------- fan ----------
// need = max(temperature, calibrated model or light): 0 = the fan may stay off. Below FAN_SPIN_MIN it does not spin reliably:
// either off or at least that.
enum FanMode { FAN_AUTO = 0, FAN_MARGIN = 1 };
// forced: -1 none, 0..100 imposed value (calibration only). failsafe (too hot / silent sensor) wins over everything.
inline int fanPctFor(int mode, int margin, int need, int forced, bool failsafe) {
  if (failsafe) return 100;
  int p = forced >= 0 ? forced : mode == FAN_MARGIN ? need + margin : need;
  if (p <= 0) return 0;
  return p < FAN_SPIN_MIN ? FAN_SPIN_MIN : p > 100 ? 100 : p;
}

// TC664 duty register (0..15 = 30..100%): 35% = register 1 (34.7%); never more than 0.5% below.
static const float FAN_REG_PCT = 4.6667f;
inline int fanReg(int pct) { int r = (int)ceilf((pct - 30) / FAN_REG_PCT - 0.1f); return r < 0 ? 0 : r > 15 ? 15 : r; }
inline int fanRegPct(int reg) { return 30 + (int)roundf(reg * FAN_REG_PCT); }

// k[i] = degrees above ambient with 100% light and the fan at FAN_LV[i]; NAN = level not calibrated.
static const int FAN_LV[5] = {0, 35, 50, 75, 100};
inline bool fanKFull(const float *k) { for (int i = 0; i < 5; i++) if (isnan(k[i])) return false; return true; }
// Present values within 1..200 and never rising with speed (more fan = fewer degrees).
inline bool fanKValid(const float *k) {
  float prev = 1e9f;
  for (int i = 0; i < 5; i++) { if (isnan(k[i])) continue; if (k[i] < 1 || k[i] > 200 || k[i] > prev) return false; prev = k[i]; }
  return true;
}
// k at any speed: interpolated between the levels present; outside them the nearest one applies.
inline float fanKAt(const float *k, int fan) {
  int lo = -1, hi = -1;
  for (int i = 0; i < 5; i++) { if (isnan(k[i])) continue; if (FAN_LV[i] <= fan) lo = i; if (FAN_LV[i] >= fan && hi < 0) hi = i; }
  if (lo < 0) return hi < 0 ? NAN : k[hi];
  if (hi < 0 || lo == hi) return k[lo];
  return k[lo] + (k[hi] - k[lo]) * (fan - FAN_LV[lo]) / (float)(FAN_LV[hi] - FAN_LV[lo]);
}
// Lowest level (0/35/50/75/100) with amb + light% x k <= target; 100 if none is enough. Only with a complete k.
inline int fanModelLevel(const float *k, float amb, float lightPct, float target) {
  for (int i = 0; i < 5; i++) if (amb + lightPct / 100 * k[i] <= target) return FAN_LV[i];
  return 100;
}

// ---------- thermal failsafe ----------
// Last step before ledcWrite: no colour, effect, strike or master can exceed it. k = thermal ramp (1 normal).
// Silent sensor: capped at 50% (k stays 1, unless the fan is stopped -> k 0).
inline int thermalDuty(int d, int dutyMax, bool tripOrLock, bool sensorLost, float k) {
  if (!tripOrLock && !sensorLost) return d;
  if (k <= 0.002f) return 0;
  int cap = (int)(dutyMax * k);
  if (sensorLost && cap > dutyMax / 2) cap = dutyMax / 2;
  return d < cap ? d : cap;
}
// Ramp of the thermal multiplier towards target: fast down (switches off), slow up (comes back gently after the failsafe).
inline float thermStep(float k, float target, float dt) {
  float tau = target > k ? 1.5f : 0.4f;
  k += (target - k) * (1 - expf(-(dt > 0 ? dt : 0) / tau));
  return fabsf(target - k) < 0.002f ? target : k;
}

// Count of thermal trips: cleared only 24 h after the LAST trip (not by calendar day, nor from the first).
// Different clocks (epoch / uptime) are not compared, the count stays (cautious). The 3rd trip locks.
// Uptime went backwards = restart without the time: elapsed time unknown, so it is cleared (otherwise it would never expire).
inline int tripCountNext(int count, long long lastAt, bool lastEpoch, long long now, bool nowEpoch) {
  if (lastAt && lastEpoch == nowEpoch && (now - lastAt >= 86400 || (!nowEpoch && now < lastAt))) count = 0;
  return count + 1;
}

// ---------- experimental: coral acclimation and algae treatments ----------
// The device stores the start day (local civil days since 1970) and derives each day from the base schedule:
// scaled light and, during recovery, a shortened photoperiod (half cut from sunrise, half from sunset).
inline void civilFromDays(long z, int &y, int &m, int &d) {
  z += 719468;
  long era = (z >= 0 ? z : z - 146096) / 146097, doe = z - era * 146097;
  long yoe = (doe - doe / 1460 + doe / 36524 - doe / 146096) / 365, doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
  long mp = (5 * doy + 2) / 153;
  d = (int)(doy - (153 * mp + 2) / 5 + 1); m = (int)(mp < 10 ? mp + 3 : mp - 9); y = (int)(yoe + era * 400 + (m <= 2));
}

inline int trTotal(int type) { return TR_PROTO[type].blackout + TR_PROTO[type].recovery; }

// Start when a cycle is re-enabled: it resumes from the day it stopped (paused days do not count); never started = today.
inline long resumeStart(long start, long pause, long today) { return !start ? today : pause ? start + (today - pause) : start; }

// Day of the cycle (1 = start day), never below 1.
inline int cycleDay(long start, long today) { long d = today - start + 1; return d < 1 ? 1 : (int)d; }

inline float accFactor(int weeks, int startPct, int day) {
  int td = weeks * 7 > 1 ? weeks * 7 : 1;
  if (day > td) day = td;
  float sp = startPct / 100.0f, t = td > 1 ? (float)(day - 1) / (td - 1) : 1;
  return sp + (1 - sp) * t;
}
enum TrPhase { TR_BLACKOUT, TR_RECOVERY, TR_DONE };
inline int trPhase(int type, int day) { const TrProto &p = TR_PROTO[type]; return day <= p.blackout ? TR_BLACKOUT : day <= trTotal(type) ? TR_RECOVERY : TR_DONE; }
inline float trFactor(int type, int day) {
  const TrProto &p = TR_PROTO[type];
  int ph = trPhase(type, day);
  if (ph == TR_BLACKOUT) return 0;
  if (ph == TR_DONE) return 1;
  float rs = p.recStartPct / 100.0f, t = p.recovery > 1 ? (float)(day - p.blackout - 1) / (p.recovery - 1) : 1;
  return rs + (1 - rs) * t;
}
// Seconds of photoperiod removed today: full on the first day of recovery, zero on the last (recovery only).
inline uint32_t trCutSec(int type, int day) {
  const TrProto &p = TR_PROTO[type];
  if (trPhase(type, day) != TR_RECOVERY) return 0;
  float t = p.recovery > 1 ? (float)(day - p.blackout - 1) / (p.recovery - 1) : 0;
  return (uint32_t)(p.cutH * 3600 * (1 - t));
}

// Light window of the schedule: the longest run of minutes with light >= LIT_PCT and >= LIT_REL of the day's peak
// (moonlight and night can reach 6%: they are not day).
static const float LIT_PCT = 2, LIT_REL = 0.1f;
inline void litWindow(const Step *s, int n, uint32_t &d0, uint32_t &len) {
  d0 = len = 0;
  if (n <= 0) return;
  static float b[1440];  // static: off the web server's stack
  static bool lit[1440];
  float peak = 0;
  for (int i = 0; i < 1440; i++) { b[i] = bright(scheduleAt(s, n, i * 60)); if (b[i] > peak) peak = b[i]; }
  float th = peak * LIT_REL > LIT_PCT ? peak * LIT_REL : LIT_PCT;
  int nLit = 0;
  for (int i = 0; i < 1440; i++) { lit[i] = b[i] >= th; nLit += lit[i]; }
  if (!nLit || nLit == 1440) return;  // always dark or always lit: nothing to shorten
  int first = 0; while (lit[first]) first++;  // start from a dark minute: runs do not cross the beginning
  int bestS = 0, bestL = 0, runS = 0, runL = 0;
  for (int k = 1; k <= 1440; k++) {
    int i = (first + k) % 1440;
    if (lit[i]) { if (!runL) runS = i; runL++; if (runL > bestL) { bestL = runL; bestS = runS; } }
    else runL = 0;
  }
  d0 = bestS * 60; len = bestL * 60;
}
// Clock time -> time of the base schedule with the photoperiod shortened by cut seconds:
// the window [d0, d0+len) becomes [d0+cut/2, d0+len-cut/2), compressed; before and after, the dark at its edges stays.
inline uint32_t warpSec(uint32_t sec, uint32_t d0, uint32_t len, uint32_t cut) {
  if (!len || !cut) return sec % DAY;
  if (cut > len / 2) cut = len / 2;  // never less than half of the light
  uint32_t u = (sec + DAY - d0) % DAY, h = cut / 2;
  if (u >= len) return sec % DAY;
  if (u < h) return (d0 + DAY - 60) % DAY;               // delayed sunrise: still the dark before it
  if (u >= len - (cut - h)) return (d0 + len) % DAY;     // early sunset: already the dark after it
  return (d0 + (uint32_t)((uint64_t)(u - h) * len / (len - cut))) % DAY;
}

// ---------- history ----------
struct HistRow { uint32_t at; uint16_t v10[NCH]; int16_t t10, rpm; int8_t fx; bool manual; };
static const int16_t HIST_NONE = INT16_MIN;
// Puts old samples (in time order) before those collected since this boot; keeps the most recent.
// Valid only until the ring has wrapped. Returns how many it added; senseless data = 0.
inline int histMerge(HistRow *ring, int cap, uint32_t &seq, HistRow *old, int n) {
  if (seq >= (uint32_t)cap) return 0;
  for (int i = 0; i < n; i++) {
    if (old[i].at < 1600000000u || (i && old[i].at <= old[i - 1].at)) return 0;
    if (old[i].fx < -1 || old[i].fx >= FX_COUNT) old[i].fx = -1;
  }
  while (seq && n && old[n - 1].at >= ring[0].at) n--;
  const int k = n < cap - (int)seq ? n : cap - (int)seq;
  memmove(ring + k, ring, seq * sizeof(HistRow));
  memcpy(ring, old + n - k, k * sizeof(HistRow));
  seq += k;
  return k;
}
