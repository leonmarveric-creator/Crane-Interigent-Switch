import { NextRequest, NextResponse } from "next/server";
import { resolveGuestKey, logEntrance } from "@/lib/smartkey";
import { guideKeyFor } from "@/lib/nfcGate";
import { tapRoomHtml, wrongRoomHtml } from "@/lib/gateUi";
import { deviceCookieName, verifyDevice, deviceActive } from "@/lib/roomDeviceKeys";
import { cookies } from "next/headers";
import { tapRoomOf } from "@/lib/tapRoom";
import { toCabinRoom } from "@/lib/cabinData";

/** おやすみタグ (枕元の NFC シール)。例: /n/room-autumn · /n/秋
 *  このスマホがお部屋の鍵として登録済み → /g/[自分の部屋]?k=…&nite=1 (コンシェルジュの上に「おやすみ」のシート。ドアは開けない)
 *  まだ → お部屋の 4 桁 (合えば登録して、同じくおやすみのシートへ)
 *  ほかの部屋のシール → 「このお部屋ではありません」 (何も操作しない) */
export const dynamic = "force-dynamic";
const H = { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "x-robots-tag": "noindex", "referrer-policy": "no-referrer" };
const noStore = { "cache-control": "no-store" };

export async function GET(req: NextRequest, { params }: { params: { code: string } }) {
  const hit = await tapRoomOf(params.code).catch(() => null);
  if (!hit) return NextResponse.redirect(new URL("/g/lounge", req.url), { status: 302, headers: noStore });
  const { room, ent } = hit;
  const rc = toCabinRoom(room);
  const gate = () => new NextResponse(tapRoomHtml({ code: String(room.slug), kanji: rc?.kanji || String(room.display_name || ""), en: rc?.en || "", nite: true }), { headers: H });
  const ctx = await resolveGuestKey(ent.slug).catch(() => null);
  if (!ctx || ctx.state === "verify" || !ctx.reservation || !ctx.room) return gate();
  const own = ctx.room;
  const u = new URL(`/g/${encodeURIComponent(own.slug)}`, req.url);
  const lang = req.nextUrl.searchParams.get("lang");
  if (lang) u.searchParams.set("lang", lang);
  if (ctx.state !== "active") return NextResponse.redirect(u, { status: 302, headers: noStore });
  const rid = String(ctx.reservation.id);
  u.searchParams.set("k", guideKeyFor({ rid, roomSlug: String(own.slug), checkOut: String(ctx.reservation.check_out) }));
  if (String(room.id) !== String(own.id)) {
    await logEntrance({ entrance_id: ent.id ?? null, room_id: String(room.id), reservation_id: rid, action: "nite_wrong_room", success: false }).catch(() => {});
    return new NextResponse(wrongRoomHtml({ k: rc?.kanji || String(room.display_name || ""), own: toCabinRoom(own).kanji || String(own.display_name || ""), url: u.pathname + u.search }), { headers: H });
  }
  const dv = verifyDevice(cookies().get(deviceCookieName(String(own.slug)))?.value);
  if (!dv || dv.rid !== rid || !(await deviceActive(rid, dv.devId))) return gate();
  u.searchParams.set("nite", "1");
  return NextResponse.redirect(u, { status: 302, headers: noStore });
}
