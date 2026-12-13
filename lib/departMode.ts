/**
 * 旅立ちモードの中身 (サーバー)。ゲストの予約 ID から、お見送りの送迎の今を集める。
 *   決まり (いつまで見られるか など) は lib/departRules.ts
 */
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { cabinRoomById, cabinTrackById, toCabinTrip } from "@/lib/cabinData";
import { loadCraneNestDrops, type CnDrop } from "@/lib/craneNest";
import { PLACES, type GLang } from "@/lib/cabinGeo";
import { withEffectiveTimes } from "@/lib/stayTimes";
import { departEta, departTrain, departWindow, dropIsToday, jstDay, type DepartEta, type DepartPhase, type DepartTrain } from "@/lib/departRules";
import ROUTES from "@/public/cabin/routes.json";

export interface DepartState {
  phase: DepartPhase; until: number; ended: number | null; started: number;
  place: string; placeName: string | null; lang: GLang; roomSlug: string | null;
  /** ゲストが言語を選んだ時刻 (ms・無ければ 0)。画面より新しければ、画面もその言語に */
  langAt: number;
  eta: DepartEta | null;
  /** 車で流れている曲 (送迎中だけ)。track は np.id が have と違うときだけ (歌詞が大きいので) */
  np: { id: string; pos: number; dur: number; on: boolean; at: number } | null;
  track: { id: string; title: string; artist: string | null; cover: string | null; lrc: string | null } | null;
  drop: { terminal: "1" | "2" | null; flightAt: string | null; flightNo: string | null; intent: string | null; pax: number | null } | null;
  train: DepartTrain | null;
  now: number;
}

const LANGS: GLang[] = ["ja", "en", "zh", "ko"];
const DROP_TTL_MS = 10 * 60e3;
const DROP_CACHE = new Map<string, { at: number; drop: CnDrop | null }>();
const cancelled = (s: unknown) => typeof s === "string" && /cancel/i.test(s);

/** 予約の部屋に、このあと次のゲストが入る時刻 (いちばん早いもの) */
async function nextCheckIn(roomId: string, rid: string, after: number, now: number): Promise<number | null> {
  const from = new Date(after - 24 * 3600e3).toISOString(), to = new Date(now + 24 * 3600e3).toISOString();
  const q = (col: string) => supabaseAdmin.from("reservations").select("*").eq(col, roomId).neq("id", rid).gte("check_in", from).lte("check_in", to);
  const [a, b] = await Promise.all([q("room_id"), q("assigned_room_id")].map((p) => p.then((r: any) => r, () => ({ data: null }))));
  let best: number | null = null;
  for (const r of [...((a as any).data ?? []), ...((b as any).data ?? [])]) {
    if (cancelled(r.status)) continue;
    if (r.assigned_room_id && r.assigned_room_id !== roomId) continue; // 別の部屋に移された予約
    const t = Date.parse(withEffectiveTimes(r).check_in);
    if (Number.isFinite(t) && t > after && (best == null || t < best)) best = t;
  }
  return best;
}

