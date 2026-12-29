import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { toCabinRoom } from "@/lib/cabinData";

/** シールの code (部屋の slug・漢字・英語名) → 部屋とその棟のエントランス */
export async function tapRoomOf(code: string): Promise<{ room: any; ent: any } | null> {
  const k = decodeURIComponent(code || "").trim().toLowerCase();
  const [{ data: rs }, { data: es }] = await Promise.all([
    supabaseAdmin.from("rooms").select("*").eq("is_active", true),
    supabaseAdmin.from("entrances").select("*").eq("is_active", true).order("slug"),
  ]);
  const room = ((rs ?? []) as any[]).find((r) => { const c = toCabinRoom(r); return String(r.slug || "").toLowerCase() === k || c.kanji === k || c.slug === k || String(c.en || "").toLowerCase() === k; });
  if (!room) return null;
  const b = room.building || "Crane Nest";
  const ent = ((es ?? []) as any[]).find((e) => (e.building || "Crane Nest") === b) ?? null;
  return ent ? { room, ent } : null;
}
