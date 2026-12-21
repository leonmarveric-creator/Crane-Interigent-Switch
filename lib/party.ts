/**
 * 「ご家族みんな登録できたか」(案B: ゲストのスマホ ・ 車内の WELCOME ・ HIROSHI DRIVE で同じ数え方)。
 *   来る人数 (expected): ① ドライバーが ＋／− で直した人数 (device_logs に action "party_size:N" で残す。SQL の追加なし)
 *                         ② Airbnb の予約メールの宿泊人数 (大人 + 子ども + 乳幼児。同じ日付の予約が 1 件だけのとき)
 *                         ③ わからなければ null → 「1 人でも登録できたら OK」(今までどおり)
 *   登録した人 (count): パスポートの人 (同じパスポートは 1 人) + パスポートがない赤ちゃん・お子さま
 *   サーバ専用。読めないところがあっても止めない。
 */
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { partyPeopleByToken, type PartyPerson } from "@/lib/craneNest";

export interface Party {
  expected: number | null;
  source: "driver" | "airbnb" | null;
  people: PartyPerson[];
  count: number;
  done: boolean;
}

const jst = (iso: string) => new Date(Date.parse(iso) + 9 * 3600e3).toISOString().slice(0, 10);

/** Airbnb のメールで読んだ宿泊人数 (同じチェックイン・チェックアウトの予約が 1 件だけのとき) */
async function airbnbGuests(checkIn: string, checkOut: string): Promise<number | null> {
  try {
    const { data } = await supabaseAdmin.from("stays_ext_reservations").select("guests").eq("status", "confirmed").eq("check_in", jst(checkIn)).eq("check_out", jst(checkOut));
    const rows = ((data as any[]) || []).filter((r) => Number(r.guests) > 0);
    return rows.length === 1 ? Math.min(20, Number(rows[0].guests)) : null;
  } catch { return null; }
}

/** ドライバーが直した人数 (いちばん新しいもの)。無ければ null */
export async function driverPartySize(resId: string): Promise<number | null> {
  try {
    const { data } = await supabaseAdmin.from("device_logs").select("action").eq("reservation_id", resId).like("action", "party_size:%").order("created_at", { ascending: false }).limit(1);
    const n = Number(String((data as any[])?.[0]?.action ?? "").split(":")[1]);
    return n > 0 && n <= 20 ? n : null;
  } catch { return null; }
}
export async function setDriverPartySize(resId: string, n: number): Promise<boolean> {
  const { error } = await supabaseAdmin.from("device_logs").insert({ reservation_id: resId, room_id: null, action: `party_size:${n}`, source: "driver", success: true });
  return !error;
}

/** res: reservations の行 (select("*") したもの) */
export async function partyOf(res: any, peopleFallback?: string[]): Promise<Party> {
  const token = String(res?.guest_token || "");
  const [people0, air, drv0] = await Promise.all([
    token ? partyPeopleByToken(token) : Promise.resolve(null),
    res?.check_in && res?.check_out ? airbnbGuests(res.check_in, res.check_out) : Promise.resolve(null),
    res?.id ? driverPartySize(String(res.id)) : Promise.resolve(null),
  ]);
  let people = people0 ?? [];
  if (!people.length && peopleFallback?.length) people = peopleFallback.map((n) => ({ name: n, kind: "passport" as const }));
  const drv = Number(drv0);
  const expected = drv > 0 ? drv : air;
  const source = drv > 0 ? "driver" : air ? "airbnb" : null;
  const count = people.length;
  return { expected, source, people, count, done: count > 0 && count >= (expected ?? 1) };
}
