/** Only schedule BOOST canvas frames while its screen can be seen. */
export function createBoostFrames(covered: () => boolean, draw: () => void) {
  let active = false, frame = 0, timer: ReturnType<typeof setTimeout> | undefined;
  const cancel = () => { if (frame) cancelAnimationFrame(frame); frame = 0; if (timer !== undefined) clearTimeout(timer); timer = undefined; };
  const schedule = () => {
    cancel();
    if (!active || document.hidden) return;
    if (covered()) { timer = setTimeout(schedule, 500); return; }
    frame = requestAnimationFrame(() => { frame = 0; if (!active) return; if (!document.hidden && !covered()) draw(); schedule(); });
  };
  const onVisibility = () => schedule();
  return {
    start() { if (active) return; active = true; document.addEventListener('visibilitychange', onVisibility); schedule(); },
    stop() { active = false; cancel(); document.removeEventListener('visibilitychange', onVisibility); },
  };
}
