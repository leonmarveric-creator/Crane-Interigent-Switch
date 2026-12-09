/** iPad (Safari) は、指で触ったときに一度鳴らした音声プレーヤーでないと、あとから自動で鳴らせない。
 *  最初のタップのときに無音で一度鳴らしておく (これが無いと、ときどき声が出ない) */
export function unlockAudio(el: HTMLAudioElement, url: string) {
  try { el.muted = true; el.src = url; const p = el.play(); if (p) p.then(() => { el.pause(); el.muted = false; el.currentTime = 0; }).catch(() => { el.muted = false; }); else el.muted = false; } catch { el.muted = false; }
}
/* ASTRAEA の声は同時に 1 つだけ: 声のプレーヤーが鳴り始めたら、ほかの声のプレーヤーは止める (声が重なるのを防ぐ) */
const VOICES = new Set<HTMLAudioElement>();
const voiceCleanup = new WeakMap<HTMLAudioElement, () => void>();
let current: HTMLAudioElement | null = null;
function track(el: HTMLAudioElement) {
  if (VOICES.has(el)) return; VOICES.add(el);
  const onPlay = () => { current = el; VOICES.forEach((o) => { if (o !== el && !o.paused) { try { o.pause(); } catch { /* */ } } }); };
  const onPause = () => { if (current === el) current = null; };
  el.addEventListener("play", onPlay); el.addEventListener("pause", onPause);
  voiceCleanup.set(el, () => { el.removeEventListener("play", onPlay); el.removeEventListener("pause", onPause); });
}
/** 鳴らす。止められていたら (AudioContext が眠っていた等) 一度だけ起こしてからもう一度。
 *  その間に止められた・別の声に替わったときは、もう一度は鳴らさない (前の声がもう一度流れて重なるのを防ぐ) */
export function playSafe(el: HTMLAudioElement, wake: () => void, onFail: () => void) {
  track(el);
  const want = el.src, gen = ((el as any).__vg = ((el as any).__vg || 0) + 1);
  VOICES.forEach((o) => { if (o !== el && !o.paused) { try { o.pause(); } catch { /* */ } } });
  el.play().catch(() => {
    if ((el as any).__vg !== gen || (el as any).__vstop) { onFail(); return; }
    try { wake(); } catch { /* */ }
    setTimeout(() => {
      if ((el as any).__vg !== gen || el.src !== want || (current && current !== el) || (el as any).__vstop) { onFail(); return; }
      el.play().catch(onFail);
    }, 300);
  });
  (el as any).__vstop = false;
}
/** 声を止める (止めたあと、遅れて鳴り直さないように) */
export function stopVoice(el: HTMLAudioElement) { (el as any).__vstop = true; (el as any).__vg = ((el as any).__vg || 0) + 1; try { el.pause(); } catch { /* */ } }
/** 画面を閉じた声のプレーヤーを、同時再生の監視からも外す。 */
export function releaseVoice(el: HTMLAudioElement) {
  stopVoice(el); voiceCleanup.get(el)?.(); voiceCleanup.delete(el); VOICES.delete(el);
  if (current === el) current = null;
  el.removeAttribute("src"); el.load();
}

/**
 * 効果音を iPad で鳴らす (スマホが来ていないとき)。new Audio() は指で触れた直後でないと iPad が鳴らさないことがあるので、
 * 一度動き出した AudioContext (ac) で鳴らす。読み込んだ音は覚えておく (2 回目からすぐ鳴る)
 */
const fxCache = new Map<string, Promise<AudioBuffer | null>>();
export function playFxUrl(ac: AudioContext | null, url: string): void {
  if (!ac) { const a = new Audio(url); a.play().catch(() => {}); return; }
  if (!fxCache.has(url)) {
    const p = fetch(url).then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status)))))
      .then((b) => new Promise<AudioBuffer | null>((ok) => ac.decodeAudioData(b, ok, () => ok(null)))).catch(() => null);
    fxCache.set(url, p); void p.then((b) => { if (!b) fxCache.delete(url); });
    while (fxCache.size > 24) fxCache.delete(fxCache.keys().next().value as string); // 古い音から捨てる (iPhone のメモリ。長く走っても増え続けない)
  }
  void fxCache.get(url)!.then((buf) => {
    if (!buf) { const a = new Audio(url); a.play().catch(() => {}); return; }
    const play = () => { try { const s = ac.createBufferSource(); s.buffer = buf; s.connect(ac.destination); s.start(); } catch { /* 鳴らせなくても続ける */ } };
    if (ac.state === "running") return play();
    // 音が止められている (指で触れていない) → 動かしてみて、だめなら audio 要素で鳴らす (無音で終わらせない)
    void ac.resume().catch(() => {});
    setTimeout(() => { if (ac.state === "running") play(); else { const a = new Audio(url); a.play().catch(() => {}); } }, 250);
  });
}
