"use server";

import { revalidatePath } from "next/cache";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { requireAdmin } from "@/lib/adminAuth";
import { runIcalSync } from "@/lib/syncIcal";
import { viewValue } from "@/lib/roomViewCore";
import { notifySignBack } from "@/lib/swapNotify";
import { isMissingColumn } from "@/lib/stayTimes";

/**
 * Airbnb iCal を今すぐ手動同期 (Cronを待たずに新規予約を取り込む)。
 * 追加/更新/キャンセル件数の合計を返す。
 */
export async function syncNow(): Promise<{ ok: boolean; added: number; updated: number; cancelled: number; error?: string }> {
  requireAdmin();
  try {
    const { summary } = await runIcalSync();
    const total = Object.values(summary).reduce(
      (a, s) => ({ added: a.added + s.added, updated: a.updated + s.updated, cancelled: a.cancelled + s.cancelled }),
      { added: 0, updated: 0, cancelled: 0 }
    );
    revalidatePath("/admin");
    return { ok: true, ...total };
  } catch (e: any) {
    return { ok: false, added: 0, updated: 0, cancelled: 0, error: e?.message || "SYNC_FAILED" };
  }
}

/** datetime-local (JST入力) を ISO(UTC) へ。例 "2026-06-20T15:00" */
function jstLocalToIso(v: string): string {
  return new Date(`${v}:00+09:00`).toISOString();
}

function randomPin(): string {
  return String(Math.floor(Math.random() * 10000)).padStart(4, "0");
}

/** 手動予約を追加。PINを発行 (指定が無ければランダム4桁)。 */
export async function addReservation(formData: FormData) {
  requireAdmin();

  const room_id = String(formData.get("room_id") || "");
  const checkInRaw = String(formData.get("check_in") || "");
  const checkOutRaw = String(formData.get("check_out") || "");
  const guest_name = String(formData.get("guest_name") || "") || null;
  const guest_lang = String(formData.get("guest_lang") || "en");
  const pinRaw = String(formData.get("unlock_pin") || "").replace(/\D/g, "");
  // ✿ スペシャルゲスト (ブルーム) と便名 (お迎えの到着確認・到着演出に使う)。どちらも任意
  const special = formData.get("special") === "on";
  const flightNo = String(formData.get("flight_no") || "").replace(/\s+/g, "").toUpperCase().slice(0, 12) || null;

  if (!room_id || !checkInRaw || !checkOutRaw) throw new Error("MISSING_FIELDS");

  const check_in = jstLocalToIso(checkInRaw);
  const check_out = jstLocalToIso(checkOutRaw);
  if (new Date(check_out) <= new Date(check_in)) throw new Error("BAD_RANGE");

  const unlock_pin = pinRaw.length >= 4 ? pinRaw.slice(0, 6) : randomPin();

  const row: Record<string, unknown> = {
    room_id, source: "manual", check_in, check_out, guest_name, guest_lang,
    status: "active", unlock_pin,
  };
  if (flightNo) row.flight_no = flightNo;
  if (special) row.special_theme = "bloom";
  let { error } = await supabaseAdmin.from("reservations").insert(row);
  // 列がまだ無い (SQL 未実行) ときは、その項目を外して入れ直す (予約そのものは必ず入れる)
  if (error && special) { delete row.special_theme; ({ error } = await supabaseAdmin.from("reservations").insert(row)); }
  if (error && flightNo) { delete row.flight_no; ({ error } = await supabaseAdmin.from("reservations").insert(row)); }
  if (error) throw new Error("INSERT_FAILED");

  revalidatePath("/admin");
}

/** 予約をキャンセル (無効化)。 */
export async function cancelReservation(formData: FormData) {
  requireAdmin();
  const id = String(formData.get("id") || "");
  if (!id) return;
  await supabaseAdmin.from("reservations").update({ status: "cancelled" }).eq("id", id);
  revalidatePath("/admin");
}

