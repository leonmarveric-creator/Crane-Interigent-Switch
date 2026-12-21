// 管理者専用：ゲストの登録画面の切り替え  /admin/regflow  (/admin 配下は middleware で保護)
import Link from "next/link";
import { getRegFlow } from "@/lib/regFlow";
import RegFlowSwitch from "./RegFlowSwitch";

export const dynamic = "force-dynamic";

export default async function RegFlowPage() {
  const flow = await getRegFlow();
  return (
    <main className="min-h-screen bg-[#070a12] px-4 py-5 text-slate-100">
      <div className="mx-auto max-w-md">
        <Link href="/admin" className="inline-flex rounded-lg border border-cyan-400/25 bg-[#0b1020] px-3 py-2 text-xs font-semibold text-cyan-200">← 管理トップ</Link>
        <h1 className="mb-1 mt-4 text-lg font-bold">登録画面の切り替え</h1>
        <p className="mb-4 text-xs text-slate-400">Crane Nest のパスポート登録・お見送り予約の画面</p>
        <RegFlowSwitch initial={flow} />
      </div>
    </main>
  );
}
