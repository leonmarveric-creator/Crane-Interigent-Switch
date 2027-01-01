/** お部屋の鍵として登録したスマホ (Cookie rd_[部屋]) の確認。振替の前に元の部屋で登録していたら、新しい部屋の鍵に移す */
import { cookies } from "next/headers";
import { verifyDevice, deviceActive, signDevice, deviceCookieName } from "@/lib/roomDeviceKeys";
import { swappedFromSlug } from "@/lib/roomView";
import { SESSION_GRACE_MS } from "@/lib/smartkeyLogic";

export async function deviceForRoom(rid: string, ownSlug: string, checkOut: string): Promise<{ ok: boolean; cookie?: { name: string; value: string; expires: Date } }> {
  const own = verifyDevice(cookies().get(deviceCookieName(ownSlug))?.value);
  if (own && own.rid === rid && (await deviceActive(rid, own.devId))) return { ok: true };
  const from = await swappedFromSlug(rid).catch(() => null);
  if (!from || from === ownSlug) return { ok: false };
  const old = verifyDevice(cookies().get(deviceCookieName(from))?.value);
  if (!old || old.rid !== rid || !(await deviceActive(rid, old.devId))) return { ok: false };
  const exp = new Date(checkOut).getTime() + SESSION_GRACE_MS;
  return { ok: true, cookie: { name: deviceCookieName(ownSlug), value: signDevice(rid, old.devId, exp), expires: new Date(exp) } };
}
