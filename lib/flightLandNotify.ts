/**
 * ✈ お迎えの便が着陸したら、お父さんのスマホ (WxPusher) に知らせる。サーバー専用。
 *   wake-alarm の Cron (1〜2 分ごと) から driverRunner 経由で呼ぶ。新しい Cron は作らない。
 *   - 見張るのは「便名が入っている今日のお迎え」だけ。到着予定の 3 時間前〜2 時間後の間だけ
 *   - 位置は ADS-B (lib/flightLive・無料)。遠いうちは 6 分に 1 回、到着予定の 75 分前からは 2 分に 1 回
 *   - 着陸の判断: 関空の近く (8 km 以内) で地上にいる / 関空のすぐ手前を低く飛んでいたのに見えなくなった
 *     最後に見えた位置は予約の flight_info.last にも残す (サーバーが入れ替わっても判断できる・お父さんの画面の推定にも使う)
 *   - 着陸した時刻を予約の flight_info (actual・status) に残す → お父さんの「今どこ」に「入国審査っぽい」が出る
 *   - 同じ便の通知は 1 回だけ (notify_log)。送り先は管理画面の「スマホへのお知らせ」で「送迎」にチェックした人
 *   - 通知に「家を出る目安」= 着陸 + 出てくる早いほうの目安 − 家から関空まで (約 20 分・環境変数 DRIVE_TO_KIX_MIN で変更可)
 *   - 国内線は出てくるのが早いので、着陸の少し前 (関空まで 45 km 以内・降下中) に「そろそろ出発」を先に知らせる
 *   AeroDataBox (有料) は使わない。
 */
import { toLastSeen } from "@/lib/flightGap";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { sendWxPusher } from "@/lib/wxpusher";
import { claimNotify, recipientsFor, unclaimNotify } from "@/lib/notifyRecipients";
import { fetchLive } from "@/lib/flightLive";
import { arrivalStage, isDomestic } from "@/lib/arrivalStage";
import { jstDay, jstTime, pickupBase, type DRes } from "@/lib/driverLogic";

type L = "ja" | "zh";
const X: Record<L, Record<string, string>> = {
  ja: { landed: "着陸しました", room: "部屋", guest: "ゲスト", out: "出てくる目安", intl: "国際線", dom: "国内線", term: "ターミナル", tap: "押すと「送迎 GO」が開きます", go: "家を出る目安", goNow: "今すぐ", soon: "まもなく着陸（国内線）", soonGo: "そろそろ出発してください" },
  zh: { landed: "已降落", room: "房间", guest: "客人", out: "预计出来", intl: "国际航班", dom: "国内航班", term: "航站楼", tap: "点击打开「送迎 GO」", go: "建议出发", goNow: "现在", soon: "即将降落（国内航班）", soonGo: "请准备出发" },
};
/** 家 (Crane Nest) から関空までの車の時間 (分) */
const DRIVE_MIN = Number(process.env.DRIVE_TO_KIX_MIN) || 20;
const ms = (iso?: string | null) => (iso ? Date.parse(iso) : NaN);
const site = () => { const h = process.env.VERCEL_PROJECT_PRODUCTION_URL; return h ? `https://${h.replace(/^https?:\/\//, "").replace(/\/$/, "")}` : null; };

/** 前回見た位置 (着陸して見えなくなったかの判断用)。サーバーが入れ替わると消えるが、そのときは「地上にいる」で判断する */
const g = globalThis as unknown as { __flw?: Record<string, { at: number; last?: { at: number; dist: number; alt: number; ground: boolean } }> };

