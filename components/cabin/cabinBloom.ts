/**
 * ✿ スペシャルゲスト「夜桜」(テーマ名は bloom のまま) の送迎画面。
 *   予約が ✿ スペシャル (reservations.special_theme = "bloom") の送迎で ON になる (CabinApp が /api/cabin/state の gi.theme を見て呼ぶ)。
 *   - window.__CAB_BLOOM = true → 演出ページ (ブースト・Wi-Fi・WELCOME・お迎えなど) の bloomify.js が花びらの演出に変える
 *   - 部屋紹介のホログラムには start の theme で渡す (cabinEngine)
 *   - 送迎画面そのもの (見た目は app/cabin/cabin.css の html.cabbloom):
 *       藍色の夜の地図 + 桜色に光る道 / 上に光る桜の枝 / 名前のリボン / 金の縁の花びら / 車が通った道に桜が咲く
 *   安全: ここで何かが失敗しても、送迎画面は止めずに「ふつうの見た目」に戻すだけ (try/catch)。
 *         走行中に困ったら、管理画面で予約の ✿ スペシャルを OFF → 3 秒ほどで iPad はふつうに戻る
 */
let cv: HTMLCanvasElement | null = null, deco: HTMLDivElement | null = null, raf = 0, on = false, broken = false;
type P = { k: "far" | "mid" | "near"; x: number; y: number; v: number; a: number; r: number; vr: number; ph: number; fl: number };
let P: P[] = [], W = 0, H = 0, last = 0, fxAt = 0, fxOn = false, flAt = 0, flN = 0, carXY: [number, number] | null = null;
type Sp = { cv: HTMLCanvasElement; p: number };
let SP: Record<P["k"], Sp> | null = null;

export function cabBloomOn(): boolean { return on; }

export function setCabBloom(want: boolean, stage: HTMLElement | null, o?: { name?: string | null }) {
  try { apply(want, stage, o); } catch { fail(); }
}
/** 一度でも失敗したら、この画面では二度と夜桜にしない (ふつうの送迎画面のまま) */
function fail() { broken = true; try { (window as any).__CAB_BLOOM = false; document.documentElement.classList.remove("cabbloom"); stop(); } catch { /* */ } on = false; }
function apply(want: boolean, stage: HTMLElement | null, o?: { name?: string | null }) {
  if (broken) want = false;
  const w = window as any;
  if (want && on && cv?.isConnected && deco?.isConnected) { setName(o?.name ?? null); return; }
  if (!want && !on) return;
  on = want; w.__CAB_BLOOM = want;
  document.documentElement.classList.toggle("cabbloom", want);
  if (!want) { stop(); return; }
  if (!stage) return;
  if (!deco) {
    deco = document.createElement("div"); deco.className = "ysDeco"; deco.setAttribute("aria-hidden", "true");
    deco.innerHTML = `<svg class="ysBr l" viewBox="0 0 420 230">${branch(7)}</svg><svg class="ysBr r" viewBox="0 0 420 230">${branch(31)}</svg>`
      + `<div class="ysRib"><svg viewBox="-12 -12 24 24">${crest()}</svg><small>PRIVATE ARRIVAL</small><b class="ysNm"></b><small>CRANE NEST</small><svg viewBox="-12 -12 24 24">${crest()}</svg></div>`;
  }
  if (!cv) { cv = document.createElement("canvas"); cv.className = "bloomPet"; cv.setAttribute("aria-hidden", "true"); }
  if (!deco.isConnected) stage.appendChild(deco);
  if (!cv.isConnected) stage.appendChild(cv);
  setName(o?.name ?? null);
  start();
}
function setName(n: string | null) {
  const b = deco?.querySelector(".ysNm") as HTMLElement | null; if (!b) return;
  const t = n && n.trim() ? `${n.trim().slice(0, 24)} 様` : "SPECIAL GUEST";
  if (b.textContent !== t) b.textContent = t;
}

