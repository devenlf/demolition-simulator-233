// 超级武器共用辅助 ≈ 原版 2bf27d7 scripts/Game/Arsenal/_shared.lua（1063 行，行号指它；1c2e7b6 ea83b40 加的 TargetCellInfo / GridRadius / Damage 按格径放宽另注 1c2e7b6 行号）：
//   · ArsenalShared（M0 起，原在 ../arsenal-frame.ts，爬塔 M4b 挪到这里、那边照旧导出）：ResolveCtx 的倍率合并、Boss 层大招 60% 配额
//     （同一波共用句柄、按持有者计数释放 / 转交 / 按模块清）、Settle 返回值解析、Boss 收尾塌方队列（每次 2600 格、隔一帧、2 秒超时）、IsPaused。
//   · Shared（爬塔 M4b：空袭 / 黑洞 / 核爆 / 龙卷风四把双模武器用）：ctx 解析、伤害 / 射线 / 结算 / 吸碎渣的适配（Lua 多返回值 → 数组）、
//     受影响墙体收集、保护楼判定、碎屑 / 粉尘、核爆全屏闪白计时、暂停判定、特效节点（EnsureFxNode / RemoveFxNode → ./fx-scene.ts）、叠加材质。
// 挪出来是为了不绕回注册表：tower-arsenal.ts → arsenal/index → 武器模块 → 这里（不再 import ../arsenal-frame 的值，那边 import 注册表）。
// 和原版的差别：Debris.SpawnChip / SpawnDust、math.random、Tower / TowerCards / AdService / PauseMenu 的状态、Scene_ 走 setM4bEnv 注入
// （默认 game/debris.ts 的全局碎渣 + Math.random、不暂停、没有场景），主循环 main/arsenal-glue.ts 接上；os.clock 计时（BeginStepTimer / GetStepExtMs，
// 只进原版的调试统计）不搬。纯逻辑，不 import 'cc'；向量用 {x,y,z}。
import type { ArsenalQuota } from '../arsenal-frame'
import type { Wall } from '../../wall'
import { Debris } from '../../debris'
import { additive, MatSpec } from '../../art/mat-spec'
import { FxNode, FxScene } from './fx-scene'
import { targetCellInfo } from './util'

const max = Math.max, min = Math.min, floor = Math.floor

// ---------------------------------------------------------------- _shared.lua 的纯逻辑

export interface Vec3 { x: number; y: number; z: number }

/** Lua 的真值（nil / false 以外都算真，0 也是真） */
function lt(v: any): boolean { return v !== undefined && v !== null && v !== false }

/** Settle 返回值解析：[done, processed, remain] ≈ parseSettleRet */
export function parseSettleRet(r1: any, r2: any): [boolean, number, number] {
  if (typeof r1 === 'boolean') {
    const cells = typeof r2 === 'number' ? max(0, floor(r2)) : 0
    return [r1, cells, r1 ? 0 : cells]
  } else if (typeof r1 === 'number') {
    const processed = max(0, floor(r1))
    if (typeof r2 === 'boolean') return [r2, processed, r2 ? 0 : processed]
    const totalOrRemain = typeof r2 === 'number' ? max(0, floor(r2)) : processed
    const remain = max(0, totalOrRemain - processed)
    return [remain <= 0, processed, remain]
  } else if (r1 && typeof r1 === 'object') {
    const done = r1.done !== false
    const cells = typeof r1.cells === 'number' ? max(0, floor(r1.cells)) : 0
    return [done, cells, done ? 0 : cells]
  }
  return [true, 0, 0]
}

let bossQuota_: ArsenalQuota | null = null
let bossMainWall_: any = null
let bossOwners_ = new Map<any, string>()

