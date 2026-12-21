import { NextRequest, NextResponse } from "next/server";
import { getEntranceBySlug } from "@/lib/smartkey";
import { keyGateHoloHtml as keyGateHtml } from "@/lib/keyGateHolo";
import { toSkLang } from "@/lib/smartkeyI18n";
import { keyLangFromHeader } from "@/lib/acceptLang";
import { LANG_COOKIE } from "@/lib/langCookie";

/** エントランスの本人確認 (軽い版)。middleware が /key/[entrance] から回す (lib/keyGateHolo.ts)。
 *  エントランスが見つからない・何か失敗したときは、今までの画面 (?full=1) へ */
export const dynamic = "force-dynamic"; // 毎回その場で作る (言語・エントランスが変わるため)

export async function GET(req: NextRequest, { params }: { params: { entrance: string } }) {
  const slug = decodeURIComponent(params.entrance || "");
  const full = new URL(`/key/${encodeURIComponent(slug)}`, req.url);
  req.nextUrl.searchParams.forEach((v, k) => full.searchParams.set(k, v));
  full.searchParams.set("full", "1");
  try {
    const e = await getEntranceBySlug(slug);
    if (!e) return NextResponse.redirect(full, { status: 302, headers: { "cache-control": "no-store" } });
    const lang = toSkLang(req.nextUrl.searchParams.get("lang") ?? req.cookies.get(LANG_COOKIE)?.value ?? keyLangFromHeader(req.headers.get("accept-language")), "en");
    const html = keyGateHtml({ slug: e.slug, building: e.building || "Crane Nest", entranceName: e.display_name || e.slug, lang });
    return new NextResponse(html, { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "x-robots-tag": "noindex", "referrer-policy": "no-referrer" } });
  } catch {
    return NextResponse.redirect(full, { status: 302, headers: { "cache-control": "no-store" } });
  }
}
