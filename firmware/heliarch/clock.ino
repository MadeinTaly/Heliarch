// The time, when there is no NTP.

void setClock(long long e) { struct timeval tv{(time_t)e, 0}; settimeofday(&tv, nullptr); }
void apiTime() {
  JsonDocument d; if (!body(d)) return;
  long long e = d["epoch"] | 0LL;
  if (e < EPOCH_MIN) return bad("invalid epoch");
  if (guest() && timeOk) return sendJson(200, "{\"ok\":true,\"skipped\":true}");  // only the owner moves a clock that works
  if ((d["soft"] | false) && timeOk) { sendJson(200, "{\"ok\":true,\"skipped\":true}"); return; }  // the browser sends the time only if it is missing
  setClock(e);
  logf("time set by the browser/API (no NTP)");
  sendJson(200, "{\"ok\":true}");
}

// No Internet means no NTP: the time comes from the HTTP Date header of a device on the network.
// Short timeouts: the loop stops for ~1 s at most.
void httpTime() {
  HTTPClient h;
  h.setTimeout(500); h.setConnectTimeout(500);
  const char *keys[] = {"Date"};
  long long e = -1;
  if (h.begin(cfg.timeUrl)) {
    h.collectHeaders(keys, 1);
    int code = h.sendRequest("HEAD");
    e = code > 0 ? httpDateToEpoch(h.header("Date").c_str()) : -1;
    h.end();
  }
  if (e > EPOCH_MIN) {
    setClock(e);
    logf("time from %s (NTP unavailable)", cfg.timeUrl);
  } else logf("time: no source (NTP, HTTP)");
}
