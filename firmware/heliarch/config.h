// Reads the configuration written by tools/heliarch.mjs. Types and lengths are checked here, values in configError().
#pragma once
#include <ArduinoJson.h>
#include <memory>
#include <new>
#include "core.h"

inline bool readText(JsonVariantConst j, char *dst, size_t size) {
  const char *s = j.as<const char *>();
  if (!s || strlen(s) >= size) return false;
  strcpy(dst, s); return true;
}
template <size_t N> bool readText(JsonVariantConst j, char (&dst)[N]) { return readText(j, dst, N); }
inline bool readInt(JsonVariantConst j, int &dst) { if (!j.is<int>()) return false; dst = j; return true; }
inline bool readNum(JsonVariantConst j, float &dst) { if (!j.is<float>()) return false; dst = j; return true; }
// Profiles may hold fractions where a whole percent is enough.
inline bool readWhole(JsonVariantConst j, int &dst) { float f; if (!readNum(j, f) || !within(f, -1e6f, 1e6f)) return false; dst = (int)f; return true; }

// Settings from a configuration or from POST /api/config, which look the same. What is missing stays as it was.
inline const char *readSettings(JsonVariantConst j, Settings &s) {
#define X(name, key, least, most, usual) if (!j[#name].isNull() && !readNum(j[#name], s.name)) return #name ": a number";
  SETTINGS_NUMBER(X)
#undef X
#define X(name, key, least, most, usual) if (!j[#name].isNull() && !readInt(j[#name], s.name)) return #name ": a whole number";
  SETTINGS_WHOLE(X)
#undef X
#define X(name, key, usual) if (!j[#name].isNull()) { if (!j[#name].is<bool>()) return #name ": true or false"; s.name = j[#name]; }
  SETTINGS_FLAG(X)
#undef X
#define X(name, key, longest, rule, hint, usual) if (!j[#name].isNull() && !readText(j[#name], s.name)) return #name ": up to " #longest " characters";
  SETTINGS_TEXT(X)
#undef X
  return nullptr;
}

