// 233 版新增：本机「成绩 + 称号墙」（替代 TapTap 版的云排行榜 Ranking / RankPanel；做法参考大海捞针 233 的 profile.ts）。
// 233 H5 没有云存档和排行榜接口，全部记在本机（另一个存储键 RECORDS_KEY，平台层用 setRecordsSink 注入写入）。
//   成绩：最高合同（第几单 + 总星，和原版「最高合同榜」同一个口径）、每单最快完工 / 最赚钱（只算达标的）、通关次数、最近 20 次战绩。
//   称号墙：按拆楼的成绩设计的称号（docs/records-titles.md），每个有名字、说明、解锁条件（纯函数）、图标 emoji；同时只能佩戴一个。
// 新手训练场不进成绩（flow.ts 收工时就不调 onSettle）；测试存档（全部解锁）照记，界面自己决定要不要标。
// 称号都不和付费、看广告挂钩。全部是预设文本，没有玩家输入。
import { CFG, CONTRACT_ORDER, CONTRACTS } from './config-fn'
import type { ContractRecord, Stats } from './state'

export type TitleRarity = 'common' | 'rare' | 'epic' | 'legend'
export type TitleCategory = 'contract' | 'star' | 'speed' | 'money' | 'demolish' | 'special' | 'crate' | 'gear' | 'fun'

export const TITLE_CATEGORIES: { id: TitleCategory; name: string }[] = [
  { id: 'contract', name: '合同' },
  { id: 'star', name: '星级' },
  { id: 'speed', name: '速度' },
  { id: 'money', name: '赚钱' },
  { id: 'demolish', name: '拆除' },
  { id: 'special', name: '特殊验收' },
  { id: 'crate', name: '开箱' },
  { id: 'gear', name: '装备' },
  { id: 'fun', name: '趣味' },
]
export const RARITY_NAMES: Record<TitleRarity, string> = { common: '普通', rare: '稀有', epic: '史诗', legend: '传说' }
export const RARITY_ORDER: TitleRarity[] = ['legend', 'epic', 'rare', 'common']

/** 本机存储键 */
export const RECORDS_KEY = 'chailou233.v1.records'
const MAX_RECENT = 20
const MAX_DAYS = 500

/** 一单的成绩 */
export interface ContractBest {
  /** 结算次数（含违约） */
  runs: number
  /** 达标次数 */
  clears: number
  /** 达标那几次里最快的用时（秒） */
  bestTime: number | null
  /** 达标那几次里本单净赚最多 */
  bestNet: number | null
  /** 最高星级 */
  bestStars: number
  /** 最近一次结算（毫秒时间戳） */
  lastAt: number | null
}

/** 最近战绩一条 */
export interface RecentRun {
  id: string
  /** 第几单（1 起） */
  no: number
  name: string
  stars: number
  met: boolean
  timeUsed: number
  net: number
  at: number
  /** 这次刷新了最快 / 最赚 */
  pbTime: boolean
  pbNet: boolean
  replay: boolean
  /** 一句话：「3★ · 用时 04:12 · 净赚 12,345」之类由界面拼，这里给原因 settle / timeout */
  reason: string
}

/** 称号要用、State 里又没有的累计数 */
export interface RecordsCounters {
  /** 结算次数（不含训练场） */
  settles: number
  /** 达标次数 */
  clears: number
  /** 按种类的开箱数（State.stats.crates 是总数） */
  crates: Record<string, number>
  /** 按种类捡到的限时道具 */
  buffs: Record<string, number>
  /** 定向倒塌单倒进黄区、零损伤达标的次数 */
  toppleOk: number
  /** 分段起爆单顺序全对达标的次数 */
  seqOk: number
  /** 连廊单达标次数 */
  bridgeOk: number
  /** 夜班单达标次数 */
  nightOk: number
  /** 定向爆破单三星次数 */
  blastStar3: number
  /** 一单里净赚最多 */
  netMax: number
  /** 一单里买工具 / 升级花得最多 */
  spentMax: number
}

export interface RecordsData {
  v: 1
  best: Record<string, ContractBest>
  recent: RecentRun[]
  counters: RecordsCounters
  /** 一次性成就类的标记（fast50 / fast70 / clutch / night / dawn / frugal / fullKit / maxLevel …） */
  flags: Record<string, boolean>
  /** 用过的工具（买下或金色箱试用；炸药不算） */
  tools: Record<string, boolean>
  titles: Record<string, { at: number; seen: boolean }>
  equipped: string | null
  /** 来干活的日期（本地 YYYY-MM-DD） */
  days: string[]
  /**
   * 爬塔最高层（233 版：原版 cl_tower 云排行榜 Ranking.OnTowerFloor 换成本机成绩，用户 2026-12-13 定）；没打过不写。
   * best = 通关过的最高层，at = 刷新时间（毫秒）。爬塔称号名单还在等用户过目，这一版只记成绩
   */
  tower?: { best: number; at: number }
}

