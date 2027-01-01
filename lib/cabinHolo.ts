/**
 * 車内 iPad のホログラム演出 (HIROSHI DRIVE・お迎えのとき)。決まりごとだけ (画面や音は components/cabin/cabinHolo.ts)。
 *   - 建物 (Crane Nest) を投影 → フロアを分ける → ゲストのお部屋に照準 → ルート → お部屋の設備 → WELCOME (約 46 秒)
 *   - 地図の枠の上にだけ出す。右側 (天気・お部屋・コンシェルジュの QR) はそのまま見える
 *   - 声と効果音は、ほかの声と同じ道でお父さんの iPhone から流す (iPhone が来ていなければ iPad から)
 *   - 自動で出すのは 1 回の送迎で 1 回だけ。ほかの演出 (乗車のあいさつ・QR・観光案内・BOOST・到着) と重ならない「静かなとき」だけ
 *   - 途中で観光案内・BOOST・到着・お父さんの指示が来たら、すぐにやめてそちらを優先する
 */
export const HOLO_PAGE = "/cabin/holo/index.html";
/** public/cabin/holo/index.html が読み込む JS (中身を作り直したら v を合わせる) */
export const HOLO_JS = "/cabin/holo/holo.js?v=db5f2c077c";
/** ホログラムの画質: std = 標準 (iPad) / lite = 軽量 / ul = 超軽量 (画質 0.6 倍・30 コマ・にじみ無し)
 *   xs = 最軽量 (画質 0.8 倍・30 コマ・にじみ無し・演出の間は後ろの画面を止める。スマホの最初の値。演出はそのまま全部出す) / off = 演出なし (今は選べない。前に選んでいたら xs として扱う) */
export type HoloQ = "std" | "lite" | "ul" | "xs" | "off" | "cine"; // cine = 超軽量（シネマ版）: 演出は xs と同じ + 地図は画像を使わないホログラム地図 (スマホだけ・選んだときだけ)
export const HOLO_Q_KEY = "drvHoloQ";
export const isHoloQ = (v: unknown): v is HoloQ => v === "std" || v === "lite" || v === "ul" || v === "xs" || v === "off" || v === "cine";
/** 演出のページに渡す画質 (ページは std/lite/ul しか知らないので、xs は lite + xs=1) */
export const holoQs = (q: string | undefined): string => (!q ? "" : q === "xs" || q === "off" || q === "cine" ? "q=lite&xs=1" : `q=${q}`); // 最軽量 = 軽量の見た目 (粒・建物はそのまま) + 30 コマ・画素 0.8 倍
/** 建物の模型があるお部屋 (Crane Nest の 春・夏・秋・冬) */
export const HOLO_ROOMS = ["haru", "natsu", "aki", "fuyu"] as const;
export type HoloRoom = (typeof HOLO_ROOMS)[number];
/** 演出の長さ (ミリ秒)。これより長く続いたら止める */
export const HOLO_LEN_MS = 47000;
/** お部屋紹介のホログラムは、ゲストが乗って (お迎えの送迎が始まって) この秒数のあと (乗車のあいさつが終わってから) */
export const HOLO_AFTER_S = 9;
/* 自動で出すタイミング: 「着くちょうど前に終わる」ように、残りの時間 (残りの道のり ÷ 最近の速さ) から逆算して始める。
   毎回のお迎えで 1 回。始める少し前から ASTRAEA の雑談を止めて、声が重ならないようにする */
/** 演出が終わってから到着の画面・声までの間 (秒) */
export const HOLO_END_GAP_S = 6;
/** 到着のホログラム (お見送り・お迎え先) を、着く何秒前に始めるか (演出の本編 ≒ 85 秒。最後のひとことが着いたころに終わる) */
export const AIR_LEAD_S = 55; // 演出を短くした (道順・QR のボタンが出るまで 約 50 秒)。着いたころにボタンが出るように (前は 78)
/** 始めてよい時間の幅 (秒): 「残り = 演出の長さ + すき間」より少し早くてもよい / 遅れてもよい */
export const HOLO_EARLY_S = 4, HOLO_LATE_S = 15;
/** この秒数前から ASTRAEA の雑談 (AI のひと言) を止めておく */
export const HOLO_HUSH_S = 25;
/** 着いたときに演出の残りがこれ以下なら、最後まで見せてから到着の画面にする (秒) */
export const HOLO_FINISH_S = 14;
/** 残りの時間 (秒) の見積もり。速さは最近の平均 (止まっている・速すぎるときは 15〜60 km/h に丸める) */
export function holoRemainS(remM: number, avgKmh: number): number { return remM / (Math.max(15, Math.min(60, avgKmh)) / 3.6); }
/** 今始めると、ちょうど着く前に終わるか ("now") / まだ早い ("wait") / もう間に合わない ("late") */
export function holoWindow(remainS: number): "wait" | "now" | "late" {
  const need = HOLO_LEN_MS / 1000 + HOLO_END_GAP_S;
  return remainS > need + HOLO_EARLY_S ? "wait" : remainS < need - HOLO_LATE_S ? "late" : "now";
}

