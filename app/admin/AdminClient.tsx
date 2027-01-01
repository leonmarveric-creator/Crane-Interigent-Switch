"use client";

import { useEffect, useMemo, useState, useRef, Fragment } from "react";
import { useFormStatus, createPortal } from "react-dom";
import { motion, AnimatePresence } from "framer-motion";
import {
  Plus, Copy, Check, Download, RefreshCw, Ban, LogOut, DoorOpen, KeyRound,
  QrCode, Globe, ExternalLink, Snowflake, CalendarDays, ClipboardList, Wrench,
  Image as ImageIcon, History, PowerOff, Loader2, Home, Upload, LampFloor, Droplets,
} from "lucide-react";
import { LANGS, LANG_LABEL } from "@/lib/i18n";
import { SAME_LAYOUT, SIZE_GROUP, VIEW_BOOKED } from "@/lib/roomViewCore";
import {
  AT, ADMIN_LANGS, ADMIN_LANG_LABEL, isAdminLang, type AdminLang,
} from "@/lib/adminI18n";
import {
  addReservation, cancelReservation, regeneratePin, setPin, assignDevices, saveAcClimate, updateRoomImage, uploadRoomImage, updateGeofence, syncNow, renameRoom, addRoom, assignReservation, swapRoom, setSpecialGuest,
} from "./actions";
import { navTick, blip, confirm as sfxConfirm } from "@/lib/sfx";
import SmartKeyTab, { SmartKeyPreview, type SmartKeyProps } from "./SmartKeyTab";
import BootVoiceCard from "./BootVoiceCard";
import DriverDesignCard from "./DriverDesignCard";
import NotifyCard from "./NotifyCard";
import DemoCard from "./DemoCard";
import PendingCheers, { type PendingCheer } from "./PendingCheers";
import LiveBuilding from "@/components/admin/LiveBuilding";
import GuestBadge from "@/components/admin/GuestBadge";
import type { RoomLive } from "@/lib/buildingState";
import { RoomLockForm, type AdminSesameLock } from "./SesameLocks";

export interface Room {
  id: string; slug: string; display_name: string; building: string | null; is_active: boolean;
  ac_device_id: string | null; light_device_id: string | null;
  galaxy_device_id: string | null;
  nest_device_id: string | null;
  wafu_device_id: string | null;
  /** エアコンの暖房・冷房 (migration_ac_climate.sql。未実行なら null) */
  ac_climate?: { policy: string; cool_cmd: string; heat_cmd: string; off_cmd: string; cool_temp: number; heat_temp: number; cool_dev?: string; heat_dev?: string } | null;
  image_url: string | null;
  lat: number | null; lng: number | null; radius: number;
  has_lock?: boolean;
  /** 部屋の漢字 (春・松 など。振替の「同じ間取り」に使う) */
  kanji?: string;
  sesame_lock_id?: string | null;
  url: string; qr: string;
}
export interface Reservation {
  id: string; room_id?: string | null; room_name: string; room_slug: string;
  assigned_room_id: string | null;
  /** お部屋の振替の見せ方 (lib/roomViewCore.ts)。undefined = 列がまだ無い (migration_room_view.sql 未実行) */
  assigned_view?: string | null;
  assigned_room_name?: string | null;
  assigned_room_slug?: string | null;
  source: "ical" | "manual"; status: "active" | "cancelled" | "completed";
  guest_name: string | null; guest_lang: string;
  check_in: string; check_out: string;
  unlock_pin: string | null;
  airbnb_reservation_url: string | null;
  /** ✿ スペシャルゲスト: "bloom" / null = ふつう / undefined = 列がまだ無い (SQL 未実行) */
  special?: "bloom" | null;
  /** ゲストがチェックアウトボタンで退室した記録 (同意あり) */
  co?: { at: string; via: string; lang: string; checked: number; total: number; powerOk: boolean | null; policy: string } | null;
}
export interface SwitchBotInfo {
  error: string | null;
  deviceList: { deviceId: string; deviceName: string; deviceType: string }[];
  infraredRemoteList: { deviceId: string; deviceName: string; remoteType: string }[];
}
export interface LogEntry {
  id: string; room_name: string; room_slug: string;
  action: string; source: string; success: boolean; created_at: string;
}
type T = (typeof AT)["ja"];
type Tab = "today" | "reservations" | "rooms" | "smartkey" | "tools";
type ToolsView = "test" | "history";

const LOCALE: Record<AdminLang, string> = { ja: "ja-JP", en: "en-US", zh: "zh-CN" };
const fmt = (iso: string, lang: AdminLang) =>
  new Date(iso).toLocaleString(LOCALE[lang], {
    month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Tokyo",
  });

/* ---------------- 棟(building) の区別ヘルパ ----------------
   Crane Nest（春夏秋冬）と Crane Nest 2（松竹梅林荷）を色分け・グループ化して
   管理しやすくする。既知の棟名は色を固定、未知の棟はニュートラル色。 */
