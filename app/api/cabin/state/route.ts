import { NextRequest, NextResponse } from "next/server";
import { isStaff } from "@/lib/staffAuth";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { activeTrip, cabinRoomById, cabinTrackById, toCabinDevice, toCabinRoom } from "@/lib/cabinData";
import { cleanCmd } from "@/lib/cabinMusic";
import { executeDeviceAction, logDevice } from "@/lib/deviceControl";
import { boardTrip } from "@/lib/cabinRoomPrep";
import { driveOffFallback } from "@/lib/driveOffFallback";
import { aiHumorOn, arriveImageUrls, placePoints, boostSfxId, checkinQrUrl, guestWifi } from "@/lib/cabinData";
import { checkinLinkFor } from "@/lib/craneNest";
import { pendingInviteFor } from "@/lib/keepsake";
import { guideKeyFor } from "@/lib/nfcGate";
import { isGuestLang, saveGuestLang } from "@/lib/guestLang";
import { APP_VER } from "@/lib/appVer";
import { bookedShowRoom, applyShow } from "@/lib/roomView";

export const dynamic = "force-dynamic";
export const maxDuration = 30; // 花あかり (hana_mode) は開花の続きを裏で流す (waitUntil)
const J = (v: any, status = 200) => NextResponse.json(v, { status, headers: { "cache-control": "no-store" } });
const isId = (s: unknown): s is string => typeof s === "string" && /^[0-9a-f-]{36}$/i.test(s);
const isTripId = (s: unknown): s is string => typeof s === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);

// Optimistic locking prevents a concurrent voice or cancellation from being overwritten.
async function appendVoice(trip: string, item: Record<string, unknown>) {
  for (let attempt = 0; attempt < 4; attempt++) {
    const { data: t, error: readError } = await supabaseAdmin.from("cabin_trips").select("voice_q, status").eq("id", trip).maybeSingle();
    if (readError) return { ok: false, error: /voice_q/.test(readError.message) ? "SETUP" : readError.message };
    if (!t || t.status !== "active") return { ok: false, error: "NO_TRIP" };
    const old = t.voice_q;
    const now = Date.now();
    const q = (Array.isArray(old) ? old : []).filter((x: any) => x && Number.isSafeInteger(x.n) && x.n > 0 && now - x.n < 30000 && x.n <= now + 5000);
    const n = Math.max(now, ...q.map((x: any) => x.n + 1));
    const update = supabaseAdmin.from("cabin_trips").update({ voice_q: [...q, { n, ...item }].slice(-8) }).eq("id", trip).eq("status", "active");
    const guarded = old === null ? update.is("voice_q", null) : update.eq("voice_q", JSON.stringify(old));
    const { data, error } = await guarded.select("voice_q").maybeSingle();
    if (error) return { ok: false, error: error.message };
    if (data) return { ok: true, n };
  }
  return { ok: false, error: "VOICE_CONFLICT" };
}

/**
 * 車内 iPad が 3 秒ごとに聞きに来る: 「今、送迎は始まっている？」
 *   ?d=iPad の ID &gps=1|0 (この iPad に GPS があるか。分からなければ付けない)
 *     &np=iPad が持っている曲の ID (違う曲になったときだけ、曲名・カバー・歌詞を返す)
 *   返すもの: この iPad の名前 / 送迎 (スマホの位置・再生中の曲も) / 部屋の写真など
 */
