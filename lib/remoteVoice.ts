/**
 * 車内 iPad の声をこのスマホで鳴らす (Bluetooth で車のスピーカーへ)。
 *   1 秒ごとに /api/cabin/voice を見て、新しい声があれば順番に鳴らす。
 *   Web Audio で鳴らすので、流れている音楽と重ねて鳴らせる (音楽は onStart / onEnd で小さくする)。
 *   unlock() は必ず指で押したとき (出発ボタンなど) に呼ぶこと (iPhone の決まり)。
 *
 * 声が消えないための約束 (iPad 側は components/cabin/cabinEngine.ts の say):
 *   - 「今ちゃんと鳴らせる」(音が止まっていない) ときだけ ready=1 を送る。画面オフでも音が動いていればスマホが鳴らす。
 *     サーバーは ready=1 のときだけ「スマホがいる」(voice_seen) を残し、iPad はそれを見て声をスマホに任せる。
 *   - 鳴らし始めた声の番号を ack で返す。iPad は返事が来なければ自分で鳴らす。
 *   - 鳴らせない (iPhone が音を止めた) ときは、その声を捨てて onBlocked で知らせる (iPad が代わりに鳴らす)。
 *   - 届くのが遅れた古い声 (STALE_MS より前) は鳴らさない (もう iPad が鳴らしている)。
 */
import { rtJoinMsg, rtSend, rtOn, CABIN_CH } from "@/lib/rtKick";
import { playbackSession } from "@/lib/iosAudio";
import { createDepartureReceiver } from "@/lib/departRelay";
import { fxLogNote } from "@/lib/cabinFxLog";
import { createDepartureAudioPlayer } from "@/lib/departureAudio";
import { createSecureChannel } from "@/lib/departSecure";
import { loadDepartureKey } from "@/lib/departKey";
import { createReadiness } from "@/lib/departReadiness";
import { createVoiceCancellation } from "@/lib/voiceCancellation";
import { createVoiceCache } from "@/lib/remoteVoiceCache";
export interface RemoteVoice { stop(): void; busy(): boolean; /** iPad の声を受け取れている (最近の問い合わせが成功) */ ok(): boolean; /** iPad と直接つながっている (回線がつながり、iPad の印が最近届いた) */ direct(): boolean }
/** 効果音の印 (声の順番待ちに入れず、すぐ重ねて鳴らす・音楽も下げない) */
export const SFX_MARK = "#sfx";
/** これより古い声は鳴らさない。iPad は返事を最大 5 秒待ってから自分で鳴らすので、それより手前で打ち切る (両方から鳴らないように) */
const STALE_MS = 4300;
let AC: AudioContext | null = null;
const cache = createVoiceCache<AudioBuffer>(async (u) => {
  const response = await fetch(u);
  if (!response.ok) return null;
  const audio = await response.arrayBuffer();
  return new Promise<AudioBuffer | null>((resolve) => AC!.decodeAudioData(audio, resolve, () => resolve(null)));
}, { maxBytes: 8 * 1024 * 1024, maxEntries: 16 });
const voiceGains = new WeakMap<AudioBuffer, number>();
/** Match departure gain only when the decoded samples have sufficient headroom. */
function normalVoiceGain(buffer: AudioBuffer): number {
  const saved = voiceGains.get(buffer); if (saved !== undefined) return saved;
  let peak = 0, samples = 0;
  try {
    for (let channel = 0; channel < buffer.numberOfChannels; channel++) {
      const data = buffer.getChannelData(channel); samples += data.length;
      for (let i = 0; i < data.length; i++) {
        const sample = Math.abs(data[i]);
        if (!Number.isFinite(sample)) return 1;
        if (sample > peak) peak = sample;
        if (peak >= 1) { voiceGains.set(buffer, 1); return 1; }
      }
    }
  } catch { return 1; }
  const gain = samples ? (peak ? Math.max(1, Math.min(1.15, .999 / peak)) : 1.15) : 1;
  voiceGains.set(buffer, gain); return gain;
}
const fxBuses = new WeakMap<AudioContext, GainNode>();
/** 効果音だけを大きくし、同時に鳴った音のピークを抑える。声・音楽はこの経路を通さない。 */
function fxBus(ac: AudioContext): GainNode {
  const existing = fxBuses.get(ac); if (existing) return existing;
  const gain = ac.createGain(); gain.gain.value = 1.8;
  const compressor = ac.createDynamicsCompressor();
  compressor.threshold.value = -4; compressor.knee.value = 0; compressor.ratio.value = 20;
  compressor.attack.value = .001; compressor.release.value = .08;
  gain.connect(compressor); compressor.connect(ac.destination); fxBuses.set(ac, gain);
  return gain;
}
export function unlockRemoteVoice() {
  playbackSession();
  try {
    AC = AC || new ((window as any).AudioContext || (window as any).webkitAudioContext)();
    (window as any).__topAC = AC; // 演出 (枠の中) の声・効果音もこの音で鳴らす (public/cabin/air の fxaudio)
    void AC!.resume(); const b = AC!.createBuffer(1, 1, 22050), s = AC!.createBufferSource(); s.buffer = b; s.connect(AC!.destination); s.start(0);
  } catch { /* 鳴らせない端末 */ }
}
/** A short user-requested output check through the same context as the remote voice. */
let testToneAttempt = 0;
const testContextRunning = (context: AudioContext) => context.state === "running";
export function cancelRemoteVoiceTestTone(): void { testToneAttempt++; }
export async function playRemoteVoiceTestTone(): Promise<boolean> {
  const attempt = ++testToneAttempt;
  const ac = AC;
  try {
    if (!ac || ac.state === "closed") return false;
    if (ac.state !== "running") {
      let timer: ReturnType<typeof setTimeout> | undefined;
      const resumed = await Promise.race([
        ac.resume().then(() => true, () => false),
        new Promise<boolean>((resolve) => { timer = setTimeout(() => resolve(false), 1500); }),
      ]);
      if (timer) clearTimeout(timer);
      if (!resumed || !testContextRunning(ac)) return false;
    }
    if (attempt !== testToneAttempt) return false;
    const oscillator = ac.createOscillator();
    const gain = ac.createGain();
    oscillator.frequency.value = 660;
    gain.gain.value = 0.08;
    oscillator.connect(gain); gain.connect(ac.destination);
    oscillator.onended = () => { oscillator.disconnect(); gain.disconnect(); };
    oscillator.start(ac.currentTime);
    oscillator.stop(ac.currentTime + 0.18);
    return true;
  } catch { return false; }
}
/** 今このスマホで音を鳴らせるか (iPhone は電話・Siri などで音を止める)。
 *  画面が消えていても音が動いていれば鳴らせる (画面オフのときは大きめの声で鳴らす今の決まりのまま) */
