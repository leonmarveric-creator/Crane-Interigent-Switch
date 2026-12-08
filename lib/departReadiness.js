// Retry after transient network or authentication failures, while limiting requests.
function createReadiness(prepare, now) {
  let ready = false, pending = null, lastFailure = -Infinity;
  return () => {
    if (ready) return Promise.resolve(true);
    if (pending) return pending;
    if (now() - lastFailure < 5000) return Promise.resolve(false);
    pending = Promise.resolve().then(prepare).then(ok => {
      ready = ok === true; if (!ready) lastFailure = now(); return ready;
    }, () => { lastFailure = now(); return false; }).finally(() => { pending = null; });
    return pending;
  };
}
module.exports = { createReadiness };
