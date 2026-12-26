// The whole gateway against simulated tanks, with a clock of its own: days, breakdowns, neighbours, the Mobius app in the way.
#include "radion.h"
#include "mobius.h"
#include <cassert>
#include <cstdio>
#include <map>
#include <random>
using namespace mobius;

struct Device {
  uint64_t id; uint16_t tank; int rssi; int kind = 1; Bytes channels{1, 16, 17, 18, 19, 20, 21, 22, 23, 31, 32, 100, 101};
  bool there = true, busy = false, obeys = true; int opened = 0, orders = 0;
  uint64_t until = 0; std::map<uint8_t, int> told;  // the program it holds
};
struct World : Radio {
  std::vector<Device> all; uint64_t t = 1000; uint32_t zero = 0; Device *on = nullptr; Bytes in; std::vector<Bytes> out;
  std::mt19937 dice{7}; int trouble = 0; uint64_t linked = 0, linkedAt = 0; int searches = 0;  // trouble: failures in a hundred
  bool bad() { return trouble && int(dice() % 100) < trouble; }
  uint32_t now() override { return uint32_t(t + zero); }
  void pause(uint32_t ms) override { t += ms; }
  std::vector<Seen> search() override { t += 6000; searches++; std::vector<Seen> s; for (Device &d : all) if (d.there && !d.busy) s.push_back({d.id, d.tank, 195, d.rssi}); return s; }
  bool open(uint64_t id) override {
    assert(!on);  // one at a time
    for (Device &d : all) if (d.id == id) { if (!d.there || d.busy || bad()) { t += 11000; return false; } t += 2000; on = &d; d.opened++; linkedAt = t; in.clear(); out.clear(); return true; }
    t += 8000; return false;
  }
  bool up() override { return on && on->there; }
  void close() override { if (on) { linked += t - linkedAt; t += 300; } on = nullptr; }
  size_t piece() override { return 20; }
  bool read(Bytes &m, uint32_t ms) override { if (out.empty() || !up()) { t += ms; return false; } t += 40; m = out.front(); out.erase(out.begin()); return true; }
  bool write(const uint8_t *d, size_t n, bool last) override {
    t += 5; if (!up()) return false;
    in.insert(in.end(), d, d + n); if (!last) return true;
    Bytes b = in; in.clear(); const uint8_t to = b[5] >> 2; if (bad()) return true;  // lost on the way
    b[1] = ANSWER; b[5] = 0; b.resize(b.size() - 2); put16(b, crc16(&b[1], b.size() - 1)); Frame f; assert(decode(b, f));
    Bytes p{0}; const uint16_t a = u16(&f.payload[0]);
    auto one = [&](Bytes v, bool list = false) { put16(p, a); p.push_back(0); p.push_back(list ? v.size() : 1); p.push_back(list ? 1 : v.size()); p.insert(p.end(), v.begin(), v.end()); };
    if (f.op == GET) { if (a == KIND) one({uint8_t(on->kind)}); else if (a == GROUPS) one({3, 0, 0, 0, 0, 0, 0, 0x20}); else if (a == CHANNELS) one(on->channels, true); else if (a == STATE) one({uint8_t(on->until > t ? 1 : 3)}); else p[0] = 7; }
    else {
      assert(f.op == SET && a == SCENE && to == 62); on->orders++;
      const Bytes &q = f.payload; const size_t from = 5 + 24; Bytes order; for (size_t i = from; i < q.size(); i += 3) order.push_back(q[i]);
      assert(order == on->channels && q[5] == KIND_LIGHT && q.size() == from + 3 * order.size());
      if (on->obeys) { on->told.clear(); for (size_t i = from; i < q.size(); i += 3) { const int v = u16(&q[i + 1]); assert(v <= 1000); on->told[q[i]] = v; } on->until = t + u16(&q[5 + 6]) * 1000ull; assert(on->told[1] == 1000 && !on->told[100] && !on->told[101]); }
    }
    b = encode(f.op, f.id, p); b[1] = ANSWER; b.resize(b.size() - 2); put16(b, crc16(&b[1], b.size() - 1));
    if (bad() && b.size() > 12) b[11] ^= 1;  // damaged
    if (!bad()) out.push_back(b);
    return true;
  }
};
struct Run {
  World w; Gateway g{w}; int level[8] = {}; bool wanted = true;
  explicit Run(std::vector<Device> d = {{1, 0x405F, -60}}) { w.all = d; const Config c = lamp(); g.n = c.n; g.holdMin = c.holdMin; for (int i = 0; i < c.n; i++) memcpy(g.colours[i], c.light[i].ble, 4); }
  Device &lampNo(int i) { return w.all[i]; }
  void set(int v) { for (int &x : level) x = v; }
  // Runs for these seconds; `each` is called at every step.
  template <class F> void go(double s, F each) { const uint64_t end = w.t + uint64_t(s * 1000); while (w.t < end) { each(); w.t += g.step(wanted, level); } }
  void go(double s) { go(s, [] {}); }
  bool fault() { return faulty(wanted, g.state, w.now() - g.okAt, g.worked, renewMs(g.holdMin)); }
  bool holds(int i = 0) { return lampNo(i).until > w.t; }
};

