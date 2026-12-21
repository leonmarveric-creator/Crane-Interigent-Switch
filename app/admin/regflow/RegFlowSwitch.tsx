"use client";
import { useState } from "react";
import { saveRegFlow } from "./actions";
import type { RegFlow } from "@/lib/regFlow";

export default function RegFlowSwitch({ initial }: { initial: RegFlow }) {
  const [flow, setFlow] = useState<RegFlow>(initial);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const pick = async (v: RegFlow) => {
    if (busy || v === flow) return;
    setBusy(true); setMsg("");
    const r = await saveRegFlow(v).catch(() => null);
    setBusy(false);
    if (r?.ok) { setFlow(r.flow); setMsg("✓ 切り替えました（次に開いたゲストから反映）"); } else setMsg("切り替えできませんでした");
  };
  const card = (v: RegFlow, title: string, sub: string) => (
    <button type="button" onClick={() => pick(v)} disabled={busy}
      className={`w-full rounded-2xl border p-4 text-left transition ${flow === v ? "border-cyan-300 bg-cyan-400/15" : "border-white/15 bg-white/5"}`}>
      <div className="flex items-center justify-between"><b className="text-base">{title}</b>{flow === v && <span className="text-cyan-200">● 使用中</span>}</div>
      <p className="mt-1 text-xs text-slate-300">{sub}</p>
    </button>
  );
  return (
    <div className="flex flex-col gap-3">
      {card("classic", "今までの登録画面", "パスポート（同行者を追加）→ お見送りの入力 → 完了")}
      {card("q", "質問形式の登録（新）", "人数の確認 → 1人ずつ撮影 → 行き先 → 地図でルート → ターミナル → 時刻 → 荷物 → 確認")}
      {msg && <p className="text-sm text-cyan-200">{msg}</p>}
      <p className="text-xs text-slate-400">予約つきQR（?r=）から開いたゲストに使われます。保存先はどちらも同じなので、いつでも戻せます。</p>
    </div>
  );
}
