/**
 * コンシェルジュ (/g/[部屋]) の入口: ゲストの 4 桁 (電話番号の下 4 桁 = エントランス・お部屋と同じ番号) で本人確認。
 *   エントランスの鍵 (/key) やお部屋 (/room) で確認済みなら、そのまま入れる (Cookie は共通・チェックアウトまで)。
 *   確認できたゲストにだけ、手動で開けるための暗証番号 (エントランス・お部屋) を渡す。
 */
import { cookies } from "next/headers";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { isStaff } from "@/lib/staffAuth";
import { authorizeRoomRequest } from "@/lib/auth";
import { resolveGuestKey, getSmartKeySettings, ENTRANCE_SCOPE, entranceCookieName } from "@/lib/smartkey";
import { signScopedSession, verifyScopedSession, signSession, roomCookieName } from "@/lib/roomSession";
import { keyStateFor, SESSION_GRACE_MS } from "@/lib/smartkeyLogic";
import { withEffectiveTimes, isMissingColumn } from "@/lib/stayTimes";
import { toCabinRoom } from "@/lib/cabinData";
import { INTRO_JS, INTRO_PAGE } from "@/lib/cabinHolo";

export interface GuideCodes { ent: string | null; room: string | null }
/** チェックアウトのボタン用 (このゲストの予約の、実際のチェックアウト時刻と、済んでいればその時刻) */
export interface GuideCheckout { checkOut: string; done: string | null }
/** 確認済みのゲスト (専用 URL の発行用) */
export interface GuideGuest { rid: string; roomSlug: string; checkOut: string }
export type GuideAccess =
  | { ok: true; codes: GuideCodes | null; co?: GuideCheckout | null; guest?: GuideGuest | null }
  | { ok: false; redirect: string }
  | { ok: false; redirect?: undefined; entranceSlug: string | null; roomSlug: string | null; roomKanji: string | null };

const clean = (v: any) => { const s = String(v ?? "").trim(); return s ? s.slice(0, 16) : null; };

export async function guideAccess(key: string): Promise<GuideAccess> {
  const k = decodeURIComponent(key || "").trim().toLowerCase();
  const [{ data: rs }, entQ] = await Promise.all([
    supabaseAdmin.from("rooms").select("*").eq("is_active", true),
    supabaseAdmin.from("entrances").select("slug, building, keypad_code").eq("is_active", true).order("slug").then((r) => r, () => ({ data: null } as any)),
  ]);
  const ents = (((entQ as any)?.data ?? []) as any[]);
  const rooms = ((rs ?? []) as any[]).map((r) => ({ raw: r, c: toCabinRoom(r) }));
  const hit = rooms.find((r) => String(r.raw.slug || "").toLowerCase() === k || r.c.kanji === k || r.c.slug === k) ?? null;
  const building = hit ? (hit.raw.building || "Crane Nest") : "Crane Nest";
  const ent = ents.find((e) => (e.building || "Crane Nest") === building) ?? ents[0] ?? null;

  // スタッフは確認なしで見られる (暗証番号も)
  if (isStaff()) return { ok: true, codes: { ent: clean(ent?.keypad_code), room: clean(hit?.raw.keypad_code) } };

  // (1) エントランスで確認済み (チェックアウトまで有効)
  // Cookie が無い (はじめて開いた) ゲストは、確認の問い合わせをせずにすぐ 4 桁の画面へ (表示を速く)
  const jar = cookies();
  if (ent && jar.get(entranceCookieName(ent.slug))?.value) {
    const ctx = await resolveGuestKey(ent.slug).catch(() => null);
    const rv: any = ctx?.reservation ?? null;
    // チェックアウトボタンで退室したゲストも、チェックアウト時刻の 3 時間後までは地図・送迎の案内を見られる (暗証番号は出さない)
    const left = !!(ctx && ctx.room && ctx.state === "expired" && rv?.guest_checkout_at && Date.now() < Date.parse(rv.check_out) + 3 * 3600e3);
    if (ctx && ctx.room && (ctx.state === "active" || ctx.state === "before" || left)) {
      // 別のお部屋のページを開いた → 自分のお部屋のコンシェルジュへ
      if (hit && ctx.room.id !== hit.raw.id) return { ok: false, redirect: `/g/${encodeURIComponent(ctx.room.slug)}` };
      const co: GuideCheckout | null = hit && rv ? { checkOut: rv.check_out, done: rv.guest_checkout_at ?? null } : null;
      const guest: GuideGuest | null = rv ? { rid: String(rv.id), roomSlug: String(ctx.room.slug), checkOut: String(rv.check_out) } : null;
      // 共用のページ (ロビーなど) を開いた → 自分のお部屋のコンシェルジュへ
      if (!hit && guest) return { ok: false, redirect: `/g/${encodeURIComponent(guest.roomSlug)}` };
      if (left) return { ok: true, codes: null, co, guest };
      // お部屋の番号は、滞在が始まってから (前のゲストがまだいる時間には出さない)
      return { ok: true, codes: { ent: clean(ctx.data.keypadCode), room: hit && ctx.state === "active" ? clean(ctx.room.keypad_code) : null }, co: ctx.state === "active" ? co : null, guest };
    }
  }
  // (2) お部屋のページで確認済み
  if (hit && jar.get(roomCookieName(String(hit.raw.slug)))?.value) {
    const stay = await authorizeRoomRequest(String(hit.raw.slug)).catch(() => null);
    if (stay) {
      const co: GuideCheckout = { checkOut: stay.reservation.check_out, done: stay.reservation.guest_checkout_at ?? null };
      const guest: GuideGuest = { rid: stay.reservation.id, roomSlug: String(stay.room.slug), checkOut: stay.reservation.check_out };
      if (co.done) return { ok: true, codes: null, co, guest };
      const st = await getSmartKeySettings().catch(() => null);
      return { ok: true, codes: { ent: st && st.show_keypad_code === false ? null : clean(ent?.keypad_code), room: clean(stay.room.keypad_code) }, co, guest };
    }
  }
  return { ok: false, entranceSlug: ent?.slug ?? null, roomSlug: hit ? String(hit.raw.slug) : null, roomKanji: hit?.c.kanji ?? null };
}

