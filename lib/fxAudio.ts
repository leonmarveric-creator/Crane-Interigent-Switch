// @ts-nocheck
/* eslint-disable */
/**
 * スマホだけのとき (/cabin?phone=1 が HIROSHI DRIVE の中で動くとき): 車内画面の声・効果音を、audio 要素ではなく
 * HIROSHI DRIVE (いちばん外) で準備した Web Audio で鳴らす。
 *   audio 要素で鳴らすと、iPhone の「再生中」(CarPlay の曲名・歌詞) が車内画面の音に取られて、歌詞が出なくなるため。
 *   消音スイッチでも鳴る。public/cabin/air の演出ページの fxaudio と同じ中身。
 */
export function installFxAudio(): boolean {
  if (typeof window === "undefined") return false;
  const w = window as any; if (w.__FA) return true;
  let top0: AudioContext | null = null;
  try { const T = window.top as any; if (T && T !== window && T.__topAC && T.__topAC.state !== "closed") top0 = T.__topAC; } catch { /* */ }
  (function(){var AC=top0;function gA(){if(!AC||AC.state==="closed"){try{var T=window.top;AC=T&&T.__topAC||null}catch(e){AC=null}}return AC}
 // Keep recent decoded clips only. A playing source keeps its own buffer even if evicted.
 var C=new Map(),bytes=0,MAX_BYTES=16*1024*1024,MAX_CLIPS=24;
 function trim(){while(C.size>MAX_CLIPS||bytes>MAX_BYTES){var key=C.keys().next().value,e=C.get(key);C.delete(key);bytes-=e.bytes}}
 function ld(u){var hit=C.get(u);if(hit){C.delete(u);C.set(u,hit);return hit.p}if(!gA())return Promise.resolve(null);var p=(u.indexOf("data:")===0?new Promise(function(r){var b=atob(u.slice(u.indexOf(",")+1)),a=new Uint8Array(b.length);for(var i=0;i<b.length;i++)a[i]=b.charCodeAt(i);r(a.buffer)}):fetch(u).then(function(r){return r.arrayBuffer()}))
  .then(function(b){return new Promise(function(ok){try{var q=AC.decodeAudioData(b,ok,function(){ok(null)});if(q&&q.then)q.then(ok,function(){ok(null)})}catch(e){ok(null)}})}).catch(function(){return null});var entry={p:p,bytes:0};C.set(u,entry);trim();p.then(function(b){if(C.get(u)!==entry)return;if(!b){C.delete(u);return}entry.bytes=(b.length||0)*(b.numberOfChannels||1)*4;bytes+=entry.bytes;trim()});return p}
 function FA(src){this._v=1;this._loop=false;this.paused=true;this._ct=0;this.duration=NaN;this._l={};this._m=false;this.preload="auto";this.crossOrigin=null;if(src)this.src=src}
 var P=FA.prototype;P._emit=function(t){var f=this["on"+t];try{f&&f.call(this,{type:t,target:this})}catch(e){}(this._l[t]||[]).slice().forEach(function(h){try{h.call(this,{type:t,target:this})}catch(e){}},this)};
 P.addEventListener=function(t,h){(this._l[t]=this._l[t]||[]).push(h)};P.removeEventListener=function(t,h){var a=this._l[t];if(a){var i=a.indexOf(h);if(i>=0)a.splice(i,1)}};
 Object.defineProperty(P,"src",{get:function(){return this._src||""},set:function(u){var s=this;s.pause();s._src=String(u||"");s._ct=0;s.duration=NaN;if(!s._src){s._p=null;return}var p=s._p=ld(s._src);p.then(function(b){if(s._p!==p)return;if(b){s.duration=b.duration;s._emit("loadedmetadata");s._emit("canplay");s._emit("canplaythrough")}else s._emit("error")})}});
 Object.defineProperty(P,"volume",{get:function(){return this._v},set:function(v){this._v=Math.max(0,Math.min(1,+v||0));if(this._g)this._g.gain.value=this._m?0:this._v}});
 Object.defineProperty(P,"muted",{get:function(){return this._m},set:function(v){this._m=!!v;if(this._g)this._g.gain.value=this._m?0:this._v}});
 Object.defineProperty(P,"loop",{get:function(){return this._loop},set:function(v){this._loop=!!v;if(this._n)this._n.loop=this._loop}});
 Object.defineProperty(P,"currentTime",{get:function(){return this._n?Math.max(0,AC.currentTime-this._t0):this._ct},set:function(v){var on=!!this._n;this.pause();this._ct=+v||0;if(on)this.play()}});
 Object.defineProperty(P,"ended",{get:function(){return this.paused&&this._done}});
 var active=new Set();
 P.play=function(){var s=this;if(s._n)return Promise.resolve();if(!gA())return Promise.reject(new Error("no audio yet"));if(s._src){var q0=s._p;s._p=q0?q0.then(function(b){return b||ld(s._src)}):ld(s._src)}s.paused=false;s._done=false;active.add(s);try{AC.resume()}catch(e){}var p=s._p;if(!p){active.delete(s);return Promise.reject(new Error("no src"))};
  return p.then(function(b){if(!b)throw new Error("decode");if(s.paused||s._p!==p)return;var g=AC.createGain();g.gain.value=s._m?0:s._v;var n=AC.createBufferSource();n.buffer=b;n.loop=s._loop;n.connect(g);g.connect(AC.destination);var off=Math.min(s._ct||0,Math.max(0,b.duration-.02));n.start(0,off);s._n=n;s._g=g;s._t0=AC.currentTime-off;
   n.onended=function(){if(s._n!==n)return;s._n=null;s._g=null;s.paused=true;s._ct=0;s._done=true;active.delete(s);s._emit("ended")};s._emit("play");s._emit("playing")}).catch(function(e){if(s._p===p)active.delete(s);throw e})};
 P.pause=function(){if(this._n){var n=this._n;this._n=null;this._ct=Math.max(0,AC.currentTime-this._t0);try{n.onended=null;n.stop()}catch(e){}try{this._g.disconnect()}catch(e){}this._g=null;this._emit("pause")}this.paused=true;active.delete(this)};
 P.load=function(){};P.canPlayType=function(){return"probably"};P.setAttribute=function(k,v){if(k==="src")this.src=v};P.removeAttribute=function(k){if(k==="src")this.src=""};
 window.__FA=function(src){return new FA(src)};window.Audio=window.__FA;
 function stopActive(){active.forEach(function(a){try{a.pause()}catch(e){}});active.clear()}
 window.addEventListener("pagehide",stopActive);
 window.__cabFreeAudio=function(){stopActive();C.clear();bytes=0};
}).call(window);
  return !!w.__FA; // 音の準備 (出発ボタン) がまだでも入れておく。鳴らすときに HIROSHI DRIVE の音を探す
}
