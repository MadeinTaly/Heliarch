// What the lights do: the day, cycles, effects, manual, and the last step before the pins.

// ---------- state ----------

uint32_t fnv(const uint8_t *p, size_t n) { uint32_t h = 2166136261u; while (n--) { h ^= *p++; h *= 16777619u; } return h; }

// A lamp over Bluetooth goes on as it was while the ESP32 restarts: starting again from the dark would be a step, not a gentle start.
void startBlend(uint32_t ms) { if (gateway() && ms == BOOT_RAMP_MS) ms = 0; blendFrom = out; blendStart = millis(); blendDur = ms; }

uint64_t uptimeMs() { return esp_timer_get_time() / 1000; }  // millis() wraps after 49.7 days
uint32_t secOfDay() {
  if (!timeOk) return virtualSec(sodSaved, uptimeMs());
  struct tm t = localNow();
  return t.tm_hour * 3600 + t.tm_min * 60 + t.tm_sec;
}

// ---------- experimental: acclimation and algae treatments ----------
void expReset() { expCfg = {0, (uint8_t)cfg.accWeeks, (uint8_t)cfg.accStart, 0, 0, {}, 0, 0, 0, 0}; }
bool expActive() { return expCfg.accOn || expCfg.trOn; }
void saveExp() { prefs.putBytes("exp", &expCfg, sizeof expCfg); }
void schedChanged() { schedHash = fnv(packed, packSteps(sched, nSteps, cfg.n, packed)); litWindow(sched, nSteps, litD0, litLen); }
// Without the date the season is that of the last known day.
void seasonUpdate() {
  int day = season.day;
  if (timeOk) { struct tm t = localNow(); day = yearDay(t.tm_mon + 1, t.tm_mday); moonNow = moonLit(moonAge(time(nullptr))); }
  else if (day < 0) day = prefs.getInt("yday", -1);
  if (!cfg.nYear || day < 0 || day > 364 || day == season.day) return;
  season = seasonAt(cfg.year, cfg.nYear, day);
  if (timeOk) prefs.putInt("yday", day);
  logf("season: %d min of light, %d%%%s", (int)roundf(season.lightMin), (int)roundf(season.intensity), litLen ? "" : ": never dark, only the intensity changes");
}
void expUpdate() {
  seasonUpdate();
  float k = 1; uint32_t cut = 0;
  if (timeOk) {
    struct tm t = localNow();
    expToday = civilDays(t.tm_year + 1900, t.tm_mon + 1, t.tm_mday);
    if (expCfg.trOn) {
      int day = cycleDay(expCfg.trStart, expToday);
      if (trPhase(expCfg.trType, day) == TR_DONE) { expCfg.trOn = 0; expCfg.trPause = 0; saveExp(); logf("treatment %s finished", cfg.tr[expCfg.trType].id); }
      else { k = trFactor(expCfg.trType, day); cut = trCutSec(expCfg.trType, day); }
    }
    int accDay = cycleDay(expCfg.accStart, expToday);
    if (expCfg.accOn && accDay > expCfg.accWeeks * 7) { expCfg.accOn = 0; expCfg.accPause = 0; saveExp(); logf("acclimation finished"); }
    if (!expCfg.trOn && expCfg.accOn) k = accFactor(expCfg.accWeeks, expCfg.accStartPct, accDay);  // the treatment wins
    static float savedK = -1; static uint32_t savedCut;
    if (expActive() && (k != savedK || cut != savedCut)) { savedK = k; savedCut = cut; prefs.putFloat("expk", k); prefs.putUInt("expcut", cut); }
  } else if (expActive()) {
    // Without the time the day is unknown: the light of the last known day stays, never the full day.
    k = prefs.getFloat("expk", expCfg.trOn ? 0 : expCfg.accStartPct / 100.0f); cut = prefs.getUInt("expcut", 0);
  }
  if (k != expK || cut != expCut) {
    logf("experimental: light %d%%, photoperiod -%u min", (int)roundf(k * 100), (unsigned)(cut / 60));
    expK = k; expCut = cut;
    if (!manual) startBlend(3000);
  }
}
// A manual colour or a new schedule replaces the experimental cycle: it stops but keeps its start (it can be resumed).
void expStop(const char *why) {
  if (!expActive()) return;
  if (expCfg.accOn) expCfg.accPause = expToday;
  if (expCfg.trOn) expCfg.trPause = expToday;
  expCfg.accOn = expCfg.trOn = 0; saveExp(); expK = 1; expCut = 0;
  logf("experimental stopped: %s", why);
}
// The season first, then the photoperiod cut of a cycle, which so shrinks with a short day.
uint32_t schedSec() {
  const uint32_t s = secOfDay();
  return warpSec(season.day < 0 ? s : seasonSec(s, litD0, litLen, season.lightMin * 60), litD0, litLen, expCut);
}

