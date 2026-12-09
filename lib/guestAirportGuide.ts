/** Reservation-specific airport guidance; no booking data is sent to the guide page. */
export interface GuestAirportGuide {
  terminal: "t1" | "t2" | null;
  mode: "train" | "car" | null;
  pax: number | null;
}

type Reservation = { id: string; roomId: string; checkOut: string };
type ActiveReservation = Reservation & { checkIn: string };
type Drop = { date: string | null; linked: string; dest: string | null; terminal: string | null; intent: string | null; pax: number };
const jstDate = (ms: number) => new Date(ms + 9 * 3600_000).toISOString().slice(0, 10);

export function findCurrentReservation<T extends ActiveReservation>(reservations: T[], rid: string | null, now: number): T | null {
  return reservations.find((r) => (!rid || r.id === rid) && Date.parse(r.checkIn) - 12 * 3600_000 <= now && Date.parse(r.checkOut) >= now) ?? null;
}

export function findAirportReservation<T extends Reservation>(reservations: T[], rid: string | null, roomId: string, now: number): T | null {
  if (!rid || !Number.isFinite(now)) return null;
  const today = jstDate(now), tomorrow = jstDate(now + 86400_000);
  return reservations.find((r) => {
    const end = Date.parse(r.checkOut);
    return r.id === rid && r.roomId === roomId && Number.isFinite(end) && [today, tomorrow].includes(jstDate(end));
  }) ?? null;
}

export function isOwnDepartureDrop(drop: Drop | null | undefined, checkOut: string): boolean {
  // Room/date matching is heuristic; a token is needed to identify the guest.
  const end = Date.parse(checkOut);
  return !!drop && drop.linked === "token" && Number.isFinite(end) && !!drop.date && [jstDate(end), jstDate(end - 86400_000)].includes(drop.date);
}

export function airportGuideFromDrop(drop: Drop | null | undefined, checkOut: string): GuestAirportGuide | null {
  if (!drop || !isOwnDepartureDrop(drop, checkOut)) return null;
  const dest = drop.dest || "";
  const rinku = /りんくう|臨空|rinku/i.test(dest);
  if (rinku && drop.intent === "nankai") return null;
  if (!rinku && !/空港|kix|kansai/i.test(dest)) return null;
  const mode = rinku ? (drop.intent === "airport" ? "train" : null) : "car";
  const terminal = drop.terminal === "1" ? "t1" : drop.terminal === "2" ? "t2" : null;
  const pax = Number.isInteger(drop.pax) && drop.pax > 1 && drop.pax <= 8 ? drop.pax : null;
  return { terminal, mode, pax };
}

type StartedTrip = { reservation_id: string | null; direction: string; status: string; place_key: string; started_at: string; ended_at?: string | null };
/** The driver's start action is a proxy for an outgoing ride, not proof of boarding. */
export function airportGuideFromStartedTrip(trip: StartedTrip | null | undefined, rid: string | null, now: number): GuestAirportGuide | null {
  if (!trip || !rid || trip.reservation_id !== rid || trip.direction !== "out" || !["active", "ended"].includes(trip.status)) return null;
  const started = Date.parse(trip.started_at);
  if (!Number.isFinite(started) || started > now || now - started >= 4 * 3600_000) return null;
  if (trip.status === "ended") {
    const ended = trip.ended_at ? Date.parse(trip.ended_at) : NaN;
    if (!Number.isFinite(ended) || ended < started || ended > now) return null;
  }
  if (trip.place_key !== "kix" && trip.place_key !== "kix2") return null;
  return { terminal: trip.place_key === "kix2" ? "t2" : "t1", mode: "car", pax: null };
}
