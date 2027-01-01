import { ROOM_MOTIF_JS } from "@/lib/gateMotif";
import { GATE_WELCOME_JS } from "@/lib/gateWelcome";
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
import { gateHead, gateFrame, ensoHtml, ENSO_JS, PIN_HTML, PIN_JS, ICON_PHONE, PRIV_HTML, PRIV_CSS, PRIV_JS } from "@/lib/gateUi";

export interface GuideCodes { ent: string | null; room: string | null }
/** チェックアウトのボタン用 (このゲストの予約の、実際のチェックアウト時刻と、済んでいればその時刻) */
export interface GuideCheckout { checkOut: string; done: string | null }
/** 確認済みのゲスト (専用 URL の発行用) */
export interface GuideGuest { rid: string; roomSlug: string; checkOut: string }
export type GuideAccess =
  | { ok: true; codes: GuideCodes | null; co?: GuideCheckout | null; guest?: GuideGuest | null }
  | { ok: false; redirect: string }
  | { ok: false; redirect?: undefined; entranceSlug: string | null; roomSlug: string | null; roomKanji: string | null; alt?: string[] };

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
  // 共用のページ (ロビー・車の中のカード) は、どちらの棟のゲストでも: 確認済みの棟があればそちら
  const entOk = !hit ? ents.find((e) => cookies().get(entranceCookieName(e.slug))?.value) ?? null : null;
  const ent = entOk ?? ents.find((e) => (e.building || "Crane Nest") === building) ?? ents[0] ?? null;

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
  return { ok: false, entranceSlug: ent?.slug ?? null, roomSlug: hit ? String(hit.raw.slug) : null, roomKanji: hit?.c.kanji ?? null, alt: hit ? [] : ents.map((e) => String(e.slug)).filter((x) => x !== ent?.slug) };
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
export function gateHtml(a: { entranceSlug: string | null; roomSlug: string | null; roomKanji: string | null; roomEn?: string | null; alt?: string[] }): string {
  const D = JSON.stringify(a).replace(/</g, "\\u003c");
  /* 和紙・墨・金の 4 桁の画面 (lib/gateUi.ts)。円相の中は部屋の一文字 (エントランスは「鶴」) */
  return `${gateHead("CRANE NEST · Concierge")}${gateFrame("", "")}<main>
<div class="lg"><button data-l="en">EN</button><button data-l="zh">中文</button><button data-l="ko">한국어</button><button data-l="ja">日本語</button></div>
<div class="hd mn"><span>CRANE NEST · <b>CONCIERGE</b></span><span>AUTH · JST <b id="tm"></b></span></div>
${ensoHtml(a.roomKanji || "鶴", a.roomEn ? String(a.roomEn).toUpperCase() : a.roomKanji ? "" : "CRANE NEST")}
<h1 class="mi" id="t"></h1><p class="sb" id="s"></p>
${PIN_HTML}<input id="nm" autocomplete="name">
<button class="btn" id="go" disabled><span class="sq"><i></i></span><span id="gt"></span></button><div id="er"></div><style>${PRIV_CSS}</style>${PRIV_HTML}<div class="ft"><span id="n"></span><span class="mn">CRANE NEST · IZUMISANO · N34.40° E135.31°</span></div></main>
<script>${ENSO_JS}${PIN_JS}</script>
<script>
const A=${D};
const T={ja:{t:"ご予約の 4 桁を入力",ok:"確認しました",s:"ご予約の電話番号の下 4 桁です。エントランスの鍵と同じ番号で、チェックアウトまでこのページを使えます。",go:"入る",nm:"お名前（ご予約のお名前）",need:"同じ番号のご予約があります。お名前も入力してください。",bad:"番号が違います。もう一度お確かめください。",lock:"このスマホはしばらく入力できません。{M} 分後にもう一度お試しください。お急ぎのときはスタッフにお知らせください。",no:"いま有効なご予約が見つかりません。",net:"通信できませんでした。もう一度お試しください。",n:"番号が分からないときは、スタッフにお尋ねください。"},
en:{t:"Enter your 4-digit code",ok:"Verified",s:"It is the last 4 digits of the phone number on your booking — the same code as the entrance key. You can use this page until check-out.",go:"Enter",nm:"Your name (as on the booking)",need:"Another booking has the same code. Please enter your name as well.",bad:"That code is not right. Please check and try again.",lock:"Too many tries on this phone. Please try again in {M} minutes, or contact our staff if urgent.",no:"We could not find an active booking.",net:"Connection failed. Please try again.",n:"If you do not know your code, please ask our staff."},
zh:{t:"请输入 4 位数字",ok:"已确认",s:"即预订电话号码的后 4 位，与大门钥匙相同。退房前都可以使用此页面。",go:"进入",nm:"姓名（预订时的姓名）",need:"有相同号码的预订，请同时输入姓名。",bad:"号码不正确，请再确认一次。",lock:"这部手机暂时无法输入，请在 {M} 分钟后再试。如有急事，请联系工作人员。",no:"没有找到有效的预订。",net:"连接失败，请再试一次。",n:"不知道号码时，请询问工作人员。"},
ko:{t:"4자리 번호를 입력하세요",ok:"확인되었습니다",s:"예약하신 전화번호의 마지막 4자리입니다. 현관 열쇠와 같은 번호이며, 체크아웃까지 이 페이지를 이용할 수 있습니다.",go:"들어가기",nm:"성함 (예약하신 이름)",need:"같은 번호의 예약이 있습니다. 성함도 입력해 주세요.",bad:"번호가 맞지 않습니다. 다시 확인해 주세요.",lock:"이 휴대폰은 잠시 입력할 수 없습니다. {M}분 후에 다시 시도하시거나, 급하시면 직원에게 알려 주세요.",no:"유효한 예약을 찾을 수 없습니다.",net:"연결에 실패했습니다. 다시 시도해 주세요.",n:"번호를 모르시면 직원에게 문의해 주세요."}};
let L=(()=>{try{const q=new URLSearchParams(location.search).get("lang");if(q&&T[q])return q}catch(e){}const n=(navigator.language||"en").toLowerCase();return n.startsWith("ja")?"ja":n.startsWith("zh")?"zh":n.startsWith("ko")?"ko":"en"})();
const $=id=>document.getElementById(id);let busy=false;
/* 4 桁が合ったら、コンシェルジュの前に短いホログラム (約 11 秒・1 回だけ。public/holo/intro.html)。
   入力している間に先に読み込み、指が触れたときに音の準備 (iPhone は指で触れないと音が出せない) */
const IJ=${JSON.stringify(INTRO_JS)},IP=${JSON.stringify(INTRO_PAGE)};let pre=false;
function warm(){if(!pre){pre=true;try{fetch(IJ).catch(()=>{});fetch(IP).catch(()=>{})}catch(e){}}try{if(!window.__cnAC){const C=window.AudioContext||window.webkitAudioContext;if(C)window.__cnAC=new C()}if(window.__cnAC&&window.__cnAC.state!=="running")window.__cnAC.resume()}catch(e){}}
["touchend","click","keydown","focusin"].forEach(ev=>document.addEventListener(ev,warm,{passive:true}));
function intro(x){return new Promise(ok=>{let rm=false;try{rm=matchMedia("(prefers-reduced-motion: reduce)").matches}catch(e){}if(!x||!x.room||rm)return ok();
 const f=document.createElement("iframe");f.src=(x.page==="/holo/intro2.html"?x.page:IP)+"?room="+encodeURIComponent(x.room)+(x.as?"&as="+encodeURIComponent(x.as):"")+"&lang="+L;f.title="Crane Nest";f.setAttribute("allow","autoplay");f.style.cssText="position:fixed;inset:0;width:100%;height:100%;border:0;z-index:9;background:#02060c";
 let done=false,ready=false;const fin=()=>{if(done)return;done=true;window.removeEventListener("message",on);ok()};
 const on=e=>{if(e.origin!==location.origin||e.source!==f.contentWindow||!e.data||e.data.intro!==1)return;if(e.data.ready){ready=true;try{f.contentWindow.postMessage({intro:1,name:x.name||""},location.origin)}catch(_){}}if(e.data.end)fin()};
 window.addEventListener("message",on);document.body.appendChild(f);setTimeout(()=>{if(!ready)fin()},4500);setTimeout(fin,17000)})}
function draw(){const t=T[L];document.documentElement.lang=L==="zh"?"zh-CN":L;$("t").textContent=t.t;$("s").textContent=t.s;if(!$("go").classList.contains("ok"))$("gt").textContent=t.go;$("n").textContent=t.n;$("nm").placeholder=t.nm;document.querySelectorAll("[data-l]").forEach(b=>b.classList.toggle("on",b.dataset.l===L))}
document.querySelectorAll("[data-l]").forEach(b=>b.onclick=()=>{L=b.dataset.l;draw()});
/* 4 桁が合ったら (車の中でも)、このスマホをお部屋の鍵として登録するか聞く。登録しても、ここではドアは開けない */
const RT={ja:{rg:"鍵の登録",rq:"このスマホを<br>「@K@」の鍵にしますか？",rp:"登録しておくと、到着したら玄関とお部屋のシールにスマホをタッチするだけで開きます。登録できるのはこのお部屋だけで、チェックアウトで自動的に消えます。",r1:"このスマホを登録",r1s:"着いたらタッチするだけで開く",r0:"あとで（お部屋の前でも登録できます）",wait:"登録しています…",ok:"登録しました",oks:"到着したら、玄関とお部屋のシールにタッチしてください。",ng:"登録できませんでした。お部屋の前でもう一度お試しください。",pv:"※ プライベートブラウズ（シークレットモード）では登録が保存されません。ふつうのタブで開いてください。"},
en:{rg:"REGISTER",rq:"Use this phone as<br>the key for “@K@”?",rp:"Once registered, just tap your phone on the entrance and room stickers when you arrive. Only for this room, and it ends automatically at check-out.",r1:"Register this phone",r1s:"Just tap to open on arrival",r0:"Later (you can also register at your door)",wait:"Registering…",ok:"Registered",oks:"When you arrive, just tap the entrance and room stickers.",ng:"Could not register. Please try again at your door.",pv:"Note: registration isn't saved in Private Browsing. Please use a normal tab."},
zh:{rg:"钥匙登记",rq:"要把这部手机设为<br>「@K@」的钥匙吗？",rp:"登记后，到达时只要用手机碰一下大门和房间的贴纸就能开门。只限这个房间，退房后自动失效。",r1:"登记这部手机",r1s:"到达后碰一下就能开门",r0:"稍后（也可以在房门前登记）",wait:"正在登记…",ok:"登记完成",oks:"到达后，用手机碰一下大门和房间的贴纸即可。",ng:"登记失败，请在房门前再试一次。",pv:"※ 无痕浏览（隐私模式）下无法保存登记，请在普通标签页中打开。"},
ko:{rg:"열쇠 등록",rq:"이 휴대폰을<br>「@K@」의 열쇠로 할까요?",rp:"등록해 두면 도착 후 현관과 객실 스티커에 휴대폰을 대기만 해도 열립니다. 이 객실만, 체크아웃 시 자동으로 해제됩니다.",r1:"이 휴대폰 등록",r1s:"도착하면 대기만 해도 열림",r0:"나중에 (객실 앞에서도 등록 가능)",wait:"등록 중…",ok:"등록되었습니다",oks:"도착하면 현관과 객실 스티커에 대 주세요.",ng:"등록하지 못했습니다. 객실 앞에서 다시 시도해 주세요.",pv:"※ 개인정보 보호 브라우징(시크릿 모드)에서는 등록이 저장되지 않습니다. 일반 탭에서 열어 주세요."}};
function regOffer(g){return new Promise(done=>{const t=RT[L]||RT.en,o=document.createElement("div");
 if(!document.getElementById("rkcss")){const st=document.createElement("style");st.id="rkcss";st.textContent=".rk-tap{position:relative;width:150px;height:150px;margin:22px auto 4px;display:grid;place-items:center}.rk-tap i{position:absolute;inset:0;border-radius:50%;border:1px solid rgba(184,146,79,.6);animation:rkw 2.4s ease-out infinite;opacity:0}.rk-tap i:nth-child(2){animation-delay:.8s}.rk-tap i:nth-child(3){animation-delay:1.6s}@keyframes rkw{0%{transform:scale(.45);opacity:.9}100%{transform:scale(1.15);opacity:0}}.rk-ph{width:58px;height:58px;color:#1d1814;animation:rkp 2.4s ease-in-out infinite}.rk-ph svg{width:100%;height:100%}@keyframes rkp{0%,100%{transform:translateY(0) rotate(-8deg)}50%{transform:translateY(-6px) rotate(-8deg)}}.rk-k{position:absolute;right:4px;bottom:6px;font-size:32px;color:rgba(29,24,20,.2)}.rk-er{min-height:20px;margin-top:8px;font-size:13px;color:#a93226;text-align:center}.rk-pv{margin:10px 0 0;font-size:11px;line-height:1.6;color:#8c7c68}.rk-ok .rk-ph{color:#a93226;animation:none}.rk-ok .rk-tap i{border-color:rgba(169,50,38,.5)}";document.head.appendChild(st)}
 o.style.cssText="position:fixed;inset:0;z-index:20;overflow:auto;background:#f4efe4;opacity:0;transition:opacity .45s";
 o.innerHTML='<div class="fr"></div><main><div class="hd mn"><span>CRANE NEST · <b>ROOM KEY</b></span><span></span></div>'+
  '<div class="rk-tap"><i></i><i></i><i></i><span class="rk-ph">'+${JSON.stringify(ICON_PHONE)}+'</span><b class="mi rk-k"></b></div>'+
  '<div class="cd"><div class="cs"><span></span>REGISTER</div><div class="ct mi"></div><p class="cp"></p>'+
  '<button class="op pri" id="rk1"><span class="ic">'+${JSON.stringify(ICON_PHONE)}+'</span><span><b></b><small></small></span></button>'+
  '<button class="op lt" id="rk0"><span></span></button><div class="rk-er"></div><p class="rk-pv"></p></div></main>';
 const q=s=>o.querySelector(s);q(".rk-k").textContent=g.k||"";q(".cs span").textContent=t.rg;q(".ct").innerHTML=t.rq.replace("@K@",String(g.k||"").replace(/[<>&]/g,""));q(".cp").textContent=t.rp;
 q(".rk-pv").textContent=t.pv;q("#rk1 b").textContent=t.r1;q("#rk1 small").textContent=t.r1s;q("#rk0 span").textContent=t.r0;
 document.body.appendChild(o);requestAnimationFrame(()=>requestAnimationFrame(()=>{o.style.opacity=1}));
 const end=ms=>setTimeout(()=>{o.style.opacity=0;setTimeout(done,450)},ms);
 q("#rk0").onclick=()=>end(0);
 q("#rk1").onclick=async()=>{q("#rk1").disabled=true;q("#rk0").disabled=true;q(".cp").textContent=t.wait;q(".rk-er").textContent="";let ok=false;
  try{const r=await fetch("/api/tap/"+encodeURIComponent(g.code)+"/register",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({fresh:g.fresh,mode:"device"})});const j=await r.json().catch(()=>null);ok=!!(r.ok&&j&&j.ok&&j.registered!==false)}catch(e){}
  if(!ok){q(".cp").textContent=t.rp;q(".rk-er").textContent=t.ng;q("#rk0").disabled=false;q("#rk0 span").textContent=t.r0;return}
  o.classList.add("rk-ok");q(".ct").textContent=t.ok;q(".cp").textContent=t.oks;q("#rk1").style.display="none";q("#rk0").style.display="none";end(2600)}})}
/* 同じ 4 桁で部屋が複数 (同じ人が 2 部屋予約など): このスマホで使うお部屋を選んでもらう */
const RM={ja:"ご予約が複数のお部屋にあります。このスマホで使うお部屋を選んでください。",en:"Your booking has more than one room. Choose the room for this phone.",zh:"您的预订有多个房间，请选择这部手机要用的房间。",ko:"예약하신 객실이 여러 개입니다. 이 휴대폰으로 사용할 객실을 선택해 주세요."};
function showRooms(rs){let box=$("rpick");if(!box){box=document.createElement("div");box.id="rpick";box.style.cssText="margin-top:14px;text-align:center";$("go").parentNode.insertBefore(box,$("go"))}
 $("er").textContent="";box.innerHTML='<p style="font-size:13px;color:#7a6c5b;line-height:1.7;margin:0 0 10px"></p><div style="display:flex;gap:10px;justify-content:center;flex-wrap:wrap"></div>';box.querySelector("p").textContent=RM[L]||RM.en;
 const row=box.querySelector("div");rs.forEach(x=>{const b=document.createElement("button");b.type="button";b.style.cssText="min-width:86px;height:86px;border:1px solid rgba(184,146,79,.7);background:#fffdf8;font:inherit;font-family:'Hiragino Mincho ProN','Noto Serif JP','Noto Serif SC',serif;font-size:38px;font-weight:700;color:#1d1814;box-shadow:inset 0 0 0 4px #fffdf8,inset 0 0 0 4.6px rgba(184,146,79,.35)";b.textContent=String(x.k||"").slice(0,4);b.onclick=()=>{window.__room=x.code;row.querySelectorAll("button").forEach(z=>{z.disabled=true;z.style.opacity=z===b?"1":".4"});send()};row.appendChild(b)})}
async function send(){const pin=window.__pin.val(),t=T[L];if(pin.length<4||busy)return;busy=true;$("go").disabled=true;$("er").textContent="";
 const name=$("nm").value.trim();let r=null,j=null;
 /* 共用のページ (ロビー・車の中のカード) は any: 鶴屋でも鶴屋 2 でも探す (サーバーで 1 回に) */
 if(A.entranceSlug){try{r=await fetch("/api/key/"+encodeURIComponent(A.entranceSlug)+"/verify",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({digits:pin,name,any:!!(A.alt&&A.alt.length),room:window.__room||undefined})});j=await r.json().catch(()=>null)}catch(e){}}
 else{try{r=await fetch("/api/room/"+encodeURIComponent(A.roomSlug||"")+"/auth",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({pin,name})});j=await r.json().catch(()=>null)}catch(e){}}
 if(r&&r.ok&&j&&j.ok){window.__pin.blur();window.__pin.ok();$("go").classList.add("ok");$("go").disabled=false;$("gt").textContent=t.ok;await new Promise(z=>setTimeout(z,900));const jy=j.guest&&window.__w2gate?await window.__w2gate(j.guest):false;if(!jy)await intro(j.intro);if(j.reg&&!j.reg.full)await regOffer(j.reg);location.reload();return}
 busy=false;$("go").disabled=false;
 if(!r){$("er").textContent=t.net;return}
 if(r.status===429){$("er").textContent=t.lock.replace("{M}",(j&&j.retryAfterMin)||10);return}
 if(j&&j.needRoom&&j.rooms&&j.rooms.length>1){showRooms(j.rooms);return}
 if(r.status===409||(j&&j.needName)){$("nm").classList.add("on");$("er").textContent=t.need;$("nm").focus();return}
 if(r.status===403||r.status===404){$("er").textContent=t.no;return}
 $("er").textContent=t.bad;window.__pin.bad();window.__pin.clear();window.__pin.focus()}
$("go").onclick=send;window.__pinInput=v=>{$("er").textContent="";if(v.length===4&&!$("nm").classList.contains("on"))send()};${PRIV_JS}
$("pin-i").addEventListener("keydown",e=>{if(e.key==="Enter")send()});$("nm").addEventListener("keydown",e=>{if(e.key==="Enter")send()});
draw();
</script><script>${ROOM_MOTIF_JS}</script><script>${GATE_WELCOME_JS}</script></body></html>`;
}
