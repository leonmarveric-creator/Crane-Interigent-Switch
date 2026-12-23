/**
 * パスポート登録の「国籍」(自由な書き方) → 国コード (ISO 3166 の 2 文字)。
 *   "IT" / "ITA" / "Italy" / "Italian" / "イタリア" / "意大利" / "이탈리아" などを受け付ける。わからなければ null。
 */
import { CHEER_COUNTRIES } from "@/lib/cheerText";
import { ISO3, ALL_A2 } from "@/lib/iso3";

/** 3 文字コード → 2 文字 (よく来る国と、パスポートでよく使われるもの) */
const A3: Record<string, string> = {
  JPN: "JP", CHN: "CN", TWN: "TW", HKG: "HK", MAC: "MO", KOR: "KR", THA: "TH", VNM: "VN", IDN: "ID", PHL: "PH", MYS: "MY", SGP: "SG", IND: "IN",
  KHM: "KH", MNG: "MN", NPL: "NP", LKA: "LK", BGD: "BD", PAK: "PK", KAZ: "KZ", GBR: "GB", IRL: "IE", FRA: "FR", BEL: "BE", DEU: "DE",
  AUT: "AT", CHE: "CH", ITA: "IT", ESP: "ES", PRT: "PT", NLD: "NL", SWE: "SE", NOR: "NO", DNK: "DK", FIN: "FI", POL: "PL", CZE: "CZ", HUN: "HU",
  GRC: "GR", ROU: "RO", UKR: "UA", RUS: "RU", USA: "US", CAN: "CA", MEX: "MX", BRA: "BR", ARG: "AR", CHL: "CL", COL: "CO", PER: "PE",
  AUS: "AU", NZL: "NZ", TUR: "TR", ARE: "AE", SAU: "SA", EGY: "EG", ISR: "IL", QAT: "QA", MAR: "MA", ZAF: "ZA", KEN: "KE", NGA: "NG",
};
/** 国籍の言い方 (英語の形容詞など) */
const DEMONYM: Record<string, string> = {
  japanese: "JP", chinese: "CN", taiwanese: "TW", "hong kong": "HK", hongkonger: "HK", macanese: "MO", korean: "KR", "south korean": "KR",
  thai: "TH", vietnamese: "VN", indonesian: "ID", filipino: "PH", philippine: "PH", malaysian: "MY", singaporean: "SG", indian: "IN",
  british: "GB", english: "GB", scottish: "GB", welsh: "GB", irish: "IE", french: "FR", belgian: "BE", german: "DE", austrian: "AT", swiss: "CH",
  italian: "IT", spanish: "ES", portuguese: "PT", dutch: "NL", swedish: "SE", norwegian: "NO", danish: "DK", finnish: "FI", polish: "PL",
  czech: "CZ", hungarian: "HU", greek: "GR", romanian: "RO", ukrainian: "UA", russian: "RU", american: "US", canadian: "CA", mexican: "MX",
  brazilian: "BR", argentine: "AR", argentinian: "AR", chilean: "CL", colombian: "CO", peruvian: "PE", australian: "AU", "new zealander": "NZ",
  turkish: "TR", emirati: "AE", saudi: "SA", egyptian: "EG", israeli: "IL", qatari: "QA", moroccan: "MA", "south african": "ZA", kenyan: "KE", nigerian: "NG",
  "united states": "US", usa: "US", "u.s.a.": "US", uk: "GB", "united kingdom": "GB", "great britain": "GB", "republic of korea": "KR", "korea, republic of": "KR",
  "taiwan, province of china": "TW", "hong kong sar": "HK", "people's republic of china": "CN", prc: "CN", "viet nam": "VN", "russian federation": "RU",
  中国大陆: "CN", 中國: "CN", 台灣: "TW", 香港特别行政区: "HK", 韩国: "KR", 韓国: "KR", 美国: "US", 英国: "GB",
};

const norm = (s: string) => s.normalize("NFKC").trim().toLowerCase().replace(/\s+/g, " ").replace(/[。．.]$/, "");
let NAMES: Map<string, string> | null = null;
/** 国名 (英語・日本語・中文・繁體・韓国語) → コード。Intl の国名表から作る */
function names(): Map<string, string> {
  if (NAMES) return NAMES;
  const m = new Map<string, string>();
  const codes = new Set<string>([...CHEER_COUNTRIES.map((c) => c[0]), ...Object.values(A3), ...ALL_A2]);
  // 英語・日本語・中文・韓国語と、それぞれの国の言葉 (Italia / Deutschland / España …)
  for (const loc of ["en", "ja", "zh-CN", "zh-TW", "ko", "es", "fr", "de", "it", "pt", "th", "vi", "id", "ru", "ar", "tr", "nl", "pl", "sv", "da", "nb", "fi", "cs", "hu", "el", "ro", "uk", "he", "ms", "fil"]) {
    let dn: Intl.DisplayNames | null = null;
    try { dn = new Intl.DisplayNames([loc], { type: "region" }); } catch { dn = null; }
    if (!dn) continue;
    for (const c of codes) { const n = dn.of(c); if (n && n !== c) m.set(norm(n), c); }
  }
  NAMES = m;
  return m;
}

