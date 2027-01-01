/**
 * Crane Nest のシステム (パスポート登録・送迎予約) の管理画面から、サーバー同士で呼ばれる。
 *   GET ?r=<合言葉>,<合言葉>,… (最大 200) → 振替中の予約だけ { 合言葉: { actual: 実際の部屋, booked: 予約の部屋, shown: お客さんに見せている部屋 } }
 *   お客さんが登録した部屋 (見せている部屋) と、実際に泊まる部屋が違うとき、管理画面に「松（振替：春）」と出すため。
 *   返すのは部屋の名前だけ。合言葉は推測できない長さ。
 */
import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { toCabinRoom } from "@/lib/cabinData";
import { isSwapped, showsBooked } from "@/lib/roomViewCore";

export const dynamic = "force-dynamic";
const TOKEN_RE = /^[a-f0-9]{24,128}$/i;
const H = { "cache-control": "no-store" };

export async function GET(req: NextRequest) {
  const toks = [...new Set((req.nextUrl.searchParams.get("r") || "").split(",").map((s) => s.trim()).filter((s) => TOKEN_RE.test(s)))].slice(0, 200);
  if (!toks.length) return NextResponse.json({ ok: true, rooms: {} }, { headers: H });
  const { data: rs, error } = await supabaseAdmin.from("reservations").select("guest_token, room_id, assigned_room_id, assigned_view, status").in("guest_token", toks);
  if (error) return NextResponse.json({ ok: false, rooms: {} }, { status: 500, headers: H });
  const sw = ((rs ?? []) as any[]).filter((r) => r.status !== "cancelled" && isSwapped(r));
  if (!sw.length) return NextResponse.json({ ok: true, rooms: {} }, { headers: H });
  const ids = [...new Set(sw.flatMap((r) => [String(r.room_id), String(r.assigned_room_id)]))];
  const { data: rooms } = await supabaseAdmin.from("rooms").select("*").in("id", ids);
  const k = new Map(((rooms ?? []) as any[]).map((x) => [String(x.id), toCabinRoom(x).kanji || String(x.display_name || "")]));
  const out: Record<string, { actual: string; booked: string; shown: string }> = {};
  for (const r of sw) {
    const actual = k.get(String(r.assigned_room_id)) || "", booked = k.get(String(r.room_id)) || "";
    if (actual && booked) out[String(r.guest_token)] = { actual, booked, shown: showsBooked(r) ? booked : actual };
  }
  return NextResponse.json({ ok: true, rooms: out }, { headers: H });
}
