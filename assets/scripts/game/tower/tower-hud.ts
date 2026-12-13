// 爬塔局内顶栏与「拆平才过关」的纯逻辑（界面 / 主循环接入时直接用；纯逻辑，不 import 'cc'）：
//   · towerHudInfo ≈ main.lua 第 6033–6047 行拼 cinfo（楼层、过图、剩余时间、拆除率、验收线、达标、特殊层短标签）；
//   · towerHudLine ≈ Hud.lua 第 3005–3029 行（UpdateContract 的爬塔分支）：「第N层 · mm:ss · d%/100%」或「第N层·前往目标」，
//     进度条（达标变绿）、验收线刻度（≥0.955 画在最右 = 100%）、剩 ≤30 秒变警告色并按秒脉动放大；
//   · crumbleRestTargets ≈ main.lua 第 528–550 行 crumbleTowerRest：拆到验收线（FULL_CLEAR = 0.96）时要把哪些楼的残渣一次塌光
//     （多栋地块层：本层主楼、不是保留楼、没塌过、还有格子；单栋层交给合同同口径的 onMainCleared）。
import { Tower } from './tower'

export interface TowerHudInfo {
  tower: true
  floor: number
  inTransit: boolean
  timeLeft: number
  demolish: number
  target: number
  met: boolean
  special: string | null
  specialOk: boolean
}

/** 拼局内顶栏信息（合同没在干活时返回 null，同原版） */
export function towerHudInfo(contract: { working(): boolean; def: any; timeLeft: number; demolish(): number; met(): boolean }): TowerHudInfo | null {
  if (!Tower.active()) return null
  if (!(contract.working() && contract.def)) return null
  const [sp, spOk] = Tower.hudSpecialText()
  return {
    tower: true,
    floor: Tower.displayFloor(),
    inTransit: Tower.inTransit(),
    timeLeft: contract.timeLeft,
    demolish: contract.demolish(),
    target: contract.def.target,
    met: contract.met(),
    special: sp,
    specialOk: spOk,
  }
}

/** 顶栏一行的显示（文字、进度条、刻度、紧急） */
export function towerHudLine(info: { floor?: number; inTransit?: boolean; timeLeft?: number; demolish?: number; target?: number; met?: boolean }) {
  const secs = Math.max(0, Math.ceil(info.timeLeft ?? 0))
  const pad = (n: number) => (n < 10 ? '0' + n : String(n))
  const tt = `${pad(Math.floor(secs / 60))}:${pad(secs % 60)}`
  const dp = Math.floor((info.demolish ?? 0) * 100 + 0.5)
  const target = info.target ?? 0.8
  // 爬塔拆平才过关：验收线 96%（剩余残渣自动全塌）按 100% 显示
  const tp = target >= 0.955 ? 100 : Math.floor(target * 100 + 0.5)
  const floor = info.floor ?? 1
  const line = info.inTransit ? `第${floor}层·前往目标` : `第${floor}层 · ${tt} · ${dp}%/${tp}%`
  const urgent = !info.inTransit && (info.timeLeft ?? 99) <= 30
  return {
    line,
    bar: info.demolish ?? 0,
    barOk: info.met || (info.demolish ?? 0) >= target,
    /** 刻度位置（0..1，进度条宽度的比例） */
    marker: target >= 0.955 ? 1.0 : target,
    urgent,
    /** 紧急时的放大倍数（每秒脉动一次） */
    pulse: urgent ? 1.0 + 0.08 * Math.max(0, Math.sin((info.timeLeft ?? 0) * Math.PI * 2)) : 1.0,
  }
}

/** 拆平过关时要一次塌光的楼（多栋地块层）；slots = District.plotSlots(def.level) 的 { wall, def } */
export function crumbleRestTargets<W extends { protected?: boolean; cleared?: boolean; solid: number }>(
  slots: { wall: W | null | undefined; def: { main?: boolean; keep?: boolean } | null | undefined }[]): W[] {
  const out: W[] = []
  for (const s of slots) {
    const w = s.wall
    if (w && s.def && s.def.main && !s.def.keep && !w.protected && !w.cleared && w.solid > 0) out.push(w)
  }
  return out
}
