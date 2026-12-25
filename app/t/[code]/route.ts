import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { resolveGuestKey } from "@/lib/smartkey";
import { gateHtml, guideKeyFor } from "@/lib/nfcGate";
import { signTap } from "@/lib/tapKey";
import { toCabinRoom } from "@/lib/cabinData";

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
    supabaseAdmin.from("entrances").select("slug, building").eq("is_active", true).order("slug"),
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
  if (!ctx || ctx.state === "verify" || !ctx.reservation || !ctx.room) {
    return new NextResponse(gateHtml({ entranceSlug: ent.slug, roomSlug: room ? String(room.slug) : null, roomKanji: room ? toCabinRoom(room).kanji : null }), { headers: H });
  }
  const own = ctx.room;
  const u = new URL(`/g/${encodeURIComponent(own.slug)}`, req.url);
  const lang = req.nextUrl.searchParams.get("lang");
  if (lang) u.searchParams.set("lang", lang);
  if (ctx.state !== "active") return NextResponse.redirect(u, { status: 302, headers: noStore });
  u.searchParams.set("k", guideKeyFor({ rid: String(ctx.reservation.id), roomSlug: String(own.slug), checkOut: String(ctx.reservation.check_out) }));
  if (room && String(room.id) !== String(own.id)) u.searchParams.set("tapw", toCabinRoom(room).kanji || String(room.display_name || ""));
  else u.searchParams.set("tap", signTap(room ? "room" : "ent", String(ctx.reservation.id)));
  return NextResponse.redirect(u, { status: 302, headers: noStore });
}
