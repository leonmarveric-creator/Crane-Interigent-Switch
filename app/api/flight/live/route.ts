import { NextRequest, NextResponse } from "next/server";
import { isStaff } from "@/lib/staffAuth";
import { fetchLive } from "@/lib/flightLive";

export const dynamic = "force-dynamic";

/** 便の「今どこ」(ADS-B)。GET ?no=CI152 → LiveFlight。お父さんのスマホ・車内 iPad が 20〜60 秒ごとに聞く (15 秒はまとめて同じ答え) */
export async function GET(req: NextRequest) {
  if (!isStaff()) return NextResponse.json({ ok: false, error: "UNAUTHORIZED" }, { status: 401 });
  const no = (req.nextUrl.searchParams.get("no") || "").slice(0, 12);
  if (!no) return NextResponse.json({ ok: false, error: "NO_FLIGHT" }, { status: 400 });
  const v = await fetchLive(no, req.nextUrl.searchParams.get("traffic") === "1");
  return NextResponse.json({ ok: true, ...v, at: Date.now() }, { headers: { "cache-control": "no-store" } });
}
