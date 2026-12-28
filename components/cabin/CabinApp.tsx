"use client";
import { sharedAc, directOn } from "@/lib/sharedAc";
import { welcomeAssets, type WelcomeQ } from "@/lib/welcomeAssets";
import { AIR_ASSETS } from "@/lib/cabinAirAssets";
import { installFxAudio } from "@/lib/fxAudio";
import { CABIN_LITE_KEYFRAMES } from "@/lib/cabinLiteCss";

/**
 * 車内 iPad (お客さん用の画面)。お父さんのスマホで「出発」を押すと、3 秒以内にこの画面が送迎に切り替わる。
 *   ・待機中: CRANE NEST のロゴ・時計・天気
 *   ・送迎中: 地図・到着予想・観光案内・高速モード・部屋の写真・到着の演出 (cabinEngine)
 *   ・位置: この iPad の GPS (Wi-Fi + Cellular モデル)。無い / 弱いときはお父さんのスマホの位置
 *   ・右下の ⚙: この iPad に保存 (声・効果音・写真・地図) / テスト走行 / 名前の変更
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { useWake, wakeBadge, WakeSheet } from "@/components/cabin/CabinWake";
import QRCode from "qrcode";
import { TRIP_HTML } from "@/components/cabin/cabinMarkup";
import { createEngine, tileCount, type Engine } from "@/components/cabin/cabinEngine";
import { createDeadhead, type Deadhead } from "@/components/cabin/cabinDeadhead";
import { createPhoneMusic } from "@/components/cabin/cabinPhoneMusic";
import { TOILET_IMG } from "@/components/cabin/cabinToilet";
import { TOILET_VOICE, toiletAudio, type ToiletKey } from "@/lib/cabinToilet";
import { LOCK_IMG, LOCK_VOICE, lockAudio, type LockKey } from "@/lib/cabinLock";
import { DH_LINES, dhAudio } from "@/lib/cabinDeadheadLines";
import type { CabinRoom, CabinTrip } from "@/lib/cabinData";
import type { CabinTrack, NowPlaying } from "@/lib/cabinMusic";
import { acModeFor, type LL, type GLang } from "@/lib/cabinGeo";
import { SFX_MARK } from "@/lib/remoteVoice";
import { createDepartureSender, type DepartureCue } from "@/lib/departRelay";
import { createSecureChannel } from "@/lib/departSecure";
import { loadDepartureKey } from "@/lib/departKey";
import { rtJoinMsg, rtKick, rtSend, rtOn, CABIN_CH } from "@/lib/rtKick";
import { playbackSession } from "@/lib/iosAudio";
import { APP_VER } from "@/lib/appVer";
import { phoneId } from "@/lib/drvPhone";
import { setCabBloom } from "@/components/cabin/cabinBloom";
import { fxLogRead, fxLogClear, fxLogSend, fxLogText, type FxRec, fxLogNote } from "@/lib/cabinFxLog";
import { aliveInit, aliveTrip, crashesIn } from "@/lib/cabinSafe";
import { installErrLog } from "@/lib/errLog";

const WX = { lat: 34.4066, lng: 135.3269 };
const POLL_MS = 3000;
const OWN_FRESH_MS = 6000;   // iPad の GPS がこれより新しければ、スマホの位置は使わない
const GOOD_ACC = 60;         // この精度 (m) より良ければ使う

function loadLeaflet(): Promise<void> {
  const w = window as any;
  if (w.L) return Promise.resolve();
  return new Promise((ok, ng) => {
    const css = document.createElement("link"); css.rel = "stylesheet"; css.href = "/cabin/leaflet/leaflet.css"; document.head.appendChild(css);
    const s = document.createElement("script"); s.src = "/cabin/leaflet/leaflet.js"; s.onload = () => ok(); s.onerror = () => ng(new Error("leaflet")); document.head.appendChild(s);
  });
}

/** スマホで動かす車内画面 (/cabin?phone=1): お父さんのスマホの送迎画面の中に出す。iPad がつながっていないときだけ、こちらが「動かし役」 */
const PHONE = typeof window !== "undefined" && /[?&]phone=1/.test(location.search);
// スマホだけのとき: 車内画面の音は HIROSHI DRIVE の Web Audio で鳴らす (audio 要素だと CarPlay の「再生中」の歌詞が消えるため)
if (PHONE) installFxAudio();
// スマホ (軽量): ぼかし入りの動きを、ぼかし無しの同じ動きに置き換える (iPhone のメモリと処理を減らす)
if (PHONE && typeof document !== "undefined") { const st = document.createElement("style"); st.id = "cabLiteKf"; st.textContent = CABIN_LITE_KEYFRAMES; document.head.appendChild(st); }
const PHONE_SAVE = PHONE && /[?&]save=1/.test(location.search);
/** メモリ 4GB クラスの iPhone (iPhone 11/12/13・mini・X など。お父さん・妹さん)。画面の実寸で見分ける。6GB 以上の 14 Pro/15/16 系 (1179・1206・1284・1290・1320 幅) は対象外 */
const LOWMEM = PHONE && (() => { try { if (!/iPhone/.test(navigator.userAgent) && !/[?&]lowmem=1/.test(location.search)) return false; if (/[?&]lowmem=1/.test(location.search)) return true; const w = Math.round(Math.min(screen.width, screen.height) * (devicePixelRatio || 1)); return ![1179, 1206, 1284, 1290, 1320].includes(w); } catch { return false; } })();
const PHONE_DEV = { id: "phone", name: "📱 PHONE" };
const THREE_URLS = ["https://cdnjs.cloudflare.com/ajax/libs/three.js/r128/three.min.js", ...["shaders/CopyShader", "shaders/LuminosityHighPassShader", "postprocessing/EffectComposer", "postprocessing/RenderPass", "postprocessing/ShaderPass", "postprocessing/UnrealBloomPass"].map((p) => `https://cdn.jsdelivr.net/npm/three@0.128.0/examples/js/${p}.js`)];
/* スマホ: 軽量モード (重いとクラッシュするので)。お父さんの画面で「戻る」で隠している間は、描くのを止める */
/* 確認用: /cabin?phone=1&test=kix-in でテスト走行。&lite=0 で iPad と同じ (軽量にしない) */
const TEST = typeof window !== "undefined" ? (location.search.match(/[?&]test=(kix|kix2|rinku|r833|hineno)-(in|out)/) ?? null) : null;
/* 確認用: テスト走行に &theme=bloom を付けると ✿ ブルームで走る (本番は予約の ✿ スペシャルで自動) */
const TEST_BLOOM = !!TEST && typeof window !== "undefined" && /[?&]theme=bloom/.test(location.search);
if (PHONE && !/[?&]lite=0/.test(location.search)) {
  const W = window as any; W.__CAB_LITE = 1; { const m = location.search.match(/[?&]hq=(std|lite|ul|xs|off|cine)/); W.__CAB_HQ = m ? m[1] : "xs"; if (W.__CAB_HQ === "cine") { W.__CAB_HQ = "xs"; W.__CAB_CINE = 1; document.documentElement.classList.add("cine"); } }
  /* 落ちたあとの「軽い起動」: 送迎中に画面が見えたまま落ちて開き直されたとき (cabinSafe の生きている印が残っている = 5 分以内・ふつうに閉じていない)
     → この画面のあいだは、地図を画像を使わないホログラム地図 (シネマ版と同じ) にして、60 秒は 3D の演出を始めない。開き直してすぐまた落ちるのを止める */
  try {
    const q0 = W.__CAB_CINE ? "cine" : W.__CAB_HQ;
    W.__CAB_PREVQ = localStorage.getItem("cabQ") || null; localStorage.setItem("cabQ", q0);
    const a = JSON.parse(localStorage.getItem("cabAlive") || "null");
    if (a && typeof a.t === "number" && !a.c && !a.h && Date.now() - a.t < 5 * 60e3) {
      W.__CAB_RECOVER = 1; W.__CAB_COOL = Math.max(Number(W.__CAB_COOL) || 0, Date.now() + 60000);
      if (!W.__CAB_CINE) { W.__CAB_CINE = 1; document.documentElement.classList.add("cine"); }
      setTimeout(() => { try { fxLogNote(`recover: light boot (was ${W.__CAB_PREVQ || "?"})`); } catch { /* */ } }, 3000);
    }
  } catch { /* 印が読めなくても送迎は続ける */ } /* 超軽量（シネマ版）: 演出は最軽量と同じ・地図だけホログラム地図 (cabinHoloMap) */ document.documentElement.classList.add("lite");
  // 📱 スマホだけ: HIROSHI DRIVE がお部屋の確認の声を流している間 (ms)。ASTRAEA の声 (旅立ちモードのお知らせなど) を重ねない
  window.addEventListener("message", (e) => { if (e.origin === location.origin && e.data && typeof e.data.cabExtV === "number") W.__CAB_EXTV = e.data.cabExtV > 0 ? Date.now() + Math.min(e.data.cabExtV, 15000) : 0; });
  window.addEventListener("message", (e) => { if (e.origin === location.origin && e.data && typeof e.data.cabBg === "boolean") { W.__CAB_BGP = e.data.cabBg; W.__CAB_BG = e.data.cabBg || !!W.__CAB_FX || !!W.__CAB_RFX || !!W.__CAB_TRNV; document.documentElement.classList.toggle("bg", e.data.cabBg); }
    // お父さんのスマホで「お部屋の自動オン/オフ」の演出が出ている間は、車内画面の走行画面 (3D) と地図を止める (重ねると iPhone がカクつく・落ちる)
    if (e.origin === location.origin && e.data && e.data.cab === 1 && typeof e.data.roomFx === "boolean") { W.__CAB_RFX = e.data.roomFx; if (!e.data.roomFx) W.__CAB_RFXEND = Date.now(); if (e.data.roomFx) W.__CAB_BG = true; else W.__CAB_BG = !!W.__CAB_BGP || !!W.__CAB_FX || !!W.__CAB_TRNV; } });
  // 重くなったら、次の 3D を待たせる: 演出の出ていない地図の画面が 4 秒続けて 1 秒 10 コマ未満 → 45 秒は 3D の演出を始めない (落ちる手前で休ませる)
  try {
    let n = 0, t0 = 0, low = 0;
    const f = (t: number) => {
      requestAnimationFrame(f); if (!t0) { t0 = t; return; } n++;
      if (t - t0 < 1000) return;
      const fps = (n * 1000) / (t - t0); n = 0; t0 = t;
      if (document.hidden || W.__CAB_BG || W.__CAB_FX) { low = 0; return; }
      if (fps < 10) { if (++low >= 4) { low = 0; if (Date.now() > (Number(W.__CAB_COOL) || 0)) fxLogNote(`cool: slow ${Math.round(fps)}fps`); W.__CAB_COOL = Math.max(Number(W.__CAB_COOL) || 0, Date.now() + (W.__CAB_CINE ? 20000 : 45000)); } } else low = 0;
    };
    requestAnimationFrame(f);
  } catch { /* 見張れなくても送迎は続ける */ }
}
/* 送迎中ずっとの見張り (lib/cabinSafe): 演出の外で落ちたときも「どこで」を記録に残す。
   スマホだけの送迎で落ちたら、その送迎の残りを守る: 1 回目 = 残りの演出は全部 安全モード + 45 秒あける / 2 回目 = 3D の演出は出さない (地図・声・QR は続く) */
