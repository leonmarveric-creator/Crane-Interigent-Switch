import type { Metadata, Viewport } from "next";
import { notFound } from "next/navigation";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { toCabinRoom } from "@/lib/cabinData";
import { spSetFor, spSetById, spCardLabels } from "@/lib/cabinSpecialLines";

/**
 * ✿ スペシャルゲスト「夜桜」: 旅の記念カード (ゲストのスマホ用)。車内 iPad の記念カードの QR から開く。
 *   /night/<送迎の ID>。✿ スペシャルの予約のお迎えだけ見られる (ほかは「見つかりません」)。/night/demo は見本。
 *   中身: 名前・到着した日時・便・旅・お部屋 (ログイン不要。送迎の ID は推測できない長い番号)
 */
export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "The night you arrived · Crane Nest", robots: { index: false, follow: false } };
export const viewport: Viewport = { themeColor: "#0a0e2a", width: "device-width", initialScale: 1, viewportFit: "cover" };

interface Card { nm: string; lang: string; when: string; flight: string | null; route: string | null; room: string; bld: string; from: string }
const PLACE: Record<string, string> = { kix: "KIX", kix2: "KIX T2", rinku: "RINKU", r833: "RINKU", hineno: "HINENO" };
const jst = (ms: number, arrive: string) => { const d = new Date(ms + 9 * 3600e3), p = (n: number) => String(n).padStart(2, "0"); return `${d.getUTCFullYear()}.${p(d.getUTCMonth() + 1)}.${p(d.getUTCDate())}　${p(d.getUTCHours())}:${p(d.getUTCMinutes())} ${arrive}`; };

async function load(id: string): Promise<Card | null> {
  if (id === "demo") return { nm: "SPECIAL GUEST", lang: "zh", when: jst(Date.now(), "抵达"), flight: "MU 000", route: "SHANGHAI → OSAKA", room: "Crane Nest 2 · 松", bld: "Crane Nest 2", from: "KIX" };
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const { data: t } = await supabaseAdmin.from("cabin_trips").select("reservation_id, room_id, direction, place_key, guest_lang, started_at, ended_at").eq("id", id).maybeSingle();
  if (!t || (t as any).direction !== "in") return null;
  // スマホの「✿ スペシャル」ボタンで ON にした送迎 (cabin_trips.done.sp)。予約に ✿ が無くても・予約とつながっていなくても出す
  const { data: td } = await supabaseAdmin.from("cabin_trips").select("done").eq("id", id).maybeSingle().then((x) => x, () => ({ data: null } as any));
  const forced = spSetById(typeof (td as any)?.done?.sp === "string" ? (td as any).done.sp : null);
  const { data: r0 } = (t as any).reservation_id ? await supabaseAdmin.from("reservations").select("*").eq("id", (t as any).reservation_id).maybeSingle() : { data: null };
  const r: any = r0 ?? {};
  if (!forced && r.special_theme !== "bloom") return null;
  const name = (r.entrance_name || r.guest_name || "") as string;
  const set = forced ?? spSetFor(name), lang = set.cap ?? String((t as any).guest_lang || "zh"), L = spCardLabels(lang);
  let room = "Crane Nest", bld = "Crane Nest";
  const roomId = (typeof (td as any)?.done?.sproom === "string" && (td as any).done.sproom) || (t as any).room_id; // 着いたときに iPad で選んだお部屋があれば、そちら
  if (roomId) {
    const { data: rm } = await supabaseAdmin.from("rooms").select("*").eq("id", roomId).maybeSingle();
    if (rm) { const c = toCabinRoom(rm); bld = c.building || bld; room = `${bld} · ${c.kanji || c.en}`; }
  }
  const end = (t as any).ended_at ? Date.parse((t as any).ended_at) - 120000 : Date.now();
  const from = (r as any).flight_info?.from;
  return { nm: set.card ?? (name || "SPECIAL GUEST"), lang, when: jst(end, L.arrive), flight: (r as any).flight_no || set.flight || null, route: set.route ?? (typeof from === "string" ? `${from} → OSAKA` : null), room, bld, from: PLACE[String((t as any).place_key)] ?? "KIX" };
}

