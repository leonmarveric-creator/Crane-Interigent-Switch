/**
 * お部屋に着いたときの明かり (ゲストがコンシェルジュで選ぶ: 和の灯り / ふつうの明かり / 🌸 花あかり)
 * - 送迎中 (まだ部屋に入っていない) に選ぶ → 予約に保存するだけ (電気はつけない)
 * - 初めて鍵を開けたときの自動ウェルカムで、選んだ明かりをつける (選んでいなければ和の灯り)
 * - 部屋に入ったあと (welcomed_at あり) に選ぶ → その場で切り替える
 * reservations.light_pref (migration_light_pref.sql)。列がまだ無くても動く (和の灯りになる)
 * 🌸 花あかりはスペシャルゲスト (reservations.special_theme = "bloom"。migration_special_guest.sql) だけ。
 *   スペシャルゲストが何も選んでいなければ、花あかりでお出迎えする
 */
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import type { DeviceAction } from "@/lib/deviceControl";

export type LightPref = "wafu" | "normal" | "hana";
export const isLightPref = (v: unknown): v is LightPref => v === "wafu" || v === "normal" || v === "hana";

/** スペシャルゲストのテーマ (ブルームなど)。ふつうのゲストは null */
export type SpecialTheme = "bloom";
export const isSpecialTheme = (v: unknown): v is SpecialTheme => v === "bloom";

/** 初回解錠のウェルカム: 和風ライトがある部屋は、選んだ明かり (未選択は和の灯り。スペシャルゲストは花あかり) + エアコン */
export function welcomeActionFor(room: any, pref: LightPref | null, special?: SpecialTheme | null): DeviceAction {
  if (!room?.switchbot_wafu_device_id) return "welcome";
  const sp = special === "bloom";
  const p = pref === "hana" && !sp ? null : pref; // 花あかりはスペシャルゲストだけ
  if (p === "normal") return "welcome";
  if (p === "hana" || (p == null && sp)) return "welcome_hana";
  return "welcome_cozy";
}

/** 初回解錠に使う: 選んだ明かり + スペシャルゲストの印 (列がまだ無ければ null) */
export async function readWelcomeInfo(resId: string | null | undefined): Promise<{ pref: LightPref | null; special: SpecialTheme | null }> {
  if (!resId) return { pref: null, special: null };
  const { data, error } = await supabaseAdmin.from("reservations").select("light_pref, special_theme").eq("id", resId).maybeSingle();
  if (error) return { pref: await readLightPref(resId), special: null };
  const d: any = data ?? {};
  return { pref: isLightPref(d.light_pref) ? d.light_pref : null, special: isSpecialTheme(d.special_theme) ? d.special_theme : null };
}

/** スペシャルゲストのテーマ (列がまだ無ければ null) */
export async function readSpecialTheme(resId: string | null | undefined): Promise<SpecialTheme | null> {
  if (!resId) return null;
  const { data, error } = await supabaseAdmin.from("reservations").select("special_theme").eq("id", resId).maybeSingle();
  if (error || !data) return null;
  return isSpecialTheme((data as any).special_theme) ? (data as any).special_theme : null;
}

export async function readLightPref(resId: string | null | undefined): Promise<LightPref | null> {
  if (!resId) return null;
  const { data, error } = await supabaseAdmin.from("reservations").select("light_pref").eq("id", resId).maybeSingle();
  if (error || !data) return null;
  return isLightPref((data as any).light_pref) ? (data as any).light_pref : null;
}

/** 保存できたら true (列がまだ無いと false) */
export async function saveLightPref(resId: string, pref: LightPref): Promise<boolean> {
  const { error } = await supabaseAdmin.from("reservations").update({ light_pref: pref }).eq("id", resId);
  return !error;
}

/** コンシェルジュに出す情報: 選んだ明かり + もう部屋に入ったか + スペシャルゲストか (花あかりを出す) */
export async function lightState(resId: string): Promise<{ pref: LightPref | null; arrived: boolean; special: boolean }> {
  let r = await supabaseAdmin.from("reservations").select("welcomed_at, light_pref, special_theme").eq("id", resId).maybeSingle();
  if (r.error) r = await supabaseAdmin.from("reservations").select("welcomed_at, light_pref").eq("id", resId).maybeSingle() as any;
  if (r.error) r = await supabaseAdmin.from("reservations").select("welcomed_at").eq("id", resId).maybeSingle() as any;
  const d: any = r.data ?? {};
  const special = isSpecialTheme(d.special_theme);
  const pref = isLightPref(d.light_pref) && (d.light_pref !== "hana" || special) ? d.light_pref : null;
  return { pref, arrived: !!d.welcomed_at, special };
}
