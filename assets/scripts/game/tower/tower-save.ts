// ≈ 原版 scripts/Game/TowerSave.lua：爬塔独立存档（独立钱包、武器 / 金币工具 / 技能等级、携带栏、破城巨锤段数、免费升级库存与每日计数、
// 区段增益、整图通关进度、按层广告使用记录、统计），以及进塔快照合同 State / 退塔恢复。纯逻辑，不 import 'cc'。
// 233 版改动：
//   · 不自己写文件：读写走注入的本机存储（setTowerStorage）；233 只有本机存储，没有云存档。
//   · 存档键换成 233 版自己的（TOWER_SAVE_KEY），不读 TapTap 版的 chailou_tower_save.json。
//   · cjson.encode / decode → JSON.stringify / parse。
// 和原版一样的约定：data 是 JSON 能直接存的普通对象；整数格式化（floor）与夹取（clamp）照抄 normalizeData。
// 1 基 → 0 基：buffPicks.list 原版 1 基数组、replaceSlot 1..4；这里数组 0 基，但 replaceSlot 参数仍按原版 1..4 传（界面上的「槽位 1–4」），见 addOrUpgradeBuff。
import { TowerTune } from './tower-tune'
import { TowerArsenal } from './tower-arsenal'
import { towerToolDef } from './tower-weapons'
import { tonumber } from '../run'

/** 233 版爬塔存档键（平台层用它写本机存储；独立于合同存档 SAVE_KEY） */
export const TOWER_SAVE_KEY = 'chailou233.v1.tower'
const SAVE_VERSION = 1

export interface TowerStats {
  plays: number; fails: number; playSec: number; totalCells: number; earned: number
  bestHit: number; bestCombo: number; bigCollapse: number; safes: number; stuns: number; props: number
  [k: string]: number
}
export interface TowerBuffPick { id: string; lv: number }
export interface TowerSaveData {
  version: number
  floor: number
  best: number
  coins: number
  starter: number
  weapons: Record<string, { owned: boolean; lv: number }>
  coinTools: Record<string, boolean>
  skills: Record<string, number>
  toolbarPins: Record<string, boolean>
  equipped: string
  freeUps: number
  dailyFreeUp: { date: number; count: number }
  buffPicks: { segment: number; list: TowerBuffPick[] }
  consecFails: number
  cleared: Record<string, Record<string, boolean>>
  adUsed: Record<string, Record<string, boolean>>
  stats: TowerStats
}

/** 本机存储（平台层注入）：read 没有 = null；write 返回 false = 没写成 */
export interface TowerStorage {
  read(key: string): string | null
  write(key: string, text: string): boolean
}

/** 合同模式 State 的形状（只用到这些字段；game/state.ts 的 State 满足） */
export interface StateLike {
  coins: number
  owned: Record<string, boolean>
  tool: string
  recentTools: string[]
  up: Record<string, number>
  toolLv: Record<string, number>
  trialTool: string | null
  bag: { count: number; value: number; cells: number; byMat: Record<string, number> }
  ads?: { day: number; counts: Record<string, number> }
  dirty?: boolean
  save?: () => void
}
export interface RunLike { def: any }

/** 进塔时保存的合同工作态快照 */
export interface StateSnapshot {
  coins: number
  owned: Record<string, boolean>
  tool: string
  recentTools: string[]
  up: Record<string, number>
  toolLv: Record<string, number>
  trialTool: string | null
  bag: { count: number; value: number; cells: number; byMat: Record<string, number> }
  runDef: any
}

function newStats(): TowerStats {
  return { plays: 0, fails: 0, playSec: 0.0, totalCells: 0.0, earned: 0, bestHit: 0, bestCombo: 0, bigCollapse: 0, safes: 0, stuns: 0, props: 0 }
}

function newData(): TowerSaveData {
  return {
    version: SAVE_VERSION,
    floor: 1,
    best: 0,
    coins: 0,
    starter: 0,
    weapons: { sledge: { owned: true, lv: 1 } },
    coinTools: {},
    skills: {},
    toolbarPins: { sledge: true },
    equipped: 'sledge',
    freeUps: 0,
    dailyFreeUp: { date: 0, count: 0 },
    buffPicks: { segment: 1, list: [] },
    consecFails: 0,
    cleared: {},
    adUsed: {},
    stats: newStats(),
  }
}

