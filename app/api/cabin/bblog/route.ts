import { NextRequest, NextResponse } from "next/server";
import { isStaff } from "@/lib/staffAuth";
import { supabaseAdmin } from "@/lib/supabaseAdmin";

export const dynamic = "force-dynamic";
/* eslint-disable @typescript-eslint/no-explicit-any */
const J = (v: any, status = 200) => NextResponse.json(v, { status, headers: { "cache-control": "no-store" } });

/**
 * ブラックボックス (lib/blackbox.ts) の「落ちる直前 5 分」の記録。落ちたあと次に開いたときにスマホ・iPad が送ってくる
 *   → Storage の cabin/bblog/YYYY-MM.json (月ごと・新しい 60 件) にためる
 *   POST { reps: BbReport[] }   GET ?n=10 (新しいものから)
 *   ゲストの名前などは入っていない (ページの名前・数・時刻・端末の種類だけ)
 */
const B = "driver-music", MAX = 60;
const month = (t: number) => { const d = new Date(t + 9 * 3600e3); return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`; };
async function load(m: string): Promise<any[]> {
  const { data } = await supabaseAdmin.storage.from(B).download(`cabin/bblog/${m}.json`).catch(() => ({ data: null } as any));
  if (!data) return [];
  try { const a = JSON.parse(await (data as Blob).text()); return Array.isArray(a) ? a : []; } catch { return []; }
}
const s = (v: unknown, n: number) => (typeof v === "string" ? v.slice(0, n) : "");
function clean(r: any) {
  if (!r || typeof r.id !== "string" || typeof r.at !== "number" || !Array.isArray(r.smp)) return null;
  const txt = JSON.stringify(r); if (txt.length > 400_000) return null;
  return { id: s(r.id, 12), who: s(r.who, 8), dev: s(r.dev, 40), v: s(r.v, 12), at: r.at, how: r.how === "bg" ? "bg" : "fg", up: Number(r.up) || 0, nav: s(r.nav, 30), seenAt: Number(r.seenAt) || 0, peak: r.peak ?? null, smp: r.smp.slice(-200), ev: Array.isArray(r.ev) ? r.ev.slice(-200) : [] };
}

export async function POST(req: NextRequest) {
  if (!isStaff()) return J({ ok: false, error: "UNAUTHORIZED" }, 401);
  const b = await req.json().catch(() => null);
  const reps = (Array.isArray(b?.reps) ? b.reps : []).slice(0, 3).map(clean).filter(Boolean) as any[];
  if (!reps.length) return J({ ok: true, n: 0 });
  const m = month(Date.now()), cur = await load(m), seen = new Set(cur.map((r) => `${r.id}|${r.at}`));
  const all = cur.concat(reps.filter((r) => !seen.has(`${r.id}|${r.at}`))).sort((a, b) => a.at - b.at).slice(-MAX);
  const { error } = await supabaseAdmin.storage.from(B).upload(`cabin/bblog/${m}.json`, new Blob([JSON.stringify(all)], { type: "application/json" }), { upsert: true, contentType: "application/json", cacheControl: "0" });
  if (error) return J({ ok: false, error: error.message }, 500);
  return J({ ok: true, n: reps.length });
}

export async function GET(req: NextRequest) {
  if (!isStaff()) return J({ ok: false, error: "UNAUTHORIZED" }, 401);
  const n = Math.max(1, Math.min(60, Number(req.nextUrl.searchParams.get("n")) || 10));
  const now = Date.now(), m0 = month(now), m1 = month(now - 32 * 864e5);
  const a = (await Promise.all([m1 === m0 ? [] : load(m1), load(m0)])).flat();
  return J({ ok: true, reps: a.slice(-n).reverse() });
}
