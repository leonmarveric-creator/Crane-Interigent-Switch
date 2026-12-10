/** Defer the bridge effect while the train guide is being viewed. */
export function createDeferredBoost(begin: () => void) {
  let pending = false;
  return {
    start(covered: boolean) { if (covered) pending = true; else { pending = false; begin(); } },
    resume(onBridge: boolean) { const run = pending && onBridge; pending = false; if (run) begin(); },
    clear() { pending = false; },
  };
}
