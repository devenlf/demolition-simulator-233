// ≈ Game/Config.lua 里的函数部分（数据由 tools/export-lua.lua 导出到 game/data/*，这里只放函数）。
// 注意：导出的 CONFIG 是 Config.lua 跑完以后的表——合同的 no / unlock（星数线）/ time（timeMul 标定后的工期）已经算好了，
// 这里的 starLine 只给对拍和以后改表用，游戏里直接读 CONFIG.Contracts[id].unlock / time。
// 数组下标：原版 1 基的表（Tools、Upgrades、Ranks、ContractOrder、incomeK…）导出后是 0 基数组。
import { CONFIG } from './data/config'
import { INCOME_RAW } from './data/income'

/** 合同定义（字段照原版 Config.Contracts） */
export interface ContractDef {
  id: string
  chapter: number
  no: number
  level?: number
  name: string
  client?: string
  address?: string
  building?: string
  unlock: number
  reqTool?: string
  time: number
  target: number
  mainTarget?: number
  clearTarget: number
  timeStar: number
  pay: number
  bonus2: number
  bonus3: number
  special?: string
  tools?: string
  desc?: string
  area?: number
  penalty?: number
  /** 新手训练场：物价基数写死 */
  priceBase?: number
  /** 新手训练场：自带工具窗口 */
  window?: RunWindow
}

/** 工具窗口（Data/RunTune.lua 的 windows[i]）：tools = [id, 物价比例]，入门比例 0 */
export interface RunWindow {
  from: number
  to: number
  entry: string
  tools: [string, number][]
  vac?: [string, number]
  upkeep?: number
}

/** 工具定义（字段照原版 Config.Tools，只列规则层用到的） */
export interface ToolDef {
  id: string
  name: string
  key?: string
  power: number
  grade?: number
  price?: number
  damage?: number
  radius?: number
  range?: number
  cooldown?: number
  mode?: string
  vehicle?: boolean
  blastOnly?: boolean
  loadCap?: boolean
  autoCompress?: boolean
  issued?: boolean
  tier?: number
  upkeep?: { kind: 'power' | 'fuel' | 'explosive'; per: number }
  desc?: string
  [k: string]: any
}

/** 通用升级定义（Config.Upgrades） */
export interface UpgradeDef { id: string; name: string; max: number; base: number; growth: number; desc: string }

export const CFG: any = CONFIG
export const TOOLS: ToolDef[] = CONFIG.Tools
export const UPGRADES: UpgradeDef[] = CONFIG.Upgrades
export const CONTRACT_ORDER: string[] = CONFIG.ContractOrder
export const CONTRACTS: Record<string, ContractDef> = CONFIG.Contracts

/** 合同定义（没有返回 undefined） */
export function contractDef(id: string | null | undefined): ContractDef | undefined {
  return id ? CONTRACTS[id] : undefined
}

/** 这单的电费 / 油费单价系数（没有合同 = 1）≈ Config.UpkeepScale */
export function upkeepScale(def: ContractDef | null | undefined): number {
  if (!def || !def.pay || def.pay <= 0) return 1.0
  const U = CONFIG.Upkeep
  const s = Math.pow(def.pay / U.scaleRef, U.scaleExp)
  return Math.max(U.scaleMin, Math.min(U.scaleMax, s))
}

/** 旧经济：这单每包炸药的价钱（没有合同：工具表里的原价）。游戏里用 run.packPrice ≈ Config.PackPrice */
export function packPrice(def: ContractDef | null | undefined): number {
  if (!def || !def.pay || def.pay <= 0) {
    for (const t of TOOLS) {
      if (t.id === 'dynamite' && t.upkeep) return t.upkeep.per
    }
    return 0
  }
  const U = CONFIG.Upkeep
  return Math.max(U.packMin, Math.floor(def.pay * U.packPayRatio + 0.5))
}

/** 旧经济的通用升级价（推演导出还在读；游戏里用 run.upgradeCost）≈ Config.UpgradeCost */
export function upgradeCost(def: UpgradeDef, level: number): number {
  return Math.floor(def.base * Math.pow(def.growth, level) + 0.5)
}

/** 旧经济：工具从 lv 升到 lv+1 的价格（满级 / 不能升返回 null）。游戏里用 run.levelCost ≈ Config.ToolLevelCost */
export function toolLevelCost(def: ToolDef | null | undefined, lv: number): number | null {
  const L = CONFIG.ToolLevel
  if (!def || (def.price || 0) <= 0 || lv < 1 || lv >= L.max) return null
  return Math.floor(def.price * L.costBase * Math.pow(L.costGrowth, lv - 1) + 0.5)
}

/** 第 n 单的解锁星数（按百分之一整数算，避开 2.06 × 10 = 20.599999… 的浮点误差）≈ Config.StarLine */
export function starLine(n: number, old: number): number {
  const E = CONFIG.Econ
  if (n < E.starFrom) return old
  const per100 = Math.floor(E.starPer * 100 + 0.5)
  return Math.floor((per100 * (n - 1) + 99) / 100)
}

/** 本单碎渣卖价系数：碎渣原价 × 系数 = 价款 × K（K 按章）；没量过原价的楼不压价 ≈ Config.IncomeMul */
export function incomeMul(def: ContractDef | null | undefined): number {
  if (!def) return 1.0
  const raw = INCOME_RAW[def.id]
  if (!raw || raw <= 0) return 1.0
  const k = CONFIG.Econ.incomeK[(def.chapter || 1) - 1] ?? 1.0
  return ((def.pay || 0) * k) / raw
}

/** 本单碎渣原价（Data/Income.lua；没有返回 undefined）≈ Config.IncomeRaw */
export function incomeRaw(id: string): number | undefined {
  return INCOME_RAW[id]
}

/** 工具定义 ≈ State.ToolDef */
export function toolDef(id: string | null | undefined): ToolDef | undefined {
  if (!id) return undefined
  for (const t of TOOLS) if (t.id === id) return t
  return undefined
}

/** 通用升级定义 ≈ State.UpgradeDef */
export function upgradeDef(id: string): UpgradeDef | undefined {
  for (const u of UPGRADES) if (u.id === id) return u
  return undefined
}

/**
 * 破坏力从低到高（原版 4b7df89 Config.ToolPowerOrder / ToolPowerRank）：底部工具栏、合同书「本单工具」、工具棚都按这个顺序从左往右排。
 * 手工 → 电动 → 液压 → 机械 → 神装，炸药排在武器后面；吸渣机不算破坏工具，固定放最右。
 */
export const TOOL_POWER_ORDER: string[] = CONFIG.ToolPowerOrder
export const TOOL_POWER_RANK: Record<string, number> = CONFIG.ToolPowerRank

/**
 * 按破坏力从低到高排一份工具 id（不改原表）≈ Config.SortByPower：
 * 不认识的 id 当 15.5（排在武器后、吸渣机前）；同名次保持原来的相对顺序（原版 table.sort 比较 a.i < b.i，等于稳定排序）。
 */
export function sortByPower(ids: readonly string[]): string[] {
  const out = ids.map((id, i) => ({ id, i, r: TOOL_POWER_RANK[id] ?? 15.5 }))
  out.sort((a, b) => (a.r !== b.r ? a.r - b.r : a.i - b.i))
  return out.map(e => e.id)
}
