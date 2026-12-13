// 超级武器框架的纯逻辑部分（原版散在两处，这里合在一个文件）：
//   · ArsenalFrame ≈ main.lua 的 ars_ 预算 / 配额（第 1062–1392 行）+ ctx.BeginQuota（第 2074–2098 行）+ 大招冷却（skillCds_ / ultCd_，
//     fireUltimate 第 2648–2680 行、每帧扣冷却第 5663–5669 行、ars_.clear 第 1462–1481 行）：每帧 3000 格预算、配额句柄（cap / used / retired，
//     按武器模块记，模块出错停用时一并作废）、爬塔里蓝焰炮的独立冷却键、冷却在暂停 / 弹窗 / 加载 / 广告时冻结。
//   · ArsenalShared ≈ Game/Arsenal/_shared.lua 的纯逻辑：ResolveCtx 的倍率合并、Boss 层大招 60% 配额（同一波共用句柄、按持有者计数释放）、
//     Settle 返回值解析、Boss 收尾塌方队列（每次 2600 格、隔一帧做一次、2 秒超时）、IsPaused（过图冻结、通关卡背面放行）。
// 分帧塌落队列（sliced / deferred / hitSeq，用 Wall 的只读分析器）在 ./arsenal/settle.ts，damageWallSelective / ctx 墙体接口在 ./arsenal/damage.ts，
// ctx 在 ./arsenal/ctx.ts，各武器在 ./arsenal/<id>.ts，主循环接线在 main/arsenal-glue.ts（爬塔 M4a）。
// 纯逻辑，不 import 'cc'；向量用 {x,y,z}。
import { TowerArsenal } from './tower-arsenal'

const max = Math.max, min = Math.min, floor = Math.floor

/** 配额句柄（≈ ctx.BeginQuota 返回的 q） */
export interface ArsenalQuota {
  cap: number
  used: number
  retired: boolean
  ownerModId: string | null
  remaining(): number
  usedCells(): number
  exhausted(): boolean
}

function newQuota(cap: number, ownerModId: string | null): ArsenalQuota {
  const q: ArsenalQuota = {
    cap, used: 0, retired: false, ownerModId,
    remaining: () => (q.retired ? 0 : max(0, q.cap - q.used)),
    usedCells: () => q.used,
    exhausted: () => q.retired === true || q.used >= q.cap,
  }
  return q
}

const modQuotas_ = new Map<string, Set<ArsenalQuota>>()
let skillCds_ = new Map<string, number>()

