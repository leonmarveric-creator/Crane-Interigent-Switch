/**
 * 4 桁が合ったあとの「丸窓の旅」用: その予約のパスポート登録 (Crane Nest のチェックイン) の名前・国・人数。
 * 確認できた本人にだけ返す。登録がまだ / 読めない / 遅いときは null (演出なしで今まで通り進む)。
 */
import { loadReservations } from "@/lib/driverData";
import { loadCraneNestDrops } from "@/lib/craneNest";
import { toCountryCode } from "@/lib/countryCode";

export interface GuestJourney { name: string; cc: string | null; np: number; wk: string; room: { k: string; en: string } }

export async function guestJourneyFor(rid: string, room: { kanji: string; en: string } | null): Promise<GuestJourney | null> {
  if (!room?.kanji) return null;
  const job = (async (): Promise<GuestJourney | null> => {
    const now = Date.now();
    const { res, tokens } = await loadReservations(now - 2 * 86400e3, now + 2 * 86400e3);
    const r = res.find((x) => String(x.id) === String(rid));
    if (!r || !tokens[r.id]) return null;
    const dr = await loadCraneNestDrops([{ id: r.id, roomKanji: room.kanji, checkOut: r.checkOut, token: tokens[r.id] }]);
    const d = (dr as Record<string, any>)[r.id];
    if (!d?.names?.length) return null;
    const nm = String(d.names[0]).slice(0, 60);
    const t = new Date(Date.parse(r.checkIn) + 9 * 3600e3);
    // コンシェルジュのお名前の演出と同じ印 (ここで流したら、コンシェルジュではもう流さない)
    const wk = `cnWc:${nm}:${t.getUTCMonth() + 1}/${t.getUTCDate()}`;
    return { name: nm, cc: toCountryCode(d.nationality ?? null), np: Math.max(Number(d.pax) || 0, d.names.length), wk, room: { k: room.kanji, en: room.en || "" } };
  })().catch(() => null);
  // 鍵を開けるのを待たせない (2.5 秒で諦める)
  return Promise.race([job, new Promise<null>((ok) => setTimeout(() => ok(null), 2500))]);
}
