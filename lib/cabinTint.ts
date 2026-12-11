// @ts-nocheck
/** 地図の色付け (スマホの軽量モード)。CSS の filter と同じ計算を、地図の画像を読み込んだときに 1 回だけ行う → 見た目は同じで、走行中は毎回計算しない */
/* eslint-disable */
export const cssFx = ((): ((str: string) => (a: Uint8ClampedArray) => void) => {const cl=v=>v<0?0:v>1?1:v;
 const M={grayscale:a=>{const s=1-a;return[.2126+.7874*s,.7152-.7152*s,.0722-.0722*s,.2126-.2126*s,.7152+.2848*s,.0722-.0722*s,.2126-.2126*s,.7152-.7152*s,.0722+.9278*s]},
  sepia:a=>{const s=1-a;return[.393+.607*s,.769-.769*s,.189-.189*s,.349-.349*s,.686+.314*s,.168-.168*s,.272-.272*s,.534-.534*s,.131+.869*s]},
  saturate:s=>[.213+.787*s,.715-.715*s,.072-.072*s,.213-.213*s,.715+.285*s,.072-.072*s,.213-.213*s,.715-.715*s,.072+.928*s],
  "hue-rotate":d=>{const r=d*Math.PI/180,c=Math.cos(r),s=Math.sin(r);return[.213+c*.787-s*.213,.715-c*.715-s*.715,.072-c*.072+s*.928,.213-c*.213+s*.143,.715+c*.285+s*.140,.072-c*.072-s*.283,.213-c*.213-s*.787,.715-c*.715+s*.715,.072+c*.928+s*.072]}};
 const parse=str=>[...str.matchAll(/([a-z-]+)\(([-\d.]+)(deg)?\)/g)].map(m=>[m[1],+m[2]]);
 return (str)=>{const ops=parse(str).map(([f,v])=>[f,v,M[f] ? M[f](v) : null]);return (a)=>{for(let i=0;i<a.length;i+=4){let r=a[i]/255,g=a[i+1]/255,b=a[i+2]/255;
  for(const[f,v,m]of ops){if(f==="invert"){r=v*(1-r)+(1-v)*r;g=v*(1-g)+(1-v)*g;b=v*(1-b)+(1-v)*b}else if(f==="brightness"){r*=v;g*=v;b*=v}else if(f==="contrast"){r=(r-.5)*v+.5;g=(g-.5)*v+.5;b=(b-.5)*v+.5}
   else{const R=m[0]*r+m[1]*g+m[2]*b,G=m[3]*r+m[4]*g+m[5]*b,B=m[6]*r+m[7]*g+m[8]*b;r=R;g=G;b=B}r=cl(r);g=cl(g);b=cl(b)}
  a[i]=r*255;a[i+1]=g*255;a[i+2]=b*255}}}})();

/** app/cabin/cabin.css と同じ値 */
export const TINT = {
  dark: "invert(1) grayscale(.35) hue-rotate(190deg) brightness(.7) contrast(1.9) saturate(2.2)",
  photo: "brightness(.82) saturate(1.15) contrast(1.08)",
  dh: "grayscale(1) brightness(.5) contrast(12) sepia(1) hue-rotate(172deg) saturate(2.6) brightness(.55)",
};
/** 画像を読み込んで色を付けた canvas を返す (失敗したら色なしの画像のまま) */
export function tintTile(url: string, f: string, done: (err: any, el: HTMLElement) => void, signal?: AbortSignal): HTMLCanvasElement {
  const cv = document.createElement("canvas"); cv.width = cv.height = 256; const g = cv.getContext("2d", { willReadFrequently: true } as any) as CanvasRenderingContext2D;
  const im = new Image(); if (!url.startsWith("blob:")) im.crossOrigin = "anonymous";
  let finished = false;
  const cleanup = () => { signal?.removeEventListener("abort", cancel); im.onload = null; im.onerror = null; if (url.startsWith("blob:")) URL.revokeObjectURL(url); };
  const cancel = () => { if (finished) return; finished = true; cleanup(); im.src = ""; };
  im.onload = () => { if (finished) return; finished = true; try { g.drawImage(im, 0, 0, 256, 256); const d = g.getImageData(0, 0, 256, 256); cssFx(f)(d.data); g.putImageData(d, 0, 0); } catch { /* 色なし */ } cleanup(); done(null, cv); };
  im.onerror = (e) => { if (finished) return; finished = true; cleanup(); done(e, cv); };
  if (signal?.aborted) cancel(); else { signal?.addEventListener("abort", cancel, { once: true }); im.src = url; }
  return cv;
}

/* ================= スマホの地図タイル: 落ちにくくする =================
   iPhone だけで送迎しているとき、地図のタイルは 1 枚ずつ canvas に色を塗っている。それが
     ・演出が終わった直後に数十枚まとめて走る (6 万 5 千点 × 数十枚の計算が一気に来る) → 落ちる・固まる
     ・画面の外に出た canvas のメモリを手放していない → 長く走るほどたまる (帰り道で止まる)
   の元になっていたので:
     ① 塗り終えたタイルはこのスマホに保存して、次からは塗らずに画像のまま出す (同じ道を何度も走るので、2 回目からは計算なし)
     ② 塗る作業は 1 枚ずつ順番に (まとめて来ても画面が固まらない)
     ③ 画面の外に出たタイルは、その場でメモリを手放す (canvas を 0×0 にする) */
