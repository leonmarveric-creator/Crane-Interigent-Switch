/* 📱 スマホだけのとき (/cabin?phone=1) の「大きな QR」。
 *   iPhone の画面では、右下のパネルの小さい QR は遠くから読めないので、画面いっぱいの白いカードで出す。
 *   - 走っている間は出さない (小さい案内だけ)。止まっているときは、お父さんの「QR」ボタンで出す
 *   - Crane Nest / 鶴屋2 に着いて止まったら、自動で出す (チェックイン → Wi-Fi → コンシェルジュ はタブで切り替え)
 *   - 90 秒で自動で閉じる */
import QRCode from "qrcode";

export type BigQrK = "ck" | "wifi" | "con" | "key" | "room" | "dep";
/** ck・wifi は QR の画像。ほかはページの URL (ここで QR にする)。無いものは null */
export type BigQrSrc = Partial<Record<BigQrK, string | null>>;
const IMG: BigQrK[] = ["ck", "wifi"];
/** 一緒に出すタブ (押した QR によって、関係のあるものだけ) */
/* お迎えの送迎は「コンシェルジュ」が先 (4 桁 → 自分の部屋 → そこでチェックイン・鍵・Wi-Fi)。チェックイン単体の QR は予備 */
const GROUP = (k: BigQrK): BigQrK[] => (k === "key" || k === "room" ? ["key", "room", "con"] : k === "dep" ? ["dep", "wifi"] : ["con", "ck", "wifi"]);
const TAB: Record<BigQrK, string> = { ck: "チェックイン", wifi: "Wi-Fi", con: "コンシェルジュ", key: "入口の鍵", room: "お部屋", dep: "旅立ちモード" };
export interface BigQr { show(k?: BigQrK, why?: string): boolean; hide(): void; on(): boolean; chip(msg: string, ms?: number): void; dispose(): void }

