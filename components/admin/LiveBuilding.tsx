"use client";

/**
 * 管理画面「LIVE」: 建物のホログラムで、どの部屋の明かり・エアコンがついているかを見る (今日タブのいちばん上に 1 枠)。
 *   - 状態は /api/admin/live (データベースを読むだけ。SwitchBot への問い合わせはしない) を、見えている間だけ 20 秒ごとに
 *   - 空室なのについている部屋は赤く点滅 (「つけっぱなし」)
 *   - ホログラム本体は public/holo/building.html (音なし)。閉じておくこともできる
 */
import { roomHudFx2 } from "@/lib/roomHudFx2";
import { useCallback, useEffect, useRef, useState } from "react";
import type { AdminLang } from "@/lib/adminI18n";
import type { Part, RoomLive } from "@/lib/buildingState";
import GuestBadge from "@/components/admin/GuestBadge";
import { roomPowerFx } from "@/lib/roomPowerFx";

/** public/holo/building.html の版 (building.js を作り直したら合わせる) */
export const BUILDING_V = "418ef50b8e";
/** public/holo/building2.html (Crane Nest 2) の版。作り直したら合わせる */
export const BUILDING2_V = "cn2-2";
const POLL_MS = 20000;
/** 便槽 (地下) は 1 日ごとにしか変わらないので 5 分ごと */
const TANK_MS = 300000;
interface TankLive { pct: number; liters: number; cap: number; status: "safe" | "caution" | "alert"; caution: number; alert: number; smell: number; days: number | null }

const TX: Record<AdminLang, Record<string, string>> = {
  ja: { title: "LIVE · 建物の今の状態", hide: "閉じる", show: "ひらく", ceil: "天井", wa: "和の灯り", ac: "エアコン", galaxy: "ギャラクシー", nest: "NEST", stay: "宿泊中", soon: "到着予定", vacant: "空室", alert: "空室なのについています", off: "すべて OFF", none: "記録なし", hookOn: "SwitchBot の知らせ: 受信中", hookOff: "SwitchBot の知らせを登録", hookSql: "SQL（migration_device_state.sql）を実行してください", hookOther: "このアカウントには別の URL が登録済みです（上書きしません）", hookDone: "登録しました", hookFail: "登録できませんでした", tank: "便槽", tankDays: "警告まで約 {d} 日", note: "天井・エアコンは赤外線リモコンなので「最後に送った操作」です。和の灯りなどは SwitchBot の知らせで、壁スイッチやアプリでの変更も反映されます。", cool: "冷房", heat: "暖房", on: "ON", ago: "前" },
  en: { title: "LIVE · Building now", hide: "Hide", show: "Show", ceil: "Ceiling", wa: "Wa light", ac: "AC", galaxy: "Galaxy", nest: "NEST", stay: "Staying", soon: "Arriving", vacant: "Vacant", alert: "On in a vacant room", off: "All off", none: "No record", hookOn: "SwitchBot updates: receiving", hookOff: "Register SwitchBot updates", hookSql: "Run the SQL (migration_device_state.sql)", hookOther: "Another URL is already registered for this account (not overwritten)", hookDone: "Registered", hookFail: "Could not register", tank: "Tank", tankDays: "~{d} days to alert", note: "Ceiling and AC are IR remotes, so this is the last command sent. Wa light etc. come from SwitchBot updates, including wall-switch and app changes.", cool: "Cool", heat: "Heat", on: "ON", ago: "ago" },
  zh: { title: "LIVE · 建筑当前状态", hide: "收起", show: "展开", ceil: "顶灯", wa: "和风灯", ac: "空调", galaxy: "星空灯", nest: "NEST", stay: "入住中", soon: "即将到达", vacant: "空房", alert: "空房但设备开着", off: "全部关闭", none: "无记录", hookOn: "SwitchBot 通知：接收中", hookOff: "登记 SwitchBot 通知", hookSql: "请执行 SQL（migration_device_state.sql）", hookOther: "该账号已登记其他 URL（不覆盖）", hookDone: "已登记", hookFail: "登记失败", tank: "便槽", tankDays: "约 {d} 天到警戒", note: "顶灯和空调是红外遥控，显示的是最后发送的操作。和风灯等来自 SwitchBot 通知，墙上开关或 App 的变更也会反映。", cool: "制冷", heat: "制热", on: "开", ago: "前" },
};
/** 光目覚まし (これから鳴るもの): 札と一覧の言葉 */
const WKX: Record<AdminLang, { head: string; today: string; tmr: string; auto: string; edited: string; guest: string; dep: string }> = {
  ja: { head: "WAKE LIGHT · これからの光目覚まし", today: "今日", tmr: "明朝", auto: "自動", edited: "自動・時間変更", guest: "ゲスト", dep: "送迎 {t} 出発" },
  en: { head: "WAKE LIGHT · upcoming", today: "Today", tmr: "Tomorrow", auto: "auto", edited: "auto · changed", guest: "guest", dep: "pickup {t}" },
  zh: { head: "WAKE LIGHT · 即将响起的光唤醒", today: "今天", tmr: "明早", auto: "自动", edited: "自动 · 已改时间", guest: "客人", dep: "接送 {t} 出发" },
};
const jstHm = (iso: string) => new Date(iso).toLocaleTimeString("ja-JP", { timeZone: "Asia/Tokyo", hour: "2-digit", minute: "2-digit" });
const jstYmd = (ms: number) => new Date(ms + 9 * 3600e3).toISOString().slice(0, 10);
/** 「明朝 06:10」「今日 22:00」「12/27 07:00」 */
export function wakeWhen(iso: string, w: { today: string; tmr: string }): string {
  const t = Date.parse(iso), d = jstYmd(t);
  if (d === jstYmd(Date.now())) return `${w.today} ${jstHm(iso)}`;
  if (d === jstYmd(Date.now() + 86400e3)) return `${w.tmr} ${jstHm(iso)}`;
  return `${new Date(t + 9 * 3600e3).getUTCMonth() + 1}/${new Date(t + 9 * 3600e3).getUTCDate()} ${jstHm(iso)}`;
}
const wakeMode = (m: string | null) => (m === "flame_on" ? "Flame On" : "Horizon Rise");

