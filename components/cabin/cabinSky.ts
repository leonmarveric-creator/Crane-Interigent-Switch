/**
 * 車内 iPad: 地図の右に浮かぶ「KIX AIRSPACE · LIVE」(関空まわりの上空レーダー)。
 *   ・関空の近く (島・スカイゲートブリッジ・りんくう = 関空から約 7 km 以内) に来たら自動で出て、離れたら引っ込む。
 *     地図の右のボタン「✈」でいつでも出す / しまう (デモでも見られる)。
 *   ・データ: /api/flight/sky (ADS-B・無料・サーバーで 20 秒まとめ)。出ている間だけ 15 秒に 1 回聞く。
 *   ・描くのは 1 秒に 15 回だけ・画面が裏 (__CAB_BG) / 隠れているときは止める。スマホ (__CAB_LITE)・縦の画面では出さない。
 *   SKY GATE BOOST の間 (チャージ〜BOOST COMPLETE の表示まで) は主役を譲って隠れ、終わって 2 秒後にまた出てくる (その間は描かない・聞かない)。
 *   見た目: 大阪湾の海岸線・A/B 滑走路・06/24 の進入路・回る掃引 (通ると機体が明るくなる)・降りる便は金・上る便は緑・自分の車 YOU。
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
import { dist, type LL } from "@/lib/cabinGeo";

const KIX: LL = [34.4347, 135.2441];
const R_KM = 60, SHOW_M = 7000, HIDE_M = 9000;
const COAST: LL[] = [[34.27, 135.08], [34.33, 135.15], [34.37, 135.225], [34.395, 135.265], [34.405, 135.285], [34.44, 135.33], [34.48, 135.37], [34.52, 135.40], [34.56, 135.43], [34.60, 135.45], [34.64, 135.42], [34.665, 135.405], [34.685, 135.42], [34.70, 135.39], [34.715, 135.33], [34.72, 135.27], [34.70, 135.21], [34.67, 135.15], [34.65, 135.05], [34.64, 134.98], [34.70, 134.90], [34.76, 134.78]];
const AWJ: LL[] = [[34.61, 135.00], [34.55, 134.95], [34.45, 134.91], [34.36, 134.87], [34.25, 134.80], [34.20, 134.72], [34.24, 134.66], [34.38, 134.70], [34.52, 134.80], [34.61, 135.00]];
const KII: LL[] = [[34.27, 135.08], [34.24, 135.10], [34.20, 135.13], [34.12, 135.10], [34.05, 135.15], [33.95, 135.10], [33.85, 135.18]];
const RWY: [LL, LL][] = [[[34.4204, 135.2067], [34.4467, 135.2493]], [[34.4183, 135.1903], [34.4447, 135.2330]]]; // A (06R/24L)・B (06L/24R)
const BRIDGE: LL[] = [[34.4385, 135.2478], [34.4128, 135.2905]];
export interface SkyPlane { cs: string; ll: LL; altFt: number | "ground"; gsKt: number; trk: number; vs?: number | null }

const CSS = `
.cab .mrad{position:absolute;right:14px;top:308px;width:270px;height:272px;z-index:999;border-radius:18px;background:linear-gradient(180deg,rgba(6,18,34,.8),rgba(4,12,24,.66));border:1px solid rgba(95,227,255,.32);box-shadow:0 0 26px rgba(95,227,255,.14),inset 0 0 30px rgba(95,227,255,.06);backdrop-filter:blur(5px);-webkit-backdrop-filter:blur(5px);opacity:0;transform:translateX(36px) scale(.96);transition:opacity .9s,transform .9s cubic-bezier(.2,.9,.3,1);pointer-events:none;transform-origin:right bottom}
.cab .mrad.on{opacity:1;transform:none;pointer-events:auto;cursor:pointer}
.cab .mrad.on:active{filter:brightness(1.25)}
.cab .mrad.on.dodge{transform:scale(.6);opacity:.92}
.cab .mrad.on.dodge2{opacity:0;transform:translateX(36px) scale(.6);pointer-events:none}
.cab .mrad .tap{position:absolute;right:12px;top:30px;font:700 9px "SF Mono",ui-monospace,monospace;letter-spacing:.16em;color:#ffcf8a;opacity:.85;animation:cab-bl 2.4s infinite}
.cab .mrad.dodge .tap{display:none}
.cab .mrad.on.hold{opacity:0;transform:translateX(36px) scale(.96);transition:opacity .35s,transform .35s}
.cab .mrad canvas{position:absolute;left:9px;top:30px;width:252px;height:214px}
.cab .mrad .rrh{position:absolute;left:14px;top:10px;right:14px;display:flex;align-items:center;gap:7px;font-size:10.5px;letter-spacing:.2em;color:#8fd8ff;white-space:nowrap}
.cab .mrad .rrh i{width:7px;height:7px;border-radius:50%;background:#ffb04a;box-shadow:0 0 8px #ffb04a;animation:cab-bl 1.6s infinite}
.cab .mrad .rrh em{margin-left:auto;font-style:normal;color:#ffb04a;letter-spacing:.14em}
.cab .mrad .rrf{position:absolute;left:14px;right:14px;bottom:9px;display:flex;justify-content:space-between;font:600 10px "SF Mono",ui-monospace,Menlo,monospace;letter-spacing:.12em;color:#7fb8d8}
.cab .mrad .rrf b{color:#e8fbff}.cab .mrad .rrf .a b{color:#ffc27a}.cab .mrad .rrf .d b{color:#7dffc4}
.cab .mrad .ck{position:absolute;width:13px;height:13px;border:1.5px solid #5fe3ff}.cab .mrad .k1{left:-1px;top:-1px;border-right:0;border-bottom:0;border-radius:18px 0 0 0}.cab .mrad .k2{right:-1px;bottom:-1px;border-left:0;border-top:0;border-radius:0 0 18px 0}
.cab .mrad .nod{position:absolute;inset:30px 9px 30px;display:flex;align-items:center;justify-content:center;font:600 11px "SF Mono",ui-monospace,monospace;letter-spacing:.14em;color:#7fb8d8;opacity:0;transition:opacity .5s}
.cab .mrad.empty .nod{opacity:1}
.cab .stage.port .mrad{display:none}
.cab .mbtn button.skyb.on{background:linear-gradient(135deg,#ffb04a,#c9741c);color:#1a0d00}
`;

export function createSkyRadar(c: { map: () => HTMLElement | null; btns: () => HTMLElement | null; on: () => boolean; /** レーダーを押した (いちばん近い着陸の便) */ tap?: (cs: string | null) => void }) {
  let el: HTMLElement | null = null, cv: HTMLCanvasElement | null = null, btn: HTMLButtonElement | null = null;
  let shown = false, auto = false, manual: boolean | null = null, raf = 0, poll: ReturnType<typeof setInterval> | null = null;
  let planes: SkyPlane[] = [], prev = new Map<string, { ll: LL; at: number }>(), got = 0, me: LL | null = null;
  const trails = new Map<string, [number, number][]>(), lit = new Map<string, number>();
  const W = () => window as any;
  /** BOOST の演出中か (地図の boost / boost-charge・真ん中の BOOST COMPLETE) */
  let hold = false, holdEnd = 0, hz: ReturnType<typeof setInterval> | null = null;
  const boosting = () => { const m = c.map(); return !!m && (m.classList.contains("boost") || m.classList.contains("boost-charge") || !!m.querySelector(".bdone.on")); };
  function checkHold() {
    const b = boosting(), now = Date.now();
    if (b) holdEnd = now + 2000; // 終わってから 2 秒あけて戻る
    const h = b || now < holdEnd;
    if (h !== hold) { hold = h; el?.classList.toggle("hold", h); if (!h) void load(); }
  }

  function ensure() {
    if (el) return;
    if (!document.getElementById("mradCss")) { const s = document.createElement("style"); s.id = "mradCss"; s.textContent = CSS; document.head.appendChild(s); }
    el = document.createElement("div"); el.className = "mrad empty";
    el.innerHTML = `<i class="ck k1"></i><i class="ck k2"></i><div class="rrh"><i></i>KIX AIRSPACE<em>LIVE</em></div><canvas></canvas><div class="nod">SCANNING…</div><div class="rrf"><span class="a">ARR <b>0</b></span><span class="d">DEP <b>0</b></span><span>RWY <b>--</b></span></div>`;
    cv = el.querySelector("canvas"); c.map()?.appendChild(el);
    const tp = document.createElement("div"); tp.className = "tap"; tp.textContent = "TAP ▸ SCAN"; el.appendChild(tp);
    el.onclick = (e) => { e.stopPropagation(); if (!shown || hold) return; c.tap?.(landing()); };
  }
  /** いちばん着陸に近い便 (関空の 40 km 以内・降りている・いちばん低い) */
  function landing(): string | null {
    let best: SkyPlane | null = null, bAlt = 1e9;
    for (const p of planes) { const alt = p.altFt === "ground" ? 0 : p.altFt; if (alt <= 0 || dist(p.ll, KIX) > 40000) continue; if (p.vs != null && p.vs > 200) continue; if (alt < bAlt) { bAlt = alt; best = p; } }
    return best ? best.cs.trim() || null : null;
  }
  /** ASTRAEA の吹き出し (.aiP) と重なったら: 小さくして右下へ。それでも重なるなら一時的に隠す (話し終わったら戻る) */
  function dodge() {
    if (!el) return; const st = el.closest(".stage"); const ai = st?.classList.contains("ai-talk") ? (st.querySelector(".aiP") as HTMLElement | null) : null;
    let lv = 0;
    if (ai) {
      const a = ai.getBoundingClientRect(), m = el.getBoundingClientRect();
      const full = { l: m.right - m.width / (el.classList.contains("dodge") ? .6 : 1), t: m.bottom - m.height / (el.classList.contains("dodge") ? .6 : 1), r: m.right, b: m.bottom };
      const hit = (x: { l: number; t: number; r: number; b: number }) => a.width > 0 && x.l < a.right - 4 && x.r > a.left + 4 && x.t < a.bottom - 4 && x.b > a.top + 4;
      if (hit(full)) { const sm = { l: full.r - (full.r - full.l) * .6, t: full.b - (full.b - full.t) * .6, r: full.r, b: full.b }; lv = hit(sm) ? 2 : 1; }
    }
    el.classList.toggle("dodge", lv >= 1); el.classList.toggle("dodge2", lv === 2);
  }
  /** 地図の右のボタン「✈」(手で出す・しまう) */
  function mountBtn() {
    const b = c.btns(); if (!b || btn) return;
    btn = document.createElement("button"); btn.className = "skyb"; btn.textContent = "✈"; btn.title = "KIX AIRSPACE";
    btn.onclick = (e) => { e.stopPropagation(); manual = !(shown); apply(); };
    b.appendChild(btn);
  }
  async function load() {
    try {
      const j = await (await fetch("/api/flight/sky", { cache: "no-store" })).json();
      if (!j?.ok || !Array.isArray(j.list)) return;
      const now = Date.now(); const next = new Map<string, { ll: LL; at: number }>();
      for (const p of planes) next.set(p.cs, { ll: p.ll, at: now });
      prev = next; planes = j.list; got = now; el?.classList.toggle("empty", planes.length === 0);
    } catch { /* 次の回で */ }
  }
  function apply() {
    const want = c.on() && !W().__CAB_LITE && (manual ?? auto);
    btn?.classList.toggle("on", want);
    if (want === shown) return; shown = want;
    if (want) { ensure(); checkHold(); requestAnimationFrame(() => el?.classList.add("on")); if (!hold) void load(); poll = setInterval(() => { if (!W().__CAB_BG && !document.hidden && !hold) void load(); }, 15000); hz = setInterval(() => { checkHold(); dodge(); }, 400); last = 0; raf = requestAnimationFrame(frame); }
    else { el?.classList.remove("on"); if (poll) clearInterval(poll); if (hz) clearInterval(hz); poll = null; hz = null; cancelAnimationFrame(raf); }
  }
  /* ---------- 描く ---------- */
  let last = 0, dpr = 1, cw = 0, ch = 0;
  const BL = document.createElement("canvas"), blx = BL.getContext("2d")!;
  const proj = (ll: LL, cx: number, cy: number, s: number): [number, number] => [cx + (ll[1] - KIX[1]) * 91.6 * s, cy - (ll[0] - KIX[0]) * 111 * s];
  function frame(ts: number) {
    if (!shown) return; raf = requestAnimationFrame(frame);
    if (W().__CAB_BG || document.hidden || hold || ts - last < 66) return; last = ts;
    const cvs = cv; if (!cvs) return; const g = cvs.getContext("2d")!;
    const r = cvs.getBoundingClientRect(); if (!r.width) return;
    dpr = Math.min(2, devicePixelRatio || 1); if (cw !== r.width || ch !== r.height) { cw = r.width; ch = r.height; cvs.width = Math.round(cw * dpr); cvs.height = Math.round(ch * dpr); }
    const t = ts / 1000, cx = cw / 2, cy = ch / 2, Rp = Math.min(cw, ch) / 2 - 4, s = Rp / R_KM;
    g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, cw, ch);
    g.save(); g.beginPath(); g.arc(cx, cy, Rp, 0, 7); g.clip();
    const bg = g.createRadialGradient(cx, cy, 0, cx, cy, Rp); bg.addColorStop(0, "rgba(22,70,105,.5)"); bg.addColorStop(1, "rgba(3,12,24,.15)"); g.fillStyle = bg; g.fillRect(0, 0, cw, ch);
    // 方眼
    g.strokeStyle = "rgba(95,227,255,.06)"; g.lineWidth = 1; g.beginPath();
    for (let k = -R_KM; k <= R_KM; k += 10) { g.moveTo(cx + k * s, cy - Rp); g.lineTo(cx + k * s, cy + Rp); g.moveTo(cx - Rp, cy + k * s); g.lineTo(cx + Rp, cy + k * s); } g.stroke();
    const line = (pts: LL[]) => { g.beginPath(); pts.forEach((p, i) => { const [x, y] = proj(p, cx, cy, s); if (i) g.lineTo(x, y); else g.moveTo(x, y); }); g.stroke(); };
    // 陸 (海岸線・淡路島・紀伊)
    g.strokeStyle = "rgba(140,225,255,.6)"; g.lineWidth = 1.15; g.shadowColor = "rgba(95,227,255,.8)"; g.shadowBlur = 4; line(COAST); line(AWJ); line(KII); g.shadowBlur = 0;
    // 進入路 (使っている向き): 滑走路の延長線と 10 km ごとの印
    const rwy = runway();
    if (rwy) { const [a, b] = RWY[0], from = rwy === "06" ? a : b, to = rwy === "06" ? b : a; const [x1, y1] = proj(from, cx, cy, s), [x2, y2] = proj(to, cx, cy, s); const ux = (x1 - x2) / Math.hypot(x1 - x2, y1 - y2), uy = (y1 - y2) / Math.hypot(x1 - x2, y1 - y2);
      g.strokeStyle = "rgba(255,190,110,.4)"; g.setLineDash([3, 5]); g.beginPath(); g.moveTo(x1, y1); g.lineTo(x1 + ux * 30 * s, y1 + uy * 30 * s); g.stroke(); g.setLineDash([]);
      g.beginPath(); for (const k of [10, 20, 30]) { const px = x1 + ux * k * s, py = y1 + uy * k * s; g.moveTo(px - uy * 3, py + ux * 3); g.lineTo(px + uy * 3, py - ux * 3); } g.stroke(); }
    g.strokeStyle = "rgba(255,190,110,.7)"; g.lineWidth = 1.2; line(BRIDGE);
    g.strokeStyle = "#f2fdff"; g.lineWidth = 2.4; g.shadowColor = "#bff6ff"; g.shadowBlur = 6; for (const r2 of RWY) line(r2); g.shadowBlur = 0;
    // 距離の輪
    g.strokeStyle = "rgba(95,227,255,.22)"; g.lineWidth = 1; g.setLineDash([2, 4]); for (const k of [20, 40]) { g.beginPath(); g.arc(cx, cy, k * s, 0, 7); g.stroke(); } g.setLineDash([]);
    g.fillStyle = "rgba(143,216,255,.5)"; g.font = '600 8px "SF Mono",ui-monospace,monospace'; g.fillText("20", cx + 20 * s * 0.71 + 2, cy - 20 * s * 0.71); g.fillText("40", cx + 40 * s * 0.71 + 2, cy - 40 * s * 0.71);
    // 掃引 (回る光)
    const sa = (t * 0.95) % (Math.PI * 2);
    if ((g as any).createConicGradient) { const sw = (g as any).createConicGradient(sa - 1.0, cx, cy); sw.addColorStop(0, "rgba(95,227,255,0)"); sw.addColorStop(0.158, "rgba(95,227,255,.24)"); sw.addColorStop(0.1595, "rgba(95,227,255,0)"); g.fillStyle = sw; g.beginPath(); g.moveTo(cx, cy); g.arc(cx, cy, Rp, sa - 1.0, sa + 0.005); g.closePath(); g.fill(); }
    g.strokeStyle = "rgba(170,245,255,.75)"; g.lineWidth = 1.2; g.beginPath(); g.moveTo(cx, cy); g.lineTo(cx + Math.cos(sa) * Rp, cy + Math.sin(sa) * Rp); g.stroke();
    // 飛行機 (前回の位置から今の位置へ、なめらかに進める)
    const now = Date.now(), u = Math.min(1, (now - got) / 15000);
    let nA = 0, nD = 0; const labels: { x: number; y: number; d: number; p: SkyPlane; col: string }[] = [];
    for (const p of planes) {
      const pr = prev.get(p.cs); const ll: LL = pr ? [pr.ll[0] + (p.ll[0] - pr.ll[0]) * u, pr.ll[1] + (p.ll[1] - pr.ll[1]) * u] : p.ll;
      const dk = dist(ll, KIX) / 1000; if (dk > R_KM + 4) continue;
      const [x, y] = proj(ll, cx, cy, s); const alt = p.altFt === "ground" ? 0 : p.altFt;
      const arr = alt < 14000 && dk < 55 && ((p.vs ?? 0) < -300 || (alt < 4000 && alt > 0 && dk < 25)), dep = alt < 14000 && dk < 55 && (p.vs ?? 0) > 300;
      if (alt <= 0) continue; if (arr) nA++; else if (dep) nD++;
      const col = arr ? "255,194,122" : dep ? "125,255,196" : "175,230,255";
      // 掃引が通ったら明るく → ゆっくり戻る
      const ang = Math.atan2(y - cy, x - cx); let da = (sa - ang) % (Math.PI * 2); if (da < 0) da += Math.PI * 2; if (da < 0.12) lit.set(p.cs, t);
      const glow = Math.max(0.45, 1 - (t - (lit.get(p.cs) ?? -9)) / 2.4);
      let q = trails.get(p.cs); if (!q) { q = []; trails.set(p.cs, q); } const lt = q[q.length - 1]; if (!lt || Math.hypot(lt[0] - x, lt[1] - y) > 2.2) { q.push([x, y]); if (q.length > 16) q.shift(); }
      g.lineWidth = 1; for (let i = 1; i < q.length; i++) { g.strokeStyle = `rgba(${col},${(i / q.length) * 0.4 * glow})`; g.beginPath(); g.moveTo(q[i - 1][0], q[i - 1][1]); g.lineTo(q[i][0], q[i][1]); g.stroke(); }
      g.save(); g.translate(x, y); g.rotate(((p.trk - 90) * Math.PI) / 180); g.fillStyle = `rgba(${col},${glow})`; g.shadowColor = `rgb(${col})`; g.shadowBlur = 6 * glow; const z = 3.8;
      g.beginPath(); g.moveTo(z * 1.5, 0); g.lineTo(-z, z * 0.85); g.lineTo(-z * 0.45, 0); g.lineTo(-z, -z * 0.85); g.closePath(); g.fill(); g.restore();
      labels.push({ x, y, d: dk, p, col });
    }
    // 名前 (近い 7 機・重ならないように)
    labels.sort((a, b) => a.d - b.d); const used: [number, number][] = [];
    g.textBaseline = "middle";
    for (const L of labels.slice(0, 9)) {
      let lx = L.x + 9, ly = L.y - 9; for (const [ux, uy] of used) if (Math.abs(ux - lx) < 46 && Math.abs(uy - ly) < 18) ly += 18;
      if (used.length >= 7 || lx > cw - 40 || ly > ch - 10) continue; used.push([lx, ly]);
      g.strokeStyle = `rgba(${L.col},.45)`; g.lineWidth = 0.8; g.beginPath(); g.moveTo(L.x + 3, L.y - 3); g.lineTo(lx - 2, ly + 3); g.stroke();
      g.font = '700 8.5px "SF Mono",ui-monospace,monospace'; g.fillStyle = `rgba(${L.col},.95)`; g.fillText(L.p.cs, lx, ly);
      const alt = L.p.altFt === "ground" ? 0 : L.p.altFt; g.font = '600 7.5px "SF Mono",ui-monospace,monospace'; g.fillStyle = `rgba(${L.col},.6)`; g.fillText(`${alt < 18000 ? Math.round(alt / 100) * 100 : "FL" + Math.round(alt / 100)}${(L.p.vs ?? 0) < -300 ? " ↓" : (L.p.vs ?? 0) > 300 ? " ↑" : ""}`, lx, ly + 9);
    }
    // 自分の車
    if (me && dist(me, KIX) < R_KM * 1000) { const [x, y] = proj(me, cx, cy, s); const k = (t * 0.8) % 1; g.fillStyle = "#57f0a0"; g.shadowColor = "#57f0a0"; g.shadowBlur = 10; g.beginPath(); g.arc(x, y, 3.4, 0, 7); g.fill(); g.shadowBlur = 0; g.strokeStyle = `rgba(87,240,160,${0.85 - k * 0.85})`; g.lineWidth = 1.2; g.beginPath(); g.arc(x, y, 4 + k * 11, 0, 7); g.stroke();
      g.font = '800 8px "SF Mono",ui-monospace,monospace'; g.fillStyle = "#7dffc0"; g.fillText("YOU", x + 7, y + 1); }
    g.restore();
    // 外の輪 (ゆっくり回る目盛り)
    g.strokeStyle = "rgba(95,227,255,.6)"; g.lineWidth = 1.2; g.beginPath(); g.arc(cx, cy, Rp, 0, 7); g.stroke();
    g.beginPath(); const rot = t * 0.05; for (let i = 0; i < 72; i++) { const b = rot + (i / 72) * Math.PI * 2, l = i % 6 ? 3 : 7; g.moveTo(cx + Math.cos(b) * Rp, cy + Math.sin(b) * Rp); g.lineTo(cx + Math.cos(b) * (Rp - l), cy + Math.sin(b) * (Rp - l)); } g.stroke();
    g.fillStyle = "rgba(170,230,255,.85)"; g.font = '800 8.5px "SF Mono",ui-monospace,monospace'; g.textAlign = "center"; g.fillText("N", cx, cy - Rp + 14); g.textAlign = "left";
    // 光のにじみ (小さくして足す)
    const bw = Math.max(1, Math.round(cvs.width / 4)), bh = Math.max(1, Math.round(cvs.height / 4)); if (BL.width !== bw || BL.height !== bh) { BL.width = bw; BL.height = bh; }
    blx.clearRect(0, 0, bw, bh); blx.drawImage(cvs, 0, 0, bw, bh); g.setTransform(1, 0, 0, 1, 0, 0); g.globalCompositeOperation = "lighter"; g.globalAlpha = 0.32; g.drawImage(BL, 0, 0, cvs.width, cvs.height); g.globalAlpha = 1; g.globalCompositeOperation = "source-over";
    // 下の数字
    if (el) { const f = el.querySelectorAll(".rrf b"); (f[0] as HTMLElement).textContent = String(nA); (f[1] as HTMLElement).textContent = String(nD); (f[2] as HTMLElement).textContent = rwy ?? "--"; }
  }
  /** 使っている滑走路の向き (関空の近くを低く飛んでいる機の進む向きから) */
  function runway(): "06" | "24" | null {
    let a = 0, b = 0;
    for (const p of planes) { const alt = p.altFt === "ground" ? 0 : p.altFt; if (alt <= 0 || alt > 5000 || dist(p.ll, KIX) > 30000) continue; const d6 = Math.abs((((p.trk - 58) % 360) + 540) % 360 - 180), d24 = Math.abs((((p.trk - 238) % 360) + 540) % 360 - 180); if (d6 < 40) a++; else if (d24 < 40) b++; }
    return a > b ? "06" : b > a ? "24" : null;
  }
  return {
    mount() { mountBtn(); },
    /** 車の位置が来るたび (関空の近くなら出す) */
    feed(ll: LL) { me = ll; const d = dist(ll, KIX); if (!auto && d < SHOW_M) auto = true; else if (auto && d > HIDE_M) auto = false; apply(); },
    hide() { auto = false; manual = null; me = null; apply(); planes = []; trails.clear(); lit.clear(); el?.classList.add("empty"); },
  };
}
