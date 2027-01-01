/**
 * NFC シール / QR から開くゲスト用ガイド (/g/[部屋])。ゲストの 4 桁で確認してから見られる (lib/nfcGate.ts)。
 *   部屋: rooms.slug (例 haru) か漢字 (春)。"lounge" などそれ以外は共用スペース用 (鍵のガイドなし)
 *   出発の日 (チェックアウトが今日・明日) の予約があって、Crane Nest の送迎予約が りんくう / 空港 なら、空港までの行き方を出す
 */
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { toCabinRoom, guestWifi } from "@/lib/cabinData";
import { loadReservations } from "@/lib/driverData";
import { loadCraneNestDrops, checkinLinkFor } from "@/lib/craneNest";
import { hasRoomLock, LOCK_T } from "@/lib/cabinLock";
import { TOILET_T } from "@/lib/cabinToilet";
import { CHECKIN_DEFAULT_URL, roomGuideOf } from "@/lib/cabinAiTalk";
import { jstDay } from "@/lib/driverLogic";
import { NFC_HTML } from "@/lib/nfcPage";
import { WELCOME_AV } from "@/lib/welcomeAssets";
import { roomIcon } from "@/lib/roomIcon";
import { CO_T, checkoutWindow, coTime } from "@/lib/checkoutText";
import { getWakeState } from "@/lib/wakeAuto";
import { WAKE_T, type WakeState } from "@/lib/wakeAutoLogic";
import type { GuideCheckout } from "@/lib/nfcGate";
import { lightState, type LightPref } from "@/lib/arrivalLight";
import { toCountryCode } from "@/lib/countryCode";
import { cookies } from "next/headers";
import { listDevices, deviceCookieName, verifyDevice, MAX_DEVICES } from "@/lib/roomDeviceKeys";
import { reservationView, isSwapped, showsBooked, swapQuiet, SAME_LAYOUT } from "@/lib/roomView";
import { airportGuideFromDrop, airportGuideFromStartedTrip, findAirportReservation, findCurrentReservation, isOwnDepartureDrop, type GuestAirportGuide } from "@/lib/guestAirportGuide";

