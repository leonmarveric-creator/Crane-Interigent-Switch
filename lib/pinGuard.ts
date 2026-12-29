import { NextRequest, NextResponse } from "next/server";
import { randomBytes } from "crypto";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { sendWxPusher } from "@/lib/wxpusher";
import { claimNotify } from "@/lib/notifyRecipients";

/**
 * 4 桁の入力の間違い対策 (玄関・部屋のシール・コンシェルジュの 4 桁)。pin_attempts を使う。
 *  - 間違えた「そのスマホ」だけ: 10 分で 6 回 → そのスマホだけ 10 分ロック (目印の Cookie cn_vid)
 *  - 同じ回線 (IP): 10 分で 30 回 → その回線を 10 分ロック (目印を消しながら試す悪用の歯止め。車の Wi-Fi などで数人なら、まずかからない)
 *  - 建物全体のロックはしない (いたずらで全員が締め出されないように)。代わりに、10 分で 40 回を超えたらスタッフに通知
 *  - 合ったら、そのスマホと回線の記録を消す
 */
export const PIN_WINDOW_MIN = 10;
const MAX_FAILS_PHONE = 6, MAX_FAILS_IP = 30, FLOOD_ALERT = 40;
const VID = "cn_vid";

export interface PinKeys { slug: string; vid: string; fresh: boolean; phone: string; ip: string }

function clientIp(req: NextRequest): string {
  return (req.headers.get("x-forwarded-for") || "").split(",")[0].trim() || req.headers.get("x-real-ip") || "unknown";
}

/** scope: "entrance:<slug>" (玄関・シール・コンシェルジュ) / "room:<slug>" (部屋のパネル) */
export function pinKeys(req: NextRequest, scope: string): PinKeys {
  const c = req.cookies.get(VID)?.value || "";
  const ok = /^[a-f0-9]{24}$/.test(c);
  const vid = ok ? c : randomBytes(12).toString("hex");
  return { slug: scope, vid, fresh: !ok, phone: `${scope}:v:${vid}`, ip: `${scope}:ip:${clientIp(req)}` };
}

/** そのスマホ / 回線がロック中か */
export async function pinLocked(k: PinKeys): Promise<boolean> {
  const since = new Date(Date.now() - PIN_WINDOW_MIN * 60000).toISOString();
  const cnt = (key: string) => supabaseAdmin.from("pin_attempts").select("id", { count: "exact", head: true }).eq("room_slug", key).gte("created_at", since);
  const [{ count: a }, { count: b }] = await Promise.all([k.fresh ? Promise.resolve({ count: 0 } as any) : cnt(k.phone), cnt(k.ip)]);
  return (a ?? 0) >= MAX_FAILS_PHONE || (b ?? 0) >= MAX_FAILS_IP;
}

/** 間違えた (番号違い) を記録。建物全体で多すぎたらスタッフに通知 (30 分に 1 回まで) */
export async function pinFail(k: PinKeys, entranceName: string) {
  await supabaseAdmin.from("pin_attempts").insert([{ room_slug: k.phone }, { room_slug: k.ip }]);
  try {
    const since = new Date(Date.now() - PIN_WINDOW_MIN * 60000).toISOString();
    const { count } = await supabaseAdmin.from("pin_attempts").select("id", { count: "exact", head: true }).like("room_slug", `${k.slug}:ip:%`).gte("created_at", since);
    if ((count ?? 0) >= FLOOD_ALERT && (await claimNotify(`pinflood:${k.slug}:${Math.floor(Date.now() / (30 * 60e3))}`))) {
      await sendWxPusher({
        title: `【鍵】${entranceName} で 4 桁の間違いが多発`,
        content: `【鍵】${entranceName} で、この 10 分に 4 桁の間違いが ${count} 回ありました。いたずらの可能性があります。ゲストは今まで通り入力できます (間違えたスマホだけ一時ロック)。`,
        topic: "key",
      });
    }
  } catch { /* 通知は届かなくても入力は続ける */ }
}

/** 合った → そのスマホと回線の記録を消す */
export async function pinOk(k: PinKeys) {
  await supabaseAdmin.from("pin_attempts").delete().in("room_slug", [k.phone, k.ip]);
}

/** はじめてのスマホには目印を付ける (1 年) */
export function withVid<T extends NextResponse>(res: T, k: PinKeys): T {
  if (k.fresh) res.cookies.set(VID, k.vid, { httpOnly: true, secure: true, sameSite: "lax", path: "/", maxAge: 365 * 86400 });
  return res;
}
