'use strict';
// La vasca illuminata dai tre canali: stessa miscela di luce della lampada, coi riflessi che 45 LED puntiformi fanno nell'acqua.
// lightView(canvas) -> show({ Amber, Blue, White } in % di potenza). Senza WebGL resta lo sfondo della pagina.
(function () {
  const VERT = 'attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}';
  const vec = (c) => `vec3(${c.map((v) => (v * 1.9).toFixed(4))})`;
  const FRAG = `precision highp float;
uniform vec2 R; uniform float T; uniform vec3 L; uniform vec4 E;   // E: onde, pioggia, foschia, lampo
float h(vec2 p){p=fract(p*vec2(123.34,345.45));p+=dot(p,p+34.345);return fract(p.x*p.y);}
float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y);}
float caust(vec2 p){float t=T*.35;vec2 i=p;float c=1.;for(int k=0;k<4;k++){float q=t*(1.-3.5/float(k+1));i=p+vec2(cos(q-i.x)+sin(q+i.y),sin(q-i.y)+cos(q+i.x));c+=1./length(vec2(p.x/(sin(i.x+q)/.006),p.y/(cos(i.y+q)/.006)));}c=1.17-pow(c/4.,1.4);return pow(abs(c),8.);}
void main(){
  vec2 u=gl_FragCoord.xy/R; float asp=R.x/R.y; vec2 p=vec2((u.x-.5)*min(asp,2.2)*1.25,u.y);
  vec3 lamp=L.x*${vec(LED_RGB.A)}+L.y*${vec(LED_RGB.B)}+L.z*${vec(LED_RGB.W)};
  lamp-=min(0.,min(lamp.r,min(lamp.g,lamp.b)));
  float d=1.-u.y;                                   // profondita' 0 = superficie
  vec3 ab=exp(-d*(vec3(.18,.05,.02)+.3));           // mezzo metro d'acqua toglie poco rosso (0,3/m): l'ambra arriva al fondo
  p.x+=(.05*sin(T*.31)+.03*sin(T*.53+d*2.5))*(.4+d)+E.x*.05*d*sin(T*1.1+d*5.);   // il bagliore ondeggia con l'acqua
  float cone=exp(-pow(p.x/(.62+.55*d+.5*E.z),2.))*(1.+.06*sin(T*.43)+.04*sin(T*.71+1.));
  float ray=0.;for(int i=0;i<3;i++){float k=float(i);ray+=n(vec2((p.x/(.35+.75*d))*(5.+4.*k)+T*(.10+.05*k)+k*9.,T*.14+k*3.));}
  ray=mix(pow(ray/3.,2.2)*2.2*(1.+.8*E.x),.42,clamp(E.z+.4*E.y,0.,1.));       // foschia e pioggia impastano i raggi
  vec3 c=lamp*ab*(.10+.34*cone*(.55+.75*ray)*exp(-d*1.15));
  c+=lamp*.75*exp(-d*13.)*(.7+.6*n(vec2(p.x*9.+T*.3,T*.5)));   // pelo dell'acqua
  c+=lamp*.10*E.z*(.6+.8*n(vec2(p.x*2.+T*.12,u.y*3.-T*.05)));
  if(E.y>.01)for(int i=0;i<3;i++){                  // gocce: un cerchio che si allarga sul pelo e una scia che scende
    float k=float(i),x=p.x*(9.+4.*k)+k*.37,id=floor(x),t=T*(1.1+.25*k)+h(vec2(id,k))*7.,f=fract(t),on=step(.45,h(vec2(id,floor(t)+k*17.)));
    float q=abs(fract(x)-.5);
    c+=lamp*E.y*on*(1.-f)*(1.3*exp(-pow((q-f*.45)*14.,2.)-d*16.)+.35*exp(-pow(q*9.,2.)-pow((d-f*.35)*9.,2.)));
  }
  c+=vec3(.75,.85,1.)*E.w*(.9*exp(-d*3.5)*(.5+.5*cone)+.06);
  float sand=.2+.012*sin(p.x*2.+1.);
  if(u.y<sand){
    float z=(sand-u.y)/sand; vec2 q=vec2(p.x/(.45+z*.75)*3.2,3./(.35+z))*1.5;
    float g=.88+.24*h(floor(gl_FragCoord.xy/1.5));
    vec3 s=lamp*ab*vec3(.95,.88,.80)*(.16+.42*cone)*g*(.5+1.2*min(caust(q),1.6)*(1.+.7*E.x)*(1.-.7*E.z));
    c=mix(c,s,smoothstep(0.,.18,z));                 // in fondo la sabbia si perde nell'acqua
  }
  c*=1.-.28*pow(abs(u.x-.5)*2.,3.);
  c=c*2.1; c=c/(1.+.55*c);                          // l'occhio si abitua: le luci forti non bruciano
  gl_FragColor=vec4(pow(clamp(c,0.,1.),vec3(1./2.2))+(h(gl_FragCoord.xy)-.5)/255.,1.);
}`;

  // Come si muove l'acqua: onde, pioggia, foschia. La luce invece la decide solo l'effetto del firmware.
  const CALM = [0, 0, 0], SCENE = { clouds: [0.1, 0, 0.25], rain: [0.35, 1, 0.2], lightning: [0.2, 0, 0.2], storm: [0.6, 0.9, 0.25], ripple: [1, 0, 0], fog: [0, 0, 1] };

  // L'occhio si abitua al buio: la luce lunare (0,3%) si disegna fioca, non nera. Al 100% non cambia niente.
  const lift = (peak) => peak > 0 ? (0.2 + 0.8 * peak) / peak : 0;

  function lightView(canvas) {
    const gl = canvas.getContext('webgl', { antialias: false, alpha: false });
    if (!gl) { canvas.hidden = true; return () => {}; }
    const prog = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, FRAG]]) {
      const s = gl.createShader(type);
      gl.shaderSource(s, src); gl.compileShader(s); gl.attachShader(prog, s);
    }
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) { console.warn(gl.getProgramInfoLog(prog)); canvas.hidden = true; return () => {}; }
    gl.useProgram(prog);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.bindAttribLocation(prog, 0, 'p'); gl.vertexAttribPointer(gl.getAttribLocation(prog, 'p'), 2, gl.FLOAT, false, 0, 0);
    const uR = gl.getUniformLocation(prog, 'R'), uT = gl.getUniformLocation(prog, 'T'), uL = gl.getUniformLocation(prog, 'L'), uE = gl.getUniformLocation(prog, 'E');
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    let want = [0, 0, 0], fresh = true, now = null, source = null, seen = true, prev = 0, live = true, scale = Math.min(1.5, window.devicePixelRatio || 1), slow = 0, phase = Math.random() * 60, scene = CALM;

    const io = new IntersectionObserver((e) => { seen = e[e.length - 1].isIntersecting; });
    io.observe(canvas);
    function frame(t) {
      if (!canvas.isConnected) {   // pagina cambiata: libera la scheda video
        if (live && prev) { live = false; io.disconnect(); const x = gl.getExtension('WEBGL_lose_context'); if (x) x.loseContext(); return; }
      }
      requestAnimationFrame(frame);
      if (!seen || document.hidden || t - prev < (still && !fresh ? 900 : 30)) return;   // con "riduci animazioni" l'acqua sta ferma: basta seguire la luce
      const dt = still ? 350 : Math.min(200, t - prev);
      fresh = false;
      prev = t;
      const fx = source && source(t), k = Math.min(1, dt / 350), aim = fx ? fx.scene : CALM;
      scene = scene.map((v, i) => v + (aim[i] - v) * k);
      if (!still) phase += dt / 1000 * (1 + scene[0]);
      if (fx) now = fx.light;
      else now = now ? now.map((v, i) => v + (want[i] - v) * k) : want;
      // telefono lento: meno punti invece di andare a scatti
      slow = !still && dt > 70 ? slow + 1 : Math.max(0, slow - 1);
      if (slow > 8 && scale > 0.4) { scale *= 0.7; slow = 0; }
      const w = Math.round(canvas.clientWidth * scale), h = Math.round(canvas.clientHeight * scale);
      if (!w || !h) return;
      if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; gl.viewport(0, 0, w, h); }
      gl.uniform2f(uR, w, h); gl.uniform1f(uT, phase); gl.uniform4f(uE, scene[0], scene[1], scene[2], fx && !still ? fx.flash : 0); gl.uniform3f(uL, now[0], now[1], now[2]);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    requestAnimationFrame(frame);
    const show = (c) => { const v = c ? [c.Amber, c.Blue, c.White].map((x) => Math.max(0, Math.min(100, x || 0)) / 100) : [0, 0, 0], f = lift(Math.max(...v)); want = v.map((x) => x * f); fresh = true; };
    show.play = (fn) => { source = fn; };   // fn(t) -> { light: [ambra, blu, bianco] 0..1, flash, scene }; null = luce di show()
    return show;
  }

  // Effetto calcolato col codice del firmware. Il temporale intero sta in 90 s; gli altri partono poco prima che succeda qualcosa.
  const ID = { clouds: 0, rain: 1, lightning: 2, storm: 3, ripple: 4, fog: 5 }, STORM_MS = 90000;
  let mod = null;
  const engine = () => mod || (mod = WebAssembly.instantiate(Uint8Array.from(atob(window.XA_FX), (c) => c.charCodeAt(0)), {}).then((r) => r.instance.exports));
  // get() -> { name, base: {Amber, Blue, White}, intensity, speed, short } (short = temporale accorciato); null = nessun effetto
  async function effectSource(get) {
    const x = await engine(), seed = 1 + Math.floor(Math.random() * 1e6);
    let name = null, start = 0, last = 0;
    const at = (o, ms) => {
      const p = x.fx(ID[o.name], o.base.Amber, o.base.Blue, o.base.White, seed, ms, o.intensity, o.speed, o.short && o.name === 'storm' ? STORM_MS : 0);
      return new Float32Array(x.memory.buffer, p, 4);
    };
    return (t) => {
      const o = get();
      if (!o) { name = null; return null; }
      if (o.name !== name) {
        name = o.name; let skip = 0;
        if (name === 'clouds' || name === 'lightning') {
          const calm = at(o, 6000)[2];
          for (let ms = 6000; ms < 600000; ms += 20) { const v = at(o, ms); if (v[3] > 0.3 || (name === 'clouds' && v[2] < calm * 0.97)) { skip = Math.max(0, ms - 2500); break; } }
        }
        start = t - skip; last = t;
      }
      const ms = (v) => o.short && name === 'storm' ? (v - start) % STORM_MS : v - start;
      let best = null;   // un lampo dura meno di un fotogramma: si tiene il picco
      for (let q = Math.max(last, t - 60); ; q = Math.min(t, q + 6)) { const v = at(o, Math.max(0, ms(q))); if (!best || v[3] > best[3] || (!v[3] && !best[3])) best = [...v]; if (q >= t) break; }
      last = t;
      const f = lift(Math.max(o.base.Amber, o.base.Blue, o.base.White) / 100);
      return { light: best.slice(0, 3).map((v) => v * f), flash: best[3], scene: SCENE[name] };
    };
  }
  // Effetto in corso sulla lampada, dallo stato di /api/home, nella forma di effectSource.
  function runningEffect(d) {
    const st = d && d.status, fx = st && st.effect;
    if (!fx || fx.stopping || d.lampOff || !(fx.name in ID) || (st.thermal && (st.thermal.trip || st.thermal.lock))) return null;
    const k = (st.master ?? 100) / 100, b = d.base;
    return { name: fx.name, base: { Amber: b.Amber * k, Blue: b.Blue * k, White: b.White * k }, intensity: fx.intensity, speed: fx.speed };
  }
  window.runningEffect = runningEffect;
  window.eyeLift = lift;
  window.lightView = lightView;
  window.effectSource = effectSource;
})();
