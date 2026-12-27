import { NextRequest } from "next/server";
import { nfcData, nfcHtml } from "@/lib/nfcGuide";
import { nfcHtml2 } from "@/lib/nfcGuide2";
import { CO_T } from "@/lib/checkoutText";

/**
 * 管理画面のテスト用コンシェルジュ (middleware で /admin 配下は保護済み)。
 *   /admin/test/concierge/frame/haru?stage=stay|co|done&dest=rinku|glass|kix|kix2|hineno&lang=ja
 *   ゲストに出ているのと同じ「新しいコンシェルジュ (v2)」で見せる (部屋が決まっていないページは旧版。?v=1 で旧版)。
 *   v2 のボタン (照明・空調・銀河など) は押すと見た目だけ動き、サーバーへは送らない (fetch の POST を見本の返事にする)。
 * 本物の予約・鍵・チェックアウトには触れない: 暗証番号は見本、鍵とチェックアウトのボタンは押しても何も起きない。
 */
export const dynamic = "force-dynamic";
const H = { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "x-robots-tag": "noindex" };

export async function GET(req: NextRequest, { params }: { params: { room: string } }) {
  const q = req.nextUrl.searchParams;
  const stage = q.get("stage") || "stay";
  const dest = q.get("dest") || "rinku";
  const d = await nfcData(params.room, { ent: "1234", room: "5678" }, null, null, null);

  // 本物のページへ飛ばない (鍵を開ける・チェックアウトする などは起きない)
  if (d.roomKey) d.roomKey = "#test";
  if (d.entKey) d.entKey = "#test";
  d.wake = null; d.light = null; d.airportGuide = null;
  d.wc = { nm: "SAMPLE GUEST", cc: "TW", np: 2, car: true };
  d.arrive = stage === "stay" ? { arrived: true } : null;
  d.trip = "none"; d.train = null; d.co = null;
  // v2 用の見本: 滞在の日付 (日本時間)・人数、お部屋の操作 (見た目だけ)。鍵のシートは出さない (本物の鍵の ID を使わない)
  const md = (ms: number) => { const x = new Date(ms + 9 * 3600e3); return `${x.getUTCMonth() + 1}/${x.getUTCDate()}`; };
  d.stay = { in: md(Date.now() - 864e5), out: md(Date.now() + 2 * 864e5), nights: 3, pax: 2 };
  d.key = null; d.riding = false;
  d.ctl = stage === "stay" ? { slug: params.room, wafu: true, galaxy: true, gxOff: null, df: null, alarm: null, last: { light: 1, wafu: 0, ac: 1 } } : null;

  if (stage === "co" || stage === "done") {
    const now = Date.now();
    const done = stage === "done" ? new Date(now - 40 * 60e3).toISOString() : null;
    d.co = { open: stage === "co", done, time: "10:00", href: "#test", T: CO_T };
    if (stage === "done") { d.roomKey = null; d.entKey = null; d.codes = null; d.wc = null; }
    // 送迎の行き先 → 空港までの行き方・次の電車 (本物と同じカード)
    const tq = (st: string, x: Record<string, string>) => `/cabin/transit/index.html?${new URLSearchParams({ st, ...x, pax: "2" })}`;
    if (dest === "rinku" || dest === "glass") { d.trip = "rinku-t1"; d.train = { st: "rinku", href: tq("rinku", { dir: "ap" }) }; }
    else if (dest === "hineno") d.train = { st: "hineno", href: tq("hineno", { dir: "ct" }) };
    else d.trip = dest === "kix2" ? "air-t2" : "air-t1";
  }

  // 「#test」のリンクは押しても動かない + 見本であることを小さく出す
  const tag = `<style>#cnTest{position:fixed;left:50%;transform:translateX(-50%);bottom:calc(env(safe-area-inset-bottom,0px) + 6px);z-index:9999;font:700 10px -apple-system,sans-serif;letter-spacing:.08em;color:#ffd27a;background:rgba(20,12,0,.82);border:1px solid rgba(255,195,90,.5);border-radius:99px;padding:3px 10px;pointer-events:none}</style>`
    + `<div id="cnTest">TEST · 見本のデータ</div>`
    + `<script>document.addEventListener("click",function(e){var a=e.target&&e.target.closest&&e.target.closest('a[href^="#test"]');if(a){e.preventDefault();e.stopPropagation();try{parent.postMessage({cnTest:"blocked"},"*")}catch(_){}}},true)</script>`;
  // サーバーへの送信 (POST など) は見本の返事にする: 本物の照明・空調・鍵・目覚ましは動かない
  const stub = `<script>(function(){var f=window.fetch;window.fetch=function(u,o){var m=((o&&o.method)||"GET").toUpperCase();if(m!=="GET"){try{parent.postMessage({cnTest:"blocked"},"*")}catch(_){}return Promise.resolve(new Response(JSON.stringify({ok:true,test:true}),{status:200,headers:{"content-type":"application/json"}}))}return f.apply(this,arguments)}})()</script>`;
  const v2 = q.get("v") !== "1" && !!d.room;
  const html = (v2 ? nfcHtml2(d).replace("<head>", "<head>" + stub) : nfcHtml(d)).replace("</body>", tag + "</body>");
  return new Response(html, { headers: H });
}
