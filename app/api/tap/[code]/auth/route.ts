import { guestJourneyFor } from "@/lib/guestJourney";
import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { signSession, roomCookieName, signScopedSession } from "@/lib/roomSession";
import { getBuildingRooms, logEntrance, ENTRANCE_SCOPE, entranceCookieName } from "@/lib/smartkey";
import { pickReservation, effectiveRoomId, VERIFY_EARLY_MS, SESSION_GRACE_MS } from "@/lib/smartkeyLogic";
import { withEffectiveTimes, STAY_SHIFT_WINDOW_MS, isMissingColumn } from "@/lib/stayTimes";
import { guideKeyFor } from "@/lib/nfcGate";
import { toCabinRoom } from "@/lib/cabinData";
import { tapRoomOf } from "@/lib/tapRoom";
import { signFresh, listDevices, MAX_DEVICES } from "@/lib/roomDeviceKeys";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const WINDOW_MIN = 10, MAX_FAILS_IP = 6, MAX_FAILS_ENTRANCE = 40;
const ip = (req: NextRequest) => (req.headers.get("x-forwarded-for") || "").split(",")[0].trim() || req.headers.get("x-real-ip") || "unknown";
const J = (v: any, status = 200) => NextResponse.json(v, { status, headers: { "cache-control": "no-store" } });

/**
 * お部屋のシールの 4 桁 (お部屋の鍵の登録の前)。エントランスの 4 桁と同じ照合 (同じ失敗回数の数え方)。
 *  - この部屋の予約 → ok + fresh (5 分だけ「このスマホを登録」できる合図)。エントランス・部屋のセッションも出す
 *  - 同じ棟の別の部屋の予約 → other (鍵は開けない。記録を残す)
 * POST /api/tap/[code]/auth  { digits, name? }
 */
export async function POST(req: NextRequest, { params }: { params: { code: string } }) {
  const body = (await req.json().catch(() => ({}))) as { name?: string; digits?: string };
  const name = String(body.name ?? "").trim().slice(0, 60);
  const digits = String(body.digits ?? "").replace(/\D/g, "").slice(0, 6);
  if (digits.length < 4) return J({ ok: false, error: "MISSING" }, 400);
  const hit = await tapRoomOf(params.code);
  if (!hit) return J({ ok: false, error: "NO_ROOM" }, 404);
  const { room: sticker, ent } = hit;

  const ipKey = `entrance:${ent.slug}:${ip(req)}`, since = new Date(Date.now() - WINDOW_MIN * 60000).toISOString();
  const [{ count: ipFails }, { count: allFails }] = await Promise.all([
    supabaseAdmin.from("pin_attempts").select("id", { count: "exact", head: true }).eq("room_slug", ipKey).gte("created_at", since),
    supabaseAdmin.from("pin_attempts").select("id", { count: "exact", head: true }).like("room_slug", `entrance:${ent.slug}:%`).gte("created_at", since),
  ]);
  if ((ipFails ?? 0) >= MAX_FAILS_IP || (allFails ?? 0) >= MAX_FAILS_ENTRANCE) return J({ ok: false, error: "LOCKED", retryAfterMin: WINDOW_MIN }, 429);

  const rooms = await getBuildingRooms(ent.building);
  const roomIds = rooms.map((r) => r.id), now = Date.now();
  let candidates: any[] = [];
  if (roomIds.length) {
    const ids = roomIds.join(",");
    const base = "id, room_id, assigned_room_id, unlock_pin, guest_name, entrance_name, check_in, check_out, status";
    const q = (cols: string) => supabaseAdmin.from("reservations").select(cols).eq("status", "active").eq("unlock_pin", digits)
      .gt("check_out", new Date(now - STAY_SHIFT_WINDOW_MS).toISOString())
      .lte("check_in", new Date(now + VERIFY_EARLY_MS + STAY_SHIFT_WINDOW_MS).toISOString())
      .or(`assigned_room_id.in.(${ids}),and(assigned_room_id.is.null,room_id.in.(${ids}))`);
    let res: any = await q(`${base}, early_checkin_at, late_checkout_at`);
    if (isMissingColumn(res.error)) res = await q(base);
    candidates = ((res.data ?? []) as any[]).map((r) => withEffectiveTimes(r));
  }
  const picked = pickReservation(candidates, { name, digits }, roomIds, now);
  if (!picked.ok) {
    if (picked.error === "BAD_CODE") await supabaseAdmin.from("pin_attempts").insert({ room_slug: ipKey });
    await logEntrance({ entrance_id: ent.id, room_id: sticker.id, guest_name: name || null, action: "tap_verify_fail", success: false });
    return J({ ok: false, error: picked.error, needName: picked.error === "AMBIGUOUS" && !name }, picked.error === "AMBIGUOUS" ? 409 : 401);
  }
  const r = picked.reservation;
  const own = rooms.find((x) => x.id === effectiveRoomId(r));
  await supabaseAdmin.from("pin_attempts").delete().eq("room_slug", ipKey);
  const checkOut = new Date(r.check_out).getTime(), keyExp = checkOut + SESSION_GRACE_MS;
  const res = (v: any, status = 200) => {
    const out = J(v, status);
    const cb = { httpOnly: true, secure: true, sameSite: "lax" as const, path: "/" };
    out.cookies.set(entranceCookieName(ent.slug), signScopedSession(ENTRANCE_SCOPE, r.id, keyExp), { ...cb, expires: new Date(keyExp) });
    if (own) out.cookies.set(roomCookieName(own.slug), signSession(r.id, checkOut), { ...cb, expires: new Date(checkOut) });
    return out;
  };
  if (!own || String(own.id) !== String(sticker.id)) {
    await logEntrance({ entrance_id: ent.id, room_id: sticker.id, reservation_id: r.id, guest_name: name || null, action: "tap_wrong_room", success: false });
    const url = own ? `/g/${encodeURIComponent(own.slug)}?k=${encodeURIComponent(guideKeyFor({ rid: String(r.id), roomSlug: String(own.slug), checkOut: String(r.check_out) }))}` : null;
    return res({ ok: false, other: true, own: own ? toCabinRoom(own).kanji || own.display_name : null, url }, 200);
  }
  await logEntrance({ entrance_id: ent.id, room_id: own.id, reservation_id: r.id, guest_name: name || null, action: "tap_verify", success: true });
  const devs = await listDevices(String(r.id));
  const count = devs ? devs.length : 0;
  const oc = toCabinRoom(own);
  const guest = await guestJourneyFor(String(r.id), { kanji: oc.kanji, en: oc.en });
  return res({ ok: true, fresh: signFresh(String(r.id)), full: count >= MAX_DEVICES, count, max: MAX_DEVICES, guest });
}
