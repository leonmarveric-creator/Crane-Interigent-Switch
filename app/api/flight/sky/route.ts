import { NextResponse } from "next/server";
import { isStaff } from "@/lib/staffAuth";
import { kixTraffic } from "@/lib/flightLive";

export const dynamic = "force-dynamic";

/** 関空のまわり (約 220 km) の飛行機の位置 (ADS-B・20 秒まとめ)。車内 iPad の「KIX AIRSPACE · LIVE」が、出ている間だけ 15 秒ごとに聞く */
export async function GET() {
  if (!isStaff()) return NextResponse.json({ ok: false, error: "UNAUTHORIZED" }, { status: 401 });
  return NextResponse.json({ ok: true, list: await kixTraffic(), at: Date.now() }, { headers: { "cache-control": "no-store" } });
}
