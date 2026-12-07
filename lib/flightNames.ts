/**
 * ADS-B の「コールサイン」(JAL33・CAL152 など) を、ふだんの便名 (JL33・CI152) と航空会社名・空港名に直す。
 *   便の出発地・行き先は hexdb.io の callsign-route (例: "RCTP-RJBB") を使う (サーバー側で取って覚えておく)
 */
type N = { ja: string; zh: string };
/** 航空会社: ICAO 3 文字 → [IATA 2 文字, 日本語, 中文] */
const AL: Record<string, [string, string, string]> = {
  JAL: ["JL", "日本航空", "日本航空"], ANA: ["NH", "全日空", "全日空"], APJ: ["MM", "ピーチ", "乐桃航空"], JJP: ["GK", "ジェットスター・ジャパン", "捷星日本"], SJO: ["IJ", "スプリング・ジャパン", "春秋航空日本"],
  CAL: ["CI", "チャイナエアライン", "中华航空"], EVA: ["BR", "エバー航空", "长荣航空"], TTW: ["IT", "タイガーエア台湾", "台湾虎航"], SJX: ["JX", "スターラックス航空", "星宇航空"],
  CPA: ["CX", "キャセイパシフィック", "国泰航空"], HKE: ["UO", "香港エクスプレス", "香港快运"], CRK: ["HX", "香港航空", "香港航空"],
  KAL: ["KE", "大韓航空", "大韩航空"], AAR: ["OZ", "アシアナ航空", "韩亚航空"], JJA: ["7C", "チェジュ航空", "济州航空"], JNA: ["LJ", "ジンエアー", "真航空"], TWB: ["TW", "ティーウェイ航空", "德威航空"], ABL: ["BX", "エアプサン", "釜山航空"],
  CES: ["MU", "中国東方航空", "东方航空"], CSN: ["CZ", "中国南方航空", "南方航空"], CCA: ["CA", "中国国際航空", "中国国航"], CHH: ["HU", "海南航空", "海南航空"], CSZ: ["ZH", "深圳航空", "深圳航空"], CQH: ["9C", "春秋航空", "春秋航空"], DKH: ["HO", "吉祥航空", "吉祥航空"],
  THA: ["TG", "タイ国際航空", "泰国国际航空"], SIA: ["SQ", "シンガポール航空", "新加坡航空"], TGW: ["TR", "スクート", "酷航"], MAS: ["MH", "マレーシア航空", "马来西亚航空"], AXM: ["AK", "エアアジア", "亚洲航空"], XAX: ["D7", "エアアジアX", "全亚洲航空"],
  HVN: ["VN", "ベトナム航空", "越南航空"], VJC: ["VJ", "ベトジェット", "越捷航空"], PAL: ["PR", "フィリピン航空", "菲律宾航空"], CEB: ["5J", "セブパシフィック", "宿务太平洋航空"], GIA: ["GA", "ガルーダ・インドネシア", "印尼鹰航"],
  UAE: ["EK", "エミレーツ航空", "阿联酋航空"], QTR: ["QR", "カタール航空", "卡塔尔航空"], ETD: ["EY", "エティハド航空", "阿提哈德航空"], THY: ["TK", "ターキッシュ エアラインズ", "土耳其航空"], AIC: ["AI", "エア・インディア", "印度航空"],
  FIN: ["AY", "フィンエアー", "芬兰航空"], DLH: ["LH", "ルフトハンザ", "汉莎航空"], AFR: ["AF", "エールフランス", "法国航空"], KLM: ["KL", "KLM", "荷兰皇家航空"], BAW: ["BA", "ブリティッシュ・エアウェイズ", "英国航空"],
  UAL: ["UA", "ユナイテッド航空", "美联航"], DAL: ["DL", "デルタ航空", "达美航空"], AAL: ["AA", "アメリカン航空", "美国航空"], HAL: ["HA", "ハワイアン航空", "夏威夷航空"], ACA: ["AC", "エア・カナダ", "加拿大航空"], QFA: ["QF", "カンタス航空", "澳洲航空"], JST: ["JQ", "ジェットスター", "捷星航空"],
  FDX: ["FX", "フェデックス (貨物)", "联邦快递 (货运)"], UPS: ["5X", "UPS (貨物)", "UPS (货运)"], GTI: ["5Y", "アトラス航空 (貨物)", "阿特拉斯 (货运)"], NCA: ["KZ", "日本貨物航空", "日本货物航空"], CKK: ["CK", "中国貨運航空", "中国货运航空"],
};
/** 空港: ICAO 4 文字 → [IATA, 日本語, 中文] */
const AP: Record<string, [string, string, string]> = {
  RJBB: ["KIX", "関西", "关西"], RJTT: ["HND", "東京・羽田", "东京羽田"], RJAA: ["NRT", "東京・成田", "东京成田"], RJOO: ["ITM", "大阪・伊丹", "大阪伊丹"], RJFF: ["FUK", "福岡", "福冈"], RJCC: ["CTS", "札幌・新千歳", "札幌新千岁"], ROAH: ["OKA", "沖縄・那覇", "冲绳那霸"], RJGG: ["NGO", "名古屋・中部", "名古屋中部"],
  RCTP: ["TPE", "台北・桃園", "台北桃园"], RCSS: ["TSA", "台北・松山", "台北松山"], RCKH: ["KHH", "高雄", "高雄"], RCMQ: ["RMQ", "台中", "台中"],
  VHHH: ["HKG", "香港", "香港"], VMMC: ["MFM", "マカオ", "澳门"],
  ZSPD: ["PVG", "上海・浦東", "上海浦东"], ZSSS: ["SHA", "上海・虹橋", "上海虹桥"], ZBAA: ["PEK", "北京・首都", "北京首都"], ZBAD: ["PKX", "北京・大興", "北京大兴"], ZGGG: ["CAN", "広州", "广州"], ZGSZ: ["SZX", "深圳", "深圳"], ZSHC: ["HGH", "杭州", "杭州"], ZUUU: ["CTU", "成都", "成都"], ZYTL: ["DLC", "大連", "大连"], ZSQD: ["TAO", "青島", "青岛"], ZSAM: ["XMN", "厦門", "厦门"], ZSNJ: ["NKG", "南京", "南京"], ZHHH: ["WUH", "武漢", "武汉"],
  RKSI: ["ICN", "ソウル・仁川", "首尔仁川"], RKSS: ["GMP", "ソウル・金浦", "首尔金浦"], RKPK: ["PUS", "釜山", "釜山"], RKPC: ["CJU", "済州", "济州"],
  VTBS: ["BKK", "バンコク", "曼谷"], VTBD: ["DMK", "バンコク・ドンムアン", "曼谷廊曼"], WSSS: ["SIN", "シンガポール", "新加坡"], WMKK: ["KUL", "クアラルンプール", "吉隆坡"], RPLL: ["MNL", "マニラ", "马尼拉"], VVTS: ["SGN", "ホーチミン", "胡志明市"], VVNB: ["HAN", "ハノイ", "河内"], WIII: ["CGK", "ジャカルタ", "雅加达"], VDPP: ["PNH", "プノンペン", "金边"],
  OMDB: ["DXB", "ドバイ", "迪拜"], OTHH: ["DOH", "ドーハ", "多哈"], LTFM: ["IST", "イスタンブール", "伊斯坦布尔"], VIDP: ["DEL", "デリー", "德里"],
  EFHK: ["HEL", "ヘルシンキ", "赫尔辛基"], EGLL: ["LHR", "ロンドン", "伦敦"], LFPG: ["CDG", "パリ", "巴黎"], EDDF: ["FRA", "フランクフルト", "法兰克福"], EHAM: ["AMS", "アムステルダム", "阿姆斯特丹"],
  PANC: ["ANC", "アンカレッジ", "安克雷奇"], KMEM: ["MEM", "メンフィス", "孟菲斯"], KSDF: ["SDF", "ルイビル", "路易斯维尔"], KLAX: ["LAX", "ロサンゼルス", "洛杉矶"], KSFO: ["SFO", "サンフランシスコ", "旧金山"], KSEA: ["SEA", "シアトル", "西雅图"], PHNL: ["HNL", "ホノルル", "檀香山"], CYVR: ["YVR", "バンクーバー", "温哥华"],
  YSSY: ["SYD", "シドニー", "悉尼"], YBBN: ["BNE", "ブリスベン", "布里斯班"], YMML: ["MEL", "メルボルン", "墨尔本"],
};

