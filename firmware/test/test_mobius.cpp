// The Bluetooth messages for a Radion, against a pretend one. The hexadecimal frames were made by the reference code
// of home-assistant-ecotech-mobius, not by ours.
#include "mobius.h"
#include <cassert>
#include <cstdio>
#include <map>
using namespace mobius;

static Bytes hex(const char *s) { Bytes b; for (; *s; s += 2) { unsigned v; sscanf(s, "%2x", &v); b.push_back(v); } return b; }
static const char *ANSWER_901 = "02df17030000001300008503000d010110111213141516171f206465e396";

struct Lamp : Port {
  std::map<uint16_t, Bytes> attrs{{KIND, {1}}, {STATE, {3}}, {GROUPS, {3, 0, 0, 0, 0, 0, 0, 0x20}}, {CHANNELS, {1, 16, 17, 18, 19, 20, 21, 22, 23, 31, 32, 100, 101}}};
  Bytes in, sent; std::vector<Bytes> out; std::vector<Frame> asked;
  int silent = 0, writes = 0, status = 0; bool gone = false, stray = false, ignores = false;
  size_t piece() override { return 20; }
  bool write(const uint8_t *d, size_t n, bool last) override {
    assert(n && n <= 20); if (gone) return false;
    writes++; in.insert(in.end(), d, d + n);
    if (!last) return true;
    sent = in; Frame f; Bytes as = in; as[1] = ANSWER; const uint16_t crc = crc16(&as[1], as.size() - 3); as[as.size() - 2] = crc & 255; as[as.size() - 1] = crc >> 8;
    assert(decode(as, f)); in.clear(); asked.push_back(f);
    if (silent) { silent--; return true; }
    Bytes p{(uint8_t)status};
    if (f.op == GET) { const uint16_t a = u16(&f.payload[0]); if (!attrs.count(a)) p[0] = 7; else { const Bytes &v = attrs[a]; const bool list = a == CHANNELS; put16(p, a); p.push_back(0); p.push_back(list ? v.size() : 1); p.push_back(list ? 1 : v.size()); p.insert(p.end(), v.begin(), v.end()); } }
    else if (!ignores) attrs[STATE] = {STATE_OVERRIDE};
    if (stray) { out.push_back({1, 2, 3}); out.push_back(answer(f.op, f.id + 1, {0})); }
    out.push_back(answer(f.op, f.id, p)); return true;
  }
  static Bytes answer(uint8_t op, uint16_t id, const Bytes &p) { Bytes b = encode(op, id, p); b[1] = ANSWER; b.resize(b.size() - 2); put16(b, crc16(&b[1], b.size() - 1)); return b; }
  bool read(Bytes &m, uint32_t) override { if (out.empty()) return false; m = out.front(); out.erase(out.begin()); return true; }
};
static int level(uint8_t c) { return c == 18 ? 400 : c == 17 ? 200 : c == 16 || c == 22 ? 55 : 0; }