/** 判定称号用的上下文：records 自己的数据 + State 的跨合同数据 */
export interface TitleCtx {
  rec: RecordsData
  stats: Stats
  contracts: Record<string, ContractRecord>
  tutorialDone: boolean
}

export interface TitleDef {
  id: string
  cat: TitleCategory
  name: string
  desc: string
  rarity: TitleRarity
  /** 称号牌上的图标 */
  icon: string
  /** 隐藏：解锁前只显示 ？？？ 和 hint */
  hidden?: boolean
  hint?: string
  /** [当前, 目标]；当前 ≥ 目标就解锁（纯函数） */
  progress: (c: TitleCtx) => [number, number]
  /** 进度怎么显示：count 数字（默认）/ none 只看有没有 */
  unit?: 'count' | 'none'
}

// ============================================================================ 小工具
/** 达标过的最高一单：[第几单（1 起，0 = 一单都没有）, 合同 id] */
export function topContractOf(contracts: Record<string, ContractRecord>): [number, string | undefined] {
  let best = 0
  let bestId: string | undefined
  CONTRACT_ORDER.forEach((id, i) => {
    const c = contracts[id]
    if (c && (c.stars || 0) > 0) { best = i + 1; bestId = id }
  })
  return [best, bestId]
}

function totalStarsOf(contracts: Record<string, ContractRecord>): number {
  let n = 0
  for (const id of Object.keys(contracts)) if (CONTRACTS[id]) n += contracts[id].stars || 0
  return n
}

function countStars(contracts: Record<string, ContractRecord>, min: number): number {
  let n = 0
  for (const id of CONTRACT_ORDER) if ((contracts[id]?.stars || 0) >= min) n++
  return n
}

const GOD_TOOLS = ['ad_pulse', 'ad_rocket', 'ad_plasma']
const HEAVY_TOOLS = ['excavator', 'longarm', 'ball']
const ALL_BUFFS = ['speed', 'power', 'noload', 'double', 'magnet', 'free', 'hourglass', 'crit']

const top = (n: number) => (c: TitleCtx): [number, number] => [Math.min(n, topContractOf(c.contracts)[0]), n]
const stars = (n: number) => (c: TitleCtx): [number, number] => [Math.min(n, totalStarsOf(c.contracts)), n]
const stat = (key: string, n: number) => (c: TitleCtx): [number, number] => [c.stats[key] || 0, n]
const counter = (key: keyof RecordsCounters, n: number) => (c: TitleCtx): [number, number] => [(c.rec.counters[key] as number) || 0, n]
const flag = (f: string) => (c: TitleCtx): [number, number] => [c.rec.flags[f] ? 1 : 0, 1]
const crates = (type: string, n: number) => (c: TitleCtx): [number, number] => [c.rec.counters.crates[type] || 0, n]
const toolsUsed = (ids: string[]) => (c: TitleCtx): [number, number] => [ids.filter(id => c.rec.tools[id]).length, ids.length]
const unlockedExcept = (c: TitleCtx, skip: string[]) => Object.keys(c.rec.titles).filter(id => !skip.includes(id) && TITLE_IDS.has(id)).length

/** 各级资质的星数（Config.Ranks） */
const RANK_STARS: Record<string, number> = {}
for (const r of CFG.Ranks as { stars: number; name: string }[]) RANK_STARS[r.name] = r.stars

/** 速度类门槛：剩余工期占比（初定，等真机数据再调） */
export const SPEED_TARGETS = { fast: 0.5, lightning: 0.7, clutchSec: 10 }

