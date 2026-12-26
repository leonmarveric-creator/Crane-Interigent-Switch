/**
 * 車内 iPad の AI「ASTRAEA（アストレア）」: 状況に合わせて自分から、ユーモアのあるひと言を話す。
 *   きっかけ: 出発 / 半分 / 残り 5 km・1 km / 到着 / 信号で止まった・走り出した / 遅れ・早い / ルート外れ /
 *            海・泉佐野・橋の手前 / 夕日 / 朝・夜 / 天気 / ぞろ目の時刻 / 週末 / 曲が変わった / 電波が切れた / 静かな時間の豆知識
 *   決まり: 3 分に 1 回まで (出発・到着・橋などは別) / 道案内の声・高速モードと重ねない / 静かモードでは話さない
 *   話す前にお父さんのスマホの音楽を下げる (music_cmd "duck")。ゲストが光の玉を押すと、おまけのひと言。
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
import { createCabinLifetime } from "@/lib/cabinLifetime";
import { AI_CHAT_MS, AI_FACT_MS, AI_GAP_MS, AI_LINES, AI_PRIORITY, AI_SPEED, aiAudio, aiPick, aiAllowed, sunsetMin, zoromeIdx, type AiId, type AiLine } from "@/lib/cabinAiLines";
import { CAPTAIN, GUEST_Q, REPEAT, UNKNOWN, captainAudio, guestAudio, talkAudioUrls, weatherAnswer } from "@/lib/cabinAiTalk";

const GUIDE_Q: Record<GLang, string> = { ja: "入り方を教えて", zh: "怎么进门？", en: "How do I get in?", ko: "들어가는 방법" };
import type { GLang, LL } from "@/lib/cabinGeo";
import { playSafe, unlockAudio, stopVoice, releaseVoice } from "@/lib/cabinAudio";

export interface AiState {
  tripId: string | null; dir: "in" | "out"; placeKey: string; lang: GLang;
  started: number;                 // 送迎が始まった時刻 (ms)
  paceStart: number;               // 予定の所要時間の起点 (道を引き直したらその時刻)
  total: number; d: number;        // ルートの長さ・進んだ距離 (m)
  toDest: number;                  // 目的地までの直線距離 (m)
  baseMin: number;                 // 予定の所要時間 (分)
  kmh: number | null; ll: LL | null;
  arrived: boolean; offroute: boolean;
  boosting: boolean;               // 高速モードの演出中
  prep?: boolean;                  // BOOST の準備〜起動の音まで (この間はほかのひと言を言わない)
  crossesBridge: boolean; hasIzumiPoi: boolean;
  wa?: boolean;                    // 和室 (春・夏・秋・冬) のお部屋か
  weather: { temp: number; code: number; days?: { code: number; max: number }[] } | null;
}
export interface AiCtx {
  root: HTMLElement; stage: HTMLElement;
  state: () => AiState;
  voiceBusy: () => boolean;        // 道案内などの声が出ているか
  ac: () => AudioContext | null;
  duck: (sec: number) => void;     // お父さんのスマホの音楽を下げる
  quiet: () => boolean;
  remote: () => boolean;           // 声はスマホから流す (iPad は音を消して長さだけ合わせる)
  send: (url: string, text: string, signal?: AbortSignal) => Promise<boolean>; // スマホへ声を送る (スマホが鳴らし始めたら true)
  humor: () => boolean;            // ユーモアモード (映画・アニメなどのオマージュも話す。お父さんのスマホ / AGENT KAKU で切り替え)
  hasCheckin: () => boolean;       // チェックイン QR が登録されているか
  checkin: () => void;             // チェックイン QR を出す
  guide: () => void;               // 入り方ガイドを流す
  roomLights: () => void;          // お部屋の照明をつける (ゲストの質問から)
  roomLit: () => void;             // 部屋の写真に灯り (見た目だけ)
  roomFx?: () => void;             // 「SYSTEMS ONLINE」の演出 (お部屋の準備を話すのと一緒に)
  conQr: () => void;               // 右下の枠にコンシェルジュの QR を出す (お父さんのスマホのボタン)
  holo: () => void;                // 地図の枠にホログラム (お父さんのスマホのボタン)
  airport: (c: string) => void;    // ✈ 空港案内 (比較 / 降りたあとの道順) を iPad に重ねる
}
export interface Ai { dispose(): void; /** 演出が始まるとき: 話している声 (と、スマホで少し遅れて鳴っている声) を止める */ hush(): void; /** 旅立ちモードのお知らせ (お見送りの出発の演出のあと)。kix = 関空へ直接 */ depMode(kix: boolean, onStart?: () => void): Promise<boolean>; /** 1 号車の出発シーケンスが忘れ物チェックを話すので、出発のひと言と「お部屋に忘れ物は？」を済んだことにする */ departDone(): void; tick(): void; /** BOOST の準備のセリフを必ず出す (話し終わったら戻る) */ prep(): Promise<boolean>; event(e: "arrive" | "song" | "boostEnd"): void; reset(): void; preload(): void; urls(): string[]; command(cmd: { c: string; n: number } | null): void; busy(): boolean; arrivalPending(): boolean; /** お父さんの指示 (乗車時のお部屋の準備など) を話す順番待ち */ waiting(): boolean; /** お見送りの出発: 忘れ物チェックを今すぐ (話し終わったら true) */ forgot(): Promise<boolean>; closeMenu(): void; unlock(): void }