const BUILDING_ORDER = ["Crane Nest", "Crane Nest 2"];
const buildingName = (room: Room): string => room.building || "Crane Nest";
function buildingTone(name: string): string {
  if (name === "Crane Nest 2") return "border-violet-400/40 bg-violet-500/15 text-violet-200";
  if (name === "Crane Nest") return "border-cyan-400/40 bg-cyan-500/15 text-cyan-200";
  return "border-white/20 bg-white/10 text-white/60";
}
function BuildingBadge({ name }: { name: string }) {
  return (
    <span className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-semibold tracking-wide ${buildingTone(name)}`}>
      {name}
    </span>
  );
}
function groupByBuilding(rooms: Room[]): { name: string; rooms: Room[] }[] {
  const map = new Map<string, Room[]>();
  for (const r of rooms) {
    const b = buildingName(r);
    if (!map.has(b)) map.set(b, []);
    map.get(b)!.push(r);
  }
  const names = Array.from(map.keys()).sort((a, b) => {
    const ia = BUILDING_ORDER.indexOf(a);
    const ib = BUILDING_ORDER.indexOf(b);
    return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib) || a.localeCompare(b);
  });
  return names.map((name) => ({ name, rooms: map.get(name)! }));
}

/**
 * 送信ボタン (サーバーアクション用)。
 * 送信中はスピナー、完了後は数秒「✓ 保存しました」を表示して、保存されたことを可視化する。
 * <form action={...}> の中で submit ボタンとして使うこと。
 */
function SubmitButton({
  className, children, savedText, idleIcon,
}: {
  className?: string; children: React.ReactNode; savedText: string; idleIcon?: React.ReactNode;
}) {
  const { pending } = useFormStatus();
  const [saved, setSaved] = useState(false);
  const was = useRef(false);
  useEffect(() => {
    if (was.current && !pending) {
      setSaved(true);
      sfxConfirm();
      const id = setTimeout(() => setSaved(false), 1900);
      was.current = pending;
      return () => clearTimeout(id);
    }
    was.current = pending;
  }, [pending]);
  return (
    <button type="submit" disabled={pending}
      className={`${className ?? ""} transition disabled:opacity-60`}
      aria-busy={pending}>
      {pending ? (
        <Loader2 className="h-3.5 w-3.5 animate-spin" />
      ) : saved ? (
        <span className="inline-flex items-center gap-1 text-emerald-300"><Check className="h-3.5 w-3.5" />{savedText}</span>
      ) : (
        <span className="inline-flex items-center gap-1.5">{idleIcon}{children}</span>
      )}
    </button>
  );
}

export default function AdminClient({
  rooms, reservations, switchbot, logs, smartkey, bootVoice = "astralis", driverDesign = "hybrid", pendingCheers = [],
}: { rooms: Room[]; reservations: Reservation[]; switchbot: SwitchBotInfo; logs: LogEntry[]; smartkey: SmartKeyProps; bootVoice?: "astralis" | "jarvis"; driverDesign?: "hybrid" | "bike"; pendingCheers?: PendingCheer[] }) {
  const [lang, setLang] = useState<AdminLang>("ja");
  const [tab, setTab] = useState<Tab>("today");
  const [toolsView, setToolsView] = useState<ToolsView>("test");
  const t = AT[lang];

  useEffect(() => {
    const saved = localStorage.getItem("adminLang");
    if (isAdminLang(saved)) setLang(saved);
  }, []);
  const changeLang = (l: AdminLang) => { setLang(l); localStorage.setItem("adminLang", l); };

  const logout = async () => {
    blip();
    await fetch("/api/admin/logout", { method: "POST" });
    location.href = "/admin/login";
  };

  return (
    <main className="min-h-dvh bg-[#04060c] text-white">
      <div className="pointer-events-none fixed inset-0">
        <div className="anim-drift absolute -top-32 -left-24 h-96 w-96 rounded-full bg-cyan-500/15 blur-[120px]" />
        <div className="anim-drift2 absolute top-1/2 -right-24 h-96 w-96 rounded-full bg-violet-600/15 blur-[120px]" />
        <div className="anim-grid absolute inset-0
          [background-image:linear-gradient(#22d3ee_1px,transparent_1px),linear-gradient(90deg,#22d3ee_1px,transparent_1px)]
          [background-size:48px_48px]" />
        <div className="anim-scan absolute inset-x-0 top-0 h-40 bg-gradient-to-b from-cyan-300/10 to-transparent" />
        {/* HUDコーナー */}
        <span className="absolute left-3 top-3 h-7 w-7 border-l-2 border-t-2 border-cyan-300/30" />
        <span className="absolute right-3 top-3 h-7 w-7 border-r-2 border-t-2 border-cyan-300/30" />
      </div>

      <div className="relative z-10 mx-auto max-w-5xl px-5 pb-28 pt-8">
        {/* HUDステータスバー */}
        <AdminStatusBar />
        <header className="mb-6 flex items-center justify-between">
          <div>
            <p className="font-mono text-[11px] tracking-[0.3em] text-cyan-400/70">{t.dashboard}</p>
            <h1 className="mt-1 text-xl font-semibold">{t.title}</h1>
          </div>
          <div className="flex items-center gap-2">
            <SyncNowButton t={t} />
            <a href="/admin/tank" title="便槽モニタリング"
              className="flex items-center gap-2 rounded-full border border-cyan-400/20 bg-cyan-400/10 px-3 py-2 text-xs text-cyan-200 active:scale-95">
              <Droplets className="h-4 w-4" />
            </a>
            <LangSwitch lang={lang} onChange={changeLang} />
            <button onClick={logout}
              className="flex items-center gap-2 rounded-full border border-white/10 bg-white/5 px-3 py-2 text-xs active:scale-95">
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </header>

        {tab === "today" && <><PendingCheers items={pendingCheers} /><TodayTab rooms={rooms} reservations={reservations} t={t} lang={lang} /></>}
        {tab === "reservations" && <ReservationsTab rooms={rooms} reservations={reservations} t={t} lang={lang} />}
        {tab === "rooms" && <RoomsTab rooms={rooms} info={switchbot} t={t} locks={smartkey.locks} locksMissing={smartkey.locksMissing} lang={lang} />}
        {tab === "smartkey" && (
          <SmartKeyTab {...smartkey} rooms={rooms} reservations={reservations} lang={lang}
            onOpenPreview={() => { navTick(); setToolsView("test"); setTab("tools"); window.scrollTo(0, 0); }} />
        )}
        {tab === "tools" && (
          <>
            {/* ツール: テスト / 履歴 を切り替え (下ナビを5つに収めるため統合) */}
            <div className="mb-5 grid grid-cols-2 gap-1 rounded-full border border-white/10 bg-white/5 p-1 text-xs font-semibold">
              {([["test", t.tabTest, Wrench], ["history", t.tabHistory, History]] as const).map(([k, label, Icon]) => (
                <button key={k} onClick={() => { if (toolsView !== k) navTick(); setToolsView(k); }}
                  className={`flex items-center justify-center gap-1.5 rounded-full py-2 transition ${toolsView === k ? "bg-cyan-500/20 text-cyan-100 shadow-[0_0_14px_-4px_rgba(34,211,238,0.7)]" : "text-white/50"}`}>
                  <Icon className="h-4 w-4" /> {label}
                </button>
              ))}
            </div>
            {toolsView === "test" && (
              <div className="space-y-10">
                <DemoCard lang={lang} />
                <BootVoiceCard initial={bootVoice} lang={lang} />
                <DriverDesignCard initial={driverDesign} lang={lang} />
                <NotifyCard lang={lang} />
                <DeviceTestSection rooms={rooms} t={t} />
                <SmartKeyPreview entrances={smartkey.entrances} settings={smartkey.settings} rooms={rooms} lang={lang} />
              </div>
            )}
            {toolsView === "history" && <HistoryTab logs={logs} rooms={rooms} t={t} lang={lang} />}
          </>
        )}
      </div>

      <BottomNav tab={tab} setTab={setTab} t={t} />
    </main>
  );
}

/* ---------------- HUDステータスバー ---------------- */
function AdminStatusBar() {
  const [clock, setClock] = useState("--:--:--");
  useEffect(() => {
    const tick = () => setClock(new Date().toLocaleTimeString("en-GB", { timeZone: "Asia/Tokyo" }));
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, []);
  return (
    <div className="anim-flicker mb-4 flex items-center justify-between rounded-full border border-cyan-400/20 bg-cyan-400/[0.04] px-4 py-1.5 font-mono text-[9px] tracking-[0.25em] text-cyan-300/70">
      <span className="flex items-center gap-1.5">
        <span className="anim-breathe inline-block h-1.5 w-1.5 rounded-full bg-emerald-400" /> HOST TERMINAL
      </span>
      <span className="tracking-[0.2em] text-cyan-200/80">{clock} JST</span>
      <span className="hidden items-end gap-0.5 sm:flex">
        {[3, 5, 4, 6, 5].map((h, i) => (
          <span key={i} className="anim-breathe inline-block w-0.5 bg-cyan-400/70"
            style={{ height: h, animationDelay: `${i * 0.18}s` }} />
        ))}
      </span>
    </div>
  );
}

/* ---------------- Bottom nav ---------------- */
function BottomNav({ tab, setTab, t }: { tab: Tab; setTab: (t: Tab) => void; t: T }) {
  const items: { key: Tab; label: string; Icon: any }[] = [
    { key: "today", label: t.tabToday, Icon: CalendarDays },
    { key: "reservations", label: t.tabReservations, Icon: ClipboardList },
    { key: "rooms", label: t.tabRooms, Icon: DoorOpen },
    { key: "smartkey", label: t.tabSmartKey, Icon: KeyRound },
    { key: "tools", label: t.tabTools, Icon: Wrench },
  ];
  return (
    <nav className="fixed inset-x-0 bottom-0 z-30 border-t border-cyan-400/20 bg-[#070a12]/90 backdrop-blur-xl">
      {/* 上端に流れる光 */}
      <div className="pointer-events-none absolute inset-x-0 -top-px h-px overflow-hidden">
        <div className="h-px w-1/3 bg-gradient-to-r from-transparent via-cyan-300/80 to-transparent"
          style={{ animation: "streamX 4s linear infinite" }} />
      </div>
      <div className="mx-auto flex max-w-5xl">
        {items.map(({ key, label, Icon }) => {
          const active = tab === key;
          return (
            <button key={key} onClick={() => { if (!active) navTick(); setTab(key); }}
              className={`relative flex flex-1 flex-col items-center gap-1 py-3 text-[11px] transition
                ${active ? "text-cyan-300" : "text-white/45"}`}>
              {active && (
                <span className="pointer-events-none absolute inset-x-3 inset-y-1 rounded-xl bg-cyan-400/[0.07]
                  shadow-[0_0_18px_-4px_rgba(34,211,238,0.6)_inset]" />
              )}
              <Icon className={`h-5 w-5 ${active ? "drop-shadow-[0_0_6px_rgba(34,211,238,0.9)]" : ""}`} />
              {label}
              {active && <span className="absolute bottom-0 h-0.5 w-10 rounded-full bg-cyan-400 shadow-[0_0_8px_rgba(34,211,238,0.9)]" />}
            </button>
          );
        })}
      </div>
    </nav>
  );
}

/* ---------------- Today tab ---------------- */
const jstDay = (iso: number | string) =>
  new Date(iso).toLocaleDateString("en-CA", { timeZone: "Asia/Tokyo" }); // YYYY-MM-DD

/* ゲストのチェックアウト (ボタン・同意あり) */
const CO_L: Record<AdminLang, { done: string; notYet: string; items: string; power: string; powerNg: string; via: Record<string, string>; policy: string }> = {
  ja: { done: "チェックアウト済み・同意あり", notYet: "未チェックアウト（時刻を過ぎています）", items: "項目確認", power: "電源 OFF OK", powerNg: "電源 OFF 失敗", via: { room: "お部屋の画面", concierge: "コンシェルジュ" }, policy: "同意した文面" },
  en: { done: "Checked out · consent", notYet: "Not checked out (past time)", items: "items checked", power: "Power off OK", powerNg: "Power off failed", via: { room: "Room screen", concierge: "Concierge" }, policy: "Agreed text" },
  zh: { done: "已退房・已同意", notYet: "未退房（已过时间）", items: "项已确认", power: "已断电", powerNg: "断电失败", via: { room: "房间页面", concierge: "礼宾服务" }, policy: "同意的文字" },
};
function CheckoutBadge({ co, lang }: { co: NonNullable<Reservation["co"]>; lang: AdminLang }) {
  const k = CO_L[lang];
  const [open, setOpen] = useState(false);
  return (
    <div>
      <button onClick={() => setOpen((v) => !v)} className="rounded-full bg-emerald-500/20 px-2 py-0.5 text-[11px] font-semibold text-emerald-300">
        ✓ {k.done}
      </button>
      <p className="mt-1 text-[10.5px] text-white/45">
        {fmt(co.at, lang)} · {co.lang} · {co.checked}/{co.total} {k.items} · {co.powerOk === false ? k.powerNg : k.power}
      </p>
      {open && (
        <p className="mt-1 max-w-xs text-[10.5px] leading-relaxed text-white/55">
          {k.via[co.via] ?? co.via} · {k.policy}: 「{co.policy}」
        </p>
      )}
    </div>
  );
}

function TodayTab({ rooms, reservations, t, lang }: { rooms: Room[]; reservations: Reservation[]; t: T; lang: AdminLang }) {
  const now = Date.now();
  const today = jstDay(now);

  // 各部屋: 今滞在中 > 今日これから到着 の順で「今日のゲスト」を選ぶ
  const todayByRoom = useMemo(() => {
    const m = new Map<string, { r: Reservation; state: "staying" | "arriving" | "left" }>();
    for (const room of rooms) {
      const active = reservations.find((r) =>
        effSlug(r) === room.slug && r.status === "active" &&
        new Date(r.check_in).getTime() <= now && now < new Date(r.check_out).getTime()
      );
      if (active) { m.set(room.slug, { r: active, state: "staying" }); continue; }
      const arriving = reservations
        .filter((r) => effSlug(r) === room.slug && r.status === "active"
          && new Date(r.check_in).getTime() > now && jstDay(r.check_in) === today)
        .sort((a, b) => new Date(a.check_in).getTime() - new Date(b.check_in).getTime())[0];
      if (arriving) { m.set(room.slug, { r: arriving, state: "arriving" }); continue; }
      // 今日チェックアウトの時刻を過ぎた予約 (ボタンで済んだか / 未か を出す)
      const left = reservations
        .filter((r) => effSlug(r) === room.slug && r.status === "active"
          && new Date(r.check_out).getTime() <= now && jstDay(r.check_out) === today)
        .sort((a, b) => new Date(b.check_out).getTime() - new Date(a.check_out).getTime())[0];
      if (left) m.set(room.slug, { r: left, state: "left" });
    }
    return m;
  }, [reservations, rooms, now, today]);

  const anyToday = rooms.some((r) => todayByRoom.has(r.slug));
  const [swapFor, setSwapFor] = useState<Reservation | null>(null);

  return (
    <section>
      <DupAlerts rooms={rooms} reservations={reservations} onSwap={setSwapFor} />
      {swapFor && <SwapDialog r={swapFor} rooms={rooms} reservations={reservations} onClose={() => setSwapFor(null)} />}
      {/* LIVE: 建物のホログラムで、どの部屋の明かり・エアコンがついているか (今の表はそのまま、上に 1 枠足すだけ) */}
      <LiveBuilding lang={lang} />
      <div className="mb-3 flex items-center gap-2 text-sm text-cyan-200">
        <CalendarDays className="h-4 w-4" /> {t.todayTitle}
      </div>
      <div className="clip-bevel overflow-hidden border border-cyan-400/15 bg-[#070a12]/80 backdrop-blur-xl">
        <table className="w-full text-sm">
          <thead className="text-left text-[11px] uppercase tracking-wide text-white/40">
            <tr className="border-b border-white/10">
              <th className="px-4 py-3">{t.tabRooms}</th>
              <th className="px-2 py-3">{t.status}</th>
              <th className="px-2 py-3">{t.period}</th>
              <th className="px-2 py-3">{t.pin}</th>
              <th className="px-2 py-3"></th>
            </tr>
          </thead>
          <tbody>
            {groupByBuilding(rooms).map((group) => (
              <Fragment key={group.name}>
                <tr className="bg-white/[0.03]">
                  <td colSpan={5} className="px-4 py-2">
                    <BuildingBadge name={group.name} />
                  </td>
                </tr>
                {group.rooms.map((room) => {
              const hit = todayByRoom.get(room.slug);
              const r = hit?.r;
              return (
                <tr key={room.id} className="border-b border-white/5 last:border-0">
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-2">
                      <RoomThumb room={room} size={32} />
                      <span className="font-medium">{room.display_name}</span>
                      {r && isSwap(r) && <SwapBadge r={r} rooms={rooms} here />}
                    </div>
                  </td>
                  <td className="px-2 py-3">
                    {!hit
                      ? <span className="rounded-full bg-white/10 px-2 py-0.5 text-[11px] text-white/40">{t.empty}</span>
                      : r?.co
                        ? <CheckoutBadge co={r.co} lang={lang} />
                        : hit.state === "left"
                          ? <span className="rounded-full bg-orange-500/20 px-2 py-0.5 text-[11px] font-semibold text-orange-300">{CO_L[lang].notYet}</span>
                          : hit.state === "staying"
                            ? <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[11px] text-emerald-300">{t.staying}</span>
                            : <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[11px] text-amber-300">{t.arriving}</span>}
                  </td>
                  <td className="px-2 py-3 text-[11px] text-white/60">
                    {r ? `${fmt(r.check_in, lang)} → ${fmt(r.check_out, lang)}` : "—"}
                  </td>
                  <td className="px-2 py-3 font-mono text-cyan-200">{r?.unlock_pin ?? "—"}</td>
                  <td className="px-2 py-3">
                    {r?.airbnb_reservation_url && (
                      <a href={r.airbnb_reservation_url} target="_blank" rel="noopener noreferrer"
                        className="text-rose-300/80 hover:text-rose-300"><ExternalLink className="h-4 w-4" /></a>
                    )}
                  </td>
                </tr>
              );
                })}
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>
      {!anyToday && <p className="mt-3 text-center text-xs text-white/40">{t.todayNone}</p>}
    </section>
  );
}

/* ---------------- Reservations tab ---------------- */
function ReservationsTab({ rooms, reservations, t, lang }: { rooms: Room[]; reservations: Reservation[]; t: T; lang: AdminLang }) {
  const [filter, setFilter] = useState<string>("all");
  const [swapFor, setSwapFor] = useState<Reservation | null>(null); // 「部屋を変える」のダイアログ
  const shown = useMemo(
    () => reservations.filter((r) => filter === "all" || r.room_slug === filter),
    [reservations, filter]
  );
  return (
    <section>
      <div className="clip-bevel mb-6 border border-cyan-400/15 bg-[#070a12]/80 p-5 backdrop-blur-xl">
        <div className="mb-4 flex items-center gap-2 text-sm text-emerald-200">
          <Plus className="h-4 w-4" /> {t.addTitle}
        </div>
        <form action={addReservation} className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label={t.room}>
            <select name="room_id" required className={selCls}>
              {rooms.map((r) => <option key={r.id} value={r.id}>{r.display_name}（{r.slug}）</option>)}
            </select>
          </Field>
          <Field label={t.language}>
            <select name="guest_lang" defaultValue="en" className={selCls}>
              {LANGS.map((l) => <option key={l} value={l}>{LANG_LABEL[l]}</option>)}
            </select>
          </Field>
          <Field label={t.checkIn}>
            <input type="datetime-local" name="check_in" required className={selCls} />
          </Field>
          <Field label={t.checkOut}>
            <input type="datetime-local" name="check_out" required className={selCls} />
          </Field>
          <Field label={`${t.guestName}（${t.optional}）`}>
            <input type="text" name="guest_name" placeholder="—" className={selCls} />
          </Field>
          <Field label={t.pinField}>
            <input type="text" name="unlock_pin" inputMode="numeric" placeholder={t.autoPlaceholder} maxLength={6} className={`${selCls} font-mono`} />
          </Field>
          <Field label="✈ 便名（お迎えのとき・任意）">
            <input type="text" name="flight_no" placeholder="MU729" maxLength={12} className={`${selCls} font-mono uppercase`} />
          </Field>
          <label className="flex items-center gap-2 self-end rounded-xl border border-pink-300/30 bg-pink-400/5 px-3 py-3 text-xs text-pink-100">
            <input type="checkbox" name="special" className="h-4 w-4 accent-pink-400" />
            ✿ スペシャルゲスト（ブルーム・花あかり）
          </label>
          <SubmitButton savedText={t.saved} idleIcon={<Plus className="h-4 w-4" />}
            className="sm:col-span-2 flex items-center justify-center gap-2 rounded-xl border border-emerald-400/50 bg-emerald-500/15 py-3 text-sm text-emerald-200 active:bg-emerald-500/30">
            {t.addButton}
          </SubmitButton>
        </form>
      </div>

      <DupAlerts rooms={rooms} reservations={reservations} onSwap={setSwapFor} />
      {swapFor && <SwapDialog r={swapFor} rooms={rooms} reservations={reservations} onClose={() => setSwapFor(null)} />}
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <FilterChip active={filter === "all"} onClick={() => setFilter("all")} label={t.all} />
        {rooms.map((r) => <FilterChip key={r.id} active={filter === r.slug} onClick={() => setFilter(r.slug)} label={r.display_name} />)}
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {shown.map((r) => <ReservationCard key={r.id} r={r} rooms={rooms} onSwap={() => setSwapFor(r)} t={t} lang={lang} />)}
        {shown.length === 0 && <p className="col-span-full py-12 text-center text-sm text-white/40">{t.noReservations}</p>}
      </div>
    </section>
  );
}

/* ---------------- History tab ---------------- */
function HistoryTab({ logs, rooms, t, lang }: { logs: LogEntry[]; rooms: Room[]; t: T; lang: AdminLang }) {
  const [filter, setFilter] = useState<string>("all");
  const actionLabel: Record<string, string> = {
    unlock: t.unlock, lock: t.lock, ac_on: t.acOn, ac_off: t.acOff, light_on: t.lightOn, light_off: t.lightOff,
    galaxy_on: t.galaxyOn, galaxy_off: t.galaxyOff, nest_on: t.nestOn, nest_off: t.nestOff, wafu_on: t.wafuOn, wafu_off: t.wafuOff,
    wafu_on_warm: t.wafuOn, wafu_warm: t.wafuWarm, wafu_brightness: t.wafuBrightness,
    wafu_temp: t.wafuTemp, wafu_color: t.wafuColor, welcome: t.welcomeScene, welcome_cozy: t.cozyScene, welcome_hana: t.hanaScene, good_night: t.goodNightScene, away: t.checkoutOff,
    ...({
      ja: { wake_auto: "☀ 光目覚まし（自動セット）", wake_manual: "☀ 光目覚まし（手動セット）", wake_no_light: "☀ 光目覚まし（照明が未登録）", wafu_prewake: "☀ 光目覚まし・和風ライトを先に", wafu_wake_auto_off: "☀ 光目覚まし後の自動消灯", drive_off: "🚗 送迎で自動OFF（出発後）", ac_comfort: "🚗 送迎でエアコンON（乗車）" },
      en: { wake_auto: "☀ Wake light (auto)", wake_manual: "☀ Wake light (manual)", wake_no_light: "☀ Wake light (no light set)", wafu_prewake: "☀ Wake · lamp pre-glow", wafu_wake_auto_off: "☀ Wake · auto off", drive_off: "🚗 Auto OFF after departure", ac_comfort: "🚗 AC ON at pickup" },
      zh: { wake_auto: "☀ 光唤醒（自动设定）", wake_manual: "☀ 光唤醒（手动设定）", wake_no_light: "☀ 光唤醒（未登记灯）", wafu_prewake: "☀ 光唤醒·和风灯预亮", wafu_wake_auto_off: "☀ 光唤醒后自动关灯", drive_off: "🚗 接送出发后自动关闭", ac_comfort: "🚗 接送上车开空调" },
    } as Record<string, Record<string, string>>)[lang] ?? {},
  };
  const srcLabel: Record<string, string> = { guest: t.srcGuest, admin: t.srcAdmin, cron: t.srcCron };
  const shown = useMemo(() => logs.filter((l) => filter === "all" || l.room_slug === filter), [logs, filter]);

  return (
    <section>
      <div className="mb-3 flex items-center gap-2 text-sm text-cyan-200">
        <History className="h-4 w-4" /> {t.historyTitle}
      </div>
      <div className="mb-4 flex flex-wrap gap-2">
        <FilterChip active={filter === "all"} onClick={() => setFilter("all")} label={t.all} />
        {rooms.map((r) => <FilterChip key={r.id} active={filter === r.slug} onClick={() => setFilter(r.slug)} label={r.display_name} />)}
      </div>
      <div className="clip-bevel overflow-hidden border border-cyan-400/15 bg-[#070a12]/80 backdrop-blur-xl">
        <table className="w-full text-sm">
          <thead className="text-left text-[11px] uppercase tracking-wide text-white/40">
            <tr className="border-b border-white/10">
              <th className="px-3 py-3">{t.when}</th>
              <th className="px-2 py-3">{t.tabRooms}</th>
              <th className="px-2 py-3">{t.unlock}/{t.acOn}</th>
              <th className="px-2 py-3">{t.status}</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((l) => (
              <tr key={l.id} className="border-b border-white/5 last:border-0">
                <td className="px-3 py-2.5 text-[11px] text-white/60">{fmt(l.created_at, lang)}</td>
                <td className="px-2 py-2.5 text-xs">{l.room_name}</td>
                <td className="px-2 py-2.5 text-xs">
                  <span className="text-white/80">{actionLabel[l.action] ?? l.action}</span>
                  <span className="ml-1 text-[10px] text-white/35">· {srcLabel[l.source] ?? l.source}</span>
                </td>
                <td className="px-2 py-2.5">
                  {l.success
                    ? <Check className="h-4 w-4 text-emerald-300" />
                    : <span className="text-rose-300">×</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {shown.length === 0 && <p className="mt-3 text-center text-xs text-white/40">{t.noLogs}</p>}
    </section>
  );
}

/* ---------------- Rooms tab ---------------- */
function RoomsTab({ rooms, info, t, locks, locksMissing, lang }: { rooms: Room[]; info: SwitchBotInfo; t: T; locks: AdminSesameLock[]; locksMissing: boolean; lang: AdminLang }) {
  const [filter, setFilter] = useState<string>("all"); // 棟フィルタ ("all" | 棟名)
  const [showAdd, setShowAdd] = useState(false);        // 「部屋を追加」フォームの開閉
  const ir = info.infraredRemoteList ?? [];
  const acs = ir.filter((d) => /air\s*conditioner/i.test(d.remoteType));
  const lights = ir.filter((d) => /light/i.test(d.remoteType));
  // 和風ライト候補: スマート電球/テープライト/プラグ等の物理デバイス + 照明系IRリモコン
  const wafus = [
    ...(info.deviceList ?? [])
      .filter((d) => /bulb|light|strip|lamp|plug|bot|ceiling/i.test(d.deviceType))
      .map((d) => ({ deviceId: d.deviceId, deviceName: d.deviceName })),
    ...ir
      .filter((d) => /light/i.test(d.remoteType))
      .map((d) => ({ deviceId: d.deviceId, deviceName: d.deviceName })),
  ];
  // ギャラクシー(プラネタリウム)候補: Bot/Plug等の物理デバイス + プロジェクター系IRリモコン
  const galaxies = [
    ...(info.deviceList ?? [])
      .filter((d) => /bot|plug/i.test(d.deviceType))
      .map((d) => ({ deviceId: d.deviceId, deviceName: d.deviceName })),
    ...ir
      .filter((d) => /projector|others|diy|tv/i.test(d.remoteType))
      .map((d) => ({ deviceId: d.deviceId, deviceName: d.deviceName })),
  ];
  // NEST(藤編みボールランプ)候補: Bot/Plug等の物理デバイス + 照明/その他系IRリモコン
  const nests = [
    ...(info.deviceList ?? [])
      .filter((d) => /bot|plug|bulb|light|strip|lamp/i.test(d.deviceType))
      .map((d) => ({ deviceId: d.deviceId, deviceName: d.deviceName })),
    ...ir
      .filter((d) => /light|others|diy/i.test(d.remoteType))
      .map((d) => ({ deviceId: d.deviceId, deviceName: d.deviceName })),
  ];
  const groups = groupByBuilding(rooms);
  const visibleGroups = filter === "all" ? groups : groups.filter((g) => g.name === filter);

  return (
    <section>
      {/* 棟フィルタ + 追加トグル（スクロールしても上部に固定） */}
      <div className="sticky top-0 z-20 -mx-1 mb-4 flex flex-wrap items-center gap-2 bg-[#04060c]/85 px-1 py-2 backdrop-blur-xl">
        <button
          onClick={() => { navTick(); setFilter("all"); }}
          className={`rounded-full border px-3 py-1.5 text-xs font-semibold transition ${filter === "all" ? "border-cyan-400/50 bg-cyan-500/20 text-cyan-100" : "border-white/10 bg-white/5 text-white/50"}`}
        >
          ALL <span className="opacity-60">{rooms.length}</span>
        </button>
        {groups.map((g) => (
          <button
            key={g.name}
            onClick={() => { navTick(); setFilter(g.name); }}
            className={`rounded-full border px-3 py-1.5 text-xs font-semibold transition ${filter === g.name ? `${buildingTone(g.name)} ring-1 ring-white/15` : "border-white/10 bg-white/5 text-white/50"}`}
          >
            {g.name} <span className="opacity-60">{g.rooms.length}</span>
          </button>
        ))}
        <button
          onClick={() => { blip(); setShowAdd((v) => !v); }}
          className="ml-auto flex items-center gap-1 rounded-full border border-emerald-400/40 bg-emerald-500/10 px-3 py-1.5 text-xs font-semibold text-emerald-200"
        >
          <Plus className="h-3.5 w-3.5" /> {t.addRoomTitle}
        </button>
      </div>

      {/* 部屋を追加（開閉式・既定は閉じる） */}
      {showAdd && (
        <div className="clip-bevel mb-6 border border-emerald-400/20 bg-[#070a12]/80 p-5 backdrop-blur-xl">
          <form action={addRoom} className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label={t.roomNameLabel}>
              <input type="text" name="display_name" required placeholder="AKI" className={selCls} />
            </Field>
            <Field label={t.slugLabel}>
              <input type="text" name="slug" required placeholder="aki" pattern="[a-zA-Z0-9\-\s]+"
                className={`${selCls} font-mono lowercase`} />
            </Field>
            <Field label="棟 / Building">
              <select name="building" defaultValue={filter === "all" ? "Crane Nest" : filter} className={selCls}>
                <option value="Crane Nest">Crane Nest</option>
                <option value="Crane Nest 2">Crane Nest 2</option>
              </select>
            </Field>
            <div className="sm:col-span-2">
              <Field label={t.icalLabel}>
                <input type="text" name="airbnb_ical_url" placeholder="https://www.airbnb.com/calendar/ical/..." className={`${selCls} text-xs`} />
              </Field>
            </div>
            <p className="text-[10px] text-white/35 sm:col-span-2">💡 {t.slugHint}</p>
            <SubmitButton savedText={t.saved} idleIcon={<Plus className="h-4 w-4" />}
              className="sm:col-span-2 flex items-center justify-center gap-2 rounded-xl border border-emerald-400/50 bg-emerald-500/15 py-3 text-sm text-emerald-200 active:bg-emerald-500/30">
              {t.addRoomBtn}
            </SubmitButton>
          </form>
        </div>
      )}

      {visibleGroups.map((group) => (
        <div key={group.name} className="mb-6">
          <div className="mb-3 flex items-center gap-2">
            <BuildingBadge name={group.name} />
            <span className="text-[11px] text-white/40">{group.rooms.length} {t.tabRooms}</span>
            <span className="h-px flex-1 bg-white/10" />
          </div>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {group.rooms.map((room) => (
              <RoomManageCard key={room.id} room={room} acs={acs} lights={lights} galaxies={galaxies} nests={nests} wafus={wafus} sbError={info.error} t={t} locks={locks} locksMissing={locksMissing} lang={lang} />
            ))}
          </div>
        </div>
      ))}
    </section>
  );
}

function RoomManageCard({
  room, acs, lights, galaxies, nests, wafus, sbError, t, locks, locksMissing, lang,
}: {
  locks: AdminSesameLock[]; locksMissing: boolean; lang: AdminLang;
  room: Room;
  acs: { deviceId: string; deviceName: string }[];
  lights: { deviceId: string; deviceName: string }[];
  galaxies: { deviceId: string; deviceName: string }[];
  nests: { deviceId: string; deviceName: string }[];
  wafus: { deviceId: string; deviceName: string }[];
  sbError: string | null;
  t: T;
}) {
  const [copied, setCopied] = useState(false);
  const opt = (d: { deviceId: string; deviceName: string }) => (
    <option key={d.deviceId} value={d.deviceId}>{d.deviceName || d.deviceId}</option>
  );
  return (
    <div className="clip-bevel overflow-hidden border border-cyan-400/15 bg-[#070a12]/80 backdrop-blur-xl">
      <div className="flex gap-3 p-4">
        <RoomThumb room={room} size={72} />
        <div className="min-w-0 flex-1">
          {/* 表示名の変更 (slugとQRはそのまま) */}
          <form action={renameRoom} className="flex items-center gap-1.5">
            <input type="hidden" name="room_id" value={room.id} />
            <input type="text" name="display_name" defaultValue={room.display_name} required
              className="w-full min-w-0 rounded-lg border border-transparent bg-transparent px-1 py-0.5 font-medium
                focus:border-cyan-400/50 focus:bg-black/40 focus:outline-none" />
            <SubmitButton savedText="✓" className="shrink-0 rounded-lg border border-cyan-400/30 bg-cyan-500/10 px-2 py-1 text-[10px] text-cyan-200">
              {t.rename}
            </SubmitButton>
          </form>
          <div className="mt-0.5 flex items-center gap-2">
            <p className="font-mono text-[11px] text-white/40">{room.slug}</p>
            <BuildingBadge name={buildingName(room)} />
          </div>
          <div className="mt-2 flex gap-2">
            <button onClick={async () => { await navigator.clipboard.writeText(room.url); setCopied(true); setTimeout(() => setCopied(false), 1500); }}
              className="flex items-center gap-1 rounded-lg border border-white/10 bg-white/5 px-2 py-1 text-[11px] text-white/60">
              {copied ? <Check className="h-3.5 w-3.5 text-emerald-300" /> : <Copy className="h-3.5 w-3.5" />} URL
            </button>
            <a href={room.qr} download={`qr-${room.slug}.png`}
              className="flex items-center gap-1 rounded-lg border border-white/10 bg-white/5 px-2 py-1 text-[11px] text-white/60">
              <Download className="h-3.5 w-3.5" /> QR
            </a>
          </div>
        </div>
        <img src={room.qr} alt="QR" className="h-16 w-16 rounded-lg bg-white p-1" />
      </div>

      {/* 鍵（Sesame）: Sesame 一覧から選ぶ */}
      {!locksMissing && (
        <div className="border-t border-white/10 p-4">
          <RoomLockForm roomId={room.id} value={room.sesame_lock_id ?? null} hasLegacy={!!room.has_lock && !room.sesame_lock_id} locks={locks} lang={lang} />
        </div>
      )}

      {/* デバイス割り当て */}
      <div className="border-t border-white/10 p-4">
        {sbError ? (
          <p className="text-[11px] text-amber-300/80">{sbError}</p>
        ) : (
          <form action={assignDevices} className="flex flex-wrap items-end gap-2">
            <input type="hidden" name="room_id" value={room.id} />
            <label className="flex-1 text-[11px] text-white/50">{t.ac}
              <select name="ac" defaultValue={room.ac_device_id ?? ""} className={`${selCls} mt-1 py-2 text-xs`}>
                <option value="">{t.none}</option>{acs.map(opt)}
              </select>
            </label>
            <label className="flex-1 text-[11px] text-white/50">{t.light}
              <select name="light" defaultValue={room.light_device_id ?? ""} className={`${selCls} mt-1 py-2 text-xs`}>
                <option value="">{t.none}</option>{lights.map(opt)}
              </select>
            </label>
            {/* ギャラクシーモード: プラネタリウムプロジェクターのSwitchBot (割り当てるとゲスト画面に出現) */}
            <label className="w-full text-[11px] text-violet-300/80">
              <span className="flex items-center gap-1">{t.galaxy}
                {room.galaxy_device_id && <span className="rounded-full bg-violet-500/20 px-1.5 py-0.5 text-[9px] tracking-widest text-violet-200">ENABLED</span>}
              </span>
              <select name="galaxy" defaultValue={room.galaxy_device_id ?? ""} className={`${selCls} mt-1 border-violet-400/30 py-2 text-xs`}>
                <option value="">{t.none}</option>{galaxies.map(opt)}
              </select>
            </label>
            {/* NESTモード: 藤編みボールランプのSwitchBot (割り当てるとゲスト画面に出現) */}
            <label className="w-full text-[11px] text-amber-300/80">
              <span className="flex items-center gap-1">{t.nest}
                {room.nest_device_id && <span className="rounded-full bg-amber-500/20 px-1.5 py-0.5 text-[9px] tracking-widest text-amber-200">ENABLED</span>}
              </span>
              <select name="nest" defaultValue={room.nest_device_id ?? ""} className={`${selCls} mt-1 border-amber-400/30 py-2 text-xs`}>
                <option value="">{t.none}</option>{nests.map(opt)}
              </select>
            </label>
            {/* 和風ライト(行灯): スマート電球のSwitchBot (割り当てるとゲスト画面に出現) */}
            <label className="w-full text-[11px] text-rose-300/80">
              <span className="flex items-center gap-1">{t.wafu}
                {room.wafu_device_id && <span className="rounded-full bg-rose-500/20 px-1.5 py-0.5 text-[9px] tracking-widest text-rose-200">ENABLED</span>}
              </span>
              <select name="wafu" defaultValue={room.wafu_device_id ?? ""} className={`${selCls} mt-1 border-rose-400/30 py-2 text-xs`}>
                <option value="">{t.none}</option>{wafus.map(opt)}
              </select>
            </label>
            <SubmitButton savedText={t.saved} className="rounded-lg border border-emerald-400/50 bg-emerald-500/15 px-3 py-2 text-xs text-emerald-200">{t.save}</SubmitButton>
          </form>
        )}
      </div>

      {/* エアコンの暖房・冷房 (DIY 登録は SwitchBot アプリのボタン名をそのまま) */}
      {room.ac_device_id && (
        <div className="border-t border-white/10 p-4">
          {!room.ac_climate ? (
            <p className="text-[11px] text-amber-300/80">❄️🔥 暖房・冷房の登録には Supabase で supabase/migration_ac_climate.sql を実行してください</p>
          ) : (
            <form action={saveAcClimate} className="grid grid-cols-2 gap-2">
              <input type="hidden" name="room_id" value={room.id} />
              <p className="col-span-2 text-[11px] font-bold tracking-widest text-sky-200/80">❄️🔥 エアコン（暖房・冷房）</p>
              <label className="col-span-2 text-[11px] text-white/50">つけ方
                <select name="policy" defaultValue={room.ac_climate.policy} className={`${selCls} mt-1 py-2 text-xs`}>
                  <option value="auto">自動（季節 + 外の気温：24℃以上→冷房／18℃以下→暖房）</option>
                  <option value="cool">いつも冷房</option>
                  <option value="heat">いつも暖房</option>
                  <option value="power">つける・消すだけ（冷房・暖房をエアコンが自分で決める新しいエアコン）</option>
                </select>
                <span className="mt-1 block text-[10px] leading-relaxed text-white/40">「つける・消すだけ」にすると、上の「デバイス割り当て」のエアコンの電源を入れる・切るだけになります（下の冷房用・暖房用・ボタン名・℃は使いません）。</span>
              </label>
              <label className="text-[11px] text-sky-300/80">冷房用のエアコン
                <select name="cool_dev" defaultValue={room.ac_climate.cool_dev ?? ""} className={`${selCls} mt-1 py-2 text-xs`}>
                  <option value="">（使わない）</option>{acs.map(opt)}
                </select>
              </label>
              <label className="text-[11px] text-orange-300/80">暖房用のエアコン
                <select name="heat_dev" defaultValue={room.ac_climate.heat_dev ?? ""} className={`${selCls} mt-1 py-2 text-xs`}>
                  <option value="">（使わない）</option>{acs.map(opt)}
                </select>
              </label>
              <p className="col-span-2 text-[10px] leading-relaxed text-white/40">SwitchBot で冷房と暖房を別の機器として登録している場合は、上の 2 つを選ぶだけで OK です（下のボタン名は空欄のまま）。消すときは「デバイス割り当て」のエアコンで消します。</p>
              <label className="text-[11px] text-sky-300/80">冷房のボタン名（DIY）
                <input name="cool_cmd" defaultValue={room.ac_climate.cool_cmd} placeholder="例：冷房" className={`${selCls} mt-1 py-2 text-xs`} />
              </label>
              <label className="text-[11px] text-orange-300/80">暖房のボタン名（DIY）
                <input name="heat_cmd" defaultValue={room.ac_climate.heat_cmd} placeholder="例：暖房" className={`${selCls} mt-1 py-2 text-xs`} />
              </label>
              <label className="text-[11px] text-white/50">停止のボタン名（DIY・任意）
                <input name="off_cmd" defaultValue={room.ac_climate.off_cmd} placeholder="例：停止" className={`${selCls} mt-1 py-2 text-xs`} />
              </label>
              <div className="flex gap-2">
                <label className="flex-1 text-[11px] text-sky-300/80">冷房℃
                  <input name="cool_temp" type="number" min={16} max={30} defaultValue={room.ac_climate.cool_temp} className={`${selCls} mt-1 py-2 text-xs`} />
                </label>
                <label className="flex-1 text-[11px] text-orange-300/80">暖房℃
                  <input name="heat_temp" type="number" min={16} max={30} defaultValue={room.ac_climate.heat_temp} className={`${selCls} mt-1 py-2 text-xs`} />
                </label>
              </div>
              <p className="col-span-2 text-[10px] leading-relaxed text-white/40">ボタン名は SwitchBot アプリでこのエアコンに学習させたボタンの名前と完全に同じにしてください（空欄なら「エアコン」登録として温度で指定）。℃は「エアコン」登録のときに使います。</p>
              <div className="col-span-2"><SubmitButton savedText={t.saved} className="rounded-lg border border-emerald-400/50 bg-emerald-500/15 px-3 py-2 text-xs text-emerald-200">{t.save}</SubmitButton></div>
            </form>
          )}
        </div>
      )}

      {/* 画像: ファイルアップロード */}
      <form action={uploadRoomImage} className="flex items-end gap-2 border-t border-white/10 p-4">
        <input type="hidden" name="room_id" value={room.id} />
        <label className="flex-1 text-[11px] text-white/50">
          <span className="flex items-center gap-1"><ImageIcon className="h-3 w-3" /> {t.uploadImage} <span className="text-white/30">(≤4MB)</span></span>
          <input type="file" name="image" accept="image/*,video/*" required
            className="mt-1 block w-full text-xs text-white/70 file:mr-2 file:rounded-lg file:border file:border-violet-400/50
              file:bg-violet-500/15 file:px-3 file:py-1.5 file:text-violet-200" />
        </label>
        <SubmitButton savedText={t.saved} idleIcon={<Upload className="h-3.5 w-3.5" />}
          className="rounded-lg border border-violet-400/50 bg-violet-500/15 px-3 py-2 text-xs text-violet-200">{t.uploadImage}</SubmitButton>
      </form>

      {/* 画像URL (任意・直接指定したい場合) */}
      <form action={updateRoomImage} className="flex items-end gap-2 border-t border-white/10 px-4 pb-4">
        <input type="hidden" name="room_id" value={room.id} />
        <label className="flex-1 text-[11px] text-white/50">
          <span className="flex items-center gap-1"><ImageIcon className="h-3 w-3" /> {t.imageUrlLabel}</span>
          <input type="text" name="image_url" defaultValue={room.image_url ?? ""} placeholder="https://... or /rooms/room-xxx.jpg" className={`${selCls} mt-1 py-2 text-xs`} />
        </label>
        <SubmitButton savedText={t.saved} className="rounded-lg border border-violet-400/50 bg-violet-500/15 px-3 py-2 text-xs text-violet-200">{t.save}</SubmitButton>
      </form>

      {/* ウェルカム / 退室クリーンアップ */}
      <div className="grid grid-cols-2 gap-2 border-t border-white/10 p-4">
        <SceneButton slug={room.slug} action="welcome" label={t.welcomeScene} tone="emerald" />
        <SceneButton slug={room.slug} action="away" label={t.checkoutOff} tone="amber" />
        {room.wafu_device_id && (
          <div className="col-span-2">
            <SceneButton slug={room.slug} action="welcome_cozy" label={t.cozyScene} tone="rose" />
          </div>
        )}
        {room.wafu_device_id && (
          <div className="col-span-2">
            <SceneButton slug={room.slug} action="welcome_hana" label={t.hanaScene} tone="pink" />
          </div>
        )}
      </div>

      {/* ジオフェンス (位置制限) */}
      <form action={updateGeofence} className="border-t border-white/10 p-4">
        <input type="hidden" name="room_id" value={room.id} />
        {/* タイトル + 大きめON/OFFトグル (現在状態を表示) */}
        <div className="mb-3 flex items-center justify-between gap-3">
          <p className="text-[11px] text-white/50">📍 {t.geofenceTitle}</p>
          <label className="inline-flex cursor-pointer items-center gap-2">
            <input type="checkbox" name="geofence_on" aria-label={t.geofenceEnable} defaultChecked={room.radius > 0} className="peer sr-only" />
            <span className="font-mono text-[10px] tracking-widest text-white/40 peer-checked:hidden">OFF</span>
            <span className="hidden font-mono text-[10px] tracking-widest text-emerald-300 peer-checked:inline">ON</span>
            <span className="relative h-6 w-11 rounded-full bg-white/15 transition-colors peer-checked:bg-emerald-500/70
              after:absolute after:left-0.5 after:top-0.5 after:h-5 after:w-5 after:rounded-full after:bg-white after:shadow
              after:transition-transform after:content-[''] peer-checked:after:translate-x-5" />
          </label>
        </div>
        <p className="mb-2 text-[10px] text-white/35">{t.geofenceHint}</p>
        <div className="flex items-end gap-2">
          <input type="text" name="lat" inputMode="decimal" defaultValue={room.lat ?? ""} placeholder="lat 35.0000" className={`${selCls} py-2 text-xs`} />
          <input type="text" name="lng" inputMode="decimal" defaultValue={room.lng ?? ""} placeholder="lng 135.0000" className={`${selCls} py-2 text-xs`} />
          <input type="text" name="radius" inputMode="numeric" defaultValue={room.radius || 150} placeholder="150" className="w-20 rounded-xl border border-white/10 bg-black/40 px-2 py-2 text-center text-xs text-white" />
          <SubmitButton savedText={t.saved} className="rounded-lg border border-cyan-400/50 bg-cyan-500/15 px-3 py-2 text-xs text-cyan-200">{t.save}</SubmitButton>
        </div>
      </form>
    </div>
  );
}

function SceneButton({ slug, action, label, tone }: {
  slug: string; action: "welcome" | "welcome_cozy" | "welcome_hana" | "away"; label: string; tone: "emerald" | "amber" | "rose" | "pink";
}) {
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const run = async () => {
    setBusy(true); setDone(false);
    try {
      await fetch("/api/admin/test-device", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ roomSlug: slug, action }),
      });
      setDone(true); setTimeout(() => setDone(false), 2000);
    } catch { /* ignore */ }
    setBusy(false);
  };
  const cls = tone === "emerald"
    ? "border-emerald-400/40 bg-emerald-500/10 text-emerald-200 active:bg-emerald-500/20"
    : tone === "rose"
    ? "border-rose-400/40 bg-rose-500/10 text-rose-200 active:bg-rose-500/20"
    : tone === "pink"
    ? "border-pink-300/40 bg-pink-400/10 text-pink-100 active:bg-pink-400/20"
    : "border-amber-400/40 bg-amber-500/10 text-amber-200 active:bg-amber-500/20";
  const Icon = action === "welcome" ? Home : action === "welcome_cozy" || action === "welcome_hana" ? LampFloor : PowerOff;
  return (
    <button onClick={run} disabled={busy}
      className={`flex w-full items-center justify-center gap-2 rounded-xl border py-2.5 text-xs disabled:opacity-50 ${cls}`}>
      {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : done ? <Check className="h-4 w-4 text-emerald-300" /> : <Icon className="h-4 w-4" />}
      {label}
    </button>
  );
}

function RoomThumb({ room, size }: { room: Room; size: number }) {
  if (room.image_url) {
    const isVid = /\.(mp4|webm|mov|m4v|ogv)(\?.*)?$/i.test(room.image_url);
    if (isVid) {
      // #t=0.1 で先頭フレームを静止表示 (ポスター代わり・再生しないので軽い)
      const frame = room.image_url.includes("#") ? room.image_url : `${room.image_url}#t=0.1`;
      return (
        <video src={frame} width={size} height={size} muted playsInline preload="metadata"
          style={{ width: size, height: size }}
          className="shrink-0 rounded-xl bg-black/30 object-cover"
          onError={(e) => { e.currentTarget.style.visibility = "hidden"; }} />
      );
    }
    return (
      <img src={room.image_url} alt={room.display_name} width={size} height={size}
        style={{ width: size, height: size }}
        className="shrink-0 rounded-xl object-cover"
        onError={(e) => { e.currentTarget.style.visibility = "hidden"; }} />
    );
  }
  return (
    <div style={{ width: size, height: size }}
      className="flex shrink-0 items-center justify-center rounded-xl border border-white/10 bg-white/5 text-white/30">
      <DoorOpen className="h-1/2 w-1/2" />
    </div>
  );
}