// ============================================================================ 称号表（59 个：传说 6、史诗 15、稀有 24、普通 14；隐藏 3）
export const TITLE_DEFS: TitleDef[] = [
  // 合同进度（第几单 = 合同板顺序）
  { id: 'C01', cat: 'contract', icon: '🔨', name: '开工大吉', desc: '完成第 1 单（达标）', rarity: 'common', progress: top(1) },
  { id: 'C02', cat: 'contract', icon: '🏚️', name: '街道拆迁员', desc: '拆到第 5 单（第 5 单达标）', rarity: 'common', progress: top(5) },
  { id: 'C03', cat: 'contract', icon: '🏢', name: '单栋拆除专家', desc: '拆到第 10 单（第一章收官「烂尾大厦」）', rarity: 'rare', progress: top(10) },
  { id: 'C04', cat: 'contract', icon: '🏘️', name: '片区拆迁队长', desc: '拆到第 20 单（第二章收官「八角大楼」）', rarity: 'rare', progress: top(20) },
  { id: 'C05', cat: 'contract', icon: '🏙️', name: '高楼克星', desc: '拆到第 40 单（第三章收官）', rarity: 'epic', progress: top(40) },
  { id: 'C06', cat: 'contract', icon: '🏭', name: '老厂区改造王', desc: '拆到第 60 单（第四章收官）', rarity: 'epic', progress: top(60) },
  { id: 'C07', cat: 'contract', icon: '🏆', name: '清河镇总包', desc: '拆到第 80 单（第五章收官「钟楼广场」）', rarity: 'legend', progress: top(80) },
  {
    id: 'C08', cat: 'contract', icon: '🗺️', name: '一个不落', desc: '80 单全部达标', rarity: 'legend',
    progress: c => [countStars(c.contracts, 1), CONTRACT_ORDER.length],
  },
  // 星级（资质名照 Config.Ranks）
  { id: 'S01', cat: 'star', icon: '⭐', name: 'C 级资质', desc: `总星数达到 ${RANK_STARS['C 级'] ?? 3}`, rarity: 'common', progress: stars(RANK_STARS['C 级'] ?? 3) },
  { id: 'S02', cat: 'star', icon: '💫', name: '特级资质', desc: `总星数达到 ${RANK_STARS['特级'] ?? 45}`, rarity: 'rare', progress: stars(RANK_STARS['特级'] ?? 45) },
  { id: 'S03', cat: 'star', icon: '🏅', name: '市级总包', desc: `总星数达到 ${RANK_STARS['市级总包'] ?? 80}`, rarity: 'rare', progress: stars(RANK_STARS['市级总包'] ?? 80) },
  { id: 'S04', cat: 'star', icon: '🎖️', name: '省级总包', desc: `总星数达到 ${RANK_STARS['省级总包'] ?? 130}`, rarity: 'epic', progress: stars(RANK_STARS['省级总包'] ?? 130) },
  { id: 'S05', cat: 'star', icon: '🏵️', name: '国级总包', desc: `总星数达到 ${RANK_STARS['国级总包'] ?? 190}`, rarity: 'legend', progress: stars(RANK_STARS['国级总包'] ?? 190) },
  { id: 'S06', cat: 'star', icon: '🥇', name: '金牌包工头', desc: '任意一单拿到三星', rarity: 'common', progress: c => [Math.min(1, countStars(c.contracts, 3)), 1], unit: 'none' },
  { id: 'S07', cat: 'star', icon: '🔟', name: '十全十美', desc: '10 单拿到三星', rarity: 'rare', progress: c => [countStars(c.contracts, 3), 10] },
  { id: 'S08', cat: 'star', icon: '🌌', name: '满天星', desc: '80 单全部三星', rarity: 'legend', progress: c => [countStars(c.contracts, 3), CONTRACT_ORDER.length] },
  // 速度
  { id: 'V01', cat: 'speed', icon: '⏩', name: '速战速决', desc: '任意一单剩一半以上工期就达标收工', rarity: 'rare', progress: flag('fast50'), unit: 'none' },
  { id: 'V02', cat: 'speed', icon: '⚡', name: '闪电拆迁', desc: '任意一单剩七成以上工期就达标收工', rarity: 'epic', progress: flag('fast70'), unit: 'none' },
  {
    id: 'V03', cat: 'speed', icon: '😅', name: '踩点收工', desc: '工期只剩 10 秒以内收工，而且达标', rarity: 'rare',
    hidden: true, hint: '和工期赛跑，差一点就违约了', progress: flag('clutch'), unit: 'none',
  },
  // 赚钱（净赚 = 碎渣 + 开箱现金 + 价款 + 奖金 − 耗材，和验收单一样）
  { id: 'M01', cat: 'money', icon: '💵', name: '第一桶金', desc: '一单净赚 1,000', rarity: 'common', progress: c => [Math.min(1000, c.rec.counters.netMax), 1000] },
  { id: 'M02', cat: 'money', icon: '💰', name: '万元户', desc: '一单净赚 10 万', rarity: 'rare', progress: c => [Math.min(1e5, c.rec.counters.netMax), 1e5] },
  { id: 'M03', cat: 'money', icon: '💎', name: '百万工程', desc: '一单净赚 100 万', rarity: 'epic', progress: c => [Math.min(1e6, c.rec.counters.netMax), 1e6] },
  { id: 'M04', cat: 'money', icon: '🏦', name: '小有家底', desc: '各单净赚累计 100 万', rarity: 'rare', progress: c => [Math.max(0, Math.floor(c.stats.netSum || 0)), 1e6] },
  { id: 'M05', cat: 'money', icon: '🤑', name: '拆迁大亨', desc: '各单净赚累计 5000 万', rarity: 'legend', progress: c => [Math.max(0, Math.floor(c.stats.netSum || 0)), 5e7] },
  { id: 'M06', cat: 'money', icon: '🧮', name: '精打细算', desc: '第 4 单起，一单里一件工具、一级升级都不买就达标', rarity: 'rare', progress: flag('frugal'), unit: 'none' },
  // 拆除（格 = 0.25 米小格，大格按体积折算）
  { id: 'D01', cat: 'demolish', icon: '🧱', name: '拆迁学徒', desc: '累计拆掉 1 万格', rarity: 'common', progress: stat('cells', 1e4) },
  { id: 'D02', cat: 'demolish', icon: '🚜', name: '推土先锋', desc: '累计拆掉 10 万格', rarity: 'common', progress: stat('cells', 1e5) },
  { id: 'D03', cat: 'demolish', icon: '🏗️', name: '城市推土机', desc: '累计拆掉 100 万格', rarity: 'rare', progress: stat('cells', 1e6) },
  { id: 'D04', cat: 'demolish', icon: '🌋', name: '万楼终结者', desc: '累计拆掉 1000 万格', rarity: 'epic', progress: stat('cells', 1e7) },
  { id: 'D05', cat: 'demolish', icon: '💥', name: '一锤开山', desc: '一下打碎 100 格', rarity: 'rare', progress: stat('bestHit', 100) },
  { id: 'D06', cat: 'demolish', icon: '🔥', name: '停不下手', desc: '连击达到 100', rarity: 'rare', progress: stat('bestCombo', 100) },
  { id: 'D07', cat: 'demolish', icon: '🌪️', name: '天崩地裂', desc: '一次塌下 2000 格', rarity: 'epic', progress: stat('bigCollapse', 2000) },
  { id: 'D08', cat: 'demolish', icon: '🧹', name: '工完场清', desc: '一单清运率 100%', rarity: 'common', progress: stat('perfectClear', 1), unit: 'none' },
  // 爆破与特殊验收
  { id: 'P01', cat: 'special', icon: '🧨', name: '爆破新手', desc: '第一次引爆炸药', rarity: 'common', progress: stat('blasts', 1), unit: 'none' },
  { id: 'P02', cat: 'special', icon: '💣', name: '八包齐爆', desc: '一次引爆 8 包炸药', rarity: 'rare', progress: stat('blasts', 8) },
  { id: 'P03', cat: 'special', icon: '🎆', name: '二十四响', desc: '一次引爆 24 包炸药', rarity: 'epic', progress: stat('blasts', 24) },
  { id: 'P04', cat: 'special', icon: '🪡', name: '零损伤', desc: '精准拆除单：保留建筑零损伤达标', rarity: 'rare', progress: stat('cleanPrecision', 1), unit: 'none' },
  { id: 'P05', cat: 'special', icon: '🎯', name: '绣花大师', desc: '精准拆除单零损伤达标 5 次', rarity: 'epic', progress: stat('cleanPrecision', 5) },
  { id: 'P06', cat: 'special', icon: '📐', name: '指哪倒哪', desc: '定向倒塌单：倒进黄色区域、保留建筑零损伤，而且达标', rarity: 'rare', progress: counter('toppleOk', 1), unit: 'none' },
  { id: 'P07', cat: 'special', icon: '🎇', name: '分段起爆专家', desc: '分段起爆单：起爆顺序全对，而且达标', rarity: 'epic', progress: counter('seqOk', 1), unit: 'none' },
  { id: 'P08', cat: 'special', icon: '🌉', name: '过河拆桥', desc: '完成一单连廊单（先剪连廊、再拆两边楼）', rarity: 'rare', progress: counter('bridgeOk', 1), unit: 'none' },
  { id: 'P09', cat: 'special', icon: '🔦', name: '夜班战神', desc: '完成夜班拆除单', rarity: 'rare', progress: counter('nightOk', 1), unit: 'none' },
  // 开箱
  { id: 'K01', cat: 'crate', icon: '📦', name: '开箱有喜', desc: '累计砸开 10 个箱子', rarity: 'common', progress: stat('crates', 10) },
  { id: 'K02', cat: 'crate', icon: '🗃️', name: '拆箱狂魔', desc: '累计砸开 300 个箱子', rarity: 'epic', progress: stat('crates', 300) },
  { id: 'K03', cat: 'crate', icon: '🔐', name: '保险柜大盗', desc: '累计撬开 20 个保险柜', rarity: 'rare', progress: crates('safe', 20) },
  { id: 'K04', cat: 'crate', icon: '🪙', name: '金光闪闪', desc: '砸开第一个金色军火箱', rarity: 'common', progress: crates('gold', 1), unit: 'none' },
  { id: 'K05', cat: 'crate', icon: '🧰', name: '军火大亨', desc: '累计砸开 20 个金色军火箱', rarity: 'epic', progress: crates('gold', 20) },
  {
    id: 'K06', cat: 'crate', icon: '🌈', name: '七彩收藏家', desc: '8 种限时道具都捡到过', rarity: 'rare',
    progress: c => [ALL_BUFFS.filter(b => (c.rec.counters.buffs[b] || 0) > 0).length, ALL_BUFFS.length],
  },
  // 装备
  { id: 'G01', cat: 'gear', icon: '🔫', name: '神装初体验', desc: '用上一件神装（金色箱试用或买下都算）', rarity: 'common', progress: c => [Math.min(1, toolsUsed(GOD_TOOLS)(c)[0]), 1], unit: 'none' },
  { id: 'G02', cat: 'gear', icon: '🚀', name: '神装收藏家', desc: '超频脉冲破壁钻、重型爆破火箭筒、超载蓝焰拆楼炮都用过（买下或金色箱试用）', rarity: 'epic', progress: toolsUsed(GOD_TOOLS) },
  { id: 'G03', cat: 'gear', icon: '🦾', name: '重型机械师', desc: '挖掘机、长臂拆楼机、铁球吊车都买下（或试用）过', rarity: 'rare', progress: toolsUsed(HEAVY_TOOLS) },
  { id: 'G04', cat: 'gear', icon: '⬆️', name: '满级大师', desc: '一件工具升到满级', rarity: 'rare', progress: flag('maxLevel'), unit: 'none' },
  { id: 'G05', cat: 'gear', icon: '🛡️', name: '全副武装', desc: '一单里把本段的工具全部买下', rarity: 'epic', progress: flag('fullKit'), unit: 'none' },
  // 趣味
  { id: 'F01', cat: 'fun', icon: '🎓', name: '新兵结业', desc: '完成新手训练场', rarity: 'common', progress: c => [c.tutorialDone ? 1 : 0, 1], unit: 'none' },
  { id: 'F02', cat: 'fun', icon: '🌙', name: '夜猫子', desc: '凌晨 0–5 点达标收工', rarity: 'rare', hidden: true, hint: '月亮还没下班，工地还亮着灯', progress: flag('night'), unit: 'none' },
  { id: 'F03', cat: 'fun', icon: '😵', name: '眼冒金星', desc: '累计被砸晕 30 次', rarity: 'rare', hidden: true, hint: '安全帽戴好了吗', progress: stat('stuns', 30) },
  { id: 'F04', cat: 'fun', icon: '📅', name: '工地常客', desc: '累计 7 天来干活', rarity: 'common', progress: c => [c.rec.days.length, 7] },
  { id: 'F05', cat: 'fun', icon: '📛', name: '称号收藏家', desc: '解锁 30 个称号', rarity: 'epic', progress: c => [unlockedExcept(c, ['F05', 'F06']), 30] },
  { id: 'F06', cat: 'fun', icon: '👷', name: '拆楼模拟器本楼', desc: '解锁其余全部称号', rarity: 'legend', progress: c => [unlockedExcept(c, ['F06']), TITLE_COUNT_OTHERS] },
]

