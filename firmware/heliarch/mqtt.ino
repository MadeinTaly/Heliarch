// The broker and Home Assistant.

// ---------- MQTT (Home Assistant) ----------
const char *pageTitle() { return *live.nickname ? live.nickname : cfg.title; }
String topic(const char *leaf) { return String(cfg.id) + leaf; }
void mqttPub(const char *topic, const String &payload, bool retain) {
  if (mqtt && mqttUp) esp_mqtt_client_enqueue(mqtt, topic, payload.c_str(), payload.length(), 0, retain, true);  // queued: the loop does not wait for the network
}

String chipModel() { String c = cfg.chip; c.toUpperCase(); return c.length() > 5 ? c.substring(0, 5) + "-" + c.substring(5) : c; }
void mqttDiscovery() {
  const String id = cfg.id;
  const String dev = "\"dev\":{\"ids\":[\"" + id + "_pwm\"],\"name\":\"" + cfg.name + "\",\"mdl\":\"" + chipModel() + "\",\"mf\":\"" + cfg.maker + "\",\"sw\":\"" FW "\"},\"avty_t\":\"" + id + "/status\"}";
  auto pub = [&](const char *kind, const char *leaf, const char *name, const String &rest) {
    mqttPub((String("homeassistant/") + kind + "/" + id + "_" + leaf + "/config").c_str(), String("{\"name\":\"") + name + "\",\"uniq_id\":\"" + id + "_" + leaf + "\"," + rest + "," + dev, true);
  };
  const String st = "\"stat_t\":\"" + id + "/state\",\"val_tpl\":\"{{ ", cmd = "\"cmd_t\":\"" + id;
  String weather; for (int i = 0; i < FX_COUNT; i++) if (fxOffered(cfg, i)) weather += String(",\"") + FXN[i] + "\"";
  mqttPub(("homeassistant/light/" + id + "/config").c_str(), String("{\"name\":\"") + cfg.names[N_LIGHT] + "\",\"uniq_id\":\"" + id + "_light\",\"schema\":\"json\"," + cmd + "/light/set\",\"stat_t\":\"" + id + "/light/state\",\"brightness\":true," +
    (gateway() ? "" : "\"effect\":true,\"effect_list\":[\"none\"" + weather + "],") + dev, true);
  auto sensor = [&](const char *leaf, const char *name, const char *key, const char *unit, const char *dc) {
    String c = st + "value_json." + key + " }}\"";
    if (*unit) c += String(",\"unit_of_meas\":\"") + unit + "\",\"stat_cla\":\"measurement\"";
    if (*dc) c += String(",\"dev_cla\":\"") + dc + "\"";
    pub("sensor", leaf, name, c);
  };
  if (cfg.hasTemp) sensor("temp", cfg.names[N_TEMP], "temp", "°C", "temperature");
  if (cfg.hasFan) sensor("fan_rpm", cfg.names[N_FAN_RPM], "fan_rpm", "rpm", "");
  if (cfg.hasFan) sensor("fan_pct", cfg.names[N_FAN], "fan_pct", "%", "");
  if (cfg.hasFan) sensor("cooling", cfg.names[N_COOLING], "cooling", "%", "");
  sensor("rssi", cfg.names[N_RSSI], "rssi", "dBm", "signal_strength");
  sensor("mode", cfg.names[N_MODE], "mode", "", "");
  if (!gateway()) sensor("effect", cfg.names[N_EFFECT], "effect", "", "");
  if (gateway()) pub("binary_sensor", "ble", "Bluetooth", "\"dev_cla\":\"connectivity\"," + st + "'ON' if value_json.ble else 'OFF' }}\"");
  sensor("light", cfg.names[N_OUTPUT], "light", "%", "");
  for (int i = 0; i < cfg.n; i++) { const Light &l = cfg.light[i]; String leaf = l.key; leaf.toLowerCase(); sensor(leaf.c_str(), l.label, l.key, "%", ""); }
  // One slider for each light: it holds the light by hand until "Back to schedule".
  for (int i = 0; i < cfg.n; i++) {
    const Light &l = cfg.light[i]; String leaf = l.key; leaf.toLowerCase(); leaf += "_set";
    pub("number", leaf.c_str(), l.label, cmd + "/set\",\"cmd_tpl\":\"{\\\"values\\\":{\\\"" + l.id + "\\\":{{ value }}}}\"," + st + "value_json.set." + l.key + " }}\",\"min\":0,\"max\":100,\"unit_of_meas\":\"%\"");
  }
  pub("sensor", "log", cfg.names[N_LOG], "\"stat_t\":\"" + id + "/log\"");
  if (cfg.hasTemp) pub("binary_sensor", "trip", cfg.names[N_TRIP], "\"dev_cla\":\"heat\"," + st + "'ON' if value_json.trip else 'OFF' }}\"");
  if (cfg.hasTemp) pub("binary_sensor", "lock", cfg.names[N_LOCK], "\"dev_cla\":\"problem\"," + st + "'ON' if value_json.lock else 'OFF' }}\"");
  if (cfg.hasFan) pub("select", "fan_mode", cfg.names[N_FAN_MODE], cmd + "/fan_mode/set\"," + st + "value_json.fan_mode }}\",\"options\":[\"auto\",\"margin\"]");
  if (cfg.hasFan) pub("number", "fan_margin", cfg.names[N_FAN_MARGIN], cmd + "/fan_margin/set\"," + st + "value_json.fan_margin }}\",\"min\":0,\"max\":60,\"unit_of_meas\":\"%\"");
  pub("button", "auto", cfg.names[N_AUTO], cmd + "/auto\"");
}