const floor = Math.floor, max = Math.max, min = Math.min
const isObj = (v: any) => v != null && typeof v === 'object'

function shallowCopy<T extends object>(t: T | null | undefined): T {
  const out: any = {}
  if (!isObj(t)) return out
  for (const k of Object.keys(t!)) out[k] = (t as any)[k]
  return out
}

let storage_: TowerStorage | null = null
let arsenalListFn_: (() => { id: string }[]) | null = () => TowerArsenal.all()
/** 「这个工具在不在工具表里」（≈ State.ToolDef(id) ~= nil）；默认 towerToolDef，测试 / 集成层可换 */
let toolRegistered_: (id: string) => boolean = (id) => towerToolDef(id) != null
/** 合同模式 State（Reset / 跨日清 tower_* 广告计数用；集成层 setTowerState 注入） */
let state_: StateLike | null = null

const LEGACY_WEAPON_ID_MAP: Record<string, string> = {
  tower_air: 'airstrike',
  tower_quake: 'quake_piler',
  tower_tornado: 'tornado',
  tower_nuke: 'nuke',
}

/** 所有可识别武器的推进 / 栏位展示顺序（金币工具线，破城巨锤紧跟大锤；超级武器按解锁层、同层按 id） */
function orderedAllWeaponIds(): string[] {
  const ids: string[] = []
  const seen = new Set<string>()
  const push = (id: string) => { if (!seen.has(id)) { seen.add(id); ids.push(id) } }
  for (const w of TowerTune.COIN_TOOLS) {
    push(w.id)
    if (w.id === 'sledge') push('tower_hammer')
  }
  const supers: { id: string; floor: number }[] = []
  const superSeen = new Set<string>()
  const addSuper = (id: string) => {
    if (id && id !== 'tower_hammer' && !seen.has(id) && !superSeen.has(id)) {
      superSeen.add(id)
      const meta = TowerTune.weaponMeta(id)
      supers.push({ id, floor: meta ? meta.unlockFloor : 999 })
    }
  }
  for (const w of TowerTune.SUPER_WEAPONS) addSuper(w.id)
  if (arsenalListFn_) for (const w of arsenalListFn_() || []) addSuper(w.id)
  supers.sort((a, b) => (a.floor !== b.floor ? a.floor - b.floor : (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)))
  for (const e of supers) push(e.id)
  return ids
}