const SEC = 90;
const STEPS = `<span><b>1</b>扫码 <i>Scan</i></span><span><b>2</b>手机后4位 <i>Last 4</i></span><span><b>3</b>办理入住 <i>Check-in</i></span>`;
const T: Record<BigQrK, [string, string, string]> = {
  ck: ["CHECK-IN", "チェックイン", "カメラで読み取って、パスポートを登録<br>Passport check-in · 护照登记"],
  wifi: ["GUEST Wi-Fi", "Wi-Fi", "スキャンすると、そのままつながります<br>Scan to join · 扫码连接"],
  con: ["CONCIERGE", "コンシェルジュ", "チェックイン・お部屋の鍵・Wi-Fi はここから<br>Check-in, keys &amp; Wi-Fi · 入住登记・钥匙・Wi-Fi"],
  key: ["ENTRANCE KEY", "エントランスの鍵", "スキャンすると、入口の鍵が開けられます<br>Entrance key · 大门钥匙"],
  room: ["ROOM", "お部屋", "スキャンすると、お部屋のページが開きます<br>Your room · 房间"],
  dep: ["TRAVEL MODE", "旅立ちモード", "スキャンすると、旅立ちモードが開きます<br>Travel mode · 旅行模式"],
};
const CSS = `
#bqS{position:fixed;inset:0;z-index:2147483000;display:flex;flex-direction:column;align-items:center;justify-content:center;padding:16px 16px 90px;opacity:0;pointer-events:none;background:rgba(2,6,14,.88);transition:opacity .35s;-webkit-backdrop-filter:blur(8px);backdrop-filter:blur(8px);font-family:-apple-system,"Hiragino Sans","PingFang SC",system-ui,sans-serif}
#bqS.on{opacity:1;pointer-events:auto}
#bqS,#bqS *,#bqChip{box-sizing:border-box}
#bqS .bqc{width:min(92vw,420px);border-radius:32px;background:#fff;color:#0a1426;padding:16px 18px 14px;text-align:center;transform:translateY(60vh);transition:transform .55s cubic-bezier(.32,.72,0,1);box-shadow:0 40px 80px -30px rgba(120,190,255,.6)}
#bqS.on .bqc{transform:none}
#bqS .bqh{display:flex;align-items:center;justify-content:space-between}
#bqS .bqh small{font-size:11px;letter-spacing:.24em;font-weight:800;color:#3e6bd1}
#bqS .bqh button{width:38px;height:38px;border-radius:50%;border:0;background:#eef2f8;color:#3a4a66;font-size:16px;font-weight:700}
#bqS h2{margin:4px 0 2px;font-size:23px}
#bqS .bqd{font-size:13px;color:#55627a;line-height:1.5}
#bqS .bqb{position:relative;width:min(78vw,330px,46vh);aspect-ratio:1;margin:12px auto 10px;padding:8px;border-radius:20px;background:#fff;box-shadow:inset 0 0 0 1px #e3e9f3}
#bqS .bqb img{width:100%;height:100%;display:block;image-rendering:pixelated;object-fit:contain}
#bqS .bqb::before,#bqS .bqb::after{content:"";position:absolute;width:32px;height:32px;border:4px solid #3e8fff;border-radius:10px}
#bqS .bqb::before{left:-6px;top:-6px;border-right:0;border-bottom:0}#bqS .bqb::after{right:-6px;bottom:-6px;border-left:0;border-top:0}
#bqS .bqs{display:flex;justify-content:center;gap:4px;margin:8px 0 0}
#bqS .bqs span{display:flex;align-items:center;gap:4px;padding:4px 8px 4px 4px;border-radius:999px;background:#f1f5fb;font-size:11px;font-weight:700;color:#33425e;white-space:nowrap}
#bqS .bqs b{width:16px;height:16px;border-radius:50%;background:#3e6bd1;color:#fff;display:grid;place-items:center;font-size:10px}
#bqS .bqs i{font-style:normal;color:#8a95a8;font-weight:500;font-size:9.5px}
@media (max-width:380px){#bqS .bqs i{display:none}}
#bqS .bqt{display:flex;gap:6px}
#bqS .bqt button{flex:1;height:46px;border-radius:14px;border:1px solid #dde5f1;background:#f5f8fc;color:#33425e;font-size:13.5px;font-weight:800;padding:0 4px}
#bqS .bqt button.on{background:#0a1426;color:#fff;border-color:#0a1426}
#bqS .bqf{display:flex;align-items:center;justify-content:center;gap:8px;margin-top:10px;font-size:12px;color:#7a869d}
#bqS .bqf svg{width:18px;height:18px;transform:rotate(-90deg)}
#bqS .bql{margin-top:12px;font-size:12.5px;color:rgba(255,255,255,.7);text-align:center;line-height:1.6}
@media (orientation:landscape) and (max-height:620px){
 #bqS{padding:10px 70px}
 #bqS .bqc{width:min(94vw,720px);display:grid;grid-template-columns:auto 1fr;grid-template-rows:auto auto 1fr auto auto;column-gap:18px;text-align:left;padding:12px 16px}
 #bqS .bqb{grid-column:1;grid-row:1/6;width:min(80vh,330px);margin:0}
 #bqS .bqh,#bqS h2,#bqS .bqd,#bqS .bqs,#bqS .bqt,#bqS .bqf{grid-column:2}
 #bqS .bqs{justify-content:flex-start}
 #bqS .bqt{align-self:end}#bqS .bqf{justify-content:flex-start}#bqS .bql{display:none}}
#bqChip{position:fixed;left:50%;top:38%;transform:translateX(-50%);z-index:2147482999;max-width:92vw;padding:12px 20px;border-radius:16px;background:rgba(0,0,0,.84);border:1px solid rgba(140,190,255,.45);color:#fff;font:700 16px -apple-system,"Hiragino Sans",system-ui,sans-serif;box-shadow:0 10px 30px rgba(0,0,0,.5);white-space:nowrap;opacity:0;transition:opacity .35s;pointer-events:none}
#bqChip.on{opacity:1}`;

