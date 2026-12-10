/** Bounds retained decoded PCM, while requests for the same sound share a load. */
function createVoiceCache(loader, { maxBytes, maxEntries }) {
  const entries = new Map();
  const pending = new Map();
  let bytes = 0;

  function load(key) {
    const entry = entries.get(key);
    if (entry) {
      entries.delete(key);
      entries.set(key, entry);
      return Promise.resolve(entry.value);
    }
    if (pending.has(key)) return pending.get(key);
    const promise = Promise.resolve().then(() => loader(key)).catch(() => null).then(value => {
      if (value) {
        const size = value.length * value.numberOfChannels * 4;
        if (Number.isFinite(size) && size >= 0 && size <= maxBytes) {
          while (entries.size && (entries.size >= maxEntries || bytes + size > maxBytes)) {
            const oldest = entries.keys().next().value;
            bytes -= entries.get(oldest).size;
            entries.delete(oldest);
          }
          if (maxEntries > 0) { entries.set(key, { value, size }); bytes += size; }
        }
      }
      if (pending.get(key) === promise) pending.delete(key);
      return value;
    });
    pending.set(key, promise);
    return promise;
  }
  return { load };
}
module.exports = { createVoiceCache };
