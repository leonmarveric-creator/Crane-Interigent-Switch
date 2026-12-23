import { sendSesameCommand, SESAME_CMD } from "./sesame";
import { autoKind, AUTO_LABEL } from "@/lib/autoPower";
import { sendWxPusher } from "@/lib/wxpusher";
import {
  acTurnOn, acTurnOff, acSetAll, lightTurnOn, lightTurnOff, deviceTurnOn, deviceTurnOff,
  bulbSetBrightness, bulbSetColorTemperature, bulbSetColor, irCustomButton, deviceStatus, isIrDevice, type SwitchBotCreds,
} from "./switchbot";
import { acModeFor } from "./acClimate";
import { supabaseAdmin } from "./supabaseAdmin";
import { DREAM_FADE_START } from "./dreamFade";
import { HANA_START, HANA_STEPS, HANA_FIRST_MS, HANA_STEP_MS } from "./hanaAkari";

/** 応答を返したあとも処理を続ける (Vercel の waitUntil)。使えない環境では、その場で最後まで待つ */
async function runAfter(p: Promise<unknown>): Promise<void> {
  try {
    const ctx = (globalThis as any)[Symbol.for("@vercel/request-context")]?.get?.();
    if (ctx?.waitUntil) { ctx.waitUntil(p.catch(() => {})); return; }
  } catch { /* 下で待つ */ }
  await p.catch(() => {});
}


/** 和風ライトのデフォルト暖色: 電球色 2700K・明るさ100%。 */
export const WAFU_DEFAULT_WARM = { kelvin: 2700, brightness: 100 } as const;
export const GALAXY_AUTO_OFF_MS = 30 * 60 * 1000; // ギャラクシーモードは ON から 30 分で自動 OFF

async function setGalaxyAutoOffAt(
  room: any,
  galaxy_auto_off_at: string | null,
  expectedAutoOffAt?: string
): Promise<boolean> {
  if (!room.id) return true;

  let q = supabaseAdmin
    .from("rooms")
    .update({ galaxy_auto_off_at })
    .eq("id", room.id);
  if (expectedAutoOffAt) q = q.eq("galaxy_auto_off_at", expectedAutoOffAt);

  const { error } = await q;
  if (error) {
    console.error("galaxy auto-off update failed", error);
    return false;
  }
  return true;
}

/**
 * Dream Fade の進行状態 (rooms.dream_fade_started_at / dream_fade_step) を設定・解除する。
 * migration_dream_fade.sql 未実行で列が無い場合は false。
 */
async function setDreamFade(room: any, startedAt: string | null): Promise<boolean> {
  if (!room.id) return true;
  const { error } = await supabaseAdmin
    .from("rooms")
    .update({ dream_fade_started_at: startedAt, dream_fade_step: 0 })
    .eq("id", room.id);
  if (error) { console.error("dream fade update failed", error); return false; }
  return true;
}

/** 灯りを操作したら Dream Fade を止める (実行中の部屋だけ。失敗しても本処理は止めない) */
const DREAM_FADE_CANCEL: ReadonlySet<string> = new Set([
  "light_on", "light_off", "galaxy_on", "galaxy_off", "nest_on", "nest_off",
  "wafu_on", "wafu_off", "wafu_on_warm", "wafu_warm", "wafu_mode", "wafu_brightness", "wafu_temp", "wafu_color",
  "welcome", "welcome_cozy", "welcome_hana", "hana_mode", "good_night", "away", "normal",
]);
async function cancelDreamFade(room: any) {
  if (!room.id) return;
  try {
    await supabaseAdmin.from("rooms").update({ dream_fade_started_at: null, dream_fade_step: 0 })
      .eq("id", room.id).not("dream_fade_started_at", "is", null);
  } catch { /* 列が無い等は無視 */ }
}

/** 和風ライトを既定の暖色 (2700K・100%) に設定する共通処理。 */
async function applyWafuWarm(creds: SwitchBotCreds, deviceId: string): Promise<boolean> {
  const b = await bulbSetBrightness(creds, deviceId, WAFU_DEFAULT_WARM.brightness);
  const t = await bulbSetColorTemperature(creds, deviceId, WAFU_DEFAULT_WARM.kelvin);
  return b.ok && t.ok;
}

