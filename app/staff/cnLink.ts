"use server";
/** 確認用の一覧 (/staff/guests・/driver/guests) で、部屋の名前だけでは決められなかった送迎予約を、選んだ予約に手でひも付ける */
import { revalidatePath } from "next/cache";
import { isStaff } from "@/lib/staffAuth";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { linkDropToReservation } from "@/lib/craneNest";

export async function linkCnDrop(formData: FormData): Promise<void> {
  if (!isStaff()) return;
  const dropId = String(formData.get("drop") || ""), rid = String(formData.get("rid") || "");
  if (!dropId || !rid) return;
  const { data } = await supabaseAdmin.from("reservations").select("guest_token").eq("id", rid).maybeSingle();
  const tk = (data as any)?.guest_token ? String((data as any).guest_token) : "";
  if (tk) await linkDropToReservation(dropId, tk);
  revalidatePath("/staff/guests"); revalidatePath("/driver/guests");
}
