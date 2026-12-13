// 超级武器框架的纯逻辑部分（原版散在两处，这里合在一个文件）：
//   · ArsenalFrame ≈ main.lua 的 ars_ 预算 / 配额（第 1062–1392 行）+ ctx.BeginQuota（第 2074–2098 行）+ 大招冷却（skillCds_ / ultCd_，
//     fireUltimate 第 2648–2680 行、每帧扣冷却第 5663–5669 行、ars_.clear 第 1462–1481 行）：每帧 3000 格预算、配额句柄（cap / used / retired，
//     按武器模块记，模块出错停用时一并作废）、爬塔里蓝焰炮的独立冷却键、冷却在暂停 / 弹窗 / 加载 / 广告时冻结。
//   · ArsenalShared ≈ Game/Arsenal/_shared.lua 的纯逻辑（爬塔 M4b 起在 ./arsenal/shared.ts，这里转导出）：ResolveCtx 的倍率合并、Boss 层大招 60% 配额（同一波共用句柄、按持有者计数释放）、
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

// ---------------------------------------------------------------- _shared.lua 的纯逻辑（爬塔 M4b 挪到 ./arsenal/shared.ts，这里照旧导出）
export { ArsenalShared, parseSettleRet } from './arsenal/shared'
export type { Vec3 } from './arsenal/shared'
