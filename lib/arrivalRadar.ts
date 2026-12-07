/**
 * ARRIVAL RADAR (到着レーダー): ゲストの飛行機が関空に近づいてくる様子を、立体の地球儀とレーダーで映す。
 *   遠いうち: 点で描いた地球儀 (オリジナルのデザイン) の上に、出発地 → 関空 の大圏航路と飛行機
 *   近づくと (約 600 km から): 地球儀がゆっくり関空へズーム → 140 km から関空中心のレーダー (距離の輪・走査線・滑走路・海岸線)
 *   着陸: TOUCHDOWN の光 → ASTRAEA の声 → お出迎えのチェックリスト (着陸・通知・ゲストが出てくる目安)。
 *   ※ 着陸しても部屋のシステム (エアコンなど) は動かさない (部屋の準備は今までどおり乗車のとき)
 *   2D の canvas だけ (WebGL なし)・30 コマ・画質 1.75 倍まで。お父さんのスマホでも軽い
 *   データ: update() に位置 (緯度経度・高度・速度) を渡す。デモは simulate() が作る
 */
import { flightName, routeOf } from "@/lib/flightNames";
type LL = [number, number]; // [lat, lon]
export interface RadarPos { ll: LL; altFt: number; gsKt: number; at?: number; /** 上昇・降下の速さ (ft/分。ADS-B の baro_rate) */ vs?: number; /** 進む向き (度。ADS-B の track)。あれば機首はこの向き */ trk?: number }
export interface ArrivalRadarOpts {
  flight: string; airline?: string; from: { code: string; name: string; ll: LL }; terminal?: string | null;
  lang?: "ja" | "zh"; voice?: (key: string) => Promise<void> | void;
  /** 点の地球儀のデータ (dots.json: g = 全体, e = 東アジアの細かい点) と海岸線 (coast.json) */
  geo: { g: string; e: string; coast: string[] };
  exitMin?: number;
  /** 使っている滑走路 (ADS-B のまわりの飛行機や風から)。なければ 24 */
  rwy?: Rwy | null;
  /** 実データの追跡: 残り距離は関空までの直線距離、機首は ADS-B の向き (予想の道すじは使わない) */
  live?: boolean;
  /** 便の出発地・行き先 (hexdb.io の "RCTP-RJBB" の形) */
  route?: string | null;
  /** 画面いっぱいではなく、この箱の中に出す (例: 車内 iPad の右下の枠)。箱は position:relative に */
  host?: HTMLElement | null;
}
export const KIX: LL = [34.4347, 135.2441];
const RWY_HDG = 58; // 06/24 (度)
const R_EARTH = 6371;
const rad = (d: number) => (d * Math.PI) / 180, deg = (r: number) => (r * 180) / Math.PI;
const dec = (b64: string) => { const s = atob(b64), u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); const a = new Int16Array(u.buffer), f = new Float32Array(a.length); for (let i = 0; i < a.length; i++) f[i] = a[i] / 100; return f; };
const vec = ([la, lo]: LL) => { const a = rad(la), b = rad(lo); return [Math.cos(a) * Math.cos(b), Math.cos(a) * Math.sin(b), Math.sin(a)]; };
const unvec = (v: number[]): LL => [deg(Math.asin(Math.max(-1, Math.min(1, v[2])))), deg(Math.atan2(v[1], v[0]))];
export function gcDist(a: LL, b: LL) { const u = vec(a), v = vec(b); return R_EARTH * Math.acos(Math.max(-1, Math.min(1, u[0] * v[0] + u[1] * v[1] + u[2] * v[2]))); }
function slerp(a: LL, b: LL, t: number): LL { const u = vec(a), v = vec(b), d = Math.acos(Math.max(-1, Math.min(1, u[0] * v[0] + u[1] * v[1] + u[2] * v[2]))); if (d < 1e-9) return a; const s = Math.sin(d), k0 = Math.sin((1 - t) * d) / s, k1 = Math.sin(t * d) / s; return unvec([u[0] * k0 + v[0] * k1, u[1] * k0 + v[1] * k1, u[2] * k0 + v[2] * k1]); }
function dest(p: LL, brg: number, km: number): LL { const d = km / R_EARTH, a = rad(p[0]), b = rad(p[1]), t = rad(brg); const la = Math.asin(Math.sin(a) * Math.cos(d) + Math.cos(a) * Math.sin(d) * Math.cos(t)); const lo = b + Math.atan2(Math.sin(t) * Math.sin(d) * Math.cos(a), Math.cos(d) - Math.sin(a) * Math.sin(la)); return [deg(la), deg(lo)]; }
function bearing(a: LL, b: LL) { const p1 = rad(a[0]), p2 = rad(b[0]), dl = rad(b[1] - a[1]); return (deg(Math.atan2(Math.sin(dl) * Math.cos(p2), Math.cos(p1) * Math.sin(p2) - Math.sin(p1) * Math.cos(p2) * Math.cos(dl))) + 360) % 360; }
/** 最終進入の入口: 出発地の側の滑走路の延長線上、関空から 40 km (西・南から来る便 = 滑走路 06 / 東・北から = 24) */
export type Rwy = "06" | "24";
const norm180 = (a: number) => ((a + 540) % 360) - 180;
/** 着陸の向き (度): 滑走路 24 = 南西向きに降りる (北東から進入) / 06 = 北東向き (南西から進入) */
export const landHdg = (r: Rwy) => (r === "24" ? RWY_HDG + 180 : RWY_HDG);
/** 使っている滑走路を、関空の近くを低く飛ぶ・地上を走る飛行機の向きから判断する (多数決)。わからなければ null */
export function detectRunway(list: { ll: LL; altFt: number | "ground"; gsKt: number; trk: number }[]): Rwy | null {
  let a = 0, b = 0;
  for (const t of list) { if (gcDist(t.ll, KIX) > 25) continue; const low = t.altFt === "ground" ? t.gsKt > 60 : t.altFt < 4000; if (!low) continue;
    if (Math.abs(norm180(t.trk - 238)) < 30) a++; else if (Math.abs(norm180(t.trk - 58)) < 30) b++; }
  return a > b ? "24" : b > a ? "06" : null;
}
/** 関空への進入の道すじ: 遠く → (場周の道: 風下・基本) → 最終進入の入口 (FAF・18 km) → 滑走路。
 *  ほぼ真後ろから来るときはまっすぐ、横から来るときは基本 (base) から、反対側から来るときは風下 (downwind) を回る */
export function approach(from: LL, rwy: Rwy) {
  const lh = landHdg(rwy), out = (lh + 180) % 360, faf = dest(KIX, out, 18);
  const rel = norm180(bearing(KIX, from) - out), side = rel >= 0 ? 1 : -1, perp = out + 90 * side;
  const way: LL[] = Math.abs(rel) < 35 ? [dest(KIX, out, 38)] : Math.abs(rel) <= 100 ? [dest(faf, perp, 12)] : [dest(dest(KIX, lh, 8), perp, 12), dest(faf, perp, 12)];
  const legs: LL[] = [from, ...way, faf, KIX], pts: LL[] = [from];
  legs.slice(1).forEach((b, i) => { const a = legs[i], n = i === 0 ? 140 : 14; for (let k = 1; k <= n; k++) pts.push(slerp(a, b, k / n)); });
  const cum = [0]; for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + gcDist(pts[i - 1], pts[i]));
  return { pts, cum, total: cum[cum.length - 1], faf, rwy, lh, way };
}
/** 道すじの上の、出発から dist km の地点 */
export function along(ap: ReturnType<typeof approach>, dist: number): LL {
  const { pts, cum } = ap; if (dist <= 0) return pts[0]; if (dist >= cum[cum.length - 1]) return pts[pts.length - 1];
  let i = 1; while (cum[i] < dist) i++; const u = (dist - cum[i - 1]) / Math.max(1e-6, cum[i] - cum[i - 1]); return slerp(pts[i - 1], pts[i], u);
}

const T = {
  ja: { on: "到着レーダー起動。ゲストの便を追跡します", descent: "ゲストの便が関西への降下を開始しました", final: "最終進入。着陸まで2分", landed: "{f}、着陸を確認。ゲストのお出迎え準備に入ります", dist: "残り距離", alt: "高度", gs: "速度", eta: "着陸まで", touch: "着陸", seq: "お出迎えシーケンス", dad: "お父さんへ通知", out: "ゲストが出てくる目安 {t}", land: "着陸 {t}", arr: "到着" },
  zh: { on: "到达雷达启动，正在追踪客人的航班", descent: "客人的航班开始下降，前往关西", final: "最后进近，2分钟后着陆", landed: "{f} 已确认着陆，开始迎接客人的准备", dist: "剩余距离", alt: "高度", gs: "速度", eta: "距离着陆", touch: "着陆", seq: "迎接程序", dad: "已通知司机", out: "客人出来大约 {t}", land: "着陆 {t}", arr: "到达" },
};

