// The log: the last lines, numbered, for the app, the serial port and the broker.

// ---------- log with sequence numbers ----------
uint32_t logFirst() { return logSeq > LOGN ? logSeq - LOGN : 0; }  // oldest line still in memory
struct tm localNow() { time_t now = time(nullptr); struct tm t; localtime_r(&now, &t); return t; }
const char *tf(bool b) { return b ? "true" : "false"; }
String jnum(float v, int dec) { return isnan(v) ? String("null") : String(v, (unsigned)dec); }
String chText(const Color &c) { String s; for (int i = 0; i < cfg.n; i++) s += String(i ? " " : "") + cfg.light[i].key + String(c.v[i], 0u); return s; }
void logf(const char *fmt, ...) {
  char b[200];
  va_list a; va_start(a, fmt); vsnprintf(b, sizeof b, fmt, a); va_end(a);
  char ts[24];
  if (timeOk) { struct tm t = localNow(); strftime(ts, sizeof ts, "%d/%m %H:%M:%S", &t); }
  else snprintf(ts, sizeof ts, "+%lus", millis() / 1000);
  String line = String(ts) + " " + b;
  Serial.println(line);
  logBuf[logSeq % LOGN] = line;
  logSeq++;
  if (mqttUp) mqttPub(topic("/log").c_str(), b);
}

void apiLog() {
  uint32_t since = server.arg("since").toInt();
  uint32_t first = logFirst();
  if (since < first) since = first;
  JsonDocument d;
  d["seq"] = logSeq;
  JsonArray a = d["lines"].to<JsonArray>();
  for (uint32_t i = since; i < logSeq; i++) { JsonObject o = a.add<JsonObject>(); o["s"] = i; o["t"] = logBuf[i % LOGN]; }
  String s; serializeJson(d, s); sendJson(200, s);
}
