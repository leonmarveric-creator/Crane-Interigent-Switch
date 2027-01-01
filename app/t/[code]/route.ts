import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { resolveGuestKey } from "@/lib/smartkey";
import { gateHtml, guideKeyFor } from "@/lib/nfcGate";
import { tapRoomHtml, wrongRoomHtml } from "@/lib/gateUi";
import { deviceCookieName, verifyDevice, deviceActive } from "@/lib/roomDeviceKeys";
import { logEntrance } from "@/lib/smartkey";
import { cookies } from "next/headers";
import { signTap } from "@/lib/tapKey";
import { toCabinRoom } from "@/lib/cabinData";
import { shownNameForRoom, shownNameForRes } from "@/lib/roomView";
import { deviceForRoom } from "@/lib/swapDevice";

/** NFC シール (タッチで開く)。例: /t/crane-nest (エントランス) · /t/haru (お部屋)
 *  確認済みのゲスト → /g/[自分の部屋]?k=…&tap=… (コンシェルジュが下から鍵のシートを出して自動で開く)
 *  別の部屋のシール → /g/[自分の部屋]?k=…&tapw=<その部屋> (開けずに「このお部屋の鍵ではありません」)
 *  はじめて (確認がまだ) → 4 桁の画面。確認できたら同じ URL を読み直して、上へ */
export const dynamic = "force-dynamic";
const H = { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "x-robots-tag": "noindex", "referrer-policy": "no-referrer" };
const noStore = { "cache-control": "no-store" };

export async function GET(req: NextRequest, { params }: { params: { code: string } }) {
  const code = decodeURIComponent(params.code || "").trim().toLowerCase();
  const [{ data: rs }, { data: es }] = await Promise.all([
    supabaseAdmin.from("rooms").select("*").eq("is_active", true),
    supabaseAdmin.from("entrances").select("id, slug, building").eq("is_active", true).order("slug"),
  ]);
  const rooms = (rs ?? []) as any[], ents = (es ?? []) as any[];
  // 部屋は slug のほか、漢字 (春) や英語の名前 (haru) でも (コンシェルジュの /g/ と同じ)
  const room = rooms.find((r) => { const c = toCabinRoom(r); return String(r.slug || "").toLowerCase() === code || c.kanji === code || c.slug === code; }) ?? null;
  const entHit = room ? null : ents.find((e) => String(e.slug || "").toLowerCase() === code) ?? null;
  if (!room && !entHit) return NextResponse.redirect(new URL("/g/lounge", req.url), { status: 302, headers: noStore });
  const building = room ? room.building || "Crane Nest" : entHit.building || "Crane Nest";
  const ent = entHit ?? ents.find((e) => (e.building || "Crane Nest") === building) ?? null;
  if (!ent) return NextResponse.redirect(new URL(`/g/${encodeURIComponent(room.slug)}`, req.url), { status: 302, headers: noStore });

  const ctx = await resolveGuestKey(ent.slug).catch(() => null);
  const rc = room ? toCabinRoom(room) : null;
  /* お部屋のシール: 本人確認がまだ → お部屋の鍵の 4 桁 (合えば「このスマホを鍵にしますか？」) */
  // 振替で看板を付け替えている部屋: シールの画面も看板と同じ名前 (予約の部屋) にする
  const sn = room ? await shownNameForRoom(room).catch(() => null) : null;
  const roomGate = () => new NextResponse(tapRoomHtml({ code: String(room.slug), kanji: sn?.kanji || rc?.kanji || String(room.display_name || ""), en: sn?.en || rc?.en || "" }), { headers: H });
  if (!ctx || ctx.state === "verify" || !ctx.reservation || !ctx.room) {
    if (room) return roomGate();
    return new NextResponse(gateHtml({ entranceSlug: ent.slug, roomSlug: null, roomKanji: null }), { headers: H });
  }
  const own = ctx.room;
  const u = new URL(`/g/${encodeURIComponent(own.slug)}`, req.url);
  const lang = req.nextUrl.searchParams.get("lang");
  if (lang) u.searchParams.set("lang", lang);
  if (ctx.state !== "active") return NextResponse.redirect(u, { status: 302, headers: noStore });
  u.searchParams.set("k", guideKeyFor({ rid: String(ctx.reservation.id), roomSlug: String(own.slug), checkOut: String(ctx.reservation.check_out) }));
  const rid = String(ctx.reservation.id);
  if (room && String(room.id) !== String(own.id)) {
    /* 他の部屋のシール: コンシェルジュには移らず、はっきり止める (記録を残す) */
    await logEntrance({ entrance_id: ent.id ?? null, room_id: String(room.id), reservation_id: rid, action: "tap_wrong_room", success: false });
    return new NextResponse(wrongRoomHtml({ k: sn?.kanji || rc?.kanji || String(room.display_name || ""), own: (await shownNameForRes(rid, own)).kanji, url: u.pathname + u.search }), { headers: H });
  }
  let mv: { name: string; value: string; expires: Date } | undefined;
  if (room) {
    /* 自分の部屋: このスマホが鍵として登録されているときだけ、タッチで開く。まだなら 4 桁 → 登録
     * (振替の前に元の部屋で登録したスマホは、ここで新しい部屋の鍵に移す) */
    const d = await deviceForRoom(rid, String(own.slug), String(ctx.reservation.check_out));
    if (!d.ok) return roomGate();
    mv = d.cookie;
  }
  u.searchParams.set("tap", signTap(room ? "room" : "ent", rid));
  const out = NextResponse.redirect(u, { status: 302, headers: noStore });
  if (mv) out.cookies.set(mv.name, mv.value, { httpOnly: true, secure: true, sameSite: "lax", path: "/", expires: mv.expires });
  return out;
}
