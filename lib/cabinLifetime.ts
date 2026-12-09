/** Own visual callbacks so a removed cabin cannot keep drawing or restart a delayed voice. */
export function createCabinLifetime() {
  let active = true;
  const frames = new Set<number>();
  const timers = new Set<ReturnType<typeof setTimeout>>();
  const waits = new Set<() => void>();
  function frame(run: FrameRequestCallback): number {
    if (!active) return 0;
    const id = requestAnimationFrame((now) => { frames.delete(id); if (active) run(now); });
    frames.add(id); return id;
  }
  function later(run: () => void, ms: number): ReturnType<typeof setTimeout> | null {
    if (!active) return null;
    const id = setTimeout(() => { timers.delete(id); if (active) run(); }, ms);
    timers.add(id); return id;
  }
  function wait(ms: number): Promise<void> {
    if (!active) return Promise.resolve();
    return new Promise((resolve) => {
      waits.add(resolve);
      later(() => { waits.delete(resolve); resolve(); }, ms);
    });
  }
  function cancel(id: ReturnType<typeof setTimeout> | null | undefined) {
    if (id == null) return;
    clearTimeout(id); timers.delete(id);
  }
  function clearTimers() {
    timers.forEach(clearTimeout); timers.clear();
    waits.forEach((resolve) => resolve()); waits.clear();
  }
  function dispose() {
    if (!active) return;
    active = false; frames.forEach(cancelAnimationFrame); frames.clear(); clearTimers();
  }
  return { get active() { return active; }, frame, later, wait, cancel, clearTimers, dispose };
}
