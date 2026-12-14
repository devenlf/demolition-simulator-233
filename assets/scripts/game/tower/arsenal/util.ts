// 超级武器模块共用的小工具 + ctx 的类型（≈ 原版 Game/TowerArsenal.lua 的 PerpAxes / CritFactor，和 main.lua ars_.ensureCtx 拼出来的 ctx 字段）。
// 武器模块（chain_hammer.ts …）只 import 这里，不 import tower-arsenal.ts（注册表反过来 import 武器模块，免得循环引用）。
// 向量用纯 { x, y, z }（原版 UrhoX 左手系：x 右、y 上、z 前），Vector3 运算写成 add / sub / mul。
import type { Wall } from '../../wall'
import type { ArsenalQuota } from '../arsenal-frame'
import type { ArsenalRayHit, SolidCellPick } from './damage'

export interface V3 { x: number; y: number; z: number }
export type Rgb = readonly [number, number, number] | readonly number[]

export const v = (x: number, y: number, z: number): V3 => ({ x, y, z })
export const add = (a: V3, b: V3): V3 => ({ x: a.x + b.x, y: a.y + b.y, z: a.z + b.z })
export const sub = (a: V3, b: V3): V3 => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z })
export const mul = (a: V3, s: number): V3 => ({ x: a.x * s, y: a.y * s, z: a.z * s })
/** a + d × s（原版 origin + dir * s） */
export const along = (a: V3, d: V3, s: number): V3 => ({ x: a.x + d.x * s, y: a.y + d.y * s, z: a.z + d.z * s })
export const len = (a: V3): number => Math.sqrt(a.x * a.x + a.y * a.y + a.z * a.z)
export function cross(a: V3, b: V3): V3 {
  return { x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x }
}

/** 主轴正交基 right, up（≈ TowerArsenal.PerpAxes；dir 不必归一） */
export function perpAxes(dir: V3): [V3, V3] {
  const l = len(dir)
  const d = l === 0 ? v(0, 0, 0) : mul(dir, 1 / l)
  const ref = Math.abs(d.y) < 0.92 ? v(0, 1, 0) : v(1, 0, 0)
  let right = cross(ref, d)
  const rl = len(right)
  right = rl < 1e-4 ? v(1, 0, 0) : mul(right, 1 / rl)
  let up = cross(d, right)
  const ul = len(up)
  up = ul === 0 ? v(0, 0, 0) : mul(up, 1 / ul)
  return [right, up]
}

/**
 * 命中处 / 作用区域里非保留实体楼的最大格子尺寸（≈ 原版 1c2e7b6 TowerArsenal.TargetCellInfo，e8fc2ac；_shared.lua 的 Shared.TargetCellInfo 先走它）：
 * [cell, cs = max(1, cell / 0.25), 那栋墙]。0.25 米的楼严格返回 [0.25, 1]；命中的是保留楼时只记墙、格径仍按 0.25。
 * 再看 ctx.Walls() 里还有实心格、包围盒和 pos 外扩 searchR（≥0.5，默认 1.5）相交、格子更大的楼（后面的覆盖前面的）。
 */
export function targetCellInfo(ctx: { Walls?: () => readonly Wall[] } | null | undefined, hit: { wall?: Wall | null } | null | undefined,
  pos: V3 | null | undefined, searchR?: number | null): [number, number, Wall | null] {
  let bestCell = 0.25
  let bestWall: Wall | null = null
  const hw = hit ? hit.wall : null
  if (hw && !hw.protected && hw.cell && hw.cell > bestCell) {
    bestCell = hw.cell
    bestWall = hw
  } else if (hw && hw.cell && bestCell <= 0.25) {
    bestWall = hw
  }
  const walls = ctx && ctx.Walls ? ctx.Walls() : null
  if (walls && pos) {
    const r = Math.max(0.5, searchR ?? 1.5)
    const px = pos.x, py = pos.y, pz = pos.z
    for (const w of walls) {
      if (w && !w.protected && (w.solid || 0) > 0 && w.cell && w.cell > bestCell) {
        const [wx0, wy0, wz0, wx1, wy1, wz1] = w.bounds()
        if (px + r >= wx0 && px - r <= wx1 && py + r >= wy0 && py - r <= wy1 && pz + r >= wz0 && pz - r <= wz1) {
          bestCell = w.cell
          bestWall = w
        }
      }
    }
  }
  return [bestCell, Math.max(1.0, bestCell / 0.25), bestWall]
}

/** 本次攻击的暴击系数（≈ TowerArsenal.CritFactor）：[倍率, 是否暴击] */
export function critFactor(ctx: any): [number, boolean] {
  const b = ctx && ctx.boost
  if (b) {
    if (b.critRolled) return [b.isCrit ? (b.critMul ?? 2.0) : 1.0, b.isCrit === true]
    if (b.isCrit != null) return [b.isCrit ? (b.critMul ?? 2.0) : 1.0, b.isCrit === true]
  }
  if (ctx && typeof ctx.isCrit === 'boolean') {
    const cm = ctx.critMul ?? (b ? b.critMul : undefined) ?? 2.0
    return [ctx.isCrit ? cm : 1.0, ctx.isCrit === true]
  }
  if (ctx && typeof ctx.RollCrit === 'function') {
    const [m, isCrit] = ctx.RollCrit()
    return [isCrit ? m : 1.0, isCrit === true]
  }
  return [1.0, false]
}

