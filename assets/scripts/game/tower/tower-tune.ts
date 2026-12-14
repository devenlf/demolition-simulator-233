// ≈ 原版 scripts/Data/TowerTune.lua 的公式部分：楼层表查询、耐久 H(N)（区段前 2 层线性爬升 + 精英 ×1.18 / Boss ×1.35 / 黄金屋 ×0.25 +
// 无限圈 ×2.5^圈数）、结构疲软、预期拆速、收入 / 通关奖 / 限时（拆平 FULL_CLEAR = 0.96 → ClearWorkMul 放宽）、买价 / 升级价、
// 武器档位与 Lv 加成、单武器调参（含破城巨锤 1/2/3 段）、随机词缀（按层号确定性抽取）。
// 原版 1c2e7b6（M5tune）：预期拆速分段系数（EXP_RATE_SEG_SCALE / MID / HIGH / LATE）、限时乘慢楼型倍率（ARCH_TIME_MUL）和超大地块倍率（BIG_SITE_*）、
// 升级价锚点层（costAnchorFloor）、「钢筋加固」与「限时抢工」同层互斥（e2deba7）、TuneHash 加 tl 段。
// 数值一律来自 game/data/tower-tune.ts / tower-floors.ts（tools/export-tower.lua 从原版导出）；这里只有函数。纯逻辑，不 import 'cc'。
//
// 0 基 / 1 基：楼层号 n 两边都是 1 基（第 1 层 = 1）；TOWER_FLOORS 是 0 基数组（第 n 层 = TOWER_FLOORS[n - 1]）。
// 和原版的差别（见 docs/port/PLAN.md 第 6 节）：
//   · Hardness 里 REGION_BUMP 原版用 pairs 遍历（顺序不定，连乘顺序不同只差浮点末位），这里按层号从小到大乘。
//   · WeaponMeta 发现静态表和模块 unlockFloor 不一致时原版 print 一次，这里 console.warn 一次。
import { TOWER_TUNE } from '../data/tower-tune'
import { TOWER_FLOORS } from '../data/tower-floors'
import { TowerArsenal } from './tower-arsenal'

export type FloorKind = 'normal' | 'elite' | 'boss' | 'fragile' | 'gold_rush'

/** 楼层元数据（≈ TowerFloorDef） */
export interface TowerFloorDef {
  floor: number
  region: string
  kind: FloorKind | string
  kindLabel: string
  event?: string
  src: string
  srcNo: number
  name: string
  map: string
  cells: number
  mainCells: number
  rules: string[]
  affixes: number
  unlockAfter?: string
  night: boolean
}

/** 词缀（≈ TowerAffixDef；5 坏 3 好） */
export interface TowerAffixDef { id: string; name: string; short: string; hud?: string; kind: 'bad' | 'good'; desc: string }

/** 单武器调参（全字段缺省 1.0） */
export interface WeaponTune { dmgMul: number; radiusMul: number; cdMul: number; shockMul: number; ultDmgMul: number; ultCdMul: number; ultRadiusMul: number }

/** 武器元数据（金币工具 / 超级武器静态表或已注册武器模块的 _meta） */
export interface WeaponMetaDef {
  id: string
  name: string
  short?: string
  shortName?: string
  unlockFloor: number
  /** 升级价按哪一层的收入算（原版 1c2e7b6；缺省 = 解锁层，至少第 1 层） */
  costAnchorFloor?: number
  baseRate?: number
  kind: string
  desc?: string
  note?: string
  iconPath?: string
}

export interface SkillDef { id: string; name: string; baseCost: number; growth: number; maxLv: number; desc: string }

const T: any = TOWER_TUNE
const FLOORS: TowerFloorDef[] = TOWER_FLOORS
const floorFn = Math.floor, min = Math.min, max = Math.max

/** Lua 的 utf8.len（按码点数） */
export function utf8Count(s: string): number {
  // 不用 for...of 遍历字符串（Cocos 构建的 Babel 宽松模式）：UTF-16 码元数减去代理对的后半
  let n = 0
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i)
    if (c < 0xdc00 || c > 0xdfff) n++
  }
  return n
}

