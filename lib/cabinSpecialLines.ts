/**
 * ✿ スペシャルゲスト「夜桜」の名前入りの演出と ASTRAEA のセリフ (components/cabin/cabinSpecial.ts が使う)。
 *   声: public/cabin/audio/sp/<set>-<番号>.mp3 (英語の ASTRAEA)。字幕はゲストの言語 + 日本語。
 *   名前を呼ぶのは ① 乗ってすぐ と ⑤ 到着 だけ (何度も呼ぶとくどいので)。名前で呼ぶ声は「声の組」ごとに作る (英語の読み上げは中国語の名前を正しく読めないので、読み方を書き直して作る)。
 *   予約の名前が組の match に当たればその組、当たらなければ名前を呼ばない組 (any) を使う。
 *     1 = 乗ってすぐ (名前が花びらから咲く) / 2 = 遠くから来てくれてありがとう / 3 = スカイゲートブリッジの手前
 *     4 = お部屋の準備ができた / 5 = 到着 (家紋) / 6 = 記念カード
 *     7 = 着陸の追跡 ({no} 便名・{td} 着陸時刻) / 8 = 二つの街 (出発の街がわかる組だけ) / 9・10 = お部屋の灯りをいまともす (前・後)
 *     15・16 = 着いたときにお部屋を選ぶ (15 = お選びください / 16 = 効果音 + ギャラクシーがつきました。roomPick の組だけ)
 *     14 = 乗ったとき (いつもの乗車のあいさつの代わり。組だけ。名前は呼ばない: すぐあとの ① で呼ぶ)
 *     12・13 = 今夜の月 (12 = まだ西の空にある / 13 = もう沈んだ。組だけ)
 *     11 = 到着の最後の中国語のひと言 (組だけ。字幕ではなく大きな文字: zh = 出す文字 / ja = 下の小さな日本語)
 */
export type SpN = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13 | 14 | 15 | 16;
export interface SpLine { zh: string; ja: string; en: string }
export interface SpSet {
  id: string;
  /** 予約の名前 (entrance_name / guest_name) に当たる */
  match: RegExp | null;
  /** お父さんのスマホの「✿ スペシャル」ボタンで選ぶときの名前 */
  label?: string;
  /** 字幕の言語を決め打ちにする (zh = 大きく中国語・小さく英語。送迎の言語に関係なく) */
  cap?: "zh";
  /** お父さんのスマホの「乗車」ボタンの文字 (無ければ「ゲスト乗車」) */
  board?: string;
  /** 着いたときに iPad でお部屋を選んでもらう (Crane Nest 2 の、ギャラクシーがあって今夜あいているお部屋。選んだお部屋のギャラクシーをつける) */
  roomPick?: boolean;
  /** 便名 (予約に便名が無いとき・予約とつながっていない送迎のとき) */
  flight?: string;
  /** 花びらで描く名前 (無ければ予約の名前) */
  draw?: string;
  /** 到着の画面の「GUEST」の欄 */
  call?: string;
  /** 記念カードの名前 (無ければ予約の名前) */
  card?: string;
  /** 記念カードの「旅」の欄 (無ければ便の出発地から) */
  route?: string;
  /** 到着の大きな英語のひとこと */
  home: string;
  /** 地球の演出の名前 (英字) */
  latin?: string;
  /** 出発した街 (地球の演出・二つの街): cc = 国 / en = 英語の名前 / local = 字幕の名前 / tz = 日本との時差 (時間) / km = 泉佐野まで */
  org?: { cc: string; en: string; local: string; lat: number; lng: number; tz: number; km: number };
  /** 着陸の追跡の出発空港 (code・街) と距離 (km) */
  hop?: { code: string; name: string; km: number };
  lines: Record<1 | 2 | 3 | 4 | 5 | 6 | 7 | 9 | 10, SpLine> & Partial<Record<8 | 11 | 12 | 13 | 14 | 15 | 16, SpLine>>;
}

