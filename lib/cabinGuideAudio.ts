import { playSafe, stopVoice } from "@/lib/cabinAudio";

/** Optional phone relay. When it is unavailable, retain the existing local playback. */
export interface GuideAudioRelay {
  remote?: () => boolean;
  send?: (url: string, text: string, signal?: AbortSignal) => Promise<boolean>;
  tone?: (frequency: number, delay: number, duration: number, volume: number) => boolean;
}

type Tone = (frequency: number, delay: number, duration: number, volume: number) => void;

export function createGuideAudio(c: GuideAudioRelay & {
  el: HTMLAudioElement;
  ac: () => AudioContext | null;
  localTone?: Tone;
}) {
  let generation = 0;
  let finish: (() => void) | null = null;
  let controller: AbortController | null = null;

  async function say(url: string, text: string, onStart?: () => void): Promise<void> {
    const current = generation;
    const request = new AbortController(); controller = request;
    let relayed = false;
    if (c.remote?.() && c.send) {
      try { relayed = await c.send(url, text, request.signal); } catch { /* preserve local playback */ }
    }
    if (current !== generation) return;
    onStart?.();
    return new Promise<void>((resolve) => {
      let timer: ReturnType<typeof setTimeout>;
      const done = () => {
        if (finish !== done) return;
        finish = null;
        if (controller === request) controller = null;
        clearTimeout(timer);
        c.el.onended = c.el.onerror = null;
        resolve();
      };
      finish = done;
      c.el.muted = relayed;
      c.el.src = url;
      c.el.onended = c.el.onerror = done;
      timer = setTimeout(done, 22000);
      playSafe(c.el, () => c.ac(), done);
    });
  }

  function tone(frequency: number, delay: number, duration: number, volume: number) {
    if (c.remote?.() && c.tone?.(frequency, delay, duration, volume)) return;
    c.localTone?.(frequency, delay, duration, volume);
  }

  function stop() {
    generation++;
    controller?.abort(); controller = null;
    finish?.();
    stopVoice(c.el);
  }

  return { say, tone, stop };
}
