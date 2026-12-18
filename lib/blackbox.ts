/**
 * ブラックボックス (飛行機のフライトレコーダーと同じ考え方)。スマホ・iPad の「落ちた」の原因を調べるための記録。
 *   - 画面のいちばん外側 (HIROSHI DRIVE / 車内 iPad の画面) で、2 秒ごとに「いまの重さ」を残す:
 *       開いてからの秒数・見えているか・fps・止まった時間 (いちばん長いコマ落ち)・
 *       枠 (iframe) ごとの ページ名 / キャンバスの数と大きさ (メガピクセル = 3D の重さの目安) / 部品の数 / 鳴っている音 / 画像の大きさ
 *   - できごと (演出の始まり・終わり・ボタン・画面の切り替え・3D が消された・エラー) も時刻つきで残す
 *   - 直近 5 分ぶんをこの端末 (localStorage) に上書きで持つ。ふつうに閉じたら「きれいに終わった」印をつける
 *   - 次に開いたとき、その印が無ければ「落ちた」→ 落ちる直前 5 分の記録をまるごとサーバーへ (/api/cabin/bblog)
 *     ＋ 演出の記録 (fxlog) にも 1 行の要約を残す (設定の「📋 全部の端末の記録」で見える)
 *   ゲストの名前などは入れない (ページの名前・数・時刻だけ。ボタンは文字ではなく部品の名前)。
 *   何が起きても送迎は止めない (全部 try で囲む)。
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
import { APP_VER } from "@/lib/appVer";
import { fxLogNote, fxLogSend } from "@/lib/cabinFxLog";

let RING = "bbRing", EVT = "bbEvt", LIVE = "bbLive";
const PEND = "bbPend", EVERY = 2000, KEEP = 150, KEEPE = 120;
interface Fr { p: string; cv: number; px: number; dn: number; au?: number; im?: number; fps?: number; q?: string }
interface Smp { t: number; up: number; v: 0 | 1; fps: number; gap: number; px: number; cv: number; dn: number; fr: Fr[]; hp?: number; on?: 0 }
interface Ev { t: number; e: string }
interface Live { id: string; t: number; b: number; c?: 1; who: string; dev: string; nav: string }
export interface BbReport { id: string; who: string; dev: string; v: string; at: number; how: "fg" | "bg"; up: number; nav: string; seenAt: number; smp: Smp[]; ev: Ev[]; peak: { px: number; cv: number; dn: number; fr: number } }

const isTop = () => { try { return window.top === window; } catch { return false; } };
const dev = () => { try { const u = navigator.userAgent; const w = Math.round(screen.width * (devicePixelRatio || 1)), h = Math.round(screen.height * (devicePixelRatio || 1)); return `${/iPad/.test(u) || (/Macintosh/.test(u) && navigator.maxTouchPoints > 1) ? "iPad" : /iPhone/.test(u) ? "iPhone" : /Android/.test(u) ? "Android" : "PC"} ${Math.min(w, h)}x${Math.max(w, h)}`; } catch { return "?"; } };
const rdj = <T,>(k: string, d: T): T => { try { const v = JSON.parse(localStorage.getItem(k) || "null"); return v ?? d; } catch { return d; } };
const wrj = (k: string, v: unknown) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* いっぱいでも送迎は続ける */ } };
const pathOf = (w: Window) => { try { const l = w.location; return (l.pathname + (/[?&]phone=1/.test(l.search) ? "?phone" : "")).slice(0, 48); } catch { return "?"; } };

let smp: Smp[] = [], ev: Ev[] = [], bootAt = 0, live: Live | null = null, started = false;
/** できごとを 1 行残す (どの枠からでも呼べる。いちばん外側の画面にまとめる) */
export function bbMark(e: string) {
  try {
    const t: any = window.top as any;
    if (t && t !== window && typeof t.__BB === "function") { t.__BB(e); return; }
  } catch { /* 外側が読めない */ }
  push(e);
}
function push(e: string) { if (!started) return; ev.push({ t: Date.now(), e: String(e).slice(0, 90) }); if (ev.length > KEEPE) ev = ev.slice(-KEEPE); }

