/**
 * 自動 ON / OFF の「軽い」知らせ (お父さんの iPhone だけで送迎しているとき用)。
 *   車内画面 (地図・走行画面・ほかの 3D の演出) と同じ iPhone で動くので、roomHudFx2 (3D の傾き・大きな影・ガラスの重ね) は重すぎた
 *   (演出の記録で 1 秒に 1〜3 コマ、同時に部屋紹介のホログラムが落ちた)。
 *   こちらは上から降りてくる 1 枚の札だけ: CSS の変形 (translate / opacity) と小さな光の線だけで、3D・ぼかし・canvas なし。約 3.6 秒。
 */
const CSS = `
.rfb{position:fixed;left:50%;top:calc(env(safe-area-inset-top,0px) + 10px);z-index:2147483600;transform:translate(-50%,-140%);transition:transform .55s cubic-bezier(.2,.9,.3,1),opacity .5s;opacity:0;pointer-events:none;
 min-width:min(420px,92vw);max-width:92vw;padding:10px 16px 11px;border-radius:16px;background:rgba(4,14,26,.94);border:1px solid rgba(111,224,255,.45);color:#e6f8ff;font-family:-apple-system,"Hiragino Sans","PingFang SC",sans-serif;overflow:hidden}
.rfb.in{transform:translate(-50%,0);opacity:1}
.rfb.off{border-color:rgba(255,173,74,.5)}
.rfb .h{display:flex;align-items:center;gap:8px;font:700 11px ui-monospace,Menlo,monospace;letter-spacing:.2em;color:#6fe0ff}
.rfb.off .h{color:#ffad4a}
.rfb .h i{width:8px;height:8px;border-radius:50%;background:currentColor}
.rfb .h b{margin-left:auto;color:#7dffc4;letter-spacing:.12em;opacity:0;transition:opacity .3s}
.rfb.ok .h b{opacity:1}
.rfb .t{font-size:16px;font-weight:700;margin-top:4px}
.rfb .ps{display:flex;flex-wrap:wrap;gap:6px;margin-top:7px}
.rfb .ps span{font-size:12px;padding:3px 9px;border-radius:99px;border:1px solid rgba(111,224,255,.25);color:#8fb8cf;transition:color .3s,border-color .3s,background .3s}
.rfb .ps span.d{color:#04201a;background:#7dffc4;border-color:#7dffc4;font-weight:700}
.rfb::after{content:"";position:absolute;left:0;bottom:0;height:2px;width:100%;background:linear-gradient(90deg,transparent,#6fe0ff,transparent);transform:translateX(-100%);animation:rfbS 1.4s ease-in-out .3s 2}
.rfb.off::after{background:linear-gradient(90deg,transparent,#ffad4a,transparent)}
@keyframes rfbS{to{transform:translateX(100%)}}
`;
const NAME: Record<string, [string, string]> = { ac: ["エアコン", "空调"], ceil: ["明かり", "灯"], wa: ["和風ライト", "和风灯"], galaxy: ["ギャラクシー", "星空灯"] };

export function roomFxBanner(o: { kind: "on" | "off"; room: string; parts?: string[]; lang?: string }): Promise<void> {
  return new Promise((done) => {
    if (typeof document === "undefined") { done(); return; }
    if (!document.getElementById("rfbCss")) { const s = document.createElement("style"); s.id = "rfbCss"; s.textContent = CSS; document.head.appendChild(s); }
    const zh = o.lang !== "ja", on = o.kind === "on";
    const parts = (o.parts?.length ? o.parts : on ? ["ac", "ceil"] : ["ac", "ceil", "wa"]).filter((p) => NAME[p]);
    const el = document.createElement("div"); el.className = `rfb${on ? "" : " off"}`;
    const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]!));
    el.innerHTML = `<div class="h"><i></i>${on ? "ROOM · AUTO ON" : "ROOM · AUTO OFF"}<b>✓ ${on ? "READY" : "ALL OFF"}</b></div>
      <div class="t">${esc(o.room)} · ${on ? (zh ? "房间已准备" : "お部屋を準備") : (zh ? "已全部关闭" : "すべてオフ")}</div>
      <div class="ps">${parts.map((p) => `<span>${NAME[p][zh ? 1 : 0]}</span>`).join("")}</div>`;
    document.body.appendChild(el);
    requestAnimationFrame(() => requestAnimationFrame(() => el.classList.add("in")));
    const sp = el.querySelectorAll(".ps span");
    sp.forEach((s, i) => setTimeout(() => s.classList.add("d"), 700 + i * 350));
    setTimeout(() => el.classList.add("ok"), 700 + sp.length * 350 + 100);
    setTimeout(() => { el.classList.remove("in"); setTimeout(() => { el.remove(); done(); }, 600); }, 3600);
  });
}
