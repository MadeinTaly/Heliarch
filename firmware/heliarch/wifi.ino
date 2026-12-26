// The network, its setup page and the emergency page.

// ---------- page ----------
const char PAGE[] PROGMEM = R"HTML(<!doctype html><meta name=viewport content="width=device-width,initial-scale=1">
<title>%TITLE%</title><style>body{font-family:sans-serif;background:#111;color:#eee;max-width:32rem;margin:auto;padding:1rem}
.r{display:flex;align-items:center;gap:.6rem;margin:1rem 0}input[type=range]{flex:1}b{width:4.5rem}span{width:3rem;text-align:right}
button{padding:.6rem 1rem;margin:.2rem;font-size:1rem}a{color:#6cf}.m{color:#aaa;font-size:.9rem}</style>
<h2>%TITLE%</h2><p id=st class=m></p><button id=auto onclick="post('/api/auto',{})">Back to schedule</button><div id=s></div>
<section%FX%><h3>Effects</h3><div class=r><b>Intensity</b><input id=fi type=range min=0 max=100 value=50><b>Speed</b><input id=fs type=range min=0 max=100 value=50></div>
<div><button onclick="fxs('clouds')">Clouds</button><button onclick="fxs('rain')">Rain</button><button onclick="fxs('lightning')">Lightning</button><button onclick="fxs('storm')">Storm</button><button onclick="fxs('ripple')">Ripple</button><button onclick="fxs('fog')">Fog</button><button onclick="post('/api/effect/stop',{})">Stop</button></div>
<p class=m id=fxst></p></section><p id=th style="color:#f55;font-weight:bold"></p><h3>Fan</h3><p class=m id=fan></p>
<div class=r><b>Margin</b><input type=range min=0 max=60 id=fm oninput="this.nextElementSibling.textContent=this.value+'%'" onchange="busy=0;post('/api/fan',{mode:'margin',margin:+this.value})" onpointerdown="busy=1"><span></span></div><p class=m id=g></p><p><a href=/log>Log</a> · <a href=/api/schedule>Schedule</a> · <a href=/api/config>Config</a> · <a href=/wifi>Wi-Fi, IP and interface address</a></p>
<script>
const K=%KEYS%;let busy=0;
const post=(u,b)=>fetch(u,{method:'POST',body:JSON.stringify(b)}).then(r=>{if(r.status==401)location='/login';else load()});
function row(n,v,call){return `<div class=r><b>${n}</b><input type=range min=0 max=100 value=${Math.round(v)} oninput="this.nextElementSibling.textContent=this.value" onchange="busy=0;${call}" onpointerdown="busy=1"><span>${Math.round(v)}</span></div>`}
function col(k,v){post('/api/color',{[k]:+v,fade_ms:300})}
function mp(v){post('/api/config',{masterPower:+v})}
function fxs(n){post('/api/effect',{name:n,intensity:+fi.value,speed:+fs.value,duration_s:n=='storm'?1200:0})}
function load(){if(busy)return;fetch('/api/state').then(r=>r.json()).then(x=>{
st.textContent=`${x.time} ${x.time_ok?'':'(time unknown) '}· ${x.mode} · schedule ${x.schedule.steps} steps · fw ${x.fw}`;
auto.style.display=x.mode=='MANUAL'?'':'none';
if(!busy){fm.value=x.fan.margin;fm.nextElementSibling.textContent=x.fan.margin+'%'}
th.textContent=x.thermal.lock?'THERMAL LOCK: lights off until released':x.thermal.trip?'FAILSAFE: too hot, lights off':x.thermal.sensor_lost?'Temperature sensor silent: lights at 50%':'';
fan.textContent=`Temperature ${x.temp==null?'?':x.temp+' C'} · fan ${x.fan.pct<0?'hardware':x.fan.pct+'%'} · ${x.fan.rpm<0?'?':x.fan.rpm} rpm · needed for temperature ${x.fan.need_temp}%, for light ${x.fan.need_light}%`;
fxst.textContent=x.effect?`Effect: ${x.effect.name} (${x.effect.source}) int ${x.effect.intensity} speed ${x.effect.speed}${x.effect.remaining_s>=0?' · '+Math.round(x.effect.remaining_s/60)+' min':''}`:'No effect';
s.innerHTML=K.map(([k,n])=>row(n,x.out[k],`col('${k}',this.value)`)).join('')+row('Master',x.masterPower,'mp(this.value)')});
fetch('/api/gpio').then(r=>r.json()).then(m=>g.textContent=Object.entries(m.pins).map(([k,v])=>`GPIO${k} ${v}`).join(' · '))}
load();setInterval(()=>{if(!document.hidden)load()},2000);
fetch('/api/time',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({epoch:Math.floor(Date.now()/1000),soft:true})});</script>)HTML";

