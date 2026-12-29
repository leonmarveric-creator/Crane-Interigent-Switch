import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { resolveGuestKey, logEntrance } from "@/lib/smartkey";
import { tapRoomOf } from "@/lib/tapRoom";
import { revokeDevice, deviceCookieName, verifyDevice, deviceActive, addDevice, signDevice, deviceLabel } from "@/lib/roomDeviceKeys";
import { SESSION_GRACE_MS } from "@/lib/smartkeyLogic";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const J = (v: any, status = 200) => NextResponse.json(v, { status, headers: { "cache-control": "no-store" } });

/**
 * コンシェルジュの鍵の画面から、登録したスマホを解除する (本人確認済みのゲストだけ・自分の予約のものだけ)
 * POST /api/tap/devices  { room, id }
 * コンシェルジュの「このスマホを鍵にする」: { room, add: true } → このスマホを鍵として登録 (滞在中・チェックイン前の本人だけ。1 予約 5 台まで)。ここではドアは開けない
 */
export async function POST(req: NextRequest) {
  const b = (await req.json().catch(() => ({}))) as { room?: string; id?: string; add?: boolean };
  if (!b.room || (!b.id && b.add !== true)) return J({ ok: false, error: "MISSING" }, 400);
  const hit = await tapRoomOf(String(b.room));
  if (!hit) return J({ ok: false, error: "NO_ROOM" }, 404);
  const ctx = await resolveGuestKey(hit.ent.slug).catch(() => null);
  const rid = ctx?.reservation?.id ? String(ctx.reservation.id) : null;
  if (!rid || String(ctx!.room?.id) !== String(hit.room.id)) return J({ ok: false, error: "UNAUTHORIZED" }, 401);
  if (b.add === true) {
    if (ctx!.state !== "active" && ctx!.state !== "before") return J({ ok: false, error: "EXPIRED" }, 403);
    const cname = deviceCookieName(String(hit.room.slug));
    const cur = verifyDevice(cookies().get(cname)?.value);
    if (cur && cur.rid === rid && (await deviceActive(rid, cur.devId))) return J({ ok: true, already: true, id: cur.devId });
    const label = deviceLabel(req.headers.get("user-agent"));
    const add = await addDevice(rid, String(hit.room.id), label, "tap");
    if ("full" in add) return J({ ok: false, full: true }, 409);
    await logEntrance({ entrance_id: hit.ent.id, room_id: hit.room.id, reservation_id: rid, action: "room_device_add", success: true });
    const exp = new Date(ctx!.reservation!.check_out).getTime() + SESSION_GRACE_MS;
    const out = J({ ok: true, id: add.id, label, at: new Date().toISOString() });
    out.cookies.set(cname, signDevice(rid, add.id, exp), { httpOnly: true, secure: true, sameSite: "lax", path: "/", expires: new Date(exp) });
    return out;
  }
  const ok = await revokeDevice(String(b.id), rid);
  await logEntrance({ entrance_id: hit.ent.id, room_id: hit.room.id, reservation_id: rid, action: "room_device_revoke", success: ok });
  const res = J({ ok });
  const name = deviceCookieName(String(hit.room.slug)), dv = verifyDevice(cookies().get(name)?.value);
  if (dv && dv.devId === String(b.id)) res.cookies.set(name, "", { path: "/", expires: new Date(0) });
  return res;
}
