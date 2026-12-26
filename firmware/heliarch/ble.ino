// The Bluetooth gateway, when the profile has a ble_gateway: instead of pins, a lamp that speaks only Bluetooth. The day, manual levels and cycles are those of every
// other device. Here is only the radio, which blocks for seconds at a time and so has a task of its own; what is said and when is
// in mobius.h, for the one device of today, the EcoTech Radion. A second one brings its own file, chosen by cfg.bleDevice.
#ifdef BLE_GATEWAY
#include <NimBLEDevice.h>
#include <esp_bt.h>
#include "mobius.h"

// Between the loop and the task.
struct GatewayView { int level[MAXCH]; bool wanted, worked; uint32_t wantedAt, okAt; mobius::State state; uint16_t tank, model; uint8_t missing; char error[64], said[160]; };
GatewayView gw = {};
portMUX_TYPE bleMux = portMUX_INITIALIZER_UNLOCKED;
QueueHandle_t bleIn;  // whole messages from the lamp
// Not functions: the prototypes Arduino writes for them would come before the type.
const auto bleNow = [] { portENTER_CRITICAL(&bleMux); const GatewayView v = gw; portEXIT_CRITICAL(&bleMux); return v; };
const auto silentFor = [](const GatewayView &v) { const uint32_t now = millis(), asked = now - v.wantedAt; return v.worked ? min(asked, uint32_t(now - v.okAt)) : asked; };

struct Ear : NimBLEScanCallbacks {
  NimBLEAddress from; volatile bool heard = false;
  void onResult(const NimBLEAdvertisedDevice *d) override { if (d->getAddress() == from && d->haveManufacturerData()) heard = true; }
};
struct Bluetooth : mobius::Radio {
  Ear ear;
  NimBLEClient *client = nullptr; NimBLERemoteCharacteristic *more = nullptr, *final = nullptr; mobius::Bytes coming;
  void clear() { mobius::Bytes *m; while (xQueueReceive(bleIn, &m, 0)) delete m; coming.clear(); }
  NimBLEScan *scanner() {
    NimBLEScan *scan = NimBLEDevice::getScan(); scan->setScanCallbacks(&ear);
    scan->setActiveScan(true); scan->setInterval(160); scan->setWindow(60);  // the rest of the time is for the Wi-Fi
    return scan;
  }
  // Lamps of this family may refuse whoever has not just asked them who they are (seen by github.com/roygabriel/hydrabridge-esp32).
  void greet(const NimBLEAddress &lamp) {
    NimBLEScan *scan = scanner(); ear.from = lamp; ear.heard = false;
    if (scan->start(3000)) for (int i = 0; i < 60 && !ear.heard; i++) delay(50);
    scan->stop(); delay(50); scan->clearResults();  // the other core may still be writing the last result
  }
  std::vector<mobius::Seen> search() override {
    std::vector<mobius::Seen> seen; NimBLEScan *scan = scanner();
    const NimBLEScanResults all = scan->getResults(6000, false);
    for (int i = 0; i < all.getCount(); i++) {
      const NimBLEAdvertisedDevice *d = all.getDevice(i); mobius::Advert a; const NimBLEAddress &at = d->getAddress();
      if ((d->isAdvertisingService(NimBLEUUID(mobius::SERVICE)) || d->getName() == "MOBIUS") && mobius::readAdvert(d->getManufacturerData(), a)) seen.push_back({uint64_t(at) | uint64_t(at.getType()) << 48, a.tank, a.model, d->getRSSI()});
    }
    scan->clearResults();
    return seen;
  }
  bool open(uint64_t id) override {
    if (!client) { client = NimBLEDevice::createClient(); if (!client) return false; client->setConnectTimeout(8000); client->setConnectRetries(5); }
    if (client->getConnHandle() != BLE_HS_CONN_HANDLE_NONE) return false;  // the goodbye is not over: its messages may still arrive
    const NimBLEAddress lamp(id & 0xFFFFFFFFFFFFULL, uint8_t(id >> 48));
    clear(); greet(lamp);
    if (!client->connect(lamp)) return false;
    for (int i = 0; i < 20 && up() && client->getMTU() <= 23; i++) delay(50);  // the same project: asked for its services before the MTU is agreed, a lamp hangs up
    NimBLERemoteService *s = client->getService(mobius::SERVICE);
    NimBLERemoteCharacteristic *a = s ? s->getCharacteristic(mobius::RX_DATA) : nullptr, *b = s ? s->getCharacteristic(mobius::RX_FINAL) : nullptr;
    more = s ? s->getCharacteristic(mobius::TX_DATA) : nullptr; final = s ? s->getCharacteristic(mobius::TX_FINAL) : nullptr;
    auto part = [this](const uint8_t *d, size_t n) { if (coming.size() + n > 2048) coming.clear(); coming.insert(coming.end(), d, d + n); };
    return a && b && more && final && a->subscribe(true, [part](NimBLERemoteCharacteristic *, uint8_t *d, size_t n, bool) { part(d, n); }) &&
           b->subscribe(true, [this, part](NimBLERemoteCharacteristic *, uint8_t *d, size_t n, bool) {
             part(d, n);
             auto *m = new (std::nothrow) mobius::Bytes(std::move(coming)); coming.clear();
             if (m && !xQueueSend(bleIn, &m, 0)) delete m;
           });
  }
  bool up() override { return client && client->isConnected(); }
  // Not client->disconnect(): in NimBLE-Arduino 2.6.1 it can leave the client disconnecting for ever, and the lamp lost (its issue 1237).
  // The handle says when the link is really gone: until then no other opens.
  void close() override { if (up()) ble_gap_terminate(client->getConnHandle(), BLE_ERR_REM_USER_CONN_TERM); for (int i = 0; i < 60 && client && client->getConnHandle() != BLE_HS_CONN_HANDLE_NONE; i++) delay(50); }
  uint32_t now() override { return millis(); }
  void pause(uint32_t ms) override { delay(ms); }
  size_t piece() override { return max(20, client->getMTU() - 3); }
  bool write(const uint8_t *d, size_t n, bool last) override { return up() && (last ? final : more)->writeValue(d, n, false); }
  bool read(mobius::Bytes &message, uint32_t ms) override {
    mobius::Bytes *m;
    for (uint32_t t = millis(); millis() - t < ms && up();) if (xQueueReceive(bleIn, &m, pdMS_TO_TICKS(100))) { message = std::move(*m); delete m; return true; }
    return false;
  }
};

