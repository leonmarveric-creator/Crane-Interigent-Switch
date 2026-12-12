"use client";
import { useEffect, useRef, useState } from "react";

type RoomOpt = { slug: string; name: string; building: string | null };
type Stage = "stay" | "co" | "ride" | "after" | "done";
type Dest = "rinku" | "glass" | "kix" | "kix2" | "hineno";
type Lang = "ja" | "en" | "zh" | "ko";

const DESTS: { k: Dest; t: string }[] = [
  { k: "rinku", t: "りんくう 5番出口" },
  { k: "glass", t: "りんくう ガラス" },
  { k: "kix", t: "関空 T1" },
  { k: "kix2", t: "関空 T2" },
  { k: "hineno", t: "日根野駅" },
];
const LANGS: { k: Lang; t: string }[] = [{ k: "ja", t: "日本語" }, { k: "en", t: "EN" }, { k: "zh", t: "中文" }, { k: "ko", t: "한국어" }];

const STAGES: { k: Stage; n: string; t: string; when: string; how: string[] }[] = [
  {
    k: "stay", n: "1", t: "滞在中", when: "チェックインから",
    how: [
      "お部屋の NFC シール / QR → 4 桁（エントランスの鍵と同じ）→ コンシェルジュ",
      "確認できたら、その人専用のリンク（/g/部屋?k=…）に移ります。ホーム画面に追加すれば、次から 4 桁なしで開けます",
    ],
  },
  {
    k: "co", n: "2", t: "チェックアウトの日", when: "朝 6 時から（チェックアウトの 4 時間前の早い方）",
    how: [
      "同じコンシェルジュに「チェックアウト」ボタンと、送迎の行き先に合わせた「空港までの行き方 / 次の電車」が出ます",
      "お見送りの送迎がある日は、チェックアウトの画面に「車に乗ったら、このページ（コンシェルジュ）をもう一度開いてください」と出ます",
    ],
  },
  {
    k: "ride", n: "3", t: "お見送りの送迎中", when: "ドライバーが送迎を開始してから",
    how: [
      "いつものコンシェルジュのリンクを開くと、自動で旅立ちモードに切り替わります（ゲストは何も選ばなくていい）",
      "車の iPad でも ASTRAEA がアナウンスし、画面の端に小さな QR が出ます。読むと同じく旅立ちモードへ",
      "車の音楽の歌詞・次の電車・降りたあとの道順（ホログラム）・フライト・空港の裏技",
    ],
  },
  {
    k: "after", n: "4", t: "降りたあと", when: "送迎の終了後も続く",
    how: [
      "駅で降りた人: 降りてから 3 時間 / 空港の人: 便の出発まで（最大 14 時間）",
      "次のゲストがチェックインしたら、その時点で終わり",
    ],
  },
  {
    k: "done", n: "5", t: "旅立ちモードの終了後", when: "上の時間が過ぎたら",
    how: [
      "いつものコンシェルジュ（チェックアウト済み）に戻ります。鍵の入口は出ません",
      "送迎中でも ?classic=1 を付けると、いつものコンシェルジュを開けます",
    ],
  },
];