// A day of the sample profile, second by second: how far the lamp is from what it should be.
static void wholeDay(int trouble, uint32_t zero, float worst) {
  cfg = lamp(); Run r; r.w.trouble = trouble; r.w.zero = zero; const uint64_t start = r.w.t; float far = 0; uint64_t lost = 0, last = 0;
  r.go(2 * DAY, [&] {
    const uint32_t s = (r.w.t - start) / 1000 % DAY; const Color c = scheduleAt(cfg.day, cfg.nDay, s);
    if (r.w.t > start + 120000) {
      if (!r.holds()) lost += r.w.t - last;
      else for (int i = 0; i < cfg.n; i++) far = std::fmax(far, std::fabs(r.lampNo(0).told[r.lampNo(0).channels.end() == std::find(r.lampNo(0).channels.begin(), r.lampNo(0).channels.end(), cfg.light[i].ble[0]) ? cfg.light[i].ble[1] : cfg.light[i].ble[0]] / 10.0f - c.v[i]));
    }
    last = r.w.t; for (int i = 0; i < cfg.n; i++) r.level[i] = lroundf(c.v[i] * 10);
  });
  r.w.close(); const double linked = double(r.w.linked) / (r.w.t - start);
  std::printf("two days, %d%% of the radio lost: at most %.1f points away, %d orders, connected %.0f%% of the time, %.0f s lost\n", trouble, far, r.lampNo(0).orders, linked * 100, lost / 1000.0);
  assert(far <= worst && r.lampNo(0).orders > 500 && lost == 0);
  if (!trouble) assert(linked < 0.5);
}