/** 部屋の表示名を変更 (slugは固定なのでQR・URLはそのまま使える)。 */
export async function renameRoom(formData: FormData) {
  requireAdmin();
  const room_id = String(formData.get("room_id") || "");
  const display_name = String(formData.get("display_name") || "").trim();
  if (!room_id || !display_name) return;
  await supabaseAdmin.from("rooms").update({ display_name }).eq("id", room_id);
  revalidatePath("/admin");
}

/** 新しい部屋を追加。slugはURL/QRに使う安定キー (小文字英数とハイフンのみ)。 */
export async function addRoom(formData: FormData) {
  requireAdmin();
  const display_name = String(formData.get("display_name") || "").trim();
  const slug = String(formData.get("slug") || "")
    .trim().toLowerCase()
    .replace(/\s+/g, "-")
    .replace(/[^a-z0-9-]/g, "")
    .replace(/^-+|-+$/g, "");
  const airbnb_ical_url = String(formData.get("airbnb_ical_url") || "").trim() || null;
  const building = String(formData.get("building") || "").trim() || "Crane Nest";
  if (!display_name || !slug) throw new Error("MISSING_FIELDS");

  const { error } = await supabaseAdmin.from("rooms").insert({
    slug, display_name, building, airbnb_ical_url, is_active: true,
  });
  if (error) throw new Error(error.code === "23505" ? "SLUG_EXISTS: 同じslugの部屋があります" : error.message);
  revalidatePath("/admin");
}

/** 部屋にSwitchBotデバイス(エアコン/照明/ギャラクシー)を割り当て。 */
export async function assignDevices(formData: FormData) {
  requireAdmin();
  const room_id = String(formData.get("room_id") || "");
  if (!room_id) return;
  const ac = String(formData.get("ac") || "") || null;
  const light = String(formData.get("light") || "") || null;
  const galaxy = String(formData.get("galaxy") || "") || null;
  const nest = String(formData.get("nest") || "") || null;
  const wafu = String(formData.get("wafu") || "") || null;
  await supabaseAdmin
    .from("rooms")
    .update({
      switchbot_ac_device_id: ac,
      switchbot_light_device_id: light,
      switchbot_galaxy_device_id: galaxy,
      switchbot_nest_device_id: nest,
      switchbot_wafu_device_id: wafu,
    })
    .eq("id", room_id);
  revalidatePath("/admin");
}

/** エアコンの暖房・冷房の登録 (DIY のボタン名・温度・つけ方)。migration_ac_climate.sql が必要 */
export async function saveAcClimate(formData: FormData) {
  requireAdmin();
  const room_id = String(formData.get("room_id") || "");
  if (!room_id) return;
  const s = (k: string) => String(formData.get(k) || "").trim().slice(0, 40) || null;
  const n = (k: string, d: number) => { const v = Math.round(Number(formData.get(k))); return Number.isFinite(v) && v >= 16 && v <= 30 ? v : d; };
  const policy = ["auto", "cool", "heat", "power"].includes(String(formData.get("policy"))) ? String(formData.get("policy")) : "auto";
  const { error } = await supabaseAdmin.from("rooms").update({
    ac_policy: policy, ac_cool_cmd: s("cool_cmd"), ac_heat_cmd: s("heat_cmd"), ac_off_cmd: s("off_cmd"),
    ac_cool_temp: n("cool_temp", 26), ac_heat_temp: n("heat_temp", 23),
  }).eq("id", room_id);
  // 冷房用・暖房用のエアコン (別の機器として登録している場合)。migration_ac_devices.sql が必要
  if (!error) {
    const d = (k: string) => String(formData.get(k) || "").trim().slice(0, 80) || null;
    const { error: e2 } = await supabaseAdmin.from("rooms").update({ ac_cool_device_id: d("cool_dev"), ac_heat_device_id: d("heat_dev") }).eq("id", room_id);
    if (e2) throw new Error("migration_ac_devices.sql を実行してください: " + e2.message);
  }
  if (error) throw new Error("migration_ac_climate.sql を実行してください: " + error.message);
  revalidatePath("/admin");
}

