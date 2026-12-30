import { NextRequest, NextResponse } from "next/server";
import { nfcData, nfcHtml } from "@/lib/nfcGuide";
import { nfcHtml2 } from "@/lib/nfcGuide2";
import { guideAccess, guideAccessByKey, guideKeyFor, guideRidFromKey, gateHtml } from "@/lib/nfcGate";
import { departState } from "@/lib/departMode";
import { tapKeyInfo, verifyTap } from "@/lib/tapKey";

/** NFC シール / QR から開くゲスト用ガイド (コンシェルジュ)。例: /g/haru · /g/haru?s=wc (トイレの画面から) · /g/lounge?s=gacha
 *  ゲストの 4 桁 (エントランスの鍵と同じ) で確認してから見られる。確認できたら /g/[自分の部屋]?k=… に移す。
 *  この URL をホーム画面に追加すれば、次からは 4 桁なしで開ける (チェックアウトまで) */
export const dynamic = "force-dynamic";
const H = { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "x-robots-tag": "noindex", "referrer-policy": "no-referrer" };
const noStore = { "cache-control": "no-store" };

/** 今の URL の ?s= / ?lang= などは残して、行き先と k を差し替える */
function withParams(req: NextRequest, path: string, k?: string | null) {
  const u = new URL(path, req.url);
  req.nextUrl.searchParams.forEach((v, key) => { if (key !== "k") u.searchParams.set(key, v); });
  if (k) u.searchParams.set("k", k);
  return u;
}

/** 新しいコンシェルジュ (v2) が標準。?v=1 で今までのコンシェルジュ (旧版)。
 *  部屋が決まっていないページ (ラウンジなど) は、まだ旧版のまま (?v=2 で新しい方) */
type Data = Awaited<ReturnType<typeof nfcData>>;
const render = (req: NextRequest, d: Data) => {
  const v = req.nextUrl.searchParams.get("v");
  return v === "1" ? nfcHtml(d) : v === "2" || d.room ? nfcHtml2(d) : nfcHtml(d);
};

export async function GET(req: NextRequest, { params }: { params: { room: string } }) {
  // 1) ホーム画面の URL (?k=…) で開いた
  const k = req.nextUrl.searchParams.get("k");
  if (k) {
    // お見送りの送迎中・降りたあと → 旅立ちモード (歌詞・次の電車・道順・フライト)。?classic=1 でいつものコンシェルジュ
    const rid0 = guideRidFromKey(k);
    if (rid0 && req.nextUrl.searchParams.get("classic") !== "1") {
      const dep = await departState(rid0).catch(() => null);
      if (dep) {
        const u = new URL("/depart/index.html", req.url);
        u.searchParams.set("k", k); u.searchParams.set("r", dep.roomSlug || params.room);
        u.searchParams.set("lang", req.nextUrl.searchParams.get("lang") || dep.lang);
        return NextResponse.redirect(u, { status: 302, headers: noStore });
      }
    }
    const a = await guideAccessByKey(params.room, k);
    if (a && !a.ok) return NextResponse.redirect(withParams(req, a.redirect, k), { status: 302, headers: noStore });
    if (a && a.ok) {
      const d = await nfcData(a.roomSlug, a.codes, a.co, a.co?.done ? null : a.rid, a.rid);
      // 鍵のシート (タッチで開く・コンシェルジュの「エントランス」)。宿泊中だけ。失敗してもいつものコンシェルジュ
      if (d.room && !a.co?.done) {
        const key = await tapKeyInfo(a.rid);
        if (key) {
          const t = verifyTap(req.nextUrl.searchParams.get("tap"));
          const w = (req.nextUrl.searchParams.get("tapw") || "").replace(/[<>&"'\/]/g, "").slice(0, 8);
          key.tap = t && t.rid === a.rid ? { door: t.door } : w ? { door: "wrong", w } : null;
          d.key = key;
        }
        if (req.nextUrl.searchParams.get("nite") === "1") d.nite = true;
      }
      const res = new NextResponse(render(req, d), { headers: H });
      for (const c of a.cookies) res.cookies.set(c.name, c.value, { httpOnly: true, secure: true, sameSite: "lax", path: "/", expires: c.expires });
      return res;
    }
    // 期限切れなど → いつもの確認へ (下)
  }

  // 2) Cookie (エントランス・お部屋で確認済み) / 4 桁の画面
  const acc = await guideAccess(params.room);
  if (!acc.ok) {
    if (!("entranceSlug" in acc)) return NextResponse.redirect(withParams(req, acc.redirect, null), { status: 302, headers: noStore });
    return new NextResponse(gateHtml({ entranceSlug: acc.entranceSlug, roomSlug: acc.roomSlug, roomKanji: acc.roomKanji, alt: acc.alt }), { headers: H });
  }
  // 確認済みのゲスト → ホーム画面に追加できる URL (?k=…) へ
  if (acc.guest) return NextResponse.redirect(withParams(req, `/g/${encodeURIComponent(acc.guest.roomSlug)}`, guideKeyFor(acc.guest)), { status: 302, headers: noStore });
  const html = render(req, await nfcData(params.room, acc.codes, acc.co ?? null));
  return new NextResponse(html, { headers: H });
}
