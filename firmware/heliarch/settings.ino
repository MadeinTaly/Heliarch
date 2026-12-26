// The settings in use. Which ones there are is in settings.h, written from profile/settings.mjs.

// ---------- settings: the table is settings.h ----------
void loadSettings() {
  live = cfg.set;
  auto keep = [](const char *name, bool ok) { if (!ok) logf("memory: %s out of range, using the default", name); return ok; };
#define X(name, key, least, most, usual) if (prefs.isKey(key)) { const float v = prefs.getFloat(key, cfg.set.name); if (keep(#name, within(v, least, most))) live.name = v; }
  SETTINGS_NUMBER(X)
#undef X
#define X(name, key, least, most, usual) if (prefs.isKey(key)) { const int v = prefs.getInt(key, cfg.set.name); if (keep(#name, within(v, least, most))) live.name = v; }
  SETTINGS_WHOLE(X)
#undef X
#define X(name, key, usual) if (prefs.isKey(key)) live.name = prefs.getBool(key, cfg.set.name);
  SETTINGS_FLAG(X)
#undef X
#define X(name, key, longest, rule, hint, usual) if (prefs.isKey(key)) { const String v = prefs.getString(key); if (keep(#name, v.length() <= longest && rule(v.c_str()))) strcpy(live.name, v.c_str()); }
  SETTINGS_TEXT(X)
#undef X
  if (!keep("pwm_hz", live.pwm_hz <= pwmHzMax(cfg.set.pwm_hz))) live.pwm_hz = cfg.set.pwm_hz;
}

// Takes settings already checked, stores the ones that differ and does what each change asks for.
void applySettings(const Settings &next) {
  const Settings was = live;
  live = next;
#define X(name, key, least, most, usual) if (live.name != was.name) prefs.putFloat(key, live.name);
  SETTINGS_NUMBER(X)
#undef X
#define X(name, key, least, most, usual) if (live.name != was.name) prefs.putInt(key, live.name);
  SETTINGS_WHOLE(X)
#undef X
#define X(name, key, usual) if (live.name != was.name) prefs.putBool(key, live.name);
  SETTINGS_FLAG(X)
#undef X
#define X(name, key, longest, rule, hint, usual) if (strcmp(live.name, was.name)) prefs.putString(key, live.name);
  SETTINGS_TEXT(X)
#undef X
  if (strcmp(live.tz, was.tz) || strcmp(live.tz_name, was.tz_name)) {
    setenv("TZ", live.tz, 1); tzset();
    if (timeOk) prefs.putUInt("sod", secOfDay());
    expUpdate();  // the civil day may change
    if (!fx.manual) fx.id = -1;  // fxTick restarts it with the phase of the new time
    if (!manual) startBlend(3000);  // the schedule jumps to another time: a ramp, not a step
    logf("time zone %s (%s)", live.tz_name, live.tz);
  }
  if (strcmp(live.mqtt, was.mqtt)) mqttStart();
  if (!gateway() && live.pwm_hz != was.pwm_hz) {
    const int bits = pwmScale();
    for (int k = 0; k < cfg.n; k++) ledcWrite(cfg.light[k].pin, 0);
    delay(11);  // one period at 100 Hz: the old duty on a coarser scale would be a flash
    for (int k = 0; k < cfg.n; k++) { if (!ledcChangeFrequency(cfg.light[k].pin, live.pwm_hz, bits)) logf("PWM %s: %d Hz refused", cfg.light[k].key, live.pwm_hz); lastDuty[k] = -1; }
  }
}

// Texts need no escaping: their rules refuse quotes and backslashes.
String settingsJson() {
  String s;
#define X(name, key, least, most, usual) s += "\"" #name "\":" + String(live.name, 2) + ",";
  SETTINGS_NUMBER(X)
#undef X
#define X(name, key, least, most, usual) s += "\"" #name "\":" + String(live.name) + ",";
  SETTINGS_WHOLE(X)
#undef X
#define X(name, key, usual) s += String("\"" #name "\":") + tf(live.name) + ",";
  SETTINGS_FLAG(X)
#undef X
#define X(name, key, longest, rule, hint, usual) s += String("\"" #name "\":\"") + live.name + "\",";
  SETTINGS_TEXT(X)
#undef X
  return s;
}
