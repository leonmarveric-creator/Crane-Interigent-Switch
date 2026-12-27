import { startCachedTile } from "@/components/cabin/cabinTileLifecycle";
import { createCabinMapLayer } from "@/components/cabin/cabinMapLayer";
import { createHoloMap } from "@/components/cabin/cabinHoloMap";
import { createBoostFrames } from "@/components/cabin/boostFrames";
import { createDeferredBoost } from "@/components/cabin/boostTransit";
/**
 * 車内 iPad の送迎画面を動かす (地図・位置・到着予想・観光案内・高速モード・部屋の写真・到着画面・音)。
 *   React の外で DOM を直接動かす (地図や演出は 1 秒に何十回も変わるため)。
 *   Leaflet は /cabin/leaflet/leaflet.js を先に読み込んでおくこと (window.L)。
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
import { sharedAc } from "@/lib/sharedAc";
import { roomHudFx2 } from "@/lib/roomHudFx2";
import { roomPowerFx, type FxLang } from "@/lib/roomPowerFx";
import { boostSfxFile } from "@/lib/boostSfx";
import {
  BASE_MIN, BRIDGE, BOOST_INIT, CRANE_NEST, PLACES, POIS, boostPrepDue, boostStep, bridgePos, bufferMin, decodePolyline, dist, etaMin,
  makeRoute, pointAt, poisFor, project, type BoostState, type GLang, type LL, type PoiKey, type Route,
} from "@/lib/cabinGeo";
import { CABIN_T, type CabinText } from "@/lib/cabinI18n";
import type { CabinDone, CabinRoom, CabinTrip } from "@/lib/cabinData";
import { CON_T, CQ_T, MUSIC_T, qrUrls, type CabinTrack, type MusicCmd, type NowPlaying } from "@/lib/cabinMusic";
import { createNowPlaying } from "@/components/cabin/cabinNowPlaying";
import { createAi } from "@/components/cabin/cabinAi";
import { createGuide } from "@/components/cabin/cabinGuide";
import { createToilet } from "@/components/cabin/cabinToilet";
import { createLock } from "@/components/cabin/cabinLock";
import { SFX_MARK } from "@/lib/remoteVoice";
import { createTrains } from "@/components/cabin/cabinTrains";
import { createTransitBtn } from "@/components/cabin/cabinTransit";
import { stationsFor } from "@/lib/cabinTrains";
import { hasRoomLock, LOCK_T } from "@/lib/cabinLock";
import { CHECKIN_T, roomGuideOf, GUEST_WIFI, WIFI_T, wifiQrText, CHECKIN_DEFAULT_URL } from "@/lib/cabinAiTalk";
import QRCode from "qrcode";
import { playSafe, stopVoice, releaseVoice, playFxUrl } from "@/lib/cabinAudio";
import { createHolo } from "@/components/cabin/cabinHolo";
import { AIR_LEAD_S, HOLO_AFTER_S, HOLO_AUDIO, HOLO_FINISH_S, HOLO_HUSH_S, HOLO_JS, HOLO_LEN_MS, holoRemainS, holoRoomOf, cabinHoloOf, holoWindow } from "@/lib/cabinHolo";
import { createAirport } from "./cabinAirport";
import { createDrive } from "./cabinDrive";
import { createTelemetry } from "./cabinTelemetry";
import { createSkyRadar } from "./cabinSky";
import { fxLogTrip, fxLogSend, fxLogNote } from "@/lib/cabinFxLog";
import { createSpecial, type Special } from "./cabinSpecial";
import { createBigQr, type BigQrK } from "./cabinBigQr";
import { TINT, phoneTile } from "@/lib/cabinTint";

const TILES = {
  dark: "https://cyberjapandata.gsi.go.jp/xyz/pale/{z}/{x}/{y}.png",
  photo: "https://cyberjapandata.gsi.go.jp/xyz/seamlessphoto/{z}/{x}/{y}.jpg",
};
const AUDIO = "/cabin/audio/";
export type Src = "ipad" | "phone" | "demo";

/* ---------------- 地図の保存 (IndexedDB) ---------------- */
let DB: IDBDatabase | null = null;
function openDb(): Promise<IDBDatabase | null> {
  if (DB) return Promise.resolve(DB);
  return new Promise((ok) => {
    try {
      const r = indexedDB.open("cabinTiles", 1);
      r.onupgradeneeded = () => r.result.createObjectStore("t");
      r.onsuccess = () => { DB = r.result; ok(DB); }; r.onerror = () => ok(null);
    } catch { ok(null); }
  });
}
const tget = async (k: string): Promise<Blob | null> => { const db = await openDb(); if (!db) return null; return new Promise((ok) => { const q = db.transaction("t").objectStore("t").get(k); q.onsuccess = () => ok((q.result as Blob) || null); q.onerror = () => ok(null); }); };
const tput = async (k: string, v: Blob) => { const db = await openDb(); if (!db) return; await new Promise<void>((ok) => { const t = db.transaction("t", "readwrite"); t.objectStore("t").put(v, k); t.oncomplete = () => ok(); t.onerror = () => ok(); }); };
export const tileCount = async (): Promise<number> => { const db = await openDb(); if (!db) return 0; return new Promise((ok) => { const q = db.transaction("t").objectStore("t").count(); q.onsuccess = () => ok(q.result); q.onerror = () => ok(0); }); };

export interface Engine {
  start(trip: CabinTrip, room: CabinRoom | null): Promise<void>;
  /** 言語を切り替える (ゲストがほかの画面で選び直したとき)。変わったら true */
  setLang(l: GLang): boolean;
  stop(): void;
  /** ページを離れるときだけ: 地図・描画・音声の所有リソースを解放する。 */
  dispose(): void;
  feed(ll: LL, kmh: number | null, src: Src): void;
  tripId(): string | null;
  audioUrls(): string[];
  unlock(): void;
  demo(stop?: boolean): void;
  saveOffline(onProgress: (done: number, total: number) => void): Promise<{ tiles: number; mb: number; fail: number }>;
  resize(): void;
  weather(w: { temp: number; code: number; max?: number; min?: number; days?: { code: number; max: number }[]; rain?: number } | null): void;
  /** お父さんのスマホで流れている曲 (skewMs = サーバの時計 - この iPad の時計) */
  nowPlaying(np: NowPlaying | null, track: CabinTrack | null, skewMs: number): void;
  /** AI (ASTRAEA) の静かモード */
  setQuiet(q: boolean): void;
  /** ユーモアモード (映画・アニメ・ゲームのオマージュも話す) */
  setHumor(on: boolean): void;
  /** BOOST の起動音 (lib/boostSfx の id) */
  setBoostSfx(id: string | null): void;
  /** 今選ばれている BOOST の起動音の URL */
  boostSfxUrl(): string;
  setVoiceSeen(ageMs: number | null): void;
  /** 声をスマホから流すか (スマホが取りに来ているか) */
  remoteVoice(): boolean;
  /** お父さんから ASTRAEA への指示 */
  aiCommand(cmd: { c: string; n: number; auto?: boolean } | null): void;
  /** 回送中 (帰り道・お迎えに行く途中) に ✈ 空港の案内の指示が来たとき: 送迎画面は止まっているので、ここで直接開く */
  dhAirport(cmd: { c: string; n: number } | null, tripId: string, l?: GLang): void;
  /** 待機中に ⚙ から手動でガイドを流す (トイレの前・ドアの前で)。送迎中は false */
  manual(k: "ent" | "room" | "toilet" | "ck" | "wifi" | "keyqr" | "conqr" | "sat" | "dep" | "depp" | "arr2" | "pick" | "home" | "boost" | "stop", room: CabinRoom | null, lang: GLang): boolean;
  /** 📱 スマホだけ: お父さんの「QR」ボタン (大きな QR を出す / 閉じる。走っている間は出さない) */
  bigQr(): void;
  /** 📱 スマホだけ: いま走っているか (QR ボタンを薄くする) */
  moving(): boolean;
  /** このお部屋で「お部屋の開け方」が使えるか */
  hasRoomGuide(room: CabinRoom | null): boolean;
  /** チェックイン QR の画像 (全員共通) */
  setCheckin(url: string | null): void;
  /** ゲスト Wi-Fi (お父さんのスマホで変えたもの) */
  setWifi(w: { ssid: string; pass: string } | null): void;
  /** 目的地に着いたか (お見送りの招待くじを出すタイミング) */
  arrived(): boolean;
  /** 予約のゲスト名・便名 (到着のホログラム演出に出す) */
  setGuest(g: { name: string | null; flight: string | null; pax: number | null; dep?: string | null; from?: string | null; landed?: string | null; sp?: string | null } | null): void;
  /** 到着演出の画像 (スマホで登録したもの。空なら最初から入っている絵) */
  setArriveImgs(urls: string[]): void;
  /** 回送中、迎え先 (関空) に近づいたとき: お父さん向けの到着ホログラム (最後にお出迎えボード) */
  /** 空港案内・到着のホログラムを出しているか */
  airOn(): boolean;
  /** スマホだけ: いま車内画面を作り直してよいか (演出・声・BOOST の最中でなく、橋と到着がまだ先) */
  recycleOk(): boolean;
  /** お父さんが登録した到着地点 (りんくうのガラスのエレベーターの前など) */
  setPlacePoints(pp: Record<string, [number, number]> | null): void;
  /** お迎え: ゲストが車の中でパスポート登録を済ませた → 「WELCOME, ○○ FAMILY」の地球儀 (声・演出・BOOST が無いときに 1 回) */
  welcome(g: { name: string | null; cc: string | null; pax: number }): void;
  pickArrive(g: { name: string | null; flight: string | null; room: string | null; t2?: boolean; hineno?: boolean; place?: string; tripId?: string }): void;
  /** 回送 (迎えに行く) の出発: 1 号車の出発シーケンスの「お迎え任務版」。⚙ で前の出発ホログラムを選んでいるときは出さない。出したら true */
  dhDepart(g: { place: string; name: string | null; flight: string | null; eta: string | null; pt: string | null; lang: string }): boolean;
}

