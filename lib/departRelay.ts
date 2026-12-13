/** Small, trip-scoped departure audio messages over the existing realtime channel. */
export type DepartureCue = { kind: "voice" | "fx" | "ticks" | "stop"; name?: string; args?: number[]; durationMs?: number; intervalMs?: number };
type Send = (event: string, payload: Record<string, unknown>) => boolean;
type SenderOptions = { trip: () => string | null; now: () => number; session: () => string; send: Send };
type AudioScene = "depart" | "satlink2";
type ReceiverOptions = { trip: () => string | null; now: () => number; ready: () => boolean; /** 鳴らせない理由 (記録用): hidden = 画面が裏 / sound = 音が止まっている */ why?: () => string; send: Send; player: { prepare(scene?: AudioScene): Promise<boolean>; voice(name: string): unknown; fx(name: string, args: number[]): unknown; ticks(durationMs: number, intervalMs: number): unknown; stop(): void } };
const FRESH = 5000;
function fresh(at: unknown, now: number) { return typeof at === "number" && Number.isFinite(at) && at <= now + 5000 && now - at <= FRESH; }

export function createDepartureSender(o: SenderOptions) {
  let session = "", trip = "", seq = 0, active = false, waitingSince = 0, sentSince = 0, lastWhy = "";
  let resolve: ((ready: boolean) => void) | null = null, timer: ReturnType<typeof setTimeout> | null = null;
  function finish(ok: boolean) { if (timer) clearTimeout(timer); timer = null; const f = resolve; resolve = null; active = ok; f?.(ok); }
  function cancel() { if (session && trip) o.send("dep", { t: trip, s: session, n: ++seq, at: o.now(), kind: "stop" }); finish(false); session = ""; trip = ""; waitingSince = 0; sentSince = 0; }
  return {
    prepare(scene: AudioScene = "depart"): Promise<boolean> {
      if (scene !== "depart" && scene !== "satlink2") return Promise.resolve(false);
      cancel(); lastWhy = ""; const id = o.trip(); if (!id) return Promise.resolve(false);
      trip = id; session = o.session(); seq = 0; if (!session) return Promise.resolve(false);
      return new Promise((done) => {
        resolve = done; timer = setTimeout(() => { cancel(); }, 6000);
        if (!o.send("dep", { t: trip, s: session, n: ++seq, at: o.now(), kind: "offer", scene })) cancel();
      });
    },
    receive(event: string, p: any) {
      if (event !== "dep-ready" || !p || p.t !== trip || p.s !== session || !fresh(p.at, o.now()) || o.trip() !== trip) return;
      if (resolve) { lastWhy = p.ready === true ? "" : String(p.why || "no").slice(0, 12); finish(p.ready === true); return; }
      if (active && Number.isSafeInteger(p.n) && p.n >= sentSince && p.n <= seq) {
        if (p.ready !== true) { cancel(); return; }
        waitingSince = 0; sentSince = 0;
      }
    },
    cue(cue: DepartureCue): boolean {
      if (!active || !session || o.trip() !== trip || (waitingSince > 0 && o.now() - waitingSince > 4000)) { cancel(); return false; }
      const ok = o.send("dep", { ...cue, t: trip, s: session, n: ++seq, at: o.now() });
      if (ok && cue.kind !== "stop" && !waitingSince) { waitingSince = o.now(); sentSince = seq; }
      if (!ok || cue.kind === "stop") { active = false; session = ""; trip = ""; }
      return ok;
    },
    stop: cancel,
    /** 最後にスマホが「鳴らせない」と答えた理由 (返事が無ければ "") */
    why: () => lastWhy,
  };
}

export function createDepartureReceiver(o: ReceiverOptions) {
  let session = "", trip = "", last = 0, generation = 0, count = 0, windowStart = 0, windowCount = 0, lastOffer = 0, prepared = false;
  const seen = new Set<string>();
  function stop() { generation++; if (session) o.player.stop(); session = ""; trip = ""; last = 0; prepared = false; }
  return {
    async receive(event: string, p: any) {
      if (event !== "dep" || !p || typeof p.t !== "string" || p.t !== o.trip() || typeof p.s !== "string" || p.s.length < 8 || p.s.length > 64 || !Number.isSafeInteger(p.n) || p.n < 1 || !fresh(p.at, o.now())) return;
      if (p.kind === "offer") {
        const scene = p.scene ?? "depart"; if (scene !== "depart" && scene !== "satlink2") return;
        const now = o.now();
        if (seen.has(p.s) || (lastOffer && now - lastOffer < 1500)) return;
        seen.add(p.s); if (seen.size > 32) seen.delete(seen.values().next().value!); lastOffer = now;
        if (session) stop(); session = p.s; trip = p.t; last = p.n; count = 0; windowStart = now; windowCount = 0; const own = ++generation;
        void (async () => {
          let ok = false, timeout: ReturnType<typeof setTimeout> | undefined, why = "";
          try {
            if (o.ready()) { ok = await Promise.race([o.player.prepare(scene), new Promise<boolean>((done) => { timeout = setTimeout(() => { why = "slow"; done(false); }, 4500); })]); if (!ok && !why) why = "prep"; }
            else why = o.why?.() || "notready";
          } catch { why = "error"; /* keep local sound */ }
          finally { if (timeout) clearTimeout(timeout); }
          if (own !== generation || session !== p.s || o.trip() !== trip) return;
          if (!ok) stop(); else prepared = true;
          o.send("dep-ready", { t: p.t, s: p.s, at: o.now(), ready: !!ok, ...(ok ? {} : { why }) });
        })();
        return;
      }
      if (session !== p.s || trip !== p.t || p.n <= last) return;
      last = p.n;
      if (p.kind === "stop") { stop(); return; }
      if (!prepared) return;
      const now = o.now();
      if (now - windowStart >= 1000) { windowStart = now; windowCount = 0; }
      if (++count > 500 || ++windowCount > 25) return;
      const reply = (played: unknown) => { if (session === p.s && trip === p.t && o.trip() === trip) o.send("dep-ready", { t: p.t, s: p.s, n: p.n, at: o.now(), ready: played !== false }); };
      let played: unknown = false;
      if (p.kind === "voice" && typeof p.name === "string" && /^[a-z0-9]{1,12}$/i.test(p.name)) {
        try { void Promise.resolve(o.player.voice(p.name)).then(reply, () => reply(false)); } catch { reply(false); }
        return;
      }
      else if (p.kind === "fx" && typeof p.name === "string" && /^[a-z0-9]{1,24}$/i.test(p.name) && Array.isArray(p.args) && p.args.length <= 8 && p.args.every((n: unknown) => typeof n === "number" && Number.isFinite(n) && Math.abs(n) <= 10000)) played = o.player.fx(p.name, p.args);
      else if (p.kind === "ticks" && typeof p.durationMs === "number" && p.durationMs >= 0 && p.durationMs <= 60000 && typeof p.intervalMs === "number" && p.intervalMs >= 50 && p.intervalMs <= 10000) played = o.player.ticks(p.durationMs, p.intervalMs);
      reply(played);
    },
    stop,
  };
}
