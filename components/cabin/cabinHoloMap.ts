/**
 * ホログラム地図 (スマホの「超軽量（シネマ版）」だけ)。
 *   地図の画像 (タイル) を使わず、国土地理院ベクトルタイルから作った線のデータ (public/cabin/map/holo-v1.bin・約 550KB) を
 *   斜め上から見た 3D 風に 2D キャンバスで描く。データは最初に 1 回読むだけで、走ってもメモリが増えない (画像の地図は走るほど溜まって iPhone が落ちていた)。
 *   道 = 光る線 / 建物 = 高さのある光の枠 / 目的地 = 光の柱。1 秒 30 コマまで・演出中や裏にいる間は描かない・止まって 30 秒たったら 1 秒 1 回。
 *   出典: 国土地理院ベクトルタイル (画面の隅に表示)。
 */
import type { LL } from "@/lib/cabinGeo";

export const HOLO_MAP_BIN = "/cabin/map/holo-v1.bin?v=1";
const ORD = ["water", "bld", "r2", "r1", "r0", "hw", "rail", "bldH"] as const;
type Poly = { a: Int16Array; b: [number, number, number, number] };
type Bld = Poly & { h: number };
type MapData = Record<(typeof ORD)[number], Poly[]> & { blds: Bld[] };
let DATA: Promise<MapData | null> | null = null;

/** 緯度経度 → Crane Nest を原点にしたメートル (x = 東、y = 南)。データを作ったときと同じ式 */
const O0 = 34.383, O1 = 135.3226, RE = 6378137, CX = Math.cos((O0 * Math.PI) / 180);
const toM = (ll: LL): [number, number] => [((ll[1] - O1) * Math.PI / 180) * RE * CX, -((ll[0] - O0) * Math.PI / 180) * RE];

function load(): Promise<MapData | null> {
  if (DATA) return DATA;
  DATA = fetch(HOLO_MAP_BIN).then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(r.status))).then((buf) => {
    const dv = new DataView(buf); let o = 4; const M = {} as MapData;
    for (const k of ORD) {
      if (o + 4 > dv.byteLength) { M[k] = []; continue; }
      const n = dv.getUint32(o, true); o += 4; const L: Poly[] = [];
      for (let i = 0; i < n; i++) {
        const m = dv.getUint16(o, true); o += 2; const a = new Int16Array(m * 2); let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
        for (let j = 0; j < m * 2; j += 2) { const x = dv.getInt16(o, true), y = dv.getInt16(o + 2, true); o += 4; a[j] = x; a[j + 1] = y; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
        L.push({ a, b: [x0, y0, x1, y1] });
      }
      M[k] = L;
    }
    // 建物の高さ (データに高さは無いので、広さから決める。高層の建物は高く)
    const bl: Bld[] = []; const add = (L: Poly[], hi: boolean) => { for (const p of L) { const a = p.a; let ar = 0; for (let j = 0; j < a.length - 2; j += 2) ar += a[j] * a[j + 3] - a[j + 2] * a[j + 1]; ar = Math.abs(ar) / 2; bl.push({ ...p, h: hi ? 90 : ar < 150 ? 6 : ar < 600 ? 9 : ar < 2000 ? 14 : 18 }); } };
    add(M.bld, false); add(M.bldH, true); M.blds = bl;
    return M;
  }).catch(() => { DATA = null; return null; });
  return DATA;
}

export type HoloMarks = { home?: LL | null; homeLabel?: string; place?: LL | null; placeLabel?: string; dest?: LL | null; destLabel?: string; pois?: { ll: LL; label: string }[] };
export type HoloMap = { route(pts: LL[]): void; car(ll: LL): void; done(ll: LL | null, idx: number): void; marks(m: HoloMarks): void; destroy(): void };

