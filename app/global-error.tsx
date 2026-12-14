"use client";
/** いちばん外側で例外が起きたとき (ここまで来るのはまれ)。白い画面にせず、暗い画面と読み直しのボタンを出す */
export default function GlobalError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <html lang="ja">
      <body style={{ margin: 0, background: "#05060a" }}>
        <div style={{ position: "fixed", inset: 0, background: "#05060a", color: "#eaf7ff", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 18, fontFamily: "-apple-system,'Hiragino Sans',system-ui,sans-serif", textAlign: "center", padding: 24 }}>
          <div style={{ fontSize: 13, letterSpacing: ".34em", color: "#8fe6ff" }}>CRANE NEST · SYSTEM RECOVERY</div>
          <div style={{ fontSize: 18, fontWeight: 700 }}>読み直してください · Please reload · 请重新加载</div>
          <button onClick={() => { try { location.reload(); } catch { reset(); } }} style={{ minHeight: 56, padding: "0 28px", borderRadius: 99, border: "1px solid rgba(143,230,255,.6)", background: "#0d1a2e", color: "#eaf7ff", fontSize: 18, fontWeight: 700 }}>🔄 Reload</button>
        </div>
      </body>
    </html>
  );
}
