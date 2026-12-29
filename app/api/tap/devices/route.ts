import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { resolveGuestKey, logEntrance } from "@/lib/smartkey";
import { tapRoomOf } from "@/lib/tapRoom";
import { revokeDevice, deviceCookieName, verifyDevice } from "@/lib/roomDeviceKeys";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const J = (v: any, status = 200) => NextResponse.json(v, { status, headers: { "cache-control": "no-store" } });

/**
 * コンシェルジュの鍵の画面から、登録したスマホを解除する (本人確認済みのゲストだけ・自分の予約のものだけ)
 * POST /api/tap/devices  { room, id }
 */
export async function POST(req: NextRequest) {
  const b = (await req.json().catch(() => ({}))) as { room?: string; id?: string };
  if (!b.room || !b.id) return J({ ok: false, error: "MISSING" }, 400);
  const hit = await tapRoomOf(String(b.room));
  if (!hit) return J({ ok: false, error: "NO_ROOM" }, 404);
  const ctx = await resolveGuestKey(hit.ent.slug).catch(() => null);
  const rid = ctx?.reservation?.id ? String(ctx.reservation.id) : null;
  if (!rid || String(ctx!.room?.id) !== String(hit.room.id)) return J({ ok: false, error: "UNAUTHORIZED" }, 401);
  const ok = await revokeDevice(String(b.id), rid);
  await logEntrance({ entrance_id: hit.ent.id, room_id: hit.room.id, reservation_id: rid, action: "room_device_revoke", success: ok });
  const res = J({ ok });
  const name = deviceCookieName(String(hit.room.slug)), dv = verifyDevice(cookies().get(name)?.value);
  if (dv && dv.devId === String(b.id)) res.cookies.set(name, "", { path: "/", expires: new Date(0) });
  return res;
}
