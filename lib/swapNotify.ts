/**
 * お部屋の振替のお知らせ (WxPusher。driverRunner から 1〜2 分ごと。サーバー専用)
 *   ① ダブルブッキング: 同じ部屋に日にちが重なる予約が見つかったら 1 回 (空いている同じ間取りの部屋も)
 *   ② 看板を付ける: 「予約の部屋として案内」の振替で、入る日の朝 9 時から (あとで振り替えたら、そのとき)
 *   ③ 看板を戻す: その予約がチェックアウトしたら (24 時間以内)
 *   送り先は管理画面の「スマホへのお知らせ」で「送迎」か「自動」にチェックした人。同じお知らせは 2 回送らない (notify_log)
 */
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { sendWxPusher } from "@/lib/wxpusher";
import { claimNotify, recipientsFor, unclaimNotify, type Recipient } from "@/lib/notifyRecipients";
import { toCabinRoom } from "@/lib/cabinData";
import { isMissingColumn } from "@/lib/stayTimes";
import { craneNestOn, craneNestReport } from "@/lib/craneNest";
import { isSwapped, showsBooked, SAME_LAYOUT, SIZE_GROUP } from "@/lib/roomViewCore";

type L = "ja" | "zh";
const JST = 9 * 3600e3;
const day = (ms: number) => new Date(ms + JST).toISOString().slice(0, 10);
const md = (iso: string) => { const d = new Date(Date.parse(iso) + JST); return `${d.getUTCMonth() + 1}/${d.getUTCDate()}`; };
const site = () => { const h = process.env.VERCEL_PROJECT_PRODUCTION_URL; return h ? `https://${h.replace(/^https?:\/\//, "").replace(/\/$/, "")}` : null; };

async function send(rs: Recipient[], key: string, title: (l: L) => string, body: (l: L) => string[]): Promise<boolean> {
  if (!(await claimNotify(key))) return false;
  const url = site() ? `${site()}/admin` : undefined;
  let ok = false;
  for (const l of ["ja", "zh"] as L[]) {
    const uids = rs.filter((r) => r.lang === l).map((r) => r.uid); if (!uids.length) continue;
    const res = await sendWxPusher({ title: title(l), content: [title(l), "", ...body(l)].join("\n"), uids: uids.join(","), url }).catch(() => ({ ok: false }));
    ok ||= res.ok;
  }
  if (!ok) await unclaimNotify(key);
  return ok;
}

