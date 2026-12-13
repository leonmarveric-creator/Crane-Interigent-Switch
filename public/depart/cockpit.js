/* 旅立ちモード: 3D コックピット (背景の 3D シーン + 計器の飾り)。public/depart/sample.html が使う
 *   ・地形の上を飛ぶ (送迎中) → 行き先の光の柱が近づく (到着までの割合) → 降りたあとは金色の柱のそばで止まる
 *   ・パネルを開いている間・解析の演出・ホログラムの道案内の間は描くのを休む (重くしない)
 *   ・WebGL がない / 動きを減らす設定 → 何もしない (いつもの背景のまま)
 *   three.js r128 はこのサイトから読む (/depart/three/)。ページ側の S (送迎の状態) を読むだけで、書き換えない */
(function () {
  "use strict";
  var $ = function (id) { return document.getElementById(id); };
  var getS = function () { try { return typeof S !== "undefined" ? S : null; } catch (e) { return null; } };
  var calm = function () { try { return matchMedia("(prefers-reduced-motion: reduce)").matches; } catch (e) { return false; } };
  var gl = function () { try { var c = document.createElement("canvas"); return !!(c.getContext("webgl") || c.getContext("experimental-webgl")); } catch (e) { return false; } };
  var addJs = function (src) { return new Promise(function (ok, ng) { var s = document.createElement("script"); s.src = src; s.onload = ok; s.onerror = ng; document.head.appendChild(s); }); };
  var root = document.documentElement;
  root.classList.add("ck");

  /* ---------- 起動の画面 (読み込みの間) ---------- */
  var LOG = ["CRANE NEST // FLIGHT DECK v4", "LINK  >  CABIN NETWORK ........ OK", "GNSS  >  POSITION LOCK ......... OK", "NAV   >  ROUTE SYNTHESIS ....... OK", "AUDIO >  CABIN STREAM .......... OK", "ASTRAEA ONLINE"];
  var boot = document.createElement("div"); boot.id = "ckBoot";
  boot.innerHTML = '<div class="ckB-c"><div class="ckB-ring"><i></i><i></i><i></i><b>CN</b></div><div class="ckB-t">FLIGHT DECK</div><pre id="ckLog"></pre><div class="ckB-bar"><i id="ckBar"></i></div><div class="ckB-s" id="ckPct">INITIALIZING 0%</div></div>';
  document.body.appendChild(boot);
  var logEl = $("ckLog"), bar = $("ckBar"), pct = $("ckPct"), li = 0, prog = 0, ready = false;
  var logT = setInterval(function () { if (li < LOG.length) { logEl.textContent += (li ? "\n" : "") + LOG[li]; li++; } }, 260);
  var progT = setInterval(function () { prog = Math.min(ready ? 100 : 92, prog + (ready ? 9 : 2 + Math.random() * 5)); bar.style.width = prog + "%"; pct.textContent = (prog >= 100 ? "READY " : "INITIALIZING ") + Math.round(prog) + "%"; if (prog >= 100) endBoot(); }, 70);
  var bootDone = false;
  function endBoot() { if (bootDone) return; bootDone = true; clearInterval(logT); clearInterval(progT); boot.classList.add("out"); setTimeout(function () { boot.remove(); }, 900); root.classList.add("ck-live"); var ap = $("app"); if (ap) { ap.classList.remove("boot"); void ap.offsetWidth; ap.classList.add("boot"); setTimeout(function () { ap.classList.remove("boot"); }, 1600); } }
  setTimeout(function () { ready = true; }, 7000); // 読み込みが遅くても 7 秒で始める

  /* ---------- 計器の飾り (コンパスの帯・時計・パネルの札) ---------- */
  function decorate() {
    var top = $("top");
    if (top && !$("ckClk")) { var c = document.createElement("span"); c.id = "ckClk"; top.insertBefore(c, top.querySelector(".r")); }
    if (top && !$("ckTape")) {
      var t = document.createElement("div"); t.id = "ckTape";
      var h = ""; for (var i = 0; i < 72; i++) { var d = i * 5; h += '<i class="' + (d % 30 === 0 ? "m" : "") + '">' + (d % 30 === 0 ? (["N", "", "", "E", "", "", "S", "", "", "W", "", ""][d / 30] || d) : "") + "</i>"; }
      t.innerHTML = '<div class="ckT-in" id="ckTin">' + h + h + '</div><b id="ckHdg">HDG 247</b><u></u>';
      top.parentNode.insertBefore(t, top.nextSibling);
    }
    [["eta", "NAV·01 // ETA"], ["lyr", "AUD·02 // CABIN AUDIO"], ["nx", "TRN·02 // NEXT DEPARTURE"]].forEach(function (p) {
      var el = $(p[0]); if (el && !el.querySelector(".ckTag")) { var s = document.createElement("span"); s.className = "ckTag"; s.textContent = p[1]; el.appendChild(s); }
    });
    if (!$("ckFrame")) {
      var f = document.createElement("div"); f.id = "ckFrame";
      f.innerHTML = '<svg viewBox="0 0 100 100" preserveAspectRatio="none"><path d="M0 0 L9 0 L2 14 L0 14Z M100 0 L91 0 L98 14 L100 14Z" fill="rgba(127,246,255,.05)" stroke="rgba(127,246,255,.35)" stroke-width=".15"/><path d="M0 100 L0 86 L3 86 L7 100Z M100 100 L100 86 L97 86 L93 100Z" fill="rgba(127,246,255,.05)" stroke="rgba(127,246,255,.3)" stroke-width=".15"/></svg><i class="l"></i><i class="r"></i>';
      document.body.appendChild(f);
    }
  }
  function tickClock() {
    var c = $("ckClk"); if (!c) return;
    var d = new Date(Date.now() + 9 * 3600e3); c.textContent = "JST " + String(d.getUTCHours()).padStart(2, "0") + ":" + String(d.getUTCMinutes()).padStart(2, "0") + ":" + String(d.getUTCSeconds()).padStart(2, "0");
  }
  decorate(); setInterval(function () { decorate(); tickClock(); }, 1000); tickClock();

  if (!gl() || calm()) { ready = true; root.classList.add("ck-flat"); return; }

  /* ---------- 3D ---------- */
  (async function () {
    try {
      if (!window.THREE) await addJs("/depart/three/three.min.js");
      for (var f of ["CopyShader", "LuminosityHighPassShader", "EffectComposer", "RenderPass", "ShaderPass", "UnrealBloomPass"]) { try { await addJs("/depart/three/" + f + ".js"); } catch (e) {} }
      build();
    } catch (e) { root.classList.add("ck-flat"); }
    ready = true;
  })();

  var DEST = { rinku: "RINKU TOWN STN", r833: "RINKU TOWN STN · EXIT 5", hineno: "HINENO STN", kix: "KANSAI INTL · T1", kix2: "KANSAI INTL · T2", other: "DROP-OFF POINT" };

  function build() {
    var T = window.THREE, bg = $("bg");
    var W = innerWidth, H = innerHeight, dpr = Math.min(window.devicePixelRatio || 1, 2);
    var R = new T.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
    R.setPixelRatio(dpr); R.setSize(W, H); R.setClearColor(0x01030a, 1);
    R.domElement.id = "ckGL"; bg.appendChild(R.domElement);
    var scene = new T.Scene(); scene.fog = new T.FogExp2(0x020814, 0.0042);
    var cam = new T.PerspectiveCamera(62, W / H, 0.1, 2000);
    cam.position.set(0, 90, 120);

    /* 地形 (果てしなく流れる): 高さはシェーダーで計算 → 頂点を動かさなくていい */
    var NOISE = "float h2(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}float vn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h2(i),h2(i+vec2(1,0)),f.x),mix(h2(i+vec2(0,1)),h2(i+vec2(1,1)),f.x),f.y);}float fbm(vec2 p){float v=0.,a=.5;for(int k=0;k<5;k++){v+=a*vn(p);p*=2.03;a*=.5;}return v;}";
    var terrU = { uOff: { value: 0 }, uCol: { value: new T.Color(0x29b6ff) }, uHot: { value: new T.Color(0x7ff6ff) }, uT: { value: 0 } };
    var terr = new T.Mesh(new T.PlaneGeometry(900, 1400, 150, 230), new T.ShaderMaterial({
      uniforms: terrU, wireframe: true, transparent: true, depthWrite: false, blending: T.AdditiveBlending,
      vertexShader: NOISE + "uniform float uOff;varying float vD;varying float vH;void main(){vec3 p=position;vec2 w=vec2(p.x,p.y+uOff);float ax=abs(p.x);float valley=smoothstep(16.,120.,ax);float h=fbm(w*.012)*70.*valley+fbm(w*.05)*6.*valley+pow(max(ax-60.,0.)*.08,1.6);p.z=h;vH=h;vec4 mv=modelViewMatrix*vec4(p,1.);vD=-mv.z;gl_Position=projectionMatrix*mv;}",
      fragmentShader: "uniform vec3 uCol;uniform vec3 uHot;varying float vD;varying float vH;void main(){float a=(1.-smoothstep(60.,640.,vD))*.55;vec3 c=mix(uCol,uHot,smoothstep(20.,70.,vH));gl_FragColor=vec4(c*a,a);}"
    }));
    terr.rotation.x = -Math.PI / 2; terr.position.z = -560; scene.add(terr);

    /* 道 (中央の光のライン・流れる破線) */
    var roadU = { uOff: { value: 0 }, uGold: { value: new T.Color(0xffc35a) } };
    var road = new T.Mesh(new T.PlaneGeometry(26, 1400, 1, 1), new T.ShaderMaterial({
      uniforms: roadU, transparent: true, depthWrite: false, blending: T.AdditiveBlending,
      vertexShader: "varying vec2 vU;varying float vD;void main(){vU=uv;vec4 mv=modelViewMatrix*vec4(position,1.);vD=-mv.z;gl_Position=projectionMatrix*mv;}",
      fragmentShader: "uniform float uOff;uniform vec3 uGold;varying vec2 vU;varying float vD;void main(){float x=abs(vU.x-.5)*26.;float y=vU.y*1400.+uOff;float fade=1.-smoothstep(40.,700.,vD);float edge=smoothstep(.35,0.,abs(x-12.))*.9;float dash=step(.5,fract(y/14.))*smoothstep(.45,0.,abs(x-6.))*.6;float core=smoothstep(1.6,0.,x);float pulse=smoothstep(.0,.08,fract(y/90.))*smoothstep(.2,.08,fract(y/90.));vec3 c=vec3(.25,.85,1.)*(edge+dash)+uGold*(core*.55+core*pulse*1.4);gl_FragColor=vec4(c*fade,1.);}"
    }));
    road.rotation.x = -Math.PI / 2; road.position.set(0, 0.06, -560); scene.add(road);

    /* 星 */
    var sg = new T.BufferGeometry(), sp = [];
    for (var i = 0; i < 2200; i++) { var th = Math.random() * Math.PI * 2, ph = Math.random() * Math.PI * 0.45, r = 900; sp.push(Math.cos(th) * Math.sin(ph) * r, Math.cos(ph) * r * 0.6 + 40, Math.sin(th) * Math.sin(ph) * r); }
    sg.setAttribute("position", new T.Float32BufferAttribute(sp, 3));
    var stars = new T.Points(sg, new T.PointsMaterial({ color: 0x9fdcff, size: 1.6, sizeAttenuation: false, transparent: true, opacity: .75, fog: false }));
    scene.add(stars);

    /* 流れる光の粒 (速さが分かる) */
    var N = 700, pg = new T.BufferGeometry(), pp = new Float32Array(N * 3);
    for (i = 0; i < N; i++) { pp[i * 3] = (Math.random() - .5) * 160; pp[i * 3 + 1] = Math.random() * 40 + 1; pp[i * 3 + 2] = -Math.random() * 600; }
    pg.setAttribute("position", new T.BufferAttribute(pp, 3));
    var dust = new T.Points(pg, new T.PointsMaterial({ color: 0x7ff6ff, size: 0.55, transparent: true, opacity: .8, blending: T.AdditiveBlending, depthWrite: false }));
    scene.add(dust);

    /* 両側の建物 (線だけ) */
    var city = new T.Group(), boxes = [];
    var lm = new T.LineBasicMaterial({ color: 0x29b6ff, transparent: true, opacity: .55, blending: T.AdditiveBlending, depthWrite: false });
    for (i = 0; i < 46; i++) {
      var hgt = 8 + Math.pow(Math.random(), 2.2) * 70, wd = 6 + Math.random() * 10;
      var e = new T.LineSegments(new T.EdgesGeometry(new T.BoxGeometry(wd, hgt, wd)), lm);
      var side = i % 2 ? 1 : -1; e.position.set(side * (24 + Math.random() * 70), hgt / 2, -Math.random() * 700); city.add(e); boxes.push(e);
    }
    scene.add(city);

    /* 行き先の光の柱 + 回る輪 + 名前 */
    var bc = new T.Group(); scene.add(bc);
    var pillarU = { uCol: { value: new T.Color(0x7ff6ff) }, uT: { value: 0 } };
    var pillar = new T.Mesh(new T.CylinderGeometry(2.2, 2.2, 320, 24, 1, true), new T.ShaderMaterial({
      uniforms: pillarU, transparent: true, depthWrite: false, blending: T.AdditiveBlending, side: T.DoubleSide,
      vertexShader: "varying vec2 vU;void main(){vU=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}",
      fragmentShader: "uniform vec3 uCol;uniform float uT;varying vec2 vU;void main(){float a=pow(1.-vU.y,2.2)*(.75+.25*sin(vU.y*80.-uT*6.));gl_FragColor=vec4(uCol*a*1.4,a);}"
    }));
    pillar.position.y = 160; bc.add(pillar);
    var core = new T.Mesh(new T.CylinderGeometry(.5, .5, 320, 8, 1, true), new T.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: .8, blending: T.AdditiveBlending, depthWrite: false }));
    core.position.y = 160; bc.add(core);
    var rings = [];
    [[9, .25, 3], [14, .18, 9], [20, .12, 16]].forEach(function (q, k) {
      var rg = new T.Mesh(new T.TorusGeometry(q[0], q[1], 6, 96), new T.MeshBasicMaterial({ color: k === 1 ? 0xffc35a : 0x7ff6ff, transparent: true, opacity: .9, blending: T.AdditiveBlending, depthWrite: false }));
      rg.rotation.x = Math.PI / 2; rg.position.y = q[2]; bc.add(rg); rings.push(rg);
    });
    var pulse = new T.Mesh(new T.RingGeometry(1, 1.6, 64), new T.MeshBasicMaterial({ color: 0x7ff6ff, transparent: true, opacity: .8, blending: T.AdditiveBlending, depthWrite: false, side: T.DoubleSide }));
    pulse.rotation.x = -Math.PI / 2; pulse.position.y = .2; bc.add(pulse);
    var lc = document.createElement("canvas"); lc.width = 1024; lc.height = 256; var lx = lc.getContext("2d");
    var ltex = new T.CanvasTexture(lc);
    var label = new T.Sprite(new T.SpriteMaterial({ map: ltex, transparent: true, depthWrite: false, depthTest: false, fog: false }));
    label.scale.set(64, 16, 1); label.position.y = 46; bc.add(label);
    var lastLab = "";
    function drawLabel(name, sub, gold) {
      var key = name + "|" + sub + "|" + gold; if (key === lastLab) return; lastLab = key;
      lx.clearRect(0, 0, 1024, 256);
      var c1 = gold ? "#ffc35a" : "#7ff6ff";
      lx.strokeStyle = c1; lx.lineWidth = 3; lx.globalAlpha = .9;
      lx.beginPath(); lx.moveTo(40, 40); lx.lineTo(984, 40); lx.lineTo(984, 170); lx.lineTo(944, 210); lx.lineTo(40, 210); lx.closePath(); lx.stroke();
      lx.fillStyle = "rgba(2,14,28,.55)"; lx.fill();
      lx.globalAlpha = 1; lx.fillStyle = "#ffffff"; lx.font = "700 64px Orbitron, Rajdhani, sans-serif"; lx.textAlign = "center"; lx.shadowColor = c1; lx.shadowBlur = 24;
      lx.fillText(name, 512, 128);
      lx.font = "700 36px Orbitron, Rajdhani, sans-serif"; lx.fillStyle = c1; lx.fillText(sub, 512, 184);
      ltex.needsUpdate = true;
    }

    /* 光のにじみ (bloom) */
    var comp = null, bloom = null;
    if (T.EffectComposer && T.UnrealBloomPass) {
      comp = new T.EffectComposer(R); comp.addPass(new T.RenderPass(scene, cam));
      bloom = new T.UnrealBloomPass(new T.Vector2(W, H), 1.05, 0.55, 0.08); comp.addPass(bloom);
    }
    addEventListener("resize", function () { W = innerWidth; H = innerHeight; R.setSize(W, H); cam.aspect = W / H; cam.updateProjectionMatrix(); if (comp) comp.setSize(W, H); });

    /* 動き */
    var t0 = performance.now(), last = t0, off = 0, spd = 0, fz = 0, hdg = 247, goldMix = 0;
    var gold = new T.Color(0xffc35a), cyan = new T.Color(0x7ff6ff), tmp = new T.Color();
    function busy() {
      var sh = $("sh");
      return document.hidden || (sh && sh.classList.contains("anl")) || ($("hx") && $("hx").classList.contains("on")) || (sh && sh.classList.contains("on") && $("nvF"));
    }
    function frame(now) {
      requestAnimationFrame(frame);
      var dt = Math.min(.05, (now - last) / 1000); last = now;
      if (busy()) return;
      var t = (now - t0) / 1000, s = getS(), ride = !s || s.phase === "ride";
      var e = s && s.eta, kmh = e && e.kmh != null ? e.kmh : 42;
      var f = ride ? (e ? Math.min(1, Math.max(.03, 1 - e.remM / Math.max(1, e.totalM))) : .1) : 1;
      spd += ((ride ? 14 + kmh * .55 : 0) - spd) * Math.min(1, dt * 1.2);
      off += spd * dt;
      terrU.uOff.value = off; roadU.uOff.value = off; terrU.uT.value = t;
      var pa = dust.geometry.attributes.position.array;
      for (var k = 0; k < N; k++) { pa[k * 3 + 2] += spd * dt * 1.6; if (pa[k * 3 + 2] > 20) pa[k * 3 + 2] -= 620; }
      dust.geometry.attributes.position.needsUpdate = true;
      for (k = 0; k < boxes.length; k++) { var b = boxes[k]; b.position.z += spd * dt; if (b.position.z > 30) b.position.z -= 730; }
      // 行き先の柱: 遠く (-560) → 近く (-70)。降りたあと: すぐそば
      var tz = ride ? -560 + 480 * Math.pow(f, 1.3) : -46;
      fz += (tz - fz) * Math.min(1, dt * .8); if (!fz) fz = tz;
      bc.position.set(ride ? 0 : -10, 0, fz);
      goldMix += ((ride ? 0 : 1) - goldMix) * Math.min(1, dt * .8);
      tmp.copy(cyan).lerp(gold, goldMix); pillarU.uCol.value.copy(tmp); pillarU.uT.value = t; rings[0].material.color.copy(tmp); rings[2].material.color.copy(tmp); pulse.material.color.copy(tmp);
      rings[0].rotation.z = t * .9; rings[1].rotation.z = -t * .6; rings[2].rotation.z = t * .35;
      rings.forEach(function (rg, j) { rg.position.y = [3, 9, 16][j] + Math.sin(t * 1.4 + j) * 1.2; });
      var pf = (t * .6) % 1; pulse.scale.setScalar(4 + pf * 34); pulse.material.opacity = .8 * (1 - pf);
      var name = s ? (DEST[s.place] || (s.placeName ? String(s.placeName).toUpperCase() : DEST.other)) : "CRANE NEST";
      var sub = !s ? "STANDBY" : ride ? (e ? (e.remM / 1000).toFixed(1) + " KM  ·  " + e.min + " MIN" : "EN ROUTE") : "ARRIVED  ·  HAVE A GREAT TRIP";
      drawLabel(name, sub, !ride);
      // カメラ: 起動で上から降りてくる → 少し揺れながら飛ぶ / 降りたら上がって柱を見る
      var bt = Math.min(1, t / 4), ease = 1 - Math.pow(1 - bt, 3);
      var cx = Math.sin(t * .27) * (ride ? 2.2 : 6), cy = ride ? 7 + Math.sin(t * .5) * .4 : 16 + Math.sin(t * .2) * 2, cz = ride ? 0 : 30;
      cam.position.set(cx * ease, 90 + (cy - 90) * ease, 120 + (cz - 120) * ease);
      var look = new T.Vector3(cx * .4, ride ? 4 : 18, ride ? -120 : fz);
      cam.lookAt(look); cam.rotation.z += Math.sin(t * .23) * (ride ? .025 : .01);
      hdg = 247 + Math.sin(t * .27) * 6;
      var tin = $("ckTin"), hd = $("ckHdg");
      if (tin) tin.style.transform = "translateX(" + (-(hdg % 360) / 5 * 14) + "px)";
      if (hd) hd.textContent = "HDG " + String(Math.round(hdg)).padStart(3, "0") + "  ·  " + Math.round(ride ? kmh : 0) + " KM/H";
      if (bloom) bloom.strength = 1.0 + goldMix * .25;
      if (comp) comp.render(); else R.render(scene, cam);
    }
    requestAnimationFrame(frame);
  }
})();