/* ================= ホーム画面用の URL (?k=…) =================
 * 4 桁で確認できたら、/g/[自分の部屋]?k=<署名> に移す。ホーム画面に追加すると、この URL がアイコンになるので
 * 次からは 4 桁なしで開ける (iPhone のホーム画面は Safari と Cookie が別なので、URL に持たせる)。
 * 中身は予約 ID と期限の署名だけ。毎回いまの予約を確かめ、チェックアウト (退室ボタンなら 3 時間後) で使えなくなる。
 */
const GUIDE_SCOPE = "guide";
const LEFT_GRACE_MS = 3 * 3600e3;
export const guideKeyFor = (g: GuideGuest) =>
  signScopedSession(GUIDE_SCOPE, g.rid, Date.parse(g.checkOut) + 2 * 86400e3);

/** ?k= の署名から予約 ID だけ取り出す (コンシェルジュの明かりの選択など。期限・予約の確認は呼ぶ側で) */
export const guideRidFromKey = (k: string | null | undefined): string | null => (k ? verifyScopedSession(GUIDE_SCOPE, k)?.reservationId ?? null : null);

export interface GuideCookie { name: string; value: string; expires: Date }
export type GuideKeyAccess =
  | { ok: true; codes: GuideCodes | null; co: GuideCheckout | null; roomSlug: string; rid: string; cookies: GuideCookie[] }
  | { ok: false; redirect: string }
  | null;