export const SP_SETS: SpSet[] = [
  {
    id: "xinyi", match: /心一|xin\s*-?\s*yi|xinyi/i, label: "袁心一 · XIN YI", cap: "zh", flight: "MU729", board: "心一さん 乗車", roomPick: true, draw: "袁心一", call: "心一 · XIN YI", card: "袁心一", route: "天津 → 上海 → 大阪", home: "Welcome home, Xin Yi", latin: "XIN YI",
    org: { cc: "CN", en: "Tianjin", local: "天津", lat: 39.13, lng: 117.2, tz: -1, km: 1695 }, hop: { code: "PVG", name: "SHANGHAI", km: 1368 },
    lines: {
      1: { zh: "欢迎你，心一。今晚的这条路，只为你而准备。", ja: "ようこそ、心一さん。今夜の道は、あなたのためだけに用意しました。", en: "Welcome, Xin Yi. Tonight's road has been prepared, just for you." },
      2: { zh: "从天津远道而来，将近九个小时的旅程。谢谢你，走了这么远来看我们。", ja: "天津から9時間近くの長い旅。遠くから来てくれて、ありがとう。", en: "All the way from Tianjin. Nearly nine hours of travel. Thank you for coming so far." },
      3: { zh: "前方是天空之门大桥。今晚，它是只属于你的樱花之路。", ja: "この先はスカイゲートブリッジ。今夜は、あなただけの桜の道です。", en: "Ahead of us is the Sky Gate Bridge. Tonight, it becomes a road of cherry blossoms, only for you." },
      4: { zh: "你的房间已经准备好了。柔和的花灯，正在等你。", ja: "お部屋の準備ができました。やわらかな花あかりが、お待ちしています。", en: "Your room is ready. A soft blossom glow is waiting for you." },
      5: { zh: "我们到了，心一。欢迎回家。", ja: "着きました、心一さん。おかえりなさい。", en: "We've arrived, Xin Yi. Welcome home." },
      6: { zh: "这是今晚的小小纪念。扫一扫，把这个夜晚带走吧。", ja: "今夜の小さな記念です。読み取って、この夜を持ち帰ってください。", en: "A little keepsake of tonight. Scan the code, and take this night with you." },
      7: { zh: "你的航班 {no} 今晚{td}平安落地。你在天上的时候，我一直在守护着你。", ja: "{no} は今夜{td}無事着陸しました。空にいる間も、ずっと見守っていました。", en: "Your flight {no} touched down safely tonight{td}. Even up in the sky, I was watching over you." },
      9: { zh: "现在，为你点亮房间的灯。", ja: "いま、お部屋の灯りをおつけします。", en: "I'm lighting your room now." },
      10: { zh: "好了。你的花灯已经点亮，正在等你。", ja: "はい。花あかりがともりました。あなたを待っています。", en: "There. Your lantern is on, waiting for you." },
      8: { zh: "天津，今晚是寒冷的冬夜。泉佐野稍微温暖一些。欢迎来到温柔的冬天。", ja: "天津はいま寒い冬の夜。泉佐野は少しあたたかい夜です。やさしい冬へ、ようこそ。", en: "In Tianjin, it's a cold winter night. Here in Izumisano, it's a little warmer. Welcome to a softer winter." },
      11: { zh: "欢迎回家，心一。", ja: "おかえりなさい、心一さん", en: "Welcome home, Xin Yi." },
      14: { zh: "晚上好。今晚，我一直在等你。请安心坐好，一切交给我。", ja: "こんばんは。今夜、ずっとお待ちしていました。どうぞ、すべてお任せください。", en: "Good evening. I've been waiting for you tonight. Please, sit back, and leave everything to me." },
      15: { zh: "最后一件事。请选择你今晚的房间。", ja: "最後にひとつ。今夜のお部屋をお選びください。", en: "One last thing. Please, choose your room for tonight." },
      16: { zh: "银河模式已启动。星空正在你的房间等你。", ja: "ギャラクシーモード、起動しました。星空がお部屋で待っています。", en: "Galaxy mode, online. The stars are waiting in your room." },
      12: { zh: "请看西边。今晚的弯月，正落向大阪湾。此刻，同一轮月亮也照在天津的天空。", ja: "西を見てください。今夜の月が、大阪湾に沈んでいきます。いま、同じ月が天津の空も照らしています。", en: "Look to the west. Tonight's crescent moon is setting over Osaka Bay. The same moon is shining over Tianjin, right now." },
      13: { zh: "今晚的弯月，刚刚沉入大海。但在天津，它依然闪耀。同一轮月亮，守护着你的家人。", ja: "今夜の月は、いま海に沈みました。でも天津の空では、まだ輝いています。同じ月が、あなたの家族を見守っています。", en: "Tonight's crescent moon has just set into the sea. But over Tianjin, it's still shining. The same moon, watching over your family." },
    },
  },
  {
    id: "any", match: null, home: "Welcome home",
    lines: {
      1: { zh: "欢迎你。今晚的这条路，只为你而准备。", ja: "ようこそ。今夜の道は、あなたのためだけに用意しました。", en: "Welcome. Tonight's road has been prepared, just for you." },
      2: { zh: "谢谢你远道而来。欢迎来到日本。今晚，请好好放松。", ja: "遠くから来てくれて、ありがとう。ようこそ日本へ。今夜はゆっくりどうぞ。", en: "Thank you for coming so far. Welcome to Japan. Please, relax and enjoy the night." },
      3: { zh: "前方是天空之门大桥。今晚，它是只属于你的樱花之路。", ja: "この先はスカイゲートブリッジ。今夜は、あなただけの桜の道です。", en: "Ahead of us is the Sky Gate Bridge. Tonight, it becomes a road of cherry blossoms, only for you." },
      4: { zh: "你的房间已经准备好了。柔和的花灯，正在等你。", ja: "お部屋の準備ができました。やわらかな花あかりが、お待ちしています。", en: "Your room is ready. A soft blossom glow is waiting for you." },
      5: { zh: "我们到了。欢迎回家。", ja: "着きました。おかえりなさい。", en: "We've arrived. Welcome home." },
      6: { zh: "这是今晚的小小纪念。扫一扫，把这个夜晚带走吧。", ja: "今夜の小さな記念です。読み取って、この夜を持ち帰ってください。", en: "A little keepsake of tonight. Scan the code, and take this night with you." },
      7: { zh: "你的航班 {no} 今晚{td}平安落地。你在天上的时候，我一直在守护着你。", ja: "{no} は今夜{td}無事着陸しました。空にいる間も、ずっと見守っていました。", en: "Your flight {no} touched down safely tonight{td}. Even up in the sky, I was watching over you." },
      9: { zh: "现在，为你点亮房间的灯。", ja: "いま、お部屋の灯りをおつけします。", en: "I'm lighting your room now." },
      10: { zh: "好了。你的花灯已经点亮，正在等你。", ja: "はい。花あかりがともりました。あなたを待っています。", en: "There. Your lantern is on, waiting for you." },
    },
  },
];