int main() {
  // byte for byte as the reference
  assert(encode(GET, 3, {0x85, 0x03, 0, 0xFF}) == hex("02de17030000000400850300ffed39"));
  Frame f; assert(decode(hex(ANSWER_901), f) && f.group == ANSWER && f.op == GET && f.id == 3 && find(f.payload, CHANNELS) == (Bytes{1, 16, 17, 18, 19, 20, 21, 22, 23, 31, 32, 100, 101}));
  { Lamp l; Light x(l); bool other; assert(x.meet(other) && x.group == 62 && x.channels.size() == 13); x.next = 7; assert(x.show(level, 900));
    assert(l.sent == hex("02de180700f8004400970100013f01000000010084030000000000000000000000000000000001e80310370011c8001290011300001400001500001637001700001f00002000006400006500009fc1"));
    assert(x.obeys()); }

  // and as captured from a real lamp of the same family, an Aqua Illumination Hydra 64HD: docs/ble-protocol-reference.md of github.com/roygabriel/hydrabridge-esp32 (MIT)
  assert(decode(hex("02df17460000000f0000850300090101101119171513121e5441"), f) && find(f.payload, CHANNELS) == (Bytes{1, 16, 17, 25, 23, 21, 19, 18, 30}));
  assert(decode(hex("02df1850000000030000ffff59e6"), f) && f.op == SET && f.id == 0x50 && !f.payload[0]);
  { Lamp l; Light x(l); x.channels = {1, 16, 17, 25, 23, 21, 19, 18, 30}; x.next = 0x50; assert(x.show([](uint8_t) { return 1000; }, 60));
    assert(l.sent == hex("02de1850000000380097010001330100000001003c000000000000000000000000000000000001e80310e80311e80319e80317e80315e80313e80312e8031ee803ac80")); }

  // damaged messages are not read, wherever the damage is
  const Bytes good = hex(ANSWER_901);
  for (size_t i = 0; i < good.size(); i++) { Bytes b = good; b[i] ^= 0x40; assert(!decode(b, f)); b = good; b.resize(i); assert(!decode(b, f)); }
  for (size_t n = 0; n < 20; n++) find(Bytes(n, 0xFF), 901);

  { Lamp l; l.stray = true; Light x(l); bool other; assert(x.meet(other)); }                      // answers meant for others are skipped
  { Lamp l; l.silent = 1; Light x(l); bool other; assert(x.meet(other) && l.asked[0].id == l.asked[1].id); }  // one retry
  { Lamp l; l.silent = 9; Light x(l); bool other; assert(!x.meet(other) && !other && l.asked.size() == 2); }
  { Lamp l; l.gone = true; Light x(l); bool other; assert(!x.meet(other) && !strcmp(x.error, "connection lost")); }
  { Lamp l; l.attrs[KIND] = {4}; Light x(l); bool other; assert(!x.meet(other) && other); }       // a pump gets no command
  { Lamp l; l.attrs[GROUPS] = {1, 0, 0, 0, 0, 0, 0, 0}; Light x(l); bool other; assert(!x.meet(other) && !other); }
  { Lamp l; l.attrs[GROUPS] = {3, 0, 0, 0, 0, 0, 0, 0}; Light x(l); bool other; assert(x.meet(other) && x.group == 2); }
  { Lamp l; l.ignores = true; Light x(l); bool other; assert(x.meet(other) && x.show(level, 900) && !x.obeys()); }
  { Lamp l; Light x(l); bool other; assert(x.meet(other)); l.status = 9; assert(!x.show(level, 900)); }
  { Lamp l; Light x(l); bool other; assert(x.meet(other) && x.show([](uint8_t) { return 5000; }, 900)); const Bytes &p = l.asked.back().payload; for (size_t i = 29; i + 2 < p.size(); i += 3) assert(u16(&p[i + 1]) == 1000); }

  // adverts
  Advert a; std::string s(25, 0); s[0] = 2; s[1] = 2; s[2] = (char)195; s[9] = 0x5f; s[10] = 0x40;
  assert(readAdvert(s, a) && a.model == 195 && a.tank == 0x405f);
  s.assign(19, 0); s[0] = 1; s[12] = 0x5f; s[13] = 0x40; assert(readAdvert(s, a) && a.tank == 0x405f);
  for (size_t n = 0; n < 40; n++) { std::string t(n, 7); assert(!readAdvert(t, a)); }

  // when to send
  const uint32_t renew = renewMs(15); assert(renew == 300000 && renewMs(180) == 3600000);
  assert(dueNow(0, 0, true, renew) && dueNow(0, renew, false, renew) && !dueNow(0, renew - 1, false, renew));
  assert(!dueNow(1000, 999, false, renew) && dueNow(1000, 1000, false, renew) && !dueNow(49, 9999, false, renew) && dueNow(5, 10000, false, renew) && !dueNow(4, 59999, false, renew) && dueNow(1, 60000, false, renew));
  puts("mobius ok");
}
