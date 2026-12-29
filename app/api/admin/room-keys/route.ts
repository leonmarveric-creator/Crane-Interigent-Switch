import { NextRequest, NextResponse } from "next/server";
import { isAdmin } from "@/lib/adminAuth";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { revokeDevice, MAX_DEVICES } from "@/lib/roomDeviceKeys";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const J = (v: any, status = 200) => NextResponse.json(v, { status, headers: { "cache-control": "no-store" } });

/**
 * 管理画面: お部屋の鍵として登録されたスマホ (いま有効なもの) と、他の部屋のシールへのタッチの記録
 * GET → { ok, missing, max, devices: [...], wrong: [...] }   POST { id } または { reservation_id } → 解除
 */
export async function GET() {
  if (!isAdmin()) return J({ ok: false, error: "UNAUTHORIZED" }, 401);
  const { data, error } = await supabaseAdmin.from("room_device_keys").select("id, reservation_id, room_id, label, method, created_at, last_used_at")
    .is("revoked_at", null).order("created_at", { ascending: false }).limit(200);
  const missing = !!error;
  const devs = (data ?? []) as any[];
  const rids = Array.from(new Set(devs.map((d) => d.reservation_id)));
  const { data: rs } = rids.length ? await supabaseAdmin.from("reservations").select("id, guest_name, entrance_name, check_in, check_out, status").in("id", rids) : { data: [] as any[] };
  const now = Date.now();
  const resById = new Map(((rs ?? []) as any[]).map((r) => [r.id, r]));
  const devices = devs.map((d) => ({ ...d, res: resById.get(d.reservation_id) ?? null }))
    .filter((d) => d.res && d.res.status !== "cancelled" && Date.parse(d.res.check_out) + 12 * 3600e3 > now);
  const { data: wl } = await supabaseAdmin.from("entrance_logs").select("created_at, room_id, reservation_id, action")
    .in("action", ["tap_wrong_room", "room_device_add", "room_device_revoke"]).order("created_at", { ascending: false }).limit(40);
  return J({ ok: true, missing, max: MAX_DEVICES, devices, logs: wl ?? [] });
}

export async function POST(req: NextRequest) {
  if (!isAdmin()) return J({ ok: false, error: "UNAUTHORIZED" }, 401);
  const b = (await req.json().catch(() => ({}))) as { id?: string; reservation_id?: string };
  if (b.id) return J({ ok: await revokeDevice(String(b.id)) });
  if (b.reservation_id) {
    const { error } = await supabaseAdmin.from("room_device_keys").update({ revoked_at: new Date().toISOString() }).eq("reservation_id", b.reservation_id).is("revoked_at", null);
    return J({ ok: !error });
  }
  return J({ ok: false, error: "MISSING" }, 400);
}
