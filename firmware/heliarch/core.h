// Pure logic, no Arduino: it compiles and is tested on a computer. What belongs to one device is in cfg, read at boot.
#pragma once
#include <stdint.h>
#include <stdio.h>
#include <string.h>
#include <strings.h>
#include <math.h>
#include <initializer_list>
#include "settings.h"

static const uint32_t DAY = 86400;
static const int MAXCH = 8, MAX_STEPS = 64, MAX_FX = 32, MAX_WATCH = 16, MAX_BUTTONS = 4, MAX_TR = 4, MAX_YEAR = 12;

// Channels the device does not have stay at 0.
struct Color { float v[MAXCH] = {}; };
inline Color scaled(Color c, float k) { for (float &x : c.v) x *= k; return c; }
struct Step { uint32_t start, delta; float from[MAXCH] = {}, to[MAXCH] = {}; };  // start and delta in local seconds, colours 0..100
struct FxWin { uint32_t start, len; uint8_t id, intensity, speed; };             // effect window of the schedule

enum FxId { FX_CLOUDS, FX_RAIN, FX_LIGHTNING, FX_STORM, FX_RIPPLE, FX_FOG, FX_COUNT,
            FX_MOON = FX_COUNT };  // not an animated effect: a factor on the base of the "moon" slot
static const char *const FXN[] = {"clouds", "rain", "lightning", "storm", "ripple", "fog", "moon"};
inline int fxId(const char *n) { for (int i = 0; i <= FX_MOON; i++) if (!strcmp(n, FXN[i])) return i; return -1; }

// ---------- configuration ----------
static const int MAX_JOINED = 4;
// shade, ripple, flash: how much weather moves it. ble: channels of the Bluetooth lamp it stands for, 0 = none; its pin is then -1.
// minDuty: % of duty at which its driver starts.
struct Light { int pin; char key[32], id[32], label[64]; float shade, ripple, flash; uint8_t ble[MAX_JOINED] = {}; float minDuty = 0; };
struct Watch { int pin; bool analog; };
struct TrProto { char id[32]; int blackout, recovery, recStartPct, cutH; };
struct Season { int day; float lightMin, intensity; };  // day of the year from 0, minutes of light, % of the levels of the day
enum NameId { N_LIGHT, N_TEMP, N_FAN_RPM, N_FAN, N_COOLING, N_RSSI, N_MODE, N_EFFECT, N_OUTPUT, N_LOG, N_TRIP, N_LOCK, N_FAN_MODE, N_FAN_MARGIN, N_AUTO, N_NAMES };
static const char *const NAME_KEYS[N_NAMES] = {"light", "temperature", "fan_rpm", "fan", "cooling", "rssi", "mode", "effect", "output", "log", "overheat", "lock", "fan_mode", "fan_margin", "auto"};
// What people may change later. The profile gives the first values, Config::set; the device keeps the ones in use apart.
struct Settings {
#define X(name, key, least, most, usual) float name = usual;
  SETTINGS_NUMBER(X)
#undef X
#define X(name, key, least, most, usual) int name = usual;
  SETTINGS_WHOLE(X)
#undef X
#define X(name, key, usual) bool name = usual;
  SETTINGS_FLAG(X)
#undef X
#define X(name, key, longest, rule, hint, usual) char name[longest + 1] = usual;
  SETTINGS_TEXT(X)
#undef X
};
// The initial values are those of a device that is not configured: no pin, no sensor, no light.
struct Config {
  int n = 0;  // lights; 0 = not configured
  Light light[MAXCH] = {};
  char id[16] = "", name[64] = "", title[64] = "Heliarch", chip[16] = "", maker[64] = "", host[32] = "heliarch", ap[32] = "Heliarch";
  char uiReady[32] = "", ntp[121] = "time.cloudflare.com", timeUrl[121] = "";
  Settings set;
  char names[N_NAMES][64] = {};
  int led = -1, maxDuty = 100;
  char bleDevice[24] = "", tank[5] = "";  // Bluetooth gateway: the lamp it speaks to; its Mobius tank, four hexadecimal digits, empty = the only one around
  int holdMin = 15;  // how long a command to it lasts, when the next one does not come
  int relay = -1; bool relayLow = false;  // supply of the lights; relayLow: on when the pin is low
  bool hasTemp = false, hasFan = false;
  int sda = -1, scl = -1, tempAddr = -1, fanAddr = -1;
  float crit = 60, ok = 45, target = 40, targetMax = 45, fanT0 = 35, fanT1 = 45;
  int trips = 1000000, fanMinOn = 35;
  int nWatch = 0, nButtons = 0, buttons[MAX_BUTTONS] = {};
  Watch watch[MAX_WATCH] = {};
  int accWeeks = 4, accStart = 30, nTr = 0;
  TrProto tr[MAX_TR] = {};
  int nYear = 0;
  Season year[MAX_YEAR] = {};  // in order of day; none = the same day all year
  float moon[MAXCH] = {};      // least light of each channel with a full moon
  int nDay = 0, nFx = 0;
  uint8_t effects = (1 << FX_COUNT) - 1;  // one bit for each effect the profile offers
  Step day[MAX_STEPS] = {};
  FxWin fx[MAX_FX] = {};
};
inline bool fxOffered(const Config &c, int id) { return id >= 0 && id < FX_COUNT && c.effects >> id & 1; }
static const int MAX_PINS = 16;
inline bool pinInUse(const Config &c, int pin) {
  for (int i = 0; i < c.n; i++) if (c.light[i].pin == pin) return true;
  for (int i = 0; i < c.nWatch; i++) if (c.watch[i].pin == pin) return true;
  for (int i = 0; i < c.nButtons; i++) if (c.buttons[i] == pin) return true;
  return pin == c.led || pin == c.relay || (c.hasTemp && (pin == c.sda || pin == c.scl));
}
// A light by its id or its key, ignoring case; -1 = none.
inline int lightNamed(const Config &c, const char *name) {
  for (int i = 0; i < c.n; i++) if (!strcasecmp(name, c.light[i].id)) return i;
  for (int i = 0; i < c.n; i++) if (!strcasecmp(name, c.light[i].key)) return i;
  return -1;
}
inline Config cfg;  // never changes after boot: a new one is saved and applies at the restart
inline bool gateway() { return *cfg.bleDevice; }  // the profile has a ble_gateway: the light goes over Bluetooth, not to pins