const ROUTE = "M40 250 C 90 238, 120 226, 160 214 S 230 196, 254 172 S 300 118, 330 100 S 400 76, 440 58";
function flower(x: number, y: number, r: number, k: number) {
  let s = ""; for (let i = 0; i < 5; i++) s += `<path transform="rotate(${i * 72})" d="M0 ${-r * .12} C ${r * .58} ${-r * .32} ${r * .5} ${-r * .98} ${r * .13} ${-r} L 0 ${-r * .84} L ${-r * .13} ${-r} C ${-r * .5} ${-r * .98} ${-r * .58} ${-r * .32} 0 ${-r * .12}Z" fill="rgba(255,214,226,.95)" stroke="rgba(232,207,152,.9)" stroke-width="1"/>`;
  return `<g transform="translate(${x} ${y}) rotate(${k * 23})">${s}<circle r="${r * .17}" fill="#f6d27c"/></g>`;
}
function mapSvg(c: Card) {
  const fl = [[96, 238], [150, 228], [206, 205], [250, 182], [282, 140], [322, 112], [372, 88]].map(([x, y], i) => flower(x, y + (i % 2 ? 9 : -9), 6, i)).join("");
  return `<svg viewBox="0 0 480 300" xmlns="http://www.w3.org/2000/svg" style="width:100%;height:auto;display:block">
<defs><linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#0c1238"/><stop offset="1" stop-color="#070a24"/></linearGradient><filter id="gl"><feGaussianBlur stdDeviation="3"/></filter></defs>
<rect width="480" height="300" fill="url(#bg)"/><path d="M170 0 C 186 80, 150 150, 194 215 S 186 300, 214 300 L480 300 L480 0Z" fill="#151b4a" stroke="rgba(232,207,152,.3)"/>
<rect x="20" y="222" width="90" height="58" fill="#1a2156"/>
<path d="${ROUTE}" fill="none" stroke="#ff9fbd" stroke-width="7" opacity=".5" filter="url(#gl)"/><path d="${ROUTE}" fill="none" stroke="#ffc6d6" stroke-width="3"/>
${fl}${flower(440, 58, 13, 0)}
<text x="440" y="30" text-anchor="middle" font-size="15" fill="#fff" font-family="serif">${c.bld.replace(/[<&>]/g, "")}</text>
<text x="66" y="296" text-anchor="middle" font-size="12" fill="rgba(232,207,152,.85)" letter-spacing="4" font-family="serif">${c.from}</text></svg>`;
}

export default async function NightCard({ params }: { params: { id: string } }) {
  const c = await load(params.id).catch(() => null);
  if (!c) notFound();
  const L = spCardLabels(c.lang), zh = c.lang === "zh";
  const rows: [string, string | null][] = [[L.date, c.when], [L.flight, c.flight], [L.route, c.route], [L.room, c.room]];
  return (
    <main style={{ minHeight: "100dvh", background: "radial-gradient(90% 60% at 70% 0%,#2a2f6b 0%,#141a48 40%,#0a0e2a 80%)", color: "#f6eef2", padding: "28px 16px 40px", display: "flex", flexDirection: "column", alignItems: "center", gap: 18, fontFamily: "'Noto Serif JP','Noto Serif CJK JP','Hiragino Mincho ProN','Songti SC',serif" }}>
      <div style={{ width: "100%", maxWidth: 440, borderRadius: 24, overflow: "hidden", background: "linear-gradient(160deg,#1b2160,#0c1036 70%)", boxShadow: "0 0 0 1px rgba(232,207,152,.55),0 0 0 7px rgba(10,14,42,.9),0 0 0 8px rgba(232,207,152,.25),0 30px 70px rgba(0,0,0,.55)" }}>
        <div style={{ padding: "22px 22px 14px", display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 10 }}>
          <b style={{ fontWeight: 500, fontSize: 17, letterSpacing: ".16em", color: "#fff" }}>THE NIGHT YOU ARRIVED</b>
          <small style={{ fontSize: 10, letterSpacing: ".3em", color: "#e8cf98", whiteSpace: "nowrap" }}>IZUMISANO</small>
        </div>
        <div style={{ margin: "0 18px", borderRadius: 14, overflow: "hidden", boxShadow: "0 0 0 1px rgba(232,207,152,.3)" }} dangerouslySetInnerHTML={{ __html: mapSvg(c) }} />
        <div style={{ padding: "18px 22px 8px" }}>
          <div style={{ fontSize: 30, fontWeight: 500, letterSpacing: ".1em", color: "#fff", textShadow: "0 0 18px rgba(255,180,205,.45)" }}>{c.nm} 様</div>
          <div style={{ marginTop: 14, display: "flex", flexDirection: "column", gap: 10 }}>
            {rows.filter((r) => r[1]).map(([k, v]) => <div key={k} style={{ fontSize: 12.5, color: "#a9a6c8" }}>{k}<b style={{ display: "block", fontWeight: 500, fontSize: 15, color: "#f6eef2", marginTop: 2 }}>{v}</b></div>)}
          </div>
        </div>
        <div style={{ padding: "14px 22px 22px", fontStyle: "italic", fontSize: 18, color: "#e8cf98", letterSpacing: ".08em", fontFamily: "'Cormorant Garamond',serif" }}>Welcome to Japan.</div>
      </div>
      <p style={{ margin: 0, fontSize: 13, color: "#ffc6d6", letterSpacing: ".08em", textAlign: "center", lineHeight: 1.8 }}>{zh ? "截屏即可保存这张卡片" : "Take a screenshot to keep this card"}<br /><span style={{ color: "#a9a6c8" }}>スクリーンショットで保存できます</span></p>
      <p style={{ margin: 0, fontSize: 11, color: "#6d6b92", letterSpacing: ".3em" }}>CRANE NEST · ASTRAEA</p>
    </main>
  );
}
