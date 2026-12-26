// Buttons, and pins only listened to.

void apiGpio() {
  String s = "{\"pins\":{";
  for (int i = 0; i < cfg.nWatch; i++) s += String(i ? ",\"" : "\"") + cfg.watch[i].pin + "\":" + watchLast[i];
  sendJson(200, s + "},\"changes\":" + gpioChanges + "}");
}

// ---------- pins only watched: logged when they change, never driven ----------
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
// 10 s on a button: for who holds the device and has lost the network or the password. Configuration and day stay.
void forgetNetwork() {
  logf("button: network and password forgotten, restarting");
  Preferences w; w.begin("wifi", false); w.clear();
  w.putString("ssid", ""); w.putString("pass", ""); w.end();  // empty and not missing: compiled values must not come back
  sys.putString("appass", ""); sys.remove("token"); if (cfg.n) prefs.putString("access", "open");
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
