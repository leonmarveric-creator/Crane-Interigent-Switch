/**
 * 🌸 花あかり (ブルームのお出迎えの明かり)。
 *   行灯 (和風ライト = フルカラー電球) を、まず電球色でつけて、約 10 秒かけて白っぽい桜色 (花あかり B) に変える「開花」。
 *   SwitchBot はネット経由で 1 回の変化に 0.5 秒ほどかかるので、4 段階でゆっくり変える。
 *   ※ テストから直接読み込めるように、このファイルは import をしない。
 */
/** 最初につける電球色 */
export const HANA_START = { kelvin: 2700, brightness: 70 } as const;
/** 開花のコマ (rgb は "R:G:B")。最後が花あかり B */
export const HANA_STEPS: { rgb: string; brightness?: number }[] = [
  { rgb: "255:181:130" },
  { rgb: "255:186:155" },
  { rgb: "255:191:181" },
  { rgb: "255:196:206", brightness: 60 },
];
/** 最初の点灯から開花を始めるまで / コマの間 (ms) */
export const HANA_FIRST_MS = 2500;
export const HANA_STEP_MS = 2500;
/** 花あかり B (完成の色) */
export const HANA_RGB = "255:196:206";
