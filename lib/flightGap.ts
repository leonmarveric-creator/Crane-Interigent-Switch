/**
 * 便が「今は見えない」ときの推定 (お父さんの「今どこ」画面・着陸のお知らせで使う)。
 *   無料の ADS-B は、受信機の無い海の上や、着陸してゲートで発信を止めたあとに見えなくなる。
 *   「見えない = まだ出発していない」ではないので、最後に見えた位置から次のどれかを推定する:
 *     - landed: 最後が関空のすぐ近くで低い (または地上) → 着陸した
 *     - lost:   最後が空の上 → 最後の速さで飛び続けたとして、関空までの残りと着陸の見込み
 *   どちらでもない (最後が出発地の地上など・4 時間より前) は null (今までどおり「まだ出発前かも」)。
 */
export interface LastSeen {
  at: number; lat: number; lon: number; alt: number; gs: number; trk: number | null; dist: number; ground: boolean;
  /** 目安の場所 (lib/flightLive.ts の near) */
  near?: { k: string; dir: string; km: number } | null;
}
export type FlightGap =
  | { kind: "landed"; at: number }
  | { kind: "lost"; minAgo: number; estKm: number; estLand: number; overdue: boolean };

const MAX_AGE = 4 * 3600e3;

export function gapGuess(last: LastSeen | null | undefined, now: number): FlightGap | null {
  if (!last || !Number.isFinite(last.at) || now - last.at > MAX_AGE) return null;
  // 関空のすぐ近くで地上 / 低く飛んでいた → 着陸 (低く飛んでいたときは、残りの距離を進むぶんだけ後)
  if (last.ground) return last.dist < 8 ? { kind: "landed", at: last.at } : null;
  if (last.dist < 25 && last.alt < 4000) {
    const min = (last.dist / (Math.max(last.gs || 0, 130) * 1.852)) * 60;
    return { kind: "landed", at: last.at + Math.round(min + 1) * 60e3 };
  }
  // 空の上で見えなくなった → 最後の速さで関空へ向かっていると考える
  const kmh = Math.max((last.gs || 450) * 1.852, 300);
  const flown = (kmh * (now - last.at)) / 3600e3;
  const etaMin = (last.dist / kmh) * 60 + (last.dist > 250 ? 14 : last.dist > 60 ? 8 : 3);
  const estLand = last.at + etaMin * 60e3;
  return { kind: "lost", minAgo: Math.max(0, Math.round((now - last.at) / 60000)), estKm: Math.max(0, Math.round(last.dist - flown)), estLand, overdue: now > estLand + 10 * 60e3 };
}

/** fetchLive の答え (見えたとき) から LastSeen を作る */
export function toLastSeen(v: { lat?: number; lon?: number; altFt?: number | null; gsKt?: number | null; track?: number | null; distKm?: number; ground?: boolean; near?: LastSeen["near"] }, at: number): LastSeen | null {
  if (v.lat == null || v.lon == null) return null;
  return { at, lat: v.lat, lon: v.lon, alt: v.ground ? 0 : v.altFt ?? 0, gs: v.gsKt ?? 0, trk: v.track ?? null, dist: v.distKm ?? 9999, ground: !!v.ground, near: v.near ?? null };
}
/** 新しいほう */
export const newer = (a: LastSeen | null | undefined, b: LastSeen | null | undefined) => (!a ? b ?? null : !b ? a : a.at >= b.at ? a : b);
