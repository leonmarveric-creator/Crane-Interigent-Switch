/**
 * 車内 iPad: お見送りで駅へ向かうとき、右下の「近くのおすすめ」の枠を「電車の案内」にする (ゲストが電車に乗る参考)。
 *   見た目はアイアンマンの HUD 風: 目盛りの回るリング・T- のカウントダウン・六角形の現在地・光る線路。動きは CSS だけ (軽い)。
 *   次の電車 (あと何分・種別・行き先) + 時刻表上の「今ごろここ」の小さな路線図 + このあとの電車。
 *   ※ 時刻表から計算した予定。遅れは反映しない (画面にも書く)。
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
import type { GLang } from "@/lib/cabinGeo";
import { OP_NAME, TRAIN_TYPES, jstNow, nextTrains, schedPos, stName, typeName, type TrainStation } from "@/lib/cabinTrains";

const TX: Record<GLang, Record<string, string>> = {
  ja: { h: "電車の案内", sched: "時刻表から · 参考", min: "分", now: "まもなく", dep: "発", to: "行", note: "位置は時刻表上の予定です", none: "本日の電車は終了しました", orig: "当駅始発" },
  zh: { h: "列车信息", sched: "按时刻表 · 仅供参考", min: "分钟", now: "即将发车", dep: "发车", to: "开往", note: "位置为时刻表推算", none: "今天的列车已结束", orig: "本站始发" },
  en: { h: "TRAINS", sched: "TIMETABLE · REFERENCE", min: "min", now: "Now", dep: "dep.", to: "for", note: "Positions are scheduled, not live", none: "No more trains today", orig: "Starts here" },
  ko: { h: "열차 안내", sched: "시각표 기준 · 참고", min: "분", now: "곧 출발", dep: "출발", to: "행", note: "위치는 시각표 기준 예상입니다", none: "오늘 열차는 종료되었습니다", orig: "당역 시발" },
};
const hm = (m: number) => { m = ((m % 1440) + 1440) % 1440; return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(Math.floor(m % 60)).padStart(2, "0")}`; };
const esc = (s: string) => s.replace(/[<&>"]/g, "");
const dest = (to: string, l: GLang) => (l === "zh" || l === "en" ? `${TX[l].to} ${stName(to, l)}` : `${stName(to, l)} ${TX[l].to}`);

export interface Trains { show(sts: TrainStation[]): void; hide(): void; on(): boolean }

export function createTrains(c: { box: HTMLElement; title: HTMLElement; lang: () => GLang; now?: () => number }): Trains {
  const host = document.createElement("div"); host.className = "trn"; c.box.appendChild(host);
  let sts: TrainStation[] = [], iv: any = null, oldTitle = "";
  const now = () => (c.now ? c.now() : Date.now());
  // 外側の目盛り (60 本・5 本ごとに長く)。一度だけ作る
  const TICKS = Array.from({ length: 60 }, (_, k) => { const a = (k / 60) * Math.PI * 2, r1 = 57, r2 = k % 5 ? 53.5 : 50; return `<line x1="${(60 + Math.sin(a) * r1).toFixed(1)}" y1="${(60 - Math.cos(a) * r1).toFixed(1)}" x2="${(60 + Math.sin(a) * r2).toFixed(1)}" y2="${(60 - Math.cos(a) * r2).toFixed(1)}"${k % 5 ? "" : ' class="b"'}/>`; }).join("");
  function draw() {
    // スマホの走行画面ではサイドパネル自体が非表示。見えない時は DOM を作り直さない。
    if (document.hidden || (window as any).__CAB_BG || !c.box.getClientRects().length) return;
    const L = c.lang(), t = TX[L] ?? TX.en, J = jstNow(now()), list = nextTrains(sts, J.min, J.hol, 4);
    const names = [...new Set(sts.map((s) => stName(s.name, L)))].join(" · ");
    c.title.innerHTML = `<i class="trnDot"></i><b class="trnH">TRANSIT LINK</b><span class="trnHs">${esc(t.h)} · ${esc(names)}</span><em>${esc(t.sched)}</em>`;
    if (!list.length) { host.innerHTML = `<div class="trnNone">${esc(t.none)}</div>`; return; }
    const f = list[0], ty = TRAIN_TYPES[f.type] ?? { c: "#7c8aa0" }, left = Math.max(0, f.dep - J.min), m = Math.ceil(left);
    const sec = Math.max(0, Math.round(left * 60)), tm = `T-${String(Math.floor(sec / 60)).padStart(2, "0")}:${String(sec % 60).padStart(2, "0")}`;
    const R = 44, C = 2 * Math.PI * R, u = Math.max(0, Math.min(1, left / 30)), hot = m <= 3;
    // 路線 (次の電車の方面)。「今ごろここ」の電車を光る矢印で
    const d = f.dir, n = d.strip.length, X = (k: number) => 22 + k * ((404 - 44) / (n - 1)), Y = 24;
    let svg = `<defs><linearGradient id="trnG" x1="0" x2="1"><stop offset="0" stop-color="#5fe3ff" stop-opacity="0"/><stop offset=".5" stop-color="#5fe3ff"/><stop offset="1" stop-color="#5fe3ff" stop-opacity="0"/></linearGradient></defs>
      <line x1="6" y1="${Y}" x2="398" y2="${Y}" class="trnLn"/><line x1="6" y1="${Y}" x2="398" y2="${Y}" class="trnLnF"/>`;
    d.strip.forEach((k, i) => { const me = i === d.here, x = X(i);
      svg += me ? `<g class="trnMeG" transform="translate(${x} ${Y})"><circle r="15" class="trnPing"/><polygon points="0,-9 8,-4.5 8,4.5 0,9 -8,4.5 -8,-4.5" class="trnMe"/><circle r="2.6" class="trnMeC"/></g>`
        : `<rect x="${x - 4}" y="${Y - 4}" width="8" height="8" transform="rotate(45 ${x} ${Y})" class="trnSt"/>`;
      svg += `<text x="${x}" y="${Y + 26}" class="trnNm${me ? " me" : ""}">${esc(stName(k, L))}</text>`; });
    for (const tr of nextTrains(sts, J.min - 20, J.hol, 40).filter((x) => x.dir === d)) {
      const p = schedPos(d, tr.dep, tr.orig, J.min); if (p == null) continue;
      const x = X(Math.min(n - 1, p)), col = TRAIN_TYPES[tr.type]?.c ?? "#7c8aa0", past = p > d.here + 0.02, me = tr === f || (tr.dep === f.dep && tr.type === f.type);
      svg += `<g class="trnTr${past ? " past" : ""}${me ? " nx" : ""}" transform="translate(${x.toFixed(1)} ${Y})" style="color:${col}"><rect x="-30" y="-2" width="30" height="4" class="trnTrail"/><path d="M-13 -7 L5 -7 L13 0 L5 7 L-13 7 L-9 0 Z" fill="${col}"/><path d="M-3 -3.5 L2 0 L-3 3.5" class="trnChev"/>${me ? `<text y="-12" class="trnNx">NEXT</text>` : ""}</g>`;
    }
    const rows = list.slice(1).map((x) => { const mm = Math.max(0, Math.ceil(x.dep - J.min)), col = TRAIN_TYPES[x.type]?.c ?? "#7c8aa0";
      return `<div class="trnR" style="--tc:${col}"><b>${hm(x.dep)}</b><i>${esc(typeName(x.type, L))}</i><span>${esc(dest(x.to, L))}</span><em>${mm <= 0 ? esc(t.now) : `+${mm}${esc(t.min)}`}</em></div>`; }).join("");
    const seg = Array.from({ length: 20 }, (_, k) => `<i class="${k < Math.round((1 - u) * 20) ? "on" : ""}"></i>`).join("");
    host.innerHTML = `<i class="trnC tl"></i><i class="trnC tr"></i><i class="trnC bl"></i><i class="trnC br"></i><i class="trnScan"></i>
      <div class="trnTop">
        <div class="trnRing${hot ? " hot" : ""}"><svg viewBox="0 0 120 120"><g class="trnTk">${TICKS}</g><circle cx="60" cy="60" r="${R}" class="trnRb"/>
          <circle cx="60" cy="60" r="${R}" class="trnRf" stroke-dasharray="${(u * C).toFixed(1)} ${C.toFixed(1)}" transform="rotate(-90 60 60)"/>
          <circle cx="60" cy="60" r="35" class="trnRi"/><g class="trnOrb"><circle cx="60" cy="9" r="2.4"/></g></svg>
          <div><small class="trnT">${tm}</small><b>${m <= 0 ? "00" : String(m).padStart(2, "0")}</b><small>${m <= 0 ? esc(t.now) : "MIN"}</small></div></div>
        <div class="trnInf"><div class="trnTy"><i style="--tc:${ty.c}">${esc(typeName(f.type, L))}</i><span class="op ${f.st.op}">${esc(OP_NAME[f.st.op][L])}</span>${f.orig ? `<span class="og">${esc(t.orig)}</span>` : ""}</div>
          <div class="trnTo">${esc(dest(f.to, L))}</div>
          <div class="trnAt"><span>DEP</span><b>${hm(f.dep)}</b><span>${esc(f.dir.lab[L] ?? "")}</span></div>
          <div class="trnSeg">${seg}</div></div>
      </div>
      <svg class="trnMap" viewBox="0 0 404 60">${svg}</svg>
      <div class="trnRs">${rows}</div><div class="trnNote">⏱ ${esc(t.note)}${sts.some((s) => s.sample) ? " · SAMPLE" : ""}</div>`;
  }
  return {
    show(s) {
      sts = s; if (!s.length) return this.hide();
      if (!c.box.classList.contains("trn-on")) oldTitle = c.title.innerHTML;
      c.box.classList.add("trn-on"); draw(); clearInterval(iv); iv = setInterval(draw, 1000);
      document.addEventListener("visibilitychange", draw);
    },
    hide() { if (!c.box.classList.contains("trn-on")) return; c.box.classList.remove("trn-on"); clearInterval(iv); iv = null; document.removeEventListener("visibilitychange", draw); host.innerHTML = ""; if (oldTitle) c.title.innerHTML = oldTitle; },
    on: () => c.box.classList.contains("trn-on"),
  };
}