// Linear ramp per channel.
inline Color lerpStep(const Step &s, float t) {
  Color c;
  for (int k = 0; k < cfg.n; k++) c.v[k] = s.from[k] + (s.to[k] - s.from[k]) * t;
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
struct Point { uint32_t at, ramp; float c[MAXCH] = {}; };

// Turns points (any order) into steps: ramp from the previous point's colour, then hold. Returns the number of steps.
inline int pointsToSteps(Point *p, int n, Step *out, int maxOut) {
  for (int i = 1; i < n; i++) for (int j = i; j > 0 && p[j].at < p[j - 1].at; j--) { Point t = p[j]; p[j] = p[j - 1]; p[j - 1] = t; }
  int k = 0;
  for (int i = 0; i < n && k + 2 <= maxOut; i++) {
    const Point &cur = p[i], &prev = p[(i + n - 1) % n], &next = p[(i + 1) % n];
    uint32_t dur = n == 1 ? DAY : (next.at + DAY - cur.at) % DAY;
    if (!dur) dur = DAY;
    uint32_t r = cur.ramp < dur ? cur.ramp : dur;
    if (r) { Step s{cur.at % DAY, r, {}, {}}; for (int c = 0; c < cfg.n; c++) { s.from[c] = prev.c[c]; s.to[c] = cur.c[c]; } out[k++] = s; }
    if (dur > r) { Step s{(cur.at + r) % DAY, dur - r, {}, {}}; for (int c = 0; c < cfg.n; c++) s.from[c] = s.to[c] = cur.c[c]; out[k++] = s; }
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

// ---------- validation of a configuration ----------
// Same pins as boards.json. never: flash, USB or missing, touching them can stop the chip from booting. boot: strapping and
// console, fine for a board LED, a button or a watched pin, not for a light. inputOnly has no pull-up either.
struct ChipPins { const char *name; int max, pwm; uint64_t never, boot, inputOnly; };
constexpr uint64_t pinSet(std::initializer_list<int> l) { uint64_t m = 0; for (int p : l) m |= 1ULL << p; return m; }
static constexpr ChipPins CHIPS[] = {
  {"esp32", 39, 16, pinSet({6, 7, 8, 9, 10, 11, 20, 24, 28, 29, 30, 31}), pinSet({0, 1, 2, 3, 5, 12, 15}), pinSet({34, 35, 36, 37, 38, 39})},
  {"esp32s2", 46, 8, pinSet({19, 20, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32}), pinSet({0, 45, 46}), pinSet({46})},
  {"esp32s3", 48, 8, pinSet({19, 20, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32}), pinSet({0, 3, 45, 46}), 0},
  {"esp32c3", 21, 6, pinSet({11, 12, 13, 14, 15, 16, 17, 18, 19}), pinSet({2, 8, 9}), 0},
  {"esp32c6", 30, 6, pinSet({12, 13, 24, 25, 26, 27, 28, 29, 30}), pinSet({4, 5, 8, 9, 15}), 0},
};
// "esp32-ble" is the complete image, and a profile that needs its Bluetooth. A profile for wires runs on both images.
inline bool isGateway(const char *chip) { const char *p = strchr(chip, '-'); return p && !strcmp(p, "-ble"); }
static const char *const BLE_DEVICES[] = {"ecotech-radion"};  // those of ble.json
inline bool bleKnown(const char *name) { for (const char *d : BLE_DEVICES) if (!strcmp(d, name)) return true; return false; }
inline bool fits(const char *wanted, const char *image) { const size_t n = strlen(wanted); return !strncmp(image, wanted, n) && (!image[n] || !strcmp(image + n, "-ble")); }
inline const ChipPins *chipPins(const char *name) {
  const size_t n = isGateway(name) ? strcspn(name, "-") : strlen(name);
  for (const ChipPins &c : CHIPS) if (strlen(c.name) == n && !strncmp(c.name, name, n)) return &c;
  return nullptr;
}
inline bool pinReadable(const ChipPins &c, int pin) { return pin >= 0 && pin <= c.max && !(c.never >> pin & 1); }
inline bool pinPullUp(const ChipPins &c, int pin) { return pinReadable(c, pin) && !(c.inputOnly >> pin & 1); }
inline bool pinDrivable(const ChipPins &c, int pin) { return pinPullUp(c, pin) && !(c.boot >> pin & 1); }

inline bool within(float x, float lo, float hi) { return x >= lo && x <= hi; }  // false for NaN too
// These end up in HTML, JS and JSON unescaped: no quotes, backslashes, <>, spaces.
inline bool plainText(const char *s) {
  if (strlen(s) > 120) return false;
  for (; *s; s++) if ((uint8_t)*s <= ' ' || strchr("\"'\\<>", *s)) return false;
  return true;
}
inline bool startsWith(const char *s, const char *head) { return !strncmp(s, head, strlen(head)); }
inline bool uiUrlOk(const char *s) { return plainText(s) && (startsWith(s, "http://") || startsWith(s, "https://")) && s[strlen(s) - 1] == '/'; }
// Names and labels end up there as well, but may hold spaces, accents and apostrophes: they never sit inside single quotes.
inline bool labelOk(const char *s) {
  if (!*s) return false;
  for (; *s; s++) if ((uint8_t)*s < ' ' || strchr("\"\\<>", *s)) return false;
  return true;
}
// A letter, then letters, digits and `extra`.
inline bool wordOk(const char *s, bool upper, const char *extra) {
  auto letter = [&](char c) { return (c >= 'a' && c <= 'z') || (upper && c >= 'A' && c <= 'Z'); };
  if (!letter(*s)) return false;
  for (; *s; s++) if (!letter(*s) && !(*s >= '0' && *s <= '9') && !strchr(extra, *s)) return false;
  return true;
}

inline bool nicknameOk(const char *s) { return !*s || (strlen(s) <= 64 && labelOk(s)); }
inline bool themeOk(const char *s) { return !*s || (strlen(s) <= 15 && wordOk(s, false, "-")); }  // the names belong to the interface, which skips those it does not know

inline bool mqttOk(const char *s) { return !*s || (plainText(s) && startsWith(s, "mqtt://")); }
// ---------- who may do what ----------
// Without a password: open, everything; light, the light and its effects for a while; look, nothing but look.
static const int GUEST_HOLD_MIN = 120;
inline bool accessOk(const char *s) { return !strcmp(s, "open") || !strcmp(s, "light") || !strcmp(s, "look"); }
enum Need { NEED_NOTHING, NEED_LIGHT, NEED_OWNER };
// What a request asks for. Whatever is not named here and changes something belongs to the owner. /update, /api/profile, /api/revert and
// /api/password ask for the password by themselves, also when access is open.
inline Need needFor(bool reads, const char *path) {
  auto is = [&](const char *p) { return !strcmp(path, p); };
  if (is("/wifi") || is("/login")) return NEED_OWNER;  // also to look: it names the network
  if (reads) return NEED_NOTHING;
  for (const char *p : {"/api/login", "/api/time", "/update", "/api/profile", "/api/revert", "/api/password"}) if (is(p)) return NEED_NOTHING;
  for (const char *p : {"/api/color", "/api/auto", "/api/effect", "/api/effect/stop"}) if (is(p)) return NEED_LIGHT;
  return NEED_OWNER;
}
inline bool mayPass(const char *access, bool owner, Need need) { return owner || need == NEED_NOTHING || !strcmp(access, "open") || (need == NEED_LIGHT && !strcmp(access, "light")); }
// A guest's light always ends: 0 would mean for ever.
inline int guestHold(int minutes) { return minutes > 0 && minutes < GUEST_HOLD_MIN ? minutes : GUEST_HOLD_MIN; }
// The same time whatever is wrong, so that it cannot be guessed one letter at a time.
inline bool sameSecret(const char *a, const char *b) {
  const size_t n = strlen(a), m = strlen(b); uint8_t d = n != m;
  for (size_t i = 0; i < n; i++) d |= a[i] ^ (m ? b[i % m] : 1);
  return !d && n;
}
// The library takes any header that says just the name of the user for a good one: only what it really checks may reach it.
inline bool basicHeader(const char *h) { return !strncmp(h, "Basic ", 6); }
// A page of another site may send requests with the password the browser remembers: its origin gives it away. Who sends none is no page.
inline bool sameSite(const char *origin, const char *host) {
  if (!*origin) return true;
  const char *s = strstr(origin, "://");
  return s && *host && !strcasecmp(s + 3, host);
}
// The address of a broker without the name and the password it may carry.
inline void bareUrl(const char *url, char *dst, size_t size) {
  const char *s = strstr(url, "://"), *host = s ? s + 3 : url, *at = strrchr(host, '@');
  snprintf(dst, size, "%.*s%s", (int)(host - url), url, at ? at + 1 : host);
}

// The first setting outside its limits, or nullptr.
inline const char *settingsError(const Settings &s) {
#define X(name, key, least, most, usual) if (!within(s.name, least, most)) return #name " " #least ".." #most;
  SETTINGS_NUMBER(X) SETTINGS_WHOLE(X)
#undef X
#define X(name, key, longest, rule, hint, usual) if (!rule(s.name)) return #name ": " hint;
  SETTINGS_TEXT(X)
#undef X
  return nullptr;
}

// What is wrong with a configuration for this chip, or nullptr. Lengths are already within the fields.
inline const char *configError(const Config &c, const char *chip) {
  const ChipPins *p = chipPins(chip);
  if (!p) return "chip: not supported";
  if (!fits(c.chip, chip)) return isGateway(c.chip) && !isGateway(chip) ? "chip: ble_gateway needs the image with -ble in its name" : "chip: this configuration is for another chip";
  if (!wordOk(c.id, false, "_-")) return "id: lower case letters, digits, _ and -";
  if (!wordOk(c.host, false, "-")) return "host: lower case letters, digits and -";
  if (!labelOk(c.name) || !labelOk(c.title) || !labelOk(c.maker) || !labelOk(c.ap)) return "name, title, maker, ap: required, without quotes, backslashes or <>";
  for (const char *n : c.names) if (!labelOk(n)) return "names: all required, without quotes, backslashes or <>";
  if (const char *e = settingsError(c.set)) return e;
  if (!wordOk(c.uiReady + strspn(c.uiReady, "_"), true, "_")) return "ui_ready: not a JavaScript name";
  if (!*c.ntp || !plainText(c.ntp)) return "ntp: host name required";
  if (*c.timeUrl && !(plainText(c.timeUrl) && startsWith(c.timeUrl, "http://"))) return "time_url: http://... or empty";
  if (!within(c.maxDuty, 1, 100)) return "max_duty 1..100";

  uint64_t used = 0;
  auto taken = [&](int pin) { const bool t = used >> pin & 1; used |= 1ULL << pin; return t; };
  const bool gateway = isGateway(c.chip); uint8_t told[256] = {};
  if (gateway ? !bleKnown(c.bleDevice) : *c.bleDevice != 0) return "ble: a device this gateway knows";
  if (gateway && (c.relay != -1 || c.hasTemp)) return "ble: no relay and no temperature sensor";
  if (!within(c.holdMin, 5, 180)) return "ble: hold_min 5..180";
  if (*c.tank && (!gateway || strlen(c.tank) != 4 || strspn(c.tank, "0123456789ABCDEF") != 4)) return "tank: four hexadecimal digits, only for a Bluetooth gateway";
  if (c.n < 1 || c.n > MAXCH || (!gateway && c.n > p->pwm)) return "lights: at least 1, at most 8 and no more than the PWM channels of the chip";
  for (int i = 0; i < c.n; i++) {
    const Light &l = c.light[i];
    if (gateway ? l.pin != -1 || !l.ble[0] : l.ble[0] != 0) return "lights: over Bluetooth channels and no pins, on wires the opposite";
    for (uint8_t m : l.ble) if (m && (m < 16 || m > 99 || told[m]++)) return "lights: Bluetooth channels 16..99, each once";
    if (!gateway && !pinDrivable(*p, l.pin)) return "lights: pin not usable on this chip";
    if (!gateway && taken(l.pin)) return "lights: pin already used";
    if (!wordOk(l.key, true, "_") || !wordOk(l.id, true, "_")) return "lights: key and id take letters, digits and _";
    for (const char *k : {"P", "at", "fx", "ramp_min"}) if (!strcmp(l.key, k)) return "lights: key reserved by the schedule";
    for (int j = 0; j < i; j++) if (!strcasecmp(l.key, c.light[j].key) || !strcasecmp(l.id, c.light[j].id)) return "lights: key and id must differ, ignoring case";
    if (!labelOk(l.label)) return "lights: label required, without quotes, backslashes or <>";
    if (!within(l.minDuty, 0, 50) || l.minDuty >= c.maxDuty) return "lights: min 0..50, below max_duty";
    if (!within(l.shade, 0, 2) || !within(l.ripple, 0, 2) || !within(l.flash, 0, 1)) return "lights: shade and ripple 0..2, flash 0..1";
  }
  if (c.hasFan && !c.hasTemp) return "i2c: a fan needs the temperature sensor";
  if (c.hasTemp) {
    if (!pinDrivable(*p, c.sda) || !pinDrivable(*p, c.scl)) return "i2c: pin not usable on this chip";
    if (taken(c.sda) || taken(c.scl)) return "i2c: pin already used";
    if (!within(c.tempAddr, 0x08, 0x77) || (c.hasFan && (!within(c.fanAddr, 0x08, 0x77) || c.fanAddr == c.tempAddr))) return "i2c: addresses 8..119, different";
    if (!within(c.crit, 1, 85) || !within(c.ok, 0, 85) || c.ok >= c.crit) return "thermal: expected ok < crit <= 85";
    if (!within(c.trips, 1, 1000000)) return "thermal: trips at least 1";
  }
  if (c.hasFan) {
    if (!within(c.target, 20, 80) || !within(c.targetMax, 20, 80) || !within(c.fanT0, 20, 68) || !within(c.fanT1, 22, 70)) return "cooling: target and max 20..80, from 20..68, full 22..70";
    if (c.target > c.targetMax || c.targetMax >= c.crit || c.fanT1 < c.fanT0 + 2) return "cooling: expected target <= max < crit, and full at least 2 above from";
    if (!within(c.fanMinOn, 1, 100)) return "cooling: min_on 1..100";
  }
  for (int i = 0; i < c.nWatch; i++) {
    if (!pinReadable(*p, c.watch[i].pin)) return "watch: pin not usable on this chip";
    if (taken(c.watch[i].pin)) return "watch: pin already used";
  }
  for (int i = 0; i < c.nButtons; i++) {
    if (!pinPullUp(*p, c.buttons[i])) return "buttons: a pin with a pull-up is needed";
    if (taken(c.buttons[i])) return "buttons: pin already used";
  }
  if (c.led != -1) {
    if (!pinPullUp(*p, c.led)) return "led: pin not usable on this chip";
    if (taken(c.led)) return "led: pin already used";
  }
  if (c.relay != -1) {  // boot pins are fine: a board that wires its relay to one is made for it
    if (!pinPullUp(*p, c.relay)) return "relay: pin not usable on this chip";
    if (taken(c.relay)) return "relay: pin already used";
  }

  if (!within(c.accWeeks, 1, 26) || !within(c.accStart, 5, 100)) return "acclimation: weeks 1..26, start 5..100";
  if (c.nTr < 1 || c.nTr > MAX_TR) return "treatments: 1 to 4";
  for (int i = 0; i < c.nTr; i++) {
    const TrProto &t = c.tr[i];
    if (!wordOk(t.id, false, "_")) return "treatments: id takes lower case letters, digits and _";
    for (int j = 0; j < i; j++) if (!strcmp(t.id, c.tr[j].id)) return "treatments: repeated id";
    if (!within(t.blackout, 1, 365) || !within(t.recovery, 1, 365) || !within(t.recStartPct, 0, 100) || !within(t.cutH, 0, 12)) return "treatments: blackout and recovery 1..365 days, start 0..100, cut_h 0..12";
  }
  if (c.nYear == 1) return "year: at least 2 entries";
  for (int i = 0; i < c.nYear; i++) {
    const Season &y = c.year[i];
    if (!within(y.day, 0, 364) || (i && y.day <= c.year[i - 1].day)) return "year: days 0..364, in order";
    if (!within(y.lightMin, 0, 1440) || !within(y.intensity, 0, 100)) return "year: light 0..1440 minutes, intensity 0..100";
  }
  for (float m : c.moon) if (!within(m, 0, 100)) return "moon: values 0..100";
  if (c.nDay < 1 || c.nDay > MAX_STEPS) return "day: 1 to 64 steps";
  for (int i = 0; i < c.nDay; i++) {
    const Step &s = c.day[i];
    if (s.start >= DAY || s.delta > DAY) return "day: times within 24 hours";
    for (int k = 0; k < c.n; k++) if (!within(s.from[k], 0, 100) || !within(s.to[k], 0, 100)) return "day: values 0..100";
  }
  for (int i = 0; i < c.nFx; i++) {
    const FxWin &f = c.fx[i];
    if (f.start >= DAY || !f.len || f.len > DAY || f.id > FX_MOON || f.intensity > 100 || f.speed > 100) return "fx: times within 24 hours, intensity and speed 0..100";
  }
  return nullptr;
}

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
  for (int c = 0; c < cfg.n; c++) b.v[c] *= 1 - fminf(1, dim * cfg.light[c].shade);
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
  for (int c = 0; c < cfg.n; c++) b.v[c] *= 1 - a * cfg.light[c].ripple;
  return b;
}
// Banks that pass in minutes: they dim and blend the colours. It lifts in the last 30% of the duration.
inline Color fxFog(Color b, uint32_t seed, uint32_t ms, int in, int sp, float phase) {
  const float K = speedK(sp);
  float bank = vnoise(seed + 31, ms, (uint32_t)(75000 * K)) * 0.7f + vnoise(seed + 32, ms, (uint32_t)(23000 * K)) * 0.3f;
  float d = (0.25f + 0.75f * smooth((bank - 0.15f) / 0.7f)) * (0.35f + 0.65f * in / 100) * (1 - smooth((phase - 0.7f) / 0.3f));
  float m = 0;
  if (!cfg.n) return b;
  for (int c = 0; c < cfg.n; c++) m += b.v[c];
  m /= cfg.n;
  const float k = 0.75f * d, dim = 1 - 0.5f * d;
  for (int c = 0; c < cfg.n; c++) b.v[c] = lerpf(b.v[c], m, k) * dim;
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
  for (int i = 0; i < cfg.n; i++) { float v = lerpf(base.v[i], e.v[i], mix); o.c.v[i] = v < 0 ? 0 : v > 100 ? 100 : v; }
  if (o.flash) o.flashPeak *= mix;
  return o;
}
// The strike adds to the light already there, up to the cap: even a distant glow is visible by day.
inline float flashDuty(float duty, float peak, float top) { return top > duty ? duty + (top - duty) * peak : duty; }

// ---------- formats kept in memory and on the broker ----------
// They hold the real channels only, with the layout of the structs of a build for `n` channels: a lamp updated from an
// older version finds its schedule and its history. Colours are the first n floats of Color.
inline size_t stepSize(int n) { return 8 + 8 * n; }
inline size_t packSteps(const Step *s, int count, int n, uint8_t *out) {
  for (int i = 0; i < count; i++) {
    memcpy(out, &s[i].start, 4); memcpy(out + 4, &s[i].delta, 4);
    memcpy(out + 8, s[i].from, 4 * n); memcpy(out + 8 + 4 * n, s[i].to, 4 * n);
    out += stepSize(n);
  }
  return count * stepSize(n);
}
inline void unpackSteps(const uint8_t *in, int count, int n, Step *s) {
  for (int i = 0; i < count; i++, in += stepSize(n)) {
    s[i] = Step{};
    memcpy(&s[i].start, in, 4); memcpy(&s[i].delta, in + 4, 4);
    memcpy(s[i].from, in + 8, 4 * n); memcpy(s[i].to, in + 8 + 4 * n, 4 * n);
  }
}

// ---------- fan ----------
// need = max(temperature, calibrated model or light): 0 = the fan may stay off. Below cfg.fanMinOn it does not spin reliably:
// either off or at least that.
enum FanMode { FAN_AUTO = 0, FAN_MARGIN = 1 };
// forced: -1 none, 0..100 imposed value (calibration only). failsafe (too hot / silent sensor) wins over everything.
inline int fanPctFor(int mode, int margin, int need, int forced, bool failsafe) {
  if (failsafe) return 100;
  int p = forced >= 0 ? forced : mode == FAN_MARGIN ? need + margin : need;
  if (p <= 0) return 0;
  return p < cfg.fanMinOn ? cfg.fanMinOn : p > 100 ? 100 : p;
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

// ---------- PWM ----------
// Frequency costs levels: the finest resolution (14 bits at most) the PWM clock allows at that frequency.
inline int pwmBits(uint32_t clockHz, int hz) { int b = 14; while (b > 1 && (clockHz >> b) < (uint32_t)hz) b--; return b; }
// Above this only a profile that asks for it: many LED drivers lose dim light at high frequency.
inline int pwmHzMax(int profileHz) { return profileHz > 4800 ? profileHz : 4800; }

// Light 0..1 -> duty. `least`: duty at which the driver starts, any light above 0 is at least that.
inline float dutyFor(float x, float gamma, float least, int top) { return x <= 0 ? 0 : x >= 1 ? top : least + (top - least) * powf(x, gamma); }

// On with the first light, off 10 s after the last one: dim light flickers through 0 and must not make it chatter.
inline bool relayNext(bool on, bool lit, uint32_t now, uint32_t &litAt) {
  if (lit) litAt = now;
  return lit || (on && now - litAt < 10000);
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

inline int trTotal(int type) { return cfg.tr[type].blackout + cfg.tr[type].recovery; }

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
inline int trPhase(int type, int day) { const TrProto &p = cfg.tr[type]; return day <= p.blackout ? TR_BLACKOUT : day <= trTotal(type) ? TR_RECOVERY : TR_DONE; }
inline float trFactor(int type, int day) {
  const TrProto &p = cfg.tr[type];
  int ph = trPhase(type, day);
  if (ph == TR_BLACKOUT) return 0;
  if (ph == TR_DONE) return 1;
  float rs = p.recStartPct / 100.0f, t = p.recovery > 1 ? (float)(day - p.blackout - 1) / (p.recovery - 1) : 1;
  return rs + (1 - rs) * t;
}
// Seconds of photoperiod removed today: full on the first day of recovery, zero on the last (recovery only).
inline uint32_t trCutSec(int type, int day) {
  const TrProto &p = cfg.tr[type];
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

// ---------- seasons ----------
// Light of the moon: 0 new, 1 full.
inline float moonLit(double age) { return (1 - cos(6.283185307 * age / SYNODIC)) / 2; }
// How much of its light a "moon" slot gives. At its edges it is as bright as the day next to it, which the season has lowered.
inline float moonSlotK(double age, bool known, uint32_t pos, uint32_t len, float seasonK) {
  const float edge = fmaxf(0, fmaxf(1 - pos / 1800.0f, 1 - (len - pos) / 1800.0f));
  return fmaxf(0, (known ? moonFactor(age, pos, len) : 1) - (1 - seasonK) * edge);
}
// Day of the year from 0, the same every year: 29 February counts as 1 March.
inline int yearDay(int month, int mday) { return (int)(civilDays(2001, month, mday) - civilDays(2001, 1, 1)); }
// Between two entries the values move in a straight line, across new year too.
inline Season seasonAt(const Season *y, int n, int today) {
  int i = n - 1;
  for (int k = 0; k < n; k++) if (y[k].day <= today) i = k;
  const Season &a = y[i], &b = y[(i + 1) % n];
  const int gap = (b.day - a.day + 365) % 365;
  const float t = (float)((today - a.day + 365) % 365) / (gap ? gap : 365);
  return {today, lerpf(a.lightMin, b.lightMin, t), lerpf(a.intensity, b.intensity, t)};
}
// Clock time -> time of the base schedule when its day [d0, d0+len) lasts `want` seconds around the same midpoint; the night
// fills what remains.
inline uint32_t seasonSec(uint32_t sec, uint32_t d0, uint32_t len, float want) {
  if (!len) return sec % DAY;
  const double mid = d0 + len / 2.0, half = want / 2.0, d = fmod(sec % DAY - mid + 2.5 * DAY, DAY) - DAY / 2.0;
  const double far = fabs(d), base = far < half ? far * len / want : len / 2.0 + (far - half) * (DAY - len) / fmax(DAY - want, 60);
  return (uint32_t)fmod(mid + (d < 0 ? -base : base) + 2.0 * DAY, DAY);
}

// ---------- history ----------
struct HistRow { uint32_t at; uint16_t v10[MAXCH]; int16_t t10, rpm; int8_t fx; bool manual; };
static const int16_t HIST_NONE = INT16_MIN;
inline size_t histSize(int n) { return (4 + 2 * n + 6 + 3) & ~3; }  // rounded up as the compiler did
inline void packHist(const HistRow &h, int n, uint8_t *b) {
  memset(b, 0, histSize(n));
  memcpy(b, &h.at, 4); memcpy(b + 4, h.v10, 2 * n); b += 4 + 2 * n;
  memcpy(b, &h.t10, 2); memcpy(b + 2, &h.rpm, 2); b[4] = (uint8_t)h.fx; b[5] = h.manual;
}
inline void unpackHist(const uint8_t *b, int n, HistRow &h) {
  h = HistRow{};
  memcpy(&h.at, b, 4); memcpy(h.v10, b + 4, 2 * n); b += 4 + 2 * n;
  memcpy(&h.t10, b, 2); memcpy(&h.rpm, b + 2, 2); h.fx = (int8_t)b[4]; h.manual = b[5];
}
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

// ---------- buttons ----------
// Pressed = low. One that is low since boot counts only after a release: a wire to ground must not restart the lamp for ever.
enum Press { PRESS_NONE, PRESS_SHORT, PRESS_LONG };
struct Button { bool raw = true, down = true, armed = false; uint32_t rawAt = 0, downAt = 0; };
inline Press buttonStep(Button &b, bool low, uint32_t now) {
  if (low != b.raw) { b.raw = low; b.rawAt = now; }
  if (b.raw != b.down && now - b.rawAt >= 30) {
    b.down = b.raw;
    if (b.down) b.downAt = b.rawAt;
    else { const bool quick = b.armed && b.rawAt - b.downAt < 1000; b.armed = true; return quick ? PRESS_SHORT : PRESS_NONE; }
  }
  if (b.down && b.armed && now - b.downAt >= 10000) { b.armed = false; return PRESS_LONG; }
  return PRESS_NONE;
}
