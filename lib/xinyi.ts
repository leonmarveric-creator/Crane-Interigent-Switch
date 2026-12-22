/**
 * XINYI MODE: 袁心一さん専用のお部屋アプリ (/x/[合言葉])。管理画面 /admin/xinyi で設定する。
 *   設定はデータベースの device_state の 1 行 (device_id = "xinyi:config") に持つ (SQL を足さない)。
 *   { enabled, token, room (お部屋の slug), meter (SwitchBot 温湿度計の deviceId), cold, hot, log[] }
 *   - 合言葉 (token) は管理画面で作り直せる → 前のリンクはすぐ使えなくなる。期限なし。
 *   - 一時停止 (enabled=false) で、すぐ使えなくなる。
 */
import crypto from "crypto";
import { createClient } from "@supabase/supabase-js";

// Next.js が読み出しを覚えておかない (毎回最新を読む) クライアント。設定を保存した直後に古い中身が返っていたため
const sb = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
  auth: { persistSession: false, autoRefreshToken: false },
  global: { fetch: (u: any, o?: any) => fetch(u, { ...(o || {}), cache: "no-store" }) },
});

const KEY = "xinyi:config";
export interface XinyiLog { t: number; a: string; ok: boolean }
export interface XinyiCfg { enabled: boolean; token: string; room: string; meter: string | null; cold: number; hot: number; log: XinyiLog[] }
const DEF: XinyiCfg = { enabled: false, token: "", room: "hayashi", meter: null, cold: 18, hot: 28, log: [] };

let cache: { at: number; v: XinyiCfg } | null = null;
export async function getXinyi(fresh = false): Promise<XinyiCfg> {
  if (!fresh && cache && Date.now() - cache.at < 15000) return cache.v;
  let v: XinyiCfg = { ...DEF };
  try {
    // 設定はデータベース (device_state の 1 行: device_id = "xinyi:config", extra = 設定) に持つ。ファイルだと保存直後に古い中身が返ることがあった
    const { data } = await sb.from("device_state").select("extra").eq("device_id", KEY).maybeSingle();
    const j: any = (data as any)?.extra;
    if (j && typeof j === "object") v = { ...DEF, ...j, log: Array.isArray(j.log) ? j.log : [] };
  } catch { /* 無ければ既定 (無効) */ }
  cache = { at: Date.now(), v };
  return v;
}
export async function saveXinyi(v: XinyiCfg): Promise<boolean> {
  const body = { ...v, log: v.log.slice(-40) };
  const { error } = await sb.from("device_state").upsert({ device_id: KEY, device_type: "xinyi", power: v.enabled ? "ON" : "OFF", extra: body, updated_at: new Date().toISOString() }, { onConflict: "device_id" });
  if (!error) cache = { at: Date.now(), v: body };
  return !error;
}
export const newXinyiToken = () => crypto.randomBytes(16).toString("hex");

/** 合言葉が合っていて、有効なら設定を返す */
export async function xinyiAuth(token: string): Promise<XinyiCfg | null> {
  const v = await getXinyi();
  if (!v.enabled || !v.token || !/^[a-f0-9]{32}$/.test(token || "")) return null;
  const a = Buffer.from(v.token), b = Buffer.from(token);
  return a.length === b.length && crypto.timingSafeEqual(a, b) ? v : null;
}

/** 操作を記録 (管理画面の「最近の操作」)。失敗しても止めない */
export async function xinyiLog(a: string, ok: boolean) {
  try { const v = await getXinyi(true); if (!v.token) return; /* 読めなかったときに設定を消さない */ v.log = [...v.log, { t: Date.now(), a, ok }].slice(-40); await saveXinyi(v); } catch { /* */ }
}

/** SwitchBot 温湿度計 (Meter / Meter Plus / 防水温湿度計 / Hub 2) の今の値。1 分キャッシュ */
const mc = new Map<string, { at: number; t: number | null; h: number | null }>();
export async function meterRead(creds: { token: string; secret: string }, id: string): Promise<{ t: number | null; h: number | null }> {
  const c = mc.get(id);
  if (c && Date.now() - c.at < 60000) return { t: c.t, h: c.h };
  let t: number | null = null, h: number | null = null;
  try {
    const nonce = crypto.randomUUID(), ts = String(Date.now());
    const sign = crypto.createHmac("sha256", creds.secret).update(creds.token + ts + nonce).digest("base64");
    const r = await fetch(`https://api.switch-bot.com/v1.1/devices/${id}/status`, { headers: { Authorization: creds.token, sign, nonce, t: ts, "Content-Type": "application/json" }, cache: "no-store" });
    const j: any = await r.json().catch(() => null);
    if (j?.statusCode === 100) { t = typeof j.body?.temperature === "number" ? j.body.temperature : null; h = typeof j.body?.humidity === "number" ? j.body.humidity : null; }
  } catch { /* 読めなければ null */ }
  mc.set(id, { at: Date.now(), t, h });
  return { t, h };
}
export const sbCredsOf = (room: any) => ({ token: room?.switchbot_token ?? process.env.SWITCHBOT_TOKEN ?? "", secret: room?.switchbot_secret ?? process.env.SWITCHBOT_SECRET ?? "" });