/** シーン共通: エアコンを適温でつける。冷房 / 暖房は lib/acClimate (部屋の設定 → 外の気温 + 季節) で決める。
 *  ① 冷房用・暖房用のエアコンを別々に登録していれば (SwitchBot で「冷房」「暖房」を別の機器として登録)、その機器の電源 ON
 *  ② DIY の「冷房」「暖房」ボタン名が入っていればそのボタン
 *  ③ どちらも無ければ setAll (エアコンとして登録した場合)。デバイス未設定なら true。 */
async function sceneAcComfort(creds: SwitchBotCreds, room: any, force?: "cool" | "heat"): Promise<boolean> {
  if (!room.switchbot_ac_device_id) return true;
  // つける・消すだけのエアコン (自分で冷房・暖房を決める新しいエアコン): 電源を入れるだけ。冷房用・暖房用の機器やボタンは使わない
  if (acPowerOnly(room)) {
    let r = await acTurnOn(creds, room.switchbot_ac_device_id);
    if (!r.ok) r = await deviceTurnOn(creds, room.switchbot_ac_device_id);
    return r.ok;
  }
  const mode = force ?? (await acModeFor(room)).mode;
  const dev = String((mode === "cool" ? room.ac_cool_device_id : room.ac_heat_device_id) ?? "").trim();
  if (dev) {
    let r = await acTurnOn(creds, dev);
    if (!r.ok) r = await deviceTurnOn(creds, dev);
    return r.ok;
  }
  const cmd = String((mode === "cool" ? room.ac_cool_cmd : room.ac_heat_cmd) ?? "").trim();
  let r;
  if (cmd) r = await irCustomButton(creds, room.switchbot_ac_device_id, cmd);
  else {
    const temp = mode === "cool" ? Number(room.ac_cool_temp ?? 26) : Number(room.ac_heat_temp ?? 23);
    r = await acSetAll(creds, room.switchbot_ac_device_id, { temp: Math.max(16, Math.min(30, temp || 25)), mode: mode === "cool" ? 2 : 5, fan: 1, power: "on" });
    if (!r.ok) r = await acTurnOn(creds, room.switchbot_ac_device_id); // DIY等フォールバック
  }
  return r.ok;
}

/** 暖房 / 冷房を指定してエアコンをつける (XINYI MODE)。季節で選ばずに、押した方で */
export async function acStartMode(room: any, mode: "cool" | "heat"): Promise<boolean> {
  const creds: SwitchBotCreds = { token: room.switchbot_token ?? process.env.SWITCHBOT_TOKEN!, secret: room.switchbot_secret ?? process.env.SWITCHBOT_SECRET! };
  if (!room.switchbot_ac_device_id) return false;
  return sceneAcComfort(creds, room, mode).catch(() => false);
}

/** つける・消すだけのエアコンか (部屋の設定「つけ方」= power。冬・Crane Nest 2 の新しいエアコンなど) */
const acPowerOnly = (room: any) => room?.ac_policy === "power";

/** 冷房・暖房を分けて登録しているか (ON をシーン扱いにする) */
const acSplit = (room: any) => !!(room.ac_cool_device_id || room.ac_heat_device_id || room.ac_cool_cmd || room.ac_heat_cmd);

/** エアコンを消す。DIY の「停止」ボタン名があればそれを押す (別のボタンなので 2 回押しても点かない → 取りこぼし対策で少し空けてもう 1 回) */
async function acOff(creds: SwitchBotCreds, room: any): Promise<boolean> {
  if (!room.switchbot_ac_device_id) return true;
  if (acPowerOnly(room)) {
    const r = await acTurnOff(creds, room.switchbot_ac_device_id);
    return r.ok || (await deviceTurnOff(creds, room.switchbot_ac_device_id)).ok;
  }
  const off = String(room.ac_off_cmd ?? "").trim();
  if (!off) return (await acTurnOff(creds, room.switchbot_ac_device_id)).ok;
  const r = await irCustomButton(creds, room.switchbot_ac_device_id, off);
  await new Promise((ok) => setTimeout(ok, 2500));
  const r2 = await irCustomButton(creds, room.switchbot_ac_device_id, off);
  return r.ok || r2.ok;
}

