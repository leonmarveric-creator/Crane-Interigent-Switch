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
import { spSetFor, spSetById, spVoice, spCap, spCardLabels, type SpN, type SpSet } from "@/lib/cabinSpecialLines";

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
export interface SpInfo { name: string | null; flight: string | null; from: string | null; landed?: string | null; /** お父さんのスマホの「✿ スペシャル」ボタンで選んだ声の組 (無ければ予約の名前から) */ set?: string | null; room: CabinRoom | null }

export function createSpecial(c: { stage: () => HTMLElement | null; say: (k: string) => Promise<void>; hush: () => void; state: () => SpState | null; info: () => SpInfo }) {
  let trip = "", set: SpSet | null = null, done = new Set<number>(), lastAt = 0, quietUntil = 0; // quietUntil = 前のひと言の字幕が出ている間は、次を言わない / lastAt = 前の演出が終わった時刻
  let wx: { a: number | null; b: number | null } | null = null, wxAt = 0; // 二つの街の気温 (出発の街 / 泉佐野)
  let el: HTMLDivElement | null = null, fr: HTMLIFrameElement | null = null, timers: ReturnType<typeof setTimeout>[] = [], onMsg: ((e: MessageEvent) => void) | null = null, cur = "";
  let capEl: HTMLDivElement | null = null, capT: ReturnType<typeof setTimeout> | undefined;
  type Rm = { id: string; kanji: string; en: string };
  let roomsList: Rm[] | null = null, roomsAt = 0, warmed = false; // 着いたときに選ぶお部屋 (走っている間に聞いておく) / 演出のページを先に読んだか
  const W = () => window as any;
  const active = () => { try { return !!W().__CAB_BLOOM; } catch { return false; } };
  const lite = () => !!W().__CAB_LITE;
  const key = () => `cabSp:${trip}`;
  const save = () => { try { localStorage.setItem(key(), JSON.stringify([...done])); } catch { /* */ } };
  const mark = (n: number) => { done.add(n); save(); };

  function reset(id: string | null) {
    stop(); trip = id ?? ""; set = null; lastAt = 0; quietUntil = 0; done = new Set(); wx = null; wxAt = 0; roomsList = null; roomsAt = 0; warmed = false;
    if (!id) return;
    try { const a = JSON.parse(localStorage.getItem(key()) || "[]"); if (Array.isArray(a)) a.forEach((n) => typeof n === "number" && done.add(n)); } catch { /* */ }
  }
  /** 予約の名前から声の組を決める (送迎の途中で名前が届くこともあるので、そのたびに) */
  const pick = () => { const inf = c.info(), s = spSetById(inf.set) ?? spSetFor(inf.name); if (set?.id !== s.id) set = s; return s; };

  /* ---------- 字幕 (声だけのとき) ---------- */
  function caption(n: SpN, lang: string) {
    const st = c.stage(); if (!st || !set) return;
    if (!capEl) { const wv = `<em>${"<i></i>".repeat(9)}</em>`; capEl = document.createElement("div"); capEl.className = "spcap"; capEl.innerHTML = `<div class="ln"></div><small>${wv}ASTRAEA${wv}</small><b></b><span></span>`; capEl.querySelectorAll("em i").forEach((x, j) => { (x as HTMLElement).style.animationDelay = `${(j % 9) * 0.08}s`; }); }
    if (!capEl.isConnected) st.appendChild(capEl);
    const t = spCap(set, n, lang, flightVars());
    // 1 文字ずつ浮かび上がる (送迎画面の声のバー)
    const put = (el: HTMLElement, txt: string, step: number) => { el.textContent = ""; [...txt].forEach((ch, j) => { const sp = document.createElement("i"); sp.textContent = ch; el.appendChild(sp); setTimeout(() => sp.classList.add("v"), 120 + j * step); }); };
    put(capEl.querySelector("b") as HTMLElement, t.a, 38); put(capEl.querySelector("span") as HTMLElement, t.b, 22);
    capEl.classList.remove("on", "talk"); void capEl.offsetWidth; capEl.classList.add("on", "talk");
    clearTimeout(capT); capT = setTimeout(capOff, 15000);
  }
  function capOff() { clearTimeout(capT); capEl?.classList.remove("on", "talk"); }
  /** 着陸の追跡の便名・着陸時刻 (日本時間) */
  function flightVars() {
    const inf = c.info(), ms = inf.landed ? Date.parse(inf.landed) : NaN;
    const td = Number.isFinite(ms) && Date.now() - ms < 6 * 3600e3 ? new Date(ms + 9 * 3600e3).toISOString().slice(11, 16) : null;
    return { no: (inf.flight || pick().flight || "").toUpperCase().replace(/\s+/g, ""), td };
  }
  /** 声 + 字幕。話し終わったら字幕を消す */
  function line(n: SpN, s: SpState, withCap = true) {
    const st = pick(); mark(n);
    if (withCap) caption(n, s.lang);
    fxLogNote(`sp line ${n} ${st.id}`);
    const t0 = Date.now(), minMs = Math.max(5000, Math.min(9000, ((st.lines as Record<number, { en: string } | undefined>)[n]?.en.length ?? 60) * 70)); // 字幕は声が終わるまで (読めるように最低この長さ)
    quietUntil = t0 + minMs + 2500; lastAt = t0 + minMs;
    void c.say(spVoice(st, n)).finally(() => { if (withCap) setTimeout(capOff, Math.max(700, minMs - (Date.now() - t0))); });
  }

  /* ---------- 全画面の演出 (枠) ---------- */
  function send(m: Record<string, unknown>) { try { fr?.contentWindow?.postMessage({ sp: 1, ...m }, location.origin); } catch { /* */ } }
  function open(k: string, src: string, data: Record<string, unknown>, o: { onCue: (cue: string) => void; onEnd: () => void; maxMs: number; glass?: boolean }) {
    const st = c.stage(); if (!st) { o.onEnd(); return false; }
    close(true);
    cur = k; fxLogStart("sp_" + k, () => (fr?.contentWindow as Window | null) ?? null);
    el = document.createElement("div"); el.className = o.glass ? "spov glass" : "spov";
    fr = document.createElement("iframe"); fr.title = "special"; fr.setAttribute("aria-hidden", "true"); fr.tabIndex = -1;
    el.appendChild(fr); st.appendChild(el);
    let ended = false, ready = false;
    const finish = () => { if (ended) return; ended = true; close(); lastAt = Date.now(); try { o.onEnd(); } catch { /* */ } };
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
      const gap = (ms: number) => Date.now() - lastAt > ms;
      // ① 乗ってすぐ: 名前が花びらから咲く (乗車のあいさつが終わってから。橋の BOOST と重ねない)
      if (!done.has(1)) {
        if (s.remainS < 50) { mark(1); return; }
        if (s.since > 6000 && free && s.bridgeClear(18)) {
          mark(1); lastAt = Date.now();
          if (lite()) { line(1, s); return; }
          let said = false;
          const sayOnce = () => { if (said) return; said = true; void c.say(spVoice(st, 1)); };
          open("name", "/cabin/air/sp-scene.html?s=1", { s: 1, nm: st.draw ?? c.info().name ?? "WELCOME", cap: spCap(st, 1, s.lang) },
            { onCue: (q) => { if (q === "s1") sayOnce(); }, onEnd: () => { if (!said) { said = true; line(1, s); } }, maxMs: 16000 });
          fxLogNote(`sp name ${st.id}`);
        }
        return;
      }
      prefetchWx(st); loadRooms(st); warm(/2/.test(c.info().room?.building ?? "") ? 2 : c.info().room ? 1 : 2);
      // ⑦ 着陸の追跡 (便名があるときだけ。着陸の時刻がわかれば時刻も)
      if (!done.has(7)) {
        const fv = flightVars();
        if (!fv.no || s.remainS < 60) { mark(7); return; }
        if (gap(6000) && free && s.bridgeClear(20)) {
          mark(7);
          if (lite()) { line(7, s); return; }
          let said = false; const say7 = () => { if (said) return; said = true; void c.say(spVoice(st, 7)); };
          open("flight", "/cabin/air/sp-hud.html", { k: "flight", d: { no: fv.no, td: fv.td, from: st.hop?.code ?? c.info().from ?? "", fromName: st.hop?.name ?? "", km: st.hop?.km ?? 1000 }, cap: spCap(st, 7, s.lang, fv), ms: 8200 },
            { onCue: (q) => { if (q === "v") say7(); }, onEnd: () => { if (!said) line(7, s); }, maxMs: 30000, glass: true });
        }
        return;
      }
      // ② 出発した街から大阪へ (地球の演出 + 「遠くから来てくれてありがとう」。出発の街がわからない組は声と字幕だけ)
      if (!done.has(2)) {
        if (s.remainS < 45) { mark(2); return; }
        const globe = !!st.org && !lite();
        if (gap(5000) && free && s.bridgeClear(globe ? 34 : 16)) {
          if (!globe) { line(2, s); return; }
          mark(2);
          let said = false; const say2 = () => { if (said) return; said = true; void c.say(spVoice(st, 2)); };
          open("globe", "/cabin/air/sp-scene.html?s=2", { s: 2, lang: st.cap ?? s.lang, gnm: st.latin ?? "", org: st.org, cap: spCap(st, 2, s.lang) },
            { onCue: (q) => { if (q === "s2") say2(); }, onEnd: () => { if (!said) line(2, s); }, maxMs: 36000 });
        }
        return;
      }
      // ⑧ 二つの街 (出発の街と泉佐野の時刻と気温)
      if (st.org && st.lines[8] && !done.has(8)) {
        if (s.remainS < 40) { mark(8); return; }
        if (gap(4000) && free && s.bridgeClear(18)) {
          mark(8);
          if (lite()) { line(8, s); return; }
          const now = Date.now(), hm = (off: number) => new Date(now + (9 + off) * 3600e3).toISOString().slice(11, 16);
          const o = st.org, d = { a: { city: o.local, en: `${o.en.toUpperCase()} · ${o.cc}`, hm: hm(o.tz), t: wx?.a ?? null }, b: { city: "泉佐野", en: "IZUMISANO · JP", hm: hm(0), t: wx?.b ?? null }, km: o.km };
          let said = false; const say8 = () => { if (said) return; said = true; void c.say(spVoice(st, 8)); };
          open("cities", "/cabin/air/sp-hud.html", { k: "cities", d, cap: spCap(st, 8, s.lang), ms: 8300 },
            { onCue: (q) => { if (q === "v") say8(); }, onEnd: () => { if (!said) line(8, s); }, maxMs: 30000, glass: true });
        }
        return;
      }
      // ③ 橋の手前 (BOOST の準備より前に話し終わるときだけ。間に合わなければ言わない)
      if (!done.has(3)) {
        const bi = s.bridgeIn();
        if (bi == null) mark(3);
        else if (free && bi > 12 && bi < 150) { line(3, s); return; }
      }
      // ⑫ 今夜の月 (出発の街がわかる組だけ・iPad だけ): 本物の月の形と方角。月が泉佐野の空にあれば 12「西を見て」、沈んでいれば 13「でも天津ではまだ輝いている」
      //    待たせない: 条件がそろわなければ次へ (橋の手前の声・灯りを先に)。部屋紹介の最中は出さない
      if (st.org && st.lines[12] && !done.has(12)) {
        if (lite() || s.remainS < 50) { mark(12); mark(13); }
        else if (gap(5000) && free && !s.holoOn && (done.has(4) || s.remainS > 90)
          && (s.bridgeIn() != null ? s.bridgeClear(30) /* 橋の手前: BOOST までに終わるときだけ */ : !s.holoPending && s.holoEndAgo > 20000 && s.airSince > 8000 && s.bridgeClear(16) /* 橋のあと: 部屋紹介・衛星リンクのあと */)) {
          mark(12); mark(13);
          let said = false; const sayM = (n: SpN) => { if (said) return; said = true; void c.say(spVoice(st, n)); };
          open("moon", "/cabin/air/sp-moon.html", { cap: { up: spCap(st, 12, s.lang), set: spCap(st, 13, s.lang) }, org: [st.org.lat, st.org.lng] },
            { onCue: (q) => { if (q === "up") sayM(12); else if (q === "set") sayM(13); }, onEnd: () => { /* 読み込めなければ何も言わない */ }, maxMs: 32000, glass: true });
          fxLogNote(`sp moon ${st.id}`);
          return;
        }
      }
      // ④ 部屋紹介 (と、そのあとの衛星リンク) が終わってから: お部屋の灯りを「いま」ともす (本物の行灯に 花あかり を送る)
      if (!done.has(4) && !s.holoPending && !s.holoOn && s.holoEndAgo > 20000 && s.airSince > 8000 && free && s.remainS > 40 && s.bridgeClear(16)) {
        if (lite() || !c.info().room) { line(4, s); return; } // お部屋が決まっていない送迎 → 声と字幕だけ
        mark(4); mark(9);
        const inf = c.info(), rk = inf.room?.kanji || inf.room?.en || "";
        let saidA = false, saidB = false;
        open("lantern", "/cabin/air/sp-hud.html", { k: "lantern", d: { room: rk, bld: inf.room?.building ?? "Crane Nest", car: "CRANE NEST" }, cap: spCap(st, 9, s.lang), cap2: spCap(st, 10, s.lang), ms: 2800, ms2: 3800 },
          { onCue: (q) => { if (q === "a" && !saidA) { saidA = true; void c.say(spVoice(st, 9)); } if (q === "b" && !saidB) { saidB = true; mark(10); void c.say(spVoice(st, 10)); } }, onEnd: () => { if (!saidB) line(4, s); }, maxMs: 40000, glass: true });
        // 本物の行灯に「花あかり」を送って、返事を演出に渡す (送迎の見本 demo では送らない)
        const t0 = Date.now(), id = trip;
        const ack = (ok: boolean) => send({ ack: ok, ms: Math.min(999, Date.now() - t0) });
        if (id.startsWith("demo")) setTimeout(() => ack(true), 1600);
        else void fetch("/api/cabin/state", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ op: "lights", trip: id, hana: true }) })
          .then((r) => r.json()).then((j) => { fxLogNote(`sp lantern ${j?.ok ? "ok" : "ng"}`); ack(!!j?.ok); }).catch(() => ack(false));
      }
    } catch { /* 送迎は止めない */ }
  }

  /** 演出のページと 3D の部品を、走っている間に先に読んでおく (送迎画面の保存の仕組み = cabin-sw.js に入る)。
   *  着いた瞬間は電波が切れやすい (宿の Wi-Fi に切り替わる): 12/15 は到着の家紋が読み込めず、お部屋選びも出なかった */
  function warm(b: number) {
    if (warmed || lite()) return; warmed = true;
    const T3 = ["three.min.js", "CopyShader.js", "EffectComposer.js", "LuminosityHighPassShader.js", "RenderPass.js", "ShaderPass.js", "UnrealBloomPass.js"].map((f) => "/depart/three/" + f);
    const urls = ["/cabin/air/sp-arrive.html", `/cabin/air/sp-b${b}.html`, "/cabin/air/sp-building-yz.js?v=1", "/cabin/air/bloomify.js?v=3", "/cabin/air/sp-hud.html", "/cabin/air/sp-scene.html", "/cabin/air/sp-room.html", "/cabin/air/sp-moon.html", ...T3];
    let i = 0; const next = () => { const u = urls[i++]; if (!u) return; void fetch(u).then(() => null, () => null).then(() => setTimeout(next, 400)); }; // 1 つずつ・間をあけて (走行中の通信と重ねない)
    setTimeout(next, 3000);
  }
  /** 着いたときに選ぶお部屋の一覧 (Crane Nest 2 の、ギャラクシーがあって今夜あいているお部屋)。走っている間に聞いて、10 分ごとに聞き直す */
  function loadRooms(st: SpSet) {
    if (!st.roomPick || !st.lines[15] || lite() || !trip || Date.now() - roomsAt < 600000) return; roomsAt = Date.now();
    const id0 = trip;
    if (id0.startsWith("demo")) { roomsList = [{ id: "demo-hayashi", kanji: "林", en: "HAYASHI" }, { id: "demo-matsu", kanji: "松", en: "MATSU" }]; return; }
    void fetch("/api/cabin/state", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ op: "sprooms", trip: id0 }) })
      .then((r) => r.json()).then((j) => { if (trip !== id0) return; if (j?.ok && Array.isArray(j.rooms)) roomsList = j.rooms.filter((x: any) => x && typeof x.id === "string").slice(0, 4); else roomsAt = Date.now() - 540000; fxLogNote(`sp rooms ${j?.ok ? roomsList?.length ?? 0 : "ng " + String(j?.error ?? "").slice(0, 12)}`); })
      .catch(() => { roomsAt = Date.now() - 540000; fxLogNote("sp rooms net"); }); // 取れなかった → 1 分後にもう一度
  }
  /** 二つの街の気温 (open-meteo。送迎画面の天気と同じところ)。取れなければ気温は出さない */
  function prefetchWx(st: SpSet) {
    if (!st.org || wxAt || lite()) return; wxAt = Date.now();
    const ac = new AbortController(); setTimeout(() => ac.abort(), 6000);
    void fetch(`https://api.open-meteo.com/v1/forecast?latitude=${st.org.lat},34.383&longitude=${st.org.lng},135.323&current=temperature_2m`, { signal: ac.signal })
      .then((r) => r.json()).then((j) => { const a = Array.isArray(j) ? j : [j]; const t = (x: any) => (typeof x?.current?.temperature_2m === "number" ? x.current.temperature_2m : null); wx = { a: t(a[0]), b: t(a[1]) }; }).catch(() => { wx = null; });
  }

  /** 乗ったとき (お迎え)。組に乗車のひと言 (14) があれば、いつもの乗車のあいさつの代わりに流して true */
  function board(): boolean {
    try {
      if (!active() || !trip || done.has(14)) return false;
      const s = c.state(); if (!s || s.dir !== "in") return false;
      if (!pick().lines[14]) return false;
      line(14, s); return true;
    } catch { return false; }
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
      const sub = done.has(4) || done.has(9) ? null : spCap(st, 4, s.lang);
      const c5 = spCap(st, 5, s.lang);
      let said5 = false;
      const card = (picked?: Rm | null) => showCard(s, st, inf, b, picked ?? null);
      // お部屋を選ぶ (組が roomPick のときだけ): 選べるお部屋を先に聞いておく。2 つ以上あれば、中国語のひと言のあとに出す
      // 選べるお部屋は走っている間に聞いてある (roomsList)。ここでもう一度聞いて、取れたら新しい方を使う (取れなくても、聞いてあった一覧で出す)
      const id0 = trip; roomsAt = 0; loadRooms(st);
      const roomPick = (next: (picked?: Rm | null) => void) => {
        try {
          const rooms = roomsList;
          if (!rooms || rooms.length < 2 || !active() || trip !== s.tripId) { fxLogNote(`sp room skip ${rooms ? rooms.length : "none"}`); next(null); return; }
          const list = rooms; let picked: Rm | null = null, saidV = false, saidG = false, asked = false;
          open("room", "/cabin/air/sp-room.html", { rooms: list, cap: spCap(st, 15, s.lang), cap2: spCap(st, 16, s.lang) },
            { onCue: (q) => {
              if (q === "v" && !saidV) { saidV = true; mark(15); void c.say(spVoice(st, 15)); }
              else if (q === "g" && !saidG) { saidG = true; mark(16); void c.say(spVoice(st, 16)); }
              else if (q.startsWith("pick:") && !asked) {
                const rm = list.find((x) => x.id === q.slice(5)); if (!rm) return;
                asked = true; picked = rm; fxLogNote(`sp room ${rm.en}`);
                if (id0.startsWith("demo")) setTimeout(() => send({ ack: true }), 1500);
                else void fetch("/api/cabin/state", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ op: "sproom", trip: id0, room: rm.id }) })
                  .then((r) => r.json()).then((j) => { fxLogNote(`sp galaxy ${j?.ok ? "ok" : "ng"}`); send({ ack: !!j?.ok }); }).catch(() => send({ ack: false }));
              }
            }, onEnd: () => setTimeout(() => next(picked), 300), maxMs: 150000 });
        } catch { next(null); }
      };
      open("arrive", `/cabin/air/sp-arrive.html?b=${b}`, { b, nm: st.card ?? inf.name ?? "", sn: st.call ?? (inf.name ?? "SPECIAL GUEST"), sub, cap: { a: c5.a, en: st.home, b: c5.b } },
        { onCue: (q) => { if (q === "sub" && !done.has(4)) say(4); if (q === "cap" && !said5) { said5 = true; say(5); } }, onEnd: () => { if (!said5) { said5 = true; say(5); } setTimeout(zh, 300); }, maxMs: 26000 });
      // 最後に中国語でひと言 (組に 11 があるときだけ) → 記念カード
      const zh = () => {
        const L = st.lines[11]; if (!L || !active() || trip !== s.tripId) { roomPick(card); return; }
        let said = false;
        open("zh", "/cabin/air/sp-hud.html", { k: "zh", d: { text: L.zh, sub: st.cap === "zh" ? L.en : L.ja } },
          { onCue: (q) => { if (q === "v" && !said) { said = true; mark(11); void c.say(spVoice(st, 11)); } }, onEnd: () => setTimeout(() => roomPick(card), 300), maxMs: 14000, glass: true });
      };
      return true;
    } catch { return false; }
  }
  /** 旅の記念カード (QR = ゲストのスマホで同じカード) */
  function showCard(s: SpState, st: SpSet, inf: SpInfo, b: number, picked: { kanji: string; en: string } | null = null) {
    try {
      if (!active() || trip !== s.tripId) return;
      const L = spCardLabels(st.cap ?? s.lang), d = new Date(Date.now() + 9 * 3600e3), p = (n: number) => String(n).padStart(2, "0");
      const when = `${d.getUTCFullYear()}.${p(d.getUTCMonth() + 1)}.${p(d.getUTCDate())}　${p(d.getUTCHours())}:${p(d.getUTCMinutes())} ${L.arrive}`;
      const route = st.route ?? (inf.from ? `${inf.from} → OSAKA` : null);
      const bld = picked ? "Crane Nest 2" : inf.room?.building || (b === 2 ? "Crane Nest 2" : "Crane Nest"); // 選んでもらうお部屋は Crane Nest 2 だけ
      const rows: [string, string | null][] = [[L.date, when], [L.flight, inf.flight || st.flight || null], [L.route, route], [L.room, picked ? `${bld} · ${picked.kanji || picked.en}` : inf.room ? `${bld} · ${inf.room.kanji || inf.room.en}` : bld]];
      const url = trip.startsWith("demo") ? `${location.origin}/night/demo` : `${location.origin}/night/${trip}`;
      let said = false; const say6 = () => { if (said) return; said = true; mark(6); void c.say(spVoice(st, 6)); };
      void QRCode.toString(url, { type: "svg", errorCorrectionLevel: "M", margin: 1, color: { dark: "#1a1236", light: "#ffffff" } }).catch(() => null).then((qr) => {
        open("card", "/cabin/air/sp-scene.html?s=6", { s: 6, cap: spCap(st, 6, s.lang), qr, card: { nm: st.card ?? inf.name ?? "", bld: bld.toUpperCase(), rows, from: placeLabel(s.place), to: bld } },
          { onCue: (q) => { if (q === "s6") say6(); }, onEnd: () => {}, maxMs: 40000 });
      });
    } catch { /* */ }
  }
  const placeLabel = (k: string) => ({ kix: "KIX", kix2: "KIX T2", rinku: "RINKU", r833: "RINKU", hineno: "HINENO" } as Record<string, string>)[k] ?? "KIX";

  return { reset, tick, board, arrive, stop, on: () => !!el, capOn: () => !!capEl?.classList.contains("on") };
}
export type Special = ReturnType<typeof createSpecial>;