export interface NfcData {
  room: { kanji: string; en: string } | null; /** 部屋のイラスト (無ければ漢字を出す) */ icon: string | null; slug: string | null; knob: boolean; natsu: boolean; roomKey: string | null; entKey: string | null; trip: string; ck: string;
  /** 手動で開けるための暗証番号 (本人確認が済んだゲストにだけ入れる) */
  codes: { ent: string | null; room: string | null } | null;
  /** チェックアウトのボタン (チェックアウト日の朝 6 時から・本人確認済みのゲストだけ) */
  co: { open: boolean; done: string | null; time: string; href: string; T: typeof CO_T } | null;
  /** 早朝便の自動光目覚まし (前の晩 20:00 〜 点灯まで) */
  wake: { st: WakeState; api: string; T: typeof WAKE_T } | null;
  /** お部屋の明かり (和の灯り ⇄ ふつう)。宿泊中で和風ライトがある部屋だけ */
  light: { api: string; pref: LightPref | null; arrived: boolean; special?: boolean } | null;
  /** 宿泊中・到着前のゲスト: 「到着までに」カード (明かり → チェックイン手続き) を出す */
  arrive: { arrived: boolean } | null;
  /** 🌏 WELCOME 地球儀 (パスポート登録が済んだ宿泊中のゲスト): 代表者の名前・国 (ISO 2 文字)・人数 */
  wc: { nm: string; cc: string | null; np: number; /** 車内 (iPad・お父さんのスマホ) でもう流れた */ car: boolean } | null;
  G: { LOCK_T: typeof LOCK_T; TOILET_T: typeof TOILET_T };
  /** 出発の日: 送迎の行き先が駅 (りんくうタウン・日根野) なら「次の電車」の案内 (public/cabin/transit) */
  train: { st: "rinku" | "hineno"; href: string } | null;
  airportGuide: GuestAirportGuide | null;
  /** ホーム画面のアイコン (春・夏・秋・冬の部屋はその季節、ほかは今の季節) と名前 */
  home: { icon: string; title: string };
  /** 新しいコンシェルジュ (v2) 用: 滞在の日付 (日本時間 m/d)・泊数・人数 */
  stay?: { in: string; out: string; nights: number; pax: number } | null;
  /** 新しいコンシェルジュ (v2) 用: ゲスト Wi-Fi (お父さんのスマホで変えたもの) */
  wifi?: { ssid: string; pass: string } | null;
  /** 新しいコンシェルジュ (v2) 用: お迎えの送迎で今まさに乗っている (場面「送迎中」) */
  riding?: boolean;
  /** お部屋の鍵として登録したスマホ (null = 表がまだ無い)。me = このスマホ */
  rkeys?: { id: string; label: string; method: string; at: string; me: boolean }[] | null; rmax?: number;
  /** 新しいコンシェルジュ (v2) 用: お部屋の操作 (本人確認済み・宿泊中だけ)。銀河の自動 OFF 時刻・Dream Fade の開始・光目覚まし・最後に操作した状態 */
  /** 鍵のシート (タッチで開く・コンシェルジュの「エントランス」)。lib/tapKey.ts */
  key?: import("@/lib/tapKey").TapKeyInfo | null;
  /** おやすみタグ: 出発の日のチェックアウト時刻と送迎予約 (行き先・出発・便) */
  plan?: { co: string; drop: { date: string | null; dep: string | null; dest: string | null; term: string | null; intent: string | null; flightAt: string | null; pax: number } | null } | null;
  /** おやすみタグ (/n/[部屋]) から開いた */
  nite?: boolean;
  /** お部屋の振替 (本人確認済みのゲスト): 実際の建物・見せている部屋の名前・予約の部屋・同じ間取りか。quiet = お知らせカードを出さない */
  swap?: { id: string; b: string; show: string; en: string; booked: string; as: boolean; same: boolean; quiet: boolean } | null;
  ctl?: { slug: string; wafu: boolean; galaxy: boolean; gxOff: string | null; df: string | null; alarm: { at: string; mode: string | null } | null; last: { light?: 0 | 1; wafu?: 0 | 1; ac?: 0 | 1 } } | null;
}

type Season = "spring" | "summer" | "autumn" | "winter";
const ROOM_SEASON: Record<string, Season> = { "春": "spring", "夏": "summer", "秋": "autumn", "冬": "winter" };
/** 今の季節 (日本時間の月: 3-5 春 / 6-8 夏 / 9-11 秋 / 12-2 冬) */
export function seasonNow(ms = Date.now()): Season {
  const m = new Date(ms + 9 * 3600e3).getUTCMonth() + 1;
  return m >= 3 && m <= 5 ? "spring" : m >= 6 && m <= 8 ? "summer" : m >= 9 && m <= 11 ? "autumn" : "winter";
}
export const homeIconFor = (kanji: string | null | undefined, ms = Date.now()) =>
  `/nfc/home/${(kanji && ROOM_SEASON[kanji]) || seasonNow(ms)}`;

