import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { xinyiAuth } from "@/lib/xinyi";
import { xinyiHtml } from "@/lib/xinyiHtml";
import { roomAssistant } from "@/lib/roomAssistant";
import { toCabinRoom } from "@/lib/cabinData";

/** XINYI MODE の画面 (袁心一さん専用のお部屋アプリ)。合言葉が合っていて有効なときだけ */
export const dynamic = "force-dynamic";
const H = { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "x-robots-tag": "noindex", "referrer-policy": "no-referrer" };
// 自己紹介の録音 (lib/sfx.ts と同じファイル)
const HI: Record<string, string> = { Akari: "85-i-am-akari", Ayano: "86-i-am-ayano", Sugetsu: "87-i-am-sugetsu", Seirin: "88-i-am-seirin", Kotoha: "89-i-am-kotoha", Sakura: "91-i-am-sakura", Mio: "92-i-am-mio", Gekka: "93-i-am-gekka" };
const off = (m: string) => new NextResponse(`<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><body style="margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#050508;color:#bbb;font-family:system-ui;text-align:center;padding:24px"><div><div style="font-size:12px;letter-spacing:.4em;color:#777">CRANE NEST</div><p style="font-size:15px;line-height:1.7">${m}</p></div></body>`, { status: 403, headers: H });

export async function GET(_req: NextRequest, { params }: { params: { token: string } }) {
  const cfg = await xinyiAuth(params.token);
  if (!cfg) return off("此链接现在无法使用。<br>This link is not available now.");
  const { data: room } = await supabaseAdmin.from("rooms").select("*").eq("slug", cfg.room).maybeSingle();
  if (!room) return off("找不到房间。<br>Room not found.");
  const kanji = toCabinRoom(room as any).kanji || String((room as any).display_name || "").slice(0, 1);
  const a = roomAssistant(String((room as any).slug), String((room as any).display_name || ""));
  const nm = a ? a.voice.match(/I am (\w+)/)?.[1] ?? "" : "";
  return new NextResponse(xinyiHtml({
    token: params.token, kanji, name: "心一", en: "Xinyi",
    asst: a ? `${a.name.split(" ").slice(-1)[0]} · 房间助手` : "ASTRALIS",
    hi: HI[nm] ?? "01-all-systems-online", hiText: a ? a.voice : "All systems online", hiZh: nm ? `我是 ${nm}，你的房间助手。` : "系统已启动。",
  }), { headers: H });
}
