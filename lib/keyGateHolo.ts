/**
 * エントランスの鍵 (/key/[entrance]) の「本人確認」(4 桁) を、軽い HTML で先に出す。【お部屋の 4 桁画面 (PinGate) と同じハイテクな見た目】
 *   今までは React の画面 (JS・CSS 合わせて約 760KB) を読み終わるまで入力できず、古いスマホ・電波の弱い所で遅かった。
 *   これは画像なし・CSS と少しのスクリプトだけ (約 20KB)。重いぼかし (blur) は使わず、光は放射グラデーションで出す。
 *   4 桁を入れたら自動で確認 → ACCESS GRANTED の演出を出しながら読み直し → いつもの鍵の画面 (Cookie があるので本人確認は出ない)。
 *   入力している間に、鍵の画面のファイルを先に読み込んでおく (合ったらすぐ出るように)。
 *   効果音は お部屋の画面と同じ作り方 (WebAudio で合成)。「Access granted. Welcome」の声はお部屋と同じ録音 (アストレア)。動きを減らす設定の端末ではアニメーションを止める。
 *   middleware が、エントランスの Cookie (ek_…) が無い人だけここへ回す。?full=1 なら今までの画面のまま。
 */
import { SK, SK_LANGS, SK_LANG_LABEL, type SkLang } from "@/lib/smartkeyI18n";

const CONCIERGE: Record<string, [string, string]> = {
  ja: ["コンシェルジュ", "周辺マップ・使い方・サービス"],
  en: ["Concierge", "Map · guides · services"],
  zh: ["礼宾服务", "周边地图・使用说明・服务"],
  "zh-TW": ["禮賓服務", "周邊地圖・使用說明・服務"],
  ko: ["컨시어지", "주변 지도・이용 안내・서비스"],
};

const esc = (s: string) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));

const LOCK = '<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><rect width="18" height="11" x="3" y="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>';
const FP = '<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M12 10a2 2 0 0 0-2 2c0 1.02-.1 2.51-.26 4"/><path d="M14 13.12c0 2.38 0 6.38-1 8.88"/><path d="M17.29 21.02c.12-.6.43-2.3.5-3.02"/><path d="M2 12a10 10 0 0 1 18-6"/><path d="M2 16h.01"/><path d="M21.8 16c.2-2 .131-5.354 0-6"/><path d="M5 19.5C5.5 18 6 15 6 12a6 6 0 0 1 .34-2"/><path d="M8.65 22c.21-.66.45-1.32.57-2"/><path d="M9 6.8a6 6 0 0 1 9 5.2v2"/></svg>';
const SHIELD = '<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z"/><path d="M12 8v4"/><path d="M12 16h.01"/></svg>';
const OPEN = '<svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="16" r="1"/><rect width="18" height="12" x="3" y="10" rx="2"/><path d="M7 10V7a5 5 0 0 1 9.33-2.5"/></svg>';

