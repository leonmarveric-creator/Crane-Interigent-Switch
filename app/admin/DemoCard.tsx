"use client";

/**
 * 管理画面 (ツール → テスト): 🎬 送迎デモ。お父さんに送迎の流れ (UNIT → 出発 → 回送 → 乗車 → 走行中 → 信号待ちの QR → 到着の大きな QR → 終了) を説明する見本。
 *   中身は静的なページ public/driver/demo-transfer.html (本物の送迎・iPad・部屋には何も送らない)。日本語 / 中文
 */
import { useState } from "react";
import { createPortal } from "react-dom";
import { Clapperboard, ExternalLink, X } from "lucide-react";

const TX = {
  ja: { title: "🎬 送迎デモ（お父さんへの説明）", sub: "送迎の流れを 8 つの場面で見せます。本物の送迎・iPad・お部屋には何も送りません。", open: "全画面で開く", tab: "新しいタブ", close: "閉じる" },
  zh: { title: "🎬 接送演示（给爸爸的说明）", sub: "用 8 个场景演示接送流程。不会对真实接送、iPad、房间发送任何东西。", open: "全屏打开", tab: "新标签页", close: "关闭" },
};

export default function DemoCard({ lang }: { lang: string }) {
  const x = lang === "zh" ? TX.zh : TX.ja;
  const [open, setOpen] = useState(false);
  const src = `/driver/demo-transfer.html${lang === "zh" ? "?lang=zh" : ""}`;
  return (
    <section className="rounded-2xl border border-cyan-400/25 bg-cyan-400/[0.04] p-4">
      <h3 className="text-sm font-semibold text-white">{x.title}</h3>
      <p className="mt-0.5 text-xs text-white/55">{x.sub}</p>
      <div className="mt-3 flex gap-2">
        <button onClick={() => setOpen(true)} className="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-cyan-400/90 py-2.5 text-sm font-bold text-[#04121f]">
          <Clapperboard className="h-4 w-4" /> {x.open}
        </button>
        <a href={src} target="_blank" rel="noreferrer" className="flex items-center justify-center gap-1.5 rounded-xl border border-white/15 px-3 py-2.5 text-xs text-white/70">
          <ExternalLink className="h-4 w-4" /> {x.tab}
        </a>
      </div>
      {open && createPortal(
        <div className="fixed inset-0 z-[200] bg-[#050a14]">
          <iframe src={src} title="demo" className="h-full w-full border-0" />
          <button onClick={() => setOpen(false)} aria-label={x.close}
            className="absolute bottom-[calc(14px+env(safe-area-inset-bottom))] right-4 flex items-center gap-1 rounded-full border border-white/20 bg-black/70 px-4 py-2.5 text-sm font-semibold text-white backdrop-blur">
            <X className="h-4 w-4" /> {x.close}
          </button>
        </div>, document.body
      )}
    </section>
  );
}