function normalizeData(raw: any): TowerSaveData {
  const d = newData()
  if (!isObj(raw)) return d
  d.version = max(1, floor(tonumber(raw.version) ?? SAVE_VERSION))
  d.floor = max(1, floor(tonumber(raw.floor) ?? 1))
  d.best = max(0, floor(tonumber(raw.best) ?? 0))
  d.coins = max(0, floor(tonumber(raw.coins) ?? 0))
  d.starter = max(0, min(3, floor(tonumber(raw.starter) ?? 0)))
  d.consecFails = max(0, floor(tonumber(raw.consecFails) ?? 0))
  d.freeUps = max(0, min(TowerTune.FREE_UP_MAX_STOCK, floor(tonumber(raw.freeUps) ?? 0)))

  if (isObj(raw.weapons)) {
    d.weapons = {}
    for (const k of strKeys(raw.weapons)) {
      const v = raw.weapons[k]
      if (isObj(v)) {
        const dstId = LEGACY_WEAPON_ID_MAP[k] ?? k
        const owned = v.owned === true
        const lv = max(1, min(TowerTune.WEAPON_LV_MAX, floor(tonumber(v.lv) ?? 1)))
        const cur = d.weapons[dstId]
        if (cur) {
          cur.owned = cur.owned || owned
          cur.lv = max(cur.lv, lv)
        } else {
          d.weapons[dstId] = { owned, lv }
        }
      }
    }
  }
  d.weapons.sledge = d.weapons.sledge ?? { owned: true, lv: 1 }
  d.weapons.sledge.owned = true
  d.weapons.sledge.lv = max(1, d.weapons.sledge.lv ?? 1)

  if (isObj(raw.coinTools)) for (const k of strKeys(raw.coinTools)) if (raw.coinTools[k] === true) d.coinTools[k] = true
  if (isObj(raw.skills)) {
    for (const k of strKeys(raw.skills)) {
      const lv = max(0, floor(tonumber(raw.skills[k]) ?? 0))
      if (lv > 0) d.skills[k] = lv
    }
  }
  if (isObj(raw.toolbarPins)) {
    d.toolbarPins = {}
    for (const k of strKeys(raw.toolbarPins)) {
      if (raw.toolbarPins[k] === true) d.toolbarPins[LEGACY_WEAPON_ID_MAP[k] ?? k] = true
    }
  }
  if (Object.keys(d.toolbarPins).length === 0) d.toolbarPins.sledge = true
  if (typeof raw.equipped === 'string' && raw.equipped !== '') d.equipped = LEGACY_WEAPON_ID_MAP[raw.equipped] ?? raw.equipped

  if (isObj(raw.dailyFreeUp)) {
    d.dailyFreeUp = {
      date: max(0, floor(tonumber(raw.dailyFreeUp.date) ?? 0)),
      count: max(0, floor(tonumber(raw.dailyFreeUp.count) ?? 0)),
    }
  }
  if (isObj(raw.buffPicks)) {
    const seg = max(1, floor(tonumber(raw.buffPicks.segment) ?? 1))
    const list: TowerBuffPick[] = []
    // 原版 ipairs：只认数组、遇到第一个 nil 就停（JSON 对象 {"1":…} 解出来是字符串键，ipairs 一个也拿不到）
    if (Array.isArray(raw.buffPicks.list)) {
      for (const item of raw.buffPicks.list) {
        if (item === undefined || item === null) break
        if (isObj(item) && typeof item.id === 'string') list.push({ id: item.id, lv: max(1, floor(tonumber(item.lv) ?? 1)) })
      }
    }
    d.buffPicks = { segment: seg, list }
  }
  if (isObj(raw.cleared)) {
    for (const rk of strKeys(raw.cleared)) {
      const map = raw.cleared[rk]
      if (isObj(map)) {
        d.cleared[rk] = {}
        for (const bk of strKeys(map)) if (map[bk] === true) d.cleared[rk][bk] = true
      }
    }
  }
  if (isObj(raw.adUsed)) {
    for (const fk of strKeys(raw.adUsed)) {
      const map = raw.adUsed[fk]
      if (isObj(map)) {
        d.adUsed[fk] = {}
        for (const ak of strKeys(map)) if (map[ak] === true) d.adUsed[fk][ak] = true
      }
    }
  }
  if (isObj(raw.stats)) {
    for (const k of Object.keys(d.stats)) {
      const n = tonumber(raw.stats[k])
      if (n !== undefined) d.stats[k] = n
    }
  }
  TowerSave.pruneEndless(d.floor, d)
  return d
}

/** 原版 pairs + type(k) == "string"：JSON 数组解出来是整数键，Lua 里全跳过；JS 的数组下标是字符串，这里先排掉 */
function strKeys(o: any): string[] {
  return Array.isArray(o) ? [] : Object.keys(o)
}

/** 无尽轮次号（121–160 = 1，161–200 = 2 …） */
function cycleOf(n: number): number {
  return floor((n - 121) / 40) + 1
}

