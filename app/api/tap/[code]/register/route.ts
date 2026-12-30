import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { guideKeyFor } from "@/lib/nfcGate";
import { signTap } from "@/lib/tapKey";
import { SESSION_GRACE_MS } from "@/lib/smartkeyLogic";
import { withEffectiveTimes, isMissingColumn } from "@/lib/stayTimes";
import { logEntrance } from "@/lib/smartkey";
import { tapRoomOf } from "@/lib/tapRoom";
import { verifyFresh, addDevice, signDevice, deviceCookieName, deviceLabel, MAX_DEVICES } from "@/lib/roomDeviceKeys";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const J = (v: any, status = 200) => NextResponse.json(v, { status, headers: { "cache-control": "no-store" } });

/**
 * 4 桁が合った直後 (fresh) に「このスマホを鍵として登録」/「今回だけ」。
 *  どちらも、コンシェルジュ (自分の部屋) で自動で開く URL を返す
 * POST /api/tap/[code]/register  { fresh, mode: "device" | "once" }
 */
export async function POST(req: NextRequest, { params }: { params: { code: string } }) {
  const b = (await req.json().catch(() => ({}))) as { fresh?: string; mode?: string; nite?: boolean };
  const rid = verifyFresh(b.fresh);
  if (!rid) return J({ ok: false, error: "EXPIRED" }, 401);
  const hit = await tapRoomOf(params.code);
  if (!hit) return J({ ok: false, error: "NO_ROOM" }, 404);
  const { room, ent } = hit;
  const q = (c: string) => supabaseAdmin.from("reservations").select(c).eq("id", rid).maybeSingle();
  let rr: any = await q("id, room_id, assigned_room_id, check_in, check_out, early_checkin_at, late_checkout_at");
  if (isMissingColumn(rr.error)) rr = await q("id, room_id, assigned_room_id, check_in, check_out");
  if (!rr.data) return J({ ok: false, error: "NO_RES" }, 404);
  const r: any = withEffectiveTimes(rr.data);
  if (String(r.assigned_room_id || r.room_id) !== String(room.id)) return J({ ok: false, error: "OTHER_ROOM" }, 403);
  const url = new URL(`/g/${encodeURIComponent(room.slug)}`, req.url);
  url.searchParams.set("k", guideKeyFor({ rid, roomSlug: String(room.slug), checkOut: String(r.check_out) }));
  // おやすみタグ (枕元) から来たときは、ドアは開けずにおやすみのシートを出す
  if (b.nite) url.searchParams.set("nite", "1"); else url.searchParams.set("tap", signTap("room", rid));
  const out = (v: any) => J({ ok: true, url: url.pathname + url.search, ...v });
  if (b.mode !== "device") return out({ registered: false });
  const add = await addDevice(rid, String(room.id), deviceLabel(req.headers.get("user-agent")), "tap");
  if ("full" in add) return J({ ok: false, full: true, count: MAX_DEVICES }, 409);
  await logEntrance({ entrance_id: ent.id, room_id: room.id, reservation_id: rid, action: "room_device_add", success: true });
  const exp = new Date(r.check_out).getTime() + SESSION_GRACE_MS;
  const res = out({ registered: true });
  res.cookies.set(deviceCookieName(String(room.slug)), signDevice(rid, add.id, exp), { httpOnly: true, secure: true, sameSite: "lax", path: "/", expires: new Date(exp) });
  return res;
}