export const ArsenalShared = {
  /** ctx 的倍率合并（≈ ResolveCtx 的数值部分：dmg / radius / range / crit / level / power / isBoss / shockMul） */
  resolveCtx(ctx: any, tool: any, fallback: { origin: Vec3; dir: Vec3; level?: (id: string) => number; isBoss?: () => boolean; now?: () => number }) {
    ctx = ctx || {}
    const origin: Vec3 = ctx.origin ?? fallback.origin
    const rawDir: Vec3 = ctx.dir ?? fallback.dir
    const len = Math.sqrt(rawDir.x * rawDir.x + rawDir.y * rawDir.y + rawDir.z * rawDir.z)
    const dir = len > 1e-5 ? { x: rawDir.x / len, y: rawDir.y / len, z: rawDir.z / len } : { x: 0, y: 0, z: 1 }
    const muzzle: Vec3 = ctx.muzzle ?? { x: origin.x + dir.x * 0.55, y: origin.y + dir.y * 0.55, z: origin.z + dir.z * 0.55 }
    const num = (v: any) => (typeof v === 'number' ? v : (typeof v === 'string' && v.trim() !== '' && isFinite(Number(v)) ? Number(v) : undefined))
    let dmgMul = num(ctx.dmgMul) ?? 1.0
    let radiusMul = num(ctx.radiusMul) ?? 1.0
    let rangeMul = num(ctx.rangeMul) ?? 1.0
    let rangeAdd = num(ctx.rangeAdd) ?? 0.0
    let critMul = num(ctx.critMul) ?? 1.0
    let isCrit: any = ctx.isCrit
    let level = num(ctx.level) ?? num(ctx.lv)
    let power = num(ctx.power) ?? (tool && tool.power) ?? 6
    let isBoss: any = ctx.isBoss
    const boost = ctx.boost
    if (typeof boost === 'number') {
      dmgMul = dmgMul * boost
    } else if (boost && typeof boost === 'object') {
      // Lua 的真假：只有 nil / false 是假（0 也算真）
      if (lt(boost.dmg)) dmgMul = dmgMul * boost.dmg
      else if (lt(boost.dmgMul)) dmgMul = dmgMul * boost.dmgMul
      if (lt(boost.radius)) radiusMul = radiusMul * boost.radius
      else if (lt(boost.radiusMul)) radiusMul = radiusMul * boost.radiusMul
      if (boost.range != null) rangeMul = rangeMul * (num(boost.range) ?? 1.0)
      else if (boost.rangeAdd != null) rangeAdd = rangeAdd + (num(boost.rangeAdd) ?? 0.0)
      if (boost.isCrit != null) {
        isCrit = boost.isCrit === true
        critMul = isCrit ? (num(boost.critMul) ?? 2.0) : 1.0
      }
      if (level == null && (lt(boost.level) || lt(boost.lv))) level = num(lt(boost.level) ? boost.level : boost.lv)
      if (lt(boost.power)) power = boost.power
      if (isBoss == null && boost.isBoss != null) isBoss = boost.isBoss
    }
    if (!boost || typeof boost !== 'object' || boost.isCrit == null) {
      if (isCrit != null) {
        isCrit = isCrit === true
        critMul = isCrit ? critMul : 1.0
      } else if (typeof ctx.RollCrit === 'function') {
        const [cm, ic] = ctx.RollCrit()
        isCrit = ic === true
        critMul = isCrit ? (num(cm) ?? 2.0) : 1.0
      } else {
        isCrit = false
        critMul = 1.0
      }
    }
    if (isCrit && critMul > 1.0) dmgMul = dmgMul * critMul
    if (level == null && fallback.level && tool) level = fallback.level(tool.id)
    level = max(1, floor(level ?? 1))
    if (isBoss == null) isBoss = fallback.isBoss ? fallback.isBoss() : false
    const now = typeof ctx.Now === 'function' ? (ctx.Now() ?? 0.0) : (fallback.now ? fallback.now() : 0.0)
    const shockMul = (boost && typeof boost === 'object' ? num(boost.shockMul) : undefined) ?? num(ctx.shockMul) ?? 1.0
    return { raw: ctx, origin, dir, muzzle, dmgMul, radiusMul, rangeMul, rangeAdd, critMul, shockMul, isCrit: isCrit === true, level, power, isBoss: isBoss === true, now }
  },

  /** 当前非保留目标楼剩余格数（≈ RemainingTargetCells，只走 ctx 接口） */
  remainingTargetCells(ctx: any): number {
    if (ctx && typeof ctx.GetRemainingCells === 'function') return max(0, floor(ctx.GetRemainingCells() ?? 0))
    if (ctx && typeof ctx.MainWall === 'function') {
      const mw = ctx.MainWall()
      if (mw && !mw.protected) return max(0, floor(mw.solid ?? 0))
    }
    if (ctx && typeof ctx.Walls === 'function') {
      let sum = 0
      for (const w of ctx.Walls() || []) if (!w.protected) sum += (w.solid ?? 0)
      return sum
    }
    return 0
  },

  isBossContext(ctx: any, fallback?: () => boolean): boolean {
    if (ctx && typeof ctx.IsBoss === 'function') return ctx.IsBoss() === true
    if (ctx && ctx.isBoss != null) return ctx.isBoss === true
    if (ctx && ctx.boost && typeof ctx.boost === 'object' && ctx.boost.isBoss != null) return ctx.boost.isBoss === true
    return fallback ? fallback() : false
  },

  /**
   * Boss 层大招：取或复用共享配额句柄（上限 = 当前剩余目标格 × ratio，默认 0.60；同一波连放共用，主楼换了或没人持有就重开）
   * ≈ AcquireBossQuota。非 Boss 层返回 null（不限）。
   */
  acquireBossQuota(ctx: any, modId: string | null, ownerObj: any, ratio?: number | null, isBossHint?: boolean | null, bossFallback?: () => boolean): ArsenalQuota | null {
    if (isBossHint === false || (isBossHint == null && !ArsenalShared.isBossContext(ctx, bossFallback))) return null
    const curMain = (ctx && typeof ctx.MainWall === 'function') ? ctx.MainWall()
      : (ctx && typeof ctx.Walls === 'function' ? (ctx.Walls() || [])[0] ?? null : null)
    if (bossQuota_ != null && ((curMain != null && bossMainWall_ != null && curMain !== bossMainWall_) || bossOwners_.size === 0)) {
      bossQuota_ = null
      bossMainWall_ = null
      bossOwners_ = new Map()
    }
    if (bossQuota_ == null) {
      const startCells = ArsenalShared.remainingTargetCells(ctx)
      const cap = floor(startCells * (ratio ?? 0.60))
      bossQuota_ = (ctx && typeof ctx.BeginQuota === 'function') ? ctx.BeginQuota(cap) : null
      bossMainWall_ = curMain
    }
    if (bossQuota_ != null && ownerObj != null) bossOwners_.set(ownerObj, modId ?? 'm4b')
    return bossQuota_
  },

  transferBossQuota(oldOwner: any, newOwner: any, modId?: string | null): void {
    const tag = (oldOwner != null ? bossOwners_.get(oldOwner) : undefined) ?? modId ?? 'm4b'
    if (oldOwner != null) bossOwners_.delete(oldOwner)
    if (newOwner != null && bossQuota_ != null) bossOwners_.set(newOwner, tag)
  },

  releaseBossQuota(ownerObj: any): void {
    if (ownerObj != null) bossOwners_.delete(ownerObj)
    if (bossOwners_.size === 0) {
      bossQuota_ = null
      bossMainWall_ = null
    }
  },

  clearBossQuotaForMod(modId: string): void {
    for (const [k, v] of Array.from(bossOwners_)) if (v === modId) bossOwners_.delete(k)
    if (bossOwners_.size === 0) {
      bossQuota_ = null
      bossMainWall_ = null
    }
  },

  bossQuota(): ArsenalQuota | null { return bossQuota_ },
  bossOwnerCount(): number { return bossOwners_.size },

  /** 触发支撑 / 分帧塌落（≈ Settle：只结算明确给出的墙；没给墙不结算）→ [done, settled, remain] */
  settle(ctx: any, opts: any): [boolean, number, number] {
    if (ctx && typeof ctx.Settle === 'function') {
      const cap = opts && (opts.maxCells ?? opts.maxCellsPerFrame)
      const q = opts ? opts.quota : null
      const settleArg = q != null ? { maxCells: cap ?? 2400, quota: q } : (cap ?? 2400)
      if (opts && Array.isArray(opts.walls)) {
        const live = opts.walls.filter((w: any) => w && !w.protected && (w.solid ?? 0) > 0)
        if (live.length === 0) return [true, 0, 0]
        const [r1, r2] = ctx.Settle(live.length === 1 ? live[0] : live, settleArg)
        return parseSettleRet(r1, r2)
      } else if (opts && opts.wall != null) {
        const w = opts.wall
        if (w.protected || (w.solid ?? 0) <= 0) return [true, 0, 0]
        const [r1, r2] = ctx.Settle(w, settleArg)
        return parseSettleRet(r1, r2)
      }
      return [true, 0, 0]
    } else if (ctx && typeof ctx.Collapse === 'function') {
      const [r1, r2] = ctx.Collapse(opts)
      if (typeof r1 === 'boolean') {
        const cells = typeof r2 === 'number' ? max(0, floor(r2)) : 0
        return [r1, cells, r1 ? 0 : cells]
      }
      return [true, 0, 0]
    }
    return [true, 0, 0]
  },

  /** Boss 大招主体结束：首轮配额结算，还有残余塌方且没触顶就排进 tailList 跨帧收尾 ≈ FinishOrQueueBossSettle */
  finishOrQueueBossSettle(tailList: any[], ctx: any, quota: ArsenalQuota | null, token: any, settleOpts: any): void {
    const walls = settleOpts ? settleOpts.walls : null
    if (!Array.isArray(walls) || walls.length === 0) {
      ArsenalShared.releaseBossQuota(token)
      return
    }
    const optsCopy = { maxCells: (settleOpts ? settleOpts.maxCells : null) ?? 2600, pos: settleOpts && settleOpts.pos, radius: settleOpts && settleOpts.radius, walls, incremental: true, quota }
    if (!quota) {
      ArsenalShared.settle(ctx, optsCopy)
      ArsenalShared.releaseBossQuota(token)
      return
    }
    if (quota.exhausted()) {
      ArsenalShared.settle(ctx, { walls, maxCells: 0, quota })
      ArsenalShared.releaseBossQuota(token)
      return
    }
    const [done, , remain] = ArsenalShared.settle(ctx, optsCopy)
    if (quota.exhausted() || (done !== false && (remain ?? 0) === 0)) {
      ArsenalShared.releaseBossQuota(token)
    } else {
      tailList.push({ ctx, quota, token, walls, pos: settleOpts && settleOpts.pos, radius: settleOpts && settleOpts.radius, t: 0.0, cooldown: 1 })
    }
  },

  /** 推进 Boss 收尾塌方（每次 2600 格、隔一帧、2 秒超时；配额用完或塌完就释放）≈ TickTailSettles */
  tickTailSettles(tailList: any[], dt: number, fallbackCtx: any): void {
    let ti = 0
    while (ti < tailList.length) {
      const item = tailList[ti]
      const c = item.ctx ?? fallbackCtx
      const q: ArsenalQuota | null = item.quota
      item.t = item.t + dt
      if (!Array.isArray(item.walls) || item.walls.length === 0) {
        ArsenalShared.releaseBossQuota(item.token)
        tailList.splice(ti, 1)
      } else if ((q && q.exhausted()) || item.t >= 2.0) {
        if (q && q.exhausted()) ArsenalShared.settle(c, { walls: item.walls, maxCells: 0, quota: q })
        ArsenalShared.releaseBossQuota(item.token)
        tailList.splice(ti, 1)
      } else if (item.cooldown > 0) {
        item.cooldown--
        ti++
      } else {
        const [done, , remain] = ArsenalShared.settle(c, { walls: item.walls, maxCells: 2600, pos: item.pos, radius: item.radius, incremental: true, quota: q })
        if ((q && q.exhausted()) || (done !== false && (remain ?? 0) === 0)) {
          if (q && q.exhausted()) ArsenalShared.settle(c, { walls: item.walls, maxCells: 0, quota: q })
          ArsenalShared.releaseBossQuota(item.token)
          tailList.splice(ti, 1)
        } else {
          item.cooldown = 1
          ti++
        }
      }
    }
  },

  /**
   * 持续体要不要冻结（≈ IsPaused）：过图 / 加载 / 暂停 / 广告期间冻结；通关卡开着（背面收尾）时放行。
   * s = { towerActive, towerPaused, inTransit, phase, winCardOpen, adBusy, pauseOpen }
   */
  isPaused(ctx: any, s: { towerActive: boolean; towerPaused: boolean; inTransit: boolean; phase: string; winCardOpen: boolean; adBusy: boolean; pauseOpen: boolean }): boolean {
    if (ctx && (ctx.paused === true || ctx.isPaused === true)) return true
    if (s.towerActive && s.towerPaused) {
      if (s.inTransit) return true
      if (s.phase === 'win' && !(ctx && ctx.winContinuing === false)) {
        if (s.winCardOpen && !s.adBusy && !s.pauseOpen) return false
      }
      return true
    }
    return false
  },

  _resetForTest(): void {
    bossQuota_ = null; bossMainWall_ = null; bossOwners_ = new Map()
  },
}