// 快速查找表（TowerTune.lua 第 124–126、248–249、689–690 行）
const weaponById_ = new Map<string, WeaponMetaDef>()
for (const w of T.COIN_TOOLS) weaponById_.set(w.id, w)
for (const w of T.SUPER_WEAPONS) weaponById_.set(w.id, w)
const skillById_ = new Map<string, SkillDef>()
for (const s of T.SKILLS) skillById_.set(s.id, s)
const affixById_ = new Map<string, TowerAffixDef>()
for (const a of T.AFFIXES) affixById_.set(a.id, a)
const m2Set_ = new Set<string>(T.M2_SUPER_IDS)

const DEFAULT_WEAPON_TUNE: WeaponTune = { dmgMul: 1.0, radiusMul: 1.0, cdMul: 1.0, shockMul: 1.0, ultDmgMul: 1.0, ultCdMul: 1.0, ultRadiusMul: 1.0 }
const tuneCache_ = new Map<string, { base: any; sm: any; d: number; r: number; c: number; s: number; ud: number; uc: number; ur: number; val: WeaponTune }>()

// 武器模块元数据提供者（原版由 TowerWeapons.lua 顶层 SetArsenalProvider 接上 TowerArsenal；这里默认就接上，免得 import 顺序影响结果）
let arsenalMetaFn_: ((id: string) => any) | null = (id) => { const w = TowerArsenal.get(id); return w ? w._meta : null }
let arsenalListFn_: (() => any[]) | null = () => TowerArsenal.all()
const syncedMismatch_ = new Set<string>()
const endlessMetaCache_ = new Map<number, TowerFloorDef>()

/** 第 n 层在 1–120 主线里对应的层号（无限层 121+ 按 81–120 循环） */
function loopFloor(n: number): number {
  return n > 120 ? (81 + luaMod(n - 121, 40)) : n
}
function luaMod(a: number, b: number): number {
  let m = a % b
  if (m !== 0 && (m < 0) !== (b < 0)) m += b
  return m
}

/** 按层号确定性随机（TowerTune.lua 第 700–707 行）：s = (seed × 1103515245 + 12345) & 0x7fffffff，再 Park–Miller 16807 */
function makeFloorRng(seed: number): () => number {
  let s = (Math.imul(floorFn(seed), 1103515245) + 12345) & 0x7fffffff
  if (s === 0) s = 13579
  return () => {
    s = (s * 16807) % 2147483647
    return (s - 1) / 2147483646
  }
}

function fmt4(v: number): string { return v.toFixed(4) }