// "Moon" slot active: slot light x tonight's moon (without the time the phase is unknown: full slot). Elsewhere the light of the season.
float skyK(uint32_t sec) {
  for (int i = 0; i < nFx; i++) {
    if (fxWin[i].id != FX_MOON) continue;
    uint32_t pos = (sec + DAY - fxWin[i].start) % DAY;
    if (pos < fxWin[i].len) return moonSlotK(moonAge((long long)time(nullptr) - pos), timeOk, pos, fxWin[i].len, season.intensity / 100);
  }
  return season.intensity / 100;
}
bool onlyMoon = false;  // nothing of the day is lit: no lightning, however bright `moon` is
// The day at a time of the base schedule, before the cycles.
Color dayAt(uint32_t s) {
  Color c = scaled(scheduleAt(sched, nSteps, s), skyK(s));
  onlyMoon = bright(c) < 5;
  for (int i = 0; i < cfg.n; i++) c.v[i] = fmaxf(c.v[i], cfg.moon[i] * moonNow);
  return c;
}

Color base() {
  if (manual) return manualTarget;
  switch (baseSource(timeOk, uptimeMs(), nSteps)) {
    case BASE_SCHEDULE: return scaled(dayAt(schedSec()), expK);
    case BASE_DARK: return Color{};
    default: return lastSaved;
  }
}

float dutyF(int c, const Color &o) {
  return dutyFor(o.v[c] / 100 * live.masterPower / 100 * cal[c] / 100, live.gamma, dutyMax * cfg.light[c].minDuty / cfg.maxDuty, dutyMax);
}
int dutyOf(int c, const Color &o) { return (int)(dutyF(c, o) + 0.5f); }
int dither(int c, float d) {
  int n = (int)d;
  ditherAcc[c] += d - n;
  if (ditherAcc[c] >= 1) { ditherAcc[c] -= 1; n++; }
  return n > dutyMax ? dutyMax : n;
}

// ---------- effects ----------

// elapsedMs/seed: in schedule slots the pattern follows the clock (same again after a restart).
void fxStart(int id, int in, int sp, uint32_t durMs, bool man, uint32_t elapsedMs, uint32_t seed) {
  if (fx.id == id && fx.in == in && fx.sp == sp && !fx.stopAt && fx.manual == man && fx.dur == durMs) return;
  fx.id = id; fx.in = in; fx.sp = sp; fx.dur = durMs; fx.manual = man; fx.stopAt = 0;
  fx.start = millis() - elapsedMs; fx.seed = seed ? seed : esp_random();
  logf("effect %s int %d speed %d %s%s", FXN[id], in, sp, man ? "manual" : "from schedule", durMs ? "" : " (endless)");
}
void fxStop(const char *why) {
  if (fx.id < 0 || fx.stopAt) return;
  fx.stopAt = millis();
  logf("effect %s stop (%s)", FXN[fx.id], why);
}

// Effect window of the schedule active now, if any.
int fxWindowNow() {
  if (!timeOk) return -1;
  uint32_t sec = schedSec();
  for (int i = 0; i < nFx; i++) if (fxWin[i].id != FX_MOON && (sec + DAY - fxWin[i].start) % DAY < fxWin[i].len) return i;
  return -1;
}

void fxTick() {
  uint32_t now = millis();
  if (expActive()) fxStop("experimental");  // the cycle is strict: no effects over it
  if (fx.id >= 0 && !fx.stopAt && fx.manual && fx.dur && now - fx.start >= fx.dur) fxStop("duration over");
  if (fx.stopAt && now - fx.stopAt >= FX_OUT_MS) { fx.id = -1; fx.stopAt = 0; }
  if (!fx.manual || fx.id < 0) {
    int w = live.effects_enabled && !manual && !expActive() ? fxWindowNow() : -1;
    if (w >= 0) {
      const FxWin &f = fxWin[w];
      uint32_t inWin = (schedSec() + DAY - f.start) % DAY;
      // duration = the whole slot (the storm spreads arrival/peak/departure over it)
      // The season makes the slot shorter or longer than it is written, and the storm with it.
      const float pace = season.day >= 0 && litLen ? season.lightMin * 60 / litLen : 1;
      fxStart(f.id, f.intensity, f.speed, (uint32_t)(f.len * pace) * 1000UL, false, (uint32_t)(inWin * pace) * 1000UL, f.start * 31 + f.id + 1);
    }
    else if (fx.id >= 0 && !fx.manual) fxStop("window over");
  }
}

// Sets the resolution and the top duty for pwmHz, returns the bits.
int pwmScale() {
  const int bits = pwmBits(PWM_CLOCK, live.pwm_hz), top = (1 << bits) - 1;
  // Where the bits are the whole LEDC timer, all of them set would overflow it: from 100 % to 0 %.
  dutyMax = min(top * cfg.maxDuty / 100, SOC_LEDC_TIMER_BIT_WIDTH > bits ? top : top - 1);
  return bits;
}
void writeDuty(int c, int d) { if (d != lastDuty[c]) { if (!gateway()) ledcWrite(cfg.light[c].pin, d); lastDuty[c] = d; } }

void relayTick() {
  static uint32_t litAt;
  bool lit = false;
  for (int c = 0; c < cfg.n; c++) lit |= lastDuty[c] > 0;
  const bool want = relayNext(relayOn, lit, millis(), litAt);
  if (cfg.relay < 0 || want == relayOn) return;
  relayOn = want; digitalWrite(cfg.relay, relayOn != cfg.relayLow); logf("relay %s", relayOn ? "on" : "off");
}

