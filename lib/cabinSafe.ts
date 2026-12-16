/**
 * 演出を「限りなく落とさない」ための見張り (車内 iPad / お父さんの iPhone 共通)
 *   - 演出を始めたら「いま○○を流し中」と書いておき、ふつうに終われば消す。
 *     画面ごと落ちて読み直されたとき、その印が残っていれば「○○で落ちた」とわかるので、
 *     その演出だけ次から安全モード (safe=1: 画質 0.65 倍・光のにじみ無し) で流す (7 日で元に戻る)。
 *   - 演出を閉じるときは 3D (WebGL) と音をはっきり捨ててから iframe ごと消す (メモリを残さない)。
 */
import { fxLogCrash, fxLogNote } from "./cabinFxLog";
const RUN = "cabFxRun", SAFE = "cabSafe", DAYS = 7;
type M = Record<string, number>;
const rd = (): M => { try { return JSON.parse(localStorage.getItem(SAFE) || "{}") || {}; } catch { return {}; } };
let inited = false;
export function fxMark(k: string) { try { const m = rd(); m[k] = Date.now(); localStorage.setItem(SAFE, JSON.stringify(m)); } catch { /* */ } }
export function fxSafe(k: string) { try { if ((window as any).__CAB_SAFEALL) return true; } catch { /* */ } const t = rd()[k]; return !!t && Date.now() - t < DAYS * 864e5; } // __CAB_SAFEALL = この送迎で 1 回落ちた → 残りの演出は全部 安全モード
export function fxSafeClear() { try { localStorage.removeItem(SAFE); } catch { /* */ } }
/** 前回、演出の途中で落ちていたら、その演出に安全モードの印をつける (アプリ起動時に 1 回) */
export function fxSafeInit() {
  if (inited || typeof window === "undefined") return; inited = true;
  aliveInit();
  try {
    const r = JSON.parse(localStorage.getItem(RUN) || "null") as { k: string; t: number } | null;
    // 送迎中の見張り (下の cabAlive) の印が残っていれば、記録はそちらでまとめて残す (同じ送迎の続きだと分かってから。二重に残さない)
    if (r?.k && Date.now() - r.t < 20 * 60e3) { fxMark(r.k); if (pending && !pending.c) pending.rt = r.t; else fxLogCrash(r.k, r.t); }
    localStorage.removeItem(RUN);
  } catch { /* */ }
  window.addEventListener("pagehide", () => { try { localStorage.removeItem(RUN); } catch { /* */ } }); // ふつうに閉じた・読み直した → 落ちたのではない
}
export function fxRun(k: string | null) {
  try { if (k) localStorage.setItem(RUN, JSON.stringify({ k, t: Date.now() })); else localStorage.removeItem(RUN); } catch { /* */ }
  if (k) { curFx = k; fxN++; fxEndAt = 0; } else curFx = null;
  try { const w = window as any; w.__CAB_FXN = fxN; if (!k) w.__CAB_FXEND = Date.now(); } catch { /* */ } // この画面で出した 3D の数・最後に閉じた時刻 (CabinApp: 作り直しの判断)
  stamp();
}
/** 演出を閉じ始めた (片づけ → 地図の描き直し の間に落ちたのか、演出の最中に落ちたのかを分ける) */
export function fxClosing() { if (curFx) { fxEndAt = Date.now(); stamp(); } }

/* ================= 送迎中ずっとの見張り =================
   前は「演出が出ている間に落ちた」ことしか分からなかった (地図だけの走行中・回送中・ほかのアプリから戻ったときに
   読み直されても記録に残らない)。送迎の間、4 秒ごとに「生きている印」(いつ・どの場面・画面は見えていたか) を残して、
   次に開いたとき同じ送迎の続きなら「どこで落ちたか」を演出の記録に残す:
     💥 画面が見えている最中に消えた = 落ちた (場面・開いてからの秒数・それまでに出した演出の数つき)
     💤 ほかのアプリ・画面オフの間に iPhone が片づけた (これは iPhone のふつうの動きで、演出のせいではない)
   スマホだけの送迎 (軽量) では、落ちた回数で残りの演出を守る (crashesIn → CabinApp):
     1 回目 → 残りの演出は全部 安全モード + 次の 3D まで 45 秒あける / 2 回目 → その送迎の残りは 3D の演出を出さない (地図・声・QR は続く) */
