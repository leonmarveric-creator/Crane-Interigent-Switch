/**
 * 演出ごとの記録 (実際の送迎で「どの演出のときにカクついたか・安全モードになったか・落ちたか」をあとで見る)
 *   - 演出が出ている間、1 秒に 1 回、演出のページの fps (__fps) を読む (無ければこの画面の fps)
 *   - 終わったら 1 行にまとめて、この端末 (localStorage) に残す → 送迎が終わったらサーバーへ送る (/api/cabin/fxlog)
 *   - 途中で画面ごと落ちたときは、次に開いたときに「落ちた」として残す (cabinSafe の印から)
 *   ゲストの名前などは入れない (演出の名前・時刻・fps・画質だけ)
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
import { APP_VER } from "@/lib/appVer";
export interface FxRec {
  k: string;          // 演出 (arrive2 / pickup / boost / depart / satlink / holo / drive …)
  t: number;          // 始まった時刻 (ms)
  s: number;          // 出ていた秒数
  fps: number;        // 平均 fps
  min: number;        // いちばん低かった 1 秒の fps
  slow: number;       // カクついた秒数 (上限の 6 割未満)
  cap: number;        // fps の上限 (60 / 30 = 軽量 / 24 = 超軽量)
  q?: string;         // 画質 (std / lite / ul)
  safe?: boolean;     // 安全モードで流した (前にこの演出で落ちた)
  end?: "ok" | "stall" | "lost" | "crash"; // ok = ふつうに終わった / stall = 固まったので閉じた / lost = 3D が消えた / crash = 画面ごと落ちた
  dev?: string;       // 端末 (iPhone / iPad …)
  trip?: string;      // 送迎の ID (同じ送迎の記録をまとめる)
  v?: string;         // 画面の版 (lib/appVer)
  x?: string;         // ひとこと (落ちたとき: 開いてからの秒数 up・それまでの演出の数 fx・演出を閉じてからの秒数 end+ / 最中 mid)
}
const KEY = "cabFxLog", SENT = "cabFxLogSent", MAX = 300;
const rd = (k = KEY): FxRec[] => { try { const a = JSON.parse(localStorage.getItem(k) || "[]"); return Array.isArray(a) ? a : []; } catch { return []; } };
const wr = (a: FxRec[]) => { try { localStorage.setItem(KEY, JSON.stringify(a.slice(-MAX))); } catch { /* */ } };
const dev = () => { try { const u = navigator.userAgent; const w = Math.round(screen.width * (devicePixelRatio || 1)), h = Math.round(screen.height * (devicePixelRatio || 1)); return `${/iPad/.test(u) || (/Macintosh/.test(u) && navigator.maxTouchPoints > 1) ? "iPad" : /iPhone/.test(u) ? "iPhone" : /Android/.test(u) ? "Android" : "PC"} ${Math.min(w, h)}x${Math.max(w, h)}`; } catch { return "?"; } };
let trip = "";
export function fxLogTrip(id: string | null) { trip = id || ""; }