export function createBigQr(src: () => BigQrSrc): BigQr {
  if (!document.getElementById("bqCss")) { const st = document.createElement("style"); st.id = "bqCss"; st.textContent = CSS; document.head.appendChild(st); }
  const el = document.createElement("div"); el.id = "bqS";
  el.innerHTML = `<div class="bqc"><div class="bqh"><small></small><button aria-label="close">✕</button></div><h2></h2><div class="bqd"></div><div class="bqs" hidden></div>
<div class="bqb"><img alt="QR"></div><div class="bqt"></div>
<div class="bqf"><svg viewBox="0 0 36 36"><circle cx="18" cy="18" r="15" fill="none" stroke="#e3e9f3" stroke-width="4"/><circle class="rg" cx="18" cy="18" r="15" fill="none" stroke="#3e8fff" stroke-width="4" stroke-dasharray="94.2" stroke-linecap="round"/></svg><span></span></div></div><div class="bql"></div>`;
  const chipEl = document.createElement("div"); chipEl.id = "bqChip";
  document.body.appendChild(el); document.body.appendChild(chipEl);
  const q = <E extends Element>(s: string) => el.querySelector(s) as E;
  let left = SEC, iv: ReturnType<typeof setInterval> | null = null, cur: BigQrK = "ck", grp: BigQrK[] = GROUP("ck"), chipT: ReturnType<typeof setTimeout> | null = null, open = false;
  const tick = () => { (q<SVGCircleElement>(".rg")).style.strokeDashoffset = String(94.2 * (1 - left / SEC)); q<HTMLElement>(".bqf span").textContent = `${left}秒で自動で閉じます`; };
  async function img(k: BigQrK): Promise<string | null> {
    const u = src()[k] ?? null;
    if (!u || IMG.includes(k)) return u;
    const c = cache.get(u); if (c) return c;
    try { const d = await QRCode.toDataURL(u, { margin: 1, width: 720, errorCorrectionLevel: "M", color: { dark: "#0a1426", light: "#ffffff" } }); cache.set(u, d); return d; } catch { return null; }
  }
  const cache = new Map<string, string>();
  function tabs() {
    const s = src(), ks = grp.filter((k) => s[k]), box = q<HTMLElement>(".bqt");
    box.innerHTML = ks.length > 1 ? ks.map((k) => `<button data-k="${k}" class="${k === cur ? "on" : ""}">${TAB[k]}</button>`).join("") : "";
    box.querySelectorAll<HTMLButtonElement>("button").forEach((b) => { b.onclick = (e) => { e.stopPropagation(); void pick(b.dataset.k as BigQrK); }; });
  }
  async function pick(k: BigQrK) {
    cur = k; left = SEC; tick(); tabs();
    q<HTMLElement>(".bqh small").textContent = T[k][0]; q<HTMLElement>("h2").textContent = T[k][1]; q<HTMLElement>(".bqd").innerHTML = T[k][2];
    /* コンシェルジュ: お客様がすること 3 つ (読む → 電話番号の下 4 桁 → チェックイン) */
    const st = q<HTMLElement>(".bqs"); st.hidden = k !== "con"; st.innerHTML = k === "con" ? STEPS : "";
    const u = await img(k); if (cur !== k) return;
    const im = q<HTMLImageElement>(".bqb img"); if (u) im.src = u; else im.removeAttribute("src");
  }
  function hide() { open = false; el.classList.remove("on"); if (iv) { clearInterval(iv); iv = null; } }
  function show(k?: BigQrK, why?: string) {
    const s = src(); const k2: BigQrK | null = k && s[k] ? k : (["con", "ck", "wifi"] as BigQrK[]).find((x) => s[x]) ?? null;
    if (!k2) return false;
    grp = GROUP(k2);
    q<HTMLElement>(".bql").textContent = why || "お父さんのスマホをお客様に向けてください";
    void pick(k2); open = true; el.classList.add("on"); chipEl.classList.remove("on");
    if (iv) clearInterval(iv);
    iv = setInterval(() => { left--; tick(); if (left <= 0) hide(); }, 1000);
    return true;
  }
  q<HTMLButtonElement>(".bqh button").onclick = (e) => { e.stopPropagation(); hide(); };
  el.onclick = (e) => { if (e.target === el) hide(); };
  return {
    show, hide, on: () => open,
    chip(msg, ms = 5000) { if (open) return; chipEl.textContent = msg; chipEl.classList.add("on"); if (chipT) clearTimeout(chipT); chipT = setTimeout(() => chipEl.classList.remove("on"), ms); },
    dispose() { hide(); if (chipT) clearTimeout(chipT); el.remove(); chipEl.remove(); },
  };
}