void mqttState() {
  if (!mqttUp) return;
  char b[448 + 40 * MAXCH];
  const Color s = withMaster(shown);
  const char *fxName = fx.id >= 0 ? FXN[fx.id] : "none";
  snprintf(b, sizeof b, "{\"mode\":\"%s\",%s,\"light\":%.1f,\"master\":%.0f,\"effect\":\"%s\",\"temp\":%s,\"fan_pct\":%d,\"fan_rpm\":%d,\"fan_mode\":\"%s\",\"fan_margin\":%d,"
    "\"cooling\":%s,\"trip\":%s,\"lock\":%s,\"sensor_lost\":%s,\"rssi\":%d,\"uptime\":%lu}",
    manual ? "MANUAL" : "AUTO", chList(s.v, 1).c_str(), lightPct(), live.masterPower, fxName,
    jnum(tempC, 1).c_str(), fanPct(), fanRpm, fanMode == FAN_MARGIN ? "margin" : "auto", fanMargin, coolQ >= 0 ? String(coolQ).c_str() : "null",
    tf(thermTrip), tf(thermLock), tf(sensorLost), WiFi.RSSI(), millis() / 1000);
  String all = b;
  all.remove(all.length() - 1); all += ",\"set\":" + colorJson(base()) + "}";  // the levels asked for, before intensity and effects
  if (gateway()) { all.remove(all.length() - 1); all += String(",\"ble\":") + tf(!bleFault()) + "}"; }
  mqttPub(topic("/state").c_str(), all, true);
  snprintf(b, sizeof b, "{\"state\":\"%s\",\"brightness\":%d,\"effect\":\"%s\"}", manualIsOff() ? "OFF" : "ON", (int)roundf(live.masterPower * 2.55f), fxName);
  mqttPub(topic("/light/state").c_str(), b, true);
}

// The history arrives in pieces (the topic only in the first). true = the message was for it.
bool histChunk(esp_mqtt_event_handle_t e) {
  static bool mine = false;
  if (!e->current_data_offset) { const String t = topic("/history"); mine = e->topic_len == (int)t.length() && !strncmp(e->topic, t.c_str(), e->topic_len); }
  if (!mine) return false;
  const int total = e->total_data_len, row = histSize(cfg.n);
  if (histRx != HIST_WAIT || total <= 0 || total > HISTN * row || total % row) return true;
  if (!histIn) histIn = (uint8_t *)malloc(HISTN * row);
  if (!histIn || e->current_data_offset + e->data_len > total) return true;
  memcpy(histIn + e->current_data_offset, e->data, e->data_len);
  if (e->current_data_offset + e->data_len == total) { histInN = total / row; histRx = HIST_ARRIVED; }
  return true;
}

