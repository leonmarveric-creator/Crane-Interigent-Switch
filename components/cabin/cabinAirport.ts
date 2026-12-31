/**
 * ✈ 空港案内 (お父さんのスマホの「✈ 空港」ボタン → 車内 iPad)
 *   airport_how          … お迎えのとき「明日どうやって空港へ？」: 2 つの行き方 (無料送迎＋電車 / 車で直接) をホログラムで比較 → 最後に QR
 *   airport_r1/r2/r1t2/r2t2/t1/t2  … 降りたあとの道順 (r?t2 = りんくうから電車で第2ターミナルへ) (りんくう大屋根 / 5 番出口 / 関空 T1 / T2) の詳しいナビ
 *   中身は public/airport/*.html。声と効果音は iPad アプリの音声 (タップ済み) を借りて鳴らす。案内中はスマホの音楽を小さく (20%) にする
 */
import QRCode from "qrcode";
import type { GLang } from "@/lib/cabinGeo";
import { holoQs } from "@/lib/cabinHolo";
import { fxSafeInit, fxRun, fxMark, fxSafe, freeFrame, fxClosing } from "@/lib/cabinSafe";
import { fxLogStart, fxLogEnd, fxLogNote } from "@/lib/cabinFxLog";
import { playbackSession } from "@/lib/iosAudio";

const GUIDE_L: Record<GLang, string> = { zh: "zh-hans", ja: "ja", en: "en", ko: "ko" };

export interface AirportCtx {
  host: () => HTMLElement;               // 重ねる場所 (.stage)
  /** 演出が始まる直前: 送迎画面の声 (道案内・AI) を止める (重ねない) */
  hush?: () => void;
  lang: () => GLang;
  ac: () => AudioContext | null;          // iPad アプリの AudioContext (タップで解錠済み)
  duck: (sec: number) => void;            // スマホの音楽を小さくする (秒)
  sfx: (k: string) => void;
  /** 枠を閉じたとき (あとの案内・QR を続ける) */
  onClose?: () => void;
}

