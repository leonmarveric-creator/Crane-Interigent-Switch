/**
 * 画面が真っ白になる (「Application error: a client-side exception has occurred」) の原因を残す。
 *   Next.js は、画面を描いている途中でプログラムの例外が起きると、画面全体を白い 1 行のエラーに差し替える (iPhone が落としたのとは別物)。
 *   app/driver/error.tsx・app/cabin/error.tsx がそれを受け止めて暗い画面のまま自動で立て直し、ここで「何が起きたか」を演出の記録 (cabFxLog → /api/cabin/fxlog) に残す。
 *   ゲストの名前などは入れない (エラーの文と、起きた場所の先頭だけ)。
 */
import { fxLogNote, fxLogSend } from "@/lib/cabinFxLog";
import { bbStart } from "@/lib/blackbox";
const left: Record<string, number> = { err: 5, js: 3, rej: 2 }; // 1 回開くごとの上限 (同じエラーで記録を埋めない)
export function reportErr(who: string, e: unknown, kind: "err" | "js" | "rej" = "err") {
  try {
    if ((left[kind] ?? 0) <= 0) return; left[kind]--;
    const er = e as { message?: unknown; stack?: unknown; digest?: unknown } | null;
    const msg = String(er?.message ?? e ?? "").slice(0, 140);
    const st = String(er?.stack ?? "").split("\n").filter((l) => !l.includes(msg.slice(0, 30)) || !msg).slice(0, 4).map((l) => l.trim().replace(/https?:\/\/[^/\s]+/g, "").replace(/\?[^:)\s]*/g, "").slice(0, 70)).join(" < ");
    fxLogNote(`${kind}_${who}`, `${msg}${er?.digest ? ` #${String(er.digest).slice(0, 12)}` : ""}${st ? ` @ ${st}` : ""}`.slice(0, 300));
    void fxLogSend();
  } catch { /* 記録できなくても何もしない */ }
}
/** 画面は白くならないが動きを止めるエラー (タイマー・ボタンの中の例外) も、少しだけ残す */
export function installErrLog(who: string) {
  if (typeof window === "undefined") return; const w = window as unknown as { __errLog?: number }; if (w.__errLog) return; w.__errLog = 1;
  try { bbStart(who); } catch { /* ブラックボックス (落ちた原因の記録)。いちばん外側の画面だけで動く */ }
  window.addEventListener("error", (ev) => { if (ev.error || ev.message) reportErr(who, ev.error ?? ev.message, "js"); });
  window.addEventListener("unhandledrejection", (ev) => { const m = String((ev.reason as { message?: unknown } | null)?.message ?? ev.reason ?? ""); if (/Load failed|Failed to fetch|NetworkError|aborted|AbortError|NotAllowedError/i.test(m)) return; reportErr(who, ev.reason, "rej"); }); // 電波切れ・音の自動再生の断りはふつうに起きるので残さない
}
/** 立て直しの回数 (同じ画面で 60 秒以内に何回エラーになったか)。繰り返すときは自動をやめて、ボタンだけにする */
export function errTries(key: string): number {
  try { const a = (JSON.parse(sessionStorage.getItem(key) || "[]") as number[]).filter((t) => Date.now() - t < 60000); const n = a.length; a.push(Date.now()); sessionStorage.setItem(key, JSON.stringify(a)); return n; } catch { return 0; }
}
