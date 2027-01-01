/**
 * (サーバー・画面どちらでも使える部分) お部屋の振替 (看板の付け替え運用) の「見せる部屋」
 *   reservations.assigned_room_id … 実際に泊まる部屋 (鍵・機器・建物・道順はこちら)
 *   reservations.assigned_view    … "booked" で始まる = お客さんには予約の部屋 (room_id) の名前・デザインで見せる
 *                                  null / それ以外 = 実際の部屋のまま見せる (今までどおり)
 *                                  "quiet" を含む = お客さんへのお知らせカードを出さない
 *                                  値: null | "booked" | "booked-quiet" | "quiet"
 *   migration_room_view.sql が未実行でも落ちない (列が無ければ「実際の部屋のまま」)。
 */

export const VIEW_BOOKED = "booked";

type ResLike = { room_id?: string | null; assigned_room_id?: string | null; assigned_view?: string | null } | null | undefined;

/** 振替中 (実際の部屋が予約の部屋と違う) か */
export const isSwapped = (r: ResLike) => !!r?.assigned_room_id && !!r.room_id && String(r.assigned_room_id) !== String(r.room_id);
/** 振替中で、お客さんには予約の部屋として見せるか */
export const showsBooked = (r: ResLike) => isSwapped(r) && String(r?.assigned_view || "").startsWith(VIEW_BOOKED);
/** お客さんへのお知らせカードを出さない */
export const swapQuiet = (r: ResLike) => String(r?.assigned_view || "").includes("quiet");
/** 振替の見せ方の値を作る */
export const viewValue = (booked: boolean, notice: boolean): string | null => (booked ? (notice ? "booked" : "booked-quiet") : notice ? null : "quiet");

/** 同じ間取りのお部屋 (振替先の候補で先に出す)。漢字どうし */
export const SAME_LAYOUT: Record<string, string> = { "春": "松", "松": "春", "秋": "梅", "梅": "秋" };


/** お部屋の名前のキー (ホログラムの名前と声): 季節のお部屋 haru / natsu / aki / fuyu、2 号館 matsu / take / hayashi / ume / ni。それ以外は null */
export const ROOM_NAME_KEYS = ["haru", "natsu", "aki", "fuyu", "matsu", "take", "hayashi", "ume", "ni"] as const;
export const seasonKeyOf = (room: { en?: string | null; slug?: string | null; roomSlug?: string | null } | null | undefined): string | null => {
  const e = String(room?.en || "").trim().toLowerCase();
  if ((ROOM_NAME_KEYS as readonly string[]).includes(e)) return e;
  const s = String(room?.roomSlug || room?.slug || "").trim().toLowerCase().replace(/^room-/, "");
  return (ROOM_NAME_KEYS as readonly string[]).includes(s) ? s : null;
};

/** 同じ広さのお部屋どうし (振替先の候補の印)。林は大きい部屋 */
export const SIZE_GROUP: Record<string, string> = { "秋": "a", "梅": "a", "春": "b", "夏": "b", "冬": "b", "松": "b", "竹": "b", "荷": "b", "林": "L" };