export interface FlightName { no: string; callsign: string; airline: N | null }
/** コールサイン → 便名 (JAL33 → JL33)・航空会社名 */
export function flightName(callsign: string): FlightName {
  const cs = callsign.trim().toUpperCase(), m = cs.match(/^([A-Z]{3})0*(\d{1,4}[A-Z]?)$/), a = m ? AL[m[1]] : null;
  return { no: a && m ? a[0] + m[2] : cs, callsign: cs, airline: a ? { ja: a[1], zh: a[2] } : null };
}
export interface AirportName { code: string; ja: string; zh: string }
export function airport(icao: string): AirportName { const a = AP[icao.toUpperCase()]; return a ? { code: a[0], ja: a[1], zh: a[2] } : { code: icao.toUpperCase(), ja: icao.toUpperCase(), zh: icao.toUpperCase() }; }
/** hexdb の "RCTP-RJBB" (経由地があれば 3 つ以上) → 出発地・行き先 */
export function routeOf(s: string | null | undefined): { from: AirportName; to: AirportName; via: AirportName[] } | null {
  const p = String(s || "").trim().toUpperCase().split("-").filter((x) => /^[A-Z0-9]{4}$/.test(x)); if (p.length < 2) return null;
  return { from: airport(p[0]), to: airport(p[p.length - 1]), via: p.slice(1, -1).map(airport) };
}