/** 旅立ちモードを出すなら、その中身。出さないなら null */
export async function departState(rid: string, now = Date.now(), have: string | null = null): Promise<DepartState | null> {
  if (!/^[0-9a-f-]{36}$/i.test(rid)) return null;
  const since = new Date(now - 16 * 3600e3).toISOString();
  const { data: trips, error } = await supabaseAdmin.from("cabin_trips").select("*")
    .eq("reservation_id", rid).eq("direction", "out").gt("started_at", since).order("started_at", { ascending: false }).limit(3);
  if (error || !trips?.length) return null;
  const row: any = trips.find((t: any) => t.phase !== "dead") ?? null;
  if (!row) return null;
  // まず送迎だけで判断 (データベースへの問い合わせを減らす)
  const pre = departWindow(row, now, { flightAt: new Date(now + 14 * 3600e3).toISOString() });
  if (!pre) return null;

  const { data: r } = await supabaseAdmin.from("reservations").select("*").eq("id", rid).maybeSingle();
  if (!r || cancelled((r as any).status)) return null;
  // お見送り (チェックアウトの日の送迎) だけ。滞在の途中の送迎 (観光へ送る など) では出さない
  const started = Date.parse(row.started_at);
  const outDay = jstDay(Date.parse(withEffectiveTimes(r as any).check_out));
  if (!(r as any).guest_checkout_at && outDay !== jstDay(started)) return null;
  const roomId: string | null = (r as any).assigned_room_id || (r as any).room_id || row.room_id || null;
  const room = await cabinRoomById(roomId).catch(() => null);

  let drop: CnDrop | null = null;
  if (room?.kanji) {
    // 送迎予約 (便の時刻・ターミナル) は送迎中に変わらないので 10 分覚えておく (8 秒ごとに Crane Nest へ聞きに行かない)
    const hit = DROP_CACHE.get(rid);
    if (hit && now - hit.at < DROP_TTL_MS) drop = hit.drop;
    else {
      const drops = await loadCraneNestDrops([{ id: rid, roomKanji: room.kanji, checkOut: (r as any).check_out, token: (r as any).guest_token ?? null }]).catch(() => null);
      drop = drops ? drops[rid] ?? null : hit?.drop ?? null;
      if (drops) { DROP_CACHE.set(rid, { at: now, drop }); if (DROP_CACHE.size > 200) DROP_CACHE.delete(DROP_CACHE.keys().next().value as string); }
    }
    if (drop && drop.date && !dropIsToday(drop, started)) drop = null; // 別の日の送迎予約
  }
  const nci = roomId ? await nextCheckIn(roomId, rid, started, now).catch(() => null) : null;
  const w = departWindow(row, now, { flightAt: drop?.flightAt ?? null, nextCheckIn: nci });
  if (!w) return null;

  const trip = toCabinTrip(row);
  const place = trip.placeKey;
  const known = (PLACES as any)[place] as { ll: [number, number] } | undefined;
  const lang = (LANGS.includes((r as any).guest_lang) ? (r as any).guest_lang : trip.lang) as GLang;
  let np: DepartState["np"] = null, track: DepartState["track"] = null, eta: DepartEta | null = null;
  if (w.phase === "ride") {
    eta = departEta(place, started, now, trip.phone, known?.ll ?? trip.placeLL, ROUTES as any);
    if (trip.np) {
      np = { id: trip.np.id, pos: trip.np.pos, dur: trip.np.dur, on: trip.np.on, at: trip.np.at };
      if (trip.np.id !== have) track = await cabinTrackById(trip.np.id).catch(() => null);
    }
  }
  const flightNo = typeof (r as any).flight_no === "string" && (r as any).flight_no.trim() ? String((r as any).flight_no).trim().toUpperCase().slice(0, 12) : null;
  const terminal = drop?.terminal === "1" || drop?.terminal === "2" ? drop.terminal : place === "kix2" ? "2" : place === "kix" ? "1" : null;
  return {
    phase: w.phase, until: w.until, ended: w.ended, started, place, placeName: trip.placeName, lang, langAt: Date.parse((r as any).lang_set_at ?? "") || 0, roomSlug: room?.slug ?? null,
    eta, np, track,
    drop: drop || flightNo ? { terminal, flightAt: drop?.flightAt ?? null, flightNo, intent: drop?.intent ?? null, pax: drop?.pax ?? null } : null,
    train: departTrain(place, drop?.intent, !!drop?.flightAt),
    now,
  };
}

/** チェックアウト完了の画面に「お見送りの車で…」のひと言を出すか (今日、お見送りの送迎を予約している人だけ) */
export async function hasDropToday(rid: string, now = Date.now()): Promise<boolean> {
  try {
    const { data: r } = await supabaseAdmin.from("reservations").select("*").eq("id", rid).maybeSingle();
    if (!r) return false;
    const room = await cabinRoomById((r as any).assigned_room_id || (r as any).room_id || null);
    if (!room?.kanji) return false;
    const drops = await loadCraneNestDrops([{ id: rid, roomKanji: room.kanji, checkOut: (r as any).check_out, token: (r as any).guest_token ?? null }]);
    const d = drops[rid];
    return !!d && !cancelled(d.status) && dropIsToday(d, now);
  } catch { return false; }
}

/** チェックアウト完了の画面のひと言 (4 言語) */
export const DEPART_HINT: Record<GLang, string> = {
  ja: "🚗 お見送りの車に乗ったら、このページ（コンシェルジュ）をもう一度開いてください。車の音楽の歌詞・次の電車・降りたあとの道順が見られます。",
  en: "🚗 Once you're in the car, open this page (Concierge) again — you'll see the lyrics of the music in the car, the next trains and the way after drop-off.",
  zh: "🚗 上车后，请再次打开这个页面（礼宾服务）。可以看到车内音乐的歌词、下一班电车和下车后的路线。",
  ko: "🚗 차에 타시면 이 페이지(컨시어지)를 다시 열어 주세요. 차 안 음악의 가사, 다음 열차, 하차 후 가는 길을 볼 수 있어요.",
};
