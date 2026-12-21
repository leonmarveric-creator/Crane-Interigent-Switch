"use server";
import { requireAdmin } from "@/lib/adminAuth";
import { getRegFlow, setRegFlow, type RegFlow } from "@/lib/regFlow";

export async function saveRegFlow(v: RegFlow): Promise<{ ok: boolean; flow: RegFlow }> {
  try { requireAdmin(); } catch { return { ok: false, flow: await getRegFlow() }; }
  if (v !== "classic" && v !== "q") return { ok: false, flow: await getRegFlow() };
  const ok = await setRegFlow(v);
  return { ok, flow: await getRegFlow() };
}
