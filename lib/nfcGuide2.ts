/**
 * 新しいコンシェルジュ (v2)。/g/[部屋]?v=2 のときだけ使う (今のコンシェルジュはそのまま)。
 * テンプレートは lib/nfcPage2.ts。名前・日付・部屋の目印 (@@…@@) と __DATA__ をここで差し替える。
 */
import { NFC2_HTML } from "@/lib/nfcPage2";
import type { NfcData } from "@/lib/nfcGuide";
import { NITE_JS } from "@/lib/niteSheet";
import { SWAP_JS } from "@/lib/swapCard";

/** 名前などに使えない文字を外す (HTML・JS の文字列の中にそのまま入るので) */
const clean = (v: string) => v.replace(/[<>&"'`\\$@]/g, "").replace(/\s+/g, " ").trim();
const EAST = ["CN", "TW", "HK", "MO", "KR", "VN", "SG"];

function names(d: NfcData) {
  const nm = clean(d.wc?.nm || "").toUpperCase();
  if (!nm) return { z: "贵宾", j: "ゲスト様", e: "Guest", k: "고객님" };
  const fam = (d.wc?.np || 0) >= 2;
  const w = nm.includes(",") ? [nm.split(",")[0].trim()] : nm.split(" ");
  const sur = nm.includes(",") ? w[0] : EAST.includes(String(d.wc?.cc || "").toUpperCase()) ? w[0] : w[w.length - 1];
  return fam
    ? { z: `${sur} 一家`, j: `${sur} 様ご一行`, e: `${sur} family`, k: `${sur} 가족` }
    : { z: nm, j: `${nm} 様`, e: nm, k: `${nm} 님` };
}

/** 部屋ごとのポスター (無ければ春) */
const POSTER: Record<string, string> = { "春": "spring", "夏": "summer", "秋": "autumn", "冬": "winter", "松": "matsu", "竹": "take", "林": "hayashi", "梅": "ume", "荷": "ni" };

export function nfcHtml2(d: NfcData): string {
  const esc = (v: string) => v.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]!));
  const head = `<link rel="apple-touch-icon" href="${esc(d.home.icon)}-180.png"><link rel="icon" type="image/png" sizes="192x192" href="${esc(d.home.icon)}-192.png">`
    + `<meta name="apple-mobile-web-app-title" content="${esc(d.home.title)}"><meta name="application-name" content="${esc(d.home.title)}">`
    + `<meta name="apple-mobile-web-app-capable" content="yes"><meta name="mobile-web-app-capable" content="yes"><meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">`;
  const n = names(d);
  const kanji = clean(d.room?.kanji || "鹤");
  const en = clean(d.room?.en || "Crane Nest");
  const st = d.stay;
  const map: Record<string, string> = {
    "@@NMZ@@": n.z, "@@NMJ@@": n.j, "@@NME@@": n.e, "@@NMK@@": n.k,
    "@@IN@@": st?.in || "—", "@@OUT@@": st?.out || "—", "@@N@@": String(st?.nights || "—"), "@@P@@": String(st?.pax || d.wc?.np || "—"),
    "@@CO@@": clean(d.co?.time || "10:00"),
    "@@RK@@": kanji, "@@RE@@": en, "@@REU@@": en.toUpperCase(),
    "@@POSTER@@": `/rooms/poster-room-${POSTER[kanji] || "spring"}.jpg`,
    // 松・竹・林・梅・荷の部屋の絵は動画 (.mp4) なので、イラストが無ければポスターの画像を使う
    "@@ICON@@": clean(d.icon || (["春", "夏", "秋", "冬"].includes(kanji) ? `/rooms/room-${POSTER[kanji]}.jpg` : `/rooms/poster-room-${POSTER[kanji] || "spring"}.jpg`)),
    "@@WS@@": clean(d.wifi?.ssid || ""), "@@WP@@": clean(d.wifi?.pass || ""),
  };
  let html = NFC2_HTML.replace(/@@[A-Z]+@@/g, (m) => map[m] ?? "");
  html = html.replace("<!--HOME-->", head).replace("__DATA__", JSON.stringify(d).replace(/</g, "\\u003c"));
  // おやすみタグから開いたときだけ、おやすみのシートを足す (ふだんのコンシェルジュは何も変わらない)
  if (d.nite) html = html.replace(/<\/body>(?![\s\S]*<\/body>)/, () => "<script>" + NITE_JS + "</script></body>");
  if (d.swap && !d.swap.quiet) html = html.replace(/<\/body>(?![\s\S]*<\/body>)/, () => "<script>" + SWAP_JS + "</script></body>");
  return html;
}
