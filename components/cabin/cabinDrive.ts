/**
 * 📱 スマホだけのときの走行画面 (public/cabin/air/drive.html): 大阪湾の立体ホログラム + 到着まで・速度・次の場所 + 歌詞 ⇄ ASTRAEA の字幕。
 *   iPad の 3 列の画面をそのまま縮めるより軽く、見やすい。3D は大阪湾の模型だけで、1 秒に 1 回だけ描き直す (ほかの動きは CSS)。
 *   ほかの演出 (出発・BOOST・部屋紹介・到着など) が出ている間は、この画面を捨てて 3D を 1 つにする (iPhone 12 で落ちないように)。
 *   この画面が出ている間は、うしろの車内画面 (地図・HUD) を描かない (__CAB_BG)。
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
import { freeFrame } from "@/lib/cabinSafe";
import { fxLogStart, fxLogEnd } from "@/lib/cabinFxLog";

export interface DriveData {
  frac: number; remKm: number; eta: number | null; kmh: number | null; arrived: boolean;
  sub: { t: string; s: string } | null; lyr: { a: string; b: string } | null; song: { t: string; a: string } | null;
  qr: { img: string; k: string; t: string } | null;
}
export interface DriveCtx {
  host: () => HTMLElement;                 // 重ねる場所 (.stage)
  /** 出してよいか (ほかの演出・QR の画面・到着の画面が出ていない) */
  canShow: () => boolean;
  /** 走行画面の下に敷く暗い幕を出してよいか (送迎中で、到着の画面・QR の画面が出ていない)。演出の切り替わりで iPad 用の画面が一瞬見えないように */
  coverOk: () => boolean;
  /** 道 (key = t1 | t2 | rinku | hin | other)、向き、other のときの行き先 (Crane Nest からの m: 東 +x・南 +y) */
  route: () => { key: string; dir: "in" | "out"; xy?: [number, number] } | null;
  data: () => DriveData | null;
}

export function createDrive(c: DriveCtx) {
  let cover: HTMLDivElement | null = null;
  function setCover(on: boolean) {
    if (on && !cover) { cover = document.createElement("div"); cover.className = "drvCover"; cover.innerHTML = "<i></i><p>UNIT 01 · EN ROUTE</p>"; c.host().appendChild(cover); }
    if (cover) cover.classList.toggle("on", on);
  }
  let fr: HTMLIFrameElement | null = null, ready = false, iv = 0, goneAt = 0, setupKey = "";
  const W = window as any;
  const bg = () => { W.__CAB_BG = !!fr || !!W.__CAB_FX || !!W.__CAB_BGP || !!W.__CAB_RFX; };
  function onMsg(e: MessageEvent) {
    if (!fr || e.source !== fr.contentWindow || !e.data || e.data.drv !== 1) return;
    if (e.data.ready) { ready = true; setupKey = ""; push(); }
  }
  function show() {
    if (fr) return;
    if (Date.now() - goneAt < 1500) return; // ほかの演出を閉じてすぐは作らない (メモリを片づける時間)
    fr = document.createElement("iframe"); fr.className = "drvFr"; fr.title = "drive"; fr.setAttribute("aria-hidden", "true"); fr.tabIndex = -1;
    ready = false; setupKey = ""; pz = false;
    fr.src = "/cabin/air/drive.html?v=1"; c.host().appendChild(fr);
    fxLogStart("drive", () => (fr?.contentWindow as Window | null) ?? null);
    requestAnimationFrame(() => fr?.classList.add("on"));
    bg();
  }
  function hide() {
    if (!fr) return;
    fxLogEnd("drive"); const f = fr; fr = null; ready = false; goneAt = Date.now(); f.classList.remove("on"); freeFrame(f); bg();
  }
  function push() {
    if (!fr || !ready) return;
    const w = fr.contentWindow as any; if (!w?.__drv) return;
    const r = c.route(); if (!r) return;
    const k = `${r.key}:${r.dir}`;
    try { if (k !== setupKey) { setupKey = k; w.__drv.setup(r); } const d = c.data(); if (d) w.__drv.update(d); } catch { /* ignore */ }
  }
  let pz = false;
  function pause(on: boolean) {
    if (!fr || !ready) { pz = false; return; }
    if (pz === on) return; pz = on;
    try { (fr.contentWindow as any)?.__drv?.pause?.(on); } catch { /* ignore */ }
  }
  function tick() {
    if (!W.__CAB_LITE) { hide(); return; }
    setCover(!!c.route() && c.coverOk());
    pause(!!W.__CAB_RFX);
    if (W.__CAB_RFX) { W.__CAB_BG = true; return; } // お部屋の演出の間: 走行画面はそのまま (作り直さない・新しく作らない)。動き (CSS・3D) とうしろの地図は止める
    if (c.canShow() && c.route()) { show(); push(); bg(); } else hide();
  }
  function start() { if (iv) return; window.addEventListener("message", onMsg); iv = window.setInterval(tick, 1000); tick(); }
  function stop() { clearInterval(iv); iv = 0; window.removeEventListener("message", onMsg); hide(); setCover(false); }
  return { start, stop, tick, suspend: hide, on: () => !!fr };
}