const VOICES = ["boot", "scan", "orbit", "explode", "f_haru", "f_natsu", "f_aki", "f_fuyu", "r1", "r2", "room_cool", "room_heat", "room_none", "welcome",
  // Crane Nest 2 版 (public/cabin/holo/cn2.html)
  "c2_scan", "c2_welcome", ...["matsu", "take", "hayashi", "ume", "ni"].flatMap((k) => [`c2_f_${k}`, `c2_r_${k}`]),
  // ✿ ブルーム (スペシャルゲスト) のやさしい声
  "b_boot", "b_scan", "b_orbit", "b_explode", "b_welcome", "b_room_cool", "b_room_heat", "b_room_none",
  ...["matsu", "take", "hayashi", "ume", "ni"].flatMap((k) => [`b_f_${k}`, `b_r_${k}`]),
  // お部屋の振替 (予約の部屋の名前で案内): 見せる部屋の名前 × 実際の部屋の階 (1 号館・2 号館のホログラムどちらでも使う)
  ...["haru", "natsu", "aki", "fuyu", "matsu", "take", "hayashi", "ume", "ni"].flatMap((k) => [1, 2].flatMap((f) => [`c2_f_${k}${f}`, `b_f_${k}${f}`]))];
const SFX = ["boot", "scan", "split", "lock", "route", "room", "welcome", "c2boot", "c2scan", "c2split", "c2lock", "c2route", "c2room", "c2welcome",
  "bboot", "bscan", "bsplit", "block", "broute", "broom", "bwelcome"];
/** 声・効果音 (iPad と iPhone に先に保存する) */
export const HOLO_AUDIO = [...VOICES.map((k) => `/cabin/audio/holo/${k}.mp3`), ...SFX.map((k) => `/cabin/audio/holo/sfx-${k}.mp3`)];
/** ホログラムのページから来てよい音の名前 (それ以外は鳴らさない) */
export const isHoloVoice = (k: unknown): k is string => typeof k === "string" && VOICES.some((v) => k === "holo/" + v);
export const isHoloSfx = (k: unknown): k is string => typeof k === "string" && SFX.some((v) => k === "holo/sfx-" + v);

/** このお部屋はホログラムを出せるか (Crane Nest の季節のお部屋だけ) → 模型の部屋の名前 */
export function holoRoomOf(room: { en?: string | null; building?: string | null; phys?: { en: string } } | null | undefined): HoloRoom | null {
  const en = room?.phys?.en ?? room?.en; // 振替で名前だけ予約の部屋にしているときも、模型は実際の部屋
  if (!en) return null;
  if (room?.building && !/crane/i.test(room.building)) return null;
  const k = en.trim().toLowerCase();
  return (HOLO_ROOMS as readonly string[]).includes(k) ? (k as HoloRoom) : null;
}

/* ---------- コンシェルジュの入口: 4 桁が合ったあとの短いホログラム (public/holo/intro.html・約 11 秒) ---------- */
/** intro.js を作り直したら v を合わせる (public/holo/intro.html と同じ) */
export const INTRO_JS = "/holo/intro.js?v=d48138b280";
export const INTRO_PAGE = "/holo/intro.html";
/** Crane Nest 2 版の入口ホログラム (public/holo/intro2.html)。部屋の鍵は slug の room- を外したもの */
export const INTRO2_PAGE = "/holo/intro2.html";
export const HOLO2_ROOMS = ["matsu", "take", "hayashi", "ume", "ni"] as const;
/** 車内の部屋紹介 (Crane Nest 2 版)。声・効果音は 1 号館と同じ道 (c2_* / sfx-c2*) */
export const HOLO2_PAGE = "/cabin/holo/cn2.html";
/** 車内の部屋紹介を出せるお部屋: 1 号館の季節のお部屋 または 2 号館のお部屋 */
export type CabinHoloRoom = HoloRoom | (typeof HOLO2_ROOMS)[number];
export function cabinHoloOf(room: { en?: string | null; slug?: string | null; building?: string | null } | null | undefined): CabinHoloRoom | null {
  return holoRoomOf(room) ?? (holo2RoomOf(room) as CabinHoloRoom | null);
}
export function holo2RoomOf(room: { slug?: string | null; building?: string | null } | null | undefined): string | null {
  if (!room?.slug || !/2/.test(String(room.building || ""))) return null;
  const k = String(room.slug).trim().toLowerCase().replace(/^room-/, "");
  return (HOLO2_ROOMS as readonly string[]).includes(k) ? k : null;
}
/** 演出に出すお名前 (ご予約のお名前の最初の 1 語。漢字などはそのまま 12 文字まで)。無ければ null */
export function introName(raw: string | null | undefined): string | null {
  const s = String(raw ?? "").replace(/[<>&"]/g, "").trim();
  if (!s) return null;
  if (/^[\x20-\x7e\u00c0-\u024f]+$/.test(s)) { const w = s.split(/\s+/)[0]; return w.length >= 2 ? w.slice(0, 16) : null; }
  return s.replace(/\s+/g, " ").slice(0, 12);
}
