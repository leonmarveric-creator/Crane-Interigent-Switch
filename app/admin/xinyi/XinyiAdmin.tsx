"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import type { XinyiCfg } from "@/lib/xinyi";
import { xinyiEnable, xinyiRegen, xinyiSave } from "./actions";

const LBL: Record<string, string> = { hana: "花灯", galaxy: "星空", wafu: "和之灯", welcome: "回家", night: "晚安", dream: "梦境渐暗", away: "出门", light_on: "房间灯 开", light_off: "房间灯 关", wafu_on: "行灯 开", wafu_off: "行灯 关", galaxy_on: "星空投影 开", galaxy_off: "星空投影 关", wafu_brightness: "行灯 亮度", wafu_color: "行灯 颜色", wafu_temp: "行灯 颜色", heat: "空调 → 暖气", cool: "空调 → 冷气", ac_off: "空调 关", unlock: "开大门", code: "房间门密码" };

export default function XinyiAdmin({ cfg: c0, rooms, meters, link, qr }: { cfg: XinyiCfg; rooms: { slug: string; name: string }[]; meters: { id: string; name: string; t: number | null; h: number | null }[]; link: string; qr: string }) {
  const router = useRouter();
  const [cfg, setCfg] = useState(c0);
  const [room, setRoom] = useState(c0.room), [meter, setMeter] = useState(c0.meter ?? ""), [cold, setCold] = useState(c0.cold), [hot, setHot] = useState(c0.hot);
  const [msg, setMsg] = useState(""), [busy, setBusy] = useState(false);
  const run = async (f: () => Promise<{ ok: boolean; cfg?: XinyiCfg }>, done: string) => {
    if (busy) return; setBusy(true); setMsg("");
    const r = await f().catch(() => ({ ok: false } as { ok: boolean; cfg?: XinyiCfg }));
    setBusy(false); if (r.ok && r.cfg) { setCfg(r.cfg); setMsg(done); router.refresh(); } else setMsg("保存できませんでした");
  };
  const row = "flex items-center justify-between gap-3 border-b border-white/10 py-3.5 text-[13.5px]";
  const sel = "max-w-[64%] rounded-lg border border-white/15 bg-[#111116] px-2.5 py-2 text-[12.5px] text-white";
  return (
    <div className="mt-5">
      <div className="border-t border-white/10">
        <div className={row}><span className="text-slate-400">状態</span>
          <button onClick={() => run(() => xinyiEnable(!cfg.enabled), cfg.enabled ? "一時停止しました" : "有効にしました")} disabled={busy}
            className={`rounded-full px-4 py-1.5 text-xs font-semibold ${cfg.enabled ? "bg-emerald-400/15 text-emerald-300" : "bg-white/10 text-slate-300"}`}>{cfg.enabled ? "● 有効（押すと一時停止）" : "○ 停止中（押すと有効）"}</button></div>
        <div className={row}><span className="text-slate-400">お部屋</span>
          <select className={sel} value={room} onChange={(e) => setRoom(e.target.value)}>{rooms.map((r) => <option key={r.slug} value={r.slug}>{r.name}</option>)}{!rooms.some((r) => r.slug === room) && <option value={room}>{room}（見つかりません）</option>}</select></div>
        <div className={row}><span className="text-slate-400">使える期間</span><b className="font-normal">期限なし</b></div>
        <div className={row}><span className="text-slate-400">温度計</span>
          <select className={sel} value={meter} onChange={(e) => setMeter(e.target.value)}>
            <option value="">表示しない</option>
            {meters.map((m) => <option key={m.id} value={m.id}>{m.name}{m.t != null ? ` · ${m.t}°C` : ""}{m.h != null ? ` ${m.h}%` : ""}</option>)}
          </select></div>
        <div className={row}><span className="text-slate-400">おすすめ</span>
          <span className="text-right text-[12.5px]"><input type="number" value={cold} onChange={(e) => setCold(Number(e.target.value))} className="w-14 rounded-md border border-white/15 bg-[#111116] px-1.5 py-1 text-center" />°C 以下 暖房 / <input type="number" value={hot} onChange={(e) => setHot(Number(e.target.value))} className="w-14 rounded-md border border-white/15 bg-[#111116] px-1.5 py-1 text-center" />°C 以上 冷房</span></div>
        <div className={row}><span className="text-slate-400">言語</span><b className="font-normal">简体中文 · 英語は小さく</b></div>
      </div>
      <button onClick={() => run(() => xinyiSave({ room, meter: meter || null, cold, hot }), "保存しました")} disabled={busy} className="mt-4 w-full rounded-2xl bg-[#f4f1ec] py-3.5 text-sm font-semibold text-black disabled:opacity-50">設定を保存</button>
      {msg && <p className="mt-3 text-center text-sm text-emerald-300">{msg}</p>}

      {cfg.token ? (<>
        {qr && <img src={qr} alt="QR" className="mx-auto mt-7 w-44 rounded-2xl bg-white p-3" />}
        <p className="mt-2 text-center text-[11.5px] text-slate-400">このQRを心一さんに送る（WeChat など）→ 開いてホーム画面に追加</p>
        <p className="mt-2 break-all text-center font-mono text-[10.5px] text-slate-500">{link}</p>
        <button onClick={() => { navigator.clipboard?.writeText(link).then(() => setMsg("リンクをコピーしました"), () => setMsg("コピーできませんでした")); }} className="mt-4 w-full rounded-2xl border border-white/15 py-3.5 text-sm">リンクをコピー</button>
        <a href={link} target="_blank" rel="noreferrer" className="mt-2.5 block w-full rounded-2xl border border-white/15 py-3.5 text-center text-sm">自分で開いてみる</a>
        <button onClick={() => { if (confirm("リンクを作り直しますか？前のリンクはすぐ使えなくなります（心一さんに新しいリンクを送り直す必要があります）")) run(xinyiRegen, "作り直しました"); }} className="mt-2.5 w-full rounded-2xl border border-white/15 py-3.5 text-sm text-slate-300">リンクを作り直す</button>
      </>) : <p className="mt-6 text-center text-sm text-slate-400">「有効」にするとリンクとQRができます</p>}

      <div className="mt-7 text-xs leading-8 text-slate-400">最近の操作
        {cfg.log.length === 0 && <div>まだありません</div>}
        {[...cfg.log].reverse().slice(0, 15).map((l, i) => (
          <div key={i}><b className="mr-3 font-normal text-slate-200">{new Date(l.t).toLocaleString("ja-JP", { timeZone: "Asia/Tokyo", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" })}</b>{LBL[l.a] ?? l.a}{l.ok ? "" : " ✕"}</div>
        ))}
      </div>
    </div>
  );
}
