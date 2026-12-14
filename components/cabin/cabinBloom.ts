/**
 * ✿ スペシャルゲスト「ブルーム」の送迎画面。
 *   予約が ✿ スペシャル (reservations.special_theme = "bloom") の送迎で ON になる (CabinApp が /api/cabin/state の gi.theme を見て呼ぶ)。
 *   - window.__CAB_BLOOM = true → 演出ページ (ブースト・Wi-Fi・WELCOME・お迎えなど) の bloomify.js が、ローズゴールドと花びらに変える
 *   - 部屋紹介のホログラムには start の theme で渡す (cabinEngine)
 *   - 送迎画面そのもの: 青をローズに寄せる薄い色の層 + 舞う花びら (演出が出ている間は止める)
 *   安全: ここで何かが失敗しても、送迎画面は止めずに「ふつうの見た目」に戻すだけ (try/catch)。
 *         走行中に困ったら、管理画面で予約の ✿ スペシャルを OFF → 3 秒ほどで iPad はふつうに戻る
 */
let tint: HTMLDivElement | null = null, cv: HTMLCanvasElement | null = null, raf = 0, on = false;
type P = { x: number; y: number; s: number; vy: number; vx: number; r: number; vr: number; ph: number; a: number };
let P: P[] = [], W = 0, H = 0, last = 0, fxAt = 0, fxOn = false;

export function cabBloomOn(): boolean { return on; }

export function setCabBloom(want: boolean, stage: HTMLElement | null) {
  try { apply(want, stage); } catch { broken = true; try { (window as any).__CAB_BLOOM = false; document.documentElement.classList.remove("cabbloom"); stop(); } catch { /* */ } on = false; }
}
let broken = false; // 一度でも失敗したら、この画面では二度とブルームにしない (ふつうの送迎画面のまま)
function apply(want: boolean, stage: HTMLElement | null) {
  if (broken) want = false;
  const w = window as any;
  if (want === on && (!want || (tint?.isConnected && cv?.isConnected))) return;
  on = want; w.__CAB_BLOOM = want;
  document.documentElement.classList.toggle("cabbloom", want);
  if (!want) { stop(); return; }
  if (!stage) return;
  // 色の層は送迎画面と同じ重なりの中に置く (別の箱に入れると、下の地図と混ざらない)
  if (!tint) { tint = document.createElement("div"); tint.className = "bloomTint"; tint.setAttribute("aria-hidden", "true"); }
  if (!cv) { cv = document.createElement("canvas"); cv.className = "bloomPet"; cv.setAttribute("aria-hidden", "true"); }
  if (!tint.isConnected) stage.appendChild(tint);
  if (!cv.isConnected) stage.appendChild(cv);
  start();
}

function size() {
  if (!cv) return; const d = Math.min(1.5, window.devicePixelRatio || 1);
  W = cv.width = Math.round(cv.clientWidth * d) || 1; H = cv.height = Math.round(cv.clientHeight * d) || 1;
}
const mk = (spread: boolean): P => ({ x: Math.random() * W, y: spread ? Math.random() * H : -30, s: (6 + Math.random() * 9) * (W / 1200 + .4), vy: .35 + Math.random() * .5, vx: -.25 + Math.random() * .5, r: Math.random() * 6, vr: -.02 + Math.random() * .04, ph: Math.random() * 6, a: .3 + Math.random() * .4 });

function start() {
  if (raf || !cv) return;
  size(); window.addEventListener("resize", size);
  const n = (window as any).__CAB_LITE ? 10 : 18;
  P = Array.from({ length: n }, () => mk(true));
  const cx = cv.getContext("2d"); if (!cx) return;
  const loop = (t: number) => {
    raf = requestAnimationFrame(loop);
    try { frame(t); } catch { broken = true; stop(); }
  };
  const frame = (t: number) => {
    const w = window as any;
    // 演出 (全画面のページ・ホログラム) が出ている間・画面が隠れている間は描かない (演出側にも花びらがある)
    if (t - fxAt > 500) { fxAt = t; fxOn = !!document.querySelector(".airov.on, .holoFr.on"); } // iPad は __CAB_FX を使わないので、演出の箱を見る
    if (w.__CAB_FX || fxOn || document.hidden) { if (cv && cv.style.opacity !== "0") { cv.style.opacity = "0"; cx.clearRect(0, 0, W, H); } return; }
    if (t - last < 33) return; last = t; // 30fps で十分
    if (cv && cv.style.opacity === "0") cv.style.opacity = "";
    if (cv && (cv.width !== Math.round(cv.clientWidth * Math.min(1.5, window.devicePixelRatio || 1)))) size();
    cx.clearRect(0, 0, W, H);
    for (const p of P) {
      p.ph += .04; p.x += p.vx + Math.sin(p.ph) * .4; p.y += p.vy; p.r += p.vr;
      if (p.y > H + 30) Object.assign(p, mk(false));
      cx.save(); cx.translate(p.x, p.y); cx.rotate(p.r); cx.scale(1, .75 + .25 * Math.sin(p.ph)); cx.globalAlpha = p.a;
      const g = cx.createLinearGradient(0, -p.s, 0, p.s); g.addColorStop(0, "#ffe6ea"); g.addColorStop(1, "#f09aaa"); cx.fillStyle = g;
      cx.beginPath(); cx.moveTo(0, p.s); cx.bezierCurveTo(p.s * .9, p.s * .3, p.s * .7, -p.s * .7, .15 * p.s, -p.s); cx.lineTo(0, -p.s * .75); cx.lineTo(-.15 * p.s, -p.s); cx.bezierCurveTo(-p.s * .7, -p.s * .7, -p.s * .9, p.s * .3, 0, p.s); cx.fill(); cx.restore();
    }
  };
  raf = requestAnimationFrame(loop);
}
function stop() {
  cancelAnimationFrame(raf); raf = 0; window.removeEventListener("resize", size);
  try { tint?.remove(); cv?.remove(); } catch { /* */ } P = [];
}