export const TowerSave = {
  data: newData(),
  dirty: false,
  saveTimer: 0.0,
  dirtyCoins: 0,
  /** 碎渣折现的小数累计（防 0.05/格 精度丢失） */
  coinFrac: 0.0,

  // ------------------------------------------------------------------ 注入
  /** 平台层注入本机存储 */
  setStorage(s: TowerStorage | null): void { storage_ = s },
  /** 合同模式 State（game/state.ts 的 State） */
  setState(s: StateLike | null): void { state_ = s },
  setArsenalProvider(fn: (() => { id: string }[]) | null): void { arsenalListFn_ = fn },
  /** 换「工具在不在工具表里」的判断（≈ State.ToolDef ~= nil） */
  setToolRegistered(fn: (id: string) => boolean): void { toolRegistered_ = fn },

  newData,

  /** 清理早于上一轮的无尽进度与广告计数（保留 1–120 主线及 当前轮 − 1 起的无尽轮次） */
  pruneEndless(floorNo?: number | null, data?: TowerSaveData | null): boolean {
    const d = data ?? TowerSave.data
    if (!isObj(d)) return false
    const f = max(1, floor(tonumber(floorNo ?? d.floor ?? 1) ?? 1))
    if (f <= 160) return false
    const curCycle = cycleOf(f)
    const keepFromCycle = curCycle - 1
    if (keepFromCycle <= 1) return false
    let changed = false
    if (isObj(d.cleared)) {
      for (const rk of Object.keys(d.cleared)) {
        const m = /^endless_(\d+)_/.exec(rk)
        const c = m ? Number(m[1]) : NaN
        if (!isNaN(c) && c < keepFromCycle) { delete d.cleared[rk]; changed = true }
      }
    }
    if (isObj(d.adUsed)) {
      for (const fk of Object.keys(d.adUsed)) {
        const n = tonumber(fk)
        if (n !== undefined && n >= 121) {
          if (cycleOf(n) < keepFromCycle) { delete d.adUsed[fk]; changed = true }
        }
      }
    }
    if (changed && d === TowerSave.data) TowerSave.dirty = true
    return changed
  },

  /** 落盘（JSON 交给注入的本机存储） */
  save(): boolean {
    let text: string
    try { text = JSON.stringify(TowerSave.data) } catch { return false }
    if (!storage_) return false
    let ok = false
    try { ok = storage_.write(TOWER_SAVE_KEY, text) !== false } catch { ok = false }
    if (ok) {
      TowerSave.dirty = false
      TowerSave.saveTimer = 0.0
      TowerSave.dirtyCoins = 0
      return true
    }
    return false
  },

  /** 读档：没有 / 坏了 → 默认值并返回 false */
  load(): boolean {
    TowerSave.coinFrac = 0.0
    TowerSave.dirty = false
    TowerSave.saveTimer = 0.0
    TowerSave.dirtyCoins = 0
    let text: string | null = null
    try { text = storage_ ? storage_.read(TOWER_SAVE_KEY) : null } catch { text = null }
    if (text == null) {
      TowerSave.data = newData()
      return false
    }
    let raw: any
    try { raw = JSON.parse(text) } catch { raw = undefined }
    if (!isObj(raw)) {
      console.warn('[TowerSave] 存档解析失败，使用默认值')
      TowerSave.data = newData()
      return false
    }
    TowerSave.data = normalizeData(raw)
    return true
  },

  /** 直接用一个原始对象读档（测试 / 迁移用；同 load 的规整） */
  loadRaw(raw: any): void {
    TowerSave.data = normalizeData(raw)
  },

  /** 重置爬塔进度（只清爬塔广告每日计数，绝不碰合同点位） */
  reset(): void {
    TowerSave.data = newData()
    TowerSave.coinFrac = 0.0
    TowerSave.dirty = false
    TowerSave.saveTimer = 0.0
    TowerSave.dirtyCoins = 0
    const S = state_
    if (S && isObj(S.ads) && isObj(S.ads!.counts)) {
      for (const k of Object.keys(S.ads!.counts)) if (k.slice(0, 6) === 'tower_') delete S.ads!.counts[k]
      S.dirty = true
      if (S.save) S.save()
    }
    TowerSave.save()
  },

  markDirty(coinDelta?: number | null): void {
    TowerSave.dirty = true
    if (coinDelta != null && coinDelta > 0) TowerSave.dirtyCoins = TowerSave.dirtyCoins + coinDelta
    if (TowerSave.dirtyCoins >= TowerTune.SAVE_COIN_THRESHOLD) TowerSave.save()
  },

  tick(dt: number): void {
    if (!TowerSave.dirty) return
    TowerSave.saveTimer = TowerSave.saveTimer + dt
    if (TowerSave.saveTimer >= TowerTune.SAVE_FLUSH_SEC) TowerSave.save()
  },

  /** 加爬塔金币（小数累计；返回实际加的整数） */
  addCoins(amount: number): number {
    if (!amount || amount <= 0) return 0
    TowerSave.coinFrac = TowerSave.coinFrac + amount
    const whole = floor(TowerSave.coinFrac + 1e-6)
    if (whole <= 0) return 0
    TowerSave.coinFrac = max(0.0, TowerSave.coinFrac - whole)
    TowerSave.data.coins = (TowerSave.data.coins ?? 0) + whole
    TowerSave.data.stats.earned = (TowerSave.data.stats.earned ?? 0) + whole
    TowerSave.markDirty(whole)
    return whole
  },

  /** 花钱（不够返回 false；花了立刻落盘） */
  spendCoins(cost: number): boolean {
    cost = floor(cost ?? 0)
    if (cost <= 0) return true
    if ((TowerSave.data.coins ?? 0) < cost) return false
    TowerSave.data.coins = TowerSave.data.coins - cost
    TowerSave.save()
    return true
  },

  /** 扣款（不低于 0，保留楼误伤用）；返回实际扣的 */
  deductCoins(penalty: number): number {
    penalty = floor(penalty ?? 0)
    if (penalty <= 0) return 0
    const cur = TowerSave.data.coins ?? 0
    const actual = min(cur, penalty)
    TowerSave.data.coins = cur - actual
    if (actual > 0) TowerSave.markDirty(0)
    return actual
  },

  hasWeapon(id: string): boolean {
    if (id === 'sledge') return true
    const d = TowerSave.data
    if (d.coinTools && d.coinTools[id] === true) return true
    return d.weapons != null && d.weapons[id] != null && d.weapons[id].owned === true
  },

  weaponLevel(id: string): number {
    const w = TowerSave.data.weapons && TowerSave.data.weapons[id]
    return w ? max(1, w.lv ?? 1) : 1
  },

  isPinned(id: string): boolean {
    return TowerSave.data.toolbarPins != null && TowerSave.data.toolbarPins[id] === true
  },

  pinCount(): number {
    let count = 0
    const pins = TowerSave.data.toolbarPins || {}
    for (const id of Object.keys(pins)) if (pins[id] === true && TowerSave.hasWeapon(id)) count++
    return count
  },

  /** 勾选 / 取消携带：返回 [ok, 原因]（满 9 格「携带已满9格」，只剩 1 把「至少带1把」） */
  setPin(id: string, pinned: boolean): [boolean, string | null] {
    if (!TowerSave.hasWeapon(id)) return [false, '未拥有']
    const pins = TowerSave.data.toolbarPins
    if (pinned) {
      if (pins[id] === true) return [true, null]
      if (TowerSave.pinCount() >= TowerTune.MAX_TOOLBAR_SLOTS) return [false, '携带已满9格']
      pins[id] = true
    } else {
      if (pins[id] !== true) return [true, null]
      if (TowerSave.pinCount() <= 1) return [false, '至少带1把']
      delete pins[id]
    }
    TowerSave.save()
    return [true, null]
  },

  ownWeapon(id: string, isCoinTool?: boolean): void {
    const d = TowerSave.data
    d.weapons[id] = d.weapons[id] ?? { owned: true, lv: 1 }
    d.weapons[id].owned = true
    d.weapons[id].lv = max(1, d.weapons[id].lv ?? 1)
    if (isCoinTool) d.coinTools[id] = true
    if (toolRegistered_(id) && !d.toolbarPins[id] && TowerSave.pinCount() < TowerTune.MAX_TOOLBAR_SLOTS) d.toolbarPins[id] = true
    TowerSave.save()
  },

  /** 破城巨锤永久保留段数 0–3；≥1 时拥有并可入栏 */
  setStarter(stage: number): void {
    stage = max(0, min(3, floor(stage ?? 0)))
    TowerSave.data.starter = stage
    if (stage >= 1) TowerSave.ownWeapon('tower_hammer', false)
    else TowerSave.save()
  },

  setWeaponLevel(id: string, lv: number): void {
    const d = TowerSave.data
    d.weapons[id] = d.weapons[id] ?? { owned: true, lv: 1 }
    d.weapons[id].lv = max(1, min(TowerTune.WEAPON_LV_MAX, floor(lv ?? 1)))
    TowerSave.save()
  },

  skillLevel(id: string): number {
    return (TowerSave.data.skills && TowerSave.data.skills[id]) || 0
  },

  setSkillLevel(id: string, lv: number): void {
    const sk = TowerTune.skillMeta(id)
    const cap = sk ? sk.maxLv : 20
    const v = max(0, min(cap, floor(lv ?? 0)))
    if (v > 0) TowerSave.data.skills[id] = v
    else delete TowerSave.data.skills[id]
    TowerSave.save()
  },

  /** 每日免费升级计数按北京时间自然日重置（跨日同时清合同 State 里的 tower_free_up 计数） */
  ensureDailyFreeUp(todayKey: number): void {
    const d = TowerSave.data
    if (!isObj(d.dailyFreeUp)) {
      d.dailyFreeUp = { date: todayKey, count: 0 }
      TowerSave.save()
    } else if (d.dailyFreeUp.date !== todayKey) {
      d.dailyFreeUp.date = todayKey
      d.dailyFreeUp.count = 0
      const S = state_
      if (S && isObj(S.ads) && isObj(S.ads!.counts)) delete S.ads!.counts.tower_free_up
      TowerSave.save()
    }
  },

  dailyFreeUpUsed(todayKey: number): number {
    TowerSave.ensureDailyFreeUp(todayKey)
    return TowerSave.data.dailyFreeUp.count ?? 0
  },

  recordDailyFreeUp(todayKey: number): void {
    TowerSave.ensureDailyFreeUp(todayKey)
    TowerSave.data.dailyFreeUp.count = (TowerSave.data.dailyFreeUp.count ?? 0) + 1
    TowerSave.save()
  },

  /** 加免费升级库存（上限 FREE_UP_MAX_STOCK = 3）；返回实际加的 */
  addFreeUp(n?: number | null): number {
    const cur = TowerSave.data.freeUps ?? 0
    const nxt = min(TowerTune.FREE_UP_MAX_STOCK, cur + (n ?? 1))
    const added = max(0, nxt - cur)
    TowerSave.data.freeUps = nxt
    TowerSave.save()
    return added
  },

  useFreeUp(): boolean {
    const cur = TowerSave.data.freeUps ?? 0
    if (cur <= 0) return false
    TowerSave.data.freeUps = cur - 1
    TowerSave.save()
    return true
  },

  /** 底部武器栏：勾选携带且已拥有（最多 9 格，不按使用重排）+ 本层临时试用武器（不写盘） */
  toolbarIds(tempIds?: string[] | null): string[] {
    const out: string[] = []
    const seen = new Set<string>()
    const MAX = TowerTune.MAX_TOOLBAR_SLOTS
    for (const id of orderedAllWeaponIds()) {
      if (TowerSave.hasWeapon(id) && TowerSave.isPinned(id) && toolRegistered_(id)) {
        out.push(id)
        seen.add(id)
        if (out.length >= MAX) break
      }
    }
    if (Array.isArray(tempIds)) {
      for (const tid of tempIds) {
        if (typeof tid === 'string' && !seen.has(tid) && toolRegistered_(tid)) {
          if (out.length < MAX) out.push(tid)
          else out[MAX - 1] = tid // 原版 out[MAX_TOOLBAR_SLOTS] = tid（1 基第 9 格）
          seen.add(tid)
        }
      }
    }
    if (out.length === 0) {
      TowerSave.data.toolbarPins.sledge = true
      out.push('sledge')
    }
    return out
  },

  hasWeaponOrTemp(id: string, tempSet?: Record<string, boolean> | null): boolean {
    return TowerSave.hasWeapon(id) || (tempSet != null && tempSet[id] === true)
  },

  equipped(tempSet?: Record<string, boolean> | null): string {
    const id = TowerSave.data.equipped
    if (typeof id === 'string' && TowerSave.hasWeaponOrTemp(id, tempSet) && toolRegistered_(id)) return id
    let tempList: string[] | null = null
    if (tempSet) {
      tempList = []
      // 原版 pairs(tempSet)：顺序不定；临时集最多两项（F1 巨锤 + 试用武器），这里按插入顺序
      for (const tid of Object.keys(tempSet)) if (tempSet[tid]) tempList.push(tid)
    }
    const bar = TowerSave.toolbarIds(tempList)
    return bar[0] ?? 'sledge'
  },

  setEquipped(id: string, tempSet?: Record<string, boolean> | null): void {
    if (TowerSave.hasWeaponOrTemp(id, tempSet)) {
      // 临时试用武器只更新运行期内存，不污染持久化 equipped
      if (tempSet && tempSet[id] && !TowerSave.hasWeapon(id)) return
      TowerSave.data.equipped = id
      TowerSave.markDirty(0)
    }
  },

  adUsed(floorNo: number, key: string): boolean {
    const row = TowerSave.data.adUsed && TowerSave.data.adUsed[String(floorNo)]
    return row != null && row[key] === true
  },

  markAdUsed(floorNo: number, key: string): void {
    const fk = String(floorNo)
    TowerSave.data.adUsed[fk] = TowerSave.data.adUsed[fk] ?? {}
    TowerSave.data.adUsed[fk][key] = true
    TowerSave.save()
  },

  clearFloorAdUsed(floorNo: number): void {
    if (TowerSave.data.adUsed) {
      delete TowerSave.data.adUsed[String(floorNo)]
      TowerSave.save()
    }
  },

  /** 进塔：保存合同工作态快照，再把爬塔钱包和武器同步进 State / Run（HUD / Player / Tools 共用） */
  snapshotAndEnter(State: StateLike, Run: RunLike): StateSnapshot {
    const snap: StateSnapshot = {
      coins: State.coins,
      owned: shallowCopy(State.owned),
      tool: State.tool,
      recentTools: [...(State.recentTools || [])],
      up: shallowCopy(State.up),
      toolLv: shallowCopy(State.toolLv),
      trialTool: State.trialTool,
      bag: { count: State.bag.count, value: State.bag.value, cells: State.bag.cells, byMat: shallowCopy(State.bag.byMat) },
      runDef: Run.def,
    }
    TowerSave.syncToState(State, Run)
    return snap
  },

  /** 爬塔钱包 + 武器同步进 State（不改 stats / contracts / achieved） */
  syncToState(S: StateLike, R: RunLike | null, tempSet?: Record<string, boolean> | null): void {
    const d = TowerSave.data
    S.coins = d.coins ?? 0
    const owned: Record<string, boolean> = {}
    const toolLv: Record<string, number> = {}
    owned.sledge = true
    toolLv.sledge = TowerSave.weaponLevel('sledge')
    for (const k of Object.keys(d.weapons || {})) {
      const v = d.weapons[k]
      if (isObj(v) && v.owned) { owned[k] = true; toolLv[k] = max(1, v.lv ?? 1) }
    }
    for (const k of Object.keys(d.coinTools || {})) {
      if (d.coinTools[k] === true) { owned[k] = true; toolLv[k] = toolLv[k] ?? 1 }
    }
    if (tempSet) {
      for (const k of Object.keys(tempSet)) if (tempSet[k]) { owned[k] = true; toolLv[k] = toolLv[k] ?? 1 }
    }
    S.owned = owned
    S.toolLv = toolLv
    S.trialTool = null
    S.up = { strength: 0, bag: 0, magnet: 0, grinder: 0, boots: 0, helmet: 0 }
    S.bag = { count: 0, value: 0.0, cells: 0.0, byMat: {} }
    const eq = TowerSave.equipped(tempSet)
    S.tool = eq
    S.recentTools = [eq]
    if (R) R.def = null
  },

  /** 退塔：恢复合同工作态快照（零污染） */
  restoreState(S: StateLike, R: RunLike, snap: StateSnapshot | null): void {
    if (!snap) return
    S.coins = snap.coins
    S.owned = snap.owned
    S.tool = snap.tool
    S.recentTools = snap.recentTools
    S.up = snap.up
    S.toolLv = snap.toolLv
    S.trialTool = snap.trialTool
    S.bag = snap.bag
    R.def = snap.runDef
  },

  // ------------------------------------------------------------------ 区段增益与整图通关进度（M3）
  /** 每 20 层一个区段（1–20 = 1，21–40 = 2 …） */
  segmentOf(floorNo?: number | null): number {
    return max(1, floor((max(1, tonumber(floorNo) ?? 1) - 1) / 20) + 1)
  },

  buffPicks(): { segment: number; list: TowerBuffPick[] } {
    const d = TowerSave.data
    if (!isObj(d.buffPicks)) d.buffPicks = { segment: TowerSave.segmentOf(d.floor), list: [] }
    if (!Array.isArray(d.buffPicks.list)) d.buffPicks.list = []
    return d.buffPicks
  },

  /** 切入新区段时清空已选增益；返回是否清了 */
  ensureBuffSegment(floorNo: number): boolean {
    const seg = TowerSave.segmentOf(floorNo)
    const bp = TowerSave.buffPicks()
    if (bp.segment !== seg) {
      bp.segment = seg
      bp.list = []
      TowerSave.dirty = true
      return true
    }
    return false
  },

  /**
   * 添加或升阶（上限 4 槽）；满 4 槽且不在已有槽内时要传 replaceSlot（1..4，同原版 1 基，界面「槽位 1–4」）。
   * targetSegment 非空（20/40/60/80 层区段末 Boss）时直接写进目标区段，免得进下一区段被清空。返回 [ok, 新等级]
   */
  addOrUpgradeBuff(id: string, replaceSlot?: number | null, targetSegment?: number | null): [boolean, number] {
    const bp = TowerSave.buffPicks()
    if (targetSegment != null && bp.segment !== targetSegment) {
      bp.segment = targetSegment
      bp.list = []
      TowerSave.dirty = true
    }
    const list = bp.list
    for (const item of list) {
      if (item.id === id) {
        item.lv = (item.lv ?? 1) + 1
        TowerSave.dirty = true
        return [true, item.lv]
      }
    }
    if (list.length < 4) {
      list.push({ id, lv: 1 })
      TowerSave.dirty = true
      return [true, 1]
    }
    if (replaceSlot != null && replaceSlot >= 1 && replaceSlot <= list.length) {
      list[replaceSlot - 1] = { id, lv: 1 }
      TowerSave.dirty = true
      return [true, 1]
    }
    return [false, 0]
  },

  clearedMap(regionKey: string): Record<string, boolean> {
    if (!isObj(TowerSave.data.cleared)) TowerSave.data.cleared = {}
    return TowerSave.data.cleared[regionKey] ?? {}
  },

  markCleared(regionKey: string | null | undefined, srcNo: number | null | undefined): void {
    if (!regionKey || srcNo == null) return
    if (!isObj(TowerSave.data.cleared)) TowerSave.data.cleared = {}
    if (!isObj(TowerSave.data.cleared[regionKey])) TowerSave.data.cleared[regionKey] = {}
    TowerSave.data.cleared[regionKey]['lv' + srcNo] = true
    TowerSave.dirty = true
  },

  isCleared(regionKey: string, srcNo: number): boolean {
    const c = TowerSave.data.cleared
    const map = c && c[regionKey]
    return isObj(map) && map['lv' + srcNo] === true
  },

  /** 测试用：回到刚启动的样子 */
  _resetForTest(): void {
    TowerSave.data = newData()
    TowerSave.dirty = false
    TowerSave.saveTimer = 0.0
    TowerSave.dirtyCoins = 0
    TowerSave.coinFrac = 0.0
  },
}