const CSS = `
.ar{position:fixed;inset:0;container-type:size;z-index:2147483600;background:#02060c;color:#e8f8ff;font-family:-apple-system,"Hiragino Sans","PingFang SC",sans-serif;overflow:hidden;--c:#6fe0ff;--c3:rgba(111,224,255,.28);--a:#ffad4a;--ok:#7dffc4;--d:"Rajdhani",ui-monospace,Menlo,monospace}
.ar canvas{position:absolute;inset:0;width:100%;height:100%;display:block;z-index:2}
.ar .ar-pn{position:absolute;background:linear-gradient(180deg,rgba(18,46,66,.78),rgba(6,16,26,.86));border:1px solid var(--c3);box-shadow:inset 0 1px 0 rgba(190,245,255,.16),0 18px 40px rgba(0,0,0,.5);backdrop-filter:none}
.ar .ar-pn:before,.ar .ar-pn:after{content:"";position:absolute;width:8px;height:8px;border:1.5px solid var(--c)}.ar .ar-pn:before{left:-1px;top:-1px;border-right:0;border-bottom:0}.ar .ar-pn:after{right:-1px;bottom:-1px;border-left:0;border-top:0}
.ar .ar-hd{font:600 10px var(--d);letter-spacing:.26em;color:var(--c);padding:6px 10px;border-bottom:1px solid rgba(111,224,255,.1);display:flex;justify-content:space-between}.ar .ar-hd i{font-style:normal;color:rgba(232,248,255,.4)}
.ar .ar-top{left:50%;top:calc(env(safe-area-inset-top,0px) + 14px);transform:translateX(-50%);display:flex;align-items:center;gap:12px;padding:7px 16px 7px 12px;border:1.5px solid var(--c);border-radius:3px;background:rgba(6,20,30,.85);white-space:nowrap;box-shadow:0 0 22px rgba(111,224,255,.25)}
.ar .ar-top b{font:600 15px var(--d);letter-spacing:.22em}.ar .ar-top em{font:600 11px var(--d);font-style:normal;letter-spacing:.2em;padding:2px 8px;border:1px solid var(--c);color:var(--c)}
.ar .ar-top .ar-dot{width:8px;height:8px;border-radius:50%;background:#ff4d5e;box-shadow:0 0 10px #ff4d5e;animation:arBl 1s steps(2) infinite}@keyframes arBl{50%{opacity:.2}}
.ar.landed .ar-top{border-color:var(--ok);box-shadow:0 0 22px rgba(125,255,196,.35)}.ar.landed .ar-top em{border-color:var(--ok);color:var(--ok)}
.ar .ar-fl{left:calc(env(safe-area-inset-left,0px) + 16px);top:calc(env(safe-area-inset-top,0px) + 70px);width:min(30cqw,250px)}
.ar .ar-fl .ar-no{padding:8px 12px 0;font:600 30px/1 var(--d);letter-spacing:.06em}.ar .ar-fl .ar-al{padding:2px 12px 0;font-size:11px;color:rgba(232,248,255,.55)}
.ar .ar-fl .ar-rt{display:flex;align-items:center;gap:8px;padding:8px 12px 10px;font:600 18px var(--d);letter-spacing:.1em}.ar .ar-fl .ar-rt s{flex:1;height:1px;background:linear-gradient(90deg,var(--c),rgba(111,224,255,.1));position:relative}.ar .ar-fl .ar-rt s:after{content:"✈";position:absolute;right:-4px;top:-9px;font-size:12px;color:var(--c)}
.ar .ar-fl .ar-rt small{display:block;font:500 10px -apple-system,sans-serif;letter-spacing:0;color:rgba(232,248,255,.5)}
.ar .ar-tm{right:calc(env(safe-area-inset-right,0px) + 16px);top:calc(env(safe-area-inset-top,0px) + 70px);width:min(30cqw,250px)}
.ar .ar-tm .ar-r{display:flex;justify-content:space-between;align-items:baseline;padding:5px 12px;border-bottom:1px solid rgba(255,255,255,.04)}.ar .ar-tm .ar-r span{font-size:11px;color:rgba(232,248,255,.55)}.ar .ar-tm .ar-r b{font:500 22px var(--d);letter-spacing:.04em}.ar .ar-tm .ar-r b small{font-size:11px;margin-left:3px;color:rgba(232,248,255,.5)}
.ar .ar-tm .ar-eta b{font-size:30px;color:var(--a);text-shadow:0 0 14px rgba(255,173,74,.45)}
.ar .ar-bt{left:50%;bottom:calc(env(safe-area-inset-bottom,0px) + 16px);transform:translateX(-50%);width:min(92cqw,620px);padding:8px 14px 10px}
.ar .ar-bar{position:relative;height:3px;background:rgba(255,255,255,.08);margin:10px 4px 6px}.ar .ar-bar s{position:absolute;inset:0 auto 0 0;background:linear-gradient(90deg,rgba(111,224,255,.3),var(--c));box-shadow:0 0 10px var(--c)}.ar .ar-bar i{position:absolute;top:-9px;font-style:normal;font-size:14px;color:#fff;transform:translateX(-50%) rotate(45deg);text-shadow:0 0 8px var(--c)}
.ar .ar-lbl{display:flex;justify-content:space-between;font:600 11px var(--d);letter-spacing:.2em;color:rgba(232,248,255,.6)}
.ar .ar-sub{min-height:1.4em;margin-top:4px;font-size:13px;line-height:1.5;text-align:center;color:#dff6ff}.ar .ar-sub b{font:600 10px var(--d);letter-spacing:.24em;color:var(--c);margin-right:8px}
.ar .ar-td{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;pointer-events:none;opacity:0;transition:opacity .5s}
.ar .ar-td.on{opacity:1}.ar .ar-td h1{margin:0;font:600 clamp(36px,9cqw,84px)/1 var(--d);letter-spacing:.3em;color:var(--ok);text-shadow:0 0 30px rgba(125,255,196,.7);transform:scale(1.4);transition:transform .9s cubic-bezier(.2,.8,.2,1)}.ar .ar-td.on h1{transform:none}
.ar .ar-td p{margin:10px 0 0;font:600 14px var(--d);letter-spacing:.3em;color:rgba(232,248,255,.75)}
.ar .ar-seq{right:calc(env(safe-area-inset-right,0px) + 16px);top:calc(env(safe-area-inset-top,0px) + 70px);width:min(36cqw,300px);opacity:0;transform:translateX(30px);transition:opacity .5s,transform .7s cubic-bezier(.2,.8,.2,1)}
.ar .ar-seq.on{opacity:1;transform:none}.ar .ar-seq li{list-style:none;display:flex;gap:10px;align-items:center;padding:7px 12px;font-size:13px;opacity:0;transform:translateX(12px);transition:all .45s}.ar .ar-seq li.on{opacity:1;transform:none}.ar .ar-seq li i{width:18px;height:18px;border-radius:50%;border:1.5px solid var(--ok);display:flex;align-items:center;justify-content:center;font-size:11px;font-style:normal;color:var(--ok)}
.ar .ar-seq ul{margin:0;padding:4px 0}
.ar.landed .ar-tm{opacity:0;transition:opacity .4s}
.ar .ar-bt{width:min(96cqw,720px);padding:8px 10px 8px}
.ar .ar-gw{display:flex;align-items:center;gap:10px}
.ar .ar-dial{width:clamp(78px,20cqw,112px);flex:none;overflow:visible}
.ar .ar-dial .t{font:600 15px var(--d);fill:#eafcff}.ar .ar-dial .u{font:600 6px var(--d);fill:rgba(160,235,255,.7);letter-spacing:.2em}.ar .ar-dial .l{font:600 6.5px var(--d);fill:#6fe0ff;letter-spacing:.3em}
.ar .ar-dial .n{transform-origin:50px 50px;transition:transform .5s cubic-bezier(.2,.8,.2,1)}
.ar .ar-mid{flex:1;min-width:0;text-align:center}
.ar .ar-big small{display:block;font-size:10px;color:rgba(232,248,255,.55);letter-spacing:.1em}.ar .ar-big b{font:600 clamp(26px,7cqw,40px)/1 var(--d);letter-spacing:.06em;color:var(--a);text-shadow:0 0 16px rgba(255,173,74,.55)}
.ar .ar-meta{position:absolute;left:50%;transform:translateX(-50%);bottom:calc(env(safe-area-inset-bottom,0px) + 182px);z-index:3;font:600 9px var(--d);letter-spacing:.22em;color:rgba(160,235,255,.6);white-space:nowrap;display:flex;gap:14px}
.ar .ar-meta i{font-style:normal;color:#7dffc4}.ar .ar-meta b{font-weight:600;color:rgba(232,248,255,.85)}
.ar.port .ar-meta{bottom:calc(env(safe-area-inset-bottom,0px) + 158px);gap:10px;letter-spacing:.14em;font-size:8.5px}.ar.port .ar-meta span:nth-child(n+4){display:none}
.ar .ar-dial .rr{transform-origin:50px 50px;animation:arRr 12s linear infinite}@keyframes arRr{to{transform:rotate(360deg)}}
.ar .ar-pn{background:linear-gradient(180deg,rgba(16,42,60,.72),rgba(5,14,23,.84));border-color:rgba(111,224,255,.22)}
.ar .ar-pn .ar-hl{position:absolute;left:12%;right:12%;top:-1px;height:1px;background:linear-gradient(90deg,transparent,rgba(190,245,255,.9),transparent)}
.ar .ar-trk{position:relative;height:40px;margin:6px 6px 0}.ar .ar-mid .ar-lbl{margin-top:2px}
.ar .ar-rail{position:absolute;left:0;right:0;top:20px;height:2px;background:rgba(111,224,255,.14);box-shadow:inset 0 0 0 1px rgba(111,224,255,.08)}
.ar .ar-rail s{position:absolute;left:0;top:-1px;bottom:-1px;width:0;background:linear-gradient(90deg,rgba(42,168,216,.2),#6fe0ff 70%,#eafcff);box-shadow:0 0 8px #6fe0ff,0 0 18px rgba(111,224,255,.5);transition:width .5s linear;overflow:hidden}
.ar .ar-rail s u{position:absolute;top:0;bottom:0;width:40px;background:linear-gradient(90deg,transparent,#fff,transparent);animation:arSp 1.8s linear infinite}
@keyframes arSp{from{left:-40px}to{left:100%}}
.ar .ar-tks i{position:absolute;top:24px;width:1px;height:4px;background:rgba(160,235,255,.35);transform:translateX(-.5px)}.ar .ar-tks i.b{height:7px;background:rgba(190,245,255,.7)}
.ar .ar-wp{position:absolute;top:27px;transform:translateX(-50%);font:600 8px var(--d);letter-spacing:.2em;color:#ffad4a;opacity:.85}
.ar .ar-wp:before{content:"";position:absolute;left:50%;top:-11px;width:5px;height:5px;margin-left:-3px;border:1px solid #ffad4a;transform:rotate(45deg);background:#02060c}
.ar .ar-pl{position:absolute;top:3px;width:34px;height:22px;transform:translateX(-50%);transition:left .5s linear}
.ar .ar-pl svg{position:relative;width:100%;height:100%;filter:drop-shadow(0 0 4px #6fe0ff) drop-shadow(0 0 10px rgba(111,224,255,.6))}
.ar .ar-pl .ar-ct{position:absolute;right:70%;top:50%;width:70px;height:2px;margin-top:-1px;background:linear-gradient(90deg,transparent,rgba(190,245,255,.75));filter:blur(.4px)}
.ar .ar-pl .ar-pr{position:absolute;left:50%;top:50%;width:30px;height:30px;margin:-15px 0 0 -15px;border:1px solid rgba(111,224,255,.7);border-radius:50%;animation:arPr 1.6s ease-out infinite}
@keyframes arPr{from{transform:scale(.4);opacity:1}to{transform:scale(1.5);opacity:0}}
.ar.port .ar-gw{gap:6px}.ar.port .ar-tm{display:none}.ar.port .ar-fl{width:auto;right:12px}.ar.port .ar-fl .ar-rt{padding-bottom:8px}

.ar:before{content:"";position:absolute;inset:0;background-image:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='28' height='48.5' viewBox='0 0 28 48.5'%3E%3Cpath d='M14 0l14 8.1v16.2L14 32.4 0 24.3V8.1zM14 32.4v16.1' fill='none' stroke='%236fe0ff' stroke-width='.6'/%3E%3C/svg%3E");opacity:.05;pointer-events:none;z-index:1;-webkit-mask-image:radial-gradient(ellipse 70% 60% at 50% 55%,#000,transparent);mask-image:radial-gradient(ellipse 70% 60% at 50% 55%,#000,transparent)}
.ar:after{content:"";position:absolute;inset:0;pointer-events:none;z-index:5;background:repeating-linear-gradient(0deg,rgba(140,220,255,.035) 0 1px,transparent 1px 3px),radial-gradient(ellipse 80% 70% at 50% 50%,transparent 55%,rgba(0,0,0,.6));animation:arFk 6s steps(1) infinite}
@keyframes arFk{0%,96%,100%{opacity:1}97%{opacity:.55}98%{opacity:.9}}
.ar .ar-pn{z-index:3;animation:arIn .8s cubic-bezier(.2,.8,.2,1) both}
@keyframes arIn{from{opacity:0;filter:brightness(2.2);translate:0 14px}to{opacity:1;filter:none;translate:0 0}}
.ar .ar-fl{transform:perspective(900px) rotateY(14deg);transform-origin:0 50%;animation-delay:.25s}
.ar .ar-tm{transform:perspective(900px) rotateY(-14deg);transform-origin:100% 50%;animation-delay:.4s}
.ar .ar-bt{animation-delay:.55s}.ar .ar-seq{animation:none}
.ar .ar-pn .ar-gl{position:absolute;inset:0;pointer-events:none;background:linear-gradient(105deg,transparent 35%,rgba(200,245,255,.10) 45%,transparent 55%);background-size:300% 100%;animation:arGl 5s ease-in-out infinite}
@keyframes arGl{0%{background-position:120% 0}60%,100%{background-position:-60% 0}}
.ar .ar-top b{text-shadow:0 0 10px rgba(111,224,255,.7)}
.ar .ar-boot{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);z-index:4;font:600 12px var(--d);letter-spacing:.45em;color:var(--c);text-shadow:0 0 10px var(--c);pointer-events:none;transition:opacity .5s;white-space:nowrap}


 .ar.port .ar-fl{left:12px;top:calc(env(safe-area-inset-top,0px) + 64px);width:44cqw}.ar.port .ar-tm{right:12px;top:calc(env(safe-area-inset-top,0px) + 64px);width:44cqw}
 .ar.port .ar-fl .ar-no{font-size:24px}.ar.port .ar-tm .ar-r b{font-size:18px}.ar.port .ar-tm .ar-eta b{font-size:22px}.ar.port .ar-tm .ar-r{padding:3px 10px}
 .ar.port .ar-seq{left:12px;right:12px;width:auto;top:auto;bottom:calc(env(safe-area-inset-bottom,0px) + 128px)}

.ar.short .ar-fl,.ar.short .ar-tm{top:calc(env(safe-area-inset-top,0px) + 54px);width:26cqw}.ar.short .ar-fl .ar-no{font-size:22px}.ar.short .ar-tm .ar-r{padding:2px 10px}.ar.short .ar-tm .ar-r b{font-size:16px}.ar.short .ar-tm .ar-eta b{font-size:20px}.ar.short .ar-bt{padding:4px 12px 6px}.ar.short .ar-seq{width:30cqw;top:54px}

.ar.embed{position:absolute;z-index:5;border-radius:inherit}
.ar.small .ar-tm,.ar.small .ar-meta,.ar.small .ar-boot{display:none}
.ar.small .ar-top{top:8px;padding:4px 10px 4px 8px;gap:8px}.ar.small .ar-top b{font-size:11px;letter-spacing:.16em}.ar.small .ar-top em{font-size:9px;padding:1px 6px}
.ar.small .ar-fl{left:8px;top:44px;width:auto;right:auto;transform:none}.ar.small .ar-fl .ar-no{font-size:20px;padding:4px 10px 0}.ar.small .ar-fl .ar-rt{font-size:13px;padding:4px 10px 6px}.ar.small .ar-fl .ar-al{padding:0 10px}.ar.small .ar-fl .ar-hd{padding:3px 8px;font-size:8.5px}
.ar.small .ar-bt{width:calc(100% - 16px);bottom:8px;padding:5px 8px 6px}.ar.small .ar-dial{width:58px}.ar.small .ar-big b{font-size:24px}.ar.small .ar-sub{font-size:11px;margin-top:2px}.ar.small .ar-trk{height:34px}
.ar.small .ar-seq{left:8px;right:8px;width:auto;top:auto;bottom:120px}
.ar.small .ar-fl .ar-hd i{display:none}
.ar.port .ar-meta{bottom:calc(env(safe-area-inset-bottom,0px) + 178px)}
/* スマホの横向き (高さが低い): 下のゲージは 1 行にまとめ、右上の数字のパネルは隠す */
.ar.short .ar-tm,.ar.short .ar-meta{display:none}
.ar.short .ar-bt{width:min(64%,560px);bottom:6px;padding:3px 10px 4px}.ar.short .ar-dial{width:48px}.ar.short .ar-big small{display:none}.ar.short .ar-big b{font-size:22px}
.ar.short .ar-trk{height:26px;margin-top:0}.ar.short .ar-wp{display:none}.ar.short .ar-mid .ar-lbl{display:none}.ar.short .ar-sub{font-size:10.5px;margin-top:0;min-height:0}
.ar.short .ar-fl{width:auto;max-width:30%}.ar.short .ar-fl .ar-al{display:none}
`;

