// Gli effetti del firmware nel browser, per l'anteprima. Dopo ogni modifica a core.h: `npm run build:fx` (serve zig).
#include <wasi/api.h>
#include "core.h"
#include "lamp.h"   // come ogni canale risente del meteo, dal profilo della lampada
// La libc di zig la chiama all'avvio: definita qui, il modulo non importa niente dal browser.
extern "C" __wasi_errno_t __wasi_random_get(unsigned char *, __SIZE_TYPE__) { return 0; }
static float o[4];
// Luce dei tre canali (0..1, lampo compreso) dopo ms dall'avvio; o[3] = forza del lampo.
extern "C" __attribute__((export_name("fx"))) float *fx(int id, float A, float B, float W, unsigned seed, unsigned ms, int in, int sp, unsigned dur) {
  cfg.n = 3;
  for (int i = 0; i < 3; i++) { cfg.light[i].shade = SHADE[i]; cfg.light[i].ripple = RIPPLE[i]; }
  const float mix = ms < 4000 ? ms / 4000.0f : 1;
  FxOut r = applyFx(id, Color{A, B, W}, seed, ms, in, sp, dur, mix);
  const float *c = r.c.v;
  o[3] = r.flash ? r.flashPeak : 0;
  for (int i = 0; i < 3; i++) o[i] = flashDuty(c[i] / 100, o[3], i ? 1 : 0.2f);
  return o;
}