void render() {
  Color b = base();
  if (blendDur) {
    float k = (float)(millis() - blendStart) / blendDur;
    if (k >= 1) { blendDur = 0; out = b; }
    else for (int i = 0; i < cfg.n; i++) out.v[i] = lerpf(blendFrom.v[i], b.v[i], k);
  } else out = b;

  shown = out;
  bool flash = false; float peak = 0;
  if (fx.id >= 0 && live.effects_enabled) {
    uint32_t now = millis(), el = now - fx.start;
    float mix = fx.stopAt ? 1 - (now - fx.stopAt) / (float)FX_OUT_MS : el / 4000.0f;
    mix = mix < 0 ? 0 : mix > 1 ? 1 : mix;
    FxOut o = applyFx(fx.id, out, fx.seed, el, fx.in, fx.sp, fx.dur, mix);
    shown = o.c;
    // lightning: at most 45 min in a row, then a 15 min pause (repeats like this for hours)
    bool rest = (fx.id == FX_LIGHTNING || fx.id == FX_STORM) && (el / 60000) % 60 >= 45;
    if (o.flash && !rest && (manual || !onlyMoon)) { flash = true; peak = o.flashPeak; }
  }
  float tt = thermTarget();
  static uint32_t lastTherm;
  uint32_t nowT = millis();
  thermK = thermStep(thermK, tt, (nowT - lastTherm) / 1000.0f);  // down in ~1 s, up in ~5 s: after the failsafe the light comes back gently
  lastTherm = nowT;
  if (thermK < 1 || tt < 1) { flash = false; shown = scaled(shown, thermK); }
  for (int c = 0; c < cfg.n; c++) {
    int d = dither(c, dutyF(c, shown));
    if (flash) {
      // peak outside master/gamma, but capped: master < 50 -> at most master x 2
      float cap = live.effects_cap / 100.0f, lim = live.masterPower < 50 ? live.masterPower * 2 / 100 : 1;
      float top = (cap < lim ? cap : lim) * cfg.light[c].flash * cal[c] / 100 * dutyMax;
      d = (int)flashDuty(d, peak, top);
    }
    writeDuty(c, thermalDuty(d, dutyMax, thermTrip || thermLock, sensorLost, thermK));  // last step: applies to everything
  }
  relayTick();
}

size_t colorSize() { return cfg.n * sizeof(float); }
void saveLast(bool force, const Color *src) {  // src: destination colour (out is still ramping)
  const Color &o = src ? *src : out;
  Color c;
  for (int i = 0; i < cfg.n; i++) c.v[i] = roundf(o.v[i] * 10) / 10;
  if (!force && memcmp(&c, &lastSaved, sizeof c) == 0) return;
  lastSaved = c;
  prefs.putBytes("last2", lastSaved.v, colorSize());
}

// Before an intended restart: ramp to dark in 1 s, dark is better than a flash.
void fadeToBlack() {
  if (!cfg.n) { delay(300); return; }  // nothing to fade: only the time for the answer to leave
  saveLast(true);
  prefs.putUInt("sod", secOfDay());
  if (gateway()) { delay(300); return; }  // the lamp holds its level by itself
  Color f = scaled(out, thermK);
  for (int i = 20; i >= 0; i--) {
    Color c = scaled(f, i / 20.0f);
    for (int k = 0; k < cfg.n; k++) ledcWrite(cfg.light[k].pin, thermalDuty(dutyOf(k, c), dutyMax, thermTrip || thermLock, sensorLost, thermK));
    delay(50);
  }
  for (int k = 0; k < cfg.n; k++) lastDuty[k] = -1;
}

// Current colour of the schedule saved at once as the last colour (needs a valid time).
void saveBaseNow() {
  if (manual || !timeOk || !nSteps) return;
  Color b = dayAt(schedSec());
  saveLast(false, &b);
}

// Manual survives a restart (smart plug on a timer): flag, colour and expiry as epoch.
// keepExp: a manual that does not replace the cycle (protective switch-off by the interface). A hold is temporary: the cycle stays.
void persistManual(int holdMin, bool keepExp) {
  if (!holdMin && !keepExp) expStop("manual colour");
  manualExp = manualExpiryEpoch(holdMin, timeOk, time(nullptr));
  if (holdMin > 0 && !manualExp) logf("hold not saved: time unknown, manual stays until AUTO");
  prefs.putBool("man", true);
  prefs.putBytes("mantgt", manualTarget.v, colorSize());
  prefs.putUInt("manexp", manualExp);
}
void clearManual() { manualExp = 0; prefs.putBool("man", false); prefs.putUInt("manexp", 0); }
bool manualIsOff() { return manual && bright(manualTarget) == 0; }
void lightsOff(const char *why) {
  manualTarget = Color{}; manual = true; manualUntil = 0;
  persistManual(0, true); saveLast(false, &manualTarget); startBlend(2000); logf("%s: off", why);
}