// nullptr = c is complete and safe to use; otherwise what is wrong, and c must not be used.
inline const char *readConfig(JsonVariantConst j, const char *chip, Config &c) {
  int v = 0;
  // 2 = an import with year, moon or min: firmware before 1.10.0 refuses it, instead of skipping them without a word.
  if (!readInt(j["v"], v) || v < 1 || v > 2) return "v: only versions 1 and 2 are known";
  if (!readText(j["id"], c.id)) return "id: up to 15 characters";
  if (!readText(j["host"], c.host) || !readText(j["ap"], c.ap)) return "host and ap: up to 31 characters";
  if (!readText(j["name"], c.name) || !readText(j["title"], c.title) || !readText(j["maker"], c.maker)) return "name, title, maker: up to 63 bytes";
  if (!readText(j["chip"], c.chip)) return "chip: required";
  if (const char *e = readSettings(j, c.set)) return e;
  if (!readText(j["ui_ready"], c.uiReady) || !readText(j["ntp"], c.ntp) || !readText(j["time_url"], c.timeUrl)) return "ui_ready, ntp, time_url: required, up to 120 characters (ui_ready 31)";
  for (int i = 0; i < N_NAMES; i++) if (!readText(j["names"][NAME_KEYS[i]], c.names[i])) return "names: all required, up to 63 bytes";
  if (!readInt(j["led"], c.led) || !readWhole(j["max_duty"], c.maxDuty)) return "led, max_duty: numbers required";

  JsonVariantConst ble = j["ble"];
  if (!ble["hold_min"].isNull() && !readInt(ble["hold_min"], c.holdMin)) return "ble: hold_min in whole minutes";
  if (!ble.isNull() && (!readText(ble["device"], c.bleDevice) || (!ble["tank"].isNull() && !readText(ble["tank"], c.tank)))) return "ble: device required, tank of four hexadecimal digits";
  if (!j["relay"].isNull() && (!readInt(j["relay"]["pin"], c.relay) || !j["relay"]["low"].is<bool>())) return "relay: pin and low required";
  c.relayLow = j["relay"]["low"] | false;

  JsonArrayConst lights = j["lights"], watch = j["watch"], buttons = j["buttons"], tr = j["treatments"], day = j["day"], fx = j["fx"];
  if (lights.size() < 1 || lights.size() > MAXCH) return "lights: 1 to 8";
  for (JsonVariantConst o : lights) {
    Light &l = c.light[c.n++];
    if (!readInt(o["pin"], l.pin) || !readText(o["key"], l.key) || !readText(o["id"], l.id) || !readText(o["label"], l.label)) return "lights: pin, key, id (31 characters) and label (63 bytes) required";
    JsonArrayConst joined = o["ble"]; int m = 0;
    if (joined.size() > MAX_JOINED) return "lights: at most 4 Bluetooth channels each";
    for (size_t i = 0; i < joined.size(); i++) { if (!readInt(joined[i], m) || !within(m, 1, 255)) return "lights: ble takes channel numbers"; l.ble[i] = m; }
    if (!readNum(o["shade"], l.shade) || !readNum(o["ripple"], l.ripple) || !readNum(o["flash"], l.flash)) return "lights: shade, ripple, flash required";
    if (!o["min"].isNull() && !readNum(o["min"], l.minDuty)) return "lights: min takes a number";
  }

  JsonVariantConst bus = j["i2c"], hot = j["thermal"], cool = j["cooling"];
  c.hasTemp = !bus.isNull(); c.hasFan = !bus["fan"].isNull();
  if (c.hasTemp == hot.isNull() || c.hasFan == cool.isNull()) return "i2c needs thermal, i2c.fan needs cooling, and the other way round";
  if (c.hasTemp && !(readInt(bus["sda"], c.sda) && readInt(bus["scl"], c.scl) && readInt(bus["temp"], c.tempAddr))) return "i2c: sda, scl, temp required";
  if (c.hasTemp && !(readNum(hot["crit"], c.crit) && readNum(hot["ok"], c.ok) && readInt(hot["trips"], c.trips))) return "thermal: crit, ok, trips required";
  if (c.hasFan && !(readInt(bus["fan"], c.fanAddr) && readNum(cool["target"], c.target) && readNum(cool["max"], c.targetMax) && readNum(cool["from"], c.fanT0) && readNum(cool["full"], c.fanT1) && readWhole(cool["min_on"], c.fanMinOn))) return "cooling: target, max, from, full, min_on required";

  if (watch.size() > MAX_WATCH) return "watch: at most 16";
  for (JsonVariantConst o : watch) { Watch &w = c.watch[c.nWatch++]; if (!readInt(o["pin"], w.pin) || !o["analog"].is<bool>()) return "watch: pin and analog required"; w.analog = o["analog"]; }
  if (buttons.size() > MAX_BUTTONS) return "buttons: at most 4";
  for (JsonVariantConst o : buttons) if (!readInt(o, c.buttons[c.nButtons++])) return "buttons: pin numbers";
  if (!readInt(j["acclimation"]["weeks"], c.accWeeks) || !readWhole(j["acclimation"]["start"], c.accStart)) return "acclimation: weeks and start required";
  if (tr.size() < 1 || tr.size() > MAX_TR) return "treatments: 1 to 4";
  for (JsonVariantConst o : tr) {
    TrProto &t = c.tr[c.nTr++];
    if (!readText(o["id"], t.id) || !readInt(o["blackout"], t.blackout) || !readInt(o["recovery"], t.recovery) || !readWhole(o["start"], t.recStartPct) || !readInt(o["cut_h"], t.cutH)) return "treatments: id, blackout, recovery, start, cut_h required";
  }

  JsonArrayConst year = j["year"], moon = j["moon"];
  if (year.size() > MAX_YEAR) return "year: at most 12 entries";
  for (JsonVariantConst o : year) { Season &y = c.year[c.nYear++]; if (!readInt(o[0], y.day) || !readNum(o[1], y.lightMin) || !readNum(o[2], y.intensity)) return "year: [day, minutes of light, intensity]"; }
  if (!moon.isNull() && moon.size() != (size_t)c.n) return "moon: one value for each light";
  for (size_t i = 0; i < moon.size(); i++) if (!readNum(moon[i], c.moon[i])) return "moon: numbers required";

  // Negative times become huge and configError() refuses them.
  if (day.size() < 1 || day.size() > MAX_STEPS) return "day: 1 to 64 steps";
  for (JsonVariantConst o : day) {
    Step &s = c.day[c.nDay++]; int at = 0, len = 0;
    if (!readInt(o[0], at) || !readInt(o[1], len) || o[2].size() != (size_t)c.n || o[3].size() != (size_t)c.n) return "day: [start, seconds, [from], [to]] with one value for each light";
    s.start = at; s.delta = len;
    for (int k = 0; k < c.n; k++) if (!readNum(o[2][k], s.from[k]) || !readNum(o[3][k], s.to[k])) return "day: numbers required";
  }
  if (!j["effects"].isNull()) {
    c.effects = 0;
    for (JsonVariantConst o : j["effects"].as<JsonArrayConst>()) { const int id = fxId(o | ""); if (id < 0 || id >= FX_COUNT) return "effects: unknown name"; c.effects |= 1 << id; }
  }
  if (fx.size() > MAX_FX) return "fx: at most 32";
  for (JsonVariantConst o : fx) {
    int at = 0, len = 0, in = 0, sp = 0; const int id = fxId(o[2] | "");
    if (!readInt(o[0], at) || !readInt(o[1], len) || id < 0 || !readWhole(o[3], in) || !readWhole(o[4], sp) || !within(in, 0, 100) || !within(sp, 0, 100)) return "fx: [start, seconds, name, intensity, speed], the last two 0..100";
    c.fx[c.nFx++] = FxWin{(uint32_t)at, (uint32_t)len, (uint8_t)id, (uint8_t)in, (uint8_t)sp};
  }
  return configError(c, chip);
}

// On the heap: a Config is larger than the stack can take. `err` gets the reason when there is none.
inline std::unique_ptr<Config> parseConfig(JsonVariantConst j, const char *chip, const char *&err) {
  std::unique_ptr<Config> c(new (std::nothrow) Config);
  err = c ? readConfig(j, chip, *c) : "not enough memory";
  if (err) c.reset();
  return c;
}