const rainy = (c: number) => (c >= 51 && c <= 67) || (c >= 80 && c <= 82) || c >= 95;
const JST = (ms: number) => new Date(ms + 9 * 3600e3);
/** 深夜 (夜 10 時〜朝 2 時) に始まった送迎か */
const isLate = (ms: number) => { const h = JST(ms).getUTCHours(); return h >= 22 || h < 2; };

export function createAi(c: AiCtx): Ai {
  const life = createCabinLifetime();
  const preloadAbort = new AbortController();
  let voiceSession = 0, finishVoice: (() => void) | null = null;
  let remoteAbort: AbortController | null = null;
  let arrivalTrip: string | null = null, arrivalActive = false;
  const $ = (id: string) => c.root.querySelector("#" + id) as HTMLElement;
  const el = new Audio(); let src: MediaElementAudioSourceNode | null = null, an: AnalyserNode | null = null;
  const blobs: Record<string, string> = {};
  let subTok = 0;
  let speaking = false, lastAt = 0, lastAny = 0, last: Partial<Record<AiId, number>> = {}, done = new Set<string>();
  let stopT = 0, stopSaid = false, shopSaid = false, offT = 0, lastBt: number | null = null;
  let spdLv = 0, spdN = 0, spdAt = 0, chatUsed = new Set<number>(), chatAt = 0, boostEndAt = 0;
  const isCurrent = (session: number) => life.active && session === voiceSession;

  function reset() { voiceSession++; remoteAbort?.abort(); remoteAbort = null; arrivalTrip = null; arrivalActive = false; subTok++; life.clearTimers(); finishVoice?.(); speaking = false; c.stage.classList.remove("ai-talk"); stopVoice(el); lastCmd = null; cmdWait = 0; closeMenu(); done = new Set(); lastAt = 0; lastAny = 0; stopT = 0; stopSaid = false; shopSaid = false; offT = 0; lastBt = null; spdLv = 0; spdN = 0; spdAt = 0; chatUsed = new Set(); chatAt = 0; boostEndAt = 0; }

  /* ---------- 話す ---------- */
  async function say(id: AiId, opt: { force?: boolean; duck?: boolean; i?: number; arrival?: boolean } = {}) {
    if (!life.active || speaking) return false;
    if (c.voiceBusy()) return false;
    const s = c.state(); const now = Date.now();
    const prio = AI_PRIORITY.includes(id), spd = AI_SPEED.includes(id);
    if (!opt.force) {
      if (c.quiet() && id !== "tap" && id !== "tapmany") return false;
      if (s.boosting && id !== "bridge" && id !== "bridgeIn" && !spd) return false;
      if (s.prep && id !== "bridge" && id !== "bridgeIn") return false; // 起動の効果音と重ねない
      if (!prio && !spd && now - lastAt < AI_GAP_MS) return false;
    }
    const i = opt.i ?? aiPick(id, last[id], Math.random(), c.humor(), s.dir); if (i < 0) return false; last[id] = i;
    if (!prio || id === "depart") lastAt = now;
    const line = AI_LINES[id].v[i] as AiLine;
    return speak(aiAudio(id, i), line, { duck: opt.duck, arrival: opt.arrival, credit: line.film ? `INSPIRED BY · ${line.film}` : undefined });
  }
  /** 1 つのセリフを話す (声 + 字幕)。st = パネルの右上の小さな文字 / credit = 映画の元ネタ (字幕が消えるまで出しておく) */
  /* 演出が始まるとき: 話している声を止める。スマホは少し遅れて鳴っていることがあるので、話し終わって 7 秒以内の声もスマホで止める (声が重ならないように) */
  let tailCtl: AbortController | null = null, tailAt = 0;
  function hush() {
    if (tailCtl && Date.now() - tailAt < 7000) tailCtl.abort(); tailCtl = null;
    if (!speaking) return;
    remoteAbort?.abort(); remoteAbort = null; stopVoice(el); finishVoice?.();
  }
  async function speak(url: string, line: Record<GLang, string>, opt: { duck?: boolean; st?: string; credit?: string; arrival?: boolean } = {}) {
    if (!life.active || speaking) return false;
    const session = voiceSession;
    const controller = new AbortController(); remoteAbort = controller;
    speaking = true; lastAny = Date.now();
    // お父さんのスマホの音楽を先に下げる (届くまで 3 秒ほど)
    // スマホが鳴らす (音楽もスマホで小さくする)。返事が無ければ iPad が鳴らす
    let rm = false;
    if (c.remote()) {
      let timer: ReturnType<typeof setTimeout> | null = null;
      let onAbort: (() => void) | null = null;
      const canceled = new Promise<null>((resolve) => {
        onAbort = () => resolve(null);
        controller.signal.addEventListener("abort", onAbort, { once: true });
        timer = life.later(() => controller.abort(), 10000);
      });
      const result = await Promise.race([Promise.resolve().then(() => controller.signal.aborted ? null : c.send(url, line.en, controller.signal)).catch(() => null), canceled]);
      life.cancel(timer); if (onAbort) controller.signal.removeEventListener("abort", onAbort);
      if (result === null || controller.signal.aborted) {
        controller.abort();
        if (remoteAbort === controller) remoteAbort = null;
        if (isCurrent(session)) { speaking = false; if (opt.arrival) arrivalActive = false; }
        return false;
      }
      rm = result;
    }
    if (!rm && !c.remote() && opt.duck !== false) { c.duck(12); await life.wait(2600); }
    if (!isCurrent(session)) return false;
    const lang = c.state().lang;
    $("aiSub").innerHTML = [...line[lang]].map((ch, k) => `<span style="animation-delay:${k * 26}ms">${ch.replace(/[<&>]/g, "")}</span>`).join("");
    $("aiEn").textContent = lang === "en" ? "" : line.en;
    c.stage.classList.add("ai-talk"); $("aiSt").textContent = opt.credit ?? opt.st ?? "SPEAKING";
    try {
      const ctx = c.ac(); if (ctx && !src) { src = ctx.createMediaElementSource(el); an = ctx.createAnalyser(); an.fftSize = 128; src.connect(an); }
      // スマホから流すときは iPad からは鳴らさない (波形の動きだけ使う)
      if (an && ctx) { try { an.disconnect(); } catch { /* */ } if (!rm) an.connect(ctx.destination); }
    } catch { /* 分析なしで鳴らす */ }
    try { (el as any).muted = !!(rm && (window as any).__FA); } catch { /* */ } // スマホだけのとき: 声はスマホ側 (送迎画面) が鳴らすので、ここでは音を出さない (口の動きだけ)
    await new Promise<void>((ok) => {
      let ended = false, timer: ReturnType<typeof setTimeout> | null = null;
      const end = () => {
        if (ended) return;
        ended = true; life.cancel(timer);
        if (finishVoice === end) { el.onended = el.onerror = el.onloadedmetadata = null; finishVoice = null; }
        if (remoteAbort === controller) remoteAbort = null;
        ok();
      };
      finishVoice = end;
      el.onended = end; el.onerror = () => { controller.abort(); end(); }; el.muted = rm && !an;
      const arm = (ms: number) => { life.cancel(timer); timer = life.later(() => { controller.abort(); stopVoice(el); end(); }, ms); };
      el.onloadedmetadata = () => { if (Number.isFinite(el.duration) && el.duration > 0) arm(Math.max(20000, el.duration * 1000 + 5000)); };
      arm(20000); el.src = blobs[url] || url; playSafe(el, () => c.ac(), end);
    });
    tailCtl = controller; tailAt = Date.now();
    if (!isCurrent(session)) return false;
    // 字幕は話し終わってもしばらく残す (読むのがゆっくりな人のために・長い文ほど長く)
    const my = ++subTok, hold = Math.min(9000, 3500 + [...line[lang]].length * (lang === "en" ? 25 : 60));
    if (!opt.credit) $("aiSt").textContent = "ONLINE";
    life.later(() => { if (subTok === my) { c.stage.classList.remove("ai-talk"); $("aiSt").textContent = "ONLINE"; } }, hold);
    speaking = false; return true;
  }
  const once = (key: string, id: AiId, opt?: { force?: boolean; duck?: boolean; i?: number }) => { if (done.has(key)) return; void say(id, opt).then((ok) => { if (ok) done.add(key); }); };

  /* ---------- 毎秒: 今の状況を見て、話すことがあれば ---------- */
  function tick() {
    if (!life.active) return;
    const s = c.state(); if (!s.tripId || speaking) return;
    const now = Date.now(), el2 = (now - s.started) / 1000, rem = Math.max(0, s.total - s.d), u = s.total ? s.d / s.total : 0;
    const t = JST(now), hh = t.getUTCHours(), mm = t.getUTCMinutes(), minNow = hh * 60 + mm + t.getUTCSeconds() / 60;
    if (s.arrived) return;
    // 出発
    // お見送りは出発直後に忘れ物チェック (まだ引き返せるうちに)、口コミのお願いはその後
    if (el2 > 9) once("depart", s.dir === "in" ? "depart" : "forgot", { force: true });
    if (el2 > 40 && s.lang !== "en" && s.lang !== "ja" && done.has("depart")) once("subs", "subs"); // 日本語のゲストには言わない
    if (s.dir === "in" && el2 > 70) once("stay", "stay");
    if (s.dir === "out" && el2 > 80) once("review", "review");
    // 深夜の到着 (夜 10 時〜朝 2 時に出発したお迎え): 手短なあいさつ → 道の途中のひと言・案内 → 到着の手前
    if (s.dir === "in" && isLate(s.started)) {
      if (el2 > 26) once("lateIn", s.placeKey.startsWith("kix") && Math.random() < 0.4 ? "lateInAir" : "lateIn");
      if (el2 > 150) once("lateRoad", "lateRoad");
      if (u >= 0.35) once("lateTip", "lateTip");
      if (u >= 0.55 && done.has("lateRoad")) once("lateRoad2", "lateRoad");
      if (u >= 0.75 && done.has("lateTip")) once("lateTip2", "lateTip");
      if (rem < 1500 && s.total > 4000) once("lateNear", "lateNear");
    }
    // 空港へのお見送り: ターミナルの確認 → (朝 8 時前に出発なら) 早朝のひと言 → 持ち物 → ターミナルの案内
    const air = s.dir === "out" && s.placeKey.startsWith("kix"), dawn = air && JST(s.started).getUTCHours() < 8, t2 = s.placeKey === "kix2";
    if (air) {
      if (el2 > 28) once("termOk", t2 ? "term2ok" : "term1ok");
      if (dawn && el2 > 55) once("earlyGo", "earlyGo");
      if (el2 > 140) once("outCheck", "outCheck");
      if (u >= 0.4) once("termInfo", t2 ? "term2info" : "term1info");
      // 「橋の手前で起こします」があるので、橋より手前 (陸側) にいるときだけ
      if (dawn && el2 > 220 && s.ll && s.ll[1] > 135.3) once("earlyRoad", "earlyRoad");
      if (dawn && rem < 2500 && s.total > 8000) once("earlyNear", "earlyNear");
    }
    // 日根野駅へのお見送り (ユーモアモードのとき): 駅で役立つ話を 2 回まで。6〜8 分の道のりなので、口コミのお願いのあとと、道のりの 6 割で
    if (s.dir === "out" && s.placeKey === "hineno" && c.humor()) {
      if (el2 > 110) once("hinenoInfo1", "hinenoInfo");
      if (u >= 0.6 && done.has("hinenoInfo1")) once("hinenoInfo2", "hinenoInfo");
    }
    // 止まった / 走り出した / 長い停車
    const moving = (s.kmh ?? 0) > 12;
    if (!moving && (s.kmh ?? 99) < 3 && s.toDest > 400) {
      if (!stopT) stopT = now;
      if (now - stopT > 60000 && !stopSaid && !done.has("stopped")) void say("stopped").then((ok) => { if (ok) { stopSaid = true; done.add("stopped"); } });
      if (now - stopT > 180000 && !shopSaid) void say("shop").then((ok) => { if (ok) shopSaid = true; });
    } else if (moving) {
      if (stopSaid && !done.has("restart")) once("restart", "restart");
      stopT = 0;
    }
    // 速度 (80 / 100 / 120 km/h を 4 秒続けて超えたら 1 回。70 未満に落ちて 3 分たてば、また言う)
    const k = s.kmh ?? 0, lv = k >= 140 ? 140 : k >= 120 ? 120 : k >= 100 ? 100 : k >= 80 ? 80 : 0;
    if (lv > spdLv && done.has("depart")) { if (++spdN >= 4) { const want = lv; void say(`spd${want}` as AiId).then((ok) => { if (ok) { spdLv = want; spdAt = Date.now(); spdN = 0; } }); } } else spdN = 0;
    if (spdLv && k < 70 && now - spdAt > 180000) spdLv = 0;
    // ルートから外れた (20 秒続いたら)
    if (s.offroute) { if (!offT) offT = now; if (now - offT > 20000) once("offroute", "offroute"); } else offT = 0;
    // 距離
    if (u >= 0.5 && s.total > 4000) once("half", "half");
    if (rem < 5000 && s.total > 8000) once("km5", "km5");
    if (rem < 1000 && s.total > 2500) once("km1", "km1");
    if (s.dir === "in" && rem < 450) once("soon", "soon");
    // 遅れ・早い (予定のペースと比べて)
    const expect = s.baseMin * 60 * u, elP = (now - s.paceStart) / 1000;
    if (u > 0.15 && elP - expect > 240) once("late", "late");
    if (u > 0.4 && expect - elP > 180) once("early", "early");
    // 場所
    if (s.ll) {
      const [la, lo] = s.ll;
      // 橋の手前 (高速モードの前に)
      if (s.crossesBridge) {
        const toBridge = Math.min(Math.hypot((la - 34.41475) * 111000, (lo - 135.29395) * 91500), Math.hypot((la - 34.43725) * 111000, (lo - 135.26445) * 91500));
        // 準備のセリフ ("bridge") は BOOST の流れが必ず出す (下の prep)。ここでは言わない
        void toBridge;
      }
      if (Math.hypot((la - 34.4125) * 111000, (lo - 135.2935) * 91500) < 1500) once("sea", "sea");
      // お迎えで空港から橋に入ってすぐ (海王類・クラーケンなど。ユーモアモードのときだけ)
      if (s.dir === "in" && s.placeKey.startsWith("kix") && s.crossesBridge && Math.hypot((la - 34.4260) * 111000, (lo - 135.2792) * 91500) < 1700) once("bridgeIn", "bridgeIn");
      // りんくうゲートタワー (2 本建てて「門」にする予定が、バブル崩壊で 1 本だけ) が見えるあたりで 1 回
      { const toGate = Math.hypot((la - 34.4096) * 111000, (lo - 135.2957) * 91500); if (toGate < 4000 && toGate > 800 && moving) once("gatetower", "gatetower"); }
      if (!s.hasIzumiPoi && lo > 135.305 && s.dir === "in") once("izumi", "izumi");
      // 泉佐野に入ったら「タオル発祥の地」(お迎えのとき。お見送りは静かな時間の豆知識で)
      if (lo > 135.305 && s.dir === "in") once("fact:towel", "towel");
    }
    // 夕日・時刻・曜日・天気
    const ss = sunsetMin(now);
    if (minNow > ss - 16 && minNow < ss - 3) once("sunset", "sunset");
    { const zi = zoromeIdx(hh, mm); if (zi >= 0) once("zorome", "zorome", { i: zi }); } // その時刻のセリフ (11:11 / 22:22 / 12:34 …)
    if (el2 > 100) {
      if (hh >= 5 && hh < 10) once("tod", "morning"); else if (hh >= 19 || hh < 4) once("tod", "night");
      const dow = t.getUTCDay(); if (dow === 5 || dow === 6) once("friday", "friday");
      const w = s.weather;
      if (w) {
        if (rainy(w.code)) once("wx", "rain"); else if (w.temp >= 30) once("wx", "hot"); else if (w.temp <= 8) once("wx", "cold");
        else if (w.days?.[1] && rainy(w.days[1].code)) once("wx", "rain_tmrw");
      }
    }
    // 橋 (ブースト) を渡り終えたら最高速度のひと言
    if (boostEndAt && now - boostEndAt > 9000) once("topspeed", "topspeed");
    // 豆知識・おしゃべりは 3 分に 1 回くらい (ほかのひと言のすぐあとは避ける・同じものは 1 回の送迎で 1 回だけ)
    if (now - Math.max(chatAt, s.started) > AI_CHAT_MS && now - lastAny > AI_FACT_MS && now - lastAt > AI_GAP_MS) {
      const facts: AiId[] = [...(s.dir === "in" ? [] : (["towel"] as AiId[])), "nasu", ...(s.placeKey.startsWith("kix") ? (["kix"] as AiId[]) : []), ...(s.crossesBridge ? (["bridgefact"] as AiId[]) : [])];
      const left = facts.filter((f) => !done.has("fact:" + f));
      const chatLeft = aiAllowed("chat", c.humor()).filter((i) => !chatUsed.has(i));
      // 地元の豆知識と、おしゃべりを交互に
      if (left.length && (done.has("lastChat") || !chatLeft.length)) { const f = left[Math.floor(Math.random() * left.length)]; void say(f).then((ok) => { if (ok) { done.add("fact:" + f); done.delete("lastChat"); chatAt = Date.now(); } }); }
      else if (chatLeft.length) { const i = chatLeft[Math.floor(Math.random() * chatLeft.length)]; void say("chat", { i }).then((ok) => { if (ok) { chatUsed.add(i); done.add("lastChat"); chatAt = Date.now(); } }); }
    }
  }

  function event(e: "arrive" | "song" | "boostEnd") {
    const s = c.state(); if (!s.tripId) return;
    if (e === "arrive") {
      if (arrivalTrip === s.tripId) return;
      const session = voiceSession, tripId = s.tripId;
      arrivalTrip = tripId; arrivalActive = true;
      life.later(() => { if (isCurrent(session) && arrivalTrip === tripId) arrivalActive = false; }, 30 * 60 * 1000);
      life.later(() => {
        if (!isCurrent(session) || !arrivalActive || c.state().tripId !== tripId) { if (arrivalTrip === tripId) arrivalActive = false; return; }
        void (s.dir === "in" ? arrival(tripId) : farewell(tripId)).finally(() => { if (isCurrent(session) && arrivalTrip === tripId) arrivalActive = false; });
      }, 7000);
    }
    if (e === "song" && Date.now() - s.started > 60000) void say("song");
    if (e === "boostEnd") boostEndAt = Date.now();
  }

  /** お見送りの到着: 行き先に合わせたひと言 (映画のオマージュ) → 少し間をおいて締め (bye)。
   *  オマージュはユーモアモードのときだけ (オフなら締めのふつうのひと言だけ)。
   *  空港 = byeAir か byeLag (時差ぼけ) を半々 / りんくう往来北 (アウトレット) = byeShop / 駅 (りんくうタウン・日根野) = byeTrain。
   *  雨・朝 7 時前・夜 9 時以降の空港 は、半分くらいの確率でそちらのひと言にする */
  /** お迎えの到着: 照明のひと言。夜 10 時〜朝 5 時は「忍者のように静かに」(ユーモアモードのとき) */
  async function arrivalLine(id: AiId, session: number, tripId: string) {
    while (isCurrent(session) && arrivalActive && arrivalTrip === tripId && c.state().tripId === tripId && (speaking || c.voiceBusy())) await life.wait(500);
    if (!isCurrent(session) || !arrivalActive || arrivalTrip !== tripId || c.state().tripId !== tripId) return false;
    return say(id, { force: !c.quiet(), arrival: true });
  }
  async function arrival(tripId: string) {
    const session = voiceSession;
    const hh = JST(Date.now()).getUTCHours();
    const s = c.state(), late = isLate(s.started);
    let ok = (hh >= 22 || hh < 5) && (await arrivalLine("lightsLate", session, tripId));
    if (!isCurrent(session) || c.state().tripId !== tripId) return;
    if (!ok) ok = await arrivalLine("lights", session, tripId);
    // 深夜の到着: 照明のひと言のあとに、静かなおやすみのひと言 (和室ならときどきお布団の話)
    if (!isCurrent(session) || c.state().tripId !== tripId) return;
    if (late) { if (ok) await life.wait(1200); if (!isCurrent(session) || c.state().tripId !== tripId) return; await arrivalLine(s.wa && Math.random() < 0.3 ? "lateArrWa" : "lateArr", session, tripId); }
  }
  async function farewell(tripId: string) {
    const session = voiceSession;
    const s = c.state(), hh = JST(Date.now()).getUTCHours(), air = s.placeKey.startsWith("kix");
    const dest: AiId | null = air ? (Math.random() < 0.5 ? "byeLag" : "byeAir") : s.placeKey === "r833" ? "byeShop" : s.placeKey === "rinku" || s.placeKey === "hineno" ? "byeTrain" : null;
    if (air && (await arrivalLine("outSeat", session, tripId))) await life.wait(1200); // 座席・足元の忘れ物
    if (!isCurrent(session) || c.state().tripId !== tripId) return;
    const extra: AiId[] = [...(s.weather && rainy(s.weather.code) ? (["byeRain"] as AiId[]) : []), ...(hh < 7 ? (["byeEarly"] as AiId[]) : []), ...(air && JST(s.started).getUTCHours() < 8 ? (["byeDawn"] as AiId[]) : []), ...(air && hh >= 21 ? (["byeNight"] as AiId[]) : [])];
    const first = extra.length && (!dest || Math.random() < 0.5) ? extra[Math.floor(Math.random() * extra.length)] : dest;
    if (first && (await arrivalLine(first, session, tripId))) await life.wait(1200);
    if (!isCurrent(session) || c.state().tripId !== tripId) return;
    await arrivalLine("bye", session, tripId);
  }

  /* ---------- ゲストが光の玉を押す → 質問メニュー ---------- */
  const TQ: Record<GLang, string> = { zh: "问问 ASTRAEA", ja: "ASTRAEA に聞く", en: "ASK ASTRAEA", ko: "ASTRAEA에게 묻기" };
  let menuT: ReturnType<typeof setTimeout> | null = null; const asked: Record<string, number> = {}; const lastQ: Record<string, number> = {};
  function menu() {
    const s = c.state(), lang = s.lang, near = !!s.tripId && (s.arrived || Math.max(0, s.total - s.d) < 3000);
    const qs = GUEST_Q.filter((q) => (q.id !== "lights" || (near && s.dir === "in")) && (q.id !== "checkin" || c.hasCheckin()));
    const items = [...qs.map((q) => ({ id: q.id, icon: q.icon, t: q.q[lang] })), ...(s.dir === "in" ? [{ id: "guide", icon: "🔑", t: GUIDE_Q[lang] }] : [])];
    const m = $("aiMenu");
    m.innerHTML = `<div class="mt"><span>✦ ${TQ[lang]}</span><button data-x>✕</button></div>` + items.map((q, k) => `<button data-q="${q.id}" class="${q.id === "lights" || q.id === "guide" ? "hot" : ""}" style="animation-delay:${k * 45}ms"><i>${q.icon}</i><span>${q.t.replace(/[<&>]/g, "")}</span></button>`).join("");
    m.querySelectorAll<HTMLElement>("[data-q]").forEach((b) => (b.onclick = (e) => { e.stopPropagation(); closeMenu(); void ask(b.dataset.q!); }));
    (m.querySelector("[data-x]") as HTMLElement).onclick = (e) => { e.stopPropagation(); closeMenu(); };
    m.classList.add("on"); life.cancel(menuT); menuT = life.later(closeMenu, 12000);
  }
  function closeMenu() { $("aiMenu").classList.remove("on"); life.cancel(menuT); menuT = null; }
  $("aiDot").onclick = (ev) => { ev.stopPropagation(); if ($("aiMenu").classList.contains("on")) closeMenu(); else menu(); };
  async function ask(id: string) {
    const session = voiceSession;
    if (!isCurrent(session)) return;
    if (id === "guide") { c.guide(); return; }
    const q = GUEST_Q.find((x) => x.id === id); if (!q) return;
    // 話している途中なら、終わるまで待つ (最大 20 秒)
    for (let k = 0; speaking && k < 40; k++) await life.wait(500);
    if (!isCurrent(session)) return;
    asked[id] = (asked[id] || 0) + 1;
    if (asked[id] === 3 && id !== "lights" && id !== "checkin") { const i = (lastQ.rep = ((lastQ.rep ?? -1) + 1) % REPEAT.length); await speak(guestAudio("repeat", i), REPEAT[i], { st: "TO: GUEST" }); return; }
    let i: number;
    if (id === "weather") i = weatherAnswer(c.state().weather?.days?.[1]?.code);
    else { i = Math.floor(Math.random() * q.v.length); if (q.v.length > 1 && i === lastQ[id]) i = (i + 1) % q.v.length; }
    lastQ[id] = i;
    if (id === "lights") c.roomLights();
    if (id === "checkin") life.later(() => c.checkin(), 700);
    await speak(guestAudio(id, i), q.v[i], { st: "TO: GUEST" });
  }

  /* ---------- お父さんの指示 (スマホのボタン・声) ---------- */
  let lastCmd: number | null = null, cmdWait = 0; const lastC: Record<string, number> = {};
  function command(cmd: { c: string; n: number; auto?: boolean } | null) {
    if (!life.active || !cmd || typeof cmd.n !== "number") return;
    if (lastCmd == null) { lastCmd = cmd.n; if (Date.now() - cmd.n > 20000) return; } // 前の送迎の指示は実行しない
    else if (cmd.n <= lastCmd) return;
    lastCmd = cmd.n;
    // 画面を出す指示も、声・演出 (部屋紹介・Starlink など) が終わってから (演出を途中で切らない。最大 3 分待つ)
    const whenFree = (f: () => void) => { const t0 = Date.now(); const g = () => { if ((speaking || c.voiceBusy()) && Date.now() - t0 < 180000) { life.later(g, 500); return; } f(); }; g(); };
    if (cmd.c === "guide") { whenFree(() => c.guide()); return; }
    if (cmd.c === "qr") { c.conQr(); return; } // QR は右下の枠 (演出のじゃまをしない) なので、すぐ
    if (cmd.c === "holo") { whenFree(() => c.holo()); return; }
    if (cmd.c.startsWith("airport_")) { whenFree(() => c.airport(cmd.c)); return; }
    if (cmd.c === "unknown") { const i = (lastC.unknown = ((lastC.unknown ?? -1) + 1) % UNKNOWN.length); void speak(captainAudio("unknown", i), UNKNOWN[i], { st: "TO: CAPTAIN", duck: false }); return; }
    const k = CAPTAIN.find((x) => x.id === cmd.c); if (!k) return;
    let i = Math.floor(Math.random() * k.v.length); if (k.v.length > 1 && i === lastC[k.id]) i = (i + 1) % k.v.length; lastC[k.id] = i;
    if (k.id === "checkin") life.later(() => c.checkin(), 700);
    // 乗車時の自動準備 (auto) は、乗車のあいさつが終わってから話す (下の go が、ほかの声・ホログラムが終わるのを待つ)
    const wait = cmd.auto ? 3000 : 0;
    // 乗車時の自動準備はエアコンだけ (明かりは着いてから) なので、iPad のお部屋の明かりは点けない
    if (k.id === "room" && !cmd.auto) life.later(() => c.roomLit(), 4000);
    // 話している途中なら、終わってから
    // ほかの声 (道案内・あいさつ)・部屋紹介ホログラムの途中なら、それが終わってから (声を重ねない。最大 2 分待つ)
    const t0 = Date.now(); cmdWait++; let counted = true;
    const go = () => { if (speaking || (c.voiceBusy() && Date.now() - t0 < 120000)) { life.later(go, 500); return; } if (counted) { counted = false; cmdWait = Math.max(0, cmdWait - 1); } if (k.id === "room") c.roomFx?.(); void speak(captainAudio(k.id, i), k.v[i], { st: "TO: CAPTAIN" }); };
    if (wait) life.later(go, wait); else go();
  }

  /* ---------- 光の玉 (声に合わせて揺れる) ---------- */
  const FB = new Uint8Array(64);
  const draw = (cv: HTMLCanvasElement, big: boolean, lv: number, k: number) => {
    const g = cv.getContext("2d")!, w = cv.width, cx = w / 2; g.clearRect(0, 0, w, w);
    const R = w * (big ? 0.2 : 0.24) * (1 + lv * 0.5);
    let gr = g.createRadialGradient(cx, cx, 0, cx, cx, R * 1.9); gr.addColorStop(0, `rgba(120,230,255,${0.3 + lv * 0.5})`); gr.addColorStop(1, "rgba(0,140,255,0)"); g.fillStyle = gr; g.fillRect(0, 0, w, w);
    g.lineWidth = w / 110;
    for (let r = 0; r < 3; r++) {
      g.strokeStyle = `rgba(143,240,255,${0.25 + 0.2 * r})`; g.beginPath();
      for (let a = 0; a <= 48; a++) { const th = (a / 48) * 6.283, rr = R - r * R * 0.18 + Math.sin(th * (3 + r) + k * (1.2 + r * 0.4)) * (R * 0.06 + lv * R * 0.35) * (r ? 0.6 : 1); const x = cx + Math.cos(th) * rr, y = cx + Math.sin(th) * rr; if (a) g.lineTo(x, y); else g.moveTo(x, y); }
      g.closePath(); g.stroke();
    }
    gr = g.createRadialGradient(cx - R * 0.15, cx - R * 0.2, 1, cx, cx, R * 0.75); gr.addColorStop(0, "#eaffff"); gr.addColorStop(0.4, "#5fe3ff"); gr.addColorStop(1, "rgba(0,90,200,.2)");
    g.fillStyle = gr; g.beginPath(); g.arc(cx, cx, R * 0.72, 0, 6.283); g.fill();
  };
  let lastF = 0;
  const loop = (n: number) => {
    life.frame(loop);
    if (document.hidden || (window as any).__CAB_BG || !c.stage.classList.contains("trip") || n - lastF < ((window as any).__CAB_LITE ? 66 : 45)) return; lastF = n; // 毎秒 22 コマほど (スマホは 15 コマ)
    const map = $("map");
    const dot = !map.classList.contains("holo-on") && !map.classList.contains("boost") && !map.classList.contains("boost-charge") && !(c.stage.classList.contains("np-on") && c.stage.dataset.np === "C");
    const orb = c.stage.classList.contains("ai-talk") && !c.stage.classList.contains("phone-hud");
    if (!dot && !orb) return;
    let lv = 0; if (speaking && an) { an.getByteFrequencyData(FB); for (let i = 1; i < 24; i++) lv += FB[i]; lv /= 23 * 255; }
    const k = n / 1000;
    if (dot) draw($("aiDotC") as HTMLCanvasElement, false, lv, k);
    if (orb) draw($("aiOrb") as HTMLCanvasElement, true, lv, k);
  };
  life.frame(loop);

  const urls = () => (Object.keys(AI_LINES) as AiId[]).flatMap((id) => AI_LINES[id].v.map((_, i) => aiAudio(id, i))).concat(talkAudioUrls());
  /** 声を先に読み込む (保存済みなら iPad の中から) */
  function preload() {
    // スマホだけのとき: 声はスマホ側 (HIROSHI DRIVE) が鳴らすので、ここで約 12MB を iPhone のメモリに抱えない (保存済みの声はそのまま URL で鳴る)
    if (!life.active || (window as any).__CAB_LITE) return;
    void (async () => { for (const u of urls()) { if (!life.active) break; if (blobs[u]) continue; try { const r = await fetch(u, { signal: preloadAbort.signal }); if (r.ok) { const blob = await r.blob(); if (life.active) blobs[u] = URL.createObjectURL(blob); } } catch { /* 次へ */ } } })();
  }
  /** BOOST の準備のセリフ: 前の音声が終わってから話す。 */
  async function prep(): Promise<boolean> {
    const session = voiceSession;
    const tripId = c.state().tripId;
    while (isCurrent(session) && c.state().tripId === tripId && (speaking || c.voiceBusy())) await life.wait(250);
    if (!isCurrent(session) || c.state().tripId !== tripId) return false;
    done.add("bridge");
    return say("bridge", { force: true, duck: false });
  }
  async function forgot(): Promise<boolean> {
    const session = voiceSession;
    const tripId = c.state().tripId;
    if (!isCurrent(session)) return false;
    if (done.has("depart")) return false;
    while (isCurrent(session) && c.state().tripId === tripId && (speaking || c.voiceBusy())) await life.wait(250);
    if (!isCurrent(session) || c.state().tripId !== tripId || done.has("depart")) return false;
    done.add("depart");
    return say("forgot", { force: true });
  }
  /** 旅立ちモードのお知らせ: 0 = 電車に乗る人 / 1 = 関空へ直接 / 2 = ユーモアモード (電車の人だけ)。1 回の送迎で 1 回 */
  async function depMode(kix: boolean, onStart?: () => void): Promise<boolean> {
    const session = voiceSession;
    const tripId = c.state().tripId;
    if (!isCurrent(session) || done.has("depMode") || c.quiet()) return false;
    // ほかの声・BOOST (準備〜演出) が終わるまで待つ。到着まで 2 分を切ったら話さない (到着のひと言を優先)
    const left = () => { const s = c.state(); return s.total > 0 ? s.baseMin * Math.max(0, s.total - s.d) / s.total : 99; };
    while (isCurrent(session) && c.state().tripId === tripId && !c.state().arrived && (speaking || c.voiceBusy() || c.state().boosting || c.state().prep)) await life.wait(250);
    if (!isCurrent(session) || c.state().tripId !== tripId || done.has("depMode") || c.state().arrived || left() < 2) return false;
    done.add("depMode");
    const i = kix ? 1 : c.humor() ? 2 : 0;
    lastAt = Date.now();
    try { onStart?.(); } catch { /* ignore */ }
    return speak(aiAudio("depMode", i).replace("/depMode-", "/depModeL-"), AI_LINES.depMode.v[i] as AiLine, { duck: true }); // 声を大きく作り直した版 (音楽のあとで小さく聞こえたため)
  }
  function dispose() {
    if (!life.active) return;
    life.dispose(); reset(); preloadAbort.abort(); releaseVoice(el);
    el.onended = el.onerror = null;
    src?.disconnect(); an?.disconnect();
    Object.values(blobs).forEach((url) => URL.revokeObjectURL(url));
  }
  return { dispose, hush, depMode, departDone: () => { done.add("depart"); done.add("outCheck"); }, tick, event, prep, reset, preload, urls, command, forgot, waiting: () => cmdWait > 0, busy: () => speaking, arrivalPending: () => arrivalActive && arrivalTrip === c.state().tripId, closeMenu, unlock: () => unlockAudio(el, urls()[0]) };
}