/** ctx.boost（≈ ars_.makeCtx 第 2628–2642 行写的那些） */
export interface ArsenalBoost {
  dmg: number; toolDmg: number; dmgMul: number
  radius: number; ultDmg: number; ultRadius: number; shockMul: number
  range: number; rangeAdd: number
  lv: number; level: number; critMul: number; isCrit: boolean; critRolled: boolean
  power: number; swingMul: number
}

/** ctx.Fx（≈ V2.TowerFx 的 M4 公共接口；Root() 换成 ArsenalFxRoot：武器自己挂的世界模型） */
export interface ArsenalFx {
  SpawnBurst(pos: V3, maxRadius?: number, color?: Rgb, life?: number): void
  SpawnRing(pos: V3, maxRadius?: number, color?: Rgb, life?: number, rot?: { w: number; x: number; y: number; z: number } | null): void
  SpawnBeam(p0: V3, p1: V3, radius?: number, color?: Rgb, life?: number): void
  SpawnArcChain(p0: V3, p1: V3, color?: Rgb, segments?: number, jitter?: number, life?: number): void
  SpawnDebrisBurst(pos: V3, count?: number, matKey?: string, spark?: boolean, speed?: number): void
  ScreenFlash(color?: Rgb | null, dur?: number, alpha?: number): void
  /** 武器自己挂的场景节点的根（cluster_gun 的粘弹、flail 的甩球残影）；没有时 null */
  Root(): import('./fx-root').ArsenalFxRoot | null
}

/** 武器模块拿到的 ctx（≈ main.lua ars_.ensureCtx / makeCtx；同一个对象每次就地改，模块别存它的字段引用） */
export interface ArsenalCtx {
  origin: V3
  dir: V3
  muzzle: V3
  equipped: boolean
  held: boolean
  realDt: number | null
  lv: number
  level: number
  isBoss: boolean
  owner: { x: number; y: number; z: number; yaw: number; pitch: number; lv: number; level: number; isTower: boolean; isBoss: boolean; tool: any }
  boost: ArsenalBoost
  RollCrit(): [number, boolean]
  Walls(): readonly Wall[]
  MainWall(): Wall | null
  /** 当前目标楼的综合耐久缩放 hpMul × towerHpMul（≈ 1c2e7b6 ctx.HpScale，7956a10；flail / quake_piler 截断上限用） */
  HpScale(): number
  IsBoss(): boolean
  BeginQuota(totalCap: number, modIdOverride?: string | null): ArsenalQuota
  /** ≈ ctx.Settle → [这次掉了几格, 掉了的 + 还排着的] */
  Settle(wallOrList: Wall | Wall[] | null | undefined, maxCellsOrOpts?: number | { maxCells?: number | null; quota?: ArsenalQuota | null } | null): [number, number]
  SettleAll(maxCellsOrOpts?: number | { maxCells?: number | null; quota?: ArsenalQuota | null } | null): [number, number]
  /** ≈ ctx.Damage → 打碎格数（第二个返回值 { destroyed, damaged, blocked } 在 lastDamageInfo） */
  Damage(x: number, y: number, z: number, radius: number, dmg: number, power: number, opts?: any): number
  DamageBox(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, dmg: number | null, power: number, opts?: any): number
  lastDamageInfo: { destroyed: number; damaged: number; blocked?: boolean } | null
  Raycast(o: V3, d: V3, maxDist?: number | null, opts?: any): ArsenalRayHit | null
  RaycastAll(o: V3, d: V3, maxDist?: number | null, maxHits?: number | null): ArsenalRayHit[]
  FindSolidCells(cx: number, cy: number, cz: number, radius?: number, maxCount?: number, minSep?: number, excludePos?: V3 | null): SolidCellPick[]
  Fx: ArsenalFx
  Sfx: { Play(name: string, opts?: any): void }
  /** ≈ ctx.PullDebris(center, radius, strength)（M4b 黑洞 / 龙卷风用；233 的碎渣还没有球形吸附时返回 [0, 0]） */
  PullDebris(center: V3 | null, radius?: number, strength?: number): [number, number]
  Shake(intensity?: number): void
  KickFov(deg?: number): void
  KickPitch(deg?: number): void
  Hitstop(sec?: number): void
  Slowmo(sec?: number): void
  Toast(text: string, color?: any, dur?: number): void
  Float(pos: V3, text: string, color?: any, size?: number): void
  Now(): number
}

/** 武器模块挂到注册表模块对象上的函数（≈ 原版 Arsenal/<id>.lua 返回的 W 上的函数） */
export interface ArsenalImpl {
  Fire?: (ctx: ArsenalCtx, charge?: number) => any
  Swing?: (ctx: ArsenalCtx, charge?: number) => any
  Skill?: (ctx: ArsenalCtx) => any
  Update?: (dt: number, ctx: ArsenalCtx) => any
  HasActive?: () => boolean
  Release?: (ctx?: ArsenalCtx) => any
  Clear?: () => any
  SyncStats?: (lv: number) => any
  AimText?: (ctx?: ArsenalCtx) => string | null | undefined
  SkillCooldown?: (lv: number) => number
  _DebugState?: () => any
}
