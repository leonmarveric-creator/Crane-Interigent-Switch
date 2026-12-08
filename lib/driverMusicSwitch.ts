/** Switch the iPhone music player without applying stale async callbacks. */
type Ref<T> = { current: T };
type Graph = { ctx: AudioContext; gain: GainNode };
type Options = {
  main: () => HTMLAudioElement;
  plain: () => HTMLAudioElement;
  graph: () => Graph | null;
  onPlain: Ref<boolean>;
  level: Ref<number>;
  setPosition: (seconds: number) => void;
};

export function createMusicSwitch(o: Options) {
  let pending: symbol | null = null;

  function begin() {
    if (pending) return null;
    const id = Symbol(); pending = id;
    const removers: Array<() => void> = [];
    const finish = () => {
      clearTimeout(timer); removers.forEach((remove) => remove());
      if (pending === id) pending = null;
    };
    const timer = setTimeout(finish, 10000);
    const watch = (el: HTMLAudioElement, cancel: () => void) => {
      for (const event of ["pause", "emptied"]) {
        el.addEventListener(event, cancel);
        removers.push(() => el.removeEventListener(event, cancel));
      }
    };
    return { id, finish, watch };
  }

  function toPlain() {
    if (o.onPlain.current) return;
    const m = o.main(), p = o.plain();
    if (m.paused || !m.src) return;
    const op = begin(); if (!op) return;
    const src = m.src;
    if (p.src !== src) p.src = src;
    p.volume = Math.min(1, o.level.current);
    const valid = () => pending === op.id && !o.onPlain.current && !m.paused && m.src === src && p.src === src;
    op.watch(m, () => {
      if (pending !== op.id) return;
      if (!o.onPlain.current && p.src === src && !p.paused) p.pause();
      op.finish();
    });
    const start = () => {
      if (!valid()) { op.finish(); return; }
      try { p.currentTime = m.currentTime; } catch { /* metadata may not yet permit seeking */ }
      void p.play().then(() => {
        if (!valid()) {
          if ((pending === op.id || pending === null) && !o.onPlain.current && p.src === src) p.pause();
          op.finish(); return;
        }
        o.onPlain.current = true; op.finish(); m.pause(); o.setPosition(p.currentTime);
      }).catch(() => op.finish());
    };
    if (p.readyState >= 1) start(); else p.addEventListener("loadedmetadata", start, { once: true });
  }

  function toMain(targetLevel: () => number) {
    const g = o.graph();
    if (!g || !o.onPlain.current) return;
    const m = o.main(), p = o.plain();
    if (p.paused || !p.src) return;
    const op = begin(); if (!op) return;
    const src = p.src;
    const valid = () => pending === op.id && o.onPlain.current && !p.paused && p.src === src;
    if (m.src !== src) m.src = src;
    op.watch(p, () => {
      if (pending !== op.id) return;
      if (o.onPlain.current && m.src === src && !m.paused) m.pause();
      op.finish();
    });
    const start = async () => {
      try {
        if (g.ctx.state !== "running") await g.ctx.resume();
        if (!valid() || m.src !== src || g.ctx.state !== "running") { op.finish(); return; }
        try { m.currentTime = p.currentTime + 0.03; } catch { /* metadata may not yet permit seeking */ }
        const lv = targetLevel(); g.gain.gain.value = lv; o.level.current = lv;
        await m.play();
        if (!valid() || m.src !== src || g.ctx.state !== "running") {
          if ((pending === op.id || pending === null) && o.onPlain.current && m.src === src) m.pause();
          op.finish(); return;
        }
        o.onPlain.current = false; op.finish(); p.pause();
      } catch { op.finish(); }
    };
    if (m.readyState >= 1) void start(); else m.addEventListener("loadedmetadata", () => { void start(); }, { once: true });
  }

  return { toPlain, toMain };
}
