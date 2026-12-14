// 超级武器的 ctx 对象 ≈ 原版 2bf27d7 main.lua ars_.ensureCtx（第 2042–2527 行；1c2e7b6 加了 HpScale，第 2117–2171 行）：建一次、每次出手 / 更新就地改字段（makeCtx 在主循环 main/arsenal-glue.ts）。
// 墙体接口走 ./damage.ts（Damage / DamageBox / Raycast / RaycastAll / FindSolidCells）+ ./settle.ts（Settle / SettleAll），
// 预算 / 配额走 ../arsenal-frame.ts（BeginQuota），场景反馈（特效 / 音效 / 震屏 / 顿帧 / 提示 / 飘字 / 吸碎渣）由 CtxEnv 注入。
// 纯逻辑，不 import 'cc'。和原版的差别：Lua 多返回值换成——Damage / DamageBox 返回打碎格数、第二个返回值放 ctx.lastDamageInfo；Settle 返回 [掉了几格, 合计]。
import type { Wall } from '../../wall'
import { ArsenalFrame } from '../arsenal-frame'
import { ArsenalSettle } from './settle'
import { arsenalDamage, arsenalDamageBox, arsenalFindSolidCells, arsenalRaycast, arsenalRaycastAll, DamageHost, DamageState } from './damage'
import type { ArsenalBoost, ArsenalCtx, ArsenalFx, V3 } from './util'

export interface CtxEnv {
  damage: DamageHost
  /** ≈ ars_.tool / ars_.pow / ars_.towerOn（makeCtx 每次改） */
  state: DamageState
  /** ≈ ars_.isBoss */
  isBoss(): boolean
  /** ≈ ctx.RollCrit：爬塔里 Tower.RollCrit()，否则 [1, false] */
  rollCrit(): [number, boolean]
  /** ≈ Site.main */
  mainWall(): Wall | null
  /** ≈ ctx.HpScale（1c2e7b6 main.lua ensureCtx：Site.main / District 本层主楼的 hpMul × towerHpMul，爬塔兜底 Tower.HpMul；没有就 1） */
  hpScale?(): number
  fx: ArsenalFx
  sfx(name: string, opts?: any): void
  shake(intensity: number): void
  kickFov(deg: number): void
  kickPitch(deg: number): void
  /** hitstop_ = max(hitstop_, sec) */
  hitstop(sec: number): void
  /** slowmo_ = max(slowmo_, sec) */
  slowmo(sec: number): void
  toast(text: string, color: any, dur: number): void
  float(pos: V3, text: string, color: any, size: number): void
  /** arsenalTime_：武器模块单调仿真时钟（秒） */
  now(): number
  /** ≈ Debris.PullSphere（M4b 黑洞 / 龙卷风；没有就 [0, 0]） */
  pullDebris?(center: V3 | null, radius: number, strength: number): [number, number]
}

function newBoost(): ArsenalBoost {
  return {
    dmg: 1.0, toolDmg: 1.0, dmgMul: 1.0, radius: 1.0, ultDmg: 1.0, ultRadius: 1.0, shockMul: 1.0,
    range: 1.0, rangeAdd: 0.0, lv: 1, level: 1, critMul: 1.0, isCrit: false, critRolled: false, power: 1, swingMul: 1.0,
  }
}

/** 建 ctx（≈ ensureCtx）。默认值同原版第 2046–2066 行 */
export function createArsenalCtx(env: CtxEnv): ArsenalCtx {
  const ctx: ArsenalCtx = {
    origin: { x: 0, y: 0, z: 0 },
    dir: { x: 0, y: 0, z: 1 },
    muzzle: { x: 0, y: 0, z: 0 },
    equipped: false,
    held: false,
    realDt: 0.0,
    lv: 1,
    level: 1,
    isBoss: false,
    owner: { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, lv: 1, level: 1, isTower: false, isBoss: false, tool: null },
    boost: newBoost(),
    lastDamageInfo: null,
    RollCrit: () => (env.state.towerOn ? env.rollCrit() : [1.0, false]),
    Walls: () => env.damage.walls(),
    MainWall: () => env.mainWall(),
    HpScale: () => (env.hpScale ? env.hpScale() : 1.0),
    IsBoss: () => env.isBoss(),
    BeginQuota: (totalCap: number, modIdOverride?: string | null) => ArsenalFrame.beginQuota(totalCap, modIdOverride),
    Settle: (wallOrList, maxCellsOrOpts) => ArsenalSettle.settle(env.damage.walls(), wallOrList, maxCellsOrOpts),
    SettleAll: (maxCellsOrOpts) => ArsenalSettle.settle(env.damage.walls(), null, maxCellsOrOpts),
    Damage: (x, y, z, radius, dmg, power, opts) => {
      const [n, info] = arsenalDamage(env.damage, env.state, x, y, z, radius, dmg, power, opts)
      ctx.lastDamageInfo = info
      return n
    },
    DamageBox: (x0, y0, z0, x1, y1, z1, dmg, power, opts) => {
      const [n, info] = arsenalDamageBox(env.damage, env.state, x0, y0, z0, x1, y1, z1, dmg, power, opts)
      ctx.lastDamageInfo = info
      return n
    },
    Raycast: (o, d, maxDist, opts) => arsenalRaycast(env.damage, env.state, o ?? ctx.origin, d ?? ctx.dir, maxDist, opts),
    RaycastAll: (o, d, maxDist, maxHits) => arsenalRaycastAll(env.damage, env.state, o ?? ctx.origin, d ?? ctx.dir, maxDist, maxHits),
    FindSolidCells: (cx, cy, cz, radius, maxCount, minSep, excludePos) => arsenalFindSolidCells(env.damage, cx, cy, cz, radius, maxCount, minSep, excludePos),
    Fx: env.fx,
    Sfx: { Play: (name: string, opts?: any) => env.sfx(name, opts) },
    PullDebris: (center, radius, strength) => (env.pullDebris ? env.pullDebris(center, radius ?? 8.0, strength ?? 24.0) : [0, 0]),
    Shake: (intensity) => env.shake(intensity ?? 0.25),
    KickFov: (deg) => env.kickFov(deg ?? 3.0),
    KickPitch: (deg) => env.kickPitch(deg ?? 1.0),
    Hitstop: (sec) => env.hitstop(sec ?? 0.04),
    Slowmo: (sec) => env.slowmo(sec ?? 0.2),
    Toast: (text, color, dur) => env.toast(text, color ?? null, dur ?? 1.8),
    Float: (pos, text, color, size) => env.float(pos, text, color ?? null, size ?? 22),
    Now: () => env.now(),
  }
  return ctx
}