export function createHoloMap(host: HTMLElement, opt: { anchor?: Element | null; idle?: () => boolean } = {}): HoloMap {
  const cv = document.createElement("canvas"); cv.className = "holoMapCv";
  cv.style.cssText = "position:absolute;inset:0;width:100%;height:100%;pointer-events:none;z-index:0";
  if (opt.anchor && opt.anchor.parentNode === host) host.insertBefore(cv, opt.anchor.nextSibling); else host.insertBefore(cv, host.firstChild);
  const at = document.createElement("div"); at.className = "holoMapAttr"; at.textContent = "出典：国土地理院ベクトルタイル";
  at.style.cssText = "position:absolute;right:8px;bottom:4px;font:9px -apple-system,sans-serif;color:rgba(230,246,255,.4);pointer-events:none;z-index:1";
  cv.after(at);
  const g = cv.getContext("2d")!;
  let M: MapData | null = null; void load().then((d) => { M = d; });
  let RT: [number, number][] = [], doneI = 0, doneP: [number, number] | null = null, mk: HoloMarks = {};
  let car: [number, number] | null = null, carAt = 0, moveAt = 0, kmh = 0, hd = 0;
  const cam = { x: 0, y: 0, r: 0, z: 1 }; let camInit = false;
  let raf = 0, last = 0, dead = false, CW = 0, CH = 0, DPR = 1;
  const bl = document.createElement("canvas"), blg = bl.getContext("2d")!;

  function size(): boolean {
    const w = host.clientWidth, h = host.clientHeight; if (!w || !h) return false;
    // スマホ (運転手のスマホの中で動かすとき) は画素を 1 倍に (描く量が 1/4 になる。線の地図なので見た目はほぼ同じ)
    DPR = (window as any).__CAB_LITE ? 1 : Math.min(2, window.devicePixelRatio || 1);
    if (w !== CW || h !== CH || cv.width !== Math.round(w * DPR)) { CW = w; CH = h; cv.width = Math.round(w * DPR); cv.height = Math.round(h * DPR); bl.width = cv.width >> 2; bl.height = cv.height >> 2; }
    return true;
  }

  let glow = true;
  function frame(now: number) {
    raf = requestAnimationFrame(frame);
    const W = window as any; if (dead || W.__CAB_BG || document.hidden) return;
    const idle = (opt.idle && opt.idle()) || (moveAt && now - moveAt > 30000);
    // スマホは 1 秒 15 コマ (前は 30)。重くて「カクついたので演出を休む」見張りが働き、演出が出なくなるのを防ぐ
    // スマホが重くなって「冷ます」中 (__CAB_COOL: 1 秒 10 コマを切った) → 1 秒 4 コマ・光のにじみ無しで描いて、iPhone の熱とメモリを下げる (落ちる前に軽くする)
    const cool = !!W.__CAB_LITE && Date.now() < Math.max(Number(W.__CAB_COOL) || 0, Number(W.__CAB_CALM) || 0);
    if (now - last < (idle ? 1000 : cool ? 250 : W.__CAB_LITE ? 66 : 33)) return; last = now; glow = !cool;
    if (!size()) return;
    // カメラ: 車について行く・進む向きを上に・速いときは少し引く
    const tgt = car ?? (RT.length ? RT[0] : mk.home ? toM(mk.home) : [0, 0]);
    if (!camInit) { cam.x = tgt[0]; cam.y = tgt[1]; cam.r = -hd; camInit = true; }
    cam.x += (tgt[0] - cam.x) * 0.15; cam.y += (tgt[1] - cam.y) * 0.15;
    let dr = -hd - cam.r; dr = Math.atan2(Math.sin(dr), Math.cos(dr)); cam.r += dr * 0.06;
    const zt = kmh > 70 ? 1.45 : kmh > 40 ? 1.15 : 1; cam.z += (zt - cam.z) * 0.03;
    draw(now / 1000);
  }

  function draw(t: number) {
    g.setTransform(DPR, 0, 0, DPR, 0, 0);
    const bg = g.createLinearGradient(0, 0, 0, CH); bg.addColorStop(0, "#000207"); bg.addColorStop(0.35, "#03101e"); bg.addColorStop(1, "#02070f"); g.fillStyle = bg; g.fillRect(0, 0, CW, CH);
    const zf = cam.z, HC = 300 * zf, BK = 330 * zf, A = 0.62, sa = Math.sin(A), ca = Math.cos(A), F = Math.max(CH, CW * 1.2) * 1.05, c = Math.cos(cam.r), s = Math.sin(cam.r);
    const car0 = -F * (-HC * ca + BK * sa) / (HC * sa + BK * ca), OY = CH * 0.68 - car0;
    const PJ = (x: number, y: number, h: number): [number, number] | null => { const dx = x - cam.x, dy = y - cam.y, X = dx * c - dy * s, Yf = -(dx * s + dy * c) + BK, dep = (HC - h) * sa + Yf * ca; if (dep < 30) return null; const ver = (h - HC) * ca + Yf * sa; return [CW / 2 + (F * X) / dep, OY - (F * ver) / dep]; };
    const R = 2600 * zf, bx0 = cam.x - R, bx1 = cam.x + R, by0 = cam.y - R, by1 = cam.y + R;
    const vis = (b: number[]) => !(b[2] < bx0 || b[0] > bx1 || b[3] < by0 || b[1] > by1);
    const path = (L: Poly[] | undefined, h: number, close: boolean) => { if (!L) return; for (const p of L) { if (!vis(p.b)) continue; const a = p.a; let pen = false; for (let j = 0; j < a.length; j += 2) { const q = PJ(a[j], a[j + 1], h); if (!q) { pen = false; continue; } if (pen) g.lineTo(q[0], q[1]); else { g.moveTo(q[0], q[1]); pen = true; } } if (close && pen) g.closePath(); } };
    const line = (P: [number, number][], from: number, start: [number, number] | null) => { g.beginPath(); let pen = false; if (start) { const q = PJ(start[0], start[1], 0); if (q) { g.moveTo(q[0], q[1]); pen = true; } } for (let i = from; i < P.length; i++) { const q = PJ(P[i][0], P[i][1], 0); if (!q) { pen = false; continue; } if (pen) g.lineTo(q[0], q[1]); else { g.moveTo(q[0], q[1]); pen = true; } } };
    // 地面のグリッド (200 m ごと)
    g.strokeStyle = "rgba(95,227,255,.07)"; g.lineWidth = 1; g.beginPath(); const G0 = 200, gx = Math.floor(cam.x / G0) * G0, gy = Math.floor(cam.y / G0) * G0;
    for (let i = -12; i <= 12; i++) for (const [ax, ay, bx, by] of [[gx + i * G0, gy - 2400, gx + i * G0, gy + 2400], [gx - 2400, gy + i * G0, gx + 2400, gy + i * G0]]) { let pen = false; for (let k = 0; k <= 24; k++) { const q = PJ(ax + ((bx - ax) * k) / 24, ay + ((by - ay) * k) / 24, 0); if (!q) { pen = false; continue; } if (pen) g.lineTo(q[0], q[1]); else g.moveTo(q[0], q[1]); pen = true; } }
    g.stroke();
    if (M) {
      g.beginPath(); path(M.water, 0, true); g.fillStyle = "rgba(10,60,90,.45)"; g.fill(); g.strokeStyle = "rgba(95,227,255,.35)"; g.lineWidth = 1; g.stroke();
      g.globalCompositeOperation = "lighter"; g.lineCap = "round"; g.lineJoin = "round";
      ([["r2", "rgba(70,150,200,.32)", 0.9], ["r1", "rgba(95,200,255,.5)", 1.5], ["r0", "rgba(140,230,255,.75)", 2.2], ["hw", "rgba(255,170,70,.8)", 2.8]] as const).forEach(([k, col, w]) => { g.beginPath(); path(M![k], 0, false); g.strokeStyle = col; g.lineWidth = w; g.stroke(); });
      g.beginPath(); path(M.rail, 0, false); g.strokeStyle = "rgba(220,235,255,.45)"; g.lineWidth = 1.2; g.setLineDash([4, 4]); g.stroke(); g.setLineDash([]);
      // 建物 (高さのある光の枠。近いものだけ)
      const NB = ((window as any).__CAB_LITE ? 700 : 1100) * zf; /* 建物はスマホでは近くだけ */ g.beginPath(); const tops = new Path2D();
      for (const B of M.blds) { const b = B.b; if (b[2] < cam.x - NB || b[0] > cam.x + NB || b[3] < cam.y - NB || b[1] > cam.y + NB) continue; const a = B.a; let ok = true, pen = false;
        for (let j = 0; j < a.length; j += 2) { const p0 = PJ(a[j], a[j + 1], 0), p1 = PJ(a[j], a[j + 1], B.h); if (!p0 || !p1) { ok = false; break; } g.moveTo(p0[0], p0[1]); g.lineTo(p1[0], p1[1]); if (pen) tops.lineTo(p1[0], p1[1]); else tops.moveTo(p1[0], p1[1]); pen = true; }
        if (ok && pen) tops.closePath(); }
      g.strokeStyle = "rgba(95,227,255,.16)"; g.lineWidth = 0.7; g.stroke(); g.fillStyle = "rgba(95,227,255,.06)"; g.fill(tops); g.strokeStyle = "rgba(150,235,255,.38)"; g.lineWidth = 0.8; g.stroke(tops);
    } else g.globalCompositeOperation = "lighter";
    // ルート: 走ったところは暗く、これからのところは太く光らせて、白い光を流す
    if (RT.length > 1) {
      if (doneI > 0) { g.beginPath(); let pen = false; for (let i = 0; i < Math.min(doneI, RT.length); i++) { const q = PJ(RT[i][0], RT[i][1], 0); if (!q) { pen = false; continue; } if (pen) g.lineTo(q[0], q[1]); else { g.moveTo(q[0], q[1]); pen = true; } } if (doneP) { const q = PJ(doneP[0], doneP[1], 0); if (q) g.lineTo(q[0], q[1]); } g.strokeStyle = "rgba(60,110,140,.55)"; g.lineWidth = 3; g.stroke(); }
      line(RT, Math.max(0, doneI), doneP);
      g.strokeStyle = "rgba(95,227,255,.25)"; g.lineWidth = 14; g.stroke(); g.strokeStyle = "rgba(150,240,255,1)"; g.lineWidth = 3.5; g.stroke();
      g.strokeStyle = "rgba(255,255,255,.9)"; g.lineWidth = 2; g.setLineDash([2, 26]); g.lineDashOffset = -t * 60; g.stroke(); g.setLineDash([]);
    }
    // 光の柱 (目的地 = オレンジ / お宿 = 緑 / 乗る・降りる場所 = 水色)
    g.font = "600 11px ui-monospace,Menlo,monospace"; g.textAlign = "center";
    const pillar = (ll: LL | null | undefined, rgb: string, hgt: number, lab?: string) => { if (!ll) return; const m = toM(ll), q0 = PJ(m[0], m[1], 0), q1 = PJ(m[0], m[1], hgt); if (!q0 || !q1) return; const gr = g.createLinearGradient(q0[0], q0[1], q1[0], q1[1]); gr.addColorStop(0, `rgba(${rgb},.9)`); gr.addColorStop(1, `rgba(${rgb},0)`); g.strokeStyle = gr; g.lineWidth = 9; g.beginPath(); g.moveTo(q0[0], q0[1]); g.lineTo(q1[0], q1[1]); g.stroke(); g.lineWidth = 2.5; g.stroke(); if (lab) { g.fillStyle = `rgb(${rgb})`; g.fillText(lab, q1[0], q1[1] - 6); } };
    pillar(mk.home, "120,255,180", 80, mk.homeLabel);
    if (mk.place && (!mk.dest || Math.abs(mk.place[0] - mk.dest[0]) + Math.abs(mk.place[1] - mk.dest[1]) > 1e-4)) pillar(mk.place, "95,227,255", 70, mk.placeLabel);
    pillar(mk.dest, "255,179,71", 160, mk.destLabel);
    (mk.pois ?? []).forEach((p) => { const m = toM(p.ll), q = PJ(m[0], m[1], 0); if (!q) return; g.fillStyle = "rgba(255,255,255,.85)"; g.beginPath(); g.arc(q[0], q[1], 3, 0, 7); g.fill(); g.fillStyle = "rgba(200,240,255,.85)"; g.font = "500 10px -apple-system,sans-serif"; g.fillText(p.label, q[0], q[1] - 8); });
    // 車 (地面に広がる輪 + 光る矢印)
    if (car) { const cq = PJ(car[0], car[1], 0); if (cq) { const pr = (t % 1.6) / 1.6; g.strokeStyle = `rgba(95,227,255,${0.7 * (1 - pr)})`; g.lineWidth = 2; for (let k = 0; k < 2; k++) { const rr = (12 + pr * 60) * (k ? 1.6 : 1); g.beginPath(); g.ellipse(cq[0], cq[1], rr, rr * sa * 0.75, 0, 0, 7); g.stroke(); }
      g.save(); g.translate(cq[0], cq[1]); g.rotate(hd + cam.r); g.scale(1, 0.75); g.fillStyle = "rgba(95,227,255,.35)"; g.beginPath(); g.arc(0, 0, 16, 0, 7); g.fill(); g.fillStyle = "#fff"; g.beginPath(); g.moveTo(0, -15); g.lineTo(10, 10); g.lineTo(0, 5); g.lineTo(-10, 10); g.closePath(); g.fill(); g.restore(); } }
    g.globalCompositeOperation = "source-over";
    // 遠くは霧で消す
    const fog = g.createLinearGradient(0, 0, 0, CH * 0.45); fog.addColorStop(0, "rgba(1,4,10,1)"); fog.addColorStop(0.55, "rgba(2,8,18,.75)"); fog.addColorStop(1, "rgba(2,8,18,0)"); g.fillStyle = fog; g.fillRect(0, 0, CW, CH * 0.45);
    // 光のにじみ (1/4 に縮めて重ねるだけ)
    if (glow && bl.width > 0) { blg.clearRect(0, 0, bl.width, bl.height); blg.drawImage(cv, 0, 0, bl.width, bl.height); g.setTransform(1, 0, 0, 1, 0, 0); g.globalCompositeOperation = "lighter"; g.globalAlpha = 0.4; g.drawImage(bl, 0, 0, cv.width, cv.height); g.globalAlpha = 1; g.globalCompositeOperation = "source-over"; }
  }

  raf = requestAnimationFrame(frame);
  return {
    route(pts) { RT = pts.map(toM); doneI = 0; doneP = null; if (!car && RT.length > 1) { const k = Math.min(RT.length - 1, 3); hd = Math.atan2(RT[k][0] - RT[0][0], -(RT[k][1] - RT[0][1])); } },
    car(ll) {
      const m = toM(ll), now = performance.now();
      if (car) { const dx = m[0] - car[0], dy = m[1] - car[1], d = Math.hypot(dx, dy); if (d > 3) { hd = Math.atan2(dx, -dy); moveAt = now; } if (carAt && now > carAt) kmh = kmh * 0.6 + ((d / ((now - carAt) / 1000)) * 3.6) * 0.4; }
      else moveAt = now;
      car = m; carAt = now;
    },
    done(ll, idx) { doneP = ll ? toM(ll) : null; doneI = Math.max(0, idx); },
    marks(m) { mk = { ...mk, ...m }; },
    destroy() { dead = true; cancelAnimationFrame(raf); cv.width = cv.height = 0; bl.width = bl.height = 0; cv.remove(); at.remove(); },
  };
}
