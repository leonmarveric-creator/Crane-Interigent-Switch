import { NextRequest, NextResponse } from "next/server";
import { guideRidFromKey } from "@/lib/nfcGate";
import { departState } from "@/lib/departMode";

/**
 * 旅立ちモードの今 (ゲストの画面 public/depart/index.html が 8 秒ごと・降りたあとは 60 秒ごとに聞く)。
 *   GET ?k=コンシェルジュの合言葉 &np=画面が持っている曲の ID (同じ曲なら歌詞は送らない)
 *   出さない (送迎が無い・期限が過ぎた) ときは { ok: true, on: false }
 */
export const dynamic = "force-dynamic";
const J = (v: unknown, status = 200) => NextResponse.json(v, { status, headers: { "cache-control": "no-store", "x-robots-tag": "noindex" } });

export async function GET(req: NextRequest) {
  const rid = guideRidFromKey(req.nextUrl.searchParams.get("k"));
  if (!rid) return J({ ok: false, error: "UNAUTHORIZED" }, 401);
  const np = req.nextUrl.searchParams.get("np");
  const s = await departState(rid, Date.now(), np && /^[0-9a-f-]{36}$/i.test(np) ? np : null).catch(() => null);
  if (!s) return J({ ok: true, on: false, now: Date.now() });
  return J({ ok: true, on: true, ...s });
}
