import { NextRequest, NextResponse } from "next/server";
import { guideRidFromKey } from "@/lib/nfcGate";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { cabinTrackById, toCabinTrip } from "@/lib/cabinData";

/**
 * 新しいコンシェルジュ (v2) の歌詞カード: お迎えの送迎中に、車で流れている曲と歌詞。
 *   GET ?k=コンシェルジュの合言葉 &np=画面が持っている曲の ID (同じ曲なら歌詞は送らない)
 *   乗っていない・曲が無いときは { ok: true, on: false }
 *   (お見送りの送迎は旅立ちモード /api/depart)
 */
export const dynamic = "force-dynamic";
const J = (v: unknown, status = 200) => NextResponse.json(v, { status, headers: { "cache-control": "no-store", "x-robots-tag": "noindex" } });

export async function GET(req: NextRequest) {
  const rid = guideRidFromKey(req.nextUrl.searchParams.get("k"));
  if (!rid) return J({ ok: false, error: "UNAUTHORIZED" }, 401);
  const have = req.nextUrl.searchParams.get("np");
  const now = Date.now();
  try {
    const { data: rows } = await supabaseAdmin.from("cabin_trips").select("*")
      .eq("reservation_id", rid).eq("status", "active").neq("direction", "out")
      .gt("started_at", new Date(now - 6 * 3600e3).toISOString()).order("started_at", { ascending: false }).limit(1);
    const row: any = (rows ?? [])[0];
    // 回送中 (まだゲストが乗っていない) は出さない
    if (!row || row.phase === "dead") return J({ ok: true, on: false, now });
    const trip = toCabinTrip(row);
    if (!trip.np) return J({ ok: true, on: false, now });
    const np = { id: trip.np.id, pos: trip.np.pos, dur: trip.np.dur, on: trip.np.on, at: trip.np.at };
    const track = trip.np.id !== have ? await cabinTrackById(trip.np.id).catch(() => null) : null;
    return J({ ok: true, on: true, np, track, now });
  } catch {
    return J({ ok: true, on: false, now });
  }
}
