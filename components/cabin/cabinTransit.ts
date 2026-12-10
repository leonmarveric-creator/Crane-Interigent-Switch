/**
 * 車内 iPad / お父さんのスマホ: お見送りで駅 (りんくうタウン・日根野) へ向かうとき「電車」ボタンを出す。
 *   押すと、ゲストのコンシェルジュと同じ「電車の案内」(public/cabin/transit/index.html) を画面いっぱいに重ねて開く。
 *   ‹ 戻る (案内の中) か ✕ (外側) で閉じて、元の画面 (到着の演出など) に戻る。到着の演出の上にも出す。
 *   りんくうタウンは関空方面、日根野は大阪方面を最初に出す (案内のページ側で決めている)。
 */
import type { GLang } from "@/lib/cabinGeo";

export interface TransitBtn { show(st: "rinku" | "hineno"): void; hide(): void; on(): boolean; lastActivity(): number }
const LBL: Record<GLang, string> = { ja: "電車の案内", zh: "列车信息", en: "Trains", ko: "열차 안내" };

export function createTransitBtn(c: { lang: () => GLang; canOpen: () => boolean; onChange: (on: boolean, visible: boolean) => void }): TransitBtn {
  let st: "rinku" | "hineno" | null = null, btn: HTMLButtonElement | null = null, ov: HTMLDivElement | null = null;
  let waitTimer = 0, lastActivity = 0;
  const css = () => { if (document.getElementById("trnBtnCss")) return; const s = document.createElement("style"); s.id = "trnBtnCss";
    s.textContent = `.trnBtn{position:fixed;left:calc(env(safe-area-inset-left,0px) + 12px);bottom:calc(env(safe-area-inset-bottom,0px) + 12px);z-index:2147483646;display:flex;align-items:center;gap:6px;padding:9px 14px;border-radius:99px;border:1px solid rgba(255,165,58,.75);background:rgba(6,12,20,.86);color:#ffd19a;font:700 13px -apple-system,"PingFang SC","Hiragino Sans",sans-serif;letter-spacing:.04em;box-shadow:0 0 14px rgba(255,165,58,.35);backdrop-filter:blur(8px);-webkit-backdrop-filter:blur(8px)}
@media (orientation: portrait){html.lite .trnBtn{bottom:calc(env(safe-area-inset-bottom,0px) + 20vh + 16px)}}
@media (orientation: landscape){html.lite .trnBtn{bottom:calc(env(safe-area-inset-bottom,0px) + 33vh + 16px)}}
.trnOv{position:fixed;inset:0;z-index:2147483647;background:#000}.trnOv iframe{position:absolute;inset:0;width:100%;height:100%;border:0}
.trnOv.waiting{background:transparent;pointer-events:none}.trnWait{position:absolute;top:calc(env(safe-area-inset-top,0px) + 12px);left:50%;transform:translateX(-50%);padding:10px 16px;border:1px solid #579ab0;border-radius:8px;background:rgba(2,15,25,.94);color:#d8efff;font:14px -apple-system,sans-serif;text-align:center}.trnOv.waiting .x{pointer-events:auto}.trnOv .x{z-index:1;position:absolute;right:calc(env(safe-area-inset-right,0px) + 10px);bottom:calc(env(safe-area-inset-bottom,0px) + 10px);width:44px;height:44px;border-radius:50%;border:1px solid rgba(159,233,255,.5);background:rgba(6,12,20,.85);color:#e9f6ff;font-size:18px}`;
    document.head.appendChild(s); };
  function close() { if (!ov) return; window.clearInterval(waitTimer); waitTimer = 0; window.removeEventListener("message", onMsg); try { const f = ov.querySelector("iframe"); Reflect.get(f?.contentWindow ?? {}, "__transitDispose")?.(); } catch { /* iframe may not have finished loading */ } ov.remove(); ov = null; c.onChange(false, false); }
  function onMsg(e: MessageEvent) { if (e.origin === location.origin && e.data?.transit === "close") close(); }
  const WAIT: Record<GLang, string> = { ja: "演出の終了を待っています…", en: "Waiting for the current presentation to finish…", zh: "正在等待当前演示结束…", ko: "현재 연출이 끝나기를 기다리는 중…" };
  function open() {
    if (!st || ov) return;
    lastActivity = Date.now();
    ov = document.createElement("div"); ov.className = "trnOv waiting";
    const message = document.createElement("div"); message.className = "trnWait"; message.textContent = WAIT[c.lang()] ?? WAIT.en; message.setAttribute("role", "status");
    const x = document.createElement("button"); x.className = "x"; x.textContent = "✕"; x.setAttribute("aria-label", "close"); x.onclick = close;
    ov.append(message, x); document.body.appendChild(ov); window.addEventListener("message", onMsg); c.onChange(true, false);
    const start = () => {
      if (!ov || !st || !c.canOpen()) return;
      window.clearInterval(waitTimer); waitTimer = 0; message.remove(); ov.className = "trnOv";
      const f = document.createElement("iframe"); f.addEventListener("load", () => { try { const d = f.contentDocument; const touch = () => { lastActivity = Date.now(); }; d?.addEventListener("pointerdown", touch, { passive: true }); d?.addEventListener("keydown", touch); } catch { /* iframe is no longer accessible */ } }); f.title = "Trains"; f.src = `/cabin/transit/index.html?st=${st}&lang=${c.lang()}&close=1&q=lite`;
      ov.appendChild(f); c.onChange(true, true);
    };
    start(); if (ov && !ov.querySelector("iframe")) waitTimer = window.setInterval(start, 500);
  }
  return {
    show(s) { st = s; css(); if (!btn) { btn = document.createElement("button"); btn.className = "trnBtn"; btn.onclick = open; document.body.appendChild(btn); } btn.textContent = `🚆 ${LBL[c.lang()] ?? LBL.en}`; },
    hide() { st = null; close(); btn?.remove(); btn = null; },
    on() { return !!ov; },
    lastActivity() { return lastActivity; },
  };
}