/**
 * 予約を別の部屋へ「割り当て（寄せ）」。実際に泊まる物理部屋を上書きする。
 * 空文字なら解除（元の予約どおり）。看板の付け替え運用に対応。
 */
export async function assignReservation(formData: FormData) {
  requireAdmin();
  const id = String(formData.get("id") || "");
  const target = String(formData.get("assigned_room_id") || "").trim();
  if (!id) return;
  await supabaseAdmin
    .from("reservations")
    .update({ assigned_room_id: target || null })
    .eq("id", id);
  revalidatePath("/admin");
}

/**
 * お部屋の振替 (管理画面の「部屋を変える」)。
 *   room = 泊まる部屋 (空 = 元の予約の部屋に戻す) / view = "booked" (予約の部屋として案内・看板を付け替える) か "" / notice = "1" でお知らせカード
 *   鍵・機器・建物・送迎は、泊まる部屋 (assigned_room_id) で動く (今までの割り当てと同じ)
 */
export async function swapRoom(formData: FormData): Promise<{ ok: boolean; error?: string }> {
  requireAdmin();
  const id = String(formData.get("id") || "");
  const room = String(formData.get("room") || "").trim();
  if (!id) return { ok: false, error: "NO_ID" };
  const { data: r } = await supabaseAdmin.from("reservations").select("id, room_id, assigned_room_id, check_in, check_out").eq("id", id).maybeSingle();
  if (!r) return { ok: false, error: "NO_RES" };
  const to = room && room !== String(r.room_id) ? room : null; // 元の部屋を選んだら、振替なし
  // 移す先 (元の部屋に戻すときは元の部屋) に、日にちが重なるほかの予約がないか (画面が古いままでも二重にならないように)
  const dest = to || String(r.room_id);
  {
    const { data: others } = await supabaseAdmin.from("reservations").select("id, guest_name, entrance_name").neq("id", id).neq("status", "cancelled")
      .lt("check_in", r.check_out).gt("check_out", r.check_in)
      .or(`assigned_room_id.eq.${dest},and(assigned_room_id.is.null,room_id.eq.${dest})`);
    const o = ((others ?? []) as any[])[0];
    if (o) return { ok: false, error: `その部屋には日にちが重なる予約があります（${o.entrance_name || o.guest_name || "ゲスト"}）` };
  }
  const view = to ? viewValue(String(formData.get("view") || "") === "booked", String(formData.get("notice") || "") === "1") : null;
  let { error } = await supabaseAdmin.from("reservations").update({ assigned_room_id: to, assigned_view: view }).eq("id", id);
  if (error && isMissingColumn(error)) ({ error } = await supabaseAdmin.from("reservations").update({ assigned_room_id: to }).eq("id", id)); // SQL 未実行: 部屋だけ
  // 走っている送迎があれば、車内の部屋 (準備・操作する部屋) も新しい部屋に (元の部屋のお客さんの機器を動かさないように)
  if (!error) await supabaseAdmin.from("cabin_trips").update({ room_id: dest }).eq("reservation_id", id).eq("status", "active").then(() => null, () => null);
  // 前の振替先に看板を付けていたら、戻すお知らせ (取り消し・別の部屋への変更)
  if (!error && r.assigned_room_id && String(r.assigned_room_id) !== String(r.room_id) && String(r.assigned_room_id) !== String(to || "")) await notifySignBack(id, String(r.assigned_room_id), String(r.room_id));
  revalidatePath("/admin");
  return error ? { ok: false, error: error.message } : { ok: true };
}

