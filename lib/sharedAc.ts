/**
 * スマホのみのとき: 効果音 (スマホ画面・車内画面) を、ASTRAEA の声と同じ 1 つの音の仕組み (いちばん外の __topAC) で鳴らす。
 *   iPhone の負担を減らし、電話やナビで止められたあとも全部いっしょに戻るように。
 *   スイッチ: 設定の「音をまとめる（スマホのみ）」を切る (localStorage cabOneAc = "0") と、今までどおり別々。
 *   保険: まとめた音が止まっている (起こせない) ときは null を返す → 呼ぶ側は今までどおり自分の音で鳴らす。
 *   iPad や、いつもの HIROSHI DRIVE + iPad のときは何もしない (null)
 */
export function oneAcOn(): boolean { try { return localStorage.getItem("cabOneAc") !== "0"; } catch { return true; } }
export function setOneAc(on: boolean) { try { localStorage.setItem("cabOneAc", on ? "1" : "0"); } catch { /* ignore */ } }
export function sharedAc(): AudioContext | null {
  if (typeof window === "undefined" || !oneAcOn()) return null;
  try {
    const w = window as any, t = window.top as any;
    // いちばん外 (お父さんのスマホの画面) は「スマホのみ」で車内画面を出しているときだけ。枠の中は呼ぶ側で PHONE のときだけ使う
    if (t === w && !w.__cabPhoneOnly) return null;
    const ac = t?.__topAC as AudioContext | undefined;
    if (!ac || ac.state === "closed") return null;
    if (ac.state !== "running") { try { void ac.resume().catch(() => {}); } catch { /* ignore */ } return null; }
    return ac;
  } catch { return null; }
}

/** スマホのみのとき: 位置・音楽の操作を、同じ iPhone の中で直接やり取りする (サーバーを往復しない)。設定で切ると今までどおり */
export function directOn(): boolean { try { return localStorage.getItem("cabDirect") !== "0"; } catch { return true; } }
export function setDirect(on: boolean) { try { localStorage.setItem("cabDirect", on ? "1" : "0"); } catch { /* ignore */ } }
/** 車内画面 (枠の中) が直接の受け渡しを最近使った (ms)。スマホ画面はこれを見て、サーバーへ送る回数を減らす */
export function directAlive(): boolean { try { const w = window as any; return !!w.__cabPhoneOnly && directOn() && Date.now() - (Number(w.__cabLocalSeen) || 0) < 6000; } catch { return false; } }
