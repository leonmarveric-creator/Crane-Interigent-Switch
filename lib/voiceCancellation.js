/** Remember recent cancellations even when they arrive before the corresponding voice. */
function createVoiceCancellation(now, stop) {
  const ids = new Map();
  function prune() {
    const t = now();
    for (const [id, until] of ids) if (until <= t) ids.delete(id);
  }
  return {
    cancel(n) {
      const t = now();
      if (!Number.isSafeInteger(n) || n <= 0 || n < t - 30000 || n > t + 5000) return false;
      prune(); ids.set(n, t + 30000); stop(n); return true;
    },
    has(n) { prune(); return ids.has(n); },
    clear() { ids.clear(); },
  };
}
module.exports = { createVoiceCancellation };