/** まわりの飛行機 (ADS-B)。ゲストの便以外は小さく暗く描く */
export interface Traffic { cs: string; ll: LL; altFt: number | "ground"; gsKt: number; trk: number; /** "RJTT-VTBS" の形 (わかれば) */ route?: string | null }

/* 3D の飛行機 (オリジナルの簡単なモデル。前 = +x・右 = +y・上 = +z。長さ約 10) */
type V = [number, number, number];
const MODEL: { f: V[]; k: number }[] = (() => {
  const st = (x: number, w: number, top: number, bot: number): V[] => [[x, 0, top], [x, w, 0], [x, 0, -bot], [x, -w, 0]];
  const S = [st(4.1, 0.42, 0.42, 0.36), st(2.6, 0.55, 0.55, 0.45), st(-3.2, 0.5, 0.5, 0.38), st(-4.6, 0.22, 0.42, 0.1)];
  const nose: V = [5.3, 0, 0.02], tail: V = [-5.3, 0, 0.36];
  const F: { f: V[]; k: number }[] = [];
  for (let i = 0; i < 4; i++) { const j = (i + 1) % 4; F.push({ f: [nose, S[0][i], S[0][j]], k: 0 });
    for (let s = 0; s < 3; s++) F.push({ f: [S[s][i], S[s + 1][i], S[s + 1][j], S[s][j]], k: 0 });
    F.push({ f: [S[3][i], tail, S[3][j]], k: 0 }); }
  for (const m of [1, -1]) {
    F.push({ f: [[1.4, 0.5 * m, -0.12], [-1.1, 0.5 * m, -0.12], [-2.7, 5.4 * m, 0.25], [-1.7, 5.4 * m, 0.25]], k: 1 }); // 主翼
    F.push({ f: [[-3.9, 0.35 * m, 0.3], [-4.9, 0.3 * m, 0.33], [-5.5, 2.1 * m, 0.42], [-4.9, 2.1 * m, 0.42]], k: 1 }); // 水平尾翼
    const ey = 2.0 * m; F.push({ f: [[0.9, ey - 0.28, -0.45], [-0.6, ey - 0.28, -0.45], [-0.6, ey + 0.28, -0.45], [0.9, ey + 0.28, -0.45]], k: 2 }); // エンジン (下)
    F.push({ f: [[0.9, ey - 0.28, -0.45], [0.9, ey - 0.28, -0.05], [-0.6, ey - 0.28, -0.05], [-0.6, ey - 0.28, -0.45]], k: 2 });
    F.push({ f: [[0.9, ey + 0.28, -0.45], [0.9, ey + 0.28, -0.05], [-0.6, ey + 0.28, -0.05], [-0.6, ey + 0.28, -0.45]], k: 2 });
  }
  F.push({ f: [[-3.5, 0, 0.5], [-5.0, 0, 0.45], [-5.6, 0, 2.1], [-4.8, 0, 2.1]], k: 1 }); // 垂直尾翼
  return F;
})();
const LIGHT = (() => { const v = [0.35, -0.45, 0.82], l = Math.hypot(...v); return v.map((x) => x / l); })();

export interface ArrivalRadar { update(p: RadarPos): void; traffic(list: Traffic[]): void; landed(at?: number): void; stop(): void; el: HTMLElement }


/** 丸いメーター (SVG)。270° の弧・目盛り・値 */
function arcPath(r: number, a0: number, a1: number) { const p = (a: number) => [50 + r * Math.cos((a * Math.PI) / 180), 50 + r * Math.sin((a * Math.PI) / 180)]; const [x0, y0] = p(a0), [x1, y1] = p(a1); return `M${x0.toFixed(2)} ${y0.toFixed(2)} A${r} ${r} 0 ${a1 - a0 > 180 ? 1 : 0} 1 ${x1.toFixed(2)} ${y1.toFixed(2)}`; }
function dial(id: string, label: string, unit: string) {
  let tk = ""; for (let i = 0; i <= 27; i++) { const a = ((135 + i * 10) * Math.PI) / 180, r1 = i % 3 ? 40 : 37; tk += `M${(50 + Math.cos(a) * r1).toFixed(1)} ${(50 + Math.sin(a) * r1).toFixed(1)}L${(50 + Math.cos(a) * 43).toFixed(1)} ${(50 + Math.sin(a) * 43).toFixed(1)}`; }
  return `<svg class="ar-dial" id="${id}" viewBox="0 0 100 100"><defs><linearGradient id="${id}g" x1="0" y1="1" x2="1" y2="0"><stop offset="0" stop-color="#2aa8d8"/><stop offset="1" stop-color="#bff6ff"/></linearGradient></defs>
    <circle cx="50" cy="50" r="47" fill="rgba(4,16,26,.6)" stroke="rgba(111,224,255,.25)"/>
    <path d="${arcPath(43, 135, 405)}" fill="none" stroke="rgba(111,224,255,.12)" stroke-width="5"/>
    <path class="v" d="${arcPath(43, 135, 405)}" fill="none" stroke="url(#${id}g)" stroke-width="5" pathLength="100" stroke-dasharray="0 100" style="filter:drop-shadow(0 0 3px #6fe0ff)"/>
    <path d="${tk}" stroke="rgba(190,240,255,.55)" stroke-width=".8"/>
    <g class="n"><path d="M50 50 L50 15" stroke="#ffad4a" stroke-width="1.6" stroke-linecap="round"/><circle cx="50" cy="50" r="3.2" fill="#ffad4a"/></g>
    <circle class="rr" cx="50" cy="50" r="28" fill="none" stroke="rgba(111,224,255,.35)" stroke-dasharray="6 4 1 4"/><circle cx="50" cy="50" r="31" fill="none" stroke="rgba(111,224,255,.12)"/>
    <text x="50" y="66" text-anchor="middle" class="t">0</text><text x="50" y="76" text-anchor="middle" class="u">${unit}</text><text x="50" y="38" text-anchor="middle" class="l">${label}</text></svg>`;
}