/* 桜の家紋 (金の線) */
function crest() {
  let s = ""; for (let i = 0; i < 5; i++) s += `<path transform="rotate(${i * 72})" d="M0 -1.6 C 2.6 -3.6 3.6 -7.6 1.2 -10.2 L 0 -8.9 L -1.2 -10.2 C -3.6 -7.6 -2.6 -3.6 0 -1.6Z" fill="rgba(255,198,214,.2)" stroke="#e8cf98" stroke-width=".8"/>`;
  return s + '<circle r="1.4" fill="#e8cf98"/>';
}
/* 光る桜の枝 (左上・右上。決まった形) */
function branch(seed: number) {
  let r = seed; const rnd = () => (r = (r * 9301 + 49297) % 233280) / 233280;
  let s = '<g fill="none" stroke="#2a1d30" stroke-linecap="round"><path d="M-10 18 C 80 30 150 60 230 70 S 360 110 430 150" stroke-width="9"/><path d="M120 46 C 150 90 170 120 210 150" stroke-width="5"/><path d="M250 76 C 280 50 320 40 360 30" stroke-width="4"/><path d="M300 98 C 320 130 330 160 360 190" stroke-width="3"/></g>';
  const pts: [number, number][] = [];
  const along = (x0: number, y0: number, x1: number, y1: number, n: number) => { for (let i = 0; i < n; i++) { const k = rnd(); pts.push([x0 + (x1 - x0) * k + (rnd() - .5) * 30, y0 + (y1 - y0) * k + (rnd() - .5) * 26]); } };
  along(20, 20, 430, 150, 26); along(120, 46, 210, 150, 9); along(250, 76, 360, 30, 8); along(300, 98, 360, 190, 7);
  for (const [x, y] of pts) {
    const rr = 5 + rnd() * 7, a = .55 + rnd() * .45, rot = rnd() * 72;
    s += `<g transform="translate(${x.toFixed(1)} ${y.toFixed(1)}) rotate(${rot.toFixed(0)})" opacity="${a.toFixed(2)}">`;
    for (let i = 0; i < 5; i++) s += `<ellipse transform="rotate(${i * 72}) translate(0 ${(-rr * .55).toFixed(1)})" rx="${(rr * .42).toFixed(1)}" ry="${(rr * .58).toFixed(1)}" fill="${rnd() < .5 ? "#ffd7e2" : "#ffc0d2"}"/>`;
    s += `<circle r="${(rr * .18).toFixed(1)}" fill="#f6d27c"/></g>`;
  }
  return s;
}
/* 道に咲く桜 (地図の印の層に置く → 地図といっしょに動く) */
const FLOWER = (() => { let s = ""; for (let i = 0; i < 5; i++) s += `<path transform="rotate(${i * 72})" d="M0 -1.4 C 5.8 -3.2 5 -9.8 1.3 -10 L 0 -8.4 L -1.3 -10 C -5 -9.8 -5.8 -3.2 0 -1.4Z" fill="#ffd6e2" stroke="#e8cf98" stroke-width=".8"/>`; return `<svg viewBox="-11 -11 22 22">${s}<circle r="1.8" fill="#f6d27c"/></svg>`; })();
function bloomOnRoute(t: number) {
  if (t - flAt < 850) return; flAt = t;
  const car = document.querySelector(".cab .leaflet-marker-pane .carI")?.closest(".leaflet-marker-icon") as HTMLElement | null;
  const pane = car?.parentElement; if (!car || !pane) return;
  const m = /translate3d\(\s*(-?[\d.]+)px,\s*(-?[\d.]+)px/.exec(car.style.transform || ""); if (!m) return;
  const x = +m[1], y = +m[2];
  if (carXY) {
    const d = Math.hypot(x - carXY[0], y - carXY[1]);
    if (d > 260) { pane.querySelectorAll(".ysFl").forEach((e) => e.remove()); carXY = [x, y]; return; } // 拡大縮小・地図の切り替え → 咲いた花は片づける
    if (d < 10) return; // 止まっている
  }
  const dx = carXY ? x - carXY[0] : 1, dy = carXY ? y - carXY[1] : 0, len = Math.hypot(dx, dy) || 1;
  carXY = [x, y];
  const side = (flN++ % 2 ? 1 : -1) * (14 + Math.random() * 8);
  const f = document.createElement("div"); f.className = "ysFl";
  f.style.transform = `translate3d(${(x + (-dy / len) * side).toFixed(1)}px,${(y + (dx / len) * side).toFixed(1)}px,0)`;
  f.innerHTML = FLOWER; pane.appendChild(f);
  setTimeout(() => f.remove(), 8200);
}

/** スマホだけ (軽量) は等倍 (iPhone の 3 倍の画素で全画面の canvas を持たない) */
const DPR = () => ((window as any).__CAB_LITE ? 1 : Math.min(1.5, window.devicePixelRatio || 1));
function size() {
  if (!cv) return; const d = DPR();
  W = cv.width = Math.round(cv.clientWidth * d) || 1; H = cv.height = Math.round(cv.clientHeight * d) || 1;
}
function petalPath(c: CanvasRenderingContext2D, s: number) { c.beginPath(); c.moveTo(0, s); c.bezierCurveTo(s * .95, s * .35, s * .75, -s * .6, s * .2, -s); c.lineTo(0, -s * .72); c.lineTo(-s * .2, -s); c.bezierCurveTo(-s * .75, -s * .6, -s * .95, s * .35, 0, s); c.closePath(); }
/* 花びらの絵 (先に描いておく。白 → 淡い桜色、金の細い縁。奥はぼかして小さく、手前は大きくぼかす) */
function sprite(s: number, blur: number): Sp {
  const p = Math.ceil(s * 2.6 + blur * 3), c0 = document.createElement("canvas"); c0.width = c0.height = p * 2;
  const c = c0.getContext("2d")!; c.translate(p, p); if (blur) (c as any).filter = `blur(${blur}px)`;
  c.shadowColor = "rgba(255,180,205,.7)"; c.shadowBlur = s * .8;
  const g = c.createLinearGradient(0, -s, 0, s); g.addColorStop(0, "#ffffff"); g.addColorStop(.5, "#ffe4ec"); g.addColorStop(1, "#ffbfd1");
  petalPath(c, s); c.fillStyle = g; c.fill(); c.shadowBlur = 0; c.lineWidth = Math.max(.5, s * .05); c.strokeStyle = "rgba(232,207,152,.8)"; c.stroke();
  return { cv: c0, p };
}
const mk = (k: P["k"], spread: boolean): P => {
  const v = k === "far" ? .3 : k === "mid" ? .55 : 1.2, a = k === "far" ? .5 : k === "mid" ? .9 : .6;
  return { k, x: Math.random() * W, y: spread ? Math.random() * H : -60, v: v * (.7 + Math.random() * .6) * (W / 1180 + .2), a, r: Math.random() * 6, vr: (Math.random() - .5) * .025, ph: Math.random() * 6, fl: Math.random() * 6 };
};

function start() {
  if (raf || !cv) return;
  size(); window.addEventListener("resize", size);
  const sc = Math.max(.5, (cv.clientWidth || 1180) / 1180) * DPR();
  if (!SP) SP = { far: sprite(5 * sc, 1.4), mid: sprite(9 * sc, 0), near: sprite(22 * sc, 5) };
  const lite = !!(window as any).__CAB_LITE;
  P = [...Array.from({ length: lite ? 8 : 14 }, () => mk("far", true)), ...Array.from({ length: lite ? 6 : 10 }, () => mk("mid", true)), ...Array.from({ length: lite ? 0 : 2 }, () => mk("near", true))];
  const cx = cv.getContext("2d"); if (!cx) return;
  const frame = (t: number) => {
    const w = window as any;
    // 演出 (全画面のページ・ホログラム) が出ている間・画面が隠れている間は描かない (演出側にも花びらがある)
    if (t - fxAt > 500) { fxAt = t; fxOn = !!document.querySelector(".airov.on, .holoFr.on"); }
    if (w.__CAB_FX || fxOn || document.hidden) { if (cv && cv.style.opacity !== "0") { cv.style.opacity = "0"; cx.clearRect(0, 0, W, H); } return; }
    bloomOnRoute(t);
    if (t - last < (w.__CAB_LITE ? 66 : 33)) return; last = t; // 30fps で十分 (スマホは 15fps)
    if (cv && cv.style.opacity === "0") cv.style.opacity = "";
    if (cv && cv.width !== Math.round(cv.clientWidth * DPR())) size();
    cx.clearRect(0, 0, W, H);
    for (const p of P) {
      p.ph += .012; p.y += p.v; p.x += Math.sin(p.ph + p.fl) * .35 * (p.k === "near" ? 1.5 : 1); p.r += p.vr;
      if (p.y > H + 60) Object.assign(p, mk(p.k, false));
      const s = SP![p.k];
      cx.save(); cx.translate(p.x, p.y); cx.rotate(p.r); cx.scale(1, .55 + .45 * Math.abs(Math.sin(p.ph * 1.3 + p.fl))); cx.globalAlpha = p.a; cx.drawImage(s.cv, -s.p, -s.p); cx.restore();
    }
  };
  const loop = (t: number) => {
    raf = requestAnimationFrame(loop);
    try { frame(t); } catch { fail(); }
  };
  raf = requestAnimationFrame(loop);
}
function stop() {
  cancelAnimationFrame(raf); raf = 0; window.removeEventListener("resize", size);
  try { cv?.remove(); deco?.remove(); document.querySelectorAll(".ysFl").forEach((e) => e.remove()); } catch { /* */ } P = []; carXY = null;
}
