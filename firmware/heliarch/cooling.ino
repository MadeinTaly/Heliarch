// Temperature, fan and the thermal failsafe.

// ---------- thermal failsafe (independent of mode/schedule/effects/master) ----------
float thermTarget() { return thermTrip || thermLock || (sensorLost && tc664 && (fanOff || fanErr)) ? 0 : 1; }

// ---------- I2C: TCN75A temperature, TC664 fan ----------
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

// ---------- thermal model (from calibration) ----------
bool calibrated() { return fanKFull(kCal); }
bool kLegacy() { return !isnan(kCal[2]) && !isnan(kCal[3]) && !isnan(kCal[4]); }  // old calibration: only 50/75/100
bool i2cWrite(int addr, int reg, uint8_t v) { Wire.beginTransmission(addr); Wire.write(reg); Wire.write(v); return Wire.endTransmission() == 0; }
float lightPct() {  // real light output 0..100
  return bright(shown) * live.masterPower / 100;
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