void mqttEvent(void *, esp_event_base_t, int32_t id, void *data) {
  auto *e = (esp_mqtt_event_handle_t)data;
  if (id == MQTT_EVENT_CONNECTED) {
    mqttUpAt = millis(); mqttUp = true;
    if (histRx == HIST_WAIT) esp_mqtt_client_subscribe(mqtt, topic("/history").c_str(), 0);
    esp_mqtt_client_publish(mqtt, topic("/status").c_str(), "online", 0, 0, 1);
    esp_mqtt_client_subscribe(mqtt, topic("/light/set").c_str(), 0);
    esp_mqtt_client_subscribe(mqtt, topic("/fan_mode/set").c_str(), 0);
    esp_mqtt_client_subscribe(mqtt, topic("/fan_margin/set").c_str(), 0);
    esp_mqtt_client_subscribe(mqtt, topic("/auto").c_str(), 0);
    esp_mqtt_client_subscribe(mqtt, topic("/set").c_str(), 0);
    mqttJustUp = true;  // the loop publishes discovery and state
  } else if (id == MQTT_EVENT_DISCONNECTED) mqttUp = false;
  else if (id == MQTT_EVENT_DATA && (histChunk(e) || e->retain)) return;  // a retained command would come back at every connection
  else if (id == MQTT_EVENT_DATA && e->topic_len < (int)sizeof(MqttCmd::topic) && e->data_len < (int)sizeof(MqttCmd::data)) {
    MqttCmd c;
    memcpy(c.topic, e->topic, e->topic_len); c.topic[e->topic_len] = 0;
    memcpy(c.data, e->data, e->data_len); c.data[e->data_len] = 0;
    xQueueSend(mqttCmdQ, &c, 0);
  }
}

void mqttStart() {
  if (mqtt) { esp_mqtt_client_stop(mqtt); esp_mqtt_client_destroy(mqtt); mqtt = nullptr; mqttUp = false; }
  if (!*live.mqtt) { logf("MQTT off"); return; }
  const String status = topic("/status");
  esp_mqtt_client_config_t c = {};
  c.broker.address.uri = live.mqtt;
  c.credentials.client_id = cfg.host;
  c.session.last_will.topic = status.c_str();
  c.session.last_will.msg = "offline";
  c.session.last_will.retain = 1;
  c.outbox.limit = 16384;  // slow broker: the queue must not eat the heap
  mqtt = esp_mqtt_client_init(&c);
  esp_mqtt_client_register_event(mqtt, MQTT_EVENT_ANY, mqttEvent, nullptr);
  esp_mqtt_client_start(mqtt);
  char where[sizeof live.mqtt]; bareUrl(live.mqtt, where, sizeof where); logf("MQTT to %s", where);
}

void mqttCommand() {
  if (mqttJustUp) { mqttJustUp = false; mqttDiscovery(); mqttState(); logf("MQTT connected"); }
  MqttCmd c;
  if (xQueueReceive(mqttCmdQ, &c, 0) != pdTRUE) return;
  String t = c.topic, d = c.data;
  if (t == topic("/auto")) { goAuto("MQTT"); }
  else if (t == topic("/fan_mode/set")) { fanMode = d == "margin" ? FAN_MARGIN : FAN_AUTO; prefs.putUChar("fanmode", fanMode); fanApply(); }
  else if (t == topic("/fan_margin/set")) { fanMargin = max(0, min(60, (int)d.toInt())); prefs.putInt("fanmargin", fanMargin); fanApply(); }
  else if (t == topic("/set")) {
    JsonDocument j; String field;
    const char *error = deserializeJson(j, d) ? "invalid JSON" : writeFields(j, field);
    mqttPub(topic("/result").c_str(), fieldsAnswer(error, field));
  }
  else if (t == topic("/light/set")) {
    JsonDocument j; if (deserializeJson(j, d)) return;
    const char *st = j["state"] | "";
    if (!strcmp(st, "OFF")) lightsOff("MQTT");
    else if (!strcmp(st, "ON") && manualIsOff()) goAuto("MQTT on");
    if (!j["brightness"].isNull()) { Settings next = live; next.masterPower = constrain((int)roundf((float)j["brightness"] / 2.55f), 1, 100); applySettings(next); }
    if (!j["effect"].isNull()) { int id = fxId(j["effect"] | ""); if (fxOffered(cfg, id)) { if (expActive()) logf("MQTT: effect refused, experimental active"); else fxStart(id, 50, 50, 0, true); } else { fxStop("MQTT"); fx.manual = false; } }
  }
  mqttState();
}
