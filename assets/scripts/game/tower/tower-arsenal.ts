// ≈ 原版 scripts/Game/TowerArsenal.lua：M4 超级武器模块注册表（9 把：链锤 / 集束枪 / 链枷 / 轨道炮 / 打桩机 / 黑洞 / 空袭 / 龙卷风 / 核爆）。
// 纯逻辑，不 import 'cc'。模块的数据字段由 tools/export-tower.lua 从原版导出到 game/data/tower-arsenal.ts，ensureLoaded() 按原版 MODULES 顺序
// 逐个建模块对象并 register；已移植的武器（game/tower/arsenal/index.ts 的 ARSENAL_IMPLS：M4a 五把 + M4b 四把）在建模块对象时把 Fire / Swing / Skill /
// Update / HasActive / Release / Clear / SyncStats / AimText / BuildView 挂上（同原版 require 进来的 W）。
//
// 和原版的差别：
//   · 原版 EnsureLoaded 是 pcall(require, 路径)；这里是从导出数据建模块对象 + 按 id 装函数。注册顺序、_seq、排序规则不变。
//   · SafeCall 里的 print 换成 console.warn；pcall → try/catch。
//   · PerpAxes 用纯 {x,y,z}（原版 Vector3）。BuildMeshView（模型 + 调色板 + glow 材质）在 game/tower/arsenal/view.ts。
import { TOWER_ARSENAL } from '../data/tower-arsenal'
import { ARSENAL_IMPLS } from './arsenal/index'
import { targetCellInfo } from './arsenal/util'

export type Rgb = [number, number, number]
export interface Vec3 { x: number; y: number; z: number }

/** 规范化后的工具定义（≈ normalizeWeapon 写回的 W.tool；其他字段原样保留） */
export interface ArsenalTool {
  id: string
  name: string
  unlockFloor: number
  tower: boolean
  arsenal: boolean
  grade: number
  power: number
  loadCap: boolean
  damage: number
  radius: number
  cooldown: number
  range: number
  windup: number
  strike: number
  recover: number
  shake: number
  hitstop: number
  desc: string
  colors?: { main: Rgb; glow: Rgb }
  verb?: string
  shortName?: string
  barLabel?: string
  iconPath?: string
  skill?: { label: string; name: string; icon: string; cd: number } | null
  [k: string]: any
}

/** 武器元数据（≈ W._meta：单一数据源，TowerTune.WeaponMeta 优先读它） */
export interface ArsenalMeta {
  id: string
  name: string
  shortName?: string
  unlockFloor: number
  baseRate: number
  kind: 'ad'
  note: string
  desc: string
  iconPath?: string
}

/** 一个武器模块（≈ Game/Arsenal/<id>.lua 返回的 W）。函数字段可选；没移植的武器只有数据 */
export interface ArsenalWeapon {
  id: string
  name: string
  shortName?: string
  barLabel?: string
  icon?: string
  unlockFloor: number
  baseRate?: number
  verb?: string
  note?: string
  desc?: string
  colors?: { main: Rgb; glow: Rgb }
  tool: ArsenalTool
  levels?: Record<string, any>
  skill?: { label?: string; name?: string; icon?: string; cd?: number } | null
  viewFit?: { base: number; maxZ: number }
  poses?: Record<string, number[]>
  /** BuildView 用的模型规格（导出时从闭包上值取的 VIEW_SPEC；核爆这类自己拼模型的没有） */
  viewSpec?: any
  _meta?: ArsenalMeta
  _seq?: number
  // 以下是原版模块函数（没移植的武器没有）
  Fire?: (ctx: any, charge?: number) => any
  Skill?: (ctx: any) => any
  Update?: (dt: number, ctx: any) => any
  HasActive?: () => boolean
  Release?: (ctx: any) => any
  Clear?: (ctx?: any) => any
  SkillCooldown?: (lv: number) => number
  /** M4b 四把自建调色板的模型（≈ W.BuildView(parent, P)；233 多一个 .glb 读出来的几何） */
  BuildView?: (parent: any, P: any, data?: any) => any
  [k: string]: any
}

type Listener = (action: string, arg: any) => void