// ---------------------------------------------------------------- M4b：_shared.lua 的其余部分（四把双模武器用）

/** 爬塔状态（≈ Shared.IsPaused 里读的 Tower.Active / IsPaused / InTransit / Phase、TowerCards.IsWinOpen、AdService.IsBusy、PauseMenu.IsOpen） */
export interface M4bTowerState { towerActive: boolean; towerPaused: boolean; inTransit: boolean; phase: string; winCardOpen: boolean; adBusy: boolean; pauseOpen: boolean }

/** 注入的场景 / 平台接口（默认：全局碎渣 + Math.random、不暂停、没有场景 → 特效节点不建） */
export interface M4bEnv {
  /** ≈ Debris.SpawnChip(x, y, z, vx, vy, vz, size, matKey, tone, spark) */
  spawnChip(x: number, y: number, z: number, vx: number, vy: number, vz: number, size: number, matKey: string, tone: number, spark: boolean): void
  /** ≈ Debris.SpawnDust(x, y, z, size, matKey, vx, vy, vz) */
  spawnDust(x: number, y: number, z: number, size: number, matKey: string, vx: number, vy: number, vz: number): void
  /** ≈ math.random()（[0, 1)） */
  random(): number
  /** 爬塔状态（null = 不在爬塔 → 不暂停） */
  towerState(): M4bTowerState | null
  /** ≈ 全局 Scene_（特效节点挂在它下面）；null = 不建节点（同原版没有场景时） */
  scene: FxScene | null
  /** ≈ os.clock（UpdateFlash 没有 realDt 时用） */
  clock(): number
}