/** 部屋のジオフェンス(座標・半径)を更新。空欄で解除。 */
export async function updateGeofence(formData: FormData) {
  requireAdmin();
  const room_id = String(formData.get("room_id") || "");
  if (!room_id) return;
  const latRaw = String(formData.get("lat") || "").trim();
  const lngRaw = String(formData.get("lng") || "").trim();
  const radRaw = String(formData.get("radius") || "").trim();
  const lat = latRaw ? Number(latRaw) : null;
  const lng = lngRaw ? Number(lngRaw) : null;
  // 位置制限ON/OFF。OFFなら半径0(=制限なし)で保存し、座標は天気用に残す。
  const on = String(formData.get("geofence_on") || "") === "on";
  const geofence_radius_m = on
    ? (radRaw ? Math.max(20, Math.round(Number(radRaw))) : 150)
    : 0;
  await supabaseAdmin
    .from("rooms")
    .update({
      lat: Number.isFinite(lat as number) ? lat : null,
      lng: Number.isFinite(lng as number) ? lng : null,
      geofence_radius_m,
    })
    .eq("id", room_id);
  revalidatePath("/admin");
}

/** 部屋のアート画像URLを更新。 */
export async function updateRoomImage(formData: FormData) {
  requireAdmin();
  const room_id = String(formData.get("room_id") || "");
  if (!room_id) return;
  const image_url = String(formData.get("image_url") || "").trim() || null;
  await supabaseAdmin.from("rooms").update({ image_url }).eq("id", room_id);
  revalidatePath("/admin");
}

/**
 * 部屋アートをファイルからアップロード。
 * Supabase Storage の公開バケット "room-art" に保存し、公開URLを rooms.image_url に保存。
 */
export async function uploadRoomImage(formData: FormData) {
  requireAdmin();
  const room_id = String(formData.get("room_id") || "");
  const file = formData.get("image") as File | null;
  if (!room_id || !file || file.size === 0) return;
  const isImage = file.type.startsWith("image/");
  const isVideo = file.type.startsWith("video/");
  if (!isImage && !isVideo) throw new Error("NOT_MEDIA");
  // Vercelのリクエスト上限(4.5MB)を超えるとアップロード自体が失敗するため4MBに制限。
  // 大きい動画は外部URLを画像URL欄に貼って使う運用とする。
  if (file.size > 4 * 1024 * 1024) throw new Error("FILE_TOO_LARGE");

  const extRaw = (file.name.split(".").pop() || (isVideo ? "mp4" : "jpg")).toLowerCase();
  const okExt = isVideo ? /^(mp4|webm|mov|m4v|ogv)$/ : /^(jpg|jpeg|png|webp|gif|avif)$/;
  const ext = okExt.test(extRaw) ? extRaw : (isVideo ? "mp4" : "jpg");
  const path = `${room_id}/${Date.now()}.${ext}`;
  const bytes = new Uint8Array(await file.arrayBuffer());

  const { error } = await supabaseAdmin.storage
    .from("room-art")
    .upload(path, bytes, { contentType: file.type, upsert: true });
  if (error) throw new Error("UPLOAD_FAILED: " + error.message);

  const { data } = supabaseAdmin.storage.from("room-art").getPublicUrl(path);
  await supabaseAdmin.from("rooms").update({ image_url: data.publicUrl }).eq("id", room_id);
  revalidatePath("/admin");
}

/** PINを再発行 (現在のPINを無効化して4桁を作り直す)。 */
export async function regeneratePin(formData: FormData) {
  requireAdmin();
  const id = String(formData.get("id") || "");
  if (!id) return;
  await supabaseAdmin.from("reservations").update({ unlock_pin: randomPin() }).eq("id", id);
  revalidatePath("/admin");
}

/** ✿ スペシャルゲストの ON / OFF (theme: "bloom" / 空 = OFF)。migration_special_guest.sql が必要 */
export async function setSpecialGuest(formData: FormData) {
  requireAdmin();
  const id = String(formData.get("id") || "");
  const theme = String(formData.get("theme") || "");
  if (!id) return;
  await supabaseAdmin.from("reservations").update({ special_theme: theme === "bloom" ? "bloom" : null }).eq("id", id);
  revalidatePath("/admin");
}