export async function nfcData(key: string, codes: { ent: string | null; room: string | null } | null = null, co: GuideCheckout | null = null, rid: string | null = null, airportRid: string | null = rid): Promise<NfcData> {
  const out: NfcData = { room: null, icon: null, slug: null, knob: false, natsu: false, roomKey: null, entKey: null, trip: "none", ck: CHECKIN_DEFAULT_URL, codes, co: null, train: null, airportGuide: null, wake: null, light: null, arrive: null, wc: null, G: { LOCK_T, TOILET_T }, home: { icon: homeIconFor(null), title: "Crane Nest" } };
  const k = decodeURIComponent(key || "").trim().toLowerCase();
  try {
    const [{ data }, entQ] = await Promise.all([
      supabaseAdmin.from("rooms").select("*").eq("is_active", true),
      supabaseAdmin.from("entrances").select("slug, building").eq("is_active", true).order("slug").then((r) => r, () => ({ data: null } as any)),
    ]);
    const ents = ((entQ as any)?.data ?? []) as any[];
    // スマートキー: エントランス (共用スペースは Crane Nest の棟、部屋はその部屋の棟)
    const entOf = (b: string) => ents.find((e) => (e.building || "Crane Nest") === b) ?? ents[0] ?? null;
    { const e0 = entOf("Crane Nest"); if (e0) out.entKey = `/key/${encodeURIComponent(e0.slug)}`; }
    const rooms = ((data ?? []) as any[]).map((r) => ({ raw: r, c: toCabinRoom(r) }));
    const hit = rooms.find((r) => String(r.raw.slug || "").toLowerCase() === k || r.c.kanji === k || r.c.slug === k);
    if (!hit) return out;
    if (co) {
      const w = checkoutWindow(co.checkOut, Date.now());
      if (co.done || w.open) out.co = { open: w.open, done: co.done, time: coTime(co.checkOut), href: `/checkout/${encodeURIComponent(hit.raw.slug)}?via=concierge`, T: CO_T };
    }
    out.home = { icon: homeIconFor(hit.c.kanji), title: `Crane Nest ${hit.c.kanji}` };
    out.room = { kanji: hit.c.kanji, en: hit.c.en || "" }; out.icon = (await roomIcon(String(hit.raw.id), hit.c.kanji)).url; out.slug = String(hit.raw.slug); out.roomKey = `/room/${encodeURIComponent(hit.raw.slug)}`;
    { const e = entOf(hit.c.building || hit.raw.building || "Crane Nest"); out.entKey = e ? `/key/${encodeURIComponent(e.slug)}` : out.entKey; } out.knob = hasRoomLock(hit.raw.slug); out.natsu = roomGuideOf(hit.raw.slug) === "natsu";
    if (rid) {
      const st = await getWakeState(rid, hit.raw).catch(() => null);
      if (st) out.wake = { st, api: `/api/wake/${encodeURIComponent(hit.raw.slug)}`, T: WAKE_T };
      // 宿泊中 (お部屋の操作ができる) で和風ライトがある部屋 → 明かりの切り替えを出す
      // 部屋に入る前 (送迎中) に選ぶ → 着いて鍵を開けたときにその明かりがつく / 入ったあと → その場で切り替え
      if (!co?.done) {
        const ls = await lightState(rid).catch(() => ({ pref: null, arrived: true, special: false }));
        out.arrive = { arrived: ls.arrived };
        if (hit.raw.switchbot_wafu_device_id) out.light = { api: `/api/guide-light/${encodeURIComponent(hit.raw.slug)}`, ...ls };
      }
    }
    // チェックアウト済みなら、お部屋・エントランスの鍵の入口は出さない
    if (co?.done) { out.roomKey = null; out.entKey = null; }
    const now = Date.now(), today = jstDay(now), tomorrow = jstDay(now + 86400e3);
    const { res, tokens } = await loadReservations(now - 2 * 86400e3, now + 2 * 86400e3);
    const mine = res.filter((r) => r.roomId === hit.raw.id);
    // 今いる予約 → その予約のチェックインページ
    const cur = findCurrentReservation(mine, airportRid, now);
    if (cur && tokens[cur.id]) out.ck = checkinLinkFor(tokens[cur.id]);
    // v2: 滞在の日付 (本人確認済みのゲストだけ)
    if (rid && cur) {
      try {
        const md = (iso: string) => { const t = new Date(new Date(iso).getTime() + 9 * 3600e3); return `${t.getUTCMonth() + 1}/${t.getUTCDate()}`; };
        const nights = Math.max(1, Math.round((Date.parse(jstDay(Date.parse(cur.checkOut)) + "T00:00:00Z") - Date.parse(jstDay(Date.parse(cur.checkIn)) + "T00:00:00Z")) / 86400e3));
        out.stay = { in: md(cur.checkIn), out: md(cur.checkOut), nights, pax: 0 };
      } catch { /* 無くても出す */ }
    }
    const dropCache = new Map<string, Awaited<ReturnType<typeof loadCraneNestDrops>>>();
    const getDrops = async (r: (typeof mine)[number]) => {
      let drops = dropCache.get(r.id);
      if (!drops) {
        drops = await loadCraneNestDrops([{ id: r.id, roomKanji: hit.c.kanji, checkOut: r.checkOut, token: tokens[r.id] ?? null }]).catch(() => ({}));
        dropCache.set(r.id, drops);
      }
      return drops;
    };
    // 本人確認済みのゲスト (rid) で、パスポート登録が済んでいる → WELCOME 地球儀 (車内 iPad が無い送迎・車内で登録できなかったときも、自分のスマホで見られる)
    if (rid && cur && cur.id === rid && !co?.done) {
      const dr = await getDrops(cur);
      const d = (dr as any)[cur.id];
      if (d?.names?.length) {
        // 車内でもう流れたか (送迎の記録 cabin_trips.done.wc)。流れていなければ、コンシェルジュを開いたときにここで流す
        const { data: trs } = await supabaseAdmin.from("cabin_trips").select("done").eq("reservation_id", cur.id).then((r) => r, () => ({ data: null } as any));
        const car = ((trs ?? []) as any[]).some((t) => !!t?.done?.wc);
        out.wc = { nm: String(d.names[0]).slice(0, 60), cc: toCountryCode(d.nationality ?? null), np: Math.max(Number(d.pax) || 0, d.names.length), car };
        if (out.stay) out.stay.pax = out.wc.np;
      }
    }
    // v2: お迎えの送迎中か (今動いている乗車)
    if (rid && cur && cur.id === rid) {
      const { data: act } = await supabaseAdmin.from("cabin_trips").select("id").eq("reservation_id", cur.id).neq("direction", "out").eq("status", "active").limit(1).then((r) => r, () => ({ data: null } as any));
      // お部屋の鍵を一度でも開けた (welcomed_at) = もう着いている → 送迎の記録が残っていても「送迎中」にしない (部屋の操作を出す)
      out.riding = !!(act ?? []).length && !(out.arrive && out.arrive.arrived);
    }
    // v2: お部屋の鍵として登録したスマホの一覧 (鍵の画面)。表が無ければ出さない
    if (rid && cur && cur.id === rid && !co?.done && hit.raw.slug) {
      try {
        const devs = await listDevices(rid);
        if (devs) {
          const dv = verifyDevice(cookies().get(deviceCookieName(String(hit.raw.slug)))?.value);
          out.rkeys = devs.map((d) => ({ id: d.id, label: d.label || "", method: d.method, at: d.created_at, me: !!dv && dv.devId === d.id }));
          out.rmax = MAX_DEVICES;
        }
      } catch { /* 一覧が出せなくても画面は出す */ }
    }
    // v2: お部屋の操作 (本人確認済み・宿泊中のゲスト)。失敗しても画面は出す (操作は今のお部屋のページへ)
    if (rid && cur && cur.id === rid && !co?.done && hit.raw.slug) {
      try {
        const room: any = hit.raw;
        const [al, lg] = await Promise.all([
          supabaseAdmin.from("alarms").select("fire_at, wake_mode").eq("reservation_id", cur.id).eq("is_enabled", true).is("triggered_at", null)
            .gt("fire_at", new Date().toISOString()).order("fire_at", { ascending: true }).limit(1).maybeSingle().then((r) => r, () => ({ data: null } as any)),
          supabaseAdmin.from("device_logs").select("action").eq("room_id", room.id).eq("success", true)
            .gte("created_at", new Date(Date.parse(cur.checkIn) - 86400e3).toISOString()).order("created_at", { ascending: false }).limit(60).then((r) => r, () => ({ data: null } as any)),
        ]);
        // 最後の操作から、灯光・和风灯・空调の ON/OFF (分からないものは出さない)
        const last: { light?: 0 | 1; wafu?: 0 | 1; ac?: 0 | 1 } = {};
        const setIf = (k: "light" | "wafu" | "ac", v: 0 | 1) => { if (last[k] === undefined) last[k] = v; };
        for (const row of ((lg as any)?.data ?? []) as { action: string }[]) {
          const a = String(row.action || "");
          if (a === "light_on" || a === "normal") setIf("light", 1);
          else if (a === "light_off") setIf("light", 0);
          else if (a === "wafu_off") setIf("wafu", 0);
          else if (/^wafu_|^hana_mode$/.test(a)) setIf("wafu", 1);
          else if (a === "ac_on" || a === "ac_comfort") setIf("ac", 1);
          else if (a === "ac_off") setIf("ac", 0);
          else if (a === "welcome") { setIf("light", 1); setIf("ac", 1); }
          else if (a === "welcome_cozy" || a === "welcome_hana") { setIf("light", 0); setIf("wafu", 1); setIf("ac", 1); }
          else if (a === "dream_fade") { setIf("light", 0); setIf("wafu", 1); }
          else if (a === "good_night") { setIf("light", 0); setIf("wafu", 0); }
          else if (a === "away") { setIf("light", 0); setIf("wafu", 0); setIf("ac", 0); }
          if (last.light !== undefined && last.wafu !== undefined && last.ac !== undefined) break;
        }
        const a0 = (al as any)?.data;
        const gx = room.galaxy_auto_off_at && Date.parse(room.galaxy_auto_off_at) > Date.now() ? String(room.galaxy_auto_off_at) : null;
        const df = room.dream_fade_started_at && Date.parse(room.dream_fade_started_at) > Date.now() - 30 * 60e3 ? String(room.dream_fade_started_at) : null;
        out.ctl = {
          slug: String(room.slug), wafu: !!room.switchbot_wafu_device_id, galaxy: !!room.switchbot_galaxy_device_id, gxOff: gx, df,
          alarm: a0?.fire_at ? { at: String(a0.fire_at), mode: a0.wake_mode ?? null } : null, last,
        };
      } catch { /* 無くても出す */ }
    }
    // 出発の日 (今日・明日チェックアウト) → 送迎予約の行き先で空港の案内
    const leave = airportRid ? findAirportReservation(mine, airportRid, String(hit.raw.id), now) : mine.find((r) => jstDay(r.checkOut) === today || jstDay(r.checkOut) === tomorrow);
    if (leave) {
      const drops = await getDrops(leave);
      const rawDrop = (drops as any)[leave.id];
      const d = airportRid && !isOwnDepartureDrop(rawDrop, leave.checkOut) ? null : rawDrop;
      if (airportRid && leave.id === airportRid) out.airportGuide = airportGuideFromDrop(d, leave.checkOut);
      out.plan = { co: String(leave.checkOut), drop: d ? { date: d.date ?? null, dep: d.departAt ?? null, dest: d.dest ?? null, term: d.terminal ?? null, intent: d.intent ?? null, flightAt: d.flightAt ?? null, pax: Number(d.pax) || 1 } : null };
      const dest = String(d?.dest || ""), t = String(d?.terminal || "") === "2" ? "t2" : "t1";
      if (d && /りんくう|臨空|rinku/i.test(dest) && d.intent !== "nankai") out.trip = `rinku-${t}`;
      // 駅で降りるゲスト → 電車の案内 (りんくうタウン = 関空方面・日根野 = 大阪方面を最初に出す)
      //   チェックインのときに登録した内容に合わせる: りんくうで「南海に乗る」→ 大阪方面の南海・人数 → 運賃の合計・便の時刻 → 間に合うか
      const tq = (st: string, extra: Record<string, string>) => `/cabin/transit/index.html?${new URLSearchParams({ st, ...extra, pax: String(d?.pax || 1), ...(d?.flightAt ? { flight: String(d.flightAt) } : {}) })}`;
      if (d && /日根野|hineno/i.test(dest)) out.train = { st: "hineno", href: tq("hineno", { dir: "ct" }) };
      else if (d && /りんくう|臨空|rinku/i.test(dest)) out.train = { st: "rinku", href: tq("rinku", d.intent === "nankai" ? { dir: "ct", op: "nk" } : { dir: "ap" }) };
      else if (d && /空港|kix|kansai/i.test(dest)) out.trip = `air-${t}`;
    }
    // A recently started outgoing ride to KIX is an additional trigger. It does not prove boarding.
    if (airportRid && !out.airportGuide) {
      const since = new Date(now - 4 * 3600e3).toISOString();
      const { data: trips } = await supabaseAdmin.from("cabin_trips")
        .select("reservation_id,direction,status,place_key,started_at,ended_at")
        .eq("reservation_id", airportRid).eq("direction", "out").in("status", ["active", "ended"])
        .in("place_key", ["kix", "kix2"]).gt("started_at", since).lte("started_at", new Date(now).toISOString())
        .order("started_at", { ascending: false }).limit(1).then((r) => r, () => ({ data: null }));
      out.airportGuide = airportGuideFromStartedTrip(trips?.[0], airportRid, now);
    }
    // お部屋の振替: 「予約の部屋として案内」なら名前・イラスト・季節は予約の部屋 (鍵・道順・建物・操作は実際の部屋のまま)
    if (rid) {
      const v = await reservationView(rid);
      if (v && isSwapped(v) && String(v.assigned_room_id) === String(hit.raw.id)) {
        const bk = rooms.find((x) => String(x.raw.id) === String(v.room_id)) ?? null;
        const as = !!bk && showsBooked(v);
        if (as && bk) {
          out.room = { kanji: bk.c.kanji, en: bk.c.en || "" };
          out.icon = (await roomIcon(String(bk.raw.id), bk.c.kanji)).url;
          out.home = { icon: homeIconFor(bk.c.kanji), title: `Crane Nest ${bk.c.kanji}` };
        }
        out.swap = { id: String(rid).slice(0, 8), b: String(hit.c.building || hit.raw.building || "Crane Nest"), show: out.room?.kanji || hit.c.kanji, en: out.room?.en || hit.c.en || "",
          booked: bk?.c.kanji || "", as, same: !!bk && SAME_LAYOUT[bk.c.kanji] === hit.c.kanji, quiet: swapQuiet(v) };
      }
    }
  } catch { /* 読めなくてもページは出す */ }
  if (codes) out.wifi = await guestWifi().catch(() => null);
  return out;
}

export function nfcHtml(d: NfcData): string {
  const esc = (v: string) => v.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]!));
  const head = `<link rel="apple-touch-icon" href="${esc(d.home.icon)}-180.png"><link rel="icon" type="image/png" sizes="192x192" href="${esc(d.home.icon)}-192.png">`
    + `<meta name="apple-mobile-web-app-title" content="${esc(d.home.title)}"><meta name="application-name" content="${esc(d.home.title)}">`
    + `<meta name="apple-mobile-web-app-capable" content="yes"><meta name="mobile-web-app-capable" content="yes"><meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">`;
  return NFC_HTML.replace("<!--HOME-->", head).replace("__WAV__", WELCOME_AV).replace("__DATA__", JSON.stringify(d).replace(/</g, "\\u003c"));
}
