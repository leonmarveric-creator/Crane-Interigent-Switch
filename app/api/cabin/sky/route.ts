import { NextResponse } from "next/server";
import { twoline2satrec, propagate, gstime, eciToEcf, ecfToLookAngles, degreesToRadians } from "satellite.js";
import { supabaseAdmin } from "@/lib/supabaseAdmin";

/*
 * 鶴屋の上空のスターリンク (接続の演出 satlink2.html 用)。
 * 軌道データ (CelesTrak の TLE) は 6 時間に 1 回だけ取り、Supabase Storage に置いて使い回す。
 * 取れないときは古いデータ (3 日以内) を使い、それも無ければ 503 → 演出側が見込みの値で流す。
 */
export const dynamic = "force-dynamic";
export const maxDuration = 20;

const SRC = "https://celestrak.org/NORAD/elements/gp.php?GROUP=starlink&FORMAT=tle";
const BUCKET = "sky-cache", PATH = "starlink-tle.txt";
const FRESH = 6 * 3600e3, STALE = 72 * 3600e3, RETRY = 30 * 60e3;
const SITE = { latitude: degreesToRadians(34.389), longitude: degreesToRadians(135.33), height: 0.05 };
const R2D = 180 / Math.PI;

type Rec = { n: string; s: ReturnType<typeof twoline2satrec> };
let mem: { at: number; recs: Rec[] } | null = null;
let lastTry = 0;
let last: { t: number; body: any } | null = null;
let wxMem: { t: number; mm: number; code: number; cloud: number } | null = null;

// 鶴屋の今の天気 (Open-Meteo)。10 分に 1 回だけ取る。取れなければ null (= 雨なし)
async function weather() {
  if (wxMem && Date.now() - wxMem.t < 10 * 60e3) return wxMem;
  try {
    const r = await fetch("https://api.open-meteo.com/v1/forecast?latitude=34.389&longitude=135.33&current=precipitation,weather_code,cloud_cover&timezone=Asia%2FTokyo", { cache: "no-store", signal: AbortSignal.timeout(2500) });
    if (!r.ok) return wxMem;
    const c = (await r.json())?.current;
    if (!c || typeof c.precipitation !== "number") return wxMem;
    wxMem = { t: Date.now(), mm: c.precipitation, code: Number(c.weather_code) || 0, cloud: Number(c.cloud_cover) || 0 };
    return wxMem;
  } catch { return wxMem; }
}

function parse(txt: string): Rec[] {
  const L = txt.split(/\r?\n/).map(s => s.trimEnd()).filter(Boolean);
  const out: Rec[] = [];
  for (let i = 0; i + 2 < L.length; i++) {
    if (!L[i + 1]?.startsWith("1 ") || !L[i + 2]?.startsWith("2 ")) continue;
    const n = L[i].trim();
    if (!/^STARLINK/.test(n) || /\[DTC\]/.test(n)) { i += 2; continue; }
    try { const s = twoline2satrec(L[i + 1], L[i + 2]); if (!s.error) out.push({ n, s }); } catch {}
    i += 2;
  }
  return out;
}

async function readStore(): Promise<{ at: number; txt: string } | null> {
  try {
    const { data } = await supabaseAdmin.storage.from(BUCKET).download(PATH);
    if (!data) return null;
    const txt = await data.text();
    const m = /^#(\d{13})\n/.exec(txt);
    return m ? { at: Number(m[1]), txt: txt.slice(m[0].length) } : null;
  } catch { return null; }
}

async function writeStore(at: number, txt: string) {
  const body = new Blob([`#${at}\n${txt}`], { type: "text/plain" });
  const up = () => supabaseAdmin.storage.from(BUCKET).upload(PATH, body, { upsert: true, contentType: "text/plain" });
  let { error } = await up();
  if (error) { await supabaseAdmin.storage.createBucket(BUCKET, { public: false }).catch(() => null); ({ error } = await up()); }
}

