/* 車内 iPad (/cabin): 声・効果音・部屋の写真・地図の部品を iPad に保存して、2 回目からは通信なし・待ち時間なしで出す。
 * 対象: /cabin/** の静的ファイル と Supabase に上げた部屋の写真 (driver-music/rooms/)。ページ本体や API は保存しない (いつも最新)。
 * 中身を差し替えたら VERSION を上げる。 */
const VERSION = "cabin-static-v10"; // v10: スマホだけのとき、演出の声を HIROSHI DRIVE の音で鳴らす // v9: 衛星リンクにセリフと暗号化の場面を追加 // v7: 演出のページから声・画像を外へ出した (/cabin/air/a/)。ページが軽くなり落ちにくい // v6: ホログラムのページ (/cabin/holo・/cabin/air) と 3D の部品 (three.js) も保存 // v5: 声を元に戻す (聞き取りやすくはスマホでその場で)、BOOST の起動音を選べるように
// v3: 入り方ガイドの声 (外から・スマホの電池切れのとき)

self.addEventListener("install", () => { self.skipWaiting(); });
self.addEventListener("activate", (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k.startsWith("cabin-static-") && k !== VERSION) await caches.delete(k);
    await self.clients.claim();
  })());
});

// ホログラムのページ: ?s=…&q=… が違っても同じ保存を使う。中身は保存したものを出しつつ、裏で新しくする
const isPage = (u) => u.origin === self.location.origin && /^\/cabin\/(holo|air)\/[\w-]+\.html$/.test(u.pathname);
const THREE_CDN = (u) => /^https:\/\/(cdnjs\.cloudflare\.com\/ajax\/libs\/three\.js\/r128\/|cdn\.jsdelivr\.net\/npm\/three@0\.128\.0\/examples\/js\/)/.test(u.href);
const keyOf = (u) => isPage(u) ? u.origin + u.pathname : u.origin + u.pathname + u.search;
const isStatic = (u) =>
  isPage(u) || THREE_CDN(u) ||
  (u.origin === self.location.origin && /^\/cabin\/.+\.(mp3|webp|jpg|png|js|css|json|bin)$/.test(u.pathname)) || // ホログラムの JS (/cabin/holo/holo.js?v=…) もここ
  (u.origin === self.location.origin && /^\/depart\/three\/[\w.-]+\.js$/.test(u.pathname)) || // ✿ スペシャルの演出 (到着の建物・今夜の月) の 3D の部品: 着いたとき電波が弱くても出るように
  /\/storage\/v1\/object\/public\/driver-music\/rooms\//.test(u.pathname);

/* 「この iPad に保存」ボタン: 渡された URL を全部保存 */
self.addEventListener("message", (e) => {
  if (!e.data || e.data.type !== "precache") return;
  const port = e.ports[0];
  e.waitUntil((async () => {
    const cache = await caches.open(VERSION); let done = 0, fail = 0;
    for (const url of e.data.urls) {
      try { const k = keyOf(new URL(url)); if (!(await cache.match(k)) || isPage(new URL(url))) { const r = await fetch(url, { mode: "cors", cache: "no-cache" }); if (r.ok && r.status === 200) await cache.put(k, r); else fail++; } } catch { fail++; }
      done++; port && port.postMessage({ done, total: e.data.urls.length, fail });
    }
  })());
});

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const u = new URL(req.url);
  if (!isStatic(u)) return;
  e.respondWith((async () => {
    const cache = await caches.open(VERSION);
    const key = keyOf(u);
    let res = await cache.match(key);
    if (res && isPage(u)) { e.waitUntil(fetch(u.origin + u.pathname, { cache: "no-cache" }).then((n) => n.ok && n.status === 200 ? cache.put(key, n) : null).catch(() => {})); return res; }
    if (!res) {
      try {
        const net = await fetch(isPage(u) ? u.origin + u.pathname + u.search : req.url, { mode: u.origin === self.location.origin ? "same-origin" : "cors" });
        if (net.ok && net.status === 200) { await cache.put(key, net.clone()); res = net; } else return net;
      } catch (err) { return Response.error(); }
    }
    // 音声の Range リクエスト (iPad の audio 要素) は保存済みの全体から切り出して返す
    const range = req.headers.get("range");
    if (!range) return res;
    const buf = await res.clone().arrayBuffer();
    const m = /bytes=(\d*)-(\d*)/.exec(range);
    const start = m && m[1] ? Number(m[1]) : 0;
    const end = m && m[2] ? Math.min(Number(m[2]), buf.byteLength - 1) : buf.byteLength - 1;
    return new Response(buf.slice(start, end + 1), {
      status: 206,
      headers: { "Content-Type": res.headers.get("Content-Type") || "audio/mpeg", "Content-Range": `bytes ${start}-${end}/${buf.byteLength}`, "Content-Length": String(end - start + 1), "Accept-Ranges": "bytes" },
    });
  })());
});