interface Run { k: string; t0: number; n: number; sum: number; min: number; slow: number; cap: number; q?: string; safe?: boolean; iv: number; get: () => Window | null; raf: number; rn: number; rt: number; pf: number }
const runs = new Map<string, Run>();
/** 演出が始まった。get = 演出のページ (iframe の中) を返す (fps・画質を読む) */
export function fxLogStart(k: string, get: () => Window | null, o: { safe?: boolean } = {}) {
  if (typeof window === "undefined") return;
  fxLogEnd(k, "ok");
  const r: Run = { k, t0: Date.now(), n: 0, sum: 0, min: 99, slow: 0, cap: 60, safe: o.safe, iv: 0, get, raf: 0, rn: 0, rt: 0, pf: 0 };
  // この画面の fps (演出のページから読めないとき用)
  const loop = (t: number) => { r.raf = requestAnimationFrame(loop); r.rn++; if (t - r.rt >= 1000) { r.pf = r.rn; r.rn = 0; r.rt = t; } };
  r.raf = requestAnimationFrame(loop);
  const t0 = Date.now();
  r.iv = window.setInterval(() => {
    if (document.hidden || Date.now() - t0 < 3000) return; // 読み込み中の 3 秒は数えない
    let f: number | undefined, w: any = null;
    try { w = r.get(); f = w?.__fps; if (w?.__HQ) r.q = w.__HQ; if (w?.__XS) r.q = "xs"; if (w?.__SAFE) r.safe = true; } catch { /* */ }
    if (typeof f !== "number" || !(f >= 0)) f = r.pf;
    r.cap = r.q === "xs" ? 24 : r.q === "ul" ? 30 : 60;
    f = Math.min(f, 60);
    r.n++; r.sum += f; r.min = Math.min(r.min, f); if (f < r.cap * 0.6) r.slow++;
  }, 1000);
  runs.set(k, r);
  try { (window.top as any)?.__BB?.(`▶ ${k}${o.safe ? " safe" : ""}`); } catch { /* ブラックボックスへ */ }
}
/** 演出が終わった (how = ふつう / 固まった / 3D が消えた) */
export function fxLogEnd(k: string, how: "ok" | "stall" | "lost" = "ok") {
  const r = runs.get(k); if (!r) return;
  runs.delete(k); clearInterval(r.iv); cancelAnimationFrame(r.raf);
  const s = Math.round((Date.now() - r.t0) / 1000); if (s < 2 || (!r.n && how === "ok")) return; // すぐ消えた (読み込み中だけ) ものは残さない
  add({ k, t: r.t0, s, fps: r.n ? Math.round((r.sum / r.n) * 10) / 10 : 0, min: r.n ? r.min : 0, slow: r.slow, cap: r.cap, q: r.q, safe: r.safe || undefined, end: how });
}
/** 前回、演出の途中で画面ごと落ちていた (cabinSafe が起動時に見つけたとき) */
/** 一言の記録 (例: BOOST がなぜ終わったか)。k に中身を入れる (40 文字まで) */
export function fxLogNote(k: string, x?: string) { add({ k: k.slice(0, 40), t: Date.now(), s: 0, fps: 0, min: 0, slow: 0, cap: 0, ...(x ? { x: x.slice(0, 300) } : {}) }); }
export function fxLogCrash(k: string, at: number, x?: string) { add({ k: k.slice(0, 40), t: at, s: 0, fps: 0, min: 0, slow: 0, cap: 60, end: "crash", ...(x ? { x: x.slice(0, 60) } : {}) }); }
function add(x: FxRec) {
  try { (window.top as any)?.__BB?.(`${x.end === "crash" ? "💥" : x.s ? "■" : "•"} ${x.k}${x.s ? ` ${x.s}s ${x.fps}fps` : ""}${x.x ? " " + x.x : ""}`); } catch { /* ブラックボックスへ */ }
  // 画質: 超軽量（シネマ版）は中身が最軽量 (xs) と同じなので、記録では「cine」と分けて残す。落ちた記録は、落ちたときの画質 (前に開いていたときのもの)
  try { const W = window as any; if (x.end === "crash") { if (!x.q && W.__CAB_PREVQ) x.q = String(W.__CAB_PREVQ); } else if (W.__CAB_CINE && (!x.q || x.q === "xs")) x.q = "cine"; else if (!x.q && W.__CAB_HQ && x.s) x.q = String(W.__CAB_HQ); } catch { /* */ }
  const a = rd(); a.push({ ...x, dev: dev(), trip: trip || undefined, v: APP_VER } as FxRec); wr(a);
  // 送ったあとに、それより前の時刻の記録が足されることがある (演出の記録は「始まった時刻」で残すため)。送り漏れないように印を戻す (サーバーは同じものを 2 回入れない)
  try { const sent = Number(localStorage.getItem(SENT) || 0); if (sent && x.t <= sent) localStorage.setItem(SENT, String(x.t - 1)); } catch { /* */ }
}

