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
  // 4 桁の入力ロック: この 10 分の間違いの数と、いまロック中のスマホ・回線の数 (lib/pinGuard.ts)
  const { data: pa } = await supabaseAdmin.from("pin_attempts").select("room_slug").gte("created_at", new Date(now - 10 * 60e3).toISOString()).limit(2000);
  const per = new Map<string, number>();
  ((pa ?? []) as any[]).forEach((x) => per.set(String(x.room_slug), (per.get(String(x.room_slug)) ?? 0) + 1));
  const fails = Array.from(per.keys()).filter((k) => k.includes(":v:")).reduce((a, k) => a + (per.get(k) ?? 0), 0);
  const locked = Array.from(per.entries()).filter(([k, n]) => (k.includes(":v:") && n >= 6) || (k.includes(":ip:") && n >= 30)).length;
  return J({ ok: true, missing, max: MAX_DEVICES, devices, logs: wl ?? [], pin: { fails, locked } });
}

export async function POST(req: NextRequest) {
  if (!isAdmin()) return J({ ok: false, error: "UNAUTHORIZED" }, 401);
  const b = (await req.json().catch(() => ({}))) as { id?: string; reservation_id?: string; resetPins?: boolean };
  // 4 桁の入力ロックをすべて解除 (ゲストが締め出されて困っているとき)
  if (b.resetPins === true) {
    const { error } = await supabaseAdmin.from("pin_attempts").delete().or("room_slug.like.entrance:%,room_slug.like.room:%");
    return J({ ok: !error });
  }
  if (b.id) return J({ ok: await revokeDevice(String(b.id)) });
  if (b.reservation_id) {
    const { error } = await supabaseAdmin.from("room_device_keys").update({ revoked_at: new Date().toISOString() }).eq("reservation_id", b.reservation_id).is("revoked_at", null);
    return J({ ok: !error });
  }
  return J({ ok: false, error: "MISSING" }, 400);
}