/** ?k= の確認。使えなければ null (いつもの Cookie / 4 桁の確認へ) */
export async function guideAccessByKey(key: string, k: string): Promise<GuideKeyAccess> {
  const v = verifyScopedSession(GUIDE_SCOPE, k);
  if (!v) return null;
  const cols = "id, room_id, assigned_room_id, status, check_in, check_out, guest_lang";
  const q = (c: string) => supabaseAdmin.from("reservations").select(c).eq("id", v.reservationId).maybeSingle();
  let rr: any = await q(`${cols}, early_checkin_at, late_checkout_at, guest_checkout_at`);
  if (isMissingColumn(rr.error)) rr = await q(`${cols}, early_checkin_at, late_checkout_at`);
  if (isMissingColumn(rr.error)) rr = await q(cols);
  if (!rr.data) return null;
  const r: any = withEffectiveTimes(rr.data);
  const now = Date.now();
  const state = keyStateFor(r, now);
  const left = state === "expired" && !!r.guest_checkout_at && now < Date.parse(r.check_out) + LEFT_GRACE_MS;
  if (!(state === "active" || state === "before" || left)) return null;

  const { data: room } = await supabaseAdmin.from("rooms").select("*").eq("id", r.assigned_room_id || r.room_id).maybeSingle();
  if (!room) return null;
  const k0 = decodeURIComponent(key || "").trim().toLowerCase();
  if (k0 !== String(room.slug).toLowerCase()) return { ok: false, redirect: `/g/${encodeURIComponent(room.slug)}` };

  const co: GuideCheckout = { checkOut: r.check_out, done: r.guest_checkout_at ?? null };
  if (left || co.done) return { ok: true, codes: null, co, roomSlug: room.slug, rid: String(r.id), cookies: [] };

  const { data: ents } = await supabaseAdmin.from("entrances").select("slug, building, keypad_code").eq("is_active", true).order("slug")
    .then((x) => x, () => ({ data: null } as any));
  const list = (ents ?? []) as any[];
  const ent = list.find((e) => (e.building || "Crane Nest") === (room.building || "Crane Nest")) ?? list[0] ?? null;
  const st = await getSmartKeySettings().catch(() => null);
  const codes: GuideCodes = {
    ent: st && st.show_keypad_code === false ? null : clean(ent?.keypad_code),
    room: state === "active" ? clean(room.keypad_code) : null,
  };
  // ホーム画面から開いたときも、鍵・お部屋の画面がそのまま使えるように Cookie も入れ直す
  const out = Date.parse(r.check_out);
  const cookies: GuideCookie[] = [];
  if (ent) cookies.push({ name: entranceCookieName(ent.slug), value: signScopedSession(ENTRANCE_SCOPE, r.id, out + SESSION_GRACE_MS), expires: new Date(out + SESSION_GRACE_MS) });
  if (state === "active") cookies.push({ name: roomCookieName(room.slug), value: signSession(r.id, out), expires: new Date(out) });
  return { ok: true, codes, co: state === "active" ? co : null, roomSlug: room.slug, rid: String(r.id), cookies };
}

