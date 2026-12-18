/* Authenticates the small cue messages, never sending the shared key over Realtime. */
function createSecureChannel(options) {
  let active = true, current = null, offset = 0, incoming = Promise.resolve(), outgoing = Promise.resolve(), generation = 0, pending = 0, rateAt = 0, rate = 0, failed = false, outgoingCount = 0;
  const keys = new Map(), encoder = new TextEncoder();
  async function load(slot) {
    if (slot != null && keys.has(slot)) return keys.get(slot);
    const result = await options.load(slot);
    if (!active || !result || !result.key || !Number.isSafeInteger(result.slot)) return null;
    if (typeof result.now === 'number') offset = result.now - options.now();
    keys.set(result.slot, result.key);
    while (keys.size > 2) keys.delete(keys.keys().next().value);
    return result.key;
  }
  // 中身の並び順をそろえてから署名する。Supabase の中継は届けるときに中身の名前をアルファベット順に並べ替えるので、
  // 送ったときの順番のまま署名すると、受け取った側で合わず全部捨てられていた (出発の音がスマホから一度も鳴らなかった原因)
  const stable = (v) => Array.isArray(v) ? '[' + v.map(stable).join(',') + ']' : v && typeof v === 'object' ? '{' + Object.keys(v).sort().map(k => JSON.stringify(k) + ':' + stable(v[k])).join(',') + '}' : JSON.stringify(v === undefined ? null : v);
  const canonical = (event, slot, body) => encoder.encode(stable(['depart-relay-v2', event, slot, body]));
  function stop() { active = false; generation++; keys.clear(); }
  async function prepare() {
    let timer;
    try {
      const result = await Promise.race([
        options.load(),
        new Promise(resolve => { timer = setTimeout(() => resolve(null), 5000); }),
      ]);
      if (!active || !result || !result.key || !Number.isSafeInteger(result.slot)) return false;
      current = result.slot; offset = result.now - options.now(); keys.set(current, result.key); return true;
    } catch (_) { return false; }
    finally { clearTimeout(timer); }
  }
  function send(event, body) {
    if (!active || failed || outgoingCount >= 50 || current == null || !options.connected() || Math.floor((options.now() + offset) / 900000) > current + 1) return false;
    const own = generation, slot = current, key = keys.get(slot); outgoingCount++;
    outgoing = outgoing.then(async () => {
      if (!active || own !== generation || !options.connected()) return;
      const signature = await options.crypto.subtle.sign('HMAC', key, canonical(event, slot, body));
      if (!active || own !== generation || !options.connected()) return;
      const mac = Array.from(new Uint8Array(signature), n => n.toString(16).padStart(2,'0')).join('');
      if (!options.send(event, { slot, body, mac })) failed = true;
    }).catch(() => { failed = true; }).finally(() => { outgoingCount--; });
    return true;
  }
  function receive(event, packet) {
    if (!active || !['dep','dep-ready','voice-cancel'].includes(event) || !packet || !Number.isSafeInteger(packet.slot) || !packet.body || typeof packet.body !== 'object' || typeof packet.mac !== 'string' || !/^[0-9a-f]{64}$/.test(packet.mac)) return Promise.resolve();
    try { if (JSON.stringify(packet.body).length > 1024) return Promise.resolve(); } catch (_) { return Promise.resolve(); }
    const now = options.now(); if (now - rateAt >= 1000) { rateAt = now; rate = 0; }
    if (++rate > 60 || pending >= 50) return Promise.resolve();
    pending++; const own = generation;
    incoming = incoming.then(async () => {
      if (!active || own !== generation) return;
      const slotNow = Math.floor((options.now() + offset) / 900000);
      if (packet.slot !== slotNow && packet.slot !== slotNow - 1) return;
      const key = await load(packet.slot);
      if (!key || !active || own !== generation) return;
      const signature = Uint8Array.from(packet.mac.match(/../g), x => parseInt(x,16));
      if (await options.crypto.subtle.verify('HMAC', key, signature, canonical(event, packet.slot, packet.body)) && active && own === generation) {
        if (current == null || packet.slot > current) current = packet.slot;
        await options.receive(event, packet.body);
      }
    }).catch(() => {}).finally(() => { pending--; });
    return incoming;
  }
  return { prepare, send, receive, now: () => options.now() + offset, drain: () => outgoing, stop };
}
module.exports = { createSecureChannel };
