"use client";

/** HIROSHI DRIVE のお迎えカード: 「🛂 登録 1 / 3 · 林雨：赤ちゃん扱い  − ＋」
 *  来る人数がちがうときは ＋／− で直す (車内の WELCOME とゲストのスマホの「あと◯人」も同じ人数を使う)。
 *  読めないときは何も出さない (カードの他の部分に影響しない)。 */
import { useCallback, useEffect, useState } from "react";
import { driverParty, driverPartyAdj, type PartyView } from "@/app/driver/partyActions";
import type { T } from "@/lib/driverI18n";

export default function PartyLine({ resId, t }: { resId: string; t: T }) {
  const [p, setP] = useState<PartyView | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const load = useCallback(() => { driverParty(resId).then((v) => { if (v.ok) setP(v); }).catch(() => {}); }, [resId]);
  useEffect(() => { load(); const id = setInterval(load, 30000); return () => clearInterval(id); }, [load]);
  if (!p) return null;
  const adj = async (d: 1 | -1) => {
    if (busy) return; setBusy(true); setMsg("");
    const v = await driverPartyAdj(resId, d).catch(() => null);
    setBusy(false);
    if (v?.ok) setP(v); else setMsg(t("変更できませんでした"));
  };
  const infants = p.people.filter((x) => x.k === "i").map((x) => x.n.split(/\s+/)[0]);
  const ok = p.done && p.expected != null;
  const box: React.CSSProperties = { display: "flex", alignItems: "center", gap: 8, margin: "6px 0", padding: "7px 10px", borderRadius: 10, fontSize: 13, background: ok ? "rgba(16,185,129,.14)" : "rgba(255,255,255,.06)", border: `1px solid ${ok ? "rgba(16,185,129,.5)" : "rgba(255,255,255,.14)"}` };
  const btn: React.CSSProperties = { width: 34, height: 30, borderRadius: 8, border: "1px solid rgba(255,255,255,.25)", background: "rgba(255,255,255,.08)", color: "inherit", fontSize: 18, lineHeight: "26px", opacity: busy ? 0.5 : 1 };
  return (
    <div>
      <div style={box}>
        <span style={{ flex: 1, minWidth: 0 }}>
          🛂 {p.expected != null ? <b>{t("登録 {a} / {b}", { a: p.count, b: p.expected })}{ok ? " ✓" : ""}</b> : <b>{t("登録 {a} 人", { a: p.count })}</b>}
          {p.expected == null ? <small style={{ opacity: 0.7 }}> · {t("人数不明")}</small> : p.source === "driver" ? <small style={{ opacity: 0.7 }}> · {t("手で変更")}</small> : null}
          {infants.length ? <small style={{ opacity: 0.85 }}> · {infants.join("・")}{t("：赤ちゃん扱い")}</small> : null}
        </span>
        <button type="button" style={btn} onClick={() => adj(-1)} aria-label="-1">−</button>
        <button type="button" style={btn} onClick={() => adj(1)} aria-label="+1">＋</button>
      </div>
      {msg ? <div style={{ fontSize: 11, opacity: 0.75, margin: "-2px 0 4px 4px" }}>{msg}</div> : null}
    </div>
  );
}
