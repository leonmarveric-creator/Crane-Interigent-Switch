/**
 * 旅立ちモード (お見送りの送迎中・降りたあとに、ゲストのコンシェルジュを開くと出る画面) の決まり。
 *   データベースを使わない純粋な関数だけ (テストしやすいように)。
 *
 *   見られる時間:
 *     ・送迎中 (cabin_trips が active) … ずっと
 *     ・降りたあと
 *        - 電車に乗る人 (りんくうタウン・日根野など) … 降りてから 3 時間
 *        - 関空へ直接 … 便の出発時刻まで (便がわからなければ 3 時間)
 *     ・次のゲストがその部屋にチェックインしたら終わり
 *     ・送迎の予約 (お見送りの送迎に紐づいた予約) が無い人には出さない
 */
import { BASE_MIN, makeRoute, project, dist, etaMin, type LL } from "@/lib/cabinGeo";

export const DEPART_AFTER_MS = 3 * 3600e3;      // 降りてから見られる時間 (電車に乗る人)
export const DEPART_TRIP_MAX_MS = 4 * 3600e3;    // 送迎は 4 時間で自動で終わり扱い (lib/cabinData の TRIP_MAX_MS と同じ)
export const DEPART_FLIGHT_MAX_MS = 14 * 3600e3; // 便の時刻が遠すぎるとき (日付の間違いなど) の上限

export interface DepartTripRow {
  id: string; direction: string; status: string; place_key: string; phase?: string | null;
  started_at: string; ended_at?: string | null;
}
export type DepartPhase = "ride" | "after";
export interface DepartWindow { phase: DepartPhase; until: number; ended: number | null }

const isKix = (k: string) => k === "kix" || k === "kix2";

/**
 * 今、旅立ちモードを出すか。出さないときは null。
 *   flightAt: 便の出発 (ISO) / nextCheckIn: 次のゲストのチェックイン (ms。無ければ null)
 */
export function departWindow(trip: DepartTripRow | null | undefined, now: number, o: { flightAt?: string | null; nextCheckIn?: number | null } = {}): DepartWindow | null {
  if (!trip || trip.direction !== "out" || trip.phase === "dead") return null;
  const started = Date.parse(trip.started_at);
  if (!Number.isFinite(started) || started > now + 60e3) return null;
  let ended: number | null = null;
  if (trip.status === "active" && now - started < DEPART_TRIP_MAX_MS) ended = null;
  else if (trip.status === "active") ended = started + DEPART_TRIP_MAX_MS; // 終了の押し忘れ
  else if (trip.status === "ended") {
    const e = trip.ended_at ? Date.parse(trip.ended_at) : NaN;
    ended = Number.isFinite(e) && e >= started ? e : started + 30 * 60e3;
  } else return null;

  let until: number;
  if (ended == null) until = now + 15 * 60e3; // 送迎中: 次に聞きに来るまで
  else {
    until = ended + DEPART_AFTER_MS;
    if (isKix(trip.place_key)) {
      const f = o.flightAt ? Date.parse(o.flightAt) : NaN;
      if (Number.isFinite(f) && f > ended) until = Math.min(f, ended + DEPART_FLIGHT_MAX_MS);
    }
  }
  // 次のゲストがチェックインしたら終わり (送迎が始まる前のチェックインは関係ない)
  if (o.nextCheckIn != null && Number.isFinite(o.nextCheckIn) && o.nextCheckIn > started && o.nextCheckIn <= now) return null;
  if (o.nextCheckIn != null && Number.isFinite(o.nextCheckIn) && o.nextCheckIn > started) until = Math.min(until, o.nextCheckIn);
  if (now >= until) return null;
  return { phase: ended == null ? "ride" : "after", until, ended };
}

export interface DepartEta { remM: number; totalM: number; min: number; kmh: number | null; stale: boolean }
type Routes = Record<string, [number, number][]>;
/**
 * 到着までの残り (送迎中だけ)。お父さんのスマホの位置をルートに乗せて、残りの距離と分を出す。
 *   ルートが無い行き先 (その他) は、まっすぐの距離 × 1.3 で。位置が無ければ、出発からの時間で。
 */
export function departEta(placeKey: string, started: number, now: number, phone: { ll: LL; kmh: number | null; at: string } | null, dest: LL | null, routes: Routes): DepartEta | null {
  const raw = routes[`${placeKey}_out`];
  const base = BASE_MIN[`${placeKey}_out`] ?? null;
  const at = phone ? Date.parse(phone.at) : NaN;
  const stale = !phone || !Number.isFinite(at) || now - at > 3 * 60e3;
  if (raw && raw.length > 1 && base) {
    const r = makeRoute(raw);
    let rem: number;
    if (phone && !stale) rem = Math.max(0, r.total - project(r, phone.ll).d);
    else rem = r.total * Math.max(0.03, 1 - (now - started) / (base * 60e3));
    return { remM: Math.round(rem), totalM: Math.round(r.total), min: Math.max(rem > 150 ? 1 : 0, etaMin(base, rem, r.total)), kmh: phone && !stale ? phone.kmh : null, stale };
  }
  if (phone && dest) {
    const rem = dist(phone.ll, dest) * 1.3;
    return { remM: Math.round(rem), totalM: Math.round(Math.max(rem, 1)), min: Math.max(rem > 150 ? 1 : 0, Math.ceil(rem / 1000 / 30 * 60)), kmh: stale ? null : phone.kmh, stale };
  }
  return null;
}

/** 降りたあとの電車 (時刻表のページと同じ決め方: りんくうタウンは関空へ・南海に乗る人はなんばへ・日根野は便があれば関空へ、無ければ大阪へ) */
export interface DepartTrain { st: "rinku" | "hineno"; dir: "ap" | "ct"; op: "jr" | "nk" | null }
export function departTrain(placeKey: string, intent: string | null | undefined, hasFlight: boolean): DepartTrain | null {
  if (placeKey === "rinku" || placeKey === "r833") return intent === "nankai" ? { st: "rinku", dir: "ct", op: "nk" } : { st: "rinku", dir: "ap", op: null };
  if (placeKey === "hineno") return { st: "hineno", dir: hasFlight ? "ap" : "ct", op: null };
  return null;
}

/** 送迎の予約の日 (YYYY-MM-DD, 日本時間) が今日か */
export const jstDay = (ms: number) => new Date(ms + 9 * 3600e3).toISOString().slice(0, 10);
export const dropIsToday = (drop: { date: string | null } | null | undefined, now: number) => !!drop?.date && drop.date === jstDay(now);