async function fetchSrc(): Promise<string | null> {
  try {
    const r = await fetch(SRC, { cache: "no-store", signal: AbortSignal.timeout(8000), headers: { "user-agent": "CraneNest-satlink/1.0" } });
    if (!r.ok) return null;
    const t = await r.text();
    return (t.match(/\n1 /g)?.length ?? 0) > 1000 ? t : null;
  } catch { return null; }
}

async function sats(): Promise<Rec[] | null> {
  const now = Date.now();
  if (mem && now - mem.at < FRESH) return mem.recs;
  const st = await readStore();
  if (st && now - st.at < FRESH) { mem = { at: st.at, recs: parse(st.txt) }; return mem.recs; }
  if (now - lastTry > RETRY) {
    lastTry = now;
    const t = await fetchSrc();
    if (t) {
      const recs = parse(t);
      if (recs.length > 1000) { mem = { at: now, recs }; await writeStore(now, t).catch(() => null); return recs; }
    }
  }
  if (st && now - st.at < STALE && (!mem || st.at > mem.at)) mem = { at: st.at, recs: parse(st.txt) };
  return mem && now - mem.at < STALE ? mem.recs : null;
}

export async function GET() {
  const H = { "cache-control": "no-store" };
  if (last && Date.now() - last.t < 15000) return NextResponse.json(last.body, { headers: H });
  const [recs, wx] = await Promise.all([sats(), weather()]);
  if (!recs) return NextResponse.json({ ok: false }, { status: 503, headers: H });
  const now = new Date(), g = gstime(now);
  let total = 0, v25 = 0, v40 = 0;
  let best = { n: "", el: -90, az: 0, km: 0 };
  for (const r of recs) {
    const pv = propagate(r.s, now);
    const p = pv && pv.position;
    if (!p || typeof p === "boolean") continue;
    total++;
    const la = ecfToLookAngles(SITE, eciToEcf(p, g));
    const el = la.elevation * R2D;
    if (el < 25) continue;
    v25++; if (el >= 40) v40++;
    if (el > best.el) best = { n: r.n, el, az: la.azimuth * R2D, km: la.rangeSat };
  }
  if (!v25) return NextResponse.json({ ok: false }, { status: 503, headers: H });
  // 切り替え待機は仰角 40° 以上の数で決める (多いほど次の衛星の候補が多い)
  // 雨: 0.5mm/h 未満 = なし、4mm/h 未満 = 雨、それ以上 = 強い雨 (速度が落ち、遅延が増え、待機が 1 機減る)
  const mm = wx ? Math.round(wx.mm * 10) / 10 : 0;
  const rain = mm >= 4 ? 2 : mm >= 0.5 ? 1 : 0;
  const wxs = !wx ? null : rain ? "rain" : (wx.cloud >= 60 || [2, 3, 45, 48].includes(wx.code)) ? "cloud" : "clear";
  const sb = Math.max(0, (v40 >= 18 ? 2 : v40 >= 8 ? 1 : 0) - (rain ? 1 : 0));
  const hops = 2 + (best.el < 65 ? 1 : 0) + (v40 < 10 ? 1 : 0);
  const j = () => Math.random() * 2 - 1;
  const slow = rain === 2 ? 0.65 : rain ? 0.85 : 1;
  const lat = Math.round(20 + hops * 3 + (90 - best.el) * 0.15 + j() * 2 + (rain === 2 ? 8 : rain ? 3 : 0));
  const dl = Math.round(Math.min(260, 110 + v40 * 6 + j() * 12) * slow);
  const ul = Math.round(Math.min(38, 10 + v40 * 0.9 + j() * 3) * slow);
  const body = {
    ok: true, total, v25, v40, sb, hops, lat, dl, ul, rain, mm, wx: wxs,
    best: { n: best.n, el: Math.round(best.el), az: Math.round(best.az), km: Math.round(best.km) },
    tle: mem ? new Date(mem.at).toISOString() : null,
  };
  last = { t: Date.now(), body };
  return NextResponse.json(body, { headers: H });
}
