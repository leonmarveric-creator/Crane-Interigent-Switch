"use client";
/**
 * 車内画面 (/cabin。iPad と、スマホだけのときの HIROSHI DRIVE の中の枠) でプログラムの例外が起きたとき。
 *   何も置かないと Next.js が画面全体を「白い 1 行のエラー」に差し替えて、そのまま戻らない (＝ 画面が白くなって落ちたように見える)。
 *   ここで受け止めて: 暗い画面のまま → 記録を残す → 1 秒後に自動で立て直す (送迎はサーバーの状態から続きに戻る。済んだ演出は繰り返さない)。
 *   スマホだけのときも、外側の HIROSHI DRIVE (音楽・声) は止まらない。
 */
import { useEffect, useState } from "react";
import { reportErr, errTries } from "@/lib/errLog";

export default function CabinError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const [manual, setManual] = useState(false);
  useEffect(() => {
    reportErr("cab", error);
    const n = errTries("cabErrTry");
    if (n >= 4) { setManual(true); return; } // 続けて起きる → 自動はやめる (ぐるぐる回さない)
    const id = setTimeout(() => { if (n >= 1 || error.digest) location.reload(); else reset(); }, 1000); // 1 回目は画面だけ作り直す。もう一度起きたら読み直す
    return () => clearTimeout(id);
  }, [error, reset]);
  return (
    <div style={{ position: "fixed", inset: 0, background: "#02060c", color: "#8fe6ff", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 18, fontFamily: "-apple-system,'Hiragino Sans',system-ui,sans-serif", textAlign: "center", padding: 24 }}>
      <div style={{ fontSize: 13, letterSpacing: ".34em", opacity: 0.8 }}>CRANE NEST · SYSTEM RECOVERY</div>
      <div style={{ fontSize: 20, fontWeight: 700, color: "#eaf7ff" }}>{manual ? "画面を立て直せませんでした" : "画面を立て直しています…"}</div>
      {manual && <button onClick={() => location.reload()} style={{ minHeight: 56, padding: "0 28px", borderRadius: 99, border: "1px solid rgba(143,230,255,.6)", background: "#0d1a2e", color: "#eaf7ff", fontSize: 18, fontWeight: 700 }}>🔄 タップで読み直す</button>}
    </div>
  );
}