/* ---------------- Device test tab ---------------- */
function DeviceTestSection({ rooms, t }: { rooms: Room[]; t: T }) {
  // 棟ごとに「全部屋の照明・機器を一括OFF」（チェックアウト後の消し忘れ対策）
  const [busy, setBusy] = useState<string | null>(null);
  const [result, setResult] = useState<{ building: string; ok: number; total: number } | null>(null);
  const [armed, setArmed] = useState<string | null>(null); // 誤操作防止: 1度目で武装→2度目で実行
  const [roomBusy, setRoomBusy] = useState<string | null>(null); // 部屋単位OFFの実行中(room.id)
  const [roomDone, setRoomDone] = useState<string | null>(null); // 部屋単位OFFの完了表示(room.id)
  // 泊まっているゲスト (LIVE と同じデータ: パスポート登録の名前・国籍・送迎。写真は使わない)
  const [stay, setStay] = useState<Record<string, RoomLive>>({});
  useEffect(() => {
    let on = true;
    void fetch("/api/admin/live", { cache: "no-store" }).then((r) => r.json()).then((j) => { if (on && j?.ok) setStay(Object.fromEntries((j.rooms as RoomLive[]).map((x) => [x.id, x]))); }).catch(() => {});
    return () => { on = false; };
  }, []);

  const roomOff = async (room: Room) => {
    if (roomBusy) return;
    blip(); setRoomBusy(room.id); setRoomDone(null);
    try {
      const res = await fetch("/api/admin/test-device", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ roomSlug: room.slug, action: "away" }),
      });
      if (res.ok) { setRoomDone(room.id); setTimeout(() => setRoomDone((d) => (d === room.id ? null : d)), 2000); }
    } catch { /* noop */ }
    setRoomBusy(null);
  };

  const allOff = async (building: string, groupRooms: Room[]) => {
    setBusy(building); setResult(null); setArmed(null);
    let ok = 0;
    for (const room of groupRooms) {
      try {
        const res = await fetch("/api/admin/test-device", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ roomSlug: room.slug, action: "away" }),
        });
        if (res.ok) ok++;
      } catch { /* noop */ }
    }
    setBusy(null);
    setResult({ building, ok, total: groupRooms.length });
  };

  return (
    <section>
      <div className="mb-1 flex items-center gap-2 text-sm text-violet-200">
        <Wrench className="h-4 w-4" /> {t.testTitle}
      </div>
      <p className="mb-4 text-xs text-white/40">{t.testDesc}</p>

      {/* テスト用コンシェルジュ: 滞在中 → チェックアウトの日 → 送迎中 (旅立ちモード) → 降りたあと を見本のデータで */}
      <a href="/admin/test/concierge" target="_blank" rel="noopener noreferrer"
        className="mb-6 flex items-center gap-3 rounded-2xl border border-cyan-300/40 bg-cyan-400/10 px-4 py-3 text-sm text-cyan-50 hover:bg-cyan-400/15">
        <span className="text-xl">🛎️</span>
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-1.5 font-semibold">テスト用コンシェルジュ <ExternalLink className="h-3.5 w-3.5 text-cyan-200/70" /></span>
          <span className="mt-0.5 block text-[11px] text-cyan-100/60">ゲストのスマホの画面: 滞在中 → チェックアウトの日 → 送迎中（旅立ちモード）→ 降りたあと</span>
        </span>
      </a>

      {groupByBuilding(rooms).map((group) => {
        const isBusy = busy === group.name;
        const isArmed = armed === group.name;
        const res = result && result.building === group.name ? result : null;
        return (
          <div key={group.name} className="mb-6">
            <div className="mb-3 flex flex-wrap items-center gap-2">
              <BuildingBadge name={group.name} />
              <span className="text-[11px] text-white/40">{group.rooms.length} {t.tabRooms}</span>
              <span className="h-px flex-1 bg-white/10" />
              {/* 棟の全部屋を一括OFF（エアコン/照明/ギャラクシー/NEST/和風ライト） */}
              <button
                onClick={() => { blip(); if (isBusy) return; if (isArmed) { allOff(group.name, group.rooms); } else { setArmed(group.name); setTimeout(() => setArmed((a) => (a === group.name ? null : a)), 4000); } }}
                disabled={isBusy}
                className={`flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold transition ${isArmed ? "border-rose-400/70 bg-rose-500/25 text-rose-100" : "border-rose-400/40 bg-rose-500/10 text-rose-200"} disabled:opacity-50`}
                title="この棟の全部屋の照明・機器をOFF（チェックアウト後の消し忘れ対策）"
              >
                {isBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <PowerOff className="h-3.5 w-3.5" />}
                {isBusy ? "OFF中…" : isArmed ? "もう一度で実行" : "全部屋OFF"}
              </button>
            </div>

            {res && (
              <p className="mb-2 text-[11px] text-emerald-300/90">✓ {res.building}: {res.ok}/{res.total} 部屋をOFFにしました</p>
            )}

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {group.rooms.map((room) => {
                const rBusy = roomBusy === room.id;
                const rDone = roomDone === room.id;
                return (
                  <div key={room.id}
                    className="flex items-center gap-2 rounded-2xl border border-violet-400/30 bg-violet-500/10 px-3 py-2.5">
                    <a href={`/admin/test/${room.slug}`} target="_blank" rel="noopener noreferrer"
                      className="flex min-w-0 flex-1 items-center gap-2 text-sm text-violet-100">
                      <RoomThumb room={room} size={32} />
                      <span className="min-w-0">
                        <span className="flex items-center gap-1.5"><span className="truncate">{room.display_name}</span><ExternalLink className="h-3.5 w-3.5 shrink-0 text-violet-300/70" /></span>
                        {stay[room.id]?.guest && stay[room.id].occ !== "vacant"
                          ? <span className="mt-1 flex" onClick={(e) => e.preventDefault()}><GuestBadge g={stay[room.id].guest!} stay={stay[room.id].stay} room={stay[room.id].name} occ={stay[room.id].occ} /></span>
                          : stay[room.id] ? <span className="mt-0.5 block text-[11px] text-white/35">{stay[room.id].occ === "stay" ? "宿泊中" : stay[room.id].occ === "soon" ? "到着予定" : "空室"}</span> : null}
                      </span>
                    </a>
                    {/* この部屋だけOFF（エアコン/照明/機器） */}
                    <button
                      onClick={() => roomOff(room)}
                      disabled={rBusy}
                      className={`flex shrink-0 items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition disabled:opacity-50 ${rDone ? "border-emerald-400/50 bg-emerald-500/15 text-emerald-200" : "border-rose-400/40 bg-rose-500/10 text-rose-200 active:bg-rose-500/25"}`}
                      title="この部屋の照明・機器をOFF"
                    >
                      {rBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : rDone ? <Check className="h-3.5 w-3.5" /> : <PowerOff className="h-3.5 w-3.5" />}
                      {rDone ? "OFF✓" : "OFF"}
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        );
      })}
    </section>
  );
}

/* ---------------- shared ---------------- */
const selCls = "w-full rounded-xl border border-white/10 bg-black/40 px-3 py-2.5 text-sm text-white [color-scheme:dark]";
function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return <label className="text-xs text-white/60">{label}<div className="mt-1">{children}</div></label>;
}

/** Airbnb iCal を今すぐ手動同期するボタン (Cronを待たずに新規予約を取り込む)。 */
function SyncNowButton({ t }: { t: T }) {
  const [state, setState] = useState<"idle" | "busy" | "done" | "err">("idle");
  const [msg, setMsg] = useState<string | null>(null);

  const run = async () => {
    if (state === "busy") return;
    blip();
    setState("busy"); setMsg(null);
    try {
      const r = await syncNow();
      if (r.ok) {
        setState("done");
        setMsg(`+${r.added} / ~${r.updated} / -${r.cancelled}`);
      } else {
        setState("err"); setMsg(r.error ?? null);
      }
    } catch (e: any) {
      setState("err"); setMsg(e?.message ?? null);
    }
    setTimeout(() => { setState("idle"); setMsg(null); }, 5000);
  };

  return (
    <button onClick={run} disabled={state === "busy"} title={msg ?? t.syncNow}
      className="flex items-center gap-2 rounded-full border border-cyan-400/30 bg-cyan-400/10 px-3 py-2 text-xs text-cyan-100 active:scale-95 disabled:opacity-60">
      {state === "busy" ? <Loader2 className="h-4 w-4 animate-spin" />
        : state === "done" ? <Check className="h-4 w-4 text-emerald-300" />
        : <RefreshCw className="h-4 w-4" />}
      <span className="hidden sm:inline">
        {state === "busy" ? t.syncing : state === "done" ? (msg ?? t.syncDone) : state === "err" ? t.syncFail : t.syncNow}
      </span>
    </button>
  );
}

function LangSwitch({ lang, onChange }: { lang: AdminLang; onChange: (l: AdminLang) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="relative">
      <button onClick={() => setOpen((o) => !o)}
        className="flex items-center gap-1.5 rounded-full border border-white/10 bg-white/5 px-3 py-2 text-xs active:scale-95">
        <Globe className="h-4 w-4 text-cyan-300" /> {ADMIN_LANG_LABEL[lang]}
      </button>
      <AnimatePresence>
        {open && (
          <motion.ul initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }}
            className="absolute right-0 z-20 mt-2 w-32 overflow-hidden rounded-2xl border border-white/10 bg-[#0a0c14]/90 backdrop-blur-xl">
            {ADMIN_LANGS.map((l) => (
              <li key={l}>
                <button onClick={() => { onChange(l); setOpen(false); }}
                  className={`w-full px-4 py-2.5 text-left text-sm ${l === lang ? "text-cyan-300 bg-cyan-500/10" : "text-white/70 hover:bg-white/5"}`}>
                  {ADMIN_LANG_LABEL[l]}
                </button>
              </li>
            ))}
          </motion.ul>
        )}
      </AnimatePresence>
    </div>
  );
}