export const ArsenalFrame = {
  /** 每帧格数预算（原版 sliceDefault = frameBudget = 3000） */
  sliceDefault: 3000,
  frameBudget: 3000,
  simStep: 0,
  frameCellsUsed: 0,
  frameSolveUsed: 0,
  maxSlicedCells: 0,
  frameCap: null as number | null,
  lastBossQuota: null as ArsenalQuota | null,
  /** 配额作废时通知分帧塌落队列（集成层挂：删掉这个配额的待塌任务，≈ retireQuota 里清 deferred / sliced / hitSeq 那几段） */
  onRetire: null as ((q: ArsenalQuota) => void) | null,
  /** 当前大招冷却（≈ ultCd_：当前手上武器那个键的剩余秒数） */
  ultCd: 0.0,

  /** ≈ ars_.beginFrame */
  beginFrame(): void {
    ArsenalFrame.simStep++
    ArsenalFrame.frameCellsUsed = 0
    ArsenalFrame.frameSolveUsed = 0
    ArsenalFrame.frameCap = ArsenalFrame.frameBudget
  },

  /** 本帧还能动几格（再按可选上限 / 配额剩余截一下）≈ ars_.remainingCellBudget */
  remainingCellBudget(optMax?: number | null, quota?: ArsenalQuota | null): number {
    const cap = ArsenalFrame.frameCap ?? ArsenalFrame.frameBudget
    let rem = max(0, cap - ArsenalFrame.frameCellsUsed)
    if (optMax != null) rem = min(max(0, floor(optMax)), rem)
    if (quota) {
      if (quota.retired) return 0
      rem = min(max(0, floor(quota.cap ?? 0) - (quota.used ?? 0)), rem)
    }
    return rem
  },

  quotaRemaining(q: ArsenalQuota | null | undefined): number | null {
    if (!q) return null
    if (q.retired) return 0
    return max(0, floor(q.cap ?? 0) - (q.used ?? 0))
  },

  consumeQuota(q: ArsenalQuota | null | undefined, n: number | null | undefined): void {
    if (!q || !n || n <= 0) return
    q.used = (q.used ?? 0) + n
  },

  recordCellsUsed(n: number | null | undefined): void {
    if (!n || n <= 0) return
    ArsenalFrame.frameCellsUsed += n
    if (ArsenalFrame.frameCellsUsed > ArsenalFrame.maxSlicedCells) ArsenalFrame.maxSlicedCells = ArsenalFrame.frameCellsUsed
  },

  /** 开一个配额句柄（≈ ctx.BeginQuota；持有模块默认取正在 SafeCall 的那个） */
  beginQuota(totalCap: number | null | undefined, modIdOverride?: string | null): ArsenalQuota {
    const cap = max(0, floor(totalCap ?? 0))
    const ownerModId = modIdOverride ?? TowerArsenal.currentCallId() ?? null
    const q = newQuota(cap, ownerModId)
    if (ownerModId) {
      let bucket = modQuotas_.get(ownerModId)
      if (!bucket) { bucket = new Set(); modQuotas_.set(ownerModId, bucket) }
      bucket.add(q)
    }
    ArsenalFrame.lastBossQuota = q
    return q
  },

  /** 作废一个配额（≈ ars_.retireQuota；队列那一半交给 onRetire） */
  retireQuota(q: ArsenalQuota | null | undefined): void {
    if (!q) return
    q.retired = true
    if (q.ownerModId && modQuotas_.has(q.ownerModId)) {
      const b = modQuotas_.get(q.ownerModId)!
      b.delete(q)
      if (b.size === 0) modQuotas_.delete(q.ownerModId)
    }
    if (ArsenalFrame.onRetire) ArsenalFrame.onRetire(q)
  },

  /** 某武器模块的配额全部作废（模块出错被停用时） */
  retireQuotasForMod(modId: string | null | undefined): void {
    if (!modId) return
    const bucket = modQuotas_.get(modId)
    if (!bucket) return
    const list = Array.from(bucket)
    modQuotas_.delete(modId)
    for (const q of list) ArsenalFrame.retireQuota(q)
  },

  modQuotaCount(modId: string): number {
    const b = modQuotas_.get(modId)
    return b ? b.size : 0
  },

  /** 大招冷却键：爬塔里蓝焰炮单独一个键（和合同模式的冷却分开）≈ ars_.cdKey */
  cdKey(tool: { id: string } | null | undefined, towerActive: boolean): string | null {
    if (tool && tool.id === 'ad_plasma' && towerActive) return 'tower:ad_plasma'
    return tool ? tool.id : null
  },

  skillCd(key: string | null): number {
    return key ? (skillCds_.get(key) ?? 0.0) : 0.0
  },

  /**
   * 放大招前的冷却检查与上冷却（≈ fireUltimate 的冷却部分）：返回
   *   { ok: false, wait } 还在冷却（原版提示「充能中，还剩N秒」）；{ ok: true, cd } 可以放，调用方放成功后 commitUltimate(key, cd)。
   * nextCd：爬塔里 Tower.skillCooldown(tool)，否则 tool.skill.cd ?? tool.ultimateCd ?? 10
   */
  tryUltimate(tool: any, towerActive: boolean, towerSkillCooldown?: ((tool: any) => number) | null): { ok: boolean; key: string | null; wait: number; cd: number; text?: string } {
    const key = ArsenalFrame.cdKey(tool, towerActive)
    const cur = ArsenalFrame.skillCd(key)
    if (cur > 0) return { ok: false, key, wait: cur, cd: 0, text: `充能中，还剩${Math.ceil(cur)}秒` }
    const cd = towerActive && towerSkillCooldown ? towerSkillCooldown(tool) : (tool.skill?.cd ?? tool.ultimateCd ?? 10.0)
    return { ok: true, key, wait: 0, cd }
  },

  /** 大招放出去了：上冷却 */
  commitUltimate(key: string | null, cd: number): void {
    if (key) skillCds_.set(key, cd)
    ArsenalFrame.ultCd = cd
  },

  /** 每帧扣冷却（爬塔冷却冻结时不扣）；curKey = 当前手上武器的冷却键 ≈ main.lua 第 5663–5669 行 */
  tickCooldowns(realDt: number, frozen: boolean, curKey: string | null): void {
    if (!frozen) {
      for (const [sid, scd] of Array.from(skillCds_)) {
        const ncd = max(0.0, scd - realDt)
        if (ncd > 0) skillCds_.set(sid, ncd)
        else skillCds_.delete(sid)
      }
    }
    ArsenalFrame.ultCd = (curKey ? skillCds_.get(curKey) : undefined) ?? 0.0
  },

  /**
   * 清理（≈ ars_.clear 的冷却部分）：onlyTower = 只清爬塔 / 超级武器的冷却（蓝焰炮爬塔键 + 注册表武器），合同模式的照旧；
   * isArsenal(id) = 是不是超级武器（原版 State.ToolDef(id).arsenal）
   */
  clear(onlyTower: boolean, isArsenal: (id: string) => boolean, cur?: { tool: any; key: string | null; towerActive: boolean } | null): void {
    ArsenalFrame.frameCellsUsed = 0
    ArsenalFrame.frameSolveUsed = 0
    ArsenalFrame.maxSlicedCells = 0
    ArsenalFrame.frameCap = ArsenalFrame.frameBudget
    ArsenalFrame.lastBossQuota = null
    modQuotas_.clear()
    if (onlyTower) {
      for (const sid of Array.from(skillCds_.keys())) {
        if (sid === 'tower:ad_plasma') skillCds_.delete(sid)
        else if (isArsenal(sid)) skillCds_.delete(sid)
      }
      const ckey = cur ? cur.key : null
      if (ckey && skillCds_.has(ckey) && !(cur && cur.tool && cur.tool.arsenal) && !(cur && cur.towerActive)) ArsenalFrame.ultCd = skillCds_.get(ckey)!
      else ArsenalFrame.ultCd = 0.0
      return
    }
    skillCds_ = new Map()
    ArsenalFrame.ultCd = 0.0
  },

  /** HUD / 触控面板的大招状态（≈ skillStatus）：cdMax 爬塔里取 Tower.skillCooldown */
  skillStatus(tool: any, towerActive: boolean, towerSkillCooldown?: ((tool: any) => number) | null) {
    if (!tool || !tool.skill) return null
    const key = ArsenalFrame.cdKey(tool, towerActive)
    const cdMax = towerActive && towerSkillCooldown ? towerSkillCooldown(tool) : (tool.skill.cd ?? tool.ultimateCd ?? 10.0)
    return { name: tool.skill.name, icon: tool.skill.icon, cd: ArsenalFrame.skillCd(key), cdMax }
  },

  _resetForTest(): void {
    ArsenalFrame.simStep = 0; ArsenalFrame.frameCellsUsed = 0; ArsenalFrame.frameSolveUsed = 0; ArsenalFrame.maxSlicedCells = 0
    ArsenalFrame.frameCap = null; ArsenalFrame.lastBossQuota = null; ArsenalFrame.ultCd = 0; ArsenalFrame.onRetire = null
    modQuotas_.clear(); skillCds_ = new Map()
  },
}

// 模块出错被停用时，作废它持有的配额（≈ main.lua 第 1320–1326 行）
TowerArsenal.onChange((action, modId) => {
  if (action === 'disable' && typeof modId === 'string') ArsenalFrame.retireQuotasForMod(modId)
})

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
