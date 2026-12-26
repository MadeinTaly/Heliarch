// How an EcoTech Radion is spoken to over Bluetooth. Pure logic, no Arduino: tested on a computer with a pretend lamp.
// Protocol worked out by github.com/denov/home-assistant-ecotech-mobius (AGPL-3.0-or-later), from its docs/01 and docs/02.
#pragma once
#include <stdint.h>
#include <stdlib.h>
#include <stdio.h>
#include <string.h>
#include <algorithm>
#include <string>
#include <vector>

namespace mobius {
using Bytes = std::vector<uint8_t>;
static const char *const SERVICE = "01ff0100-ba5e-f4ee-5ca1-eb1e5e4b1ce0", *const RX_DATA = "01ff0101-ba5e-f4ee-5ca1-eb1e5e4b1ce0", *const RX_FINAL = "01ff0102-ba5e-f4ee-5ca1-eb1e5e4b1ce0",
                 *const TX_DATA = "01ff0103-ba5e-f4ee-5ca1-eb1e5e4b1ce0", *const TX_FINAL = "01ff0104-ba5e-f4ee-5ca1-eb1e5e4b1ce0";
enum { ASK = 0xDE, ANSWER = 0xDF, GET = 23, SET = 24 };
enum { KIND = 8, STATE = 104, GROUPS = 108, SCENE = 407, CHANNELS = 901 };  // attributes
enum { KIND_LIGHT = 1, STATE_OVERRIDE = 1, BRIGHTNESS = 1 };

inline uint16_t u16(const uint8_t *p) { return p[0] | p[1] << 8; }
inline void put16(Bytes &b, uint16_t v) { b.push_back(v & 255); b.push_back(v >> 8); }
inline uint16_t crc16(const uint8_t *p, size_t n) {
  uint16_t crc = 0xFFFF;
  while (n--) { crc ^= *p++ << 8; for (int i = 0; i < 8; i++) crc = crc & 0x8000 ? crc << 1 ^ 0x1021 : crc << 1; }
  return crc;
}

struct Frame { uint8_t group = 0, op = 0; uint16_t id = 0; Bytes payload; };
// to: group of devices that must obey, 0 = only the one connected.
inline Bytes encode(uint8_t op, uint16_t id, const Bytes &payload, int to = 0) {
  Bytes b{2, ASK, op}; put16(b, id); b.push_back(to << 2); b.push_back(0); put16(b, payload.size());
  b.insert(b.end(), payload.begin(), payload.end());
  put16(b, crc16(&b[1], b.size() - 1));
  return b;
}
inline bool decode(const Bytes &b, Frame &f) {
  if (b.size() < 11 || b[0] != 2) return false;
  const size_t n = u16(&b[7]);
  if (b.size() < 11 + n || u16(&b[9 + n]) != crc16(&b[1], 8 + n)) return false;
  f.group = b[1]; f.op = b[2]; f.id = u16(&b[3]); f.payload.assign(b.begin() + 9, b.begin() + 9 + n);
  return true;
}
// The elements of one attribute in the answer to GET, one after the other; empty when it is not there.
inline Bytes find(const Bytes &p, uint16_t attr) {
  Bytes out;
  for (size_t at = 1; at + 5 <= p.size();) {
    const size_t len = p[at + 3] * p[at + 4], from = at + 5;
    if (from + len > p.size()) return {};
    if (u16(&p[at]) == attr) out.insert(out.end(), p.begin() + from, p.begin() + from + len);
    at = from + len;
  }
  return out;
}
// Lights have a group of their own, 32 to 63; without it, that of the whole tank, where pumps ignore a program for lights.
inline int groupOf(const Bytes &bits) {
  auto first = [&](int from, int to) { for (int g = from; g < to; g++) if (bits.size() > (size_t)(g - 1) / 8 && bits[(g - 1) / 8] >> (g - 1) % 8 & 1) return g; return 0; };
  const int lights = first(32, 64);
  return lights ? lights : first(2, 32);
}

// What a lamp says of itself while it waits for a connection: its tank is the one of its neighbours in the Mobius app.
struct Advert { uint16_t model = 0, tank = 0; };
inline bool readAdvert(const std::string &s, Advert &a) {
  const uint8_t *b = (const uint8_t *)s.data(); const size_t n = s.size();
  if (n < 16 || (b[0] != 1 && b[0] != 2)) return false;
  if (n != 16 && n != 18 && n != 19 && n != 25 && n != 28) return false;
  if ((n == 16 || n == 19) && b[0] != 1) return false;
  a.model = u16(b + 2); a.tank = u16(b + (n == 19 ? 12 : 9));
  return true;
}

// The radio, as this file needs it. write: one piece, `last` closes the message. read: a whole message, or false after ms.
struct Port {
  virtual bool write(const uint8_t *data, size_t n, bool last) = 0;
  virtual bool read(Bytes &message, uint32_t ms) = 0;
  virtual size_t piece() = 0;
  virtual ~Port() {}
};

// One connection to one light, which passes what it is told to the others of its tank.
struct Light {
  Port &port; uint16_t next = 1; int group = 0; Bytes channels; const char *error = "";
  explicit Light(Port &p) : port(p) {}

