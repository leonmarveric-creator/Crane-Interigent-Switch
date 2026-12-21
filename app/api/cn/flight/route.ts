/**
 * Crane Nest のシステムの質問形式の登録から呼ばれる: 便名 → 関空のどちらのターミナル・出発時刻・行き先。
 *   GET ?r=<予約の合言葉>&no=CX506&d=YYYY-MM-DD (出発日 = チェックアウト日)
 *   ① Peach (MM) は第2ターミナル (APIを使わない)
 *   ② それ以外は AeroDataBox (HIROSHI DRIVE と同じ。月の回数に数える。上限に近ければ使わない)
 *   合言葉が合わない・期限切れは 404。1 つの合言葉で 6 回まで。
 */
import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { CRANENEST_APP_URL } from "@/lib/craneNest";
import { normFlightNo, flightConfigured } from "@/lib/flight";
import { FLIGHT_MONTHLY_FREE, monthKey } from "@/lib/driverLogic";

export const dynamic = "force-dynamic";
const ORIGINS = [CRANENEST_APP_URL, ...(process.env.CRANENEST_ALLOW_ORIGINS || "").split(",").map((s) => s.trim()).filter(Boolean)];
function cors(req: NextRequest) {
  const o = req.headers.get("origin") || "";
  const ok = ORIGINS.includes(o) || /^https:\/\/crane-nest-cmn2(-[a-z0-9-]+)?\.vercel\.app$/.test(o) || /^http:\/\/localhost(:\d+)?$/.test(o);
  return { "access-control-allow-origin": ok ? o : CRANENEST_APP_URL, "access-control-allow-methods": "GET, OPTIONS", "access-control-allow-headers": "content-type", vary: "origin", "cache-control": "no-store" };
}
export function OPTIONS(req: NextRequest) { return new NextResponse(null, { status: 204, headers: cors(req) }); }

const AIR: Record<string, string> = { MM: "Peach" };
const hits = new Map<string, number>();
const cache = new Map<string, any>();

export async function GET(req: NextRequest) {
  const h = cors(req), q = req.nextUrl.searchParams;
  const r = (q.get("r") || "").trim(), no = normFlightNo(q.get("no") || ""), d = (q.get("d") || "").trim();
  const J = (v: any, s = 200) => NextResponse.json(v, { status: s, headers: h });
  if (!/^[a-f0-9]{24,128}$/i.test(r)) return J({ ok: false, error: "BAD" }, 400);
  if (!/^[A-Z0-9]{2}\d{1,4}[A-Z]?$/.test(no)) return J({ ok: false, error: "BAD_FLIGHT" });
  const { data: res } = await supabaseAdmin.from("reservations").select("id, check_out, late_checkout_at").eq("guest_token", r).neq("status", "cancelled").maybeSingle();
  const out = (res as any)?.late_checkout_at || (res as any)?.check_out;
  if (!res || !out || Date.parse(out) < Date.now() - 86400e3) return J({ ok: false, error: "NOT_FOUND" }, 404);
  const n = (hits.get(r) || 0) + 1; hits.set(r, n); if (n > 6) return J({ ok: false, error: "LIMIT" });
  const day = /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : new Date(Date.parse(out) + 9 * 3600e3).toISOString().slice(0, 10);
  const code = no.slice(0, 2), base = { ok: true, no: `${code} ${no.slice(2)}`, code, airline: AIR[code] ?? null };
  if (code === "MM") return J({ ...base, term: "T2", time: null, to: null, src: "table" });
  const key = `${no}|${day}`; if (cache.has(key)) return J(cache.get(key));
  const k = process.env.AERODATABOX_KEY;
  if (!k || !flightConfigured()) return J({ ...base, term: null, time: null, to: null, src: "none" });
  try {
    const { data: u } = await supabaseAdmin.from("driver_flight_usage").select("used").eq("month", monthKey(Date.now())).maybeSingle();
    if (Number(u?.used ?? 0) >= FLIGHT_MONTHLY_FREE - 30) return J({ ...base, term: null, time: null, to: null, src: "quota" }); // 運転手用に 30 回は残す
    await supabaseAdmin.from("driver_flight_usage").upsert({ month: monthKey(Date.now()), used: Number(u?.used ?? 0) + 1 });
  } catch { /* 数えられなくても続ける */ }
  try {
    const rr = await fetch(`https://aerodatabox.p.rapidapi.com/flights/number/${no}/${day}?withAircraftImage=false&withLocation=false`, { headers: { "X-RapidAPI-Key": k, "X-RapidAPI-Host": "aerodatabox.p.rapidapi.com" }, cache: "no-store" });
    if (rr.status === 204 || rr.status === 404) { const v = { ...base, found: false, term: null, time: null, to: null, src: "api" }; cache.set(key, v); return J(v); }
    if (!rr.ok) return J({ ...base, term: null, time: null, to: null, src: "error" });
    const list = (await rr.json()) as any[];
    const leg = (Array.isArray(list) ? list : []).find((x) => x?.departure?.airport?.iata === "KIX");
    if (!leg) { const v = { ...base, found: false, term: null, time: null, to: null, src: "api" }; cache.set(key, v); return J(v); }
    const t = String(leg.departure?.terminal ?? "").replace(/\D/g, "");
    const loc = String(leg.departure?.scheduledTime?.local ?? leg.departure?.scheduledTimeLocal ?? "");
    const tm = /\d{2}:\d{2}/.exec(loc.slice(10))?.[0] ?? null;
    const a = leg.arrival?.airport ?? {};
    const v = { ...base, found: true, airline: leg.airline?.name ?? base.airline, term: t === "1" ? "T1" : t === "2" ? "T2" : null, time: tm, to: [a.municipalityName || a.name, a.iata].filter(Boolean).join(" "), src: "api" };
    cache.set(key, v); return J(v);
  } catch { return J({ ...base, term: null, time: null, to: null, src: "error" }); }
}
