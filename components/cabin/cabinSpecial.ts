/**
 * ✿ スペシャルゲスト「夜桜」の名前入りの演出 (お迎えのときだけ。予約の ✿ スペシャル = window.__CAB_BLOOM)。
 *   ① 乗ってすぐ: 名前が花びらから咲く (public/cabin/air/sp-scene.html?s=1) + 「ようこそ、○○」
 *   ② 少しあと: 「遠くから来てくれてありがとう」(声と字幕だけ)
 *   ③ スカイゲートブリッジの手前: 「今夜は、あなただけの桜の道」(声と字幕だけ。BOOST の準備より前に話し終わるときだけ)
 *   ④ 部屋紹介のあと: 「お部屋の準備ができました。花あかりが待っています」(声と字幕だけ)
 *   ⑤ 着いたとき: 建物のホログラムと花びらの家紋 (sp-arrive.html) + 「着きました。おかえりなさい」
 *   ⑥ そのあと: 旅の記念カード (sp-scene.html?s=6) + QR (ゲストのスマホで /night/<送迎の ID> を開くと同じカード)
 *   声は送迎画面のいつもの声の道 (お父さんの iPhone → 車のスピーカー。来ていなければ iPad) で流す。演出のページは音を鳴らさない。
 *   安全: ここで何か失敗しても、送迎はふつうに続く (try/catch・読み込めなければ閉じる・時間で必ず閉じる)。
 *         スマホだけの送迎 (軽量) では、全画面の演出は出さずに声と字幕だけ。
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
import QRCode from "qrcode";
import { freeFrame } from "@/lib/cabinSafe";
import { fxLogStart, fxLogEnd, fxLogNote } from "@/lib/cabinFxLog";
import type { CabinRoom } from "@/lib/cabinData";
import { spSetFor, spVoice, spCap, spCardLabels, type SpN, type SpSet } from "@/lib/cabinSpecialLines";

export interface SpState {
  tripId: string; dir: "in" | "out"; lang: string; arrived: boolean; place: string;
  /** 声・AI が話している / 待っている */
  talking: boolean;
  /** ほかの演出・案内が出ている (部屋紹介・空港の演出・ガイド・QR の画面・BOOST など) */
  busy: boolean;
  /** 橋の BOOST の準備までに sec 秒の話が終わるか (橋の無い道・渡ったあとは true) */
  bridgeClear: (sec: number) => boolean;
  /** 橋の BOOST の準備が始まるまでの秒数 (橋がもう無い・渡り始めた → null) */
  bridgeIn: () => number | null;
  /** 着くまでの秒数 (目安)。known = 車の位置と道のりがもう分かっている (分かる前の 0 秒で「もう着く」と勘違いしない) */
  remainS: number; known: boolean;
  /** 送迎 (ゲストが乗ってから) の経過 ms */
  since: number;
  /** 部屋紹介のホログラム: まだ (これから出る) / 出ている / 終わってからの ms */
  holoPending: boolean; holoOn: boolean; holoEndAgo: number;
  /** 前の空港・衛星リンクの演出を閉じてからの ms */
  airSince: number;
}
export interface SpInfo { name: string | null; flight: string | null; from: string | null; room: CabinRoom | null }

