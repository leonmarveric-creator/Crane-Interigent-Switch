/**
 * 車内 iPad のホログラム演出 (地図の枠の上に iframe で出す)。決まりごとは lib/cabinHolo.ts。
 *   ページ (public/cabin/holo/index.html) は音を鳴らさず「この声 / この効果音」と知らせてくるので、
 *   送迎画面の say / sfx (= お父さんの iPhone から。来ていなければ iPad から) で流す。
 */
import { fxSafeInit, fxRun, fxMark, fxSafe, freeFrame } from "@/lib/cabinSafe";
import { fxLogStart, fxLogEnd } from "@/lib/cabinFxLog";
import { HOLO_PAGE, HOLO2_PAGE, HOLO2_ROOMS, HOLO_LEN_MS, isHoloSfx, isHoloVoice, holoQs, type CabinHoloRoom } from "@/lib/cabinHolo";

export interface Holo { on(): boolean; start(o: { room: CabinHoloRoom; lang: string; ac: string; eta: number | null; theme?: string }): boolean; stop(): void; eta(min: number): void }

export function createHolo(c: { host: () => HTMLElement | null; say: (k: string) => void; sfx: (k: string) => void; beforeStart?: () => void; onEnd?: () => void }): Holo {
  let fr: HTMLIFrameElement | null = null, timers: ReturnType<typeof setTimeout>[] = [], opts: { room: CabinHoloRoom; lang: string; ac: string; eta: number | null; theme?: string } | null = null;
  const send = (m: Record<string, unknown>) => { try { fr?.contentWindow?.postMessage({ holo: 1, ...m }, location.origin); } catch { /* */ } };
  function onMsg(e: MessageEvent) {
    if (!fr || e.source !== fr.contentWindow || e.origin !== location.origin) return;
    const m = e.data; if (!m || m.holo !== 1) return;
    if (m.ready && opts) { send({ start: 1, ...opts }); fr.classList.add("on"); }
    else if (isHoloVoice(m.say)) c.say(m.say);
    else if (isHoloSfx(m.sfx)) c.sfx(m.sfx);
    else if (m.lost) { fxMark("holo"); stop("lost"); } // 3D が止まった → 閉じる (次から安全モード)
    else if (m.end) stop();
  }
  /** スマホ (軽量): ホログラムの間は、うしろの地図を描かない */
  function lite(on: boolean) { const w = window as any; if (!w.__CAB_LITE) return;
    // うしろの車内画面 (地図・HUD・歌詞・AI の絵) を本当に止める (到着の演出と同じ)。
    // 前は地図を見えなくするだけで、裏では描き続けていた → ホログラムの 3D と重なって iPhone 12 のメモリが足りず落ちていた
    w.__CAB_FX = on; w.__CAB_BG = on || !!w.__CAB_BGP || !!w.__CAB_RFX || !!w.__CAB_TRNV;
    try { if (window.parent !== window) window.parent.postMessage({ cab: 1, fx: on }, location.origin); } catch { /* ignore */ } document.documentElement.classList.toggle("holoon", on); setTimeout(() => document.documentElement.classList.toggle("holoon", on && !!fr), on ? 800 : 0); }
  function stop(how: "ok" | "lost" = "ok") {
    if (fr) fxLogEnd("holo", how);
    timers.forEach(clearTimeout); timers = []; window.removeEventListener("message", onMsg);
    const f = fr; fr = null; opts = null; if (!f) return;
    f.classList.remove("on"); fxRun(null); if ((window as any).__CAB_LITE) freeFrame(f); else setTimeout(() => freeFrame(f), 700); // ゆっくり消して、地図に戻る
    lite(false);
    c.onEnd?.();
  }
  function start(o: { room: CabinHoloRoom; lang: string; ac: string; eta: number | null; theme?: string; as?: string }) {
    const host = c.host(); if (!host || fr) return false;
    c.beforeStart?.();
    fxSafeInit(); opts = o; window.addEventListener("message", onMsg); fxRun("holo"); fxLogStart("holo", () => (fr?.contentWindow as Window | null) ?? null, { safe: fxSafe("holo") });
    fr = document.createElement("iframe"); fr.className = "holoFr"; fr.src = ((HOLO2_ROOMS as readonly string[]).includes(o.room) ? HOLO2_PAGE : HOLO_PAGE) /* 2 号館のお部屋は Crane Nest 2 版 */ + ((window as any).__CAB_HQ ? "?" + holoQs((window as any).__CAB_HQ).replace("q=lite&xs=1", "q=ul&xs=1") /* スマホ: 粒は少なめ (メモリを減らす)・画素 0.8 倍 */ + (fxSafe("holo") ? "&safe=1" : "") : (fxSafe("holo") ? "?safe=1" : "")); fr.title = "Crane Nest hologram";
    fr.setAttribute("aria-hidden", "true"); fr.tabIndex = -1;
    host.appendChild(fr); lite(true);
    timers.push(setTimeout(() => { if (fr && !fr.classList.contains("on")) stop(); }, 9000)); // 読み込めない (電波が無い) → やめる
    timers.push(setTimeout(stop, HOLO_LEN_MS + 9000)); // 念のため
    return true;
  }
  return { on: () => !!fr, start, stop, eta: (m) => send({ eta: m }) };
}