function FilterChip({ active, onClick, label }: { active: boolean; onClick: () => void; label: string }) {
  return (
    <button onClick={() => { if (!active) navTick(); onClick(); }}
      className={`clip-bevel-sm border px-3 py-1.5 text-xs transition ${active ? "border-cyan-400/50 bg-cyan-500/15 text-cyan-200 shadow-[0_0_14px_-4px_rgba(34,211,238,0.7)]" : "border-white/10 bg-white/5 text-white/60"}`}>
      {label}
    </button>
  );
}

function ReservationCard({ r, rooms, onSwap, t, lang }: { r: Reservation; rooms: Room[]; onSwap: () => void; t: T; lang: AdminLang }) {
  const [copied, setCopied] = useState(false);
  const active = r.status === "active";
  const assigned = !!r.assigned_room_id;
  const copyPin = async () => {
    if (!r.unlock_pin) return;
    await navigator.clipboard.writeText(r.unlock_pin);
    setCopied(true); setTimeout(() => setCopied(false), 1500);
  };
  return (
    <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}
      className={`clip-bevel border bg-[#070a12]/80 p-5 backdrop-blur-xl ${active ? "border-cyan-400/15" : "border-rose-500/25 opacity-60"}`}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <DoorOpen className="h-4 w-4 text-cyan-300" />
            <span className="font-medium">{r.room_name}</span>
            {assigned && isSwap(r) && <SwapBadge r={r} rooms={rooms} />}
            <span className={`rounded-full px-2 py-0.5 text-[10px] tracking-wide
              ${active ? "bg-emerald-500/15 text-emerald-300" : r.status === "cancelled" ? "bg-rose-500/15 text-rose-300" : "bg-white/10 text-white/50"}`}>
              {r.status}
            </span>
            <span className="rounded-full bg-white/10 px-2 py-0.5 text-[10px] text-white/50">{r.source === "ical" ? "Airbnb" : t.manual}</span>
            {r.special === "bloom" && (
              <span className="rounded-full border border-pink-300/50 bg-pink-400/15 px-2 py-0.5 text-[10px] font-semibold text-pink-100">✿ SPECIAL · BLOOM</span>
            )}
            {r.co && (
              <span className="rounded-full bg-emerald-500/20 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">✓ {CO_L[lang].done} {fmt(r.co.at, lang)}</span>
            )}
          </div>
          <p className="mt-1.5 text-xs text-white/50">{fmt(r.check_in, lang)} → {fmt(r.check_out, lang)}</p>
          {r.guest_name && <p className="text-xs text-white/40">{r.guest_name}・{r.guest_lang}</p>}
        </div>
        <button onClick={copyPin} className="shrink-0 rounded-2xl border border-cyan-400/30 bg-cyan-500/10 px-4 py-2 text-center">
          <div className="flex items-center gap-1 text-[10px] text-cyan-300/70"><KeyRound className="h-3 w-3" /> {t.pin} {copied ? "✓" : ""}</div>
          <div className="font-mono text-2xl tracking-[0.3em] text-cyan-200">{r.unlock_pin ?? "----"}</div>
        </button>
      </div>
      <div className="mt-4 flex flex-wrap gap-2">
        {r.airbnb_reservation_url && (
          <a href={r.airbnb_reservation_url} target="_blank" rel="noopener noreferrer"
            className="flex items-center gap-1.5 rounded-lg border border-rose-400/30 bg-rose-500/10 px-3 py-1.5 text-xs text-rose-200">
            <ExternalLink className="h-3.5 w-3.5" /> {t.openAirbnb}
          </a>
        )}
        {/* PINを手動設定 (Airbnb推奨コード等) */}
        <form action={setPin} className="flex items-center gap-1">
          <input type="hidden" name="id" value={r.id} />
          <input name="pin" defaultValue={r.unlock_pin ?? ""} inputMode="numeric" maxLength={6}
            className="w-16 rounded-lg border border-white/10 bg-black/40 px-2 py-1.5 text-center font-mono text-xs text-cyan-200" />
          <SubmitButton savedText={t.saved} className="rounded-lg border border-cyan-400/40 bg-cyan-500/10 px-2.5 py-1.5 text-xs text-cyan-200">{t.save}</SubmitButton>
        </form>
        <form action={regeneratePin}>
          <input type="hidden" name="id" value={r.id} />
          <SubmitButton savedText={t.saved} idleIcon={<RefreshCw className="h-3.5 w-3.5" />}
            className="flex items-center gap-1.5 rounded-lg border border-amber-400/30 bg-amber-500/10 px-3 py-1.5 text-xs text-amber-200">
            {t.regenPin}
          </SubmitButton>
        </form>
        {/* ✿ スペシャルゲスト (花あかり・ブルーム)。押すたびに ON / OFF */}
        {r.special !== undefined ? (
          <form action={setSpecialGuest}>
            <input type="hidden" name="id" value={r.id} />
            <input type="hidden" name="theme" value={r.special === "bloom" ? "" : "bloom"} />
            <SubmitButton savedText={t.saved}
              className={`rounded-lg border px-3 py-1.5 text-xs ${r.special === "bloom" ? "border-pink-300/60 bg-pink-400/25 text-pink-50" : "border-pink-300/30 bg-pink-400/5 text-pink-200/80"}`}>
              {r.special === "bloom" ? "✿ スペシャル ON（押すと OFF）" : "✿ スペシャルにする"}
            </SubmitButton>
          </form>
        ) : (
          <span className="rounded-lg border border-white/10 px-3 py-1.5 text-[11px] text-white/40">✿ スペシャル: migration_special_guest.sql を実行してください</span>
        )}
        {active && (
          <button type="button" onClick={() => { blip(); onSwap(); }}
            className="flex items-center gap-1.5 rounded-lg border border-violet-400/40 bg-violet-500/10 px-3 py-1.5 text-xs font-semibold text-violet-200">
            <DoorOpen className="h-3.5 w-3.5" /> {assigned ? "振替を変更" : "部屋を変える"}
          </button>
        )}
        {active && (
          <form action={cancelReservation}>
            <input type="hidden" name="id" value={r.id} />
            <SubmitButton savedText={t.saved} idleIcon={<Ban className="h-3.5 w-3.5" />}
              className="flex items-center gap-1.5 rounded-lg border border-rose-400/30 bg-rose-500/10 px-3 py-1.5 text-xs text-rose-200">
              {t.cancel}
            </SubmitButton>
          </form>
        )}
      </div>

    </motion.div>
  );
}