const defaultEnv = (): M4bEnv => ({
  spawnChip: (x, y, z, vx, vy, vz, size, matKey, tone, spark) => Debris.spawnChip(x, y, z, vx, vy, vz, size, matKey, tone, spark),
  spawnDust: (x, y, z, size, matKey, vx, vy, vz) => Debris.spawnDust(x, y, z, size, matKey, vx, vy, vz),
  random: () => Math.random(),
  towerState: () => null,
  scene: null,
  clock: () => (typeof performance !== 'undefined' ? performance.now() : Date.now()) / 1000,
})
let env_: M4bEnv = defaultEnv()

/** 接场景 / 平台（主循环、测试）；给出的字段覆盖默认 */
export function setM4bEnv(e: Partial<M4bEnv>): void { env_ = { ...env_, ...e } }
export function m4bEnv(): M4bEnv { return env_ }

/** ResolveCtx 的结果（第 341–357 行） */
export interface M4bRc {
  raw: any
  origin: Vec3; dir: Vec3; muzzle: Vec3
  dmgMul: number; radiusMul: number; rangeMul: number; rangeAdd: number
  critMul: number; shockMul: number; isCrit: boolean; level: number; power: number; isBoss: boolean; now: number
}

const cp = (v: Vec3): Vec3 => ({ x: v.x, y: v.y, z: v.z })

