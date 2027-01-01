import { guestJourneyFor } from "@/lib/guestJourney";
import { NextRequest, NextResponse } from "next/server";
import { holoRoomOf, holo2RoomOf, introName, INTRO2_PAGE } from "@/lib/cabinHolo";
import { toCabinRoom } from "@/lib/cabinData";
import { bookedShowRoom, seasonKeyOf, swappedFromSlug } from "@/lib/roomView";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { signSession, roomCookieName, signScopedSession } from "@/lib/roomSession";
import {
  getEntranceBySlug, getBuildingRooms, logEntrance, ENTRANCE_SCOPE, entranceCookieName,
} from "@/lib/smartkey";
import { pickReservation, effectiveRoomId, VERIFY_EARLY_MS, SESSION_GRACE_MS } from "@/lib/smartkeyLogic";
import { withEffectiveTimes, STAY_SHIFT_WINDOW_MS, isMissingColumn } from "@/lib/stayTimes";
import { pinKeys, pinLocked, pinFail, pinOk, withVid, PIN_WINDOW_MIN } from "@/lib/pinGuard";
import { signFresh, listDevices, MAX_DEVICES, verifyDevice, deviceCookieName, deviceActive } from "@/lib/roomDeviceKeys";

export const runtime = "nodejs";

// 4 桁の間違い対策は lib/pinGuard.ts (間違えたスマホだけロック・建物全体はロックしない)

/**
 * エントランスの本人確認。電話番号の下4桁(= 予約の unlock_pin)を照合し、
 * この棟に泊まる予約が見つかれば、エントランス用セッションと部屋用セッションを発行。
 * 名前は聞かない (チェックインのパスポート登録で入る)。同じ4桁の予約が重なって
 * 決められないときだけ AMBIGUOUS (needName) を返し、画面で名前を聞いてもう一度送ってもらう。
 * POST /api/key/[entrance]/verify   body: { digits, name? }
 */