/** 操作ログを記録 (失敗しても本処理は止めない)。 */
export async function logDevice(entry: {
  room_id: string; reservation_id?: string | null;
  action: string; source: "guest" | "admin" | "cron"; success: boolean;
}) {
  try { await supabaseAdmin.from("device_logs").insert(entry); } catch { /* ignore */ }
  // 自動 ON / 自動 OFF はスマホに知らせる (WxPusher。設定が無ければ何もしない。3 秒で諦める)
  const kind = entry.success ? autoKind(entry.action, entry.source, entry.reservation_id) : null;
  if (kind) {
    try {
      const { data: room } = await supabaseAdmin.from("rooms").select("display_name, slug").eq("id", entry.room_id).maybeSingle();
      const name = String((room as any)?.display_name || (room as any)?.slug || "");
      const at = new Date().toLocaleTimeString("ja-JP", { timeZone: "Asia/Tokyo", hour: "2-digit", minute: "2-digit" });
      await Promise.race([
        sendWxPusher({ title: `${kind === "on" ? "🟢" : "⚫"} ${name} ${kind === "on" ? "自動ON" : "自動OFF"}（${AUTO_LABEL[entry.action] ?? entry.action}）`, content: `${at} ${name}：${AUTO_LABEL[entry.action] ?? entry.action}${kind === "on" ? "。お部屋の準備を始めました。" : "。お部屋をすべてオフにしました。"}`, topic: "auto" }),
        new Promise((r) => setTimeout(r, 3000)),
      ]);
    } catch { /* 知らせられなくても止めない */ }
  }
}

export type DeviceAction =
  | "unlock" | "lock" | "ac_on" | "ac_off" | "light_on" | "light_off"
  | "galaxy_on" | "galaxy_off" // ギャラクシーモード: プラネタリウムプロジェクター
  | "nest_on" | "nest_off" // NESTモード: 藤編みボールランプ(間接照明)
  | "wafu_on" | "wafu_off" // 和風ライト(行灯): スマート電球 ON/OFF
  | "wafu_on_warm" // ON + 既定の暖色 (管理者ON用)
  | "wafu_warm" // 既定の暖色に戻す (トグルなし)
  | "ac_comfort" // エアコンだけ適温でつける (送迎のゲスト乗車時。明かりは到着してから)
  | "hana_mode" // 🌸 花あかり: 行灯を電球色 → 桜色 (開花) + ほかの明かりを消す (エアコンはそのまま。スペシャルゲストのお部屋画面の切り替え)
  | "wafu_mode" // 和の灯り: 和風ライトを暖色で点灯 + ほかの明かりを消す (エアコンはそのまま。お部屋画面の切り替え)
  | "wafu_brightness" | "wafu_temp" | "wafu_color" // 詳細: 明るさ / 色温度 / フルカラー (value必須)
  | "welcome" | "welcome_cozy" | "good_night" | "away"
  | "welcome_hana" // 🌸 花あかり: エアコン適温ON + 行灯を電球色でつけて約10秒で桜色に (ほかの明かりは消す)
  | "normal" // シーン: 快適 / 和み / おやすみ / 外出全OFF
  | "dream_fade"; // Dream Fade: 和風ライトだけにして 30 分でゆっくり消灯

/**
 * 部屋(秘密鍵込み)に対してデバイス操作を実行する共通ロジック。
 * ゲストAPIと管理画面テストの両方から使う。
 * value: 明るさ("1"〜"100") / 色温度("2700"〜"6500") / 色("R:G:B") 等のパラメータ。
 */
