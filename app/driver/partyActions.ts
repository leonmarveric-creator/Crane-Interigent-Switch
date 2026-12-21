"use server";

/** HIROSHI DRIVE: ご家族の登録の進み具合 (「登録 1 / 3 · 林雨：赤ちゃん扱い」) と、来る人数の ＋／− */
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { requireStaff } from "@/lib/staffAuth";
import { partyOf, setDriverPartySize } from "@/lib/party";

export interface PartyView {
  ok: boolean; error?: string;
  expected: number | null; source: "driver" | "airbnb" | null; count: number; done: boolean;
  people: { n: string; k: "p" | "i" }[];
}
const NG = (error: string): PartyView => ({ ok: false, error, expected: null, source: null, count: 0, done: false, people: [] });
const isId = (s: unknown): s is string => typeof s === "string" && /^[0-9a-f-]{36}$/i.test(s);

export async function driverParty(resId: string): Promise<PartyView> {
  try { requireStaff(); } catch { return NG("UNAUTHORIZED"); }
  if (!isId(resId)) return NG("BAD");
  const { data: res } = await supabaseAdmin.from("reservations").select("*").eq("id", resId).maybeSingle();
  if (!res) return NG("NO_RES");
  const p = await partyOf(res);
  return { ok: true, expected: p.expected, source: p.source, count: p.count, done: p.done, people: p.people.map((x) => ({ n: x.name.slice(0, 40), k: x.kind === "infant" ? "i" : "p" })) };
}

/** 来る人数を 1 人ふやす／へらす (1〜20) */
export async function driverPartyAdj(resId: string, delta: number): Promise<PartyView> {
  try { requireStaff(); } catch { return NG("UNAUTHORIZED"); }
  if (!isId(resId) || ![1, -1].includes(delta)) return NG("BAD");
  const { data: res } = await supabaseAdmin.from("reservations").select("*").eq("id", resId).maybeSingle();
  if (!res) return NG("NO_RES");
  const p = await partyOf(res);
  const base = p.expected ?? Math.max(1, p.count);
  const next = Math.max(1, Math.min(20, base + delta));
  if (!(await setDriverPartySize(resId, next))) return NG("ERROR");
  return driverParty(resId);
}
