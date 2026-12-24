// Three days of samples for the charts.

// ---------- history for the charts ----------

void histPublish() {
  if (!mqttUp || histRx != HIST_DONE || !histSeq) return;
  const int n = min(histSeq, (uint32_t)HISTN);
  const size_t row = histSize(cfg.n);
  uint8_t *b = (uint8_t *)malloc(n * row);
  if (!b) return;
  for (int i = 0; i < n; i++) packHist(hist[(histSeq - n + i) % HISTN], cfg.n, b + i * row);
  esp_mqtt_client_enqueue(mqtt, topic("/history").c_str(), (const char *)b, n * row, 0, 1, true);
  free(b);
}
// In the loop: merges the copy received from the broker. If none arrives within 60 s of connection there is none: start from here.
void histRestore() {
  if (histRx == HIST_DONE) return;
  if (histRx == HIST_ARRIVED) {
    HistRow *old = (HistRow *)malloc(histInN * sizeof(HistRow));
    for (int i = 0; old && i < histInN; i++) unpackHist(histIn + i * histSize(cfg.n), cfg.n, old[i]);
    logf("history restored from MQTT: %d samples", old ? histMerge(hist, HISTN, histSeq, old, histInN) : 0);
    free(old); free(histIn); histIn = nullptr;
  } else if (!mqttUp || millis() - mqttUpAt < 60000) return;
  histRx = HIST_DONE;
  if (mqttUp) esp_mqtt_client_unsubscribe(mqtt, topic("/history").c_str());  // otherwise our own copies would come back
  histPublish();
}
void histTick() {
  const Color s = withMaster(shown);
  HistRow &h = hist[histSeq++ % HISTN];
  h = {(uint32_t)time(nullptr), {}, isnan(tempC) ? HIST_NONE : (int16_t)lroundf(tempC * 10), (int16_t)fanRpm, (int8_t)fx.id, manual};
  for (int i = 0; i < cfg.n; i++) h.v10[i] = lroundf(s.v[i] * 10);
  histPublish();
}
// In pages: a response fits the TCP buffer, so a client that vanished does not stall the loop (and the failsafe).
void apiHistory() {
  const uint32_t first = histSeq > HISTN ? histSeq - HISTN : 0;
  uint32_t i = constrain((uint32_t)server.arg("since").toInt(), first, histSeq);
  const uint32_t end = min(i + 40, histSeq);
  String s = "{\"seq\":" + String(histSeq) + ",\"next\":" + end + ",\"samples\":[";
  for (bool sep = false; i < end; i++, sep = true) {
    const HistRow &h = hist[i % HISTN];
    char b[120 + 40 * MAXCH];
    Color c; for (int k = 0; k < cfg.n; k++) c.v[k] = h.v10[k] / 10.0f;
    snprintf(b, sizeof b, "%s{\"at\":%lu,%s,\"temp\":%s,\"rpm\":%d,\"mode\":\"%s\",\"effect\":%s%s%s}", sep ? "," : "",
      (unsigned long)h.at, chList(c.v, 1).c_str(), h.t10 == HIST_NONE ? "null" : String(h.t10 / 10.0f, 1).c_str(), h.rpm,
      h.manual ? "MANUAL" : "AUTO", h.fx >= 0 ? "\"" : "", h.fx >= 0 ? FXN[h.fx] : "null", h.fx >= 0 ? "\"" : "");
    s += b;
  }
  sendJson(200, s + "]}");
}
