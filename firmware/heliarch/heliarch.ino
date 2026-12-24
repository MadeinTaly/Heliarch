// Heliarch firmware, the same image for every device. What belongs to one device is a JSON file in its memory (config.h):
// a profile.h compiled in seeds it at the first boot, later profiles are imported over HTTP.
#include <WiFi.h>
#include <WebServer.h>
#include <ESPmDNS.h>
#include <ArduinoOTA.h>
#include <DNSServer.h>
#include <Preferences.h>
#include <LittleFS.h>
#include <Update.h>
#include <HTTPClient.h>
#include <esp_ota_ops.h>
#include <Wire.h>
#include <mqtt_client.h>
#include <time.h>
#include <esp_task_wdt.h>
#include <sys/time.h>
#if __has_include("secrets.h")
#include "secrets.h"  // optional: WIFI_SSID, WIFI_PASS and AP_PASS here win over the profile, for profiles that are published
#endif
#if __has_include("profile.h")
#include "profile.h"  // optional: without it the image is the public one
#ifndef P_CONFIG
#error "profile.h comes from an older version: generate it again"
#endif
#endif
#include "config.h"
#ifndef WIFI_SSID
#define WIFI_SSID ""
#endif
#ifndef WIFI_PASS
#define WIFI_PASS ""
#endif
#ifndef AP_PASS
#define AP_PASS ""
#endif

#define FW "1.7.1"  // MAJOR.MINOR.PATCH
const char *const CHIP = CONFIG_IDF_TARGET, *const DEFAULT_PASS = "heliarch";  // the password until one is given
#ifdef SOC_LEDC_SUPPORT_XTAL_CLOCK
const uint32_t PWM_CLOCK = 40000000;  // the core prefers the crystal where LEDC can use it: C3, S2, S3
#else
const uint32_t PWM_CLOCK = 80000000;
#endif
int dutyMax = 0;  // some drivers switch off near 100 % duty

WebServer server(80);
DNSServer dns;
Preferences prefs, sys;  // prefs: state of the profile in use, under its id; sys: what outlives a change of profile
String apPass;
bool portal = false;
uint32_t wifiStart = 0, wifiUpAt = 0;

// ---------- history for the charts ----------
// One sample every 10 minutes, last 3 days. A copy is kept by the broker as a retained MQTT message: after a restart it is
// read back from there, without wearing the flash.
const int HISTN = 432;
HistRow hist[HISTN];
uint32_t histSeq = 0;
enum { HIST_WAIT, HIST_ARRIVED, HIST_DONE };
volatile int histRx = HIST_WAIT;  // nothing is published until DONE: it would overwrite the copy before it is read
uint8_t *histIn = nullptr;
volatile int histInN = 0;
volatile uint32_t mqttUpAt = 0;

// ---------- MQTT (Home Assistant) ----------
esp_mqtt_client_handle_t mqtt = nullptr;
volatile bool mqttUp = false;
String mqttUri;
String uiUrl;  // must end with /
String nickname, theme;
const char *pageTitle() { return nickname.length() ? nickname.c_str() : cfg.title; }
// Time zone as a POSIX rule (the one the ESP understands) and an IANA name (only shown in the interface).
String tzRule, tzName;
String topic(const char *leaf) { return String(cfg.id) + leaf; }
void mqttPub(const char *topic, const String &payload, bool retain = false) {
  if (mqtt && mqttUp) esp_mqtt_client_enqueue(mqtt, topic, payload.c_str(), payload.length(), 0, retain, true);  // queued: the loop does not wait for the network
}

// ---------- log with sequence numbers ----------
const int LOGN = 150;
String logBuf[LOGN];
uint32_t logSeq = 0;
uint32_t logFirst() { return logSeq > LOGN ? logSeq - LOGN : 0; }  // oldest line still in memory
bool timeOk = false;
struct tm localNow() { time_t now = time(nullptr); struct tm t; localtime_r(&now, &t); return t; }
const char *tf(bool b) { return b ? "true" : "false"; }
String jnum(float v, int dec = 2) { return isnan(v) ? String("null") : String(v, (unsigned)dec); }
String chText(const Color &c) { String s; for (int i = 0; i < cfg.n; i++) s += String(i ? " " : "") + cfg.light[i].key + String(c.v[i], 0u); return s; }
void logf(const char *fmt, ...) {
  char b[200];
  va_list a; va_start(a, fmt); vsnprintf(b, sizeof b, fmt, a); va_end(a);
  char ts[24];
  if (timeOk) { struct tm t = localNow(); strftime(ts, sizeof ts, "%d/%m %H:%M:%S", &t); }
  else snprintf(ts, sizeof ts, "+%lus", millis() / 1000);
  String line = String(ts) + " " + b;
  Serial.println(line);
  logBuf[logSeq % LOGN] = line;
  logSeq++;
  if (mqttUp) mqttPub(topic("/log").c_str(), b);
}

// ---------- state ----------
Step sched[MAX_STEPS];
uint8_t packed[MAX_STEPS * sizeof(Step)];  // sched as it is saved
int nSteps = 0;
uint32_t schedHash = 0;
Color lastSaved{}, out{}, manualTarget{};
float master = 100, cal[MAXCH], gammaV = 1.0f;
bool effectsEnabled = true;
int effectsCap = 100, pwmHz = 1000;
bool manual = false;
uint32_t manualUntil = 0;  // millis; 0 = until it returns to AUTO
uint32_t manualExp = 0;    // epoch; survives a restart, 0 = no expiry
Color blendFrom{};
uint32_t blendStart = 0, blendDur = 0;
int lastDuty[MAXCH];

// Effect windows from the schedule.
FxWin fxWin[MAX_FX];
int nFx = 0;

uint32_t fnv(const uint8_t *p, size_t n) { uint32_t h = 2166136261u; while (n--) { h ^= *p++; h *= 16777619u; } return h; }

const uint32_t BOOT_RAMP_MS = 60000;
void startBlend(uint32_t ms) { blendFrom = out; blendStart = millis(); blendDur = ms; }

uint64_t uptimeMs() { return esp_timer_get_time() / 1000; }  // millis() wraps after 49.7 days
uint32_t sodSaved = 43200;  // time of day saved every 10 minutes: the internal clock when the real time is missing
uint32_t secOfDay() {
  if (!timeOk) return virtualSec(sodSaved, uptimeMs());
  struct tm t = localNow();
  return t.tm_hour * 3600 + t.tm_min * 60 + t.tm_sec;
}

// ---------- experimental: acclimation and algae treatments ----------
// The start is stored as a local civil day; today's light factor and photoperiod cut are recomputed every minute.
// *Pause = day the cycle was stopped (0 = not paused): paused days do not count when it resumes.
struct ExpCfg { uint8_t accOn, accWeeks, accStartPct, trOn, trType, pad[3]; int32_t accStart, trStart, accPause, trPause; };
ExpCfg expCfg{};
void expReset() { expCfg = {0, (uint8_t)cfg.accWeeks, (uint8_t)cfg.accStart, 0, 0, {}, 0, 0, 0, 0}; }
long expToday = 0;  // today's civil day (0 = the time was never known)
float expK = 1;
uint32_t expCut = 0, litD0 = 0, litLen = 0;
bool expActive() { return expCfg.accOn || expCfg.trOn; }
void saveExp() { prefs.putBytes("exp", &expCfg, sizeof expCfg); }
void schedChanged() { schedHash = fnv(packed, packSteps(sched, nSteps, cfg.n, packed)); litWindow(sched, nSteps, litD0, litLen); }
void expUpdate() {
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
uint32_t schedSec() { return warpSec(secOfDay(), litD0, litLen, expCut); }

// "Moon" slot active: slot light x tonight's moon (without the time the phase is unknown: full slot).
float moonK(uint32_t sec) {
  if (!timeOk) return 1;
  for (int i = 0; i < nFx; i++) {
    if (fxWin[i].id != FX_MOON) continue;
    uint32_t pos = (sec + DAY - fxWin[i].start) % DAY;
    if (pos < fxWin[i].len) return moonFactor(moonAge((long long)time(nullptr) - pos), pos, fxWin[i].len);
  }
  return 1;
}

Color base() {
  if (manual) return manualTarget;
  switch (baseSource(timeOk, uptimeMs(), nSteps)) {
    case BASE_SCHEDULE: { uint32_t s = schedSec(); return scaled(scheduleAt(sched, nSteps, s), expK * moonK(s)); }
    case BASE_DARK: return Color{};
    default: return lastSaved;
  }
}

float dutyF(int c, const Color &o) {
  float x = o.v[c] / 100 * master / 100 * cal[c] / 100;
  if (x <= 0) return 0;
  if (x >= 1) return dutyMax;
  return powf(x, gammaV) * dutyMax;
}
int dutyOf(int c, const Color &o) { return (int)(dutyF(c, o) + 0.5f); }
// Dithering: the fraction accumulates and now and then adds +1 -> no visible steps in dim light.
float ditherAcc[MAXCH] = {};
int dither(int c, float d) {
  int n = (int)d;
  ditherAcc[c] += d - n;
  if (ditherAcc[c] >= 1) { ditherAcc[c] -= 1; n++; }
  return n > dutyMax ? dutyMax : n;
}

// ---------- thermal failsafe (independent of mode/schedule/effects/master) ----------
// > cfg.crit: lights at zero and fan at 100%, output only: mode/schedule/manual stay as they were. Below cfg.ok it resumes gently.
// 3 trips, each within 24 h of the previous one = locked until released (cleared 24 h after the last trip).
// Silent sensor: fan at 100% and lights capped at 50%; if the fan does not take the command (dead I2C bus) lights at zero.
bool thermTrip = false, thermLock = false, sensorLost = false;
uint32_t thermChange = 0, tripLast = 0;  // tripLast: seconds of the last trip (epoch if tripEpoch, otherwise uptime)
int tripCount = 0;
bool tripEpoch = false;
float thermK = 1;  // final multiplier of the lights, 2 s ramp
bool tc664 = false, fanOff = false, fanErr = false;  // fanOff: TC664 in shutdown (CONFIG bit0), fan stopped; fanErr: last command not delivered
float thermTarget() { return thermTrip || thermLock || (sensorLost && tc664 && (fanOff || fanErr)) ? 0 : 1; }

// ---------- effects ----------
// Manual (API) wins over the schedule's windows. 4 s fade in, 5 s fade out, never a jump except lightning.
struct Fx { int id = -1, in = 50, sp = 50; uint32_t seed = 1, start = 0, dur = 0, stopAt = 0; bool manual = false; } fx;
Color shown{};

// elapsedMs/seed: in schedule slots the pattern follows the clock (same again after a restart).
void fxStart(int id, int in, int sp, uint32_t durMs, bool man, uint32_t elapsedMs = 0, uint32_t seed = 0) {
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

const uint32_t FX_OUT_MS = 5000;
void fxTick() {
  uint32_t now = millis();
  if (expActive()) fxStop("experimental");  // the cycle is strict: no effects over it
  if (fx.id >= 0 && !fx.stopAt && fx.manual && fx.dur && now - fx.start >= fx.dur) fxStop("duration over");
  if (fx.stopAt && now - fx.stopAt >= FX_OUT_MS) { fx.id = -1; fx.stopAt = 0; }
  if (!fx.manual || fx.id < 0) {
    int w = effectsEnabled && !manual && !expActive() ? fxWindowNow() : -1;
    if (w >= 0) {
      const FxWin &f = fxWin[w];
      uint32_t inWin = (schedSec() + DAY - f.start) % DAY;
      // duration = the whole slot (the storm spreads arrival/peak/departure over it)
      fxStart(f.id, f.intensity, f.speed, f.len * 1000UL, false, inWin * 1000UL, f.start * 31 + f.id + 1);
    }
    else if (fx.id >= 0 && !fx.manual) fxStop("window over");
  }
}

// Sets the resolution and the top duty for pwmHz, returns the bits.
int pwmScale() {
  const int bits = pwmBits(PWM_CLOCK, pwmHz), top = (1 << bits) - 1;
  // Where the bits are the whole LEDC timer, all of them set would overflow it: from 100 % to 0 %.
  dutyMax = min(top * cfg.maxDuty / 100, SOC_LEDC_TIMER_BIT_WIDTH > bits ? top : top - 1);
  return bits;
}
void writeDuty(int c, int d) { if (d != lastDuty[c]) { ledcWrite(cfg.light[c].pin, d); lastDuty[c] = d; } }

bool relayOn = false;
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
  if (fx.id >= 0 && effectsEnabled) {
    uint32_t now = millis(), el = now - fx.start;
    float mix = fx.stopAt ? 1 - (now - fx.stopAt) / (float)FX_OUT_MS : el / 4000.0f;
    mix = mix < 0 ? 0 : mix > 1 ? 1 : mix;
    FxOut o = applyFx(fx.id, out, fx.seed, el, fx.in, fx.sp, fx.dur, mix);
    shown = o.c;
    // lightning: at most 45 min in a row, then a 15 min pause (repeats like this for hours)
    bool rest = (fx.id == FX_LIGHTNING || fx.id == FX_STORM) && (el / 60000) % 60 >= 45;
    if (o.flash && !rest) { flash = true; peak = o.flashPeak; }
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
      float cap = effectsCap / 100.0f, lim = master < 50 ? master * 2 / 100 : 1;
      float top = (cap < lim ? cap : lim) * cfg.light[c].flash * cal[c] / 100 * dutyMax;
      d = (int)flashDuty(d, peak, top);
    }
    writeDuty(c, thermalDuty(d, dutyMax, thermTrip || thermLock, sensorLost, thermK));  // last step: applies to everything
  }
  relayTick();
}

size_t colorSize() { return cfg.n * sizeof(float); }
void saveLast(bool force, const Color *src = nullptr) {  // src: destination colour (out is still ramping)
  const Color &o = src ? *src : out;
  Color c;
  for (int i = 0; i < cfg.n; i++) c.v[i] = roundf(o.v[i]);
  if (!force && memcmp(&c, &lastSaved, sizeof c) == 0) return;
  lastSaved = c;
  prefs.putBytes("last2", lastSaved.v, colorSize());
}

