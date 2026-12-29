// Reuses the original departure audio cues without loading the visual 3D scene.
// A cache miss downloads the existing departure page once; no audio is sent between devices.
function createDepartureAudioPlayer({ audioContext, onVoiceStart, onVoiceEnd }) {
  const master = audioContext.createGain();
  master.connect(audioContext.destination);
  const nodes = new Set(), timers = new Set();
  let generation = 0, prepared = false, voiceData = null, firstVoice = null, activeVoice = null;
  const track = node => { nodes.add(node); node.addEventListener?.('ended', () => nodes.delete(node), { once: true }); return node; };
  const schedule = (fn, ms) => { const id = setTimeout(() => { timers.delete(id); if (prepared) fn(); }, ms); timers.add(id); };
let AC=audioContext,DRY=null,WET=null,NZ=null;
function audio(){
 const comp2=AC.createDynamicsCompressor();comp2.threshold.value=-14;comp2.ratio.value=4;const mg=AC.createGain();mg.gain.value=1.8;const limiter=AC.createDynamicsCompressor();limiter.threshold.value=-4;limiter.ratio.value=20;limiter.knee.value=0;comp2.connect(mg);mg.connect(limiter);limiter.connect(master);
 const hp=AC.createBiquadFilter();hp.type="highpass";hp.frequency.value=90;hp.connect(comp2);DRY=hp;
 const cv2=AC.createConvolver(),L=AC.sampleRate*2.2,ir=AC.createBuffer(2,L,AC.sampleRate);for(let c=0;c<2;c++){const d=ir.getChannelData(c);for(let i=0;i<L;i++){const t=i/L;d[i]=(Math.random()*2-1)*Math.pow(1-t,3.2)*(i<AC.sampleRate*.01?0:1)}}cv2.buffer=ir;
 const wg=AC.createGain();wg.gain.value=.42;const whp=AC.createBiquadFilter();whp.type="highpass";whp.frequency.value=400;WET=whp;whp.connect(cv2);cv2.connect(wg);wg.connect(comp2);
 NZ=AC.createBuffer(1,AC.sampleRate*2,AC.sampleRate);const d=NZ.getChannelData(0);for(let i=0;i<d.length;i++)d[i]=Math.random()*2-1}
const now=()=>AC.currentTime,rnd=Math.random;
function out(node,pan=0,wet=.3){const p=AC.createStereoPanner?AC.createStereoPanner():null;let n=node;if(p){p.pan.value=pan;n.connect(p);n=p}n.connect(DRY);const w=AC.createGain();w.gain.value=wet;n.connect(w);w.connect(WET)}
function env(g,t,p,a,d){g.gain.setValueAtTime(0,t);g.gain.linearRampToValueAtTime(p,t+a);g.gain.exponentialRampToValueAtTime(1e-4,t+a+d)}
function fm(t,f,ratio,idx,dur,amp,pan,wet,glide){const c=track(AC.createOscillator()),m=track(AC.createOscillator()),mg=AC.createGain(),g=AC.createGain();c.frequency.setValueAtTime(f,t);if(glide)c.frequency.exponentialRampToValueAtTime(f*glide,t+dur);m.frequency.setValueAtTime(f*ratio,t);if(glide)m.frequency.exponentialRampToValueAtTime(f*ratio*glide,t+dur);
 mg.gain.setValueAtTime(f*idx,t);mg.gain.exponentialRampToValueAtTime(f*idx*.05+1,t+dur);m.connect(mg);mg.connect(c.frequency);c.connect(g);env(g,t,amp,.004,dur);out(g,pan,wet);c.start(t);m.start(t);c.stop(t+dur+.05);m.stop(t+dur+.05)}
function noise(t,dur,f0,f1,q,amp,pan,wet,att){const s=track(AC.createBufferSource()),bp=AC.createBiquadFilter(),g=AC.createGain();s.buffer=NZ;bp.type="bandpass";bp.Q.value=q;bp.frequency.setValueAtTime(f0,t);bp.frequency.exponentialRampToValueAtTime(f1,t+dur);s.connect(bp);bp.connect(g);env(g,t,amp,att||.005,dur);out(g,pan,wet);s.start(t,rnd()*1.5);s.stop(t+dur+.05)}
const SFX={
 /* 映画の制御画面のような UI 音 (オリジナル)。かわいい電子音は使わず、鋭いクリック・ガラスのきらめき・空気の流れ・澄んだ低音のうねり */
 blip(pan=0,hi=1){if(!AC)return;const t=now(),o=track(AC.createOscillator()),g=AC.createGain();o.type="sine";o.frequency.setValueAtTime(3800*hi,t);o.frequency.exponentialRampToValueAtTime(1100*hi,t+.035);o.connect(g);env(g,t,.06,.002,.05);out(g,pan,.25);o.start(t);o.stop(t+.08);noise(t,.012,9000,8000,2,.05,pan,.1,.001)},
 tick(){if(!AC)return;noise(now(),.018,8000+rnd()*3000,7000,8,.045,rnd()*1.6-.8,.2,.001)},
 shimmer(dur=1.2,amp=.02){if(!AC)return;const t=now(),k=Math.round(dur*28);for(let i=0;i<k;i++){const tt=t+rnd()*dur,o=track(AC.createOscillator()),g=AC.createGain();o.type="sine";o.frequency.value=5000+rnd()*6000;o.connect(g);env(g,tt,amp*(.4+rnd()*.6),.002,.04+rnd()*.05);out(g,rnd()*1.8-.9,.6);o.start(tt);o.stop(tt+.1)}},
 swell(dt=0,dur=2.2){if(!AC)return;const t=now()+dt;[55,82.4,110].forEach((f,i)=>{const o=track(AC.createOscillator()),g=AC.createGain();o.type="sine";o.frequency.setValueAtTime(f,t);o.frequency.exponentialRampToValueAtTime(f*1.5,t+dur);o.connect(g);g.gain.setValueAtTime(0,t);g.gain.linearRampToValueAtTime(.09/(i+1),t+dur*.85);g.gain.exponentialRampToValueAtTime(1e-4,t+dur+.25);out(g,0,.2);o.start(t);o.stop(t+dur+.3)});noise(t,dur,200,6000,.7,.05,0,.5,dur*.8)},
 boot(){if(!AC)return;this.swell(0,2);this.shimmer(2,.016);schedule(()=>{this.impact();this.blip(0,1.2)},1950)},
 impact(){if(!AC)return;const t=now(),o=track(AC.createOscillator()),g=AC.createGain();o.type="sine";o.frequency.setValueAtTime(95,t);o.frequency.exponentialRampToValueAtTime(42,t+.35);o.connect(g);env(g,t,.3,.002,.45);out(g,0,.25);o.start(t);o.stop(t+.5);noise(t,.5,3000,400,.8,.06,0,.6,.003);noise(t,.02,9000,6000,2,.08,0,.2,.001)},
 data(){if(!AC)return;const t=now(),k=6+rnd()*6|0;for(let i=0;i<k;i++){const tt=t+i*.028+rnd()*.008,o=track(AC.createOscillator()),g=AC.createGain();o.type="sine";const f=[2349,2637,3136,3520,3951][rnd()*5|0];o.frequency.setValueAtTime(f,tt);o.frequency.exponentialRampToValueAtTime(f*.7,tt+.02);o.connect(g);env(g,tt,.028,.001,.022);out(g,(i%2?.6:-.6),.3);o.start(tt);o.stop(tt+.04)}},
 servo(dir=1,dt=0){if(!AC)return;const t=now()+dt,du=.8;[0,9].forEach(dtn=>{const o=track(AC.createOscillator()),g=AC.createGain(),lp=AC.createBiquadFilter();o.type="sawtooth";o.detune.value=dtn;o.frequency.setValueAtTime(dir>0?260:420,t);o.frequency.exponentialRampToValueAtTime(dir>0?420:260,t+du);lp.type="lowpass";lp.Q.value=9;lp.frequency.setValueAtTime(dir>0?900:2400,t);lp.frequency.exponentialRampToValueAtTime(dir>0?2400:900,t+du);
  o.connect(lp);lp.connect(g);g.gain.setValueAtTime(0,t);g.gain.linearRampToValueAtTime(.028,t+.12);g.gain.setValueAtTime(.028,t+du-.15);g.gain.exponentialRampToValueAtTime(1e-4,t+du);out(g,dir>0?-.35:.35,.35);o.start(t);o.stop(t+du+.05)});noise(t,du,600,2500,3,.03,0,.35,.15)},
 whoosh(dir=1){if(!AC)return;const t=now();const s=track(AC.createBufferSource()),bp=AC.createBiquadFilter(),g=AC.createGain(),p=AC.createStereoPanner?AC.createStereoPanner():null;s.buffer=NZ;bp.type="bandpass";bp.Q.value=1.1;bp.frequency.setValueAtTime(dir>0?300:5000,t);bp.frequency.exponentialRampToValueAtTime(dir>0?5500:300,t+1.2);
  s.connect(bp);bp.connect(g);let n=g;if(p){p.pan.setValueAtTime(-.9*dir,t);p.pan.linearRampToValueAtTime(.9*dir,t+1.2);g.connect(p);n=p}n.connect(DRY);const w=AC.createGain();w.gain.value=.55;n.connect(w);w.connect(WET);
  g.gain.setValueAtTime(0,t);g.gain.linearRampToValueAtTime(.12,t+.6);g.gain.exponentialRampToValueAtTime(1e-4,t+1.25);s.start(t,rnd());s.stop(t+1.3)},
 lock(pan=0){if(!AC)return;const t=now();noise(t,.02,10000,7000,2,.09,pan,.15,.001);[[2200,700,.05],[1400,560,.04]].forEach(([a,b,amp],i)=>{const o=track(AC.createOscillator()),g=AC.createGain();o.type="sine";o.frequency.setValueAtTime(a,t+i*.03);o.frequency.exponentialRampToValueAtTime(b,t+i*.03+.06);o.connect(g);env(g,t+i*.03,amp,.001,.09);out(g,pan,.35);o.start(t+i*.03);o.stop(t+i*.03+.12)})},
 alert(){if(!AC)return;const t=now();for(let i=0;i<3;i++){const tt=t+i*.18,o=track(AC.createOscillator()),lp=AC.createBiquadFilter(),g=AC.createGain();o.type="sawtooth";o.frequency.value=i%2?740:988;lp.type="lowpass";lp.frequency.value=2600;o.connect(lp);lp.connect(g);env(g,tt,.04,.004,.12);out(g,0,.3);o.start(tt);o.stop(tt+.15)}},
 ready(){if(!AC)return;const t=now();[220,277.2,329.6,440,554.4].forEach((f,i)=>[0,7,-7].forEach(dt=>{const o=track(AC.createOscillator()),lp=AC.createBiquadFilter(),g=AC.createGain();o.type="sawtooth";o.frequency.value=f;o.detune.value=dt;lp.type="lowpass";lp.frequency.setValueAtTime(400,t);lp.frequency.exponentialRampToValueAtTime(3200,t+1.2);o.connect(lp);lp.connect(g);
  g.gain.setValueAtTime(0,t);g.gain.linearRampToValueAtTime(.011,t+.5);g.gain.exponentialRampToValueAtTime(1e-4,t+3.2);out(g,(i-2)*.3,.6);o.start(t);o.stop(t+3.3)}));this.shimmer(1.4,.018);this.impact()},
 scanLoop(dur){if(!AC)return;const t=now();const s=track(AC.createBufferSource()),bp=AC.createBiquadFilter(),g=AC.createGain();s.buffer=NZ;s.loop=true;bp.type="bandpass";bp.Q.value=14;bp.frequency.setValueAtTime(700,t);bp.frequency.exponentialRampToValueAtTime(7000,t+dur);s.connect(bp);bp.connect(g);g.gain.setValueAtTime(0,t);g.gain.linearRampToValueAtTime(.12,t+.3);g.gain.setValueAtTime(.12,t+dur-.2);g.gain.exponentialRampToValueAtTime(1e-4,t+dur);out(g,0,.5);s.start(t);s.stop(t+dur+.05);this.swell(0,dur)}};

  const departureKeys = ['d1','d2','k1','k2','rk','hn','f1','f2','cl','clh','j1','hf1','hf2'];
  const satelliteKeys = ['v1','v2','v3','s30a','s30b','s40a','s40b','s50a','s50b','s60a','s60b','v4','v4a','L0b','L0c','L0d','L0h','v4b','L1b','L1c','L1d','L1h','v4c','L2b','L2c','L2d','L2h','r1a','r1b','r2a','r2b','v6','v6b','v6c','v6k','v7'];
  let embeddedKeys = departureKeys, scene = 'depart';
  const pickup = { mb: '/cabin/audio/dh/boot.mp3', fp: '/cabin/audio/dh/go3.mp3', hfp: '/cabin/audio/dh/go1.mp3' };
  // UNIT ごとのセリフ (depart.html の UX)。送迎を始めたスマホの UNIT の分だけ、鳴らすときに読み込む
  const unitVoice = { u1m: 'u1_m', u1g: 'u1_g', u2s: 'u2_s', u2m: 'u2_m', u2g: 'u2_g', u3s: 'u3_s', u3m: 'u3_m', u3g: 'u3_g', u4s: 'u4_s', u4m: 'u4_m', u4g: 'u4_g' };
  const pickupBytes = new Map();
  const pagePaths = { depart: '/cabin/air/depart.html', satlink2: '/cabin/air/satlink2.html' };
  async function cached(path) {
    const names = await caches.keys();
    // Cabin's cache can be read even though the driver page is under a different SW scope.
    for (const name of names.filter(n => n.startsWith('cabin-static-') || n.startsWith('drv-static-') || n === 'departure-audio-source-v1')) {
      const hit = await (await caches.open(name)).match(new URL(path, location.origin).href);
      if (hit && hit.ok) return hit;
    }
    return null;
  }
  async function load(path) {
    const hit = await cached(path).catch(() => null);
    if (hit) return hit;
    const res = await fetch(path, { cache: 'no-cache' });
    if (!res.ok || res.status !== 200) throw new Error('audio source unavailable');
    const len = Number(res.headers.get('content-length'));
    if (len > 4000000) throw new Error('audio source too large');
    try { await (await caches.open('departure-audio-source-v1')).put(new URL(path, location.origin).href, res.clone()); } catch (_) {}
    return res;
  }
  function decode64(value) {
    if (typeof value !== 'string' || value.length > 200000 || !/^[A-Za-z0-9+/]*={0,2}$/.test(value)) throw new Error('invalid voice');
    return Uint8Array.from(atob(value), c => c.charCodeAt(0)).buffer;
  }
  async function prepare(nextScene = 'depart') {
    if (!Object.hasOwn(pagePaths, nextScene)) return false;
    if (audioContext.state !== 'running') return false;
    if (prepared) return scene === nextScene;
    const current = ++generation;
    try {
      const page = await load(pagePaths[nextScene]);
      const text = await page.text();
      if (text.length > 4000000) return false;
      const start = text.indexOf('const VO=');
      const end = text.indexOf(nextScene === 'depart' ? ',VB={},VS=[]' : ';const VB={}', start);
      if (start < 0 || end < 0 || end - start > 1000000) return false;
      const data = JSON.parse(text.slice(start + 9, end));
      const keys = nextScene === 'depart' ? departureKeys : satelliteKeys;
      if (!keys.every(key => typeof data[key]?.b === 'string' && data[key].b.length <= 200000)) return false;
      const first = await audioContext.decodeAudioData(decode64(data[keys[0]].b));
      for (const [key, path] of Object.entries(nextScene === 'depart' ? pickup : {})) {
        const response = await load(path);
        const bytes = await response.arrayBuffer();
        if (!bytes.byteLength || bytes.byteLength > 1000000) return false;
        pickupBytes.set(key, bytes);
      }
      if (current !== generation || audioContext.state !== 'running') return false;
      scene = nextScene; embeddedKeys = keys; voiceData = data; firstVoice = first; audio(); prepared = true; return true;
    } catch (_) { return false; }
  }
  let voiceState = { queue: Promise.resolve(), pending: 0 };
  async function playVoice(name, current) {
    const unit = scene === 'depart' && Object.hasOwn(unitVoice, name);
    if (current !== generation || !prepared || audioContext.state !== 'running' || (!embeddedKeys.includes(name) && !(scene === 'depart' && Object.hasOwn(pickup, name)) && !unit)) return false;
    try {
      let buffer = name === embeddedKeys[0] ? firstVoice : null;
      if (!buffer) {
        let bytes;
        if (unit) { bytes = await (await load(`/cabin/audio/unit/${unitVoice[name]}.mp3`)).arrayBuffer(); if (!bytes.byteLength || bytes.byteLength > 1000000) return false; }
        else bytes = Object.hasOwn(pickup, name) ? pickupBytes.get(name).slice(0) : decode64(voiceData[name].b);
        buffer = await audioContext.decodeAudioData(bytes);
      }
      if (!prepared || current !== generation || audioContext.state !== 'running') return false;
      if (activeVoice) { try { activeVoice.stop(); } catch (_) {} }
      const source = track(audioContext.createBufferSource()), gain = audioContext.createGain();
      source.buffer = buffer; gain.gain.value = 1.15; source.connect(gain); gain.connect(master);
      activeVoice = source;
      source.onended = () => { nodes.delete(source); if (activeVoice === source) { activeVoice = null; onVoiceEnd?.(); } };
      source.start(); onVoiceStart?.(); return true;
    } catch (_) { return false; }
  }
  function voice(name) {
    const state = voiceState, current = generation;
    if (!prepared || state.pending >= 3) return Promise.resolve(false);
    state.pending++;
    const result = state.queue.then(() => playVoice(name, current));
    state.queue = result.catch(() => false);
    return result.finally(() => { state.pending--; });
  }
  const allowed = new Set(['blip','tick','shimmer','swell','boot','impact','data','servo','whoosh','lock','alert','ready','scanLoop']);
  let heavyAt = 0;
  function fx(name, args = []) {
    if (!prepared || audioContext.state !== 'running' || !allowed.has(name) || !Array.isArray(args) || args.length > 2 || !args.every(n => typeof n === 'number' && Number.isFinite(n))) return false;
    const ranges = {blip:[[-1,1],[.5,2]], tick:[], shimmer:[[.1,2.3],[.001,.04]], swell:[[0,1],[.1,3]], boot:[], impact:[], data:[], servo:[[-1,1],[0,.5]], whoosh:[[-1,1]], lock:[[-1,1]], alert:[], ready:[], scanLoop:[[.2,3.3]]};
    if (args.length > ranges[name].length || args.some((n,i) => n < ranges[name][i][0] || n > ranges[name][i][1]) || nodes.size > 60) return false;
    if (['ready','boot','shimmer','scanLoop'].includes(name)) { const time=Date.now(); if (time-heavyAt < 700) return false; heavyAt=time; }
    try { SFX[name](...args); return true; } catch (_) { return false; }
  }
  function ticks(durationMs, intervalMs) {
    if (!prepared || !Number.isFinite(durationMs) || !Number.isFinite(intervalMs) || durationMs < 0 || durationMs > 5000 || intervalMs < 75 || intervalMs > 2000) return false;
    for (let i=0; i<durationMs; i+=intervalMs) schedule(() => fx('tick'),i);
    return true;
  }
  function stop() {
    generation++; prepared = false; voiceState = { queue: Promise.resolve(), pending: 0 }; firstVoice = null; voiceData = null; pickupBytes.clear();
    for (const timer of timers) clearTimeout(timer); timers.clear();
    for (const node of nodes) { try { node.stop(); } catch (_) {} } nodes.clear();
    if (activeVoice) { activeVoice = null; onVoiceEnd?.(); }
    if (DRY) { try { DRY.disconnect(); WET.disconnect(); } catch (_) {} }
    DRY = null; WET = null; NZ = null;
  }
  return { prepare, voice, fx, ticks, stop };
}
module.exports = { createDepartureAudioPlayer };