export async function executeDeviceAction(
  room: any,
  action: DeviceAction,
  historyLabel = "Guest App",
  value?: string
): Promise<{ ok: boolean; error?: string }> {
  const sbCreds: SwitchBotCreds = {
    token: room.switchbot_token ?? process.env.SWITCHBOT_TOKEN!,
    secret: room.switchbot_secret ?? process.env.SWITCHBOT_SECRET!,
  };

  if (DREAM_FADE_CANCEL.has(action) && room.dream_fade_started_at !== null) await cancelDreamFade(room);

  // 「ついでに消す」灯り。複数の機器は同時に送る (IR はライブラリ側で 1 つずつ順番に送信)。
  // 失敗しても例外にせず false を返す (ベストエフォート)。
  const safe = async (fn: () => Promise<boolean>) => { try { return await fn(); } catch { return false; } };
  const offLight = () => safe(async () => !room.switchbot_light_device_id || (await lightTurnOff(sbCreds, room.switchbot_light_device_id)).ok);
  /* 🌸 花あかり: 行灯をまず電球色でつける / 応答のあとで約 10 秒かけて桜色に変える (開花) */
  const hanaStart = (id: string) => safe(async () => {
    const on = await deviceTurnOn(sbCreds, id);
    const b = await bulbSetBrightness(sbCreds, id, HANA_START.brightness);
    const t = await bulbSetColorTemperature(sbCreds, id, HANA_START.kelvin);
    return on.ok && b.ok && t.ok;
  });
  const hanaBloom = async (id: string) => {
    if (isIrDevice(id)) return; // 赤外線の電球は色を変えられない
    await runAfter((async () => {
      const wait = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
      await wait(HANA_FIRST_MS);
      for (let i = 0; i < HANA_STEPS.length; i++) {
        if (i > 0) await wait(HANA_STEP_MS);
        const st = HANA_STEPS[i];
        await safe(async () => (await bulbSetColor(sbCreds, id, st.rgb)).ok);
        if (st.brightness !== undefined) await safe(async () => (await bulbSetBrightness(sbCreds, id, st.brightness!)).ok);
      }
    })());
  };
  const offNest = () => safe(async () => !room.switchbot_nest_device_id || (await deviceTurnOff(sbCreds, room.switchbot_nest_device_id)).ok);
  /* 和風ライト (スマート電球) を消す。電球は今の状態を読めるので、本当に消えたか確かめて、まだ点いていればもう一度 (最大 3 回) */
  const offWafu = () => safe(async () => {
    const id = room.switchbot_wafu_device_id; if (!id) return true;
    let sent = false;
    for (let i = 0; i < 3; i++) {
      const r = await deviceTurnOff(sbCreds, id); sent = sent || r.ok;
      if (isIrDevice(id)) return r.ok;
      await new Promise((ok) => setTimeout(ok, 1500));
      const st = await deviceStatus(sbCreds, id);
      if (st.power === "off") return true;
      if (st.power == null) return r.ok; // 状態が読めない → 送れたかどうかで判断
    }
    return false; // 3 回送っても点いたまま
  });
  const offGalaxy = () => safe(async () => {
    if (!room.switchbot_galaxy_device_id) return true;
    const r = await deviceTurnOff(sbCreds, room.switchbot_galaxy_device_id);
    if (r.ok) await setGalaxyAutoOffAt(room, null);
    return r.ok;
  });

  switch (action) {
    case "unlock":
    case "lock": {
      if (!room.sesame_device_uuid || !room.sesame_secret_key || !room.sesame_api_key)
        return { ok: false, error: "NO_LOCK" };
      const r = await sendSesameCommand(
        {
          deviceUuid: room.sesame_device_uuid,
          secretKey: room.sesame_secret_key,
          apiKey: room.sesame_api_key,
        },
        action === "unlock" ? SESAME_CMD.UNLOCK : SESAME_CMD.LOCK,
        historyLabel
      );
      return { ok: r.ok };
    }
    case "ac_on":
    case "ac_off": {
      if (!room.switchbot_ac_device_id) return { ok: false, error: "NO_AC" };
      // ON: DIY の「冷房」「暖房」ボタンが登録されていれば、季節 + 気温で選んだ方を押す (無ければ今までどおり電源 ON)
      const r = action === "ac_on"
        ? (acSplit(room) || acPowerOnly(room) ? { ok: await sceneAcComfort(sbCreds, room) } : await acTurnOn(sbCreds, room.switchbot_ac_device_id))
        : { ok: await acOff(sbCreds, room) };
      return { ok: r.ok };
    }
    case "light_on":
    case "light_off": {
      if (!room.switchbot_light_device_id) return { ok: false, error: "NO_LIGHT" };
      const r = action === "light_on"
        ? await lightTurnOn(sbCreds, room.switchbot_light_device_id)
        : await lightTurnOff(sbCreds, room.switchbot_light_device_id);
      return { ok: r.ok };
    }
    case "galaxy_on":
    case "galaxy_off": {
      if (!room.switchbot_galaxy_device_id) return { ok: false, error: "NO_GALAXY" };
      const r = action === "galaxy_on"
        ? await deviceTurnOn(sbCreds, room.switchbot_galaxy_device_id)
        : await deviceTurnOff(sbCreds, room.switchbot_galaxy_device_id);
      // ギャラクシーON時は、星空を引き立てるため他のライト(通常/NEST/和風)を消灯する。
      // 消灯の失敗はギャラクシー本体の結果に影響させない(ベストエフォート)。
      if (action === "galaxy_on" && r.ok) {
        await Promise.all([offLight(), offNest(), offWafu()]);
        const autoOffAt = new Date(Date.now() + GALAXY_AUTO_OFF_MS).toISOString();
        const scheduled = await setGalaxyAutoOffAt(room, autoOffAt);
        return { ok: scheduled, error: scheduled ? undefined : "GALAXY_AUTO_OFF_FAILED" };
      }
      if (action === "galaxy_off" && r.ok) {
        const cleared = await setGalaxyAutoOffAt(room, null, value);
        return { ok: cleared, error: cleared ? undefined : "GALAXY_AUTO_OFF_CLEAR_FAILED" };
      }
      return { ok: r.ok };
    }
    case "nest_on":
    case "nest_off": {
      // NESTモード: 藤編みボールランプを ON/OFF。
      // ON のときは、藤の灯りを引き立てるため他のライト(通常/ギャラクシー/和風)を消灯する (ベストエフォート)。
      if (!room.switchbot_nest_device_id) return { ok: false, error: "NO_NEST" };
      const r = action === "nest_on"
        ? await deviceTurnOn(sbCreds, room.switchbot_nest_device_id)
        : await deviceTurnOff(sbCreds, room.switchbot_nest_device_id);
      if (action === "nest_on" && r.ok) {
        await Promise.all([offLight(), offGalaxy(), offWafu()]);
      }
      return { ok: r.ok };
    }
    case "wafu_on":
    case "wafu_off": {
      if (!room.switchbot_wafu_device_id) return { ok: false, error: "NO_WAFU" };
      const r = action === "wafu_on"
        ? await deviceTurnOn(sbCreds, room.switchbot_wafu_device_id)
        : await deviceTurnOff(sbCreds, room.switchbot_wafu_device_id);
      return { ok: r.ok };
    }
    case "wafu_on_warm": {
      // 管理者ON: 点灯してから既定の暖色 (2700K・100%) に。
      if (!room.switchbot_wafu_device_id) return { ok: false, error: "NO_WAFU" };
      const on = await deviceTurnOn(sbCreds, room.switchbot_wafu_device_id);
      const warm = await applyWafuWarm(sbCreds, room.switchbot_wafu_device_id);
      return { ok: on.ok && warm };
    }
    case "wafu_warm": {
      // 色だけ既定の暖色に戻す (ON/OFFは変更しない)。
      if (!room.switchbot_wafu_device_id) return { ok: false, error: "NO_WAFU" };
      const ok = await applyWafuWarm(sbCreds, room.switchbot_wafu_device_id);
      return { ok };
    }
    case "ac_comfort": {
      if (!room.switchbot_ac_device_id) return { ok: false, error: "NO_AC" };
      return { ok: await safe(() => sceneAcComfort(sbCreds, room)) };
    }
    case "hana_mode": {
      if (!room.switchbot_wafu_device_id) return { ok: false, error: "NO_WAFU" };
      const id = room.switchbot_wafu_device_id as string;
      const [w] = await Promise.all([hanaStart(id), offLight(), offGalaxy(), offNest()]);
      if (w) await hanaBloom(id);
      return { ok: w };
    }
    case "wafu_mode": {
      if (!room.switchbot_wafu_device_id) return { ok: false, error: "NO_WAFU" };
      const [w] = await Promise.all([
        safe(async () => { const on = await deviceTurnOn(sbCreds, room.switchbot_wafu_device_id); const warm = await applyWafuWarm(sbCreds, room.switchbot_wafu_device_id); return on.ok && warm; }),
        offLight(), offGalaxy(), offNest(),
      ]);
      return { ok: w };
    }
    case "wafu_brightness": {
      if (!room.switchbot_wafu_device_id) return { ok: false, error: "NO_WAFU" };
      const r = await bulbSetBrightness(sbCreds, room.switchbot_wafu_device_id, Number(value));
      return { ok: r.ok };
    }
    case "wafu_temp": {
      if (!room.switchbot_wafu_device_id) return { ok: false, error: "NO_WAFU" };
      const r = await bulbSetColorTemperature(sbCreds, room.switchbot_wafu_device_id, Number(value));
      return { ok: r.ok };
    }
    case "wafu_color": {
      if (!room.switchbot_wafu_device_id) return { ok: false, error: "NO_WAFU" };
      const r = await bulbSetColor(sbCreds, room.switchbot_wafu_device_id, String(value ?? ""));
      return { ok: r.ok };
    }
    case "welcome": {
      // 快適モード: エアコン適温ON(季節判定) + メイン照明ON
      const [ac, light] = await Promise.all([
        safe(() => sceneAcComfort(sbCreds, room)),
        safe(async () => !room.switchbot_light_device_id || (await lightTurnOn(sbCreds, room.switchbot_light_device_id)).ok),
      ]);
      return { ok: ac && light };
    }
    case "welcome_cozy": {
      // 和みモード: エアコン適温ON + 和風ライトを暖色で点灯。
      // 和みの雰囲気を出すため、和風以外のライト(通常照明/ギャラクシー/NEST)は消灯する。
      // 消灯はベストエフォート(失敗しても和みモード全体の結果には影響させない)。
      const [ac, wafu] = await Promise.all([
        safe(() => sceneAcComfort(sbCreds, room)),
        safe(async () => {
          if (!room.switchbot_wafu_device_id) return true;
          const on = await deviceTurnOn(sbCreds, room.switchbot_wafu_device_id);
          const warm = await applyWafuWarm(sbCreds, room.switchbot_wafu_device_id);
          return on.ok && warm;
        }),
        offLight(), offGalaxy(), offNest(),
      ]);
      return { ok: ac && wafu };
    }
    case "welcome_hana": {
      // 🌸 花あかり: 和みモードと同じく、エアコン適温ON + 行灯だけ (ほかの明かりは消す)。
      // 行灯はまず電球色でつけ、応答のあとで約 10 秒かけて白っぽい桜色に変える (開花)。行灯が無い部屋は和みと同じ扱い (エアコンだけ)。
      const id = room.switchbot_wafu_device_id as string | null;
      const [ac, wafu] = await Promise.all([
        safe(() => sceneAcComfort(sbCreds, room)),
        id ? hanaStart(id) : Promise.resolve(true),
        offLight(), offGalaxy(), offNest(),
      ]);
      if (id && wafu) await hanaBloom(id);
      return { ok: ac && wafu };
    }
    case "normal": {
      // ノーマル: ギャラクシー / NEST / 和み などから「メインライトだけ点灯」の状態に戻す。
      // エアコンはそのまま。メインライトの点灯結果を返し、他ライトの消灯はベストエフォート。
      const [ok] = await Promise.all([
        safe(async () => !room.switchbot_light_device_id || (await lightTurnOn(sbCreds, room.switchbot_light_device_id)).ok),
        offGalaxy(), offNest(), offWafu(),
      ]);
      return { ok };
    }
    case "dream_fade": {
      // Dream Fade: 和風ライト以外の灯りを消し、和風ライトだけを暖色 (2700K・60%) で点灯。
      // 以後 30 分かけて Cron が少しずつ暗くし、最後に消灯する。エアコンはそのまま。
      if (!room.switchbot_wafu_device_id) return { ok: false, error: "NO_WAFU" };
      const [wafu] = await Promise.all([
        safe(async () => {
          const on = await deviceTurnOn(sbCreds, room.switchbot_wafu_device_id);
          const t = await bulbSetColorTemperature(sbCreds, room.switchbot_wafu_device_id, DREAM_FADE_START.kelvin);
          const b = await bulbSetBrightness(sbCreds, room.switchbot_wafu_device_id, DREAM_FADE_START.brightness);
          return on.ok && t.ok && b.ok;
        }),
        offLight(), offGalaxy(), offNest(),
      ]);
      if (!wafu) return { ok: false };
      const saved = await setDreamFade(room, new Date().toISOString());
      return saved ? { ok: true } : { ok: false, error: "DREAM_FADE_SQL_NEEDED" };
    }
    case "good_night": {
      // おやすみ: エアコンは維持し、部屋のライト系だけをまとめて消灯する。
      const all = await Promise.all([offLight(), offGalaxy(), offNest(), offWafu()]);
      return { ok: all.every(Boolean) };
    }
    case "away": {
      // 外出: エアコン + 照明 + ギャラクシー + NEST OFF
      const all = await Promise.all([
        safe(() => acOff(sbCreds, room)),
        offLight(), offGalaxy(), offNest(), offWafu(),
      ]);
      return { ok: all.every(Boolean) };
    }
    default:
      return { ok: false, error: "BAD_ACTION" };
  }
}
