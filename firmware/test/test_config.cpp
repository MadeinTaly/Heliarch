#include "lamp.h"
#include <cassert>
#include <cmath>
#include <cstddef>
#include <cstdio>
#include <functional>
#include <string>

static bool near(float a, float b) { return std::fabs(a - b) < 0.01f; }

// The structs of the versions that were compiled for one number of channels.
template <int N> struct OldStep { uint32_t start, delta; float from[N], to[N]; };
template <int N> struct OldHist { uint32_t at; uint16_t v10[N]; int16_t t10, rpm; int8_t fx; bool manual; };

template <int N> void sameLayout() {
  assert(stepSize(N) == sizeof(OldStep<N>) && histSize(N) == sizeof(OldHist<N>));
  OldStep<N> old[2]; Step now[2], back[2]; OldHist<N> oh; memset(&oh, 0, sizeof oh); HistRow h{1800000000u, {}, -123, 1450, 3, true}, hb;
  for (int i = 0; i < 2; i++) {
    old[i].start = now[i].start = 1000 + i; old[i].delta = now[i].delta = 77 * (i + 1);
    for (int k = 0; k < N; k++) { old[i].from[k] = now[i].from[k] = k + 0.3f + i; old[i].to[k] = now[i].to[k] = 99.5f - k - i; }
  }
  uint8_t b[2 * sizeof(Step)];
  assert(packSteps(now, 2, N, b) == sizeof old && !memcmp(b, old, sizeof old));
  unpackSteps((const uint8_t *)old, 2, N, back);
  assert(!memcmp(back, now, sizeof now));  // channels that do not exist come back at 0
  oh.at = h.at; oh.t10 = h.t10; oh.rpm = h.rpm; oh.fx = h.fx; oh.manual = h.manual;
  for (int k = 0; k < N; k++) oh.v10[k] = h.v10[k] = 1000 - k;
  packHist(h, N, b); assert(!memcmp(b, &oh, sizeof oh));
  unpackHist((const uint8_t *)&oh, N, hb);
  assert(hb.at == h.at && !memcmp(hb.v10, h.v10, sizeof h.v10) && hb.t10 == h.t10 && hb.rpm == h.rpm && hb.fx == h.fx && hb.manual);
}

static Config changed(const std::function<void(Config &)> &f) { Config c = lamp(); f(c); return c; }
// The configuration with one change is refused, and for that reason.
static void refused(const char *why, const std::function<void(Config &)> &f) {
  const Config c = changed(f); const char *e = configError(c, c.chip);
  if (!e || !strstr(e, why)) { std::printf("expected \"%s\", got \"%s\"\n", why, e ? e : "accepted"); assert(false); }
}
static void accepted(const std::function<void(Config &)> &f) {
  const Config c = changed(f); const char *e = configError(c, c.chip);
  if (e) { std::printf("expected accepted, got \"%s\"\n", e); assert(false); }
}
// A lamp with n lights on a classic ESP32 and nothing else, in the order of `pins`.
static Config plain(int n, const std::vector<int> &pins) {
  Config c = lamp();
  strcpy(c.chip, "esp32"); c.hasTemp = c.hasFan = false; c.led = -1; c.nWatch = 0; c.n = n; c.nDay = 2;
  for (int i = 0; i < n; i++) { const std::string k = "K" + std::to_string(i); Light &l = c.light[i]; l = Light{pins[i], "", "", "", 1, 1, 1}; strcpy(l.key, k.c_str()); strcpy(l.id, k.c_str()); strcpy(l.label, k.c_str()); }
  for (int s = 0; s < 2; s++) { c.day[s] = Step{s * 43200u, 43200}; for (int k = 0; k < n; k++) { c.day[s].from[k] = s ? 100 - k : 0; c.day[s].to[k] = s ? 0 : 100 - k; } }
  return c;
}