export async function GET(req: NextRequest) {
  if (!isStaff()) return J({ ok: false, error: "UNAUTHORIZED" }, 401);
  const d = req.nextUrl.searchParams.get("d"), gps = req.nextUrl.searchParams.get("gps");
  let device = null;
  if (isId(d)) {
    const up: any = { last_seen_at: new Date().toISOString() };
    if (gps === "1" || gps === "0") up.has_gps = gps === "1";
    const { data, error } = await supabaseAdmin.from("cabin_devices").update(up).eq("id", d).select("*").maybeSingle();
    if (error && /cabin_devices/.test(error.message)) return J({ ok: false, error: "SETUP" });
    device = data ? toCabinDevice(data) : null;
    if (!device) return J({ ok: true, device: null, trip: null, room: null });
  }
  const phq = req.nextUrl.searchParams.get("ph"), ph = phq && /^[a-z0-9]{8,32}$/i.test(phq) ? phq : null; // スマホの中の車内画面: このスマホの送迎
  const trip = await activeTrip(device?.id ?? null, device ? null : ph);
  const have = req.nextUrl.searchParams.get("np") || "";
  const [room0, track, checkin, checkinLink, humor, boostSfx] = await Promise.all([
    trip ? cabinRoomById(trip.roomId) : null,
    trip?.np && trip.np.id !== have ? cabinTrackById(trip.np.id).catch(() => null) : null,
    trip ? checkinQrUrl().catch(() => null) : null,
    // 予約つきのチェックイン QR (パスポート登録・お見送りの送迎予約。その予約の合言葉入り → 自動で紐づく)
    trip?.resId ? (async () => { const { data } = await supabaseAdmin.from("reservations").select("guest_token").eq("id", trip.resId!).maybeSingle(); return data?.guest_token ? checkinLinkFor(String(data.guest_token)) : null; })().catch(() => null) : null,
    trip ? aiHumorOn().catch(() => false) : false,
    boostSfxId().catch(() => null),
  ]);
  // お部屋の振替で「予約の部屋として案内」: 名前・色・季節の演出は予約の部屋、写真・建物・鍵・機器は実際の部屋
  const show = room0 && trip?.resId ? await bookedShowRoom(trip.resId).catch(() => null) : null;
  const room = room0 && show ? applyShow(room0, toCabinRoom(show)) : room0;
  // 回送中 (ゲストなし): 迎えに行くゲストの情報・お部屋の準備・鍵の電池 (父向けの画面に出す)
  let dh: any = null;
  if (trip?.phase === "dead") {
    try {
      const [{ data: r }, { data: bt }] = await Promise.all([
        trip.resId ? supabaseAdmin.from("reservations").select("*").eq("id", trip.resId).maybeSingle() : Promise.resolve({ data: null }),
        trip.roomId ? supabaseAdmin.from("lock_battery_logs").select("battery, checked_at").eq("room_id", trip.roomId).order("checked_at", { ascending: false }).limit(1).maybeSingle() : Promise.resolve({ data: null }),
      ] as any);
      dh = {
        guest: (r as any)?.entrance_name || (r as any)?.guest_name || null, flightNo: (r as any)?.flight_no ?? null, flight: (r as any)?.flight_info ?? null,
        prepared: (r as any)?.prepared_at ?? null, pickupAt: (r as any)?.pickup_at ?? null, battery: typeof (bt as any)?.battery === "number" ? (bt as any).battery : null,
      };
    } catch { dh = {}; }
  }
  // お見送りの組に「招待くじ」があれば (まだ引いていない)、降りる直前に iPad に出す
  const gift = trip?.dir === "out" && trip.resId ? await pendingInviteFor(trip.resId) : null;
  // 到着のホログラム演出に出す: ゲスト名・便名 (予約があれば)
  // dep = お見送り: 旅立ちモードを開く、この予約だけのリンク (iPad の小さな QR。読むと 4 桁なしで開く)
  let gi: { name: string | null; flight: string | null; pax: number | null; dep?: string | null; theme?: string | null; from?: string | null; landed?: string | null; sp?: string | null } | null = null;
  if (trip?.resId) {
    try {
      const { data: r } = await supabaseAdmin.from("reservations").select("*").eq("id", trip.resId).maybeSingle();
      if (r) {
        gi = { name: (r as any).entrance_name || (r as any).guest_name || null, flight: (r as any).flight_no || null, pax: null };
        gi.theme = (r as any).special_theme === "bloom" ? "bloom" : null; // ✿ スペシャルゲスト → 送迎画面と演出をブルームに
        if (gi.theme) { const fi = (r as any).flight_info, fr = fi?.from, ac = fi?.actual; gi.from = typeof fr === "string" ? fr.slice(0, 40) : null; gi.landed = typeof ac === "string" ? ac : null; } // 記念カードの「旅」(便の出発地)・着陸の追跡 (着陸した時刻)
        if (trip.dir === "out" && room?.slug && (r as any).check_out) gi.dep = `/g/${encodeURIComponent(room.slug)}?k=${encodeURIComponent(guideKeyFor({ rid: String((r as any).id), roomSlug: room.slug, checkOut: (r as any).check_out }))}`;
      }
    } catch { /* ignore */ }
  }
  // ✿ お父さんのスマホの「スペシャル」ボタン (cabin_trips.done.sp = 声の組): 予約に ✿ が無くても・予約とつながっていなくても、この送迎を夜桜に
  { const f = (trip as any)?.done?.sp; if (trip && typeof f === "string" && f) { gi = gi ?? { name: null, flight: null, pax: null }; gi.theme = "bloom"; gi.sp = f.slice(0, 20); } }
  const arrImgs = trip ? await arriveImageUrls().catch(() => []) : [];
  const wifi = trip ? await guestWifi().catch(() => null) : null; // ゲスト Wi-Fi (お父さんのスマホで変えられる)
  const pp = trip ? await placePoints().catch(() => ({})) : {};
  return J({ ok: true, device, trip, room, track, checkin, checkinLink, humor, boostSfx, dh, gift, gi, arrImgs, pp, wifi, ver: APP_VER, now: Date.now() });
}