export async function runFlightLandNotify(res: DRes[], rooms: Map<string, { name: string; kanji: string }>, nowMs = Date.now()): Promise<number> {
  const W = (g.__flw ??= {});
  const today = jstDay(nowMs);
  let n = 0;
  for (const r of res) {
    if (!r.flightNo || r.pickupNone || jstDay(r.checkIn) !== today) continue;
    const fi = r.flightInfo;
    const eta = [ms(fi?.expected), ms(fi?.scheduled), ms(pickupBase(r))].find((x) => Number.isFinite(x)) as number | undefined;
    if (!eta || nowMs < eta - 3 * 3600e3 || nowMs > eta + 2 * 3600e3) continue;
    let landedAt: number | null = Number.isFinite(ms(fi?.actual)) ? ms(fi!.actual) : null; // AeroDataBox の確認で着陸がわかっていれば、それで知らせる
    let route: string | null = null;
    if (!landedAt) {
      const st = (W[r.id] ??= { at: 0 });
      const every = nowMs > eta - 75 * 60e3 ? 110e3 : 350e3; // 近づいたら 2 分ごと・遠いうちは 6 分ごと (Cron の間隔のずれを見込んで少し短め)
      if (nowMs - st.at < every) continue;
      st.at = nowMs;
      const v = await fetchLive(r.flightNo).catch(() => null);
      if (!v) continue;
      // 覚えている位置が無ければ (サーバーが入れ替わった)、予約に残した最後の位置を使う
      if (!st.last && fi?.last && nowMs - fi.last.at < 30 * 60e3) st.last = { at: fi.last.at, dist: fi.last.dist, alt: fi.last.alt, ground: fi.last.ground };
      route = v.route ?? null;
      if (v.found && v.ground && (v.distKm ?? 99) < 8) landedAt = nowMs;
      else if (!v.found && st.last && !st.last.ground && st.last.dist < 25 && st.last.alt < 4000 && nowMs - st.last.at < 20 * 60e3) landedAt = st.last.at + 2 * 60e3;
      else if (!v.found && st.last && st.last.ground && st.last.dist < 8 && nowMs - st.last.at < 20 * 60e3) landedAt = st.last.at;
      // 国内線: 着陸の少し前に「そろそろ出発」(出てくるのが 12〜25 分と早いので)
      if (v.found && !v.ground && isDomestic(v.route) && (v.distKm ?? 999) < 45 && (v.altFt ?? 99999) < 10000) await notifySoon(r, rooms.get(r.roomId) ?? null);
      if (v.found) {
        st.last = { at: nowMs, dist: v.distKm ?? 999, alt: v.altFt ?? 0, ground: !!v.ground };
        const last = toLastSeen(v, nowMs);
        if (last && !landedAt) await supabaseAdmin.from("reservations").update({ flight_info: { ...(fi ?? {}), last } }).eq("id", r.id).then(() => null, () => null);
      }
    }
    if (!landedAt) continue;
    // 予約に着陸の時刻を残す (お父さんの「今どこ」の段階表示に使う)
    if (!fi?.actual) await supabaseAdmin.from("reservations").update({ flight_info: { ...(fi ?? {}), status: "Landed", actual: new Date(landedAt).toISOString() } }).eq("id", r.id).then(() => null, () => null);
    if (await notifyLanded(r, rooms.get(r.roomId) ?? null, landedAt, route)) n++;
    delete W[r.id];
  }
  return n;
}

async function notifyLanded(r: DRes, room: { name: string; kanji: string } | null, landedAt: number, route: string | null): Promise<boolean> {
  const rs = await recipientsFor("trip").catch(() => null);
  if (!rs?.length) return false;
  const key = `land:${r.id}:${r.flightNo}`;
  if (!(await claimNotify(key))) return false; // もう送った
  const dom = isDomestic(route), st = arrivalStage(landedAt, landedAt, dom);
  const url = site() ? `${site()}/driver/go` : undefined;
  const goAt = st.exitFrom - DRIVE_MIN * 60e3;
  let ok = false;
  for (const l of ["ja", "zh"] as L[]) {
    const uids = rs.filter((x) => x.lang === l).map((x) => x.uid); if (!uids.length) continue;
    const x = X[l], title = `🛬 ${r.flightNo} ${x.landed} ${jstTime(landedAt)}`;
    const body = [
      title, "",
      `${x.out}：${jstTime(st.exitFrom)}〜${jstTime(st.exitTo)}（${dom ? x.dom : x.intl}）`,
      `${x.go}：${goAt <= Date.now() + 60e3 ? x.goNow : jstTime(goAt)}`,
      ...(r.flightInfo?.terminal ? [`${x.term}：T${r.flightInfo.terminal}`] : []),
      `${x.room}：${room?.kanji || room?.name || "—"}`,
      ...(r.guest ? [`${x.guest}：${r.guest}`] : []),
      "", url ? x.tap : "",
    ];
    const res = await sendWxPusher({ title, content: body.join("\n"), uids: uids.join(","), url }).catch(() => ({ ok: false }));
    ok ||= res.ok;
  }
  if (!ok) await unclaimNotify(key); // 送れなかったら、次の回にもう一度
  return ok;
}

/** 国内線: まもなく着陸 → 「そろそろ出発」(1 回だけ) */
async function notifySoon(r: DRes, room: { name: string; kanji: string } | null): Promise<void> {
  const rs = await recipientsFor("trip").catch(() => null);
  if (!rs?.length) return;
  const key = `soon:${r.id}:${r.flightNo}`;
  if (!(await claimNotify(key))) return;
  const url = site() ? `${site()}/driver/go` : undefined;
  let ok = false;
  for (const l of ["ja", "zh"] as L[]) {
    const uids = rs.filter((x) => x.lang === l).map((x) => x.uid); if (!uids.length) continue;
    const x = X[l], title = `🛬 ${r.flightNo} ${x.soon}`;
    const body = [title, "", x.soonGo, `${x.room}：${room?.kanji || room?.name || "—"}`, ...(r.guest ? [`${x.guest}：${r.guest}`] : [])];
    const res = await sendWxPusher({ title, content: body.join("\n"), uids: uids.join(","), url }).catch(() => ({ ok: false }));
    ok ||= res.ok;
  }
  if (!ok) await unclaimNotify(key);
}