int main() {
  sameLayout<1>(); sameLayout<2>(); sameLayout<3>(); sameLayout<4>(); sameLayout<5>(); sameLayout<8>();
  assert(stepSize(3) == 32 && histSize(3) == 16 && sizeof(OldHist<3>) == 16);

  // the pin rules are those of boards.json, for every pin of every chip
  for (const BoardPins &b : BOARD_PINS) {
    const ChipPins *c = chipPins(b.name); assert(c && c->max == b.max && c->pwm == b.pwm);
    auto in = [](const std::vector<int> &v, int x) { for (int y : v) if (y == x) return true; return false; };
    for (int p = -2; p < 64; p++) assert(pinDrivable(*c, p) == (p >= 0 && p <= b.max && !in(b.avoid, p) && !in(b.inputOnly, p)));
  }
  assert(!chipPins("esp8266") && !chipPins(""));
  // strapping pins may be read, flash pins must never be touched
  const ChipPins &e32 = *chipPins("esp32"), &c3 = *chipPins("esp32c3");
  assert(pinPullUp(e32, 0) && !pinDrivable(e32, 0) && pinReadable(e32, 34) && !pinPullUp(e32, 34) && !pinReadable(e32, 6) && !pinReadable(e32, 11) && !pinReadable(e32, 40));
  assert(pinReadable(c3, 2) && pinPullUp(c3, 8) && !pinReadable(c3, 12) && !pinReadable(c3, 17) && !pinReadable(c3, -1));

  accepted([](Config &) {});
  assert(strstr(configError(lamp(), "esp32"), "another chip"));
  refused("chip", [](Config &c) { strcpy(c.chip, "esp8266"); });
  // pins: unusable, repeated across every use
  refused("lights: pin not", [](Config &c) { c.light[0].pin = 12; });
  refused("lights: pin not", [](Config &c) { c.light[0].pin = 9; });
  refused("lights: pin not", [](Config &c) { c.light[0].pin = 22; });
  refused("lights: pin not", [](Config &c) { c.light[0].pin = -1; });
  refused("lights: pin already", [](Config &c) { c.light[2].pin = 0; });
  refused("i2c: pin already", [](Config &c) { c.sda = 6; });
  refused("i2c: pin already", [](Config &c) { c.scl = c.sda; });
  refused("watch: pin already", [](Config &c) { c.nWatch = 1; c.watch[0] = {5, false}; });
  refused("watch: pin not", [](Config &c) { c.nWatch = 1; c.watch[0] = {12, false}; });
  refused("led: pin already", [](Config &c) { c.led = 0; });
  refused("led: pin not", [](Config &c) { c.led = 14; });
  refused("buttons: pin already", [](Config &c) { c.nButtons = 2; c.buttons[0] = c.buttons[1] = 10; });
  refused("buttons: a pin", [](Config &c) { c.nButtons = 1; c.buttons[0] = 18; });
  accepted([](Config &c) { c.nWatch = 2; c.watch[0] = {2, true}; c.watch[1] = {10, false}; c.nButtons = 1; c.buttons[0] = 9; });
  // more lights than PWM channels: seven on a C3
  refused("PWM", [](Config &c) { c = plain(7, {0, 1, 3, 4, 5, 6, 7}); strcpy(c.chip, "esp32c3"); });
  refused("lights: at least", [](Config &c) { c.n = 0; });
  // names that would break the JSON, the page or a topic
  for (const char *bad : {"", "a\"b", "a\\b", "<b>", "a\nb"}) {
    refused("name", [&](Config &c) { strcpy(c.title, bad); });
    refused("label", [&](Config &c) { strcpy(c.light[1].label, bad); });
    refused("names", [&](Config &c) { strcpy(c.names[N_AUTO], bad); });
  }
  accepted([](Config &c) { strcpy(c.title, "Nonna's reef & co, caffè"); });
  for (const char *bad : {"", "Reef", "1reef", "reef/lamp", "reef lamp", "reef#"}) refused("id:", [&](Config &c) { strcpy(c.id, bad); });
  refused("host", [](Config &c) { strcpy(c.host, "reef_lamp"); });
  refused("ui_url", [](Config &c) { strcpy(c.set.ui_url, "https://x.org/'+alert(1)+'/"); });
  refused("ui_url", [](Config &c) { strcpy(c.set.ui_url, "javascript:x/"); });
  refused("ui_url", [](Config &c) { *c.set.ui_url = 0; });
  refused("ui_ready", [](Config &c) { strcpy(c.uiReady, "a.b"); });
  accepted([](Config &c) { strcpy(c.set.nickname, "L'Acquario di Anna"); strcpy(c.set.theme, "discus"); });
  refused("nickname", [](Config &c) { strcpy(c.set.nickname, "a<b"); });
  refused("theme", [](Config &c) { strcpy(c.set.theme, "Discus 2"); });
  refused("mqtt", [](Config &c) { strcpy(c.set.mqtt, "http://x"); });
  refused("time_url", [](Config &c) { strcpy(c.timeUrl, "https://x"); });
  refused("ntp", [](Config &c) { *c.ntp = 0; });
  refused("tz", [](Config &c) { strcpy(c.set.tz, "Europe/Rome"); });
  refused("differ", [](Config &c) { strcpy(c.light[1].key, "a"); });
  refused("differ", [](Config &c) { strcpy(c.light[1].id, "AMBER"); });
  refused("reserved", [](Config &c) { strcpy(c.light[1].key, "P"); });
  refused("key and id", [](Config &c) { strcpy(c.light[1].key, "a-b"); });
  // ranges, and numbers that are not numbers
  for (float bad : {-1.0f, NAN, INFINITY}) {
    refused("shade", [&](Config &c) { c.light[0].shade = bad; });
    refused("flash", [&](Config &c) { c.light[0].flash = bad; });
    refused("thermal", [&](Config &c) { c.crit = bad; });
    refused("thermal", [&](Config &c) { c.ok = bad; });
    refused("cooling", [&](Config &c) { c.target = bad; });
    refused("day", [&](Config &c) { c.day[3].to[2] = bad; });
  }
  refused("flash", [](Config &c) { c.light[0].flash = 1.1f; });
  for (int hz : {0, 99, 40001}) refused("pwm_hz", [&](Config &c) { c.set.pwm_hz = hz; });
  for (float g : {0.4f, 3.1f, NAN}) refused("gamma", [&](Config &c) { c.set.gamma = g; });
  for (int d : {0, 101}) refused("max_duty", [&](Config &c) { c.maxDuty = d; });
  refused("thermal", [](Config &c) { c.crit = 86; });
  refused("thermal", [](Config &c) { c.ok = 60; });
  refused("trips", [](Config &c) { c.trips = 0; });
  refused("addresses", [](Config &c) { c.fanAddr = c.tempAddr; });
  refused("needs the temperature", [](Config &c) { c.hasTemp = false; });
  refused("cooling", [](Config &c) { c.targetMax = 60; c.target = 40; });
  refused("cooling", [](Config &c) { c.target = 46; });
  refused("cooling", [](Config &c) { c.fanT1 = 36; });
  refused("min_on", [](Config &c) { c.fanMinOn = 0; });
  refused("acclimation", [](Config &c) { c.accWeeks = 27; });
  refused("acclimation", [](Config &c) { c.accStart = 4; });
  refused("treatments", [](Config &c) { c.nTr = 0; });
  refused("treatments", [](Config &c) { c.tr[1].cutH = 13; });
  refused("repeated", [](Config &c) { strcpy(c.tr[1].id, "cyano"); });
  refused("day", [](Config &c) { c.nDay = 0; });
  refused("day", [](Config &c) { c.day[0].start = DAY; });
  refused("day", [](Config &c) { c.day[0].delta = (uint32_t)-1; });
  refused("day", [](Config &c) { c.day[0].from[1] = 100.5f; });
  accepted([](Config &c) { c.nFx = 1; c.fx[0] = FxWin{3600, DAY, FX_MOON, 100, 0}; });
  refused("fx", [](Config &c) { c.nFx = 1; c.fx[0] = FxWin{3600, 0, FX_FOG, 50, 50}; });
  refused("fx", [](Config &c) { c.nFx = 1; c.fx[0] = FxWin{DAY, 60, FX_FOG, 50, 50}; });

  // five lights and two buttons on a classic ESP32, no sensor
  { Config c = plain(5, {19, 18, 17, 16, 4}); c.set.pwm_hz = 19531; c.nButtons = 2; c.buttons[0] = 33; c.buttons[1] = 0; assert(!configError(c, "esp32"));
    c.relay = 12; assert(!configError(c, "esp32") && pinInUse(c, 12));  // a strapping pin, as on WLED controllers
    for (int pin : {6, 34, -2}) { c.relay = pin; assert(strstr(configError(c, "esp32"), "relay: pin not")); }
    c.relay = 19; assert(strstr(configError(c, "esp32"), "relay: pin already")); c.relay = -1;
    c.buttons[1] = 34; assert(strstr(configError(c, "esp32"), "pull-up")); }

  // one channel and eight: every channel follows its own values, through points, steps and effects
  for (int n : {1, 8}) {
    cfg = plain(n, {4, 13, 14, 16, 17, 18, 19, 21});
    assert(!configError(cfg, "esp32"));
    Color noon = scheduleAt(cfg.day, cfg.nDay, 43200), dawn = scheduleAt(cfg.day, cfg.nDay, 21600);
    for (int k = 0; k < MAXCH; k++) assert(near(noon.v[k], k < n ? 100 - k : 0) && near(dawn.v[k], k < n ? (100 - k) / 2.0f : 0));
    Point p[2] = {{20 * 3600, 3600}, {8 * 3600, 3600}}; Step out[4];
    for (int k = 0; k < n; k++) { p[0].c[k] = k; p[1].c[k] = 90 - k; }
    assert(pointsToSteps(p, 2, out, 4) == 4);
    Color day = scheduleAt(out, 4, 12 * 3600), night = scheduleAt(out, 4, 2 * 3600);
    for (int k = 0; k < MAXCH; k++) assert(near(day.v[k], k < n ? 90 - k : 0) && near(night.v[k], k < n ? k : 0));
    uint32_t d0, len; litWindow(out, 4, d0, len); assert(d0 >= 8 * 3600 && len > 11 * 3600);
    float low[MAXCH]; for (float &x : low) x = 1000;
    for (int id = 0; id < FX_COUNT; id++) for (uint32_t ms = 0; ms < 1200000; ms += 100) {
      FxOut o = applyFx(id, day, 7, ms, 100, 50, 1200000, 1);
      for (int k = 0; k < MAXCH; k++) { assert(o.c.v[k] >= 0 && o.c.v[k] <= 100 && (k < n || o.c.v[k] == 0)); low[k] = std::fmin(low[k], o.c.v[k]); }
    }
    for (int k = 0; k < n; k++) assert(low[k] < day.v[k] * 0.7f);
    assert(near(bright(day), 90));
    // fog blends the channels: with one there is nothing to blend, it only dims
    Color f = applyFx(FX_FOG, day, 5, 60000, 100, 50, 0, 1).c;
    assert(f.v[0] > 40 && f.v[0] < 90);
  }

  // not configured: no channel, no division by zero, always dark
  cfg = Config{};
  assert(configError(cfg, "esp32c3") && !cfg.n && cfg.led == -1 && !cfg.hasTemp && !cfg.nButtons && !cfg.nWatch);
  for (int id = 0; id < FX_COUNT; id++) for (uint32_t ms = 0; ms < 600000; ms += 500) { FxOut o = applyFx(id, Color{}, 3, ms, 100, 50, 0, 1); for (float x : o.c.v) assert(x == 0); assert(!o.flash); }

  // buttons: bounces are not presses, a long press fires once, a pin low since boot is ignored until released
  { Button b; uint32_t t = 0; int shorts = 0, longs = 0;
    auto run = [&](bool low, uint32_t ms) { for (uint32_t i = 0; i < ms; i += 5, t += 5) { Press p = buttonStep(b, low, t); shorts += p == PRESS_SHORT; longs += p == PRESS_LONG; } };
    run(true, 60000); assert(!shorts && !longs);
    run(false, 100); assert(!shorts);
    run(true, 10); run(false, 200); assert(!shorts);
    run(true, 200); run(false, 10); run(true, 200); assert(!shorts); run(false, 100); assert(shorts == 1 && !longs);
    run(true, 1500); run(false, 100); assert(shorts == 1 && !longs);
    run(true, 9900); assert(!longs); run(true, 200); assert(longs == 1); run(true, 30000); assert(longs == 1); run(false, 100);
    assert(shorts == 1); run(true, 300); run(false, 100); assert(shorts == 2 && longs == 1);
    t = 4294966000u; b = Button{}; run(false, 100); run(true, 600); run(false, 1000); assert(shorts == 3);  // across the wrap of millis()
  }
  {  // a pin counts as used whatever its job is, and the I2C ones only with a sensor
    Config c = lamp(); const int sda = c.sda;
    assert(pinInUse(c, c.light[0].pin) && pinInUse(c, c.sda) && pinInUse(c, c.scl) && pinInUse(c, c.led) && !pinInUse(c, 10));
    c.hasTemp = c.hasFan = false; assert(!pinInUse(c, sda));
    c.nButtons = 1; c.buttons[0] = 10; assert(pinInUse(c, 10));
  }
  {  // the Bluetooth gateway: channels instead of pins, more lights than a C3 has PWM, and only in the image that has the radio
    Config c = plain(8, {-1, -1, -1, -1, -1, -1, -1, -1}); strcpy(c.chip, "esp32c3-ble"); strcpy(c.bleDevice, "ecotech-radion"); for (int i = 0; i < 8; i++) c.light[i].ble[0] = 16 + i;
    auto why = [&](const char *chip = "esp32c3-ble") { const char *e = configError(c, chip); return std::string(e ? e : ""); };
    assert(why() == "" && why("esp32c3") != "" && why("esp32-ble") != "");
    strcpy(c.tank, "405F"); assert(why() == ""); strcpy(c.tank, "405f"); assert(why() != ""); *c.tank = 0;
    c.light[1].ble[1] = 16; assert(why() != ""); c.light[1].ble[1] = 1; assert(why() != ""); c.light[1].ble[1] = 100; assert(why() != ""); c.light[1].ble[1] = 0;
    c.light[2].pin = 4; assert(why() != ""); c.light[2].pin = -1; c.light[2].ble[0] = 0; assert(why() != ""); c.light[2].ble[0] = 18;
    c.relay = 12; assert(why() != ""); c.relay = -1; for (int m : {4, 181}) { c.holdMin = m; assert(why() != ""); } c.holdMin = 180; assert(why() == ""); strcpy(c.bleDevice, "other"); assert(why() != ""); strcpy(c.bleDevice, "ecotech-radion"); assert(why() == "");
    c.nButtons = 1; c.buttons[0] = 10; assert(why() == "");
    // the profile decides what the complete image becomes: a lamp on wires runs on it as well
    Config wires = plain(2, {4, 16}); const std::string bare = wires.chip; assert(!configError(wires, bare.c_str()) && !configError(wires, (bare + "-ble").c_str()) && configError(wires, "esp32s3-ble"));
    strcpy(wires.bleDevice, "ecotech-radion"); assert(configError(wires, (bare + "-ble").c_str())); *wires.bleDevice = 0; strcat(wires.chip, "-ble"); assert(configError(wires, wires.chip));
    assert(why("esp32c3").find("-ble") != std::string::npos);
    assert(!chipPins("esp32-other") && !chipPins("esp32c3-") && chipPins("esp32-ble") == chipPins("esp32"));
  }
  {  // the weather the profile offers, and never the moon: that is a slot
    Config c = lamp(); assert(fxOffered(c, FX_STORM) && !fxOffered(c, FX_MOON) && !fxOffered(c, -1));
    c.effects = 1 << FX_CLOUDS; assert(fxOffered(c, FX_CLOUDS) && !fxOffered(c, FX_STORM)); c.effects = 0; assert(!fxOffered(c, FX_CLOUDS));
  }
  refused("Bluetooth", [](Config &c) { c.light[0].ble[0] = 18; });
  refused("tank", [](Config &c) { strcpy(c.tank, "405F"); });
  std::puts("test_config OK");
  return 0;
}