installErrLog("cab");
if (typeof window !== "undefined") { try { aliveInit(() => (document.querySelector(".stage.dh-on") ? "dh" : "map")); } catch { /* 記録できなくても送迎は続ける */ } }
let guardNoted = "";
function guardTrip(id: string) {
  try {
    aliveTrip(id);
    const W = window as any; if (!W.__CAB_LITE) return;
    // シネマ版 (地図が軽い): 1 回落ちても控えめにしない。2 回で控えめ (安全モード + 20 秒あける)、3 回で 3D を止める
    const n0 = crashesIn(id), n = W.__CAB_CINE ? (n0 >= 3 ? 2 : n0 === 2 ? 1 : 0) : n0;
    if (n >= 2) { if (W.__CAB_HQ !== "off") { W.__CAB_HQ0 = W.__CAB_HQ; W.__CAB_HQ = "off"; } }
    else { if (W.__CAB_HQ0) { W.__CAB_HQ = W.__CAB_HQ0; W.__CAB_HQ0 = null; } W.__CAB_SAFEALL = n === 1; if (n === 1 && !W.__CAB_COOL) W.__CAB_COOL = Date.now() + (W.__CAB_CINE ? 20000 : 45000); }
    if (n && guardNoted !== `${id}:${n}`) { guardNoted = `${id}:${n}`; fxLogNote(n >= 2 ? `guard x${n}: 3D off` : "guard x1: safe all"); }
  } catch { /* ignore */ }
}
const toParent = (m: Record<string, unknown>) => { try { if (window.parent !== window) window.parent.postMessage({ cab: 1, ...m }, location.origin); } catch { /* ignore */ } };

