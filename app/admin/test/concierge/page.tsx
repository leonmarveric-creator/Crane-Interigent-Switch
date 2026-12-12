import { supabaseAdmin } from "@/lib/supabaseAdmin";
import ConciergeSim from "./ConciergeSim";

export const dynamic = "force-dynamic";

/**
 * 管理画面: テスト用コンシェルジュ (middleware で /admin 配下は保護済み)。
 * ゲストのスマホで、滞在中 → チェックアウトの日 → お見送りの送迎中 (旅立ちモード) → 降りたあと → 終わり
 * の順に、どの画面が出るか・どこから入るかを見本のデータで確かめる。本物の予約・鍵・送迎には触れない。
 */
export default async function ConciergeTestPage() {
  const { data } = await supabaseAdmin
    .from("rooms")
    .select("slug, display_name, building, is_active")
    .eq("is_active", true)
    .order("building")
    .order("slug");
  const rooms = ((data ?? []) as any[]).map((r) => ({ slug: String(r.slug), name: String(r.display_name || r.slug), building: r.building ?? null }));
  return <ConciergeSim rooms={rooms} />;
}
