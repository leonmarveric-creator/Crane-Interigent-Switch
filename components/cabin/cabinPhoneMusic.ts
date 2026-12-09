/**
 * 📱 スマホだけで送迎しているとき (お父さんの iPhone = 車内画面も同じ iPhone) の音楽の操作。
 *   画面をタップすると、下から音楽のパネルがふわっと出る: カバー・曲名・進み具合 (触って移動)・⏮ ↺10 ⏯ ↻10 ⏭・「曲を選ぶ」。
 *   6 秒なにも触らなければ、ゆっくり消える (曲の一覧を開いている間は 12 秒)。もう一度タップでも消える。
 *   音楽そのものは同じ iPhone の HIROSHI DRIVE (親の画面) が鳴らしている → window.parent.__cabMusic を直接呼ぶ (サーバーを通さない・すぐ効く)。
 *   出発・BOOST などの演出の間 (__CAB_FX) は出さない。BOOST の曲の間は操作できない (その旨を出す)。
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
type GL = "ja" | "zh" | "en" | "ko";
export interface PhoneMusicApi {
  state(): { np: { id: string; pos: number; dur: number; on: boolean } | null; list: { id: string; title: string; artist: string | null; cover: string | null }[]; cur: string | null; boost: boolean } | null;
  toggle(): void; next(): void; prev(): void; skip(d: number): void; seek(s: number): void; pick(id: string): void;
}
const T: Record<GL, { pick: string; boost: string; none: string; close: string; tap: string }> = {
  ja: { pick: "曲を選ぶ", boost: "BOOST の曲の間は操作できません", none: "まだ曲が流れていません ▶ で再生", close: "閉じる", tap: "タップで音楽" },
  zh: { pick: "选择歌曲", boost: "BOOST 音乐播放中，暂时无法操作", none: "还没有播放音乐，按 ▶ 开始", close: "关闭", tap: "点一下控制音乐" },
  en: { pick: "Choose a song", boost: "Controls are paused during the BOOST track", none: "Nothing playing yet — tap ▶", close: "Close", tap: "Tap for music" },
  ko: { pick: "곡 선택", boost: "BOOST 곡이 나오는 동안은 조작할 수 없어요", none: "아직 재생 중인 곡이 없어요 ▶ 로 재생", close: "닫기", tap: "탭해서 음악" },
};
const CSS = `
.pmx{position:fixed;left:50%;bottom:calc(env(safe-area-inset-bottom,0px) + 12px);z-index:2147483000;width:min(560px,calc(100vw - 24px));transform:translate(-50%,24px);opacity:0;pointer-events:none;transition:opacity .45s,transform .45s cubic-bezier(.2,.9,.3,1);font-family:-apple-system,"Hiragino Sans","PingFang SC",sans-serif;color:#e8f8ff}
.pmx.on{opacity:1;transform:translate(-50%,0);pointer-events:auto}
.pmx.fade{transition:opacity 1.4s,transform 1.4s}
.pmx .pb{position:relative;border-radius:22px;padding:12px 14px 12px;background:linear-gradient(160deg,rgba(8,22,38,.9),rgba(3,10,20,.92));border:1px solid rgba(111,227,255,.35);box-shadow:0 0 30px rgba(111,227,255,.18),0 14px 40px rgba(0,0,0,.6);backdrop-filter:blur(14px) saturate(1.2);-webkit-backdrop-filter:blur(14px) saturate(1.2);overflow:hidden}
.pmx .pb::before{content:"";position:absolute;inset:0;background:repeating-linear-gradient(0deg,rgba(111,227,255,.035) 0 1px,transparent 1px 3px);pointer-events:none}
.pmx .ck{position:absolute;width:14px;height:14px;border:1.5px solid #6fe3ff}.pmx .k1{left:-1px;top:-1px;border-right:0;border-bottom:0;border-radius:22px 0 0 0}.pmx .k2{right:-1px;bottom:-1px;border-left:0;border-top:0;border-radius:0 0 22px 0}
.pmx .top{display:flex;align-items:center;gap:12px}
.pmx .cv{width:54px;height:54px;border-radius:12px;flex:none;background:#0b1a2a center/cover;border:1px solid rgba(111,227,255,.3);box-shadow:0 0 14px rgba(111,227,255,.25)}
.pmx .tt{min-width:0;flex:1}.pmx .tt b{display:block;font-size:16px;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.pmx .tt small{display:block;font-size:12.5px;color:#8fb8cf;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;margin-top:2px}
.pmx .eq{display:flex;gap:2px;align-items:flex-end;height:18px;margin-right:36px}.pmx .eq i{width:3px;background:#6fe3ff;border-radius:2px;height:30%;box-shadow:0 0 6px #6fe3ff}
.pmx.playing .eq i{animation:pmeq .9s ease-in-out infinite}.pmx .eq i:nth-child(2){animation-delay:.2s}.pmx .eq i:nth-child(3){animation-delay:.45s}.pmx .eq i:nth-child(4){animation-delay:.1s}
@keyframes pmeq{0%,100%{height:25%}50%{height:100%}}
.pmx .sk{margin:12px 2px 2px;position:relative;height:22px;touch-action:none}.pmx .sk .bar{position:absolute;left:0;right:0;top:9px;height:4px;border-radius:2px;background:rgba(111,227,255,.18)}.pmx .sk .fill{position:absolute;left:0;top:9px;height:4px;border-radius:2px;background:linear-gradient(90deg,#3fb6ff,#9ff0ff);box-shadow:0 0 10px #6fe3ff}.pmx .sk .kn{position:absolute;top:4px;width:14px;height:14px;margin-left:-7px;border-radius:50%;background:#e8fbff;box-shadow:0 0 12px #6fe3ff}
.pmx .tm{display:flex;justify-content:space-between;font:600 11px ui-monospace,Menlo,monospace;color:#7fa6bd;margin-top:-2px}
.pmx .ctl{display:flex;justify-content:space-between;align-items:center;margin-top:6px}
.pmx .ctl button{width:52px;height:48px;border-radius:14px;border:1px solid rgba(111,227,255,.25);background:rgba(111,227,255,.07);color:#e8f8ff;font-size:19px;display:flex;align-items:center;justify-content:center}
.pmx .ctl button.pp{width:66px;height:56px;border-radius:18px;font-size:22px;background:linear-gradient(135deg,#3fb6ff,#1b6fc7);border-color:transparent;box-shadow:0 0 18px rgba(63,182,255,.5)}
.pmx .ctl button:active{transform:scale(.94)}
.pmx .lb{margin-top:10px;width:100%;height:40px;border-radius:12px;border:1px solid rgba(111,227,255,.25);background:transparent;color:#bfe9ff;font-size:13.5px;font-weight:700;letter-spacing:.04em}
.pmx .ls{max-height:0;overflow:auto;transition:max-height .4s;margin:0 -4px}.pmx.list .ls{max-height:min(42vh,300px);margin-top:8px}
.pmx .ls button{display:flex;align-items:center;gap:10px;width:100%;padding:7px 8px;border:0;border-radius:10px;background:transparent;color:#e8f8ff;text-align:left}
.pmx .ls button.on{background:rgba(111,227,255,.12)}.pmx .ls button.on b{color:#9ff0ff}
.pmx .ls i{width:36px;height:36px;border-radius:8px;flex:none;background:#0b1a2a center/cover}.pmx .ls span{min-width:0}.pmx .ls b{display:block;font-size:14px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.pmx .ls small{display:block;font-size:11.5px;color:#7fa6bd}
.pmx .no{display:none;margin-top:8px;font-size:12.5px;color:#ffcf8a;text-align:center}.pmx.boost .no{display:block}.pmx.boost .ctl,.pmx.boost .sk,.pmx.boost .lb{opacity:.35;pointer-events:none}
.pmx .x{position:absolute;right:8px;top:8px;width:30px;height:30px;border-radius:50%;border:1px solid rgba(111,227,255,.25);background:rgba(0,0,0,.25);color:#9fc3d8;font-size:13px}
.pmhint{position:fixed;left:50%;bottom:calc(env(safe-area-inset-bottom,0px) + 10px);transform:translateX(-50%);z-index:2147482999;padding:5px 12px;border-radius:99px;font:600 11px -apple-system,sans-serif;letter-spacing:.06em;color:#9fdcff;background:rgba(3,12,22,.6);border:1px solid rgba(111,227,255,.22);opacity:0;transition:opacity 1s;pointer-events:none}
.pmhint.on{opacity:.9}
`;
const fmt = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]!));

export function createPhoneMusic(c: { lang: () => GL; active: () => boolean }) {
  const W = window as any;
  const api = (): PhoneMusicApi | null => { try { const m = (window.parent as any)?.__cabMusic; return m && typeof m.state === "function" ? m : null; } catch { return null; } };
  let el: HTMLElement | null = null, hint: HTMLElement | null = null, open = false, hideT = 0, raf = 0, listSig = "", dragging = false, hinted = false;
  let disposed = false, hintT = 0, fadeT = 0;
  function mount() {
    if (el) return;
    if (!document.getElementById("pmxCss")) { const s = document.createElement("style"); s.id = "pmxCss"; s.textContent = CSS; document.head.appendChild(s); }
    el = document.createElement("div"); el.className = "pmx";
    el.innerHTML = `<div class="pb"><i class="ck k1"></i><i class="ck k2"></i><button class="x" data-a="x">✕</button>
      <div class="top"><div class="cv"></div><div class="tt"><b></b><small></small></div><div class="eq"><i></i><i></i><i></i><i></i></div></div>
      <div class="sk"><div class="bar"></div><div class="fill"></div><div class="kn"></div></div><div class="tm"><span class="c">0:00</span><span class="d">0:00</span></div>
      <div class="ctl"><button data-a="prev">⏮</button><button data-a="b10">↺</button><button data-a="pp" class="pp">▶</button><button data-a="f10">↻</button><button data-a="next">⏭</button></div>
      <button class="lb" data-a="list"></button><div class="ls"></div><div class="no"></div></div>`;
    document.body.appendChild(el);
    hint = document.createElement("div"); hint.className = "pmhint"; document.body.appendChild(hint);
    el.addEventListener("click", (e) => {
      e.stopPropagation(); poke();
      const b = (e.target as HTMLElement).closest("button") as HTMLButtonElement | null; if (!b) return;
      const m = api(); const a = b.dataset.a, id = b.dataset.id;
      if (a === "x") { hide(); return; }
      if (a === "list") { el!.classList.toggle("list"); poke(); return; }
      if (!m) return;
      if (id) { m.pick(id); setTimeout(() => el?.classList.remove("list"), 350); }
      else if (a === "pp") m.toggle(); else if (a === "next") m.next(); else if (a === "prev") m.prev(); else if (a === "b10") m.skip(-10); else if (a === "f10") m.skip(10);
      try { navigator.vibrate?.(8); } catch { /* */ }
      setTimeout(render, 120);
    });
    // 進み具合: 触って移動
    const sk = el.querySelector(".sk") as HTMLElement;
    const at = (x: number) => { const r = sk.getBoundingClientRect(); return Math.max(0, Math.min(1, (x - r.left) / r.width)); };
    sk.addEventListener("pointerdown", (e) => { dragging = true; sk.setPointerCapture(e.pointerId); poke(); drag(at(e.clientX)); });
    sk.addEventListener("pointermove", (e) => { if (dragging) { poke(); drag(at(e.clientX)); } });
    sk.addEventListener("pointerup", (e) => { if (!dragging) return; dragging = false; const m = api(), s = m?.state(); if (m && s?.np?.dur) m.seek(at(e.clientX) * s.np.dur); });
  }
  function drag(u: number) { if (!el) return; (el.querySelector(".fill") as HTMLElement).style.width = `${u * 100}%`; (el.querySelector(".kn") as HTMLElement).style.left = `${u * 100}%`; }
  function render() {
    if (disposed || !el) return; const m = api(), s = m?.state() ?? null, L = T[c.lang()] ?? T.en;
    const list = s?.list ?? [], cur = list.find((x) => x.id === (s?.np?.id ?? s?.cur)) ?? null;
    (el.querySelector(".tt b") as HTMLElement).textContent = cur?.title ?? (s?.boost ? "⚡ SKY GATE BOOST" : "—");
    (el.querySelector(".tt small") as HTMLElement).textContent = cur?.artist ?? (s?.np ? "" : L.none);
    (el.querySelector(".cv") as HTMLElement).style.backgroundImage = cur?.cover ? `url("${cur.cover}")` : "";
    (el.querySelector("[data-a=pp]") as HTMLElement).textContent = s?.np?.on ? "❚❚" : "▶";
    (el.querySelector(".lb") as HTMLElement).textContent = `♫ ${L.pick}`; (el.querySelector(".no") as HTMLElement).textContent = L.boost;
    el.classList.toggle("playing", !!s?.np?.on); el.classList.toggle("boost", !!s?.boost);
    if (!dragging && s?.np) { const u = s.np.dur ? s.np.pos / s.np.dur : 0; drag(u); (el.querySelector(".tm .c") as HTMLElement).textContent = fmt(s.np.pos); (el.querySelector(".tm .d") as HTMLElement).textContent = fmt(s.np.dur || 0); }
    const sig = list.map((x) => x.id).join(",") + "|" + (cur?.id ?? "");
    if (sig !== listSig) { listSig = sig; (el.querySelector(".ls") as HTMLElement).innerHTML = list.map((x) => `<button data-id="${esc(x.id)}" class="${x.id === cur?.id ? "on" : ""}"><i style="${x.cover ? `background-image:url('${esc(x.cover)}')` : ""}"></i><span><b>${esc(x.title)}</b><small>${esc(x.artist ?? "")}</small></span></button>`).join(""); }
  }
  function loop() { if (disposed) return; render(); raf = window.setTimeout(loop, 500) as any; }
  /** 触った → 消える時間を延ばす */
  function poke() { clearTimeout(hideT); el?.classList.remove("fade"); hideT = window.setTimeout(() => { el?.classList.add("fade"); hide(); }, el?.classList.contains("list") ? 12000 : 6000); }
  function show() {
    if (disposed || !c.active() || W.__CAB_FX || !api()) return;
    mount(); open = true; render(); el!.classList.remove("fade", "list"); el!.classList.add("on"); hint?.classList.remove("on"); clearTimeout(raf); loop(); poke();
  }
  function hide() { if (!el) return; open = false; el.classList.remove("on"); clearTimeout(hideT); clearTimeout(raf); clearTimeout(fadeT); if (!disposed) fadeT = window.setTimeout(() => el?.classList.remove("fade", "list"), 1500); }
  /** 画面のどこかをタップ (走行画面の iframe からの知らせ・回送画面のタップ) */
  function tap() { if (open) hide(); else show(); }
  const onMsg = (e: MessageEvent) => { if (e.origin === location.origin && e.data && e.data.drv === 1 && e.data.tap) tap(); };
  const onClick = (e: MouseEvent) => {
    if (!c.active() || !api()) return;
    const t = e.target as HTMLElement; if (t.closest("button,a,input,select,textarea,.pmx,.menu,.airov,.leaflet-control,[role=dialog]")) return;
    tap();
  };
  function stop() { window.removeEventListener("message", onMsg); document.removeEventListener("click", onClick); hide(); }
  function dispose() {
    if (disposed) return;
    disposed = true; stop(); clearTimeout(hintT); clearTimeout(fadeT);
    el?.remove(); hint?.remove(); el = hint = null;
  }
  return {
    start() { if (disposed || !W.__CAB_LITE) return; window.addEventListener("message", onMsg); document.addEventListener("click", onClick);
      // 最初の 1 回だけ、どこを触ればいいかを小さく出す
      if (!hinted && api()) { hinted = true; mount(); hint!.textContent = `♫ ${(T[c.lang()] ?? T.en).tap}`; hint!.classList.add("on"); hintT = window.setTimeout(() => hint?.classList.remove("on"), 4000); } },
    stop, dispose, hide,
  };
}