const byId_ = new Map<string, ArsenalWeapon>()
let list_: ArsenalWeapon[] = []
let seqCounter_ = 0
const listeners_: Listener[] = []
const disabled_ = new Set<string>()
let activeCallModId_: string | null = null
let loaded_ = false
let loading_ = false

function notify(action: string, arg: any) {
  for (const fn of listeners_) {
    try { fn(action, arg) } catch { /* 同原版 pcall：吞掉 */ }
  }
}

function rebuildList() {
  // 原版 pairs(byId_) 后 table.sort（不稳定，但 (unlockFloor, _seq) 两两不同，结果唯一）
  const arr = Array.from(byId_.values())   // Cocos 宽松编译不能展开迭代器（tools/tests/cocos-compat.test.mjs）
  arr.sort((a, b) => {
    const fa = a.unlockFloor ?? 999, fb = b.unlockFloor ?? 999
    if (fa !== fb) return fa - fb
    return (a._seq ?? 0) - (b._seq ?? 0)
  })
  list_ = arr
}

/** ≈ normalizeWeapon（TowerArsenal.lua 第 73–136 行）：补默认值、写回 W.tool / W.skill / W._meta；校验失败抛错 */
function normalizeWeapon(W: ArsenalWeapon) {
  if (!W || typeof W !== 'object' || typeof W.id !== 'string' || W.id === '') throw new Error('TowerArsenal.Register: 缺少 W.id')
  if (typeof W.name !== 'string' || W.name === '') throw new Error('TowerArsenal.Register: 缺少 W.name')
  const tool: any = (W.tool && typeof W.tool === 'object') ? W.tool : {}
  W.tool = tool
  tool.id = W.id
  tool.name = W.name
  tool.unlockFloor = W.unlockFloor ?? tool.unlockFloor ?? 30
  W.unlockFloor = tool.unlockFloor
  tool.tower = true
  tool.arsenal = true
  tool.grade = tool.grade ?? 4
  tool.power = tool.power ?? 6
  if (tool.loadCap == null) tool.loadCap = true
  tool.damage = tool.damage ?? 10.0
  tool.radius = tool.radius ?? 1.0
  tool.cooldown = tool.cooldown ?? 0.5
  tool.range = tool.range ?? 10.0
  tool.windup = tool.windup ?? 0.08
  tool.strike = tool.strike ?? 0.08
  tool.recover = tool.recover ?? 0.22
  tool.shake = tool.shake ?? 0.25
  tool.hitstop = tool.hitstop ?? 0.04
  tool.desc = tool.desc ?? W.desc ?? ''
  tool.colors = tool.colors ?? W.colors
  tool.verb = tool.verb ?? W.verb
  tool.shortName = tool.shortName ?? W.shortName
  tool.barLabel = tool.barLabel ?? W.barLabel
  tool.iconPath = tool.iconPath ?? W.icon

  if (W.skill != null) {
    if (typeof W.skill === 'object' && typeof W.Skill === 'function') {
      const lbl = W.skill.label ?? W.skill.name ?? '大招'
      const icon = W.skill.icon ?? ('tool_' + W.id)
      const cd = W.skill.cd ?? 10.0
      W.skill.label = lbl
      W.skill.name = lbl
      W.skill.icon = icon
      W.skill.cd = cd
      tool.skill = { label: lbl, name: lbl, icon, cd }
    } else {
      if (typeof W.skill === 'object') console.warn('[TowerArsenal] 忽略缺少 W.Skill 的技能配置：' + W.id)
      W.skill = null
      tool.skill = null
    }
  } else {
    tool.skill = null
  }

  W._meta = {
    id: W.id,
    name: W.name,
    shortName: W.shortName,
    unlockFloor: W.unlockFloor,
    baseRate: W.baseRate ?? (110.0 + W.unlockFloor * 3.0),
    kind: 'ad',
    note: W.note ?? tool.desc ?? '',
    desc: tool.desc ?? '',
    iconPath: tool.iconPath,
  }
}

