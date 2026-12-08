/** A trip-scoped signing key is returned only over the authenticated connection. */
export async function loadDepartureKey(trip: string, slot?: number): Promise<{ key: CryptoKey; slot: number; now: number }> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 4000);
  let response: Response;
  try { response = await fetch("/api/cabin/depart-key", { method: "POST", cache: "no-store", headers: { "content-type": "application/json" }, body: JSON.stringify({ trip, slot }), signal: controller.signal }); }
  finally { clearTimeout(timeout); }
  const body = await response.json();
  if (!response.ok || body?.ok !== true || typeof body.key !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(body.key) || !Number.isSafeInteger(body.slot) || typeof body.now !== "number") throw new Error("departure key unavailable");
  const bytes = Uint8Array.from(atob(body.key.replace(/-/g, "+").replace(/_/g, "/") + "="), c => c.charCodeAt(0));
  const key = await crypto.subtle.importKey("raw", bytes, { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
  return { key, slot: body.slot, now: body.now };
}
