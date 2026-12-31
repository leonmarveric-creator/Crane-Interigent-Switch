import { NextRequest, NextResponse } from "next/server";
import { isStaff } from "@/lib/staffAuth";
import { supabaseAdmin } from "@/lib/supabaseAdmin";

export const dynamic = "force-dynamic";
const J = (v: any, status = 200) => NextResponse.json(v, { status, headers: { "cache-control": "no-store" } });

/**
 * 演出ごとの記録 (lib/cabinFxLog.ts)。スマホ・iPad が送迎のあとに送ってくる → Storage の cabin/fxlog/YYYY-MM.json (月ごと) にためる
 *   POST { recs: FxRec[] }   GET ?n=200 (新しいものから)
 *   ゲストの名前などは入っていない (演出の名前・時刻・fps・画質・端末の種類だけ)
 */
const B = "driver-music", MAX = 3000;
const month = (t: number) => { const d = new Date(t + 9 * 3600e3); return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`; };
async function load(m: string): Promise<any[]> {
  const { data } = await supabaseAdmin.storage.from(B).download(`cabin/fxlog/${m}.json`).catch(() => ({ data: null } as any));
  if (!data) return [];
  try { const a = JSON.parse(await (data as Blob).text()); return Array.isArray(a) ? a : []; } catch { return []; }
}
const num = (v: unknown, lo: number, hi: number) => (typeof v === "number" && isFinite(v) ? Math.max(lo, Math.min(hi, v)) : 0);
const str = (v: unknown, n: number) => (typeof v === "string" ? v.slice(0, n) : undefined);
function clean(x: any) {
  if (!x || typeof x.k !== "string" || typeof x.t !== "number") return null;
  return {
    k: x.k.slice(0, 40), t: num(x.t, 0, 9e15), s: num(x.s, 0, 86400), fps: num(x.fps, 0, 240), min: num(x.min, 0, 240), slow: num(x.slow, 0, 86400), cap: num(x.cap, 0, 240),
    q: str(x.q, 8), safe: x.safe === true || undefined, end: ["ok", "stall", "lost", "crash"].includes(x.end) ? x.end : undefined, dev: str(x.dev, 40), trip: str(x.trip, 40), v: str(x.v, 12), x: str(x.x, 300),
  };
}

export async function POST(req: NextRequest) {
  if (!isStaff()) return J({ ok: false, error: "UNAUTHORIZED" }, 401);
  const b = await req.json().catch(() => null);
  const recs = (Array.isArray(b?.recs) ? b.recs : []).slice(0, 500).map(clean).filter(Boolean) as any[];
  if (!recs.length) return J({ ok: true, n: 0 });
  const byM = new Map<string, any[]>();
  for (const r of recs) { const m = month(r.t); byM.set(m, [...(byM.get(m) ?? []), r]); }
  for (const [m, add] of byM) {
    const cur = await load(m);
    const key = (r: any) => `${r.k}|${r.t}|${r.dev}`, seen = new Set(cur.map(key));
    const all = cur.concat(add.filter((r) => !seen.has(key(r)))).sort((a, b) => a.t - b.t).slice(-MAX);
    const { error } = await supabaseAdmin.storage.from(B).upload(`cabin/fxlog/${m}.json`, new Blob([JSON.stringify(all)], { type: "application/json" }), { upsert: true, contentType: "application/json", cacheControl: "0" });
    if (error) return J({ ok: false, error: error.message }, 500);
  }
  return J({ ok: true, n: recs.length });
}

export async function GET(req: NextRequest) {
  if (!isStaff()) return J({ ok: false, error: "UNAUTHORIZED" }, 401);
  const n = Math.max(1, Math.min(1000, Number(req.nextUrl.searchParams.get("n")) || 200));
  // 先月 = 今月 1 日の前の日の月 (32 日前だと、1 日には先々月を読んでしまい、先月の記録が抜けていた)
  const now = Date.now(), m0 = month(now), m1 = month(Date.parse(`${m0}-01T00:00:00+09:00`) - 864e5);
  const a = (await Promise.all([m1 === m0 ? [] : load(m1), load(m0)])).flat();
  return J({ ok: true, recs: a.slice(-n).reverse() });
}