String keysJson() { String s = "["; for (int i = 0; i < cfg.n; i++) s += String(i ? "," : "") + "[\"" + cfg.light[i].key + "\",\"" + cfg.light[i].label + "\"]"; return s + "]"; }

// ---------- Wi-Fi / portal ----------
void startPortal() {
  WiFi.mode(WIFI_AP_STA);
  WiFi.softAP(cfg.ap, apPass.c_str());
  // A station that retries by itself changes channel and drops whoever is on the portal: the loop does the retries.
  WiFi.setAutoReconnect(false);
  dns.start(53, "*", WiFi.softAPIP());
  portal = true;
  logf("LAN down, portal %s on 192.168.4.1", cfg.ap);
}

String wcfg(const char *k, const char *def) { Preferences w; w.begin("wifi", true); String v = w.getString(k, def); w.end(); v.replace("'", ""); return v; }

void wifiPage() {
  // Asynchronous scan: a blocking one froze light and portal for ~2 s. Networks appear on reload.
  static uint32_t scanAt;
  int n = WiFi.scanComplete();
  String o;
  for (int i = 0; i < n; i++) { String s = WiFi.SSID(i); s.replace("<", ""); o += "<option>" + s + "</option>"; }
  if (n == WIFI_SCAN_FAILED || (n >= 0 && millis() - scanAt > 60000)) { WiFi.scanDelete(); WiFi.scanNetworks(true); scanAt = millis(); }
  server.send(200, "text/html", "<!doctype html><meta name=viewport content='width=device-width,initial-scale=1'>"
    "<style>body{font-family:sans-serif;background:#111;color:#eee;max-width:24rem;margin:auto;padding:1rem}"
    "input,button{width:100%;padding:.7rem;margin:.4rem 0;font-size:1rem;box-sizing:border-box}</style>"
    "<h2>Wi-Fi</h2><form method=post action=/wifi><input name=s list=n placeholder='Network (SSID)' value='" + wcfg("ssid", WIFI_SSID) + "' required>"
    "<datalist id=n>" + o + "</datalist><input name=p type=password placeholder='Password (empty = keep it)'>"
    "<h3>Fixed IP (empty = DHCP)</h3><input name=ip placeholder='IP, e.g. 192.168.1.50' value='" + wcfg("ip", "") + "'>"
    "<input name=gw placeholder='Gateway, e.g. 192.168.1.1' value='" + wcfg("gw", "") + "'><input name=mask placeholder='Mask (255.255.255.0)' value='" + wcfg("mask", "") + "'>"
    "<input name=dns placeholder='DNS (empty = gateway)' value='" + wcfg("dns", "") + "'>" + (cfg.n ? "<h3>Interface address</h3><input name=ui placeholder='https://.../' value='" + String(live.ui_url) + "'>" : String()) +
    "<button>Save and restart</button></form>" + (cfg.n ? "<p><a style='color:#6cf' href=/mini>Emergency page (colours, effects, fan)</a></p>" : "") +
    "<script>fetch('/api/time',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({epoch:Math.floor(Date.now()/1000),soft:true})})</script>");
}