let TDB: Promise<IDBDatabase | null> | null = null;
const TINT_MAX = 6000; // これより多くなったら、開いたときに一度空にする (1 枚 約 20 KB)
const tdb = (): Promise<IDBDatabase | null> => (TDB ??= new Promise((ok) => {
  try {
    const r = indexedDB.open("cabinTint", 1);
    r.onupgradeneeded = () => r.result.createObjectStore("t");
    r.onerror = () => ok(null);
    r.onsuccess = () => { const db = r.result; try { const q = db.transaction("t").objectStore("t").count(); q.onsuccess = () => { if (q.result > TINT_MAX) { try { db.transaction("t", "readwrite").objectStore("t").clear(); } catch {} } ok(db); }; q.onerror = () => ok(db); } catch { ok(db); } };
  } catch { ok(null); }
}));
const tintGet = async (k: string): Promise<Blob | null> => { const db = await tdb(); if (!db) return null; return new Promise((ok) => { try { const q = db.transaction("t").objectStore("t").get(k); q.onsuccess = () => ok(q.result || null); q.onerror = () => ok(null); } catch { ok(null); } }); };
const tintPut = async (k: string, v: Blob) => { const db = await tdb(); if (!db) return; try { db.transaction("t", "readwrite").objectStore("t").put(v, k); } catch {} };
const fKey = (f: string) => { let h = 0; for (let i = 0; i < f.length; i++) h = (h * 31 + f.charCodeAt(i)) | 0; return (h >>> 0).toString(36); };

const jobs: (() => void)[] = []; let jobOn = false;
const pump = () => { if (jobOn) return; const j = jobs.shift(); if (!j) return; jobOn = true; j(); };
const jobDone = () => { jobOn = false; setTimeout(pump, 0); };

/** 画面の外に出たタイル: canvas と画像のメモリをその場で手放す */
export function releaseTile(el: any) {
  try {
    const list = el?.tagName === "CANVAS" ? [el] : Array.from(el?.querySelectorAll?.("canvas") ?? []);
    list.forEach((c: any) => { c.width = 0; c.height = 0; });
    Array.from(el?.querySelectorAll?.("img") ?? []).forEach((im: any) => { im.onload = im.onerror = null; im.removeAttribute("src"); });
  } catch {}
}
/** 今この画面にある地図タイルの canvas の枚数 (記録用) */
export const tileCanvasCount = () => { try { return document.querySelectorAll(".leaflet-tile canvas, canvas.leaflet-tile").length; } catch { return 0; } };

/**
 * スマホ用の地図タイル。保存済みならそのまま画像で、なければ色を塗って (1 枚ずつ) 保存する。
 *   raw = 色を塗る前の画像がこのスマホに保存されていれば返す (無ければ url から読む)
 *   signal = タイルが画面の外に出たら abort する (作業をやめて、メモリを手放す)
 */
export function phoneTile(url: string, f: string, done: (err: any, el: HTMLElement) => void, signal?: AbortSignal, raw?: () => Promise<Blob | null>): HTMLDivElement {
  const box = document.createElement("div"); box.style.cssText = "width:100%;height:100%";
  const key = fKey(f) + "|" + url, fit = "width:100%;height:100%;display:block";
  let dead = !!signal?.aborted, running = false;
  signal?.addEventListener("abort", () => { dead = true; if (running) { running = false; jobDone(); } releaseTile(box); }, { once: true });
  const paint = () => {
    jobs.push(async () => {
      if (dead) { jobDone(); return; }
      running = true;
      let src = url;
      try { const b = raw ? await raw() : null; if (b) src = URL.createObjectURL(b); } catch {}
      if (dead) { if (src !== url) URL.revokeObjectURL(src); return; } // abort のときに jobDone 済み
      const cv = tintTile(src, f, (e) => {
        if (running) { running = false; jobDone(); }
        if (dead) { cv.width = 0; cv.height = 0; return; }
        done(e, box);
        if (!e) setTimeout(() => { if (dead || !cv.width) return; try { cv.toBlob((b) => { if (b) void tintPut(key, b); }, "image/jpeg", 0.9); } catch {} }, 600);
      }, signal);
      cv.style.cssText = fit; box.appendChild(cv);
    });
    pump();
  };
  void (async () => {
    const hit = await tintGet(key).catch(() => null);
    if (dead) return;
    if (!hit) { paint(); return; }
    const im = new Image(), u = URL.createObjectURL(hit);
    im.decoding = "async"; im.alt = ""; im.style.cssText = fit;
    im.onload = () => { URL.revokeObjectURL(u); if (!dead) done(null, box); };
    im.onerror = () => { URL.revokeObjectURL(u); im.remove(); if (!dead) paint(); };
    im.src = u; box.appendChild(im);
  })();
  return box;
}
