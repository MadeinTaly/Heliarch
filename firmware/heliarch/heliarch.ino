// Heliarch firmware, the same image for every device. What belongs to one device is a JSON file in its memory (config.h):
// a profile.h compiled in seeds it at the first boot, later profiles are imported over HTTP.
#include "state.h"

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
  loadSettings();
  if (prefs.getBytesLength("cal") == colorSize()) prefs.getBytes("cal", cal, colorSize());
  loadSched();
  sodSaved = prefs.getUInt("sod", 43200) % DAY;
  schedChanged();
  loadFx();
  expReset();
  if (prefs.getBytesLength("exp") == sizeof expCfg) prefs.getBytes("exp", &expCfg, sizeof expCfg);
  if (expCfg.trType >= max(cfg.nTr, 1) || expCfg.accWeeks < 1 || expCfg.accWeeks > 26 || expCfg.accStartPct < 5 || expCfg.accStartPct > 100) { expReset(); logf("invalid saved experimental, reset"); }
  expUpdate();
  const int bits = pwmScale();
  if (!gateway()) for (int i = 0; i < cfg.n; i++) { if (!ledcAttach(cfg.light[i].pin, live.pwm_hz, bits)) logf("PWM %s: %d Hz refused", cfg.light[i].key, live.pwm_hz); ledcWrite(cfg.light[i].pin, 0); }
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
  configTzTime(live.tz, "pool.ntp.org", "time.google.com", cfg.ntp);

  apPass = sys.getString("appass", AP_PASS);
  if (!apPass.length()) apPass = DEFAULT_PASS;
  if (!ownPassword(apPass)) strcpy(live.access, "open");  // forgotten with the button: the first password protects from nobody
  if (!pendingVerify) seedMemory();
  Preferences w; w.begin("wifi", true);
  wSsid = w.getString("ssid", WIFI_SSID); wPass = w.getString("pass", WIFI_PASS);
  w.end();
  WiFi.setHostname(cfg.host);
  WiFi.persistent(false);  // WiFi.begin retries do not rewrite the flash
  WiFi.mode(WIFI_STA);
  ownerToken = sys.getString("token", ""); if (ownerToken.length() != 32) newToken();  // here: with the radio off chance is not chance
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

  // "/" = stub that loads the real interface from ui_url (no weight on the ESP, updates by itself); no network -> /mini.
  server.on("/", [] {
    if (portal) { server.sendHeader("Location", "/wifi"); server.send(302); return; }  // no Internet on the portal: local page
    const String src = cfg.n ? String(live.ui_url) + "app.js" : String("https://madeintaly.github.io/Heliarch/setup.js"), local = cfg.n ? "/mini" : "/wifi";
    server.send(200, "text/html", String("<!doctype html><meta charset=utf-8><meta name=viewport content='width=device-width,initial-scale=1'><title>") + pageTitle() + "</title>"
      "<body style='background:#0f2a2b;color:#eee;font-family:sans-serif'>Loading...<script>var s=document.createElement('script');s.src='" + src +
      "';s.onerror=function(){location.href='" + local + "'};" + (cfg.n ? String("setTimeout(function(){if(!window.") + cfg.uiReady + "&&!document.querySelector('nav'))location.href='/mini'},8000);" : String()) + "document.head.appendChild(s)</script>");
  });
  const char *heard[] = {"Origin"}; server.collectHeaders(heard, 1);
  server.addMiddleware([](WebServer &, Middleware::Callback next) { return gate() ? next() : true; });
  server.on("/login", HTTP_GET, [] { server.sendHeader("Location", "/mini"); server.send(302); });  // from the emergency page: the browser asks, and then remembers
  server.on("/api/login", HTTP_POST, apiLogin);
  server.on("/api/password", HTTP_POST, apiPassword);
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
    if (!passwordOk(nullptr)) return;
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
    if (u.length()) { Settings next = live; strcpy(next.ui_url, u.c_str()); applySettings(next); }
    logf("new network, restarting");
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
  bleBegin();
}

void loop() {
  static uint32_t lastRender, lastMon, lastSave, lastAlive, lastEmpty;
  static bool wasUp = false, netStarted = false, firstEmpty = true;
  uint32_t now = millis();

  if (now - lastRender >= 5) { lastRender = now; fxTick(); render(); bleTick(); }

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
