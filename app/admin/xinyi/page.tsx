// 管理者専用：XINYI MODE (袁心一さん専用のお部屋アプリ) の設定  /admin/xinyi  (/admin 配下は middleware で保護)
import Link from "next/link";
import { headers } from "next/headers";
import QRCode from "qrcode";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { listDevices } from "@/lib/switchbot";
import { getXinyi, meterRead } from "@/lib/xinyi";
import XinyiAdmin from "./XinyiAdmin";

export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";
export const revalidate = 0;

export default async function XinyiPage() {
  const cfg = await getXinyi(true);
  const { data: rs } = await supabaseAdmin.from("rooms").select("slug, display_name, building").eq("is_active", true).order("display_name");
  const rooms = ((rs ?? []) as any[]).map((r) => ({ slug: String(r.slug), name: `${r.display_name}（${r.building || "Crane Nest"}）` }));
  // 温湿度計 (SwitchBot の一覧から。今の温度も出す)
  let meters: { id: string; name: string; t: number | null; h: number | null }[] = [];
  const creds = { token: process.env.SWITCHBOT_TOKEN ?? "", secret: process.env.SWITCHBOT_SECRET ?? "" };
  if (creds.token && creds.secret) {
    const l = await listDevices(creds).catch(() => null);
    const ms = (l?.deviceList ?? []).filter((d) => /meter|hub 2|hub2|woiosensor|thermo|温湿度/i.test(`${d.deviceType} ${d.deviceName}`));
    meters = await Promise.all(ms.slice(0, 12).map(async (d) => ({ id: d.deviceId, name: `${d.deviceName}（${d.deviceType}）`, ...(await meterRead(creds, d.deviceId)) })));
  }
  const host = headers().get("x-forwarded-host") || headers().get("host") || "crane-interigent-switch.vercel.app";
  const link = cfg.token ? `https://${host}/x/${cfg.token}` : "";
  const qr = link ? await QRCode.toDataURL(link, { margin: 1, width: 360 }).catch(() => "") : "";
  return (
    <main className="min-h-screen bg-[#0a0a0e] px-4 py-5 text-slate-100">
      <div className="mx-auto max-w-md">
        <Link href="/admin" className="inline-flex rounded-lg border border-white/15 bg-white/5 px-3 py-2 text-xs font-semibold text-slate-200">← 管理トップ</Link>
        <p className="mt-5 text-[10px] tracking-[0.45em] text-slate-400">ADMIN · SPECIAL GUEST</p>
        <h1 className="mt-2 text-2xl font-light tracking-wide">XINYI MODE</h1>
        <p className="text-xs text-slate-400">袁心一さん専用のお部屋アプリ</p>
        <XinyiAdmin cfg={cfg} rooms={rooms} meters={meters} link={link} qr={qr} />
      </div>
    </main>
  );
}
