/**
 * ゲストが選んだ言語を 1 か所 (予約の guest_lang) に保存して、ほかの画面もその言語にそろえる。
 *   部屋の画面・旅立ちモード・車内 iPad のどこで変えても、予約と「今の送迎」(cabin_trips.guest_lang) を書き換える。
 *   lang_set_at (migration_guest_lang_pick.sql) があれば、選んだ時刻も残す (部屋の画面が Cookie より新しいかを比べる)。無くても動く。
 */
import { supabaseAdmin } from "@/lib/supabaseAdmin";

export const GUEST_LANGS = ["ja", "en", "zh", "ko"] as const;
export type GuestLang = (typeof GUEST_LANGS)[number];
export const isGuestLang = (v: unknown): v is GuestLang => typeof v === "string" && (GUEST_LANGS as readonly string[]).includes(v);

export async function saveGuestLang(resId: string, lang: GuestLang): Promise<boolean> {
  if (!/^[0-9a-f-]{36}$/i.test(resId)) return false;
  let r = await supabaseAdmin.from("reservations").update({ guest_lang: lang, lang_set_at: new Date().toISOString() }).eq("id", resId);
  if (r.error && /lang_set_at/.test(r.error.message)) r = await supabaseAdmin.from("reservations").update({ guest_lang: lang }).eq("id", resId);
  if (r.error) return false;
  // 今走っている送迎も (車内 iPad がこの言語に切り替わる)
  await supabaseAdmin.from("cabin_trips").update({ guest_lang: lang }).eq("reservation_id", resId).eq("status", "active").then(() => {}, () => {});
  return true;
}

/** 部屋の画面: ほかの画面 (車内 iPad・旅立ちモード) で、この端末の Cookie より新しく選ばれた言語があれば、それ。無ければ null */
export async function newerPickedLang(resId: string | null | undefined, cookieAt: number): Promise<GuestLang | null> {
  if (!resId) return null;
  const r: any = await supabaseAdmin.from("reservations").select("guest_lang, lang_set_at").eq("id", resId).maybeSingle().then((x) => x, () => ({ data: null }));
  const t = r?.data?.lang_set_at ? Date.parse(r.data.lang_set_at) : 0;
  return t && t > cookieAt + 2000 && isGuestLang(r.data.guest_lang) ? r.data.guest_lang : null;
}
