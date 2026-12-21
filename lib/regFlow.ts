/**
 * ゲストの登録画面の切り替え (今まで / 質問形式)。SQL を足さずに device_logs に action "regflow:classic|q" で残す。
 *   いちばん新しいものが今の設定。ログは 90 日で消えるので、30 日たったら同じ値を書き直して保つ。
 *   何も選んでいないときは「質問形式」(q)。管理画面で「今まで」を選んだときだけ classic。
 *   DB が読めないときは「今まで」(classic) = いつもの登録画面のまま。
 */
import { supabaseAdmin } from "@/lib/supabaseAdmin";

export type RegFlow = "classic" | "q";

export async function getRegFlow(): Promise<RegFlow> {
  try {
    const { data, error } = await supabaseAdmin.from("device_logs").select("action, created_at").like("action", "regflow:%").order("created_at", { ascending: false }).limit(1);
    if (error) return "classic";
    const row = (data as any[])?.[0];
    const v: RegFlow = row?.action === "regflow:classic" ? "classic" : "q";
    if (row && Date.now() - Date.parse(row.created_at) > 30 * 86400e3) void setRegFlow(v);
    return v;
  } catch { return "classic"; }
}

export async function setRegFlow(v: RegFlow): Promise<boolean> {
  const { error } = await supabaseAdmin.from("device_logs").insert({ room_id: null, reservation_id: null, action: `regflow:${v}`, source: "admin", success: true });
  return !error;
}