export function arrivalRadar(o: ArrivalRadarOpts): ArrivalRadar {
  if (!document.getElementById("ar-css")) { const s = document.createElement("style"); s.id = "ar-css"; s.textContent = CSS; document.head.appendChild(s); }
  if (!document.getElementById("hz-font")) { const l = document.createElement("link"); l.id = "hz-font"; l.rel = "stylesheet"; l.href = "https://fonts.googleapis.com/css2?family=Rajdhani:wght@400;500;600&display=swap"; document.head.appendChild(l); }
  const X = T[o.lang ?? "ja"], esc = (s: string) => s.replace(/[<&>"]/g, (c) => ({ "<": "&lt;", "&": "&amp;", ">": "&gt;", '"': "&quot;" }[c]!));
  const LG = o.lang ?? "ja", FN = flightName(o.flight), RT = routeOf(o.route);
  const el = document.createElement("div"); el.className = "ar";
  el.innerHTML = `<canvas></canvas>
   <div class="ar-pn ar-top"><span class="ar-dot"></span><b>ARRIVAL RADAR</b><em id="arPh">TRACKING</em></div>
   <div class="ar-pn ar-fl"><div class="ar-hd"><span>FLIGHT · ${esc(FN.callsign)}</span><i>${esc(o.terminal ? `KIX T${o.terminal}` : "KIX")}</i></div><div class="ar-no">${esc(FN.no)}</div><div class="ar-al">${esc(o.airline ?? (FN.airline ? FN.airline[LG] : ""))}</div>
     <div class="ar-rt"><span>${esc(RT ? RT.from.code : o.from.code)}<small>${esc(RT ? RT.from[LG] : o.from.name)}</small></span><s></s><span>${esc(RT ? RT.to.code : "KIX")}<small>${esc(RT ? RT.to[LG] : LG === "zh" ? "关西" : "関西")}</small></span></div></div>
   <div class="ar-pn ar-tm"><div class="ar-hd"><span>TELEMETRY</span><i>LIVE</i></div>
     <div class="ar-r ar-eta"><span>${X.eta}</span><b id="arEta">--:--</b></div>
     <div class="ar-r"><span>${X.dist}</span><b id="arD">---<small>km</small></b></div>
     <div class="ar-r"><span>${X.alt}</span><b id="arA">---<small>ft</small></b></div>
     <div class="ar-r"><span>${X.gs}</span><b id="arS">---<small>kt</small></b></div></div>
   <div class="ar-pn ar-bt"><div class="ar-gw">
     ${dial("arDA", "ALT", "FT")}
     <div class="ar-mid"><div class="ar-big"><small>${X.eta}</small><b id="arEta2">--:--</b></div>
       <div class="ar-trk"><div class="ar-rail"><s id="arFill"><u></u></s></div>
         <div class="ar-tks">${Array.from({ length: 21 }, (_, i) => `<i class="${i % 5 ? "" : "b"}" style="left:${i * 5}%"></i>`).join("")}</div>
         <span class="ar-wp" id="arWpT">T/D</span><span class="ar-wp" id="arWpF">FAF</span>
         <div class="ar-pl" id="arPl"><b class="ar-ct"></b><b class="ar-pr"></b><svg viewBox="0 0 64 40"><defs><linearGradient id="arPg" x1="0" x2="1"><stop offset="0" stop-color="#7fdcff"/><stop offset=".6" stop-color="#eafcff"/><stop offset="1" stop-color="#ffffff"/></linearGradient></defs><path d="M62 20c0-1.6-2.2-2.6-5.6-2.6H40.5L28.6 3.2c-.5-.6-1.2-.9-2-.9h-3.1l6.9 15.1H16.3l-4.6-6.2c-.4-.5-1-.8-1.6-.8H7.6l2.9 9.6-2.9 9.6h2.5c.6 0 1.2-.3 1.6-.8l4.6-6.2h14.1l-6.9 15.1h3.1c.8 0 1.5-.3 2-.9l11.9-14.2h15.9C59.8 22.6 62 21.6 62 20z" fill="url(#arPg)"/><path d="M44 20h14" stroke="#0b2a3a" stroke-width=".8" opacity=".5"/><circle cx="56.5" cy="20" r="1.1" fill="#ff5a70"/></svg></div></div>
       <div class="ar-lbl"><span>${esc(o.from.code)}</span><span id="arPct">0%</span><span>KIX</span></div></div>
     ${dial("arDS", "SPD", "KT")}
   </div><div class="ar-sub" id="arSub"></div></div>
   <div class="ar-meta" id="arMeta"></div>
   <div class="ar-boot" id="arBoot">INITIALIZING · ARRIVAL RADAR</div>
   <div class="ar-td" id="arTd"><h1>TOUCHDOWN</h1><p id="arTdT"></p></div>
   <div class="ar-pn ar-seq" id="arSeq"><div class="ar-hd"><span>${X.seq}</span><i>WELCOME</i></div><ul></ul></div>`;
  if (o.host) { el.classList.add("embed"); o.host.appendChild(el); } else document.body.appendChild(el);
  const $ = <E extends HTMLElement>(s: string) => el.querySelector(s) as E;
  el.querySelectorAll(".ar-pn").forEach((p) => { const g = document.createElement("i"); g.className = "ar-gl"; p.appendChild(g); const h = document.createElement("i"); h.className = "ar-hl"; p.appendChild(h); });
  // 起動: 文字が乱れてから決まる
  { const b = $("#arBoot"), full = b.textContent || "", ch = "ABCDEFGHJKLMNPQRSTUVWXYZ0123456789#/\\<>"; let n = 0;
    const iv = setInterval(() => { n++; b.textContent = full.split("").map((c, i) => (c === " " || c === "·" || i < n * 1.4 ? c : ch[(Math.random() * ch.length) | 0])).join(""); if (n * 1.4 > full.length + 6) { clearInterval(iv); setTimeout(() => { b.style.opacity = "0"; }, 350); } }, 45); }
  const cv = el.querySelector("canvas")!, ctx = cv.getContext("2d")!;
  const dpr = Math.min(1.75, window.devicePixelRatio || 1);
  let W = 0, H = 0;
  const size = () => { if (o.host) { const r = o.host.getBoundingClientRect(); W = Math.max(1, r.width); H = Math.max(1, r.height); } else { W = innerWidth; H = innerHeight; }
    cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
    // 画面の形で見た目を切り替える (縦長・横長で低い・小さい箱)
    el.classList.toggle("port", H > W * 1.05); el.classList.toggle("short", H <= W * 1.05 && H < 520); el.classList.toggle("small", W < 560); };
  size(); addEventListener("resize", size); const ro = o.host && "ResizeObserver" in window ? new ResizeObserver(() => size()) : null; ro?.observe(o.host!);
  const G = dec(o.geo.g), E = dec(o.geo.e), COAST = o.geo.coast.map(dec);
  const BL = document.createElement("canvas"), blx = BL.getContext("2d")!;
  const stars = Array.from({ length: 160 }, () => [Math.random(), Math.random(), Math.random()]);
  // 経路: 出発地 → 大圏 → (場周) → 最終進入の入口 (FAF) → 関空。滑走路の向きは本物の運用に合わせる
  const AP = approach(o.from.ll, o.rwy ?? "24"), RWY = AP.rwy, FIX = AP.faf, total = AP.total, route = AP.pts;
  let others: Traffic[] = [];
  let pos: RadarPos | null = null, shown: LL | null = null, trail: { ll: LL; alt: number }[] = [], landedAt: number | null = null, alive = true, last = 0;
  const said: Record<string, 1> = {};
  const sub = (k: keyof typeof T.ja, v: Record<string, string> = {}) => { const s = X[k].replace(/\{(\w)\}/g, (_, x) => v[x] ?? ""); $("#arSub").innerHTML = `<b>ASTRAEA</b>${esc(s)}`; };
  const speak = (k: string, sk: keyof typeof T.ja, v?: Record<string, string>) => { if (said[k]) return; said[k] = 1; sub(sk, v); void o.voice?.(k); };
  speak("ar-on", "on");

  /* 正射図法 (地球儀) */
  let c0: LL = slerp(o.from.ll, KIX, 0.5), Rg = 1, zoom = 1;
  const proj = (la: number, lo: number): [number, number, number] => {
    const p = rad(la), l = rad(lo), p0 = rad(c0[0]), l0 = rad(c0[1]);
    const cosc = Math.sin(p0) * Math.sin(p) + Math.cos(p0) * Math.cos(p) * Math.cos(l - l0);
    return [W / 2 + Rg * Math.cos(p) * Math.sin(l - l0), H * 0.47 - Rg * (Math.cos(p0) * Math.sin(p) - Math.sin(p0) * Math.cos(p) * Math.cos(l - l0)), cosc];
  };
  const finLen = gcDist(FIX, KIX);
  /** 道すじの上で、今いる所に一番近い点 (前回の近くから探す) */
  let ki = 0;
  const locate = (p: LL) => { let bi = ki, bd = 1e9; for (let i = Math.max(0, ki - 5); i < route.length; i++) { const d = gcDist(route[i], p); if (d < bd) { bd = d; bi = i; } if (d > bd + 60) break; } ki = bi; return bi; };
  const distLeft = () => { if (!shown) return total; const i = locate(shown); return o.live ? gcDist(shown, KIX) : Math.max(0, total - AP.cum[i]); };
  const onFinal = (p: LL) => { void p; return route.length - 1 - ki <= 14; };

  const frame = (ts: number) => {
    if (!alive) return; requestAnimationFrame(frame);
    if (ts - last < 32) return; last = ts; const t = ts / 1000;
    if (pos) { shown = shown ? [shown[0] + (pos.ll[0] - shown[0]) * 0.25, shown[1] + (pos.ll[1] - shown[1]) * 0.25] : pos.ll; }
    const dl = landedAt ? 0 : distLeft();
    // ズーム: 600 km まで 1 → 140 km で 7 (関空に寄る)。レーダーは 160 km から重ねる
    const zt = Math.max(0, Math.min(1, (600 - dl) / 460)), ez = zt * zt * (3 - 2 * zt);
    zoom = 1.45 + ez * 5.55; Rg = Math.min(W, H) * 0.36 * zoom;
    const mid = slerp(shown ?? o.from.ll, KIX, 0.5); c0 = slerp(mid, KIX, ez);
    const rf = landedAt ? 1 : o.live ? Math.max(0, Math.min(1, (420 - dl) / 60)) : Math.max(0, Math.min(1, (170 - dl) / 50));
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, W, H);
    // 宇宙 (星・青い霧)
    const bg = ctx.createRadialGradient(W / 2, H * 0.47, 0, W / 2, H * 0.47, Math.max(W, H) * 0.75); bg.addColorStop(0, "#0a1d2e"); bg.addColorStop(1, "#02060c"); ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);
    for (const s of stars) { ctx.fillStyle = `rgba(200,235,255,${0.15 + 0.45 * s[2] * (0.6 + 0.4 * Math.sin(t * 1.3 + s[0] * 40))})`; ctx.fillRect(s[0] * W, s[1] * H, 1.2, 1.2); }
    if (rf < 1) { ctx.globalAlpha = 1 - rf; drawGlobe(t); ctx.globalAlpha = 1; }
    if (rf > 0) { ctx.globalAlpha = rf; drawRadar(t, dl); ctx.globalAlpha = 1; }
    // 光のにじみ (全体を小さく縮めて引き伸ばし、足し算で重ねる = 映画のホログラムのような柔らかい光)
    { const bw = Math.max(1, Math.round(W / 4)), bh = Math.max(1, Math.round(H / 4)); if (BL.width !== bw || BL.height !== bh) { BL.width = bw; BL.height = bh; }
      blx.clearRect(0, 0, bw, bh); blx.drawImage(cv, 0, 0, bw, bh); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalCompositeOperation = "lighter"; ctx.globalAlpha = 0.34; ctx.drawImage(BL, 0, 0, cv.width, cv.height);
      ctx.globalAlpha = 0.18; ctx.drawImage(BL, -cv.width * 0.015, -cv.height * 0.015, cv.width * 1.03, cv.height * 1.03); ctx.globalAlpha = 1; ctx.globalCompositeOperation = "source-over"; ctx.setTransform(dpr, 0, 0, dpr, 0, 0); }
    hud(dl);
  };

  function drawGlobe(t: number) {
    const cx = W / 2, cy = H * 0.47;
    // 大気の光
    const at = ctx.createRadialGradient(cx, cy, Rg * 0.92, cx, cy, Rg * 1.18); at.addColorStop(0, "rgba(80,190,255,.32)"); at.addColorStop(1, "rgba(80,190,255,0)");
    ctx.fillStyle = at; ctx.beginPath(); ctx.arc(cx, cy, Rg * 1.18, 0, 7); ctx.fill();
    const sp = ctx.createRadialGradient(cx - Rg * 0.3, cy - Rg * 0.35, Rg * 0.1, cx, cy, Rg); sp.addColorStop(0, "#0d2a40"); sp.addColorStop(1, "#040d16");
    ctx.fillStyle = sp; ctx.beginPath(); ctx.arc(cx, cy, Rg, 0, 7); ctx.fill();
    ctx.save(); ctx.beginPath(); ctx.arc(cx, cy, Rg, 0, 7); ctx.clip();
    // 経緯線
    ctx.strokeStyle = "rgba(111,224,255,.09)"; ctx.lineWidth = 1;
    for (let lo = -180; lo < 180; lo += 15) { ctx.beginPath(); let pen = false; for (let la = -80; la <= 80; la += 4) { const p = proj(la, lo); if (p[2] > 0) { pen ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1]); pen = true; } else pen = false; } ctx.stroke(); }
    for (let la = -60; la <= 75; la += 15) { ctx.beginPath(); let pen = false; for (let lo = -180; lo <= 180; lo += 4) { const p = proj(la, lo); if (p[2] > 0) { pen ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1]); pen = true; } else pen = false; } ctx.stroke(); }
    // 陸 (点)。寄るほど細かい点に
    const fine = Math.max(0, Math.min(1, (zoom - 1.6) / 1.2)), ds = Math.max(1.1, Math.min(2.6, zoom * 0.55));
    const dot = (A: Float32Array, a0: number) => { for (let i = 0; i < A.length; i += 2) { const p = proj(A[i + 1], A[i]); if (p[2] <= 0) continue; if (p[0] < -4 || p[0] > W + 4 || p[1] < -4 || p[1] > H + 4) continue; ctx.fillStyle = `rgba(120,225,255,${a0 * (0.25 + 0.75 * p[2])})`; ctx.fillRect(p[0] - ds / 2, p[1] - ds / 2, ds, ds); } };
    if (fine < 1) dot(G, 0.85 * (1 - fine * 0.7));
    if (fine > 0) dot(E, 0.9 * fine);
    // 経路 (飛んだ所は明るく、残りは点線)
    const k = shown ? nearest(shown) : 0;
    // 航路は地表から少し浮かせた弧にする (立体感)
    const lift = (i: number, p: [number, number, number]): [number, number] => { const L = 1 + 0.06 * Math.sin((Math.PI * Math.min(i, 160)) / 160) / Math.max(1, zoom * 0.6); return [cx + (p[0] - cx) * L, cy + (p[1] - cy) * L]; };
    const line = (from: number, to: number) => { ctx.beginPath(); let pen = false; for (let i = from; i <= to; i++) { const p = proj(route[i][0], route[i][1]); if (p[2] > 0) { const q = lift(i, p); pen ? ctx.lineTo(q[0], q[1]) : ctx.moveTo(q[0], q[1]); pen = true; } else pen = false; } ctx.stroke(); };
    ctx.restore();
    // 航路 (浮いた弧。地球の外にはみ出しても描く)
    ctx.setLineDash([]); ctx.lineWidth = 6; ctx.strokeStyle = "rgba(111,224,255,.15)"; line(0, k); ctx.lineWidth = 2; ctx.strokeStyle = "#8fe9ff"; line(0, k);
    ctx.setLineDash([5, 7]); ctx.lineDashOffset = -t * 14; ctx.lineWidth = 1.4; ctx.strokeStyle = "rgba(255,173,74,.75)"; line(k, route.length - 1); ctx.setLineDash([]);
    // 地球のまわりの軌道の輪 (寄ると消える)
    { const fa = Math.max(0, Math.min(1, (2.6 - zoom) / 1.1)); if (fa > 0) for (const [rx, ry, rot, sp] of [[1.3, 0.32, -0.38, 0.45], [1.44, 0.2, 0.52, -0.3]]) {
      ctx.save(); ctx.translate(cx, cy); ctx.rotate(rot); ctx.globalAlpha *= fa; ctx.strokeStyle = "rgba(111,224,255,.4)"; ctx.lineWidth = 1; ctx.setLineDash([3, 6]); ctx.beginPath(); ctx.ellipse(0, 0, Rg * rx, Rg * ry, 0, 0, 7); ctx.stroke(); ctx.setLineDash([]);
      const a = t * sp; ctx.fillStyle = "#ffad4a"; ctx.shadowColor = "#ffad4a"; ctx.shadowBlur = 8; ctx.beginPath(); ctx.arc(Math.cos(a) * Rg * rx, Math.sin(a) * Rg * ry, 2.6, 0, 7); ctx.fill(); ctx.restore(); } }
    // 出発地・関空
    if (!o.live) mark(o.from.ll, o.from.code, "rgba(232,248,255,.75)", t, false);
    mark(KIX, "KIX", "#ffad4a", t, true);
    // まわりの飛行機
    for (const a of others) { const p = proj(a.ll[0], a.ll[1]); if (p[2] <= 0) continue; blip(p[0], p[1], a, 0.55); }
    // 飛行機
    if (shown) { const p = proj(shown[0], shown[1]); if (p[2] > 0) { const n = route[Math.min(route.length - 1, k + 3)], q = proj(n[0], n[1]); plane(p[0], p[1], Math.atan2(q[1] - p[1], q[0] - p[0]), t, 1); } }
  }
  function mark(ll: LL, label: string, col: string, t: number, pulse: boolean) {
    const p = proj(ll[0], ll[1]); if (p[2] <= 0) return;
    ctx.strokeStyle = col; ctx.fillStyle = col; ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.arc(p[0], p[1], 3.2, 0, 7); ctx.fill();
    if (pulse) for (let i = 0; i < 2; i++) { const u = (t * 0.6 + i / 2) % 1; ctx.globalAlpha *= 1; ctx.strokeStyle = `rgba(255,173,74,${0.8 * (1 - u)})`; ctx.beginPath(); ctx.arc(p[0], p[1], 4 + u * 26, 0, 7); ctx.stroke(); }
    ctx.font = `600 12px Rajdhani, monospace`; ctx.fillStyle = col; ctx.fillText(label, p[0] + 8, p[1] - 8);
  }
  function plane(x: number, y: number, a: number, t: number, s: number) {
    // ロックオンの枠
    const b = 16 + Math.sin(t * 4) * 2; ctx.strokeStyle = "rgba(255,90,110,.85)"; ctx.lineWidth = 1.4;
    for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { ctx.beginPath(); ctx.moveTo(x + sx * b, y + sy * (b - 6)); ctx.lineTo(x + sx * b, y + sy * b); ctx.lineTo(x + sx * (b - 6), y + sy * b); ctx.stroke(); }
    const g = ctx.createRadialGradient(x, y, 0, x, y, 22); g.addColorStop(0, "rgba(140,235,255,.55)"); g.addColorStop(1, "rgba(140,235,255,0)"); ctx.fillStyle = g; ctx.fillRect(x - 22, y - 22, 44, 44);
    ctx.save(); ctx.translate(x, y); ctx.rotate(a); ctx.scale(s, s); ctx.fillStyle = "#eafcff"; ctx.beginPath();
    ctx.moveTo(9, 0); ctx.lineTo(-2, -2); ctx.lineTo(-4, -9); ctx.lineTo(-6, -9); ctx.lineTo(-5, -2); ctx.lineTo(-8, -1.5); ctx.lineTo(-10, -4); ctx.lineTo(-11, -4); ctx.lineTo(-10, 0); ctx.lineTo(-11, 4); ctx.lineTo(-10, 4); ctx.lineTo(-8, 1.5); ctx.lineTo(-5, 2); ctx.lineTo(-6, 9); ctx.lineTo(-4, 9); ctx.lineTo(-2, 2); ctx.closePath(); ctx.fill(); ctx.restore();
    ctx.font = "600 11px Rajdhani, monospace"; ctx.fillStyle = "rgba(255,120,135,.95)"; ctx.fillText(`${o.flight}${pos ? ` · FL${Math.round(pos.altFt / 100).toString().padStart(3, "0")}` : ""}`, x + 20, y - 14);
  }
  function blip(x: number, y: number, a: Traffic, al: number) {
    const g = a.altFt === "ground", ang = rad(a.trk - 90);
    ctx.save(); ctx.translate(x, y); ctx.rotate(ang); ctx.fillStyle = g ? `rgba(150,170,180,${al * 0.6})` : `rgba(170,215,235,${al})`;
    ctx.beginPath(); ctx.moveTo(6, 0); ctx.lineTo(-4, -3.5); ctx.lineTo(-2, 0); ctx.lineTo(-4, 3.5); ctx.closePath(); ctx.fill(); ctx.restore();
    if (!g) { ctx.strokeStyle = `rgba(170,215,235,${al * 0.35})`; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + Math.cos(ang) * 16, y + Math.sin(ang) * 16); ctx.stroke(); }
    ctx.font = "600 9px Rajdhani, monospace"; ctx.fillStyle = `rgba(170,215,235,${al * 0.75})`;
    const fn = flightName(a.cs), rt = routeOf(a.route);
    ctx.fillText(`${fn.no} ${g ? "GND" : `FL${String(Math.round(Number(a.altFt) / 100)).padStart(3, "0")}`}`, x + 7, y - 5);
    if (rt) { ctx.font = "600 8px Rajdhani, monospace"; ctx.fillStyle = `rgba(255,200,140,${al * 0.75})`; ctx.fillText(`${rt.from.code}→${rt.to.code}`, x + 7, y + 5); }
  }
  function nearest(p: LL) { void p; return ki; }

  /* ホログラムのレーダー (関空中心・半径 120 km)。円盤を斜めから見て、飛行機は高度の分だけ浮かせる (2D の canvas で透視図) */
  const boot = performance.now();
  const rng = o.live ? 200 : 120; // 実データの追跡は広め (まわりの便も入るように)
  /* 粒子: 円盤の表面 (走査で光る)・空中を昇る光の粒・着陸の光の粒 */
  const SURF = Array.from({ length: 900 }, () => [Math.sqrt(Math.random()), Math.random() * Math.PI * 2, Math.random()]);
  const DUST = Array.from({ length: 240 }, () => [Math.sqrt(Math.random()), Math.random() * Math.PI * 2, Math.random(), 0.3 + Math.random() * 0.7]);
  const SPARK: { x: number; y: number; z: number; vx: number; vy: number; vz: number; l: number; c: number }[] = [];
  let burst = false;
  const altZ = (ft: number, R: number) => (Math.max(0, ft) / 40000) * R * 0.42;
  function drawRadar(t: number, dl: number) {
    const portrait = W < H, small = W < 560, short = !portrait && H < 520, cx = W / 2, cy = H * (small ? 0.6 : portrait ? 0.55 : short ? 0.46 : 0.49), R = Math.min(W, H) * (small ? 0.36 : portrait ? 0.44 : short ? 0.46 : 0.37);
    const km = R / rng;
    const bu = Math.min(1, (performance.now() - boot) / 1600), eb = 1 - Math.pow(1 - bu, 3);
    const tilt = rad(portrait ? 50 : 57) * eb, yaw = rad(Math.sin(t * 0.11) * 9), F = R * 3.4, ct = Math.cos(tilt), st = Math.sin(tilt), cw = Math.cos(yaw), sw0 = Math.sin(yaw);
    const P = (x: number, y: number, z = 0): [number, number, number] => { const xr = x * cw - y * sw0, yr = x * sw0 + y * cw; const sy = -(yr * ct + z * st), depth = -yr * st + z * ct, k = F / (F - depth); return [cx + xr * k, cy + sy * k, k]; };
    const LX = (ll: LL): [number, number] => [(ll[1] - KIX[1]) * 111.32 * Math.cos(rad(KIX[0])) * km, (ll[0] - KIX[0]) * 110.57 * km];
    const poly = (pts: [number, number, number][], close = true) => { ctx.beginPath(); pts.forEach((p, i) => (i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1]))); if (close) ctx.closePath(); };
    const ring = (r: number, z = 0, a0 = 0, a1 = Math.PI * 2, n = 96) => { const out: [number, number, number][] = []; for (let i = 0; i <= n; i++) { const a = a0 + ((a1 - a0) * i) / n; out.push(P(Math.cos(a) * r, Math.sin(a) * r, z)); } return out; };
    ctx.globalCompositeOperation = "lighter";
    // 投影機: 円盤の下の光源から、光の筋が円盤の縁へ広がる (ホログラムを映している感じ)
    { const zb = -R * 0.5, rb = R * 0.16, n = 48;
      for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2 + t * 0.05, b0 = P(Math.cos(a) * rb, Math.sin(a) * rb, zb), b1 = P(Math.cos(a) * R, Math.sin(a) * R, 0);
        const g = ctx.createLinearGradient(b0[0], b0[1], b1[0], b1[1]); g.addColorStop(0, "rgba(111,224,255,.16)"); g.addColorStop(1, "rgba(111,224,255,.02)"); ctx.strokeStyle = g; ctx.lineWidth = 1; poly([b0, b1], false); ctx.stroke(); }
      ctx.strokeStyle = "rgba(160,240,255,.7)"; ctx.lineWidth = 1.5; poly(ring(rb, zb, 0, Math.PI * 2, 40)); ctx.stroke();
      ctx.strokeStyle = "rgba(255,173,74,.6)"; ctx.lineWidth = 1; poly(ring(rb * 1.35, zb, t, t + 4, 30), false); ctx.stroke();
      const c = P(0, 0, zb), g = ctx.createRadialGradient(c[0], c[1], 0, c[0], c[1], rb * 1.6); g.addColorStop(0, "rgba(170,240,255,.55)"); g.addColorStop(1, "rgba(170,240,255,0)"); ctx.fillStyle = g; ctx.fillRect(c[0] - rb * 2, c[1] - rb * 2, rb * 4, rb * 4); }
    ctx.globalCompositeOperation = "source-over";
    // 円盤の下の光 (浮いているように)
    { const c = P(0, 0, 0), g = ctx.createRadialGradient(c[0], c[1] + R * 0.05, 0, c[0], c[1] + R * 0.05, R * 1.25); g.addColorStop(0, "rgba(40,150,210,.22)"); g.addColorStop(1, "rgba(40,150,210,0)"); ctx.fillStyle = g; ctx.fillRect(0, 0, W, H); }
    // 外側の回る輪 (アーク)
    ctx.lineWidth = 2; ctx.strokeStyle = "rgba(255,173,74,.75)";
    for (let i = 0; i < 6; i++) { const a = t * 0.35 + (i * Math.PI) / 3; poly(ring(R * 1.12, 0, a, a + 0.5, 16), false); ctx.stroke(); }
    ctx.lineWidth = 1; ctx.strokeStyle = "rgba(111,224,255,.45)"; ctx.setLineDash([2, 6]); poly(ring(R * 1.19, 0, -t * 0.2, -t * 0.2 + Math.PI * 2)); ctx.stroke(); ctx.setLineDash([]);
    ctx.lineWidth = 3; ctx.strokeStyle = "rgba(111,224,255,.25)"; for (let i = 0; i < 3; i++) { const a = -t * 0.6 + (i * Math.PI * 2) / 3; poly(ring(R * 1.06, 0, a, a + 1.4, 24), false); ctx.stroke(); }
    // 円盤
    { const c = P(0, 0, 0), g = ctx.createRadialGradient(c[0], c[1], 0, c[0], c[1], R); g.addColorStop(0, "rgba(12,48,70,.8)"); g.addColorStop(1, "rgba(3,14,24,.78)"); ctx.fillStyle = g; poly(ring(R)); ctx.fill(); }
    ctx.save(); poly(ring(R)); ctx.clip();
    // 格子
    ctx.strokeStyle = "rgba(111,224,255,.07)"; ctx.lineWidth = 1;
    for (let g = -R + 10 * km; g < R; g += 10 * km) { const h = Math.sqrt(R * R - g * g); poly([P(g, -h), P(g, h)], false); ctx.stroke(); poly([P(-h, g), P(h, g)], false); ctx.stroke(); }
    // 走査 (残像つき)
    const swA = (t * 1.3) % (Math.PI * 2);
    for (let i = 0; i < 22; i++) { const a = swA - i * 0.04; ctx.fillStyle = `rgba(111,224,255,${0.2 * (1 - i / 22)})`; poly([P(0, 0), ...ring(R, 0, a - 0.042, a, 3)]); ctx.fill(); }
    ctx.strokeStyle = "rgba(170,245,255,.95)"; ctx.lineWidth = 1.6; poly([P(0, 0), P(Math.cos(swA) * R, Math.sin(swA) * R)], false); ctx.stroke();
    ctx.restore();
    ctx.globalCompositeOperation = "lighter";
    // 円盤の表面の粒子: 走査線が通った所が光って、ゆっくり消える
    for (const q of SURF) { const r = q[0] * R, a = q[1], behind = ((swA - a) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2), lit = Math.max(0, 1 - behind / 1.6);
      const p = P(Math.cos(a) * r, Math.sin(a) * r, 0), al = 0.08 + 0.55 * lit * lit + 0.05 * Math.sin(t * 3 + q[2] * 20); if (al < 0.05) continue;
      ctx.fillStyle = `rgba(150,235,255,${al})`; const sz = (0.9 + lit * 1.1) * p[2]; ctx.fillRect(p[0] - sz / 2, p[1] - sz / 2, sz, sz); }
    // 空中を昇る光の粒 (立体の空間)
    for (const q of DUST) { q[2] += 0.0025 * q[3]; if (q[2] > 1) { q[2] = 0; q[1] = Math.random() * Math.PI * 2; q[0] = Math.sqrt(Math.random()); }
      const p = P(Math.cos(q[1]) * q[0] * R, Math.sin(q[1]) * q[0] * R, q[2] * R * 0.5), al = 0.5 * Math.sin(q[2] * Math.PI) * q[3];
      ctx.fillStyle = `rgba(170,240,255,${al})`; const sz = 1.3 * p[2]; ctx.fillRect(p[0] - sz / 2, p[1] - sz / 2, sz, sz); }
    // 宙に浮く輪 (2 段・回る)
    for (const [zr, rr, sp, col] of [[0.16, 0.62, 0.25, "rgba(111,224,255,.35)"], [0.32, 0.34, -0.4, "rgba(255,173,74,.45)"]] as [number, number, number, string][]) {
      ctx.strokeStyle = col; ctx.lineWidth = 1.2; for (let i = 0; i < 4; i++) { const a = t * sp + (i * Math.PI) / 2; poly(ring(R * rr, R * zr, a, a + 1.1, 20), false); ctx.stroke(); }
      ctx.strokeStyle = "rgba(111,224,255,.12)"; ctx.setLineDash([1, 5]); poly(ring(R * rr, R * zr, 0, Math.PI * 2, 60)); ctx.stroke(); ctx.setLineDash([]); }
    ctx.globalCompositeOperation = "source-over";
    // 距離の輪
    ctx.font = "600 10px Rajdhani, monospace";
    for (const r of o.live ? [50, 100, 150] : [25, 50, 100]) { ctx.setLineDash(r === 100 ? [] : [3, 5]); ctx.strokeStyle = "rgba(111,224,255,.38)"; ctx.lineWidth = 1; poly(ring(r * km)); ctx.stroke(); const lp = P(r * km * 0.71, r * km * 0.71); ctx.fillStyle = "rgba(111,224,255,.75)"; ctx.fillText(`${r}KM`, lp[0] + 4, lp[1] - 3); }
    ctx.setLineDash([]); ctx.strokeStyle = "rgba(140,235,255,.9)"; ctx.lineWidth = 1.8; poly(ring(R)); ctx.stroke();
    ctx.strokeStyle = "rgba(140,235,255,.2)"; ctx.lineWidth = 6; poly(ring(R)); ctx.stroke();
    // 方位の目盛り
    for (let d = 0; d < 360; d += 5) { const a = rad(90 - d), l = d % 30 ? 0.03 : 0.06, p1 = P(Math.cos(a) * R, Math.sin(a) * R), p2 = P(Math.cos(a) * R * (1 + l), Math.sin(a) * R * (1 + l)); ctx.strokeStyle = `rgba(160,235,255,${d % 30 ? 0.35 : 0.85})`; ctx.lineWidth = 1; poly([p1, p2], false); ctx.stroke();
      if (!(d % 90)) { const q = P(Math.cos(a) * R * 1.09, Math.sin(a) * R * 1.09); ctx.fillStyle = "rgba(200,245,255,.9)"; ctx.fillText(["N", "E", "S", "W"][d / 90], q[0] - 4, q[1] + 4); } }
    // 関空: 島・滑走路・光の柱
    { const ra = rad(RWY_HDG), ux = Math.sin(ra), uy = Math.cos(ra), vx = uy, vy = -ux, L = 2.6 * km;
      ctx.fillStyle = "rgba(120,225,255,.12)"; ctx.strokeStyle = "rgba(120,225,255,.5)"; ctx.lineWidth = 1;
      poly([P(-ux * L - vx * L, -uy * L - vy * L), P(ux * L - vx * L, uy * L - vy * L), P(ux * L + vx * L, uy * L + vy * L), P(-ux * L + vx * L, -uy * L + vy * L)]); ctx.fill(); ctx.stroke();
      ctx.strokeStyle = "#ffd9a6"; ctx.lineWidth = 2.2; for (const off of [-1.1, 1.1]) { poly([P(-ux * 2 * km + vx * off * km, -uy * 2 * km + vy * off * km), P(ux * 2 * km + vx * off * km, uy * 2 * km + vy * off * km)], false); ctx.stroke(); }
      const b0 = P(0, 0, 0), b1 = P(0, 0, R * 0.32), g = ctx.createLinearGradient(b0[0], b0[1], b1[0], b1[1]); g.addColorStop(0, "rgba(255,190,110,.7)"); g.addColorStop(1, "rgba(255,190,110,0)");
      ctx.strokeStyle = g; ctx.lineWidth = 3; poly([b0, b1], false); ctx.stroke();
      for (let i = 0; i < 2; i++) { const u = (t * 0.5 + i / 2) % 1; ctx.strokeStyle = `rgba(255,173,74,${0.7 * (1 - u)})`; ctx.lineWidth = 1.2; poly(ring(3 * km + u * 14 * km, 0, 0, Math.PI * 2, 40)); ctx.stroke(); }
      ctx.fillStyle = "#ffd9a6"; ctx.font = "600 11px Rajdhani, monospace"; ctx.fillText(`KIX · RWY ${RWY}`, b1[0] + 8, b1[1] + 10); }
    // 最終進入のコース (地面) と 降りてくる道 (空中)。向きは本物の運用 (使っている滑走路) に合わせる
    { const f = LX(FIX); ctx.setLineDash([2, 6]); ctx.strokeStyle = "rgba(255,173,74,.45)"; ctx.lineWidth = 1; poly([P(f[0], f[1]), P(0, 0)], false); ctx.stroke();
      ctx.setLineDash([6, 6]); ctx.lineDashOffset = t * 12; ctx.strokeStyle = "rgba(255,173,74,.8)"; ctx.lineWidth = 1.4; poly([P(f[0], f[1], altZ(3000, R)), P(0, 0, 0)], false); ctx.stroke(); ctx.setLineDash([]); }
    // まわりの飛行機 (高度の分だけ浮かせて、地面に影と線)
    for (const a of others) { const [x, y] = LX(a.ll); if (Math.hypot(x, y) > R * 1.05) continue; const z = a.altFt === "ground" ? 0 : altZ(a.altFt, R);
      const g0 = P(x, y, 0), p = P(x, y, z), h = rad(a.trk), q = P(x + Math.sin(h) * 10, y + Math.cos(h) * 10, z);
      ctx.strokeStyle = "rgba(170,215,235,.18)"; ctx.lineWidth = 1; poly([g0, p], false); ctx.stroke(); ctx.fillStyle = "rgba(170,215,235,.3)"; ctx.fillRect(g0[0] - 1, g0[1] - 1, 2, 2);
      blip(p[0], p[1], { ...a, trk: deg(Math.atan2(q[0] - p[0], -(q[1] - p[1]))) }, 0.85); }
    // ゲストの便 (航跡・高さの線・本体・説明の札)
    if (shown && !landedAt) {
      const z = altZ(pos?.altFt ?? 0, R), [x, y] = LX(shown), g0 = P(x, y, 0), p = P(x, y, z);
      const tp = trail.map((q) => { const [tx, ty] = LX(q.ll); return P(tx, ty, altZ(q.alt, R)); });
      if (tp.length > 1) { ctx.strokeStyle = "rgba(255,110,130,.55)"; ctx.lineWidth = 2; poly([...tp, p], false); ctx.stroke(); ctx.strokeStyle = "rgba(255,110,130,.15)"; ctx.lineWidth = 6; poly([...tp, p], false); ctx.stroke(); }
      ctx.strokeStyle = "rgba(255,120,140,.6)"; ctx.setLineDash([2, 3]); ctx.lineWidth = 1; poly([g0, p], false); ctx.stroke(); ctx.setLineDash([]);
      ctx.strokeStyle = "rgba(255,120,140,.6)";
      ctx.beginPath(); ctx.ellipse(g0[0], g0[1], 9, 9 * Math.cos(tilt), 0, 0, 7); ctx.stroke();
      const nx = route[Math.min(route.length - 1, ki + 2)], [qx0, qy0] = LX(nx), q = P(qx0, qy0, z);
      void q; const hd = pos?.trk != null ? rad(pos.trk) : Math.atan2(qx0 - x, qy0 - y); // 進む向き (北 = 0)。実データは ADS-B の向き
      // 曲がるときは少し傾ける (前の向きとの差)
      const dh = Math.atan2(Math.sin(hd - lastHd), Math.cos(hd - lastHd)); bank = bank * 0.9 + Math.max(-0.5, Math.min(0.5, dh * 6)) * 0.1; lastHd = hd;
      const pitch = Math.max(-0.35, Math.min(0.2, Math.atan2(vs, Math.max(60, pos?.gsKt ?? 200) * 101.3) * 3));
      lockRing(p, t);
      plane3d(P, x, y, z, hd, pitch, bank, R * 0.024, t);
      callout(p[0], p[1], dl, t);
    }
    if (landedAt) { const u = Math.min(1, (Date.now() - landedAt) / 2200);
      for (let i = 0; i < 3; i++) { const v = Math.min(1, u * 1.3 - i * 0.15); if (v <= 0) continue; ctx.strokeStyle = `rgba(125,255,196,${0.9 * (1 - v)})`; ctx.lineWidth = 2.5; poly(ring(4 * km + v * R, 0)); ctx.stroke(); }
      const b0 = P(0, 0, 0), b1 = P(0, 0, R * 0.9), g = ctx.createLinearGradient(b0[0], b0[1], b1[0], b1[1]); g.addColorStop(0, `rgba(125,255,196,${0.8 * (1 - u * 0.6)})`); g.addColorStop(1, "rgba(125,255,196,0)"); ctx.strokeStyle = g; ctx.lineWidth = 6; poly([b0, b1], false); ctx.stroke(); }
    // 光の粒 (着陸)
    if (landedAt && !burst) { burst = true; for (let i = 0; i < 260; i++) { const a = Math.random() * Math.PI * 2, v = 1 + Math.random() * 4; SPARK.push({ x: 0, y: 0, z: 2, vx: Math.cos(a) * v, vy: Math.sin(a) * v, vz: 1 + Math.random() * 5, l: 1, c: 1 }); } }
    ctx.globalCompositeOperation = "lighter";
    for (let i = SPARK.length - 1; i >= 0; i--) { const q = SPARK[i]; q.x += q.vx; q.y += q.vy; q.z = Math.max(0, q.z + q.vz); q.vz -= q.c ? 0.12 : 0.01; q.l -= q.c ? 0.012 : 0.03; if (q.l <= 0) { SPARK.splice(i, 1); continue; }
      const p = P(q.x, q.y, q.z), sz = (q.c ? 2.2 : 1.6) * p[2]; ctx.fillStyle = q.c ? `rgba(140,255,200,${q.l})` : `rgba(255,${180 + 60 * q.l | 0},120,${q.l * 0.9})`; ctx.fillRect(p[0] - sz / 2, p[1] - sz / 2, sz, sz); }
    if (SPARK.length > 900) SPARK.splice(0, SPARK.length - 900);
    ctx.globalCompositeOperation = "source-over";
    if (!portrait && !short) tapes(cx, cy, R);
  }
  let lastHd = 0, bank = 0;
  /** 3D の飛行機 (ホログラムの質感: 面は半透明の青・縁は光る線・地面に影) */
  function plane3d(P: (x: number, y: number, z?: number) => [number, number, number], x: number, y: number, z: number, hd: number, pitch: number, roll: number, sc: number, t: number) {
    const ch = Math.cos(hd), sh = Math.sin(hd), cp = Math.cos(pitch), sp = Math.sin(pitch), cr = Math.cos(roll), sr = Math.sin(roll);
    const tw = (v: V): V => { const x1 = v[0] * cp - v[2] * sp, z1 = v[0] * sp + v[2] * cp, y2 = v[1] * cr - z1 * sr, z2 = v[1] * sr + z1 * cr;
      return [x + (x1 * sh + y2 * ch) * sc, y + (x1 * ch - y2 * sh) * sc, z + z2 * sc]; };
    const faces = MODEL.map((m) => { const w = m.f.map(tw), s2 = w.map((q) => P(q[0], q[1], q[2])), sd = w.map((q) => P(q[0], q[1], 0));
      const a = w[1].map((v, i) => v - w[0][i]), b = w[2].map((v, i) => v - w[0][i]); let n = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; const nl = Math.hypot(...n) || 1; n = n.map((v) => v / nl);
      const li = Math.abs(n[0] * LIGHT[0] + n[1] * LIGHT[1] + n[2] * LIGHT[2]);
      return { s2, sd, li, k: m.k, d: s2.reduce((acc, q) => acc + q[2], 0) / s2.length }; });
    // 影
    ctx.fillStyle = "rgba(0,10,18,.55)"; for (const f of faces) { ctx.beginPath(); f.sd.forEach((q, i) => (i ? ctx.lineTo(q[0], q[1]) : ctx.moveTo(q[0], q[1]))); ctx.closePath(); ctx.fill(); }
    // 機体を包む光
    { const c = P(x, y, z), g = ctx.createRadialGradient(c[0], c[1], 0, c[0], c[1], sc * 12 * c[2]); g.addColorStop(0, "rgba(120,220,255,.16)"); g.addColorStop(1, "rgba(120,220,255,0)"); ctx.fillStyle = g; ctx.fillRect(c[0] - sc * 12, c[1] - sc * 12, sc * 24, sc * 24); }
    faces.sort((p1, p2) => p1.d - p2.d);
    for (const f of faces) {
      ctx.beginPath(); f.s2.forEach((q, i) => (i ? ctx.lineTo(q[0], q[1]) : ctx.moveTo(q[0], q[1]))); ctx.closePath();
      const base = f.k === 2 ? [255, 190, 120] : [150, 230, 255];
      ctx.fillStyle = `rgba(${base[0]},${base[1]},${base[2]},${0.12 + 0.38 * f.li})`; ctx.fill();
      ctx.strokeStyle = `rgba(210,250,255,${0.55 + 0.35 * f.li})`; ctx.lineWidth = 0.7; ctx.stroke();
    }
    // 翼の端の灯 (左は赤・右は緑・点滅は白)
    const tip = (v: V, col: string) => { const w = tw(v), q = P(w[0], w[1], w[2]); ctx.fillStyle = col; ctx.beginPath(); ctx.arc(q[0], q[1], 1.8, 0, 7); ctx.fill(); };
    tip([-2.7, -5.4, 0.25], "#ff4d5e"); tip([-2.7, 5.4, 0.25], "#4dff9a"); if (Math.sin(t * 7) > 0.6) tip([-5.3, 0, 0.4], "#ffffff");
  }
  /** ロックオンの輪 (回る四角と三角) */
  function lockRing(p: [number, number, number], t: number) {
    const r = 22 + Math.sin(t * 3) * 2; ctx.save(); ctx.translate(p[0], p[1]); ctx.rotate(t * 0.8); ctx.strokeStyle = "rgba(255,90,110,.85)"; ctx.lineWidth = 1.3;
    for (let i = 0; i < 4; i++) { ctx.rotate(Math.PI / 2); ctx.beginPath(); ctx.arc(0, 0, r, -0.35, 0.35); ctx.stroke(); ctx.beginPath(); ctx.moveTo(r + 3, 0); ctx.lineTo(r + 8, -3); ctx.lineTo(r + 8, 3); ctx.closePath(); ctx.fillStyle = "rgba(255,90,110,.85)"; ctx.fill(); }
    ctx.restore();
  }
  /** ゲストの便の説明の札 (線でつなぐ) */
  let vs = 0;
  function callout(x: number, y: number, dl: number, t: number) {
    if (!pos) return;
    // 札は関空 (画面の真ん中) と反対側の上に出す
    const bw = 132, bh = 74, left = x < W / 2, bx = Math.max(8, Math.min(W - bw - 8, left ? x - bw - 40 : x + 40)), by = Math.max(W < 560 ? 150 : W < H ? 210 : 70, y - bh - 70);
    const ax = left ? bx + bw : bx;
    ctx.strokeStyle = "rgba(255,120,140,.8)"; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(x + (left ? -12 : 12), y - 14); ctx.lineTo(ax + (left ? 12 : -12), by + bh / 2); ctx.lineTo(ax, by + bh / 2); ctx.stroke();
    ctx.fillStyle = "rgba(20,8,14,.78)"; ctx.fillRect(bx, by, bw, bh); ctx.strokeStyle = "rgba(255,120,140,.85)"; ctx.strokeRect(bx + 0.5, by + 0.5, bw - 1, bh - 1);
    ctx.fillStyle = "rgba(255,120,140,.9)"; ctx.fillRect(bx, by, 3, bh);
    ctx.font = "600 16px Rajdhani, monospace"; ctx.fillStyle = "#ffe3e8"; ctx.fillText(`${FN.no}${RT ? `  ${RT.from.code}→${RT.to.code}` : ""}`, bx + 10, by + 18);
    ctx.font = "600 10px Rajdhani, monospace"; ctx.fillStyle = "rgba(255,200,210,.85)";
    const arrow = vs < -300 ? "▼" : vs > 300 ? "▲" : "▶";
    ctx.fillText(`ALT ${Math.round(pos.altFt).toLocaleString()} FT  ${arrow}${Math.abs(Math.round(vs / 100) * 100)}`, bx + 10, by + 36);
    ctx.fillText(`GS  ${Math.round(pos.gsKt)} KT`, bx + 10, by + 50);
    ctx.fillText(`DST ${Math.round(dl)} KM  · LOCK`, bx + 10, by + 64);
    if (Math.sin(t * 6) > 0) { ctx.fillStyle = "#ff5a70"; ctx.fillRect(bx + bw - 12, by + 8, 5, 5); }
  }
  /** 横向きの画面: 左に高度、右に速度のテープ (戦闘機の HUD のような目盛り) */
  function tapes(cx: number, cy: number, R: number) {
    if (!pos) return; void cx;
    const draw = (x: number, val: number, step: number, unit: string, right: boolean) => {
      const h = R * 1.1, y0 = cy - h / 2, px = 7 / step * 10; ctx.save(); ctx.beginPath(); ctx.rect(x - 70, y0, 140, h); ctx.clip();
      ctx.strokeStyle = "rgba(111,224,255,.5)"; ctx.fillStyle = "rgba(160,235,255,.75)"; ctx.font = "600 10px Rajdhani, monospace"; ctx.lineWidth = 1;
      const base = Math.floor(val / step) * step;
      for (let k = -14; k <= 14; k++) { const v = base + k * step, y = cy - (v - val) * (px / 10); if (v < 0) continue; const big = Math.round(v / step) % 5 === 0;
        ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + (right ? -1 : 1) * (big ? 12 : 6), y); ctx.stroke(); if (big) ctx.fillText(String(v), right ? x - 44 : x + 16, y + 3); }
      ctx.restore();
      ctx.strokeStyle = "rgba(111,224,255,.6)"; ctx.beginPath(); ctx.moveTo(x, cy - h / 2); ctx.lineTo(x, cy + h / 2); ctx.stroke();
      const bx = right ? x - 66 : x + 6; ctx.fillStyle = "rgba(4,16,26,.92)"; ctx.fillRect(bx, cy - 11, 60, 22); ctx.strokeStyle = "#6fe0ff"; ctx.strokeRect(bx + 0.5, cy - 10.5, 59, 21);
      ctx.fillStyle = "#eafcff"; ctx.font = "600 13px Rajdhani, monospace"; ctx.fillText(String(Math.round(val)), bx + 6, cy + 5); ctx.font = "600 8px Rajdhani, monospace"; ctx.fillStyle = "rgba(160,235,255,.7)"; ctx.fillText(unit, bx + 40, cy + 4);
    };
    draw(Math.max(40, W / 2 - R * 1.45), pos.altFt, 500, "FT", false);
    draw(Math.min(W - 40, W / 2 + R * 1.45), pos.gsKt, 10, "KT", true);
  }

  let lastEta = "", lastSeg = -1, lastMeta = 0;
  // 経路の目印: 降下開始 (T/D = 関空の 220 km 手前) と最終進入の入口 (FAF)
  $("#arWpT").style.left = `${Math.max(2, (1 - 220 / total) * 100)}%`; $("#arWpF").style.left = `${Math.min(98, (1 - finLen / total) * 100)}%`;
  const dialLast: Record<string, number> = {};
  const setDial = (id: string, v: number, max: number) => { const r = Math.max(0, Math.min(1, v / max)), k = Math.round(r * 400); if (dialLast[id] === k) return; dialLast[id] = k;
    const d = $(id) as unknown as SVGSVGElement; (d.querySelector(".v") as SVGPathElement).setAttribute("stroke-dasharray", `${(r * 100).toFixed(1)} 100`);
    (d.querySelector(".n") as SVGGElement).style.transform = `rotate(${-135 + r * 270}deg)`; (d.querySelector(".t") as SVGTextElement).textContent = Math.round(v).toLocaleString(); };
  function hud(dl: number) {
    const p = pos; if (!p) return;
    const prog = Math.max(0, Math.min(1, 1 - dl / total));
    $("#arD").innerHTML = `${Math.round(dl).toLocaleString()}<small>km</small>`; $("#arA").innerHTML = `${landedAt ? 0 : Math.round(p.altFt).toLocaleString()}<small>ft</small>`; $("#arS").innerHTML = `${Math.round(p.gsKt)}<small>kt</small>`;
    const pc = Math.round(prog * 1000) / 10; if (pc !== lastSeg) { lastSeg = pc; $("#arFill").style.width = `${pc}%`; $("#arPl").style.left = `${pc}%`; } $("#arPct").textContent = `${Math.round(prog * 100)}%`;
    setDial("#arDA", landedAt ? 0 : p.altFt, 40000); setDial("#arDS", p.gsKt, 600);
    const nowS = Math.floor(Date.now() / 1000); if (nowS !== lastMeta && shown) { lastMeta = nowS; const u = new Date().toISOString().slice(11, 19);
      $("#arMeta").innerHTML = `<span>LAT <b>${shown[0].toFixed(4)}N</b></span><span>LON <b>${shown[1].toFixed(4)}E</b></span><span>HDG <b>${String(Math.round(((deg(lastHd) % 360) + 360) % 360)).padStart(3, "0")}°</b></span><span>UTC <b>${u}</b></span><span>ADS-B <i>● LINK</i></span>`; }
    // 着陸までの時間 (残り距離と速度から)
    // 実データで、関空から離れていく便 (出発便など) は着陸の予想をしない
    const away = !!o.live && !landedAt && p.trk != null && shown != null && Math.abs(norm180(bearing(shown, KIX) - p.trk)) > 90;
    const sec = landedAt ? 0 : (dl / Math.max(150, p.gsKt * 1.852)) * 3600 * etaScale;
    const e = `${Math.floor(sec / 3600) ? `${Math.floor(sec / 3600)}:` : ""}${String(Math.floor((sec % 3600) / 60)).padStart(2, "0")}:${String(Math.floor(sec % 60)).padStart(2, "0")}`;
    const e2 = away ? "--:--" : e; if (e2 !== lastEta) { $("#arEta").textContent = e2; $("#arEta2").textContent = e2; lastEta = e2; }
    const ph = landedAt ? "LANDED" : away ? "OUTBOUND" : (p.vs ?? 0) > 500 ? "CLIMB" : dl < 12 ? "FINAL" : dl < 45 ? "APPROACH" : p.altFt < 30000 && dl < 260 ? "DESCENT" : "CRUISE";
    $("#arPh").textContent = ph;
    if (ph === "DESCENT") speak("ar-descent", "descent");
    if (!landedAt && !away && sec / 60 <= 2.2 && dl < 30) speak("ar-final", "final");
  }
  let etaScale = 1; // デモでは見せ方のために変える
  requestAnimationFrame(frame);
  return {
    el,
    traffic(list) { others = list; },
    update(p) { vs = p.vs ?? 0; pos = p; if (shown) { const l = trail[trail.length - 1]; if (!l || Math.abs(l.ll[0] - shown[0]) + Math.abs(l.ll[1] - shown[1]) > 0.004) { trail.push({ ll: shown, alt: p.altFt }); if (trail.length > 60) trail.shift(); } } },

    landed(at = Date.now()) {
      if (landedAt) return; landedAt = Date.now(); el.classList.add("landed");
      const hhmm = new Date(at).toLocaleTimeString("ja-JP", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Tokyo" });
      const outT = new Date(at + (o.exitMin ?? 45) * 60e3).toLocaleTimeString("ja-JP", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Tokyo" });
      $("#arTdT").textContent = `${o.flight} · KIX${o.terminal ? ` T${o.terminal}` : ""} · ${hhmm}`; $("#arTd").classList.add("on");
      speak("ar-landed", "landed", { f: o.flight });
      setTimeout(() => { $("#arTd").classList.remove("on"); const s = $("#arSeq"); s.classList.add("on");
        const items = [X.land.replace("{t}", hhmm + (o.terminal ? ` · T${o.terminal}` : "")), X.dad, X.out.replace("{t}", outT)];
        const ul = s.querySelector("ul")!; ul.innerHTML = items.map((x, i) => `<li><i>${i === items.length - 1 ? "◷" : "✓"}</i>${esc(x)}</li>`).join("");
        ul.querySelectorAll("li").forEach((li, i) => setTimeout(() => li.classList.add("on"), 300 + i * 450)); }, 2600);
    },
    stop() { alive = false; removeEventListener("resize", size); ro?.disconnect(); el.remove(); },
    set etaScale(v: number) { etaScale = v; },
  } as ArrivalRadar & { etaScale: number };
}

/** デモ: 出発地から関空まで、残り minutes 分を seconds 秒で飛ばす (最後の数分はゆっくり) */
export function simulate(r: ArrivalRadar, from: LL, minutes = 55, onLand?: () => void, onTick?: (simMin: number) => void, rwy: Rwy = "24"): () => void {
  const AP = approach(from, rwy), total = AP.total;
  const kmPerMin = (d: number) => (d > 150 ? 14.5 : d > 40 ? 7.4 + ((d - 40) / 110) * 7.1 : 4.6 + (d / 40) * 2.8);
  let d = 0; { let m = minutes, x = 0; while (m > 0) { x += kmPerMin(x) * 0.1; m -= 0.1; } d = Math.min(x, total - 1); }
  const at = (left: number): LL => along(AP, total - left);
  const alt = (left: number) => left > 220 ? 36000 : left > 25 ? 3000 + ((left - 25) / 195) * 33000 : (left / 25) * 3000;
  const gs = (left: number) => kmPerMin(left) * 60 / 1.852;
  let alive = true, prev = performance.now(), simMin = 0;
  const step = (now: number) => {
    if (!alive) return; const dt = Math.min(0.1, (now - prev) / 1000); prev = now;
    const rate = d > 60 ? 1.15 : 0.42; // 実際の 1 分 = デモの 1/rate 秒 (最後はゆっくり)
    d = Math.max(0, d - kmPerMin(d) * dt * rate); simMin += dt * rate; onTick?.(simMin);
    r.update({ ll: at(d), altFt: alt(d), gsKt: gs(d), vs: -((alt(d + 0.5) - alt(Math.max(0, d - 0.5))) / 1) * kmPerMin(d) });
    if (d <= 0.05) { r.landed(); onLand?.(); return; }
    requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
  return () => { alive = false; };
}