/* ---- コマの見張り (いちばん外側の fps と、いちばん長く止まった時間) ---- */
let fc = 0, fps = 0, ft = 0, lastF = 0, gap = 0;
function raf(t: number) { requestAnimationFrame(raf); fc++; if (lastF && t - lastF > gap && !document.hidden) gap = t - lastF; lastF = t; if (t - ft >= 1000) { fps = fc; fc = 0; ft = t; } }

/* ---- 枠ごとの重さ ---- */
const seen = new WeakSet<Document>();
function watchDoc(d: Document, p: string) {
  if (seen.has(d)) return; seen.add(d);
  try {
    // 3D (WebGL) を iPhone に消された = メモリが足りなくなってきた合図
    d.addEventListener("webglcontextlost", () => push(`⚠ 3D lost ${p}`), true);
    d.addEventListener("webglcontextrestored", () => push(`3D back ${p}`), true);
  } catch { /* */ }
}
function scan(w: Window, out: Fr[], depth: number) {
  if (depth > 3 || out.length > 8) return;
  let d: Document;
  try { d = w.document; if (!d) return; } catch { return; } // ほかのサイトの枠は読めない
  const p = pathOf(w); watchDoc(d, p);
  let cv = 0, px = 0, au = 0, im = 0;
  try { const cs = d.getElementsByTagName("canvas"); cv = cs.length; for (let i = 0; i < cs.length; i++) px += (cs[i].width || 0) * (cs[i].height || 0); } catch { /* */ }
  try { const ms = d.querySelectorAll("audio,video"); ms.forEach((m) => { if (!(m as HTMLMediaElement).paused) au++; }); } catch { /* */ }
  try { const is = d.images; for (let i = 0; i < is.length; i++) { const g = is[i]; if (g.complete) im += (g.naturalWidth || 0) * (g.naturalHeight || 0); } } catch { /* */ }
  let dn = 0; try { dn = d.getElementsByTagName("*").length; } catch { /* */ }
  const f: Fr = { p, cv, px: Math.round(px / 1e5) / 10, dn };
  if (au) f.au = au; if (im > 2e6) f.im = Math.round(im / 1e5) / 10;
  try { const ww: any = w; if (w !== window && typeof ww.__fps === "number") f.fps = Math.round(ww.__fps); if (ww.__HQ) f.q = String(ww.__HQ).slice(0, 6); if (ww.__SAFE) f.q = (f.q || "") + "+safe"; } catch { /* */ }
  out.push(f);
  try { for (let i = 0; i < w.frames.length; i++) scan(w.frames[i], out, depth + 1); } catch { /* */ }
}
function sample() {
  try {
    const now = Date.now(), vis = document.hidden ? 0 : 1;
    const s: Smp = { t: now, up: Math.round((now - bootAt) / 1000), v: vis as 0 | 1, fps, gap: Math.round(gap), px: 0, cv: 0, dn: 0, fr: [] };
    gap = 0;
    if (vis) { scan(window, s.fr, 0); for (const f of s.fr) { s.px += f.px; s.cv += f.cv; s.dn += f.dn; } s.px = Math.round(s.px * 10) / 10; }
    try { const m: any = (performance as any).memory; if (m?.usedJSHeapSize) s.hp = Math.round(m.usedJSHeapSize / 1e6); } catch { /* iPhone には無い */ }
    if (!navigator.onLine) s.on = 0;
    smp.push(s); if (smp.length > KEEP) smp = smp.slice(-KEEP);
    wrj(RING, smp); wrj(EVT, ev);
    if (live) { live.t = now; wrj(LIVE, live); }
  } catch { /* */ }
}