/** 4 桁を入れる画面 (言語はスマホの設定 / ?lang= に合わせる) */
export function gateHtml(a: { entranceSlug: string | null; roomSlug: string | null; roomKanji: string | null }): string {
  const D = JSON.stringify(a).replace(/</g, "\\u003c");
  return `<!doctype html><html lang="ja"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>CRANE NEST · Concierge</title><meta name="robots" content="noindex"><meta name="theme-color" content="#070d18">
<style>*{box-sizing:border-box}html,body{margin:0;min-height:100%;background:radial-gradient(120% 80% at 50% 0%,#12233f,#070d18 70%);color:#eaf2fc;font-family:system-ui,"Hiragino Sans","Noto Sans JP","PingFang SC",sans-serif}
main{max-width:420px;margin:0 auto;padding:max(28px,env(safe-area-inset-top)) 22px 40px;text-align:center}
.lg{display:flex;gap:6px;justify-content:center;margin-bottom:26px}.lg button{font:inherit;font-size:13px;color:#aab7cc;background:none;border:1px solid #2b3a55;border-radius:999px;padding:7px 14px}.lg button.on{background:#7fd4ff;color:#06131f;border-color:#7fd4ff;font-weight:700}
.br{letter-spacing:.34em;font-size:12px;color:#7fd4ff}.rm{font:700 64px "Hiragino Mincho ProN","Noto Serif JP",serif;margin:10px 0 2px;color:#ffd58a}
h1{font-size:21px;margin:8px 0 8px}p{font-size:14px;color:#a9bbd3;line-height:1.7;margin:0 0 18px}
#pin{width:100%;height:68px;border-radius:16px;border:1px solid #33598f;background:#0c1830;color:#fff;font:700 34px ui-monospace,Menlo,monospace;letter-spacing:.5em;text-align:center;padding-left:.5em;outline:none}
#pin:focus{border-color:#7fd4ff;box-shadow:0 0 0 3px rgba(127,212,255,.2)}
#nm{display:none;width:100%;height:52px;margin-top:10px;border-radius:14px;border:1px solid #33598f;background:#0c1830;color:#fff;font:inherit;font-size:16px;padding:0 14px;outline:none}
#go{width:100%;height:58px;margin-top:14px;border:0;border-radius:16px;background:linear-gradient(135deg,#4ef0a4,#22b889);color:#04140d;font:700 18px inherit}#go:disabled{opacity:.5}
#er{min-height:22px;margin-top:12px;font-size:14px;color:#ff9b9b}small{display:block;margin-top:20px;font-size:12px;color:#7d8fa8;line-height:1.7}</style></head><body><main>
<div class="lg"><button data-l="en">EN</button><button data-l="zh">中文</button><button data-l="ko">한국어</button><button data-l="ja">日本語</button></div>
<div class="br">CRANE NEST · CONCIERGE</div><div class="rm" id="rm"></div><h1 id="t"></h1><p id="s"></p>
<input id="pin" inputmode="numeric" pattern="[0-9]*" autocomplete="one-time-code" maxlength="4" placeholder="••••"><input id="nm" autocomplete="name">
<button id="go"></button><div id="er"></div><small id="n"></small></main>
<script>
const A=${D};
const T={ja:{t:"ご予約の 4 桁を入力",s:"ご予約の電話番号の下 4 桁です。エントランスの鍵と同じ番号で、チェックアウトまでこのページを使えます。",go:"入る",nm:"お名前（ご予約のお名前）",need:"同じ番号のご予約があります。お名前も入力してください。",bad:"番号が違います。もう一度お確かめください。",lock:"しばらく入力できません。{M} 分後にもう一度お試しください。",no:"いま有効なご予約が見つかりません。",net:"通信できませんでした。もう一度お試しください。",n:"番号が分からないときは、スタッフにお尋ねください。"},
en:{t:"Enter your 4-digit code",s:"It is the last 4 digits of the phone number on your booking — the same code as the entrance key. You can use this page until check-out.",go:"Enter",nm:"Your name (as on the booking)",need:"Another booking has the same code. Please enter your name as well.",bad:"That code is not right. Please check and try again.",lock:"Too many tries. Please try again in {M} minutes.",no:"We could not find an active booking.",net:"Connection failed. Please try again.",n:"If you do not know your code, please ask our staff."},
zh:{t:"请输入 4 位数字",s:"即预订电话号码的后 4 位，与大门钥匙相同。退房前都可以使用此页面。",go:"进入",nm:"姓名（预订时的姓名）",need:"有相同号码的预订，请同时输入姓名。",bad:"号码不正确，请再确认一次。",lock:"暂时无法输入，请在 {M} 分钟后再试。",no:"没有找到有效的预订。",net:"连接失败，请再试一次。",n:"不知道号码时，请询问工作人员。"},
ko:{t:"4자리 번호를 입력하세요",s:"예약하신 전화번호의 마지막 4자리입니다. 현관 열쇠와 같은 번호이며, 체크아웃까지 이 페이지를 이용할 수 있습니다.",go:"들어가기",nm:"성함 (예약하신 이름)",need:"같은 번호의 예약이 있습니다. 성함도 입력해 주세요.",bad:"번호가 맞지 않습니다. 다시 확인해 주세요.",lock:"잠시 입력할 수 없습니다. {M}분 후에 다시 시도해 주세요.",no:"유효한 예약을 찾을 수 없습니다.",net:"연결에 실패했습니다. 다시 시도해 주세요.",n:"번호를 모르시면 직원에게 문의해 주세요."}};
let L=(()=>{try{const q=new URLSearchParams(location.search).get("lang");if(q&&T[q])return q}catch(e){}const n=(navigator.language||"en").toLowerCase();return n.startsWith("ja")?"ja":n.startsWith("zh")?"zh":n.startsWith("ko")?"ko":"en"})();
const $=id=>document.getElementById(id);let busy=false;
/* 4 桁が合ったら、コンシェルジュの前に短いホログラム (約 11 秒・1 回だけ。public/holo/intro.html)。
   入力している間に先に読み込み、指が触れたときに音の準備 (iPhone は指で触れないと音が出せない) */
const IJ=${JSON.stringify(INTRO_JS)},IP=${JSON.stringify(INTRO_PAGE)};let pre=false;
function warm(){if(!pre){pre=true;try{fetch(IJ).catch(()=>{});fetch(IP).catch(()=>{})}catch(e){}}try{if(!window.__cnAC){const C=window.AudioContext||window.webkitAudioContext;if(C)window.__cnAC=new C()}if(window.__cnAC&&window.__cnAC.state!=="running")window.__cnAC.resume()}catch(e){}}
["touchend","click","keydown","focusin"].forEach(ev=>document.addEventListener(ev,warm,{passive:true}));
function intro(x){return new Promise(ok=>{let rm=false;try{rm=matchMedia("(prefers-reduced-motion: reduce)").matches}catch(e){}if(!x||!x.room||rm)return ok();
 const f=document.createElement("iframe");f.src=(x.page==="/holo/intro2.html"?x.page:IP)+"?room="+encodeURIComponent(x.room)+"&lang="+L;f.title="Crane Nest";f.setAttribute("allow","autoplay");f.style.cssText="position:fixed;inset:0;width:100%;height:100%;border:0;z-index:9;background:#02060c";
 let done=false,ready=false;const fin=()=>{if(done)return;done=true;window.removeEventListener("message",on);ok()};
 const on=e=>{if(e.origin!==location.origin||e.source!==f.contentWindow||!e.data||e.data.intro!==1)return;if(e.data.ready){ready=true;try{f.contentWindow.postMessage({intro:1,name:x.name||""},location.origin)}catch(_){}}if(e.data.end)fin()};
 window.addEventListener("message",on);document.body.appendChild(f);setTimeout(()=>{if(!ready)fin()},4500);setTimeout(fin,17000)})}
function draw(){const t=T[L];document.documentElement.lang=L==="zh"?"zh-CN":L;$("t").textContent=t.t;$("s").textContent=t.s;$("go").textContent=t.go;$("n").textContent=t.n;$("nm").placeholder=t.nm;$("rm").textContent=A.roomKanji||"";document.querySelectorAll("[data-l]").forEach(b=>b.classList.toggle("on",b.dataset.l===L))}
document.querySelectorAll("[data-l]").forEach(b=>b.onclick=()=>{L=b.dataset.l;draw()});
async function send(){const pin=$("pin").value.replace(/\\D/g,""),t=T[L];if(pin.length<4||busy)return;busy=true;$("go").disabled=true;$("er").textContent="";
 const name=$("nm").value.trim();let r=null,j=null;
 try{r=A.entranceSlug?await fetch("/api/key/"+encodeURIComponent(A.entranceSlug)+"/verify",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({digits:pin,name})})
  :await fetch("/api/room/"+encodeURIComponent(A.roomSlug||"")+"/auth",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({pin,name})});j=await r.json().catch(()=>null)}catch(e){}
 if(r&&r.ok&&j&&j.ok){try{$("pin").blur()}catch(e){}await intro(j.intro);location.reload();return}
 busy=false;$("go").disabled=false;
 if(!r){$("er").textContent=t.net;return}
 if(r.status===429){$("er").textContent=t.lock.replace("{M}",(j&&j.retryAfterMin)||10);return}
 if(r.status===409||(j&&j.needName)){$("nm").style.display="block";$("er").textContent=t.need;$("nm").focus();return}
 if(r.status===403||r.status===404){$("er").textContent=t.no;return}
 $("er").textContent=t.bad;$("pin").value="";$("pin").focus()}
$("go").onclick=send;$("pin").addEventListener("input",()=>{const v=$("pin").value.replace(/\\D/g,"").slice(0,4);$("pin").value=v;if(v.length===4&&$("nm").style.display!=="block")send()});
$("pin").addEventListener("keydown",e=>{if(e.key==="Enter")send()});$("nm").addEventListener("keydown",e=>{if(e.key==="Enter")send()});
draw();
</script></body></html>`;
}
