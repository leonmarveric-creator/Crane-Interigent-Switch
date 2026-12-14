"use client";
/**
 * お父さんの送迎画面 (HIROSHI DRIVE) でプログラムの例外が起きたとき。
 *   何も置かないと Next.js が画面全体を「白い 1 行のエラー」に差し替えて、そのまま戻らない (＝ 画面が白くなって落ちたように見える)。
 *   ここで受け止めて: 暗い画面のまま → 記録を残す → 1 秒後に自動で読み直す (送迎はサーバーに残っているので続きから。音は「🔊 タップで続きから再開」で戻る)。
 */
import { useEffect, useState } from "react";
import { reportErr, errTries } from "@/lib/errLog";

export default function DriverError({ error }: { error: Error & { digest?: string }; reset: () => void }) {
  const [manual, setManual] = useState(false);
  useEffect(() => {
    reportErr("drv", error);
    if (errTries("drvErrTry") >= 3) { setManual(true); return; } // 続けて起きる → 自動はやめる
    const id = setTimeout(() => location.reload(), 1000);
    return () => clearTimeout(id);
  }, [error]);
  return (
    <div style={{ position: "fixed", inset: 0, zIndex: 2147483600, background: "#030713", color: "#8fe6ff", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 18, fontFamily: "-apple-system,'Hiragino Sans',system-ui,sans-serif", textAlign: "center", padding: 24 }}>
      <div style={{ fontSize: 13, letterSpacing: ".34em", opacity: 0.8 }}>HIROSHI DRIVE · SYSTEM RECOVERY</div>
      <div style={{ fontSize: 20, fontWeight: 700, color: "#eaf7ff" }}>{manual ? "画面を立て直せませんでした" : "画面を立て直しています…"}</div>
      <div style={{ fontSize: 14, color: "#9fc0e6" }}>送迎は続いています（読み直すと続きから）</div>
      <button onClick={() => location.reload()} style={{ minHeight: 60, padding: "0 30px", borderRadius: 99, border: 0, background: "linear-gradient(135deg,#8fe6ff,#3aa8ff)", color: "#02101a", fontSize: 19, fontWeight: 800 }}>🔄 タップで読み直す</button>
    </div>
  );
}