/* ---------------- お部屋の振替 (部屋を変える) ---------------- */
/** 実際に泊まる部屋 (振替していれば振替先) */
const effId = (r: Reservation) => r.assigned_room_id || r.room_id || "";
const effSlug = (r: Reservation) => r.assigned_room_slug || r.room_slug;
const isSwap = (r: Reservation) => !!r.assigned_room_id && !!r.room_id && r.assigned_room_id !== r.room_id;
const roomLabel = (rm: Room | undefined) => (rm ? rm.kanji && /[㐀-鿿]/.test(rm.kanji) ? rm.kanji : rm.display_name : "—");
const bldLabel = (rm: Room | undefined) => (rm?.building || "Crane Nest").replace(/^Crane Nest 2$/, "鶴屋2");
const overlaps = (a: Reservation, b: Reservation) => Date.parse(a.check_in) < Date.parse(b.check_out) && Date.parse(b.check_in) < Date.parse(a.check_out);
/** 振替先の合い方: 3 同じ間取り / 2 同じ広さ / 1 広い部屋へ / 0 ふつう / -1 小さめ */
const fitOf = (from: string, to: string) => SAME_LAYOUT[from] === to ? 3 : !SIZE_GROUP[from] || !SIZE_GROUP[to] ? 0 : SIZE_GROUP[from] === SIZE_GROUP[to] ? 2 : SIZE_GROUP[to] === "L" ? 1 : SIZE_GROUP[from] === "L" ? -1 : 0;
const md = (iso: string) => { const d = new Date(Date.parse(iso) + 9 * 3600e3); return `${d.getUTCMonth() + 1}/${d.getUTCDate()}`; };

