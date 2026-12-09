const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');

const source = fs.readFileSync('components/driver/DriverMusic.tsx', 'utf8');
const between = (start, end) => {
  const a = source.indexOf(start), b = source.indexOf(end, a);
  assert.ok(a >= 0 && b > a, 'the production synchronization block exists');
  return source.slice(a, b);
};
const run = (code, context) => vm.runInNewContext(ts.transpileModule(code, { compilerOptions: { target: ts.ScriptTarget.ES2020 } }).outputText, context);

function context() {
  const positions = [], updates = [], writes = [], timers = [];
  const audio = { src: 'song.mp3', currentTime: 37, duration: 240, paused: false };
  const session = { playbackState: 'none', metadata: null, setPositionState(value) { positions.push(value.position); } };
  Object.defineProperty(session, 'metadata', { get: () => writes.at(-1), set: value => writes.push(value) });
  const lrc = [{ t: 0, s: 'Opening lyric' }, { t: 30, s: 'Current lyric' }];
  const ctx = {
    Date, isFinite, navigator: { mediaSession: session },
    MediaMetadata: class { constructor(value) { Object.assign(this, value); } },
    phoneOnly: () => false, el: () => audio, pos: 0, posRef: { current: 0 }, setPos: value => updates.push(value), useRef: value => ({ current: value }),
    vSwap: { current: false }, boost: { current: null }, prep: { current: null }, metaKey: { current: '' }, loadedTrackId: { current: 'normal' },
    carRef: { current: { track: { id: 'normal', title: 'Song', artist: 'Singer' }, lrc, lyrOnCar: true } },
    lyricIndex: (lines, time) => time >= 30 ? 1 : 0,
    fxLogStart() {}, fxLogEnd() {}, useEffect: callback => callback(),
    setInterval: callback => { timers.push(callback); return timers.length; }, clearInterval() {},
  };
  Object.assign(ctx, { track: ctx.carRef.current.track, lrc, lyrOnCar: true, li: 0 });
  return { ctx, audio, positions, updates, writes, timers, session, lrc };
}

test('combined iPad and iPhone mode repairs vehicle position when no lyric changes or timeupdate arrives', () => {
  const x = context();
  run(between('  // CarPlay の歌詞・時間合わせ:', '  // 車の「再生中」画面'), x.ctx);
  x.timers[0]();
  assert.deepEqual(x.positions, [37], 'heartbeat must run when the phone supplies audio to the iPad setup');
  assert.deepEqual(x.updates, [37], 'stale React position catches up to actual audio');
  assert.equal(x.session.playbackState, 'playing');
  x.audio.currentTime = 38; x.timers[0]();
  assert.deepEqual(x.positions, [37, 38], 'same-line playback still receives clock repair');
});

for (const temporary of ['vSwap', 'boost', 'prep']) {
  test(`React position effect does not overwrite the vehicle clock during ${temporary}`, () => {
    const x = context(); x.ctx.dur = 240;
    x.ctx[temporary].current = temporary === 'vSwap' ? true : {};
    run(between('  useEffect(() => {\n    // 位置は', '  // 今の曲と位置を'), x.ctx);
    assert.deepEqual(x.positions, [], 'temporary audio must not be paired with the regular song duration');
  });

  test(`metadata render effect does not publish normal-song lyrics during ${temporary}`, () => {
    const x = context(), sent = [];
    x.ctx[temporary].current = temporary === 'vSwap' ? true : {};
    Object.assign(x.ctx, { track: x.ctx.carRef.current.track, lrc: x.lrc, li: 0, lyrOnCar: true, pushMeta: value => sent.push(value) });
    const start = source.indexOf('  useEffect(() => {\n    if (!track) return;', source.indexOf('const pushMeta'));
    assert.ok(start >= 0);
    run(source.slice(start, source.indexOf('  // 歌詞の見張り:', start)), x.ctx);
    assert.deepEqual(sent, [], 'temporary audio must not be described as the normal song');
  });

  test(`same-line car metadata recovers after ${temporary} without repeated successful writes`, () => {
    const x = context();
    run(between('  const pushMeta =', '  // ハンドル・CarPlay'), x.ctx);
    const tick = x.timers[0];
    tick(); assert.equal(x.writes.length, 1); assert.equal(x.writes[0].title, '♪ Current lyric');
    tick(); assert.equal(x.writes.length, 1, 'stable song metadata is deduplicated');
    x.ctx[temporary].current = temporary === 'vSwap' ? true : {};
    tick(); assert.equal(x.writes.length, 1, 'temporary audio does not receive normal-song metadata');
    x.ctx[temporary].current = temporary === 'vSwap' ? false : null;
    tick();
    assert.equal(x.writes.length, 2, 'music metadata is restored even if the song resumes within the same lyric');
    assert.equal(x.writes[1].title, '♪ Current lyric');
    assert.equal(x.positions.at(-1), 37, 'restoring metadata also restores the actual music position');
    tick(); assert.equal(x.writes.length, 2, 'recovery is a single write, not a recurring metadata reset');
  });
}

