/** 便の「今どこ」の目安の文字 (「上海の東 320 km」)。lib/flightLive.ts の near から作る */
const PLACE: Record<string, [string, string]> = {
  kix: ["関空", "关西机场"], tokyo: ["東京", "东京"], nagoya: ["名古屋", "名古屋"], fukuoka: ["福岡", "福冈"], okinawa: ["沖縄", "冲绳"], sapporo: ["札幌", "札幌"], kagoshima: ["鹿児島", "鹿儿岛"],
  seoul: ["ソウル", "首尔"], busan: ["釜山", "釜山"], jeju: ["済州島", "济州岛"], shanghai: ["上海", "上海"], beijing: ["北京", "北京"], qingdao: ["青島", "青岛"], dalian: ["大連", "大连"],
  taipei: ["台北", "台北"], kaohsiung: ["高雄", "高雄"], hongkong: ["香港", "香港"], guangzhou: ["広州", "广州"], xiamen: ["厦門", "厦门"], manila: ["マニラ", "马尼拉"], bangkok: ["バンコク", "曼谷"],
  hanoi: ["ハノイ", "河内"], hcmc: ["ホーチミン", "胡志明市"], singapore: ["シンガポール", "新加坡"], kualalumpur: ["クアラルンプール", "吉隆坡"], guam: ["グアム", "关岛"], honolulu: ["ホノルル", "檀香山"], vladivostok: ["ウラジオストク", "符拉迪沃斯托克"],
};
const DIR: Record<string, [string, string]> = { N: ["北", "以北"], NE: ["北東", "东北"], E: ["東", "以东"], SE: ["南東", "东南"], S: ["南", "以南"], SW: ["南西", "西南"], W: ["西", "以西"], NW: ["北西", "西北"] };
export const nearText = (n: { k: string; dir: string; km: number } | undefined, lang: "zh" | "ja") => {
  if (!n) return "";
  const p = PLACE[n.k] ?? [n.k, n.k], d = DIR[n.dir] ?? [n.dir, n.dir];
  if (n.km < 25) return lang === "zh" ? `${p[1]}上空附近` : `${p[0]}の上空あたり`;
  return lang === "zh" ? `${p[1]}${d[1]} ${n.km} 公里` : `${p[0]}の${d[0]} ${n.km} km`;
};