int main() {
  wholeDay(0, 0, 1.0f);
  wholeDay(10, 0, 5.0f);
  wholeDay(0, 0u - 3600000u, 1.0f);  // the clock of the ESP32 wraps after an hour

  { Run r; r.wanted = false; r.go(3600); assert(!r.lampNo(0).opened && !r.w.searches && !r.fault()); }  // no time yet: the lamp is left alone
  { Run r; r.set(300); r.go(20); assert(!r.lampNo(0).opened); r.go(40); assert(r.holds() && r.lampNo(0).told[18] == 300 && r.g.state == WORKING && r.g.tank == 0x405F);
    r.set(800); r.go(3); assert(r.lampNo(0).told[18] == 800);           // by hand: at once
    r.set(0); r.go(3); assert(r.holds() && r.lampNo(0).told[18] == 0);   // off is held too, or its own schedule would light up
    r.go(20); assert(!r.w.on);                                          // then the connection is free for the app
    r.go(7200, [&] { assert(r.holds()); }); }
  { Run r; r.set(300); r.go(3600); const uint64_t dead = r.w.t; Device &d = r.lampNo(0); assert(d.until > dead + 9 * 60000 && d.until <= dead + 15 * 60000); }  // the ESP32 dies: back to its own schedule within 15 minutes, not at once
  for (int hold : {5, 60, 180}) { Run r; r.g.holdMin = hold; r.set(300); r.go(60); r.go(6 * 3600, [&] { assert(r.holds()); }); }

  { Run r; r.set(300); r.go(60); r.lampNo(0).there = false; r.go(240); assert(!r.fault());  // switched off: a fault only after a while
    r.go(3600); assert(r.fault() && *r.g.error); r.lampNo(0).there = true; r.go(90); assert(!r.fault() && r.holds()); }
  { Run r; r.lampNo(0).there = false; r.go(30); assert(!r.fault()); r.go(120); assert(r.fault() && !r.g.worked); }
  { Run r; r.set(300); r.go(310); r.lampNo(0).busy = true; r.set(600); r.go(480, [&] { assert(r.holds()); }); r.lampNo(0).busy = false; r.go(80); assert(r.lampNo(0).told[18] == 600); }  // the Mobius app takes the lamp for 8 minutes
  { Run r; r.set(300); r.go(60); const uint32_t ok = r.g.okAt, renew = renewMs(15);  // a radio that hangs says nothing, not even that it failed
    assert(r.g.state == WORKING && !faulty(true, WORKING, renew + 60000, true, renew) && faulty(true, WORKING, renew + 121000, true, renew) && !faulty(false, WORKING, 9 * renew, true, renew));
    assert(!hopeless(true, 15 * 60000, true, renew) && hopeless(true, 26 * 60000, true, renew) && !hopeless(true, 26 * 60000, false, renew) && !hopeless(false, 26 * 60000, true, renew));  // restarts once, not for ever
    r.go(86400, [&] { assert(!hopeless(true, r.w.now() - r.g.okAt, true, renew) && !r.fault()); }); assert(r.g.okAt != ok); }
  { Run r; r.go(60); assert(strstr(r.g.found, "model 195") && strstr(r.g.found, "1 16 17 18 19 20 21 22 23 31 32 100 101")); }  // what an unknown model has, for whoever reads the log
  { Run r; r.lampNo(0).channels.assign(77, 40); r.lampNo(0).channels[0] = 1; r.go(60); assert(r.holds()); assert(strlen(r.g.found) < sizeof r.g.found); }
  { Run r; r.lampNo(0).obeys = false; r.go(300); assert(r.fault() && strstr(r.g.error, "own schedule")); }
  { Run r; r.set(300); r.go(60); r.lampNo(0).id = 9; r.go(600); assert(r.holds() && r.lampNo(0).told[18] == 300 && r.g.state == WORKING); }  // replaced by another of the same tank

  { Run r({{1, 0x405F, -80}, {2, 0x1234, -40}}); r.set(300); r.go(7200); assert(r.g.state == CHOOSE_TANK && strstr(r.g.error, "405F") && strstr(r.g.error, "1234") && !r.lampNo(0).opened && !r.lampNo(1).opened && r.fault()); }
  { Run r({{1, 0x405F, -80}, {2, 0x1234, -40}}); r.g.tank = 0x405F; r.set(300); r.go(3600); assert(r.holds() && !r.lampNo(1).opened); }
  { Run r({{1, 0x405F, -80}, {2, 0x1234, -40}}); r.lampNo(1).there = false; r.set(300); r.go(60); assert(r.holds());      // the first one stays the only one,
    r.lampNo(1).there = true; r.lampNo(0).there = false; r.go(7200); assert(!r.lampNo(1).opened && r.fault()); }           // even when it goes and a neighbour comes
  { Run r({{1, 0x405F, -50}, {2, 0x1234, -80}}); r.lampNo(0).busy = true; r.set(300); r.go(15); r.lampNo(0).busy = false; r.go(600); assert(r.g.state == CHOOSE_TANK && !r.lampNo(1).opened); }  // first start with the Mobius app still open: the neighbour's is not taken
  { std::vector<Device> pumps; for (int i = 0; i < 12; i++) pumps.push_back({uint64_t(i + 10), 0x405F, -30 - i, 4}); pumps.push_back({1, 0x405F, -90}); Run r(pumps); r.set(300); r.go(90); assert(r.holds(12)); for (int i = 0; i < 12; i++) assert(!r.lampNo(i).orders && r.lampNo(i).opened == 1); }  // many pumps, all nearer: passed over in one go
  { Run r({{1, 0x405F, -30}, {2, 0x405F, -60}}); r.lampNo(0).channels = {}; r.set(300); r.go(120); assert(r.holds(1)); }  // a lamp that answers badly does not hide the next
  { std::vector<Device> many; for (int i = 0; i < 40; i++) many.push_back({uint64_t(i + 1), uint16_t(0x1000 + i), -50}); Run r(many); r.go(600); assert(r.g.state == CHOOSE_TANK && strlen(r.g.error) < 64); for (Device &d : r.w.all) assert(!d.opened); }

  { Run r({{1, 0x405F, -30, 4}, {2, 0x405F, -35, 5}, {3, 0x405F, -70}}); r.set(300); r.go(3600); assert(r.holds(2) && !r.lampNo(0).orders && !r.lampNo(1).orders && r.lampNo(0).opened == 1); }  // pumps are nearer: asked once, never commanded
  { Run r({{1, 0x405F, -30, 4}}); r.go(3600); assert(r.fault() && !r.lampNo(0).orders); }

  { Run r; r.go(60); assert(r.holds() && !r.g.missing); }
  { Run r; r.lampNo(0).channels = {1, 18, 17, 16}; r.set(300); r.go(60); assert(r.holds() && r.g.missing == 0xB3); }  // a poorer model: it gets what it has, and the rest is said
  { Run r; r.lampNo(0).channels = {}; r.go(300); assert(r.fault() && !r.lampNo(0).orders); }

  // noise in place of messages: nothing is read outside, nothing is believed
  std::mt19937 dice(3); Frame f; Advert a;
  for (int i = 0; i < 300000; i++) {
    Bytes b(dice() % 60); for (uint8_t &x : b) x = dice(); if (b.size() > 8 && i % 2) { b[0] = 2; b[7] = b.size() - 11; b[8] = 0; }
    if (decode(b, f)) assert(f.payload.size() + 11 <= b.size());
    for (uint16_t want : {uint16_t(CHANNELS), uint16_t(b.size() > 2 ? u16(&b[1]) : 0)}) assert(find(b, want).size() <= b.size());
    groupOf(b); readAdvert(std::string(b.begin(), b.end()), a);
  }
  for (int g = 2; g < 64; g++) { Bytes bits(8, 0); bits[(g - 1) / 8] |= 1 << (g - 1) % 8; assert(groupOf(bits) == g); }
  std::puts("test_gateway OK");
}