  bool ask(uint8_t op, const Bytes &payload, Bytes &reply, int to = 0) {
    const uint16_t id = next++; const Bytes b = encode(op, id, payload, to); const size_t max = port.piece();
    for (int attempt = 0; attempt < 2; attempt++) {
      for (size_t i = 0; i < b.size(); i += max) {
        const bool last = i + max >= b.size();
        if (!port.write(&b[i], last ? b.size() - i : max, last)) { error = "connection lost"; return false; }
      }
      Bytes got; Frame f;
      while (port.read(got, 5000)) if (decode(got, f) && f.group == ANSWER && f.op == op && f.id == id) {
        if (f.payload.empty() || f.payload[0]) { error = "refused by the lamp"; return false; }
        reply = f.payload; return true;
      }
    }
    error = "no answer"; return false;
  }
  bool get(uint16_t attr, Bytes &value, uint8_t count = 1) {
    Bytes p, reply; put16(p, attr); p.push_back(0); p.push_back(count);
    if (!ask(GET, p, reply)) return false;
    value = find(reply, attr);
    if (value.empty()) error = "incomplete answer";
    return !value.empty();
  }
  // Who it is. `other`: it answers, but it is a pump.
  bool meet(bool &other) {
    Bytes kind, bits; other = false;
    if (!get(KIND, kind)) return false;
    if (kind[0] != KIND_LIGHT) { other = true; error = "not a light"; return false; }
    if (!get(GROUPS, bits) || !get(CHANNELS, channels, 0xFF)) return false;
    group = groupOf(bits);
    if (!group) error = "not in a tank of the Mobius app";
    return group;
  }
  // Holds these levels, in tenths of a percent, for `seconds`: then the lamps go back to their own schedule by themselves.
  // A light ignores a program that does not name all its channels, in its order.
  template <class LevelOf> bool show(LevelOf levelOf, uint16_t seconds) {
    Bytes p, reply; put16(p, SCENE); p.push_back(0); p.push_back(1);
    if (channels.size() > 77) { error = "too many channels"; return false; }
    p.push_back(24 + 3 * channels.size());
    p.insert(p.end(), {KIND_LIGHT, 0, 0, 0}); put16(p, 1); put16(p, seconds); p.insert(p.end(), 16, 0);
    for (uint8_t c : channels) { const int v = c == BRIGHTNESS ? 1000 : levelOf(c); p.push_back(c); put16(p, v < 0 ? 0 : v > 1000 ? 1000 : v); }
    return ask(SET, p, reply, group);
  }
  bool obeys() { Bytes s; if (!get(STATE, s)) return false; if (s[0] != STATE_OVERRIDE) error = "accepted, but the lamp keeps its own schedule"; return s[0] == STATE_OVERRIDE; }
};

// When to send. Slow ramps go in small steps far apart, so that the connection is free for the Mobius app most of the time.
// A command is renewed at a third of its life: one failure in between does not lose the lamp.
inline uint32_t renewMs(int holdMin) { return holdMin * 20000u; }
inline bool dueNow(int biggestChange, uint32_t sinceMs, bool never, uint32_t renew) {
  return never || sinceMs >= renew || (biggestChange >= 50 && sinceMs >= 1000) || (biggestChange >= 5 && sinceMs >= 10000) || (biggestChange > 0 && sinceMs >= 60000);
}

// What the gateway asks of the radio, besides the messages. id: the address of a lamp, in the radio's own way.
struct Seen { uint64_t id; uint16_t tank, model; int rssi; };
struct Radio : Port {
  virtual std::vector<Seen> search() = 0;
  virtual bool open(uint64_t id) = 0;
  virtual bool up() = 0;
  virtual void close() = 0;  // comes back when the connection is really gone: another cannot open before
  virtual uint32_t now() = 0;
  virtual void pause(uint32_t ms) = 0;
};
enum State { WAITING, CHOOSE_TANK, WORKING, FAILED };
static const char *const STATES[] = {"waiting", "choose_tank", "ok", "fault"};
// One failed attempt is not a fault yet: the lamp still holds what it was told. Overdue is one whatever the state says: a radio that hangs reports nothing.
inline bool faulty(bool wanted, State s, uint32_t sinceMs, bool worked, uint32_t renew) {
  return wanted && ((s != WORKING && sinceMs > 60000 + (worked ? renew : 0)) || (worked && sinceMs > 120000 + renew));
}
// By now the lamp is back on its own schedule: a restart frees a radio that hangs. Only once, because then it has not worked yet.
inline bool hopeless(bool wanted, uint32_t sinceMs, bool worked, uint32_t renew) { return wanted && worked && sinceMs > 600000 + 3 * renew; }

// From the levels of the day to the lamp: finds it, tells it, tells it again before it forgets.
struct Gateway {
  static const int MAX = 8, JOINED = 4;
  static const uint32_t LET_GO_MS = 8000;  // then the connection is closed: a lamp takes one at a time, and the Mobius app may want it
  Radio &radio; Light lamp; int n = 0, holdMin = 15; uint8_t colours[MAX][JOINED] = {};
  uint16_t tank = 0, model = 0;  // tank: 0 = the only one around, then that one for good
  State state = WAITING; char error[64] = "", found[160] = ""; uint8_t missing = 0;  // missing: bit i = this lamp has none of the colours of light i
  uint32_t okAt = 0; bool worked = false;
  explicit Gateway(Radio &r) : radio(r), lamp(r) {}

