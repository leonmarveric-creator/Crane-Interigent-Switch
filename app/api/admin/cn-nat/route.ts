import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { createClient } from "@supabase/supabase-js";
import { ADMIN_COOKIE } from "@/lib/adminAuth";

/**
 * 管理者だけ・調べる用: Crane Nest のシステム (パスポート登録) で、国籍がどの列に入っているか。
 *   列の名前と、国らしい列の値だけを返す (名前・番号・写真などの中身は返さない)
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const PEEK = /nat|countr|citizen|nation|issu|region/i;

export async function GET() {
  const t = cookies().get(ADMIN_COOKIE)?.value;
  if (!t || t !== process.env.ADMIN_SESSION_TOKEN) return NextResponse.json({ ok: false }, { status: 403 });
  const url = process.env.CRANENEST_SUPABASE_URL || "", key = process.env.CRANENEST_SUPABASE_SERVICE_KEY || "";
  if (!url || !key) return NextResponse.json({ ok: false, error: "NO_CN" });
  const c = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  const shape = (row: any) => Object.fromEntries(Object.entries(row ?? {}).map(([k, v]) => [k,
    PEEK.test(k) ? (typeof v === "string" ? v.slice(0, 40) : v && typeof v === "object" ? Object.keys(v).join(",") : v) : v == null ? null : typeof v === "string" ? `str(${v.length})` : typeof v]));
  const out: Record<string, unknown> = {};
  for (const tb of ["guests", "passports", "guest_passports", "passport_scans", "checkins", "registrations"]) {
    const r = await c.from(tb).select("*").order("created_at", { ascending: false }).limit(3).then((x) => x, (e) => ({ data: null, error: e }));
    out[tb] = (r as any).error ? `ERR ${(r as any).error.message ?? ""}`.slice(0, 80) : ((r as any).data ?? []).map(shape);
  }
  return NextResponse.json({ ok: true, out }, { headers: { "cache-control": "no-store" } });
}