// 第 37–40 行 GetStepExtMs 只进原版调试统计；flash 的模块级状态（第 926–932 行）
let flashTimer_ = 0.0
let flashDuration_ = 0.34
let flashViaFx_ = false
let lastFlashClock_: number | null = null
/** 第 20–21 行 fxSubs_：子节点名 → 当时挂在哪 */
const fxSubs_ = new Map<string, { scene: FxScene; root: FxNode; sub: FxNode }>()

export const Shared = {
  /** ≈ ResolveCtx（第 247–358 行）：倍率合并在 ArsenalShared.resolveCtx；origin / dir / muzzle 拷一份（原版是值类型 Vector3） */
  resolveCtx(ctx: any, tool: any): M4bRc {
    const c = ctx || {}
    const rc = ArsenalShared.resolveCtx(c, tool, { origin: c.origin ?? { x: 0, y: 0, z: 0 }, dir: c.dir ?? { x: 0, y: 0, z: 1 } }) as M4bRc
    rc.origin = cp(rc.origin); rc.dir = cp(rc.dir); rc.muzzle = cp(rc.muzzle)
    return rc
  },

  /** ≈ GetScene（第 53–56 行） */
  getScene(ctx: any): FxScene | null {
    if (ctx && ctx.scene) return ctx.scene
    return env_.scene
  },

  /** ≈ EnsureFxNode（第 62–69 行）：Scene_ 下 ArsenalM4bFx / subName，没有场景返回 null */
  ensureFxNode(ctx: any, subName: string): FxNode | null {
    const sc = Shared.getScene(ctx)
    if (!sc) return null
    const root = sc.root.getChild('ArsenalM4bFx') ?? sc.root.createChild('ArsenalM4bFx')
    const sub = root.getChild(subName) ?? root.createChild(subName)
    fxSubs_.set(subName, { scene: sc, root, sub })
    return sub
  },

  /** ≈ RemoveFxNode（第 73–88 行）：删掉这把武器的子节点，ArsenalM4bFx 空了一起删 */
  removeFxNode(subName: string, ctx?: any): void {
    const tracked = fxSubs_.get(subName)
    fxSubs_.delete(subName)
    const sc = (ctx && ctx.scene) || (tracked && tracked.scene) || env_.scene
    const root = (tracked && tracked.root) || (sc ? sc.root.getChild('ArsenalM4bFx') : null)
    const sub = tracked ? tracked.sub : (root ? root.getChild(subName) : null)
    if (sub) sub.remove()
    if (root && root.children.length === 0) root.remove()
  },

  /** ≈ MakeAddMat（第 94–103 行）：NoTextureAdd 叠加不受光（按颜色缓存） */
  makeAddMat(r: number, g: number, b: number): MatSpec { return additive(r, g, b) },

  /** ≈ RemainingTargetCells（第 373–402 行，只走 ctx 接口） */
  remainingTargetCells(ctx: any): number { return ArsenalShared.remainingTargetCells(ctx) },

  /** ≈ IsProtectedAt（第 408–424 行）：坐标落在保留楼包围盒（外扩 0.5 米、高度只看顶）里 */
  isProtectedAt(ctx: any, pos: Vec3): boolean {
    if (ctx && typeof ctx.IsProtectedAt === 'function') return ctx.IsProtectedAt(pos) === true
    const walls: Wall[] | null = (ctx && typeof ctx.Walls === 'function') ? ctx.Walls() : null
    if (Array.isArray(walls)) {
      for (const w of walls) {
        if (w.protected && (w.solid ?? 0) > 0) {
          const [x0, , z0, x1, y1, z1] = w.bounds()
          if (pos.x >= x0 - 0.5 && pos.x <= x1 + 0.5 && pos.z >= z0 - 0.5 && pos.z <= z1 + 0.5 && pos.y <= y1 + 0.5) return true
        }
      }
    }
    return false
  },

  /** ≈ MergeWalls（第 430–439 行）：没保护、还有实心格的墙去重并进 dst */
  mergeWalls(dst: Wall[], seen: Set<Wall>, src: readonly Wall[] | null | undefined): Wall[] {
    if (!Array.isArray(src)) return dst
    for (const w of src) {
      if (w && !seen.has(w) && !w.protected && (w.solid ?? 0) > 0) { seen.add(w); dst.push(w) }
    }
    return dst
  },

  /** ≈ AppendAffectedWalls（第 449–469 行）：包围盒和球（外扩 2.5 米；fullVertical 不限上沿）相交的没保护的活墙 */
  appendAffectedWalls(dst: Wall[], seen: Set<Wall>, ctx: any, pos: Vec3 | null, radius?: number | null, fullVertical?: boolean): Wall[] {
    const walls: Wall[] | null = (ctx && typeof ctx.Walls === 'function') ? ctx.Walls() : null
    if (!Array.isArray(walls) || !pos) return dst
    const padR = (radius ?? 6.0) + 2.5
    for (const w of walls) {
      if (w && !seen.has(w) && !w.protected && (w.solid ?? 0) > 0) {
        const [x0, y0, z0, x1, y1, z1] = w.bounds()
        const hit = pos.x + padR >= x0 && pos.x - padR <= x1 && pos.z + padR >= z0 && pos.z - padR <= z1
          && pos.y + padR >= y0 && (fullVertical || pos.y - padR <= y1)
        if (hit) { seen.add(w); dst.push(w) }
      }
    }
    return dst
  },

  /** ≈ CollectAffectedWalls（第 476–478 行） */
  collectAffectedWalls(ctx: any, pos: Vec3 | null, radius?: number | null, fullVertical?: boolean): Wall[] {
    return Shared.appendAffectedWalls([], new Set(), ctx, pos, radius, fullVertical)
  },

  /**
   * ≈ TargetCellInfo（1c2e7b6 第 582–616 行）：原版先 pcall(require, "Game.TowerArsenal") 走 TowerArsenal.TargetCellInfo（一定拿得到），
   * 233 直接用同一份实现（arsenal/util.ts targetCellInfo）→ [cell, cs, 墙]
   */
  targetCellInfo(ctx: any, hit: { wall?: Wall | null } | null | undefined, pos: Vec3 | null | undefined, searchR?: number | null): [number, number, Wall | null] {
    return targetCellInfo(ctx, hit, pos, searchR)
  },

  /**
   * ≈ GridRadius（1c2e7b6 第 618–643 行）：目标楼格子 > 0.25 米时把打击半径放宽到 baseR × min(maxScale, 1 + rate × (cs - 1))、至少 minCells 格（maxR 封顶）；
   * 0.25 米楼原样返回 → [半径, 目标格子, cs, 墙]
   */
  gridRadius(ctx: any, baseR: number, hit: { wall?: Wall | null } | null | undefined, pos: Vec3 | null | undefined,
    opt?: { searchR?: number; rate?: number; maxScale?: number; minCells?: number; maxR?: number } | null): [number, number, number, Wall | null] {
    const searchR = (opt && opt.searchR) || max(1.5, baseR || 1.5)
    const [targetCell, cs, targetWall] = targetCellInfo(ctx, hit, pos, searchR)
    if (cs <= 1.01 || !baseR || baseR <= 0.0) return [baseR, targetCell, cs, targetWall]
    const rate = (opt && opt.rate) || 0.45
    const maxScale = (opt && opt.maxScale) || 2.4
    const minCells = (opt && opt.minCells) || 1.85
    const scale = min(maxScale, 1.0 + rate * (cs - 1.0))
    let effR = max(baseR * scale, minCells * targetCell)
    if (opt && opt.maxR) effR = min(opt.maxR, effR)
    return [effR, targetCell, cs, targetWall]
  },

  /**
   * ≈ Damage（1c2e7b6 第 645–678 行）：严格走 ctx.Damage → [打碎格数, { destroyed, damaged, blocked }]。
   * 1c2e7b6 起半径先过 GridRadius（opts.exactRadius / gridScaled 跳过；opts.hit / minGridCells / maxGridScale / gridRate 可调）
   */
  damage(ctx: any, x: number, y: number, z: number, radius: number, dmg: number, power: number, opts?: any): [number, any] {
    if (!(ctx && typeof ctx.Damage === 'function')) return [0, null]
    let effRadius = radius
    if (effRadius && effRadius > 0.001 && !(opts && (opts.exactRadius || opts.gridScaled))) {
      effRadius = Shared.gridRadius(ctx, effRadius, opts ? opts.hit : null, { x, y, z }, {
        searchR: max(1.5, effRadius),
        minCells: (opts && opts.minGridCells) || 1.85,
        maxScale: (opts && opts.maxGridScale) || 2.4,
        rate: (opts && opts.gridRate) || 0.45,
      })[0]
    }
    const n = ctx.Damage(x, y, z, effRadius, dmg, power, opts)
    return [typeof n === 'number' ? max(0, floor(n)) : 0, ctx.lastDamageInfo ?? null]
  },

  /** ≈ Settle（第 663–706 行）→ [done, settled, remain] */
  settle(ctx: any, opts: any): [boolean, number, number] { return ArsenalShared.settle(ctx, opts) },

  /**
   * ≈ Raycast（第 808–830 行）→ [距离, 命中点, 法线, 墙] 或全 null。ctx.Raycast 返回表（233：ArsenalRayHit）时：
   * 距离 = dist ?? t、命中点 = (x, y, z)、法线 = (nx, ny, nz)、墙 = wall
   */
  raycast(ctx: any, origin: Vec3, dir: Vec3, maxDist: number, opts?: any): [number | null, Vec3 | null, Vec3 | null, Wall | null] {
    if (!(ctx && typeof ctx.Raycast === 'function')) return [null, null, null, null]
    const a = ctx.Raycast(origin, dir, maxDist, opts)
    if (a && typeof a === 'object') {
      const d = a.dist ?? a.t
      const p = (a.x != null && a.y != null && a.z != null) ? { x: a.x, y: a.y, z: a.z } : (d != null ? { x: origin.x + dir.x * d, y: origin.y + dir.y * d, z: origin.z + dir.z * d } : null)
      const nrm = (a.nx != null && a.ny != null && a.nz != null) ? { x: a.nx, y: a.ny, z: a.nz } : { x: -dir.x, y: -dir.y, z: -dir.z }
      if (d != null) return [d, p, nrm, a.wall ?? null]
      if (p) return [Math.hypot(p.x - origin.x, p.y - origin.y, p.z - origin.z), p, nrm, a.wall ?? null]
    }
    return [null, null, null, null]
  },

  /** ≈ PullDebris（第 840–853 行）：严格走 ctx.PullDebris(中心, 半径, 强度) → [本次卷入, 吸附中总数] */
  pullDebris(ctx: any, x: number, y: number, z: number, radius: number, strength?: number | null): [number, number] {
    const sp = strength ?? 36.0
    if (ctx && typeof ctx.PullDebris === 'function') {
      const r = ctx.PullDebris({ x, y, z }, radius, sp)
      if (Array.isArray(r)) return [max(0, floor(Number(r[0]) || 0)), max(0, floor(Number(r[1]) || 0))]
      return [0, 0]
    }
    return [0, 0]
  },

  /** ≈ PlaySfx（第 859–868 行） */
  playSfx(ctx: any, name: string, opts?: any): void {
    if (ctx && ctx.Sfx && typeof ctx.Sfx.Play === 'function') {
      try { ctx.Sfx.Play(name, opts) } catch { /* 同原版 pcall */ }
    }
  },

  /** ≈ Shake / Hitstop / Slowmo（第 872–894 行） */
  shake(ctx: any, strength: number): void { if (ctx && typeof ctx.Shake === 'function') { try { ctx.Shake(strength) } catch { /* pcall */ } } },
  hitstop(ctx: any, sec: number): void { if (ctx && typeof ctx.Hitstop === 'function') { try { ctx.Hitstop(sec) } catch { /* pcall */ } } },
  slowmo(ctx: any, sec: number): void { if (ctx && typeof ctx.Slowmo === 'function') { try { ctx.Slowmo(sec) } catch { /* pcall */ } } },

  /** ≈ SpawnChips（第 903–913 行）：count 块飞溅碎屑（每块 6 个随机数，参数从左到右取） */
  spawnChips(x: number, y: number, z: number, radius: number, count: number, matKey?: string | null, spark?: boolean): void {
    const R = env_.random
    for (let i = 0; i < count; i++) {
      const cx = x + (R() - 0.5) * radius * 0.5
      const cy = max(0.15, y + (R() - 0.5) * radius * 0.4)
      const cz = z + (R() - 0.5) * radius * 0.5
      const vx = (R() - 0.5) * 6.0
      const vy = 1.8 + R() * 3.5
      const vz = (R() - 0.5) * 6.0
      env_.spawnChip(cx, cy, cz, vx, vy, vz, 0.055, matKey ?? 'concrete', 1, spark === true)
    }
  },

  /** ≈ SpawnDust（第 919–921 行） */
  spawnDust(x: number, y: number, z: number, size: number): void {
    const R = env_.random
    const vx = (R() - 0.5) * 1.5, vy = 0.6 + R() * 1.2, vz = (R() - 0.5) * 1.5
    env_.spawnDust(x, max(0.15, y), z, size, 'concrete', vx, vy, vz)
  },

  /** ≈ TriggerFlash（第 936–976 行）：核爆闪白（≤0.42 秒，走 ctx.Fx.ScreenFlash 暖白 0.78；233 一定有 ctx.Fx） */
  triggerFlash(ctx: any, duration?: number | null): void {
    const dur = min(0.42, duration ?? 0.34)
    flashDuration_ = dur
    flashTimer_ = dur
    lastFlashClock_ = env_.clock()
    if (ctx && ctx.Fx && typeof ctx.Fx.ScreenFlash === 'function') {
      flashViaFx_ = true
      try { ctx.Fx.ScreenFlash([1.0, 0.98, 0.84], dur, 0.78) } catch { /* pcall */ }
      return
    }
    flashViaFx_ = false
  },

  /** ≈ UpdateFlash（第 981–1009 行）：按真实时间（ctx.realDt，没有就 os.clock 差、最多 0.1 秒）倒计时，不受顿帧 / 慢动作影响 */
  updateFlash(dt: number, ctx: any): void {
    if (flashTimer_ <= 0) return
    let rdt: number | null = (ctx && typeof ctx.realDt === 'number') ? max(0.0, ctx.realDt) : null
    if (rdt == null || (rdt === 0 && (!ctx || ctx.realDt == null))) {
      const now = env_.clock()
      if (lastFlashClock_ != null) rdt = min(0.10, max(0.0, now - lastFlashClock_))
      else rdt = max(0.0, dt ?? 0.0)
      lastFlashClock_ = now
    }
    flashTimer_ = max(0.0, flashTimer_ - rdt)
    if (flashTimer_ <= 0) {
      lastFlashClock_ = null
      flashViaFx_ = false
    }
  },

  clearFlash(): void {
    flashTimer_ = 0.0
    flashViaFx_ = false
    lastFlashClock_ = null
  },

  hasFlash(): boolean { return flashTimer_ > 0.0 },
  isFlashVisible(): boolean { return flashTimer_ > 0.0 && flashViaFx_ },
  flashDuration(): number { return flashDuration_ },

  /** ≈ IsPaused（第 1029–1054 行）：过图 / 加载 / 暂停 / 广告期间冻结持续体，通关卡开着放行（ArsenalShared.isPaused） */
  isPaused(ctx: any): boolean {
    if (ctx && (ctx.paused === true || ctx.isPaused === true)) return true
    const s = env_.towerState()
    if (!s) return false
    return ArsenalShared.isPaused(ctx, s)
  },

  _resetForTest(): void {
    flashTimer_ = 0.0; flashDuration_ = 0.34; flashViaFx_ = false; lastFlashClock_ = null
    fxSubs_.clear()
    env_ = defaultEnv()
  },
}