export function keyGateHoloHtml(a: { slug: string; building: string; entranceName: string; lang: SkLang }): string {
  const T: Record<string, Record<string, string>> = {};
  for (const l of SK_LANGS) {
    const t = SK[l];
    T[l] = {
      desc: t.verifyDesc, dl: t.digitsLabel, dh: t.digitsHint, nl: t.nameLabel, np: t.namePh, btn: t.verifyBtn,
      bad: t.badCode, need: t.needName, amb: t.ambiguous, lock: t.lockedOut, net: t.genericErr,
      c1: CONCIERGE[l]?.[0] ?? CONCIERGE.en[0], c2: CONCIERGE[l]?.[1] ?? CONCIERGE.en[1], lbl: SK_LANG_LABEL[l],
    };
  }
  const D = JSON.stringify({ slug: a.slug, lang: a.lang, langs: SK_LANGS, T, LOCK, FP, SHIELD }).replace(/</g, "\\u003c");
  const t = T[a.lang];
  const htmlLang = a.lang === "zh" ? "zh-CN" : a.lang;
  // 目盛り (24 本)
  let spokes = "";
  for (let i = 0; i < 24; i++) spokes += `<line x1="60" y1="8" x2="60" y2="${i % 4 === 0 ? 14 : 11}" stroke-opacity="${i % 4 === 0 ? 0.5 : 0.25}" transform="rotate(${(i / 24) * 360} 60 60)"/>`;
  return `<!doctype html><html lang="${htmlLang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>Smart Key</title><meta name="robots" content="noindex"><meta name="theme-color" content="#04060c">
<style>
*{box-sizing:border-box;-webkit-tap-highlight-color:transparent}
html,body{margin:0;height:100%;background:#04060c;color:#fff;font-family:system-ui,-apple-system,"Hiragino Sans","Noto Sans JP","PingFang TC","PingFang SC","Apple SD Gothic Neo",sans-serif;color-scheme:dark}
.mono{font-family:ui-monospace,SFMono-Regular,Menlo,monospace}
body{min-height:100vh;min-height:100dvh;overflow-x:hidden}
.bgx{position:fixed;inset:0;pointer-events:none;overflow:hidden}
.g1{position:absolute;left:50%;top:-30%;width:150vmax;height:90vmax;margin-left:-75vmax;background:radial-gradient(closest-side,rgba(6,182,212,.28),transparent);animation:drift 14s ease-in-out infinite}
.g2{position:absolute;right:-40%;bottom:-30%;width:110vmax;height:80vmax;background:radial-gradient(closest-side,rgba(217,70,239,.2),transparent);animation:drift 18s ease-in-out infinite reverse}
.grid{position:absolute;inset:0;background-image:linear-gradient(#22d3ee 1px,transparent 1px),linear-gradient(90deg,#22d3ee 1px,transparent 1px);background-size:44px 44px;animation:gp 6s ease-in-out infinite;opacity:.06}
.scan{position:absolute;left:0;right:0;top:0;height:160px;background:linear-gradient(rgba(103,232,249,.15),transparent);animation:sl 7s linear infinite}
.ret{position:absolute;left:50%;top:50%;width:130vmin;height:130vmin;margin:-65vmin 0 0 -65vmin;opacity:.05}
.ret g{transform-box:fill-box;transform-origin:center}
.mote{position:absolute;bottom:-12px;border-radius:50%;background:rgba(34,211,238,.75);box-shadow:0 0 6px rgba(34,211,238,.9);opacity:0;animation:rise linear infinite}
@keyframes drift{0%,100%{transform:translate(0,0) scale(1)}33%{transform:translate(28px,-22px) scale(1.12)}66%{transform:translate(-22px,16px) scale(.92)}}
@keyframes spin{to{transform:rotate(360deg)}}@keyframes spinr{to{transform:rotate(-360deg)}}
@keyframes sl{0%{transform:translateY(-120%);opacity:0}10%{opacity:.6}90%{opacity:.6}100%{transform:translateY(100vh);opacity:0}}
@keyframes gp{0%,100%{opacity:.05}50%{opacity:.12}}
@keyframes br{0%,100%{opacity:.55}50%{opacity:1}}
@keyframes rise{0%{transform:translateY(0) scale(1);opacity:0}12%{opacity:.8}85%{opacity:.5}100%{transform:translateY(-140px) scale(.3);opacity:0}}
@keyframes shake{0%,100%{transform:translateX(0)}15%{transform:translateX(-7px)}30%{transform:translateX(6px)}45%{transform:translateX(-5px)}60%{transform:translateX(4px)}75%{transform:translateX(-2px)}90%{transform:translateX(1px)}}
@keyframes al{0%,100%{opacity:.35}50%{opacity:1}}
@keyframes beam{0%,100%{transform:translateY(-130%)}50%{transform:translateY(340%)}}
@keyframes pop{0%{transform:scale(1)}40%{transform:scale(1.08);box-shadow:0 0 24px rgba(34,211,238,.65)}100%{transform:scale(1);box-shadow:0 0 10px rgba(34,211,238,.3)}}
@keyframes inA{from{opacity:0;transform:scale(.94) translateY(8px)}to{opacity:1;transform:none}}
@keyframes ring{from{opacity:.7;transform:scale(0)}to{opacity:0;transform:scale(3.6)}}
@keyframes sweep{from{transform:translateX(-120%)}to{transform:translateX(320%)}}
@keyframes up{from{opacity:0;transform:translateY(8px)}to{opacity:1;transform:none}}
@keyframes glitch{from{opacity:.35}to{opacity:0}}
.hud{position:fixed;inset:0;pointer-events:none;z-index:20}
.hud i{position:absolute;width:28px;height:28px;border:0 solid rgba(103,232,249,.4)}
.hud .a{left:12px;top:12px;border-left-width:2px;border-top-width:2px}.hud .b{right:12px;top:12px;border-right-width:2px;border-top-width:2px}
.hud .c{left:12px;bottom:12px;border-left-width:2px;border-bottom-width:2px}.hud .d{right:12px;bottom:12px;border-right-width:2px;border-bottom-width:2px}
.hud .t{position:absolute;left:56px;right:56px;height:3px;opacity:.3;background:repeating-linear-gradient(90deg,#22d3ee 0,#22d3ee 1px,transparent 1px,transparent 9px)}
.lgw{position:absolute;right:20px;top:24px;z-index:30}
.lgb{display:flex;align-items:center;gap:6px;border:1px solid rgba(255,255,255,.1);background:rgba(255,255,255,.05);color:#fff;border-radius:999px;padding:8px 12px;font-size:12px;font-family:inherit}
.lgb svg{color:#67e8f9}
.lgm{display:none;position:absolute;right:0;margin:8px 0 0;padding:0;list-style:none;width:140px;overflow:hidden;border-radius:16px;border:1px solid rgba(255,255,255,.1);background:rgba(10,12,20,.96)}
.lgm.on{display:block}.lgm button{display:block;width:100%;text-align:left;border:0;background:none;padding:10px 16px;font-size:14px;font-family:inherit;color:rgba(255,255,255,.7)}.lgm button.on{color:#67e8f9;background:rgba(6,182,212,.1)}
main{position:relative;z-index:10;min-height:100vh;min-height:100dvh;display:flex;align-items:center;justify-content:center;padding:72px 24px 96px}
.pw{position:relative;width:100%;max-width:384px;animation:inA .45s ease-out}
.pw:before{content:"";position:absolute;inset:-28px;background:radial-gradient(closest-side,rgba(34,211,238,.22),transparent);pointer-events:none}
.pw.err:before{background:radial-gradient(closest-side,rgba(244,63,94,.3),transparent)}
.pw.sh{animation:shake .45s ease-in-out}
.bev{clip-path:polygon(18px 0,100% 0,100% calc(100% - 18px),calc(100% - 18px) 100%,0 100%,0 18px)}
.bvs{clip-path:polygon(12px 0,100% 0,100% calc(100% - 12px),calc(100% - 12px) 100%,0 100%,0 12px)}
.pn{position:relative;overflow:hidden}
.pn .edge{position:absolute;inset:0;background:rgba(34,211,238,.25)}
.pn .orb{position:absolute;left:-50%;top:-50%;width:200%;height:200%;background:conic-gradient(from 0deg,transparent 0deg,rgba(34,211,238,.85) 16deg,transparent 72deg);animation:spin 18s linear infinite}
.pn .fill{position:absolute;inset:1.5px;background:rgba(7,10,18,.96)}
.pw.err .edge{background:rgba(244,63,94,.35)}.pw.err .orb{background:conic-gradient(from 0deg,transparent 0deg,rgba(251,113,133,.9) 16deg,transparent 72deg)}
.pw.lk .edge{background:rgba(251,191,36,.3)}
.in{position:relative;padding:32px 28px 28px;text-align:center}
.br{position:absolute;width:14px;height:14px;border:0 solid rgba(103,232,249,.5)}
.br.a{left:12px;top:12px;border-left-width:1px;border-top-width:1px}.br.b{right:12px;top:12px;border-right-width:1px;border-top-width:1px}.br.c{left:12px;bottom:12px;border-left-width:1px;border-bottom-width:1px}.br.d{right:12px;bottom:12px;border-right-width:1px;border-bottom-width:1px}
.core{position:relative;width:112px;height:112px;margin:0 auto 20px}
.core svg.rg{position:absolute;inset:0;width:100%;height:100%}
.core svg.rg g{transform-box:fill-box;transform-origin:center}
.s1{animation:spin 18s linear infinite}.s2{animation:spin 18s linear infinite}.s3{animation:spinr 24s linear infinite}
.busy .s2{animation:spinr 3s linear infinite}
.cc{position:absolute;inset:0;margin:auto;width:64px;height:64px;border-radius:50%;display:flex;align-items:center;justify-content:center;border:1px solid rgba(34,211,238,.5);background:rgba(34,211,238,.1);color:#67e8f9;animation:br 3.5s ease-in-out infinite}
.err .cc{border-color:rgba(251,113,133,.6);background:rgba(251,113,133,.1);color:#fda4af}
.lk .cc{border-color:rgba(251,191,36,.6);background:rgba(251,191,36,.1);color:#fcd34d}
.busy .cc svg{animation:al 1s ease-in-out infinite}
.kick{margin:0;font-size:10px;letter-spacing:.35em;color:rgba(34,211,238,.7)}
h1{margin:6px 0 0;font-size:20px;font-weight:500;letter-spacing:.03em}
.pr{margin:8px 0 0;font-size:13.5px;line-height:1.6;color:rgba(255,255,255,.55)}
.lab{margin:24px 0 0;text-align:left;font-size:10px;letter-spacing:.25em;color:rgba(34,211,238,.7)}
.pin{position:relative;margin-top:8px}
.bxs{display:flex;justify-content:center;gap:12px}
.bx{width:48px;height:64px;display:flex;align-items:center;justify-content:center;border:1px solid rgba(255,255,255,.15);background:rgba(0,0,0,.5);font-size:24px;color:#cffafe;position:relative}
.bx:after{content:"";position:absolute;inset:0;border:1px solid transparent}
.bx.f{border-color:rgba(34,211,238,.6)}
.bx.c:before{content:"";width:2px;height:26px;background:#67e8f9;animation:al .9s steps(1) infinite}
.bx.on{border-color:rgba(34,211,238,.7);background:rgba(34,211,238,.08);animation:pop .3s ease-out}
.err .bx{border-color:rgba(244,63,94,.6)}.lk .bx{border-color:rgba(245,158,11,.6);opacity:.5}
#d{position:absolute;inset:0;width:100%;height:100%;opacity:0;font-size:16px;border:0;background:none;color:transparent;caret-color:transparent}
.bm{display:none;position:absolute;left:0;right:0;top:-4px;bottom:-4px;overflow:hidden;pointer-events:none}
.bm i{display:block;height:33%;background:linear-gradient(transparent,rgba(103,232,249,.25),transparent);animation:beam 1.6s ease-in-out infinite}
.busy .bm{display:block}
.hint{margin:10px 0 0;font-size:11.5px;color:rgba(255,255,255,.35)}
#nw{display:none;margin-top:18px;text-align:left}
#n{display:block;width:100%;margin-top:8px;border:1px solid rgba(34,211,238,.4);background:rgba(0,0,0,.5);padding:13px 14px;font-size:16px;color:#fff;outline:none;-webkit-appearance:none;appearance:none;border-radius:0}
#n:focus{border-color:#67e8f9}
#go{display:none;margin-top:18px;width:100%;border:1px solid rgba(34,211,238,.6);background:rgba(34,211,238,.1);padding:13px;font-size:13px;letter-spacing:.3em;color:#cffafe;font-family:inherit}
#go.on{display:block}
.st{margin-top:14px;min-height:20px;font-size:11px;letter-spacing:.2em;line-height:1.6}
.st .v{color:rgba(103,232,249,.9);animation:al 1s ease-in-out infinite}.st .e{color:#fb7185}.st .l{color:#fbbf24}
.st small{display:block;margin-top:4px;font-family:system-ui,sans-serif;letter-spacing:.02em;font-size:12.5px}
.gl{position:fixed;inset:0;z-index:20;pointer-events:none;mix-blend-mode:screen;background:repeating-linear-gradient(0deg,rgba(244,63,94,.25) 0,rgba(244,63,94,.25) 2px,transparent 3px,transparent 6px);animation:glitch .6s forwards}
#ok{display:none;position:fixed;inset:0;z-index:40;flex-direction:column;align-items:center;justify-content:center;background:rgba(4,6,12,.9);overflow:hidden}
#ok.on{display:flex}
#ok .rg{position:absolute;width:160px;height:160px;border-radius:50%;border:2px solid rgba(110,231,183,.7);animation:ring 1s ease-out both}
#ok .sw{position:absolute;top:0;bottom:0;left:0;width:33%;background:linear-gradient(90deg,transparent,rgba(110,231,183,.25),transparent);animation:sweep .7s ease-in-out both}
#ok .ic{width:80px;height:80px;border-radius:50%;display:flex;align-items:center;justify-content:center;border:1px solid rgba(52,211,153,.6);background:rgba(52,211,153,.1);color:#6ee7b7;box-shadow:0 0 50px -6px rgba(16,185,129,.9);animation:inA .5s cubic-bezier(.3,1.6,.5,1) both}
#ok p{margin:20px 0 0;font-size:14px;letter-spacing:.35em;color:#6ee7b7;animation:up .4s .15s both}
#ok small{margin-top:8px;font-size:10px;letter-spacing:.3em;color:rgba(110,231,183,.5);animation:up .4s .4s both}
.cg{position:fixed;left:max(12px,env(safe-area-inset-left));bottom:max(12px,env(safe-area-inset-bottom));z-index:35;display:flex;align-items:center;gap:10px;padding:9px 16px 9px 11px;border-radius:999px;text-decoration:none;color:#eaf6ff;background:rgba(10,22,40,.88);border:1px solid rgba(120,200,255,.55);box-shadow:0 6px 20px rgba(0,0,0,.35),0 0 14px rgba(95,208,255,.25)}
.cg span{font-size:22px;line-height:1}.cg b{display:block;font-size:14.5px;line-height:1.2}.cg small{display:block;font-size:10.5px;opacity:.8;line-height:1.2}
@media (prefers-reduced-motion:reduce){*,*:before,*:after{animation:none!important}}
</style></head><body>
<div class="bgx"><div class="g1"></div><div class="g2"></div><div class="grid"></div><div class="scan"></div>
<svg class="ret" viewBox="0 0 400 400"><g style="animation:spin 18s linear infinite"><circle cx="200" cy="200" r="190" fill="none" stroke="#22d3ee" stroke-width=".5" stroke-dasharray="2 10"/><circle cx="200" cy="200" r="150" fill="none" stroke="#22d3ee" stroke-width=".5" stroke-dasharray="40 30"/></g><g style="animation:spinr 24s linear infinite"><circle cx="200" cy="200" r="120" fill="none" stroke="#fbbf24" stroke-width=".5" stroke-dasharray="60 200"/></g></svg>
<div id="mo"></div></div>
<div class="hud"><i class="a"></i><i class="b"></i><i class="c"></i><i class="d"></i><span class="t" style="top:14px"></span><span class="t" style="bottom:14px"></span></div>
<div class="lgw"><button type="button" class="lgb" id="lb"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><path d="M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20M2 12h20"/></svg><span id="ll">${esc(t.lbl)}</span></button><ul class="lgm" id="lm"></ul></div>
<main><div class="pw" id="pw"><div class="pn bev"><span class="edge"></span><span class="orb"></span><span class="fill bev"></span>
 <div class="in"><i class="br a"></i><i class="br b"></i><i class="br c"></i><i class="br d"></i>
  <div class="core" id="core"><svg class="rg" viewBox="0 0 120 120" stroke="#22d3ee" id="rgs">
   <g class="s1"><circle cx="60" cy="60" r="55" fill="none" stroke-opacity=".35" stroke-width="1" stroke-dasharray="2 7"/></g>
   <g class="s2"><circle cx="60" cy="60" r="44" fill="none" stroke-opacity=".6" stroke-width="2" stroke-dasharray="34 160" stroke-linecap="round"/><circle cx="60" cy="60" r="44" fill="none" stroke="#fbbf24" stroke-opacity=".6" stroke-width="2" stroke-dasharray="14 262" stroke-dashoffset="-100" stroke-linecap="round"/></g>
   <g class="s3" stroke-width="1">${spokes}</g></svg>
   <div class="cc" id="cc">${LOCK}</div></div>
  <p class="kick mono">SECURITY CLEARANCE</p>
  <h1>${esc(a.entranceName)}</h1>
  <p class="pr" id="td">${esc(t.desc)}</p>
  <p class="lab mono" id="tl">${esc(t.dl).toUpperCase()}</p>
  <div class="pin"><div class="bm"><i></i></div>
   <div class="bxs" id="bxs"><div class="bx bvs mono"></div><div class="bx bvs mono"></div><div class="bx bvs mono"></div><div class="bx bvs mono"></div></div>
   <input id="d" inputmode="numeric" pattern="[0-9]*" autocomplete="one-time-code" maxlength="4" aria-label="${esc(t.dl)}"></div>
  <p class="hint" id="th">${esc(t.dh)}</p>
  <div id="nw"><p class="lab mono" style="margin:0" id="tn">${esc(t.nl)}</p><input id="n" class="bvs" autocomplete="name" maxlength="60" placeholder="${esc(t.np)}"></div>
  <button id="go" type="button" class="bvs mono">${esc(t.btn)}</button>
  <div class="st mono" id="st"></div>
 </div></div></div></main>
<div id="ok"><i class="rg"></i><i class="rg" style="animation-delay:.12s"></i><i class="rg" style="animation-delay:.24s"></i><i class="sw"></i><div class="ic">${OPEN}</div><p class="mono">ACCESS GRANTED</p><small class="mono">INITIALIZING ACCESS SYSTEMS…</small></div>
<a class="cg" href="/g/lounge"><span>🛎</span><span><b id="c1">${esc(t.c1)} ›</b><small id="c2">${esc(t.c2)}</small></span></a>
<script>
(function(){
var A=${D},L=A.lang,busy=false,ask=false,lock=false;
function $(i){return document.getElementById(i)}
function tx(){return A.T[L]||A.T.en}
/* 効果音 (お部屋の 4 桁画面と同じ作り。指で触れてから鳴る) */
var C=null,M=null;function ac(){try{if(!C){var K=window.AudioContext||window.webkitAudioContext;if(!K)return null;C=new K();M=C.createGain();M.gain.value=.9;M.connect(C.destination)}if(C.state==="suspended")C.resume();return C}catch(_){return null}}
function env(g,t0,a,d,p){g.gain.setValueAtTime(0,t0);g.gain.linearRampToValueAtTime(p,t0+a);g.gain.exponentialRampToValueAtTime(.0001,t0+d)}
function osc(ty,f0,f1,t0,d,p){var c=C,o=c.createOscillator(),g=c.createGain();o.type=ty;o.frequency.setValueAtTime(f0,t0);if(f1!==f0)o.frequency.exponentialRampToValueAtTime(Math.max(1,f1),t0+d);o.connect(g);g.connect(M);env(g,t0,d*.12,d,p);o.start(t0);o.stop(t0+d+.03)}
function noi(t0,d,p,f0,f1){var c=C,n=Math.floor(c.sampleRate*d),b=c.createBuffer(1,n,c.sampleRate),x=b.getChannelData(0);for(var i=0;i<n;i++)x[i]=Math.random()*2-1;var s=c.createBufferSource();s.buffer=b;var bp=c.createBiquadFilter();bp.type="bandpass";bp.Q.value=1.4;bp.frequency.setValueAtTime(f0,t0);bp.frequency.exponentialRampToValueAtTime(f1,t0+d);var g=c.createGain();s.connect(bp);bp.connect(g);g.connect(M);env(g,t0,.01,d,p);s.start(t0);s.stop(t0+d+.02)}
function sTick(){if(!ac())return;var t=C.currentTime;osc("sine",2200+Math.random()*500,3100,t,.045,.028);noi(t,.03,.012,7000,3500)}
function sOk(){if(!ac())return;var t=C.currentTime;osc("sawtooth",240,900,t,.34,.045);osc("sine",700,2100,t,.34,.03);noi(t,.36,.024,700,5200);osc("sine",1320,1320,t+.3,.14,.05);osc("sine",1760,1760,t+.36,.16,.045);osc("sine",2640,2640,t+.42,.18,.04)}
function sNo(){if(!ac())return;var t=C.currentTime;osc("square",340,300,t,.14,.045);osc("square",250,210,t+.16,.16,.05);osc("sawtooth",120,80,t+.16,.22,.04);noi(t,.1,.02,2200,500)}
/* 声はお部屋の画面と同じ録音 (アストレア)。ブラウザの機械音声は使わない。iPhone は「タップの中で一度鳴らした audio」でないと後から鳴らせないので、最初に触れたとき無音で一度鳴らしておく */var VB="/audio/voice/current/",VV="?v=android-2",VE=null,VP=false;function vEl(){if(!VE){try{VE=new Audio();VE.preload="auto"}catch(_){}}return VE}function prime(){if(VP)return;var a=vEl();if(!a)return;try{a.src=VB+"current-natural-voice-21-access-granted.mp3"+VV;a.muted=true;var p=a.play();if(p&&p.then)p.then(function(){a.pause();a.currentTime=0;a.muted=false;VP=true}).catch(function(){a.muted=false})}catch(_){}}function say(){var a=(VP&&vEl())||null;try{if(!a)a=new Audio();a.src=VB+"current-natural-voice-04-access-granted-welcome.mp3"+VV;a.muted=false;a.volume=1;var p=a.play();if(p&&p.catch)p.catch(function(){setTimeout(function(){try{a.play().catch(function(){})}catch(_){}},300)})}catch(_){}}
function draw(){var t=tx();document.documentElement.lang=L==="zh"?"zh-CN":L;$("td").textContent=t.desc;$("tl").textContent=t.dl.toUpperCase();$("th").textContent=t.dh;$("tn").textContent=t.nl;$("n").placeholder=t.np;$("go").textContent=t.btn;$("c1").textContent=t.c1+" \\u203a";$("c2").textContent=t.c2;$("ll").textContent=t.lbl;
 var h="";for(var i=0;i<A.langs.length;i++){var l=A.langs[i];h+='<li><button type="button" data-l="'+l+'" class="'+(l===L?"on":"")+'">'+A.T[l].lbl+'</button></li>'}$("lm").innerHTML=h}
$("lb").onclick=function(e){e.stopPropagation();sTick();$("lm").classList.toggle("on")};
document.addEventListener("click",function(e){var b=e.target&&e.target.closest?e.target.closest("[data-l]"):null;if(b){L=b.getAttribute("data-l");sTick();try{var age=5184000;document.cookie="guest_lang="+encodeURIComponent(L)+"; path=/; max-age="+age+"; SameSite=Lax";document.cookie="guest_lang_at="+Date.now()+"; path=/; max-age="+age+"; SameSite=Lax"}catch(_){}draw()}$("lm").classList.remove("on")});
function mode(m){var p=$("pw");p.classList.remove("err","busy","lk");if(m)p.classList.add(m);$("rgs").setAttribute("stroke",m==="err"?"#fb7185":"#22d3ee");$("cc").innerHTML=m==="busy"?A.FP:m==="lk"?A.SHIELD:A.LOCK}
function stat(h){$("st").innerHTML=h}
function boxes(){var v=$("d").value,b=$("bxs").children,foc=document.activeElement===$("d"),k=Math.min(v.length,3);for(var i=0;i<4;i++){b[i].textContent=v[i]||"";b[i].className="bx bvs mono"+(v[i]?" on":"")+(foc&&i===k?(v[i]?" f":" f c"):"")}}
function btn(){var v=$("d").value.length>=4;$("go").className="bvs mono"+(v&&!busy&&!lock&&(ask?!!$("n").value.trim():true)?" on":"")}
$("d").addEventListener("input",function(){if(lock){$("d").value="";return}var v=$("d").value.replace(/\\D/g,"").slice(0,4);if(v!==$("d").value)$("d").value=v;if(!busy&&$("pw").classList.contains("err")){mode("");stat("")}if(v)sTick();boxes();btn();if(v.length===4&&!ask)send()});
$("d").addEventListener("focus",boxes);$("d").addEventListener("blur",boxes);
$("n").addEventListener("input",btn);$("n").addEventListener("keydown",function(e){if(e.key==="Enter")send()});
$("go").onclick=send;
function fail(code){var t=tx();sNo();var p=$("pw");p.classList.remove("sh");void p.offsetWidth;p.classList.add("sh");try{navigator.vibrate&&navigator.vibrate([20,40,20])}catch(_){}
 if(code==="LOCKED"){lock=true;mode("lk");stat('<span class="l">LOCKED<small>'+esc(t.lock)+'</small></span>');$("d").value="";boxes();btn();return}
 mode("err");var g=document.createElement("div");g.className="gl";document.body.appendChild(g);setTimeout(function(){g.remove()},700);
 var m=code==="NEED"?t.need:code==="AMB"?t.amb:code==="NET"?t.net:t.bad;stat('<span class="e">ACCESS DENIED<small>'+esc(m)+'</small></span>');
 if(code!=="NEED"){$("d").value="";boxes();try{$("d").focus()}catch(_){}}btn()}
function esc(s){return String(s).replace(/[&<>"]/g,function(c){return{"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]})}
function send(){var d=$("d").value,n=$("n").value.trim();if(d.length<4||(ask&&!n)||busy||lock)return;busy=true;mode("busy");stat('<span class="v">VERIFYING\\u2026</span>');btn();ac();
 var body=ask?{name:n,digits:d}:{digits:d};
 fetch("/api/key/"+encodeURIComponent(A.slug)+"/verify",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)}).then(function(r){return r.json().catch(function(){return{}}).then(function(j){return{r:r,j:j}})}).then(function(x){
  busy=false;
  if(x.r.ok&&x.j.ok!==false){mode("");stat("");try{$("d").blur()}catch(_){}$("ok").classList.add("on");sOk();say();try{navigator.vibrate&&navigator.vibrate([15,30,15,30,60])}catch(_){}setTimeout(function(){location.reload()},900);return}
  var er=x.j.error;
  if(er==="AMBIGUOUS"&&x.j.needName){ask=true;$("nw").style.display="block";fail("NEED");try{$("n").focus()}catch(_){}return}
  fail(er==="AMBIGUOUS"?"AMB":er==="LOCKED"?"LOCKED":"BAD")
 }).catch(function(){busy=false;fail("NET")})}
/* 浮かぶ光の粒 (16 個) */
try{var mo=$("mo"),h="";for(var i=0;i<16;i++){var s=1+Math.random()*2;h+='<span class="mote" style="left:'+(Math.random()*100).toFixed(1)+'%;width:'+s.toFixed(1)+'px;height:'+s.toFixed(1)+'px;animation-duration:'+(6+Math.random()*9).toFixed(1)+'s;animation-delay:'+(Math.random()*9).toFixed(1)+'s"></span>'}mo.innerHTML=h}catch(_){}
draw();boxes();btn();
document.addEventListener("touchstart",function(){ac();prime()},{once:true,passive:true});$("d").addEventListener("focus",function(){ac();prime()});document.addEventListener("keydown",function(){prime()},{once:true});
/* 入力している間に、鍵の画面のファイルを先に読み込んでおく (合ったらすぐ出る)。失敗しても何もしない */
function pre(){try{fetch("/key/"+encodeURIComponent(A.slug)+"?full=1",{credentials:"same-origin"}).then(function(r){return r.text()}).then(function(h){var re=/\\/_next\\/static\\/[^"'\\s\\\\]+?\\.(?:js|css)/g,m,s={};while((m=re.exec(h))){if(s[m[0]])continue;s[m[0]]=1;var k=document.createElement("link");k.rel="prefetch";k.href=m[0];document.head.appendChild(k)}}).catch(function(){})}catch(_){}}
if(document.readyState==="complete")setTimeout(pre,800);else window.addEventListener("load",function(){setTimeout(pre,800)});
})();
</script></body></html>`;
}
