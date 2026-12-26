// Who may do what, for every address the firmware answers to: read from its sources, so that a new one cannot be forgotten.
#include "core.h"
#include <cassert>
#include <cstdio>
#include <fstream>
#include <map>
#include <regex>
#include <set>
#include <sstream>
#include <string>

int main() {
  std::string all; for (const char *f : {"api", "heliarch", "access", "wifi", "settings", "memory", "history", "panel", "mqtt", "cooling", "clock"}) { std::ifstream in(std::string("firmware/heliarch/") + f + ".ino"); assert(in); std::stringstream s; s << in.rdbuf(); all += s.str(); }
  std::set<std::pair<std::string, bool>> found;  // address, reads
  const std::regex route("server\\.on\\(\"([^\"]+)\", *(HTTP_\\w+|\\[)");
  for (std::sregex_iterator it(all.begin(), all.end(), route), end; it != end; ++it) found.insert({(*it)[1], (*it)[2] != "HTTP_POST"});
  assert(found.size() > 30);

  const std::set<std::string> light = {"/api/color", "/api/auto", "/api/effect", "/api/effect/stop"}, own = {"/api/login", "/api/time", "/update", "/api/profile", "/api/revert", "/api/password"};
  std::set<std::string> owners;
  for (const auto &[path, reads] : found) {
    const Need n = needFor(reads, path.c_str());
    assert(mayPass("open", false, n) && mayPass("open", true, n) && mayPass("light", true, n) && mayPass("look", true, n));  // open: as if nothing were here
    if (path == "/wifi" || path == "/login") assert(n == NEED_OWNER);
    else if (reads) assert(n == NEED_NOTHING);
    else if (light.count(path)) assert(n == NEED_LIGHT && mayPass("light", false, n) && !mayPass("look", false, n));
    else if (own.count(path)) assert(n == NEED_NOTHING);
    else { assert(n == NEED_OWNER && !mayPass("light", false, n) && !mayPass("look", false, n)); owners.insert(path); }
  }
  for (const char *p : {"/api/schedule", "/api/config", "/api/days", "/api/tank", "/api/fan", "/api/experimental/acclimation", "/api/experimental/treatment", "/api/thermal/unlock"}) assert(owners.count(p));
  // Those let through ask by themselves.
  for (const char *f : {"void apiProfilePost() {\n  if (!adminOk()) return;", "void apiRevert() {\n  if (!adminOk()) return;", "void apiPassword() {\n  if (!adminOk()) return;", "server.on(\"/update\", HTTP_POST, [] {\n    if (!adminOk()) return;"}) assert(all.find(f) != std::string::npos);
  for (const char *p : {"/API/config", "/api/config/", "/api/colors", "", "/wifi/", "/x"}) assert(needFor(false, p) == NEED_OWNER);

  assert(accessOk("open") && accessOk("light") && accessOk("look") && !accessOk("") && !accessOk("Look") && !accessOk("no"));
  assert(guestHold(0) == 120 && guestHold(-5) == 120 && guestHold(30) == 30 && guestHold(119) == 119 && guestHold(10080) == 120);
  assert(sameSecret("abc", "abc") && !sameSecret("abc", "abd") && !sameSecret("ab", "abc") && !sameSecret("abcabc", "abc") && !sameSecret("abc", "abcabc") && !sameSecret("", "abc") && !sameSecret("", "") && !sameSecret("a", ""));
  // `Authorization: admin` opened everything
  for (const char *h : {"admin", "", "Basic", "basic YWRtaW46eA==", "Digest username=\"admin\"", "Bearer x", " Basic x"}) assert(!basicHeader(h));
  assert(basicHeader("Basic YWRtaW46eA=="));
  size_t at = 0; int uses = 0; while ((at = all.find("server.authenticate(", at)) != std::string::npos) { uses++; at++; }
  assert(uses == 1 && all.find("if (!plain && !basicHeader(h.c_str())) return false;") < all.find("server.authenticate("));  // one place asks the library, behind that check
  assert(sameSite("", "lamp") && sameSite("http://lamp", "lamp") && sameSite("https://Lamp:8080", "lamp:8080") && !sameSite("http://evil", "lamp") && !sameSite("null", "lamp") && !sameSite("http://lamp.evil", "lamp") && !sameSite("http://lamp", "") && !sameSite("http://lamp:81", "lamp"));
  char b[121]; auto bare = [&](const char *u) { bareUrl(u, b, sizeof b); return std::string(b); };
  assert(bare("mqtt://me:secret@host:1883") == "mqtt://host:1883" && bare("mqtt://host") == "mqtt://host" && bare("mqtt://a:p@ss@host") == "mqtt://host" && bare("") == "" && bare("host") == "host");
  Settings s; strcpy(s.ui_url, "https://a.b/"); assert(!strcmp(s.access, "open") && !settingsError(s)); strcpy(s.access, "none"); assert(strstr(settingsError(s), "access"));
  std::puts("test_access OK");
}