const BY: Record<AdminLang, Record<string, string>> = { ja: { guest: "ゲスト", admin: "管理", cron: "自動" }, en: { guest: "guest", admin: "admin", cron: "auto" }, zh: { guest: "客人", admin: "管理", cron: "自动" } };
const ago = (ms: number, x: Record<string, string>) => { const m = Math.max(0, Math.round((Date.now() - ms) / 60000)); return m < 60 ? `${m}m ${x.ago}` : m < 1440 ? `${Math.round(m / 60)}h ${x.ago}` : `${Math.round(m / 1440)}d ${x.ago}`; };

export default function LiveBuilding({ lang }: { lang: AdminLang }) {
  const x = TX[lang] ?? TX.ja;
  const [open, setOpen] = useState(true), [data, setData] = useState<{ rooms: RoomLive[]; hooks: { setup: boolean; n: number } } | null>(null), [msg, setMsg] = useState(""), [tank, setTank] = useState<TankLive | null>(null);
  const tankRef = useRef<TankLive | null>(null);
  /* 棟の切り替え (Crane Nest ⇄ Crane Nest 2)。ホログラムと部屋の一覧がその棟だけになる */
  const [bld, setBld] = useState<1 | 2>(1);
  const bldRef = useRef<1 | 2>(1);
  useEffect(() => { try { if (localStorage.getItem("cnLiveBld") === "2") { setBld(2); bldRef.current = 2; } } catch { /* */ } }, []);
  const pickBld = (b: 1 | 2) => { ready.current = false; bldRef.current = b; setBld(b); try { localStorage.setItem("cnLiveBld", String(b)); } catch { /* */ } };
  const box = useRef<HTMLDivElement>(null), fr = useRef<HTMLIFrameElement>(null), ready = useRef(false), vis = useRef(true);
  useEffect(() => { try { if (localStorage.getItem("cnLiveOpen") === "0") setOpen(false); } catch { /* */ } }, []);
  const toggle = () => setOpen((o) => { try { localStorage.setItem("cnLiveOpen", o ? "0" : "1"); } catch { /* */ } return !o; });
  const post = (m: Record<string, unknown>) => { try { fr.current?.contentWindow?.postMessage({ holo: 1, ...m }, location.origin); } catch { /* */ } };
  const toHolo = (rooms: RoomLive[]) => rooms.filter((r) => (bldRef.current === 2 ? r.holo2 : r.holo)).map((r) => ({
    k: bldRef.current === 2 ? r.holo2 : r.holo, occ: r.occ, alert: r.alert, unknown: !Object.keys(r.parts).length,
    ceil: !!r.parts.ceil?.on, wa: !!r.parts.wa?.on, ac: !!r.parts.ac?.on, acMode: r.parts.ac?.mode === "heat" ? "heat" : "cool", galaxy: !!r.parts.galaxy?.on, nest: !!r.parts.nest?.on,
  }));
  /* 演出: 季節の部屋 (春夏秋冬) はその部屋の 3D ホログラム、ほかの部屋は輪の演出。ASTRAEA の声つき */
  const fx = (o: { kind: "on" | "off"; room: string; holo: string | null; parts: string[]; was?: Record<string, boolean>; acMode?: "cool" | "heat" | null; note: string }) => {
    const voice = o.kind === "on" ? "/cabin/audio/fx/online.mp3" : "/cabin/audio/fx/offline.mp3";
    // スマホで開いているときは軽量版 (動く線のホログラム)。パソコン・iPad は 3D のホログラム
    const lite = typeof matchMedia !== "undefined" && matchMedia("(max-width: 820px)").matches;
    if (o.holo) void roomHudFx2({ kind: o.kind, holo: o.holo, room: o.room, lang, parts: o.parts, was: o.was, acMode: o.acMode, note: o.note, voice, lite });
    else void roomPowerFx({ kind: o.kind, room: o.room, lang, parts: o.parts, note: o.note, voice });
  };
  /* 自動 ON / 自動 OFF の演出 (まだ見ていないもの。3 分より前のものは演出せず「見た」にする) */
  const fxEvents = (ev: { id: string; at: number; kind: "on" | "off"; room: string; holo?: string | null; parts: string[]; was?: Record<string, boolean>; acMode?: "cool" | "heat" | null; why: string }[]) => {
    let seen: string[] = []; try { seen = JSON.parse(localStorage.getItem("cnFxSeen") || "[]"); } catch { /* */ }
    const fresh = ev.filter((e) => !seen.includes(e.id));
    if (!fresh.length) return;
    try { localStorage.setItem("cnFxSeen", JSON.stringify([...seen, ...fresh.map((e) => e.id)].slice(-80))); } catch { /* */ }
    for (const e of fresh) if (Date.now() - e.at < 180e3)
      fx({ kind: e.kind, room: e.room, holo: e.holo ?? null, parts: e.parts, was: e.was, acMode: e.acMode ?? null, note: e.why });
  };
  const load = useCallback(async () => {
    if (!vis.current || document.hidden) return;
    const j = await fetch("/api/admin/live", { cache: "no-store" }).then((r) => r.json()).catch(() => null);
    if (j?.ok) { setData({ rooms: j.rooms, hooks: j.hooks }); if (ready.current) post({ rooms: toHolo(j.rooms) }); fxEvents(j.events ?? []); }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  // 地下の便槽 (便槽モニタリングと同じ計算: /api/admin/tank)
  const loadTank = useCallback(async () => {
    if (!vis.current || document.hidden) return;
    const j = await fetch("/api/admin/tank", { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
    const sm = j?.summary; if (!sm || typeof j.capacityLiters !== "number") return;
    const cap = j.capacityLiters || 300;
    const t: TankLive = { pct: Number(sm.pct) || 0, liters: Number(j.currentLiters) || 0, cap, status: sm.status === "alert" || sm.status === "caution" ? sm.status : "safe",
      caution: (sm.cautionLine ?? cap * .7) / cap, alert: (sm.alertLine ?? cap * .8) / cap, smell: (sm.smellLine ?? cap * .9) / cap, days: typeof sm.forecastDays === "number" ? sm.forecastDays : null };
    tankRef.current = t; setTank(t); if (ready.current && bldRef.current === 1) post({ tank: t });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { void loadTank(); const t = setInterval(loadTank, TANK_MS); return () => clearInterval(t); }, [loadTank]);
  useEffect(() => {
    void load(); const t = setInterval(load, POLL_MS);
    const onVis = () => { post({ pause: document.hidden }); if (!document.hidden) void load(); };
    document.addEventListener("visibilitychange", onVis);
    const el = box.current; let io: IntersectionObserver | null = null;
    if (el && typeof IntersectionObserver !== "undefined") { io = new IntersectionObserver(([e]) => { vis.current = e.isIntersecting; post({ pause: !e.isIntersecting }); if (e.isIntersecting) void load(); }); io.observe(el); }
    const onMsg = (e: MessageEvent) => { if (e.origin !== location.origin || e.source !== fr.current?.contentWindow || !e.data?.ready) return; ready.current = true; void load(); if (bldRef.current === 2) return; if (tankRef.current) post({ tank: tankRef.current }); else void loadTank(); };
    window.addEventListener("message", onMsg);
    return () => { clearInterval(t); document.removeEventListener("visibilitychange", onVis); io?.disconnect(); window.removeEventListener("message", onMsg); };
  }, [load]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (!open) ready.current = false; }, [open]);
  // 見本: 管理画面の URL に ?fx=on / ?fx=off をつけて開くと、演出を 1 回 (音は画面を一度触ってから)
  const demo = useRef(false);
  useEffect(() => {
    if (demo.current || !data?.rooms.length) return; const f = new URLSearchParams(location.search).get("fx"); if (f !== "on" && f !== "off") return; demo.current = true;
    const r = data.rooms.find((x) => x.holo) ?? data.rooms[0];
    fx({ kind: f, room: r.name, holo: r.holo, parts: f === "on" ? r.has.filter((p) => p === "ac" || p === "ceil") : r.has, was: Object.fromEntries(r.has.map((p) => [p, p === "ac" || p === "ceil" || !!r.parts[p]?.on])), acMode: r.parts.ac?.mode === "heat" ? "heat" : "cool", note: "DEMO" });
  }, [data]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (data && ready.current) post({ rooms: toHolo(data.rooms) }); }, [data, bld]); // eslint-disable-line react-hooks/exhaustive-deps

  const hook = async () => {
    setMsg("…");
    const j = await fetch("/api/admin/live", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ op: "hook" }) }).then((r) => r.json()).catch(() => null);
    setMsg(!j ? x.hookFail : j.other ? x.hookOther : j.registered ? x.hookDone : x.hookFail);
  };
  const alerts = data?.rooms.filter((r) => r.alert) ?? [];
  const part = (r: RoomLive, p: Part) => {
    const s = r.parts[p]; if (!r.has.includes(p)) return null;
    const label = x[p], on = !!s?.on;
    const v = !s ? x.none : on ? (p === "ac" ? (s.mode === "heat" ? x.heat : s.mode === "cool" ? x.cool : x.on) : x.on) : "OFF";
    return (
      <span key={p} title={s ? `${ago(s.at, x)} · ${s.src === "hook" ? "SwitchBot" : (BY[lang] ?? BY.ja)[s.source ?? ""] ?? ""}` : ""}
        className={`rounded px-1.5 py-0.5 text-[10.5px] ${on ? (p === "wa" || p === "nest" || s?.mode === "heat" ? "bg-amber-400/20 text-amber-100" : p === "galaxy" ? "bg-violet-400/20 text-violet-100" : "bg-cyan-300/20 text-cyan-50") : "bg-white/5 text-white/40"}`}>
        {label} {v}{s?.src === "hook" ? " ⚡" : ""}
      </span>
    );
  };
  return (
    <div ref={box} className="clip-bevel mb-4 overflow-hidden border border-cyan-400/15 bg-[#02060c]">
      <div className="flex items-center justify-between gap-2 px-3 py-2">
        <span className="flex items-center gap-2"><span className="font-mono text-[10px] tracking-[0.28em] text-cyan-300/80">◈ {x.title}</span>
          <span className="flex overflow-hidden rounded-full border border-cyan-300/25 text-[10.5px]">
            {([1, 2] as const).map((b) => <button key={b} onClick={() => pickBld(b)} className={`px-2 py-0.5 ${bld === b ? "bg-cyan-300/80 text-[#02101a] font-semibold" : "text-cyan-200/70"}`}>{b === 1 ? "Crane Nest" : "Crane Nest 2"}</button>)}
          </span></span>
        <div className="flex items-center gap-2">
          {alerts.length > 0 && <span className="animate-pulse rounded-full bg-rose-500/25 px-2 py-0.5 text-[11px] font-semibold text-rose-200">⚠ {alerts.map((r) => r.name).join("・")}</span>}
          <button onClick={toggle} className="rounded-full border border-cyan-300/25 px-2.5 py-0.5 text-[11px] text-cyan-200/80" aria-expanded={open}>{open ? x.hide : x.show}</button>
        </div>
      </div>
      {open && (
        <div className="relative w-full" style={{ aspectRatio: "16 / 10", maxHeight: 420 }}>
          <iframe ref={fr} title={x.title} key={bld} src={bld === 2 ? `/holo/building2.html?v=${BUILDING2_V}` : `/holo/building.html?v=${BUILDING_V}`} className="absolute inset-0 h-full w-full border-0" loading="lazy" />
        </div>
      )}
      <div className="flex flex-col gap-1.5 px-3 py-2.5">
        {(() => {
          // これから鳴る光目覚まし (両方の棟)。自動 (早朝便) も含む
          const wk = WKX[lang] ?? WKX.ja, list = (data?.rooms ?? []).filter((r) => r.wake && r.occ !== "vacant").sort((a, b) => Date.parse(a.wake!.at) - Date.parse(b.wake!.at));
          if (!list.length) return null;
          return (
            <div className="mb-1 rounded-md border border-orange-400/30 bg-orange-400/[0.06] px-2.5 py-2">
              <p className="font-mono text-[9.5px] tracking-[0.2em] text-orange-300/90">☀ {wk.head}</p>
              {list.map((r) => (
                <div key={r.id} className="mt-1 flex items-center justify-between gap-2 text-[11.5px] text-white/85">
                  <span className="truncate">{r.name}{r.guest?.names?.[0] ? ` · ${String(r.guest.names[0]).toUpperCase().split(/[\s,]+/)[0]}` : r.stay?.name ? ` · ${r.stay.name}` : ""}</span>
                  <span className="shrink-0">{wakeWhen(r.wake!.at, wk)} · {wakeMode(r.wake!.mode)} <em className="not-italic text-white/50">{r.wake!.src === "auto" ? wk.auto : r.wake!.src === "auto_edited" ? wk.edited : wk.guest}</em></span>
                </div>
              ))}
            </div>
          );
        })()}
        {data?.rooms.filter((r) => (r.bld ?? 1) === bld).map((r) => (
          <div key={r.id} className={`flex flex-wrap items-center gap-1.5 rounded px-1.5 py-1 ${r.alert ? "bg-rose-500/10 ring-1 ring-rose-400/50" : ""}`}>
            <b className="min-w-[2.2em] text-sm text-white">{r.name}</b>
            <span className={`text-[10.5px] ${r.occ === "stay" ? "text-emerald-300" : r.occ === "soon" ? "text-amber-300" : "text-white/40"}`}>{x[r.occ]}</span>
            {r.guest && r.occ !== "vacant" && <GuestBadge g={r.guest} stay={r.stay} room={r.name} occ={r.occ} wake={r.wake ?? null} />}
            {r.wake && r.occ !== "vacant" && (() => {
              const wk = WKX[lang] ?? WKX.ja, auto = r.wake.src !== "guest", dep = r.guest?.tr?.departAt;
              return (
                <span className={`flex items-center gap-1 rounded px-1.5 py-0.5 text-[10.5px] font-semibold ring-1 ring-inset ${auto ? "bg-orange-400/20 text-orange-100 ring-orange-400/45" : "bg-violet-400/20 text-violet-100 ring-violet-400/45"}`}>
                  ☀ {wakeWhen(r.wake.at, wk)}
                  <small className="font-normal opacity-75">{r.wake.src === "auto" ? wk.auto : r.wake.src === "auto_edited" ? wk.edited : wk.guest}{auto && dep ? ` · ${wk.dep.replace("{t}", /^\d\d:\d\d/.test(dep) ? dep.slice(0, 5) : jstHm(dep))}` : !auto ? ` · ${wakeMode(r.wake.mode)}` : ""}</small>
                </span>
              );
            })()}
            {(["ceil", "wa", "ac", "galaxy", "nest"] as Part[]).map((p) => part(r, p))}
            {r.alert && <span className="text-[10.5px] font-semibold text-rose-300">⚠ {x.alert}</span>}
          </div>
        ))}
        {tank && bld === 1 && (
          <a href="/admin/tank" className={`flex flex-wrap items-center gap-1.5 rounded px-1.5 py-1 ${tank.status === "alert" ? "bg-rose-500/10 ring-1 ring-rose-400/50" : ""}`}>
            <b className="min-w-[2.2em] text-sm text-white">{x.tank}</b>
            <span className={`rounded px-1.5 py-0.5 text-[10.5px] ${tank.status === "alert" ? "bg-rose-500/25 text-rose-100" : tank.status === "caution" ? "bg-amber-400/20 text-amber-100" : "bg-cyan-300/15 text-cyan-50"}`}>{tank.pct}%</span>
            <span className="text-[10.5px] text-white/55">{Math.round(tank.liters)} / {tank.cap} L{tank.days != null ? ` · ${x.tankDays.replace("{d}", String(tank.days))}` : ""}</span>
            <span className="text-[10.5px] text-cyan-300/70">›</span>
          </a>
        )}
        <div className="mt-1 flex flex-wrap items-center gap-2 text-[10.5px] text-white/40">
          {data && (data.hooks.setup ? (data.hooks.n > 0 ? <span className="text-emerald-300/80">⚡ {x.hookOn}</span>
            : <button onClick={hook} className="rounded border border-cyan-300/30 px-2 py-0.5 text-cyan-200">⚡ {x.hookOff}</button>) : <span className="text-amber-300/80">{x.hookSql}</span>)}
          {msg && <span>{msg}</span>}
        </div>
        <p className="text-[10px] leading-relaxed text-white/35">{x.note}</p>
      </div>
    </div>
  );
}