/** 原版 W.Skill 是不是函数决定技能保不保留；没移植的模块用导出时记下的 hasSkillFn 占位（调用时什么也不做、返回 false） */
const SKILL_PLACEHOLDER = (_ctx: any) => false

/**
 * 从导出数据建模块对象（深拷贝，规范化不改导出表）。原版里 SkillCooldown 是模块函数，代码里写死的阈值照抄在这里：
 *   airstrike.lua 第 103 行、black_hole.lua 第 121 行、nuke.lua 第 112 行、tornado.lua 第 104 行。
 */
const SKILL_CD_FN: Record<string, (lv: number) => number> = {
  airstrike: (lv) => ((lv ?? 1) >= 20 ? 6.0 : 9.0),
  black_hole: (lv) => ((lv ?? 1) >= 20 ? 4.0 : 6.0),
  nuke: (lv) => ((lv ?? 1) >= 10 ? 22.0 : 30.0),
  tornado: (_lv) => 12.0,
}

export function moduleFromData(d: any): ArsenalWeapon {
  const W: ArsenalWeapon = JSON.parse(JSON.stringify(d))
  delete (W as any).module
  delete (W as any).hasSkillFn
  delete (W as any).hasSkillCooldownFn
  if (d.hasSkillFn) W.Skill = SKILL_PLACEHOLDER
  if (d.hasSkillCooldownFn && SKILL_CD_FN[d.id]) W.SkillCooldown = SKILL_CD_FN[d.id]
  // M4 起：已移植的武器把函数挂上（game/tower/arsenal/index.ts；M4a 五把，M4b 四把照加）
  const install = ARSENAL_IMPLS[d.id]
  if (install) install(W)
  return W
}

