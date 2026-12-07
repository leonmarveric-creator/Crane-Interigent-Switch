/**
 * 着陸してからゲストが出てくるまでの目安 (お父さんの「今どこ」画面)。
 *   「もう着きそう」「いま入国審査っぽい」「税関っぽい」を、着陸の時刻からの経過時間で出す。
 *   関空の国際線のふつうの流れ: 走行・降機 → 入国審査 → 荷物 → 税関 → 到着ロビー。国内線は降機 → 荷物 → 出口。
 *   混み具合で前後するので「目安」。分の区切りは実際の送迎で合わなければ、ここを直す。
 */
export type StageKey = "taxi" | "imm" | "bag" | "cus" | "out";
export interface StageInfo { steps: StageKey[]; idx: number; minSince: number; exitFrom: number; exitTo: number }
/** 各段階が終わる目安 (着陸からの分)。out = 出口に出てくる幅 [早い, 遅い] */
const INTL: Record<StageKey, number> = { taxi: 12, imm: 32, bag: 48, cus: 55, out: 0 };
const DOM: Record<StageKey, number> = { taxi: 10, imm: 0, bag: 22, cus: 0, out: 0 };
export const EXIT_RANGE = { intl: [35, 65] as const, dom: [12, 25] as const };

/** 出発地が日本 (ICAO が RJ / RO で始まる) なら国内線。わからなければ国際線として扱う */
export function isDomestic(route: string | null | undefined): boolean {
  const f = String(route || "").split("-")[0]?.toUpperCase() || "";
  return /^(RJ|RO)/.test(f);
}

export function arrivalStage(landedAt: number, now: number, domestic: boolean): StageInfo {
  const minSince = Math.max(0, (now - landedAt) / 60000);
  const steps: StageKey[] = domestic ? ["taxi", "bag", "out"] : ["taxi", "imm", "bag", "cus", "out"];
  const T = domestic ? DOM : INTL;
  let idx = steps.length - 1;
  for (let i = 0; i < steps.length - 1; i++) if (minSince < T[steps[i]]) { idx = i; break; }
  const [a, b] = domestic ? EXIT_RANGE.dom : EXIT_RANGE.intl;
  return { steps, idx, minSince, exitFrom: landedAt + a * 60000, exitTo: landedAt + b * 60000 };
}

/** Airbnb のメッセージなど、文章の中から便名を探す (「I'm on CI 152」「航班号：MU515」「jl-033」)。見つからなければ文章をそのまま (英数字だけに) 返す */
export function pickFlightNo(text: string, known: (airline: string) => boolean): string {
  const s = text.normalize("NFKC").toUpperCase();
  const re = /(?<![A-Z0-9])([A-Z][A-Z0-9]|[0-9][A-Z])\s?-?\s?(\d{1,4})(?![A-Z0-9])/g;
  let m: RegExpExecArray | null, first = "";
  while ((m = re.exec(s))) {
    const code = m[1], num = m[2].replace(/^0+(?=\d)/, "");
    if (/^T\d$/.test(code + num)) continue; // T1 / T2 (ターミナル) は便名ではない
    if (known(code)) return code + num;
    if (!first) first = code + num;
  }
  return first || s.replace(/[^A-Z0-9]/g, "");
}

/** お迎えのゲストと便のひもづけ (「今どこ」「関空のまわり」で ★ を付ける・便を予約に登録する) */
export interface GuestTag { resId: string; no: string | null; label: string; when: string }
/** 便名をくらべる形に (CI0152 / ci 152 → CI152) */
export const flightKey = (v: string | null | undefined) => { const s = String(v || "").normalize("NFKC").toUpperCase().replace(/[^A-Z0-9]/g, ""); const m = s.match(/^([A-Z0-9]{2})0*(\d{1,4}[A-Z]?)$/); return m ? m[1] + m[2] : s; };
