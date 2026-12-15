import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { isAdmin } from "@/lib/adminAuth";
import { SP_SETS } from "@/lib/cabinSpecialLines";

/**
 * 管理画面の「✿ スペシャル」ボタン (components/admin/SpecialTripButton.tsx)。
 *   GET  … いま動いているお迎えの送迎 (回送中も) と、選べる声の組
 *   POST { trip, sp } … その送迎をスペシャルモード (夜桜) に (sp = 声の組の id / null = OFF)。cabin_trips.done.sp に入れる (お父さんのスマホのボタンと同じ)
 */
export const dynamic = "force-dynamic";
const J = (b: unknown, status = 200) => NextResponse.json(b, { status, headers: { "cache-control": "no-store" } });
const isId = (s: unknown): s is string => typeof s === "string" && /^[0-9a-f-]{36}$/i.test(s);
const PLACE: Record<string, string> = { kix: "関空 第1", kix2: "関空 第2", rinku: "りんくう (ガラスのエレベーター)", r833: "りんくう 5番出口", hineno: "日根野駅", other: "その他" };

export async function GET() {
  if (!isAdmin()) return J({ ok: false, error: "UNAUTHORIZED" }, 401);
  const { data, error } = await supabaseAdmin.from("cabin_trips").select("*").eq("status", "active").eq("direction", "in").order("started_at", { ascending: false }).limit(5);
  if (error) return J({ ok: false, error: error.message });
  const trips = ((data ?? []) as any[]).map((t) => ({ id: t.id as string, place: PLACE[String(t.place_key)] ?? String(t.place_key), phase: t.phase === "dead" ? "dead" : "guest", sp: typeof t.done?.sp === "string" ? (t.done.sp as string) : null, startedAt: t.started_at as string }));
  return J({ ok: true, trips, sets: [...SP_SETS.filter((s) => s.match).map((s) => ({ id: s.id, label: s.label ?? s.id })), { id: "any", label: "お名前なし" }] });
}

export async function POST(req: NextRequest) {
  if (!isAdmin()) return J({ ok: false, error: "UNAUTHORIZED" }, 401);
  const b = await req.json().catch(() => ({}));
  const sp: string | null = b.sp === null ? null : typeof b.sp === "string" && /^[a-z0-9]{1,20}$/.test(b.sp) ? b.sp : "";
  if (!isId(b.trip) || sp === "") return J({ ok: false, error: "BAD" }, 400);
  const { data: t, error: e1 } = await supabaseAdmin.from("cabin_trips").select("done, status, direction").eq("id", b.trip).maybeSingle();
  if (e1) return J({ ok: false, error: /done/.test(e1.message) ? "SETUP_DONE" : e1.message });
  if (!t || (t as any).status !== "active" || (t as any).direction !== "in") return J({ ok: false, error: "NO_TRIP" });
  const cur: any = (t as any).done && typeof (t as any).done === "object" ? (t as any).done : {};
  const next: any = { ...cur }; if (sp) next.sp = sp; else delete next.sp;
  const { error } = await supabaseAdmin.from("cabin_trips").update({ done: next }).eq("id", b.trip);
  return J(error ? { ok: false, error: error.message } : { ok: true, sp });
}