/** 登録 (初回) / 名前の変更 / 送迎の終了 (到着後に iPad から) / 音楽の操作 (iPad の再生ボタン → スマホ) */
export async function POST(req: NextRequest) {
  if (!isStaff()) return J({ ok: false, error: "UNAUTHORIZED" }, 401);
  const b = await req.json().catch(() => ({}));
  if (b.op === "register") {
    const name = String(b.name || "").trim().slice(0, 30) || "iPad";
    const { count } = await supabaseAdmin.from("cabin_devices").select("id", { count: "exact", head: true });
    const { data, error } = await supabaseAdmin.from("cabin_devices").insert({ name, sort: count ?? 0, last_seen_at: new Date().toISOString() }).select("*").single();
    if (error || !data) return J({ ok: false, error: /cabin_devices/.test(error?.message || "") ? "SETUP" : error?.message || "INSERT" });
    return J({ ok: true, device: toCabinDevice(data) });
  }
  // ゲストが車内 iPad の 🌐 で言語を選んだ → 送迎と予約に保存 (部屋の画面・旅立ちモードも同じ言語に)
  if (b.op === "lang" && isId(b.trip) && isGuestLang(b.lang)) {
    const { data: t } = await supabaseAdmin.from("cabin_trips").select("reservation_id").eq("id", b.trip).maybeSingle();
    if (t?.reservation_id) await saveGuestLang(t.reservation_id, b.lang);
    else await supabaseAdmin.from("cabin_trips").update({ guest_lang: b.lang }).eq("id", b.trip);
    return J({ ok: true });
  }
  if (b.op === "rename" && isId(b.id)) {
    const name = String(b.name || "").trim().slice(0, 30); if (!name) return J({ ok: false, error: "NAME" });
    const { error } = await supabaseAdmin.from("cabin_devices").update({ name }).eq("id", b.id);
    return J(error ? { ok: false, error: error.message } : { ok: true });
  }
  if (b.op === "end" && isId(b.trip)) {
    const { error } = await supabaseAdmin.from("cabin_trips").update({ status: "ended", ended_at: new Date().toISOString() }).eq("id", b.trip).eq("status", "active");
    if (!error) await driveOffFallback(b.trip); // お見送り: 出発後の自動 OFF を見逃していたら、ここで
    return J(error ? { ok: false, error: error.message } : { ok: true });
  }
  // ゲストが iPad で「お部屋の明かりをつけて」(送迎中のお迎えだけ)
  if (b.op === "lights" && isId(b.trip)) {
    const { data: t } = await supabaseAdmin.from("cabin_trips").select("room_id, direction, status, reservation_id").eq("id", b.trip).maybeSingle();
    if (!t || t.status !== "active" || t.direction !== "in" || !t.room_id) return J({ ok: false, error: "NO_TRIP" });
    const { data: room } = await supabaseAdmin.from("rooms").select("*").eq("id", t.room_id).maybeSingle();
    if (!room) return J({ ok: false, error: "NO_ROOM" });
    let action: "wafu_on_warm" | "light_on" | "hana_mode" = room.switchbot_wafu_device_id ? "wafu_on_warm" : "light_on";
    // ✿ スペシャルゲストの「お部屋の灯りをいまともす」演出: 行灯を 花あかり (電球色 → 桜色) に。✿ スペシャルの予約だけ
    if (b.hana === true && room.switchbot_wafu_device_id) {
      let spOn = false;
      if ((t as any).reservation_id) { const { data: rs } = await supabaseAdmin.from("reservations").select("special_theme").eq("id", (t as any).reservation_id).maybeSingle().then((x) => x, () => ({ data: null } as any)); spOn = (rs as any)?.special_theme === "bloom"; }
      if (!spOn) { const { data: td } = await supabaseAdmin.from("cabin_trips").select("done").eq("id", b.trip).maybeSingle().then((x) => x, () => ({ data: null } as any)); spOn = typeof (td as any)?.done?.sp === "string"; } // スマホのボタンで ON
      if (spOn) action = "hana_mode";
    }
    const r = await executeDeviceAction(room, action, "Cabin iPad").catch(() => ({ ok: false }));
    await logDevice({ room_id: room.id, action, source: "admin", success: r.ok }).catch(() => {});
    return J({ ok: r.ok });
  }
  // ✿ スペシャル: 着いたときに iPad でお部屋を選ぶ (Crane Nest 2 の、ギャラクシーがあって今夜あいているお部屋) → 選んだお部屋のギャラクシーをつける
  //   sprooms = 選べるお部屋の一覧 / sproom = 選んだ (room = rooms.id)。✿ スペシャルの送迎 (予約の ✿ か、スマホのボタン) のお迎えだけ
  if ((b.op === "sprooms" || b.op === "sproom") && isId(b.trip)) {
    try {
      const { data: t } = await supabaseAdmin.from("cabin_trips").select("*").eq("id", b.trip).maybeSingle();
      if (!t || (t as any).status !== "active" || (t as any).direction !== "in") return J({ ok: false, error: "NO_TRIP" });
      let spOn = typeof (t as any).done?.sp === "string";
      if (!spOn && (t as any).reservation_id) { const { data: rs } = await supabaseAdmin.from("reservations").select("special_theme").eq("id", (t as any).reservation_id).maybeSingle(); spOn = (rs as any)?.special_theme === "bloom"; }
      if (!spOn) return J({ ok: false, error: "NOT_SPECIAL" });
      const { data: all } = await supabaseAdmin.from("rooms").select("*");
      const cand = ((all ?? []) as any[]).filter((r) => r.is_active !== false && r.switchbot_galaxy_device_id && /2/.test(String(r.building || "")));
      // ほかの予約が入っているお部屋は出さない (いま〜明日の朝に重なる予約。この送迎の予約は別)
      const now = Date.now(), ids = cand.map((r) => r.id);
      //   お部屋は「割り当て直したお部屋 (assigned_room_id)」を先に見る (管理画面の今のようすと同じ)。もうチェックアウトした予約は数えない
      const { data: busy, error: eBusy } = ids.length ? await supabaseAdmin.from("reservations").select("*").eq("status", "active").lt("check_in", new Date(now + 12 * 3600e3).toISOString()).gt("check_out", new Date(now).toISOString()) : { data: [] as any[], error: null };
      if (eBusy) return J({ ok: false, error: "BUSY_CHECK" }); // ほかの予約を確かめられない → 選ばせない (ほかのゲストのお部屋をつけてしまわないように)
      const taken = new Set(((busy ?? []) as any[]).filter((x) => x.id !== (t as any).reservation_id && !(x.guest_checkout_at && Date.parse(x.guest_checkout_at) <= now)).map((x) => x.assigned_room_id || x.room_id));
      const free = cand.filter((r) => !taken.has(r.id));
      if (b.op === "sprooms") return J({ ok: true, rooms: free.map((r) => { const c = toCabinRoom(r); return { id: r.id, kanji: c.kanji, en: c.en }; }) });
      const room = free.find((r) => r.id === b.room);
      if (!room) return J({ ok: false, error: "NO_ROOM" });
      const r = await executeDeviceAction(room, "galaxy_on", "Cabin iPad").catch(() => ({ ok: false }));
      await logDevice({ room_id: room.id, action: "galaxy_on", source: "admin", success: r.ok }).catch(() => {});
      // 記念カード (ゲストのスマホ) にも選んだお部屋を出す
      { const { data: t2 } = await supabaseAdmin.from("cabin_trips").select("done").eq("id", b.trip).maybeSingle().then((x) => x, () => ({ data: null } as any)); // いまの印を読み直してから足す (iPad が同じころに付けた印を消さない)
        const cur: any = (t2 as any)?.done && typeof (t2 as any).done === "object" ? (t2 as any).done : (t as any).done && typeof (t as any).done === "object" ? (t as any).done : {};
        await supabaseAdmin.from("cabin_trips").update({ done: { ...cur, sproom: room.id } }).eq("id", b.trip).then(() => null, () => null); }
      const c = toCabinRoom(room);
      return J({ ok: r.ok, room: { id: room.id, kanji: c.kanji, en: c.en, building: c.building } });
    } catch { return J({ ok: false, error: "ERR" }); }
  }
  if (b.op === "cmd" && isId(b.trip)) {
    const cmd = cleanCmd(b.c, b.v); if (!cmd) return J({ ok: false, error: "BAD_CMD" }, 400);
    const { error } = await supabaseAdmin.from("cabin_trips").update({ music_cmd: cmd }).eq("id", b.trip).eq("status", "active");
    return J(error ? { ok: false, error: /music_cmd/.test(error.message) ? "SETUP" : error.message } : { ok: true });
  }
  // 回送の切り替え: board = ゲスト乗車 (iPad のボタン) / deadhead = お見送りの到着のあと、帰り道へ
  // 乗車: お迎えならお部屋のエアコンも自動でつける (cabinRoomPrep。明かりは着いてから)
  if (b.op === "board" && isId(b.trip)) {
    const r = await boardTrip(b.trip);
    return J(r.ok ? { ok: true } : { ok: false, error: r.error });
  }
  if (b.op === "deadhead" && isId(b.trip)) {
    const up = { phase: "dead" };
    const { error } = await supabaseAdmin.from("cabin_trips").update(up).eq("id", b.trip).eq("status", "active");
    return J(error ? { ok: false, error: /phase/.test(error.message) ? "SETUP" : error.message } : { ok: true });
  }
  // もう済んだこと (案内した場所・ホログラム・到着の演出・BOOST・出発のあいさつ): iPad ⇄ スマホで引き継ぐとき繰り返さない
  if (b.op === "done" && isId(b.trip)) {
    const { data: t, error: e1 } = await supabaseAdmin.from("cabin_trips").select("done, status").eq("id", b.trip).maybeSingle();
    if (e1) return J({ ok: false, error: /done/.test(e1.message) ? "SETUP_DONE" : e1.message });
    if (!t || (t as any).status !== "active") return J({ ok: false, error: "NO_TRIP" });
    const cur: any = (t as any).done && typeof (t as any).done === "object" ? (t as any).done : {}, p: any = b.p && typeof b.p === "object" ? b.p : {};
    const next: any = { ...cur };
    for (const k of ["holo", "air", "boost", "go", "sl", "wc"]) { if (p[k] === true) next[k] = true; else if (p[k] === false && (k === "holo" || k === "sl" || k === "wc")) delete next[k]; } // false = BOOST で途中で止めた → 流し直す (アプリが落ちても)
    if (Array.isArray(p.poi)) next.poi = [...new Set([...(Array.isArray(cur.poi) ? cur.poi : []), ...p.poi.filter((x: unknown) => typeof x === "string").slice(0, 30)])];
    const { error } = await supabaseAdmin.from("cabin_trips").update({ done: next }).eq("id", b.trip);
    return J(error ? { ok: false, error: error.message } : { ok: true });
  }
  // iPad が話す声を、スマホで流してもらう (順番待ちに足す。古いものは 30 秒で消える)
  if (b.op === "say" && isId(b.trip)) {
    const u = String(b.u || "");
    if (!/^\/(cabin|kaku)\/audio\/[\w\/.-]+\.mp3$/.test(u)) return J({ ok: false, error: "BAD_URL" }, 400);
    return J(await appendVoice(b.trip, { u, s: String(b.s || "").slice(0, 300) }));
  }
  if (b.op === "cancel_voice" && isTripId(b.trip)) {
    const target = b.target, now = Date.now();
    if (!Number.isSafeInteger(target) || target <= 0 || target < now - 30000 || target > now + 5000) return J({ ok: false, error: "BAD_TARGET" }, 400);
    return J(await appendVoice(b.trip, { s: "#voice-cancel", target }));
  }
  return J({ ok: false, error: "BAD_OP" }, 400);
}