export default function CabinApp({ rooms }: { rooms: CabinRoom[] }) {
  const root = useRef<HTMLDivElement>(null);
  const host = useRef<HTMLDivElement>(null);
  const [newVer, setNewVer] = useState<string | null>(null); // サーバーのほうが新しい版 (この画面は古いまま)
  const srvLang = useRef<string | null>(null); // サーバーの送迎の言語 (変わったら切り替える)
  const langHold = useRef(0); // iPad で選んだ直後は、サーバーの古い言語で戻さない // 送迎画面の中身 (React は触らない。engine が直接動かす)
  const eng = useRef<Engine | null>(null);
  const [arrMode, setArrMode] = useState<"new" | "old">("new");
  useEffect(() => { try { if (localStorage.getItem("cabArrive") === "old") setArrMode("old"); } catch { /* ignore */ } }, []);
  const setArr = (m: "new" | "old") => { setArrMode(m); try { localStorage.setItem("cabArrive", m); } catch { /* ignore */ } };
  /* 1 号車の新しい演出 (到着・お迎え・BOOST) を使うか。スマホだけのときはいつも新しい演出。iPad はここで選ぶ (前の演出も残す) */
  const [arrU, setArrU] = useState(false), [pickU, setPickU] = useState(false), [boostU, setBoostU] = useState(false);
  useEffect(() => { try { setArrU(localStorage.getItem("cabArr") === "unit01"); setPickU(localStorage.getItem("cabPick") === "unit01"); setBoostU(localStorage.getItem("cabBoost") === "unit01"); } catch { /* ignore */ } }, []);
  const setU = (k: string, on: boolean, f: (v: boolean) => void) => { f(on); try { localStorage.setItem(k, on ? "unit01" : k === "cabBoost" ? "classic" : "holo"); } catch { /* ignore */ } };
  // 🛰 衛星リンク (Starlink) の演出: 新しい版 (ホログラムの地球 + 衛星群) / 以前の版
  const [satMode, setSatMode] = useState<"holo" | "new" | "v1" | "old">("holo");
  const [depMode, setDepMode] = useState<"unit01" | "holo">("unit01");
  const [fxTxt, setFxTxt] = useState<string | null>(null);
  const fxAll = async () => {
    setFxTxt("読み込み中…"); await fxLogSend();
    const j = await fetch("/api/cabin/fxlog?n=300", { cache: "no-store" }).then((r) => r.json()).catch(() => null);
    setFxTxt(j?.ok ? (j.recs.length ? fxLogText(j.recs as FxRec[]) : "まだ記録はありません") : "サーバーの記録を読めませんでした（通信・ログインを確認）");
  };
  useEffect(() => { try { if (localStorage.getItem("cabDep") === "holo") setDepMode("holo"); } catch { /* ignore */ } }, []);
  const setDep = (m: "unit01" | "holo") => { setDepMode(m); try { localStorage.setItem("cabDep", m); } catch { /* ignore */ } };
  useEffect(() => { try { const v = localStorage.getItem("cabSat"); if (v === "old" || v === "v1" || v === "new") setSatMode(v); } catch { /* ignore */ } }, []);
  const setSat = (m: "holo" | "new" | "v1" | "old") => { setSatMode(m); try { localStorage.setItem("cabSat", m); } catch { /* ignore */ } };
  const dhRef = useRef<Deadhead | null>(null);
  const ckLink = useRef<{ link: string; img: string | null } | null>(null); // 予約つきチェックイン QR // 回送モード (ゲストなし: 迎えに行く途中・送ったあとの帰り道)
  const [dev, setDev] = useState<{ id: string; name: string } | null>(null);
  const [needSetup, setNeedSetup] = useState(false);
  const [setupErr, setSetupErr] = useState("");
  const [name, setName] = useState("1号車");
  const [tapped, setTapped] = useState(false);
  const [menu, setMenu] = useState(false);
  const [gift, setGift] = useState<{ token: string; name: string | null; card: boolean } | null>(null);
  const [giftOpen, setGiftOpen] = useState<string | null>(null);
  const giftShown = useRef("");
  const [clock, setClock] = useState({ t: "--:--", d: "" });
  const [wx, setWx] = useState<{ temp: number; code: number } | null>(null);
  const [online, setOnline] = useState(true);
  const [msg, setMsg] = useState("");
  const [prog, setProg] = useState<{ label: string; p: number } | null>(null);
  const [saved, setSaved] = useState<number>(0);
  const [inTrip, setInTrip] = useState(false);
  const [gpsState, setGpsState] = useState<"?" | "yes" | "no">("?");
  const [standalone, setStandalone] = useState(true);
  useEffect(() => { setStandalone(!!(navigator as any).standalone || window.matchMedia("(display-mode: standalone)").matches); }, []);
  const toast = useCallback((s: string) => { setMsg(s); setTimeout(() => setMsg(""), 3500); }, []);

  // この iPad の GPS
  const own = useRef<{ ll: LL; kmh: number | null; t: number } | null>(null);
  const gps = useRef<{ has: boolean | null; since: number }>({ has: null, since: Date.now() });
  const phoneAt = useRef<string>("");
  // お父さんのスマホと直接 (Supabase Realtime): 位置・「声を鳴らせます」の印・声の返事が届いた時刻
  const rtx = useRef({ posAt: 0, prAt: 0, ack: 0 });
  const localSeen = useRef(0); // スマホだけ: 親から位置を直接もらえた時刻
  const direct = () => rtOn() && Date.now() - rtx.current.posAt < 6000 && Date.now() - rtx.current.prAt < 6000;
  const tripRef = useRef<CabinTrip | null>(null);
  const trackRef = useRef<CabinTrack | null>(null);
  /* スマホだけのとき: 親 (HIROSHI DRIVE) から今の曲を直接もらう。もらえたらサーバーの値より優先 */
  const localNp = (): { np: NowPlaying | null; track: CabinTrack | null } | null => {
    if (!PHONE) return null;
    try { const f = (window.parent as any)?.__cabLocalNp; if (typeof f !== "function") return null; const r = f(); return r && typeof r === "object" ? r : null; } catch { return null; }
  };
  const phoneMissUntil = useRef(0); // スマホが声の返事をしなかった → この時刻までは iPad が鳴らす
  const npWarned = useRef(false); // 再生中の曲 (曲名・カバー・歌詞)。変わったときだけサーバから来る

  /* ---------- 起動 ---------- */
  useEffect(() => {
    let live = true;
    let phoneMusic: ReturnType<typeof createPhoneMusic> | null = null;
    let departureSecure: ReturnType<typeof createSecureChannel> | null = null;
    let departureScene: "depart" | "satlink2" = "depart";
    const departure = createDepartureSender({ trip: () => live && !PHONE ? tripRef.current?.id ?? null : null,
      now: () => departureSecure?.now() ?? Date.now(), session: () => crypto.randomUUID(),
      send: (event, payload) => departureSecure?.send(event, payload) ?? false,
    });
    const departureFrame = (source: Window, scene: "depart" | "satlink2") => {
      if (!live || PHONE || !source) return false;
      return Array.from(document.querySelectorAll<HTMLIFrameElement>(".airov iframe")).some(frame => {
        try { return frame.contentWindow === source && new URL(frame.src, location.href).origin === location.origin && new URL(frame.src, location.href).pathname === `/cabin/air/${scene}.html`; } catch { return false; }
      });
    };
    const bridge = window as any;
    bridge.__departAudioPrepare = async (source: Window, scene: "depart" | "satlink2" = "depart") => {
      if ((scene !== "depart" && scene !== "satlink2") || !departureFrame(source, scene) || !tripRef.current || !rtOn() || !crypto?.subtle) return false;
      departure.stop(); departureSecure?.stop(); departureScene = scene;
      const id = tripRef.current.id;
      const secure = createSecureChannel({ crypto, load: (slot?: number) => loadDepartureKey(id, slot), now: Date.now, connected: rtOn,
        send: (event: string, payload: unknown) => rtSend(CABIN_CH, event, payload),
        receive: (event: string, payload: unknown) => departure.receive(event, payload),
      });
      departureSecure = secure;
      if (!(await secure.prepare()) || !departureFrame(source, scene) || tripRef.current?.id !== id || departureSecure !== secure) { secure.stop(); return false; }
      let ready = await departure.prepare(scene);
      // 送迎を始めた直後は、スマホがまだ準備中で返事が来ないことがある (12/18 は 4 回とも「返事なし」で、出発の効果音が車のスピーカーから出なかった)。
      // 返事が無いときだけ、あと 2 回聞き直す (1 回 6 秒まで)。スマホが「鳴らせない」と答えたときは聞き直さない
      for (let i = 0; scene === "depart" && i < 2 && !ready && !departure.why() && departureFrame(source, scene) && tripRef.current?.id === id && departureSecure === secure; i++) {
        fxLogNote(`dep audio ${scene}: retry ${i + 1}`);
        ready = await departure.prepare(scene);
      }
      // スマホから鳴らせなかった理由を残す (hidden = スマホの画面が裏 / sound = スマホの音が止まっていた / 空 = 返事なし)
      fxLogNote(`dep audio ${scene}: ${ready ? "phone" : departure.why() || "no answer"}`);
      if (!ready || !departureFrame(source, scene) || departureSecure !== secure) {
        if (departureSecure === secure) departure.stop();
        let timer: ReturnType<typeof setTimeout> | undefined;
        try { await Promise.race([secure.drain(), new Promise<void>(resolve => { timer = setTimeout(resolve, 2000); })]); }
        finally { clearTimeout(timer); secure.stop(); }
        return false;
      }
      return true;
    };
    bridge.__departAudioCue = (cue: DepartureCue, source: Window) => {
      if (!departureFrame(source, departureScene)) return false;
      const ok = departure.cue(cue);
      if (cue.kind === "stop" || !ok) {
        const secure = departureSecure; departureSecure = null;
        if (secure) {
          const timer = setTimeout(() => secure.stop(), 2000);
          void secure.drain().finally(() => { clearTimeout(timer); secure.stop(); });
        }
      }
      return ok;
    };
    rtJoinMsg(CABIN_CH, () => {}, (event, payload) => { if (live && event === "dep-ready" && departureSecure) void departureSecure.receive(event, payload); });
    try {
      const d = localStorage.getItem("cabDev");
      if (PHONE) { setDev(PHONE_DEV); setTapped(true); } // スマホ: 登録なし (送迎はどの機器向けでも出す)。音の準備はお父さんの画面で済んでいる
      else if (d) setDev(JSON.parse(d)); else setNeedSetup(true);
    } catch { setNeedSetup(true); }
    if ("serviceWorker" in navigator) navigator.serviceWorker.register("/cabin-sw.js", { scope: "/cabin" }).catch(() => {});
    void (async () => {
      try {
        await loadLeaflet();
        const routes = await (await fetch("/cabin/routes.json")).json();
        if (!live || !root.current || !host.current) return;
        if (!host.current.firstChild) host.current.innerHTML = TRIP_HTML;
        /* 声をスマホへ送り、スマホが「鳴らし始めた」と返事をするまで最大 5 秒待つ (初めての声はスマホが読み込むのに時間がかかる)。
           返事が無ければ false (iPad が自分で鳴らす)。そのあと 8 秒はスマホに任せない (毎回待たないように) */
        const sendVoice = async (id: string, u: string, s: string, signal?: AbortSignal): Promise<boolean> => {
          if (signal?.aborted) return false;
          let cancelSecure: ReturnType<typeof createSecureChannel> | null = null;
          if (signal && !PHONE && rtOn() && globalThis.crypto?.subtle) {
            const secure = createSecureChannel({ crypto, load: (slot?: number) => loadDepartureKey(id, slot), now: Date.now, connected: rtOn,
              send: (event: string, payload: unknown) => rtSend(CABIN_CH, event, payload), receive: () => {},
            });
            try { if (await secure.prepare()) { cancelSecure = secure; setTimeout(() => secure.stop(), 30000); } else secure.stop(); }
            catch { secure.stop(); }
            if (signal.aborted) { cancelSecure?.stop(); return false; }
          }
          let canceled = false;
          const watchCancel = (n: number, local: any = null) => {
            if (!signal) return;
            const cancel = () => {
              if (canceled) return; canceled = true;
              if (local) { try { local.__cabLocalCancel?.(n); } catch { /* unavailable */ } return; }
              if (cancelSecure?.send("voice-cancel", { t: id, n, at: cancelSecure.now() })) {
                const secure = cancelSecure, timer = setTimeout(() => secure.stop(), 2000);
                void secure.drain().finally(() => { clearTimeout(timer); secure.stop(); });
              }
              void (async () => {
                for (let attempt = 0; attempt < 3; attempt++) {
                  if (attempt) await new Promise((resolve) => setTimeout(resolve, attempt === 1 ? 150 : 500));
                  const controller = new AbortController(), timeout = setTimeout(() => controller.abort(), 2000);
                  try {
                    const response = await fetch("/api/cabin/state", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ op: "cancel_voice", trip: id, target: n }), signal: controller.signal });
                    const result = await response.json();
                    if (response.ok && result?.ok === true) return;
                  } catch { /* retry briefly */ }
                  finally { clearTimeout(timeout); }
                }
                toast("iPhoneへの音声停止を確認できません。再生が続く場合はiPhone側で停止してください。");
              })();
            };
            signal.addEventListener("abort", cancel, { once: true }); if (signal.aborted) cancel();
          };
          // 再生開始の返事だけが届かなかった可能性がある。取消が指示されるまで二重再生しない。
          const waitUncertain = async () => {
            if (signal && !signal.aborted) await new Promise<void>((resolve) => signal.addEventListener("abort", () => resolve(), { once: true }));
            return false;
          };
          // スマホだけ: 同じ iPhone の HIROSHI DRIVE へ直接渡す (サーバーを往復しない・電波が無くても鳴る)
          if (PHONE) {
            let P: any = null; try { P = window.parent as any; } catch { /* */ }
            const n = P && typeof P.__cabLocalVoice === "function" ? Number(P.__cabLocalVoice({ t: id, u, s })) : 0;
            if (n > 0) {
              watchCancel(n, P);
              if (signal?.aborted) return false;
              if (s === SFX_MARK) return true;
              const until = Date.now() + 5000;
              while (Date.now() < until) { await new Promise((ok) => setTimeout(ok, 80)); if (signal?.aborted) return false; if ((Number(P.__cabLocalAck) || 0) >= n) return true; if ((Number(P.__cabLocalNak) || 0) >= n) return false; }
              return waitUncertain(); // 応答不明: 取消されるまでローカルで重ねない
            }
          }
          const r = await fetch("/api/cabin/state", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ op: "say", trip: id, u, s }) }).then((x) => x.json()).catch(() => null);
          if (s === SFX_MARK) {
            if (r?.ok && Number(r?.n)) { rtSend(CABIN_CH, "v", { t: id, u, s, n: Number(r.n) }); return true; }
            // These responses prove no command was queued. A lost or ambiguous response does not.
            return !(r?.ok === false && ["UNAUTHORIZED", "BAD_URL", "VOICE_CONFLICT"].includes(r.error));
          }
          const n = Number(r?.n || 0);
          if (!r?.ok || !n) { phoneMissUntil.current = Date.now() + 8000; cancelSecure?.stop(); return waitUncertain(); }
          watchCancel(n);
          if (signal?.aborted) return false;
          rtSend(CABIN_CH, "v", { t: id, u, s, n }); // スマホへ直接 (サーバー経由の分は、届かなかったときの控え)
          const until = Date.now() + 5000; let peekAt = Date.now();
          while (Date.now() < until) {
            await new Promise((ok) => setTimeout(ok, 100));
            if (signal?.aborted) return false;
            if (rtx.current.ack >= n) return true; // 返事が直接届いた
            // サーバーへの確認: 今までは 0.4 秒ごと。スマホの印が届いている間は 1.5 秒ごと
            if (Date.now() - peekAt < (rtOn() && Date.now() - rtx.current.prAt < 6000 ? 1500 : 400)) continue;
            peekAt = Date.now();
            const a = await fetch(`/api/cabin/voice?t=${id}&peek=1`, { cache: "no-store" }).then((x) => x.json()).catch(() => null);
            if (a?.ok && Number(a.ack) >= n) return true;
            // 返事の列がまだ無い (migration_cabin_voice_ack.sql 未実行) → 今までどおりスマホに任せる
            if (a && !a.ok && a.error === "SETUP_ACK") { await new Promise((ok) => setTimeout(ok, 700)); return true; }
          }
          phoneMissUntil.current = Date.now() + 8000;
          return waitUncertain();
        };
        const phoneOk = () => Date.now() > phoneMissUntil.current;
        // iPad 併用: 演出のページ (到着など) の効果音を、声と同じ道でスマホへ渡して車のスピーカーで鳴らす (BOOST の効果音と同じ)。
        // 渡せないとき (スマホが聞いていない・つながらない) は false → 演出のページが iPad で鳴らす
        if (!PHONE) {
          const last = new Map<string, number>(); let notedAt = 0;
          (window as any).__cabSfxRemote = (u: string): boolean => {
            try {
              const id = tripRef.current?.id;
              if (!id || !/^\/cabin\/audio\/fx\/[\w/-]+\.mp3$/.test(u) || !eng.current?.remoteVoice() || !phoneOk()) return false;
              const now = Date.now(); if (now - (last.get(u) ?? 0) < 250) return true; last.set(u, now); // 同じ音の連打はまとめる
              void sendVoice(id, u, SFX_MARK);
              if (now - notedAt > 10 * 60e3) { notedAt = now; fxLogNote(`sfx phone ${u.split("/").slice(-2).join("/")}`); }
              return true;
            } catch { return false; }
          };
        }
        const hasLocal = () => { try { return typeof (window.parent as any).__cabLocalVoice === "function"; } catch { return false; } };
        eng.current = createEngine(root.current, routes, {
          onEnd: (id) => void endTrip(id),
          // 全画面の再生ボタン → お父さんのスマホへ
          onCmd: (id, c, v) => { if (PHONE && directOn()) { try { const f = (window.parent as any)?.__cabLocalCmd; if (typeof f === "function" && f(c, v)) return; } catch { /* ignore */ } } void fetch("/api/cabin/state", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ op: "cmd", trip: id, c, v }) }).then(() => rtKick(CABIN_CH)).catch(() => {}); },
          // ゲストの「お部屋の明かりをつけて」→ 本物の照明
          onLights: (id) => void fetch("/api/cabin/state", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ op: "lights", trip: id }) }).catch(() => {}),
          // 声はスマホ (Bluetooth) から流す
          onSay: (id, u, s, signal) => sendVoice(id, u, s, signal),
          // もう済んだこと (引き継ぎ用)。SQL (migration_cabin_done.sql) がまだなら何もしない
          // ゲストが iPad の 🌐 で言語を選んだ → 予約にも保存 (部屋の画面・旅立ちモードも同じ言語に)
          onLang: (id, l) => { srvLang.current = l; langHold.current = Date.now() + 10000; if (!id.startsWith("demo")) void fetch("/api/cabin/state", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ op: "lang", trip: id, lang: l }) }).catch(() => {}); },
          onDone: (id, p) => void fetch("/api/cabin/state", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ op: "done", trip: id, p }) }).catch(() => {}),
          phoneOk, local: () => PHONE && hasLocal(),
        });
        if (TEST) setTimeout(() => void testRef.current?.(TEST[1], TEST[2] as "in" | "out"), 3500);
        if (PHONE_SAVE) setTimeout(() => void saveAll(), 900); // 「このスマホに保存」で開いたとき
        if (PHONE) toParent({ ready: 1 });
        // 回送モード (ゲストが乗っていない区間。お父さん向けの画面)
        const post = (b: any) => fetch("/api/cabin/state", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(b) }).then((x) => x.json()).catch(() => null);
        dhRef.current = createDeadhead({
          stage: root.current.querySelector(".stage") as HTMLElement, routes, ac: () => { try { if (PHONE) { const sh = sharedAc(); if (sh) return sh; } const w = window as any; w.__dhAc = w.__dhAc || new (w.AudioContext || w.webkitAudioContext)(); void w.__dhAc.resume(); return w.__dhAc; } catch { return null; } },
          remote: () => ((PHONE && hasLocal()) || !!eng.current?.remoteVoice()) && phoneOk(), // スマホだけ: 同じ iPhone の HIROSHI DRIVE がいつも鳴らす
          boostUrl: () => eng.current?.boostSfxUrl() ?? "/cabin/audio/boost-sfx.mp3",
          say: (u, s) => { const id = tripRef.current?.id; return id ? sendVoice(id, u, s) : Promise.resolve(false); },
          board: async (id) => { const r = await post({ op: "board", trip: id }); if (!r?.ok) toast(r?.error === "SETUP" ? "Supabase の SQL（migration_cabin_voice.sql）を実行してください" : "切り替えられませんでした"); else { rtKick(CABIN_CH); void poll(); } },
          end: (id) => void endTrip(id, true),
          quiet: () => !!eng.current?.airOn(),
          near: (t2, info, r) => { eng.current?.pickArrive({ tripId: t2.id, t2: t2.placeKey === "kix2", hineno: t2.placeKey === "hineno", place: t2.placeKey, name: info?.guest ?? null, flight: info?.flightNo ?? null, room: r ? `${r.kanji} ${r.en}`.trim() : null }); },
        });
        eng.current.resize();
        if (wxRef.current) eng.current.weather(wxRef.current);
        // 📱 スマホだけ: 画面をタップすると音楽のパネル (操作しなければ自動で消える)
        if (PHONE) {
          phoneMusic = createPhoneMusic({ lang: () => { try { return localStorage.getItem("drvLang") === "ja" ? "ja" : "zh"; } catch { return "zh"; } }, active: () => !!tripRef.current });
          phoneMusic.start();
        }
      } catch { toast("地図の部品を読み込めませんでした（通信を確認してください）"); }
    })();
    /* 演出のページを新しくしておく (iPad): cabin-sw.js は「保存したページを先に出して、裏で新しくする」ので、
       直したページは 1 回遅れて出る。開いたとき・待機中 30 分ごとに、変わったページだけ読み直しておく (変わっていなければ確認だけ・数 KB) */
    const FX_PAGES = ["/cabin/air/arrive.html", "/cabin/air/arrive-full.html", "/cabin/air/depart.html", "/cabin/air/arrive2.html", "/cabin/air/pickup.html", "/cabin/air/boost.html", "/cabin/air/satlink2.html", "/cabin/air/welcome.html", "/cabin/holo/index.html", "/cabin/holo/cn2.html"];
    const refreshFxPages = async () => {
      for (const u of FX_PAGES) {
        if (!live || PHONE || tripRef.current) return;
        try {
          const h = await fetch(u, { method: "HEAD", cache: "no-store" }); const tag = h.headers.get("etag") || h.headers.get("last-modified") || "";
          const k = "cabPg:" + u; if (!h.ok || !tag || localStorage.getItem(k) === tag) continue;
          const r = await fetch(u, { cache: "no-cache" }); try { void r.body?.cancel(); } catch { /* */ }
          await new Promise((ok) => setTimeout(ok, 5000)); // 裏の保存が終わるのを待つ
          localStorage.setItem(k, tag);
        } catch { /* 次の回で */ }
      }
    };
    const fxPageT = setTimeout(() => void refreshFxPages(), 15000), fxPageIv = setInterval(() => void refreshFxPages(), 30 * 60e3);
    let resizeTimer: ReturnType<typeof setTimeout> | undefined;
    const scheduleResize = (delay: number) => {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => eng.current?.resize(), delay);
    };
    const onR = () => scheduleResize(150);
    window.addEventListener("resize", onR);
    const onO = () => scheduleResize(300); // iPad を回したとき (縦 ⇄ 横)
    window.addEventListener("orientationchange", onO);
    void tileCount().then(setSaved);
    return () => {
      live = false;
      clearTimeout(fxPageT); clearInterval(fxPageIv);
      clearTimeout(resizeTimer); departure.stop(); departureSecure?.stop();
      delete bridge.__departAudioPrepare; delete bridge.__departAudioCue;
      phoneMusic?.dispose(); phoneMusic = null;
      dhRef.current?.dispose(); dhRef.current = null;
      eng.current?.dispose(); eng.current = null;
      window.removeEventListener("resize", onR); window.removeEventListener("orientationchange", onO);
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* ---------- 時計・天気・画面を消さない ---------- */
  const wxRef = useRef<any>(null);
  useEffect(() => {
    const tick = () => {
      const n = new Date(Date.now() + 9 * 3600e3);
      setClock({ t: `${String(n.getUTCHours()).padStart(2, "0")}:${String(n.getUTCMinutes()).padStart(2, "0")}`, d: `${n.getUTCFullYear()}.${n.getUTCMonth() + 1}.${n.getUTCDate()} ${["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"][n.getUTCDay()]}` });
    };
    tick(); const id = setInterval(tick, 10000);
    const getWx = () => fetch(`https://api.open-meteo.com/v1/forecast?latitude=${WX.lat}&longitude=${WX.lng}&current=temperature_2m,weather_code&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max&timezone=Asia%2FTokyo&forecast_days=3`)
      .then((r) => r.json()).then((j) => {
        const w = { temp: j.current.temperature_2m, code: j.current.weather_code, max: j.daily.temperature_2m_max[0], min: j.daily.temperature_2m_min[0], rain: j.daily.precipitation_probability_max[0], days: j.daily.weather_code.map((c: number, i: number) => ({ code: c, max: j.daily.temperature_2m_max[i] })) };
        wxRef.current = w; setWx({ temp: w.temp, code: w.code }); eng.current?.weather(w);
      }).catch(() => {});
    void getWx(); const wid = setInterval(getWx, 30 * 60e3);
    let lock: any = null;
    const wake = () => { if ("wakeLock" in navigator && document.visibilityState === "visible") (navigator as any).wakeLock.request("screen").then((l: any) => { lock = l; }).catch(() => {}); };
    wake(); document.addEventListener("visibilitychange", wake);
    return () => { clearInterval(id); clearInterval(wid); document.removeEventListener("visibilitychange", wake); lock?.release?.().catch?.(() => {}); };
  }, []);

  /* ---------- この iPad の GPS ---------- */
  useEffect(() => {
    if (!("geolocation" in navigator)) { gps.current.has = false; setGpsState("no"); return; }
    // スマホだけ: 位置は親 (HIROSHI DRIVE) から直接もらう (下の localPos)。ここで 2 つ目の GPS は動かさない
    if (PHONE && directOn()) { try { if (typeof (window.parent as any)?.__cabLocalPos === "function" || window.parent !== window) { gps.current.has = true; return; } } catch { /* ignore */ } }
    const id = navigator.geolocation.watchPosition((p) => {
      const acc = p.coords.accuracy;
      // GPS のある iPad は数 m〜十数 m で速さも出る。Wi-Fi だけの iPad は数十〜数百 m
      if (acc <= 30 && p.coords.speed != null && gps.current.has !== true) { gps.current.has = true; setGpsState("yes"); }
      if (acc > GOOD_ACC) return;
      const kmh = p.coords.speed != null && p.coords.speed >= 0 ? p.coords.speed * 3.6 : null;
      own.current = { ll: [p.coords.latitude, p.coords.longitude], kmh, t: Date.now() };
      if (tripRef.current) { if (dhRef.current?.on()) dhRef.current.feed(own.current.ll, kmh); else eng.current?.feed(own.current.ll, kmh, "ipad"); }
    }, () => { /* 許可されていない・取れない → スマホの位置を使う */ }, { enableHighAccuracy: true, maximumAge: 1000, timeout: 20000 });
    const chk = setInterval(() => { if (gps.current.has === null && Date.now() - gps.current.since > 60000) { gps.current.has = false; setGpsState("no"); } }, 10000);
    return () => { navigator.geolocation.clearWatch(id); clearInterval(chk); };
  }, []);

  /* ---------- 3 秒ごとに「送迎は始まった？」 ---------- */
  const poll = useCallback(async () => {
    if (!dev) return;
    if ((window as any).__CAB_ENDRCY) return; // 送迎の終わりに作り直しを頼んだところ: 古い画面で回送の画面を作らない (新しい画面が作る)
    const g = gps.current.has === null ? "" : gps.current.has ? "&gps=1" : "&gps=0";
    try {
      const r = await fetch(PHONE ? `/api/cabin/state?np=${trackRef.current?.id ?? ""}${phoneId() ? `&ph=${phoneId()}` : ""}` : `/api/cabin/state?d=${dev.id}${g}&np=${trackRef.current?.id ?? ""}`, { cache: "no-store" });
      if (r.status === 401) { location.href = "/staff/login?next=/cabin"; return; }
      const j = await r.json(); setOnline(true);
      if (!j.ok) { if (j.error === "SETUP") toast("Supabase の SQL（migration_cabin.sql）がまだ実行されていません"); return; }
      if (!j.device && !PHONE) { try { localStorage.removeItem("cabDev"); } catch { /* ignore */ } setDev(null); setNeedSetup(true); return; }
      if (j.device && j.device.name !== dev.name) { const d = { id: dev.id, name: j.device.name }; setDev(d); try { localStorage.setItem("cabDev", JSON.stringify(d)); } catch { /* ignore */ } }
      const e = eng.current; if (!e) return;
      // スマホ用の車内画面 (?phone=1) を HIROSHI DRIVE の外で単独で開いたとき (確認用) は、本物の送迎には参加しない。
      //   参加すると、声を二重に送ったり「済んだ印」を付けたりして、本物の iPad・スマホのじゃまをする
      // 版が違う = この画面は古いまま (直した中身が入っていない)。待機中なら 1 回だけ自動で読み直す。送迎中は終わってから
      if (typeof j.ver === "string" && j.ver !== APP_VER) {
        setNewVer(j.ver);
        if (!PHONE && !j.trip && !tripRef.current) { let tried = ""; try { tried = localStorage.getItem("cabVerTried") || ""; } catch { /* */ } if (tried !== j.ver) { try { localStorage.setItem("cabVerTried", j.ver); } catch { /* */ } setTimeout(() => { if (!tripRef.current) location.reload(); }, 4000); } }
      } else setNewVer(null);
      const solo = PHONE && window.parent === window;
      const t: CabinTrip | null = solo ? null : j.trip;
      { const id = t?.id ?? tripRef.current?.id ?? null; if (id) guardTrip(id); else aliveTrip(null); }
      // ✿ スペシャルゲスト (予約の ✿ スペシャル = ブルーム): ゲストが乗っている間だけ、送迎画面と演出をブルームに
      setCabBloom(TEST_BLOOM ? !!tripRef.current : !!t && t.phase !== "dead" && j.gi?.theme === "bloom", root.current?.querySelector(".stage") as HTMLElement | null, { name: TEST_BLOOM ? "袁心一" : (j.gi?.name ?? null) });
      if (t) {
        const first = e.tripId() !== t.id;
        tripRef.current = t;
        // ゲストがほかの画面 (部屋の画面・旅立ちモード) で言語を選び直した → この iPad も切り替える
        if (first) srvLang.current = t.lang; else if (t.lang && t.lang !== srvLang.current && Date.now() > langHold.current) { srvLang.current = t.lang; if (e.tripId() === t.id) e.setLang(t.lang as any); }
        // 招待くじ (お見送りの組・まだ引いていない): 着いたら自動で封筒の画面を出す。⚙ からも出せる
        const gf = j.gift && typeof j.gift.token === "string" ? { token: j.gift.token as string, name: (j.gift.name as string | null) ?? null, card: j.gift.card === true } : null;
        setGift((p) => (p?.token === gf?.token && p?.card === gf?.card ? p : gf));
        if (gf && t.phase !== "dead" && e.tripId() === t.id && e.arrived() && giftShown.current !== gf.token) { giftShown.current = gf.token; const tk = gf.token; const openGift = () => { if (eng.current?.airOn()) setTimeout(openGift, 5000); else setGiftOpen((o) => o ?? tk); }; setTimeout(openGift, 7000); }
        // スマホが声を取りに来ているか (来ていれば声はスマホから)
        e.setVoiceSeen(t.voiceSeen && typeof j.now === "number" ? Math.max(0, j.now - Date.parse(t.voiceSeen)) : null);
        // 回送中 (ゲストなし) は父向けの画面。ゲスト乗車 (phase = guest) でいつもの送迎画面へ
        const dh = dhRef.current;
        if (t.phase === "dead" && dh) {
          if (e.tripId()) e.stop();
          // 迎えに行く出発 (Crane Nest を出てすぐ・この送迎で 1 回だけ): 1 号車の出発シーケンス「お迎え任務版」
          if (t.dir === "in" && dh.tripId() !== t.id && Date.now() - Date.parse(t.startedAt) < 3 * 60e3) {
            const k = `dhdep:${t.id}`; let done = false; try { done = !!sessionStorage.getItem(k); sessionStorage.setItem(k, "1"); } catch { /* */ }
            if (!done) {
              const inf = j.dh ?? null, f = inf?.flight ?? null, hm = (iso: string | null | undefined) => { const ms = iso ? Date.parse(iso) : NaN; return Number.isFinite(ms) ? new Date(ms + 9 * 3600e3).toISOString().slice(11, 16) : null; };
              let ul = "zh"; try { if (localStorage.getItem("drvLang") === "ja") ul = "ja"; } catch { /* */ }
              e.dhDepart({ place: t.placeKey, name: inf?.guest ?? null, flight: inf?.flightNo ?? null, eta: hm(f?.expected ?? f?.scheduled), pt: hm(inf?.pickupAt), lang: ul });
            }
          }
          setInTrip(true); setMenu(false);
          e.setArriveImgs(Array.isArray(j.arrImgs) ? j.arrImgs : []);
          dh.setPlacePoints(j.pp && typeof j.pp === "object" ? j.pp : null);
          dh.show(t, j.room, j.dh ?? null, typeof j.checkin === "string" || typeof j.checkinLink === "string");
          // 帰り道: スマホで流している曲のカバーと歌詞
          if (j.track) trackRef.current = j.track;
          if (!localNp()) dh.nowPlaying(t.np ?? null, t.np && trackRef.current?.id === t.np.id ? trackRef.current : null, typeof j.now === "number" ? j.now - Date.now() : 0);
          const ownF = own.current && Date.now() - own.current.t < OWN_FRESH_MS;
          if (!ownF && t.phone && Date.now() - rtx.current.posAt > 6000 && t.phone.at !== phoneAt.current && Date.now() - Date.parse(t.phone.at) < 30000) { phoneAt.current = t.phone.at; dh.feed(t.phone.ll, t.phone.kmh); }
          else if (ownF) dh.feed(own.current!.ll, own.current!.kmh);
          // ✈ 空港の案内 (お父さんのスマホのボタン): 帰り道・回送中でも iPad に出す (前は、帰り道に切り替わったあとは何も出なかった)
          e.dhAirport(t.aiCmd ?? null, t.id, t.lang as any);
          return;
        }
        if (dh?.on()) dh.hide();
        if (first) { setInTrip(true); setMenu(false); e.setGuest(j.gi ?? null); /* ✿ 乗車のひと言が声の組を選べるように、先に渡す */ await e.start(t, j.room); phoneAt.current = ""; if (own.current && Date.now() - own.current.t < OWN_FRESH_MS) e.feed(own.current.ll, own.current.kmh, "ipad"); }
        // iPad の GPS が新しくなければ、お父さんのスマホの位置で
        const ownFresh = own.current && Date.now() - own.current.t < OWN_FRESH_MS;
        if (!ownFresh && t.phone && Date.now() - rtx.current.posAt > 6000 && t.phone.at !== phoneAt.current && Date.now() - Date.parse(t.phone.at) < 30000) {
          phoneAt.current = t.phone.at; e.feed(t.phone.ll, t.phone.kmh, "phone");
        }
        e.setQuiet(!!t.aiQuiet); // AI の静かモード (お父さんのスマホで切り替え)
        e.setBoostSfx(typeof j.boostSfx === "string" ? j.boostSfx : null);
        e.setWifi(j.wifi ?? null); // ゲスト Wi-Fi (お父さんのスマホで変えられる)
        e.setHumor(j.humor === true); // ユーモアモード (お父さんのスマホ / AGENT KAKU で切り替え。全部の送迎で共通)
        // チェックイン QR: 予約つき (合言葉入り・その予約に自動で紐づく) があればそれ、無ければ全員共通の画像
        if (typeof j.checkinLink === "string") {
          if (ckLink.current?.link !== j.checkinLink) { const link = j.checkinLink; ckLink.current = { link, img: null }; QRCode.toDataURL(link, { margin: 2, width: 560, errorCorrectionLevel: "M" }).then((img) => { const c = ckLink.current; if (c && c.link === link) { c.img = img; eng.current?.setCheckin(img); } }).catch(() => {}); }
          e.setCheckin(ckLink.current?.img ?? (typeof j.checkin === "string" ? j.checkin : null));
        } else e.setCheckin(typeof j.checkin === "string" ? j.checkin : null);
        e.setGuest(j.gi ?? null); e.setPlacePoints(j.pp && typeof j.pp === "object" ? j.pp : null); dhRef.current?.setPlacePoints(j.pp && typeof j.pp === "object" ? j.pp : null); e.setArriveImgs(Array.isArray(j.arrImgs) ? j.arrImgs : []);
        e.aiCommand(t.aiCmd ?? null); // お父さんから ASTRAEA への指示
        // 再生中の曲 (歌詞は iPad で時間を進めながら合わせる)
        if (t.npReady === false && !npWarned.current) { npWarned.current = true; toast("歌詞を出すには Supabase の SQL（migration_cabin_music.sql）を実行してください"); }
        if (j.track) trackRef.current = j.track;
        if (!localNp()) e.nowPlaying(t.np ?? null, t.np && trackRef.current?.id === t.np.id ? trackRef.current : null, typeof j.now === "number" ? j.now - Date.now() : 0);
      } else { setGift(null); dhRef.current?.hide(); if (e.tripId() && !e.tripId()!.startsWith("demo")) { e.stop(); tripRef.current = null; setInTrip(false); } }
    } catch { setOnline(false); }
  }, [dev, toast]);
  // スマホだけのとき: 1 秒ごとに今の曲を親から直接もらって NOW PLAYING・歌詞に反映 (曲名と位置がずれない)
  useEffect(() => {
    if (!PHONE) return;
    let posAt = 0;
    const iv = setInterval(() => {
      // 位置: 親から直接 (新しいものだけ)。iPad の GPS と同じ扱いにする → サーバー経由の位置より優先、来なくなったらサーバー経由に戻る
      if (directOn()) { try {
        const f = (window.parent as any)?.__cabLocalPos; const p = typeof f === "function" ? f() : null; const t = tripRef.current;
        if (p && t && p.t === t.id && p.at !== posAt && Date.now() - p.at < 10000) {
          posAt = p.at; localSeen.current = Date.now(); own.current = { ll: p.ll, kmh: p.kmh, t: Date.now() };
          if (dhRef.current?.on()) dhRef.current.feed(p.ll, p.kmh); else if (eng.current?.tripId() === t.id) eng.current.feed(p.ll, p.kmh, "ipad");
        }
      } catch { /* ignore */ } }
      const r = localNp(); if (!r) return;
      const e = eng.current, dh = dhRef.current;
      if (r.track) trackRef.current = r.track;
      const tr = r.np && trackRef.current?.id === r.np.id ? trackRef.current : null;
      try { if (dh?.on()) dh.nowPlaying(r.np, tr, 0); else if (e?.tripId()) e.nowPlaying(r.np, tr, 0); } catch { /* ignore */ }
    }, 1000);
    return () => clearInterval(iv);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  /* 問い合わせの間隔 (サーバーへの回数を減らす): 送迎中は 3 秒ごと。
     待機中は、合図の回線 (Supabase Realtime) がつながっていれば 60 秒ごと (閉じている間は 2 分ごと)。出発などは合図ですぐ届く。
     回線が切れている間は今までどおり 12 秒ごと (閉じている間は 60 秒ごと)。回線がつながり直したときは、取りこぼしに備えてすぐ 1 回聞く。
     画面に触れたとき・画面が戻ったときも、すぐに 1 回聞く */
  useEffect(() => {
    if (!dev) return;
    let live = true, id: ReturnType<typeof setTimeout> | undefined, lastAt = 0, wasOn = false;
    // 送迎中: スマホの位置と印が直接届いている間は 10 秒ごと (乗車・終わり・設定・曲の変更は合図ですぐ届く)。届かなくなったら 3 秒ごとに戻る
    const gap = () => { if (tripRef.current) return PHONE && rtOn() && Date.now() - localSeen.current < 8000 ? 20000 : direct() ? 10000 : POLL_MS; // スマホだけで直接つながっている間は 20 秒ごと (乗車・終わり・設定は合図ですぐ届く)
 const on = rtOn(); return document.hidden ? (on ? 120000 : 60000) : on ? 60000 : 12000; };
    const loop = async () => { lastAt = Date.now(); await poll(); if (!live) return; id = setTimeout(loop, gap()); };
    // 回線の様子を 5 秒ごとに見る (通信はしない): つながり直したらすぐ 1 回聞く。切れたら 12 秒ごとの間隔に戻す
    const watch = setInterval(() => { const on = rtOn(); if (on === wasOn) return; wasOn = on; if (!live || tripRef.current) return; if (id) clearTimeout(id); if (on) void loop(); else id = setTimeout(loop, Math.max(0, 12000 - (Date.now() - lastAt))); }, 5000);
    const now = () => { if (!live || tripRef.current || Date.now() - lastAt < 2500) return; if (id) clearTimeout(id); void loop(); };
    // お父さんのスマホからの合図 (出発・乗車・終わり・設定の切り替え) が来たら、すぐ聞きに行く
    rtJoinMsg(CABIN_CH, () => { if (!live || Date.now() - lastAt < 1200) return; if (id) clearTimeout(id); void loop(); }, (ev, p) => {
      const t = tripRef.current; if (!live || !t || !p || p.t !== t.id) return;
      if (ev === "a") { rtx.current.ack = Math.max(rtx.current.ack, Number(p.n) || 0); return; }
      if (ev === "pr") { rtx.current.prAt = Date.now(); if (p.ready) eng.current?.setVoiceSeen(0); return; }
      if (ev === "pos" && Array.isArray(p.ll) && isFinite(p.ll[0]) && isFinite(p.ll[1])) {
        rtx.current.posAt = Date.now();
        if (own.current && Date.now() - own.current.t < OWN_FRESH_MS) return; // iPad の GPS が新しければそちらで
        const ll: LL = [Number(p.ll[0]), Number(p.ll[1])], kmh = typeof p.kmh === "number" ? p.kmh : null;
        phoneAt.current = new Date().toISOString();
        const dh = dhRef.current, e = eng.current;
        if (t.phase === "dead") { if (dh?.on()) dh.feed(ll, kmh); } else if (e && e.tripId() === t.id) e.feed(ll, kmh, "phone");
      }
    });
    // スマホへ「iPad はここにいます」の印 (3 秒ごと・送迎中だけ)。スマホはこれが届いている間、サーバーへの問い合わせを減らす
    const hb = setInterval(() => { const t = tripRef.current; if (live && t && !t.id.startsWith("demo")) rtSend(CABIN_CH, "hb", PHONE ? { t: t.id, p: 1 } : { t: t.id }); }, 3000); // p = スマホの車内画面 (お父さんの画面は iPad の印と区別する)
    const onVis = () => { if (!document.hidden) now(); };
    document.addEventListener("visibilitychange", onVis); document.addEventListener("pointerdown", now, true);
    void loop();
    return () => { live = false; clearInterval(watch); clearInterval(hb); if (id) clearTimeout(id); document.removeEventListener("visibilitychange", onVis); document.removeEventListener("pointerdown", now, true); };
  }, [dev, poll]);

  async function endTrip(id: string, force = false) {
    // お見送りの到着のあとは、終わりにせず「帰り道 (回送)」へ (SQL がまだなら今までどおり終わり)
    if (!force && !id.startsWith("demo") && tripRef.current?.id === id && tripRef.current.dir === "out") {
      const r = await fetch("/api/cabin/state", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ op: "deadhead", trip: id }) }).then((x) => x.json()).catch(() => null);
      if (r?.ok) {
        rtKick(CABIN_CH); eng.current?.stop();
        // 📱 スマホだけ: 3D の演出を出したあとの車内画面は、回送の画面にその場で切り替えず、ここで作り直してから回送へ
        //   (12/29 りんくう: 到着から約 50 秒、回送に切り替わるところで iPhone が画面ごと落ちた。ゲストは降りたあとなので「同期中」の幕が出ても困らない)
        const W = window as any;
        if (PHONE && W.__CAB_LITE && window.parent !== window && (Number(W.__CAB_FXN) || 0) > 0) {
          W.__CAB_ENDRCY = 1; fxLogNote(`recycle end${LOWMEM ? " lm" : ""}`); toParent({ recycle: 1 });
          setTimeout(() => { if (W.__CAB_ENDRCY) { W.__CAB_ENDRCY = 0; void poll(); } }, 8000); // 作り直されなかったときは、今までどおりこの画面で回送へ
          return;
        }
        void poll(); return;
      }
    }
    dhRef.current?.hide();
    if (!id.startsWith("demo")) await fetch("/api/cabin/state", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ op: "end", trip: id }) }).then(() => rtKick(CABIN_CH)).catch(() => {});
    eng.current?.stop(); tripRef.current = null; setInTrip(false);
  }

  /* ---------- 登録 ---------- */
  async function register() {
    setSetupErr("");
    const r = await fetch("/api/cabin/state", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ op: "register", name }) }).then((x) => x.json()).catch(() => null);
    if (!r?.ok) { setSetupErr(r?.error === "SETUP" ? "Supabase の SQL（migration_cabin.sql）を先に実行してください" : "登録できませんでした（通信・ログインを確認してください）"); return; }
    const d = { id: r.device.id, name: r.device.name }; setDev(d); setNeedSetup(false);
    try { localStorage.setItem("cabDev", JSON.stringify(d)); } catch { /* ignore */ }
    navigator.geolocation?.getCurrentPosition(() => {}, () => {}); // 位置情報の許可を先に聞いておく
  }
  async function rename() {
    if (!dev) return; const n = prompt("この iPad の名前", dev.name); if (!n?.trim()) return;
    const r = await fetch("/api/cabin/state", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ op: "rename", id: dev.id, name: n.trim() }) }).then((x) => x.json()).catch(() => null);
    if (r?.ok) { const d = { ...dev, name: n.trim().slice(0, 30) }; setDev(d); try { localStorage.setItem("cabDev", JSON.stringify(d)); } catch { /* ignore */ } toast("✓ 名前を変えました"); }
  }

  /* ---------- この iPad に保存 (声・効果音・写真・地図の部品 → 地図) ---------- */
  // スマホの「このスマホに保存」: 進み具合をお父さんの画面へ
  useEffect(() => { if (PHONE) toParent({ prog }); }, [prog]);
  // 📱 スマホだけ: お父さんの「QR」ボタン (HIROSHI DRIVE 側) → 大きな QR。走っているかを 2 秒ごとに知らせる (ボタンを薄くする)
  useEffect(() => {
    if (!PHONE) return;
    const f = (e: MessageEvent) => { if (e.origin === location.origin && e.data && e.data.cabQr === 1) eng.current?.bigQr(); };
    window.addEventListener("message", f);
    let last: boolean | null = null;
    const iv = setInterval(() => { const mv = !!eng.current?.moving(); if (mv !== last) { last = mv; toParent({ mv }); } }, 2000);
    return () => { window.removeEventListener("message", f); clearInterval(iv); };
  }, []);
  async function saveAll() {
    const e = eng.current; if (!e) return;
    e.unlock();
    const urls = [...e.audioUrls(),
      // 到着画面のガイド (トイレ・お部屋の鍵) と回送モードの声・写真も
      ...(Object.keys(TOILET_VOICE) as ToiletKey[]).map(toiletAudio), ...Object.values(TOILET_IMG),
      ...(Object.keys(LOCK_VOICE) as LockKey[]).map(lockAudio), ...Object.values(LOCK_IMG),
      ...Object.keys(DH_LINES).map(dhAudio), "/cabin/audio/boost-sfx.mp3", e.boostSfxUrl(),
      "/cabin/leaflet/leaflet.js", "/cabin/leaflet/leaflet.css",
      // ホログラム (部屋紹介・到着・比較) のページと 3D の部品も保存 → 走行中は通信なしで出る
      "/cabin/holo/index.html", "/cabin/air/arrive.html", "/cabin/air/starlink.html", "/cabin/air/satlink.html", "/cabin/air/satlink1.html", "/cabin/air/satlink2.html", "/cabin/air/depart.html", "/cabin/air/arrive2.html", "/cabin/air/pickup.html", "/cabin/air/boost.html", "/cabin/air/drive.html?v=1", "/cabin/air/welcome.html", ...AIR_ASSETS, ...welcomeAssets(((q: string) => (q === "xs" || q === "off" ? "ul" : q) as WelcomeQ)(((window as any).__CAB_HQ as string | undefined) ?? "std")).slice(1), ...THREE_URLS, "/cabin/routes.json", "/cabin/bay.webp", "/cabin/rooms/r1.webp", "/cabin/rooms/r2.webp", "/cabin/rooms/r3.webp", "/cabin/rooms/r4.webp",
      ...rooms.map((r) => r.photo).filter((x): x is string => !!x && x.startsWith("http"))].map((u) => new URL(u, location.href).href);
    setProg({ label: "声・効果音・写真", p: 0 });
    const reg = await navigator.serviceWorker?.ready.catch(() => null);
    if (reg?.active) {
      await new Promise<void>((ok) => {
        const ch = new MessageChannel();
        ch.port1.onmessage = (m) => { setProg({ label: "声・効果音・写真", p: m.data.done / m.data.total }); if (m.data.done >= m.data.total) ok(); };
        reg.active!.postMessage({ type: "precache", urls }, [ch.port2]);
        setTimeout(ok, 240000); // 到着の演出 (約 7 MB) があるので長めに
      });
    } else { for (let i = 0; i < urls.length; i++) { await fetch(urls[i]).catch(() => null); setProg({ label: "声・効果音・写真", p: (i + 1) / urls.length }); } }
    // 写真は先に読み込んで、表示のときに待たないように
    await Promise.all(rooms.filter((r) => r.photo).map((r) => { const im = new Image(); im.src = r.photo!; return im.decode?.().catch(() => {}); }));
    setProg({ label: "地図", p: 0 });
    const res = await e.saveOffline((d, n) => setProg({ label: "地図", p: d / n }));
    setProg(null); setSaved(res.tiles);
    toast(`✓ この${PHONE ? "スマホ" : " iPad "}に保存しました（地図 ${res.tiles} 枚・約 ${res.mb.toFixed(1)} MB${res.fail ? `・失敗 ${res.fail}` : ""}）`);
    toParent({ saved: { tiles: res.tiles, mb: Math.round(res.mb * 10) / 10, fail: res.fail } });
  }

  /* ---------- 手動ガイド (待機中に ⚙ から。トイレやドアの前でゲストと一緒に聞く) ---------- */
  const [mRoom, setMRoom] = useState<string | null>(rooms[0]?.id ?? null);
  const [mLang, setMLang] = useState<GLang>(() => { try { const v = localStorage.getItem("cab.mlang"); if (v === "en" || v === "zh" || v === "ko" || v === "ja") return v; } catch { /* ignore */ } return "en"; });
  const [mMsg, setMMsg] = useState("");
  const wake = useWake(menu);
  const [wkOpen, setWkOpen] = useState(false);
  function manual(k: "ent" | "room" | "toilet" | "ck" | "wifi" | "keyqr" | "conqr" | "sat" | "dep" | "depp" | "arr2" | "pick" | "home" | "boost") {
    const e = eng.current; if (!e) return;
    if (inTrip) { setMMsg("送迎中は使えません（到着画面のボタンを使ってください）"); return; }
    const ok = e.manual(k, rooms.find((r) => r.id === mRoom) ?? null, mLang);
    if (!ok) { setMMsg(k === "ck" ? "チェックインの QR がまだ登録されていません（お父さんのスマホで登録）" : k === "keyqr" ? "このお部屋のエントランスの鍵（スマートキー）がまだ登録されていません" : "このお部屋のガイドはまだありません"); return; }
    setMMsg(""); setMenu(false);
  }
  /* ---------- テスト走行 (スマホなしで動きを確認) ---------- */
  const testRef = useRef<((p: string, d: "in" | "out") => Promise<void>) | null>(null);
  testRef.current = testRun;
  async function testRun(placeKey: string, dir: "in" | "out") {
    const e = eng.current; if (!e) return;
    e.unlock(); setMenu(false);
    const room = rooms.find((r) => r.photo) ?? rooms[0] ?? null;
    const t: CabinTrip = { id: "demo-" + Date.now(), deviceId: null, resId: null, dir, placeKey, placeName: null, placeLL: null, roomId: room?.id ?? null, lang: "zh", ac: acModeFor(Date.now()), startedAt: new Date().toISOString(), phone: null, np: null, cmd: null, npReady: true, aiQuiet: false, voiceSeen: null, phase: "guest", aiCmd: null };
    tripRef.current = t; setInTrip(true);
    if (TEST_BLOOM) { setCabBloom(true, root.current?.querySelector(".stage") as HTMLElement | null, { name: "袁心一" }); e.setGuest({ name: "袁心一", flight: "MU729", pax: 1, from: null, landed: new Date(Date.now() - 40 * 60e3).toISOString() }); } // 確認用: 乗車のひと言も夜桜の組で (始める前に渡す)
    await e.start(t, room); setTimeout(() => e.demo(), 2500);
    if (TEST_BLOOM) { setCabBloom(true, root.current?.querySelector(".stage") as HTMLElement | null, { name: "袁心一" }); e.setGuest({ name: "袁心一", flight: "MU729", pax: 1, from: null, landed: new Date(Date.now() - 40 * 60e3).toISOString() }); } // 確認用: すぐ夜桜に (待機中の問い合わせは間があくので)。名前入りの演出も
  }

  // 🔄 スマホだけ: 車内画面の作り直しを頼む (3D の演出を続けて出すと iPhone のメモリがたまって落ちていた)。HIROSHI DRIVE が「同期中」の幕をかけて読み直す。
  //   ① 迎え先に止まって待っている間 (ゲストが乗る前・3D を 1 つ以上出したあと) に 1 回
  //   ② ゲストが乗っている間: この画面で 3D を 2 つ出したあと、何も出ていない・話していない・橋と到着がまだ先のときに (1 回の送迎で 2 回まで)
  //   ※ 4GB の iPhone (LOWMEM) は 3D を 1 つ出すたびに (待機中 3 回・乗車中 8 回まで)
  useEffect(() => {
    const W = window as any; if (!PHONE || !W.__CAB_LITE || window.parent === window) return;
    const iv = setInterval(() => {
      try {
        const t = tripRef.current, e = eng.current, dh = dhRef.current;
        if (!t || !e || t.id.startsWith("demo") || (document.hidden && !LOWMEM) || W.__CAB_FX || W.__CAB_RFX || W.__CAB_TRNV || W.__CAB_BGP) return; // 4GB の iPhone: 画面ロック中も作り直す (誰も見ていない間に。ロック中に 3D を出して、解除した瞬間に到着の演出 → 落ちていた)
        const n = Number(W.__CAB_FXN) || 0; if (!n || Date.now() - (Number(W.__CAB_FXEND) || 0) < (LOWMEM ? 4000 : 15000)) return; // 4GB の iPhone: 3D が終わったら早めに (次の 3D の前に) 作り直す
        const key = `cabRcy:${t.id}`; let st: { a?: number; b?: number } = {}; try { st = JSON.parse(sessionStorage.getItem(key) || "{}") || {}; } catch { /* */ }
        let why = "";
        // 4GB の iPhone: 3D を 1 つ出すたびに作り直す (1 回の送迎で待機中 3 回・乗車中 8 回まで)。それ以外は前のまま (待機中 1 回・3D 2 つごと・2 回まで)
        const capA = LOWMEM ? 3 : 1, needN = LOWMEM ? 1 : 2, capB = LOWMEM ? 8 : 2;
        if (t.phase === "dead" && t.dir === "in" && (st.a ?? 0) < capA && dh?.waiting()) { st.a = (st.a ?? 0) + 1; why = "wait"; }
        else if (t.phase !== "dead" && e.tripId() === t.id && n >= needN && (st.b ?? 0) < capB && e.recycleOk()) { st.b = (st.b ?? 0) + 1; why = `fx${n}`; }
        if (!why) return;
        try { sessionStorage.setItem(key, JSON.stringify(st)); sessionStorage.setItem("cabRcyAt", String(Date.now())); } catch { return; } // 覚えておけないなら作り直さない (くり返さないように)
        fxLogNote(`recycle ${why}${LOWMEM ? " lm" : ""}`); toParent({ recycle: 1 });
      } catch { /* 送迎は止めない */ }
    }, 5000);
    return () => clearInterval(iv);
  }, []);
  // 🌏 お迎えの送迎中、ゲストが車の中でパスポート登録を済ませたら「WELCOME, ○○ FAMILY」(20 秒ごとに確認。済んだらその送迎ではもう聞かない)
  useEffect(() => {
    const asked = new Set<string>();
    const iv = setInterval(() => {
      const t = tripRef.current, e = eng.current;
      if (!t || !e || t.dir !== "in" || t.phase === "dead" || t.id.startsWith("demo") || asked.has(t.id) || e.arrived()) return;
      void fetch(`/api/cabin/guest?t=${t.id}`, { cache: "no-store" }).then((r) => r.json()).then((j) => {
        if (!j?.ok || !j.done || tripRef.current?.id !== t.id) return;
        asked.add(t.id); e.welcome({ name: j.name ?? null, cc: j.cc ?? null, pax: Number(j.pax) || 1 });
      }).catch(() => {});
    }, 20000);
    return () => clearInterval(iv);
  }, []);
  // 画面に触れるたびに、回送モードの効果音の AudioContext を動かしておく (iPad はスリープ明けなどで音を止めることがある)
  useEffect(() => {
    const wake = () => { try { if (PHONE && sharedAc()) return; const w = window as any; w.__dhAc = w.__dhAc || new (w.AudioContext || w.webkitAudioContext)(); if (w.__dhAc.state !== "running") void w.__dhAc.resume(); } catch { /* 鳴らせない端末 */ } };
    document.addEventListener("pointerdown", wake, true); document.addEventListener("touchend", wake, true);
    return () => { document.removeEventListener("pointerdown", wake, true); document.removeEventListener("touchend", wake, true); };
  }, []);
  // 演出の上の「タップで音を出す」ボタンから呼ぶ (最初の「画面をタップ」が演出のうしろに隠れているとき)
  useEffect(() => { (window as any).__cabTap = () => tap(); });
  const tap = () => { playbackSession(); if (tapped) return; setTapped(true); eng.current?.unlock(); dhRef.current?.unlock(); try { (document.documentElement as any).webkitRequestFullscreen?.(); } catch { /* ignore */ } };

  return (
    <div className="cab" ref={root} onClick={tap}>
      <div className="stage">
        <div className="stby">
          <div className="rings" />
          <div className="logo">CRANE NEST</div>
          <div className="sub">WELCOME TO IZUMISANO</div>
          <div className="clock">{clock.t}</div>
          <div className="date">{clock.d}</div>
          {wx && <div className="wxl">{wx.code <= 1 ? "☀" : wx.code <= 3 ? "🌤" : wx.code <= 48 ? "☁" : wx.code <= 67 ? "🌧" : "❄"} {Math.round(wx.temp)}° · IZUMISANO</div>}
          <div className={`dev ${online ? "" : "ng"}`}><i />{dev ? dev.name : "—"} · {online ? "STANDBY" : "OFFLINE"} · GPS {gpsState === "yes" ? "✓" : gpsState === "no" ? "PHONE" : "…"} · v{APP_VER}</div>
          {newVer && <button className="vernew" onClick={() => location.reload()}>🔄 新しい版があります（{newVer}）· タップで更新</button>}
          <button className="gear" onClick={(ev) => { ev.stopPropagation(); setMenu((v) => !v); }}>⚙</button>
        </div>
        <div ref={host} style={{ display: "contents" }} suppressHydrationWarning />
        {inTrip && !PHONE && (tripRef.current?.done?.u || tripRef.current?.done?.wn) && (
          <div aria-hidden="true" style={{ position: "absolute", right: 16, bottom: 12, zIndex: 1500, pointerEvents: "none", padding: "4px 10px", borderRadius: 999, background: "rgba(0,0,0,.45)", color: "rgba(220,240,255,.85)", fontSize: 11, letterSpacing: ".04em" }}>
            {tripRef.current?.done?.u ? `UNIT ${tripRef.current.done.u} · ` : ""}{tripRef.current?.done?.wn || ""}</div>
        )}
        {inTrip && tripRef.current?.id.startsWith("demo") && (
          <button className="gear" style={{ position: "absolute", right: 18, bottom: 14, zIndex: 2000, width: 52, height: 52, borderRadius: "50%", border: "1px solid rgba(95,176,255,.35)", background: "rgba(4,10,22,.8)", color: "#8fb2d9", fontSize: 18 }}
            onClick={(ev) => { ev.stopPropagation(); void endTrip(tripRef.current!.id); }}>■</button>
        )}
        <div className={`menu ${menu ? "on" : ""}`} onClick={(ev) => ev.stopPropagation()}>
          <h4>THIS iPAD</h4>
          <button onClick={() => void saveAll()} disabled={!!prog}>📥 この iPad に保存（声・効果音・写真・地図）</button>
          {prog && <><small>{prog.label}… {Math.round(prog.p * 100)}%</small><div className="bar"><i style={{ width: `${prog.p * 100}%` }} /></div></>}
          <small>家の Wi-Fi で 1 回押してください。保存すると、走行中は通信なし・待ち時間なしで表示と音が出ます（地図 {saved} 枚保存済み）。</small>
          <h4>手動ガイド（押したときだけ流れます）</h4>
          <div className="row gsel">{rooms.map((r) => { const b = wakeBadge(wake.map[r.id]); return <button key={r.id} className={mRoom === r.id ? "on" : ""} onClick={() => setMRoom(r.id)}>{r.kanji}{b && <i className={`wkb ${b.cls}`}>{b.text}</i>}</button>; })}</div>
          <div className="row gsel">{(["en", "zh", "ko", "ja"] as GLang[]).map((l) => <button key={l} className={mLang === l ? "on" : ""} onClick={() => { setMLang(l); try { localStorage.setItem("cab.mlang", l); } catch { /* ignore */ } }}>{({ en: "English", zh: "中文", ko: "한국어", ja: "日本語" } as const)[l]}</button>)}</div>
          <div className="row"><button onClick={() => manual("toilet")}>🚻 トイレの使い方</button><button onClick={() => manual("ent")}>🚪 エントランス</button></div>
          <div className="row"><button className="wk-open" onClick={() => manual("conqr")}>🛎 コンシェルジュの QR（鍵・お部屋・地図の入口）</button></div>
          <div className="row"><button onClick={() => manual("wifi")}>📶 Wi-Fi の QR</button><button onClick={() => manual("keyqr")}>🔑 エントランスの鍵の QR</button></div>
          <div className="row"><button onClick={() => manual("room")} disabled={!eng.current?.hasRoomGuide(rooms.find((r) => r.id === mRoom) ?? null)}>🔑 お部屋の開け方・鍵</button><button onClick={() => manual("ck")}>🛂 チェックイン</button></div>
          {gift && <div className="row"><button className="wk-open" onClick={() => { setMenu(false); setGiftOpen(gift.token); }}>🎁 招待くじを出す（{gift.name ?? "Guest"}{gift.card ? " · 🃏 カードを用意" : ""}）</button></div>}
          {mMsg && <small style={{ color: "#ffd199" }}>{mMsg}</small>}
          <button className="wk-open" disabled={!mRoom} onClick={() => setWkOpen(true)}>⏰ 「{rooms.find((r) => r.id === mRoom)?.kanji ?? ""}」の光目覚ましを設定・確認</button>
          <small>{wake.err ? "光目覚ましの状態を読めませんでした（通信・ログインを確認）" : "部屋の印： 7:00 H ＝設定中 ／ ✓ ＝今朝動いた ／ ✕ ＝動かなかった"}</small>
          <h4>テスト走行（スマホなしで動きを確認）</h4>
          <div className="row"><button onClick={() => void testRun("kix", "in")}>✈ 関空T1 → 住まい</button><button onClick={() => void testRun("rinku", "out")}>住まい → りんくう</button><button onClick={() => void testRun("kix", "out")}>住まい → 関空T1</button></div>
          <h4>到着の演出</h4>
          <div className="row gsel"><button className={arrMode === "new" && arrU ? "on" : ""} onClick={() => { setArr("new"); setU("cabArr", true, setArrU); }}>🚗 1 号車の到着（軽い）</button><button className={arrMode === "new" && !arrU ? "on" : ""} onClick={() => { setArr("new"); setU("cabArr", false, setArrU); }}>✨ 到着のホログラム（詳しいナビつき）</button><button className={arrMode === "old" ? "on" : ""} onClick={() => setArr("old")}>🗂 以前の到着画面</button></div>
          <div className="row"><button onClick={() => manual("arr2")}>▶ 1 号車の到着を試しに流す（関空 T1）</button></div>
          <small>お見送り（りんくう・関空）で着いたときと、お迎えで関空の手前に来たときの演出。「以前」にすると前の到着画面だけになります。</small>
          <h4>お迎えの演出</h4>
          <div className="row gsel"><button className={pickU ? "on" : ""} onClick={() => setU("cabPick", true, setPickU)}>🚗 1 号車のお迎え</button><button className={!pickU ? "on" : ""} onClick={() => setU("cabPick", false, setPickU)}>🗂 前の演出（到着のホログラム）</button></div>
          <div className="row"><button onClick={() => manual("pick")}>▶ 迎え先に近づく</button><button onClick={() => manual("home")}>▶ 乗車して Crane Nest へ</button></div>
          <small>1 号車の版は、迎え先に近づいたとき（便名・人数・待ち合わせ場所）と、ゲストが乗ったとき（乗車のあいさつ・ルート・お部屋の準備）の 2 つ。スマホだけのときは、いつもこちらです。</small>
          <h4>BOOST（スカイゲートブリッジ）</h4>
          <div className="row gsel"><button className={boostU ? "on" : ""} onClick={() => setU("cabBoost", true, setBoostU)}>🚗 1 号車の BOOST</button><button className={!boostU ? "on" : ""} onClick={() => setU("cabBoost", false, setBoostU)}>🗂 前の BOOST（地図の上）</button></div>
          <div className="row"><button onClick={() => manual("boost")}>▶ 1 号車の BOOST を試しに流す（約 70 秒）</button></div>
          <small>1 号車の版は、橋の手前で点検 → 橋に入ったら点火 → 巡航（本物の速さ）→ 渡り終えたら最後のひとこと（最高速度でジョークが変わります）。スマホだけのときは、いつもこちらです。</small>
          <h4>出発の演出（お見送り）</h4>
          <div className="row gsel"><button className={depMode === "unit01" ? "on" : ""} onClick={() => setDep("unit01")}>🚗 1 号車の出発シーケンス</button><button className={depMode === "holo" ? "on" : ""} onClick={() => setDep("holo")}>🗂 前の出発ホログラム</button></div>
          <small>お見送りで Crane Nest を出た直後の演出。1 号車の版は、忘れ物チェック → 点検 → 分解 → ライト → ルート → ALL SYSTEMS GO（約 40 秒。忘れ物チェックの声も中に入っています）。この iPad ごとに覚えます。</small>
          <div className="row"><button onClick={() => manual("dep")}>▶ 1 号車の出発シーケンスを試しに流す（関空 T1 行き）</button></div>
          <div className="row"><button onClick={() => manual("depp")}>▶ 迎えに行く出発（お迎え任務版）を試しに流す</button></div>
          <h4>衛星リンク（Starlink）の演出</h4>
          <div className="row gsel"><button className={satMode === "holo" ? "on" : ""} onClick={() => setSat("holo")}>🌏 ホログラム地球＋Wi-Fi QR</button><button className={satMode === "new" ? "on" : ""} onClick={() => setSat("new")}>✨ レーザー網</button><button className={satMode === "v1" ? "on" : ""} onClick={() => setSat("v1")}>🌐 ホログラムの地球（前の版）</button><button className={satMode === "old" ? "on" : ""} onClick={() => setSat("old")}>🛰 以前の演出</button></div>
          <div className="row"><button onClick={() => manual("sat")}>▶ 選んだ版を試しに流す</button></div>
          <small>お迎えのとき、部屋紹介のあとに出る演出です。ホログラム地球＋Wi-Fi QR は約 30 秒（最後に Wi-Fi の QR を 13 秒）、レーザー網は約 22 秒、前のホログラムの地球は約 18 秒、以前の演出は約 45 秒。この iPad ごとに覚えます。</small>
          <h4>演出の記録（カクつき・安全モード・落ちた）</h4>
          <div className="row"><button onClick={() => void fxAll()}>📋 全部の端末の記録</button><button onClick={() => { const a = fxLogRead().slice().reverse(); setFxTxt(a.length ? fxLogText(a) : "この端末の記録はまだありません"); }}>この端末だけ</button><button onClick={() => { if (confirm("この端末の記録を消しますか？（サーバーに送った分は残ります）")) { fxLogClear(); setFxTxt(null); } }}>消す</button></div>
          {fxTxt && <pre style={{ maxHeight: 260, overflow: "auto", fontSize: 11, lineHeight: 1.5, whiteSpace: "pre-wrap", background: "rgba(0,0,0,.35)", padding: 8, borderRadius: 8, margin: "6px 0", userSelect: "text" }}>{fxTxt}</pre>}
          <small>実際の送迎で、演出ごとに「何秒・平均 fps・いちばん低い fps・カクついた秒数・画質・安全モード」を残します。○ ＝なめらか ／ △ ＝カクつき ／ ⚠ ＝固まって閉じた ／ 💥 ＝画面ごと落ちた。送迎が終わるとサーバーに送るので、スマホの記録もここで見られます（新しい順）。</small>
          <h4>設定</h4>
          <div className="row"><button onClick={() => void rename()}>✎ 名前を変える</button><button onClick={() => { setMenu(false); }}>閉じる</button></div>
          <small>GPS: {gpsState === "yes" ? "この iPad の GPS を使います" : gpsState === "no" ? "GPS が無いので、お父さんのスマホの位置を使います" : "確認中…"}</small>
        </div>
        {giftOpen && (
          <div style={{ position: "absolute", inset: 0, zIndex: 3000, background: "#05070d" }} onClick={(ev) => ev.stopPropagation()}>
            <iframe title="invitation" src={`/k/${giftOpen}?cabin=1`} style={{ position: "absolute", inset: 0, width: "100%", height: "100%", border: 0 }} allow="autoplay" />
            <button onClick={() => setGiftOpen(null)} aria-label="close" style={{ position: "absolute", right: 14, top: 14, width: 44, height: 44, borderRadius: "50%", border: "1px solid rgba(255,213,138,.35)", background: "rgba(0,0,0,.45)", color: "#c9b88f", fontSize: 18 }}>✕</button>
          </div>
        )}
        {wkOpen && rooms.find((r) => r.id === mRoom) && (
          <WakeSheet key={mRoom} room={rooms.find((r) => r.id === mRoom)!} info={mRoom ? wake.map[mRoom] : undefined} onClose={() => setWkOpen(false)} onChanged={wake.reload} />
        )}
        {needSetup && (
          <div className="setup" onClick={(ev) => ev.stopPropagation()}>
            <h2>この iPad を登録</h2>
            <p>車ごとの名前を付けてください（例：1号車・2号車）。<br />お父さんのスマホで「出発」を押すと、この iPad に表示されます。</p>
            {!standalone && <p style={{ color: "#ffd199", fontSize: 13 }}>先に Safari の共有ボタン →「ホーム画面に追加」をして、ホーム画面の「CRANE NEST」から開いて登録してください。<br />（ホーム画面から開いた画面は Safari とログイン・登録が別々のため）</p>}
            <input value={name} onChange={(e) => setName(e.target.value)} maxLength={30} />
            <button onClick={() => void register()}>登録する</button>
            {setupErr && <p style={{ color: "#ff9b9b" }}>{setupErr}</p>}
          </div>
        )}
        {!tapped && !needSetup && (
          <div className="tapgo"><div className="ring">▶</div>画面をタップしてください<b>音を出す準備をします（最初に 1 回だけ）</b></div>
        )}
        <div className={`toast2 ${msg ? "on" : ""}`}>{msg}</div>
      </div>
    </div>
  );
}
