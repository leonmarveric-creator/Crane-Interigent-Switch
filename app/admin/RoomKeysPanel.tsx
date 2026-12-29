"use client";
/* 管理画面 (スマートキー): お部屋の鍵として登録されたスマホ と 他の部屋のシールへのタッチ */
import { useEffect, useState } from "react";
import { Smartphone, Loader2, RefreshCw, AlertTriangle } from "lucide-react";
import type { Room } from "./AdminClient";

type Dev = { id: string; reservation_id: string; room_id: string; label: string; method: string; created_at: string; last_used_at: string | null; res: { guest_name?: string; entrance_name?: string; check_in: string; check_out: string } | null };
type Log = { created_at: string; room_id: string | null; reservation_id: string | null; action: string };
const md = (t: string) => { const d = new Date(Date.parse(t) + 9 * 3600e3); return `${d.getUTCMonth() + 1}/${d.getUTCDate()} ${String(d.getUTCHours()).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")}`; };

export default function RoomKeysPanel({ rooms }: { rooms: Room[] }) {
  const [st, setSt] = useState<{ missing: boolean; max: number; devices: Dev[]; logs: Log[]; pin?: { fails: number; locked: number } } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const load = () => fetch("/api/admin/room-keys", { cache: "no-store" }).then((r) => r.json()).then((j) => { if (j.ok) setSt(j); }).catch(() => {});
  useEffect(() => { load(); }, []);
  const name = (id: string | null) => rooms.find((r) => r.id === id)?.display_name || "?";
  const revoke = async (body: object, key: string) => { setBusy(key); await fetch("/api/admin/room-keys", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).catch(() => {}); setBusy(null); load(); };
  const byRes = new Map<string, Dev[]>();
  (st?.devices ?? []).forEach((d) => { const a = byRes.get(d.reservation_id) ?? []; a.push(d); byRes.set(d.reservation_id, a); });
  const resOf = (rid: string | null) => (st?.devices ?? []).find((d) => d.reservation_id === rid)?.res;
  return (
    <section className="rounded-2xl border border-white/10 bg-white/[0.03] p-4">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2 text-sm text-cyan-200"><Smartphone className="h-4 w-4" /> お部屋の鍵 · 登録されたスマホ</div>
        <button onClick={load} className="rounded-lg border border-white/10 p-1.5 text-white/60"><RefreshCw className="h-3.5 w-3.5" /></button>
      </div>
      <p className="mt-1 text-[11px] leading-relaxed text-white/45">NFC シールで「このスマホを鍵として登録」したもの。1 予約 {st?.max ?? 5} 台まで、チェックアウトで自動的に消えます。おかしな登録はここから解除できます。</p>
      {st?.pin && (
        <div className="mt-3 flex items-center gap-2 rounded-xl border border-white/10 bg-white/[0.03] p-3">
          <span className="min-w-0 flex-1 text-[11px] leading-relaxed text-white/60">
            <b className="block text-xs text-white/85">4 桁の入力ロック</b>
            この 10 分の間違い {st.pin.fails} 回 · ロック中 {st.pin.locked} 件（間違えたスマホだけ 10 分ロック。建物全体はロックしません）
          </span>
          <button disabled={busy === "pins"} onClick={async () => { setBusy("pins"); await fetch("/api/admin/room-keys", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ resetPins: true }) }).catch(() => null); setBusy(null); load(); }}
            className="shrink-0 rounded-lg border border-amber-300/40 bg-amber-400/10 px-3 py-1.5 text-xs text-amber-100 disabled:opacity-50">
            {busy === "pins" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : "ロックを解除"}
          </button>
        </div>
      )}
      {!st && <div className="mt-3 flex items-center gap-2 text-xs text-white/50"><Loader2 className="h-3.5 w-3.5 animate-spin" /> 読み込み中…</div>}
      {st?.missing && <div className="mt-3 flex items-start gap-2 rounded-xl border border-amber-400/40 bg-amber-500/10 p-3 text-[11px] text-amber-100"><AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" /> Supabase で supabase/migration_room_device_keys.sql を実行すると、一覧と解除が使えます (実行前でも登録・タッチで開くは動きます)。</div>}
      {st && !st.missing && byRes.size === 0 && <p className="mt-3 text-xs text-white/40">いま登録されたスマホはありません。</p>}
      <div className="mt-3 space-y-2">
        {Array.from(byRes.entries()).map(([rid, ds]) => {
          const r = ds[0].res;
          return (
            <div key={rid} className="rounded-xl border border-white/10 bg-white/[0.03] p-3">
              <div className="flex items-center gap-2">
                <span className="grid h-8 w-8 place-items-center rounded-lg bg-cyan-400/10 font-serif text-amber-200">{name(ds[0].room_id).slice(0, 1)}</span>
                <span className="min-w-0 flex-1"><b className="block truncate text-sm">{name(ds[0].room_id)} · {r?.guest_name || r?.entrance_name || "—"}</b><small className="text-[11px] text-white/45">{r ? `${md(r.check_in)} – ${md(r.check_out)}` : ""}</small></span>
                <span className="font-mono text-lg text-cyan-300">{ds.length}/{st?.max ?? 5}</span>
              </div>
              <ul className="mt-2 divide-y divide-white/5 text-xs text-white/75">
                {ds.map((d) => (
                  <li key={d.id} className="flex items-center justify-between py-1.5">
                    <span>{d.label || "—"} · {d.method === "faceid" ? "Face ID" : "タッチ"} · {md(d.created_at)}{d.last_used_at ? ` · 最後 ${md(d.last_used_at)}` : ""}</span>
                    <button disabled={busy === d.id} onClick={() => revoke({ id: d.id }, d.id)} className="rounded-lg border border-rose-400/40 px-2 py-1 text-[11px] text-rose-200">{busy === d.id ? "…" : "解除"}</button>
                  </li>
                ))}
              </ul>
              <button disabled={busy === rid} onClick={() => revoke({ reservation_id: rid }, rid)} className="mt-2 w-full rounded-lg border border-white/10 py-1.5 text-[11px] text-white/60">この予約の登録をすべて解除</button>
            </div>
          );
        })}
      </div>
      {!!st?.logs?.length && (
        <details className="mt-3 text-[11px] text-white/55">
          <summary className="cursor-pointer text-white/60">記録 (他の部屋のシールへのタッチ・登録・解除)</summary>
          <ul className="mt-2 space-y-1">
            {st.logs.map((l, i) => (
              <li key={i}>{md(l.created_at)} · {l.action === "tap_wrong_room" ? `⚠ ${name(l.room_id)} のシールにタッチ (鍵は開けていません)${resOf(l.reservation_id) ? "" : ""}` : l.action === "room_device_add" ? `${name(l.room_id)} · スマホを登録` : `${name(l.room_id)} · 登録を解除`}</li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}
