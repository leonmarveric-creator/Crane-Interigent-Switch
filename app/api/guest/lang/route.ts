import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { verifySession, roomCookieName } from "@/lib/roomSession";
import { guideRidFromKey } from "@/lib/nfcGate";
import { isGuestLang, saveGuestLang } from "@/lib/guestLang";

/**
 * ゲストが言語を選んだ → 予約に保存 (ほかの画面・車内 iPad もこの言語に)。
 *   POST { lang, room }  … 部屋の画面から (部屋のセッション Cookie で本人確認)
 *   POST { lang, k }     … 旅立ちモード・コンシェルジュから (合言葉で本人確認)
 */
export const dynamic = "force-dynamic";
const J = (v: unknown, status = 200) => NextResponse.json(v, { status, headers: { "cache-control": "no-store" } });

export async function POST(req: NextRequest) {
  const b = await req.json().catch(() => ({}));
  if (!isGuestLang(b?.lang)) return J({ ok: false, error: "LANG" }, 400);
  let rid: string | null = null;
  if (typeof b.room === "string" && /^[\w-]{1,60}$/.test(b.room)) rid = verifySession(cookies().get(roomCookieName(b.room))?.value)?.reservationId ?? null;
  if (!rid && typeof b.k === "string") rid = guideRidFromKey(b.k);
  if (!rid) return J({ ok: false, error: "UNAUTHORIZED" }, 401);
  const ok = await saveGuestLang(rid, b.lang);
  return J({ ok });
}
