import { NextResponse } from "next/server";
import { isStaff } from "@/lib/staffAuth";
import { kixNear } from "@/lib/flightLive";

export const dynamic = "force-dynamic";

/** 関空のまわり (約 220 km) を今飛んでいる便の一覧 (ADS-B)。お父さんの送迎画面の「✈ 関空のまわり」 */
export async function GET() {
  if (!isStaff()) return NextResponse.json({ ok: false, error: "UNAUTHORIZED" }, { status: 401 });
  return NextResponse.json({ ok: true, list: await kixNear(), at: Date.now() }, { headers: { "cache-control": "no-store" } });
}
