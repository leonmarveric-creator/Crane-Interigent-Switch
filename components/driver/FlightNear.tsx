"use client";
/**
 * ✈ 関空のまわり: 今、関空のまわり (約 220 km) を飛んでいる便の一覧 (/api/flight/near・ADS-B)。
 *   押すと、その便を ARRIVAL RADAR (FlightLive) で追跡する。便名がわからないとき・到着便の様子をざっと見たいとき用。
 *   関空に降りる便 (行き先 = 関空) を上に、近い順。
 */
import { useEffect, useState } from "react";
import { flightName, routeOf } from "@/lib/flightNames";
import { flightKey, type GuestTag } from "@/lib/arrivalStage";

type T = (s: string, v?: Record<string, string | number>) => string;
interface Near { cs: string; distKm: number; altFt: number | "ground"; gsKt: number; trk: number; route: string | null }

export default function FlightNear({ t, lang, onPick, onClose, guests = [] }: { t: T; lang: "zh" | "ja"; onPick: (cs: string) => void; onClose: () => void; guests?: GuestTag[] }) {
  const gOf = (cs: string) => guests.find((g) => g.no && g.no === flightKey(flightName(cs).no)) ?? null;
  const [list, setList] = useState<Near[] | null>(null), [err, setErr] = useState(""), [at, setAt] = useState(0);
  async function load() {
    setErr("");
    try {
      const j = await (await fetch("/api/flight/near", { cache: "no-store" })).json();
      if (!j.ok) { setErr(t("取得できませんでした")); return; }
      setList(j.list); setAt(j.at);
    } catch { setErr(t("通信できませんでした")); }
  }
  useEffect(() => { void load(); const id = setInterval(() => { if (!document.hidden) void load(); }, 20000); return () => clearInterval(id); // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const kind = (n: Near) => { const r = routeOf(n.route); if (r?.to.code === "KIX") return "in"; if (r?.from.code === "KIX") return "out"; return n.altFt === "ground" ? "gnd" : "pass"; };
  const sorted = (list ?? []).slice().sort((a, b) => Number(!!gOf(b.cs)) - Number(!!gOf(a.cs)) || Number(kind(b) === "in") - Number(kind(a) === "in") || a.distKm - b.distKm);
  const mine = guests.filter((g) => g.no);
  const hhmm = (ms: number) => new Date(ms + 9 * 3600e3).toISOString().slice(11, 16);

  return (
    <div className="fln" role="dialog" aria-label={t("関空のまわり")}>
      <style>{CSS}</style>
      <div className="fln-hd"><div><b>✈ {t("関空のまわり")}</b><small>{at ? `${t("更新")} ${hhmm(at)} · adsb.fi · ${t("20 秒ごと")}` : t("探しています…")}</small></div><button className="fln-x" onClick={onClose} aria-label="close">✕</button></div>
      {err ? <p className="fln-msg">{err}</p> : list && !list.length ? <p className="fln-msg">{t("今、まわりを飛んでいる便が見つかりません")}</p> : null}
      {mine.length ? (
        <div className="fln-g"><small>★ {t("お迎えのゲストの便")}</small>
          <div>{mine.map((g) => <button key={g.resId} onClick={() => onPick(g.no!)}><b>{g.no}</b><span>{g.label}</span><em>{g.when}</em></button>)}</div>
        </div>
      ) : null}
      <div className="fln-list">
        {sorted.map((n) => {
          const fn = flightName(n.cs), r = routeOf(n.route), k = kind(n), g = gOf(n.cs);
          return (
            <button key={n.cs} className={`fln-it ${k} ${g ? "me" : ""}`} onClick={() => onPick(n.cs)}>
              {g ? <span className="gs">★ {g.label} · {g.when}</span> : null}
              <span className="tg">{k === "in" ? t("関空に到着") : k === "out" ? t("関空から出発") : k === "gnd" ? t("地上") : t("通過")}</span>
              <b>{fn.no}</b><em>{fn.airline ? fn.airline[lang] : n.cs}</em>
              <span className="rt">{r ? `${r.from[lang]} → ${r.to[lang]}` : t("行き先不明")}</span>
              <span className="nums">{n.distKm} km · {n.altFt === "ground" ? t("地上") : `${Math.round((n.altFt * 0.3048) / 100) * 100} m`}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

const CSS = `
.fln{position:fixed;inset:0;z-index:4000;background:#04080f;color:#e8f4ff;display:flex;flex-direction:column;gap:8px;padding:calc(env(safe-area-inset-top,0px) + 10px) 12px calc(env(safe-area-inset-bottom,0px) + 10px);font-family:-apple-system,"PingFang SC","Hiragino Sans",sans-serif}
.fln-hd{display:flex;align-items:center;justify-content:space-between;gap:10px}
.fln-hd b{font-size:20px;letter-spacing:.04em;color:#6fe0ff}.fln-hd small{display:block;font-size:12px;color:#8fb3c9}
.fln-x{width:44px;height:44px;border-radius:50%;border:1px solid rgba(111,224,255,.4);background:rgba(111,224,255,.08);color:#e8f4ff;font-size:18px;flex:none}
.fln-msg{margin:0;padding:12px;border-radius:12px;background:rgba(255,255,255,.04);color:#c9dbe8;font-size:14px}
.fln-list{flex:1;overflow-y:auto;display:flex;flex-direction:column;gap:6px;-webkit-overflow-scrolling:touch}
.fln-it{display:grid;grid-template-columns:auto 1fr auto;grid-template-areas:"tg tg nums" "no al al" "rt rt rt";gap:2px 8px;text-align:left;padding:10px 12px;border-radius:12px;border:1px solid rgba(111,224,255,.2);background:rgba(111,224,255,.05);color:#e8f4ff;font:inherit}
.fln-it.in{border-color:rgba(255,212,138,.55);background:rgba(255,212,138,.08)}
.fln-it .tg{grid-area:tg;font-size:12px;font-weight:700;color:#8fb3c9}.fln-it.in .tg{color:#ffd48a}.fln-it.out .tg{color:#7dffc4}
.fln-it b{grid-area:no;font:700 20px ui-monospace,Menlo,monospace;letter-spacing:.04em}
.fln-it em{grid-area:al;font-style:normal;font-size:14px;color:#c9dbe8;align-self:center}
.fln-it .rt{grid-area:rt;font-size:14px;color:#bfe9ff}
.fln-it.me{border-color:#ffb020;background:rgba(255,176,32,.12);box-shadow:inset 0 0 0 1px #ffb020}
.fln-it .gs{grid-column:1/-1;font-size:14px;font-weight:800;color:#ffb020}
.fln-g{display:flex;flex-direction:column;gap:6px}.fln-g small{font-size:12px;font-weight:700;color:#ffb020}
.fln-g>div{display:flex;gap:6px;overflow-x:auto}
.fln-g button{flex:none;display:flex;flex-direction:column;align-items:flex-start;gap:1px;padding:8px 12px;border-radius:12px;border:1px solid rgba(255,176,32,.55);background:rgba(255,176,32,.1);color:#ffe2b0;font:inherit;text-align:left}
.fln-g b{font:700 17px ui-monospace,Menlo,monospace}.fln-g span{font-size:13px}.fln-g em{font-style:normal;font-size:12px;color:#c9b38a}
.fln-it .nums{grid-area:nums;font-size:13px;color:#6fe0ff;text-align:right;font-variant-numeric:tabular-nums}
`;
