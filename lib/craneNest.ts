/**
 * Crane Nest のシステム (別の Supabase) の「お見送りの送迎予約 + パスポート登録」を読む (サーバ専用・読むだけ)。
 *   環境変数: CRANENEST_SUPABASE_URL / CRANENEST_SUPABASE_SERVICE_KEY (無ければ何もしない)
 *   紐づけ: ① 予約つき QR の合言葉 (reservations.guest_token = transfer_requests.reservation_token)
 *           ② 無ければ「お部屋 (漢字) + 送迎の日 = チェックアウト日」
 *   お部屋: Crane Nest の名前 (春咏・夏凉・秋灯・冬宵・松・竹・梅・林・荷) の最初の漢字 ⇔ こちらのお部屋の漢字。
 *           名前を変える前の番号 (105〜109) も読めるようにする。
 */
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { guessCountry } from "@/lib/countryCode";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { toCabinRoom } from "@/lib/cabinData";
import { isSwapped } from "@/lib/roomViewCore";

const URL_ = process.env.CRANENEST_SUPABASE_URL || "";
const KEY = process.env.CRANENEST_SUPABASE_SERVICE_KEY || "";
/** ゲストがパスポート登録・送迎予約をするページ (Crane Nest のシステム) */
export const CRANENEST_APP_URL = (process.env.CRANENEST_APP_URL || "https://crane-nest-cmn2.vercel.app").replace(/\/$/, "");
export const craneNestOn = () => !!(URL_ && KEY);
let cli: SupabaseClient | null = null;
function cn(): SupabaseClient | null {
  if (!craneNestOn()) return null;
  if (!cli) cli = createClient(URL_, KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  return cli;
}

/** 予約つき QR のリンク (合言葉 = こちらの予約の guest_token) */
export const checkinLinkFor = (guestToken: string) => `${CRANENEST_APP_URL}/?r=${encodeURIComponent(guestToken)}`;

/** 名前を変える前の番号 → 漢字 */
const LEGACY: Record<string, string> = { "105": "松", "106": "竹", "107": "林", "108": "梅", "109": "荷" };
/** Crane Nest のお部屋の名前 → 漢字 1 文字 (春咏 → 春) */
export function cnRoomKanji(name: string | null | undefined): string | null {
  const s = String(name ?? "").trim(); if (!s) return null;
  if (LEGACY[s]) return LEGACY[s];
  const m = s.match(/[㐀-鿿]/); return m ? m[0] : null;
}

export interface CnDrop {
  id: string; status: string;
  date: string | null;               // 送迎の日 (YYYY-MM-DD)
  dest: string | null;               // 行き先 (関西国際空港・JR日根野駅 など)
  terminal: string | null;           // "1" | "2"
  intent: "nankai" | "airport" | null; // りんくうタウン: 南海に乗る / 空港へ
  flightAt: string | null;           // 便の時刻 (ISO)
  departAt: string | null;           // 出発したい時刻 ("HH:MM")
  pax: number; large: number; small: number; special: number;
  names: string[];                   // パスポートの名前 (代表者が先)
  nationality: string | null;        // 代表者の国籍 (パスポート登録で入力したまま。lib/countryCode.ts で国コードにする)
  linked: "token" | "room";          // どう紐づいたか
}

/** guests の行から国の手がかりを探す (列名がわからないので順に): 国籍 → 国 → 住所 (住所は lib/countryCode.ts で最後の部分から国を読む) */
const NAT_COLS = ["nationality", "nationality_code", "citizenship", "passport_country", "issuing_country", "country", "country_code", "nation"];
function nationalityOf(g: any): string | null {
  for (const k of NAT_COLS) { const v = g?.[k]; if (typeof v === "string" && v.trim()) return v.trim().slice(0, 120); }
  // 国籍の欄が無い (今の Crane Nest のパスポート登録は住所と電話だけ) → 住所の地名・文字と電話番号から推し量る (2 文字の国コード)
  { const addr = Object.keys(g ?? {}).filter((k) => /address|residence|addr/i.test(k)).map((k) => g[k]).map((v) => typeof v === "string" ? v : v && typeof v === "object" ? Object.values(v).filter((x) => typeof x === "string").join(", ") : "").join(", ");
    const cc = guessCountry(addr, g?.phone_number ?? g?.phone ?? null);
    if (cc) return cc; }
  // 住所の欄 (address / home_address など) を丸ごと渡す
  for (const k of Object.keys(g ?? {})) {
    if (!/address|residence|addr/i.test(k)) continue;
    const v = g[k];
    if (typeof v === "string" && v.trim()) return `address:${v.trim().slice(0, 300)}`;
    if (v && typeof v === "object") { const c = v.country ?? v.country_code ?? v.nation; if (typeof c === "string" && c.trim()) return c.trim(); return `address:${Object.values(v).filter((x) => typeof x === "string").join(", ").slice(0, 300)}`; }
  }
  return null;
}

const jstDate = (iso: string) => new Date(Date.parse(iso) + 9 * 3600e3).toISOString().slice(0, 10);

interface RawDrop { raw: any; drop: CnDrop }
/** Crane Nest の送迎予約を読む (送迎の日が from〜to のもの + 合言葉が tokens のもの。キャンセル以外) */
async function fetchDrops(c: SupabaseClient, from: string, to: string, tokens: string[]): Promise<RawDrop[]> {
  const [byDate, byTok] = await Promise.all([
    c.from("transfer_requests").select("*").gte("transfer_date", from).lte("transfer_date", to).neq("status", "cancelled").order("created_at", { ascending: false }),
    tokens.length ? c.from("transfer_requests").select("*").in("reservation_token", tokens).neq("status", "cancelled").order("created_at", { ascending: false }) : Promise.resolve({ data: [], error: null }),
  ]);
  const rows = new Map<string, any>();
  for (const r of [...((byTok as any).error ? [] : (byTok as any).data ?? []), ...(byDate.error ? [] : byDate.data ?? [])]) rows.set(r.id, r);
  if (!rows.size) return [];
  const list = [...rows.values()];
  const ids = list.map((r) => r.id), destIds = [...new Set(list.map((r) => r.destination_id).filter(Boolean))];
  const [dq, lq] = await Promise.all([
    destIds.length ? c.from("destinations").select("id, name").in("id", destIds) : Promise.resolve({ data: [] as any[] }),
    c.from("transfer_request_guests").select("transfer_request_id, guest_id, is_primary").in("transfer_request_id", ids),
  ]);
  const destName = new Map<string, string>(((dq as any).data ?? []).map((d: any) => [d.id, d.name]));
  const links = ((lq as any).error ? [] : (lq as any).data ?? []) as any[];
  const guestIds = [...new Set([...list.map((r) => r.guest_id), ...links.map((l) => l.guest_id)].filter(Boolean))];
  // 国籍の列名は Crane Nest のシステム次第なので、全部の列を読んで、それらしい列を使う
  const gq = guestIds.length ? await c.from("guests").select("*").in("id", guestIds) : { data: [] as any[] };
  const gRows = ((gq as any).data ?? []) as any[];
  const gName = new Map<string, string>(gRows.map((g: any) => [g.id, g.full_name]));
  const gNat = new Map<string, string | null>(gRows.map((g: any) => [g.id, nationalityOf(g)]));
  return list.map((r) => {
    const ls = links.filter((l) => l.transfer_request_id === r.id).sort((a, b) => Number(b.is_primary) - Number(a.is_primary));
    const names = [...new Set([r.guest_id, ...ls.map((l) => l.guest_id)].map((g) => gName.get(g)).filter(Boolean) as string[])];
    return { raw: r, drop: {
      id: r.id, status: String(r.status ?? "pending"), date: r.transfer_date ?? null, dest: destName.get(r.destination_id) ?? null,
      terminal: r.terminal ?? null, intent: r.rinku_route_intent === "nankai" || r.rinku_route_intent === "airport" ? r.rinku_route_intent : null,
      flightAt: r.flight_time ?? null, departAt: r.preferred_departure_time ?? null,
      pax: Number(r.passenger_count) || 1, large: Number(r.luggage_large) || 0, small: Number(r.luggage_small) || 0, special: Number(r.luggage_special) || 0,
      names, nationality: [r.guest_id, ...ls.map((l) => l.guest_id)].map((g) => gNat.get(g)).find(Boolean) ?? null, linked: "room" as const,
    } };
  });
}

type ResKey = { id: string; roomKanji: string | null; checkOut: string; token: string | null };
/** お部屋の漢字でひも付けるときの材料 (お部屋の振替を考える)
 *   keys: 予約 ID → その予約が登録に使ったかもしれない部屋の漢字 (振替中は 予約の部屋・実際の部屋 のどちらも)
 *   who:  "チェックアウト日|漢字" → その漢字を使ったかもしれない予約 ID。2 人以上なら、合言葉・名前で絞る
 *   tok / name: 予約 ID → 合言葉 / 名前 (合言葉でもうひも付いた人は候補から外す・名前で見分ける) */
type RoomHints = { keys: Map<string, string[]>; who: Map<string, string[]>; tok: Map<string, string>; name: Map<string, string>; label: Map<string, string> };
async function roomHints(dates: string[]): Promise<RoomHints | null> {
  if (!dates.length) return null;
  try {
    const lo = new Date(Date.parse(dates[0]) - 2 * 86400e3).toISOString(), hi = new Date(Date.parse(dates[dates.length - 1]) + 3 * 86400e3).toISOString();
    const q = (c: string) => supabaseAdmin.from("reservations").select(c).neq("status", "cancelled").gte("check_out", lo).lte("check_out", hi);
    let r: any = await q("id, room_id, assigned_room_id, check_out, late_checkout_at, guest_token, guest_name, entrance_name");
    if (r.error) r = await q("id, room_id, assigned_room_id, check_out, guest_token, guest_name");
    if (r.error) return null;
    const { data: rooms } = await supabaseAdmin.from("rooms").select("*");
    const k = new Map(((rooms ?? []) as any[]).map((x) => [String(x.id), toCabinRoom(x).kanji || ""]));
    const h: RoomHints = { keys: new Map(), who: new Map(), tok: new Map(), name: new Map(), label: new Map() };
    for (const x of (r.data ?? []) as any[]) {
      const id = String(x.id), phys = String(x.assigned_room_id || x.room_id || "");
      const set = new Set<string>([k.get(phys) || ""]);
      if (isSwapped(x)) set.add(k.get(String(x.room_id)) || ""); // 振替中: 予約の部屋でも登録しているかもしれない
      const ks = [...set].filter(Boolean);
      h.keys.set(id, ks);
      if (x.guest_token) h.tok.set(id, String(x.guest_token));
      const nm = String(x.entrance_name || x.guest_name || "").trim(); if (nm) h.name.set(id, nm);
      h.label.set(id, `${k.get(phys) || "?"}${isSwapped(x) ? `（振替：${k.get(String(x.room_id)) || "?"}）` : ""}`);
      const d = jstDate(x.late_checkout_at || x.check_out);
      for (const kk of ks) h.who.set(`${d}|${kk}`, [...(h.who.get(`${d}|${kk}`) ?? []), id]);
    }
    return h;
  } catch { return null; }
}
/** 名前が合うか (大文字・記号なしで、2 文字以上の語が送迎予約の名前に入っている) */
const nameHit = (resName: string | undefined, dropNames: string[]) => {
  if (!resName) return false;
  const all = dropNames.join(" ").toUpperCase().replace(/[^\p{L}\p{N} ]/gu, " ");
  return resName.toUpperCase().replace(/[^\p{L}\p{N} ]/gu, " ").split(/\s+/).some((w) => w.length >= 2 && all.includes(w));
};
/** 部屋の漢字で送迎予約 x をひも付けてよい予約 (1 人に決まらなければ null)。候補 = その日その漢字を使ったかもしれない予約 − 合言葉でもうひも付いた予約 → 名前で絞る */
function roomCandidate(x: RawDrop, hints: RoomHints, tokLinked: Set<string>): { pick: string | null; cands: string[] } {
  const kk = cnRoomKanji(x.raw.room_number);
  if (!kk || !x.raw.transfer_date) return { pick: null, cands: [] };
  const cands = (hints.who.get(`${x.raw.transfer_date}|${kk}`) ?? []).filter((id) => !tokLinked.has(id));
  if (cands.length === 1) return { pick: cands[0], cands };
  const byName = cands.filter((id) => nameHit(hints.name.get(id), x.drop.names));
  return { pick: byName.length === 1 ? byName[0] : null, cands };
}

/** 送迎予約 ⇔ こちらの予約 (① 合言葉 ② お部屋の漢字 + チェックアウト日)。返り値: 予約 ID → 送迎予約
 *   ② は、同じ日に同じ部屋の漢字を使ったかもしれない予約が 2 つ以上あると (振替で「春」が 2 人いるなど)、取り違えないように ひも付けない */
function matchDrops(rs: ResKey[], list: RawDrop[], hints: RoomHints | null = null): Record<string, CnDrop> {
  const out: Record<string, CnDrop> = {};
  const used = new Set<string>();
  for (const r of rs) {
    if (!r.token) continue;
    const hit = list.find((x) => x.raw.reservation_token && x.raw.reservation_token === r.token);
    if (hit) { out[r.id] = { ...hit.drop, linked: "token" }; used.add(hit.raw.id); }
  }
  // 合言葉でもうひも付いた予約 (この一覧に無い予約も: 送迎予約の合言葉 = 予約の合言葉)
  const dropToks = new Set(list.map((x) => x.raw.reservation_token).filter(Boolean) as string[]);
  const tokLinked = new Set<string>();
  if (hints) for (const [id, tk] of hints.tok) if (dropToks.has(tk)) tokLinked.add(id);
  for (const r of rs) if (out[r.id]) tokLinked.add(r.id);
  for (const r of rs) {
    if (out[r.id]) continue;
    const d = jstDate(r.checkOut);
    const hit = list.find((x) => {
      if (used.has(x.raw.id) || x.raw.reservation_token || x.raw.transfer_date !== d) return false;
      if (hints) return roomCandidate(x, hints, tokLinked).pick === r.id;
      return !!r.roomKanji && cnRoomKanji(x.raw.room_number) === r.roomKanji; // 材料が読めないときは今までどおり
    });
    if (hit) { out[r.id] = { ...hit.drop, linked: "room" }; used.add(hit.raw.id); }
  }
  return out;
}

/**
 * こちらの予約に Crane Nest の送迎予約を紐づけて返す (予約 ID → 送迎予約)。
 *   rs: { id, roomKanji, checkOut, token } の配列。設定が無い・読めないときは空。
 */
export async function loadCraneNestDrops(rs: ResKey[]): Promise<Record<string, CnDrop>> {
  const c = cn(); if (!c || !rs.length) return {};
  try {
    const dates = rs.map((r) => jstDate(r.checkOut)).sort();
    const from = new Date(Date.parse(dates[0]) - 86400e3).toISOString().slice(0, 10), to = dates[dates.length - 1];
    const [list, hints] = await Promise.all([fetchDrops(c, from, to, rs.map((r) => r.token).filter(Boolean) as string[]), roomHints(dates)]);
    return matchDrops(rs, list, hints);
  } catch { return {}; }
}

export interface CnReportRow {
  drop: CnDrop; roomName: string; createdAt: string | null; hasToken: boolean;
  /** 部屋の名前だけでは決められなかったとき: 候補の予約 (画面で選んでひも付ける) */
  cands?: { id: string; guest: string | null; room: string }[];
  res: { id: string; guest: string | null; room: string; checkIn: string; checkOut: string } | null;
  /** 紐づかなかった理由 */
  why: string | null;
}
/** 確認用: Crane Nest に登録されたお見送り送迎予約の一覧と、どの予約に紐づいたか */
export async function craneNestReport(res: (ResKey & { guest: string | null; room: string; checkIn: string })[], from: string, to: string): Promise<{ on: boolean; error: string | null; rows: CnReportRow[] }> {
  const c = cn(); if (!c) return { on: false, error: null, rows: [] };
  try {
    const ds = res.map((r) => jstDate(r.checkOut)).sort();
    const [list, hints] = await Promise.all([fetchDrops(c, from, to, res.map((r) => r.token).filter(Boolean) as string[]), roomHints(ds)]);
    const m = matchDrops(res, list, hints);
    const dropToks = new Set(list.map((x) => x.raw.reservation_token).filter(Boolean) as string[]);
    const tokLinked = new Set<string>(hints ? [...hints.tok].filter(([, tk]) => dropToks.has(tk)).map(([id]) => id) : []);
    const byDrop = new Map<string, (typeof res)[number]>();
    for (const r of res) if (m[r.id]) byDrop.set(m[r.id].id, r);
    const rows: CnReportRow[] = list.map(({ raw, drop }) => {
      const r = byDrop.get(drop.id);
      let why: string | null = null;
      if (!r) {
        const k = cnRoomKanji(raw.room_number);
        if (raw.reservation_token) why = "合言葉に合う予約がありません（期間外・キャンセル）";
        else if (!k) why = `お部屋「${raw.room_number}」がわかりません`;
        else if (hints && roomCandidate({ raw, drop }, hints, tokLinked).cands.length > 1) why = `${raw.transfer_date} に「${k}」の予約が 2 つあり（振替など）、どちらの送迎か決められません。下で選んでください`;
        else why = `${raw.transfer_date} にチェックアウトする「${k}」の予約がありません`;
      }
      const linked = r ? m[r.id] : drop;
      const cands = !r && !raw.reservation_token && hints ? roomCandidate({ raw, drop }, hints, tokLinked).cands
        .map((id) => ({ id, guest: hints.name.get(id) ?? null, room: hints.label.get(id) ?? "?" })) : undefined;
      return { drop: linked, roomName: String(raw.room_number ?? ""), createdAt: raw.created_at ?? null, hasToken: !!raw.reservation_token, ...(cands && cands.length ? { cands } : {}),
        res: r ? { id: r.id, guest: r.guest, room: r.room, checkIn: r.checkIn, checkOut: r.checkOut } : null, why };
    }).sort((a, b) => String(b.drop.date).localeCompare(String(a.drop.date)));
    return { on: true, error: null, rows };
  } catch (e) { return { on: true, error: String((e as Error)?.message || e), rows: [] }; }
}

/**
 * 送迎予約 (dropId) のゲストのパスポート写真 (代表者が先)。5 分だけ見られるリンクにして返す。
 *   写真は Crane Nest のシステムの Storage (passport-photos)。ページには埋め込まず、ボタンを押したときだけ読む。
 */
export async function craneNestPassportPhotos(dropId: string): Promise<{ on: boolean; photos: { name: string; url: string }[] }> {
  const c = cn(); if (!c) return { on: false, photos: [] };
  if (!/^[0-9a-f-]{36}$/i.test(dropId)) return { on: true, photos: [] };
  const [tq, lq] = await Promise.all([
    c.from("transfer_requests").select("id, guest_id").eq("id", dropId).maybeSingle(),
    c.from("transfer_request_guests").select("guest_id, is_primary").eq("transfer_request_id", dropId),
  ]);
  if (!(tq as any).data) return { on: true, photos: [] };
  const links = (((lq as any).error ? [] : (lq as any).data) ?? []) as any[];
  links.sort((a, b) => Number(b.is_primary) - Number(a.is_primary));
  const ids = [...new Set([(tq as any).data.guest_id, ...links.map((l) => l.guest_id)].filter(Boolean))] as string[];
  if (!ids.length) return { on: true, photos: [] };
  const { data: gs } = await c.from("guests").select("id, full_name, passport_image_url").in("id", ids);
  const byId = new Map<string, any>(((gs ?? []) as any[]).map((g) => [g.id, g]));
  const photos: { name: string; url: string }[] = [];
  for (const id of ids) {
    const g = byId.get(id); const raw = String(g?.passport_image_url || ""); if (!raw) continue;
    // 公開 URL / パスのどちらでも: passport-photos の中のパスを取り出して、期限つきのリンクにする
    const m = raw.match(/\/passport-photos\/([^?#]+)/); const path = m ? decodeURIComponent(m[1]) : /^https?:/.test(raw) ? null : raw.replace(/^\/+/, "");
    let url: string | null = null;
    if (path) { const s = await c.storage.from("passport-photos").createSignedUrl(path, 300); url = s.data?.signedUrl ?? null; }
    if (!url && /^https?:/.test(raw)) url = raw;
    if (url) photos.push({ name: String(g.full_name || ""), url });
  }
  return { on: true, photos };
}


/** 予約ごとのパスポート登録人数 (合言葉 = こちらの予約の guest_token)。便槽の計算に使う。
 *  同じ予約で何回か登録していれば、いちばん多い人数を使う。読めなければ空 */
export async function passportCountsByToken(tokens: string[]): Promise<Record<string, number>> {
  const c = cn(); const out: Record<string, number> = {};
  if (!c || !tokens.length) return out;
  try {
    const { data: reqs } = await c.from("transfer_requests").select("id, reservation_token").in("reservation_token", tokens).neq("status", "cancelled");
    const list = (reqs ?? []) as { id: string; reservation_token: string }[];
    if (!list.length) return out;
    const { data: links } = await c.from("transfer_request_guests").select("transfer_request_id, guest_id").in("transfer_request_id", list.map((r) => r.id));
    const per = new Map<string, Set<string>>();
    for (const l of (links ?? []) as { transfer_request_id: string; guest_id: string }[]) {
      if (!per.has(l.transfer_request_id)) per.set(l.transfer_request_id, new Set());
      per.get(l.transfer_request_id)!.add(l.guest_id);
    }
    for (const r of list) { const n = per.get(r.id)?.size ?? 0; if (n > (out[r.reservation_token] ?? 0)) out[r.reservation_token] = n; }
  } catch { /* 読めなければ仮の人数 */ }
  return out;
}

/** 1 つの予約 (合言葉) で登録した人 (パスポートの人 + 「自分のパスポートがない赤ちゃん・お子さま」)。
 *  同じパスポート番号の人は 1 人 (guests はパスポート番号で 1 行)。赤ちゃんは 名前 + 生年月日 で 1 人。
 *  赤ちゃんの表 (transfer_request_infants) がまだ無ければ、パスポートの人だけ。読めなければ null */
export interface PartyPerson { name: string; kind: "passport" | "infant"; parent?: string | null }
export async function partyPeopleByToken(token: string): Promise<PartyPerson[] | null> {
  const c = cn(); if (!c || !token) return null;
  try {
    const { data: reqs, error } = await c.from("transfer_requests").select("id, guest_id, created_at").eq("reservation_token", token).neq("status", "cancelled").order("created_at", { ascending: true });
    if (error) return null;
    const list = (reqs ?? []) as { id: string; guest_id: string | null }[];
    const ids = list.map((r) => r.id);
    const [lq, iq] = await Promise.all([
      ids.length ? c.from("transfer_request_guests").select("transfer_request_id, guest_id, is_primary, created_at").in("transfer_request_id", ids) : Promise.resolve({ data: [] as any[], error: null }),
      c.from("transfer_request_infants").select("full_name, birthdate, parent_name, created_at").eq("reservation_token", token).order("created_at", { ascending: true }),
    ]);
    const links = (((lq as any).error ? [] : (lq as any).data) ?? []) as any[];
    const order: string[] = [];
    for (const r of list) {
      const ls = links.filter((l) => l.transfer_request_id === r.id).sort((a, b) => Number(b.is_primary) - Number(a.is_primary) || String(a.created_at).localeCompare(String(b.created_at)));
      for (const g of [r.guest_id, ...ls.map((l) => l.guest_id)]) if (g && !order.includes(g)) order.push(g);
    }
    const gq = order.length ? await c.from("guests").select("id, full_name").in("id", order) : { data: [] as any[] };
    const nm = new Map<string, string>((((gq as any).data ?? []) as any[]).map((g) => [g.id, String(g.full_name ?? "").trim()]));
    const out: PartyPerson[] = order.map((g) => ({ name: nm.get(g) || "?", kind: "passport" as const }));
    const seen = new Set<string>();
    for (const b of ((((iq as any).error ? [] : (iq as any).data) ?? []) as any[])) {
      const name = String(b.full_name ?? "").trim(); if (!name) continue;
      const k = `${name.toLowerCase().replace(/\s+/g, " ")}|${b.birthdate ?? ""}`;
      if (seen.has(k)) continue; seen.add(k);
      out.push({ name, kind: "infant", parent: b.parent_name ? String(b.parent_name) : null });
    }
    return out;
  } catch { return null; }
}

/** 手でひも付ける: Crane Nest の送迎予約 (dropId) に、こちらの予約の合言葉を書き込む (以後は合言葉で確実にひも付く)。
 *   合言葉がもう入っている送迎予約は変えない */
export async function linkDropToReservation(dropId: string, guestToken: string): Promise<boolean> {
  const c = cn(); if (!c || !dropId || !guestToken) return false;
  try {
    const { data, error } = await c.from("transfer_requests").update({ reservation_token: guestToken }).eq("id", dropId).is("reservation_token", null).select("id");
    return !error && !!(data ?? []).length;
  } catch { return false; }
}
