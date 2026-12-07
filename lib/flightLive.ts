/**
 * 飛行機の「今どこ」(ADS-B)。サーバ専用。便名 (CI152) → コールサイン (CAL152) にして、adsb.fi → airplanes.live の順に探す。
 *   無料で使えるが、受信機の無い海の上などでは見えないことがある (そのときは「見えない」と返す)。
 *   到着見込み・ターミナルは lib/flight.ts (AeroDataBox) の「確認」で。こちらは位置だけ (回数は数えない)。
 */
const KIX: [number, number] = [34.4347, 135.2441];
/** 航空会社の 2 文字 → ICAO の 3 文字 (コールサインはこちら)。関空によく来る会社 */
const ICAO: Record<string, string> = {
  CI: "CAL", BR: "EVA", IT: "TTW", JX: "SJX", CX: "CPA", UO: "HKE", HX: "CRK", HB: "HGB", MM: "APJ", GK: "JJP", IJ: "SJO", JL: "JAL", NH: "ANA", NU: "JTA",
  KE: "KAL", OZ: "AAR", "7C": "JJA", LJ: "JNA", TW: "TWB", BX: "ABL", ZE: "ESR", RS: "ASV", RF: "EOK", YP: "APZ",
  MU: "CES", FM: "CSH", CZ: "CSN", CA: "CCA", HU: "CHH", HO: "DKH", "9C": "CQH", MF: "CXA", "3U": "CSC", SC: "CDG", ZH: "CSZ", GJ: "CDC", KN: "CUA", JD: "CBJ", PN: "CHB", DR: "RLH",
  NX: "AMU", VN: "HVN", VJ: "VJC", QH: "BAV", PR: "PAL", "5J": "CEB", Z2: "APG", TG: "THA", XJ: "TAX", TR: "TGW", SQ: "SIA", MH: "MAS", AK: "AXM", D7: "XAX", FD: "AIQ", OD: "MXD",
  QF: "QFA", JQ: "JST", UA: "UAL", DL: "DAL", AA: "AAL", HA: "HAL", AC: "ACA", EK: "UAE", QR: "QTR", EY: "ETD", TK: "THY", AF: "AFR", KL: "KLM", LH: "DLH", BA: "BAW", AY: "FIN", OM: "MGL",
  "6E": "IGO", AI: "AIC", GA: "GIA", "7G": "SFJ", BC: "SKY", "6J": "SNJ", "9W": "JAI",
};
/** よく来る航空会社の 2 文字か (メッセージから便名を探すとき用) */
export const knownAirline = (code: string) => code in ICAO;
export function toCallsign(no: string): string {
  const s = no.normalize("NFKC").toUpperCase().replace(/[^A-Z0-9]/g, "");
  const m = s.match(/^([A-Z0-9]{2})0*(\d{1,4}[A-Z]?)$/);
  return m && ICAO[m[1]] ? ICAO[m[1]] + m[2] : s;
}
const rad = (x: number) => (x * Math.PI) / 180;
export const kmBetween = (a: [number, number], b: [number, number]) => {
  const dl = rad(b[0] - a[0]), dn = rad(b[1] - a[1]);
  const h = Math.sin(dl / 2) ** 2 + Math.cos(rad(a[0])) * Math.cos(rad(b[0])) * Math.sin(dn / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
};
const bearing = (a: [number, number], b: [number, number]) => {
  const y = Math.sin(rad(b[1] - a[1])) * Math.cos(rad(b[0])), x = Math.cos(rad(a[0])) * Math.sin(rad(b[0])) - Math.sin(rad(a[0])) * Math.cos(rad(b[0])) * Math.cos(rad(b[1] - a[1]));
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
};
/** 「どこの上か」の目安にする場所 (いちばん近いところ) */
export const LIVE_PLACES: Record<string, [number, number]> = {
  kix: KIX, tokyo: [35.55, 139.78], nagoya: [34.86, 136.81], fukuoka: [33.59, 130.45], okinawa: [26.2, 127.65], sapporo: [42.78, 141.69], kagoshima: [31.8, 130.72],
  seoul: [37.46, 126.44], busan: [35.18, 128.94], jeju: [33.51, 126.49], shanghai: [31.14, 121.81], beijing: [40.08, 116.58], qingdao: [36.36, 120.09], dalian: [38.97, 121.54],
  taipei: [25.08, 121.23], kaohsiung: [22.58, 120.35], hongkong: [22.31, 113.91], guangzhou: [23.39, 113.3], xiamen: [24.54, 118.13], manila: [14.51, 121.02], bangkok: [13.69, 100.75],
  hanoi: [21.22, 105.81], hcmc: [10.82, 106.66], singapore: [1.36, 103.99], kualalumpur: [2.74, 101.7], guam: [13.48, 144.8], honolulu: [21.32, -157.92], vladivostok: [43.4, 132.15],
};
export interface LiveFlight {
  found: boolean; cs: string; src?: string;
  lat?: number; lon?: number; altFt?: number | null; ground?: boolean; gsKt?: number | null; track?: number | null; vrate?: number | null;
  type?: string | null; reg?: string | null; seenSec?: number | null;
  distKm?: number; etaMin?: number | null;
  /** 目安の場所: 場所のキー・その場所から見た向き (8 方位)・距離 */
  near?: { k: string; dir: string; km: number };
  phase?: "cruise" | "descent" | "approach" | "landed" | "ground" | "climb";
  /** 出発地・行き先 (hexdb.io の "RCTP-RJBB" の形。わかれば) */
  route?: string | null;
  /** 関空のまわり (約 220 km) のほかの飛行機 (ARRIVAL RADAR に出す・滑走路の判定に使う) */
  traffic?: { cs: string; ll: [number, number]; altFt: number | "ground"; gsKt: number; trk: number; vs?: number | null }[];
}
const routeCache = new Map<string, { at: number; v: string | null }>();
/** 便の出発地・行き先 (hexdb.io)。6 時間覚えておく */
export async function routeOf(cs: string): Promise<string | null> {
  const c = routeCache.get(cs); if (c && Date.now() - c.at < 6 * 3600e3) return c.v;
  let v: string | null = null;
  try {
    const ctl = new AbortController(); const to = setTimeout(() => ctl.abort(), 5000);
    const r = await fetch(`https://hexdb.io/callsign-route?callsign=${encodeURIComponent(cs)}`, { cache: "no-store", signal: ctl.signal }); clearTimeout(to);
    if (r.ok) { const t = (await r.text()).trim(); if (/^[A-Z]{4}(-[A-Z]{4})+$/.test(t)) v = t; }
  } catch { /* わからなければ無し */ }
  routeCache.set(cs, { at: Date.now(), v }); return v;
}
let trafficCache: { at: number; v: NonNullable<LiveFlight["traffic"]> } | null = null;
/** 関空のまわりの飛行機 (20 秒はまとめて同じ答え) */
export async function kixTraffic(): Promise<NonNullable<LiveFlight["traffic"]>> {
  if (trafficCache && Date.now() - trafficCache.at < 20000) return trafficCache.v;
  for (const url of [`https://opendata.adsb.fi/api/v2/lat/${KIX[0]}/lon/${KIX[1]}/dist/120`, `https://api.airplanes.live/v2/point/${KIX[0]}/${KIX[1]}/120`]) {
    const ac = await one(url); if (!ac) continue;
    const v = ac.filter((a) => a.lat != null && a.lon != null && (a.flight || "").trim()).slice(0, 60).map((a) => ({
      cs: String(a.flight).trim(), ll: [a.lat, a.lon] as [number, number], altFt: a.alt_baro === "ground" ? "ground" as const : typeof a.alt_baro === "number" ? a.alt_baro : 0, gsKt: typeof a.gs === "number" ? a.gs : 0, trk: typeof a.track === "number" ? a.track : 0, vs: typeof a.baro_rate === "number" ? a.baro_rate : typeof a.geom_rate === "number" ? a.geom_rate : null,
    }));
    trafficCache = { at: Date.now(), v }; return v;
  }
  return [];
}
const DIRS = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];
const cache = new Map<string, { at: number; v: LiveFlight }>();

