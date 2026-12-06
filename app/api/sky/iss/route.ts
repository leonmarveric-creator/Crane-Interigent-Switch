/**
 * ASTRAEA SKY: ISS (国際宇宙ステーション) の軌道要素 (TLE)。
 *   CelesTrak から取って、Vercel の CDN に 6 時間キャッシュする (ゲストが何人開いても、取りに行くのは 6 時間に 1 回ほど)。
 *   取れなければ 502 → ページは中に持っている予備の値で計算する。
 */
import { NextResponse } from "next/server";

export const revalidate = 21600;

const SRC = "https://celestrak.org/NORAD/elements/gp.php?CATNR=25544&FORMAT=TLE";

export async function GET() {
  try {
    const r = await fetch(SRC, { next: { revalidate: 21600 }, headers: { "user-agent": "CraneNest-AstraeaSky/1.0" } });
    if (!r.ok) throw new Error(String(r.status));
    const lines = (await r.text()).split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
    const l1 = lines.find((s) => s.startsWith("1 25544")), l2 = lines.find((s) => s.startsWith("2 25544"));
    if (!l1 || !l2) throw new Error("format");
    return NextResponse.json({ l1, l2 }, { headers: { "cache-control": "public, s-maxage=21600, stale-while-revalidate=86400" } });
  } catch {
    return NextResponse.json({ ok: false }, { status: 502, headers: { "cache-control": "public, s-maxage=600" } });
  }
}