export function spSetFor(name: string | null | undefined): SpSet {
  const n = (name ?? "").trim();
  return SP_SETS.find((s) => s.match && n && s.match.test(n)) ?? SP_SETS[SP_SETS.length - 1];
}
/** ボタンで選んだ組 (id)。無ければ null */
export const spSetById = (id: string | null | undefined): SpSet | null => (id ? SP_SETS.find((s) => s.id === id) ?? null : null);
/** 声のファイル (cabinEngine の say のキー: /cabin/audio/<key>.mp3) */
export const spVoice = (set: SpSet, n: SpN) => `sp/${set.id}-${n}`;
/** 字幕: 上 = ゲストの言語 / 下 = 日本語 (日本語のゲストは下を英語に) */
export function spCap(set: SpSet, n: SpN, lang: string, v: { no?: string | null; td?: string | null } = {}): { a: string; b: string } {
  const L0 = (set.lines as Record<number, SpLine | undefined>)[n] ?? { zh: "", ja: "", en: "" };
  const no = (v.no ?? "").trim(), td = v.td ?? null;
  const f = (t: string, k: "zh" | "ja" | "en") => t.replace("{no}", no).replace(/\s+(?=は|平)/, " ").replace("{td}", td ? (k === "zh" ? ` ${td} ` : k === "ja" ? ` ${td.replace(":", "時")}分に` : ` at ${td}`) : (k === "ja" ? "、" : "")).replace(/\s{2,}/g, " ").trim();
  const L = { zh: f(L0.zh, "zh"), ja: f(L0.ja, "ja"), en: f(L0.en, "en") };
  if (set.cap === "zh") return { a: L.zh, b: L.en }; // 大きく中国語・小さく英語
  if (lang === "zh") return { a: L.zh, b: L.ja };
  if (lang === "ja") return { a: L.ja, b: L.en };
  return { a: L.en, b: L.ja };
}
/** 記念カードの見出し (ゲストの言語 · 日本語) */
export function spCardLabels(lang: string) {
  const zh = lang === "zh";
  return { date: zh ? "日期 · 日付" : "Date · 日付", flight: zh ? "航班 · 便" : "Flight · 便", route: zh ? "旅程 · 旅" : "Journey · 旅", room: zh ? "今晚的房间 · お部屋" : "Your room · お部屋", arrive: zh ? "抵达" : "arrived" };
}