const TITLE_IDS = new Set(TITLE_DEFS.map(d => d.id))
const TITLE_COUNT_OTHERS = TITLE_DEFS.length - 1
export const TITLE_BY_ID: Record<string, TitleDef> = Object.fromEntries(TITLE_DEFS.map(d => [d.id, d]))

// ============================================================================ 存档
export function emptyCounters(): RecordsCounters {
  return {
    settles: 0, clears: 0, crates: {}, buffs: {}, toppleOk: 0, seqOk: 0, bridgeOk: 0, nightOk: 0, blastStar3: 0, netMax: 0, spentMax: 0,
  }
}

export function emptyRecords(): RecordsData {
  return { v: 1, best: {}, recent: [], counters: emptyCounters(), flags: {}, tools: {}, titles: {}, equipped: null, days: [] }
}

const num = (v: unknown, d = 0) => (typeof v === 'number' && isFinite(v) ? v : d)
const numMap = (v: any): Record<string, number> => {
  const out: Record<string, number> = {}
  if (v && typeof v === 'object') for (const k of Object.keys(v)) out[k] = Math.max(0, num(v[k]))
  return out
}

/** 读回来的东西不可信：逐项校验，坏的丢掉 */
export function normalizeRecords(raw: any): RecordsData {
  const p = emptyRecords()
  if (!raw || typeof raw !== 'object') return p
  const c = raw.counters || {}
  for (const k of Object.keys(p.counters) as (keyof RecordsCounters)[]) {
    if (k === 'crates' || k === 'buffs') continue
    ;(p.counters as any)[k] = num(c[k])
  }
  p.counters.crates = numMap(c.crates)
  p.counters.buffs = numMap(c.buffs)
  if (raw.best && typeof raw.best === 'object') {
    for (const id of Object.keys(raw.best)) {
      const b = raw.best[id]
      if (!CONTRACTS[id] || !b || typeof b !== 'object') continue
      p.best[id] = {
        runs: Math.max(0, num(b.runs)), clears: Math.max(0, num(b.clears)),
        bestTime: typeof b.bestTime === 'number' && b.bestTime > 0 ? b.bestTime : null,
        bestNet: typeof b.bestNet === 'number' ? b.bestNet : null,
        bestStars: Math.max(0, Math.min(3, num(b.bestStars))),
        lastAt: typeof b.lastAt === 'number' ? b.lastAt : null,
      }
    }
  }
  if (Array.isArray(raw.recent)) {
    p.recent = raw.recent
      .filter((r: any) => r && typeof r === 'object' && CONTRACTS[r.id])
      .slice(0, MAX_RECENT)
      .map((r: any) => ({
        id: r.id, no: num(r.no), name: String(r.name || CONTRACTS[r.id].name), stars: num(r.stars), met: r.met === true,
        timeUsed: num(r.timeUsed), net: num(r.net), at: num(r.at), pbTime: r.pbTime === true, pbNet: r.pbNet === true,
        replay: r.replay === true, reason: String(r.reason || 'settle'),
      }))
  }
  if (raw.flags && typeof raw.flags === 'object') for (const k of Object.keys(raw.flags)) if (raw.flags[k]) p.flags[k] = true
  if (raw.tools && typeof raw.tools === 'object') for (const k of Object.keys(raw.tools)) if (raw.tools[k]) p.tools[k] = true
  if (raw.titles && typeof raw.titles === 'object') {
    for (const id of Object.keys(raw.titles)) {
      const t = raw.titles[id]
      if (TITLE_IDS.has(id) && t) p.titles[id] = { at: num(t.at), seen: Boolean(t.seen) }
    }
  }
  p.equipped = typeof raw.equipped === 'string' && p.titles[raw.equipped] ? raw.equipped : null
  if (Array.isArray(raw.days)) p.days = raw.days.filter((d: any) => typeof d === 'string').slice(-MAX_DAYS)
  if (raw.tower && typeof raw.tower === 'object' && num(raw.tower.best) >= 1) {
    p.tower = { best: Math.floor(num(raw.tower.best)), at: num(raw.tower.at) }
  }
  return p
}