export async function runSwapNotify(nowMs = Date.now()): Promise<number> {
  const [a, b] = await Promise.all([recipientsFor("trip").catch(() => null), recipientsFor("auto").catch(() => null)]);
  const seen = new Set<string>(); const rs = [...(a ?? []), ...(b ?? [])].filter((r) => !seen.has(r.uid) && !!seen.add(r.uid));
  if (!rs.length) return 0;
  const cols = "id, room_id, assigned_room_id, guest_name, entrance_name, check_in, check_out, status, guest_token";
  const q = (c: string) => supabaseAdmin.from("reservations").select(c).neq("status", "cancelled")
    .lt("check_in", new Date(nowMs + 14 * 86400e3).toISOString()).gt("check_out", new Date(nowMs - 86400e3).toISOString());
  let r: any = await q(cols + ", assigned_view, guest_checkout_at");
  if (r.error && isMissingColumn(r.error)) r = await q(cols + ", guest_checkout_at");
  if (r.error && isMissingColumn(r.error)) r = await q(cols);
  const res = ((r.data ?? []) as any[]);
  const { data: roomRows } = await supabaseAdmin.from("rooms").select("*").eq("is_active", true);
  const rooms = new Map(((roomRows ?? []) as any[]).map((x) => [String(x.id), { kanji: toCabinRoom(x).kanji || String(x.display_name || ""), b: String(x.building || "Crane Nest") }]));
  const nm = (id: string | null | undefined) => rooms.get(String(id || ""))?.kanji ?? "?";
  const bj = (id: string | null | undefined, l: L) => { const b = rooms.get(String(id || ""))?.b ?? "Crane Nest"; return b === "Crane Nest 2" ? (l === "ja" ? "鶴屋2" : "鹤屋2") : b; };
  const eff = (x: any) => String(x.assigned_room_id || x.room_id || "");
  const guest = (x: any) => String(x.entrance_name || x.guest_name || "").trim() || "ゲスト";
  const ended = (x: any) => (x.guest_checkout_at && Date.parse(x.guest_checkout_at) <= nowMs) || Date.parse(x.check_out) <= nowMs;
  const overl = (x: any, y: any) => Date.parse(x.check_in) < Date.parse(y.check_out) && Date.parse(y.check_in) < Date.parse(x.check_out);
  let n = 0;

  // ① ダブルブッキング
  const live = res.filter((x) => x.status === "active" && !ended(x));
  for (let i = 0; i < live.length; i++) for (let j = i + 1; j < live.length; j++) {
    const x = live[i], y = live[j];
    if (eff(x) !== eff(y) || !overl(x, y)) continue;
    const mv = Date.parse(x.check_in) <= Date.parse(y.check_in) ? y : x, st = mv === x ? y : x;
    // 空いている部屋: 同じ間取り → 同じ広さ の順
    const k = nm(eff(mv)), isFree = (id: string) => id !== eff(mv) && !live.some((z) => z.id !== mv.id && eff(z) === id && overl(z, mv));
    const ents = [...rooms.entries()];
    const free = ents.find(([id, v]) => SAME_LAYOUT[k] === v.kanji && isFree(id))?.[0] ?? ents.find(([id, v]) => SIZE_GROUP[k] && SIZE_GROUP[k] === SIZE_GROUP[v.kanji] && isFree(id))?.[0] ?? null;
    const key = `swapdup:${[x.id, y.id].sort().join(":")}:${eff(mv)}`;
    if (await send(rs, key,
      (l) => l === "ja" ? `⚠ ダブルブッキング：${k}` : `⚠ 重复预订：${k}`,
      (l) => [
        l === "ja" ? `${k}（${bj(eff(mv), l)}）に日にちが重なる予約が 2 件あります。` : `${k}（${bj(eff(mv), l)}）有 2 个日期重叠的预订。`,
        `・${guest(st)} ${md(st.check_in)}〜${md(st.check_out)}`, `・${guest(mv)} ${md(mv.check_in)}〜${md(mv.check_out)}`,
        ...(free ? [l === "ja" ? `空いている部屋（${SAME_LAYOUT[k] === nm(free) ? "同じ間取り" : "同じ広さ"}）：${nm(free)}（${bj(free, l)}）` : `空着的房间（${SAME_LAYOUT[k] === nm(free) ? "同格局" : "同大小"}）：${nm(free)}（${bj(free, l)}）`] : []),
        l === "ja" ? "管理画面の「部屋を変える」で振り替えてください。" : "请在管理页面用「部屋を変える」换房。",
      ])) n++;
  }

  // ②③ 看板の付け替え (予約の部屋として案内している振替だけ)
  const hr = new Date(nowMs + JST).getUTCHours();
  for (const x of res) {
    if (!isSwapped(x) || !showsBooked(x) || x.status === "cancelled") continue;
    const bk = nm(x.room_id), to = nm(x.assigned_room_id);
    if (!ended(x)) {
      const inDay = day(Date.parse(x.check_in)), today = day(nowMs);
      if (inDay > today || (inDay === today && hr < 9)) continue; // 入る日の朝 9 時から
      // その部屋の前のお客さんがまだいる (チェックアウト前) なら、出てから知らせる
      if (res.some((y) => y.id !== x.id && y.status !== "cancelled" && eff(y) === eff(x) && Date.parse(y.check_in) < Date.parse(x.check_in) && !ended(y))) continue;
      if (await send(rs, `swapsign:${x.id}:${x.assigned_room_id}`,
        (l) => l === "ja" ? `🪧 看板の付け替え：${to} → 「${bk}」` : `🪧 换牌子：${to} → 「${bk}」`,
        (l) => [l === "ja" ? `${guest(x)}（${md(x.check_in)}〜${md(x.check_out)}）が ${bj(x.assigned_room_id, l)} の「${to}」に泊まります。` : `${guest(x)}（${md(x.check_in)}〜${md(x.check_out)}）住在${bj(x.assigned_room_id, l)}的「${to}」。`,
          l === "ja" ? `「${to}」のドアに「${bk}」の看板を付けてください。` : `请把「${to}」门上的牌子换成「${bk}」。`])) n++;
    } else {
      const endAt = x.guest_checkout_at && Date.parse(x.guest_checkout_at) <= nowMs ? Date.parse(x.guest_checkout_at) : Date.parse(x.check_out);
      if (nowMs - endAt > 24 * 3600e3) continue;
      // 次にこの部屋に入るお客さんも同じ看板 (同じ予約の部屋として案内) なら、戻さなくてよい
      if (res.some((y) => y.id !== x.id && y.status !== "cancelled" && eff(y) === eff(x) && showsBooked(y) && String(y.room_id) === String(x.room_id) && !ended(y) && Date.parse(y.check_in) - endAt < 24 * 3600e3)) continue;
      if (await send(rs, `swapunsign:${x.id}:${x.assigned_room_id}`,
        (l) => l === "ja" ? `🪧 看板を戻す：「${to}」` : `🪧 换回牌子：「${to}」`,
        (l) => [l === "ja" ? `${guest(x)} がチェックアウトしました。` : `${guest(x)} 已退房。`,
          l === "ja" ? `「${to}」のドアの看板を「${to}」に戻してください。` : `请把「${to}」门上的牌子换回「${to}」。`])) n++;
    }
  }
  // ④ お見送りの送迎予約が、部屋の名前だけでは誰のものか決められない (振替で同じ部屋名が 2 人など) → 選んでもらう
  try {
    const soon = res.filter((x) => x.status === "active" && Date.parse(x.check_out) > nowMs && Date.parse(x.check_out) < nowMs + 3 * 86400e3);
    if (craneNestOn() && soon.some((x) => isSwapped(x))) {
      const rr = soon.map((x) => ({ id: String(x.id), roomKanji: nm(eff(x)), checkOut: String(x.check_out), token: x.guest_token ? String(x.guest_token) : null, guest: guest(x), room: nm(eff(x)), checkIn: String(x.check_in) }));
      const today = day(nowMs), to = day(nowMs + 3 * 86400e3);
      const rep = await craneNestReport(rr, today, to);
      for (const row of rep.rows) {
        if (row.res || !row.cands || row.cands.length < 2 || !row.drop.date || row.drop.date < today) continue;
        const who = row.cands.map((c) => `${c.room}（${c.guest ?? "ゲスト"}）`).join(" / ");
        if (await send(rs, `swapdrop:${row.drop.id}`,
          (l) => l === "ja" ? `⚠ 送迎予約の確認：「${row.roomName}」` : `⚠ 请确认送机预约：「${row.roomName}」`,
          (l) => [l === "ja" ? `${row.drop.date} の送迎予約（${row.drop.names.join(" / ") || "名前なし"}）が、どの予約のものか決められません。` : `${row.drop.date} 的送机预约（${row.drop.names.join(" / ") || "无名字"}）无法判断属于哪个预约。`,
            l === "ja" ? `候補：${who}` : `候选：${who}`,
            l === "ja" ? "「Crane Nest の登録ゲスト」の画面で選んでください。" : "请在「Crane Nest 登记的客人」页面选择。"])) n++;
      }
    }
  } catch (e) { console.error("swapdrop", e); }
  return n;
}