export default function ConciergeSim({ rooms }: { rooms: RoomOpt[] }) {
  const [room, setRoom] = useState(rooms.find((r) => r.slug === "room-spring" || r.slug === "haru")?.slug ?? rooms[0]?.slug ?? "haru");
  const [stage, setStage] = useState<Stage>("stay");
  const [dest, setDest] = useState<Dest>("rinku");
  const [lang, setLang] = useState<Lang>("ja");
  const [switching, setSwitching] = useState(false);
  const [src, setSrc] = useState("");
  const [blocked, setBlocked] = useState(false);
  const tRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const conc = (st: "stay" | "co" | "done") => `/admin/test/concierge/frame/${encodeURIComponent(room)}?stage=${st}&dest=${dest}&lang=${lang}`;
  const dep = (after: boolean) => `/depart/index.html?demo=${dest}&lang=${lang}&nodev=1${after ? "&ph=after" : ""}`;
  const urlBar = stage === "ride" || stage === "after"
    ? (switching ? `/g/${room}?k=…` : `/depart/?k=…&r=${room}`)
    : `/g/${room}?k=…`;

  useEffect(() => {
    if (tRef.current) clearTimeout(tRef.current);
    if (stage === "ride") {
      // 送迎中: いつものリンクを開く → 自動で旅立ちモードへ切り替わる様子を見せる
      setSwitching(true); setSrc(conc("done"));
      tRef.current = setTimeout(() => { setSwitching(false); setSrc(dep(false)); }, 2200);
    } else {
      setSwitching(false);
      setSrc(stage === "after" ? dep(true) : conc(stage));
    }
    return () => { if (tRef.current) clearTimeout(tRef.current); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stage, room, dest, lang]);

  useEffect(() => {
    const on = (e: MessageEvent) => { if (e.data && e.data.cnTest === "blocked") { setBlocked(true); setTimeout(() => setBlocked(false), 2200); } };
    window.addEventListener("message", on);
    return () => window.removeEventListener("message", on);
  }, []);

  const cur = STAGES.find((s) => s.k === stage)!;
  const chip = (on: boolean) => `rounded-full border px-3 py-1.5 text-xs font-semibold transition ${on ? "border-cyan-300 bg-cyan-300 text-slate-950" : "border-white/15 bg-white/5 text-white/75 hover:bg-white/10"}`;

  return (
    <main className="min-h-screen bg-[#060a14] px-4 pb-16 pt-6 text-white">
      <div className="mx-auto max-w-6xl">
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
          <div>
            <a href="/admin" className="text-xs text-cyan-300/80 hover:text-cyan-200">← 管理画面</a>
            <h1 className="mt-1 text-xl font-bold">テスト用コンシェルジュ</h1>
            <p className="mt-1 text-xs text-white/50">ゲストのスマホに出る画面を、見本のデータで順番に確かめます。本物の予約・鍵・送迎・チェックアウトには触れません。</p>
          </div>
          <a href={src} target="_blank" rel="noopener noreferrer" className="rounded-xl border border-white/15 bg-white/5 px-3 py-2 text-xs text-white/80 hover:bg-white/10">別のタブで開く ↗</a>
        </div>

        <div className="mb-5 grid gap-3 rounded-2xl border border-white/10 bg-white/[0.03] p-4 sm:grid-cols-[auto_1fr]">
          <span className="self-center text-xs text-white/50">部屋</span>
          <div className="flex flex-wrap gap-2">
            <select value={room} onChange={(e) => setRoom(e.target.value)} className="rounded-xl border border-white/15 bg-[#0b1222] px-3 py-1.5 text-sm">
              {rooms.map((r) => <option key={r.slug} value={r.slug}>{r.name}{r.building ? ` · ${r.building}` : ""}</option>)}
            </select>
          </div>
          <span className="self-center text-xs text-white/50">送迎の行き先</span>
          <div className="flex flex-wrap gap-2">{DESTS.map((d) => <button key={d.k} onClick={() => setDest(d.k)} className={chip(dest === d.k)}>{d.t}</button>)}</div>
          <span className="self-center text-xs text-white/50">言語</span>
          <div className="flex flex-wrap gap-2">{LANGS.map((l) => <button key={l.k} onClick={() => setLang(l.k)} className={chip(lang === l.k)}>{l.t}</button>)}</div>
        </div>

        <div className="grid gap-6 lg:grid-cols-[1fr_420px]">
          <ol className="space-y-3">
            {STAGES.map((s, i) => {
              const on = s.k === stage;
              return (
                <li key={s.k}>
                  <button onClick={() => setStage(s.k)}
                    className={`w-full rounded-2xl border p-4 text-left transition ${on ? "border-cyan-300/70 bg-cyan-400/10" : "border-white/10 bg-white/[0.03] hover:bg-white/[0.06]"}`}>
                    <div className="flex items-center gap-3">
                      <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-sm font-bold ${on ? "bg-cyan-300 text-slate-950" : "bg-white/10 text-white/70"}`}>{s.n}</span>
                      <span className="font-semibold">{s.t}</span>
                      {(s.k === "ride" || s.k === "after") && <span className="rounded-full border border-amber-300/50 px-2 py-0.5 text-[10px] font-bold text-amber-200">旅立ちモード</span>}
                      <span className="ml-auto text-[11px] text-white/45">{s.when}</span>
                    </div>
                    {on && (
                      <ul className="mt-3 space-y-1.5 pl-10 text-[13px] leading-relaxed text-white/80">
                        {s.how.map((h, j) => <li key={j} className="list-disc">{h}</li>)}
                      </ul>
                    )}
                  </button>
                  {i < STAGES.length - 1 && <div className="ml-[29px] h-3 w-px bg-white/15" />}
                </li>
              );
            })}
            <p className="pt-1 text-[11px] leading-relaxed text-white/40">
              旅立ちモードの画面の中も、そのまま操作できます（タイル → ホログラムの道案内・空港の裏技）。
              コンシェルジュの鍵・チェックアウトのボタンは、このテストでは押しても動きません。
            </p>
          </ol>

          <div className="mx-auto w-full max-w-[400px] lg:sticky lg:top-6 lg:self-start">
            <div className="rounded-[2.4rem] border border-white/15 bg-black p-3 shadow-[0_0_60px_rgba(80,220,255,.12)]">
              <div className="mb-2 flex items-center gap-2 rounded-full bg-white/[0.06] px-3 py-1.5 text-[11px] text-white/55">
                <span>🔒</span><span className="truncate font-mono">{urlBar}</span>
              </div>
              <div className="relative overflow-hidden rounded-[1.6rem] bg-[#02050c]" style={{ height: 740 }}>
                {src && <iframe key={src} src={src} title="concierge" className="h-full w-full border-0" allow="autoplay" />}
                {switching && (
                  <div className="pointer-events-none absolute inset-x-3 top-3 rounded-xl border border-amber-300/50 bg-black/85 p-3 text-[12px] leading-relaxed text-amber-100">
                    <b className="block text-amber-200">いつものコンシェルジュを開くと…</b>
                    送迎中を確認 → 自動で旅立ちモードに切り替わります
                    <span className="mt-2 block h-1 overflow-hidden rounded bg-white/10"><span className="block h-full animate-[cnbar_2.2s_linear_forwards] bg-amber-300" style={{ width: "0%" }} /></span>
                  </div>
                )}
                {blocked && (
                  <div className="pointer-events-none absolute inset-x-6 bottom-12 rounded-xl bg-black/85 p-2 text-center text-[12px] text-white/85">テストなので、このボタンは動きません</div>
                )}
              </div>
              <p className="mt-2 text-center text-[11px] text-white/45">{cur.n}. {cur.t}</p>
            </div>
          </div>
        </div>
      </div>
      <style>{`@keyframes cnbar{to{width:100%}}`}</style>
    </main>
  );
}
