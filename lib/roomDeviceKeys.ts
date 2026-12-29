import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { signScopedSession, verifyScopedSession } from "@/lib/roomSession";
import { isMissingColumn } from "@/lib/stayTimes";

/**
 * お部屋の鍵の「このスマホを登録」(NFC シール)。
 *  - 登録したスマホには Cookie rd_<部屋 slug> (予約 ID ~ 登録 ID の署名・チェックアウトまで) を置く
 *  - 登録の一覧は room_device_keys (migration_room_device_keys.sql)。表が無いときは Cookie だけで動く (一覧・解除なし)
 *  - 1 予約に MAX_DEVICES 台まで
 */
export const MAX_DEVICES = 5;
const SCOPE = "rdev";
const FRESH = "tapfresh";
export const FRESH_TTL_MS = 5 * 60e3;
export const deviceCookieName = (roomSlug: string) => `rd_${roomSlug}`;

export interface DeviceRow { id: string; reservation_id: string; room_id: string; label: string; method: string; created_at: string; last_used_at: string | null }

export const signDevice = (rid: string, devId: string, exp: number) => signScopedSession(SCOPE, `${rid}~${devId}`, exp);
export function verifyDevice(token: string | null | undefined): { rid: string; devId: string } | null {
  const v = verifyScopedSession(SCOPE, token);
  if (!v) return null;
  const i = v.reservationId.indexOf("~");
  if (i < 0) return null;
  return { rid: v.reservationId.slice(0, i), devId: v.reservationId.slice(i + 1) };
}
/** 4 桁が合った直後だけ使える合図 (登録の画面で使う。5 分) */
export const signFresh = (rid: string) => signScopedSession(FRESH, rid, Date.now() + FRESH_TTL_MS);
export const verifyFresh = (t: string | null | undefined) => verifyScopedSession(FRESH, t)?.reservationId ?? null;

const missing = (e: any) => !!e && (isMissingColumn(e) || /relation .*room_device_keys|does not exist|schema cache/i.test(String(e.message || "")));

/** 登録済み (解除されていない) のスマホ。表が無ければ null */
export async function listDevices(rid: string): Promise<DeviceRow[] | null> {
  const { data, error } = await supabaseAdmin.from("room_device_keys").select("id, reservation_id, room_id, label, method, created_at, last_used_at")
    .eq("reservation_id", rid).is("revoked_at", null).order("created_at");
  if (error) return missing(error) ? null : [];
  return (data ?? []) as DeviceRow[];
}

/** その登録がまだ有効か (表が無いときは Cookie の署名だけで有効) */
export async function deviceActive(rid: string, devId: string): Promise<boolean> {
  if (devId.startsWith("c-")) return true; // 表が無いときに作った登録
  const { data, error } = await supabaseAdmin.from("room_device_keys").select("id").eq("id", devId).eq("reservation_id", rid).is("revoked_at", null).maybeSingle();
  if (error) return missing(error);
  if (data) { void supabaseAdmin.from("room_device_keys").update({ last_used_at: new Date().toISOString() }).eq("id", devId).then(() => {}, () => {}); }
  return !!data;
}

/** 登録する。上限なら { full: true } */
export async function addDevice(rid: string, roomId: string, label: string, method: "tap" | "faceid" = "tap"): Promise<{ id: string } | { full: true }> {
  const cur = await listDevices(rid);
  if (cur === null) return { id: `c-${Math.random().toString(36).slice(2, 10)}` };
  if (cur.length >= MAX_DEVICES) return { full: true };
  const { data, error } = await supabaseAdmin.from("room_device_keys").insert({ reservation_id: rid, room_id: roomId, label: label.slice(0, 40), method }).select("id").single();
  if (error || !data) return { id: `c-${Math.random().toString(36).slice(2, 10)}` };
  return { id: String((data as any).id) };
}

export async function revokeDevice(id: string, rid?: string): Promise<boolean> {
  let q = supabaseAdmin.from("room_device_keys").update({ revoked_at: new Date().toISOString() }).eq("id", id);
  if (rid) q = q.eq("reservation_id", rid);
  const { error } = await q;
  return !error;
}

/** スマホの種類 (一覧に出す名前) */
export function deviceLabel(ua: string | null | undefined): string {
  const u = String(ua || "");
  if (/iPad/i.test(u)) return "iPad";
  if (/iPhone/i.test(u)) return "iPhone";
  if (/Android/i.test(u)) { const m = u.match(/;\s*([^;)]+?)\s+Build\//); return m ? `Android · ${m[1].slice(0, 20)}` : "Android"; }
  if (/Macintosh/i.test(u)) return "Mac";
  if (/Windows/i.test(u)) return "Windows";
  return "スマホ";
}
