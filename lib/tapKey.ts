import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { signScopedSession, verifyScopedSession } from "@/lib/roomSession";
import { getSmartKeySettings } from "@/lib/smartkey";
import { keyStateFor, hasGeofence } from "@/lib/smartkeyLogic";
import { withEffectiveTimes, isMissingColumn } from "@/lib/stayTimes";
import { toCabinRoom } from "@/lib/cabinData";
import { bookedShowRoom } from "@/lib/roomView";

/**
 * タッチで開く (NFC シール)。
 *  シール → /t/[エントランス or お部屋の slug] (app/t/[code]/route.ts) → 本人確認済みなら
 *  /g/[自分の部屋]?k=…&tap=<署名> へ。コンシェルジュ (v2) が下から鍵のシートを出して、自動で開く。
 *  tap は 2 分だけ有効 (履歴やホーム画面から開き直しても、勝手に開かないように)。
 */
export type TapDoor = "ent" | "room";
export const TAP_TTL_MS = 2 * 60e3;

export function signTap(door: TapDoor, rid: string): string {
  return `${door}~${signScopedSession(`tap_${door}`, rid, Date.now() + TAP_TTL_MS)}`;
}

export function verifyTap(t: string | null | undefined): { door: TapDoor; rid: string } | null {
  if (!t) return null;
  const i = t.indexOf("~");
  if (i < 0) return null;
  const door = t.slice(0, i);
  if (door !== "ent" && door !== "room") return null;
  const v = verifyScopedSession(`tap_${door}`, t.slice(i + 1));
  return v ? { door, rid: v.reservationId } : null;
}

/** コンシェルジュの鍵シート用 (宿泊中のゲストだけ)。秘密情報 (暗証番号・鍵のキー) は入れない */
export interface TapKeyInfo {
  ent: string; entName: string; building: string; geo: boolean;
  name: string; out: string; room: string; roomKanji: string; roomLock: boolean;
  sec: { ent: number; room: number }; enabled: boolean;
  tap?: { door: TapDoor | "wrong"; w?: string } | null;
}

export async function tapKeyInfo(rid: string): Promise<TapKeyInfo | null> {
  try {
    const cols = "id, room_id, assigned_room_id, status, check_in, check_out, guest_name, entrance_name";
    const q = (c: string) => supabaseAdmin.from("reservations").select(c).eq("id", rid).maybeSingle();
    let rr: any = await q(`${cols}, early_checkin_at, late_checkout_at, guest_checkout_at`);
    if (isMissingColumn(rr.error)) rr = await q(`${cols}, early_checkin_at, late_checkout_at`);
    if (isMissingColumn(rr.error)) rr = await q(cols);
    if (!rr.data) return null;
    const r: any = withEffectiveTimes(rr.data);
    if (keyStateFor(r, Date.now()) !== "active") return null;
    const [{ data: room }, { data: ents }, st] = await Promise.all([
      supabaseAdmin.from("rooms").select("*").eq("id", r.assigned_room_id || r.room_id).maybeSingle(),
      supabaseAdmin.from("entrances").select("*").eq("is_active", true).order("slug"),
      getSmartKeySettings(),
    ]);
    if (!room) return null;
    const show = await bookedShowRoom(rid).catch(() => null); // 振替で予約の部屋として案内: 名前だけ予約の部屋 (鍵は実際の部屋)
    const b = room.building || "Crane Nest";
    const ent: any = ((ents ?? []) as any[]).find((e) => (e.building || "Crane Nest") === b);
    if (!ent) return null;
    return {
      ent: ent.slug, entName: ent.display_name || ent.slug, building: b, geo: hasGeofence(ent),
      name: String(r.guest_name || r.entrance_name || "").slice(0, 40), out: r.check_out,
      room: (show ?? room).display_name || "", roomKanji: toCabinRoom(show ?? room).kanji || (show ?? room).display_name || "",
      roomLock: !!(room.sesame_device_uuid && room.sesame_secret_key && room.sesame_api_key),
      sec: { ent: st.tap_ent_sec, room: st.tap_room_sec }, enabled: st.app_unlock_enabled,
    };
  } catch {
    return null;
  }
}