/** 1 つの言葉だけで判定 (含まれているか、は見ない) */
function exact(seg: string): string | null {
  const s = norm(seg);
  if (!s) return null;
  const up = s.toUpperCase();
  if (/^[A-Z]{3}$/.test(up) && (A3[up] || ISO3[up])) return A3[up] || ISO3[up];
  return DEMONYM[s] ?? names().get(s) ?? null;
}

/**
 * 住所から国を読む: 最後の部分から順に「国名だけ」の部分を探す
 *   例 "12 Via Roma, 00100 Rome, Italy" → IT / "東京都…" のように国名が無ければ null
 *   (途中の地名 "New Mexico" などを国と間違えないよう、まずは区切った 1 つずつで完全一致)
 */
export function countryFromAddress(addr: string): string | null {
  const segs = addr.split(/[,，、\n\r;／/|]+/).map((x) => x.trim()).filter(Boolean).reverse();
  for (const seg of segs) {
    const c = exact(seg) ?? exact(seg.replace(/[0-9\-\s]{3,}/g, " ").trim()); // 郵便番号まじり
    if (c) return c;
  }
  // 最後の部分に国名が含まれている (例 "Italia 00100")
  const last = norm(segs[0] ?? "");
  for (const [n, c] of names()) if (n.length >= 4 && last.includes(n)) return c;
  return null;
}

export function toCountryCode(raw: string | null | undefined): string | null {
  if (!raw) return null;
  if (raw.startsWith("address:")) return countryFromAddress(raw.slice(8));
  const s = norm(String(raw));
  if (!s) return null;
  const up = s.toUpperCase();
  if (/^[A-Z]{2}$/.test(up)) return up === "UK" ? "GB" : up;
  if (/^[A-Z]{3}$/.test(up) && (A3[up] || ISO3[up])) return A3[up] || ISO3[up];
  if (DEMONYM[s]) return DEMONYM[s];
  const byName = names().get(s);
  if (byName) return byName;
  // 「Italy (Italian)」「イタリア共和国」のような書き方: 国名が含まれていれば
  for (const [n, c] of names()) if (n.length >= 2 && s.includes(n)) return c;
  for (const [n, c] of Object.entries(DEMONYM)) if (n.length >= 4 && s.includes(n)) return c;
  return null;
}

