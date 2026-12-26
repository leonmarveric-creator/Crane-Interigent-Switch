/**
 * このスマホは誰の？ (同時に何台も送迎に出るとき、送迎を「このスマホの送迎」で見分ける)
 *   スマホごとに 1 つの番号 (はじめて開いたときに作って、この端末に覚えておく) と、名前 (自分で決める・あとで変えられる)。
 *   HIROSHI DRIVE と、スマホの中の車内画面 (/cabin?phone=1) は同じサイトなので、同じ番号を使う。
 */
const KEY = "drvPhoneId", NAME = "drvPhoneName";
const mk = () => { try { return crypto.randomUUID().replace(/-/g, "").slice(0, 16); } catch { return (Date.now().toString(36) + Math.random().toString(36).slice(2, 10)).slice(0, 16); } };
/** このスマホの番号 (無ければ作る)。読めない環境では null */
export function phoneId(): string | null {
  if (typeof window === "undefined") return null;
  try { let v = localStorage.getItem(KEY); if (!v || !/^[a-z0-9]{8,32}$/i.test(v)) { v = mk(); localStorage.setItem(KEY, v); } return v; } catch { return null; }
}
/** このスマホの名前 (まだ決めていなければ "") */
export function phoneName(): string { if (typeof window === "undefined") return ""; try { return (localStorage.getItem(NAME) || "").slice(0, 12); } catch { return ""; } }
export function setPhoneName(n: string) { try { localStorage.setItem(NAME, n.trim().slice(0, 12)); } catch { /* */ } }
/* UNIT (この端末): ホーム画面の UNIT 1〜4 を一度選べば、このスマホに覚える。送迎には UNIT と名前を付ける */
const UNIT = "drvUnit", UNAMES = "drvUnitNames";
export const UNIT_DEF = ["Kaku", "爸爸", "妹妹", "妈妈"];
export function getUnit(): number | null { if (typeof window === "undefined") return null; try { const v = Number(localStorage.getItem(UNIT)); return v >= 1 && v <= 4 ? v : null; } catch { return null; } }
export function setUnit(u: number) { try { localStorage.setItem(UNIT, String(u)); } catch { /* */ } setPhoneName(unitName(u)); }
export function unitName(u: number): string { let a: string[] = []; try { a = JSON.parse(localStorage.getItem(UNAMES) || "[]"); } catch { /* */ } return String(a[u - 1] || UNIT_DEF[u - 1] || `UNIT ${u}`).slice(0, 12); }
export function setUnitName(u: number, n: string) { let a: string[] = []; try { a = JSON.parse(localStorage.getItem(UNAMES) || "[]"); } catch { /* */ } a[u - 1] = n.trim().slice(0, 12); try { localStorage.setItem(UNAMES, JSON.stringify(a)); } catch { /* */ } if (getUnit() === u) setPhoneName(unitName(u)); }
/** 送迎の一覧から、このスマホの送迎を選ぶ。無ければ印の無い送迎 */
export function myTrip<T extends { done?: any }>(trips: T[] | undefined, fallback: T | null): T | null {
  const id = phoneId(); if (!trips || !id) return fallback;
  return trips.find((t) => t.done?.ph === id) ?? trips.find((t) => !t.done?.ph) ?? null; // 無ければ印の無い送迎 (古い版で始めたもの)
}
