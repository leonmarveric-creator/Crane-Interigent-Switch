"use server";
import { requireAdmin } from "@/lib/adminAuth";
import { getXinyi, saveXinyi, newXinyiToken, type XinyiCfg } from "@/lib/xinyi";

type R = { ok: boolean; cfg?: XinyiCfg };
async function edit(f: (v: XinyiCfg) => void): Promise<R> {
  try { requireAdmin(); } catch { return { ok: false }; }
  const v = await getXinyi(true); f(v);
  const ok = await saveXinyi(v);
  return { ok, cfg: v };
}
/** 有効 / 一時停止。はじめて有効にするときは合言葉を作る */
export async function xinyiEnable(on: boolean): Promise<R> { return edit((v) => { v.enabled = !!on; if (on && !v.token) v.token = newXinyiToken(); }); }
/** リンクを作り直す (前のリンクはすぐ使えなくなる) */
export async function xinyiRegen(): Promise<R> { return edit((v) => { v.token = newXinyiToken(); }); }
/** お部屋・温度計・寒い暑いの目安 */
export async function xinyiSave(p: { room: string; meter: string | null; cold: number; hot: number }): Promise<R> {
  return edit((v) => {
    if (p.room && /^[\w-]{1,40}$/.test(p.room)) v.room = p.room;
    v.meter = p.meter && /^[\w-]{4,40}$/.test(p.meter) ? p.meter : null;
    const c = Number(p.cold), h = Number(p.hot);
    if (c >= 5 && c <= 25) v.cold = c; if (h >= 22 && h <= 35) v.hot = h;
  });
}
