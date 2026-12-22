import { NextRequest, NextResponse } from "next/server";
import { xinyiAuth } from "@/lib/xinyi";

/** ホーム画面に追加したときの設定 (アプリのように全画面で開く) */
export const dynamic = "force-dynamic";
export async function GET(_req: NextRequest, { params }: { params: { token: string } }) {
  if (!(await xinyiAuth(params.token))) return new NextResponse("{}", { status: 403, headers: { "content-type": "application/manifest+json" } });
  const m = {
    name: "林 · XINYI", short_name: "林", start_url: `/x/${params.token}`, scope: `/x/${params.token}`, display: "standalone",
    background_color: "#050508", theme_color: "#050508",
    icons: [{ src: "/xinyi/icon-192.png", sizes: "192x192", type: "image/png" }, { src: "/xinyi/icon-512.png", sizes: "512x512", type: "image/png" }],
  };
  return new NextResponse(JSON.stringify(m), { headers: { "content-type": "application/manifest+json", "cache-control": "no-store" } });
}