  // To be called again after the milliseconds it returns. wanted: false = the lamp stays on its own schedule. Levels in tenths of a percent.
  uint32_t step(bool wanted, const int *level) {
    int change = 0; for (int i = 0; i < n; i++) change = std::max(change, std::abs(level[i] - sent[i]));
    const uint32_t renew = renewMs(holdMin), since = radio.now() - sentAt;
    if (!wanted || !dueNow(change, since, never, renew)) { if (radio.up() && since > LET_GO_MS) radio.close(); return 200; }
    if ((radio.up() && ready) || connect()) {
      bool ok = lamp.show([&](uint8_t c) { for (int i = 0; i < n; i++) for (uint8_t x : colours[i]) if (x == c) return level[i]; return 0; }, holdMin * 60);
      if (ok && (state != WORKING || since >= renew)) { radio.pause(1000); ok = lamp.obeys(); }
      if (ok) { std::copy(level, level + n, sent); sentAt = okAt = radio.now(); never = false; worked = true; wait = 0; state = WORKING; *error = 0; return 200; }
      fail(lamp.error);
    }
    radio.close(); ready = false;
    // Slower and slower, up to a minute. Then the lamp is looked for again: it may have been replaced.
    wait = wait ? std::min<uint32_t>(wait * 2, 60000) : 5000;
    if (wait >= 40000) known = 0;
    if (wait == 60000) others.clear();
    return wait;
  }

 private:
  static const int SURE = 3;  // searches that must agree before a tank nobody named is taken: with the Mobius app open yours is silent, and the neighbour's is not
  uint16_t alone = 0; int agreed = 0;
  std::vector<uint64_t> others; uint64_t known = 0; bool ready = false, never = true; int sent[MAX] = {}; uint32_t sentAt = 0, wait = 0;
  void fail(const char *why, State s = FAILED) { state = s; snprintf(error, sizeof error, "%s", why); }
  bool connect() {
    ready = false;
    std::vector<Seen> list;
    if (known) list.push_back({known, tank, model, 0}); else list = choose(radio.search());
    for (const Seen &s : list) {
      if (std::find(others.begin(), others.end(), s.id) != others.end()) continue;
      bool other = false; lamp.error = "the lamp does not accept the connection";
      if (radio.open(s.id) && lamp.meet(other)) {
        if (!known) {
          size_t at = snprintf(found, sizeof found, "lamp found: tank %04X, model %u, channels", s.tank, s.model);
          for (uint8_t c : lamp.channels) if (at + 5 < sizeof found) at += snprintf(found + at, sizeof found - at, " %u", c);
        }
        known = s.id; tank = s.tank; model = s.model; missing = 0;
        for (int i = 0; i < n; i++) { bool has = false; for (uint8_t c : colours[i]) has |= c && std::find(lamp.channels.begin(), lamp.channels.end(), c) != lamp.channels.end(); if (!has) missing |= 1 << i; }
        return ready = true;
      }
      if (other) others.push_back(s.id); else fail(lamp.error);
      radio.close();
    }
    return false;
  }
  // Nearest first. More than one tank and none named: nothing is commanded, it could be the one next door.
  std::vector<Seen> choose(std::vector<Seen> all) {
    if (tank) all.erase(std::remove_if(all.begin(), all.end(), [&](const Seen &s) { return s.tank != tank; }), all.end());
    else {
      std::string names; bool several = false; std::vector<uint16_t> tanks;
      for (const Seen &s : all) if (std::find(tanks.begin(), tanks.end(), s.tank) == tanks.end()) { char t[8]; snprintf(t, sizeof t, "%s%04X", tanks.empty() ? "" : " ", s.tank); if (tanks.size() < 5) names += t; tanks.push_back(s.tank); several = tanks.size() > 1; }
      if (several) { agreed = 0; fail(("choose ble_gateway.tank: " + names).c_str(), CHOOSE_TANK); return {}; }
      if (!all.empty()) { agreed = all[0].tank == alone ? agreed + 1 : 1; alone = all[0].tank; if (agreed < SURE) { fail("looking around, to be sure of the tank", WAITING); return {}; } }
    }
    if (all.empty()) fail("no lamp in range, or its own app is connected to it");
    std::sort(all.begin(), all.end(), [](const Seen &a, const Seen &b) { return a.rssi > b.rssi; });
    return all;
  }
};
}  // namespace mobius
