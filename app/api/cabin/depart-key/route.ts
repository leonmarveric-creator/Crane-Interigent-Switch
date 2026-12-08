import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { isStaff } from "@/lib/staffAuth";
import { supabaseAdmin } from "@/lib/supabaseAdmin";

export const dynamic = "force-dynamic";
const headers = { "cache-control": "no-store, private" };
const deny = (status: number) => NextResponse.json({ ok: false }, { status, headers });
const SLOT_MS = 15 * 60 * 1000;

/** Trip-scoped key for authenticating Realtime cues; the service role key never leaves the server. */
export async function POST(req: NextRequest) {
  if (!isStaff()) return deny(401);
  const body = await req.json().catch(() => null);
  const trip = body?.trip, now = Date.now(), current = Math.floor(now / SLOT_MS);
  const slot = body?.slot == null ? current : body.slot;
  if (typeof trip !== "string" || !/^[0-9a-f-]{36}$/i.test(trip) || !Number.isSafeInteger(slot) || (slot !== current && slot !== current - 1)) return deny(400);
  const secret = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!secret || secret.length < 32) return deny(503);
  const { data, error } = await supabaseAdmin.from("cabin_trips").select("id").eq("id", trip).eq("status", "active").gt("started_at", new Date(now - 4 * 3600e3).toISOString()).maybeSingle();
  if (error || !data) return deny(404);
  const key = crypto.createHmac("sha256", secret).update(`hiroshi-depart-relay:v1|${trip}|${slot}`).digest("base64url");
  return NextResponse.json({ ok: true, key, slot, now }, { headers });
}
