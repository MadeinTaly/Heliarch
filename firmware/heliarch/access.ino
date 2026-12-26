// Who may change things. Off until the owner chooses otherwise: `access`, in the app or in the profile. The password is that of the device.

String ownerToken;  // what the app keeps instead of the password; a new password makes another
void newToken() { char t[33]; for (int i = 0; i < 4; i++) snprintf(t + i * 8, 9, "%08x", (unsigned)esp_random()); ownerToken = t; sys.putString("token", ownerToken); }

// One wrong password a second from each address, so that nobody guesses it and nobody keeps the owner out.
bool passwordOk(const char *plain) {
  static IPAddress wrongFrom; static uint32_t wrongAt = 0;
  const IPAddress from = server.client().remoteIP(); const String h = server.header("Authorization");
  if (!plain && !basicHeader(h.c_str())) return false;
  if (wrongAt && from == wrongFrom && millis() - wrongAt < 1000) return false;
  if (plain ? sameSecret(plain, apPass.c_str()) : server.authenticate("admin", apPass.c_str())) return true;
  wrongFrom = from; wrongAt = millis() | 1;
  return false;
}
bool owner() {
  const String h = server.header("Authorization");
  return h.startsWith("Bearer ") ? sameSecret(h.c_str() + 7, ownerToken.c_str()) : passwordOk(nullptr);
}
bool guest() { return strcmp(live.access, "open") && !owner(); }
bool ownPassword(const String &p) { return p.length() >= 8 && p.length() <= 63 && p != DEFAULT_PASS; }
const char *const NO_PASSWORD = "access: choose a password of your own first, of 8 to 63 characters";

void setPassword(const String &p) {
  apPass = p; sys.putString("appass", p); newToken();
  ArduinoOTA.setPassword(apPass.c_str());
}

// Before every request. A page asks with the window of the browser, the app with its own.
bool gate() {
  const bool reads = server.method() == HTTP_GET || server.method() == HTTP_HEAD;
  const String path = server.uri(); const Need need = needFor(reads, path.c_str());
  if (!reads && strcmp(live.access, "open") && !sameSite(server.header("Origin").c_str(), server.hostHeader().c_str())) { sendJson(403, "{\"error\":\"request from another site\"}"); return false; }
  if (mayPass(live.access, false, need) && path != "/login") return true;
  if ((portal && path == "/wifi") || owner()) return true;  // the access point has asked for the password already
  if (path == "/wifi" || path == "/login") server.requestAuthentication();
  else sendJson(401, "{\"error\":\"password required\",\"field\":\"access\"}");
  return false;
}

// {"password":"..."} -> {"token":"..."}
void apiLogin() {
  JsonDocument d; if (!body(d)) return;
  if (!passwordOk(d["password"] | "")) { logf("wrong password"); return sendJson(401, "{\"error\":\"wrong password\"}"); }
  sendJson(200, "{\"token\":\"" + ownerToken + "\"}");
}
// Asks for the present password even when access is open.
void apiPassword() {
  if (!adminOk()) return;
  JsonDocument d; if (!body(d)) return;
  const String p = d["password"] | "";
  if (!ownPassword(p)) return bad(NO_PASSWORD);
  setPassword(p); logf("new password");
  sendJson(200, "{\"token\":\"" + ownerToken + "\"}");
}