export const voiceReady = () => !!AC && AC.state === "running";
/** 声を聞き取りやすく (その場で): 低いこもりを減らす → 言葉の帯域 (2.5〜4 kHz) を強める → やさしく圧縮 → 約 +7 dB → 割れないように抑える。
 *  ファイルを作り直さないので、ノイズは足されない */
function clearChain(ac: AudioContext): AudioNode {
  const hp = ac.createBiquadFilter(); hp.type = "highpass"; hp.frequency.value = 130;
  const mud = ac.createBiquadFilter(); mud.type = "peaking"; mud.frequency.value = 300; mud.Q.value = 1; mud.gain.value = -3;
  const pres = ac.createBiquadFilter(); pres.type = "peaking"; pres.frequency.value = 3200; pres.Q.value = .9; pres.gain.value = 4;
  const comp = ac.createDynamicsCompressor(); comp.threshold.value = -26; comp.knee.value = 10; comp.ratio.value = 3; comp.attack.value = .006; comp.release.value = .18;
  const g = ac.createGain(); g.gain.value = 1.8;
  const lim = ac.createDynamicsCompressor(); lim.threshold.value = -4; lim.knee.value = 0; lim.ratio.value = 20; lim.attack.value = .001; lim.release.value = .08;
  hp.connect(mud); mud.connect(pres); pres.connect(comp); comp.connect(g); g.connect(lim); lim.connect(ac.destination);
  return hp;
}
function load(u: string): Promise<AudioBuffer | null> {
  return cache.load(u);
}
export function startRemoteVoice(tripId: string, h: {
  /** 画面が消えている・ほかのアプリを使っている間の鳴らし方 (Web Audio は iPhone が裏で止めるので、普通の audio 要素で鳴らす。DriverMusic の voiceOver) */
  bg?: { ready(): boolean; play(u: string, started: () => void, signal?: AbortSignal): Promise<boolean> };
  /** この声を聞き取りやすくするか (lib/cabinVoice) */ clear?: (u: string) => boolean; onStart?: () => void; onEnd?: () => void; onSetup?: () => void; /** 声を鳴らす直前 (どの声か) */ onPlay?: (u: string) => void; /** iPhone が音を止めていて鳴らせなかった (指で画面に触れると戻る) */ onBlocked?: () => void } = {}): RemoteVoice {
  let okAt = 0, heardAt = 0, pollAt = 0;
  /* iPad と直接 (Supabase Realtime): 声・返事・「鳴らせます」の印を回線でやり取りし、サーバーへは 5 秒に 1 回の確認だけにする。
     iPad の印が 10 秒届かなければ、今までどおり 1 秒ごとにサーバーへ聞く */
  const direct = () => rtOn() && Date.now() - heardAt < 10000;
  let live = true, last = 0, playing = 0, busy = false, setupSaid = false; const lastU = new Set<string>();
  let ack = 0, ackSent = 0, skew = 0; // ack: 鳴らし始めた声の番号 / skew: サーバーの時計 − このスマホの時計
  const q: { u: string; n: number; l?: boolean }[] = [];
  let activeN = 0, activeStop: (() => void) | null = null;
  const canceled = createVoiceCancellation(() => Date.now() + skew, (n: number) => { if (activeN === n) activeStop?.(); });
  /* スマホだけのとき: 車内画面 (同じ iPhone の中の /cabin?phone=1) から声を直接受け取る。サーバーを往復しない */
  let localAt = 0; const W = window as any;
  const localOn = () => Date.now() - localAt < 15000;
  const fresh = (n: number) => Date.now() + skew - n < STALE_MS;
  const hidden = () => document.visibilityState === "hidden";
  /** 今このスマホで声を鳴らせるか: 画面が出ていれば Web Audio、裏に回っていれば普通の audio 要素 */
  const ready = () => (hidden() ? !!h.bg?.ready() || voiceReady() : voiceReady());
  /** 鳴らし始めた: 番号をすぐ返す (遅れると iPad が自分で鳴らしてしまう)。after を大きくして声は受け取らない */
  const started = (n: number, u: string, l?: boolean) => {
    if (l) { W.__cabLocalAck = Math.max(Number(W.__cabLocalAck) || 0, n); try { h.onPlay?.(u); } catch { /* */ } return; } // スマホの中だけ: 返事もスマホの中で
    ack = Math.max(ack, n);
    rtSend(CABIN_CH, "a", { t: tripId, n: ack });
    { const a0 = ack; void fetch(`/api/cabin/voice?t=${tripId}&after=9999999999999999&ready=1&ack=${a0}`, { cache: "no-store" }).then((x) => x.json()).then((r) => { if (r?.ok) ackSent = Math.max(ackSent, a0); }).catch(() => {}); }
    try { h.onPlay?.(u); } catch { /* */ }
  };
  async function resume(): Promise<boolean> {
    if (!AC) return false;
    if (AC.state !== "running") {
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        await Promise.race([AC.resume(), new Promise<void>((ok) => { timer = setTimeout(ok, 1200); })]);
      } catch { /* iOS が再開を拒否した */ }
      finally { if (timer) clearTimeout(timer); }
    }
    return AC.state === "running";
  }
  const blocked = (it: { n: number; l?: boolean }) => {
    if (it.l) W.__cabLocalNak = it.n;
    else try { h.onBlocked?.(); } catch { /* 通知の失敗でキューを止めない */ }
  };
  /* 出発の演出の声 (別の再生) が鳴っている間は、ふつうの声を待たせる (重ねない)。演出の声が始まったら、鳴っていた声は止める */
  //   (終わりの知らせが来なくても 25 秒で必ず解く: 声が出なくなったままにしない)
  let depVoiceUntil = 0;
  async function pump() {
    if (busy || !q.length || !AC) return;
    if (Date.now() < depVoiceUntil) { setTimeout(() => void pump(), 300); return; } busy = true; const it = q.shift()!; let didStart = false; let voiceGain: GainNode | null = null; activeN = it.n;
    try {
      if (!fresh(it.n) || canceled.has(it.n)) { /* 古い声や取り消された声は鳴らさない */ }
      else if (hidden() && h.bg?.ready()) {
        // 裏に回っている (ほかのアプリ・画面オフ): 普通の audio 要素で鳴らす。鳴らせなければ iPad が代わりに話す
        const controller = new AbortController(); activeStop = () => controller.abort();
        if (canceled.has(it.n)) controller.abort();
        const ok = await h.bg.play(it.u, () => { if (!canceled.has(it.n)) started(it.n, it.u, it.l); }, controller.signal);
        if (!ok && !canceled.has(it.n) && (it.l || ack < it.n)) blocked(it);
      }
      else if (!(await resume())) { if (!canceled.has(it.n)) blocked(it); } // 鳴らしたことにしない → iPad (スマホだけなら車内画面) が代わりに鳴らす
      else {
        const buf = await load(it.u);
        if (buf && live && fresh(it.n) && !canceled.has(it.n)) {
          // 読み込み中に iOS が音を中断することがある。再開できなければ返事せず代役に任せる。
          if (!(await resume())) { if (!canceled.has(it.n)) blocked(it); }
          else if (live && fresh(it.n) && !canceled.has(it.n)) {
            const s = AC!.createBufferSource(); s.buffer = buf;
            if (h.clear?.(it.u)) s.connect(clearChain(AC!));
            else { voiceGain = AC!.createGain(); voiceGain.gain.value = normalVoiceGain(buf); voiceGain.connect(AC!.destination); s.connect(voiceGain); }
            activeStop = () => { try { s.stop(); } catch { /* already stopped */ } };
            const ended = new Promise<void>((ok) => { s.onended = () => ok(); setTimeout(ok, buf.duration * 1000 + 500); });
            s.start(); didStart = true;
            started(it.n, it.u, it.l); // 再生開始に成功してから返事する (失敗時に iPad が声を消さない)
            playing++; try { h.onStart?.(); } catch { /* 通知失敗でも声が終わるまで待つ */ }
            await ended;
            playing--; if (!playing) try { h.onEnd?.(); } catch { /* 次の声へ */ }
          }
        }
      }
    } catch { if (!didStart && !canceled.has(it.n)) blocked(it); }
    finally { voiceGain?.disconnect(); activeStop = null; activeN = 0; busy = false; void pump(); }
  }
  async function playFx(u: string) {
    try {
      if (!AC || !live || !(await resume())) return;
      const buf = await load(u); if (!buf || !live) return;
      const s = AC.createBufferSource(); s.buffer = buf; s.connect(fxBus(AC)); s.start();
    } catch { /* 鳴らせなくても続ける */ }
  }
  // Departure cues are authenticated and played on the same unlocked phone audio context.
  let departurePlayer: ReturnType<typeof createDepartureAudioPlayer> | null = null;
  const secure = createSecureChannel({ crypto: globalThis.crypto, load: (slot?: number) => loadDepartureKey(tripId, slot), now: Date.now, connected: rtOn,
    send: (event: string, payload: unknown) => rtSend(CABIN_CH, event, payload),
    receive: (event: string, payload: any) => {
      if (event === "voice-cancel") {
        const at = Number(payload?.at), now = secure.now();
        if (payload?.t === tripId && Number.isFinite(at) && at <= now + 5000 && now - at <= 5000) canceled.cancel(Number(payload.n));
      } else departure.receive(event, payload);
    },
  });
  let depDrop = 0;
  let depN = [0, 0, 0, 0]; // 演出の音をこのスマホで鳴らした数: 声 OK / 声 NG / 効果音 OK / 効果音 NG (記録用)
  const departure = createDepartureReceiver({ trip: () => live ? tripId : null, now: () => secure.now(), ready: () => live && !hidden() && voiceReady(), why: () => { const w = !live ? "off" : hidden() ? "hidden" : !voiceReady() ? "sound" : ""; fxLogNote(`dep rx no:${w} ac:${AC ? AC.state : "none"}`); return w; },
    send: (event, payload) => secure.send(event, payload),
    player: {
      prepare: async (scene) => { depN = [0, 0, 0, 0]; if (!AC || !voiceReady() || hidden()) { fxLogNote(`dep rx ng ac:${AC ? AC.state : "none"}`); return false; } departurePlayer ||= createDepartureAudioPlayer({ audioContext: AC, onVoiceStart: () => { depVoiceUntil = Date.now() + 25000; activeStop?.(); h.onStart?.(); }, onVoiceEnd: () => { depVoiceUntil = 0; h.onEnd?.(); void pump(); } }); const okp = await departurePlayer.prepare(scene); fxLogNote(`dep rx ${scene} ${okp ? "ready" : "prep-ng"} ac:${AC.state}`); return okp; },
      voice: (name) => { const r = departurePlayer?.voice(name) ?? false; void Promise.resolve(r).then((ok) => { depN[ok ? 0 : 1]++; }, () => { depN[1]++; }); return r; },
      fx: (name, args) => { const r = departurePlayer?.fx(name, args) ?? false; depN[r ? 2 : 3]++; return r; },
      ticks: (duration, interval) => departurePlayer?.ticks(duration, interval) ?? false,
      stop: () => { if (departurePlayer) fxLogNote(`dep rx end v${depN[0]}/${depN[1]} f${depN[2]}/${depN[3]} ${AC ? AC.state : ""}`); departurePlayer?.stop(); departurePlayer = null; },
    },
  });
  const departureReady = createReadiness(() => secure.prepare(), Date.now);
  void departureReady();
  // 画面が戻ったら音も戻す (指で押したあとなら、iPhone は resume を許す)
  const onVis = () => { if (document.visibilityState === "visible") void resume(); };
  document.addEventListener("visibilitychange", onVis);
  function take(items: any[], l?: boolean, trusted = false) {
    // 同じ番号 (同時に送った効果音と声) でも、中身が違えば両方鳴らす
    for (const it of items.filter((x: any) => x.s === "#voice-cancel" ? trusted : Number(x.n) > last || (Number(x.n) === last && !lastU.has(String(x.u))))) {
      if (it.s === "#voice-cancel") { canceled.cancel(Number(it.target)); continue; }
      if (Number(it.n) > last) lastU.clear();
      last = Math.max(last, Number(it.n)); lastU.add(String(it.u));
      if (it.s === SFX_MARK) try { h.onPlay?.(String(it.u)); } catch { /* */ } // 何が鳴るかを知らせる (BOOST の準備の合図・起動の効果音)
      if (it.s === SFX_MARK) { void playFx(String(it.u)); continue; } // 効果音はすぐ鳴らす
      q.push({ u: String(it.u), n: Number(it.n), l }); void load(String(it.u));
    }
    void pump();
  }
  rtJoinMsg(CABIN_CH, () => {}, (ev, p) => {
    if (!live || !p) return;
    if (ev === "voice-cancel") { void departureReady().then((ready: boolean) => { if (live && ready) void secure.receive(ev, p); }); return; }
    if (ev === "dep") { void departureReady().then((ready: boolean) => { if (live && ready) void secure.receive(ev, p); else if (live && depDrop++ < 2) fxLogNote("dep rx drop: key not ready"); }); return; } // 出発の音の合図を受け取れなかった (暗号の鍵の準備がまだ) を記録
    if (p.t !== tripId) return;
    if (ev === "hb") { heardAt = Date.now(); return; }
    if (ev === "v" && p.u && Number(p.n) > 0) { heardAt = Date.now(); take([{ u: p.u, s: p.s, n: Number(p.n) }]); }
  });
  W.__cabLocalVoice = (p: { t: string; u: string; s?: string }): number => {
    if (!live || !p || p.t !== tripId || !p.u) return 0;
    localAt = Date.now(); const n = Math.max(last + 1, Math.round(Date.now() + skew)); // 番号はサーバーの時計に合わせる (古い声の判定に使う)
    take([{ u: p.u, s: p.s, n }], true); return n;
  };
  const localCancel = (n: number) => { if (live) canceled.cancel(n); };
  W.__cabLocalCancel = localCancel;
  const pr = setInterval(() => { if (live && !localOn()) rtSend(CABIN_CH, "pr", { t: tripId, ready: ready() }); }, 2000);
  const iv = setInterval(async () => {
    if (!live) return;
    const a = ack > ackSent ? `&ack=${ack}` : "";
    if (direct() && !a && Date.now() - pollAt < 4800) return; // 直接つながっている間は 5 秒に 1 回だけ
    if (localOn() && !a && Date.now() - pollAt < 15000) return; // スマホだけ (声はスマホの中で受け渡し): サーバーへは 15 秒に 1 回だけ
    pollAt = Date.now();
    const r = await fetch(`/api/cabin/voice?t=${tripId}&after=${last}&ready=${ready() ? 1 : 0}${a}`, { cache: "no-store" }).then((x) => x.json()).catch(() => null);
    if (r?.ok) { okAt = Date.now(); if (a) ackSent = Math.max(ackSent, ack); }
    if (!r?.ok) { if (r?.error === "SETUP" && !setupSaid) { setupSaid = true; h.onSetup?.(); } return; }
    if (typeof r.now === "number") skew = Number(r.now) - Date.now();
    if (!last) last = Number(r.now) - 3000; // 最初は 3 秒前より新しいものだけ (時計はサーバーのもの)
    take(r.items ?? [], false, true);
  }, 1000);
  return {
    stop() { live = false; departure.stop(); secure.stop(); clearInterval(iv); clearInterval(pr); q.length = 0; canceled.clear(); activeStop?.(); document.removeEventListener("visibilitychange", onVis); if (W.__cabLocalVoice) W.__cabLocalVoice = null; if (W.__cabLocalCancel === localCancel) W.__cabLocalCancel = null; },
    busy: () => busy || q.length > 0,
    ok: () => Date.now() - okAt < 6000 || (direct() && Date.now() - okAt < 12000),
    direct,
  };
}
