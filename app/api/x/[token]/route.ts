import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { xinyiAuth, xinyiLog, meterRead, sbCredsOf } from "@/lib/xinyi";
import { executeDeviceAction, acStartMode, logDevice, type DeviceAction } from "@/lib/deviceControl";
import { sendSesameCommand, SESAME_CMD } from "@/lib/sesame";
import { entranceCreds, logEntrance, getSmartKeySettings } from "@/lib/smartkey";
import { checkGeofence } from "@/lib/smartkeyLogic";

/**
 * XINYI MODE の操作 (/x/[合言葉] の画面から)。合言葉が合っていて有効なときだけ動く。
 *   GET  → 室温・湿度 (温度計) と、寒い・暑いの目安
 *   POST { a, v?, pos? } → 場面・灯り・行灯・星空・エアコン・大門・部屋の番号
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30; // 花あかりの開花 (約 10 秒) を最後まで
const J = (v: unknown, status = 200) => NextResponse.json(v, { status, headers: { "cache-control": "no-store" } });

async function roomOf(slug: string) {
  const { data } = await supabaseAdmin.from("rooms").select("*").eq("slug", slug).eq("is_active", true).maybeSingle();
  return data as any;
}

export async function GET(_req: NextRequest, { params }: { params: { token: string } }) {
  const cfg = await xinyiAuth(params.token);
  if (!cfg) return J({ ok: false, error: "DENIED" }, 403);
  const room = await roomOf(cfg.room);
  if (!room) return J({ ok: false, error: "NO_ROOM" }, 404);
  const m = cfg.meter ? await meterRead(sbCredsOf(room), cfg.meter) : { t: null, h: null };
  return J({ ok: true, t: m.t, h: m.h, cold: cfg.cold, hot: cfg.hot, has: { light: !!room.switchbot_light_device_id, wafu: !!room.switchbot_wafu_device_id, galaxy: !!room.switchbot_galaxy_device_id, ac: !!room.switchbot_ac_device_id } });
}

// 押しすぎ防止 (1 分に 30 回まで・この端末のサーバーの中だけ)
const hits = new Map<string, number[]>();
const SCENE: Record<string, DeviceAction> = { hana: "hana_mode", galaxy: "galaxy_on", wafu: "wafu_mode", welcome: "welcome", night: "good_night", dream: "dream_fade", away: "away" };
const DIRECT = new Set(["light_on", "light_off", "wafu_on", "wafu_off", "galaxy_on", "galaxy_off", "wafu_brightness", "wafu_color", "wafu_temp", "ac_off"]);

export async function POST(req: NextRequest, { params }: { params: { token: string } }) {
  const cfg = await xinyiAuth(params.token);
  if (!cfg) return J({ ok: false, error: "DENIED" }, 403);
  const now = Date.now(), h = (hits.get(params.token) ?? []).filter((t) => now - t < 60000);
  if (h.length >= 30) return J({ ok: false, error: "RATE_LIMIT" }, 429);
  h.push(now); hits.set(params.token, h);

  const b = (await req.json().catch(() => ({}))) as { a?: string; v?: string; pos?: { lat: number; lng: number; acc?: number } };
  const a = String(b.a ?? "");
  const room = await roomOf(cfg.room);
  if (!room) return J({ ok: false, error: "NO_ROOM" }, 404);
  const who = "Xinyi";

  try {
    // 部屋のドアの番号
    if (a === "code") return J({ ok: true, code: room.keypad_code ? String(room.keypad_code) : null });

    // 大門 (お部屋の棟のエントランス)
    if (a === "unlock") {
      const st = await getSmartKeySettings().catch(() => null);
      if (st && st.app_unlock_enabled === false) return J({ ok: false, error: "STOPPED" }, 423);
      const { data: ents } = await supabaseAdmin.from("entrances").select("*").eq("is_active", true);
      const ent = ((ents ?? []) as any[]).find((e) => (e.building || "Crane Nest") === (room.building || "Crane Nest"));
      const creds = ent ? entranceCreds(ent) : null;
      if (!ent || !creds) return J({ ok: false, error: "NO_LOCK" }, 409);
      const g = checkGeofence(ent, b.pos);
      if (!g.ok) { await logEntrance({ entrance_id: ent.id, room_id: room.id, guest_name: who, action: "xinyi_unlock_far", success: false }); return J({ ok: false, error: g.error, distance: g.distance }, 403); }
      const r = await sendSesameCommand(creds, SESAME_CMD.UNLOCK, "XINYI");
      await logEntrance({ entrance_id: ent.id, room_id: room.id, guest_name: who, action: "unlock", success: r.ok });
      await xinyiLog("unlock", r.ok);
      return J({ ok: r.ok }, r.ok ? 200 : 502);
    }

    // エアコン (暖房 / 冷房を指定)
    if (a === "heat" || a === "cool") {
      const ok = await acStartMode(room, a);
      await logDevice({ room_id: room.id, action: `ac_${a}`, source: "guest", success: ok });
      await xinyiLog(a, ok);
      return J({ ok }, ok ? 200 : 502);
    }

    const act = (SCENE[a] ?? (DIRECT.has(a) ? a : null)) as DeviceAction | null;
    if (!act) return J({ ok: false, error: "BAD_ACTION" }, 400);
    const r = await executeDeviceAction(room, act, who, b.v);
    await logDevice({ room_id: room.id, action: act, source: "guest", success: r.ok });
    await xinyiLog(a, r.ok);
    return J({ ok: r.ok, error: r.error }, r.ok ? 200 : 502);
  } catch {
    await xinyiLog(a, false);
    return J({ ok: false, error: "FAILED" }, 500);
  }
}