void bleTask(void *) {
  static Bluetooth radio; static mobius::Gateway g(radio);
  static_assert(MAXCH == mobius::Gateway::MAX && MAX_JOINED == mobius::Gateway::JOINED, "the same lights on both sides");
  g.n = cfg.n; g.holdMin = cfg.holdMin; g.tank = gw.tank;
  for (int i = 0; i < cfg.n; i++) memcpy(g.colours[i], cfg.light[i].ble, MAX_JOINED);
  for (;;) {
    int level[MAXCH]; bool wanted;
    portENTER_CRITICAL(&bleMux); memcpy(level, gw.level, sizeof level); wanted = gw.wanted; portEXIT_CRITICAL(&bleMux);
    const uint32_t wait = g.step(wanted, level);
    portENTER_CRITICAL(&bleMux);
    if (*g.found) { strlcpy(gw.said, g.found, sizeof gw.said); *g.found = 0; } else if (*g.error && strcmp(g.error, gw.error)) strlcpy(gw.said, g.error, sizeof gw.said);
    gw.state = g.state; gw.worked = g.worked; gw.okAt = g.okAt; gw.tank = g.tank; gw.model = g.model; gw.missing = g.missing; strlcpy(gw.error, g.error, sizeof gw.error);
    portEXIT_CRITICAL(&bleMux);
    delay(wait);
  }
}

void bleBegin() {
  if (!gateway()) { esp_bt_controller_mem_release(ESP_BT_MODE_BTDM); return; }  // on wires, or not configured yet: the memory goes back to the rest
  // The first tank found is remembered: after a restart next to the lamp of someone else, that one is not taken.
  gw.tank = *cfg.tank ? strtoul(cfg.tank, nullptr, 16) : prefs.getUShort("tank", 0);
  bleIn = xQueueCreate(8, sizeof(mobius::Bytes *));
  if (!bleIn || !NimBLEDevice::init("") || xTaskCreate(bleTask, "ble", 8192, nullptr, 1, nullptr) != pdPASS) { gw.state = mobius::FAILED; strcpy(gw.error, "Bluetooth does not start"); strcpy(gw.said, gw.error); }
}

// From the loop: what the light should be. Without the time nothing is sent, and the lamp stays on its own schedule.
void bleTick() {
  if (!gateway()) return;
  static uint32_t last; const uint32_t now = millis();
  if (now - last < 200) return;
  last = now;
  char said[sizeof gw.said]; const Color c = withMaster(out); const bool wanted = cfg.n && (manual || (timeOk && nSteps));
  portENTER_CRITICAL(&bleMux);
  for (int i = 0; i < cfg.n; i++) gw.level[i] = constrain((int)lroundf(c.v[i] * cal[i] / 10), 0, 1000);
  if (wanted && !gw.wanted) gw.wantedAt = now;
  gw.wanted = wanted; strcpy(said, gw.said); gw.said[0] = 0;
  const bool working = gw.state == mobius::WORKING; const uint16_t tank = gw.tank; const uint8_t missing = gw.missing;
  portEXIT_CRITICAL(&bleMux);
  if (*said) logf("bluetooth: %s", said);
  const GatewayView v = bleNow();
  if (mobius::hopeless(v.wanted, silentFor(v), v.worked, mobius::renewMs(cfg.holdMin))) { logf("bluetooth: silent for too long, restarting"); delay(300); ESP.restart(); }
  static bool kept;
  if (kept || !working) return;
  kept = true;
  if (prefs.getUShort("tank", 0) != tank) prefs.putUShort("tank", tank);
  for (int i = 0; i < cfg.n; i++) if (missing >> i & 1) logf("bluetooth: this lamp has no %s", cfg.light[i].label);
}

bool bleFault() { if (!gateway()) return false; const GatewayView v = bleNow(); return mobius::faulty(v.wanted, v.state, silentFor(v), v.worked, mobius::renewMs(cfg.holdMin)); }
String bleJson() {
  if (!gateway()) return "";
  const GatewayView v = bleNow(); String missing; char tank[6]; snprintf(tank, sizeof tank, "%04X", v.tank);
  for (int i = 0; i < cfg.n; i++) if (v.missing >> i & 1) missing += String(missing.length() ? ",\"" : "\"") + cfg.light[i].key + "\"";
  return String(",\"ble\":{\"device\":\"") + cfg.bleDevice + "\",\"state\":\"" + mobius::STATES[v.state] + "\",\"fault\":" + tf(bleFault()) + ",\"tank\":\"" + (v.tank ? tank : "") + "\",\"model\":" + v.model + ",\"missing\":[" + missing + "],\"error\":\"" + v.error + "\"}";
}
#else
void bleBegin() {}
void bleTick() {}
bool bleFault() { return false; }
String bleJson() { return ""; }
#endif
