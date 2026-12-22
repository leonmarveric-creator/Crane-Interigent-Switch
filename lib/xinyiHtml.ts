/**
 * XINYI MODE の画面 (/x/[合言葉])。案B (アプリ型・洗練版)。画像なし・この 1 枚だけで動く (約 40KB)。
 *   首页・场景・控制・钥匙 の 4 つ。KOTOHA (林のアシスタント) の録音の声と字幕。中国語の声でも操作できる。
 *   ホーム画面に追加すると、アプリのように開く (manifest: /x/[合言葉]/m)。
 */
const esc = (s: string) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));

export interface XinyiPage { token: string; kanji: string; name: string; en: string; asst: string; hi: string; hiText: string; hiZh: string }

const CSS = `
:root{--bg:#050508;--fg:#f4f1ec;--mu:#8d8a96;--mu2:#55535e;--hair:rgba(255,255,255,.09);--acc:#e9b7c3;--gold:#cdb08a}
*{box-sizing:border-box;-webkit-tap-highlight-color:transparent;user-select:none;-webkit-user-select:none}
html,body{margin:0;background:#000;color:var(--fg);font-family:-apple-system,"SF Pro Display","PingFang SC","Hiragino Sans",system-ui,sans-serif;-webkit-font-smoothing:antialiased}
.serif{font-family:"Songti SC","STSong","Hiragino Mincho ProN","Noto Serif SC",serif}
.mono{font-family:ui-monospace,"SF Mono",Menlo,monospace}
/* ===== device ===== */
#app{position:relative;max-width:430px;margin:8px auto 0;height:calc(100vh - 60px);min-height:700px;overflow:hidden;background:var(--bg);border-radius:0}
@media(min-width:460px){#app{border-radius:38px;border:1px solid #1b1b22;height:860px}}
.aur{position:absolute;inset:-20%;pointer-events:none;filter:blur(40px);opacity:.75}
.aur i{position:absolute;border-radius:50%;mix-blend-mode:screen;animation:dr 18s ease-in-out infinite}
.aur .a{width:70%;height:45%;left:10%;top:0;background:radial-gradient(closest-side,rgba(233,183,195,.35),transparent)}
.aur .b{width:60%;height:40%;right:0;top:8%;background:radial-gradient(closest-side,rgba(140,120,230,.3),transparent);animation-duration:24s;animation-direction:reverse}
.aur .c{width:50%;height:35%;left:30%;top:22%;background:radial-gradient(closest-side,rgba(205,176,138,.18),transparent);animation-duration:30s}
@keyframes dr{50%{transform:translate(8%,6%) scale(1.15)}}
.grain{position:absolute;inset:0;pointer-events:none;opacity:.06;background-image:url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='120' height='120'><filter id='n'><feTurbulence baseFrequency='.9' numOctaves='2'/></filter><rect width='120' height='120' filter='url(%23n)'/></svg>")}
.scr{position:absolute;inset:0 0 84px 0;overflow-y:auto;scrollbar-width:none}.scr::-webkit-scrollbar{display:none}
.view{display:none;padding:max(20px,env(safe-area-inset-top)) 24px 40px;animation:vin .45s cubic-bezier(.2,.7,.2,1)}
.view.on{display:block}@keyframes vin{from{opacity:0;transform:translateY(10px)}to{opacity:1;transform:none}}
/* header */
.top{display:flex;align-items:center;justify-content:space-between}
.wm{font-size:9.5px;letter-spacing:.5em;color:var(--mu)}.wm b{color:var(--fg);font-weight:500}
.orbb{width:34px;height:34px;border-radius:50%;border:0;background:radial-gradient(circle at 35% 30%,#fff,#f3d6de 20%,#b9a2ee 55%,#3c2e8a 90%);box-shadow:0 0 16px rgba(185,162,238,.55);animation:ob 3.4s ease-in-out infinite}
@keyframes ob{50%{transform:scale(.9);box-shadow:0 0 26px rgba(233,183,195,.7)}}
/* HOME */
.when{margin-top:34px;font-size:10.5px;letter-spacing:.32em;color:var(--mu)}
.hi{margin:12px 0 0;font-size:36px;font-weight:300;line-height:1.15;letter-spacing:.02em}
.hi b{font-weight:400;background:linear-gradient(100deg,#fff 0%,#f3d0d9 40%,#c4b2f2 100%);-webkit-background-clip:text;background-clip:text;color:transparent}
.hi2{margin-top:8px;font-size:12px;color:var(--mu)}
.big{position:relative;margin-top:40px;display:flex;align-items:flex-end;justify-content:space-between}
.tnum{font-size:96px;font-weight:100;line-height:.85;letter-spacing:-.04em}.tnum sup{font-size:26px;font-weight:200;vertical-align:top;margin-left:2px;line-height:1.6;color:var(--mu)}
.glyph{font-size:120px;line-height:.8;font-weight:400;color:transparent;-webkit-text-stroke:1px rgba(244,241,236,.35);text-shadow:0 0 40px rgba(233,183,195,.18);margin-bottom:-8px}
.meta{margin-top:16px;display:flex;gap:22px;font-size:11px;color:var(--mu);letter-spacing:.08em}
.meta b{display:block;margin-top:4px;font-size:15px;font-weight:300;color:var(--fg);letter-spacing:.02em}
.hair{height:1px;margin:28px 0;background:linear-gradient(90deg,transparent,var(--hair) 15%,var(--hair) 85%,transparent)}
.adv{display:none;align-items:center;gap:14px}.adv.on{display:flex}
.adv p{flex:1;margin:0;font-size:13px;line-height:1.55}.adv p small{display:block;color:var(--mu);font-size:10.5px;letter-spacing:.06em}
.pill{border:1px solid rgba(255,255,255,.22);background:rgba(255,255,255,.04);color:var(--fg);border-radius:99px;padding:10px 16px;font-size:12.5px;font-family:inherit;letter-spacing:.06em}
.pill.w{background:var(--fg);color:#000;border-color:var(--fg)}
.lbl{display:flex;justify-content:space-between;align-items:baseline;margin:6px 0 14px}.lbl h3{margin:0;font-size:17px;font-weight:400;letter-spacing:.14em}.lbl span{font-size:9px;letter-spacing:.42em;color:var(--mu2)}
.quick{display:grid;grid-template-columns:repeat(3,1fr);gap:10px}
.q{position:relative;aspect-ratio:1/1.12;border-radius:22px;border:1px solid var(--hair);overflow:hidden;background:#0c0c12;color:var(--fg);font-family:inherit;text-align:left;padding:12px;display:flex;flex-direction:column;justify-content:flex-end}
.q .art{position:absolute;inset:0}.q .art:after{content:"";position:absolute;inset:0;background:linear-gradient(transparent 40%,rgba(5,5,8,.9))}
.q b{position:relative;font-size:15px;font-weight:400;letter-spacing:.1em}.q small{position:relative;font-size:8.5px;letter-spacing:.24em;color:#b8b4c2;margin-top:3px}
.q.on{border-color:rgba(233,183,195,.6);box-shadow:0 0 0 1px rgba(233,183,195,.2) inset}
.stat{display:grid;grid-template-columns:1fr 1fr 1fr;gap:1px;border-radius:20px;overflow:hidden;background:var(--hair);border:1px solid var(--hair)}
.stat div{background:#09090d;padding:14px 12px}.stat small{display:block;font-size:9px;letter-spacing:.28em;color:var(--mu)}.stat b{display:block;margin-top:6px;font-size:14px;font-weight:400}
.stat b.on{color:var(--acc)}
/* SCENES */
.h1{margin:30px 0 4px;font-size:30px;font-weight:300;letter-spacing:.1em}.h1s{font-size:11px;color:var(--mu);letter-spacing:.06em}
.scn{position:relative;margin-top:14px;height:170px;border-radius:26px;overflow:hidden;border:1px solid var(--hair);display:flex;align-items:flex-end;padding:20px;color:var(--fg);width:100%;font-family:inherit;text-align:left;background:#0c0c12;transition:transform .2s}
.scn:active{transform:scale(.985)}
.scn .art{position:absolute;inset:0}.scn .art:after{content:"";position:absolute;inset:0;background:linear-gradient(90deg,rgba(5,5,8,.85) 0%,rgba(5,5,8,.2) 65%,transparent)}
.scn .t{position:relative;flex:1}.scn .t b{display:block;font-size:26px;font-weight:400;letter-spacing:.12em}.scn .t small{display:block;margin-top:6px;font-size:10px;letter-spacing:.26em;color:#c4c0cf}
.scn .t p{margin:8px 0 0;font-size:11.5px;color:#a9a5b4;max-width:220px;line-height:1.55}
.scn .go{position:relative;width:44px;height:44px;border-radius:50%;border:1px solid rgba(255,255,255,.35);display:flex;align-items:center;justify-content:center;background:rgba(0,0,0,.25);backdrop-filter:blur(6px);-webkit-backdrop-filter:blur(6px)}
.scn.on{border-color:rgba(233,183,195,.65)}.scn.on .go{background:var(--fg);color:#000;border-color:var(--fg)}
.a-hana{background:radial-gradient(40% 55% at 78% 30%,rgba(255,226,234,.95),rgba(240,160,185,.5) 40%,transparent 70%),radial-gradient(30% 40% at 60% 75%,rgba(255,190,210,.45),transparent 70%),linear-gradient(120deg,#170d1c,#3b1d36)}
.a-gal{background:radial-gradient(1.4px 1.4px at 62% 22%,#fff,transparent),radial-gradient(1.2px 1.2px at 78% 48%,#fff,transparent),radial-gradient(1px 1px at 88% 18%,#fff,transparent),radial-gradient(1px 1px at 70% 72%,#fff,transparent),radial-gradient(1.3px 1.3px at 92% 64%,#fff,transparent),radial-gradient(1px 1px at 55% 40%,#fff,transparent),radial-gradient(45% 60% at 80% 40%,rgba(130,105,240,.7),rgba(60,40,150,.3) 50%,transparent 75%),linear-gradient(120deg,#07071a,#16124a)}
.a-wafu{background:radial-gradient(22% 40% at 78% 45%,rgba(255,214,150,1),rgba(255,160,70,.5) 45%,transparent 75%),linear-gradient(120deg,#0e0906,#2c1a0c)}
.a-home{background:radial-gradient(50% 60% at 80% 35%,rgba(255,238,214,.6),transparent 70%),radial-gradient(40% 50% at 65% 80%,rgba(150,225,205,.35),transparent 70%),linear-gradient(120deg,#0b0c12,#22232e)}
.a-dream{background:radial-gradient(50% 70% at 80% 50%,rgba(190,170,245,.55),transparent 70%),linear-gradient(120deg,#08071a,#201846)}
.a-night{background:radial-gradient(9% 17% at 80% 32%,#f6efdc,rgba(246,239,220,.2) 60%,transparent 72%),linear-gradient(120deg,#05060f,#121735)}
.a-away{background:linear-gradient(120deg,#08080c,#16161e)}
/* CONTROL */
.ring{position:relative;width:250px;height:250px;margin:26px auto 0;touch-action:none}
.ring>svg{position:absolute;inset:0}
.ring .c{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;pointer-events:none}
.ring .c .v{font-size:64px;font-weight:100;line-height:1}.ring .c .v small{font-size:18px;color:var(--mu);font-weight:200}
.ring .c .k{margin-top:8px;font-size:10px;letter-spacing:.34em;color:var(--mu)}
.ring .c .s{margin-top:6px;font-size:12px;color:var(--fg)}
.cols{margin:18px auto 0;display:flex;justify-content:center;gap:16px}
.cols button{width:34px;height:34px;border-radius:50%;border:0;padding:0}
.cols button.on{box-shadow:0 0 0 3px var(--bg),0 0 0 4px rgba(255,255,255,.8),0 0 18px var(--c)}
.cnames{display:flex;justify-content:center;gap:16px;margin-top:8px;font-size:9.5px;color:var(--mu);letter-spacing:.1em}.cnames span{width:34px;text-align:center}
.rows{margin-top:28px;border-top:1px solid var(--hair)}
.rw{display:flex;align-items:center;gap:14px;padding:18px 0;border-bottom:1px solid var(--hair)}
.rw .tx{flex:1}.rw .tx b{display:block;font-size:16px;font-weight:400;letter-spacing:.08em}.rw .tx small{font-size:10px;letter-spacing:.22em;color:var(--mu)}
.tg{position:relative;width:52px;height:30px;border-radius:99px;border:1px solid rgba(255,255,255,.2);background:transparent;transition:all .25s}
.tg:after{content:"";position:absolute;left:4px;top:4px;width:20px;height:20px;border-radius:50%;background:#77747f;transition:all .3s cubic-bezier(.3,1.4,.5,1)}
.tg.on{background:var(--fg);border-color:var(--fg)}.tg.on:after{transform:translateX(22px);background:#000}
.therm{margin-top:34px}
.modes{display:flex;justify-content:center;gap:8px;margin-top:16px}
.modes button{border:1px solid rgba(255,255,255,.18);background:none;color:var(--mu);border-radius:99px;padding:9px 16px;font-size:12px;font-family:inherit;letter-spacing:.1em}
.modes button.on{background:var(--fg);color:#000;border-color:var(--fg)}
.pm{display:flex;justify-content:center;align-items:center;gap:30px;margin-top:14px}
.pm button{width:44px;height:44px;border-radius:50%;border:1px solid rgba(255,255,255,.2);background:none;color:var(--fg);font-size:20px;font-weight:200}
/* KEY */
.keyv{display:flex;flex-direction:column;align-items:center;text-align:center}
.kring{position:relative;width:220px;height:220px;margin-top:40px;border-radius:50%;border:0;background:radial-gradient(circle,rgba(205,176,138,.12),transparent 65%);color:var(--gold);touch-action:none}
.kring>svg{position:absolute;inset:0}
.kring .ki{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center}
.kring .ki b{margin-top:10px;font-size:11px;letter-spacing:.4em;color:var(--fg);font-weight:400}
.kring.ok{color:#9ee7c4}
.kh{margin-top:24px;font-size:22px;font-weight:300;letter-spacing:.14em}.kh2{margin-top:6px;font-size:11px;color:var(--mu);letter-spacing:.06em}
.code{margin-top:36px;width:100%;display:flex;justify-content:space-between;align-items:center;padding:18px 20px;border-radius:20px;border:1px solid var(--hair)}
.code small{display:block;font-size:9.5px;letter-spacing:.3em;color:var(--mu);text-align:left}.code b{display:block;margin-top:6px;font-size:22px;font-weight:200;letter-spacing:.5em;text-align:left}
.a2hs{margin-top:16px;width:100%;padding:16px 20px;border-radius:20px;border:1px dashed rgba(255,255,255,.14);font-size:11.5px;color:#b3afbe;line-height:1.7;text-align:left}
/* dock */
.dock{position:absolute;left:0;right:0;bottom:0;height:84px;padding:0 10px 18px;display:flex;align-items:flex-end;justify-content:space-around;background:linear-gradient(transparent,rgba(5,5,8,.92) 35%);z-index:40}
.dock button{flex:1;border:0;background:none;color:var(--mu2);display:flex;flex-direction:column;align-items:center;gap:5px;font-size:9.5px;letter-spacing:.18em;font-family:inherit}
.dock button svg{width:22px;height:22px}
.dock button.on{color:var(--fg)}
.dock .micb{flex:none;width:58px;height:58px;margin:0 4px 4px;border-radius:50%;border:1px solid rgba(233,183,195,.45);background:radial-gradient(circle at 40% 30%,rgba(233,183,195,.25),rgba(5,5,8,.9));color:#fbe6ec;justify-content:center;gap:0}
.dock .micb.on{background:linear-gradient(135deg,#e9b7c3,#b9a2ee);color:#fff;animation:mp 1s ease-in-out infinite}
@keyframes mp{50%{box-shadow:0 0 0 12px rgba(233,183,195,.12)}}
/* toast/assistant */
.say{position:absolute;left:16px;right:16px;top:max(64px,calc(env(safe-area-inset-top) + 50px));z-index:60;display:flex;align-items:center;gap:12px;padding:12px 14px;border-radius:20px;background:rgba(20,19,28,.72);backdrop-filter:blur(24px) saturate(160%);-webkit-backdrop-filter:blur(24px) saturate(160%);border:1px solid rgba(255,255,255,.1);transform:translateY(-14px);opacity:0;transition:all .35s cubic-bezier(.2,.7,.2,1);pointer-events:none}
.say.on{transform:none;opacity:1}
.say .o{flex:none;width:30px;height:30px;border-radius:50%;background:radial-gradient(circle at 35% 30%,#fff,#f3d6de 20%,#b9a2ee 55%,#3c2e8a 90%);box-shadow:0 0 14px rgba(185,162,238,.6);animation:ob 1s ease-in-out infinite}
.say .n{font-size:8.5px;letter-spacing:.36em;color:#c4b2f2}.say .l1{font-size:13.5px;margin-top:2px}.say .l2{font-size:11px;color:var(--mu)}
.wave{display:none;gap:3px;align-items:center;height:16px}.wave i{width:3px;border-radius:2px;background:var(--acc);animation:wv .9s ease-in-out infinite}
.wave i:nth-child(2){animation-delay:.12s}.wave i:nth-child(3){animation-delay:.24s}.wave i:nth-child(4){animation-delay:.36s}
@keyframes wv{0%,100%{height:4px}50%{height:15px}}
.say.lsn .wave{display:flex}.say.lsn .l2{display:none}
@media (prefers-reduced-motion:reduce){*{animation:none!important}}

#app{position:fixed;inset:0;margin:0 auto;max-width:520px;height:auto;min-height:0;border:0!important;border-radius:0!important}
.scr{bottom:calc(84px + env(safe-area-inset-bottom));overflow-x:hidden}
html,body{overflow:hidden;overscroll-behavior:none}
#app{overflow:hidden;overflow:clip}.aur{inset:0}.say{max-width:488px;margin:0 auto}
.dock{height:calc(84px + env(safe-area-inset-bottom));padding-bottom:calc(18px + env(safe-area-inset-bottom))}
.pr{display:flex;gap:8px}.pill.sm{padding:8px 16px;font-size:12.5px}
.adv{display:none}.adv.on{display:flex}
.view{padding-top:max(22px,env(safe-area-inset-top))}
`;
const BODY = `<div id="app">
 <div class="aur"><i class="a"></i><i class="b"></i><i class="c"></i></div><div class="grain"></div>
 <div class="say" id="say"><div class="o"></div><div style="flex:1;min-width:0"><div class="n" id="anm"></div><div class="l1" id="l1"></div><div class="l2" id="l2"></div><div class="wave"><i></i><i></i><i></i><i></i></div></div></div>
 <div class="scr" id="scr">
  <section class="view on" id="v-home">
   <div class="top"><div class="wm">CRANE NEST · <b id="rk1"></b></div><button class="orbb" id="orbb" aria-label="assistant"></button></div>
   <div class="when mono" id="when"></div>
   <h1 class="hi"><span id="gr">晚上好</span>，<b class="serif" id="gname"></b></h1>
   <div class="hi2" id="gre"></div>
   <div class="big"><div class="tnum" id="tbig">--<sup>°C</sup></div><div class="glyph serif" id="rk2"></div></div>
   <div class="meta"><div>湿度 HUMIDITY<b id="hum">--</b></div><div>空调 CLIMATE<b id="acm">—</b></div><div>星空 GALAXY<b id="gm">—</b></div></div>
   <div class="hair"></div>
   <div class="adv" id="adv"><p id="advt"></p><button class="pill w" id="advb"></button></div>
   <div class="hair" id="advh" style="display:none"></div>
   <div class="lbl"><h3 class="serif">常用</h3><span>FAVOURITES</span></div>
   <div class="quick">
    <button class="q" data-s="hana"><div class="art a-hana"></div><b class="serif">花灯</b><small>HANA</small></button>
    <button class="q" data-s="galaxy"><div class="art a-gal"></div><b class="serif">星空</b><small>GALAXY</small></button>
    <button class="q" data-s="night"><div class="art a-night"></div><b class="serif">晚安</b><small>NIGHT</small></button>
   </div>
   <div class="lbl" style="margin-top:26px"><h3 class="serif">最近</h3><span>LAST USED</span></div>
   <div class="stat"><div><small>灯光</small><b id="s1">—</b></div><div><small>星空</small><b id="s2">—</b></div><div><small>行灯</small><b id="s3">—</b></div></div>
  </section>
  <section class="view" id="v-scn">
   <div class="top"><div class="wm">CRANE NEST · <b class="rk"></b></div></div>
   <h2 class="h1 serif">场景</h2><div class="h1s">Scenes · 一按就把整个房间换成一种心情</div>
   <button class="scn" data-s="hana"><div class="art a-hana"></div><div class="t"><b class="serif">花灯 · 夜樱</b><small>HANA-AKARI</small><p>行灯慢慢变成樱花色，其他灯熄灭。</p></div><span class="go">›</span></button>
   <button class="scn" data-s="galaxy"><div class="art a-gal"></div><div class="t"><b class="serif">星空</b><small>GALAXY</small><p>天花板上满天星。</p></div><span class="go">›</span></button>
   <button class="scn" data-s="wafu"><div class="art a-wafu"></div><div class="t"><b class="serif">和之灯</b><small>WAFU LIGHT</small><p>只留温暖的行灯。</p></div><span class="go">›</span></button>
   <button class="scn" data-s="welcome"><div class="art a-home"></div><div class="t"><b class="serif">回家</b><small>WELCOME HOME</small><p>灯光和空调一起打开。</p></div><span class="go">›</span></button>
   <button class="scn" data-s="dream"><div class="art a-dream"></div><div class="t"><b class="serif">梦境渐暗</b><small>DREAM FADE</small><p>30 分钟慢慢熄灭。</p></div><span class="go">›</span></button>
   <button class="scn" data-s="night"><div class="art a-night"></div><div class="t"><b class="serif">晚安</b><small>GOOD NIGHT</small><p>关掉所有灯。</p></div><span class="go">›</span></button>
   <button class="scn" data-s="away"><div class="art a-away"></div><div class="t"><b class="serif">出门</b><small>AWAY</small><p>灯和空调全部关闭。</p></div><span class="go">›</span></button>
  </section>
  <section class="view" id="v-ctl">
   <div class="top"><div class="wm">CRANE NEST · <b class="rk"></b></div></div>
   <div id="lampBox"><h2 class="h1 serif">行灯</h2><div class="h1s">Andon lamp · 沿着圆环滑动调整亮度</div>
   <div class="ring" id="lring"><svg viewBox="0 0 250 250"><defs><linearGradient id="lg" x1="0" x2="1"><stop offset="0" stop-color="#fff" stop-opacity=".25"/><stop offset="1" id="lgc" stop-color="#ffcf8a"/></linearGradient></defs>
     <circle cx="125" cy="125" r="104" fill="none" stroke="rgba(255,255,255,.08)" stroke-width="2" stroke-dasharray="490 654" transform="rotate(135 125 125)" stroke-linecap="round"/>
     <circle id="larc" cx="125" cy="125" r="104" fill="none" stroke="url(#lg)" stroke-width="4" stroke-dasharray="490 654" stroke-dashoffset="147" transform="rotate(135 125 125)" stroke-linecap="round"/>
     <circle id="lknob" r="9" fill="#fff"/></svg>
    <div class="c"><div class="v" id="lv">70<small>%</small></div><div class="k">BRIGHTNESS</div><div class="s" id="lcn">暖光</div></div></div>
   <div class="cols"><button data-c="#ffcf8a" data-n="暖光" data-a="wafu_temp" data-v="2700" style="background:#ffcf8a;--c:#ffcf8a"></button><button data-c="#ffc4d2" data-n="樱花" data-a="wafu_color" data-v="255:196:206" style="background:#ffc4d2;--c:#ffc4d2"></button><button data-c="#fff4e4" data-n="白光" data-a="wafu_temp" data-v="5000" style="background:#fff4e4;--c:#fff4e4"></button><button data-c="#bfaeff" data-n="紫藤" data-a="wafu_color" data-v="191:174:255" style="background:#bfaeff;--c:#bfaeff"></button></div>
   <div class="cnames"><span>暖光</span><span>樱花</span><span>白光</span><span>紫藤</span></div></div>
   <div class="rows">
    <div class="rw" data-has="wafu"><div class="tx"><b>和风行灯</b><small>ANDON</small></div><div class="pr"><button class="pill sm" data-a="wafu_on">开</button><button class="pill sm" data-a="wafu_off">关</button></div></div>
    <div class="rw" data-has="light"><div class="tx"><b>房间灯</b><small>CEILING</small></div><div class="pr"><button class="pill sm" data-a="light_on">开</button><button class="pill sm" data-a="light_off">关</button></div></div>
    <div class="rw" data-has="galaxy"><div class="tx"><b>星空投影</b><small>GALAXY PROJECTOR</small></div><div class="pr"><button class="pill sm" data-a="galaxy_on">开</button><button class="pill sm" data-a="galaxy_off">关</button></div></div>
   </div>
   <div class="therm" data-has="ac">
    <h2 class="h1 serif" style="margin-top:6px">空调</h2><div class="h1s" id="th1">Climate</div>
    <div class="ring" style="width:220px;height:220px"><svg viewBox="0 0 250 250">
      <circle cx="125" cy="125" r="104" fill="none" stroke="rgba(255,255,255,.08)" stroke-width="2" stroke-dasharray="490 654" transform="rotate(135 125 125)" stroke-linecap="round"/>
      <circle id="tarc" cx="125" cy="125" r="104" fill="none" stroke="#ffb27a" stroke-width="4" stroke-dasharray="490 654" stroke-dashoffset="490" transform="rotate(135 125 125)" stroke-linecap="round"/>
      <circle id="tnow" r="6" fill="#fff"/></svg>
     <div class="c"><div class="v" id="tv">--<small>°</small></div><div class="k">ROOM</div><div class="s" id="ts">—</div></div></div>
    <div class="modes"><button data-a="heat">暖气</button><button data-a="cool">冷气</button><button data-a="ac_off">关</button></div>
   </div>
  </section>
  <section class="view" id="v-key">
   <div class="top"><div class="wm">CRANE NEST · <b class="rk"></b></div></div>
   <div class="keyv">
    <button class="kring" id="kring"><svg viewBox="0 0 220 220"><circle cx="110" cy="110" r="106" fill="none" stroke="rgba(205,176,138,.25)" stroke-width="1"/><circle id="karc" cx="110" cy="110" r="106" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-dasharray="666" stroke-dashoffset="666" transform="rotate(-90 110 110)"/></svg>
     <div class="ki"><svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"><circle cx="8" cy="15" r="4"/><path d="M11 12l9-9M16 7l3 3M14 9l2 2"/></svg><b id="kt">HOLD</b></div></button>
    <div class="kh serif" id="kh">开大门</div><div class="kh2" id="kh2">长按圆环 1 秒 · Press and hold to unlock the entrance</div>
    <div class="code"><div><small>房间门密码 · ROOM CODE</small><b id="code">••••</b></div><button class="pill" id="showc">显示</button></div>
    <div class="a2hs" id="a2hs">📲 添加到主屏幕 · 在 Safari 点「分享」→「添加到主屏幕」，以后像 App 一样一点就开。<br>Add to Home Screen to open it like an app.</div>
   </div>
  </section>
 </div>
 <nav class="dock">
  <button class="on" data-v="home"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.4"><path d="M4 11l8-6 8 6v8a1 1 0 0 1-1 1h-4v-5h-6v5H5a1 1 0 0 1-1-1z"/></svg>首页</button>
  <button data-v="scn"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.4"><rect x="4" y="4" width="7" height="7" rx="2"/><rect x="13" y="4" width="7" height="7" rx="2"/><rect x="4" y="13" width="7" height="7" rx="2"/><rect x="13" y="13" width="7" height="7" rx="2"/></svg>场景</button>
  <button class="micb" id="mic" aria-label="voice"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></svg></button>
  <button data-v="ctl"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"><path d="M4 7h10M18 7h2M4 17h4M12 17h8"/><circle cx="16" cy="7" r="2"/><circle cx="10" cy="17" r="2"/></svg>控制</button>
  <button data-v="key"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"><circle cx="8" cy="15" r="4"/><path d="M11 12l9-9M16 7l3 3"/></svg>钥匙</button>
 </nav>
</div>
`;
const JS = `(function(){
var C=__CFG__;var $=function(s){return document.querySelector(s)},$$=function(s){return Array.prototype.slice.call(document.querySelectorAll(s))};
var API="/api/x/"+C.token,VB="/audio/voice/current/",VV="?v=android-2";
$("#rk1").textContent=C.kanji;$("#rk2").textContent=C.kanji;$$(".rk").forEach(function(e){e.textContent=C.kanji});$("#gname").textContent=C.name;$("#anm").textContent=C.asst;
var WD=["SUN","MON","TUE","WED","THU","FRI","SAT"],MO=["JAN","FEB","MAR","APR","MAY","JUN","JUL","AUG","SEP","OCT","NOV","DEC"];
function clk(){var d=new Date(),h=d.getHours();$("#when").textContent=WD[d.getDay()]+" · "+MO[d.getMonth()]+" "+d.getDate()+" · "+("0"+h).slice(-2)+":"+("0"+d.getMinutes()).slice(-2);$("#gr").textContent=h<5||h>=18?"晚上好":h<11?"早上好":"下午好";$("#gre").textContent=(h<5||h>=18?"Good evening":h<11?"Good morning":"Good afternoon")+", "+C.en+"."}
clk();setInterval(clk,15000);
/* 声 (お部屋の画面と同じ録音)。iPhone は最初のタップの中で一度鳴らした audio でないと後から鳴らない */
var F={hana:"81-enjoy-the-cherry-blossoms",galaxy:"43-galaxy-mode-engaged",wafu:"40-warm-glow-activated",welcome:"17-welcome-home",night:"08-good-night",dream:"71-sweet-dreams",away:"07-have-a-safe-trip",light_on:"34-light-activated",light_off:"35-light-offline",wafu_on:"38-japanese-lamp-online",wafu_off:"12-japanese-lamp-off",galaxy_on:"44-opening-the-cosmos",galaxy_off:"47-galaxy-mode-off",heat:"28-air-con-activated",cool:"28-air-con-activated",ac_off:"29-air-con-offline",unlock:"20-door-unlocked",hi:C.hi};
var V={hana:["Enjoy the cherry blossoms.","花灯 · 行灯变成樱花色"],galaxy:["Galaxy mode engaged","星空模式已开启"],wafu:["Warm glow activated","暖光已点亮"],welcome:["Welcome home","欢迎回家"],night:["Good night","晚安"],dream:["Sweet dreams.","30 分钟后慢慢熄灭"],away:["Have a safe trip","路上小心 · 已全部关闭"],light_on:["Light activated","房间灯已打开"],light_off:["Light offline","房间灯已关闭"],wafu_on:["Japanese Lamp online","和风行灯已打开"],wafu_off:["Japanese lamp off","和风行灯已关闭"],galaxy_on:["Opening the cosmos","星空投影已打开"],galaxy_off:["Galaxy mode off","星空投影已关闭"],heat:["Air Con activated","暖气已开启"],cool:["Air Con activated","冷气已开启"],ac_off:["Air Con offline","空调已关闭"],unlock:["Door unlocked","大门已打开"],hi:[C.hiText,C.hiZh]};
var AE=null,primed=false,greeted=false,stt;
function ae(){if(!AE){try{AE=new Audio();AE.preload="auto"}catch(_){}}return AE}
function prime(){if(primed)return;var a=ae();if(!a)return;try{a.src=VB+"current-natural-voice-"+F.unlock+".mp3"+VV;a.muted=true;var p=a.play();if(p&&p.then)p.then(function(){a.pause();a.currentTime=0;a.muted=false;primed=true}).catch(function(){a.muted=false})}catch(_){}}
function play(k){var f=F[k];if(!f)return;var a=ae();if(!a)return;try{a.pause();a.muted=false;a.src=VB+"current-natural-voice-"+f+".mp3"+VV;var p=a.play();if(p&&p.catch)p.catch(function(){})}catch(_){}}
function bubble(a,b){$("#l1").textContent=a;$("#l2").textContent=b;var s=$("#say");s.classList.add("on");clearTimeout(stt);stt=setTimeout(function(){s.classList.remove("on")},2800)}
function say(k,sub){var v=V[k];if(!v)return;play(k);if(k!=="hi")greeted=true;bubble(v[0],sub||v[1])}
function err(m){bubble("…",m||"操作失败，请再试一次 · Please try again")}
document.addEventListener("pointerdown",function(e){prime();if(greeted)return;greeted=true;if(e.target.closest&&e.target.closest("button,.ring"))return;setTimeout(function(){say("hi")},60)},{capture:true});
$("#orbb").onclick=function(){say("hi")};
function go(v){$$(".view").forEach(function(x){x.classList.toggle("on",x.id==="v-"+v)});$$(".dock button[data-v]").forEach(function(b){b.classList.toggle("on",b.dataset.v===v)});$("#scr").scrollTop=0}
$$(".dock button[data-v]").forEach(function(b){b.onclick=function(){go(b.dataset.v)}});
/* 最近の状態 (赤外線の機器は今の状態が読めないので、この端末で最後に押したもの) */
var S={};try{S=JSON.parse(localStorage.getItem("xy_st")||"{}")||{}}catch(_){}
function keep(){try{localStorage.setItem("xy_st",JSON.stringify(S))}catch(_){}}
function upd(){var on=function(id,t,o){var e=$(id);e.textContent=t;e.classList.toggle("on",!!o)};
 on("#s1",S.light==null?"—":S.light?"开":"关",S.light);on("#s2",S.galaxy==null?"—":S.galaxy?"开":"关",S.galaxy);on("#s3",S.wafu==null?"—":S.wafu?(S.cn||"开"):"关",S.wafu);
 $("#acm").textContent=S.ac==null?"—":S.ac==="off"?"关":S.ac==="heat"?"暖气":"冷气";$("#gm").textContent=S.galaxy==null?"—":S.galaxy?"开":"关";
 $$(".modes button").forEach(function(b){b.classList.toggle("on",(b.dataset.a==="ac_off"?"off":b.dataset.a)===S.ac)});$("#ts").textContent=S.ac==null?"—":S.ac==="off"?"空调关":S.ac==="heat"?"暖气":"冷气";
 $("#tarc").setAttribute("stroke",S.ac==="cool"?"#8fc8ff":"#ffb27a")}
function post(a,v,extra){var b={a:a};if(v!=null)b.v=v;if(extra)for(var k in extra)b[k]=extra[k];return fetch(API,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(b)}).then(function(r){return r.json().catch(function(){return{}}).then(function(j){j._s=r.status;return j})}).catch(function(){return{ok:false,error:"NET"}})}
function scene(s){$$(".scn,.q").forEach(function(x){x.classList.toggle("on",x.dataset.s===s&&s!=="night"&&s!=="away")});say(s);
 if(s==="hana"){S.light=false;S.wafu=true;S.galaxy=false;S.cn="樱花"}if(s==="galaxy"){S.galaxy=true;S.light=false;S.wafu=false}if(s==="wafu"){S.wafu=true;S.light=false;S.galaxy=false;S.cn="暖光"}
 if(s==="welcome"){S.light=true}if(s==="dream"){S.light=false;S.galaxy=false;S.wafu=true}if(s==="night"||s==="away"){S.light=false;S.wafu=false;S.galaxy=false;if(s==="away")S.ac="off"}
 keep();upd();post(s).then(function(j){if(!j.ok)err()})}
$$(".scn,.q").forEach(function(b){b.onclick=function(){scene(b.dataset.s)}});
$$(".pr button").forEach(function(b){b.onclick=function(){var a=b.dataset.a,k=a.split("_")[0],o=a.slice(-2)==="on";S[k]=o;keep();upd();say(a);post(a).then(function(j){if(!j.ok)err()})}});
function acdo(a){S.ac=a==="ac_off"?"off":a;keep();upd();say(a);$("#adv").classList.remove("on");$("#advh").style.display="none";post(a).then(function(j){if(!j.ok)err()})}
$$(".modes button").forEach(function(b){b.onclick=function(){acdo(b.dataset.a)}});
/* 温度計 */
function climate(t,h){if(t==null){$("#tbig").firstChild.textContent="--";$("#tv").firstChild.textContent="--";$("#th1").textContent="Climate";$("#tnow").style.display="none";return}
 $("#tbig").firstChild.textContent=t.toFixed(1);$("#tv").firstChild.textContent=t.toFixed(1);$("#th1").textContent="Climate · 现在室温 "+t.toFixed(1)+"°C";$("#hum").textContent=h==null?"--":Math.round(h)+"%";
 var p=Math.max(0,Math.min(1,(t-10)/25)),ang=(135+270*p)*Math.PI/180;$("#tnow").style.display="";$("#tnow").setAttribute("cx",125+104*Math.cos(ang));$("#tnow").setAttribute("cy",125+104*Math.sin(ang));$("#tarc").style.strokeDashoffset=490*(1-p);
 var adv=$("#adv"),hot=t>=C.hot,cold=t<=C.cold;if((cold&&S.ac!=="heat")||(hot&&S.ac!=="cool")){$("#advt").innerHTML=(cold?"房间有点冷":"房间有点热")+"<small>"+t.toFixed(1)+"°C · "+(cold?"A little cold":"A little warm")+"</small>";$("#advb").textContent=cold?"开暖气":"开冷气";$("#advb").onclick=function(){acdo(cold?"heat":"cool")};adv.classList.add("on");$("#advh").style.display=""}else{adv.classList.remove("on");$("#advh").style.display="none"}}
function load(){fetch(API,{cache:"no-store"}).then(function(r){return r.json()}).then(function(j){if(!j||!j.ok)return;C.cold=j.cold;C.hot=j.hot;climate(j.t,j.h);if(j.has){$$("[data-has]").forEach(function(e){e.style.display=j.has[e.dataset.has]?"":"none"});$("#lampBox").style.display=j.has.wafu?"":"none"}}).catch(function(){})}
load();setInterval(load,120000);document.addEventListener("visibilitychange",function(){if(!document.hidden)load()});
/* 行灯 */
var bri=S.bri||70,col=S.col||"#ffcf8a",bt;
function lampUI(){$("#lgc").setAttribute("stop-color",col);$("#lcn").textContent=S.cn||"暖光";$$(".cols button").forEach(function(b){b.classList.toggle("on",b.dataset.c===col)});$("#lv").firstChild.textContent=bri;$("#larc").style.strokeDashoffset=490*(1-bri/100);var a=(135+270*bri/100)*Math.PI/180;$("#lknob").setAttribute("cx",125+104*Math.cos(a));$("#lknob").setAttribute("cy",125+104*Math.sin(a))}
$$(".cols button").forEach(function(b){b.onclick=function(){col=b.dataset.c;S.col=col;S.cn=b.dataset.n;S.wafu=true;keep();lampUI();upd();bubble("Warm glow activated","行灯 · "+b.dataset.n);post(b.dataset.a,b.dataset.v).then(function(j){if(!j.ok)err()})}});
(function(){var r=$("#lring"),dn=false;function mv(e){if(!dn)return;var b=r.getBoundingClientRect();var a=Math.atan2(e.clientY-b.top-b.height/2,e.clientX-b.left-b.width/2)*180/Math.PI;a=(a-135+720)%360;if(a>270)a=a>315?0:270;bri=Math.max(1,Math.round(a/270*100));lampUI()}
 r.addEventListener("pointerdown",function(e){dn=true;try{r.setPointerCapture(e.pointerId)}catch(_){}mv(e)});r.addEventListener("pointermove",mv);
 r.addEventListener("pointerup",function(){if(!dn)return;dn=false;S.bri=bri;S.wafu=true;keep();upd();clearTimeout(bt);bt=setTimeout(function(){post("wafu_brightness",String(bri)).then(function(j){if(!j.ok)err()})},150);bubble("Brightness "+bri+"%","行灯亮度 "+bri+"%")})})();
/* 大門 (長押し → 位置を確かめて開ける) */
var kt,ks=0,karc=$("#karc");
function pos(){return new Promise(function(ok){if(!navigator.geolocation)return ok(null);navigator.geolocation.getCurrentPosition(function(p){ok({lat:p.coords.latitude,lng:p.coords.longitude,acc:p.coords.accuracy})},function(){ok(null)},{enableHighAccuracy:true,timeout:12000,maximumAge:20000})})}
function unlock(){$("#kt").textContent="…";$("#kh2").textContent="正在确认位置 · Checking location…";pos().then(function(p){return post("unlock",null,{pos:p})}).then(function(j){karc.style.strokeDashoffset=666;
 if(j.ok){$("#kring").classList.add("ok");$("#kt").textContent="OPEN";$("#kh").textContent="大门已打开";say("unlock");try{navigator.vibrate&&navigator.vibrate(30)}catch(_){}setTimeout(function(){$("#kring").classList.remove("ok");$("#kt").textContent="HOLD";$("#kh").textContent="开大门";$("#kh2").textContent="长按圆环 1 秒 · Press and hold to unlock the entrance"},4000);return}
 $("#kt").textContent="HOLD";var m=j.error==="GEO_FAR"?"离大门太远（约 "+(j.distance||"?")+" m）。请在门口再试。":j.error==="GEO_DENIED"||j.error==="GEO_UNAVAILABLE"||j.error==="NO_LOCATION"?"需要位置权限：请在设置里允许此网页使用位置。":j.error==="STOPPED"?"暂时停止使用，请联系我们。":"开门失败，请再试一次。";$("#kh2").textContent=m;err(m)})}
$("#kring").addEventListener("pointerdown",function(){ks=Date.now();kt=setInterval(function(){var p=Math.min(1,(Date.now()-ks)/1000);karc.style.strokeDashoffset=666*(1-p);if(p>=1){clearInterval(kt);unlock()}},25)});
function kup(){clearInterval(kt);if(Date.now()-ks<1000)karc.style.strokeDashoffset=666}
$("#kring").addEventListener("pointerup",kup);$("#kring").addEventListener("pointerleave",kup);$("#kring").addEventListener("pointercancel",kup);
$("#showc").onclick=function(){post("code").then(function(j){if(j.ok&&j.code){$("#code").textContent=j.code;$("#showc").style.display="none"}else err("暂时无法显示")})};
/* 声で操作 (中国語・ブラウザの音声認識。録音は保存しない) */
var SR=window.SpeechRecognition||window.webkitSpeechRecognition,rec=null;
function parse(t){t=(t||"").replace(/\\s/g,"");if(/星空|星星|银河/.test(t))return /关/.test(t)?"galaxy_off":"galaxy";if(/花灯|樱花|夜樱/.test(t))return "hana";if(/梦|渐暗/.test(t))return "dream";if(/晚安|睡觉/.test(t))return "night";if(/出门|外出|全部关/.test(t))return "away";if(/回家|回来/.test(t))return "welcome";
 if(/暖气|制热|好冷|太冷/.test(t))return "heat";if(/冷气|制冷|好热|太热/.test(t))return "cool";if(/空调/.test(t))return /关/.test(t)?"ac_off":null;if(/行灯|台灯|和风/.test(t))return /关/.test(t)?"wafu_off":"wafu";if(/灯/.test(t))return /关/.test(t)?"light_off":"light_on";return null}
function run(k){if(!k){bubble("没听懂 · Sorry?","可以说「打开星空」「晚安」「开暖气」");return}if(["hana","galaxy","wafu","welcome","night","dream","away"].indexOf(k)>=0)return scene(k);if(k==="heat"||k==="cool"||k==="ac_off")return acdo(k);var x=$('.pr button[data-a="'+k+'"]');if(x)x.click()}
$("#mic").onclick=function(){var m=$("#mic"),s=$("#say");prime();if(!SR){bubble("…","这个浏览器不能用语音。请用 Safari 打开。");return}if(m.classList.contains("on")){try{rec&&rec.stop()}catch(_){}return}
 rec=new SR();rec.lang="zh-CN";rec.interimResults=true;rec.maxAlternatives=1;var heard="";m.classList.add("on");s.classList.add("on","lsn");clearTimeout(stt);$("#l1").textContent="正在听… 请说话";
 rec.onresult=function(e){heard="";for(var i=0;i<e.results.length;i++)heard+=e.results[i][0].transcript;$("#l1").textContent="「"+heard+"」"};
 rec.onerror=function(){};rec.onend=function(){m.classList.remove("on");s.classList.remove("lsn");if(heard)run(parse(heard));else bubble("没听到 · Didn't catch that","请再说一次")};try{rec.start()}catch(_){m.classList.remove("on");s.classList.remove("lsn")}};
try{if(window.navigator.standalone||matchMedia("(display-mode: standalone)").matches)$("#a2hs").style.display="none"}catch(_){}
lampUI();upd();
})();
`;

export function xinyiHtml(p: XinyiPage): string {
  const cfg = JSON.stringify({ ...p, cold: 18, hot: 28 }).replace(/</g, "\\u003c");
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>${esc(p.kanji)} · ${esc(p.name)}</title><meta name="robots" content="noindex"><meta name="theme-color" content="#050508">
<meta name="apple-mobile-web-app-capable" content="yes"><meta name="mobile-web-app-capable" content="yes"><meta name="apple-mobile-web-app-status-bar-style" content="black-translucent"><meta name="apple-mobile-web-app-title" content="${esc(p.kanji)}">
<link rel="manifest" href="/x/${p.token}/m"><link rel="apple-touch-icon" href="/xinyi/icon-180.png">
<style>${CSS}</style></head><body>${BODY}<script>${JS.replace("__CFG__", () => cfg)}</script></body></html>`;
}
