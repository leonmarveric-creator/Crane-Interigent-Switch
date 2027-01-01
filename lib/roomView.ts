/** お部屋の振替: サーバーで使う部分 (見せ方の決まりは lib/roomViewCore.ts) */
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { toCabinRoom, type CabinRoom } from "@/lib/cabinData";
import { showsBooked, isSwapped, seasonKeyOf } from "@/lib/roomViewCore";
export * from "@/lib/roomViewCore";

/** 予約の振替のようす (列が無い・読めないときは null) */
export async function reservationView(rid: string | null | undefined): Promise<{ room_id: string; assigned_room_id: string | null; assigned_view: string | null } | null> {
  if (!rid) return null;
  try {
    const { data, error } = await supabaseAdmin.from("reservations").select("room_id, assigned_room_id, assigned_view").eq("id", rid).maybeSingle();
    if (error) return null; // 列が無い (isMissingColumn) など → 振替の見せ方なし
    return (data as any) ?? null;
  } catch { return null; }
}

/** お客さんに見せる部屋の行 (rooms.*)。予約の部屋として見せる振替のときだけ。それ以外は null */
export async function bookedShowRoom(rid: string | null | undefined): Promise<any | null> {
  const v = await reservationView(rid);
  if (!v || !showsBooked(v)) return null;
  try {
    const { data } = await supabaseAdmin.from("rooms").select("*").eq("id", v.room_id).maybeSingle();
    return data ?? null;
  } catch { return null; }
}

/** 車内の部屋: 名前・色・季節の演出は「見せる部屋」、それ以外 (写真・建物・鍵・機器) は実際の部屋 */
export function applyShow(room: CabinRoom, show: CabinRoom): CabinRoom {
  return { ...room, kanji: show.kanji, en: show.en, accent: show.accent, fx: show.fx, phys: { kanji: room.kanji, en: room.en }, asKey: seasonKeyOf(show) };
}

/** この実際の部屋 (rooms 行) の「今のお客さん」(泊まっている人。いなければ次に入る人。24 時間以内) を、
 *  予約の部屋として案内しているなら、見せる部屋の名前。ドアのシール (看板は付け替え済み) を、
 *  まだ本人確認していないスマホで触ったときの画面に使う。今泊まっている人がふつうの予約なら null */
export async function shownNameForRoom(room: { id: string } | null | undefined, nowMs = Date.now()): Promise<{ kanji: string; en: string } | null> {
  if (!room?.id) return null;
  try {
    const { data, error } = await supabaseAdmin.from("reservations").select("room_id, assigned_room_id, assigned_view, check_in, check_out, guest_checkout_at")
      .neq("status", "cancelled").or(`assigned_room_id.eq.${room.id},and(assigned_room_id.is.null,room_id.eq.${room.id})`)
      .lt("check_in", new Date(nowMs + 86400e3).toISOString()).gt("check_out", new Date(nowMs - 6 * 3600e3).toISOString()).order("check_in");
    if (error) return null;
    const live = ((data ?? []) as any[]).filter((x) => !(x.guest_checkout_at && Date.parse(x.guest_checkout_at) <= nowMs) && Date.parse(x.check_out) > nowMs);
    const cur = live.find((x) => Date.parse(x.check_in) <= nowMs) ?? live.find((x) => Date.parse(x.check_in) > nowMs) ?? null;
    if (!cur || !showsBooked(cur)) return null;
    const { data: b } = await supabaseAdmin.from("rooms").select("*").eq("id", cur.room_id).maybeSingle();
    if (!b) return null;
    const c = toCabinRoom(b);
    return { kanji: c.kanji, en: c.en };
  } catch { return null; }
}

/** 振替中の予約の「元の (予約の) 部屋」の slug。振替していなければ null。
 *  振替の前に元の部屋のシールでスマホを鍵に登録していた人を、新しい部屋でもそのまま使えるようにする */
export async function swappedFromSlug(rid: string | null | undefined): Promise<string | null> {
  const v = await reservationView(rid);
  if (!v || !isSwapped(v)) return null;
  try {
    const { data } = await supabaseAdmin.from("rooms").select("slug").eq("id", v.room_id).maybeSingle();
    return data?.slug ? String(data.slug) : null;
  } catch { return null; }
}

/** 本人確認済みのお客さんに見せる自分の部屋の名前 (振替で予約の部屋として案内なら予約の部屋) */
export async function shownNameForRes(rid: string | null | undefined, own: any): Promise<{ kanji: string; en: string }> {
  const b = await bookedShowRoom(rid).catch(() => null);
  const c = toCabinRoom(b ?? own);
  return { kanji: c.kanji || String((b ?? own)?.display_name || ""), en: c.en || "" };
}
