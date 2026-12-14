import { NextRequest, NextResponse } from "next/server";
import { authorizeRoomRequest } from "@/lib/auth";
import { executeDeviceAction, logDevice, type DeviceAction } from "@/lib/deviceControl";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { isAppUnlockStopped } from "@/lib/smartkey";
import { readWelcomeInfo, welcomeActionFor } from "@/lib/arrivalLight";

export const runtime = "nodejs"; // crypto / aes-cmac のため Edge不可
export const maxDuration = 30; // 🌸 花あかりの開花 (応答のあと約 10 秒) を最後まで

/**
 * デバイス操作プロキシ。秘密鍵はここ(サーバ)から出ない。
 * 認証は PIN認証で発行された署名付きセッションCookie。
 * POST /api/devices/[room_id]   body: { action }
 */
export async function POST(
  req: NextRequest,
  { params }: { params: { room_id: string } }
) {
  const { action, value } = (await req.json().catch(() => ({}))) as { action?: DeviceAction; value?: string };

  const stay = await authorizeRoomRequest(params.room_id);
  if (!stay) {
    return NextResponse.json({ ok: false, error: "ACCESS_DENIED" }, { status: 403 });
  }
  // チェックアウト済み (ゲストがボタンで退室) → 操作はもうできない
  if (stay.reservation.guest_checkout_at) {
    return NextResponse.json({ ok: false, error: "CHECKED_OUT" }, { status: 403 });
  }

  // スマートキーの緊急停止中は、部屋パネルからの解錠も止める (施錠・家電操作は可)
  if (action === "unlock" && (await isAppUnlockStopped())) {
    return NextResponse.json({ ok: false, error: "STOPPED" }, { status: 423 });
  }

  try {
    const r = await executeDeviceAction(
      stay.room,
      action as DeviceAction,
      `Guest:${stay.reservation.id.slice(0, 8)}`,
      value
    );
    await logDevice({
      room_id: stay.room.id, reservation_id: stay.reservation.id,
      action: String(action), source: "guest", success: r.ok,
    });

    // 初回解錠で自動ウェルカム (1滞在1回・ホストが先に実行済みならスキップ)
    if (action === "unlock" && r.ok && !stay.reservation.welcomed_at) {
      // 和風ライトがある部屋は、ゲストがコンシェルジュで選んだ明かり (未選択は和の灯り。スペシャルゲストは花あかり) でお出迎え
      const wi = await readWelcomeInfo(stay.reservation.id).catch(() => ({ pref: null, special: null }));
      const wa = welcomeActionFor(stay.room, wi.pref, wi.special);
      const w = await executeDeviceAction(stay.room, wa, "Auto Welcome");
      await supabaseAdmin.from("reservations")
        .update({ welcomed_at: new Date().toISOString() })
        .eq("id", stay.reservation.id);
      await logDevice({
        room_id: stay.room.id, reservation_id: stay.reservation.id,
        action: wa, source: "guest", success: w.ok,
      });
    }

    return NextResponse.json({ ok: r.ok, error: r.error }, { status: r.ok ? 200 : 502 });
  } catch (e) {
    console.error("device cmd error", e);
    return NextResponse.json({ ok: false, error: "UPSTREAM_ERROR" }, { status: 502 });
  }
}