// Before an intended restart: ramp to dark in 1 s, dark is better than a flash.
void fadeToBlack() {
  if (!cfg.n) { delay(300); return; }  // nothing to fade: only the time for the answer to leave
  saveLast(true);
  prefs.putUInt("sod", secOfDay());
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
  Color b = scheduleAt(sched, nSteps, secOfDay());
  saveLast(false, &b);
}

// Manual survives a restart (smart plug on a timer): flag, colour and expiry as epoch.
// keepExp: a manual that does not replace the cycle (protective switch-off by the interface). A hold is temporary: the cycle stays.
void persistManual(int holdMin, bool keepExp = false) {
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

void saveConfig() {
  prefs.putFloat("master", master);
  prefs.putFloat("gamma", gammaV);
  prefs.putBytes("cal", cal, colorSize());
  prefs.putBool("fxon", effectsEnabled);
  prefs.putInt("fxcap", effectsCap);
  prefs.putInt("pwmhz", pwmHz);
}

// ---------- I2C: TCN75A temperature, TC664 fan ----------
int i2cSda = -1, i2cScl = -1, tcnAddr = -1, i2cErr = 0;
float tempC = NAN;
String i2cFound;
void i2cOpen(int sda, int scl) { Wire.end(); Wire.begin(sda, scl, 50000); Wire.setTimeOut(20); }
bool i2cScanWith(int sda, int scl) {
  i2cOpen(sda, scl);
  String f; bool any = false;
  for (int a = 0x08; a < 0x78; a++) {
    Wire.beginTransmission(a);
    if (Wire.endTransmission() == 0) { any = true; f += String(f.length() ? "," : "") + "0x" + String(a, HEX); if (a == cfg.tempAddr) tcnAddr = a; if (a == cfg.fanAddr) tc664 = true; }
  }
  if (any) { i2cSda = sda; i2cScl = scl; i2cFound = f; }
  return any;
}
void i2cInit() {
  if (!cfg.hasTemp) return;
  if (!i2cScanWith(cfg.sda, cfg.scl)) { Wire.end(); sensorLost = true; logf("FAILSAFE: I2C silent on GPIO%d/%d, lights at 50%%", cfg.sda, cfg.scl); return; }
  logf("I2C SDA=%d SCL=%d: %s%s%s", i2cSda, i2cScl, i2cFound.c_str(), tcnAddr >= 0 ? " (TCN75A)" : "", tc664 ? " (TC664)" : "");
  if (tcnAddr < 0) { sensorLost = true; logf("FAILSAFE: no temperature sensor, lights at 50%%"); }
}
int i2cRead(int addr, int reg, int n, uint8_t *buf) {
  Wire.beginTransmission(addr); Wire.write(reg);
  if (Wire.endTransmission(false)) return -1;
  if (Wire.requestFrom(addr, n) != n) return -1;
  for (int i = 0; i < n; i++) buf[i] = Wire.read();
  return n;
}
void thermCheck() {
  uint32_t now = millis();
  if (!thermTrip && tempC > cfg.crit) {
    thermTrip = true; thermChange = now;
    bool ep = timeOk; long long tn = ep ? (long long)time(nullptr) : (long long)(uptimeMs() / 1000);
    tripCount = tripCountNext(tripCount, tripLast, tripEpoch, tn, ep);
    tripLast = (uint32_t)tn; tripEpoch = ep;
    prefs.putInt("thcnt", tripCount); prefs.putUInt("thlast", tripLast); prefs.putBool("thepo", tripEpoch);
    if (tripCount >= cfg.trips) { thermLock = true; prefs.putBool("thlock", true); }
    logf("FAILSAFE: %.1f C > %.0f: lights off, fan 100%%%s", tempC, cfg.crit, thermLock ? " - LOCKED (3 times in 24 h)" : "");
  } else if (thermTrip && tempC < cfg.ok) {
    thermTrip = false; thermChange = now;
    logf("failsafe: %.1f C < %.0f, lights back on%s", tempC, cfg.ok, thermLock ? " - still LOCKED" : "");
  }
}

void readTemp() {
  uint8_t b[2];
  if (tcnAddr < 0) return;
  float t = i2cRead(tcnAddr, 0x00, 2, b) == 2 ? (int16_t)((b[0] << 8) | b[1]) / 256.0f : NAN;
  if (!(t >= 0 && t <= 125)) {  // failed or out of range reading = silent sensor
    bool wasLost = sensorLost;
    if (!sensorLost) logf("FAILSAFE: temperature sensor silent, fan 100%% and lights at 50%%");
    sensorLost = true; tempC = NAN;
    if (!wasLost) fanApply();
    if (++i2cErr % 3 == 0) {  // stuck bus: restart it every 3 errors in a row
      i2cOpen(i2cSda, i2cScl);
      if (i2cErr == 3) logf("I2C restarted");
    }
    return;
  }
  i2cErr = 0;
  if (sensorLost) { sensorLost = false; logf("temperature sensor back"); }
  if (isnan(tempC) || fabsf(t - tempC) >= 1.0f) logf("temperature %.1f C", t);
  tempC = t;
  thermCheck();
}
// Fan through the TC664: CONFIG 0x04 bit5 DUTYC=1 -> duty from register 0x06 (0..15 = 30..100%). RPM 0x00 x 50.
// Speed = max(user minimum, need from temperature, need from light): the minimum is only a floor,
// if it heats up it rises by itself to 100%. Below 30% the TC664 does not run. No temperature -> hardware control (VIN).
int fanMode = FAN_AUTO, fanMargin = 0, fanForced = -1, fanNeed = 0, stallBoost = 0;  // fanForced: calibration only (-1 = none), never saved
float fanT0 = 35, fanT1 = 45;
int fanDuty = -1, fanRpm = -1, fanNeedT = 0, fanNeedL = 0, fanNeedM = 0;

// ---------- thermal model (from calibration) ----------
// kCal[i] = steady degrees above ambient with 100% light and the fan at FAN_LV[i] (0, 35, 50, 75, 100). Without a full calibration (NAN) the model is off.
// The lowest level that keeps the lamp below tTarget is the "need from the model". kLive/quality = health of the cooling.
float kCal[5] = {NAN, NAN, NAN, NAN, NAN}, tTarget = 40, tAmb = NAN, kLive = NAN;
int coolQ = -1;
uint32_t darkSince = 0;
float tHist[10]; int tHistN = 0;
bool calibrated() { return fanKFull(kCal); }
bool kLegacy() { return !isnan(kCal[2]) && !isnan(kCal[3]) && !isnan(kCal[4]); }  // old calibration: only 50/75/100
bool i2cWrite(int addr, int reg, uint8_t v) { Wire.beginTransmission(addr); Wire.write(reg); Wire.write(v); return Wire.endTransmission() == 0; }
float lightPct() {  // real light output 0..100
  return bright(shown) * master / 100;
}
void fanApply() {
  if (!tc664) return;
  bool failsafe = isnan(tempC) || thermTrip || thermLock;  // wins over mode, forced minimum and model (fanPctFor)
  int need = 0;
  if (!failsafe) {
    float l = lightPct(), amb = isnan(tAmb) ? 25 : tAmb;
    fanNeedT = tempC <= fanT0 ? 0 : tempC >= fanT1 ? 100 : (int)((tempC - fanT0) / (fanT1 - fanT0) * 100);
    fanNeedL = l > 1 ? max(1, (int)(l * 0.5f)) : 0;  // lights on -> the fan never stops without a calibrated model
    fanNeedM = 0;
    if (calibrated()) {
      fanNeedM = fanModelLevel(kCal, amb, l, tTarget);
      need = max(fanNeedM, fanNeedT);
    } else {
      if (kLegacy() && l > 1) {  // old 50/75/100 calibration: model from 40%
        fanNeedM = 100;
        for (int f = 40; f <= 100; f += 5) if (amb + l / 100 * fanKAt(kCal, f) <= tTarget) { fanNeedM = f; break; }
      }
      need = max(fanNeedT, max(fanNeedL, fanNeedM));
    }
    fanNeed = need;
  }
  int forced = fanForced >= 0 && !(tempC >= 58) ? fanForced : -1;  // above 58 C the calibration's forced value is dropped
  int pct = fanPctFor(fanMode, fanMargin, need, forced, failsafe);
  if (pct > 0) { if (pct + stallBoost < 100) pct += stallBoost; else pct = 100; } else stallBoost = 0;
  if (pct == 0) {
    if (!fanOff && i2cWrite(cfg.fanAddr, 0x04, 0x2B)) { fanOff = true; logf("fan off (need 0)"); }  // CONFIG: DUTYC + SDM
    return;
  }
  int reg = fanReg(pct);
  if (reg == fanDuty && !fanOff) { fanErr = false; return; }
  fanErr = !(i2cWrite(cfg.fanAddr, 0x04, 0x2A) && i2cWrite(cfg.fanAddr, 0x06, reg));
  if (!fanErr) {
    fanDuty = reg; fanOff = false;
    logf("fan %d%% (%s, need %d, temp %.1f C -> %d, light -> %d)%s", fanRegPct(reg), fanMode == FAN_MARGIN ? "margin" : "auto", need, tempC, fanNeedT, fanNeedL, failsafe ? " FAILSAFE" : "");
  }
}
// Ambient = temperature after 60 min with the lights almost off. Real k = (T - ambient) / light, only when steady.
void coolingTick() {
  if (isnan(tempC)) return;
  uint32_t now = millis();
  float l = lightPct();
  if (l < 2) { if (!darkSince) darkSince = now; if (now - darkSince > 3600000UL) tAmb = tempC; }
  else {
    // Saved once a night: without it, after a restart 25 C is assumed and the fan stays at 100% until the next night.
    if (darkSince && now - darkSince > 3600000UL) prefs.putFloat("tamb", tAmb);
    darkSince = 0;
  }
  // 10 min history (one sample a minute)
  static uint32_t lastH; static float lastL; static int lastF;
  if (now - lastH < 60000) return;
  lastH = now;
  bool stable = fabsf(l - lastL) < 2 && fanPct() == lastF;
  lastL = l; lastF = fanPct();
  if (!stable) { tHistN = 0; return; }
  for (int i = 9; i > 0; i--) tHist[i] = tHist[i - 1];
  tHist[0] = tempC; if (tHistN < 10) tHistN++;
  if (tHistN == 10 && fabsf(tHist[0] - tHist[9]) < 0.3f && l > 30 && !isnan(tAmb) && fanPct() > 0) {
    kLive = (tempC - tAmb) / (l / 100);
    if ((calibrated() || kLegacy()) && kLive > 0.5f) coolQ = constrain((int)roundf(100 * fanKAt(kCal, fanPct()) / kLive), 0, 150);
  }
}

void readFan() {
  uint8_t v;
  if (!tc664 || i2cRead(cfg.fanAddr, 0x00, 1, &v) != 1) return;
  fanRpm = v * 50;
  if (fanDuty >= 0 && !fanOff && fanRpm < 400 && stallBoost < 60) { stallBoost += 20; logf("fan stalled: boost +%d", stallBoost); }
  else if (fanRpm >= 400) stallBoost = 0;
}
int fanPct() { return fanOff ? 0 : fanDuty >= 0 ? fanRegPct(fanDuty) : -1; }
void apiFan() {
  JsonDocument d; if (!body(d)) return;
  JsonObject k = d["k"];
  if (!k.isNull()) {
    float v[5]; memcpy(v, kCal, sizeof v);  // may be partial: levels not given stay
    const char *ks[5] = {"0", "35", "50", "75", "100"};
    bool any = false;
    for (int i = 0; i < 5; i++) if (!k[ks[i]].isNull()) { if (!k[ks[i]].is<float>()) return bad("k: numbers required"); v[i] = k[ks[i]]; any = true; }
    if (!any || !fanKValid(v)) return bad("k.0/35/50/75/100: degrees above ambient 1..200, never rising with the fan");
    memcpy(kCal, v, sizeof kCal); prefs.putBytes("kcal2", kCal, sizeof kCal);
    logf("thermal model: k0 %.1f k35 %.1f k50 %.1f k75 %.1f k100 %.1f", kCal[0], kCal[1], kCal[2], kCal[3], kCal[4]);
  }
  if (!d["target"].isNull()) { float t = d["target"] | 40.0f; if (t < 30 || t > cfg.targetMax) return bad("target out of range"); tTarget = t; prefs.putFloat("ttarget", t); }
  if (!d["mode"].isNull()) {
    const char *m = d["mode"] | "";
    if (!strcmp(m, "auto")) fanMode = FAN_AUTO; else if (!strcmp(m, "margin")) fanMode = FAN_MARGIN; else return bad("mode: auto|margin");
    prefs.putUChar("fanmode", fanMode);
  }
  if (!d["margin"].isNull()) {
    int v = d["margin"] | -1;
    if (v < 0 || v > 60) return bad("margin 0..60");
    fanMargin = v; prefs.putInt("fanmargin", v);
  }
  if (!d["min"].isNull()) {  // temporary forced speed (calibration): not saved, -1 removes it, 0 = fan off
    int v = d["min"] | -2;
    if (v < -1 || v > 100) return bad("min -1..100");
    fanForced = v;
  }
  if (!d["t0"].isNull() || !d["t1"].isNull()) {
    float a = d["t0"] | fanT0, b = d["t1"] | fanT1;
    if (a < 20 || b > 70 || b <= a + 2) return bad("t0 >= 20, t1 <= 70, t1 > t0 + 2");
    fanT0 = a; fanT1 = b; prefs.putFloat("fant0", a); prefs.putFloat("fant1", b);
  }
  stallBoost = 0;
  logf("fan: %s, margin %d%%, forced %d, thresholds %.0f-%.0f C", fanMode == FAN_MARGIN ? "margin" : "auto", fanMargin, fanForced, fanT0, fanT1);
  fanApply();
  apiState();
}

void apiI2c() {
  String s = "{\"sda\":" + String(i2cSda) + ",\"scl\":" + i2cScl + ",\"found\":\"" + i2cFound + "\",\"temp\":" + jnum(tempC, 2);
  if (tc664) {
    s += ",\"tc664\":[";
    for (int r = 0; r < 16; r++) { uint8_t v; s += String(r ? "," : "") + (i2cRead(cfg.fanAddr, r, 1, &v) == 1 ? String(v) : String(-1)); }
    s += "]";
  }
  sendJson(200, s + "}");
}

// MQTT commands: the MQTT task queues them, the loop runs them (no races with render/web).
struct MqttCmd { char topic[48], data[256]; };
QueueHandle_t mqttCmdQ;
volatile bool mqttJustUp = false;

String chipModel() { String c = cfg.chip; c.toUpperCase(); return c.length() > 5 ? c.substring(0, 5) + "-" + c.substring(5) : c; }
void mqttDiscovery() {
  const String id = cfg.id;
  const String dev = "\"dev\":{\"ids\":[\"" + id + "_pwm\"],\"name\":\"" + cfg.name + "\",\"mdl\":\"" + chipModel() + "\",\"mf\":\"" + cfg.maker + "\",\"sw\":\"" FW "\"},\"avty_t\":\"" + id + "/status\"}";
  auto pub = [&](const char *kind, const char *leaf, const char *name, const String &rest) {
    mqttPub((String("homeassistant/") + kind + "/" + id + "_" + leaf + "/config").c_str(), String("{\"name\":\"") + name + "\",\"uniq_id\":\"" + id + "_" + leaf + "\"," + rest + "," + dev, true);
  };
  const String st = "\"stat_t\":\"" + id + "/state\",\"val_tpl\":\"{{ ", cmd = "\"cmd_t\":\"" + id;
  mqttPub(("homeassistant/light/" + id + "/config").c_str(), String("{\"name\":\"") + cfg.names[N_LIGHT] + "\",\"uniq_id\":\"" + id + "_light\",\"schema\":\"json\"," + cmd + "/light/set\",\"stat_t\":\"" + id + "/light/state\",\"brightness\":true,\"effect\":true,"
    "\"effect_list\":[\"none\",\"clouds\",\"rain\",\"lightning\",\"storm\",\"ripple\",\"fog\"]," + dev, true);
  auto sensor = [&](const char *leaf, const char *name, const char *key, const char *unit, const char *dc) {
    String c = st + "value_json." + key + " }}\"";
    if (*unit) c += String(",\"unit_of_meas\":\"") + unit + "\",\"stat_cla\":\"measurement\"";
    if (*dc) c += String(",\"dev_cla\":\"") + dc + "\"";
    pub("sensor", leaf, name, c);
  };
  if (cfg.hasTemp) sensor("temp", cfg.names[N_TEMP], "temp", "°C", "temperature");
  if (cfg.hasFan) sensor("fan_rpm", cfg.names[N_FAN_RPM], "fan_rpm", "rpm", "");
  if (cfg.hasFan) sensor("fan_pct", cfg.names[N_FAN], "fan_pct", "%", "");
  if (cfg.hasFan) sensor("cooling", cfg.names[N_COOLING], "cooling", "%", "");
  sensor("rssi", cfg.names[N_RSSI], "rssi", "dBm", "signal_strength");
  sensor("mode", cfg.names[N_MODE], "mode", "", "");
  sensor("effect", cfg.names[N_EFFECT], "effect", "", "");
  sensor("light", cfg.names[N_OUTPUT], "light", "%", "");
  for (int i = 0; i < cfg.n; i++) { const Light &l = cfg.light[i]; String leaf = l.key; leaf.toLowerCase(); sensor(leaf.c_str(), l.label, l.key, "%", ""); }
  pub("sensor", "log", cfg.names[N_LOG], "\"stat_t\":\"" + id + "/log\"");
  if (cfg.hasTemp) pub("binary_sensor", "trip", cfg.names[N_TRIP], "\"dev_cla\":\"heat\"," + st + "'ON' if value_json.trip else 'OFF' }}\"");
  if (cfg.hasTemp) pub("binary_sensor", "lock", cfg.names[N_LOCK], "\"dev_cla\":\"problem\"," + st + "'ON' if value_json.lock else 'OFF' }}\"");
  if (cfg.hasFan) pub("select", "fan_mode", cfg.names[N_FAN_MODE], cmd + "/fan_mode/set\"," + st + "value_json.fan_mode }}\",\"options\":[\"auto\",\"margin\"]");
  if (cfg.hasFan) pub("number", "fan_margin", cfg.names[N_FAN_MARGIN], cmd + "/fan_margin/set\"," + st + "value_json.fan_margin }}\",\"min\":0,\"max\":60,\"unit_of_meas\":\"%\"");
  pub("button", "auto", cfg.names[N_AUTO], cmd + "/auto\"");
}

void mqttState() {
  if (!mqttUp) return;
  char b[448 + 40 * MAXCH];
  const Color s = withMaster(shown);
  const char *fxName = fx.id >= 0 ? FXN[fx.id] : "none";
  snprintf(b, sizeof b, "{\"mode\":\"%s\",%s,\"light\":%.1f,\"master\":%.0f,\"effect\":\"%s\",\"temp\":%s,\"fan_pct\":%d,\"fan_rpm\":%d,\"fan_mode\":\"%s\",\"fan_margin\":%d,"
    "\"cooling\":%s,\"trip\":%s,\"lock\":%s,\"sensor_lost\":%s,\"rssi\":%d,\"uptime\":%lu}",
    manual ? "MANUAL" : "AUTO", chList(s.v, 1).c_str(), lightPct(), master, fxName,
    jnum(tempC, 1).c_str(), fanPct(), fanRpm, fanMode == FAN_MARGIN ? "margin" : "auto", fanMargin, coolQ >= 0 ? String(coolQ).c_str() : "null",
    tf(thermTrip), tf(thermLock), tf(sensorLost), WiFi.RSSI(), millis() / 1000);
  mqttPub(topic("/state").c_str(), b, true);
  snprintf(b, sizeof b, "{\"state\":\"%s\",\"brightness\":%d,\"effect\":\"%s\"}", manualIsOff() ? "OFF" : "ON", (int)roundf(master * 2.55f), fxName);
  mqttPub(topic("/light/state").c_str(), b, true);
}

// The history arrives in pieces (the topic only in the first). true = the message was for it.
bool histChunk(esp_mqtt_event_handle_t e) {
  static bool mine = false;
  if (!e->current_data_offset) { const String t = topic("/history"); mine = e->topic_len == (int)t.length() && !strncmp(e->topic, t.c_str(), e->topic_len); }
  if (!mine) return false;
  const int total = e->total_data_len, row = histSize(cfg.n);
  if (histRx != HIST_WAIT || total <= 0 || total > HISTN * row || total % row) return true;
  if (!histIn) histIn = (uint8_t *)malloc(HISTN * row);
  if (!histIn || e->current_data_offset + e->data_len > total) return true;
  memcpy(histIn + e->current_data_offset, e->data, e->data_len);
  if (e->current_data_offset + e->data_len == total) { histInN = total / row; histRx = HIST_ARRIVED; }
  return true;
}

void mqttEvent(void *, esp_event_base_t, int32_t id, void *data) {
  auto *e = (esp_mqtt_event_handle_t)data;
  if (id == MQTT_EVENT_CONNECTED) {
    mqttUpAt = millis(); mqttUp = true;
    if (histRx == HIST_WAIT) esp_mqtt_client_subscribe(mqtt, topic("/history").c_str(), 0);
    esp_mqtt_client_publish(mqtt, topic("/status").c_str(), "online", 0, 0, 1);
    esp_mqtt_client_subscribe(mqtt, topic("/light/set").c_str(), 0);
    esp_mqtt_client_subscribe(mqtt, topic("/fan_mode/set").c_str(), 0);
    esp_mqtt_client_subscribe(mqtt, topic("/fan_margin/set").c_str(), 0);
    esp_mqtt_client_subscribe(mqtt, topic("/auto").c_str(), 0);
    mqttJustUp = true;  // the loop publishes discovery and state
  } else if (id == MQTT_EVENT_DISCONNECTED) mqttUp = false;
  else if (id == MQTT_EVENT_DATA && histChunk(e)) return;
  else if (id == MQTT_EVENT_DATA && e->topic_len < (int)sizeof(MqttCmd::topic) && e->data_len < (int)sizeof(MqttCmd::data)) {
    MqttCmd c;
    memcpy(c.topic, e->topic, e->topic_len); c.topic[e->topic_len] = 0;
    memcpy(c.data, e->data, e->data_len); c.data[e->data_len] = 0;
    xQueueSend(mqttCmdQ, &c, 0);
  }
}

void mqttStart() {
  if (mqtt) { esp_mqtt_client_stop(mqtt); esp_mqtt_client_destroy(mqtt); mqtt = nullptr; mqttUp = false; }
  if (!mqttUri.length()) { logf("MQTT off"); return; }
  const String status = topic("/status");
  esp_mqtt_client_config_t c = {};
  c.broker.address.uri = mqttUri.c_str();
  c.credentials.client_id = cfg.host;
  c.session.last_will.topic = status.c_str();
  c.session.last_will.msg = "offline";
  c.session.last_will.retain = 1;
  c.outbox.limit = 16384;  // slow broker: the queue must not eat the heap
  mqtt = esp_mqtt_client_init(&c);
  esp_mqtt_client_register_event(mqtt, MQTT_EVENT_ANY, mqttEvent, nullptr);
  esp_mqtt_client_start(mqtt);
  logf("MQTT to %s", mqttUri.c_str());
}

void mqttCommand() {
  if (mqttJustUp) { mqttJustUp = false; mqttDiscovery(); mqttState(); logf("MQTT connected"); }
  MqttCmd c;
  if (xQueueReceive(mqttCmdQ, &c, 0) != pdTRUE) return;
  String t = c.topic, d = c.data;
  if (t == topic("/auto")) { goAuto("MQTT"); }
  else if (t == topic("/fan_mode/set")) { fanMode = d == "margin" ? FAN_MARGIN : FAN_AUTO; prefs.putUChar("fanmode", fanMode); fanApply(); }
  else if (t == topic("/fan_margin/set")) { fanMargin = max(0, min(60, (int)d.toInt())); prefs.putInt("fanmargin", fanMargin); fanApply(); }
  else if (t == topic("/light/set")) {
    JsonDocument j; if (deserializeJson(j, d)) return;
    const char *st = j["state"] | "";
    if (!strcmp(st, "OFF")) lightsOff("MQTT");
    else if (!strcmp(st, "ON") && manualIsOff()) goAuto("MQTT on");
    if (!j["brightness"].isNull()) { master = constrain((int)roundf((float)j["brightness"] / 2.55f), 1, 100); saveConfig(); }
    if (!j["effect"].isNull()) { int id = fxId(j["effect"] | ""); if (id >= 0 && id != FX_MOON) { if (expActive()) logf("MQTT: effect refused, experimental active"); else fxStart(id, 50, 50, 0, true); } else { fxStop("MQTT"); fx.manual = false; } }
  }
  mqttState();
}

// ---------- pins only watched: logged when they change, never driven ----------
int watchLast[MAX_WATCH], gpioChanges = 0;
void monitor() {
  static bool first = true;
  for (int i = 0; i < cfg.nWatch; i++) {
    const Watch &w = cfg.watch[i];
    int v = w.analog ? analogReadMilliVolts(w.pin) : digitalRead(w.pin);
    if (!first && (w.analog ? abs(v - watchLast[i]) > 150 : v != watchLast[i])) { logf("GPIO%d %d -> %d%s", w.pin, watchLast[i], v, w.analog ? " mV" : ""); gpioChanges++; }
    watchLast[i] = v;
  }
  first = false;
}

// ---------- buttons ----------
Button button[MAX_BUTTONS];
// 10 s on a button: for who holds the device and has lost the network or the password. Configuration and day stay.
void forgetNetwork() {
  logf("button: network and password forgotten, restarting");
  Preferences w; w.begin("wifi", false); w.clear();
  w.putString("ssid", ""); w.putString("pass", ""); w.end();  // empty and not missing: compiled values must not come back
  sys.putString("appass", "");
  fadeToBlack();
  ESP.restart();
}
void buttons() {
  for (int i = 0; i < cfg.nButtons; i++) switch (buttonStep(button[i], digitalRead(cfg.buttons[i]) == LOW, millis())) {
    // Already dark, by hand or because it is night: back to the day, never an "off" that would last tomorrow too.
    case PRESS_SHORT: if (manualIsOff() || bright(out) == 0) goAuto("button"); else lightsOff("button"); mqttState(); break;
    case PRESS_LONG: forgetNetwork(); break;
    default: break;
  }
}

// ---------- JSON helpers ----------
Color withMaster(const Color &c) { Color o; for (int i = 0; i < cfg.n; i++) o.v[i] = c.v[i] * master / 100; return o; }
// "A":1.0,"B":2.0
String chList(const float *v, int dec) {
  String s;
  for (int i = 0; i < cfg.n; i++) s += String(i ? ",\"" : "\"") + cfg.light[i].key + "\":" + String(v[i], (unsigned)dec);
  return s;
}
String colorJson(const Color &c) {
  return "{" + chList(c.v, 1) + "}";
}
void sendJson(int code, const String &s) { server.send(code, "application/json", s); }
void bad(const char *msg) { logf("400: %s", msg); sendJson(400, String("{\"error\":\"") + msg + "\"}"); }
bool body(JsonDocument &d) {
  if (deserializeJson(d, server.arg("plain"))) { bad("invalid JSON"); return false; }
  return true;
}
bool pct(JsonVariant v, float &dst) {  // missing = leaves dst; present and outside 0..100 = error
  if (v.isNull()) return true;
  if (!v.is<float>()) return false;
  float x = v.as<float>();
  if (x < 0 || x > 100) return false;
  dst = x; return true;
}

// ---------- API ----------
String fxJson() {
  if (fx.id < 0) return "null";
  long rem = fx.dur ? ((long)fx.dur - (long)(millis() - fx.start)) / 1000 : -1;
  return String("{\"name\":\"") + FXN[fx.id] + "\",\"intensity\":" + fx.in + ",\"speed\":" + fx.sp +
         ",\"remaining_s\":" + rem + ",\"source\":\"" + (fx.manual ? "manual" : "schedule") + "\",\"stopping\":" + tf(fx.stopAt) + "}";
}

// POST /api/effect {"name":"storm","intensity":60,"speed":50,"duration_s":1200}; duration_s 0 = until stopped (even for hours)
void apiEffect() {
  JsonDocument d; if (!body(d)) return;
  int id = fxId(d["name"] | ""), in = d["intensity"] | 50, sp = d["speed"] | 50;
  long dur = d["duration_s"] | (id == FX_STORM ? 1200L : 0L);
  if (id < 0 || id == FX_MOON) return bad("name: clouds|rain|lightning|storm|ripple|fog");
  if (in < 0 || in > 100 || sp < 0 || sp > 100) return bad("intensity/speed 0..100");
  if (dur < 0 || dur > 7 * 86400L) return bad("duration_s 0..604800");
  if (expActive()) { sendJson(409, "{\"error\":\"experimental active: no effects\"}"); return; }
  fxStart(id, in, sp, dur * 1000UL, true);
  apiState();
}

String dutyList() { String s; for (int i = 0; i < cfg.n; i++) s += String(i ? "," : "") + lastDuty[i]; return s; }
void apiState() {
  struct tm t = localNow();
  char ts[12]; strftime(ts, sizeof ts, "%H:%M:%S", &t);
  String s = "{\"fw\":\"" FW "\",\"mode\":\"" + String(manual ? "MANUAL" : "AUTO") + "\",\"time\":\"" + ts +
             "\",\"time_ok\":" + tf(timeOk) + ",\"base\":" + colorJson(base()) + ",\"out\":" + colorJson(withMaster(out)) +
             ",\"duty\":[" + dutyList() + "],\"masterPower\":" + master +
             ",\"effect\":" + fxJson() + ",\"temp\":" + jnum(tempC, 1) +
             ",\"thermal\":{\"trip\":" + tf(thermTrip) + ",\"lock\":" + tf(thermLock) + ",\"sensor_lost\":" + tf(sensorLost) + ",\"crit\":" + cfg.crit + ",\"ok\":" + cfg.ok + "}" +
             ",\"cooling\":{\"calibrated\":" + tf(calibrated()) + ",\"k\":{\"0\":" + jnum(kCal[0]) + ",\"35\":" + jnum(kCal[1]) + ",\"50\":" + jnum(kCal[2]) + ",\"75\":" + jnum(kCal[3]) + ",\"100\":" + jnum(kCal[4]) +
             "},\"target\":" + tTarget + ",\"t_amb\":" + jnum(tAmb) + ",\"k_live\":" + jnum(kLive) + ",\"quality\":" + coolQ + "}" +
             ",\"fan\":{\"pct\":" + fanPct() + ",\"rpm\":" + fanRpm + ",\"mode\":\"" + (fanMode == FAN_MARGIN ? "margin" : "auto") + "\",\"margin\":" + fanMargin + ",\"need\":" + fanNeed + (fanForced >= 0 ? ",\"forced\":" + String(fanForced) : String("")) + ",\"need_temp\":" + fanNeedT + ",\"need_light\":" + fanNeedL + ",\"need_model\":" + fanNeedM + ",\"t0\":" + fanT0 + ",\"t1\":" + fanT1 + ",\"boost\":" + stallBoost + "},\"schedule\":{\"steps\":" + nSteps + ",\"hash\":" + schedHash + "},\"uptime\":" + millis() / 1000 +
             ",\"rssi\":" + WiFi.RSSI() + ",\"heap\":" + ESP.getFreeHeap() + ",\"reset_reason\":" + (int)esp_reset_reason() +
             ",\"exp\":{\"active\":" + tf(expActive()) + ",\"factor\":" + String((int)roundf(expK * 100)) + ",\"cut_min\":" + expCut / 60 + "}" +
             ",\"manual_left_s\":" + (manual && manualUntil ? (int32_t)(manualUntil - millis()) / 1000 : manual && manualExp && timeOk ? (int32_t)(manualExp - time(nullptr)) : 0) + ",\"configured\":" + tf(cfg.n) + ",\"chip\":\"" + CHIP + "\"}";
  sendJson(200, s);
}

String ymdOf(long day) {
  if (!day) return "null";
  int y, m, d; civilFromDays(day, y, m, d);
  char b[40]; snprintf(b, sizeof b, "\"%04d-%02d-%02d\"", y, m, d);
  return b;
}
// State of the experimental cycles, also returned by GET /api/experimental.
String accJson() {
  int td = expCfg.accWeeks * 7, day = expToday && expCfg.accStart ? min(cycleDay(expCfg.accStart, expToday), td) : 1;
  return String("{\"active\":") + tf(expCfg.accOn) + ",\"weeks\":" + expCfg.accWeeks + ",\"startPct\":" + expCfg.accStartPct +
         ",\"startDate\":" + ymdOf(expCfg.accStart) + ",\"totalDays\":" + td + ",\"currentDay\":" + day +
         ",\"factorPct\":" + (int)roundf(accFactor(expCfg.accWeeks, expCfg.accStartPct, day) * 100) + "}";
}
String trJson() {
  int t = expCfg.trType, day = expToday && expCfg.trStart ? cycleDay(expCfg.trStart, expToday) : 1, ph = trPhase(t, day);
  return String("{\"active\":") + tf(expCfg.trOn) + ",\"type\":\"" + cfg.tr[t].id + "\",\"startDate\":" + ymdOf(expCfg.trStart) +
         ",\"currentDay\":" + day + ",\"totalDays\":" + trTotal(t) + ",\"phase\":\"" + (ph == TR_BLACKOUT ? "blackout" : ph == TR_RECOVERY ? "recovery" : "done") +
         "\",\"factorPct\":" + (int)roundf(trFactor(t, day) * 100) + ",\"cutMin\":" + trCutSec(t, day) / 60 + "}";
}
void apiExpGet() {
  sendJson(200, "{\"acclimation\":" + accJson() + ",\"treatment\":" + trJson() + ",\"treatmentCompleted\":false,\"today\":" + ymdOf(expToday) + "}");
}
// day = day of the cycle to (re)start from today; without day and without a start the cycle begins today.
bool expStart(JsonVariant day, int32_t &start) {
  if (!expToday && (!day.isNull() || !start)) { bad("time never received: needed to count the days"); return false; }
  if (!day.isNull()) { int v = day | 0; if (v < 1 || v > 9999) { bad("day 1..9999"); return false; } start = expToday - (v - 1); }
  else if (!start) start = expToday;
  return true;
}
void expReply(const String &summary, bool apply) {
  expUpdate();
  sendJson(200, "{\"ok\":true,\"summary\":" + summary + (apply ? String(",\"applied\":{\"steps\":") + nSteps + "}" : String("")) + "}");
}
void apiExpAcc() {
  JsonDocument d; if (!body(d)) return;
  ExpCfg c = expCfg;
  if (!d["weeks"].isNull()) { int w = d["weeks"] | 0; if (w < 1 || w > 26) return bad("weeks 1..26"); c.accWeeks = w; }
  if (!d["startPct"].isNull()) { int p = d["startPct"] | 0; if (p < 5 || p > 100) return bad("startPct 5..100"); c.accStartPct = p; }
  if (!d["active"].isNull()) c.accOn = d["active"].as<bool>();
  if ((c.accOn || !d["day"].isNull()) && !expStart(d["day"], c.accStart)) return;
  if (!c.accOn && expCfg.accOn) c.accPause = expToday;
  if (!d["day"].isNull()) c.accPause = 0;
  // Re-enabled without day: resumes from the day it stopped; if it had already finished it restarts today.
  if (c.accOn && !expCfg.accOn && d["day"].isNull()) {
    c.accStart = resumeStart(c.accStart, c.accPause, expToday); c.accPause = 0;
    if (cycleDay(c.accStart, expToday) > c.accWeeks * 7) c.accStart = expToday;
  }
  if (c.accOn && !timeOk) return bad("time unknown: the cycle cannot start");
  expCfg = c; saveExp();
  if (c.accOn && manual) goAuto("acclimation");
  logf("acclimation %s, %d weeks from %d%%", c.accOn ? "active" : "stopped", c.accWeeks, c.accStartPct);
  expReply(accJson(), d["apply"] | false);
}
void apiExpTr() {
  JsonDocument d; if (!body(d)) return;
  ExpCfg c = expCfg;
  if (!d["type"].isNull()) { const char *t = d["type"] | ""; int i = 0; while (i < cfg.nTr && strcmp(t, cfg.tr[i].id)) i++; if (i == cfg.nTr) return bad("invalid treatment type"); c.trType = i; }
  if (!d["active"].isNull()) c.trOn = d["active"].as<bool>();
  if ((c.trOn || !d["day"].isNull()) && !expStart(d["day"], c.trStart)) return;
  if (!c.trOn && expCfg.trOn) c.trPause = expToday;
  if (!d["day"].isNull()) c.trPause = 0;
  if (c.trOn && !expCfg.trOn && d["day"].isNull()) {
    c.trStart = resumeStart(c.trStart, c.trPause, expToday); c.trPause = 0;
    if (trPhase(c.trType, cycleDay(c.trStart, expToday)) == TR_DONE) c.trStart = expToday;
  }
  if (c.trOn && !timeOk) return bad("time unknown: the cycle cannot start");
  expCfg = c; saveExp();
  if (c.trOn && manual) goAuto("treatment");
  logf("treatment %s %s, day %d", cfg.tr[c.trType].id, c.trOn ? "active" : "stopped", cycleDay(c.trStart, expToday));
  expReply(trJson(), d["apply"] | false);
}

void apiColor() {
  JsonDocument d; if (!body(d)) return;
  Color c = manual ? manualTarget : out;
  for (int i = 0; i < cfg.n; i++) if (!pct(d[cfg.light[i].key], c.v[i])) return bad("channels: 0..100");
  for (const char *k : {"fade_ms", "hold_min"}) if (!d[k].isNull() && !d[k].is<int>()) return bad("fade_ms and hold_min: integers");
  int fade = d["fade_ms"] | 800, hold = d["hold_min"] | 0;
  if (fade < 0 || fade > 600000 || hold < 0 || hold > 10080) return bad("fade_ms 0..600000, hold_min 0..10080");
  manualTarget = c; manual = true;
  manualUntil = hold ? millis() + hold * 60000UL : 0;
  persistManual(hold, d["keep_exp"] | false); saveLast(false, &manualTarget);
  if (fade) startBlend(fade); else blendDur = 0;
  logf("manual %s fade %d ms hold %d min", chText(c).c_str(), fade, hold);
  apiState();
}

void goAuto(const char *why) {
  manual = false; manualUntil = 0; clearManual(); startBlend(3000);
  saveBaseNow();
  logf("AUTO (%s)", why);
}

bool parseHHMM(const char *t, uint32_t &sec) {
  int h, m, s = 0;
  if (sscanf(t, "%d:%d:%d", &h, &m, &s) < 2 || h < 0 || h > 23 || m < 0 || m > 59 || s < 0 || s > 59) return false;
  sec = h * 3600 + m * 60 + s; return true;
}

// Current format: {"name":"..","points":[{"at":"07:30","A":0,"B":100,"W":20,"ramp_min":90,"fx":{"name":"clouds","intensity":40,"speed":50}}]}
// At "at" the ramp starts from the previous point's colour and lasts ramp_min, then the colour holds until the next point. fx lasts until the next point.
bool schedulePoints(JsonArray pts) {
  if (pts.size() < 1 || pts.size() > MAX_FX) { bad("points: 1 to 32"); return false; }
  static Point p[MAX_FX]; static FxWin fw[MAX_FX];
  int n = 0, nf = 0;
  for (JsonObject o : pts) {
    Point &q = p[n];
    if (!parseHHMM(o["at"] | "", q.at)) { bad("at HH:MM"); return false; }
    float pw = 100;  // optional P, only for old clients
    if (!pct(o["P"], pw)) { bad("P 0..100"); return false; }
    for (int k = 0; k < cfg.n; k++) {
      float v = -1;
      if (!pct(o[cfg.light[k].key], v) || v < 0) { bad("channels 0..100 required"); return false; }
      q.c[k] = foldPower(v, pw);
    }
    long r = o["ramp_min"] | 0L;
    if (r < 0 || r > 1440) { bad("ramp_min 0..1440"); return false; }
    q.ramp = r * 60;
    for (int j = 0; j < n; j++) if (p[j].at == q.at) { bad("duplicate at"); return false; }
    JsonObject f = o["fx"];
    if (!f.isNull()) {
      int id = fxId(f["name"] | ""), in = f["intensity"] | 50, sp = f["speed"] | 50;
      if (id < 0) { bad("unknown fx.name"); return false; }
      if (in < 0 || in > 100 || sp < 0 || sp > 100) { bad("fx intensity/speed 0..100"); return false; }
      fw[nf++] = FxWin{q.at, 0, (uint8_t)id, (uint8_t)in, (uint8_t)sp};
    }
    n++;
  }
  // end of the effect window = next point
  for (int i = 0; i < nf; i++) {
    uint32_t best = DAY;
    for (int j = 0; j < n; j++) { uint32_t dlt = (p[j].at + DAY - fw[i].start) % DAY; if (dlt && dlt < best) best = dlt; }
    fw[i].len = best;
  }
  nSteps = pointsToSteps(p, n, sched, MAX_STEPS);
  memcpy(fxWin, fw, nf * sizeof(FxWin)); nFx = nf;
  return true;
}

void apiSchedulePost() {
  JsonDocument d; if (!body(d)) return;
  if (!d["points"].isNull()) {
    if (schedulePoints(d["points"])) saveSchedule(server.arg("plain"));
    return;
  }
  // Older format (ColorTransitionList), still accepted.
  JsonArray l = d["ColorTransitionList"];
  if (l.isNull()) return bad("points required (or a legacy ColorTransitionList)");
  if (l.size() < 1 || l.size() > MAX_STEPS) return bad("1 to 64 steps");
  static Step tmp[MAX_STEPS];
  static FxWin fw[MAX_FX];
  int n = 0, nf = 0;
  for (JsonObject s : l) {
    int h, m, sec;
    const char *tm = s["Time"] | "";
    const char *sp = strrchr(tm, ' ');  // some clients send "2015/12/01 - 07:30:00"
    if (sp) tm = sp + 1;
    if (sscanf(tm, "%d:%d:%d", &h, &m, &sec) != 3 || h < 0 || h > 23 || m < 0 || m > 59 || sec < 0 || sec > 59) return bad("Time HH:MM:SS");
    long delta = s["DeltaSeconds"] | -1L;
    if (delta < 0 || delta > (long)DAY) return bad("DeltaSeconds 0..86400");
    Step &st = tmp[n];
    st.start = h * 3600 + m * 60 + sec; st.delta = delta;
    // Optional slot effect: {"Effect":{"name":"clouds","intensity":40,"speed":70}} lasts for the whole step.
    JsonObject e = s["Effect"];
    if (!e.isNull()) {
      int id = fxId(e["name"] | ""), in = e["intensity"] | 50, spd = e["speed"] | 50;
      if (id < 0) return bad("unknown Effect.name");
      if (in < 0 || in > 100 || spd < 0 || spd > 100) return bad("Effect intensity/speed 0..100");
      // consecutive steps with the same effect = one window (the pattern does not restart at each step)
      FxWin *last = nf ? &fw[nf - 1] : nullptr;
      if (last && last->id == id && last->intensity == in && last->speed == spd && (last->start + last->len) % DAY == st.start) last->len += delta;
      else if (nf < MAX_FX) fw[nf++] = FxWin{st.start, (uint32_t)delta, (uint8_t)id, (uint8_t)in, (uint8_t)spd};
    }
    float pf = 100, pt = 100;  // optional Power, only for old clients
    if (!pct(s["From"]["Power"], pf) || !pct(s["To"]["Power"], pt)) return bad("Power 0..100");
    for (int k = 0; k < cfg.n; k++) {
      float f = -1, t = -1;
      if (!pct(s["From"][cfg.light[k].id], f) || !pct(s["To"][cfg.light[k].id], t) || f < 0 || t < 0) return bad("From/To: channels 0..100");
      st.from[k] = foldPower(f, pf); st.to[k] = foldPower(t, pt);
    }
    n++;
  }
  memcpy(sched, tmp, n * sizeof(Step));
  memcpy(fxWin, fw, nf * sizeof(FxWin));
  nSteps = n; nFx = nf;
  saveSchedule(server.arg("plain"));
}

void saveSchedule(const String &src) {
  expStop("new schedule");
  schedChanged();
  bool ok = (!nSteps || prefs.putBytes("sched3", packed, nSteps * stepSize(cfg.n))) && prefs.putInt("nsteps3", nSteps);  // nsteps after the blob
  ok = ok && (!nFx || prefs.putBytes("fxw", fxWin, nFx * sizeof(FxWin))) && prefs.putInt("nfx2", nFx);
  if (src.length() >= 3900) logf("schedule: source too large for the editor (%u bytes), saving only the steps", (unsigned)src.length());
  ok = ok && prefs.putString("schedsrc", src.length() < 3900 ? src : String("{}"));
  logf("schedule loaded: %d steps, %d effects, hash %u%s", nSteps, nFx, schedHash, ok ? "" : " - NVS: save failed");
  saveBaseNow();
  if (!manual) startBlend(3000);
  if (!ok) { sendJson(500, "{\"error\":\"schedule applied but not saved (memory)\"}"); return; }
  sendJson(200, String("{\"ok\":true,\"steps\":") + nSteps + ",\"fx\":" + nFx + ",\"hash\":" + schedHash + "}");
}

void apiScheduleGet() {
  if (server.hasArg("src")) { sendJson(200, prefs.getString("schedsrc", "{}")); return; }
  String s = "{\"Period\":86400,\"Steps\":" + String(nSteps) + ",\"hash\":" + schedHash + ",\"ColorTransitionList\":[";
  for (int i = 0; i < nSteps; i++) {
    const Step &st = sched[i];
    auto side = [](const float *v) { String o = "{"; char n[24]; for (int k = 0; k < cfg.n; k++) { snprintf(n, sizeof n, "%g", (double)v[k]); o += String(k ? ",\"" : "\"") + cfg.light[k].id + "\":" + n; } return o + "}"; };
    char b[64];
    snprintf(b, sizeof b, ",\"DeltaSeconds\":%u,\"Time\":\"%02u:%02u:%02u\"}", (unsigned)st.delta, (unsigned)(st.start / 3600), (unsigned)(st.start / 60 % 60), (unsigned)(st.start % 60));
    s += String(i ? "," : "") + "{\"From\":" + side(st.from) + ",\"To\":" + side(st.to) + b;
  }
  sendJson(200, s + "]}");
}

void apiConfigGet() {
  char b[1152];
  snprintf(b, sizeof b, "{\"masterPower\":%.1f,\"gamma\":%.2f,\"cal\":{%s},\"effects_enabled\":%s,\"effects_cap\":%d,\"pwm_hz\":%d,\"mqtt\":\"%s\",\"mqtt_up\":%s,\"ui_url\":\"%s\",\"tz\":\"%s\",\"tz_name\":\"%s\",\"nickname\":\"%s\",\"theme\":\"%s\"}",
           master, gammaV, chList(cal, 0).c_str(), tf(effectsEnabled), effectsCap, pwmHz,
           mqttUri.c_str(), tf(mqttUp), uiUrl.c_str(), tzRule.c_str(), tzName.c_str(), nickname.c_str(), theme.c_str());
  sendJson(200, b);
}

void apiConfigPost() {
  JsonDocument d; if (!body(d)) return;
  float m = master, g = gammaV, c[MAXCH];
  memcpy(c, cal, sizeof c);
  if (!pct(d["masterPower"], m)) return bad("masterPower 0..100");
  if (!d["gamma"].isNull()) { g = d["gamma"].as<float>(); if (g < 0.5f || g > 3.0f) return bad("gamma 0.5..3"); }
  for (int i = 0; i < cfg.n; i++) if (!pct(d["cal"][cfg.light[i].key], c[i])) return bad("cal 0..100");
  int cap = d["effects_cap"] | effectsCap, hz = d["pwm_hz"] | pwmHz;
  if (cap < 0 || cap > 100) return bad("effects_cap 0..100");
  if (hz < 100 || hz > pwmHzMax(cfg.pwmHz)) return bad("pwm_hz: 100 to 4800, or to the freq_hz of the profile if higher");
  String ui = d["ui_url"] | "", mq = d["mqtt"] | "";
  if (!d["ui_url"].isNull() && !uiUrlOk(ui.c_str())) return bad("ui_url: http(s)://.../");
  if (!d["mqtt"].isNull() && mq.length() && !(plainText(mq.c_str()) && mq.startsWith("mqtt://"))) return bad("mqtt: mqtt://host:port or empty to switch off");
  const String nick = d["nickname"] | "", look = d["theme"] | "";
  if (!nicknameOk(nick.c_str())) return bad("nickname: up to 64 bytes, without quotes, backslashes or <>");
  if (!themeOk(look.c_str())) return bad("theme: up to 15 lower case letters");
  String tz = d["tz"] | "", tzn = d["tz_name"] | "";
  if (!d["tz"].isNull() && (!tzRuleOk(tz.c_str()) || !tzNameOk(tzn.c_str()))) return bad("tz: POSIX rule with IANA tz_name");
  master = m; gammaV = g; memcpy(cal, c, sizeof cal); effectsCap = cap;
  if (!d["effects_enabled"].isNull()) effectsEnabled = d["effects_enabled"].as<bool>();
  if (!d["ui_url"].isNull()) { uiUrl = ui; prefs.putString("uiurl", ui); }
  if (!d["nickname"].isNull()) { nickname = nick; prefs.putString("nick", nick); }
  if (!d["theme"].isNull()) { theme = look; prefs.putString("theme", look); }
  if (tz.length() && (tz != tzRule || tzn != tzName)) {
    tzRule = tz; tzName = tzn; prefs.putString("tz", tz); prefs.putString("tzname", tzn);
    setenv("TZ", tz.c_str(), 1); tzset();
    if (timeOk) prefs.putUInt("sod", secOfDay());
    expUpdate();  // the civil day may change
    if (!fx.manual) fx.id = -1;  // fxTick restarts it with the phase of the new time
    if (!manual) startBlend(3000);  // the schedule jumps to another time: a ramp, not a step
    logf("time zone %s (%s)", tzn.c_str(), tz.c_str());
  }
  if (!d["mqtt"].isNull()) { mqttUri = mq; prefs.putString("mqtt", mq); mqttStart(); }
  if (hz != pwmHz) {
    pwmHz = hz;
    const int bits = pwmScale();
    for (int k = 0; k < cfg.n; k++) ledcWrite(cfg.light[k].pin, 0);
    delay(11);  // one period at 100 Hz: the old duty on a coarser scale would be a flash
    for (int k = 0; k < cfg.n; k++) { if (!ledcChangeFrequency(cfg.light[k].pin, pwmHz, bits)) logf("PWM %s: %d Hz refused", cfg.light[k].key, pwmHz); lastDuty[k] = -1; }
  }
  saveConfig();
  logf("config: master %.0f gamma %.2f cal {%s} fx %d cap %d hz %d", master, gammaV, chList(cal, 0).c_str(), effectsEnabled, effectsCap, pwmHz);
  apiConfigGet();
}

const long long EPOCH_MIN = 1700000000;  // below = invalid time
void setClock(long long e) { struct timeval tv{(time_t)e, 0}; settimeofday(&tv, nullptr); }
void apiTime() {
  JsonDocument d; if (!body(d)) return;
  long long e = d["epoch"] | 0LL;
  if (e < EPOCH_MIN) return bad("invalid epoch");
  if ((d["soft"] | false) && timeOk) { sendJson(200, "{\"ok\":true,\"skipped\":true}"); return; }  // the browser sends the time only if it is missing
  setClock(e);
  logf("time set by the browser/API (no NTP)");
  sendJson(200, "{\"ok\":true}");
}

// No Internet means no NTP: the time comes from the HTTP Date header of a device on the network.
// Short timeouts: the loop stops for ~1 s at most.
void httpTime() {
  HTTPClient h;
  h.setTimeout(500); h.setConnectTimeout(500);
  const char *keys[] = {"Date"};
  long long e = -1;
  if (h.begin(cfg.timeUrl)) {
    h.collectHeaders(keys, 1);
    int code = h.sendRequest("HEAD");
    e = code > 0 ? httpDateToEpoch(h.header("Date").c_str()) : -1;
    h.end();
  }
  if (e > EPOCH_MIN) {
    setClock(e);
    logf("time from %s (NTP unavailable)", cfg.timeUrl);
  } else logf("time: no source (NTP, HTTP)");
}

void apiLog() {
  uint32_t since = server.arg("since").toInt();
  uint32_t first = logFirst();
  if (since < first) since = first;
  JsonDocument d;
  d["seq"] = logSeq;
  JsonArray a = d["lines"].to<JsonArray>();
  for (uint32_t i = since; i < logSeq; i++) { JsonObject o = a.add<JsonObject>(); o["s"] = i; o["t"] = logBuf[i % LOGN]; }
  String s; serializeJson(d, s); sendJson(200, s);
}

void histPublish() {
  if (!mqttUp || histRx != HIST_DONE || !histSeq) return;
  const int n = min(histSeq, (uint32_t)HISTN);
  const size_t row = histSize(cfg.n);
  uint8_t *b = (uint8_t *)malloc(n * row);
  if (!b) return;
  for (int i = 0; i < n; i++) packHist(hist[(histSeq - n + i) % HISTN], cfg.n, b + i * row);
  esp_mqtt_client_enqueue(mqtt, topic("/history").c_str(), (const char *)b, n * row, 0, 1, true);
  free(b);
}
// In the loop: merges the copy received from the broker. If none arrives within 60 s of connection there is none: start from here.
void histRestore() {
  if (histRx == HIST_DONE) return;
  if (histRx == HIST_ARRIVED) {
    HistRow *old = (HistRow *)malloc(histInN * sizeof(HistRow));
    for (int i = 0; old && i < histInN; i++) unpackHist(histIn + i * histSize(cfg.n), cfg.n, old[i]);
    logf("history restored from MQTT: %d samples", old ? histMerge(hist, HISTN, histSeq, old, histInN) : 0);
    free(old); free(histIn); histIn = nullptr;
  } else if (!mqttUp || millis() - mqttUpAt < 60000) return;
  histRx = HIST_DONE;
  if (mqttUp) esp_mqtt_client_unsubscribe(mqtt, topic("/history").c_str());  // otherwise our own copies would come back
  histPublish();
}
void histTick() {
  const Color s = withMaster(shown);
  HistRow &h = hist[histSeq++ % HISTN];
  h = {(uint32_t)time(nullptr), {}, isnan(tempC) ? HIST_NONE : (int16_t)lroundf(tempC * 10), (int16_t)fanRpm, (int8_t)fx.id, manual};
  for (int i = 0; i < cfg.n; i++) h.v10[i] = lroundf(s.v[i] * 10);
  histPublish();
}
// In pages: a response fits the TCP buffer, so a client that vanished does not stall the loop (and the failsafe).
void apiHistory() {
  const uint32_t first = histSeq > HISTN ? histSeq - HISTN : 0;
  uint32_t i = constrain((uint32_t)server.arg("since").toInt(), first, histSeq);
  const uint32_t end = min(i + 40, histSeq);
  String s = "{\"seq\":" + String(histSeq) + ",\"next\":" + end + ",\"samples\":[";
  for (bool sep = false; i < end; i++, sep = true) {
    const HistRow &h = hist[i % HISTN];
    char b[120 + 40 * MAXCH];
    Color c; for (int k = 0; k < cfg.n; k++) c.v[k] = h.v10[k] / 10.0f;
    snprintf(b, sizeof b, "%s{\"at\":%lu,%s,\"temp\":%s,\"rpm\":%d,\"mode\":\"%s\",\"effect\":%s%s%s}", sep ? "," : "",
      (unsigned long)h.at, chList(c.v, 1).c_str(), h.t10 == HIST_NONE ? "null" : String(h.t10 / 10.0f, 1).c_str(), h.rpm,
      h.manual ? "MANUAL" : "AUTO", h.fx >= 0 ? "\"" : "", h.fx >= 0 ? FXN[h.fx] : "null", h.fx >= 0 ? "\"" : "");
    s += b;
  }
  sendJson(200, s + "]}");
}

void apiGpio() {
  String s = "{\"pins\":{";
  for (int i = 0; i < cfg.nWatch; i++) s += String(i ? ",\"" : "\"") + cfg.watch[i].pin + "\":" + watchLast[i];
  sendJson(200, s + "},\"changes\":" + gpioChanges + "}");
}

// ---------- page ----------
const char PAGE[] PROGMEM = R"HTML(<!doctype html><meta name=viewport content="width=device-width,initial-scale=1">
<title>%TITLE%</title><style>body{font-family:sans-serif;background:#111;color:#eee;max-width:32rem;margin:auto;padding:1rem}
.r{display:flex;align-items:center;gap:.6rem;margin:1rem 0}input[type=range]{flex:1}b{width:4.5rem}span{width:3rem;text-align:right}
button{padding:.6rem 1rem;margin:.2rem;font-size:1rem}a{color:#6cf}.m{color:#aaa;font-size:.9rem}</style>
<h2>%TITLE%</h2><p id=st class=m></p><button id=auto onclick="post('/api/auto',{})">Back to schedule</button><div id=s></div>
<h3>Effects</h3><div class=r><b>Intensity</b><input id=fi type=range min=0 max=100 value=50><b>Speed</b><input id=fs type=range min=0 max=100 value=50></div>
<div><button onclick="fxs('clouds')">Clouds</button><button onclick="fxs('rain')">Rain</button><button onclick="fxs('lightning')">Lightning</button><button onclick="fxs('storm')">Storm</button><button onclick="fxs('ripple')">Ripple</button><button onclick="fxs('fog')">Fog</button><button onclick="post('/api/effect/stop',{})">Stop</button></div>
<p class=m id=fxst></p><p id=th style="color:#f55;font-weight:bold"></p><h3>Fan</h3><p class=m id=fan></p>
<div class=r><b>Margin</b><input type=range min=0 max=60 id=fm oninput="this.nextElementSibling.textContent=this.value+'%'" onchange="busy=0;post('/api/fan',{mode:'margin',margin:+this.value})" onpointerdown="busy=1"><span></span></div><p class=m id=g></p><p><a href=/log>Log</a> · <a href=/api/schedule>Schedule</a> · <a href=/api/config>Config</a> · <a href=/wifi>Wi-Fi, IP and interface address</a></p>
<script>
const K=%KEYS%;let busy=0;
const post=(u,b)=>fetch(u,{method:'POST',body:JSON.stringify(b)}).then(load);
function row(n,v,call){return `<div class=r><b>${n}</b><input type=range min=0 max=100 value=${Math.round(v)} oninput="this.nextElementSibling.textContent=this.value" onchange="busy=0;${call}" onpointerdown="busy=1"><span>${Math.round(v)}</span></div>`}
function col(k,v){post('/api/color',{[k]:+v,fade_ms:300})}
function mp(v){post('/api/config',{masterPower:+v})}
function fxs(n){post('/api/effect',{name:n,intensity:+fi.value,speed:+fs.value,duration_s:n=='storm'?1200:0})}
function load(){if(busy)return;fetch('/api/state').then(r=>r.json()).then(x=>{
st.textContent=`${x.time} ${x.time_ok?'':'(time unknown) '}· ${x.mode} · schedule ${x.schedule.steps} steps · fw ${x.fw}`;
auto.style.display=x.mode=='MANUAL'?'':'none';
if(!busy){fm.value=x.fan.margin;fm.nextElementSibling.textContent=x.fan.margin+'%'}
th.textContent=x.thermal.lock?'THERMAL LOCK: lights off until released':x.thermal.trip?'FAILSAFE: too hot, lights off':x.thermal.sensor_lost?'Temperature sensor silent: lights at 50%':'';
fan.textContent=`Temperature ${x.temp==null?'?':x.temp+' C'} · fan ${x.fan.pct<0?'hardware':x.fan.pct+'%'} · ${x.fan.rpm<0?'?':x.fan.rpm} rpm · needed for temperature ${x.fan.need_temp}%, for light ${x.fan.need_light}%`;
fxst.textContent=x.effect?`Effect: ${x.effect.name} (${x.effect.source}) int ${x.effect.intensity} speed ${x.effect.speed}${x.effect.remaining_s>=0?' · '+Math.round(x.effect.remaining_s/60)+' min':''}`:'No effect';
s.innerHTML=K.map(([k,n])=>row(n,x.out[k],`col('${k}',this.value)`)).join('')+row('Master',x.masterPower,'mp(this.value)')});
fetch('/api/gpio').then(r=>r.json()).then(m=>g.textContent=Object.entries(m.pins).map(([k,v])=>`GPIO${k} ${v}`).join(' · '))}
load();setInterval(()=>{if(!document.hidden)load()},2000);
fetch('/api/time',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({epoch:Math.floor(Date.now()/1000),soft:true})});</script>)HTML";

String keysJson() { String s = "["; for (int i = 0; i < cfg.n; i++) s += String(i ? "," : "") + "[\"" + cfg.light[i].key + "\",\"" + cfg.light[i].label + "\"]"; return s + "]"; }

// ---------- Wi-Fi / portal ----------
void startPortal() {
  WiFi.mode(WIFI_AP_STA);
  WiFi.softAP(cfg.ap, apPass.c_str());
  // A station that retries by itself changes channel and drops whoever is on the portal: the loop does the retries.
  WiFi.setAutoReconnect(false);
  dns.start(53, "*", WiFi.softAPIP());
  portal = true;
  logf("LAN down, portal %s on 192.168.4.1", cfg.ap);
}

String wcfg(const char *k, const char *def) { Preferences w; w.begin("wifi", true); String v = w.getString(k, def); w.end(); v.replace("'", ""); return v; }
bool staticIp = false;
String wSsid, wPass;  // for WiFi.begin: wcfg strips apostrophes

void wifiPage() {
  // Asynchronous scan: a blocking one froze light and portal for ~2 s. Networks appear on reload.
  static uint32_t scanAt;
  int n = WiFi.scanComplete();
  String o;
  for (int i = 0; i < n; i++) { String s = WiFi.SSID(i); s.replace("<", ""); o += "<option>" + s + "</option>"; }
  if (n == WIFI_SCAN_FAILED || (n >= 0 && millis() - scanAt > 60000)) { WiFi.scanDelete(); WiFi.scanNetworks(true); scanAt = millis(); }
  server.send(200, "text/html", "<!doctype html><meta name=viewport content='width=device-width,initial-scale=1'>"
    "<style>body{font-family:sans-serif;background:#111;color:#eee;max-width:24rem;margin:auto;padding:1rem}"
    "input,button{width:100%;padding:.7rem;margin:.4rem 0;font-size:1rem;box-sizing:border-box}</style>"
    "<h2>Wi-Fi</h2><form method=post action=/wifi><input name=s list=n placeholder='Network (SSID)' value='" + wcfg("ssid", WIFI_SSID) + "' required>"
    "<datalist id=n>" + o + "</datalist><input name=p type=password placeholder='Password (empty = keep it)'>"
    "<h3>Fixed IP (empty = DHCP)</h3><input name=ip placeholder='IP, e.g. 192.168.1.50' value='" + wcfg("ip", "") + "'>"
    "<input name=gw placeholder='Gateway, e.g. 192.168.1.1' value='" + wcfg("gw", "") + "'><input name=mask placeholder='Mask (255.255.255.0)' value='" + wcfg("mask", "") + "'>"
    "<input name=dns placeholder='DNS (empty = gateway)' value='" + wcfg("dns", "") + "'>" + (cfg.n ? "<h3>Interface address</h3><input name=ui placeholder='https://.../' value='" + uiUrl + "'>" : String()) +
    "<button>Save and restart</button></form>" + (cfg.n ? "<p><a style='color:#6cf' href=/mini>Emergency page (colours, effects, fan)</a></p>" : "") +
    "<script>fetch('/api/time',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({epoch:Math.floor(Date.now()/1000),soft:true})})</script>");
}

// Rollback: new firmware stays only if Wi-Fi and page have been up for 60 s within 5 min; otherwise the previous one returns.
bool otaPending() {
  esp_ota_img_states_t st;
  return esp_ota_get_state_partition(esp_ota_get_running_partition(), &st) == ESP_OK && st == ESP_OTA_IMG_PENDING_VERIFY;
}
bool pendingVerify = false;

// Values loaded from memory out of range (corrupt flash, old versions): safe fallback + log.
template <typename T> T fb(const char *name, T v, T lo, T hi, T def) {
  if (v >= lo && v <= hi) return v;
  logf("memory: %s out of range, using the default", name);
  return def;
}
void sanitizeLoaded() {
  master = fb("master", master, 0.0f, 100.0f, 100.0f);
  gammaV = fb("gamma", gammaV, 0.5f, 3.0f, cfg.gamma);
  for (float &c : cal) c = fb("cal", c, 0.0f, 100.0f, 100.0f);
  effectsCap = fb("effects_cap", effectsCap, 0, 100, 100);
  pwmHz = fb("pwm_hz", pwmHz, 100, pwmHzMax(cfg.pwmHz), cfg.pwmHz);
  fanMode = fb("fan_mode", fanMode, 0, 1, 0);
  fanMargin = fb("fan_margin", fanMargin, 0, 60, 0);
  fanT0 = fb("fan_t0", fanT0, 20.0f, 68.0f, 35.0f);
  fanT1 = fb("fan_t1", fanT1, fanT0 + 2, 70.0f, fanT0 + 10);
  tTarget = fb("target", tTarget, 30.0f, cfg.targetMax, cfg.target);
  if (!fanKValid(kCal)) {
    logf("memory: invalid calibration, model off"); for (float &x : kCal) x = NAN;
  }
  for (float &x : lastSaved.v) x = fb("ultimo colore", x, 0.0f, 100.0f, 0.0f);
  for (int i = 0; i < nSteps; i++) {
    const Step &st = sched[i];
    bool ok = st.start < DAY && st.delta <= DAY;
    for (int k = 0; k < cfg.n; k++) ok = ok && st.from[k] >= 0 && st.from[k] <= 100 && st.to[k] >= 0 && st.to[k] <= 100;
    if (!ok) { logf("memory: corrupt schedule (step %d), dropped", i); nSteps = 0; nFx = 0; break; }
  }
  for (int i = 0; i < nFx; i++)
    if (fxWin[i].id > FX_MOON || fxWin[i].start >= DAY || fxWin[i].len > DAY || fxWin[i].intensity > 100 || fxWin[i].speed > 100) {
      logf("memory: corrupt schedule effects, dropped"); nFx = 0; break;
    }
}

void loadLast() {
  if (prefs.getBytesLength("last2") == colorSize()) { prefs.getBytes("last2", lastSaved.v, colorSize()); return; }
}

void loadSched() {
  nSteps = 0;
  if (prefs.isKey("nsteps3")) {
    int n = prefs.getInt("nsteps3", 0);
    if (n > 0 && n <= MAX_STEPS && prefs.getBytesLength("sched3") == n * stepSize(cfg.n)) { prefs.getBytes("sched3", packed, n * stepSize(cfg.n)); unpackSteps(packed, n, cfg.n, sched); nSteps = n; }
    else if (n) logf("corrupt schedule, dropped");
    return;
  }
}

void loadFx() {
  nFx = 0;
  if (prefs.isKey("nfx2")) {
    int n = prefs.getInt("nfx2", 0);
    if (n > 0 && n <= MAX_FX && prefs.getBytesLength("fxw") == n * sizeof(FxWin)) { prefs.getBytes("fxw", fxWin, n * sizeof(FxWin)); nFx = n; }
    return;
  }
}

void loadKCal() {
  if (prefs.getBytesLength("kcal2") == sizeof kCal) { prefs.getBytes("kcal2", kCal, sizeof kCal); return; }
}

bool colorOk(const Color &c) { for (float x : c.v) if (!(x >= 0 && x <= 100)) return false; return true; }
void loadManual() {
  if (!prefs.getBool("man", false)) return;
  Color t;
  if (prefs.getBytesLength("mantgt") != colorSize() || prefs.getBytes("mantgt", t.v, colorSize()) != colorSize() || !colorOk(t)) {
    clearManual(); logf("invalid saved manual, dropped"); return;
  }
  manualTarget = t; manual = true; manualExp = prefs.getUInt("manexp", 0);
  logf("manual restored %s%s", chText(t).c_str(), manualExp ? " (with expiry)" : "");
}

// ---------- configuration in memory ----------
// Two files in LittleFS, next to whatever another firmware has left there. The configuration compiled in is only the seed.
const char *const CONFIG_FILE = "/config.json", *const PROFILE_FILE = "/profile.json", *const TANK_FILE = "/tank.json";
bool seeded = false;  // running on the compiled configuration, not saved yet
void outputLow(int pin) { const ChipPins *c = chipPins(CHIP); if (c && pinDrivable(*c, pin)) { pinMode(pin, OUTPUT); digitalWrite(pin, LOW); } }

String readFile(const char *path) {  // not readString(): at the end of the file it waits one second, and the lights with it
  String s; char b[256];
  File f = LittleFS.open(path);
  for (int n; f && (n = f.read((uint8_t *)b, sizeof b)) > 0;) s.concat(b, n);
  return s;
}
bool writeNew(const char *path, const String &s) {
  const String tmp = String(path) + ".new";
  File f = LittleFS.open(tmp, "w");
  bool ok = f && f.print(s) == s.length();
  f.close();
  return ok && readFile(tmp.c_str()) == s;
}
// Both files are complete before the first rename: a power cut or a full memory leaves the old configuration.
bool saveFiles(const String &config, const String &profile) {
  if (!LittleFS.begin(true)) return false;  // formats only what cannot be mounted
  const String c = String(CONFIG_FILE) + ".new", p = String(PROFILE_FILE) + ".new";
  if (writeNew(CONFIG_FILE, config) && writeNew(PROFILE_FILE, profile) && LittleFS.rename(p, PROFILE_FILE) && LittleFS.rename(c, CONFIG_FILE)) return true;
  LittleFS.remove(c); LittleFS.remove(p);
  return false;
}
// The pins held low at boot: those of the lights, then those an earlier configuration used for lights and nothing uses now.
// A driver still wired to a pin that a new profile forgets would float, and many of them shine at 100 % like that.
void savePins(const Config &c) {
  uint8_t now[MAX_PINS], old[MAX_PINS]; size_t n = 0, had = sys.getBytesLength("pins");
  had = had && had <= sizeof old ? sys.getBytes("pins", old, sizeof old) : 0;
  for (int i = 0; i < c.n; i++) now[n++] = c.light[i].pin;
  for (size_t i = 0; i < had && n < MAX_PINS; i++) if (!pinInUse(c, old[i])) now[n++] = old[i];
  if (n != had || memcmp(now, old, n)) sys.putBytes("pins", now, n);
}

std::unique_ptr<Config> parseText(const char *what, const String &text) {
  JsonDocument d; const char *err = "invalid JSON";
  std::unique_ptr<Config> c;
  if (!deserializeJson(d, text)) c = parseConfig(d, CHIP, err);
  if (!c) logf("%s configuration refused: %s", what, err);
  return c;
}
std::unique_ptr<Config> compiledConfig() {
#ifdef P_CONFIG
  return parseText("compiled", P_CONFIG);
#else
  return nullptr;
#endif
}
std::unique_ptr<Config> savedConfig() {
  if (!LittleFS.begin(false) || !LittleFS.exists(CONFIG_FILE)) return nullptr;
  return parseText("saved", readFile(CONFIG_FILE));
}

// What was compiled in goes to memory, so that later public images keep it. Never from an image on trial: if it is
// rolled back, a wrong network or a wrong configuration must not stay behind.
void seedMemory() {
#ifdef P_CONFIG
  if (seeded) { seeded = !saveFiles(P_CONFIG, P_PROFILE); logf(seeded ? "configuration NOT saved: memory full or faulty" : "configuration saved"); }
#endif
  if (cfg.n) savePins(cfg);
  if (*AP_PASS && !sys.isKey("appass")) sys.putString("appass", AP_PASS);
  Preferences w; w.begin("wifi", false);
  if (*WIFI_SSID && !w.isKey("ssid")) w.putString("ssid", WIFI_SSID);
  if (*WIFI_PASS && !w.isKey("pass")) w.putString("pass", WIFI_PASS);
  w.end();
}

bool adminOk() { if (server.authenticate("admin", apPass.c_str())) return true; server.requestAuthentication(); return false; }

void apiProfileGet() {
  String p = cfg.n && !seeded ? readFile(PROFILE_FILE) : String();
#ifdef P_PROFILE
  if (seeded) p = P_PROFILE;
#endif
  sendJson(200, String("{\"configured\":") + tf(cfg.n) + ",\"fw\":\"" FW "\",\"chip\":\"" + CHIP + "\",\"revert\":" + tf(Update.canRollBack()) + ",\"profile\":" + (p.length() ? p : String("null")) + "}");
}

// The drawing of the tank, changed after the import; null = the one of the profile counts. It moves no output.
void apiTankGet() { sendJson(200, "{\"tank\":" + (LittleFS.exists(TANK_FILE) ? readFile(TANK_FILE) : String("null")) + "}"); }
void apiTankPost() {
  JsonDocument d; if (!body(d)) return;
  String s;
  if (d["tank"].isNull()) { LittleFS.remove(TANK_FILE); return sendJson(200, "{\"ok\":true}"); }
  if (!d["tank"].is<JsonObject>() || measureJson(d["tank"]) > 6144) return bad("tank: an object up to 6 KB, or null");
  serializeJson(d["tank"], s);
  if (!LittleFS.begin(true) || !writeNew(TANK_FILE, s) || !LittleFS.rename(String(TANK_FILE) + ".new", TANK_FILE)) return sendJson(500, "{\"error\":\"memory full or faulty: nothing changed\"}");
  sendJson(200, "{\"ok\":true}");
}

// {"config":{...},"profile":{...},"days":{...},"secrets":{"ssid","pass","password"}}: the last two are optional.
void apiProfilePost() {
  if (!adminOk()) return;
  if (pendingVerify) return bad("new firmware on trial: try again in a minute");  // a restart now would bring the old one back
  JsonDocument d; if (!body(d)) return;
  const char *err;
  std::unique_ptr<Config> c = parseConfig(d["config"], CHIP, err);
  if (!c) return bad(err);
  if (!d["profile"].is<JsonObject>()) return bad("profile required");
  JsonObject fw = d["profile"]["firmware"], sec = d["secrets"];
  fw.remove("password"); fw.remove("wifi");  // the profile is readable by anyone on the network
  if (!d["days"].isNull() && !d["days"]["days"].is<JsonArray>()) return bad("days: {days:[...]} required");
  if (measureJson(d["days"]) > 3800) return bad("too many saved days (max ~3.8 KB)");
  const String ssid = sec["ssid"] | "", pass = sec["pass"] | "", password = sec["password"] | "";
  if (!sec["ssid"].isNull() && (!ssid.length() || ssid.length() > 32)) return bad("secrets.ssid: 1 to 32 characters");
  if (pass.length() && (!ssid.length() || pass.length() < 8 || pass.length() > 63)) return bad("secrets.pass: 8 to 63 characters, with its ssid");
  if (!sec["password"].isNull() && (password.length() < 8 || password.length() > 63)) return bad("secrets.password: 8 to 63 characters");

  auto text = [&](const char *k, String &s) { return d[k].isNull() || (serializeJson(d[k], s) && s.length() == measureJson(d[k])); };  // short = no memory left
  String config, profile, days;
  const bool whole = text("config", config) && text("profile", profile) && text("days", days);
  d.clear();  // room for the copy read back after writing
  if (!whole || !saveFiles(config, profile)) { logf("configuration: save failed"); return sendJson(500, "{\"error\":\"memory full or faulty: nothing changed\"}"); }
  Preferences p; p.begin(c->id, false);  // the imported day, frequency, curve, nickname, theme and tank replace those changed at run time
  for (const char *k : {"pwmhz", "gamma", "nick", "theme", "nsteps3", "sched3", "nfx2", "fxw", "schedsrc", "days"}) if (p.isKey(k)) p.remove(k);
  LittleFS.remove(TANK_FILE);
  if (days.length() && !p.putString("days", days)) logf("days: NVS save failed");
  p.end();
  if (ssid.length()) { Preferences w; w.begin("wifi", false); w.putString("ssid", ssid); w.putString("pass", pass); w.end(); }
  if (password.length()) sys.putString("appass", password);
  savePins(*c);
  logf("new configuration %s, restarting", c->id);
  sendJson(200, "{\"ok\":true,\"restart\":true}");
  fadeToBlack();
  ESP.restart();
}

// The other slot holds the previous image, whatever it was: after an install over another firmware this goes back to it.
void apiRevert() {
  if (!adminOk()) return;
  if (!Update.canRollBack()) return bad("no previous firmware to go back to");
  if (!Update.rollBack()) return sendJson(500, "{\"error\":\"the previous firmware is damaged\"}");
  logf("back to the previous firmware, restarting");
  sendJson(200, "{\"ok\":true,\"restart\":true}");
  fadeToBlack();
  ESP.restart();
}

// Only for a configured device.
void lampRoutes() {
  server.on("/mini", [] { String p = PAGE; p.replace("%TITLE%", pageTitle()); p.replace("%KEYS%", keysJson()); server.send(200, "text/html", p); });
  // Saved days: opaque JSON for the ESP (the interface manages it), only the size is limited.
  server.on("/api/days", HTTP_GET, [] { sendJson(200, prefs.getString("days", "{\"days\":[]}")); });
  server.on("/api/days", HTTP_POST, [] {
    JsonDocument d; if (!body(d)) return;
    if (!d["days"].is<JsonArray>()) return bad("{days:[...]} required");
    String raw = server.arg("plain");
    if (raw.length() > 3800) return bad("too many saved days (max ~3.8 KB)");
    if (!prefs.putString("days", raw)) { logf("days: NVS save failed"); return sendJson(500, "{\"error\":\"memory full or faulty\"}"); }
    logf("days saved: %u", (unsigned)d["days"].size());
    sendJson(200, "{\"ok\":true}");
  });
  server.on("/api/color", HTTP_POST, apiColor);
  server.on("/api/auto", HTTP_POST, [] { goAuto("API"); apiState(); });
  server.on("/api/schedule", HTTP_GET, apiScheduleGet);
  server.on("/api/schedule", HTTP_POST, apiSchedulePost);
  server.on("/api/config", HTTP_GET, apiConfigGet);
  server.on("/api/config", HTTP_POST, apiConfigPost);
  server.on("/api/history", HTTP_GET, apiHistory);
  server.on("/api/gpio", HTTP_GET, apiGpio);
  server.on("/api/i2c", HTTP_GET, apiI2c);
  server.on("/api/fan", HTTP_POST, apiFan);
  server.on("/api/experimental", HTTP_GET, apiExpGet);
  server.on("/api/experimental/acclimation", HTTP_POST, apiExpAcc);
  server.on("/api/experimental/treatment", HTTP_POST, apiExpTr);
  server.on("/api/thermal/unlock", HTTP_POST, [] {
    if (isnan(tempC)) return bad("temperature sensor silent: cannot unlock");
    if (tempC >= cfg.ok) return bad("still too hot to unlock");
    thermLock = false; prefs.putBool("thlock", false); tripCount = 0; prefs.putInt("thcnt", 0);
    logf("thermal lock released by hand"); apiState();
  });
  server.on("/api/tank", HTTP_GET, apiTankGet);
  server.on("/api/tank", HTTP_POST, apiTankPost);
  server.on("/api/effect", HTTP_POST, apiEffect);
  server.on("/api/effect/stop", HTTP_POST, [] { fxStop("API"); fx.manual = false; apiState(); });
  server.on("/api/effects", HTTP_GET, [] {
    sendJson(200, "[{\"name\":\"clouds\",\"desc\":\"scattered clouds (speed: slow/fast)\"},{\"name\":\"rain\",\"desc\":\"overcast with rain\"},"
      "{\"name\":\"lightning\",\"desc\":\"lightning, never at night, 15 min pause every 45\"},{\"name\":\"storm\",\"desc\":\"storm: arrival, peak, departure over duration_s\"},"
      "{\"name\":\"ripple\",\"desc\":\"water ripples\"},{\"name\":\"fog\",\"desc\":\"fog\"}]");
  });
}

void setup() {
  // First of all: outputs low (LEDs off), never floating = 100%. The pins are saved apart, readable before the file system.
  sys.begin("heliarch", false);
  uint8_t pins[MAX_PINS];
  const size_t known = sys.getBytes("pins", pins, sizeof pins);
  for (size_t i = 0; i < known; i++) outputLow(pins[i]);
  std::unique_ptr<Config> own;
  if (!known && (own = compiledConfig())) for (int i = 0; i < own->n; i++) outputLow(own->light[i].pin);
  if (std::unique_ptr<Config> saved = savedConfig()) cfg = *saved;
  else if (own || (own = compiledConfig())) { cfg = *own; seeded = true; }
  own.reset();
  for (int i = 0; i < cfg.n; i++) outputLow(cfg.light[i].pin);
  if (cfg.relay >= 0) { digitalWrite(cfg.relay, cfg.relayLow); pinMode(cfg.relay, OUTPUT); digitalWrite(cfg.relay, cfg.relayLow); }
  pendingVerify = otaPending();
  if (pendingVerify && !cfg.n) esp_ota_mark_app_invalid_rollback_and_reboot();  // at once: nobody drives the lights here. Returns only if there is no image to go back to

  for (int i = 0; i < cfg.nWatch; i++) pinMode(cfg.watch[i].pin, INPUT);
  for (int i = 0; i < cfg.nButtons; i++) pinMode(cfg.buttons[i], INPUT_PULLUP);
  for (int i = 0; i < cfg.n; i++) { cal[i] = 100; lastDuty[i] = -1; }
  if (cfg.n) prefs.begin(cfg.id, false);  // without a configuration it stays closed: reads give the defaults, writes do nothing
  loadLast();
  master = prefs.getFloat("master", 100);
  gammaV = prefs.getFloat("gamma", cfg.gamma);
  if (prefs.getBytesLength("cal") == colorSize()) prefs.getBytes("cal", cal, colorSize());
  if (prefs.isKey("fxon")) effectsEnabled = prefs.getBool("fxon", true);
  mqttUri = prefs.getString("mqtt", cfg.mqtt);
  uiUrl = prefs.getString("uiurl", cfg.uiUrl);
  nickname = prefs.getString("nick", cfg.nickname); theme = prefs.getString("theme", cfg.theme);
  tzRule = prefs.getString("tz", cfg.tz); tzName = prefs.getString("tzname", cfg.tzName);
  effectsCap = prefs.getInt("fxcap", 100);
  pwmHz = prefs.getInt("pwmhz", cfg.pwmHz);
  loadSched();
  sodSaved = prefs.getUInt("sod", 43200) % DAY;
  schedChanged();
  loadFx();
  expReset();
  if (prefs.getBytesLength("exp") == sizeof expCfg) prefs.getBytes("exp", &expCfg, sizeof expCfg);
  if (expCfg.trType >= max(cfg.nTr, 1) || expCfg.accWeeks < 1 || expCfg.accWeeks > 26 || expCfg.accStartPct < 5 || expCfg.accStartPct > 100) { expReset(); logf("invalid saved experimental, reset"); }
  expUpdate();
  if (pwmHz < 100 || pwmHz > pwmHzMax(cfg.pwmHz)) pwmHz = cfg.pwmHz;  // must be valid before the attach
  const int bits = pwmScale();
  for (int i = 0; i < cfg.n; i++) { if (!ledcAttach(cfg.light[i].pin, pwmHz, bits)) logf("PWM %s: %d Hz refused", cfg.light[i].key, pwmHz); ledcWrite(cfg.light[i].pin, 0); }
  out = Color{};
  loadManual();
  startBlend(BOOT_RAMP_MS);  // ALWAYS from dark: full colour in 1 minute

  Serial.begin(115200);
  mqttCmdQ = xQueueCreate(4, sizeof(MqttCmd));
  logf("boot fw " FW "%s, reset %d, last %s, schedule %d steps", pendingVerify ? " (on trial)" : "", (int)esp_reset_reason(),
       chText(lastSaved).c_str(), nSteps);

  thermLock = cfg.hasTemp && prefs.getBool("thlock", false);  // without a sensor nothing could ever release it
  tripCount = prefs.getInt("thcnt", 0); tripLast = prefs.getUInt("thlast", 0); tripEpoch = prefs.getBool("thepo", false);
  loadKCal(); tTarget = constrain(prefs.getFloat("ttarget", cfg.target), 30.0f, cfg.targetMax);
  tAmb = prefs.getFloat("tamb", NAN); if (!(tAmb >= 0 && tAmb <= 45)) tAmb = NAN;
  fanMode = prefs.getUChar("fanmode", FAN_AUTO); fanMargin = prefs.getInt("fanmargin", 0); fanT0 = prefs.getFloat("fant0", cfg.fanT0); fanT1 = prefs.getFloat("fant1", cfg.fanT1);
  sanitizeLoaded();
  if (!nSteps) {  // after sanitizeLoaded: a corrupt schedule that was dropped ends up here
    memcpy(sched, cfg.day, sizeof sched); nSteps = cfg.nDay; memcpy(fxWin, cfg.fx, sizeof fxWin); nFx = cfg.nFx;
    logf(nSteps ? "no schedule: day from the profile" : "not configured: no output is driven, waiting for a profile");
    schedChanged();
  }
  i2cInit();
  configTzTime(tzRule.c_str(), "pool.ntp.org", "time.google.com", cfg.ntp);

  apPass = sys.getString("appass", AP_PASS);
  if (!apPass.length()) apPass = DEFAULT_PASS;
  if (!pendingVerify) seedMemory();
  Preferences w; w.begin("wifi", true);
  wSsid = w.getString("ssid", WIFI_SSID); wPass = w.getString("pass", WIFI_PASS);
  w.end();
  WiFi.setHostname(cfg.host);
  WiFi.persistent(false);  // WiFi.begin retries do not rewrite the flash
  WiFi.mode(WIFI_STA);
  // Optional fixed IP (/wifi page). If it does not connect within 30 s it goes back to DHCP (see loop).
  IPAddress ip, gw, mask(255, 255, 255, 0), dns;
  if (ip.fromString(wcfg("ip", "")) && gw.fromString(wcfg("gw", ""))) {
    mask.fromString(wcfg("mask", "255.255.255.0"));
    if (!dns.fromString(wcfg("dns", ""))) dns = gw;
    staticIp = WiFi.config(ip, gw, mask, dns);
    logf("fixed IP %s", ip.toString().c_str());
  }
  WiFi.begin(wSsid.c_str(), wPass.c_str());  // non-blocking: rendering starts at once
  wifiStart = millis();

  ArduinoOTA.setHostname(cfg.host);
  ArduinoOTA.setPassword(apPass.c_str());  // the same as /update
  ArduinoOTA.onStart([] { logf("OTA start"); fadeToBlack(); });
  ArduinoOTA.onError([](ota_error_t e) { logf("OTA error %d", (int)e); });
  ArduinoOTA.onProgress([](unsigned, unsigned) { esp_task_wdt_reset(); });  // the OTA holds the loop for the whole transfer

  // "/" = stub that loads the real interface from uiUrl (no weight on the ESP, updates by itself); no network -> /mini.
  server.on("/", [] {
    if (portal) { server.sendHeader("Location", "/wifi"); server.send(302); return; }  // no Internet on the portal: local page
    const String src = cfg.n ? uiUrl + "app.js" : String("https://madeintaly.github.io/Heliarch/setup.js"), local = cfg.n ? "/mini" : "/wifi";
    server.send(200, "text/html", String("<!doctype html><meta charset=utf-8><meta name=viewport content='width=device-width,initial-scale=1'><title>") + pageTitle() + "</title>"
      "<body style='background:#0f2a2b;color:#eee;font-family:sans-serif'>Loading...<script>var s=document.createElement('script');s.src='" + src +
      "';s.onerror=function(){location.href='" + local + "'};" + (cfg.n ? String("setTimeout(function(){if(!window.") + cfg.uiReady + "&&!document.querySelector('nav'))location.href='/mini'},8000);" : String()) + "document.head.appendChild(s)</script>");
  });
  server.on("/api/state", HTTP_GET, apiState);
  server.on("/api/time", HTTP_POST, apiTime);
  server.on("/api/log", HTTP_GET, apiLog);
  server.on("/api/profile", HTTP_GET, apiProfileGet);
  server.on("/api/profile", HTTP_POST, apiProfilePost);
  server.on("/api/revert", HTTP_POST, apiRevert);
  if (cfg.n) lampRoutes();
  server.on("/log", [] {
    uint32_t first = logFirst();
    server.setContentLength(CONTENT_LENGTH_UNKNOWN);
    server.send(200, "text/plain; charset=utf-8", "");
    for (uint32_t i = first; i < logSeq; i++) server.sendContent(logBuf[i % LOGN] + "\n");
    server.sendContent("");
  });
  // /update: firmware by POST from a computer (curl -u admin:... -F image=@fw.bin), no inbound port needed there
  static bool updDone = false;  // true only with a file received whole and valid
  server.on("/update", HTTP_POST, [] {
    if (!adminOk()) return;
    bool ok = updDone;
    logf(ok ? "web update ok, restarting" : "web update failed");
    server.send(ok ? 200 : 500, "text/plain", ok ? "OK, restarting" : Update.errorString());
    if (ok) { delay(300); ESP.restart(); }
  }, [] {
    if (!server.authenticate("admin", apPass.c_str())) return;
    HTTPUpload &u = server.upload();
    if (u.status == UPLOAD_FILE_START) { logf("web update start"); updDone = false; fadeToBlack(); Update.begin(UPDATE_SIZE_UNKNOWN); }
    else if (u.status == UPLOAD_FILE_WRITE) { Update.write(u.buf, u.currentSize); esp_task_wdt_reset(); }
    else if (u.status == UPLOAD_FILE_END) updDone = Update.end(true);
    else if (u.status == UPLOAD_FILE_ABORTED) { Update.abort(); logf("web update aborted"); }
  });
  server.on("/wifi", HTTP_GET, wifiPage);
  server.on("/wifi", HTTP_POST, [] {
    Preferences w; w.begin("wifi", false);
    IPAddress a;
    for (const char *k : {"ip", "gw", "mask", "dns"}) if (server.arg(k).length() && !a.fromString(server.arg(k))) { w.end(); return bad("invalid IP address"); }
    if (server.arg("ip").length() && !server.arg("gw").length()) { w.end(); return bad("a fixed IP needs the gateway"); }
    String u = server.arg("ui");
    if (u.length() && !uiUrlOk(u.c_str())) { w.end(); return bad("interface address: http(s)://.../"); }
    w.putString("ssid", server.arg("s"));
    if (server.arg("p").length()) w.putString("pass", server.arg("p"));
    for (const char *k : {"ip", "gw", "mask", "dns"}) w.putString(k, server.arg(k));
    w.end();
    if (u.length()) { uiUrl = u; prefs.putString("uiurl", u); }
    logf("new network %s, restarting", server.arg("s").c_str());
    server.send(200, "text/html", "Saved, restarting...");
    fadeToBlack();
    ESP.restart();
  });
  server.onNotFound([] {
    if (!portal) { server.send(404, "text/plain", "?"); return; }
    server.sendHeader("Location", "http://192.168.4.1/wifi");
    server.send(302);
  });
  server.begin();
  esp_task_wdt_config_t wdt{30000, 0, true};  // loop stuck for 30 s = restart
  esp_task_wdt_reconfigure(&wdt);
  enableLoopWDT();
}

void loop() {
  static uint32_t lastRender, lastMon, lastSave, lastAlive, lastEmpty;
  static bool wasUp = false, netStarted = false, firstEmpty = true;
  uint32_t now = millis();

  if (now - lastRender >= 5) { lastRender = now; fxTick(); render(); }

  bool up = WiFi.status() == WL_CONNECTED;
  if (up != wasUp) {
    wasUp = up;
    if (up) {
      logf("Wi-Fi up, IP %s", WiFi.localIP().toString().c_str());
      wifiUpAt = now;
      if (!netStarted) { MDNS.begin(cfg.host); ArduinoOTA.begin(); mqttStart(); netStarted = true; }
      if (portal) { dns.stop(); WiFi.softAPdisconnect(true); WiFi.mode(WIFI_STA); WiFi.setAutoReconnect(true); portal = false; logf("portal closed"); }
    } else logf("Wi-Fi down");
  }
  static uint32_t lastUp, lastTry;
  if (up || !lastUp) lastUp = now;
  // Only if it never connected: a Wi-Fi drop is not a wrong fixed IP.
  if (!up && staticIp && !wifiUpAt && now - wifiStart > 30000) {  // wrong fixed IP: back to DHCP, the device stays reachable
    logf("fixed IP does not work: back to DHCP");
    staticIp = false;
    WiFi.config(INADDR_NONE, INADDR_NONE, INADDR_NONE);
    WiFi.disconnect(); WiFi.begin(wSsid.c_str(), wPass.c_str());
    wifiStart = lastUp = now;
  }
  if (!up && !portal && (!staticIp || wifiUpAt) && now - lastUp > 30000) { startPortal(); lastTry = now; }
  // On the portal the network is retried every minute, every 5 if someone is connected to the AP (so as not to drop them).
  if (portal && !up && now - lastTry > (WiFi.softAPgetStationNum() ? 300000u : 60000u)) {
    lastTry = now;
    WiFi.begin(wSsid.c_str(), wPass.c_str());
  }
  if (portal) dns.processNextRequest();
  server.handleClient();
  if (netStarted) ArduinoOTA.handle();

  if (!timeOk && time(nullptr) > EPOCH_MIN) {
    timeOk = true;
    logf("time ok");
    expUpdate();  // at once: during a blackout the boot ramp must aim at dark
    // from the waiting dark or the internal clock to the real schedule, always in a slow ramp
    if (!manual) startBlend(BOOT_RAMP_MS);
  }
  // Board LED, active low: off once Wi-Fi and time are there
  static bool boardLedOff;
  if (cfg.led >= 0 && !boardLedOff && up && timeOk) { pinMode(cfg.led, OUTPUT); digitalWrite(cfg.led, HIGH); boardLedOff = true; logf("board LED off"); }
  // No NTP 20 s after Wi-Fi: try HTTP Date every 5 minutes until the time is known.
  static uint32_t lastHttpTime;
  if (*cfg.timeUrl && !timeOk && up && now - wifiUpAt > 20000 && (!lastHttpTime || now - lastHttpTime > 300000)) { lastHttpTime = now; httpTime(); }
  if (manual && manualUntil && (int32_t)(now - manualUntil) >= 0) goAuto("hold over");
  if (manual && manualExpired(manualExp, timeOk, time(nullptr))) goAuto("manual expired");
  // Time not recovered: the schedule resumes from where it was (even over a manual), in a slow ramp.
  static bool virtStarted;
  if (!timeOk && !virtStarted && nSteps && now >= TIME_FALLBACK_MS) {
    virtStarted = true;
    uint32_t s = secOfDay();
    logf("time not recovered: schedule on the internal clock from %02u:%02u", (unsigned)(s / 3600), (unsigned)(s / 60 % 60));
    if (manual && manualExp) goAuto("time unknown");  // expiry cannot be evaluated; a manual without expiry (e.g. off) stays
    startBlend(BOOT_RAMP_MS);
  }
  static uint32_t lastSod, lastExp;
  if (now - lastExp >= 60000) { lastExp = now; expUpdate(); }
  if (now - lastSod >= 600000) { lastSod = now; prefs.putUInt("sod", secOfDay()); }  // every 10 min: flash wear

  if (pendingVerify && cfg.n) {
    if (up && now - wifiUpAt > 60000) { esp_ota_mark_app_valid_cancel_rollback(); pendingVerify = false; logf("new firmware confirmed"); seedMemory(); }
    else if (now > 300000) { logf("new firmware not healthy: back to the previous one"); fadeToBlack(); esp_ota_mark_app_invalid_rollback_and_reboot(); }
  }
  if (now - lastMon >= 200) { lastMon = now; monitor(); }
  buttons();
  mqttCommand();
  histRestore();
  static uint32_t lastState;
  if (now - lastState >= 30000) { lastState = now; mqttState(); }
  static uint32_t lastHist;
  if (timeOk && now > 90000 && (!histSeq || now - lastHist >= 600000)) { lastHist = now; histTick(); }
  static uint32_t lastTemp;
  if (now - lastTemp >= 10000) { lastTemp = now; if (tcnAddr >= 0) readTemp(); readFan(); fanApply(); coolingTick(); }
  if (now - lastSave >= 600000) { lastSave = now; saveLast(false); }
  if (cfg.n && (firstEmpty ? now > 30000 : now - lastEmpty >= 3600000)) {
    firstEmpty = false; lastEmpty = now;
    if (!nSteps) logf("empty schedule: keeping the last colour");
    else if (!timeOk) logf(baseSource(timeOk, uptimeMs(), nSteps) == BASE_SCHEDULE ? "time unknown: schedule on the internal clock" : "time unknown: waiting in the dark");
  }
  if (now - lastAlive >= 600000) { lastAlive = now; logf("alive, heap %u (largest block %u, minimum %u), rssi %d", ESP.getFreeHeap(), (unsigned)heap_caps_get_largest_free_block(MALLOC_CAP_8BIT), ESP.getMinFreeHeap(), up ? WiFi.RSSI() : 0); }
}
