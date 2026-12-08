/** Smartphone driving HUD over the existing cabin map. */
/* eslint-disable @typescript-eslint/no-explicit-any */
export interface DriveData {
  frac: number; remKm: number; eta: number | null; kmh: number | null; arrived: boolean;
  sub: { t: string; s: string } | null; lyr: { a: string; b: string } | null; song: { t: string; a: string } | null;
  qr: { img: string; k: string; t: string } | null;
}
export interface DriveCtx {
  host: () => HTMLElement;
  canShow: () => boolean;
  coverOk: () => boolean;
  layout: () => void;
  route: () => { key: string; dir: "in" | "out"; xy?: [number, number] } | null;
  data: () => DriveData | null;
}

export function createDrive(c: DriveCtx) {
  let hud: HTMLDivElement | null = null, iv = 0;
  const W = window as any;
  const bg = () => { W.__CAB_BG = !!W.__CAB_FX || !!W.__CAB_BGP || !!W.__CAB_RFX; };
  const text = (key: string, value: string) => {
    const el = hud?.querySelector<HTMLElement>(`[data-drive="${key}"]`);
    if (el && el.textContent !== value) el.textContent = value;
  };
  function show() {
    if (hud) return;
    const host = c.host();
    hud = document.createElement("div"); hud.className = "phoneDriveHud";
    hud.innerHTML = `<div class="phoneDriveStat"><span>KM/H <b data-drive="speed">—</b></span><span>KM <b data-drive="distance">—</b></span><span>MIN <b data-drive="eta">—</b></span></div><div class="phoneDriveWords" data-drive="words"><small data-drive="kind"></small><strong data-drive="line"></strong><span data-drive="next"></span><em data-drive="song"></em></div><div class="phoneDriveQr" data-drive="qr"><img data-drive="qr-img" alt=""><span data-drive="qr-label"></span></div>`;
    host.appendChild(hud); host.classList.add("phone-hud"); bg();
  }
  function hide() {
    if (!hud) return;
    hud.remove(); hud = null; c.host().classList.remove("phone-hud"); bg();
  }
  function push() {
    const d = c.data(); if (!hud || !d) return;
    text("speed", d.kmh == null ? "—" : String(Math.max(0, Math.round(d.kmh))));
    text("distance", Number.isFinite(d.remKm) ? Math.max(0, d.remKm).toFixed(1) : "—");
    text("eta", d.eta == null ? "—" : String(Math.max(0, Math.round(d.eta))));
    const talking = !!d.sub?.t, line = d.sub?.t || d.lyr?.a || "";
    text("kind", talking ? "ASTRAEA" : line ? "NOW PLAYING" : "");
    text("line", line); text("next", talking ? d.sub?.s || "" : d.lyr?.b || "");
    text("song", d.song?.t ? `${d.song.t}${d.song.a ? ` · ${d.song.a}` : ""}` : "");
    hud.querySelector<HTMLElement>('[data-drive="words"]')?.classList.toggle("on", !!line || !!d.song?.t);
    const qr = hud.querySelector<HTMLElement>('[data-drive="qr"]');
    qr?.classList.toggle("on", !!d.qr?.img);
    const img = hud.querySelector<HTMLImageElement>('[data-drive="qr-img"]');
    if (img && d.qr?.img && img.src !== d.qr.img) img.src = d.qr.img;
    text("qr-label", d.qr ? `${d.qr.k} · ${d.qr.t}` : "");
  }
  function tick() {
    if (!W.__CAB_LITE) { hide(); c.host().classList.remove("phone-map"); return; }
    if (W.__CAB_RFX) { hide(); bg(); return; }
    if (c.canShow() && c.route()) { show(); push(); } else hide();
    bg();
  }
  function start() { if (iv) return; if (W.__CAB_LITE) { c.host().classList.add("phone-map"); requestAnimationFrame(() => c.layout()); } iv = window.setInterval(tick, 1000); tick(); }
  function stop() { clearInterval(iv); iv = 0; hide(); if (W.__CAB_LITE) { c.host().classList.remove("phone-map"); requestAnimationFrame(() => c.layout()); } }
  return { start, stop, tick, suspend: hide, on: () => !!hud };
}