/** 任意のPINを手動設定 (Airbnbのおすすめコード等に合わせる)。 */
export async function setPin(formData: FormData) {
  requireAdmin();
  const id = String(formData.get("id") || "");
  const pin = String(formData.get("pin") || "").replace(/\D/g, "").slice(0, 6);
  if (!id || pin.length < 4) return;
  await supabaseAdmin.from("reservations").update({ unlock_pin: pin }).eq("id", id);
  revalidatePath("/admin");
}

/** ハイテクUI の起動の声を切り替え (astralis / jarvis)。migration_boot_voice.sql が必要。 */
export async function setBootVoice(voice: string): Promise<{ ok: boolean; error?: string }> {
  requireAdmin();
  const v = voice === "jarvis" ? "jarvis" : "astralis";
  const { error } = await supabaseAdmin.from("app_settings").upsert({ id: 1, boot_voice: v, updated_at: new Date().toISOString() });
  if (error) return { ok: false, error: "SQL_NEEDED" };
  revalidatePath("/admin");
  return { ok: true };
}

/** お父さんの送迎画面のデザイン (hybrid / bike)。migration_driver.sql が必要 */
export async function setDriverDesign(design: string): Promise<{ ok: boolean; error?: string }> {
  requireAdmin();
  const v = design === "bike" ? "bike" : "hybrid";
  const { error } = await supabaseAdmin.from("app_settings").upsert({ id: 1, driver_design: v, updated_at: new Date().toISOString() });
  if (error) return { ok: false, error: "SQL_NEEDED" };
  revalidatePath("/admin");
  revalidatePath("/driver");
  return { ok: true };
}

/* ---------------- スマホへのお知らせ (WxPusher) ---------------- */
/** 送り先の一覧と、WxPusher のアプリのトークンが入っているか (トークンそのものは返さない) */
export async function getNotifyConfig() {
  requireAdmin();
  const { getNotifySettings } = await import("@/lib/notifyRecipients");
  const s = await getNotifySettings(true);
  return { ...s, tokenSet: !!process.env.WXPUSHER_APP_TOKEN, envUids: !!process.env.WXPUSHER_UIDS, siteSet: !!process.env.VERCEL_PROJECT_PRODUCTION_URL };
}
export async function saveNotifyConfig(recipients: import("@/lib/notifyRecipients").Recipient[], tripMin: number) {
  requireAdmin();
  const { saveNotifySettings } = await import("@/lib/notifyRecipients");
  return saveNotifySettings(recipients, tripMin);
}
/** 1 人にテスト送信 (kind: trip = 送迎の見本 / plain = ふつうのテスト) */
export async function testNotify(uid: string, kind: "trip" | "plain", lang: "ja" | "zh"): Promise<{ ok: boolean; error?: string }> {
  requireAdmin();
  if (!/^UID_[A-Za-z0-9]+$/.test(uid)) return { ok: false, error: "UID の形がちがいます（UID_ で始まります）" };
  const { sendWxPusher } = await import("@/lib/wxpusher");
  const h = process.env.VERCEL_PROJECT_PRODUCTION_URL, url = kind === "trip" && h ? `https://${h.replace(/^https?:\/\//, "")}/driver/go` : undefined;
  const zh = lang === "zh";
  const title = kind === "trip" ? (zh ? "🚗 接机/接站 15:30 · 夏 · りんくうタウン駅 5番出口（测试）" : "🚗 お迎え 15:30 · 夏 · りんくうタウン駅 5番出口（テスト）") : (zh ? "✅ Crane Nest 通知测试" : "✅ Crane Nest お知らせのテスト");
  const body = kind === "trip"
    ? (zh ? ["时间：15:30", "地点：りんくうタウン駅 5番出口", "房间：夏", "客人：WANG XIAOMING", "", "点开即可打开接送页面"] : ["時刻：15:30", "場所：りんくうタウン駅 5番出口", "部屋：夏", "ゲスト：WANG XIAOMING", "", "押すと送迎画面が開きます"])
    : [zh ? "收到这条消息，就说明通知设置成功了。" : "これが届いていれば、お知らせの設定はできています。"];
  return sendWxPusher({ title, content: [title, "", ...body].join("\n"), uids: uid, url });
}