export const TowerArsenal = {
  /** 已接入注册表的武器模块路径（原版 require 路径，按开发线顺序） */
  MODULES: TOWER_ARSENAL.MODULES as string[],

  /** 延迟加载默认注册列表（≈ EnsureLoaded） */
  ensureLoaded(): void {
    if (loaded_ || loading_) return
    loading_ = true
    try {
      const byPath = new Map<string, any>()
      for (const d of TOWER_ARSENAL.weapons as any[]) byPath.set(d.module, d)
      for (const p of TowerArsenal.MODULES) {
        const d = byPath.get(p)
        if (!d) { console.warn('[TowerArsenal] 加载武器失败，已跳过：' + p); continue }
        TowerArsenal.register(moduleFromData(d))
      }
    } catch (e) {
      console.warn('[TowerArsenal] EnsureLoaded 异常：' + e)
    }
    loading_ = false
    loaded_ = true
  },

  isDisabled(id: string | null | undefined): boolean {
    return id != null && disabled_.has(id)
  },

  currentCallId(): string | null {
    return activeCallModId_
  },

  /** 受保护调用模块方法，首次报错即停用该模块（≈ SafeCall）：返回 [ok, r1] */
  safeCall(W: ArsenalWeapon | null | undefined, fnName: string, ...args: any[]): [boolean, any] {
    if (!W || typeof W !== 'object' || !W.id) return [false, 'invalid_weapon']
    if (disabled_.has(W.id)) return [false, 'disabled']
    const fn = W[fnName]
    if (typeof fn !== 'function') return [true, undefined]
    const prev = activeCallModId_
    activeCallModId_ = W.id
    let r: any
    try {
      r = fn(...args)
    } catch (e) {
      activeCallModId_ = prev
      disabled_.add(W.id)
      console.warn(`[TowerArsenal] 模块异常已自动停用 (${W.id}.${fnName}): ${e}`)
      if (fnName !== 'Clear' && typeof W.Clear === 'function') {
        const prevClear = activeCallModId_
        activeCallModId_ = W.id
        try { W.Clear() } catch { /* 同原版 pcall */ }
        activeCallModId_ = prevClear
      }
      notify('disable', W.id)
      return [false, e]
    }
    activeCallModId_ = prev
    return [true, r]
  },

  /** 注册一个武器模块（校验失败只跳过并打日志，返回 null） */
  register(W: ArsenalWeapon): ArsenalWeapon | null {
    if (!W || typeof W !== 'object') {
      console.warn('[TowerArsenal] 无效武器模块（非表），已跳过')
      return null
    }
    try {
      normalizeWeapon(W)
    } catch (e) {
      console.warn(`[TowerArsenal] 武器模块字段校验失败，已跳过 (${W.id}): ${e}`)
      return null
    }
    disabled_.delete(W.id)
    const prev = byId_.get(W.id)
    seqCounter_++
    W._seq = prev ? prev._seq : seqCounter_
    byId_.set(W.id, W)
    rebuildList()
    notify('register', W)
    return W
  },

  /** 注销（测试清理用） */
  unregister(id: string): void {
    const prev = byId_.get(id)
    if (!prev) return
    if (typeof prev.Clear === 'function') { try { prev.Clear() } catch { /* pcall */ } }
    disabled_.delete(id)
    byId_.delete(id)
    rebuildList()
    notify('unregister', id)
  },

  get(id: string | null | undefined): ArsenalWeapon | undefined {
    TowerArsenal.ensureLoaded()
    return id == null ? undefined : byId_.get(id)
  },

  /** 只读探测已加载 / 手动注册的模块（不触发 ensureLoaded） */
  peek(id: string | null | undefined): ArsenalWeapon | undefined {
    return typeof id === 'string' ? byId_.get(id) : undefined
  },

  isLoaded(): boolean {
    return loaded_
  },

  all(): ArsenalWeapon[] {
    TowerArsenal.ensureLoaded()
    return list_
  },

  ids(): string[] {
    TowerArsenal.ensureLoaded()
    return list_.map(w => w.id)
  },

  /** 换层 / 退塔：清理所有已注册武器的持续体（≈ ClearAll） */
  clearAll(): void {
    if (byId_.size === 0) return
    for (const w of list_) {
      if (typeof w.Clear === 'function') {
        try { w.Clear() } catch (e) { console.warn(`[TowerArsenal] Clear 出错 (${w.id}): ${e}`) }
      }
    }
  },

  onChange(fn: Listener): void {
    if (typeof fn === 'function') listeners_.push(fn)
  },

  /** 主轴正交基 right, up（≈ PerpAxes；dir 不必归一） */
  perpAxes(dir: Vec3): [Vec3, Vec3] {
    const l = Math.sqrt(dir.x * dir.x + dir.y * dir.y + dir.z * dir.z)
    const d = l === 0 ? { x: 0, y: 0, z: 0 } : { x: dir.x / l, y: dir.y / l, z: dir.z / l }
    const ref = Math.abs(d.y) < 0.92 ? { x: 0, y: 1, z: 0 } : { x: 1, y: 0, z: 0 }
    let right = cross(ref, d)
    const rl = len(right)
    right = rl < 1e-4 ? { x: 1, y: 0, z: 0 } : { x: right.x / rl, y: right.y / rl, z: right.z / rl }
    let up = cross(d, right)
    const ul = len(up)
    up = ul === 0 ? { x: 0, y: 0, z: 0 } : { x: up.x / ul, y: up.y / ul, z: up.z / ul }
    return [right, up]
  },

  /** 本次攻击的暴击系数（≈ CritFactor）：返回 [倍率, 是否暴击] */
  critFactor(ctx: any): [number, boolean] {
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
      const [mul, isCrit] = ctx.RollCrit()
      return [isCrit ? mul : 1.0, isCrit === true]
    }
    return [1.0, false]
  },

  /** 命中 / 作用区域里非保留实体楼的最大格子尺寸 → [cell, cs, 墙]（≈ 1c2e7b6 TargetCellInfo；实现在 arsenal/util.ts，武器模块直接用那份） */
  targetCellInfo,

  /** 测试用：清空注册表回到未加载状态 */
  _resetForTest(): void {
    byId_.clear()
    list_ = []
    seqCounter_ = 0
    disabled_.clear()
    activeCallModId_ = null
    loaded_ = false
    loading_ = false
  },
}

function cross(a: Vec3, b: Vec3): Vec3 {
  return { x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x }
}
function len(a: Vec3): number {
  return Math.sqrt(a.x * a.x + a.y * a.y + a.z * a.z)
}
