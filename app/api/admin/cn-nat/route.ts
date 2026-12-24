import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { createClient } from "@supabase/supabase-js";
import { ADMIN_COOKIE } from "@/lib/adminAuth";
import { countryFromAddress, guessCountry } from "@/lib/countryCode";
import { supabaseAdmin } from "@/lib/supabaseAdmin";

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
  // データベースまでの往復時間 (サーバーから測る): Switch と Crane Nest、それぞれ 3 回
  const ping = async (f: () => PromiseLike<unknown>) => { const r: number[] = []; for (let i = 0; i < 3; i++) { const t0 = Date.now(); await f(); r.push(Date.now() - t0); } return r; };
  out.ms = {
    region: process.env.VERCEL_REGION ?? null,
    switchDb: await ping(() => supabaseAdmin.from("rooms").select("id").limit(1).then((x) => x, () => null)),
    craneNestDb: await ping(() => c.from("rooms").select("id").limit(1).then((x) => x, () => null)),
  };
  // 住所・電話の形だけ (中身は返さない): 住所で国が読めたか・文字の種類・電話の頭 3 文字
  const g = await c.from("guests").select("address, phone_number, created_at").order("created_at", { ascending: false }).limit(25).then((x) => x, () => ({ data: null } as any));
  out.hints = (((g as any).data ?? []) as any[]).map((r) => { const a = String(r.address ?? ""), ph = String(r.phone_number ?? "");
    return { addrCC: a ? countryFromAddress(a) : null, guess: guessCountry(a, ph), len: a.length, han: /[\u4e00-\u9fff]/.test(a), hangul: /[\uac00-\ud7af]/.test(a), kana: /[\u3040-\u30ff]/.test(a), latin: /[A-Za-z]/.test(a), comma: /[,，]/.test(a), ph3: ph.slice(0, 3), phLen: ph.length }; });
  for (const tb of ["guests"]) {
    const r = await c.from(tb).select("*").order("created_at", { ascending: false }).limit(3).then((x) => x, (e) => ({ data: null, error: e }));
    out[tb] = (r as any).error ? `ERR ${(r as any).error.message ?? ""}`.slice(0, 80) : ((r as any).data ?? []).map(shape);
  }
  // データベースの全部の表と列 (列の名前だけ)。国籍らしい列がどこにあるか
  try {
    const spec: any = await fetch(url.replace(/\/$/, "") + "/rest/v1/", { headers: { apikey: key, Authorization: `Bearer ${key}` }, cache: "no-store" }).then((r) => r.json());
    const defs = spec?.definitions ?? {};
    out.tables = Object.fromEntries(Object.entries(defs).map(([t, d]: [string, any]) => [t, Object.keys(d?.properties ?? {})]));
  } catch (e: any) { out.tables = "ERR " + String(e?.message ?? e).slice(0, 80); }
  // 送迎予約の行 (国らしい列の値だけ)
  for (const tb of ["transfer_requests", "transfer_request_guests"]) {
    const r = await c.from(tb).select("*").order("created_at", { ascending: false }).limit(3).then((x) => x, (e) => ({ data: null, error: e }));
    out[tb] = (r as any).error ? `ERR ${(r as any).error.message ?? ""}`.slice(0, 80) : ((r as any).data ?? []).map(shape);
  }
  return NextResponse.json({ ok: true, out }, { headers: { "cache-control": "no-store" } });
}
