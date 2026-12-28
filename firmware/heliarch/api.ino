// The HTTP interface. Settings, profile, fan and history answer from their own files.

// ---------- JSON helpers ----------
Color withMaster(const Color &c) { Color o; for (int i = 0; i < cfg.n; i++) o.v[i] = c.v[i] * live.masterPower / 100; return o; }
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
bool pct(JsonVariantConst v, float &dst) {  // missing = leaves dst; present and outside 0..100 = error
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
  if (gateway()) return bad("this lamp cannot do effects");
  if (id < 0 || id == FX_MOON) return bad("name: clouds|rain|lightning|storm|ripple|fog");
  if (in < 0 || in > 100 || sp < 0 || sp > 100) return bad("intensity/speed 0..100");
  if (dur < 0 || dur > 7 * 86400L) return bad("duration_s 0..604800");
  if (expActive()) { sendJson(409, "{\"error\":\"experimental active: no effects\"}"); return; }
  if (guest()) dur = dur > 0 && dur < GUEST_HOLD_MIN * 60 ? dur : GUEST_HOLD_MIN * 60;
  fxStart(id, in, sp, dur * 1000UL, true);
  apiState();
}

String dutyList() { String s; for (int i = 0; i < cfg.n; i++) s += String(i ? "," : "") + lastDuty[i]; return s; }
void apiState() {
  struct tm t = localNow();
  char ts[12]; strftime(ts, sizeof ts, "%H:%M:%S", &t);
  String s = "{\"fw\":\"" FW "\",\"mode\":\"" + String(manual ? "MANUAL" : "AUTO") + "\",\"time\":\"" + ts +
             "\",\"time_ok\":" + tf(timeOk) + ",\"base\":" + colorJson(base()) + ",\"out\":" + colorJson(withMaster(out)) +
             ",\"duty\":[" + dutyList() + "],\"masterPower\":" + live.masterPower +
             ",\"effect\":" + fxJson() + ",\"temp\":" + jnum(tempC, 1) +
             ",\"thermal\":{\"trip\":" + tf(thermTrip) + ",\"lock\":" + tf(thermLock) + ",\"sensor_lost\":" + tf(sensorLost) + ",\"crit\":" + cfg.crit + ",\"ok\":" + cfg.ok + "}" +
             ",\"cooling\":{\"calibrated\":" + tf(calibrated()) + ",\"k\":{\"0\":" + jnum(kCal[0]) + ",\"35\":" + jnum(kCal[1]) + ",\"50\":" + jnum(kCal[2]) + ",\"75\":" + jnum(kCal[3]) + ",\"100\":" + jnum(kCal[4]) +
             "},\"target\":" + tTarget + ",\"t_amb\":" + jnum(tAmb) + ",\"k_live\":" + jnum(kLive) + ",\"quality\":" + coolQ + "}" +
             ",\"fan\":{\"pct\":" + fanPct() + ",\"rpm\":" + fanRpm + ",\"mode\":\"" + (fanMode == FAN_MARGIN ? "margin" : "auto") + "\",\"margin\":" + fanMargin + ",\"need\":" + fanNeed + (fanForced >= 0 ? ",\"forced\":" + String(fanForced) : String("")) + ",\"need_temp\":" + fanNeedT + ",\"need_light\":" + fanNeedL + ",\"need_model\":" + fanNeedM + ",\"t0\":" + fanT0 + ",\"t1\":" + fanT1 + ",\"boost\":" + stallBoost + "},\"schedule\":{\"steps\":" + nSteps + ",\"hash\":" + schedHash + "},\"uptime\":" + millis() / 1000 +
             ",\"rssi\":" + WiFi.RSSI() + ",\"heap\":" + ESP.getFreeHeap() + ",\"reset_reason\":" + (int)esp_reset_reason() +
             ",\"exp\":{\"active\":" + tf(expActive()) + ",\"factor\":" + String((int)roundf(expK * 100)) + ",\"cut_min\":" + expCut / 60 + "}" +
             ",\"manual_left_s\":" + (manual && manualUntil ? (int32_t)(manualUntil - millis()) / 1000 : manual && manualExp && timeOk ? (int32_t)(manualExp - time(nullptr)) : 0) + bleJson() + ",\"access\":\"" + live.access + "\",\"owner\":" + tf(!guest()) + ",\"configured\":" + tf(cfg.n) + ",\"chip\":\"" + CHIP + "\"}";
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

// hold in minutes, 0 = until the return to AUTO. saved = false: forgotten at a restart.
void setManual(const Color &c, int fade, int hold, bool keepExp, bool saved) {
  manualTarget = c; manual = true;
  manualUntil = hold ? millis() + hold * 60000UL : 0;
  if (saved) { persistManual(hold, keepExp); saveLast(false, &manualTarget); }
  if (fade) startBlend(fade); else blendDur = 0;
  logf("manual %s fade %d ms hold %d min", chText(c).c_str(), fade, hold);
}

void apiColor() {
  JsonDocument d; if (!body(d)) return;
  Color c = manual ? manualTarget : out;
  for (int i = 0; i < cfg.n; i++) if (!pct(d[cfg.light[i].key], c.v[i])) return bad("channels: 0..100");
  for (const char *k : {"fade_ms", "hold_min"}) if (!d[k].isNull() && !d[k].is<int>()) return bad("fade_ms and hold_min: integers");
  int fade = d["fade_ms"] | 800, hold = d["hold_min"] | 0;
  if (fade < 0 || fade > 600000 || hold < 0 || hold > 10080) return bad("fade_ms 0..600000, hold_min 0..10080");
  const bool visitor = guest(); if (visitor) hold = guestHold(hold);
  // Without the time the end cannot be written down: a guest's light is then forgotten at a restart, not kept for ever.
  setManual(c, fade, hold, d["keep_exp"] | false, !visitor || timeOk);
  apiState();
}

// {"values": {"blue": 40, "effect": "clouds"}, "hold_min": 30}, SPEC.md section 5: lights, intensity, mode and effect, all or
// nothing. Returns what is wrong, with the field in `field`, or nullptr.
const char *writeFields(JsonVariantConst d, String &field) {
  JsonObjectConst values = d["values"];
  if (!values.size()) return "values is missing";
  if (!d["hold_min"].isNull() && !d["hold_min"].is<int>()) return "hold_min: whole minutes";
  const int hold = d["hold_min"] | 0;
  if (hold < 0 || hold > 10080) return "hold_min 0..10080";
  Color c = manual ? manualTarget : out;
  bool lights = false, effect = false; int fxWanted = -1;
  Settings next = live;
  String mode;
  for (JsonPairConst kv : values) {
    field = kv.key().c_str();
    JsonVariantConst v = kv.value();
    const int i = lightNamed(cfg, field.c_str());
    if (i >= 0) { if (v.isNull() || !pct(v, c.v[i])) return "a number from 0 to 100"; lights = true; }
    else if (field == "intensity") { if (v.isNull() || !pct(v, next.masterPower)) return "a number from 0 to 100"; }
    else if (field == "mode") { mode = v | ""; if (mode != "auto" && mode != "manual" && mode != "off") return "auto, manual or off"; }
    else if (field == "effect") {
      const char *name = v | ""; effect = true;
      if (!strcmp(name, "none")) continue;
      fxWanted = fxId(name);
      if (gateway()) return "this lamp cannot do effects";
      if (fxWanted < 0 || fxWanted == FX_MOON) return "none, clouds, rain, lightning, storm, ripple or fog";
      if (expActive()) return "a cycle is running: no effects";
    } else return "unknown field";
  }
  if (lights && (mode == "auto" || mode == "off")) { field = "mode"; return "not together with a light"; }
  field = "";
  if (next.masterPower != live.masterPower) applySettings(next);
  if (mode == "auto") goAuto("fields");
  else if (mode == "off") lightsOff("fields");
  if (lights || mode == "manual") setManual(c, lights ? 800 : 0, hold, true, true);  // a cycle goes on underneath: the full light must not follow
  if (fxWanted >= 0) fxStart(fxWanted, 50, 50, (hold ? hold : 120) * 60000UL, true);
  else if (effect) { fxStop("fields"); fx.manual = false; }
  return nullptr;
}
// The field comes from outside: only the library may write it into JSON.
String fieldsAnswer(const char *error, const String &field) {
  JsonDocument d; String s;
  d["ok"] = !error;
  if (error) d["error"] = error;
  if (error && field.length()) d["field"] = field;
  serializeJson(d, s);
  return s;
}
void apiFields() {
  JsonDocument d; if (!body(d)) return;
  String field;
  const char *error = writeFields(d, field);
  if (error) logf("400: %s", error);
  sendJson(error ? 400 : 200, fieldsAnswer(error, field));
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

// The broker may carry a password in its address: that is for the owner.
void apiConfigGet() {
  String s = settingsJson(); if (guest()) s.replace(String("\"mqtt\":\"") + live.mqtt + "\"", "\"mqtt\":\"\"");
  sendJson(200, "{" + s + "\"cal\":{" + chList(cal, 0) + "},\"mqtt_up\":" + tf(mqttUp) + "}");
}

void apiConfigPost() {
  JsonDocument d; if (!body(d)) return;
  std::unique_ptr<Settings> next(new Settings(live));
  float c[MAXCH]; memcpy(c, cal, sizeof c);
  if (const char *e = readSettings(d, *next)) return bad(e);
  if (const char *e = settingsError(*next)) return bad(e);
  if (strcmp(next->access, "open") && !ownPassword(apPass)) return bad(NO_PASSWORD);
  if (next->pwm_hz > pwmHzMax(cfg.set.pwm_hz)) return bad("pwm_hz: 100 to 4800, or to the freq_hz of the profile if higher");
  if (d["tz"].isNull() != d["tz_name"].isNull()) return bad("tz: POSIX rule with IANA tz_name");
  for (int i = 0; i < cfg.n; i++) if (!pct(d["cal"][cfg.light[i].key], c[i])) return bad("cal 0..100");
  if (memcmp(cal, c, sizeof c)) { memcpy(cal, c, sizeof cal); prefs.putBytes("cal", cal, colorSize()); }
  applySettings(*next);
  logf("config: master %.0f gamma %.2f cal {%s} fx %d cap %d hz %d", live.masterPower, live.gamma, chList(cal, 0).c_str(), live.effects_enabled, live.effects_cap, live.pwm_hz);
  apiConfigGet();
}

// Only for a configured device.
void lampRoutes() {
  server.on("/mini", [] { String p = PAGE; p.replace("%TITLE%", pageTitle()); p.replace("%KEYS%", keysJson()); p.replace("%FX%", gateway() ? " hidden" : ""); server.send(200, "text/html", p); });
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
  server.on("/api/fields", HTTP_POST, apiFields);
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
