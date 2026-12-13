/**
 * ゲストが画面で選んだ言語を覚えておく (この端末の Cookie・60 日)。
 * 次に開いたときも、部屋画面・鍵画面は選んだ言語で表示される。
 * サーバ側 (各ページ) で読むので、画面のちらつきもない。
 * 部屋の画面で選んだときは、予約にも保存する (/api/guest/lang) → 車内 iPad・旅立ちモードも同じ言語に。
 *   選んだ時刻も Cookie (guest_lang_at) に残す: ほかの画面 (車内 iPad など) であとから変えたら、そちらを優先するため
 */
export const LANG_COOKIE = "guest_lang";
export const LANG_AT_COOKIE = "guest_lang_at";

/** ブラウザで呼ぶ: 選んだ言語を保存。 */
export function rememberLang(lang: string) {
  try {
    const age = 60 * 24 * 3600;
    document.cookie = `${LANG_COOKIE}=${encodeURIComponent(lang)}; path=/; max-age=${age}; SameSite=Lax`;
    document.cookie = `${LANG_AT_COOKIE}=${Date.now()}; path=/; max-age=${age}; SameSite=Lax`;
  } catch { /* noop */ }
  try {
    const m = location.pathname.match(/^\/room\/([\w-]+)/); const l = lang.startsWith("zh") ? "zh" : lang;
    if (m && ["ja", "en", "zh", "ko"].includes(l)) void fetch("/api/guest/lang", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ lang: l, room: m[1] }) }).catch(() => {});
  } catch { /* noop */ }
}
