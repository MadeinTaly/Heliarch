// What survives a restart: the state in NVS, configuration, profile and drawing in LittleFS.

// Rollback: new firmware stays only if Wi-Fi and page have been up for 60 s within 5 min; otherwise the previous one returns.
bool otaPending() {
  esp_ota_img_states_t st;
  return esp_ota_get_state_partition(esp_ota_get_running_partition(), &st) == ESP_OK && st == ESP_OTA_IMG_PENDING_VERIFY;
}

// Values loaded from memory out of range (corrupt flash, old versions): safe fallback + log.
template <typename T> T fb(const char *name, T v, T lo, T hi, T def) {
  if (v >= lo && v <= hi) return v;
  logf("memory: %s out of range, using the default", name);
  return def;
}
void sanitizeLoaded() {
  for (float &c : cal) c = fb("cal", c, 0.0f, 100.0f, 100.0f);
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
  for (int i = 0; i < c.n; i++) if (c.light[i].pin >= 0) now[n++] = c.light[i].pin;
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

bool adminOk() { if (passwordOk(nullptr)) return true; server.requestAuthentication(); return false; }

void apiProfileGet() {
  String p = cfg.n && !seeded ? readFile(PROFILE_FILE) : String();
#ifdef P_PROFILE
  if (seeded) p = P_PROFILE;
#endif
  if (p.length() && guest()) { JsonDocument d; if (!deserializeJson(d, p)) { d["firmware"].remove("mqtt"); p = ""; serializeJson(d, p); } else p = ""; }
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

  if (strcmp(c->set.access, "open") && !ownPassword(password.length() ? password : apPass)) return bad(NO_PASSWORD);

  d["config"]["v"] = 1;  // stored as firmware before 1.10.0 reads it: going back to one must leave a day, not the dark
  auto text = [&](const char *k, String &s) { return d[k].isNull() || (serializeJson(d[k], s) && s.length() == measureJson(d[k])); };  // short = no memory left
  String config, profile, days;
  const bool whole = text("config", config) && text("profile", profile) && text("days", days);
  d.clear();  // room for the copy read back after writing
  if (!whole || !saveFiles(config, profile)) { logf("configuration: save failed"); return sendJson(500, "{\"error\":\"memory full or faulty: nothing changed\"}"); }
  Preferences p; p.begin(c->id, false);  // what the profile says replaces what was changed at run time
  for (const char *k : {SETTINGS_IN_PROFILE, "nsteps3", "sched3", "nfx2", "fxw", "schedsrc", "days", "tank"}) if (p.isKey(k)) p.remove(k);
  LittleFS.remove(TANK_FILE);
  if (days.length() && !p.putString("days", days)) logf("days: NVS save failed");
  p.end();
  if (ssid.length()) { Preferences w; w.begin("wifi", false); w.putString("ssid", ssid); w.putString("pass", pass); w.end(); }
  if (password.length()) setPassword(password);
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