export function createSpecial(c: { stage: () => HTMLElement | null; say: (k: string) => Promise<void>; hush: () => void; state: () => SpState | null; info: () => SpInfo }) {
  let trip = "", set: SpSet | null = null, done = new Set<number>(), l1At = 0, quietUntil = 0; // quietUntil = 前のひと言の字幕が出ている間は、次を言わない
  let el: HTMLDivElement | null = null, fr: HTMLIFrameElement | null = null, timers: ReturnType<typeof setTimeout>[] = [], onMsg: ((e: MessageEvent) => void) | null = null, cur = "";
  let capEl: HTMLDivElement | null = null, capT: ReturnType<typeof setTimeout> | undefined;
  const W = () => window as any;
  const active = () => { try { return !!W().__CAB_BLOOM; } catch { return false; } };
  const lite = () => !!W().__CAB_LITE;
  const key = () => `cabSp:${trip}`;
  const save = () => { try { localStorage.setItem(key(), JSON.stringify([...done])); } catch { /* */ } };
  const mark = (n: number) => { done.add(n); save(); };

  function reset(id: string | null) {
    stop(); trip = id ?? ""; set = null; l1At = 0; quietUntil = 0; done = new Set();
    if (!id) return;
    try { const a = JSON.parse(localStorage.getItem(key()) || "[]"); if (Array.isArray(a)) a.forEach((n) => typeof n === "number" && done.add(n)); } catch { /* */ }
  }
  /** 予約の名前から声の組を決める (送迎の途中で名前が届くこともあるので、そのたびに) */
  const pick = () => { const s = spSetFor(c.info().name); if (set?.id !== s.id) set = s; return s; };

  /* ---------- 字幕 (声だけのとき) ---------- */
  function caption(n: SpN, lang: string) {
    const st = c.stage(); if (!st || !set) return;
    if (!capEl) { capEl = document.createElement("div"); capEl.className = "spcap"; capEl.innerHTML = `<small>ASTRAEA</small><b></b><span></span>`; }
    if (!capEl.isConnected) st.appendChild(capEl);
    const t = spCap(set, n, lang); (capEl.querySelector("b") as HTMLElement).textContent = t.a; (capEl.querySelector("span") as HTMLElement).textContent = t.b;
    capEl.classList.remove("on"); void capEl.offsetWidth; capEl.classList.add("on");
    clearTimeout(capT); capT = setTimeout(capOff, 15000);
  }
  function capOff() { clearTimeout(capT); capEl?.classList.remove("on"); }
  /** 声 + 字幕。話し終わったら字幕を消す */
  function line(n: SpN, s: SpState, withCap = true) {
    const st = pick(); mark(n);
    if (withCap) caption(n, s.lang);
    fxLogNote(`sp line ${n} ${st.id}`);
    const t0 = Date.now(), minMs = Math.max(5000, Math.min(9000, st.lines[n].en.length * 70)); // 字幕は声が終わるまで (読めるように最低この長さ)
    quietUntil = t0 + minMs + 2500;
    void c.say(spVoice(st, n)).finally(() => { if (withCap) setTimeout(capOff, Math.max(700, minMs - (Date.now() - t0))); });
  }

  /* ---------- 全画面の演出 (枠) ---------- */
  function open(k: string, src: string, data: Record<string, unknown>, o: { onCue: (cue: string) => void; onEnd: () => void; maxMs: number }) {
    const st = c.stage(); if (!st) { o.onEnd(); return false; }
    close(true);
    cur = k; fxLogStart("sp_" + k, () => (fr?.contentWindow as Window | null) ?? null);
    el = document.createElement("div"); el.className = "spov";
    fr = document.createElement("iframe"); fr.title = "special"; fr.setAttribute("aria-hidden", "true"); fr.tabIndex = -1;
    el.appendChild(fr); st.appendChild(el);
    let ended = false, ready = false;
    const finish = () => { if (ended) return; ended = true; close(); try { o.onEnd(); } catch { /* */ } };
    onMsg = (e: MessageEvent) => {
      if (!fr || e.source !== fr.contentWindow || e.origin !== location.origin) return;
      const m = e.data; if (!m || m.sp !== 1) return;
      if (m.ready && !ready) { ready = true; try { fr.contentWindow?.postMessage({ sp: 1, start: 1, ...data }, location.origin); } catch { /* */ } requestAnimationFrame(() => el?.classList.add("on")); }
      else if (typeof m.cue === "string") { try { o.onCue(m.cue); } catch { /* */ } }
      else if (m.end || m.tap) finish();
    };
    window.addEventListener("message", onMsg);
    timers.push(setTimeout(() => { if (!ready) { fxLogNote(`sp ${k} no load`); finish(); } }, 9000)); // 読み込めない → 閉じる (声は呼んだ側が流す)
    timers.push(setTimeout(finish, o.maxMs)); // 念のため、必ず閉じる
    fr.src = src;
    return true;
  }
  function close(now = false) {
    timers.forEach(clearTimeout); timers = [];
    if (onMsg) window.removeEventListener("message", onMsg); onMsg = null;
    if (cur) { fxLogEnd("sp_" + cur); cur = ""; }
    const e = el, f = fr; el = null; fr = null;
    if (!e) return;
    e.classList.remove("on");
    setTimeout(() => { freeFrame(f); try { e.remove(); } catch { /* */ } }, now ? 0 : 700);
  }
  function stop() { close(true); capOff(); }

  /* ---------- 送迎中 (1 秒ごと) ---------- */
  function tick() {
    try {
      if (!active() || !trip || el || Date.now() < quietUntil) return;
      const s = c.state(); if (!s || s.dir !== "in" || s.tripId !== trip || s.arrived || !s.known) return;
      const st = pick();
      const free = !s.talking && !s.busy;
      // ① 乗ってすぐ: 名前が花びらから咲く (乗車のあいさつが終わってから。橋の BOOST と重ねない)
      if (!done.has(1)) {
        if (s.remainS < 50) { mark(1); return; }
        if (s.since > 6000 && free && s.bridgeClear(18)) {
          mark(1); l1At = Date.now();
          if (lite()) { line(1, s); return; }
          let said = false;
          const sayOnce = () => { if (said) return; said = true; void c.say(spVoice(st, 1)); };
          open("name", "/cabin/air/sp-scene.html?s=1", { s: 1, nm: st.draw ?? c.info().name ?? "WELCOME", cap: spCap(st, 1, s.lang) },
            { onCue: (q) => { if (q === "s1") sayOnce(); }, onEnd: () => { if (!said) { said = true; line(1, s); } }, maxMs: 16000 });
          fxLogNote(`sp name ${st.id}`);
        }
        return;
      }
      // ② 遠くから来てくれてありがとう
      if (!done.has(2)) {
        if (s.remainS < 40) { mark(2); return; }
        if (Date.now() - l1At > 20000 && free && s.bridgeClear(16)) line(2, s);
        return; // ③④ は ② のあと
      }
      // ③ 橋の手前 (BOOST の準備より前に話し終わるときだけ。間に合わなければ言わない)
      if (!done.has(3)) {
        const bi = s.bridgeIn();
        if (bi == null) mark(3);
        else if (free && bi > 12 && bi < 150) { line(3, s); return; }
      }
      // ④ 部屋紹介 (と、そのあとの衛星リンク) が終わってから
      if (!done.has(4) && !s.holoPending && !s.holoOn && s.holoEndAgo > 20000 && s.airSince > 8000 && free && s.remainS > 30 && s.bridgeClear(12)) line(4, s);
    } catch { /* 送迎は止めない */ }
  }

  /** 着いた (お迎え)。演出を出したら true (呼んだ側はいつもの到着の声を流さない)。いつもの到着の画面はうしろで先に出ている */
  function arrive(): boolean {
    try {
      if (!active() || !trip) return false;
      const s = c.state(); if (!s || s.dir !== "in") return false;
      c.hush(); capOff();
      const st = pick(), inf = c.info(), say = (n: SpN) => { mark(n); void c.say(spVoice(st, n)); };
      if (lite()) { line(5, s); return true; }
      const b = /2/.test(inf.room?.building ?? "") ? 2 : inf.room ? 1 : 2;
      const sub = done.has(4) ? null : spCap(st, 4, s.lang);
      const c5 = spCap(st, 5, s.lang);
      let said5 = false;
      const card = () => showCard(s, st, inf, b);
      open("arrive", `/cabin/air/sp-arrive.html?b=${b}`, { b, nm: st.card ?? inf.name ?? "", sn: st.call ?? (inf.name ?? "SPECIAL GUEST"), sub, cap: { a: c5.a, en: st.home, b: c5.b } },
        { onCue: (q) => { if (q === "sub" && !done.has(4)) say(4); if (q === "cap" && !said5) { said5 = true; say(5); } }, onEnd: () => { if (!said5) { said5 = true; say(5); } setTimeout(card, 300); }, maxMs: 26000 });
      return true;
    } catch { return false; }
  }
  /** 旅の記念カード (QR = ゲストのスマホで同じカード) */
  function showCard(s: SpState, st: SpSet, inf: SpInfo, b: number) {
    try {
      if (!active() || trip !== s.tripId) return;
      const L = spCardLabels(s.lang), d = new Date(Date.now() + 9 * 3600e3), p = (n: number) => String(n).padStart(2, "0");
      const when = `${d.getUTCFullYear()}.${p(d.getUTCMonth() + 1)}.${p(d.getUTCDate())}　${p(d.getUTCHours())}:${p(d.getUTCMinutes())} ${L.arrive}`;
      const route = st.route ?? (inf.from ? `${inf.from} → OSAKA` : null);
      const bld = inf.room?.building || (b === 2 ? "Crane Nest 2" : "Crane Nest");
      const rows: [string, string | null][] = [[L.date, when], [L.flight, inf.flight], [L.route, route], [L.room, inf.room ? `${bld} · ${inf.room.kanji || inf.room.en}` : bld]];
      const url = trip.startsWith("demo") ? `${location.origin}/night/demo` : `${location.origin}/night/${trip}`;
      let said = false; const say6 = () => { if (said) return; said = true; mark(6); void c.say(spVoice(st, 6)); };
      void QRCode.toString(url, { type: "svg", errorCorrectionLevel: "M", margin: 1, color: { dark: "#1a1236", light: "#ffffff" } }).catch(() => null).then((qr) => {
        open("card", "/cabin/air/sp-scene.html?s=6", { s: 6, cap: spCap(st, 6, s.lang), qr, card: { nm: st.card ?? inf.name ?? "", bld: bld.toUpperCase(), rows, from: placeLabel(s.place), to: bld } },
          { onCue: (q) => { if (q === "s6") say6(); }, onEnd: () => {}, maxMs: 40000 });
      });
    } catch { /* */ }
  }
  const placeLabel = (k: string) => ({ kix: "KIX", kix2: "KIX T2", rinku: "RINKU", r833: "RINKU", hineno: "HINENO" } as Record<string, string>)[k] ?? "KIX";

  return { reset, tick, arrive, stop, on: () => !!el, capOn: () => !!capEl?.classList.contains("on") };
}
export type Special = ReturnType<typeof createSpecial>;