async function one(url: string): Promise<any[] | null> {
  try {
    const ctl = new AbortController(); const to = setTimeout(() => ctl.abort(), 7000);
    const r = await fetch(url, { cache: "no-store", signal: ctl.signal, headers: { "user-agent": "CraneNest-driver/1.0" } });
    clearTimeout(to);
    if (!r.ok) return null;
    const j = await r.json(); return (j.ac || j.aircraft || []) as any[];
  } catch { return null; }
}

export async function fetchLive(no: string, withTraffic = false): Promise<LiveFlight> {
  const v = await fetchPos(no);
  if (!v.found) return v;
  const [route, traffic] = await Promise.all([routeOf(v.cs), withTraffic && (v.distKm ?? 9999) < 600 ? kixTraffic() : Promise.resolve(undefined)]);
  return { ...v, route, traffic };
}
async function fetchPos(no: string): Promise<LiveFlight> {
  const cs = toCallsign(no);
  if (!/^[A-Z0-9]{3,8}$/.test(cs)) return { found: false, cs };
  const c = cache.get(cs); if (c && Date.now() - c.at < 15000) return c.v;
  const SRC: [string, string][] = [["adsb.fi", `https://opendata.adsb.fi/api/v2/callsign/${cs}`], ["airplanes.live", `https://api.airplanes.live/v2/callsign/${cs}`]];
  let v: LiveFlight = { found: false, cs };
  for (const [name, url] of SRC) {
    const ac = await one(url); if (!ac) continue;
    const a = ac.find((x) => x.lat != null && x.lon != null); if (!a) { v = { found: false, cs, src: name }; continue; }
    const ll: [number, number] = [a.lat, a.lon];
    const ground = a.alt_baro === "ground";
    const altFt = ground ? 0 : typeof a.alt_baro === "number" ? a.alt_baro : typeof a.alt_geom === "number" ? a.alt_geom : null;
    const gsKt = typeof a.gs === "number" ? a.gs : null, vrate = typeof a.baro_rate === "number" ? a.baro_rate : typeof a.geom_rate === "number" ? a.geom_rate : null;
    const distKm = kmBetween(ll, KIX);
    // いちばん近い目安の場所 (関空から 150km 以内なら関空から)
    let nk = "kix", nd = distKm;
    if (distKm > 150) for (const [k, p] of Object.entries(LIVE_PLACES)) { const d = kmBetween(ll, p); if (d < nd) { nd = d; nk = k; } }
    const dir = DIRS[Math.round(bearing(LIVE_PLACES[nk], ll) / 45) % 8];
    const phase: LiveFlight["phase"] = ground ? (distKm < 6 ? "landed" : "ground") : altFt != null && altFt < 4000 && distKm < 40 ? "approach" : vrate != null && vrate < -500 ? "descent" : vrate != null && vrate > 500 ? "climb" : "cruise";
    // 着陸まで (目安): 距離 ÷ 速さ + 降りていく分の余裕
    const kmh = Math.max((gsKt ?? 450) * 1.852, 300);
    const etaMin = ground ? null : Math.round((distKm / kmh) * 60 + (distKm > 250 ? 14 : distKm > 60 ? 8 : 3));
    v = { found: true, cs, src: name, lat: a.lat, lon: a.lon, altFt, ground, gsKt, track: typeof a.track === "number" ? a.track : null, vrate, type: a.t ?? null, reg: a.r ?? null,
      seenSec: typeof a.seen_pos === "number" ? Math.round(a.seen_pos) : typeof a.seen === "number" ? Math.round(a.seen) : null,
      distKm: Math.round(distKm), etaMin, near: { k: nk, dir, km: Math.round(nd) }, phase };
    break;
  }
  cache.set(cs, { at: Date.now(), v });
  return v;
}

/** 関空のまわりの便の一覧 (送迎画面の「関空のまわり」)。近い順・出発地/行き先つき (近い 25 機まで) */
export interface NearFlight { cs: string; distKm: number; altFt: number | "ground"; gsKt: number; trk: number; route: string | null }
export async function kixNear(): Promise<NearFlight[]> {
  const tr = await kixTraffic();
  const list = tr.map((a) => ({ ...a, distKm: Math.round(kmBetween(a.ll, KIX)) })).sort((a, b) => a.distKm - b.distKm).slice(0, 25);
  const routes = await Promise.all(list.map((a) => routeOf(a.cs)));
  return list.map((a, i) => ({ cs: a.cs, distKm: a.distKm, altFt: a.altFt, gsKt: Math.round(a.gsKt), trk: Math.round(a.trk), route: routes[i] }));
}