export function createEngine(root: HTMLElement, routes: Record<string, [number, number][]>, hooks: { onEnd: (tripId: string) => void; onCmd?: (tripId: string, c: MusicCmd, v: number | null) => void; onLights?: (tripId: string) => void; onSay?: (tripId: string, url: string, text: string, signal?: AbortSignal) => Promise<boolean> | void; /** スマホが最近ちゃんと返事をしている (返事が無かった直後は false) */ phoneOk?: () => boolean ; /** スマホだけ: 同じ iPhone の HIROSHI DRIVE へ声を直接渡せる */ local?: () => boolean; /** もう済んだこと (案内・演出) を送迎の記録に残す (iPad ⇄ スマホの引き継ぎ用) */ onDone?: (tripId: string, p: CabinDone) => void; /** ゲストが iPad で言語を選んだ (予約に保存して、ほかの画面もこの言語に) */ onLang?: (tripId: string, l: GLang) => void }): Engine {
  const L = (window as any).L;
  const $ = (id: string) => root.querySelector("#" + id) as HTMLElement;
  const stage = root.querySelector(".stage") as HTMLElement;
  let disposed = false;

  /* ---------- 地図 ---------- */
  const tileControllers = new WeakMap<HTMLElement, AbortController>();
  const CachedLayer = L.TileLayer.extend({
    createTile(c: any, done: any) {
      const phone = !!(window as any).__CAB_LITE;
      const tile = document.createElement(phone ? "div" : "img");
      const controller = new AbortController(); tileControllers.set(tile, controller);
      const url = this.getTileUrl(c);
      // スマホ: 色を塗ったタイルを保存して使い回す・1 枚ずつ塗る・外に出たらメモリを手放す (lib/cabinTint.ts の phoneTile)
      if (phone) { tile.appendChild(phoneTile(url, TINT[this.options.tint as "dark" | "photo"] ?? TINT.dark, (e) => done(e, tile), controller.signal, () => tget(url))); return tile; }
      void startCachedTile({ signal: controller.signal, get: () => tget(url), start: (cached) => {
        {
          const img = tile as HTMLImageElement; img.alt = ""; img.setAttribute("role", "presentation");
          const src = cached ? URL.createObjectURL(cached) : url;
          let finished = false;
          const cleanup = () => { controller.signal.removeEventListener("abort", cancel); img.onload = null; img.onerror = null; if (cached) URL.revokeObjectURL(src); };
          const cancel = () => { if (finished) return; finished = true; cleanup(); img.src = ""; };
          img.onload = () => { if (finished) return; finished = true; cleanup(); done(null, img); };
          img.onerror = (e: any) => { if (finished) return; finished = true; cleanup(); done(e, img); };
          controller.signal.addEventListener("abort", cancel, { once: true }); img.src = src;
        }
      }, fail: (e) => done(e, tile) });
      return tile;
    },
  });
  // スマホのサイズ変更は CabinApp の debounce 済み resize で扱う。
  const MAP = L.map($("lmap"), { zoomControl: false, attributionControl: false, zoomSnap: 0.25, inertia: false, ...((window as any).__CAB_LITE ? { fadeAnimation: false, markerZoomAnimation: false, trackResize: false } : {}) });
  /** スマホの「超軽量（シネマ版）」: 地図はホログラム地図 (components/cabin/cabinHoloMap.ts)。ほかの画質のときは何も変えない */
  const CINE = !!(window as any).__CAB_CINE;
  const HM = CINE ? createHoloMap($("map"), { anchor: $("lmap") }) : null;
  let mode: "photo" | "dark" = "photo";
  try { if (localStorage.getItem("cabMap") === "dark") mode = "dark"; } catch { /* ignore */ }
  const baseLayer = createCabinMapLayer({
    phone: !!(window as any).__CAB_LITE, mode,
    // 超軽量（シネマ版）: 地図の画像は読まない (下のホログラム地図が線のデータで描く)
    add: (m) => (CINE ? L.layerGroup() : new CachedLayer(TILES[m], { maxZoom: 18, maxNativeZoom: 18, crossOrigin: true, keepBuffer: (window as any).__CAB_LITE ? 1 : 4, tint: m })
      .on("tileunload", (event: any) => { tileControllers.get(event.tile)?.abort(); tileControllers.delete(event.tile); }).addTo(MAP)),
    remove: (layer) => MAP.removeLayer(layer),
  });
  const setMode = (m: "photo" | "dark") => {
    mode = m; baseLayer.setMode(m);
    $("map").classList.toggle("mode-dark", m === "dark"); $("map").classList.toggle("mode-photo", m === "photo");
    $("mDark").classList.toggle("on", m === "dark"); $("mPhoto").classList.toggle("on", m === "photo");
    try { localStorage.setItem("cabMap", m); } catch { /* ignore */ }
  };
  setMode(mode);
  $("mDark").onclick = () => setMode("dark"); $("mPhoto").onclick = () => setMode("photo");
  MAP.setView(CRANE_NEST, 13);
  const layer = L.layerGroup().addTo(MAP);

  /* ---------- 音 ---------- */
  let ctx: AudioContext | null = null;
  const ac = () => { try { if ((window as any).__CAB_LITE) { const sh = sharedAc(); if (sh) return sh; } ctx = ctx || new ((window as any).AudioContext || (window as any).webkitAudioContext)(); if (ctx!.state !== "running") void ctx!.resume(); } catch { /* ignore */ } return ctx; };
  const tone = (f0: number, f1: number, t: number, du: number, p: number) => {
    const c = ac(); if (!c) return; const o = c.createOscillator(), g = c.createGain();
    o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + du);
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(p, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + du);
    o.connect(g); g.connect(c.destination); o.start(t); o.stop(t + du + 0.05);
  };
  const now = () => (ac()?.currentTime ?? 0) + 0.01;
  const chime = () => { const t = now(); tone(988, 988, t, 0.2, 0.05); tone(1319, 1319, t + 0.16, 0.35, 0.05); };
  const arriveS = () => { const t = now(); [523, 659, 784, 1046, 1319].forEach((q, i) => tone(q, q, t + i * 0.09, 1.3, 0.05)); };
  const byeS = () => { const t = now(); [1319, 1046, 784, 659, 784, 1046].forEach((q, i) => tone(q, q, t + i * 0.12, 1.1, 0.045)); };
  const linkS = () => { const t = now(); [1200, 1600, 2400].forEach((f, i) => tone(f, f, t + i * 0.09, 0.08, 0.05)); tone(300, 1400, t + 0.3, 0.5, 0.04); };
  const scanS = () => { const t = now(); tone(1800, 1800, t, 0.06, 0.03); tone(2400, 2400, t + 0.08, 0.06, 0.03); [0.9, 1.25, 1.6].forEach((d) => tone(2600, 3400, t + d, 0.09, 0.025)); };
  const blobs: Record<string, string> = {};
  const audioLoads = new Map<string, Promise<void>>();
  function preloadAudio(key: string): Promise<void> {
    if (disposed || blobs[key]) return Promise.resolve();
    const pending = audioLoads.get(key); if (pending) return pending;
    const load = (async () => {
      try {
        const response = await fetch(AUDIO + key + ".mp3");
        if (!response.ok || disposed) return;
        const blob = await response.blob();
        if (!disposed) blobs[key] = URL.createObjectURL(blob);
      } catch { /* Retry on the next request. */ }
    })();
    audioLoads.set(key, load);
    void load.finally(() => { if (audioLoads.get(key) === load) audioLoads.delete(key); });
    return load;
  }
  /** BOOST の起動音は設定で選んだもの (lib/boostSfx)。ほかの声・効果音はそのまま */
  let boostFile = "boost-sfx";
  const file = (k: string) => (k === "boost-sfx" ? boostFile : k);
  const src = (k: string) => blobs[file(k)] || AUDIO + file(k) + ".mp3";
  const voice = new Audio(); let Q: Promise<void> = Promise.resolve();
  let cancelCurrentVoice: (() => void) | null = null;
  let voiceN = 0; // 道案内などの声が出ている (待っている) 数。AI はこの間は話さない
  /* 声はスマホ (Bluetooth で車のスピーカー) から流す。スマホが来ていないときだけ iPad から。
     スマホで流すときも、iPad は音を消して同じ声を再生して、長さ (字幕・順番) を合わせる。
     スマホが「鳴らした」と返事をしなければ (画面が消えている・電話中など)、iPad が自分で鳴らす */
  let phoneSeen = 0;
  const remote = () => !!trip && !trip.id.startsWith("demo") && (Date.now() - phoneSeen < 12000 || !!hooks.local?.()) && (hooks.phoneOk?.() ?? true);
  /** スマホへ声を送り、スマホが鳴らし始めたら true (返事が無ければ false → iPad が鳴らす) */
  const viaPhone = async (url: string, text: string, signal?: AbortSignal) => {
    if (!trip || !remote() || !hooks.onSay) return false;
    const r = await Promise.resolve(hooks.onSay(trip.id, url, text, signal)).catch(() => false);
    return r !== false;
  };
  /* 演出 (到着・出発・Starlink など) が始まるとき: 道案内の声・AI の声を止める。
     スマホは少し遅れて鳴ることがあるので、iPad では話し終わった声でも 7 秒以内ならスマホ側を止める (声が重ならないように) */
  let tailCtl: AbortController | null = null, tailAt = 0;
  function hush() {
    cancelCurrentVoice?.();
    if (tailCtl && Date.now() - tailAt < 7000) tailCtl.abort(); tailCtl = null;
    try { ai.hush(); } catch { /* AI がまだ無い */ }
  }
  const say = (k: string) => {
    const voiceTrip = trip;
    voiceN++;
    Q = Q.then(async () => {
      if (!trip) return; /* 送迎が終わったあとに残っていた声は流さない */
      // 話し中の AI や空港演出の音声が終わるまで待つ。送迎が変われば古い声は破棄する。
      while ((ai.busy() || air.on()) && trip && trip === voiceTrip && !disposed) await new Promise((r) => setTimeout(r, 250));
      if (!trip || trip !== voiceTrip || disposed) return;
      const controller = new AbortController();
      let cancel = () => controller.abort(); cancelCurrentVoice = cancel;
      try {
      const aborted = new Promise<false>((resolve) => controller.signal.addEventListener("abort", () => resolve(false), { once: true }));
      // 応答不明のときは二重再生を避けるため、遠隔側を取り消してこの声は流さない。
      const ackTimer = setTimeout(() => controller.abort(), 12000);
      let rm: boolean;
      try { rm = await Promise.race([viaPhone(AUDIO + k + ".mp3", "", controller.signal), aborted]); }
      finally { clearTimeout(ackTimer); }
      if (!trip || trip !== voiceTrip || disposed || controller.signal.aborted) { controller.abort(); return; }
      await new Promise<void>((resolve) => {
        let finished = false, timer: ReturnType<typeof setTimeout>;
        const finish = (failed = false) => {
          if (finished) return; finished = true; clearTimeout(timer);
          voice.onended = null; voice.onerror = null; voice.onloadedmetadata = null;
          if (failed) { voice.pause(); controller.abort(); }
          resolve();
        };
        cancel = () => finish(true); cancelCurrentVoice = cancel;
        const arm = (ms: number) => { clearTimeout(timer); timer = setTimeout(() => finish(true), ms); };
        voice.muted = rm;
        voice.onended = () => finish(); voice.onerror = () => finish(true);
        voice.onloadedmetadata = () => { if (Number.isFinite(voice.duration) && voice.duration > 0) arm(voice.duration * 1000 + 5000); };
        arm(60000); voice.src = src(k); playSafe(voice, () => ac(), () => finish(true));
      });
      } finally { if (cancelCurrentVoice === cancel) cancelCurrentVoice = null; tailCtl = controller; tailAt = Date.now(); }
    }).then(() => { voiceN = Math.max(0, voiceN - 1); });
    return Q;
  };
  // ブーストの効果音もスマホから (Bluetooth で車のスピーカー)。スマホが来ていなければ iPad から。音そのものは同じ
  const sfx = (k: string) => {
    if (remote()) {
      const tripId = trip!.id, startedAt = Date.now();
      void Promise.resolve(hooks.onSay?.(tripId, AUDIO + file(k) + ".mp3", SFX_MARK)).then((sent) => {
        const age = Date.now() - startedAt;
        if (sent === false && !disposed && trip?.id === tripId && age >= 0 && age < 2000) playFxUrl(ac(), src(k));
      }).catch(() => { /* Delivery is uncertain; do not play twice. */ });
      return;
    }
    playFxUrl(ac(), src(k));
  };
  const AUDIO_KEYS = ["en-arrive", "en-bridge", "en-rinku", "en-izumi", "en-boost-on", "en-boost-off", "boost-sfx", "boost-end", "boost-prep",
    ...["kix", "kix2", "rinku", "r833", "hineno", "other"].flatMap((k) => [`en-${k}_in-go`, `en-${k}_out-go`, `en-${k}_out-arrive`])];

  /* ---------- 状態 ---------- */
  let trip: CabinTrip | null = null, room: CabinRoom | null = null, lang: GLang = "en", T: CabinText = CABIN_T.en;
  let R: Route = makeRoute([[CRANE_NEST[1], CRANE_NEST[0]], [CRANE_NEST[1] + 0.001, CRANE_NEST[0]]]);
  let baseMin = 10, dest: LL = CRANE_NEST, goKey = "", byeKey = "", pois: { k: PoiKey; d: number }[] = [];
  let rerouteBase = 0, origin: LL = CRANE_NEST; // origin = お迎えの場所 (道を引き直しても印はそのまま)
  let d = 0, prevD: number | undefined, carLL: LL | null = null, lastFeed: { ll: LL; t: number } | null = null, kmhNow: number | null = null;
  let hit = new Set<PoiKey>(), arrived = false, offroute = false, backN = 0, offT = 0, rerouteAt = 0;
  let bs: BoostState = { ...BOOST_INIT }, bMax = 0, bTrivI = 0, bTrivT = 0;
  let timers: ReturnType<typeof setTimeout>[] = [];
  const T_ = (ms: number, f: () => void) => { timers.push(setTimeout(f, ms)); };
  let PP: Record<string, [number, number]> = {}, stopAt = 0;
  /** 駅の中心 (止まったら着いたことにする範囲の中心) */
  const STN_C: Record<string, LL> = { rinku: [34.41073, 135.2996], r833: [34.41073, 135.2996], hineno: [34.39109, 135.33144] };
  let doneLine: any = null, car: any = null, etaNow: number | null = null, remNow = 0, vAvg = 35;
  /** もう済んだこと: 前の担当 (iPad / スマホ) から引き継いだもの + この送迎で済ませたものを記録に残す */
  let done0: CabinDone = {};
  const markDone = (p: CabinDone) => { if (!trip || trip.id.startsWith("demo")) return; try { hooks.onDone?.(trip.id, p); } catch { /* 記録できなくても続ける */ } };

  /* ---------- 文字 ---------- */
  const setText = (id: string, s: string) => { const e = $(id); if (e) e.textContent = s; };
  const placeName = () => {
    if (!trip) return "";
    const p = (PLACES as any)[trip.placeKey];
    return p ? p.name[lang] : (trip.placeName || T.dest);
  };
  /* ---------- 右側の枠: ASTRAEA · TELEMETRY (向き・現在地・速さ・日の入り・時刻)。cabinTelemetry.ts ---------- */
  const tele = createTelemetry({ el: () => $("rec"), head: () => $("h-rec"), lang: () => lang, on: () => !!trip });
  const sky = createSkyRadar({ map: () => $("map"), btns: () => root.querySelector(".mbtn") as HTMLElement | null, on: () => !!trip, tap: (cs) => { if (!air.on()) air.scan({ t2: trip?.placeKey === "kix2", flight: cs }); } }); // 地図の右の上空レーダー (押すと関空の機体スキャン) (関空の近くで自動・✈ ボタン)
  function cnGuide() { if (trip) tele.mount(); }
  function texts() {
    if (!trip) return;
    const O = trip.dir === "out";
    setText("etaL", O ? T.etaTo.replace("{p}", trip.placeKey === "other" ? T.dest : placeName()) : T.etaIn); setText("etaU", T.u);
    setText("h-wx", T.wx); if (cqOn || cqMiniOn) void cqRender();
    cnGuide();
    setText("rtChip", O ? `CRANE NEST → ${placeName()}` : `${placeName()} → CRANE NEST`);
    roomTexts();
    setText("arrT1", O ? placeName() : "CRANE NEST"); setText("arrT2", O ? "HAVE A SAFE TRIP" : "WELCOME HOME");
    const rows = O ? T.outRows : T.inRows; rows.forEach((x, i) => setText("arr" + (i + 1), x));
    setText("bSub", T.bSub); setText("bFoot", T.bFoot); setText("bBr", T.bBr); setText("bTriv", T.bTriv[bTrivI % 3]);
    $("arrive").classList.toggle("out", O);
    qrTexts(); npv.texts();
  }

  /* ---------- 部屋の写真カード ---------- */
  const acMode = () => (trip?.ac === "heat" ? "heat" : "cool") as "cool" | "heat";
  function roomTexts() {
    if (!trip) return;
    const O = trip.dir === "out", r = room, m = acMode();
    root.style.setProperty("--acc", r?.accent ?? "#5fe3ff");
    // お部屋の写真は前に撮った写真 (カメラの映像ではない) と分かるように
    setText("rlive", ({ ja: "📷 イメージ写真", zh: "📷 示意照片", en: "📷 Sample photo", ko: "📷 참고 사진" } as Record<GLang, string>)[lang] ?? "📷 Sample photo");
    const img = $("rimg") as HTMLImageElement;
    if (r?.photo) { if (img.getAttribute("src") !== r.photo) { img.src = r.photo; img.decode?.().catch(() => {}); } $("abg").style.backgroundImage = `url(${r.photo})`; $("rph").style.display = ""; }
    else { $("rph").style.display = "none"; $("abg").style.backgroundImage = ""; }
    // 4:3 の写真を 3:2 で表示するので、上下の位置を合わせる
    const Y = (y: number) => Math.max(4, Math.min(96, (y - 5.56) / 0.889));
    const sp = r?.spots ?? { ac: null, lamp: null, wifi: null };
    const lamp = sp.lamp ?? [50, 55];
    $("rph").style.setProperty("--lx", lamp[0] + "%"); $("rph").style.setProperty("--ly", Y(lamp[1]) + "%");
    const pos = (id: string, p: [number, number] | null) => { const e = $(id); e.style.display = p ? "" : "none"; if (p) { e.style.left = p[0] + "%"; e.style.top = Y(p[1]) + "%"; } };
    pos("tagAc", trip.ac === "none" ? null : sp.ac); pos("tagLt", sp.lamp); pos("tagWf", sp.wifi); pos("rair", trip.ac === "none" ? null : sp.ac);
    ($("tagAc").querySelector("span") as HTMLElement).textContent = (m === "cool" ? "❄ " : "🔥 ") + T.tAc[m];
    ($("tagLt").querySelector("span") as HTMLElement).textContent = "💡 " + ($("room").classList.contains("lit") && !O ? T.tLtOn : T.tLt);
    ($("tagWf").querySelector("span") as HTMLElement).textContent = "📶 " + T.tWf;
    $("rair").className = "rair " + m;
    setText("rkanji", r?.kanji ?? ""); setText("ak", r?.kanji ?? ""); setText("akEn", r ? `${r.en} · ${T.yr}` : "");
    setText("h-room", `${T.room}${r ? ` · ${r.kanji} ${r.en}` : ""} · ${O ? T.out : T.live}`);
    if (O) {
      setText("acT", T.ac); setText("acE", T.off); setText("ltT", T.lt); setText("ltE", T.off); setText("wfT", T.lock); setText("wfE", T.locked);
      $("acI").className = "off"; $("ltI").className = "off"; $("room").classList.add("closed"); $("cmeter").style.display = "none";
      setText("arrT", `${T.outT}${r ? ` · ${r.kanji} ${r.en}` : ""}`);
    } else {
      setText("acT", trip.ac === "none" ? T.ac : `${T.ac} ${T.acm[m]}`); setText("acE", trip.ac === "none" ? "—" : T.run);
      setText("ltT", T.lt); setText("ltE", arrived ? T.ltOn : T.ltWait); setText("wfT", T.wifi); setText("wfE", T.wifiOk);
      $("acI").className = trip.ac === "none" ? "w" : "run"; if (!arrived) $("ltI").className = "w";
      $("room").classList.remove("closed"); $("cmeter").style.display = trip.ac === "none" ? "none" : "";
      const M = T.meter[m]; setText("clL", arrived ? M[2] : M[0]); setText("clS", M[1]); setText("clA", T.ends[m][0]); setText("clB", T.ends[m][1]);
      $("cmeter").className = "cmeter " + m; setText("arrT", T.inT);
    }
  }
  const meter = (u: number) => { $("cbar").style.width = 18 + 72 * Math.pow(Math.max(0, Math.min(1, u)), 0.8) + "%"; };

  /* ---------- ルート ---------- */
  async function osrm(a: LL, b: LL): Promise<{ r: Route; min: number } | null> {
    try {
      const ctl = new AbortController(); const to = setTimeout(() => ctl.abort(), 8000);
      const j = await (await fetch(`https://router.project-osrm.org/route/v1/driving/${a[1]},${a[0]};${b[1]},${b[0]}?overview=full&geometries=polyline`, { signal: ctl.signal })).json();
      clearTimeout(to);
      const x = j?.routes?.[0]; if (!x) return null;
      return { r: makeRoute(decodePolyline(x.geometry)), min: x.duration / 60 };
    } catch { return null; }
  }
  function draw(fit = true) {
    layer.clearLayers();
    L.polyline(R.pts, { color: "#2f8fff", weight: 14, opacity: 0.28, className: "rt-glow", interactive: false }).addTo(layer);
    doneLine = L.polyline([R.pts[0]], { color: trip?.dir === "out" ? "#ffc27a" : "#5fe3ff", weight: 7, opacity: 1, className: trip?.dir === "out" ? "rt-done out" : "rt-done", interactive: false }).addTo(layer);
    L.polyline(R.pts, { color: "#e9f6ff", weight: 3, opacity: 0.75, className: "rt-flow", interactive: false }).addTo(layer);
    L.circle(dest, { radius: 200, color: "#ffb35c", weight: 1.5, dashArray: "6 6", fillColor: "#ffa24a", fillOpacity: 0.08, interactive: false }).addTo(layer);
    const home = room?.home ?? CRANE_NEST;
    L.marker(home, { icon: L.divIcon({ className: "", html: `<div class="homeI"><i></i>${room?.building?.toUpperCase?.() || "CRANE NEST"}</div>`, iconSize: [0, 0] }), interactive: false }).addTo(layer);
    const pll = trip?.dir === "out" ? dest : origin;
    L.marker(pll, { icon: L.divIcon({ className: "", html: `<div class="homeI stn"><i></i><span>${placeName()}</span></div>`, iconSize: [0, 0] }), interactive: false }).addTo(layer);
    pois.forEach((p) => { const [e, n] = T.poi[p.k]; L.marker(pointAt(R, p.d), { icon: L.divIcon({ className: "", html: `<div class="poiI" data-poi="${p.k}"><i></i>${n}</div>`, iconSize: [0, 0] }), interactive: false }).addTo(layer); void e; });
    car = L.marker(carLL ?? R.pts[0], { icon: L.divIcon({ className: "", html: '<div class="carI"><i class="ring"></i><i class="arw"></i><i class="dot"></i></div>', iconSize: [0, 0] }), interactive: false, zIndexOffset: 1000 }).addTo(layer);
    if (fit) MAP.fitBounds(L.latLngBounds(R.pts.concat([home])).pad(0.18));
    if (HM) { HM.route(R.pts); HM.marks({ home, homeLabel: room?.building?.toUpperCase?.() || "CRANE NEST", place: pll, placeLabel: placeName(), dest, destLabel: trip?.dir === "out" ? placeName() : room?.building?.toUpperCase?.() || "CRANE NEST", pois: pois.map((p) => ({ ll: pointAt(R, p.d), label: T.poi[p.k][1] })) }); if (carLL) HM.car(carLL); }
  }

  /* ---------- 寄り道のあと: 今いる所から道を引き直す ---------- */
  async function reroute(from: LL) {
    rerouteAt = Date.now(); const id = trip?.id; if (!id) return;
    const o = await osrm(from, dest); if (!o || trip?.id !== id) return;
    R = o.r; baseMin = Math.ceil(o.min + bufferMin(R.total / 1000)); rerouteBase = Date.now();
    d = 0; prevD = undefined; backN = 0; offT = 0; offroute = false; $("map").classList.remove("offroute");
    pois = poisFor(R, trip!.dir).map((k) => ({ k, d: project(R, POIS[k]).d })).filter((p) => !hit.has(p.k));
    draw(false);
  }

  /* ---------- 位置が来るたび ---------- */
  let anim = 0;
  function moveCar(to: LL) {
    const from = carLL ?? to; carLL = to; const t0 = performance.now(); const id = ++anim; HM?.car(to);
    const W = window as any;
    if (W.__CAB_BG) return; // 演出中・裏にいる間は地図を動かさない (次の位置で追いつく)
    const f = (n: number) => {
      if (id !== anim || !car) return; const u = Math.min(1, (n - t0) / 900);
      car.setLatLng([from[0] + (to[0] - from[0]) * u, from[1] + (to[1] - from[1]) * u]); if (u < 1) requestAnimationFrame(f);
    };
    if (W.__CAB_LITE) car?.setLatLng(to); else requestAnimationFrame(f); // スマホは毎フレームの描画を省く
    if (dist(from, to) > 2) {
      const y = Math.sin(((to[1] - from[1]) * Math.PI) / 180) * Math.cos((to[0] * Math.PI) / 180);
      const x = Math.cos((from[0] * Math.PI) / 180) * Math.sin((to[0] * Math.PI) / 180) - Math.sin((from[0] * Math.PI) / 180) * Math.cos((to[0] * Math.PI) / 180) * Math.cos(((to[1] - from[1]) * Math.PI) / 180);
      const a = root.querySelector(".carI .arw") as HTMLElement | null; if (a) a.style.transform = `rotate(${(Math.atan2(y, x) * 180) / Math.PI}deg)`;
    }
    MAP.panTo(to, { animate: !W.__CAB_LITE, duration: 0.8 });
  }
  function feed(ll: LL, kmh: number | null, from: Src) {
    if (!trip) return;
    const tNow = Date.now();
    if (kmh == null && lastFeed && tNow - lastFeed.t > 500) kmh = (dist(lastFeed.ll, ll) / ((tNow - lastFeed.t) / 1000)) * 3.6;
    sky.feed(ll);
    tele.feed(ll, kmh, bs.phase === "on" || (bridgePos(ll).lat < 150 && bridgePos(ll).t > 0 && bridgePos(ll).t < 1));
    lastFeed = { ll, t: tNow }; kmhNow = kmh; if (kmh != null && kmh > 5) vAvg = vAvg * 0.92 + Math.min(kmh, 90) * 0.08; // 最近の平均の速さ (ホログラムの開始を逆算する)
    const g = $("gpsT"); g.classList.toggle("phone", from === "phone"); (g.querySelector("span") as HTMLElement).textContent = from === "phone" ? "GPS · PHONE" : from === "demo" ? "GPS · DEMO" : "GPS · LIVE";
    moveCar(ll);
    const pr = project(R, ll, prevD);
    offroute = pr.off > 150; $("map").classList.toggle("offroute", offroute);
    if (!offroute) {
      // 少し戻った (GPS のぶれ) は無視。3 回続けて戻っていたら本当に引き返した → そのまま戻す
      if (prevD != null && pr.d < prevD - 40) { backN++; d = backN >= 3 ? pr.d : prevD; } else { backN = 0; d = pr.d; }
      prevD = d; offT = 0;
    } else {
      // 寄り道・別の道: 25 秒続いたら、今いる所から目的地までの道を引き直す (1 分に 1 回まで)
      if (!offT) offT = tNow;
      if (tNow - offT > 25000 && tNow - rerouteAt > 60000 && !arrived) void reroute(ll);
    }
    const toDest = dist(ll, dest);
    const rem = offroute ? toDest * 1.3 : Math.max(0, R.total - d);
    const mins = arrived ? 0 : etaMin(baseMin, rem, R.total); etaNow = mins; remNow = rem; airEarlyTick(rem); if (holo.on()) holo.eta(mins);
    ($("etaM").firstChild as Text).textContent = String(mins);
    setText("km", arrived ? T.arrived : T.km.replace("{k}", (rem / 1000).toFixed(1)));
    if (doneLine && !offroute) { let i = 1; while (i < R.cum.length - 1 && R.cum[i] < d) i++; doneLine.setLatLngs(R.pts.slice(0, i).concat([pointAt(R, d)])); HM?.done(pointAt(R, d), i); }
    meter(offroute ? 1 - rem / R.total : d / R.total);
    // 高速モード (スカイゲートブリッジ)
    const b = boostStep(bs, ll, kmh); bs = b.s;
    // 準備 (曲を止める → 準備のセリフ) が先。準備の途中で起動の場所に来たら、準備の流れがそのまま起動する
    if (b.event === "start") { if (prepSt === 0) deferredBoost.start(!!(window as any).__CAB_TRN); else if (prepSt === 2) { clearTimeout(prepT); prepSt = 0; deferredBoost.start(!!(window as any).__CAB_TRN); } }
    else if (b.event === "end") { if (b.s.why) fxLogNote("bx " + b.s.why); deferredBoost.clear(); prepTok++; prepSt = 0; clearTimeout(prepT); if (boostLive) boostOff(); }
    else if (!(window as any).__CAB_TRN && prepSt === 0 && boostPrepDue(bs, ll, kmh, air.boostMode() === "unit01")) void boostPrep();
    if (bs.phase === "on" && boostLive && !bxOpen) boostPanel(ll, kmh);
    // 観光案内
    if (!offroute) for (const p of pois) {
      if (hit.has(p.k) || d < p.d - 30) continue;
      hit.add(p.k);
      if (p.k === "bridge" && bs.phase !== "off") continue; // 高速モードが代わりに案内する
      markDone({ poi: [p.k] });
      if (holo.on() || air.on()) { poiLater.push(p.k); continue; } // ホログラム・出発/到着の演出の途中なら、終わってから案内する (声を重ねない)
      chime(); cap(p.k); if (!nearArr()) void say(`en-${p.k}`); // 到着の演出の直前は声を出さない (演出が遅れて、終わる前にゲストが降りてしまうので)
      const el = root.querySelector(`[data-poi="${p.k}"]`); el?.classList.add("hit");
    }
    // 到着: 登録した到着地点 (止める場所) があればそこから 80 m 以内。無ければ目的地から 200 m 以内。
    // 駅 (りんくう・日根野) は、駅のまわり 350 m で 5 秒以上止まったら着いたことにする (駅の真下まで行かなくても)
    const ap = trip && trip.dir === "out" ? PP[trip.placeKey] : undefined, toArr = ap ? dist(ll, ap) : toDest;
    const stnC = trip?.dir === "out" ? STN_C[trip.placeKey] : undefined;
    if (kmh != null && kmh < 4) { if (!stopAt) stopAt = tNow; } else stopAt = 0;
    // 到着地点を登録してあるときは、駅のまわり 350 m ではなく「登録した場所から 150 m 以内で 5 秒止まった」だけにする (手前の信号待ちで早く出ないように)
    const nearStop = !!stnC && (ap ? toArr < 150 : dist(ll, stnC) < 350);
    if (!arrived && (toArr < (ap ? 80 : 200) || (nearStop && stopAt && tNow - stopAt > 5000))) arrive();
  }
  function cap(k: PoiKey) {
    const [i, t, s] = T.poi[k]; setText("capI", i); setText("capT", t); setText("capS", s);
    $("cap").classList.add("show"); setTimeout(() => $("cap").classList.remove("show"), 7000);
  }

  /* ---------- 到着 ---------- */
  type OutScene = "t1" | "t2" | "r1" | "r2" | "hin";
  const outScene = (): OutScene | undefined => trip?.dir === "out" ? ({ kix: "t1", kix2: "t2", rinku: "r1", r833: "r2", hineno: "hin" } as Record<string, OutScene>)[trip.placeKey] : undefined;
  let airEarly = false, arrivalPending: { id: string; at: number } | null = null;
  // 到着のホログラム (約 80 秒) が着くまでに間に合わないとき (遅れて始まった・着いてから始まった) は短い版 (約 20 秒・道順と QR のボタンを先に出す)
  const airGo = (s: OutScene) => air.arrMode() === "unit01" ? air.arrive2({ s, flight: gInfo?.flight ?? null, hum: aiHumor }) : air.arrive({ s, name: gInfo?.name, flight: gInfo?.flight, pax: gInfo?.pax, room: room ? `${room.kanji} ${room.en}`.trim() : null, quick: arrLeftS() < AIR_LEAD_S * 0.6 });
  /** 止める場所 (到着) までのおよその秒数。着いていれば 0 */
  function arrLeftS(): number {
    if (!trip || arrived) return 0;
    const ap = PP[trip.placeKey], left = ap && carLL ? Math.max(0, dist(carLL, ap) * 1.3 - 80) : Math.max(0, remNow - 200);
    return holoRemainS(left, vAvg);
  }
  const arrLead = () => (air.arrMode() === "unit01" ? 34 : AIR_LEAD_S);
  /** お見送りで到着の演出を走りながら始める少し前: ASTRAEA の雑談・観光案内を止めて、演出が遅れないようにする */
  function nearArr(): boolean {
    if (!trip || !carLL || trip.dir !== "out" || arrived || airEarly || trip.id.startsWith("demo") || !outScene() || !arriveNew()) return false;
    return arrLeftS() < arrLead() + 30;
  }
  /** スマホでは直前の 3D が解放されてから次の到着演出を始める。送迎が変わったら待機を破棄する。 */
  function queueArrivalScene(s: OutScene) {
    if (!trip || airEarly) return;
    const id = trip.id;
    const pending = { id, at: Date.now() }; arrivalPending = pending; airEarly = true;
    const start = () => {
      if (arrivalPending !== pending) return;
      if (disposed || !trip || trip.id !== id) { arrivalPending = null; return; }
      if (phoneTransitOn() || voiceN > 0 || ai.busy()) { pending.at = Date.now(); T_(500, start); return; }
      if (Date.now() - pending.at > 70000) { arrivalPending = null; return; }
      const w = window as any;
      if (w.__CAB_LITE && (holo.on() || air.on() || w.__CAB_RFX || Date.now() - holoEndAt < 12000 || air.since() < 12000 || Date.now() - (Number(w.__CAB_RFXEND) || 0) < 10000)) {
        T_(500, start); return;
      }
      arrivalPending = null;
      if (!w.__CAB_LITE) holo.stop();
      byeS(); airGo(s); markDone({ air: true });
    };
    start();
  }
  /** お見送り: 到着のホログラムは走りながら始めて、着いたときにちょうど終わるように (残りの時間から逆算) */
  function airEarlyTick(rem: number) {
    if (!trip || airEarly || arrived || offroute || trip.dir !== "out" || trip.id.startsWith("demo") || !arriveNew() || air.on()) return;
    if (bs.phase === "on" || warpOn || prepSt > 0 || voiceN > 0 || ai.busy()) return; // BOOST・ほかの声の途中は待つ (重ねない。間に合わなければ着いたときに出す)
    const s = outScene(); if (!s) return;
    // 残りの道のり: 到着地点を登録していれば、そこまで (直線 × 1.3 ≒ 道なり) ─ そこから 80 m で到着。無ければ道の終わりから 200 m で到着
    const ap = PP[trip.placeKey], left = ap && carLL ? Math.max(0, dist(carLL, ap) * 1.3 - 80) : Math.max(0, rem - 200);
    if (holoRemainS(left, vAvg) > (air.arrMode() === "unit01" ? 34 : AIR_LEAD_S)) return; // 1 号車の到着は約 30 秒 (着いたときにちょうど終わるように)
    queueArrivalScene(s);
  }
  function arrive(force = false) {
    if (!trip || arrived) return;
    // 部屋紹介ホログラム・Starlink の途中なら、最後まで見せてから到着の画面にする (演出は途中で切らない。最大 70 秒)
    if (!force && (holo.on() || (air.on() && (slNext || wcOn)))) {
      if (!arrWait) {
        arrWait = true;
        const t0 = Date.now(), id = trip.id;
        const iv = setInterval(() => {
          if (disposed || !trip || trip.id !== id || !arrWait) { clearInterval(iv); return; }
          const timedOut = Date.now() - t0 > 70000;
          if ((!holo.on() && !(air.on() && (slNext || wcOn))) || timedOut) {
            clearInterval(iv); arrWait = false;
            if (timedOut && air.on() && (slNext || wcOn)) { slNext = null; wcOn = false; air.close(); }
            holo.stop(); arrive(timedOut);
          }
        }, 500);
      }
      return;
    }
    arrWait = false; arrived = true; const id = trip.id; cqOff(); holo.stop(); // 着いたら QR は到着画面のボタンへ
    ($("etaM").firstChild as Text).textContent = "0"; setText("km", T.arrived);
    // お見送りで りんくう / 関空 に着いたら: 到着のホログラム演出 (お別れの言葉・最後のひとこと・詳しいナビと QR はその中で)
    const scene = outScene();
    if (trip.dir === "in") { $("ltI").className = ""; setText("ltE", T.ltOn); $("room").classList.add("lit"); roomTexts(); arriveS(); if (!sp?.arrive()) void say("en-arrive");
      // 📶 着いたら Wi-Fi の QR をもう一度 (家の前なら電波が届くので、その場でつながる)。✿ スペシャルの記念カードや案内を見ている間は出さない
      T_(7000, () => { if (bq) { bqArrive(id); return; } if (!trip || trip.id !== id || !arrived || sp?.on() || guide.on() || toilet.on() || lock.on() || $("ckp").classList.contains("on")) return; showWifi(); if (ckT) clearTimeout(ckT); ckT = setTimeout(hideCheckin, 90000); }); } // ✿ スペシャル: 家紋と記念カード (声はその中で)
    else if (scene && !trip.id.startsWith("demo") && arriveNew()) { if (!airEarly) queueArrivalScene(scene); } // 走りながら先に始めていれば、そのまま続ける
    else { byeS(); void say(byeKey); }
    $("sweep").classList.remove("on");
    T_(600, () => { $("arrive").classList.add("on"); startPtc(); });
    ai.event("arrive");
    // 2 分たったら送迎を終わりにして、待機画面へ (ガイドを見ている間は待つ)
    const arrivedAt = Date.now();
    let trainHiddenSince: number | null = null;
    const endIfIdle = () => {
      if (disposed || !trip || trip.id !== id) return;
      const background = document.hidden || !!Reflect.get(window, "__CAB_BGP");
      if (background) trainHiddenSince ??= Date.now(); else trainHiddenSince = null;
      if (phoneTransitOn() && ((trainHiddenSince !== null && Date.now() - Math.max(trainHiddenSince, transit.lastActivity()) >= 180000) || Date.now() - arrivedAt >= 1800000)) {
        if (background) arrivalPending = null;
        transit.hide();
      }
      if (Date.now() - arrivedAt >= 1800000 && (arrivalPending || ai.arrivalPending())) {
        arrivalPending = null; cancelCurrentVoice?.(); ai.reset(); air.close(); hooks.onEnd(id); return;
      }
      if (guide.on() || toilet.on() || lock.on() || air.on() || arrivalPending || ai.arrivalPending() || phoneTransitOn()) T_(30000, endIfIdle); else hooks.onEnd(id);
    };
    T_(trip.dir === "out" ? 45000 : 120000, endIfIdle); // お見送りは早めに「帰り道 (回送)」へ
  }
  $("arrive").onclick = () => { $("arrive").classList.remove("on"); stopPtc(); qrHide(); };

  /* ---------- 到着画面: エントランスの鍵 / お部屋 の QR (ゲストが自分のスマホで読む) ---------- */
  let qrK: "key" | "room" = "key", qrTimer: ReturnType<typeof setTimeout> | null = null;
  const qrLinks = () => qrUrls(location.origin, room, lang);
  /* 📱 スマホだけ (/cabin?phone=1): 小さい QR は読めないので、画面いっぱいの大きな QR (cabinBigQr)。走っている間は出さない */
  const PHQ = typeof location !== "undefined" && /[?&]phone=1/.test(location.search);
  const bq = PHQ ? createBigQr(() => { const q = qrLinks(), out = trip?.dir === "out";
    return { ck: out ? null : checkinUrl || null, wifi: wifiImg, con: out ? null : q.con, key: q.key, room: q.room, dep: out && gInfo?.dep ? new URL(gInfo.dep, location.origin).toString() : null }; }) : null;
  const movingNow = () => !!lastFeed && Date.now() - lastFeed.t < 6000 && (kmhNow ?? 0) > 8;
  /* 走行中に QR ボタン → 止まったら自動で出す (90 秒まで待つ) */
  let bqWaitT: ReturnType<typeof setInterval> | null = null;
  const bqKind = (): BigQrK | undefined => trip?.dir === "out" ? (gInfo?.dep ? "dep" : "wifi") : undefined;
  function bqWait() { if (!bq) return; if (bqWaitT) clearInterval(bqWaitT); let n = 0; bqWaitT = setInterval(() => { n++; if (!bq || bq.on() || n > 90) { if (bqWaitT) clearInterval(bqWaitT); bqWaitT = null; return; } if (!movingNow()) { if (bqWaitT) clearInterval(bqWaitT); bqWaitT = null; if (!bq.show(bqKind())) bq.chip("QR がまだ登録されていません"); } }, 1000); }
  function bqReq(k: BigQrK) { if (!bq) return; if (movingNow()) { bq.chip("📱 QR は止まったら大きく出せます（QR ボタン）"); return; } bq.show(k); }
  /** 着いたら: 止まったのを確かめてから、大きな QR (コンシェルジュ → チェックイン単体 → Wi-Fi)。演出・案内の間は待つ (最大 90 秒) */
  function bqArrive(id: string, n = 0) {
    if (!bq || disposed || !trip || trip.id !== id || !arrived) return;
    if ((sp?.on() || guide.on() || toilet.on() || lock.on() || movingNow()) && n < 45) { T_(2000, () => bqArrive(id, n + 1)); return; }
    if (bq.on()) return;
    bq.show(undefined, "到着しました · お客様に向けてください（コンシェルジュでチェックイン → 鍵・Wi-Fi）");
  }
  async function qrShow(k: "key" | "room") {
    if (bq) { bqReq(k); return; }
    const u = qrLinks()[k]; if (!u) return;
    qrK = k; const M = MUSIC_T[lang] ?? MUSIC_T.en;
    try { $("qrSvg").innerHTML = await QRCode.toString(u, { type: "svg", errorCorrectionLevel: "M", margin: 4, color: { dark: "#0a1426", light: "#ffffff" } }); } catch { return; }
    setText("qrU", u.replace(/^https?:\/\//, "")); setText("qrT", M.qTitle[k]);
    $("qrSteps").innerHTML = M.qSteps[k].map((x) => `<li>${x.replace(/[<&>]/g, "")}</li>`).join("");
    root.querySelectorAll<HTMLElement>("[data-qt]").forEach((b) => { const q = b.dataset.qt as "key" | "room"; b.classList.toggle("on", q === k); b.textContent = (q === "key" ? "🔑 " : "🚪 ") + (q === "key" ? M.qKey : M.qRoom); b.style.display = qrLinks()[q] ? "" : "none"; });
    setText("qrX", "✕ " + M.qClose);
    const p = $("qrp"); p.classList.remove("on"); void p.offsetWidth; p.classList.add("on");
    const t = now(); tone(1320, 1320, t, 0.07, 0.035); tone(1760, 1760, t + 0.07, 0.12, 0.035);
    if (qrTimer) clearTimeout(qrTimer); qrTimer = setTimeout(qrHide, 120000); // 2 分で自動で閉じる
  }
  function qrHide() { $("qrp").classList.remove("on"); if (qrTimer) clearTimeout(qrTimer); qrTimer = null; }
  function qrTexts() {
    const M = MUSIC_T[lang] ?? MUSIC_T.en, q = qrLinks();
    // 到着画面のガイド (押したときだけ流れる): エントランスの開け方 / お部屋の開け方 / トイレの使い方
    const GL: Record<GLang, Record<string, string>> = {
      ja: { gEnt: "エントランスの開け方", gRoom: "お部屋の開け方", gToilet: "トイレの使い方", ck: "チェックイン・パスポート登録", wifi: "Wi-Fi につなぐ" },
      zh: { gEnt: "入口怎么开", gRoom: "房间怎么开", gToilet: "卫生间怎么用", ck: "办理入住·登记护照", wifi: "连接 Wi-Fi" },
      en: { gEnt: "Open the entrance", gRoom: "Open your room", gToilet: "Using the restroom", ck: "Check-in · passport", wifi: "Connect to Wi-Fi" },
      ko: { gEnt: "입구 여는 법", gRoom: "객실 여는 법", gToilet: "화장실 사용법", ck: "체크인·여권 등록", wifi: "Wi-Fi 연결" },
    };
    root.querySelectorAll<HTMLElement>("#aq [data-q]").forEach((b) => {
      const k = b.dataset.q as string;
      // 春・秋・冬のお部屋は「お部屋の鍵の使い方」(内側のつまみ)
      const lk = k === "gRoom" && !guide.hasRoom() && hasRoomLock(room?.slug);
      (b.querySelector("b") as HTMLElement).textContent = k === "con" ? (CON_T[lang] ?? CON_T.en).btn : k === "key" ? M.qKey : k === "room" ? M.qRoom : lk ? (LOCK_T[lang] ?? LOCK_T.en).btn : (GL[lang] ?? GL.en)[k];
      b.style.display = k === "key" || k === "room" ? (q[k as "key" | "room"] ? "" : "none") : k === "gRoom" ? (guide.hasRoom() || lk ? "" : "none") : k === "ck" ? (checkinUrl ? "" : "none") : "";
    });
    setText("aqTip", (CON_T[lang] ?? CON_T.en).tip);
    $("aq").style.display = trip?.dir === "out" ? "none" : ""; // お見送りのときは出さない
    if ($("qrp").classList.contains("on")) void qrShow(qrK);
  }
  root.querySelectorAll<HTMLElement>("#aq [data-q]").forEach((b) => (b.onclick = (e) => {
    e.stopPropagation(); const k = b.dataset.q!;
    if (k === "con") { qrHide(); guide.stop(); toilet.stop(); lock.stop(); return void showKeyQr("con"); }
    if (k === "key" || k === "room") return void qrShow(k);
    if (k === "ck") { qrHide(); guide.stop(); toilet.stop(); lock.stop(); return void showCheckin(); }
    if (k === "wifi") { qrHide(); guide.stop(); toilet.stop(); lock.stop(); return void showWifi(); }
    qrHide(); guide.stop(); toilet.stop(); lock.stop();
    if (k === "gEnt") guide.start("ent"); else if (k === "gRoom") { if (guide.hasRoom()) guide.start("room"); else lock.start(); } else if (k === "gToilet") toilet.start();
  }));
  root.querySelectorAll<HTMLElement>("[data-qt]").forEach((b) => (b.onclick = (e) => { e.stopPropagation(); void qrShow(b.dataset.qt as "key" | "room"); }));
  $("qrX").onclick = (e) => { e.stopPropagation(); qrHide(); };
  $("qrp").onclick = (e) => { e.stopPropagation(); if ((e.target as HTMLElement).id === "qrp") qrHide(); };

  /* ---------- 季節の舞うもの ---------- */
  const pc = $("ptc") as HTMLCanvasElement, px = pc.getContext("2d")!; let ptOn = false, ptGeneration = 0;
  function startPtc() {
    const generation = ++ptGeneration;
    ptOn = true; const fx = trip?.dir === "out" ? "none" : room?.fx ?? "petal"; if (fx === "none") return;
    const w = (pc.width = pc.clientWidth), h = (pc.height = pc.clientHeight);
    const LT = !!(window as any).__CAB_LITE; let lastF = 0; // スマホ: 粒は半分・1 秒 30 コマ・演出の間は描かない
    const pts = Array.from({ length: (fx === "firefly" ? 45 : 70) / (LT ? 2 : 1) }, () => ({ x: Math.random() * w, y: Math.random() * h - (fx === "firefly" ? 0 : h), s: 0.6 + Math.random() * 0.9, r: Math.random() * 6.28, vr: (Math.random() - 0.5) * 0.06, ph: Math.random() * 6.28 }));
    const loop = () => {
      if (generation !== ptGeneration) return;
      if (!ptOn) { px.clearRect(0, 0, w, h); return; }
      if (LT) { const nw = performance.now(); if ((window as any).__CAB_BG || nw - lastF < 32) { requestAnimationFrame(loop); return; } lastF = nw; }
      px.clearRect(0, 0, w, h); const t = performance.now() / 1000;
      for (const p of pts) {
        if (fx === "firefly") {
          p.x += Math.sin(t * 0.7 + p.ph) * 0.6; p.y += Math.cos(t * 0.5 + p.ph) * 0.4 - 0.15; const a = 0.35 + 0.65 * Math.max(0, Math.sin(t * 1.6 + p.ph));
          const g = px.createRadialGradient(p.x, p.y, 0, p.x, p.y, 10 * p.s); g.addColorStop(0, `rgba(230,255,150,${a})`); g.addColorStop(1, "rgba(180,255,120,0)");
          px.fillStyle = g; px.beginPath(); px.arc(p.x, p.y, 10 * p.s, 0, 6.28); px.fill(); if (p.y < -20) p.y = h + 10; continue;
        }
        p.y += (fx === "snow" ? 0.7 : 1.1) * p.s; p.x += Math.sin(t + p.ph) * (fx === "snow" ? 0.4 : 0.9) + (fx === "snow" ? 0 : 0.35); p.r += p.vr;
        if (p.y > h + 20) { p.y = -20; p.x = Math.random() * w; }
        px.save(); px.translate(p.x, p.y); px.rotate(p.r); px.globalAlpha = 0.85;
        if (fx === "petal") { px.fillStyle = "#ffc3d9"; px.beginPath(); px.ellipse(0, 0, 7 * p.s, 4 * p.s, 0, 0, 6.28); px.fill(); px.fillStyle = "#ff9ec4"; px.beginPath(); px.ellipse(2 * p.s, 0, 3 * p.s, 2 * p.s, 0, 0, 6.28); px.fill(); }
        else if (fx === "leaf") { px.fillStyle = ["#ff7a2e", "#e8452c", "#ffb13c"][Math.floor(p.ph) % 3]; px.beginPath(); for (let k = 0; k < 5; k++) { const a = k * 1.2566 - 1.57; px.lineTo(Math.cos(a) * 9 * p.s, Math.sin(a) * 9 * p.s); px.lineTo(Math.cos(a + 0.63) * 3.5 * p.s, Math.sin(a + 0.63) * 3.5 * p.s); } px.closePath(); px.fill(); }
        else { px.fillStyle = "#fff"; px.shadowColor = "#cfe6ff"; px.shadowBlur = LT ? 0 : 6; px.beginPath(); px.arc(0, 0, 2.6 * p.s, 0, 6.28); px.fill(); }
        px.restore();
      }
      requestAnimationFrame(loop);
    };
    loop();
  }
  const stopPtc = () => { ptOn = false; ptGeneration++; px.clearRect(0, 0, pc.width, pc.height); };

  /* ---------- 高速モード SKY GATE BOOST ---------- */
  const cv = $("warp") as HTMLCanvasElement, cx2 = cv.getContext("2d")!;
  let stars: { a: number; r: number; v: number; c: string }[] = [], warpOn = false, warpK = 1;
  const boostFrames = createBoostFrames(() => !!(window as any).__CAB_BG, () => {
    if (chg && !chg.stop) chargeLoop(); else if (warpOn) warpLoop();
  });
  function warpLoop() {
    if (!warpOn) { cx2.clearRect(0, 0, cv.width, cv.height); return; }
    const w = (cv.width = cv.clientWidth), h = (cv.height = cv.clientHeight), ox = w / 2, oy = h * 0.5;
    while (stars.length < 140) stars.push({ a: Math.random() * Math.PI * 2, r: Math.random() * 40, v: 2 + Math.random() * 5, c: Math.random() < 0.5 ? "95,227,255" : "190,120,255" });
    cx2.clearRect(0, 0, w, h); cx2.lineCap = "round";
    for (const s of stars) {
      const r0 = s.r, r1 = s.r + (s.v * 6 + s.r * 0.12) * warpK; s.r += s.v * (1 + s.r / 140) * (0.08 + 0.92 * warpK);
      cx2.strokeStyle = `rgba(${s.c},${Math.min(0.55, s.r / 500) * warpK})`; cx2.lineWidth = 1 + s.r / 260;
      cx2.beginPath(); cx2.moveTo(ox + Math.cos(s.a) * r0, oy + Math.sin(s.a) * r0); cx2.lineTo(ox + Math.cos(s.a) * r1, oy + Math.sin(s.a) * r1); cx2.stroke();
      if (s.r > Math.hypot(w, h)) { s.r = Math.random() * 30; s.a = Math.random() * Math.PI * 2; }
    }
  }
  let chg: any = null;
  function chargeLoop() {
    if (!chg || chg.stop) return;
    const t = performance.now(), u = Math.min(1, (t - chg.t0) / chg.dur), dt = Math.min(0.05, (t - chg.last) / 1000); chg.last = t;
    const w = (cv.width = cv.clientWidth), h = (cv.height = cv.clientHeight), ox = w / 2, oy = h / 2, RM = Math.hypot(w, h) / 2;
    while (chg.p.length < 40 + 160 * u) chg.p.push({ a: Math.random() * 6.283, r: RM * (0.55 + Math.random() * 0.5), c: Math.random() < 0.5 ? "95,227,255" : "192,139,255" });
    cx2.clearRect(0, 0, w, h); cx2.lineCap = "round";
    const g = cx2.createRadialGradient(ox, oy, 0, ox, oy, 150); g.addColorStop(0, `rgba(160,220,255,${0.15 + 0.35 * u})`); g.addColorStop(1, "rgba(120,80,255,0)"); cx2.fillStyle = g; cx2.fillRect(0, 0, w, h);
    for (const q of chg.p) {
      const v = (120 + 900 * u * u) * dt, r0 = q.r, a0 = q.a; q.r -= v * (0.6 + 400 / (q.r + 60)); q.a += (0.4 + 2.5 * u) * dt;
      if (q.r < 40) { q.r = RM * (0.6 + Math.random() * 0.45); q.a = Math.random() * 6.283; continue; }
      cx2.strokeStyle = `rgba(${q.c},${Math.min(0.9, 0.25 + 0.6 * (1 - q.r / RM))})`; cx2.lineWidth = 1.2 + 1.5 * (1 - q.r / RM);
      cx2.beginPath(); cx2.moveTo(ox + Math.cos(a0) * r0, oy + Math.sin(a0) * r0); cx2.lineTo(ox + Math.cos(q.a) * q.r, oy + Math.sin(q.a) * q.r); cx2.stroke();
    }
    [0, 1, 2].forEach((i) => { if (chg.lk[i]) return; chg.ang[i] += [1, -1.4, 2.1][i] * (40 + 520 * u * u) * dt; $("rg" + i).setAttribute("transform", `rotate(${chg.ang[i]})`); });
    const n = Math.round(u * 24); root.querySelectorAll("#segs .sg").forEach((e, i) => { e.classList.toggle("on", i < n); e.classList.toggle("hot", i < n && u > 0.8); });
    setText("bpct", Math.round(u * 100) + "%");
  }
  function flipMode(txt: string) { const m = $("bmode"); setText("bmodeV", txt); m.classList.remove("flip"); void m.offsetWidth; m.classList.add("flip"); }
  function lockRing(i: number, txt: string) {
    if (chg) chg.lk[i] = true; const a = Math.round((chg?.ang[i] ?? 0) / 120) * 120, e = $("rg" + i);
    e.setAttribute("transform", `rotate(${a})`); e.classList.add("lk"); setTimeout(() => e.classList.remove("lk"), 260); flipMode(txt);
  }
  function bLog(lines: [number, string, string?][]) {
    const el = $("blog"); el.innerHTML = "";
    lines.forEach(([ms, txt, ok]) => T_(ms, () => { const x = document.createElement("div"); x.innerHTML = txt + (ok ? ` <b>${ok}</b>` : ""); el.appendChild(x); }));
  }
  const kmhStr = () => (kmhNow != null ? `${Math.round(kmhNow)} km/h` : "OK");
  /* 準備: スマホの曲をゆっくり止める (boost-prep は無音の合図) → 準備のセリフ → 続けて起動 (効果音)。
     起動の場所にまだ来ていなければ 20 秒だけ待つ (遅くなって起動しなかったら、スマホが自分で元の曲に戻す) */
  /* 1 号車の BOOST (boost.html) に、本物の速さ・橋の進み具合・始まり/終わりを渡す */
  const BRIDGE_LIM = 80; // スカイゲートブリッジの制限速度 (km/h)。標識を確認したら直す
  let bxOpen = false, bxEnded = false, bxTest: { t0: number } | null = null;
  const bxT = () => (bxTest ? (Date.now() - bxTest.t0) / 1000 : -1); // 試しに流すとき: 12 秒で橋に入り、40 秒で渡る
  (window as any).__cabBoost = {
    on: () => (bxTest ? bxT() > 12 : bs.phase === "on") || bxEnded, ended: () => bxEnded,
    prog: () => { if (bxTest) return Math.max(0, Math.min(1, (bxT() - 12) / 40)); if (!carLL) return 0; const { t } = bridgePos(carLL); return Math.max(0, Math.min(1, bs.dir === -1 ? 1 - t : t)); },
    kmh: () => (bxTest ? 76 + 6 * Math.sin(bxT() / 2) : kmhNow ?? 0),
    fire: () => sfx("boost-sfx"), end: () => sfx("boost-end"),
  };
  let boostAt = 0, boostEndAt = 0, prepSt: 0 | 1 | 2 = 0, prepTok = 0, prepT: ReturnType<typeof setTimeout> | undefined, boostLive = false;
  const deferredBoost = createDeferredBoost(() => boostOn());
  async function boostPrep() {
    const my = ++prepTok, prepTrip = trip; prepSt = 1;
    const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
    yieldToBoost(); // BOOST が優先: 部屋紹介・Starlink の途中なら、いったん閉じて BOOST のあとで最初からもう一度
    sfx("boost-prep");
    if (air.boostMode() === "unit01") { // 1 号車の BOOST: 準備のセリフ・点検は演出の中で。橋に入るまで待って点火
      bxEnded = false; bxOpen = false; await wait(1200); if (my !== prepTok) return;
      while ((voiceN > 0 || ai.busy()) && my === prepTok && trip === prepTrip && !disposed) await wait(250);
      if (my !== prepTok || !trip || trip !== prepTrip || disposed) return;
      if (air.on()) air.close();
      bxOpen = air.boost({ dir: bs.dir === -1 ? "in" : trip?.dir === "in" ? "in" : "out", lim: BRIDGE_LIM, hum: aiHumor });
      if (bs.phase === "on") { prepSt = 0; boostOn(); return; }
      prepSt = 2; prepT = setTimeout(() => { if (my === prepTok && prepSt === 2) { prepSt = 0; if (bxOpen && !boostLive) { bxOpen = false; air.close(); } } }, 90000); // 1 分半たっても橋に入らない → やめる
      return;
    }
    await wait(2500); if (my !== prepTok) return;
    while (voiceN > 0 && my === prepTok && trip === prepTrip && !disposed) await wait(250);
    if (my !== prepTok || !trip || trip !== prepTrip || disposed) return;
    await ai.prep().catch(() => false); if (my !== prepTok) return;
    await wait(500); if (my !== prepTok) return;
    if (bs.phase === "on") { prepSt = 0; boostOn(); }
    else { prepSt = 2; prepT = setTimeout(() => { if (my === prepTok && prepSt === 2) prepSt = 0; }, 20000); }
  }
  function boostOn() {
    if (done0.boost) return; // 前の担当がもう BOOST を出した (引き継ぎ)
    yieldToBoost();
    markDone({ boost: true });
    if (air.boostMode() === "unit01") { // 1 号車の BOOST: 演出 (boost.html) が点火する。地図の上の BOOST は出さない
      holo.stop(); bMax = 0; boostLive = true; boostAt = Date.now(); hit.add("bridge"); bxEnded = false;
      if (!bxOpen || air.cur() !== "boost") { if (air.on()) air.close(); bxOpen = air.boost({ dir: bs.dir === -1 ? "in" : trip?.dir === "in" ? "in" : "out", lim: BRIDGE_LIM, hum: aiHumor }); }
      if (!bxOpen) { sfx("boost-sfx"); T_(5750, () => void say("en-boost-on")); }
      return;
    }
    holo.stop(); const m = $("map"), h = $("bhud"); bMax = 0; boostLive = true; boostAt = Date.now();
    hit.add("bridge");
    sfx("boost-sfx");
    setText("bmodeV", "NORMAL"); $("bmode").className = "bmode"; setText("bLbl", "CHARGE"); [0, 1, 2].forEach((i) => $("rg" + i).setAttribute("transform", "rotate(0)"));
    m.classList.add("boost-charge"); h.className = "bhud boot";
    bLog([[60, "SGB-OS v3.0 ▸ BOOST SEQUENCE"], [260, "GPS LOCK ·········", "OK"], [460, "VELOCITY ·········", kmhStr()], [660, "BRIDGE LINK ······", "3,750 m"], [900, "REACTOR ··········", "CHARGING"]]);
    T_(350, () => { h.className = "bhud charge"; chg = { t0: performance.now(), last: performance.now(), dur: 4050, p: [], ang: [0, 0, 0], lk: [false, false, false], stop: false }; boostFrames.start(); });
    T_(4450, () => { h.className = "bhud lock"; lockRing(0, "▓▓▓▓▓"); });
    T_(4700, () => lockRing(1, "B▓▓S▓"));
    T_(4950, () => { lockRing(2, "BOOST"); $("bmode").classList.add("boost"); h.classList.add("wiping"); });
    T_(5200, () => {
      if (chg) chg.stop = true; h.className = "bhud fire"; m.classList.add("boost", "punch"); m.classList.remove("boost-charge"); setTimeout(() => m.classList.remove("punch"), 600);
      ["shock", "shock2"].forEach((id) => { const e = $(id); e.classList.remove("go"); void e.offsetWidth; e.classList.add("go"); });
      $("boostT").className = "boostT on"; stars = []; warpK = 1; warpOn = true; boostFrames.start();
    });
    T_(5750, () => void say("en-boost-on"));
    T_(8000, () => { $("boostT").className = "boostT on mini"; $("boostP").classList.add("on"); h.className = "bhud cruise"; });
  }
  function boostPanel(ll: LL, kmh: number | null) {
    const v = kmh ?? 0; bMax = Math.max(bMax, v);
    setText("bSpd", String(Math.round(v))); ($("gv") as any).style.strokeDasharray = `${(Math.min(120, v) / 120) * 245} 400`;
    const { t } = bridgePos(ll); const along = bs.dir === -1 ? 1 - t : t;
    const rem = Math.max(0, Math.min(1, 1 - along)) * BRIDGE.len;
    setText("bRem", (rem / 1000).toFixed(2) + " km"); $("bBar").style.width = 100 * (1 - rem / BRIDGE.len) + "%";
    const n = performance.now(); if (n - bTrivT > 6000) { bTrivT = n; bTrivI++; const e = $("bTriv"); e.classList.remove("in"); void e.offsetWidth; e.textContent = T.bTriv[bTrivI % 3]; e.classList.add("in"); }
  }
  let coolFrame = 0;
  function boostOff() {
    cancelAnimationFrame(coolFrame); coolFrame = 0;
    if (bxOpen) { boostLive = false; boostEndAt = Date.now(); bxEnded = true; bxOpen = false; return; } // 1 号車の BOOST: クールダウンと最後のひとことは演出の中で (ほかの声は出さない)
    boostLive = false; boostEndAt = Date.now();
    timers.forEach(clearTimeout); timers = []; if (chg) chg.stop = true; if (!warpOn) boostFrames.stop();
    const m = $("map"), h = $("bhud");
    sfx("boost-end"); ai.event("boostEnd");
    $("boostT").className = "boostT"; $("boostP").classList.remove("on");
    setText("bLbl", "COOLING"); $("bmode").className = "bmode boost"; setText("bmodeV", "BOOST");
    h.className = "bhud cool";
    const c = { t0: performance.now(), last: performance.now(), dur: 2000, ang: [0, 0, 0], stop: false };
    const cool = () => {
      if (c.stop) return; const t = performance.now(), u = Math.min(1, (t - c.t0) / c.dur), dt = Math.min(0.05, (t - c.last) / 1000); c.last = t;
      [0, 1, 2].forEach((i) => { c.ang[i] += [1, -1.4, 2.1][i] * (560 * (1 - u) * (1 - u) + 15) * dt; $("rg" + i).setAttribute("transform", `rotate(${c.ang[i]})`); });
      const n = Math.round((1 - u) * 24); root.querySelectorAll("#segs .sg").forEach((e, i) => { e.classList.toggle("on", i < n); e.classList.remove("hot"); });
      setText("bpct", Math.round((1 - u) * 100) + "%"); warpK = Math.max(0, 1 - u * 1.6); if (warpK <= 0) { warpOn = false; boostFrames.stop(); }
      if (u < 1) coolFrame = requestAnimationFrame(cool); else coolFrame = 0;
    };
    cool();
    const flash = (i: number) => { const e = $("rg" + i); e.classList.add("lk"); setTimeout(() => e.classList.remove("lk"), 250); };
    T_(1600, () => { flipMode("B▓▓S▓"); flash(0); });
    T_(1850, () => { flipMode("▓▓▓▓▓"); flash(1); });
    T_(2100, () => { flipMode("NORMAL"); $("bmode").classList.remove("boost"); flash(2); h.classList.add("wiping", "rev"); m.classList.remove("boost"); warpOn = false; boostFrames.stop(); });
    T_(2350, () => {
      c.stop = true; h.className = "bhud";
      const mx = Math.round(bMax), sec = mx > 5 ? Math.round(BRIDGE.len / ((mx * 0.93) / 3.6)) : 0;
      $("bdS").innerHTML = T.bStat.replace("{km}", '<b id="dk">0</b>').replace("{max}", '<b id="dm">0</b>').replace("{t}", `<b>${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}</b>`);
      $("bdone").classList.add("on"); countUp($("dk"), BRIDGE.len / 1000, 2); countUp($("dm"), mx, 0);
    });
    T_(2750, () => void say("en-boost-off"));
    T_(7000, () => $("bdone").classList.remove("on"));
  }
  function countUp(el: HTMLElement, to: number, dec: number) { const t0 = performance.now(); const f = () => { const u = Math.min(1, (performance.now() - t0) / 900), e = 1 - Math.pow(1 - u, 3); el.textContent = (to * e).toFixed(dec); if (u < 1) requestAnimationFrame(f); }; f(); }
  function boostReset() {
    cancelAnimationFrame(coolFrame); coolFrame = 0; boostFrames.stop(); deferredBoost.clear();
    bs = { ...BOOST_INIT }; warpOn = false; warpK = 1; if (chg) chg.stop = true; prepTok++; prepSt = 0; clearTimeout(prepT); boostLive = false; bxOpen = false; bxEnded = false;
    $("map").classList.remove("boost", "boost-charge", "punch"); $("boostT").className = "boostT"; $("boostP").classList.remove("on"); $("bhud").className = "bhud"; $("bdone").classList.remove("on");
  }

  /* ---------- デモ走行 (テスト用: GPS の代わりに道の上を動かす) ---------- */
  let demoT: ReturnType<typeof setInterval> | null = null, demoD = 0;
  function demo(stop?: boolean) {
    if (demoT) { clearInterval(demoT); demoT = null; }
    if (stop || !trip) return;
    demoD = Math.max(0, d);
    demoT = setInterval(() => {
      if (!trip) { if (demoT) clearInterval(demoT); demoT = null; return; }
      const p0 = pointAt(R, demoD), onBridge = bridgePos(p0).lat < 150 && bridgePos(p0).t > -0.2 && bridgePos(p0).t < 1.2;
      const kmh = onBridge ? 82 + Math.random() * 6 : 55 + Math.random() * 10;
      const fast = bs.phase === "on" || (onBridge && bs.phase === "off") ? 1.2 : 6; // 橋の上は演出が見えるようにゆっくり
      demoD = Math.min(R.total, demoD + (kmh / 3.6) * fast);
      feed(pointAt(R, demoD), kmh, "demo");
      if (demoD >= R.total && demoT) { clearInterval(demoT); demoT = null; }
    }, 1000);
  }

  /* ---------- 天気 ---------- */
  let lastWx: any = null;
  function weather(w: any) {
    if (!w) return; lastWx = w;
    const em = (c: number) => (c <= 1 ? "☀" : c <= 3 ? "🌤" : c <= 48 ? "☁" : c <= 67 || (c >= 80 && c <= 82) ? "🌧" : c <= 86 ? "❄" : "⛈");
    setText("wxI", em(w.code)); setText("wxT", `${Math.round(w.temp)}°`);
    $("wxD").innerHTML = `${T.wxName(w.code)}${w.max != null ? `<br>${Math.round(w.max)}° / ${Math.round(w.min)}°` : ""}`;
    $("wx2").innerHTML = (w.days ?? []).slice(1, 3).map((x: any, i: number) => `<div>${["+1", "+2"][i]} ${em(x.code)} ${Math.round(x.max)}°</div>`).join("") + (w.rain != null ? `<div>☂ ${w.rain}%</div>` : "");
  }

  /* ---------- 再生中の曲 (カバーと歌詞) ---------- */
  /** 言語の切り替え (🌐・全画面の言語ボタン・ほかの画面で選び直したとき) */
  function applyLang(l: GLang): boolean {
    if (!trip || !CABIN_T[l] || l === lang) return false;
    lang = l; T = CABIN_T[l]; texts(); weather(lastWx); langMenu(false); return true;
  }
  /* 🌐 地図の右のボタン: いつでも言語を選べる (選んだら予約にも保存 → 部屋の画面・旅立ちモードも同じ言語に) */
  const LANG_N: [GLang, string][] = [["ja", "日本語"], ["en", "English"], ["zh", "中文"], ["ko", "한국어"]];
  function langMenu(on: boolean) {
    let m = root.querySelector<HTMLElement>("#mLangP");
    if (!on) { m?.classList.remove("on"); return; }
    if (!m) {
      m = document.createElement("div"); m.id = "mLangP"; m.className = "mlangp";
      m.innerHTML = LANG_N.map(([k, n]) => `<button data-ml="${k}">${n}</button>`).join("");
      m.onclick = (e) => { e.stopPropagation(); const b = (e.target as HTMLElement).closest<HTMLElement>("[data-ml]"); if (!b) return; const l = b.dataset.ml as GLang; const t0 = now(); tone(1500, 1500, t0, 0.04, 0.03); if (applyLang(l) && trip && !trip.id.startsWith("demo")) hooks.onLang?.(trip.id, l); langMenu(false); };
      ($("mLang").parentElement ?? root).appendChild(m);
    }
    m.querySelectorAll<HTMLElement>("[data-ml]").forEach((b) => b.classList.toggle("on", b.dataset.ml === lang));
    m.classList.add("on");
  }
  { const b = $("mLang"); if (b) b.onclick = (e) => { e.stopPropagation(); const m = root.querySelector("#mLangP"); langMenu(!m?.classList.contains("on")); }; }
  root.addEventListener("click", () => langMenu(false));
  // 画面のどこかに触れたら、止まっていた音 (AudioContext) を戻す (iPad は指で触れたときしか音を再開できないことがある)
  root.addEventListener("pointerdown", () => { try { if (ctx && ctx.state !== "running") void ctx.resume(); } catch { /* */ } }, true);
  const SEASONS = ["haru", "natsu", "aki", "fuyu"];
  const npv = createNowPlaying({
    root, stage, map: MAP,
    refit: () => MAP.fitBounds(L.latLngBounds(R.pts.concat([room?.home ?? CRANE_NEST])).pad(0.12), { animate: false }),
    car: () => carLL, started: () => !!carLL, lang: () => lang,
    setLang: (l) => { if (applyLang(l) && trip && !trip.id.startsWith("demo")) hooks.onLang?.(trip.id, l); },
    tripInfo: () => trip ? { dir: trip.dir, route: trip.dir === "out" ? `CRANE NEST → ${placeName()}` : `${placeName()} → CRANE NEST`, season: room && SEASONS.includes(room.en.toLowerCase()) ? room.en.toLowerCase() : null } : null,
    cmd: (c, v) => { if (trip && !trip.id.startsWith("demo")) hooks.onCmd?.(trip.id, c, v); },
    tick: () => { const t = now(); tone(1500, 1500, t, 0.04, 0.03); },
  });

  /* ---------- AI「ASTRAEA」: 状況に合わせて自分から話す ---------- */
  let aiQuiet = false, aiHumor = false, startedAt = 0, npId: string | null = null;
  const arriveNew = () => { if ((window as any).__CAB_LITE) return true; try { return localStorage.getItem("cabArrive") !== "old"; } catch { return true; } }; // スマホだけのときは、いつも演出あり
  let gInfo: { name: string | null; flight: string | null; pax: number | null; dep?: string | null; from?: string | null; landed?: string | null; sp?: string | null } | null = null;
  let sp: Special | null = null; // ✿ スペシャルゲスト「夜桜」の名前入りの演出 (cabinSpecial)。下で作る
  const air = createAirport({ hush: () => hush(), host: () => stage, lang: () => lang, ac: () => ac(), sfx: (k) => sfx(k), onClose: () => airClosed(), duck: (sec) => { if (disposed) return; const id = trip?.id ?? airTrip; if (id && !id.startsWith("demo")) hooks.onCmd?.(id, "duck", sec); } });
  let dhCmdN: number | null = null; // 回送中に受け取った ✈ 空港の案内の指示 (同じものは 1 回だけ)
  let airTrip: string | null = null; // 回送中 (お迎え) の到着ホログラムは、エンジンの送迎の外で出すので、音楽を小さくする送迎 ID をここに
  const ai = createAi({
    root, stage, ac, quiet: () => aiQuiet, humor: () => aiHumor, voiceBusy: () => voiceN > 0 || Date.now() < ((window as any).__CAB_EXTV || 0) || !!arrivalPending || holo.on() || air.on() || !!sp?.on() || phoneTransitOn() || nearArr(),
    duck: (sec) => { if (trip && !trip.id.startsWith("demo") && !remote()) hooks.onCmd?.(trip.id, "duck", sec); },
    remote, send: (url, text, signal) => viaPhone(url, text, signal),
    hasCheckin: () => !!checkinUrl, checkin: () => showCheckin(), guide: () => guide.start(),
    roomLights: () => { if (trip && !trip.id.startsWith("demo")) hooks.onLights?.(trip.id); setTimeout(roomLit, 2500); },
    roomLit: () => roomLit(),
    // お部屋の準備の演出 (映像だけ。声は ASTRAEA のひと言)。季節の部屋はその部屋の 3D ホログラム
    roomFx: () => { if (!room) return; const L = (["ja", "en", "zh", "ko"].includes(lang) ? lang : "en") as FxLang, hk = holoRoomOf(room);
      // お父さんのスマホで車内画面を動かしているとき (/cabin?phone=1) は軽量版 (動く線のホログラム)。iPad は 3D
      const lite = typeof location !== "undefined" && /[?&]phone=1/.test(location.search);
      if (hk) void roomHudFx2({ kind: "on", holo: hk, room: room.kanji || room.en, lang: L, parts: ["ac"], sound: false, lite });
      else void roomPowerFx({ kind: "on", room: room.kanji || room.en, lang: L, parts: ["ac"], sound: false }); },
    conQr: () => cqShow(),
    holo: () => { holoStart(true); },
    airport: (c) => { const id = trip?.id; const open = () => { if (disposed || trip?.id !== id) return; if (phoneTransitOn()) { T_(500, open); return; } holo.stop(); air.open(c); }; open(); },
    state: () => ({
      tripId: trip?.id ?? null, dir: trip?.dir ?? "in", placeKey: trip?.placeKey ?? "", lang,
      started: startedAt, paceStart: rerouteBase || startedAt, total: R.total, d, toDest: carLL ? dist(carLL, dest) : R.total, baseMin, kmh: kmhNow, ll: carLL,
      arrived, offroute, boosting: bs.phase === "on" || warpOn || prepSt > 0, prep: prepSt > 0 || (boostLive && Date.now() - boostAt < 9000), // "done" (橋を渡り終えた直後) は話してよい
      crossesBridge: pois.some((p) => p.k === "bridge"), hasIzumiPoi: pois.some((p) => p.k === "izumi"), weather: lastWx,
      wa: !!room && /[春夏秋冬]/.test(room.kanji),
    }),
  });
  const engineTick = setInterval(() => { if (disposed) return; wcTick(); slTick(); if (!guide.on() && !toilet.on() && !lock.on() && !holo.on() && !air.on() && !sp?.on() && !holoHush && air.since() > 8000) ai.tick(); holoTick(); sp?.tick(); }, 1000);

  /* ---------- ホログラム (お迎えのとき・地図の枠の上に約 46 秒)。lib/cabinHolo.ts ----------
     声・効果音はほかの声と同じ道 (iPhone。来ていなければ iPad)。右側の天気・お部屋・QR はそのまま見える */
  let holoDone = false, holoQr = false, holoCmdN = 0, holoAt = 0, holoHush = false, arrWait = false; const poiLater: PoiKey[] = [];
  let holoEndAt = 0; // 部屋紹介が終わった時刻 (スマホで次の 3D との間をあける)
  /* スマホ: 3D と 3D の間をあける。開き直した直後 (落ちて読み直された・ほかのアプリから戻った) は、画面の準備 (地図・声) と 3D が重なると
     続けて落ちた (12/7・12/10: 読み直しの 10〜90 秒後に部屋紹介でもう一度) → 開いてから 20 秒は 3D を始めない。この送迎で 1 回落ちたあとは 45 秒あける (__CAB_COOL) */
  const pageAt = Date.now();
  // スマホだけ: 3D の演出のあいだは 30 秒あける (iPhone がメモリを片づける時間)。乗車してから 45 秒は、乗車の演出のほかに 3D を出さない (乗車の直後に落ちていた)
  /* シネマ版 (地図が軽い) は演出と演出の間を 15 秒に (ほかは 30 秒) */
  const fxGap = () => ((window as any).__CAB_CINE ? 15000 : 30000);
  const gapOk = () => { const W = window as any; return !W.__CAB_LITE || (Date.now() - holoEndAt > fxGap() && air.since() > fxGap() && Date.now() - pageAt > 20000 && Date.now() - startedAt > 45000 && Date.now() > (Number(W.__CAB_COOL) || 0)); };
  const holo = createHolo({ host: () => ((window as any).__CAB_LITE ? stage : $("map")), /* スマホ: 部屋紹介は全画面 */ say: (k) => void say(k), sfx: (k) => sfx(k), beforeStart: () => { if ((window as any).__CAB_LITE) drive.suspend(); }, onEnd: () => {
    if (disposed) return;
    $("map").classList.remove("holo-on");
    holoEndAt = Date.now();
    // スマホ: 部屋紹介の 3D をメモリから片づけてから次の 3D (衛星リンク) へ。すぐ続けると iPhone 12 が落ちることがある (iPad は今まで通り 2.5 秒)
    if (trip && trip.dir === "in" && !arrived && holoQr) { holoQr = false; setTimeout(() => { if (trip && !arrived) void slThenQr(); }, (window as any).__CAB_LITE ? 30000 : 2500); } // 部屋紹介のあとに Starlink → QR
    if (arrWait) { const id = trip?.id; arrWait = false; setTimeout(() => { if (trip?.id === id) arrive(); }, 600); return; } // 着いて待っていた → 到着の画面へ
    flushPoi();
  } });
  function flushPoi() { if (!arrived) poiLater.splice(0).forEach((k, i) => setTimeout(() => { if (trip && !arrived && !holo.on() && !air.on()) { chime(); cap(k); void say(`en-${k}`); } }, 800 + i * 400)); else poiLater.length = 0; }
  /* ---------- 🛰 Starlink の衛星リンク (お迎え: 部屋紹介が終わったあと → コンシェルジュ / Wi-Fi の QR)。1 回の送迎で 1 回。
     着くまでに終わらないとき・BOOST (橋) が近いときは出さずに、すぐ QR */
  const slLen = () => ({ holo: 50, new: 34, v1: 24, old: 48 } as const)[air.satMode()]; // 演出の長さ + 読み込み (秒)
  let slDone = false, slPending = false, slNext: (() => void) | null = null;
  /* ---------- 🌏 WELCOME, ○○ FAMILY (パスポート登録が済んだら)。ほかの声・演出・BOOST が無いときに出す。1 回の送迎で 1 回 ---------- */
  let lastWc: { name: string | null; cc: string | null; pax: number } | null = null;
  let wcWant: { name: string | null; cc: string | null; pax: number } | null = null, wcDone = false, wcOn = false;
  function wcTick() {
    if (!wcWant) return;
    if (!trip || arrived || wcDone || trip.dir !== "in") { wcWant = null; return; }
    if (voiceN > 0 || ai.busy() || ai.waiting() || holo.on() || air.on() || holoOverlay() || !gapOk()) return; // スマホ: 前の 3D から 12 秒あける
    if (holoRemainS(Math.max(0, remNow - 200), vAvg) < 40) { wcWant = null; return; } // もう着く
    if (!bridgeClear(45)) return; // BOOST のあとで
    const g = wcWant; lastWc = g; wcWant = null; wcDone = true; wcOn = true; markDone({ wc: true }); air.welcome(g);
  }
  function slOk() {
    if (!trip || trip.dir !== "in" || arrived || slDone || air.on() || holo.on() || phoneTransitOn() || bs.phase === "on" || warpOn || prepSt > 0) return false;
    if (holoRemainS(Math.max(0, remNow - 200), vAvg) < slLen() * 0.6) return false; // もう着く (着いたら最後まで見せてから到着の画面)
    return bridgeClear(slLen() + 20);
  }
  /** 橋 (BOOST の準備の場所) に着くまでに、sec 秒の演出が終わるか。橋を渡り終えたあと・橋の無い道は true */
  function bridgeClear(sec: number) {
    const bp = pois.find((p) => p.k === "bridge");
    if (!bp || hit.has("bridge") || bs.phase !== "off" || d >= bp.d) return bs.phase !== "on" && !warpOn && prepSt === 0 && Date.now() - boostEndAt > 15000; // "done" = 橋を渡り終えた (終わりの声・効果音のあと 15 秒あける)
    return holoRemainS(Math.max(0, bp.d - 2500 - d), vAvg) > sec;
  }
  async function slThenQr() {
    const id = trip?.id;
    for (let i = 0; i < 80 && (voiceN > 0 || ai.busy() || ai.waiting()); i++) await new Promise((r) => setTimeout(r, 250)); // 声が終わってから (重ねない)
    if (!trip || trip.id !== id || arrived) return;
    for (let i = 0; i < 60 && !gapOk(); i++) await new Promise((r) => setTimeout(r, 250));
    if (!trip || trip.id !== id || arrived) return;
    if (slOk()) { slDone = true; markDone({ sl: true }); slNext = () => wifiAfterSat(true); air.starlink(); return; }
    cqShow(); if (trip.dir === "in" && !slDone) slPending = true; // 今は橋が近い → QR を先に。Starlink は BOOST のあとで
  }
  /** BOOST が優先。部屋紹介・Starlink の途中なら閉じて、BOOST が終わってから最初から流し直す (演出は省かない) */
  function yieldToBoost() {
    // 途中で止めたものは「まだ」に戻して記録も消す (この間にアプリが落ちて開き直しても、ちゃんと流し直す)
    if (holo.on()) { const q = holoQr; holoQr = false; holo.stop(); holoDone = false; markDone({ holo: false }); if (q) { cqShow(); if (!slDone) slPending = true; } } // holoTick が BOOST のあと (15 秒あけて) にもう一度。QR は先に出しておき、Starlink は部屋紹介のあと
    if (air.on() && slNext) { slNext = null; air.close(); slDone = false; slPending = true; markDone({ sl: false }); } // slTick が BOOST のあとに
    if (air.on() && wcOn) { const g = lastWc; air.close(); wcDone = false; wcWant = g; markDone({ wc: false }); } // WELCOME も BOOST のあとで最初から
  }
  /** 後回しにした Starlink を、声・演出・BOOST が無いときに出す (1 秒ごと) */
  function slTick() {
    if (!slPending) return;
    if (!trip || arrived || slDone) { slPending = false; return; }
    if (voiceN > 0 || ai.busy() || ai.waiting() || holo.on() || air.on() || holoOverlay() || !gapOk()) return; // スマホ: 前の 3D から 12 秒あける
    if (!holoDone && cabinHoloOf(room)) return; // 部屋紹介がまだ (BOOST のあとに流し直す) → そのあとで
    if (!slOk()) return;
    slPending = false; slDone = true; markDone({ sl: true }); slNext = () => wifiAfterSat(false); air.starlink();
  }
  /** 空港案内・出発/到着の演出・Starlink の枠を閉じたとき */
  function airClosed() {
    if (disposed) return;
    if (relayoutLater) { relayoutLater = false; setTimeout(() => { if (!disposed && !air.on()) requestAnimationFrame(relayout); else if (!disposed) relayoutLater = true; }, 1800); }
    wcOn = false;
    const f = slNext; slNext = null;
    if (f) setTimeout(f, 1500);
    if (!holo.on()) setTimeout(flushPoi, 2000);
  }
  const holoOverlay = () => !!sp?.on() || phoneTransitOn() || guide.on() || toilet.on() || lock.on() || $("ckp").classList.contains("on") || $("qrp").classList.contains("on") || $("arrive").classList.contains("on") || (stage.classList.contains("np-on") && stage.dataset.np === "C");
  /* ✿ スペシャルゲスト「夜桜」: 名前入りの演出と声 (お迎えのとき・予約の ✿ スペシャル)。ここで失敗しても送迎は続く */
  try {
    sp = createSpecial({
      stage: () => stage, say: (k) => say(k), hush: () => hush(),
      info: () => ({ name: gInfo?.name ?? null, flight: gInfo?.flight ?? null, from: gInfo?.from ?? null, landed: gInfo?.landed ?? null, set: gInfo?.sp ?? null, room }),
      state: () => {
        if (!trip) return null;
        const bp = pois.find((p) => p.k === "bridge");
        return {
          tripId: trip.id, dir: trip.dir, lang, arrived, place: trip.placeKey,
          talking: voiceN > 0 || ai.busy() || ai.waiting() || !!arrivalPending,
          busy: holo.on() || air.on() || holoOverlay() || bs.phase === "on" || warpOn || prepSt > 0 || boostLive || Date.now() - boostEndAt < 15000,
          bridgeClear: (sec: number) => bridgeClear(sec),
          bridgeIn: () => (!bp || hit.has("bridge") || bs.phase !== "off" || d >= bp.d - 2500 ? null : holoRemainS(Math.max(0, bp.d - 2500 - d), vAvg)),
          remainS: holoRemainS(Math.max(0, remNow - 200), vAvg), known: !!carLL && remNow > 0, since: Date.now() - startedAt,
          holoPending: !holoDone && !!cabinHoloOf(room), holoOn: holo.on(), holoEndAgo: holoEndAt ? Date.now() - holoEndAt : 1e9, airSince: air.since(),
        };
      },
    });
  } catch { sp = null; }
  function holoStart(_manual: boolean) {
    const rk = cabinHoloOf(room);
    if (!trip || trip.dir !== "in" || arrived || !rk || holo.on() || phoneTransitOn() || (window as any).__CAB_HQ === "off") return false;
    if (!holo.start({ room: rk, lang, ac: trip.ac === "heat" ? "heat" : trip.ac === "none" ? "none" : "cool", eta: etaNow, ...((window as any).__CAB_BLOOM ? { theme: "bloom" } : {}) })) return false;
    holoDone = true; holoAt = Date.now(); holoHush = false; $("map").classList.add("holo-on"); markDone({ holo: true });
    // 効果音が聞こえるように、その間だけ音楽を小さく
    if (!trip.id.startsWith("demo")) hooks.onCmd?.(trip.id, "duck", Math.ceil(HOLO_LEN_MS / 1000));
    return true;
  }
  /** お迎えのとき毎回 1 回: ゲストが乗ってすぐ (乗車のあいさつが終わったら) お部屋の紹介。関空で橋の入口で乗車になったときは BOOST が終わってから。着く前の到着の演出とは重ならない。
      残りが短すぎる (着くまでに終わらない) ときは出さずに、すぐ QR へ */
  function holoTick() {
    if (!trip || holoDone || holo.on() || trip.dir !== "in" || arrived || !cabinHoloOf(room)) { holoHush = false; return; }
    const since = (Date.now() - startedAt) / 1000;
    holoHush = since > HOLO_AFTER_S - 4 && since < HOLO_AFTER_S + 20;
    if (since < HOLO_AFTER_S) return;
    // 空港からのお迎え (連絡橋を渡る道): 部屋紹介は BOOST と重ねない。橋を渡り終えて、りんくうタウンに来てから (BOOST の声・効果音のあと 15 秒あける)
    if (pois.some((p) => p.k === "bridge") || hit.has("bridge")) {
      const hasRk = pois.some((p) => p.k === "rinku") || hit.has("rinku");
      const after = hasRk ? hit.has("rinku") : hit.has("bridge");
      if (!after || bs.phase !== "off" || warpOn || prepSt > 0 || boostLive || Date.now() - boostEndAt < 15000) { if (holoQr && since > HOLO_AFTER_S + 15) { holoQr = false; cqShow(); if (!slDone) slPending = true; } return; } /* 衛星リンクは部屋紹介のあとで */
    }
    const sec = holoRemainS(Math.max(0, remNow - 200), vAvg);
    if (sec < 30 || (window as any).__CAB_HQ === "off") { holoDone = true; holoHush = false; if (holoQr) { holoQr = false; cqShow(); } return; } // もう着く → 出さない (着いたあとは到着の画面)。スマホでこの送迎中に 2 回落ちた → 3D は出さずに QR へ
    if (!gapOk()) return; // スマホ: 開き直した直後・落ちた直後は待つ
    if (!bridgeClear(HOLO_LEN_MS / 1000 + 15)) { if (holoQr && since > HOLO_AFTER_S + 15) { holoQr = false; cqShow(); if (!slDone) slPending = true; } return; } /* 衛星リンクは部屋紹介のあとで */ // 橋 (BOOST) の前に終わらない → BOOST のあとで。QR は先に出しておく
    if (air.since() < 15000) return; // 前の 3D の演出を閉じてすぐは始めない (iPhone がメモリを片づける時間)
    { const W = window as any; if (W.__CAB_RFX || Date.now() - (Number(W.__CAB_RFXEND) || 0) < 10000) return; } // スマホ: お部屋の自動 ON / OFF の演出の間・直後は待つ (同時に 3D を 2 つ動かすと落ちた)
    if (bs.phase === "on" || warpOn || prepSt > 0 || voiceN > 0 || ai.busy() || ai.waiting() || air.on() || holoOverlay()) return; // 声や演出 (乗車時のお部屋の準備のひと言も) が終わるのを待つ
    holoStart(false);
  }

  /* ---------- 🛎 コンシェルジュの QR (送迎中・右下の枠。地図はふさがない) ----------
     お迎えの送迎が始まって 20 秒後 (乗車のあいさつのあと) に自動で出す。10 分か ✕ で閉じ、小さい「🛎 QR」ボタンが残る。着いたら消す */
  let cqOn = false, cqMiniOn = false, cqT: ReturnType<typeof setTimeout> | null = null, cqImg = "", cqUrl = "";
  const cqBox = () => $("recBox");
  function cqEls() {
    const box = cqBox(); let el = box.querySelector<HTMLElement>("#cq"), mini = box.querySelector<HTMLElement>("#cqMini");
    if (!el) {
      el = document.createElement("div"); el.id = "cq"; box.appendChild(el);
      el.onclick = (e) => { if ((e.target as HTMLElement).closest(".cqx")) { e.stopPropagation(); cqHide(); } };
    }
    if (!mini) { mini = document.createElement("button"); mini.id = "cqMini"; box.appendChild(mini); mini.onclick = (e) => { e.stopPropagation(); cqShow(); }; }
    return { el, mini };
  }
  async function cqImage() {
    const u = qrLinks().con; if (u === cqUrl && cqImg) return cqImg;
    try { cqImg = await QRCode.toDataURL(u, { margin: 1, width: 440, errorCorrectionLevel: "M", color: { dark: "#0a1426", light: "#ffffff" } }); cqUrl = u; } catch { /* ignore */ }
    return cqImg;
  }
  async function cqRender() {
    if (!trip) return; const { el, mini } = cqEls(); const k = CQ_T[lang] ?? CQ_T.en, img = await cqImage(), e2 = (x: string) => x.replace(/[<&>]/g, "");
    el.innerHTML = `<button class="cqx" aria-label="close">✕</button><div class="cqw"><div class="cqk"><i>🛎</i>${e2(k.k)}</div><div class="cqt">${e2(k.t)}</div><div class="cqm"><div class="cqq">${img ? `<img src="${img}" alt="QR">` : ""}</div><ol class="cqs">${k.s.map((x) => `<li>${e2(x)}</li>`).join("")}</ol></div><div class="cqa">${e2(k.a)}</div><div class="cqc">${e2(k.c)}</div></div>`;
    mini.innerHTML = `${img ? `<img src="${img}" alt="">` : ""}🛎 ${e2(k.mini)}`;
    el.classList.toggle("on", cqOn); mini.classList.toggle("on", !cqOn && cqMiniOn); cqBox().classList.toggle("cqon", cqOn);
  }
  /** 旅立ちモードの QR (お見送り・ASTRAEA のお知らせと一緒に)。
   *   大きい QR を 4 分 → そのあとは右下の小さなボタン (着くまで)。ボタンを押すとまた大きい QR を 4 分。大きい QR を押すと小さく戻す */
  let dqT: ReturnType<typeof setTimeout> | null = null;
  /** iPad だけ: ASTRAEA のお知らせが始まったら、右下に QR (この予約の旅立ちモード)。スマホだけの送迎では出さない */
  function depQrStart(id: string) {
    if (bq && trip?.id === id && !arrived && gInfo?.dep) bq.chip("📱 旅立ちモードの QR は、止まったら QR ボタンで出せます", 8000);
    if (trip?.id === id && !arrived && !(window as any).__CAB_LITE && gInfo?.dep) void depQr(new URL(gInfo.dep, location.origin).toString());
  }
  const DQ_BIG_MS = 240000;
  function dqBig(el: HTMLElement, on: boolean) {
    el.classList.add("on"); el.classList.toggle("big", on);
    if (dqT) clearTimeout(dqT); dqT = on ? setTimeout(() => dqBig(el, false), DQ_BIG_MS) : null;
  }
  async function depQr(url: string) {
    let img = ""; try { img = await QRCode.toDataURL(url, { margin: 1, width: 360, errorCorrectionLevel: "M", color: { dark: "#0a1426", light: "#ffffff" } }); } catch { return; }
    const box = cqBox(); let el = box.querySelector<HTMLElement>("#depQr");
    if (!el) { el = document.createElement("button"); el.id = "depQr"; box.appendChild(el); el.onclick = (e) => { e.stopPropagation(); dqBig(el!, !el!.classList.contains("big")); }; }
    const k = ({ ja: "旅立ちモード", en: "TRAVEL MODE", zh: "旅行模式", ko: "여행 모드" } as Record<string, string>)[lang] ?? "TRAVEL MODE";
    const h = ({ ja: "スマホのカメラで読み取ってください", en: "Scan with your phone camera", zh: "请用手机相机扫描", ko: "휴대폰 카메라로 스캔하세요" } as Record<string, string>)[lang] ?? "Scan with your phone camera";
    el.innerHTML = `<img src="${img}" alt="QR"><span class="dqk">📱 ${k}</span><small class="dqh">${h}</small>`;
    dqBig(el, true);
  }
  function cqShow() {
    if (!trip || trip.dir !== "in" || arrived) return;
    if (bq) { bq.chip("📱 QR は着いたら大きく出ます"); return; }
    wqHide();
    cqOn = true; cqMiniOn = true; void cqRender();
    if (cqT) clearTimeout(cqT); cqT = setTimeout(cqHide, 600000);
  }
  /* 📶 Wi-Fi の QR (右下のパネルの中。チェックインの QR と同じ場所)。画面いっぱいにしないので、地図・到着時間・お部屋の欄は隠れない。
     閉じたあとは左下に小さい「📶 Wi-Fi」ボタンが残る (押すとまた出る) */
  const WQ_T: Record<GLang, { t: string; s: string[]; a: string }> = {
    zh: { t: "扫码连接 Wi-Fi", s: ["用手机相机扫描", "点击「加入网络」", "到达后自动连接，无需密码"], a: "扫一次就好 · 到达 Crane Nest 时自动连上" },
    en: { t: "Scan to join our Wi-Fi", s: ["Scan with your phone camera", "Tap “Join” / “Connect”", "Connects automatically when you arrive"], a: "Scan once · your phone joins automatically at Crane Nest" },
    ko: { t: "스캔해서 Wi-Fi 연결", s: ["휴대폰 카메라로 스캔", "「연결」을 탭", "도착하면 자동으로 연결"], a: "한 번만 스캔 · Crane Nest에 도착하면 자동 연결" },
    ja: { t: "読み取って Wi-Fi に接続", s: ["スマホのカメラで読む", "「接続」をタップ", "着いたら自動でつながる"], a: "1 回読むだけ · Crane Nest に着いたら自動でつながります" },
  };
  /** 着いたとき (もう一度)。車の中で読んだときに保存されなかった人も、ここでつながる */
  const WQA_T: Record<GLang, { t: string; s: string[]; a: string }> = {
    zh: { t: "已到达 · 连接 Wi-Fi", s: ["用手机相机扫描", "点击「加入网络」", "马上就能连上，无需密码"], a: "还没连上的话，现在扫一下就好" },
    en: { t: "You're here · join our Wi-Fi", s: ["Scan with your phone camera", "Tap “Join” / “Connect”", "You're online right away — no password"], a: "Not connected yet? Scan now and you're online" },
    ko: { t: "도착했습니다 · Wi-Fi 연결", s: ["휴대폰 카메라로 스캔", "「연결」을 탭", "바로 연결됩니다 (비밀번호 불필요)"], a: "아직 연결되지 않았다면 지금 스캔하세요" },
    ja: { t: "到着しました · Wi-Fi に接続", s: ["スマホのカメラで読む", "「接続」をタップ", "すぐにつながります（パスワード不要）"], a: "まだつながっていない方は、いま読んでください" },
  };
  let wqOn = false, wqMiniOn = false, wqT: ReturnType<typeof setTimeout> | null = null;
  function wqEls() {
    if (!document.getElementById("wqCss")) {
      const st = document.createElement("style"); st.id = "wqCss";
      st.textContent = `.cab #wq{position:absolute;inset:0;z-index:6;display:none;padding:14px 16px 12px;border-radius:inherit;background:radial-gradient(120% 90% at 100% 0%,rgba(80,200,255,.18),transparent 60%),#0a1222;animation:cab-cqin .5s ease-out}
.cab #wq.on{display:block}.cab #wq .wk{font:700 11px/1 system-ui;letter-spacing:.18em;color:#5fe3ff;padding-right:34px}
.cab #wq .wt{font:800 18px/1.3 -apple-system,"Hiragino Sans","PingFang SC","Apple SD Gothic Neo",sans-serif;color:#fff;margin:9px 0 10px}
.cab #wq .wm{display:flex;gap:14px;align-items:center}
.cab #wq .wqq{flex:none;width:min(170px,40cqw);aspect-ratio:1;border-radius:14px;background:#fff;padding:7px;box-shadow:0 0 0 2px rgba(95,227,255,.6),0 0 22px rgba(95,227,255,.35)}
.cab #wq .wqq img{width:100%;height:100%;display:block}
.cab #wq ol{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:9px;counter-reset:n;font:500 14px/1.35 -apple-system,"Hiragino Sans","PingFang SC","Apple SD Gothic Neo",sans-serif;color:#dfe9f5}
.cab #wq li{display:flex;gap:9px;align-items:flex-start;counter-increment:n}.cab #wq li::before{content:counter(n);flex:none;width:22px;height:22px;border-radius:50%;display:flex;align-items:center;justify-content:center;font:800 12px system-ui;color:#04101f;background:linear-gradient(135deg,#8ff0ff,#3aa0ff)}
.cab #wq li.au{color:#c9ffe4;font-weight:700}.cab #wq li.au::before{content:"✓";background:linear-gradient(135deg,#9dffcf,#3ad08a)}
.cab #wq .wa{margin-top:11px;padding:8px 12px;border-radius:12px;background:linear-gradient(100deg,rgba(60,210,140,.2),rgba(80,200,255,.08));border:1px solid rgba(120,255,180,.35);font:700 12.5px/1.35 -apple-system,"Hiragino Sans","PingFang SC",sans-serif;color:#d9fff0}
.cab #wq .wc{margin-top:8px;font:500 11.5px/1.3 ui-monospace,Menlo,monospace;color:#8fa8c6}
.cab #wq .wqx{position:absolute;top:10px;right:10px;width:28px;height:28px;border-radius:50%;border:1px solid rgba(255,255,255,.15);background:rgba(255,255,255,.05);color:#cfe0f5;font-size:12px}
.cab #wqMini{position:absolute;left:14px;bottom:14px;z-index:4;display:none;align-items:center;gap:7px;padding:9px 14px 9px 12px;border-radius:99px;background:rgba(10,18,34,.92);border:1px solid #5fe3ff;box-shadow:0 0 16px rgba(95,227,255,.35);color:#bff4ff;font:700 13px/1 -apple-system,"Hiragino Sans",sans-serif}
.cab #wqMini.on{display:flex}
.cab .ckc.arr{border-color:rgba(120,255,180,.55);box-shadow:0 30px 80px rgba(0,0,0,.6),0 0 40px rgba(60,220,150,.25)}.cab .ckc.arr .cks small{color:#78ffb4}
.cab .ckc .ckau{margin-top:4px;padding:9px 12px;border-radius:12px;background:linear-gradient(100deg,rgba(60,210,140,.2),rgba(80,200,255,.08));border:1px solid rgba(120,255,180,.35);font:700 14px/1.4 -apple-system,"Hiragino Sans","PingFang SC",sans-serif;color:#d9fff0}`;
      document.head.appendChild(st);
    }
    const box = cqBox(); let el = box.querySelector<HTMLElement>("#wq"), mini = box.querySelector<HTMLElement>("#wqMini");
    if (!el) { el = document.createElement("div"); el.id = "wq"; box.appendChild(el); el.onclick = (e) => { if ((e.target as HTMLElement).closest(".wqx")) { e.stopPropagation(); wqHide(); } }; }
    if (!mini) { mini = document.createElement("button"); mini.id = "wqMini"; box.appendChild(mini); mini.onclick = (e) => { e.stopPropagation(); wqShow(180000); }; }
    return { el, mini };
  }
  function wqRender() {
    if (!trip) return; const { el, mini } = wqEls(); const k = WQ_T[lang] ?? WQ_T.en, e2 = (x: string) => x.replace(/[<&>]/g, "");
    el.innerHTML = `<button class="wqx" aria-label="close">✕</button><div class="wk">📶 GUEST Wi-Fi</div><div class="wt">${e2(k.t)}</div><div class="wm"><div class="wqq">${wifiImg ? `<img src="${wifiImg}" alt="QR">` : ""}</div><ol>${k.s.map((x, i) => `<li class="${i === 2 ? "au" : ""}">${e2(x)}</li>`).join("")}</ol></div><div class="wa">📱 → 🏠 ${e2(k.a)}</div><div class="wc">${e2(wifi.ssid)}</div>`;
    mini.textContent = "📶 Wi-Fi";
    el.classList.toggle("on", wqOn); mini.classList.toggle("on", !wqOn && wqMiniOn);
  }
  /** 右下のパネルに Wi-Fi の QR (ms のあいだ)。チェックインの QR が出ていれば、いったん小さいボタンに */
  function wqShow(ms: number) {
    if (!trip || arrived) return;
    if (bq) { bq.chip("📱 Wi-Fi の QR は着いたら大きく出ます"); return; }
    if (cqOn) { cqOn = false; if (cqT) { clearTimeout(cqT); cqT = null; } void cqRender(); }
    wqOn = true; wqMiniOn = true; wqRender();
    if (wqT) clearTimeout(wqT); wqT = setTimeout(wqHide, ms);
  }
  function wqHide() { if (!wqOn) return; wqOn = false; if (wqT) { clearTimeout(wqT); wqT = null; } wqRender(); }
  function wqOff() { wqOn = false; wqMiniOn = false; if (wqT) { clearTimeout(wqT); wqT = null; } const b = cqBox(); b.querySelector("#wq")?.classList.remove("on"); b.querySelector("#wqMini")?.classList.remove("on"); }
  function cqHide() { cqOn = false; if (cqT) { clearTimeout(cqT); cqT = null; } void cqRender(); }
  function cqOff() { wqOff(); cqOn = false; cqMiniOn = false; if (cqT) { clearTimeout(cqT); cqT = null; } const b = cqBox(); b.classList.remove("cqon"); b.querySelector("#cq")?.classList.remove("on"); b.querySelector("#cqMini")?.classList.remove("on"); b.querySelector("#depQr")?.classList.remove("on"); }

  function roomLit() { if (!trip || trip.dir !== "in") return; $("room").classList.add("lit"); $("ltI").className = ""; setText("ltE", T.ltOn); roomTexts(); }

  /* ---------- 入り方ガイド (押したときだけ) ---------- */
  const guide = createGuide({
    root, stage, lang: () => lang, code: () => room?.keypad ?? null, keyUrl: () => qrLinks().key, ac, remote, send: viaPhone,
    // お部屋の開け方 (今は夏のお部屋だけ。他の部屋は開け方が分かったら足す)
    roomUrl: () => qrLinks().room,
    room: () => ({ guide: roomGuideOf(room?.slug), code: room?.roomCode ?? null, name: room ? `${room.kanji} · ${room.en}` : "" }),
    duck: (sec) => { if (trip && !trip.id.startsWith("demo")) hooks.onCmd?.(trip.id, "duck", sec); }, busy: () => ai.busy(),
  });

  /* ---------- トイレの使い方 (到着画面のボタンで。写真は撮らなくてよい) ---------- */
  const toilet = createToilet({ stage, lang: () => lang, ac, remote, send: viaPhone, duck: (sec) => { if (trip && !trip.id.startsWith("demo")) hooks.onCmd?.(trip.id, "duck", sec); } });
  /* ---------- お見送り: 電車の案内 (右下の枠) ---------- */
  const trains = createTrains({ box: $("recBox"), title: $("h-rec"), lang: () => lang });
  const phoneTransitOn = () => !!(window as any).__CAB_LITE && transit.on();
  const transit = createTransitBtn({ lang: () => lang,
    canOpen: () => { const w = window as any; return !w.__CAB_LITE || (!holo.on() && !air.on() && !w.__CAB_RFX && !boostLive && !warpOn && !prepSt && !departPending && !pickupPending && Date.now() - holoEndAt >= 1000 && air.since() >= 1500); },
    onChange: (on, visible) => { const w = window as any; if (!w.__CAB_LITE) return; w.__CAB_TRN = on; w.__CAB_TRNV = visible; w.__CAB_BG = !!w.__CAB_BGP || !!w.__CAB_FX || !!w.__CAB_RFX || visible; if (visible) drive.suspend(); else if (!on) deferredBoost.resume(!!trip && !arrived && bs.phase === "on"); },
  }); // お見送りで駅へ: 左下の「🚆 電車の案内」ボタン (到着の演出の上にも出る)
  /* ---------- お部屋の鍵の使い方 (春・秋・冬: 内側のつまみ。到着画面のボタンで) ---------- */
  const lock = createLock({ stage, lang: () => lang, ac, remote, send: viaPhone, room: () => ({ code: room?.roomCode ?? null, name: room ? `${room.kanji} · ${room.en}` : "" }), duck: (sec) => { if (trip && !trip.id.startsWith("demo")) hooks.onCmd?.(trip.id, "duck", sec); } });

  /* ---------- チェックイン QR (全員共通の画像。お父さんのスマホで登録) ---------- */
  let checkinUrl: string | null = null, ckT: ReturnType<typeof setTimeout> | null = null;
  /* 登録された QR が無いときは、Crane Nest のチェックインページ (ポスターと同じ QR) を出す */
  let ckSet: string | null = null, ckDefault: string | null = null;
  void QRCode.toDataURL(CHECKIN_DEFAULT_URL, { margin: 1, width: 560, errorCorrectionLevel: "M", color: { dark: "#0a5bc4", light: "#ffffff" } }).then((u) => { ckDefault = u; if (!ckSet) checkinUrl = u; }).catch(() => {});
  /* Wi-Fi の QR (ローミングが遅いときは、先に Wi-Fi につないでからチェックイン) */
  let wifiImg: string | null = null, wifi = { ...GUEST_WIFI }, wifiKey = "";
  /** Wi-Fi の QR を作る (iPad の Wi-Fi の枠の画像 + 衛星リンクの演出が読む QR の点の並び window.__cabWifi) */
  function wifiMake(w: { ssid: string; pass: string }) {
    const k = w.ssid + "\n" + w.pass; if (k === wifiKey) return; wifiKey = k; wifi = { ssid: w.ssid, pass: w.pass };
    const txt = wifiQrText(wifi);
    void QRCode.toDataURL(txt, { margin: 1, width: 560, errorCorrectionLevel: "M" }).then((u) => { if (wifiKey === k) wifiImg = u; }).catch(() => {});
    try { const q = QRCode.create(txt, { errorCorrectionLevel: "M" }); const n = q.modules.size, d = q.modules.data; let m = ""; for (let i = 0; i < n * n; i++) m += d[i] ? "1" : "0"; (window as any).__cabWifi = { ssid: wifi.ssid, pass: wifi.pass, n, m }; } catch { /* ignore */ }
  }
  wifiMake(GUEST_WIFI);
  function showCk(mode: "ck" | "wifi") {
    const W = WIFI_T[lang] ?? WIFI_T.en, esc2 = (x: string) => x.replace(/[<&>]/g, "");
    $("ckTabC").classList.toggle("on", mode === "ck"); $("ckTabW").classList.toggle("on", mode === "wifi");
    ($("ckTabC") as HTMLElement).style.display = checkinUrl ? "" : "none";
    if (mode === "wifi") {
      if (wifiImg) ($("ckImg") as HTMLImageElement).src = wifiImg;
      const A = arrived ? (WQA_T[lang] ?? WQA_T.en) : (WQ_T[lang] ?? WQ_T.en); $("ckp").querySelector(".ckc")?.classList.toggle("arr", arrived);
      setText("ckK", arrived ? "WELCOME · GUEST Wi-Fi" : "GUEST Wi-Fi · SCAN WITH YOUR PHONE"); setText("ckT", A.t);
      $("ckS").innerHTML = A.s.map((x) => `<li>${esc2(x)}</li>`).join("") + `<div class="ckau">📱 → 🏠 ${esc2(A.a)}</div>`;
      $("ckW").innerHTML = `<div><small>${esc2(W.ssid)}</small><b>${esc2(wifi.ssid)}</b></div><div><small>${esc2(W.pass)}</small><b>${esc2(wifi.pass)}</b></div>${checkinUrl ? `<button data-ck="ck">🛂 ${esc2(W.ck)} ›</button>` : ""}`;
    } else {
      $("ckp").querySelector(".ckc")?.classList.remove("arr");
      const [title, steps] = CHECKIN_T[lang] ?? CHECKIN_T.en;
      ($("ckImg") as HTMLImageElement).src = checkinUrl!; setText("ckK", "CHECK-IN · SCAN WITH YOUR PHONE"); setText("ckT", title);
      $("ckS").innerHTML = steps.map((x) => `<li>${esc2(x)}</li>`).join("");
      $("ckW").innerHTML = `<button data-ck="wifi">📶 ${esc2(W.btn)}</button>`;
    }
  }
  const checkinPanel = $("ckp");
  const onCheckinTab = (e: Event) => { const b = (e.target as HTMLElement).closest("[data-ck]") as HTMLElement | null; if (!b) return; e.stopPropagation(); showCk(b.dataset.ck as "ck" | "wifi"); if (ckT) clearTimeout(ckT); ckT = setTimeout(hideCheckin, 180000); };
  checkinPanel.addEventListener("click", onCheckinTab);
  /* エントランスの鍵 (スマートキー) の QR を、待機中でも出せるように Wi-Fi / チェックインと同じ枠で大きく出す */
  async function showKeyQr(kind: "key" | "con" = "key") {
    if (bq) { bqReq(kind); return; }
    const u = qrLinks()[kind]; if (!u) return; const C = CON_T[lang] ?? CON_T.en; const M = MUSIC_T[lang] ?? MUSIC_T.en, W = WIFI_T[lang] ?? WIFI_T.en, esc2 = (x: string) => x.replace(/[<&>]/g, "");
    let img: string; try { img = await QRCode.toDataURL(u, { margin: 1, width: 560, errorCorrectionLevel: "M", color: { dark: "#0a1426", light: "#ffffff" } }); } catch { return; }
    $("ckTabC").classList.remove("on"); $("ckTabW").classList.remove("on"); ($("ckTabC") as HTMLElement).style.display = checkinUrl ? "" : "none";
    ($("ckImg") as HTMLImageElement).src = img; setText("ckK", kind === "con" ? "CONCIERGE · SCAN WITH YOUR PHONE" : "ENTRANCE KEY · SCAN WITH YOUR PHONE"); setText("ckT", kind === "con" ? C.title : M.qTitle.key);
    $("ckS").innerHTML = (kind === "con" ? C.steps : M.qSteps.key).map((x) => `<li>${esc2(x)}</li>`).join("");
    $("ckW").innerHTML = `<button data-ck="wifi">📶 ${esc2(W.btn)}</button>`;
    const p = $("ckp"); p.classList.remove("on"); void p.offsetWidth; p.classList.add("on");
    if (ckT) clearTimeout(ckT); ckT = setTimeout(hideCheckin, 180000);
  }
  function showWifi() {
    if (bq) { bqReq("wifi"); return; }
    showCk("wifi"); const p = $("ckp"); p.classList.remove("on"); void p.offsetWidth; p.classList.add("on");
    if (ckT) clearTimeout(ckT); ckT = setTimeout(hideCheckin, 180000);
  }
  function showCheckin() {
    if (!checkinUrl) return; if (bq) { bqReq("ck"); return; } showCk("ck");
    const p = $("ckp"); p.classList.remove("on"); void p.offsetWidth; p.classList.add("on");
    if (ckT) clearTimeout(ckT); ckT = setTimeout(hideCheckin, 120000);
  }
  /** 衛星リンクの演出が終わったら、Wi-Fi の QR (SSID・パスワードつき) を 90 秒そのまま出しておく。
   *  前は演出が閉じると QR も一緒に消えて、読み取る前になくなっていた。そのあとでチェックインの QR (thenCq) */
  function wifiAfterSat(thenCq: boolean) {
    if (!trip || arrived) return;
    wqShow(180000); // 右下のパネルに 3 分 (画面いっぱいにはしない) → そのあと左下の小さい「📶 Wi-Fi」ボタン
    if (thenCq) T_(181000, () => { if (trip && !arrived && !wqOn) cqShow(); });
  }
  function hideCheckin() { $("ckp").classList.remove("on"); if (ckT) clearTimeout(ckT); ckT = null; }
  $("ckx").onclick = (e) => { e.stopPropagation(); hideCheckin(); };
  $("ckp").onclick = (e) => { e.stopPropagation(); if ((e.target as HTMLElement).id === "ckp") hideCheckin(); };

  /* ---------- お見送りの出発: まず忘れ物チェック (まだ家の前で引き返せるうちに)、話し終わったら出発のホログラム (約 35 秒) → 地図 ---------- */
  const PICK_S: Record<string, string> = { kix: "pick", kix2: "pick2", rinku: "pickr1", r833: "pickr2", hineno: "pickh" };
  const DEP_SCENE: Record<string, "dep_t1" | "dep_t2" | "dep_r" | "dep_h"> = { kix: "dep_t1", kix2: "dep_t2", rinku: "dep_r", r833: "dep_r", hineno: "dep_h" };
  let departPending: object | null = null;
  let pickupPending: object | null = null;
  let pickupTimer: ReturnType<typeof setTimeout> | undefined;
  function startPickup(id: string, s: string, pending: object, tries = 0) {
    let keep = false;
    try {
      if (trip?.id !== id || pickupPending !== pending || arrived || air.on()) return;
      // スマホだけ: 乗車の瞬間は HIROSHI DRIVE 側の「お部屋の自動 ON」の演出・送迎画面の立ち上げ・音楽の切り替えが重なる (ここで iPhone が落ちていた)。
      //   お部屋の演出が終わって 8 秒たつまで・落ちた直後の休みの間は待つ。40 秒待っても空かない / 3D を止めている (2 回落ちた) → 演出は出さずに、声だけ
      const W = window as any;
      if (W.__CAB_LITE && (W.__CAB_HQ === "off" || W.__CAB_RFX || Date.now() - (Number(W.__CAB_RFXEND) || 0) < 8000 || Date.now() < (Number(W.__CAB_COOL) || 0))) {
        if (W.__CAB_HQ !== "off" && tries < 20) { keep = true; pickupTimer = setTimeout(() => startPickup(id, s, pending, tries + 1), 2000); return; }
        fxLogNote("pickup: voice only"); if (!sp?.board()) void say(goKey); return;
      }
      holo.stop();
      air.pickup({ m: "home", s, room: room ? `${room.kanji} ${room.en}`.trim() : null, ac: trip.ac, min: baseMin, hum: aiHumor });
    } finally { if (!keep && pickupPending === pending) pickupPending = null; }
  }
  async function depart(id: string, s: "dep_t1" | "dep_t2" | "dep_r" | "dep_h", pending: object) {
    /** 出発の演出が終わったら、ASTRAEA が旅立ちモード (ゲストのスマホのコンシェルジュ) を知らせる。予約に紐づいた送迎だけ */
    const depAnnounce = async () => {
      const t0 = Date.now();
      await new Promise((r) => setTimeout(r, 3000));
      while (!disposed && trip?.id === id && !arrived && air.on() && Date.now() - t0 < 100000) await new Promise((r) => setTimeout(r, 500));
      await new Promise((r) => setTimeout(r, 2500));
      if (disposed || trip?.id !== id || arrived || air.on() || !trip.resId || trip.dir !== "out") return;
      void ai.depMode(trip.placeKey === "kix" || trip.placeKey === "kix2", () => depQrStart(id));
    };
    try {
    await new Promise((r) => setTimeout(r, 1500));
    if (disposed || trip?.id !== id || departPending !== pending) return;
    if (air.depMode() === "unit01") {
      // 1 号車の出発シーケンス: 忘れ物チェックは演出の中 (声を重ねない)。少しあとの「お部屋に忘れ物は？」も出さない
      ai.departDone();
      while ((voiceN > 0 || ai.busy()) && trip?.id === id && departPending === pending && !arrived && !disposed) await new Promise((r) => setTimeout(r, 250));
      if (disposed || trip?.id !== id || departPending !== pending || arrived || air.on() || airEarly) return;
      holo.stop();
      air.depart({ s, flight: gInfo?.flight ?? null, km: R.total / 1000, min: baseMin || null, hum: aiHumor, u: trip.done?.u ?? null });
      void depAnnounce();
      return;
    }
    await ai.forgot();
    while ((voiceN > 0 || ai.busy()) && trip?.id === id && departPending === pending && !arrived && !disposed) await new Promise((r) => setTimeout(r, 250));
    await new Promise((r) => setTimeout(r, 700));
    if (disposed || trip?.id !== id || departPending !== pending || arrived || air.on() || airEarly) return;
    holo.stop(); // 3D の演出は 1 つずつ (重ねない = 落ちない)
    air.arrive({ s, name: gInfo?.name, pax: gInfo?.pax, room: room ? `${room.kanji} ${room.en}`.trim() : null, closeMs: 2500 });
    void depAnnounce();
    } finally { if (departPending === pending) departPending = null; }
  }
  /* ---------- 送迎の開始・終了 ---------- */
  async function start(t: CabinTrip, r: CabinRoom | null) {
    if (disposed) return;
    if (trip?.id === t.id) { if (r && room?.id !== r.id) { room = r; roomTexts(); } return; }
    stop();
    trip = t; room = r; lang = t.lang; T = CABIN_T[lang] ?? CABIN_T.en; tele.reset(); sp?.reset(t.id);
    arrived = false; d = 0; prevD = undefined; carLL = null; lastFeed = null; hit = new Set(); offroute = false; backN = 0; offT = 0; rerouteAt = 0; rerouteBase = 0; bs = { ...BOOST_INIT };
    const home = r?.home ?? CRANE_NEST, known = (PLACES as any)[t.placeKey] as { ll: LL } | undefined;
    const place: LL = known?.ll ?? t.placeLL ?? home;
    dest = t.dir === "in" ? home : place; origin = place;
    const key = `${t.placeKey}_${t.dir}`;
    const fixed = known && dist(home, CRANE_NEST) < 400 ? routes[key] : null;
    if (fixed) { R = makeRoute(fixed); baseMin = BASE_MIN[key] ?? 15; }
    else {
      const a = t.dir === "in" ? place : home, b = t.dir === "in" ? home : place;
      const o = await osrm(a, b);
      if (o) { R = o.r; baseMin = Math.ceil(o.min + bufferMin(R.total / 1000)); }
      else { R = makeRoute([[a[1], a[0]], [b[1], b[0]]]); baseMin = Math.ceil((R.total * 1.3) / 1000 / 35 * 60 + bufferMin(R.total / 1000)); }
      if (trip?.id !== t.id) return;
    }
    const vk = known ? t.placeKey : "other";
    goKey = `en-${vk}_${t.dir}-go`; byeKey = `en-${vk}_out-arrive`;
    pois = poisFor(R, t.dir).map((k) => ({ k, d: project(R, POIS[k]).d }));
    $("room").classList.remove("lit", "rscanning", "tagged"); $("arrive").classList.remove("on"); $("cap").classList.remove("show");
    if (t.dir === "out") $("room").classList.add("lit");
    // スマホは先に全画面サイズと経路を確定し、それからタイルを読む。
    // 初期中心のタイルを読んだ直後に経路へ移動して二重に読み込むのを避ける。
    if ((window as any).__CAB_LITE) { stage.classList.add("phone-map"); MAP.invalidateSize(false); }
    texts(); draw(); baseLayer.start(); meter(0);
    // お見送りで駅へ: 右下の枠を「電車の案内」に (時刻表を登録した駅だけ)
    if (t.dir === "out") trains.show(stationsFor(t.placeKey, t.placeName)); else trains.hide();
    { const ts = t.dir === "out" ? ({ rinku: "rinku", r833: "rinku", hineno: "hineno" } as Record<string, "rinku" | "hineno">)[t.placeKey] : undefined; if (ts) transit.show(ts); else transit.hide(); }
    ($("etaM").firstChild as Text).textContent = String(baseMin); setText("km", T.km.replace("{k}", (R.total / 1000).toFixed(1)));
    // 引き継ぎ (iPad ⇄ スマホ): もう済んだ案内・あいさつ・演出は繰り返さない
    done0 = t.done ?? {}; (done0.poi ?? []).forEach((k) => hit.add(k as PoiKey));
    // スマホだけ: 送迎の途中で開き直した (落ちた・iPhone が片づけた) → 60 秒は地図と声だけで立て直す (立ち上げと 3D を重ねない。開き直して数秒でまた落ちていた)
    { const W = window as any; let rcy = false; try { rcy = Date.now() - Number(sessionStorage.getItem("cabRcyAt") || 0) < 30000; } catch { /* */ } if (W.__CAB_LITE && done0.go) W.__CAB_COOL = Math.max(Number(W.__CAB_COOL) || 0, Date.now() + (rcy ? 15000 : 60000)); } // 自分で作り直したとき (落ちたのではない) は 15 秒で 3D を戻す
    const depS = t.dir === "out" && arriveNew() ? DEP_SCENE[t.placeKey] : undefined;
    const pickS = t.dir === "in" && air.pickMode() === "unit01" ? PICK_S[t.placeKey] : undefined;
    departPending = depS && !done0.go ? {} : null; // 出発演出が始まる前はスマホの走行用 3D を作らない
    pickupPending = pickS && !done0.go ? {} : null; // 乗車演出が開く前も走行用 3D を待たせる
    stage.classList.add("trip"); startedAt = Date.now(); ai.reset(); npId = null; drive.start(); fxLogTrip(t.id); void fxLogSend(); // 演出ごとの記録 (前の送迎の分を送る)
    setTimeout(() => { if (!disposed) MAP.invalidateSize(); }, 50);
    // 出発の演出
    if (done0.go) $("sweep").classList.add("on");
    else if (depS) { linkS(); $("sweep").classList.add("on"); markDone({ go: true }); void depart(t.id, depS, departPending!); } // お見送り: 忘れ物チェック → 出発のホログラム (出発のセリフはその中で)
    else if (pickS) { linkS(); $("sweep").classList.add("on"); markDone({ go: true }); ai.departDone(); const id = t.id, pending = pickupPending!; pickupTimer = setTimeout(() => startPickup(id, pickS, pending), (window as any).__CAB_LITE ? 4000 : 1500); } // スマホだけ: お部屋の演出の合図が届くのを待ってから // お迎え: 1 号車の乗車演出
    else { linkS(); if (!(t.dir === "in" && sp?.board())) void say(goKey); $("sweep").classList.add("on"); markDone({ go: true }); } // ✿ スペシャル: 組に乗車のひと言があれば、いつものあいさつの代わりに
    slDone = !!done0.sl; slNext = null; slPending = false; wcDone = !!done0.wc; wcWant = null; wcOn = false;
    cqOff(); holoQr = t.dir === "in" && !done0.holo && !!cabinHoloOf(r); if (t.dir === "in" && !holoQr) T_(20000, () => cqShow()); // 🛎 コンシェルジュの QR (乗車のあいさつのあと。部屋紹介があるときは、その終わったあと)
    T_(3000, rcarOn); sky.mount();
    holoDone = !!done0.holo; airEarly = !!done0.air; if (t.dir === "in" && cabinHoloOf(r)) void fetch(HOLO_JS).catch(() => {}); // ホログラムを先に読み込んでおく (保存済みなら通信なし)
    if (t.dir === "in") T_(1800, () => { const rm = $("room"); rm.classList.remove("rscanning", "tagged"); void rm.offsetWidth; rm.classList.add("rscanning"); scanS(); setTimeout(() => { rm.classList.remove("rscanning"); rm.classList.add("tagged"); }, 4200); });
    else T_(2000, () => { $("room").classList.remove("lit"); });
  }
  /* ---------- 🚗 右下の枠の空いている所に車のホログラム (お迎え。K-OPS の JARVIS と同じ点データ・最初の 1 回だけ読む) ---------- */
  let rcar: any = null;
  function rcarOn() {
    const W = window as any;
    if (rcar || !trip || stage.classList.contains("phone-map")) return;
    $("rcar").classList.add("on");
    const go = () => { if (!rcar && trip && !stage.classList.contains("phone-map") && W.JVCAR) rcar = W.JVCAR.mount($("rcarC"), { w: 440, h: 300, sc: 80, lite: () => true, speed: () => kmhNow }); };
    if (W.JVCAR) go(); else if (!document.getElementById("jvcarJs")) { const sc = document.createElement("script"); sc.id = "jvcarJs"; sc.src = "/kops/jvcar.js?v=1"; sc.onload = go; document.head.appendChild(sc); } else setTimeout(go, 800);
  }
  function rcarOff() { rcar?.stop(); rcar = null; $("rcar").classList.remove("on"); }

  function stop() {
    cancelCurrentVoice?.();
    baseLayer.stop();
    departPending = null; pickupPending = null; clearTimeout(pickupTimer); rcarOff(); sky.hide(); drive.stop(); fxLogTrip(null); if (!disposed) setTimeout(() => void fxLogSend(), 3000); // 送迎が終わったら、演出ごとの記録をサーバーへ
    timers.forEach(clearTimeout); timers = []; demo(true); boostReset(); stopPtc();
    sp?.reset(null); air.close(); cqOff(); holo.stop(); holoDone = false; holoHush = false; airEarly = false; arrivalPending = null; arrWait = false; poiLater.length = 0; vAvg = 35; remNow = 0; etaNow = null; trip = null; stage.classList.remove("trip"); $("arrive").classList.remove("on"); $("sweep").classList.remove("on");
    qrHide(); npv.reset(); ai.reset(); guide.stop(); toilet.stop(); lock.stop(); hideCheckin(); trains.hide(); transit.hide(); stopVoice(voice);
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    bq?.dispose();
    clearInterval(engineTick);
    stop();
    npv.dispose(); ai.dispose(); tele.dispose(); guide.dispose(); toilet.dispose(); lock.dispose();
    checkinPanel.removeEventListener("click", onCheckinTab);
    MAP.remove();
    releaseVoice(voice);
    Object.values(blobs).forEach((url) => URL.revokeObjectURL(url));
    Object.keys(blobs).forEach((key) => delete blobs[key]);
    if (ctx) { void ctx.close().catch(() => {}); ctx = null; }
  }

  /* ---------- 地図をこの iPad に保存 ---------- */
  async function saveOffline(onProgress: (done: number, total: number) => void) {
    const out = new Set<string>();
    const all = Object.values(routes).map((x) => makeRoute(x)).concat(trip ? [R] : []);
    for (let z = 12; z <= 16; z++) {
      const n = 2 ** z, pad = 0.005;
      const tx = (lon: number) => Math.floor(((lon + 180) / 360) * n), ty = (lat: number) => Math.floor(((1 - Math.log(Math.tan((lat * Math.PI) / 180) + 1 / Math.cos((lat * Math.PI) / 180)) / Math.PI) / 2) * n);
      for (const r of all) for (let dd = 0; dd <= r.total; dd += 150) {
        const p = pointAt(r, dd);
        for (let x = tx(p[1] - pad); x <= tx(p[1] + pad); x++) for (let y = ty(p[0] + pad); y <= ty(p[0] - pad); y++) out.add(`${z}/${x}/${y}`);
      }
    }
    const urls: string[] = [];
    for (const m of ["dark", "photo"] as const) for (const k of out) { const [z, x, y] = k.split("/"); urls.push(TILES[m].replace("{z}", z).replace("{x}", x).replace("{y}", y)); }
    const total = urls.length; let done = 0, bytes = 0, fail = 0;
    const work = async () => {
      while (urls.length) {
        const u = urls.pop()!;
        try { if (!(await tget(u))) { const r = await fetch(u); if (r.ok) { const b = await r.blob(); bytes += b.size; await tput(u, b); } else fail++; } } catch { fail++; }
        onProgress(++done, total);
      }
    };
    await Promise.all(Array.from({ length: 6 }, work));
    return { tiles: await tileCount(), mb: bytes / 1048576, fail };
  }

  /* ---------- 最初のタップで音を使えるように + 声・効果音をこの iPad に保存 ---------- */
  function unlock() {
    if (disposed) return;
    ai.preload(); ai.unlock(); guide.unlock(); toilet.unlock(); lock.unlock();
    ac(); voice.muted = true; voice.src = AUDIO + "en-arrive.mp3"; voice.play().then(() => { voice.pause(); voice.muted = false; }).catch(() => { voice.muted = false; });
    // 声・効果音を先に読み込んでおく (保存済みなら iPad の中から。再生のときに待たない)
    void (async () => {
      for (const k0 of AUDIO_KEYS) {
        if (disposed) return;
        await preloadAudio(file(k0));
      }
    })();
  }

  /** 画面の大きさに合わせる。iPad を縦にしたら縦の並び (820 x 1180)、横なら横の並び (1180 x 820) */
  function resize() {
    if (disposed) return;
    const r = window.innerWidth / Math.max(1, window.innerHeight), port = r < 0.95, was = stage.classList.contains("port") + "" + stage.dataset.fit;
    stage.classList.toggle("port", port);
    /* スマホ (縦に細長い / 横に細長い) は、舞台を画面の比率に合わせて伸ばし、文字が小さくなりすぎない大きさにする */
    const tall = port && r < 0.62, wide = !port && r > 1.62;
    let W = port ? 820 : 1180, H = port ? 1180 : 820;
    if (tall) { W = 620; H = Math.min(1500, Math.round(W / r)); }
    if (wide) { H = 640; W = Math.min(1500, Math.round(H * r)); }
    stage.classList.toggle("tall", tall); stage.classList.toggle("wide", wide); stage.dataset.fit = tall ? "tall" : wide ? "wide" : "";
    stage.style.width = W + "px"; stage.style.height = H + "px";
    const s = Math.min(window.innerWidth / W, window.innerHeight / H);
    stage.style.transform = `translate(-50%,-50%) scale(${s})`;
    const layoutChanged = was !== port + "" + stage.dataset.fit;
    // スマホで演出 (出発・到着など) の途中に回したとき: うしろの車内画面 (地図・部品) の並べ替えは、演出が終わってからにする。
    //   演出の 3D と地図の読み直しを同時にすると iPhone が落ちやすい (演出の間、うしろは見えていない)
    if ((window as any).__CAB_LITE && layoutChanged && air.on()) { relayoutLater = true; return; }
    // スマホで向きが変わったときは、次のフレームで確定した寸法に一度だけ合わせる。
    if (!(window as any).__CAB_LITE || !layoutChanged) MAP.invalidateSize();
    if (layoutChanged) requestAnimationFrame(relayout);
  }
  let relayoutLater = false;
  function relayout() {
    if (disposed) return;
    MAP.invalidateSize();
    if (trip) { if (carLL) MAP.panTo(carLL, { animate: false }); else MAP.fitBounds(L.latLngBounds(R.pts.concat([room?.home ?? CRANE_NEST])).pad(0.18)); }
    if (ptOn) startPtc();
    npv.relayout();
  }

  /* ---------- 待機中の手動ガイド (⚙ から。お部屋と言語を選んで押したときだけ流れる) ---------- */
  function manual(k: "ent" | "room" | "toilet" | "ck" | "wifi" | "keyqr" | "conqr" | "sat" | "dep" | "depp" | "arr2" | "pick" | "home" | "boost" | "stop", r: CabinRoom | null, l: GLang): boolean {
    if (disposed) return false;
    if (trip) return false;
    qrHide(); guide.stop(); toilet.stop(); lock.stop(); hideCheckin();
    if (k === "stop") return true;
    room = r; lang = CABIN_T[l] ? l : "en"; T = CABIN_T[lang] ?? CABIN_T.en;
    unlock();
    if (k === "ck") { showCheckin(); return !!checkinUrl; }
    if (k === "wifi") { showWifi(); return true; }
    /* 🛰 衛星リンクの演出を試しに流す (メニューで選んでいる版) */
    if (k === "sat") { holo.stop(); air.starlink(); return true; }
    /* 🚗 1 号車の出発シーケンスを試しに流す (関空 T1 行き) */
    if (k === "dep") { holo.stop(); air.depart({ s: "dep_t1", hum: aiHumor }); return true; }
    if (k === "depp") { holo.stop(); air.depart({ s: "dep_t1", m: "pick", flight: "CX 506", gn: "Sample", eta: "14:35", pt: "14:50", lang: "zh", hum: aiHumor }); return true; }
    if (k === "arr2") { holo.stop(); air.arrive2({ s: "t1", hum: aiHumor }); return true; }
    if (k === "pick") { holo.stop(); air.pickup({ m: "pick", s: "pick", name: "Sample", flight: "CX 506", hum: aiHumor }); return true; }
    if (k === "home") { holo.stop(); air.pickup({ m: "home", s: "pick", room: r ? `${r.kanji} ${r.en}`.trim() : null, ac: "cool", min: 20, hum: aiHumor }); return true; }
    if (k === "boost") { // 試しに流す: 5 秒後に橋に入ったことにして、40 秒で渡り終える
      holo.stop(); const t0 = Date.now(); bxTest = { t0 }; bxEnded = false; const id = t0;
      const tm = setInterval(() => { if (!bxTest || bxTest.t0 !== id) { clearInterval(tm); return; } if (Date.now() - t0 > 52000) { bxEnded = true; clearInterval(tm); setTimeout(() => { if (bxTest?.t0 === id) bxTest = null; }, 30000); } }, 500);
      air.boost({ dir: "out", lim: BRIDGE_LIM, hum: aiHumor }); return true;
    }
    /* エントランスの鍵 (スマートキー) の QR: ゲストが自分のスマホで読んで開ける。到着画面と同じもの */
    if (k === "keyqr") { if (!qrLinks().key) return false; void showKeyQr(); return true; }
    /* コンシェルジュ (鍵・お部屋・地図の入口) の QR */
    if (k === "conqr") { void showKeyQr("con"); return true; }
    if (k === "ent") guide.start("ent");
    else if (k === "room") { if (roomGuideOf(r?.slug)) guide.start("room"); else if (hasRoomLock(r?.slug)) lock.start(); else return false; }
    else if (k === "toilet") toilet.start();
    return true;
  }
  const hasRoomGuide = (r: CabinRoom | null) => !!roomGuideOf(r?.slug) || hasRoomLock(r?.slug);
  /* ---------- スマホだけのときの地図と走行情報 ---------- */
  const DRV_KEY: Record<string, string> = { kix: "t1", kix2: "t2", rinku: "rinku", r833: "rinku", hineno: "hin" };
  const toXY = (p: LL): [number, number] => [(p[1] - CRANE_NEST[1]) * 111320 * Math.cos((CRANE_NEST[0] * Math.PI) / 180), -(p[0] - CRANE_NEST[0]) * 110950];
  const drive = createDrive({
    host: () => stage,
    layout: () => { if (!disposed) MAP.invalidateSize(false); },
    // 演出の準備・終了中は走行情報を重ねず、落ち着いてから表示する。
    canShow: () => !!trip && stage.classList.contains("trip") && !arrived && !air.on() && !holo.on() && !holoOverlay() && (!(window as any).__CAB_LITE || (!departPending && !pickupPending && air.since() > 8000)),
    coverOk: () => !!trip && stage.classList.contains("trip") && !arrived && !holoOverlay(),
    route: () => { if (!trip) return null; const k = DRV_KEY[trip.placeKey] ?? "other"; return { key: k, dir: trip.dir, xy: k === "other" ? toXY(trip.dir === "in" ? origin : dest) : undefined }; },
    data: () => {
      if (!trip) return null;
      const talk = stage.classList.contains("ai-talk"), capOn = $("cap").classList.contains("show");
      const sub = talk ? { t: $("aiSub").textContent ?? "", s: $("aiEn").textContent ?? "" } : capOn ? { t: $("capT").textContent ?? "", s: $("capS").textContent ?? "" } : null;
      let qr: { img: string; k: string; t: string } | null = null;
      if (cqOn) { const im = cqBox().querySelector<HTMLImageElement>("#cq img"), k = CQ_T[lang] ?? CQ_T.en; if (im?.src) qr = { img: im.src, k: "CONCIERGE · SCAN", t: k.t }; }
      return { frac: R.total > 0 ? (offroute ? 1 - remNow / R.total : d / R.total) : 0, remKm: (remNow || 0) / 1000, eta: etaNow, kmh: kmhNow, arrived, sub, qr };
    },
  });

  return { manual, hasRoomGuide, start, setLang: applyLang, stop, dispose, feed, tripId: () => trip?.id ?? null, audioUrls: () => AUDIO_KEYS.map((k) => AUDIO + k + ".mp3").concat(ai.urls(), HOLO_AUDIO, [HOLO_JS]), unlock, demo, saveOffline, resize, weather,
    nowPlaying: (np, track, skew) => {
      npv.update(np, track, skew);
      // 曲が変わったら AI がひと言
      if (np && track && np.id === track.id && np.id !== npId) { if (npId) ai.event("song"); npId = np.id; }
    },
    setQuiet: (q) => { aiQuiet = q; stage.classList.toggle("ai-quiet", q); },
    setHumor: (on) => { aiHumor = on; },
    boostSfxUrl: () => AUDIO + boostFile + ".mp3",
    setBoostSfx: (id) => {
      if (disposed) return;
      const f = boostSfxFile(id); if (f === boostFile) return; boostFile = f;
      // 新しい音を先に読み込んでおく
      void preloadAudio(f);
    },
    /** スマホが声を取りに来ている (ageMs = 最後に来てからの時間) */
    remoteVoice: () => Date.now() - phoneSeen < 12000 || !!hooks.local?.(),
    setVoiceSeen: (ageMs: number | null) => { phoneSeen = ageMs == null ? 0 : Date.now() - ageMs; },
    dhAirport: (cmd, tripId, l) => {
      if (disposed || trip || !cmd || typeof cmd.n !== "number" || !/^airport_/.test(cmd.c)) return;
      if (dhCmdN == null) { dhCmdN = cmd.n; if (Date.now() - cmd.n > 20000) return; } // 前に出した指示は実行しない
      else if (cmd.n <= dhCmdN) return;
      dhCmdN = cmd.n;
      if (l && CABIN_T[l]) { lang = l; T = CABIN_T[l]; }
      airTrip = tripId;
      if (air.on()) air.close();
      setTimeout(() => { if (!disposed && !trip) air.open(cmd.c); }, 400);
    },
    aiCommand: (cmd) => {
      if (!trip) return;
      if (cmd && dhCmdN != null && cmd.n <= dhCmdN) return; // 回送中にもう実行した指示
      // お父さんの新しい指示 (ホログラム以外) が来たら、ホログラムをやめてそちらを優先 (同じ指示は何度も届くので、新しいものだけ)
      if (cmd && cmd.n > holoCmdN) holoCmdN = cmd.n; // 演出の途中でも止めない (指示は演出が終わってから: cabinAi の command)
      ai.command(cmd);
    },
    arrived: () => !!trip && arrived,
    setGuest: (g) => { gInfo = g; },
    setPlacePoints: (pp) => { PP = pp ?? {}; },
    setArriveImgs: (u) => { air.setImgs(u); },
    airOn: () => air.on(),
    recycleOk: () => { if (!trip || arrived || disposed || holo.on() || air.on() || holoOverlay() || voiceN > 0 || ai.busy() || ai.waiting() || bs.phase !== "off" || warpOn || boostLive || prepSt > 0 || !!arrivalPending || !!departPending || !!pickupPending || !carLL || remNow <= 0) return false; if (Date.now() - boostEndAt < 20000 || Date.now() - pageAt < 60000) return false; if (holoRemainS(Math.max(0, remNow - 200), vAvg) < 150) return false; const bp = pois.find((p) => p.k === "bridge"); if (bp && !hit.has("bridge") && d < bp.d && holoRemainS(Math.max(0, bp.d - 2500 - d), vAvg) < 90) return false; return true; },
    welcome: (g) => { if (!trip || trip.dir !== "in" || arrived || wcDone) return; wcWant = g; },
    pickArrive: (g) => { if (!arriveNew()) return; holo.stop(); airTrip = g.tripId ?? null; if (air.pickMode() === "unit01") { air.pickup({ m: "pick", s: g.place === "rinku" ? "pickr1" : g.place === "r833" ? "pickr2" : g.hineno ? "pickh" : g.t2 ? "pick2" : "pick", name: g.name, flight: g.flight, room: g.room, lang: "zh", hum: aiHumor }); return; } air.arrive({ /* 迎えに行く間はお父さんが 1 人で見る → 中国語 */ s: g.place === "rinku" ? "pickr1" : g.place === "r833" ? "pickr2" : g.hineno ? "pickh" : g.t2 ? "pick2" : "pick", name: g.name, flight: g.flight, room: g.room, lang: "zh" }); },
    dhDepart: (g) => {
      if (air.depMode() !== "unit01") return false;
      const s = g.place === "kix2" ? "dep_t2" : g.place === "rinku" || g.place === "r833" ? "dep_r" : g.place === "hineno" ? "dep_h" : g.place === "kix" ? "dep_t1" : null;
      if (!s) return false;
      holo.stop(); air.depart({ s, m: "pick", flight: g.flight, gn: g.name, eta: g.eta, pt: g.pt, lang: g.lang, hum: aiHumor, u: trip?.done?.u ?? null }); return true;
    },
    bigQr: () => {
      if (!bq) return; if (bq.on()) { bq.hide(); return; }
      if (trip && movingNow()) { bq.chip("🚗 走行中 · 止まったら自動で QR を出します", 8000); bqWait(); return; }
      if (!bq.show(bqKind())) bq.chip("QR がまだ登録されていません（チェックイン・Wi-Fi）", 6000);
    },
    moving: () => movingNow(),
    setWifi: (w) => { if (w && typeof w.ssid === "string" && w.ssid && typeof w.pass === "string") wifiMake(w); },
    setCheckin: (u) => { ckSet = u; checkinUrl = u || ckDefault; const b = root.querySelector<HTMLElement>('#aq [data-q="ck"]'); if (b) b.style.display = checkinUrl ? "" : "none"; } };
}