/** 振替の印: 予約の行「振替 → 松（お客さんには春）」/ 今日の表の泊まる部屋の行「振替：予約は春（お客さんには春）」 */
function SwapBadge({ r, rooms, here }: { r: Reservation; rooms: Room[]; here?: boolean }) {
  const byId = new Map(rooms.map((x) => [x.id, x]));
  const bk = roomLabel(byId.get(r.room_id || "")), to = roomLabel(byId.get(r.assigned_room_id || ""));
  const as = String(r.assigned_view || "").startsWith(VIEW_BOOKED);
  return (
    <span className="rounded-full border border-violet-400/40 bg-violet-500/15 px-2 py-0.5 text-[10px] font-semibold text-violet-200">
      {here ? `振替：予約は${bk}` : `振替 → ${to}`}{as ? `（お客さんには${bk}）` : ""}
    </span>
  );
}

/** ダブルブッキング (同じ部屋に日にちが重なる予約)。まだ終わっていないものだけ */
export function DupAlerts({ rooms, reservations, onSwap }: { rooms: Room[]; reservations: Reservation[]; onSwap: (r: Reservation) => void }) {
  const now = Date.now();
  const byId = new Map(rooms.map((x) => [x.id, x]));
  const act = reservations.filter((r) => r.status === "active" && Date.parse(r.check_out) > now && effId(r));
  const pairs: [Reservation, Reservation][] = [];
  for (let i = 0; i < act.length; i++) for (let j = i + 1; j < act.length; j++) if (effId(act[i]) === effId(act[j]) && overlaps(act[i], act[j])) pairs.push([act[i], act[j]]);
  if (!pairs.length) return null;
  return (
    <div className="mb-4 grid gap-2">
      {pairs.map(([a, b]) => {
        // 振り替えるのは、あとから入る (まだ入っていない) ほう
        const mv = Date.parse(a.check_in) <= Date.parse(b.check_in) ? b : a, stay = mv === a ? b : a;
        const room = byId.get(effId(mv)), k0 = roomLabel(room);
        const free = rooms.filter((x) => x.is_active && x.id !== effId(mv) && fitOf(k0, roomLabel(x)) >= 2 && !act.some((y) => y.id !== mv.id && effId(y) === x.id && overlaps(y, mv)))
          .sort((a, b) => fitOf(k0, roomLabel(b)) - fitOf(k0, roomLabel(a)));
        const same = free[0], sameFree = !!same;
        return (
          <div key={a.id + b.id} className="flex flex-wrap items-center gap-3 rounded-xl border border-rose-400/40 bg-rose-500/10 px-4 py-3">
            <span className="text-lg">⚠</span>
            <div className="min-w-0 flex-1 text-xs leading-relaxed text-rose-100">
              <b className="text-rose-200">{roomLabel(room)}</b> に同じ日の予約が 2 件あります：
              {stay.guest_name || "ゲスト"}（{md(stay.check_in)}〜{md(stay.check_out)}）・{mv.guest_name || "ゲスト"}（{md(mv.check_in)}〜{md(mv.check_out)}）
              {sameFree && <><br />空いている{fitOf(k0, roomLabel(same)) === 3 ? "同じ間取り" : "同じ広さ"}：<b className="text-rose-200">{roomLabel(same)}（{bldLabel(same)}）</b></>}
            </div>
            <button type="button" onClick={() => { blip(); onSwap(mv); }}
              className="rounded-lg bg-gradient-to-r from-violet-500 to-indigo-400 px-4 py-2 text-xs font-semibold text-white">
              {mv.guest_name || "あとの予約"} を振り替える
            </button>
          </div>
        );
      })}
    </div>
  );
}