test('combined-mode heartbeat does not publish voice, BOOST or prep clocks', () => {
  const x = context(); run(between('  // CarPlay の歌詞・時間合わせ:', '  // 車の「再生中」画面'), x.ctx);
  for (const temporary of ['vSwap', 'boost', 'prep']) {
    x.ctx[temporary].current = temporary === 'vSwap' ? true : {};
    x.timers[0]();
    x.ctx[temporary].current = temporary === 'vSwap' ? false : null;
  }
  assert.deepEqual(x.positions, []);
  x.audio.paused = true; x.timers[0](); assert.deepEqual(x.positions, []);
});

function loadContext() {
  const pending = new Map(), revoked = [], positions = [], played = [], cleanups = [];
  const audio = { src: 'blob:active', currentTime: 12, paused: false, dataset: {}, pause() { this.paused = true; }, play() { this.paused = false; played.push(this.src); return Promise.resolve(); } };
  const plain = { ...audio, load() {} };
  const ctx = {
    graph: { current: { gain: { gain: { value: 1 } } } }, onPlain: { current: false }, level: { current: .8 },
    document: { visibilityState: 'visible' }, el: () => audio, main: () => audio, plainEl: () => plain,
    blobUrl: { current: 'blob:active' }, URL: { revokeObjectURL: value => revoked.push(value) },
    cachedUrl: value => new Promise(resolve => pending.set(value, resolve)), setPos: value => positions.push(value),
    useCallback: callback => callback, useRef: value => ({ current: value }),
    useEffect: callback => { const cleanup = callback(); if (cleanup) cleanups.push(cleanup); },
    fade: { current: 0 }, performance: { now: () => 0 }, requestAnimationFrame() {}, route() {}, setLevel() {},
    duckWanted: { current: false }, vol: { current: .8 },
  };
  run(between('  const fadeTo =', '  // 曲が終わったら次へ') + '\nthis.loadTrack = load; this.loadedTrackId = loadedTrackId;', ctx);
  return { ctx, audio, plain, pending, revoked, positions, played, unmount: () => cleanups.forEach(cleanup => cleanup()) };
}

test('a slower previous song load cannot replace the newest selected audio or its prepared plain player', async () => {
  const x = loadContext();
  const old = x.ctx.loadTrack({ id: 'old', url: 'old.mp3' }, true);
  const latest = x.ctx.loadTrack({ id: 'new', url: 'new.mp3' }, true);
  x.pending.get('new.mp3')('blob:new'); await latest;
  x.pending.get('old.mp3')('blob:old'); await old;
  assert.equal(x.audio.src, 'blob:new', 'selected track and actual audio must remain the same song');
  assert.equal(x.plain.src, 'blob:new', 'screen-off player must retain that same source');
  assert.deepEqual(x.played, ['blob:new'], 'obsolete selection must never start playback');
  assert.deepEqual(x.positions, [0], 'obsolete selection must not reset the active lyric clock');
  assert.equal(x.revoked.includes('blob:old'), true, 'discarded newly created URL is released');
  assert.equal(x.revoked.includes('blob:new'), false, 'currently shared URL remains available');
});