export function createAirport(c: AirportCtx) {
  let imgs: string[] = [];
  let el: HTMLElement | null = null, fr: HTMLIFrameElement | null = null, duckT = 0, closeT = 0, maxT = 0, dogT = 0, cur: string | null = null, closedAt = 0;
  fxSafeInit();
  /** 衛星リンクの演出: new (最新・既定) / v1 / old */
  /** スマホだけのとき (お父さんの iPhone) は、いつも新しい演出 (軽い・本格版)。iPad は ⚙ で選べる (前の演出も残す) */
  const phone = () => !!(window as any).__CAB_LITE;
  const ls = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
  const satMode = (): "holo" | "new" | "v1" | "old" => { if (phone()) return "holo"; const v = ls("cabSat"); return v === "old" || v === "v1" || v === "new" ? v : "holo"; };
  const satNew = () => satMode() !== "old";
  /** お見送りの出発の演出: unit01 (既定) = 1 号車の出発シーケンス (忘れ物チェック・点検・分解・ライト・ルート) / holo = 前の出発のホログラム */
  const depMode = (): "unit01" | "holo" => (!phone() && ls("cabDep") === "holo" ? "holo" : "unit01");
  /** お見送りの到着: unit01 = 1 号車の到着 (軽い・建物のホログラム) / holo = 前の到着のホログラム (詳しいナビと QR つき)。スマホは unit01、iPad の既定は holo */
  const arrMode = (): "unit01" | "holo" => { if (phone()) return "unit01"; return ls("cabArr") === "unit01" ? "unit01" : "holo"; };
  /** お迎え (迎え先に近づく・乗車して Crane Nest へ): unit01 = 1 号車のお迎え / holo = 前の演出 (近づくときの到着のホログラムだけ)。スマホは unit01 */
  const pickMode = (): "unit01" | "holo" => { if (phone()) return "unit01"; return ls("cabPick") === "unit01" ? "unit01" : "holo"; };
  /** BOOST (スカイゲートブリッジ): unit01 = 1 号車の BOOST (点検・点火・巡航) / classic = 前の地図の上の BOOST。スマホは unit01 */
  const boostMode = (): "unit01" | "classic" => { if (phone()) return "unit01"; return ls("cabBoost") === "unit01" ? "unit01" : "classic"; };
  /** スマホの画質の指定 (光の点 1/3・画質 0.7 倍・24 コマ) */
  const hqSet = (q: URLSearchParams) => { const hq = (window as any).__CAB_HQ as string | undefined; if (hq) { q.set("q", hq === "xs" || hq === "off" ? "ul" : hq); if (hq === "xs" || hq === "off") q.set("xs", "1"); } };
  const lite = () => { try { return localStorage.getItem("cabAirFull") !== "1"; } catch { return true; } }; // 古い iPad でも軽く動くように、普段は軽量版
  function mount() {
    if (el) return;
    el = document.createElement("div"); el.className = "airov";
    el.innerHTML = `<button class="airx" aria-label="close">✕</button><button class="airback" aria-label="back"></button>`;
    (el.querySelector(".airback") as HTMLElement).onclick = () => close();
    el.classList.add("fix"); document.body.appendChild(el); // 画面全体 (iPad / iPhone の縦・横に合わせる)
    (el.querySelector(".airx") as HTMLElement).onclick = () => close();
  }
  /* スマホを回したとき (縦 ⇄ 横): 演出の枠はすぐには作り直さない。回している最中に 3D を作り直すと、車内画面の並べ替えと重なって iPhone が落ちやすい。
     いったん今の大きさのまま画面に合わせて縮めて見せ、1.2 秒落ち着いてから 1 回だけ新しい大きさにする (iPad は今までどおり) */
  let fw = 0, fh = 0, rzT = 0;
  function fitFrame(settle = false) {
    const f = fr; if (!f || !(window as any).__CAB_LITE) return;
    const W = window.innerWidth, H = window.innerHeight; if (!W || !H) return;
    if (!fw || settle) { fw = W; fh = H; }
    f.style.left = "50%"; f.style.top = "50%"; f.style.right = "auto"; f.style.bottom = "auto"; f.style.width = fw + "px"; f.style.height = fh + "px";
    f.style.transform = `translate(-50%,-50%) scale(${Math.min(W / fw, H / fh)})`;
  }
  window.addEventListener("resize", () => { if (!fr || !(window as any).__CAB_LITE) return; fitFrame(); clearTimeout(rzT); rzT = window.setTimeout(() => fitFrame(true), 1200); });
  /* 🔇 iPad の音の見張り: 演出の音は iPad から出す (出発と衛星リンクは、スマホが鳴らせるときはスマホから)。
     iPad の音が止まっていると (開き直したあとまだ画面に触れていない・しばらく放っておいた など) 演出が無音になるので、
     「タップで音を出す」ボタンを演出の上に出す (最初の「画面をタップ」は演出のうしろに隠れてしまうため)。記録にも残す */
  let sndT = 0, sndIv = 0, sndEl: HTMLElement | null = null;
  const cabAC = (): AudioContext | null => { try { return ((window as any).__cabAC as AudioContext) ?? null; } catch { return null; } };
  function sndHide() { clearInterval(sndIv); sndIv = 0; sndEl?.classList.remove("on"); }
  function sndWatch(k: string) {
    clearTimeout(sndT); sndHide();
    // iPad が「消音モード」でも演出の効果音が鳴るように、演出のたびに「音楽アプリと同じ扱い」にしなおす (前は画面をタップしたときだけ。
    // 開き直したあとタップしないまま演出が始まると、消音モードの iPad では効果音だけ鳴らなかった)
    playbackSession();
    if ((window as any).__CAB_LITE) return; // スマホだけのときは HIROSHI DRIVE の「タップで音を出す」が受け持つ
    sndT = window.setTimeout(() => {
      if (!el?.classList.contains("on") || cur !== k) return;
      const a = cabAC(), st = a ? String(a.state) : "none";
      let ses = ""; try { ses = String((navigator as any).audioSession?.type ?? "-"); } catch { /* */ }
      fxLogNote(`au ${k} ${st} ${ses}`);
      if (st === "running") return;
      if (!sndEl) {
        sndEl = document.createElement("button"); sndEl.className = "airsnd"; el.appendChild(sndEl);
        sndEl.onclick = (e) => {
          e.stopPropagation();
          try { (window as any).__cabTap?.(); } catch { /* */ }
          const b = cabAC() ?? c.ac(); (window as any).__cabAC = b;
          try { void b?.resume(); if (b) { const s0 = b.createBufferSource(); s0.buffer = b.createBuffer(1, 1, 22050); s0.connect(b.destination); s0.start(0); } } catch { /* */ }
          try { (fr?.contentWindow as any)?.__cabSound?.(); } catch { /* */ }
          setTimeout(() => { if (cabAC()?.state === "running") { fxLogNote(`au ${k} tapped`); sndHide(); } }, 400);
        };
      }
      sndEl.innerHTML = "🔇 <b>タップで音を出す</b><small>TAP FOR SOUND</small>"; sndEl.classList.add("on");
      sndIv = window.setInterval(() => { if (!el?.classList.contains("on") || cabAC()?.state === "running") sndHide(); }, 1000);
    }, 1500);
  }
  /** 演出ごとに新しい iframe (前の演出のメモリを持ち越さない) */
  function frame() {
    try { c.hush?.(); } catch { /* */ }
    mount(); if (!el) return null;
    if (!fr) { fr = document.createElement("iframe"); fr.title = "airport"; fr.allow = "autoplay"; el.insertBefore(fr, el.firstChild); fw = 0; fitFrame(); }
    return fr;
  }
  /** 見張り: 落ちた印・3D が止まったら閉じる・固まったら閉じる。k = どの演出か (安全モードの印に使う) */
  let endHow: "ok" | "stall" | "lost" = "ok";
  function guard(k: string) {
    if (cur) fxLogEnd(cur);
    cur = k; fxRun(k); endHow = "ok"; fxLogStart(k, () => (fr?.contentWindow as Window | null) ?? null, { safe: fxSafe(k) });
    sndWatch(k);
    const w = window as any; w.__cabAirLost = () => { if (cur) fxMark(cur); endHow = "lost"; close(); };
    clearInterval(dogT); let low = 0; const t0 = Date.now();
    dogT = window.setInterval(() => {
      // スマホだけ (軽量) の夜桜: 演出のページが 3D の上に重ねる全画面の花びら (iPhone の 3 倍の画素の canvas を毎コマ描き直す) は止める。色は夜桜のまま
      try { if (w.__CAB_LITE && w.__CAB_BLOOM) { const pc = fr?.contentDocument?.getElementById("bloomPet") as HTMLCanvasElement | null; if (pc && pc.width > 1) { pc.style.display = "none"; pc.width = pc.height = 1; } } } catch { /* */ }
      if (document.hidden || Date.now() - t0 < 8000) { low = 0; return; }
      let f = 99; try { f = (fr?.contentWindow as any)?.__fps ?? 99; } catch { /* */ }
      low = f < 4 ? low + 1 : 0;
      if (low >= 6) { if (cur) fxMark(cur); endHow = "stall"; close(); } // 6 秒ほぼ止まったまま → 無理せず閉じて次へ (次からこの演出は安全モード)
    }, 1000);
  }
  const sq = (k: string) => (fxSafe(k) ? "&safe=1" : "");
  /** スマホだけのとき: HIROSHI DRIVE (いちばん外) で指で準備した音を借りる (枠の中の音は iPhone が鳴らさないことがある) */
  const topAC = (): AudioContext | null => { try { const t = window.top as any; return t && t !== window && t.__topAC && t.__topAC.state !== "closed" ? t.__topAC : null; } catch { return null; } };
  /** スマホ: 演出が出ている間は、うしろの車内画面 (地図・HUD) を描かない (重さを半分に)。終わったら戻す */
  const fx = (on: boolean) => { const w = window as any; if (!w.__CAB_LITE) return; w.__CAB_FX = on; w.__CAB_BG = on || !!w.__CAB_BGP || !!w.__CAB_RFX || !!w.__CAB_TRNV; document.documentElement.classList.toggle("fxon", on); try { if (window.parent !== window) window.parent.postMessage({ cab: 1, fx: on }, location.origin); } catch { /* ignore */ } };
  /** スマホ: 演出のあと地図に戻るまでの約 1.2 秒に出すつなぎ (文字と線だけ・CSS のアニメーションだけで軽い) */
  function bridge() {
    if (!(window as any).__CAB_LITE) return;
    let b = document.getElementById("cabBridge");
    if (!b) { b = document.createElement("div"); b.id = "cabBridge"; b.innerHTML = `<div><i></i><p>NAVIGATION RESUMING</p><s><b></b></s></div>`; document.body.appendChild(b); }
    b.classList.remove("on"); void b.offsetWidth; b.classList.add("on");
    setTimeout(() => b!.classList.remove("on"), 1450);
  }
  /** スマホで「演出なし」: 3D は出さずに、終わったことにして次 (QR など) へ */
  const off = () => (window as any).__CAB_HQ === "off";
  function skip() { mount(); if (!el) return; el.classList.add("on"); setTimeout(close, 60); }
  function close() {
    if (!el) return; if (cur) { fxLogEnd(cur, endHow); fxClosing(); } cur = null; closedAt = Date.now();
    clearInterval(duckT); clearTimeout(closeT); clearTimeout(maxT); clearInterval(dogT); duckT = closeT = maxT = dogT = 0;
    el.classList.remove("on", "scan"); clearTimeout(sndT); sndHide(); clearTimeout(rzT);
    // 順番が大事 (iPhone で落ちないように): ① 3D と音をすぐ捨てる → ② 1.2 秒おいて (メモリが片づいてから) うしろの車内画面を描き直す
    const f = fr; fr = null; if (f) freeFrame(f);
    bridge();
    setTimeout(() => { if (!el?.classList.contains("on")) fx(false); }, (window as any).__CAB_LITE ? 3000 : 1200); // スマホ: 演出の片づけと、地図の描き直し (新しい場所のタイルを一気に読む) を重ねない
    setTimeout(() => { if (!cur) fxRun(null); }, (window as any).__CAB_LITE ? 9000 : 6000); // 描き直しの途中で落ちても「この演出で落ちた」とわかるように、印は少しあとで消す
    c.duck(1); // すぐ音楽を戻す (1 秒後)
    // スマホ: 演出を閉じたあと 15 秒は、地図・舞うものを軽く描く (3D の片づけと地図の描き直しが重なって落ちていた: 12/31 22:53・1/1 6:54)
    if ((window as any).__CAB_LITE) (window as any).__CAB_CALM = Date.now() + 15000;
    try { c.onClose?.(); } catch { /* */ }
  }
  function open(cmd: string) {
    const fr = frame(); if (!el || !fr) return; fx(true); guard("cmp");
    const w = window as any; w.__cabAC = topAC() ?? c.ac(); try { w.__cabAC?.resume?.(); } catch { /* ignore */ }
    const l = c.lang(), gl = GUIDE_L[l] ?? "en";
    const guestUrl = `${location.origin}/airport/guide.html#${gl}`;
    w.__cabAirDone = () => { clearTimeout(closeT); closeT = window.setTimeout(close, 45000); }; // 比較が終わったら QR を 45 秒見せて閉じる
    let src: string;
    const hq = (window as any).__CAB_HQ as string | undefined, qq = hq ? `&${holoQs(hq)}${hq !== "std" ? "&lt=1" : ""}` : "";
    if (cmd === "airport_how") src = `/cabin/air/${lite() ? "arrive" : "arrive-full"}.html?s=cmp&l=${l}${qq}${sq("cmp")}`; // 新しい比較 (ルート A: 車 → 乗り換え → 電車)
    else {
      const d = cmd.slice(8); // r1 r2 (りんくう → 電車 → 第1) / r1t2 r2t2 (りんくう → 電車 → 第2: 無料シャトルバス) / t1 t2 (車で直接)
      const rail = /^r[12]/.test(d), to = d.endsWith("t2") ? "t2" : "t1";
      src = rail ? `/airport/guide.html#cab&l=${gl}&m=train&d=${to}&r=${d[1] === "2" ? 2 : 1}&s=2` : `/airport/guide.html#cab&l=${gl}&m=car&d=${d}&r=1&s=3`;
    }
    fr.onload = async () => {
      try { const svg = await QRCode.toString(guestUrl, { type: "svg", errorCorrectionLevel: "M", margin: 2, color: { dark: "#0a1426", light: "#ffffff" } }); (fr?.contentWindow as any)?.__setQr?.(svg); } catch { /* ignore */ }
    };
    fr.src = src; el.classList.add("on");
    // 案内のあいだ、スマホの音楽はずっと小さめ (20%)
    clearInterval(duckT); c.duck(30); duckT = window.setInterval(() => c.duck(30), 25000);
    clearTimeout(maxT); maxT = window.setTimeout(close, 6 * 60 * 1000);
  }
  /** 到着のホログラム演出 (お見送り: 着いたとき自動 / お迎え: 迎え先に近づいたとき)。最後に「詳しいナビ」ボタンと QR、お見送りはアストレアの最後のひとこと */
  function arrive(o: { s: "t1" | "t2" | "r1" | "r2" | "hin" | "pick" | "pick2" | "pickh" | "pickr1" | "pickr2" | "dep_t1" | "dep_t2" | "dep_r" | "dep_h"; name?: string | null; flight?: string | null; room?: string | null; pax?: number | null; lang?: GLang; /** 上空レーダーから: 機体スキャンだけ (お迎えの続き・声は無し) */ scan?: boolean; /** 間に合わないとき: 短い版 (寄り道の説明を飛ばす・道順のボタンを先に) */ quick?: boolean; /** 終わってから閉じるまで (ms)。出発の演出はすぐ閉じて地図へ */ closeMs?: number }) {
    if (off()) { skip(); return; }
    const fr = frame(); if (!el || !fr) return; fx(true); const gk = "arr_" + o.s; guard(gk);
    const w = window as any; w.__cabAC = topAC() ?? c.ac(); try { w.__cabAC?.resume?.(); } catch { /* ignore */ }
    const l = o.lang ?? c.lang(), gl = GUIDE_L[l] ?? "en";
    const q = new URLSearchParams({ s: o.s, l }); const hq = (window as any).__CAB_HQ as string | undefined; if (hq) { q.set("q", hq === "xs" || hq === "off" ? "ul" : hq); if (hq === "xs" || hq === "off") q.set("xs", "1"); if (hq !== "std") q.set("lt", "1"); }
    if (o.name) q.set("nm", o.name); if (o.flight) q.set("fl", o.flight); if (o.room) q.set("rm", o.room); if (o.pax) q.set("np", String(o.pax)); if (o.scan) q.set("scan", "1"); if (o.quick) q.set("qk", "1"); if (fxSafe(gk)) q.set("safe", "1");
    const guestUrl = /^(pick|dep_)/.test(o.s) || o.s === "hin" ? null : `${location.origin}/airport/guide.html#${gl}`; // 日根野駅は詳しいナビがまだ無い (出発の演出は QR なし)
    const keep = (w.__CAB_LITE && /^pick/.test(o.s)) ? Math.min(o.closeMs ?? 60000, 15000) : (o.closeMs ?? 60000); // スマホ: お迎えの演出は早めに閉じる (待っている間 3D を動かし続けない)
    w.__cabAirDone = () => { clearTimeout(closeT); closeT = window.setTimeout(close, keep); };
    fr.onload = async () => {
      try { if (imgs.length) (fr?.contentWindow as any)?.__setImgs?.(imgs); } catch { /* ignore */ }
      if (!guestUrl) return;
      try { const svg = await QRCode.toString(guestUrl, { type: "svg", errorCorrectionLevel: "M", margin: 2, color: { dark: "#0a1426", light: "#ffffff" } }); (fr?.contentWindow as any)?.__setQr?.(svg); } catch { /* ignore */ }
    };
    fr.src = `/cabin/air/${lite() ? "arrive" : "arrive-full"}.html?${q}`; el.classList.add("on"); // /cabin/ の下 = 「このスマホに保存」で保存される
    clearInterval(duckT); c.duck(30); duckT = window.setInterval(() => c.duck(30), 25000);
    clearTimeout(maxT); maxT = window.setTimeout(close, 6 * 60 * 1000);
  }
  /** ✈ 上空レーダーを押したとき: 関空の機体スキャン (お迎えの到着ホログラムと同じ。着陸する便をロックオン)。左上の「‹ 地図に戻る」でいつでも戻る */
  function scan(o: { t2?: boolean; flight?: string | null }) {
    if (el?.classList.contains("on")) return;
    mount(); if (!el) return;
    const l = c.lang(), b = el.querySelector(".airback") as HTMLElement;
    b.textContent = ({ ja: "‹ 地図に戻る", en: "‹ Back to map", zh: "‹ 返回地图", ko: "‹ 지도로 돌아가기" } as Record<string, string>)[l] ?? "‹ Back";
    el.classList.add("scan");
    arrive({ s: o.t2 ? "pick2" : "pick", flight: o.flight ?? null, lang: l, closeMs: 30000, scan: true });
  }
  /** 🚗 1 号車の出発シーケンス (お見送りの出発直後)。public/cabin/air/depart.html。忘れ物チェックの声も中に入っている (約 40 秒) */
  /** m = "pick": 迎えに行くときの出発 (回送・お父さん向け): 忘れ物チェックの代わりに MISSION BRIEF (ゲスト・便・着陸・待ち合わせ)、最後は「お迎えに行きましょう」 */
  function depart(o: { s: "dep_t1" | "dep_t2" | "dep_r" | "dep_h"; flight?: string | null; km?: number | null; min?: number | null; hum?: boolean; m?: "pick"; gn?: string | null; eta?: string | null; pt?: string | null; lang?: string; /** 送迎を始めたスマホの UNIT (1〜4): 表示とセリフが変わる */ u?: number | null }) {
    if (off()) { skip(); return; }
    const fr = frame(); if (!el || !fr) return; fx(true); guard("dep_unit01");
    const w = window as any; w.__cabAC = topAC() ?? c.ac(); try { w.__cabAC?.resume?.(); } catch { /* ignore */ }
    const q = new URLSearchParams({ s: o.s, l: o.lang ?? c.lang(), hum: o.hum ? "1" : "0" });
    if (o.flight) q.set("fl", o.flight); if (o.km) q.set("km", o.km.toFixed(1)); if (o.min) q.set("min", String(Math.round(o.min)));
    if (fxSafe("dep_unit01")) q.set("safe", "1");
    if (o.u && o.u >= 1 && o.u <= 4) q.set("u", String(o.u));
    if (o.m === "pick") { q.set("m", "pick"); if (o.gn) q.set("gn", o.gn); if (o.eta) q.set("eta", o.eta); if (o.pt) q.set("pt", o.pt); }
    const hq = (window as any).__CAB_HQ as string | undefined; if (hq) { q.set("q", hq === "xs" || hq === "off" ? "ul" : hq); if (hq === "xs" || hq === "off") q.set("xs", "1"); } // スマホ: 光の点 1/3・画質 0.7 倍・24 コマ
    w.__cabAirDone = () => { clearTimeout(closeT); closeT = window.setTimeout(close, 1500); };
    fr.onload = null;
    fr.src = `/cabin/air/depart.html?${q}`; el.classList.add("on");
    clearInterval(duckT); c.duck(30); duckT = window.setInterval(() => c.duck(30), 25000);
    clearTimeout(maxT); maxT = window.setTimeout(close, 90 * 1000);
  }
  /** 🛰 Starlink の衛星リンク (お迎え: 部屋紹介のあと → Wi-Fi の QR へ)。
   *   iPad のメニューで選ぶ (localStorage cabSat):
   *     holo (既定) = satlink2.html … ホログラムの地球 (本格版): 組み上がる地球・衛星 3 機とつながる・閃光と光の波・世界 24 都市へ・最後に Wi-Fi の QR (約 30 秒 + QR 13 秒)
   *     new        = satlink.html  … レーザー網・軌道の飛び抜け・データの経路 (約 22 秒)
   *     v1         = satlink1.html … ホログラムの地球 + 衛星群 (約 18 秒)
   *     old        = starlink.html … 以前の演出 (約 45 秒) */
  function starlink() {
    if (off()) { skip(); return; }
    const fr = frame(); if (!el || !fr) return; fx(true); const gk = "sat_" + satMode(); guard(gk);
    const w = window as any; w.__cabAC = topAC() ?? c.ac(); try { w.__cabAC?.resume?.(); } catch { /* ignore */ }
    const hq = (window as any).__CAB_HQ as string | undefined;
    w.__cabAirDone = () => { clearTimeout(closeT); closeT = window.setTimeout(close, 1200); };
    fr.onload = null;
    fr.src = `/cabin/air/${({ holo: "satlink2", new: "satlink", v1: "satlink1", old: "starlink" } as const)[satMode()]}.html?l=${c.lang()}${hq ? `&${holoQs(hq).replace("q=lite&xs=1", "q=ul&xs=1") /* スマホ: 光のにじみ無し・画素 0.8 倍・30 コマ (連絡橋でカクカクしないように) */}` : ""}${sq(gk)}`; el.classList.add("on");
    clearInterval(duckT); c.duck(30); duckT = window.setInterval(() => c.duck(30), 25000);
    clearTimeout(maxT); maxT = window.setTimeout(close, 90 * 1000);
  }
  /** 1 号車の到着 (軽い版)。public/cabin/air/arrive2.html (約 30 秒) */
  function arrive2(o: { s: "t1" | "t2" | "r1" | "r2" | "hin"; flight?: string | null; hum?: boolean }) {
    if (off()) { skip(); return; }
    const fr = frame(); if (!el || !fr) return; fx(true); const gk = "arr2_" + o.s; guard(gk);
    const w = window as any; w.__cabAC = topAC() ?? c.ac(); try { w.__cabAC?.resume?.(); } catch { /* ignore */ }
    const q = new URLSearchParams({ s: o.s, l: c.lang(), hum: o.hum === false ? "0" : "1" }); if (o.flight) q.set("fl", o.flight); hqSet(q); if (fxSafe(gk)) q.set("safe", "1");
    w.__cabAirDone = () => { clearTimeout(closeT); closeT = window.setTimeout(close, 1500); };
    fr.onload = null; fr.src = `/cabin/air/arrive2.html?${q}`; el.classList.add("on");
    clearInterval(duckT); c.duck(30); duckT = window.setInterval(() => c.duck(30), 25000);
    clearTimeout(maxT); maxT = window.setTimeout(close, 90 * 1000);
  }
  /** 1 号車のお迎え。m = pick (迎え先に近づく) / home (乗車して Crane Nest へ)。public/cabin/air/pickup.html (約 20〜30 秒) */
  function pickup(o: { m: "pick" | "home"; s: string; name?: string | null; flight?: string | null; pax?: number | null; room?: string | null; ac?: string | null; min?: number | null; lang?: GLang; hum?: boolean }) {
    if (off()) { skip(); return; }
    const fr = frame(); if (!el || !fr) return; fx(true); guard("pk_" + o.m);
    const w = window as any; w.__cabAC = topAC() ?? c.ac(); try { w.__cabAC?.resume?.(); } catch { /* ignore */ }
    const q = new URLSearchParams({ m: o.m, s: o.s, l: o.lang ?? c.lang(), hum: o.hum === false ? "0" : "1" });
    if (o.name) q.set("nm", o.name); if (o.flight) q.set("fl", o.flight); if (o.pax) q.set("np", String(o.pax)); if (o.room) q.set("rm", o.room); if (o.ac) q.set("ac", o.ac); if (o.min) q.set("min", String(Math.round(o.min))); hqSet(q); if (fxSafe("pk_" + o.m)) q.set("safe", "1");
    w.__cabAirDone = () => { clearTimeout(closeT); closeT = window.setTimeout(close, 1500); };
    fr.onload = null; fr.src = `/cabin/air/pickup.html?${q}`; el.classList.add("on");
    clearInterval(duckT); c.duck(30); duckT = window.setInterval(() => c.duck(30), 25000);
    clearTimeout(maxT); maxT = window.setTimeout(close, 90 * 1000);
  }
  /** 1 号車の BOOST (スカイゲートブリッジ)。public/cabin/air/boost.html。橋の手前で開いて点検 → 橋に入ったら点火 → 巡航 → 渡り終えたらクールダウンと最後のひとこと。
   *  速さ・橋の進み具合・始まり/終わりは window.__cabBoost (cabinEngine) から読む。音楽は小さくしない (BOOST の曲) */
  function boost(o: { dir: "in" | "out"; lim: number; hum?: boolean }) {
    if (off()) return false;
    const fr = frame(); if (!el || !fr) return false; fx(true); guard("boost");
    const w = window as any; w.__cabAC = topAC() ?? c.ac(); try { w.__cabAC?.resume?.(); } catch { /* ignore */ }
    const q = new URLSearchParams({ dir: o.dir, lim: String(o.lim), l: c.lang(), hum: o.hum === false ? "0" : "1" }); hqSet(q); if (fxSafe("boost")) q.set("safe", "1");
    w.__cabAirDone = () => { clearTimeout(closeT); closeT = window.setTimeout(close, 1200); };
    fr.onload = null; fr.src = `/cabin/air/boost.html?${q}`; el.classList.add("on");
    clearInterval(duckT); clearTimeout(maxT); maxT = window.setTimeout(close, 8 * 60 * 1000);
    return true;
  }
  /** 🌏 WELCOME, ○○ FAMILY (お迎え: 車の中でパスポート登録が済んだら)。public/cabin/air/welcome.html */
  function welcome(o: { name: string | null; cc: string | null; pax: number }) {
    if (off()) { skip(); return; }
    const fr = frame(); if (!el || !fr) return; fx(true); guard("welcome");
    const w = window as any; w.__cabAC = topAC() ?? c.ac(); try { w.__cabAC?.resume?.(); } catch { /* ignore */ }
    const hq = (window as any).__CAB_HQ as string | undefined;
    const q = new URLSearchParams({ l: c.lang() }); if (o.name) q.set("nm", o.name); if (o.cc) q.set("cc", o.cc); if (o.pax) q.set("np", String(o.pax)); if (hq) { q.set("q", hq === "xs" || hq === "off" ? "ul" : hq); if (hq === "xs" || hq === "off") q.set("xs", "1"); } /* スマホ: 光のにじみ無し・小さい地球の写真 */ if (fxSafe("welcome")) q.set("safe", "1");
    w.__cabAirDone = () => { clearTimeout(closeT); closeT = window.setTimeout(close, 1200); };
    fr.onload = null;
    fr.src = `/cabin/air/welcome.html?${q}`; el.classList.add("on");
    clearInterval(duckT); c.duck(30); duckT = window.setInterval(() => c.duck(30), 25000);
    clearTimeout(maxT); maxT = window.setTimeout(close, 90 * 1000);
  }
  return { open, arrive, scan, arrive2, pickup, boost, arrMode, pickMode, boostMode, cur: () => cur, depart, depMode, starlink, welcome, close, satNew, satMode, /** 前の演出を閉じてからの時間 (ms) */ since: () => Date.now() - closedAt, setImgs: (u: string[]) => { imgs = u.slice(0, 30); }, on: () => !!el?.classList.contains("on") };
}