/** 「部屋を変える」: 1 どの部屋へ 2 お客さんへの見せ方 3 お知らせ → 振り替える */
export function SwapDialog({ r, rooms, reservations, onClose }: { r: Reservation; rooms: Room[]; reservations: Reservation[]; onClose: () => void }) {
  const byId = new Map(rooms.map((x) => [x.id, x]));
  const booked = byId.get(r.room_id || "");
  const bk = roomLabel(booked);
  const others = reservations.filter((x) => x.id !== r.id && x.status === "active" && overlaps(x, r));
  const busy = (id: string) => others.some((x) => effId(x) === id);
  const cands = rooms.filter((x) => x.is_active && x.id !== r.room_id)
    .sort((a, b) => fitOf(bk, roomLabel(b)) - fitOf(bk, roomLabel(a))
      || Number((b.building || "Crane Nest") === (booked?.building || "Crane Nest")) - Number((a.building || "Crane Nest") === (booked?.building || "Crane Nest"))
      || Number(busy(a.id)) - Number(busy(b.id)));
  const first = isSwap(r) ? r.assigned_room_id! : (cands.find((x) => !busy(x.id))?.id ?? "");
  const [to, setTo] = useState<string>(first);
  const [asBooked, setAsBooked] = useState<boolean>(isSwap(r) ? String(r.assigned_view || "").startsWith(VIEW_BOOKED) : true);
  // お知らせカードは、ふだんは出さない (必要なときだけ ON)
  const [notice, setNotice] = useState<boolean>(isSwap(r) ? !String(r.assigned_view || "").includes("quiet") : false);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const dest = byId.get(to);
  const dl = roomLabel(dest);
  const noCol = r.assigned_view === undefined;
  const submit = async (room: string) => {
    setSaving(true); setErr(null);
    const fd = new FormData(); fd.set("id", r.id); fd.set("room", room); fd.set("view", asBooked ? "booked" : ""); fd.set("notice", notice ? "1" : "");
    const res = await swapRoom(fd).catch((e) => ({ ok: false, error: String(e) }));
    setSaving(false);
    if (res.ok) { sfxConfirm(); onClose(); } else setErr(res.error || "保存できませんでした");
  };
  const opt = (on: boolean, title: string, sub: string, click: () => void) => (
    <button type="button" onClick={click}
      className={`mb-2 flex w-full gap-3 rounded-xl border px-3 py-2.5 text-left text-[13px] ${on ? "border-violet-400/70 bg-violet-500/15" : "border-white/10 bg-white/[0.03]"}`}>
      <span className={`mt-0.5 h-4 w-4 flex-none rounded-full ${on ? "border-[5px] border-violet-400" : "border-2 border-white/30"}`} />
      <span>{title}<small className="block text-[11px] text-white/50">{sub}</small></span>
    </button>
  );
  const Step = ({ n, children }: { n: number; children: React.ReactNode }) => (
    <div className="mb-2 mt-4 flex items-center gap-2 text-[11px] tracking-widest text-white/55">
      <span className="grid h-[18px] w-[18px] place-items-center rounded-full bg-violet-500 text-[10px] font-bold tracking-normal text-white">{n}</span>{children}
    </div>
  );
  // body に直接出す (画面の切り替えの動きの中だと、下のメニューの後ろに隠れるため)
  return createPortal(
    <div className="fixed inset-0 z-[200] flex items-center justify-center bg-black/70 p-3 backdrop-blur-sm" onClick={onClose}>
      <div className="flex max-h-[92vh] w-full max-w-md flex-col overflow-hidden rounded-2xl border border-white/10 bg-[#0c1019] shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="overflow-y-auto px-5 pb-2 pt-5">
          <h3 className="text-base font-semibold text-white">お部屋の振替</h3>
          <div className="mt-3 flex items-center gap-3 rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2.5 text-xs">
            <b className="text-white">{r.guest_name || "ゲスト"}</b>
            <span className="flex-1 text-white/50">{md(r.check_in)}〜{md(r.check_out)}</span>
            <span className="rounded-full border border-white/15 px-2 py-0.5 text-white/80">予約：{bk}（{bldLabel(booked)}）</span>
          </div>

          <Step n={1}>どのお部屋に移す？</Step>
          {cands.map((x) => {
            const b = busy(x.id), fit = fitOf(bk, roomLabel(x));
            return (
              <button key={x.id} type="button" disabled={b} onClick={() => setTo(x.id)}
                className={`mb-1.5 flex w-full items-center gap-3 rounded-xl border px-3 py-2 text-left text-[13px] disabled:cursor-not-allowed disabled:opacity-35 ${to === x.id ? "border-violet-400/70 bg-violet-500/15" : "border-white/10 bg-white/[0.03]"}`}>
                <b className="w-7 text-white">{roomLabel(x)}</b>
                <span className="flex-1 text-[11px] text-white/50">{bldLabel(x)}</span>
                {b ? <span className="rounded-full border border-rose-400/30 px-2 py-0.5 text-[10px] text-rose-300/80">予約あり</span>
                  : fit === 3 ? <span className="rounded-full border border-emerald-400/40 bg-emerald-500/10 px-2 py-0.5 text-[10px] text-emerald-300">同じ間取り</span>
                  : fit === 2 ? <span className="rounded-full border border-cyan-400/35 bg-cyan-500/10 px-2 py-0.5 text-[10px] text-cyan-200">同じ広さ</span>
                  : fit === 1 ? <span className="rounded-full border border-amber-400/40 bg-amber-500/10 px-2 py-0.5 text-[10px] text-amber-200">広いお部屋</span>
                  : fit === -1 ? <span className="rounded-full border border-white/15 px-2 py-0.5 text-[10px] text-white/50">小さめ</span> : null}
              </button>
            );
          })}

          <Step n={2}>お客さんにどう見せる？</Step>
          {opt(!asBooked, `${dl}として案内`, `部屋名もデザインも「${dl}」`, () => setAsBooked(false))}
          {opt(asBooked, `${bk}として案内`, `看板を「${bk}」に付け替えます。画面は全部「${bk}」、建物の案内だけ${bldLabel(dest)}`, () => setAsBooked(true))}

          <Step n={3}>お知らせ</Step>
          <button type="button" onClick={() => setNotice((v) => !v)} className="flex w-full items-center justify-between border-b border-white/10 py-2.5 text-left text-[13px] text-white/90">
            お客さんにお知らせカードを出す（4か国語）
            <span className={`relative h-5 w-9 flex-none rounded-full transition ${notice ? "bg-violet-500" : "bg-white/15"}`}><span className={`absolute top-0.5 h-4 w-4 rounded-full bg-white transition-all ${notice ? "left-[18px]" : "left-0.5"}`} /></span>
          </button>
          {asBooked && <p className="mt-2 text-[11px] leading-relaxed text-white/45">看板の付け替え（入る日の朝）と戻し（チェックアウト後）は、スマホにお知らせします。</p>}

          <div className="mb-1 mt-4 text-[11px] tracking-widest text-white/55">振り替えると、こうなります</div>
          <div className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 rounded-xl border border-dashed border-white/15 bg-black/30 px-3 py-2.5 text-[11.5px]">
            <span className="text-white/45">鍵</span><span>{dl}のドア ＋ {dest?.building || "Crane Nest"} エントランス</span>
            <span className="text-white/45">照明・エアコン</span><span>{dl}（自動準備・自動オフも）</span>
            <span className="text-white/45">建物の案内</span><span>{bldLabel(dest)}（入口・道順）</span>
            <span className="text-white/45">送迎の行き先</span><span>{bldLabel(dest)}</span>
            <span className="text-white/45">画面の表示</span><span>{asBooked ? bk : dl}</span>
          </div>
          {noCol && <p className="mt-2 text-[11px] text-amber-300">※ 見せ方の保存には supabase/migration_room_view.sql の実行が必要です（今は部屋だけ変わります）</p>}
          {err && <p className="mt-2 text-[11px] text-rose-300">{err}</p>}
        </div>
        <div className="flex gap-2 border-t border-white/10 bg-[#0c1019] px-5 py-3">
          {isSwap(r) && (
            <button type="button" disabled={saving} onClick={() => submit("")} className="rounded-xl border border-white/15 px-3 py-2.5 text-xs text-white/70">元の部屋に戻す</button>
          )}
          <button type="button" onClick={onClose} className="flex-1 rounded-xl border border-white/15 py-2.5 text-sm text-white/80">やめる</button>
          <button type="button" disabled={!to || saving} onClick={() => submit(to)}
            className="flex flex-[1.4] items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-violet-500 to-indigo-400 py-2.5 text-sm font-semibold text-white disabled:opacity-50">
            {saving && <Loader2 className="h-4 w-4 animate-spin" />}{dl}に振り替える
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