/* ---- 前回落ちていたら、サーバーへ ---- */
async function sendPend() {
  const a = rdj<BbReport[]>(PEND, []); if (!a.length) return;
  try {
    const r = await fetch("/api/cabin/bblog", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ reps: a.slice(-3) }) });
    if (r.ok) localStorage.removeItem(PEND);
  } catch { /* 次に開いたとき */ }
}
function checkPrev(who: string, nav: string) {
  const p = rdj<Live | null>(LIVE, null), s = rdj<Smp[]>(RING, []), e = rdj<Ev[]>(EVT, []);
  if (!p || p.c || Date.now() - p.t > 30 * 60e3) return;
  // 開いてすぐ (2 秒以内) に落ちたときは、重さの記録がまだ無い → できごとだけで残す
  const last: Smp = s[s.length - 1] ?? { t: p.t, up: Math.round((p.t - p.b) / 1000), v: 1, fps: 0, gap: 0, px: 0, cv: 0, dn: 0, fr: [] }, how: "fg" | "bg" = last.v ? "fg" : "bg";
  const peak = { px: 0, cv: 0, dn: 0, fr: 0 }; for (const x of s) { peak.px = Math.max(peak.px, x.px); peak.cv = Math.max(peak.cv, x.cv); peak.dn = Math.max(peak.dn, x.dn); peak.fr = Math.max(peak.fr, x.fr.length); }
  const rep: BbReport = { id: p.id, who: p.who, dev: p.dev, v: APP_VER, at: p.t, how, up: Math.round((p.t - p.b) / 1000), nav: `${p.nav}>${nav}`, seenAt: Date.now(), smp: s, ev: e, peak };
  const pend = rdj<BbReport[]>(PEND, []); pend.push(rep); wrj(PEND, pend.slice(-3));
  // 演出の記録にも 1 行 (どの画面で・どれだけ重かったか)
  const fr = last.fr.slice(1).map((f) => f.p.replace(/^\/(cabin\/)?/, "").replace(/\.html$/, "")).join(",");
  fxLogNote(`bb_${how}`, `${who} up${rep.up}s last:${last.px}Mpx cv${last.cv} dom${last.dn} fps${last.fps} gap${last.gap}ms peak:${peak.px}Mpx${fr ? ` [${fr}]` : ""} ${rep.nav}`.slice(0, 300));
}

/** 起動 (いちばん外側の画面で 1 回)。枠の中では、外側へできごとを送るだけ */
export function bbStart(who: string) {
  if (typeof window === "undefined" || started) return;
  if (!isTop()) return;
  started = true; bootAt = Date.now();
  RING += "_" + who; EVT += "_" + who; LIVE += "_" + who; // HIROSHI DRIVE と車内画面を同じ端末で開いても混ざらない
  try {
    let nav = "nav"; try { const n: any = performance.getEntriesByType("navigation")[0]; nav = n?.type === "reload" ? "reload" : n?.type === "back_forward" ? "back" : "nav"; } catch { /* */ }
    checkPrev(who, nav);
    smp = []; ev = [];
    live = { id: Math.random().toString(36).slice(2, 9), t: Date.now(), b: bootAt, who, dev: dev(), nav };
    wrj(LIVE, live); wrj(RING, []); wrj(EVT, []);
    (window as any).__BB = (e: string) => push(e);
    push(`open ${who} ${pathOf(window)} ${nav} v${APP_VER}`); wrj(EVT, ev);
    window.setTimeout(sample, 500); // 開いてすぐ落ちる場合に備えて、最初の 1 回は早めに
    requestAnimationFrame(raf);
    window.setInterval(sample, EVERY);
    document.addEventListener("visibilitychange", () => { push(document.hidden ? "hidden" : "visible"); sample(); });
    window.addEventListener("pagehide", (x) => { push(`pagehide${(x as PageTransitionEvent).persisted ? " (bfcache)" : ""}`); sample(); if (live) { live.c = 1; wrj(LIVE, live); } });
    window.addEventListener("pageshow", (x) => { if ((x as PageTransitionEvent).persisted && live) { delete live.c; push("pageshow (bfcache)"); wrj(LIVE, live); } });
    window.addEventListener("online", () => push("online")); window.addEventListener("offline", () => push("offline"));
    // ボタン (文字ではなく部品の名前だけ。ゲストの名前を残さない)
    document.addEventListener("click", (x) => { try { const b = (x.target as Element)?.closest?.("button,a,[role=button]"); if (!b) return; const c = (b.getAttribute("class") || "").split(/\s+/).filter(Boolean).slice(0, 2).join("."); push(`tap ${b.tagName.toLowerCase()}${c ? "." + c : ""}`); } catch { /* */ } }, true);
    window.setTimeout(() => { void sendPend(); void fxLogSend(); }, 6000);
  } catch { /* 記録できなくても送迎は続ける */ }
}