const ALIVE = "cabAlive", TRIPFX = "cabTripFx";
interface Alive { t: number; b: number; s: string; f?: 1; h?: 1; c?: 1; trip: string; n: number; e?: number; rt?: number }
export interface Death { how: "crash" | "bg"; scene: string; fx: boolean; up: number; n: number; trip: string; t: number; after: number | null }
const bootAt = Date.now();
let fxN = 0, curFx: string | null = null, fxEndAt = 0, aTrip = "", aScene: (() => string) | null = null, pending: Alive | null = null, death: Death | null = null, aInit = false;
function stamp(clean = false) {
  if (!aTrip || typeof window === "undefined") return;
  try {
    const a: Alive = { t: Date.now(), b: bootAt, s: curFx ?? aScene?.() ?? "map", trip: aTrip, n: fxN };
    if (curFx) { a.f = 1; if (fxEndAt) a.e = fxEndAt; }
    if (document.hidden) a.h = 1; if (clean) a.c = 1;
    localStorage.setItem(ALIVE, JSON.stringify(a));
  } catch { /* */ }
}
/** 起動時に 1 回: 前の印を読んでおく (判定は、同じ送迎の続きだと分かったとき = aliveTrip) */
export function aliveInit(scene?: () => string) {
  if (scene) aScene = scene;
  if (aInit || typeof window === "undefined") return; aInit = true;
  try { pending = JSON.parse(localStorage.getItem(ALIVE) || "null"); localStorage.removeItem(ALIVE); } catch { pending = null; }
  if (pending && (typeof pending.t !== "number" || typeof pending.trip !== "string")) pending = null;
  window.setInterval(() => stamp(), 4000);
  document.addEventListener("visibilitychange", () => stamp());
  window.addEventListener("pagehide", () => stamp(true)); // ふつうに閉じた・読み直した・枠ごと片づけた → 落ちたのではない
}
/** いまの送迎 (無ければ null)。同じ送迎の続きで開き直されたのなら、ここで「落ちた」を記録する */
export function aliveTrip(id: string | null): Death | null {
  if (typeof window === "undefined") return null;
  const was = aTrip; aTrip = id || "";
  if (!id) { if (was) { try { localStorage.removeItem(ALIVE); } catch { /* */ } } return null; }
  if (was === id) return death;
  const a = pending; pending = null;
  if (a && a.trip === id && !a.c) {
    const age = Date.now() - a.t, bg = !!a.h;
    if (bg ? age < 30 * 60e3 : age < 5 * 60e3) {
      const up = Math.max(0, Math.round((a.t - a.b) / 1000)), after = a.f && a.e ? Math.max(0, Math.round((a.t - a.e) / 1000)) : null;
      death = { how: bg ? "bg" : "crash", scene: a.s, fx: !!a.f, up, n: a.n || 0, trip: id, t: a.t, after };
      const x = `up${up}s fx${a.n || 0}${after != null ? ` end+${after}s` : a.f ? " mid" : ""}`;
      if (bg) fxLogNote(`bg_${a.s}`.slice(0, 40), x);
      else {
        fxLogCrash(a.f ? a.s : `rl_${a.s}`, a.f ? (a.rt ?? a.t) : a.t, x);
        try { const p = JSON.parse(localStorage.getItem(TRIPFX) || "null") as { trip: string; n: number } | null; localStorage.setItem(TRIPFX, JSON.stringify({ trip: id, n: (p && p.trip === id ? p.n : 0) + 1, t: Date.now() })); } catch { /* */ }
      }
    }
  }
  stamp();
  return death;
}
/** この送迎で (画面が見えている最中に) 落ちた回数 */
export function crashesIn(trip: string): number { try { const p = JSON.parse(localStorage.getItem(TRIPFX) || "null") as { trip: string; n: number } | null; return p && p.trip === trip ? Number(p.n) || 0 : 0; } catch { return 0; } }
/** iframe の中の 3D と音を捨ててから消す */
export function freeFrame(f: HTMLIFrameElement | null, remove = true) {
  if (!f) return;
  try { (f.contentWindow as any)?.__cabFree?.(); } catch { /* */ }
  try { f.src = "about:blank"; } catch { /* */ }
  if (remove) setTimeout(() => { try { f.remove(); } catch { /* */ } }, 50);
}