export function fxLogRead(): FxRec[] { return rd(); }
export function fxLogClear() { try { localStorage.removeItem(KEY); localStorage.removeItem(SENT); } catch { /* */ } }
/** まだ送っていない記録をサーバーへ (送迎が終わったとき・起動したとき)。失敗したら次の機会に */
export async function fxLogSend() {
  if (typeof window === "undefined") return;
  const a = rd(); let sent = 0; try { sent = Number(localStorage.getItem(SENT) || 0); } catch { /* */ }
  const todo = a.filter((x) => x.t > sent || (x.end === "crash" && x.t >= sent));
  if (!todo.length) return;
  try {
    const r = await fetch("/api/cabin/fxlog", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ recs: todo }) });
    if (r.ok) localStorage.setItem(SENT, String(Math.max(...todo.map((x) => x.t))));
  } catch { /* */ }
}
/** 一覧の文字 (設定画面・コピー用)。k は cabinAirport の guard の名前など */
export function fxName(k: string): string {
  const [a, b] = [k.split("_")[0], k.split("_").slice(1).join("_")];
  const N: Record<string, string> = {
    arr2: "到着 (1号車)", arr: "到着", pk: b === "home" ? "お迎え・乗車" : "お迎え・接近", boost: "BOOST", dep: "出発", sat: "衛星リンク", welcome: "部屋紹介",
    holo: "部屋紹介 (ホログラム)", drive: "走行画面", cmp: "空港案内", room: b === "off" ? "お部屋 自動オフ" : "お部屋 オン",
    rl: "演出の外で落ちた", bg: "裏にある間に iPhone が片づけた", err: "白い画面になるエラー → 自動で立て直した", js: "プログラムのエラー", rej: "プログラムのエラー (非同期)",
  };
  if (a === "err" || a === "js" || a === "rej") return `${N[a]} (${b === "drv" ? "HIROSHI DRIVE" : b === "cab" ? "車内画面" : b})`;
  if (a === "rl" || a === "bg") return `${N[a]} (${({ map: "地図・走行中", dh: "回送中", idle: "待機中" } as Record<string, string>)[b] ?? fxName(b)})`;
  return (N[a] ?? k) + (b && !["pk", "room", "dep"].includes(a) ? ` · ${b}` : "");
}
export function fxLogText(a: FxRec[]): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return a.map((x) => {
    const d = new Date(x.t + 9 * 3600e3);
    if (/^(err|js|rej)_/.test(x.k)) return `${p(d.getUTCMonth() + 1)}/${p(d.getUTCDate())} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}  🧨 ${fxName(x.k)}  ${x.x ?? ""}  ${x.dev ?? ""} v${x.v ?? "?"}`;
    if (x.k.startsWith("bg_")) return `${p(d.getUTCMonth() + 1)}/${p(d.getUTCDate())} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}  💤 ${fxName(x.k)}${x.x ? `  [${x.x}]` : ""}  ${x.dev ?? ""}`;
    const st = x.end === "crash" ? `💥 落ちた${x.x ? ` [${x.x}]` : ""}` : x.end === "stall" ? "⚠ 固まったので閉じた" : x.end === "lost" ? "⚠ 3D が消えた" : x.slow > Math.max(3, x.s * 0.15) ? "△ カクつき" : "○";
    return `${p(d.getUTCMonth() + 1)}/${p(d.getUTCDate())} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}  ${fxName(x.k)}  ${st}` +
      (x.end === "crash" ? "" : `  ${x.s}秒 平均${x.fps}fps 最低${x.min} カクつき${x.slow}秒`) + `${x.q && x.q !== "std" ? ` 画質:${x.q}` : ""}${x.safe ? " 安全モード" : ""}  ${x.dev ?? ""}`;
  }).join("\n");
}
