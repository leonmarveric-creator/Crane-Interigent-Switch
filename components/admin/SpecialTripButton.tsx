"use client";

/**
 * 管理画面の「✿ スペシャル」ボタン (画面の左下に浮く)。
 *   押すと、いま動いているお迎えの送迎 (回送中も) が出る → 声の組を選ぶと、その送迎がスペシャルモード (夜桜) になる。
 *   お父さんのスマホ (HIROSHI DRIVE) の「✿ スペシャル」ボタンと同じ働き (/api/admin/special)。
 */
import { useCallback, useEffect, useState } from "react";

type Trip = { id: string; place: string; phase: "dead" | "guest"; sp: string | null; startedAt: string };
type SetOpt = { id: string; label: string };

export default function SpecialTripButton() {
  const [open, setOpen] = useState(false);
  const [trips, setTrips] = useState<Trip[] | null>(null);
  const [sets, setSets] = useState<SetOpt[]>([]);
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    try {
      const j = await fetch("/api/admin/special", { cache: "no-store" }).then((r) => r.json());
      if (j?.ok) { setTrips(j.trips ?? []); setSets(j.sets ?? []); } else setMsg("読み込めませんでした（" + (j?.error ?? "?") + "）");
    } catch { setMsg("読み込めませんでした（通信）"); }
  }, []);
  useEffect(() => { if (!open) return; void load(); const iv = setInterval(() => void load(), 8000); return () => clearInterval(iv); }, [open, load]);
  const choose = async (trip: string, sp: string | null) => {
    if (busy) return; setBusy(true); setMsg("");
    try {
      const j = await fetch("/api/admin/special", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ trip, sp }) }).then((r) => r.json());
      setMsg(j?.ok ? (sp ? "✿ スペシャルモード ON にしました。ゲストが乗ると車内の画面が夜桜になります" : "スペシャルモード OFF にしました") : "切り替えられませんでした（" + (j?.error ?? "?") + "）");
    } catch { setMsg("切り替えられませんでした（通信）"); }
    setBusy(false); void load();
  };
  const on = !!trips?.some((t) => t.sp);
  const hm = (s: string) => { const d = new Date(Date.parse(s) + 9 * 3600e3); return Number.isNaN(d.getTime()) ? "" : `${String(d.getUTCHours()).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")}`; };
  const btn: React.CSSProperties = { display: "block", width: "100%", minHeight: 48, margin: "6px 0 0", padding: "8px 12px", borderRadius: 12, border: "1px solid rgba(255,214,226,.45)", background: "rgba(255,255,255,.06)", color: "#fff", fontSize: 15, fontWeight: 700, textAlign: "left", cursor: "pointer" };
  return (
    <>
      <button onClick={() => setOpen((v) => !v)} style={{ position: "fixed", left: 14, bottom: "calc(84px + env(safe-area-inset-bottom))", zIndex: 9000, minHeight: 52, padding: "0 18px", borderRadius: 26, border: "1px solid rgba(255,214,226,.7)", background: on ? "linear-gradient(135deg,#ff9fbd,#c86a94)" : "linear-gradient(135deg,#1a1f5c,#0a0e2a)", color: "#fff", fontSize: 16, fontWeight: 800, boxShadow: "0 6px 24px rgba(0,0,0,.45)", cursor: "pointer" }}>
        ✿ スペシャル{on ? " ON" : ""}
      </button>
      {open && (
        <div style={{ position: "fixed", left: 14, bottom: "calc(146px + env(safe-area-inset-bottom))", zIndex: 9000, width: "min(360px, calc(100vw - 28px))", maxHeight: "60vh", overflowY: "auto", padding: 14, borderRadius: 18, border: "1px solid rgba(255,214,226,.5)", background: "linear-gradient(165deg,rgba(22,27,78,.98),rgba(8,10,38,.98))", color: "#f6eef2", boxShadow: "0 16px 50px rgba(0,0,0,.6)", fontSize: 14, lineHeight: 1.5 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}><b style={{ fontSize: 16 }}>✿ スペシャルモード（夜桜）</b><button onClick={() => setOpen(false)} style={{ width: 34, height: 34, borderRadius: 17, border: "1px solid rgba(255,255,255,.3)", background: "transparent", color: "#fff", cursor: "pointer" }}>✕</button></div>
          {trips === null ? <p style={{ margin: "10px 0 0", opacity: .8 }}>読み込み中…</p> : trips.length === 0 ? <p style={{ margin: "10px 0 0", opacity: .9 }}>いま動いているお迎えの送迎がありません。HIROSHI DRIVE でお迎えの送迎を始めると、ここに出ます。</p> : trips.map((t) => (
            <div key={t.id} style={{ marginTop: 12, paddingTop: 10, borderTop: "1px solid rgba(255,255,255,.14)" }}>
              <div><b>🚗 お迎え：{t.place}</b>　<span style={{ opacity: .75 }}>{hm(t.startedAt)} 開始・{t.phase === "dead" ? "回送中" : "ゲスト乗車中"}</span></div>
              <div style={{ marginTop: 2, color: t.sp ? "#ffd6e2" : "#9a97c0" }}>{t.sp ? `いま：ON（${sets.find((s) => s.id === t.sp)?.label ?? t.sp}）` : "いま：OFF"}</div>
              {sets.map((s) => <button key={s.id} disabled={busy} onClick={() => void choose(t.id, s.id)} style={{ ...btn, ...(t.sp === s.id ? { background: "rgba(255,159,189,.3)", borderColor: "#ffd6e2" } : {}) }}>✿ {s.label}</button>)}
              {t.sp && <button disabled={busy} onClick={() => void choose(t.id, null)} style={{ ...btn, borderColor: "rgba(255,255,255,.25)", fontWeight: 500 }}>OFF（ふつうの送迎に戻す）</button>}
            </div>
          ))}
          {msg && <p style={{ margin: "10px 0 0", color: "#ffe9a8" }}>{msg}</p>}
        </div>
      )}
    </>
  );
}
