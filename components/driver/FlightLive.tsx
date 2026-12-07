"use client";
/**
 * ✈ 便の「今どこ」(お父さんのスマホ)。予約カードの便名の横の 📍 / 送迎タブの便名検索から開く。
 *   以前作った ARRIVAL RADAR (lib/arrivalRadar.ts: 点の地球儀 → 近づくと関空中心のレーダー → TOUCHDOWN) に、
 *   /api/flight/live (ADS-B・無料) の本物の位置を 10 秒ごとに渡して動かす。まわりの便・使っている滑走路も一緒に。
 *   到着見込み・ターミナル (AeroDataBox) は予約の「確認」の結果を右上に出す (無いときは、ここで 1 回だけ確認できる)。
 *   着陸したあとは「降機 → 入国審査 → 荷物 → 税関 → 出口」のどこにいそうか (着陸からの時間で) と、出口に出てくる時刻の目安を出す。
 *   見えなくなったとき (海の上・着陸してゲートで発信を止めた) は、最後に見えた位置から「着陸した」「信号が途切れた・関空まで約○ km」を推定する (lib/flightGap.ts)。
 *   最後の位置はこのスマホ (localStorage) と、予約の flight_info.last (着陸のお知らせの Cron が残す) の新しいほう。
 *   送迎中ではなく、調べるときだけ開く画面 (閉じるとレーダーも更新も止める。30 分開いたままなら自動で止める)。
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
import { useEffect, useRef, useState } from "react";
import { jstTime, type FlightInfo } from "@/lib/driverLogic";
import { nearText } from "@/lib/flightNear";
import type { ArrivalRadar, Traffic } from "@/lib/arrivalRadar"; // レーダー本体は開いたときだけ読む (ふだんの送迎画面を軽く)
import { arrivalStage, isDomestic, flightKey, type StageKey, type GuestTag } from "@/lib/arrivalStage";
import { flightName } from "@/lib/flightNames";
import { gapGuess, newer, toLastSeen, type LastSeen } from "@/lib/flightGap";

type T = (s: string, v?: Record<string, string | number>) => string;
type UiLang = "zh" | "ja";

export interface LiveFlight {
  ok?: boolean; found: boolean; cs: string; src?: string; lat?: number; lon?: number; altFt?: number | null; ground?: boolean; gsKt?: number | null; track?: number | null; vrate?: number | null;
  type?: string | null; reg?: string | null; seenSec?: number | null; distKm?: number; etaMin?: number | null; near?: { k: string; dir: string; km: number }; phase?: string; at?: number;
  route?: string | null; traffic?: { cs: string; ll: [number, number]; altFt: number | "ground"; gsKt: number; trk: number }[];
}

let geoP: Promise<any> | null = null;
const loadGeo = () => (geoP ??= fetch("/cabin/radar/geo.json").then((r) => (r.ok ? r.json() : null)).catch(() => { geoP = null; return null; }));

export default function FlightLive({ no, info, t, lang, onClose, onLookup, pollMs = 10000, guests = [], onAssign }: {
  no: string; info?: FlightInfo | null; t: T; lang: UiLang; onClose: () => void; pollMs?: number;
  /** 今日・これからのお迎え (どのゲストの便か ★ を出す) と、この便を予約に登録する */
  guests?: GuestTag[]; onAssign?: (resId: string, flightNo: string) => Promise<void> | void;
  /** 到着見込みをここで確認 (AeroDataBox 1 回)。無ければボタンを出さない */
  onLookup?: () => Promise<FlightInfo | null>;
}) {
  const [v, setV] = useState<LiveFlight | null>(null);
  const [seen, setSeen] = useState(false); // 一度でも見えたか
  const [err, setErr] = useState("");
  const [fi, setFi] = useState<FlightInfo | null>(info ?? null), [fiBusy, setFiBusy] = useState(false);
  const radar = useRef<ArrivalRadar | null>(null), landed = useRef(false), au = useRef<HTMLAudioElement | null>(null);
  const [landedAt, setLandedAt] = useState<number | null>(info?.actual ? Date.parse(info.actual) : null); // 着陸した時刻 (ADS-B で見た・AeroDataBox の実績)
  const [ready, setReady] = useState(false), [rdErr, setRdErr] = useState(""); // レーダーが本当に出たか (部品が読めないと真っ黒になっていた)
  const [route, setRoute] = useState<string | null>(null), [now, setNow] = useState(Date.now()), [paused, setPaused] = useState(false);
  const opened = useRef(Date.now());
  // 最後に見えた位置 (このスマホに残したもの・予約に残っているもの の新しいほう)
  const lsKey = `flLast:${no.normalize("NFKC").toUpperCase().replace(/[^A-Z0-9]/g, "")}`;
  const [last, setLast] = useState<LastSeen | null>(() => { let mine: LastSeen | null = null; try { mine = JSON.parse(localStorage.getItem(lsKey) || "null"); } catch { /* */ } return newer(mine, info?.last ?? null); });
  const [landGuess, setLandGuess] = useState(false); // 着陸を「推定」で出しているか
  const lastRef = useRef(last); lastRef.current = last;
  const landedRef = useRef<number | null>(null); landedRef.current = landedAt; // load() から最新を読む

  async function load() {
    setErr("");
    try {
      const r = await fetch(`/api/flight/live?no=${encodeURIComponent(no)}&traffic=1`, { cache: "no-store" });
      const j: LiveFlight = await r.json();
      if (!j.ok) { setErr((j as any).error === "UNAUTHORIZED" ? t("ログインし直してください") : t("取得できませんでした")); return; }
      setV(j); if (j.route) setRoute(j.route);
      if (j.found && j.phase === "landed") setLandedAt((x) => x ?? Date.now());
      if (j.found && j.lat != null) { const ls = toLastSeen(j as any, j.at ?? Date.now()); if (ls) { lastRef.current = ls; setLast(ls); try { localStorage.setItem(lsKey, JSON.stringify(ls)); } catch { /* */ } } }
      if (!j.found) { // 見えない: 最後の位置から推定 (関空のすぐ近くで消えた → 着陸)
        const g = gapGuess(lastRef.current, Date.now());
        if (g?.kind === "landed" && landedRef.current == null) { landedRef.current = g.at; setLandedAt(g.at); setLandGuess(true); }
      }
      if (!j.found || j.lat == null || j.lon == null) return;
      setSeen(true);
      if (!radar.current) {
        let geo: any = null, M: typeof import("@/lib/arrivalRadar") | null = null;
        try { [geo, M] = await Promise.all([loadGeo(), import("@/lib/arrivalRadar")]); } catch { /* 下で知らせる */ }
        if (radar.current) return;
        if (!geo || !M) { setRdErr(!geo ? t("レーダーの地図（/cabin/radar/geo.json）を読み込めませんでした") : t("レーダーを読み込めませんでした")); return; }
        const { arrivalRadar, detectRunway } = M;
        const tr: Traffic[] = (j.traffic ?? []).map((x) => ({ cs: x.cs, ll: x.ll, altFt: x.altFt, gsKt: x.gsKt, trk: x.trk }));
        radar.current = arrivalRadar({
          flight: j.cs, route: j.route ?? null, from: { code: "LIVE", name: "", ll: [j.lat, j.lon] }, terminal: info?.terminal ?? null, lang, geo, live: true,
          rwy: detectRunway(tr.map((x) => ({ ll: x.ll, altFt: x.altFt, gsKt: x.gsKt, trk: x.trk }))) ?? "24",
          voice: (k) => new Promise<void>((res) => { try { au.current?.pause(); const a = new Audio(`/cabin/radar/${k}.mp3`); au.current = a; a.onended = () => res(); a.onerror = () => res(); void a.play().catch(() => res()); } catch { res(); } }),
        });
      }
      const rd = radar.current; if (!rd) return; setReady(true); setRdErr("");
      rd.update({ ll: [j.lat, j.lon], altFt: j.ground ? 0 : j.altFt ?? 0, gsKt: j.gsKt ?? 0, vs: j.vrate ?? undefined, trk: j.track ?? undefined } as any);
      if (j.traffic) rd.traffic(j.traffic.filter((x) => x.cs !== j.cs).map((x) => ({ cs: x.cs, ll: x.ll, altFt: x.altFt, gsKt: x.gsKt, trk: x.trk })));
      if (j.phase === "landed" && !landed.current) { landed.current = true; rd.landed(); }
    } catch { setErr(t("通信できませんでした")); }
  }
  useEffect(() => {
    opened.current = Date.now(); setPaused(false);
    void load(); const id = setInterval(() => {
      setNow(Date.now());
      if (Date.now() - opened.current > 30 * 60000) { setPaused(true); return; } // 開きっぱなし対策: 30 分で更新を止める (↻ で再開)
      if (!document.hidden) void load();
    }, pollMs);
    return () => { clearInterval(id); radar.current?.stop(); radar.current = null; try { au.current?.pause(); } catch { /* */ } };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [no]);

  const expTime = fi?.actual ? jstTime(fi.actual) : fi?.expected ? jstTime(fi.expected) : fi?.scheduled ? jstTime(fi.scheduled) : null;
  const late = (fi?.delayMin ?? 0) >= 15;
  const showRadar = seen && ready; // 位置が取れて、レーダーも出たときだけ (出ないときは説明を出す)
  // どのゲストの便か
  const iata = flightKey(flightName(no).no);
  const [assigned, setAssigned] = useState<string | null>(null), [pick, setPick] = useState(false);
  const mine = guests.find((g) => g.resId === assigned) ?? guests.find((g) => g.no === iata) ?? null;
  const guestEl = mine ? <span className="flr-chip g">★ {mine.label} · {mine.when}</span>
    : onAssign && guests.length ? (pick ? (
      <div className="flr-pick"><small>{t("{f} を登録する予約", { f: iata })}</small>
        {guests.map((g) => <button key={g.resId} onClick={async () => { await onAssign(g.resId, iata); setAssigned(g.resId); setPick(false); }}><b>{g.label}</b><span>{g.when}{g.no ? ` · ${t("今の便")} ${g.no}` : ` · ${t("便名なし")}`}</span></button>)}
        <button className="c" onClick={() => setPick(false)}>{t("やめる")}</button>
      </div>
    ) : <button className="flr-chip btn" onClick={() => setPick(true)}>＋ {t("この便を予約に登録")}</button>) : null;
  // 着陸のあと: どの段階っぽいか
  const lAt = landedAt ?? (fi?.actual ? Date.parse(fi.actual) : null);
  const st = lAt ? arrivalStage(lAt, now, isDomestic(route)) : null;
  const SN: Record<StageKey, string> = { taxi: t("降機"), imm: t("入国審査"), bag: t("荷物"), cus: t("税関"), out: t("出口") };
  const stageEl = st ? (
    <div className="flr-st">
      <div className="h">🛬 {t("着陸")} {jstTime(lAt!)}{landGuess ? `（${t("推定")}）` : ""} · {t("{n}分前", { n: Math.floor(st.minSince) })}</div>
      <div className="steps">{st.steps.map((k, i) => <span key={k} className={i < st.idx ? "d" : i === st.idx ? "c" : ""}>{i < st.idx ? "✓ " : i === st.idx ? "▶ " : ""}{SN[k]}</span>)}</div>
      <div className="x">{st.idx >= st.steps.length - 1 ? t("そろそろ出てくるころです") : t("出口の目安 {a}〜{b}", { a: jstTime(st.exitFrom), b: jstTime(st.exitTo) })}</div>
      <small>{t("着陸からの時間での目安（混み具合で前後します）")}</small>
    </div>
  ) : null;

  // 見えないけれど前に見えていた → 推定 (着陸のときは上の stageEl が出る)
  const gap = v && !v.found ? gapGuess(last, now) : null;
  const where = last?.near ? nearText(last.near, lang) : "";
  const gapEl = gap?.kind === "lost" ? (
    <div className="flr-st gap">
      <div className="h">📡 {t("信号が途切れています")}</div>
      <div className="g1">{t("最後に見えたのは {n} 分前", { n: gap.minAgo })}{where ? ` · ${where}` : ""}</div>
      {gap.overdue
        ? <div className="x">{t("もう着陸しているかもしれません（見込み {a} ごろ）", { a: jstTime(gap.estLand) })}</div>
        : <div className="x">{t("推定：関空まで約 {k} km・着陸 {a} ごろ", { k: gap.estKm, a: jstTime(gap.estLand) })}</div>}
      <small>{t("海の上などで受信できないと見えなくなります。陸に近づくとまた見えます")}</small>
    </div>
  ) : null;

  return (
    <>
      <style>{CSS}</style>
      <div className={`flr ${showRadar ? "on" : ""}`} role="dialog" aria-label={`✈ ${no}`}>
      {!showRadar && (
        <div className="flr-wait">
          <b>✈ {no}</b>
          {stageEl ?? gapEl ?? <p>{!v ? t("探しています…") : rdErr || err || (v.found ? t("レーダーを準備しています…") : t("まだ出発していないか、受信できない場所にいます。出発のあとに、もう一度見てください"))}</p>}
          {v && (!v.found || rdErr) ? <button onClick={() => { geoP = null; void load(); }}>↻ {t("更新")}</button> : null}
        </div>
      )}
      </div>
      {/* ボタン類はレーダー (.ar) の上に出すので、外の箱 (.flr) の外に置く */}
      <div className="flr-side">
        <button className="flr-x" onClick={onClose} aria-label="close">✕</button>
        {guestEl}
        {v?.found && v.near && v.phase !== "landed" ? <span className="flr-chip">📍 {nearText(v.near, lang)}</span> : null}
        {v && !v.found && seen && !gap ? <span className="flr-chip w">{t("今は見えません")}</span> : null}
        {showRadar && !stageEl ? gapEl : null}
        {fi ? (
          <span className={`flr-chip ${late ? "w" : ""}`}>{t("到着見込み")} {expTime ?? "—"}{fi.terminal ? ` · T${fi.terminal}` : ""}{fi.gate ? ` · ${t("ゲート")} ${fi.gate}` : ""}{late ? ` · ${t("{n}分遅れ", { n: fi.delayMin ?? 0 })}` : ""}</span>
        ) : onLookup ? (
          <button className="flr-chip btn" disabled={fiBusy} onClick={async () => { setFiBusy(true); try { setFi(await onLookup()); } finally { setFiBusy(false); } }}>{fiBusy ? "…" : t("到着見込み・ターミナルも確認する（1 回分）")}</button>
        ) : null}
        {showRadar && stageEl}
        {paused ? <button className="flr-chip btn" onClick={() => { opened.current = Date.now(); setPaused(false); void load(); }}>⏸ {t("30 分たったので更新を止めました")} · ↻</button> : null}
      </div>
    </>
  );
}

/* レーダー (.ar) は z-index 2147483600。ボタン類はその上 */
const CSS = `
.flr{position:fixed;inset:0;z-index:2147483590;background:#02060c;color:#e8f8ff;font-family:-apple-system,"PingFang SC","Hiragino Sans",sans-serif}
.flr-wait{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px;padding:24px;text-align:center}
.flr-wait b{font:700 28px ui-monospace,Menlo,monospace;letter-spacing:.08em;color:#6fe0ff}
.flr-wait p{margin:0;max-width:320px;font-size:15px;line-height:1.6;color:#bfe9ff}
.flr-wait button{min-height:44px;padding:0 18px;border-radius:12px;border:1px solid rgba(111,224,255,.5);background:rgba(111,224,255,.12);color:#fff;font-size:15px}
.flr-side{position:fixed;z-index:2147483620;right:calc(env(safe-area-inset-right,0px) + 10px);top:calc(env(safe-area-inset-top,0px) + 10px);display:flex;flex-direction:column;align-items:flex-end;gap:6px;max-width:min(62vw,340px);pointer-events:none}
.flr-side>*{pointer-events:auto}
.flr-x{width:44px;height:44px;border-radius:50%;border:1px solid rgba(111,224,255,.45);background:rgba(2,10,18,.75);color:#e8f8ff;font-size:18px;backdrop-filter:blur(6px)}
.flr-chip{font-size:13px;line-height:1.35;font-weight:700;padding:7px 11px;border-radius:12px;border:1px solid rgba(111,224,255,.35);background:rgba(2,10,18,.78);color:#ffd48a;text-align:right;backdrop-filter:blur(6px)}
.flr-chip.w{color:#ff9b8a}.flr-chip.g{color:#ffb020;border-color:#ffb020;background:rgba(40,26,4,.85);font-size:14px}
.flr-pick{display:flex;flex-direction:column;gap:5px;padding:10px;border-radius:14px;border:1px solid rgba(255,176,32,.55);background:rgba(16,12,4,.92);backdrop-filter:blur(6px);min-width:230px}
.flr-pick small{font-size:12px;font-weight:700;color:#ffb020}
.flr-pick button{display:flex;flex-direction:column;align-items:flex-start;padding:8px 10px;border-radius:10px;border:1px solid rgba(255,176,32,.35);background:rgba(255,176,32,.08);color:#ffe2b0;font:inherit;text-align:left;min-height:44px}
.flr-pick button b{font-size:14px}.flr-pick button span{font-size:12px;color:#c9b38a}.flr-pick button.c{align-items:center;color:#8fb3c9;border-color:rgba(255,255,255,.15);background:transparent}.flr-chip.ok{color:#7dffc4;font-weight:600}
.flr-chip.btn{min-height:40px;color:#ffd48a;border-color:rgba(255,212,138,.5)}
.flr-st{pointer-events:auto;text-align:left;padding:10px 12px;border-radius:14px;border:1px solid rgba(125,255,196,.45);background:rgba(2,14,12,.85);backdrop-filter:blur(6px);max-width:340px}
.flr-wait .flr-st{max-width:360px;width:100%}
.flr-st .h{font-size:14px;font-weight:800;color:#7dffc4}
.flr-st .steps{display:flex;flex-wrap:wrap;gap:4px;margin:8px 0}
.flr-st .steps span{font-size:13px;padding:4px 8px;border-radius:99px;border:1px solid rgba(255,255,255,.15);color:#8fb3c9}
.flr-st .steps span.d{color:#7dffc4;border-color:rgba(125,255,196,.35)}
.flr-st .steps span.c{color:#04201a;background:#7dffc4;border-color:#7dffc4;font-weight:800}
.flr-st .x{font-size:16px;font-weight:800;color:#ffd48a}
.flr-st small{display:block;margin-top:4px;font-size:11px;color:#8fb3c9}
.flr-st.gap{border-color:rgba(255,212,138,.45);background:rgba(18,12,2,.85)}.flr-st.gap .h{color:#ffd48a}
.flr-st .g1{font-size:13px;color:#cfe3f2;margin:6px 0}
`;