export const TowerTune = {
  /** 原始导出表（常数直接读这里：TowerTune.T.HARD_GROWTH …） */
  T,
  FLOORS,
  get M1_MAX_FLOOR(): number { return T.M1_MAX_FLOOR },
  get FULL_CLEAR(): number { return T.FULL_CLEAR },
  get WEAPON_LV_MAX(): number { return T.WEAPON_LV_MAX },
  get DAILY_FREE_UP_CAP(): number { return T.DAILY_FREE_UP_CAP },
  get FREE_UP_MAX_STOCK(): number { return T.FREE_UP_MAX_STOCK },
  get MAX_TOOLBAR_SLOTS(): number { return T.MAX_TOOLBAR_SLOTS },
  get REVIVE_SECONDS(): number { return T.REVIVE_SECONDS },
  get LOW_TIME_WARN(): number { return T.LOW_TIME_WARN },
  get SAVE_FLUSH_SEC(): number { return T.SAVE_FLUSH_SEC },
  get SAVE_COIN_THRESHOLD(): number { return T.SAVE_COIN_THRESHOLD },
  get COIN_TOOLS(): WeaponMetaDef[] { return T.COIN_TOOLS },
  get SUPER_WEAPONS(): WeaponMetaDef[] { return T.SUPER_WEAPONS },
  get SKILLS(): SkillDef[] { return T.SKILLS },
  get AFFIXES(): TowerAffixDef[] { return T.AFFIXES },
  get M2_SUPER_IDS(): string[] { return T.M2_SUPER_IDS },

  /** 单武器调参系数（≈ Tune；破城巨锤传 stage 时乘 1/2/3 段系数；结果按键缓存，同原版） */
  tune(id: string | null | undefined, stage?: number | null): WeaponTune {
    const base = (id != null && T.WEAPON_TUNE[id]) || DEFAULT_WEAPON_TUNE
    const st = (id === 'tower_hammer' && stage != null) ? max(1, min(3, floorFn(stage))) : null
    const sm = st != null ? T.HAMMER_STAGE_TUNE[st - 1] : null // 原版 HAMMER_STAGE_TUNE[st]（1 基）→ 导出数组 0 基
    const cacheKey = st != null ? ('tower_hammer#' + st) : (id ?? '__default__')
    const d = (base.dmgMul ?? 1.0) * (sm ? (sm.dmgMul ?? 1.0) : 1.0)
    const r = (base.radiusMul ?? 1.0) * (sm ? (sm.radiusMul ?? 1.0) : 1.0)
    const c = (base.cdMul ?? 1.0) * (sm ? (sm.cdMul ?? 1.0) : 1.0)
    const s = (base.shockMul ?? 1.0) * (sm ? (sm.shockMul ?? 1.0) : 1.0)
    const ud = base.ultDmgMul ?? 1.0
    const uc = base.ultCdMul ?? 1.0
    const ur = base.ultRadiusMul ?? 1.0
    const e = tuneCache_.get(cacheKey)
    if (e && e.base === base && e.sm === sm && e.d === d && e.r === r && e.c === c && e.s === s && e.ud === ud && e.uc === uc && e.ur === ur) return e.val
    const val: WeaponTune = { dmgMul: d, radiusMul: r, cdMul: c, shockMul: s, ultDmgMul: ud, ultCdMul: uc, ultRadiusMul: ur }
    tuneCache_.set(cacheKey, { base, sm, d, r, c, s, ud, uc, ur, val })
    return val
  },

  /** 兼容旧接口 */
  weaponTune(id: string | null | undefined, stage?: number | null): WeaponTune {
    return TowerTune.tune(id, stage)
  },

  /** 调参指纹（≈ TuneHash，与 pipeline/design/tower_sim.py 一致） */
  tuneHash(): string {
    const keys = Object.keys(T.WEAPON_TUNE).sort()
    const parts: string[] = []
    for (const k of keys) {
      const t = T.WEAPON_TUNE[k]
      parts.push(`${k}:${fmt4(t.dmgMul ?? 1.0)},${fmt4(t.radiusMul ?? 1.0)},${fmt4(t.cdMul ?? 1.0)},${fmt4(t.shockMul ?? 1.0)},` +
        `${fmt4(t.ultDmgMul ?? 1.0)},${fmt4(t.ultCdMul ?? 1.0)},${fmt4(t.ultRadiusMul ?? 1.0)}`)
    }
    for (let st = 1; st <= 3; st++) {
      const s = T.HAMMER_STAGE_TUNE[st - 1] || DEFAULT_WEAPON_TUNE
      parts.push(`hs${st}:${fmt4(s.dmgMul ?? 1.0)},${fmt4(s.radiusMul ?? 1.0)},${fmt4(s.cdMul ?? 1.0)},${fmt4(s.shockMul ?? 1.0)}`)
    }
    const rbKeys = Object.keys(T.REGION_BUMP).map(Number).sort((a, b) => a - b)
    const rbParts = rbKeys.map(s => `${s}=${fmt4(T.REGION_BUMP[s])}`)
    parts.push(`hg:${fmt4(T.HARD_GROWTH)};rr:${floorFn(T.REGION_RAMP)};inf:${fmt4(T.INF_CYCLE_MUL)};rb:${rbParts.join(',')}`)
    // 原版 1c2e7b6：限时相关（Boss 倍率、超大地块、分段拆速、慢楼型）
    const seg = T.EXP_RATE_SEG_SCALE || {}
    const segParts = Object.keys(seg).map(Number).sort((a, b) => a - b).map(k => `${k}=${fmt4(seg[k])}`)
    const arch = T.ARCH_TIME_MUL || {}
    const archParts = Object.keys(arch).sort().map(k => `${k}=${fmt4(arch[k])}`)
    parts.push(`tl:bm=${fmt4(T.TIME_BOSS_MUL ?? 1.25)};bc=${floorFn(T.BIG_SITE_CELLS ?? 0)};bmul=${fmt4(T.BIG_SITE_TIME_MUL ?? 1.0)};seg=${segParts.join(',')};arch=${archParts.join(',')}`)
    const canon = parts.join('|')
    let h1 = 5381, h2 = 0
    const bytes = new TextEncoder().encode(canon)
    for (let i = 1; i <= bytes.length; i++) {
      const b = bytes[i - 1]
      h1 = (h1 * 131 + b) % 2147483647
      h2 = (h2 * 65599 + b + i) % 2147483647
    }
    return h1.toString(16).padStart(8, '0') + h2.toString(16).padStart(8, '0')
  },

  setArsenalProvider(fn: ((id: string) => any) | null, listFn?: (() => any[]) | null): void {
    arsenalMetaFn_ = fn
    if (listFn) arsenalListFn_ = listFn
  },

  /** 以已注册模块为准合并去重后的全部超级武器元数据（≈ AllSuperMetas） */
  allSuperMetas(): WeaponMetaDef[] {
    const list: WeaponMetaDef[] = []
    const seen = new Set<string>()
    for (const sw of T.SUPER_WEAPONS) {
      seen.add(sw.id)
      const meta = TowerTune.weaponMeta(sw.id)
      if (meta) list.push(meta)
    }
    if (arsenalListFn_) {
      for (const mod of arsenalListFn_() || []) {
        if (mod && mod.id && !seen.has(mod.id)) {
          seen.add(mod.id)
          const meta = TowerTune.weaponMeta(mod.id)
          if (meta) list.push(meta)
        }
      }
    }
    return list
  },

  /** 武器短名（≤5 字） */
  weaponShortName(id: string | null | undefined): string {
    const w = id ? TowerTune.weaponMeta(id) : null
    if (w) return w.shortName ?? w.short ?? w.name
    return id != null ? String(id) : ''
  },

  /** 按 Boss 解锁层号查超级武器 */
  weaponByUnlockFloor(floorNo: number): WeaponMetaDef | null {
    for (const w of TowerTune.allSuperMetas()) {
      if (w.kind === 'ad' && w.unlockFloor === floorNo) return w
    }
    return null
  },

  /** 全部已开放解锁的超级武器 ID（不含破城巨锤） */
  allSuperWeaponIds(toolDefFn?: ((id: string) => any) | null): string[] {
    const out: string[] = []
    for (const w of TowerTune.allSuperMetas()) {
      if ((w.unlockFloor ?? 0) > 0) {
        if (m2Set_.has(w.id) || (w.unlockFloor ?? 0) >= 90 || (toolDefFn && toolDefFn(w.id) != null)) out.push(w.id)
      }
    }
    return out
  },

  /** 武器元数据：已注册的武器模块优先（≈ WeaponMeta） */
  weaponMeta(id: string | null | undefined): WeaponMetaDef | null {
    if (id == null) return null
    const modMeta = arsenalMetaFn_ ? arsenalMetaFn_(id) : null
    const staticMeta = weaponById_.get(id)
    if (modMeta) {
      if (staticMeta) {
        if (staticMeta.unlockFloor !== modMeta.unlockFloor && !syncedMismatch_.has(id)) {
          syncedMismatch_.add(id)
          console.warn(`[TowerTune] ${id} unlockFloor 不一致（静态=${staticMeta.unlockFloor}, 模块=${modMeta.unlockFloor}），以模块 W.unlockFloor 为准`)
        }
        if (modMeta.baseRate == null && staticMeta.baseRate != null) modMeta.baseRate = staticMeta.baseRate
      }
      return modMeta
    }
    return staticMeta ?? null
  },

  skillMeta(id: string): SkillDef | undefined {
    return skillById_.get(id)
  },

  /** 技能升级价（curLv → curLv + 1；满级 null） */
  skillUpCost(id: string, curLv: number): number | null {
    const sk = skillById_.get(id)
    if (!sk) return null
    curLv = max(0, curLv ?? 0)
    if (curLv >= sk.maxLv) return null
    return max(1, floorFn(sk.baseCost * (sk.growth ** curLv) + 0.5))
  },

  /** 技能在某级的效果短描述（整备面板「本级 → 下级」） */
  skillEffectText(id: string, lv: number): string {
    lv = max(0, lv ?? 0)
    if (id === 'strength') return lv === 0 ? '伤害 0%' : `伤害 +${lv * 8}%`
    if (id === 'speed') return lv === 0 ? '冷却 0%' : `冷却 -${(lv * 2.5).toFixed(1)}%`
    if (id === 'area') return lv === 0 ? '范围 0%' : `范围 +${lv * 5}%`
    if (id === 'load') return lv === 0 ? '承重减伤 0%' : `承重减伤 -${lv * 6}%`
    if (id === 'crit') return `暴击 ${lv * 2}%`
    if (id === 'fortune') return lv === 0 ? '金币 0%' : `金币 +${lv * 10}%`
    if (id === 'overtime') return lv === 0 ? '限时 0秒' : `限时 +${lv * 4}秒`
    if (id === 'boots') return lv === 0 ? '移速 0%' : `移速 +${lv * 6}%`
    if (id === 'luck') return lv === 0 ? '箱0/道具0%' : `箱+${lv}/道具+${lv * 5}%`
    return ''
  },

  /** 第 n 层元数据；121+ 无限层按 81–120 循环生成并缓存（≈ FloorMeta） */
  floorMeta(n: number): TowerFloorDef {
    const count = FLOORS.length
    if (n <= count) return FLOORS[max(1, n) - 1]
    const c = endlessMetaCache_.get(n)
    if (c) return c
    const base = FLOORS[81 + luaMod(n - 121, 40) - 1]
    const k = base.kind ?? 'normal'
    const isSpecial = (base.event != null) || k === 'gold_rush' || k === 'fragile'
    const rules: string[] = Array.isArray(base.rules) ? [...base.rules] : []
    const meta: TowerFloorDef = {
      floor: n,
      region: '无限',
      kind: k,
      kindLabel: base.kindLabel ?? (k === 'boss' ? 'Boss' : (k === 'elite' ? '精英' : '普通')),
      event: base.event,
      src: base.src,
      srcNo: base.srcNo,
      name: base.name,
      map: base.map,
      cells: base.cells,
      mainCells: base.mainCells,
      rules,
      affixes: isSpecial ? 0 : 3,
      unlockAfter: undefined,
      night: base.night === true,
    }
    endlessMetaCache_.set(n, meta)
    return meta
  },

  kind(n: number): string {
    if (n <= FLOORS.length) return FLOORS[max(1, n) - 1].kind ?? 'normal'
    const base = FLOORS[81 + luaMod(n - 121, 40) - 1]
    return (base && base.kind) || 'normal'
  },

  /** 过关线：一律拆平（FULL_CLEAR，界面显示 100%） */
  targetRatio(_n: number): number {
    return T.FULL_CLEAR
  },

  /** 原 80/85% 验收格数（收入、买价、升级价、限时的基准） */
  targetCells(n: number): number {
    const m = TowerTune.floorMeta(n)
    const mc = max(2000, m.mainCells ?? m.cells ?? 20000)
    const k = TowerTune.kind(n)
    if (k === 'boss') {
      let t = mc * 0.85
      if (T.BOSS_TARGET_CAP > 0 && t > T.BOSS_TARGET_CAP) t = T.BOSS_TARGET_CAP + (t - T.BOSS_TARGET_CAP) * T.SOFT_TARGET_SLOPE
      return t
    } else if (k === 'fragile') {
      const t = mc * 0.85
      if (t > T.SOFT_TARGET_CAP) return T.SOFT_TARGET_CAP + (t - T.SOFT_TARGET_CAP) * T.FRAGILE_TARGET_SLOPE
      return t
    }
    let t = mc * 0.80
    if (t > T.SOFT_TARGET_CAP) t = T.SOFT_TARGET_CAP + (t - T.SOFT_TARGET_CAP) * T.SOFT_TARGET_SLOPE
    return t
  },

  effectiveTargetRatio(n: number): number {
    return TowerTune.targetRatio(n)
  },

  /** 拆平比原验收线多拆的倍数（限时同比放宽） */
  clearWorkMul(n: number): number {
    const m = TowerTune.floorMeta(n)
    const mc = max(2000, m.mainCells ?? m.cells ?? 20000)
    const base = TowerTune.targetCells(n)
    if (base <= 0) return 1.0
    return max(1.0, mc * T.FULL_CLEAR / base)
  },

  /** 楼层耐久倍率 H(N)（≈ Hardness） */
  hardness(n: number): number {
    const ne = loopFloor(n)
    const k = TowerTune.kind(ne)
    if (k === 'fragile') return 1.0
    let h = T.HARD_GROWTH ** max(0, ne - 1)
    const ramp = max(1, T.REGION_RAMP ?? 5)
    // 原版 pairs(REGION_BUMP)：顺序不定；这里按起始层从小到大（连乘顺序只影响浮点末位）
    const starts = Object.keys(T.REGION_BUMP).map(Number).sort((a, b) => a - b)
    for (const start of starts) {
      const mul = T.REGION_BUMP[start]
      if (ne >= start) {
        const f = min(1.0, (ne - start + 1) / ramp)
        h = h * (1.0 + (mul - 1.0) * f)
      }
    }
    if (n > 120) {
      const cycles = floorFn((n - 121) / 40) + 1
      h = h * (T.INF_CYCLE_MUL ** cycles)
    }
    if (k === 'elite') h = h * 1.18
    else if (k === 'boss') h = h * 1.35
    else if (k === 'gold_rush') h = h * 0.25
    return h
  },

  /** 结构疲软倍率：连败 2/4/6 次 −12% / −24% / −36%，之后每 2 次再 −6%，下限 −50%；极脆层锁定 1.0 */
  weakenMul(consecFails: number, floorNo?: number | null): number {
    if (floorNo != null && TowerTune.kind(floorNo) === 'fragile') return 1.0
    const steps = floorFn(max(0, consecFails ?? 0) / T.WEAKEN_STEP_FAILS)
    const baseSteps = min(T.WEAKEN_MAX_STEPS, steps)
    const extraSteps = max(0, steps - T.WEAKEN_MAX_STEPS)
    const cut = baseSteps * T.WEAKEN_PER_STEP + extraSteps * (T.WEAKEN_EXTRA_STEP ?? 0.06)
    return max(1.0 - (T.WEAKEN_MAX_CUT ?? 0.50), 1.0 - cut)
  },

  /** 预期拆速（格/秒；滞后 TIER_LAG 层的上一段超级武器；F1–4 / F5–10 宽松起手；1c2e7b6 起 F11+ 按 10 层一段乘分段系数） */
  expectedRate(n: number): number {
    const ne = loopFloor(n)
    const tier = min(120, 10 * floorFn(max(0, ne - 1) / 10)) - T.TIER_LAG
    let base: number
    let scale = 1.0
    if (ne <= 4) {
      base = T.EXP_RATE_F4
    } else if (ne <= 10) {
      base = T.EXP_RATE_F10
    } else {
      base = 0.0
      // 原版 1c2e7b6：段号 floor((ne - 1) / 10) 有单独系数就用，否则 ≤30 层 MID、≤90 层 HIGH、之后 LATE
      const seg = floorFn((ne - 1) / 10)
      const segOv = T.EXP_RATE_SEG_SCALE ? T.EXP_RATE_SEG_SCALE[seg] : undefined
      if (segOv) scale = segOv
      else if (ne <= 30) scale = T.EXP_RATE_MID_SCALE
      else if (ne <= 90) scale = T.EXP_RATE_HIGH_SCALE
      else scale = T.EXP_RATE_LATE_SCALE
      const capTier = max(0, tier)
      for (const w of TowerTune.allSuperMetas()) {
        const r = w.baseRate ?? (110.0 + (w.unlockFloor ?? 30) * 3.0)
        if (w.id === 'tower_hammer' || (w.kind === 'ad' && (w.unlockFloor ?? 999) <= capTier)) {
          if (r > base) base = r
        }
      }
    }
    return base * (1.0 + min(T.EXP_RATE_GROWTH_CAP, ne / T.EXP_RATE_GROWTH_DIV)) * scale
  },

  /** 当层预计总收入（买价与升级起价的基准） */
  floorIncome(n: number): number {
    return TowerTune.targetCells(n) * (T.COIN_PER_CELL + T.CLEAR_BONUS) * (T.FLOOR_COIN ** max(0, n - 1))
  },

  /** 单格碎渣折现系数（含楼层递增、招财、黄金屋 ×2；再乘材质 value） */
  coinPerCellMul(n: number, fortuneLv?: number | null): number {
    const fMul = 1.0 + 0.1 * (fortuneLv ?? 0)
    const kindMul = TowerTune.kind(n) === 'gold_rush' ? 2.0 : 1.0
    return T.COIN_PER_CELL * (T.FLOOR_COIN ** max(0, n - 1)) * fMul * kindMul
  },

  /** 通关奖金 */
  clearBonus(n: number, fortuneLv?: number | null): number {
    const k = TowerTune.kind(n)
    const kindMul = T.CLEAR_KIND_MUL[k] ?? 1.0
    const fMul = 1.0 + 0.1 * (fortuneLv ?? 0)
    const raw = TowerTune.targetCells(n) * T.CLEAR_BONUS * (T.FLOOR_COIN ** max(0, n - 1)) * kindMul * fMul
    return max(1, floorFn(raw + 0.5))
  },

  /** 每层限时（秒；黄金屋固定 45 + 加时；极脆层不取整，同原版；1c2e7b6 起普通 / 精英 / Boss 层再乘慢楼型倍率和超大地块倍率，仍受 TIME_FINAL_MAX 封顶） */
  timeLimit(n: number, timeLv?: number | null): number {
    const ne = loopFloor(n)
    const add = 4.0 * (timeLv ?? 0)
    const k = TowerTune.kind(n)
    const cap = T.TIME_FINAL_MAX ?? 560.0
    if (k === 'gold_rush') {
      return T.GOLD_RUSH_TIME + add
    } else if (k === 'fragile') {
      const t = TowerTune.targetCells(n) / (TowerTune.expectedRate(ne) * T.FRAGILE_RATE_MUL) * T.FRAGILE_TIME_SLACK
      return min(cap, max(T.FRAGILE_TIME_MIN, min(T.FRAGILE_TIME_MAX, t)) * TowerTune.clearWorkMul(n)) + add
    }
    let t = TowerTune.targetCells(n) / TowerTune.expectedRate(ne) * T.TIME_SLACK
    const floorMin = ne <= 5 ? T.TIME_MIN_EARLY : T.TIME_MIN_LATE
    t = max(floorMin, min(T.TIME_MAX_NORM, t))
    if (k === 'boss') t = min(T.TIME_MAX_BOSS, t * T.TIME_BOSS_MUL)
    // 原版 1c2e7b6：慢楼型倍率（按 src_kind 或 src 精确覆盖）× 超大复合地块（主格 ≥ BIG_SITE_CELLS）倍率
    const m = TowerTune.floorMeta(ne)
    let archMul = 1.0
    if (m && m.src && T.ARCH_TIME_MUL) archMul = T.ARCH_TIME_MUL[m.src + '_' + k] ?? T.ARCH_TIME_MUL[m.src] ?? 1.0
    const mc = m ? max(2000, m.mainCells ?? m.cells ?? 20000) : 20000
    if (T.BIG_SITE_CELLS && mc >= T.BIG_SITE_CELLS) archMul = archMul * (T.BIG_SITE_TIME_MUL ?? 1.0)
    return floorFn(min(cap, t * TowerTune.clearWorkMul(n) * archMul) + add + 0.5)
  },

  /** 金币工具买价 */
  coinToolPrice(id: string): number | null {
    const w = TowerTune.weaponMeta(id)
    if (!w || w.kind !== 'coin') return null
    return max(1, floorFn(TowerTune.floorIncome(max(1, w.unlockFloor)) * T.COIN_BUY + 0.5))
  },

  /** 武器升级价（Lv → Lv + 1；Lv < 1 或满级 null） */
  weaponUpCost(id: string, lv: number): number | null {
    const w = TowerTune.weaponMeta(id)
    if (!w || lv < 1 || lv >= T.WEAPON_LV_MAX) return null
    const costFloor = w.costAnchorFloor ?? max(1, w.unlockFloor)   // 原版 1c2e7b6：破城巨锤按第 5 层算
    const base = max(60.0, TowerTune.floorIncome(costFloor) * T.UP_BASE)
    return max(1, floorFn(base * (T.WEAPON_LV_GROWTH ** (lv - 1)) + 0.5))
  },

  /** 武器档位伤害系数（破城巨锤按段 1.0 / 1.2 / 1.35） */
  weaponTierMul(id: string, starterStage?: number | null): number {
    if (id === 'tower_hammer') {
      const stages = [1.0, 1.2, 1.35]
      return stages[max(1, min(3, starterStage ?? 1)) - 1]
    }
    const w = TowerTune.weaponMeta(id)
    if (!w || w.unlockFloor <= 0) return 1.0
    const h = TowerTune.hardness(w.unlockFloor)
    const k = w.kind === 'coin' ? 0.75 : 0.85
    const minCap = w.kind === 'coin' ? 1.15 : 1.2
    return max(minCap, h * k)
  },

  /** 武器自身伤害 / 范围倍率（档位 × 1.12^(Lv−1) × 1.25^进阶；范围 1.15^进阶，每 10 级一阶） */
  weaponBoost(id: string, lv: number, starterStage?: number | null): [number, number] {
    lv = max(1, lv ?? 1)
    const tierMul = TowerTune.weaponTierMul(id, starterStage)
    const evo = floorFn(lv / 10)
    const dmgMul = tierMul * (1.12 ** (lv - 1)) * (1.25 ** evo)
    const radiusMul = 1.15 ** evo
    return [dmgMul, radiusMul]
  },

  /** 整备面板展示用的含调参最终倍率 */
  weaponPanelStats(id: string, lv: number, starterStage?: number | null): [number, number] {
    const [d, r] = TowerTune.weaponBoost(id, lv, starterStage)
    const st = id === 'tower_hammer' ? max(1, starterStage ?? 1) : null
    const tune = TowerTune.tune(id, st)
    return [d * tune.dmgMul, r * tune.radiusMul]
  },

  affixDef(id: string): TowerAffixDef | undefined {
    return affixById_.get(id)
  },

  /**
   * 按层号确定性抽词缀（≈ FloorAffixes）：坏:好 = 3:1；topple / blast 禁抽「承重加厚」，topple / sequence / blast 禁抽「防爆墙」；
   * 楼层规则里含「倒塌 / 爆破」同样两个都禁，含「分段 / 顺序」禁防爆墙；不重复；
   * 原版 1c2e7b6（e2deba7）：同层「钢筋加固」与「限时抢工」互斥（从坏池抽中其一就把另一条从坏池剔掉，后面照原规则补抽）。
   */
  floorAffixes(n: number, special?: string | null): TowerAffixDef[] {
    const m = TowerTune.floorMeta(n)
    const count = m ? (Number(m.affixes) || 0) : 0
    if (count <= 0) return []
    const badPool: TowerAffixDef[] = [], goodPool: TowerAffixDef[] = []
    let forbidHeavy = special === 'topple' || special === 'blast'
    let forbidBlastProof = special === 'topple' || special === 'sequence' || special === 'blast'
    if (m && Array.isArray(m.rules)) {
      for (const r of m.rules) {
        if (r.includes('倒塌') || r.includes('爆破')) {
          forbidHeavy = true
          forbidBlastProof = true
        } else if (r.includes('分段') || r.includes('顺序')) {
          forbidBlastProof = true
        }
      }
    }
    for (const a of T.AFFIXES as TowerAffixDef[]) {
      if (a.kind === 'bad') {
        if (!((forbidHeavy && a.id === 'heavy_load') || (forbidBlastProof && a.id === 'blast_proof'))) badPool.push(a)
      } else {
        goodPool.push(a)
      }
    }
    const rng = makeFloorRng(n * 97 + 13)
    const picked: TowerAffixDef[] = []
    for (let i = 0; i < count; i++) {
      if (badPool.length === 0 && goodPool.length === 0) break
      let pool: TowerAffixDef[]
      if (badPool.length > 0 && (goodPool.length === 0 || rng() < 0.75)) pool = badPool
      else pool = goodPool
      // 原版 idx = min(#pool, max(1, floor(rng() * #pool) + 1))（1 基）→ 0 基减 1
      const idx = min(pool.length, max(1, floorFn(rng() * pool.length) + 1)) - 1
      const chosen = pool.splice(idx, 1)[0]
      picked.push(chosen)
      if (pool === badPool) {
        const conflictId = chosen.id === 'reinforced' ? 'rush_time' : (chosen.id === 'rush_time' ? 'reinforced' : null)
        if (conflictId) {
          for (let bi = badPool.length - 1; bi >= 0; bi--) {
            if (badPool[bi].id === conflictId) { badPool.splice(bi, 1); break }
          }
        }
      }
    }
    return picked
  },

  /** 顶栏 / 开场的紧凑词缀文本（≤10 字） */
  formatAffixesShort(list: TowerAffixDef[] | null | undefined): string {
    if (!list || list.length === 0) return ''
    if (list.length === 1) return list[0].hud ?? list[0].name
    const parts = list.map(a => a.short)
    const joined = parts.join('·')
    if (utf8Count(joined) <= 10) return joined
    return parts.join('')
  },
}