/** 本地日期键 YYYY-MM-DD */
export function dayKey(d: Date): string {
  const pad = (v: number) => (v < 10 ? '0' + v : String(v))
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

/** 一次结算交给成绩的东西（flow.ts 的收工流程填） */
export interface SettleInput {
  id: string
  stars: number
  met: boolean
  timeUsed: number
  timeLeft: number
  /** 合同工期（剩余工期占比用） */
  time: number
  net: number
  replay: boolean
  reason: string
  special?: string
  specialOk: boolean
  /** 本单买工具 / 升级花的钱 */
  runSpent: number
  /** 收工时本段工具（不含炸药）是不是全买下了 */
  fullKit: boolean
  /** 毫秒时间戳 */
  at: number
  /** 本地小时 0–23 */
  hour: number
}

export interface SettleOutcome {
  pbTime: boolean
  pbNet: boolean
  prevBestTime: number | null
  prevBestNet: number | null
  /** 这次新解锁的称号 id */
  titles: string[]
}

type RecordsSink = (key: string, data: RecordsData) => boolean | void
let sink_: RecordsSink | null = null

/** 平台层注入：Records.save() 时把对象交给它写本机存储 */
export function setRecordsSink(fn: RecordsSink | null) {
  sink_ = fn
}

/** 判定称号要读 State 的那几样（集成层不用管；flow.ts / 测试里从 State 取） */
export type StateView = { stats: Stats; contracts: Record<string, ContractRecord>; tutorialDone: boolean }
let stateView_: (() => StateView) | null = null

/** 告诉 Records 怎么读 State（flow.ts 启动时设；避免 records ↔ state 循环引用） */
export function setStateView(fn: () => StateView) {
  stateView_ = fn
}

export const Records = {
  data: emptyRecords(),
  dirty: false,
  /** 每改一次加一，checkTitlesIfChanged 用 */
  version: 0,
  checkedVersion: -1,
  /** 当前时间（毫秒）；测试换成假的钟 */
  now: (): number => Date.now(),

  TITLES: TITLE_DEFS,
  CATEGORIES: TITLE_CATEGORIES,

  touch() {
    Records.dirty = true
    Records.version++
  },

  /** 读档（JSON 字符串或解析好的对象）；坏档从空开始 */
  load(raw: unknown) {
    let v: any = raw
    if (typeof raw === 'string') {
      try { v = JSON.parse(raw) } catch { v = null }
    }
    Records.data = normalizeRecords(v)
    Records.dirty = false
    Records.version++
  },

  toSave(): RecordsData {
    return JSON.parse(JSON.stringify(Records.data))
  },

  save() {
    if (!sink_) return
    let ok: boolean | void = false
    try { ok = sink_(RECORDS_KEY, Records.toSave()) } catch { return }
    if (ok !== false) Records.dirty = false
  },

  /** 重置进度时一起清（设置里「重置进度」） */
  reset() {
    Records.data = emptyRecords()
    Records.touch()
    Records.save()
  },

  ctx(view?: StateView): TitleCtx {
    const v = view || (stateView_ ? stateView_() : { stats: {} as Stats, contracts: {}, tutorialDone: false })
    return { rec: Records.data, stats: v.stats, contracts: v.contracts, tutorialDone: v.tutorialDone }
  },

  // ------------------------------------------------------------------ 事件
  /** 收工结算（训练场不调）。先 State.recordContract 再调这里（星级按存档算） */
  onSettle(s: SettleInput, view?: StateView): SettleOutcome {
    const d = Records.data
    let b = d.best[s.id]
    if (!b) {
      b = { runs: 0, clears: 0, bestTime: null, bestNet: null, bestStars: 0, lastAt: null }
      d.best[s.id] = b
    }
    const prevBestTime = b.bestTime
    const prevBestNet = b.bestNet
    b.runs += 1
    b.lastAt = s.at
    b.bestStars = Math.max(b.bestStars, s.stars)
    let pbTime = false, pbNet = false
    const c = d.counters
    c.settles += 1
    c.spentMax = Math.max(c.spentMax, Math.floor(s.runSpent))
    if (s.met) {
      b.clears += 1
      c.clears += 1
      if (s.timeUsed > 0 && (b.bestTime === null || s.timeUsed < b.bestTime)) { b.bestTime = s.timeUsed; pbTime = true }
      if (b.bestNet === null || s.net > b.bestNet) { b.bestNet = Math.floor(s.net); pbNet = true }
      c.netMax = Math.max(c.netMax, Math.floor(s.net))
      const left = s.time > 0 ? s.timeLeft / s.time : 0
      if (left >= SPEED_TARGETS.fast) d.flags.fast50 = true
      if (left >= SPEED_TARGETS.lightning) d.flags.fast70 = true
      if (s.reason === 'settle' && s.timeLeft < SPEED_TARGETS.clutchSec) d.flags.clutch = true
      const no = CONTRACT_ORDER.indexOf(s.id) + 1
      if (no >= 4 && s.runSpent <= 0) d.flags.frugal = true
      if (s.fullKit) d.flags.fullKit = true
      if (s.special === 'topple' && s.specialOk) c.toppleOk += 1
      if (s.special === 'sequence' && s.specialOk) c.seqOk += 1
      if (s.special === 'bridge') c.bridgeOk += 1
      if (s.special === 'night') c.nightOk += 1
      if (s.special === 'blast' && s.stars >= 3) c.blastStar3 += 1
      if (s.hour >= 0 && s.hour < 5) d.flags.night = true
    }
    const def = CONTRACTS[s.id]
    d.recent.unshift({
      id: s.id, no: CONTRACT_ORDER.indexOf(s.id) + 1, name: def ? def.name : s.id, stars: s.stars, met: s.met,
      timeUsed: s.timeUsed, net: Math.floor(s.net), at: s.at, pbTime, pbNet, replay: s.replay, reason: s.reason,
    })
    if (d.recent.length > MAX_RECENT) d.recent.length = MAX_RECENT
    Records.markDay(new Date(s.at))
    Records.touch()
    return { pbTime, pbNet, prevBestTime, prevBestNet, titles: Records.checkTitles(s.at, view) }
  },

  /** 砸开一个箱子（crates.ts 调） */
  /**
   * 爬塔刷新最高层（≈ 原版 Ranking.OnTowerFloor：Tower.onReached 里 best 变大时调；233 记本机成绩）。
   * 只升不降；返回是不是新纪录
   */
  onTowerFloor(best: number): boolean {
    const b = Math.floor(Number(best) || 0)
    if (b < 1) return false
    const cur = Records.data.tower ? Records.data.tower.best : 0
    if (b <= cur) return false
    Records.data.tower = { best: b, at: Records.now() }
    Records.touch()
    return true
  },

  /** 爬塔最高层（没打过 0） */
  towerBest(): number {
    return Records.data.tower ? Records.data.tower.best : 0
  },

  noteCrate(type: string) {
    const m = Records.data.counters.crates
    m[type] = (m[type] || 0) + 1
    Records.touch()
  },

  /** 捡到一个限时道具（crates.ts 调） */
  noteBuff(id: string) {
    const m = Records.data.counters.buffs
    m[id] = (m[id] || 0) + 1
    Records.touch()
  },

  /** 领到一把试用武器（crates.ts 调） */
  noteTrial(tool: string) {
    Records.noteTool(tool)
  },

  /** 用上一件工具（买下 / 试用；炸药不算） */
  noteTool(id: string) {
    if (id === 'dynamite' || Records.data.tools[id]) return
    Records.data.tools[id] = true
    Records.touch()
  },

  /** 工具升到某级（买 / 免费升都算） */
  noteLevel(_id: string, lv: number, levelMax: number) {
    if (lv >= levelMax && !Records.data.flags.maxLevel) {
      Records.data.flags.maxLevel = true
      Records.touch()
    }
  },

  /** 记今天来过（进游戏、收工时调） */
  markDay(d: Date = new Date(Records.now())) {
    const k = dayKey(d)
    const days = Records.data.days
    if (days.includes(k)) return
    days.push(k)
    if (days.length > MAX_DAYS) days.splice(0, days.length - MAX_DAYS)
    Records.touch()
  },

  // ------------------------------------------------------------------ 称号
  titleProgress(def: TitleDef, view?: StateView): [number, number] {
    try {
      const [c, m] = def.progress(Records.ctx(view))
      return [Math.max(0, num(c)), Math.max(1, num(m, 1))]
    } catch {
      return [0, 1]
    }
  },

  isUnlocked(id: string): boolean {
    return Boolean(Records.data.titles[id])
  },

  /** 把满足条件的称号都解锁；返回新解锁的（「收藏家」这类看别的称号的，多走几遍） */
  checkTitles(now: number = Records.now(), view?: StateView): string[] {
    const out: string[] = []
    for (let pass = 0; pass < 3; pass++) {
      let changed = false
      for (const d of TITLE_DEFS) {
        if (Records.data.titles[d.id]) continue
        const [c, m] = Records.titleProgress(d, view)
        if (c >= m) {
          Records.data.titles[d.id] = { at: now, seen: false }
          out.push(d.id)
          changed = true
        }
      }
      if (!changed) break
    }
    if (out.length) Records.touch()
    Records.checkedVersion = Records.version
    return out
  },

  /** 每帧用的便宜版：有改动才重新判（State 的统计变了，调用方先 touch 一下） */
  checkTitlesIfChanged(now: number = Records.now()): string[] {
    if (Records.version === Records.checkedVersion) return []
    return Records.checkTitles(now)
  },

  unlockedCount(): number {
    return Object.keys(Records.data.titles).length
  },

  unseenCount(): number {
    let n = 0
    for (const id of Object.keys(Records.data.titles)) if (!Records.data.titles[id].seen) n++
    return n
  },

  markSeen(ids?: string[]) {
    let changed = false
    for (const id of Object.keys(Records.data.titles)) {
      const t = Records.data.titles[id]
      if (!t.seen && (!ids || ids.includes(id))) { t.seen = true; changed = true }
    }
    if (changed) Records.touch()
  },

  /** 佩戴称号（null = 摘下）；没解锁的戴不上 */
  equip(id: string | null): boolean {
    if (id !== null && !Records.data.titles[id]) return false
    if (Records.data.equipped === id) return true
    Records.data.equipped = id
    Records.touch()
    return true
  },

  equippedTitle(): TitleDef | null {
    return Records.data.equipped ? TITLE_BY_ID[Records.data.equipped] || null : null
  },

  // ------------------------------------------------------------------ 成绩页
  /** 最高合同：{ no 第几单（0 = 没有）, id, name, stars 总星 } —— 和原版最高合同榜同一个口径 */
  topContract(view?: StateView): { no: number; id?: string; name?: string; stars: number } {
    const v = view || (stateView_ ? stateView_() : null)
    const contracts = v ? v.contracts : {}
    const [no, id] = topContractOf(contracts)
    return { no, id, name: id ? CONTRACTS[id].name : undefined, stars: totalStarsOf(contracts) }
  },

  /** 一单的成绩（没有记录返回 null） */
  contractBest(id: string): ContractBest | null {
    return Records.data.best[id] || null
  },

  /** 一共通关（达标）几次 */
  totalClears(): number {
    return Records.data.counters.clears
  },
}
