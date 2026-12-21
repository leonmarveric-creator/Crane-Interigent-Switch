/**
 * Crane Nest のシステムの「登録完了」画面 (ゲストのスマホ) から呼ばれる: ご家族の登録の進み具合。
 *   GET ?r=<予約の合言葉 (guest_token)> → { ok, expected, count, people, done, room, checkOut }
 *   合言葉が合わない・チェックアウトを過ぎた予約は 404 (家族 QR もそこで使えなくなる)。
 */
import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { toCabinRoom } from "@/lib/cabinData";
import { CRANENEST_APP_URL } from "@/lib/craneNest";
import { partyOf } from "@/lib/party";

export const dynamic = "force-dynamic";
const ORIGINS = [CRANENEST_APP_URL, ...(process.env.CRANENEST_ALLOW_ORIGINS || "").split(",").map((s) => s.trim()).filter(Boolean)];
function cors(req: NextRequest) {
  const o = req.headers.get("origin") || "";
  const ok = ORIGINS.includes(o) || /^https:\/\/crane-nest-cmn2(-[a-z0-9-]+)?\.vercel\.app$/.test(o) || /^http:\/\/localhost(:\d+)?$/.test(o);
  return { "access-control-allow-origin": ok ? o : CRANENEST_APP_URL, "access-control-allow-methods": "GET, OPTIONS", "access-control-allow-headers": "content-type", vary: "origin", "cache-control": "no-store" };
}
export function OPTIONS(req: NextRequest) { return new NextResponse(null, { status: 204, headers: cors(req) }); }

export async function GET(req: NextRequest) {
  const h = cors(req);
  const r = (req.nextUrl.searchParams.get("r") || "").trim();
  if (!/^[a-f0-9]{24,128}$/i.test(r)) return NextResponse.json({ ok: false, error: "BAD" }, { status: 400, headers: h });
  const { data: res } = await supabaseAdmin.from("reservations").select("*").eq("guest_token", r).neq("status", "cancelled").maybeSingle();
  const out = (res as any)?.late_checkout_at || (res as any)?.check_out;
  if (!res || !out || Date.parse(out) < Date.now()) return NextResponse.json({ ok: false, error: "NOT_FOUND" }, { status: 404, headers: h });
  const p = await partyOf(res);
  const roomId = (res as any).assigned_room_id || (res as any).room_id;
  const { data: room } = roomId ? await supabaseAdmin.from("rooms").select("*").eq("id", roomId).maybeSingle() : { data: null };
  const cr = room ? toCabinRoom(room) : null;
  return NextResponse.json({
    ok: true,
    expected: p.expected,
    count: p.count,
    done: p.done,
    // 名前は登録した本人たちが見るだけ。長い名前は切る
    people: p.people.map((x) => ({ n: x.name.slice(0, 32), k: x.kind === "infant" ? "i" : "p" })),
    room: cr ? { name: String((room as any).display_name || cr.kanji || ""), kanji: cr.kanji ?? null, en: cr.en, building: cr.building } : null,
    checkOut: new Date(Date.parse(out) + 9 * 3600e3).toISOString().slice(0, 10),
  }, { headers: h });
}