/** 振替を取り消した・別の部屋に変えたとき: 前の部屋にもう看板を付けていたら (付ける知らせを送っていたら)、すぐ「戻す」を知らせる */
export async function notifySignBack(rid: string, prevRoomId: string, bookedRoomId: string): Promise<void> {
  try {
    const { data: sent } = await supabaseAdmin.from("notify_log").select("key").eq("key", `swapsign:${rid}:${prevRoomId}`).maybeSingle();
    if (!sent) return; // まだ付けていない
    const [a, b] = await Promise.all([recipientsFor("trip").catch(() => null), recipientsFor("auto").catch(() => null)]);
    const seen = new Set<string>(); const rs = [...(a ?? []), ...(b ?? [])].filter((r) => !seen.has(r.uid) && !!seen.add(r.uid));
    if (!rs.length) return;
    const { data: rows } = await supabaseAdmin.from("rooms").select("*").in("id", [prevRoomId, bookedRoomId]);
    const k = (id: string) => { const x = ((rows ?? []) as any[]).find((y) => String(y.id) === id); return x ? toCabinRoom(x).kanji || String(x.display_name || "") : "?"; };
    const to = k(prevRoomId), bk = k(bookedRoomId);
    await send(rs, `swapback:${rid}:${prevRoomId}:${Date.now()}`,
      (l) => l === "ja" ? `🪧 看板を戻す：「${to}」` : `🪧 换回牌子：「${to}」`,
      (l) => [l === "ja" ? `振替を変更しました。「${to}」のドアの「${bk}」の看板を「${to}」に戻してください。` : `换房已更改。请把「${to}」门上「${bk}」的牌子换回「${to}」。`]);
  } catch { /* お知らせは失敗しても振替は続ける */ }
}