test('the active shared blob stays valid while the next song is still loading', async () => {
  const x = loadContext();
  const request = x.ctx.loadTrack({ id: 'new', url: 'new.mp3' }, false);
  assert.deepEqual(x.revoked, [], 'both players can still depend on the previous URL during loading');
  x.pending.get('new.mp3')('blob:new'); await request;
  assert.deepEqual(x.revoked, ['blob:active'], 'retire the previous URL only after accepting its replacement');
});

test('clearing the selected track cancels an earlier pending load', async () => {
  const x = loadContext();
  const request = x.ctx.loadTrack({ id: 'old', url: 'old.mp3' }, true);
  await x.ctx.loadTrack(null, false);
  x.pending.get('old.mp3')('blob:obsolete'); await request;
  assert.equal(x.audio.src, 'blob:active');
  assert.deepEqual(x.played, [], 'clearing selection must not be undone by a late cache read');
  assert.deepEqual(x.positions, []);
  assert.equal(x.revoked.includes('blob:obsolete'), true);
});

test('unmount invalidates an unfinished cache load without starting audio or updating state', async () => {
  const x = loadContext();
  const request = x.ctx.loadTrack({ id: 'old', url: 'old.mp3' }, true);
  x.unmount(); x.pending.get('old.mp3')('blob:obsolete'); await request;
  assert.equal(x.audio.src, 'blob:active'); assert.deepEqual(x.played, []); assert.deepEqual(x.positions, []);
  assert.equal(x.revoked.includes('blob:obsolete'), true);
  assert.equal(x.revoked.includes('blob:active'), false, 'cleanup must not revoke a source still shared by the audio players');
});

test('a newly selected LRC cannot replace the old vehicle title while its audio is still loading', async () => {
  const x = loadContext(), metadata = context();
  Object.assign(x.ctx, {
    carRef: metadata.ctx.carRef, metaKey: metadata.ctx.metaKey, navigator: metadata.ctx.navigator,
    MediaMetadata: metadata.ctx.MediaMetadata, vSwap: { current: false }, isFinite,
  });
  const request = x.ctx.loadTrack({ id: 'normal', url: 'new.mp3' }, false);
  run(between('  const pushMeta =', '  useEffect(() => {\n    if (!track) return;') + '\nthis.publish = pushMeta;', x.ctx);
  x.ctx.publish('New lyric at the old clock');
  assert.equal(metadata.writes.length, 0, 'new title/LRC waits until the corresponding audio source is accepted');
  assert.equal(x.audio.currentTime, 12, 'the existing song continues uninterrupted during the cache read');
  x.pending.get('new.mp3')('blob:new'); await request;
  x.ctx.publish('New song begins');
  assert.equal(metadata.writes.length, 1); assert.equal(metadata.writes[0].title, '♪ New song begins');
});

test('now-playing keeps the actual loaded song identity until the new source is accepted', async () => {
  const x = loadContext();
  Object.assign(x.ctx, { track: { id: 'new' }, boost: { current: null }, isFinite });
  const getNowPlaying = between('    nowPlaying():', '    /** 車内 iPad の再生ボタン');
  run(`this.readNowPlaying = ({${getNowPlaying}}).nowPlaying;`, x.ctx);
  const initial = x.ctx.loadTrack({ id: 'old', url: 'old.mp3' }, false);
  x.pending.get('old.mp3')('blob:old'); await initial;
  const request = x.ctx.loadTrack({ id: 'new', url: 'new.mp3' }, false);
  assert.equal(x.ctx.readNowPlaying().id, 'old', 'the iPad must not receive the new song ID paired with the old audio clock');
  assert.equal(x.ctx.readNowPlaying().pos, 12);
  x.pending.get('new.mp3')('blob:new'); await request;
  assert.equal(x.ctx.readNowPlaying().id, 'new');
});