export async function POST(req: NextRequest, { params }: { params: { entrance: string } }) {
  const body = (await req.json().catch(() => ({}))) as { name?: string; digits?: string; any?: boolean; room?: string };
  const name = String(body.name ?? "").trim().slice(0, 60);
  const digits = String(body.digits ?? "").replace(/\D/g, "").slice(0, 6);
  if (digits.length < 4) {
    return NextResponse.json({ ok: false, error: "MISSING" }, { status: 400 });
  }

  const entrance = await getEntranceBySlug(params.entrance);
  if (!entrance) return NextResponse.json({ ok: false, error: "NO_ENTRANCE" }, { status: 404 });

  const pk = pinKeys(req, `entrance:${entrance.slug}`);
  if (await pinLocked(pk)) return withVid(NextResponse.json({ ok: false, error: "LOCKED", retryAfterMin: PIN_WINDOW_MIN }, { status: 429 }), pk);

  // 共用のページ (ロビー・車の中のカード) は any: どちらの棟の予約でも探す (1 回の問い合わせで。失敗の数え方は今までと同じ)
  let ents: any[] = [entrance];
  if (body.any === true) {
    const { data: es } = await supabaseAdmin.from("entrances").select("*").eq("is_active", true);
    for (const e of (es ?? []) as any[]) if (!ents.some((x) => x.slug === e.slug)) ents.push(e);
  }
  const rooms = (await Promise.all(Array.from(new Set(ents.map((e) => e.building))).map((b) => getBuildingRooms(b)))).flat();
  const roomIds = rooms.map((r) => r.id);
  const now = Date.now();

  let candidates: any[] = [];
  if (roomIds.length > 0) {
    const ids = roomIds.join(",");
    const base = "id, room_id, assigned_room_id, unlock_pin, guest_name, entrance_name, check_in, check_out, status";
    const query = (cols: string) => supabaseAdmin
      .from("reservations")
      .select(cols)
      .eq("status", "active")
      .eq("unlock_pin", digits)
      .gt("check_out", new Date(now - STAY_SHIFT_WINDOW_MS).toISOString())
      .lte("check_in", new Date(now + VERIFY_EARLY_MS + STAY_SHIFT_WINDOW_MS).toISOString())
      .or(`assigned_room_id.in.(${ids}),and(assigned_room_id.is.null,room_id.in.(${ids}))`);
    let res: any = await query(`${base}, early_checkin_at, late_checkout_at`);
    if (isMissingColumn(res.error)) res = await query(base);
    // 早期チェックイン / レイトチェックアウトを反映した時間で判定する
    candidates = ((res.data ?? []) as any[]).map((r) => withEffectiveTimes(r));
  }

  // 同じ 4 桁で部屋が複数のときは、画面で選んだお部屋 (body.room = slug)
  const roomPick = body.room ? rooms.find((x) => String(x.slug) === String(body.room))?.id ?? null : null;
  const picked = pickReservation(candidates, { name, digits, roomId: roomPick }, roomIds, now);
  if (!picked.ok) {
    if (picked.error === "BAD_CODE") await pinFail(pk, String(entrance.display_name || entrance.slug));
    await logEntrance({ entrance_id: entrance.id, guest_name: name || null, action: "verify_fail", success: false });
    // 名前なしで決められない → 画面で名前を聞く (名前を入れても決まらなければサポートへ)
    // 部屋が複数 → お部屋を選んでもらう (4 桁が合った人にだけ、その 4 桁の予約の部屋を出す)
    const choices = picked.error === "AMBIGUOUS" ? (picked.roomIds ?? []).map((id) => rooms.find((x) => x.id === id)).filter(Boolean).map((x: any) => ({ code: String(x.slug), k: toCabinRoom(x).kanji || String(x.display_name || "") })) : [];
    return withVid(NextResponse.json({ ok: false, error: picked.error, needRoom: choices.length > 1, rooms: choices, needName: picked.error === "AMBIGUOUS" && choices.length < 2 && !name }, { status: picked.error === "AMBIGUOUS" ? 409 : 401 }), pk);
  }

  const r = picked.reservation;
  const room = rooms.find((x) => x.id === effectiveRoomId(r));
  // 見つかった予約の棟のエントランス (any のときは鶴屋 2 のこともある)。鍵の Cookie もそちらに出す
  const ent = (room && ents.find((e) => e.building === room.building)) || entrance;
  await pinOk(pk);
  // 名前を入力したとき (4桁が重なったとき) だけ保存する
  await supabaseAdmin.from("reservations")
    .update(name ? { entrance_name: name, entrance_verified_at: new Date().toISOString() } : { entrance_verified_at: new Date().toISOString() })
    .eq("id", r.id);
  await logEntrance({ entrance_id: ent.id, room_id: room?.id ?? null, reservation_id: r.id, guest_name: name || r.guest_name || r.entrance_name || null, action: "verify", success: true });

  const checkOut = new Date(r.check_out).getTime();
  const keyExp = checkOut + SESSION_GRACE_MS;
  // コンシェルジュの入口で、4 桁が合ったあとに出す短いホログラム (Crane Nest の季節のお部屋だけ)。確認できた本人にだけ返す
  // Crane Nest 2 のお部屋は intro2.html (2 号館版)
  const hk = room ? holoRoomOf(toCabinRoom(room)) : null;
  const h2 = !hk && room ? holo2RoomOf(room) : null;
  const iname = introName(name || r.guest_name || r.entrance_name);
  // お部屋の振替で「予約の部屋として案内」: 模型は実際の部屋のまま、名前だけ予約の部屋
  const showRow = room ? await bookedShowRoom(String(r.id)).catch(() => null) : null;
  const showC = showRow ? toCabinRoom(showRow) : null; // 予約の部屋として案内しているときの見せる部屋
  const asKey = hk || h2 ? seasonKeyOf(showC) : null;
  const intro = hk ? { room: hk, name: iname, ...(asKey ? { as: asKey } : {}) } : h2 ? { room: h2, name: iname, page: INTRO2_PAGE, ...(asKey ? { as: asKey } : {}) } : null;
  // パスポート登録が済んでいれば、名前と国 (4 桁が合った本人にだけ。丸窓の旅に使う)
  const cr = room ? (showC ?? toCabinRoom(room)) : null; // 画面に出す部屋の名前 (振替で予約の部屋として案内なら予約の部屋)
  const guest = cr ? await guestJourneyFor(String(r.id), { kanji: cr.kanji, en: cr.en }) : null;
  // このスマホをお部屋の鍵として登録するか (車の中で 4 桁を入れたときも)。登録済みなら聞かない。ここではドアは開けない
  let reg: { code: string; k: string; fresh: string; full: boolean; count: number } | null = null;
  if (room) {
    try {
      // 振替の前に元の部屋で登録したスマホも、登録済みとして扱う (下の /t で新しい部屋の鍵に移す)
      const dv = verifyDevice(req.cookies.get(deviceCookieName(String(room.slug)))?.value)
        ?? (showRow || r.assigned_room_id ? verifyDevice(req.cookies.get(deviceCookieName(String((await swappedFromSlug(String(r.id))) || "")))?.value) : null);
      const has = !!dv && dv.rid === String(r.id) && (await deviceActive(String(r.id), dv.devId));
      if (!has) {
        const cur = await listDevices(String(r.id));
        const count = cur ? cur.length : 0;
        reg = { code: String(room.slug), k: cr?.kanji || String(room.display_name || ""), fresh: signFresh(String(r.id)), full: count >= MAX_DEVICES, count };
      }
    } catch { reg = null; }
  }
  const res = withVid(NextResponse.json({ ok: true, intro, guest, reg }), pk);
  const cookieBase = { httpOnly: true, secure: true, sameSite: "lax" as const, path: "/" };
  res.cookies.set(entranceCookieName(ent.slug), signScopedSession(ENTRANCE_SCOPE, r.id, keyExp), {
    ...cookieBase, expires: new Date(keyExp),
  });
  // 部屋の操作パネル(/room/[slug])も PIN 入力なしで開けるよう、同じ予約の部屋セッションも発行
  if (room) {
    res.cookies.set(roomCookieName(room.slug), signSession(r.id, checkOut), {
      ...cookieBase, expires: new Date(checkOut),
    });
  }
  return res;
}

/** 本人確認をやり直す (エントランスのセッションを破棄)。 */
export async function DELETE(_req: NextRequest, { params }: { params: { entrance: string } }) {
  const res = NextResponse.json({ ok: true });
  res.cookies.set(entranceCookieName(params.entrance), "", { path: "/", expires: new Date(0) });
  return res;
}
