/**
 * 演出を「限りなく落とさない」ための見張り (車内 iPad / お父さんの iPhone 共通)
 *   - 演出を始めたら「いま○○を流し中」と書いておき、ふつうに終われば消す。
 *     画面ごと落ちて読み直されたとき、その印が残っていれば「○○で落ちた」とわかるので、
 *     その演出だけ次から安全モード (safe=1: 画質 0.65 倍・光のにじみ無し) で流す (7 日で元に戻る)。
 *   - 演出を閉じるときは 3D (WebGL) と音をはっきり捨ててから iframe ごと消す (メモリを残さない)。
 */
import { fxLogCrash } from "./cabinFxLog";
const RUN = "cabFxRun", SAFE = "cabSafe", DAYS = 7;
type M = Record<string, number>;
const rd = (): M => { try { return JSON.parse(localStorage.getItem(SAFE) || "{}") || {}; } catch { return {}; } };
let inited = false;
export function fxMark(k: string) { try { const m = rd(); m[k] = Date.now(); localStorage.setItem(SAFE, JSON.stringify(m)); } catch { /* */ } }
export function fxSafe(k: string) { const t = rd()[k]; return !!t && Date.now() - t < DAYS * 864e5; }
export function fxSafeClear() { try { localStorage.removeItem(SAFE); } catch { /* */ } }
/** 前回、演出の途中で落ちていたら、その演出に安全モードの印をつける (アプリ起動時に 1 回) */
export function fxSafeInit() {
  if (inited || typeof window === "undefined") return; inited = true;
  try {
    const r = JSON.parse(localStorage.getItem(RUN) || "null") as { k: string; t: number } | null;
    if (r?.k && Date.now() - r.t < 20 * 60e3) { fxMark(r.k); fxLogCrash(r.k, r.t); }
    localStorage.removeItem(RUN);
  } catch { /* */ }
  window.addEventListener("pagehide", () => { try { localStorage.removeItem(RUN); } catch { /* */ } }); // ふつうに閉じた・読み直した → 落ちたのではない
}
export function fxRun(k: string | null) { try { if (k) localStorage.setItem(RUN, JSON.stringify({ k, t: Date.now() })); else localStorage.removeItem(RUN); } catch { /* */ } }
/** iframe の中の 3D と音を捨ててから消す */
export function freeFrame(f: HTMLIFrameElement | null, remove = true) {
  if (!f) return;
  try { (f.contentWindow as any)?.__cabFree?.(); } catch { /* */ }
  try { f.src = "about:blank"; } catch { /* */ }
  if (remove) setTimeout(() => { try { f.remove(); } catch { /* */ } }, 50);
}