/* ===== 国籍の欄が無いとき (Crane Nest のパスポート登録は住所と電話だけ): 住所の地名・文字と、電話番号から推し量る ===== */
/** よく来るお客さんの都市・省・州 (ローマ字・漢字)。住所に国名が無いとき用 */
const PLACE_CC: [RegExp, string][] = [
  [/\b(hong ?kong|kowloon|tsim sha tsui|mong kok|causeway bay|wan chai|sha tin|tuen mun|new territories)\b|香港|九龍|九龙|新界/i, "HK"],
  [/\b(macau|macao)\b|澳門|澳门/i, "MO"],
  [/\b(taipei|new taipei|taichung|kaohsiung|tainan|taoyuan|hsinchu|keelung|chiayi|changhua|pingtung|yilan|hualien|taitung|miaoli|nantou|yunlin|taiwan)\b|臺|台北|台中|台南|高雄|桃園|新竹|基隆|嘉義|彰化|屏東|宜蘭|花蓮|台東|苗栗|南投|雲林|台灣/i, "TW"],
  [/\b(seoul|busan|pusan|incheon|daegu|daejeon|gwangju|ulsan|suwon|seongnam|goyang|yongin|bucheon|ansan|changwon|cheongju|jeonju|jeju|gyeonggi|gangnam)\b/i, "KR"],
  [/\b(singapore)\b/i, "SG"], [/\b(kuala lumpur|selangor|penang|johor|petaling jaya|shah alam|malaysia)\b/i, "MY"],
  [/\b(bangkok|chiang mai|phuket|pattaya|nonthaburi)\b/i, "TH"], [/\b(manila|quezon|cebu|makati|davao|taguig|pasig)\b/i, "PH"],
  [/\b(hanoi|ha noi|ho chi minh|saigon|da nang|hai phong)\b/i, "VN"], [/\b(jakarta|surabaya|bandung|bali|denpasar|medan)\b/i, "ID"],
  [/\b(sydney|melbourne|brisbane|perth|adelaide|canberra|gold coast|nsw|victoria|queensland)\b/i, "AU"],
  [/\b(auckland|wellington|christchurch)\b/i, "NZ"], [/\b(london|manchester|birmingham|edinburgh|glasgow)\b/i, "GB"],
  [/\b(paris|lyon|marseille)\b/i, "FR"], [/\b(berlin|munich|münchen|hamburg|frankfurt|köln|cologne)\b/i, "DE"],
  [/\b(toronto|vancouver|montreal|calgary|ottawa|ontario|british columbia|quebec)\b/i, "CA"],
  [/\b(new york|los angeles|san francisco|chicago|seattle|boston|houston|dallas|san diego|las vegas|honolulu|california|texas|florida|washington|hawaii)\b/i, "US"],
  [/\b(beijing|shanghai|guangzhou|shenzhen|hangzhou|chengdu|chongqing|wuhan|xi'?an|nanjing|tianjin|suzhou|qingdao|xiamen|dalian|shenyang|harbin|changsha|zhengzhou|jinan|kunming|fuzhou|hefei|ningbo|dongguan|foshan|wuxi|nanning|guiyang|taiyuan|shijiazhuang|lanzhou|urumqi|hohhot|nanchang|changchun|haikou|sanya|zhuhai|guangdong|zhejiang|jiangsu|sichuan|shandong|henan|hubei|hunan|fujian|anhui|hebei|shanxi|shaanxi|liaoning|jilin|heilongjiang|yunnan|guangxi|guizhou|jiangxi|hainan|gansu|xinjiang|inner mongolia|ningxia|qinghai|tibet|china|p\.?r\.?c)\b/i, "CN"],
];
/** 電話番号 → 国 (国番号つき・各国の携帯の形) */
function countryFromPhone(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const s = String(raw).replace(/[\s\-().]/g, "");
  const plus = s.startsWith("+") || s.startsWith("00");
  const d = s.replace(/^\+|^00/, "").replace(/\D/g, "");
  if (!d) return null;
  const CODES: [string, string][] = [["886", "TW"], ["852", "HK"], ["853", "MO"], ["855", "KH"], ["856", "LA"], ["880", "BD"], ["971", "AE"], ["966", "SA"], ["972", "IL"], ["974", "QA"],
    ["86", "CN"], ["82", "KR"], ["81", "JP"], ["65", "SG"], ["60", "MY"], ["66", "TH"], ["63", "PH"], ["84", "VN"], ["62", "ID"], ["91", "IN"], ["61", "AU"], ["64", "NZ"],
    ["44", "GB"], ["33", "FR"], ["49", "DE"], ["39", "IT"], ["34", "ES"], ["31", "NL"], ["41", "CH"], ["43", "AT"], ["46", "SE"], ["47", "NO"], ["45", "DK"], ["48", "PL"], ["7", "RU"], ["1", "US"]];
  if (plus) { for (const [c, cc] of CODES) if (d.startsWith(c)) return cc; return null; }
  // 国番号なし: よくある携帯の形
  if (/^1[3-9]\d{9}$/.test(d)) return "CN";            // 中国の携帯 (11 桁)
  if (/^861[3-9]\d{9}$/.test(d)) return "CN";          // 86 + 携帯
  if (/^010\d{8}$/.test(d) || /^8210\d{8}$/.test(d)) return "KR"; // 韓国の携帯
  if (/^09\d{8}$/.test(d) || /^8869\d{8}$/.test(d)) return "TW";  // 台湾の携帯 (10 桁)
  if (/^8525\d{7}$|^8526\d{7}$|^8529\d{7}$/.test(d)) return "HK";
  if (/^0[789]0\d{8}$/.test(d)) return "JP";           // 日本の携帯
  if (/^614\d{8}$/.test(d) || /^04\d{8}$/.test(d)) return "AU";
  if (/^601\d{8,9}$/.test(d)) return "MY";
  if (/^65[89]\d{7}$/.test(d)) return "SG";
  if (/^1?[2-9]\d{2}[2-9]\d{6}$/.test(d)) return "US"; // 北米 (10 桁)
  return null;
}
/** 国籍の欄が無いときの推し量り: ① 住所に国名 ② 住所の地名・文字 ③ 電話番号。わからなければ null */
export function guessCountry(address: string | null | undefined, phone: string | null | undefined): string | null {
  const a = String(address ?? "").trim();
  if (a) {
    const c = countryFromAddress(a);
    if (c) return c;
    for (const [re, cc] of PLACE_CC) if (re.test(a)) return cc;
    if (/[\uac00-\ud7af]/.test(a)) return "KR";
    if (/[\u3040-\u30ff]/.test(a)) return "JP";
  }
  const p = countryFromPhone(phone);
  if (p) return p;
  // 漢字だけの住所: 簡体字 → 中国 (繁体字の地名は上で台湾・香港に)
  if (a && /[\u4e00-\u9fff]/.test(a)) return "CN";
  return null;
}
