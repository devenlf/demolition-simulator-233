// 界面预览：用假数据把每一屏渲染出来（浏览器里打开 index.html?s=<场景名>；不带参数列出全部场景）。
// 假数据尽量照原版截图（资料/界面v3截图、界面v4截图-训练场、截图/手机操作面板）里的那一屏，方便逐屏对比。
// 合同、工具、物价窗口从 game/data（原版导出）取，只在预览工具里用；界面模块本身不碰游戏数据。
import { DomUi } from '../../assets/scripts/ui/DomUi'
import type {
  BoardContractView, BriefView, HudView, RecordsView, ShopToolView, ShopView, TitleView, ToolSlotView, UiCallbacks, UiView,
} from '../../assets/scripts/ui/view'
import { CONFIG } from '../../assets/scripts/game/data/config'
import { RUN_TUNE } from '../../assets/scripts/game/data/runtune'
// 称号表（编号、名字、图标、分类、稀有度）直接用 records.ts 的，和真数据一致
import { RARITY_NAMES, TITLE_CATEGORIES, TITLE_DEFS } from '../../assets/scripts/game/records'
// 免广告卡商品（名字、价格、说明）用 Iap.ts 的，和真数据一致（Iap.ts 不 import 'cc'）
import { AD_FREE_PRODUCT } from '../../assets/scripts/Iap'
// 爬塔超武面板：武器名 / 解锁层 / 描述 / Lv10·20·30 强化从原版导出数据取（数值照原版截图 super_list / super_hammer）
import type { TowerPrepView, TowerSuperView, TowerWeaponRowView } from '../../assets/scripts/ui/view'
import { TOWER_TUNE } from '../../assets/scripts/game/data/tower-tune'
import { TOWER_WEAPONS } from '../../assets/scripts/game/data/tower-weapons'
import { TOWER_ARSENAL } from '../../assets/scripts/game/data/tower-arsenal'

const W = window as any

// ============================================================================ 数据
const ORDER: string[] = CONFIG.ContractOrder
const DEFS: Record<string, any> = CONFIG.Contracts
const TOOLS: any[] = CONFIG.Tools
const TOOL: Record<string, any> = {}
for (const t of TOOLS) TOOL[t.id] = t
const idx = (id: string) => ORDER.indexOf(id) + 1
const SHORT_CH = ['一 · 单栋', '二 · 片区', '三 · 大楼', '四 · 厂区', '五 · 小镇']

function rankOf(stars: number): string {
  let r = CONFIG.Ranks[0].name
  for (const k of CONFIG.Ranks) if (stars >= k.stars) r = k.name
  return r
}
function nextRankAt(stars: number): number | null {
  for (const k of CONFIG.Ranks) if (k.stars > stars) return k.stars
  return null
}

function tierOf(id: string): number {
  if (/^ad_/.test(id)) return 4
  if (['excavator', 'longarm', 'ball'].includes(id)) return 3
  if (['fist', 'hammer', 'crowbar', 'sledge'].includes(id)) return 1
  return 2
}

function rawStats(d: any): [number, number, number, number, number] {
  const cd = Math.max(0.05, d.cooldown || 1)
  let dps = (d.damage || 0) / cd
  if (d.charge) dps = (d.damage || 0) * (d.chargeDamageMul || 1) / (cd + d.charge)
  let up = 0
  if (d.upkeep) up = d.upkeep.kind === 'explosive' ? d.upkeep.per : d.upkeep.per / cd
  const pull = d.mode === 'suck' ? (d.maxPull || 0) / cd : 0
  return [dps, d.radius || d.coneRadius || 0, d.range || 0, up, pull]
}
const MAX = { dps: 1, r: 1, rg: 1, up: 1, pull: 1 }
for (const d of TOOLS) {
  if (tierOf(d.id) < 4 && !d.blastOnly) {
    const [dps, r, rg, up, pull] = rawStats(d)
    MAX.dps = Math.max(MAX.dps, dps); MAX.r = Math.max(MAX.r, r); MAX.rg = Math.max(MAX.rg, rg)
    MAX.up = Math.max(MAX.up, up); MAX.pull = Math.max(MAX.pull, pull)
  }
}
const norm = (v: number, m: number) => (m <= 0 ? 0 : Math.min(1, Math.sqrt(Math.max(0, v) / m)))

function shopTool(id: string, extra: Partial<ShopToolView> = {}): ShopToolView {
  const d = TOOL[id]
  const [dps, r, rg, up, pull] = rawStats(d)
  const suck = d.mode === 'suck'
  const t4 = tierOf(id) >= 4
  return {
    id, name: d.name, tier: tierOf(id), desc: d.desc,
    stats: {
      dps: suck ? pull : dps, suck, radius: r, range: rg, upkeep: Math.round(up), upkeepKind: d.upkeep ? d.upkeep.kind : null,
      norm: t4 ? [1, 1, 1, norm(up, MAX.up)] : [norm(suck ? pull : dps, suck ? MAX.pull : MAX.dps), norm(r, MAX.r), norm(rg, MAX.rg), norm(up, MAX.up)],
    },
    ...extra,
  }
}

// 合同星数：第一章 27/30，第二章 8/30（照合同板截图）
const STARS: Record<string, number> = {}
;[3, 3, 3, 2, 3, 3, 2, 3, 3, 2].forEach((s, i) => (STARS[ORDER[i]] = s))
;[3, 3, 2, 0, 0, 0, 0, 0, 0, 0].forEach((s, i) => (STARS[ORDER[10 + i]] = s))
const TOTAL = Object.values(STARS).reduce((a, b) => a + b, 0)

function boardContracts(total: number): BoardContractView[] {
  const short: Record<string, string> = { excavator: '挖掘机', longarm: '长臂机', ball: '铁球车' }
  return ORDER.map((id, i) => {
    const d = DEFS[id]
    return {
      id, index: i + 1, chapter: d.chapter || 1, name: d.name, stars: STARS[id] || 0, pay: d.pay, time: d.time,
      unlocked: total >= (d.unlock || 0), unlockAt: d.unlock || 0, area: d.area, special: d.special || null,
      mainTarget: d.mainTarget || null, reqTool: d.reqTool ? short[d.reqTool] || TOOL[d.reqTool]?.name : null,
    }
  })
}

function boardView(chapter: number): UiView['board'] {
  const cs = boardContracts(TOTAL)
  const chapters = (CONFIG.Chapters as any[]).map((c, i) => {
    const mine = cs.filter(x => x.chapter === c.id)
    return { id: c.id, short: SHORT_CH[i], name: c.name, stars: mine.reduce((a, b) => a + b.stars, 0), maxStars: mine.length * 3 }
  })
  const rec = cs.find(c => c.unlocked && c.stars === 0)
  return {
    openSeq: 1, rank: rankOf(TOTAL), totalStars: TOTAL, nextAt: nextRankAt(TOTAL), chapter, chapters, contracts: cs,
    recommended: rec ? rec.id : null, dev: true,
  }
}

// ---------------------------------------------------------------------------- 工具栏
function slot(id: string, state: ToolSlotView['state'], price?: number, coins = 0, trial = false): ToolSlotView {
  return { id, state, price: price ?? null, canBuy: state === 'locked' && price !== undefined && coins >= price, trial }
}

function baseHud(): HudView {
  return {
    coins: 0, bag: 0, bagCap: 50, aim: 'none', charging: false, charge: 0, combo: 0, tools: [], upgradeDot: false,
    unstuckFlash: false, buffs: [], contractMini: false, floats: [], labels: [],
  }
}

function base(): UiView {
  return {
    page: 'play', popups: [], mobile: false,
    hud: baseHud(),
    home: { mainMode: 'start', mainSub: '第 1 单 · 路边小平房', rank: 'D 级', totalStars: 0, completed: 0, trainingFresh: true },
    pad: { active: false, tool: 'hammer', charge: 0, charging: false, blast: 0, floating: true },
  }
}

function hudSeg1(v: UiView) {
  const h = v.hud
  h.coins = 106
  h.tools = [slot('hammer', 'active'), slot('crowbar', 'locked', 22, 106), slot('sledge', 'locked', 101, 106), slot('drill', 'locked', 168, 106), slot('vac_basic', 'locked', 34, 106)]
  h.upgradeDot = true
  h.buffs = [{ id: 'speed', name: '加速卡', icon: 'ui_upgrade', remain: 21, total: 30 }]
  h.contract = { title: '老平房', timeLeft: 207, demolish: 0, target: 0.85, clear: 0, reached: false }
  v.toast = { seq: 1, text: '楼里藏着箱子，砸开有金币和限时道具', color: 'gold', dur: 99 }
}

function hudSeg5(v: UiView) {
  const h = v.hud
  h.coins = 5182
  h.tools = [slot('sledge', 'usable'), slot('jackhammer', 'usable'), slot('shears', 'active'), slot('excavator', 'locked', 8637, 5182),
    slot('longarm', 'locked', 13000, 5182), slot('ball', 'locked', 27000, 5182), slot('vac_pro', 'locked', 5370, 5182)]
  h.contract = { title: '医院大院', timeLeft: 1497, demolish: 0, target: 0.85, main: 0, mainTarget: 0.9, clear: 0, reached: false,
    special: '保留建筑：完好（零损伤才拿满星）', specialOk: true }
  h.offer = { id: 'ad_pulse', name: '脉冲钻', remain: 262 }
  h.aim = 'ok'
}

// ---------------------------------------------------------------------------- 合同书 / 验收单
function briefView(): BriefView {
  const d = DEFS.oldhouse
  return {
    seq: 1, index: idx('oldhouse'), chapterName: CONFIG.Chapters[0].name, name: d.name, client: d.client, address: d.address,
    area: d.area, time: d.time, pay: d.pay, target: d.target, clearTarget: d.clearTarget, timeStar: d.timeStar, bonus2: d.bonus2,
    bonus3: d.bonus3, desc: d.desc, entryName: '大锤', mainName: '电锤', mainIsReq: false,
    otherNames: ['撬棍', '风镐', '切割机', '便携吸渣机'],
    tools: [{ id: 'sledge', entry: true }, { id: 'crowbar', price: 64 }, { id: 'drill', price: 175 }, { id: 'jackhammer', price: 480 },
      { id: 'cutter', price: 600 }, { id: 'vac_basic', price: 96 }],
    startBudget: 64, special: d.special || null, rank: 'S 级', totalStars: 35,
    supply: { text: '开工补给 +240', remain: 1, total: 1 }, daily: 240,
  }
}

function resultView(): UiView['result'] {
  const d = DEFS[ORDER[10]]
  return {
    seq: 1, index: 11, name: d.name, client: d.client, met: true, stars: 3, demolish: 1, target: 0.85, clear: 0.95, clearTarget: 0.8,
    star2: true, star3: true, timeLeft: 400, timeStar: 0.25, pay: 2700, deduct: 0, bonus: 3300, debris: 1800, earned: 1800,
    improved: true, replay: { payFull: 9000, ratio: 0.3 }, net: 7800, runLeft: 2232,
  }
}

// ---------------------------------------------------------------------------- 工具棚 / 图鉴
function shopView(sel: string, tab: 'tools' | 'up' = 'tools'): ShopView {
  const coins = 5182
  const lvl = (id: string, extra: Partial<ShopToolView>) => shopTool(id, { owned: true, level: 1, maxLevel: 10, levelCost: 520, price: null, ...extra })
  return {
    mode: 'shop', openSeq: 1, coins, tab, select: sel,
    tools: [
      lvl('sledge', {}), lvl('jackhammer', {}), lvl('shears', { using: true, freeLevel: { remain: 1, total: 1 } }),
      shopTool('excavator', { price: 8637 }), shopTool('longarm', { price: 13425 }), shopTool('ball', { price: 27000 }),
      shopTool('vac_pro', { price: 5370 }),
    ],
    upgrades: (CONFIG.Upgrades as any[]).map((u, i) => ({ id: u.id, name: u.name, desc: u.desc, level: 0, max: u.max,
      cost: [1790, 895, 895, 3580, 1343, 1343][i], free: true })),
    freeUpgrade: { remain: 1, total: 1 }, dots: { tools: true, up: true },
  }
}

function catalogView(seg: number): ShopView {
  const segNames = ['新手', '电动入门', '钢混', '挖掘机', '长臂', '铁球', '神装']
  const segs = (RUN_TUNE.windows as any[]).map((w, i) => {
    const tools: ShopToolView[] = w.tools.map((t: any) => shopTool(t[0], { entry: t[0] === w.entry, ratio: t[1] }))
    if (w.vac) tools.push(shopTool(w.vac[0], { ratio: w.vac[1] }))
    return { name: segNames[i] || `第 ${i + 1} 段`, range: `#${w.from}–${w.to}`, entryName: TOOL[w.entry]?.name || '—', tools }
  })
  return { mode: 'catalog', openSeq: 1, coins: 0, tools: [], upgrades: [], segs, seg }
}

// ---------------------------------------------------------------------------- 成绩 + 称号墙
function recordsView(tab: 'records' | 'titles', select: string | null = null): RecordsView {
  const now = Date.UTC(2026, 11, 11, 9, 30)
  const chapters = (CONFIG.Chapters as any[]).slice(0, 3).map(c => ({
    name: c.name,
    contracts: ORDER.filter(id => DEFS[id].chapter === c.id).map(id => {
      const s = STARS[id] || 0
      const i = idx(id)
      return {
        id, index: i, name: DEFS[id].name, unlocked: TOTAL >= (DEFS[id].unlock || 0), stars: s, clears: s ? 1 + (i % 3) : 0,
        bestTime: s ? 60 + i * 37.3 : null, bestNet: s ? Math.round(DEFS[id].pay * 1.4 + 300) : null, lastAt: s ? now - i * 3600e3 : null,
      }
    }),
  }))
  const recent = ORDER.slice(0, 14).reverse().map((id, k) => {
    const i = idx(id)
    return { at: now - k * 5400e3, id, index: i, name: DEFS[id].name, stars: STARS[id] || 1, met: k !== 3, time: 70 + i * 31.7,
      net: k === 3 ? -120 : Math.round(DEFS[id].pay * 1.3), pbTime: k === 0 || k === 5, pbNet: k === 0 || k === 7, replay: k === 2 || k === 7,
      reason: k === 3 ? 'timeout' : 'settle' }
  })
  // 称号：records.ts 的真表；假的解锁情况 / 进度（拆到第 14 单、总星 35、净赚 48,210）
  const got = new Set(['C01', 'C02', 'C03', 'S01', 'S06', 'S07', 'V01', 'M01', 'D01', 'D08', 'P01', 'P04', 'K01', 'K04', 'G04', 'F01', 'F04', 'V03'])
  const fake: Record<string, [number, number]> = {
    C04: [14, 20], C05: [14, 40], C06: [14, 60], C07: [14, 80], C08: [14, 80], S02: [35, 45], S03: [35, 80], S04: [35, 130],
    S05: [35, 190], S08: [12, 80], M02: [9800, 1e5], M04: [48210, 1e6], D02: [18642, 1e5], D06: [62, 100], K02: [57, 300],
    K03: [6, 20], K05: [3, 20], K06: [5, 8], G02: [1, 3], G03: [2, 3], F05: [18, 30], F06: [18, 58],
  }
  const titles: TitleView[] = TITLE_DEFS.map((d, i) => ({
    id: d.id, name: d.name, icon: d.icon, cat: d.cat, desc: d.desc, rarity: d.rarity, rarityName: RARITY_NAMES[d.rarity],
    unlocked: got.has(d.id), at: got.has(d.id) ? now - (i + 1) * 86400e3 / 3 : null, hidden: !!d.hidden, hint: d.hint,
    progress: got.has(d.id) ? null : fake[d.id] || [0, 1], fresh: d.id === 'S06' || d.id === 'P04',
  }))
  return {
    openSeq: 1, tab, select, top: { index: 14, id: ORDER[13], name: DEFS[ORDER[13]].name }, rank: rankOf(TOTAL), totalStars: TOTAL,
    totals: { clears: 23, net: 48210, cells: 186420, days: 6 }, chapters, recent, titles,
    titleCats: TITLE_CATEGORIES.map(c => ({ id: c.id, name: c.name })),
    equipped: 'S06',
  }
}

// ---------------------------------------------------------------------------- 爬塔：局内 HUD（右上超武）/ 整备底栏超武 / 超武面板
// 假数据照 资料/超武与首页入口-截图（第 13 层、最高 12、8,800 金币、巨锤 2 段 Lv12、脉冲钻 Lv1）
function towerHud(v: UiView) {
  const h = v.hud
  h.coins = 8800
  h.hideUpgrade = true
  h.freeHome = true
  h.tools = [{ ...slot('sledge', 'active'), name: '大锤' }, { ...slot('tower_hammer', 'usable'), name: '破城巨锤' },
    { ...slot('drill', 'usable'), name: '电锤' }, { ...slot('ad_pulse', 'usable'), name: '脉冲钻' }]
  h.buffs = [{ id: 'speed', name: '加速卡', icon: 'ui_upgrade', remain: 17, total: 30 }]
  h.tower = { bar: { line: '第13层 · 02:51 · 0%/80%', value: 0, ok: false, marker: 0.8, urgent: false, pulse: 0, special: '开局加速', specialOk: true }, superTile: true }
}

/** 呼吸光停在某一刻（截图稳定）：sec = 1.8 秒周期里的第几秒（0 最暗、0.9 最亮） */
function breathAt(sec: number) {
  const st = document.createElement('style')
  st.textContent = `.super-btn::before,.super-btn::after{animation-delay:-${sec}s !important;animation-play-state:paused !important;}`
  document.head.appendChild(st)
}

const TW_META: Record<string, any> = {}
for (const m of TOWER_TUNE.SUPER_WEAPONS as any[]) TW_META[m.id] = m
for (const m of TOWER_TUNE.COIN_TOOLS as any[]) TW_META[m.id] = m
const twDesc = (id: string): string => TOOL[id]?.desc ?? (TOWER_WEAPONS.LIST as any[]).find(w => w.id === id)?.desc
  ?? (TOWER_ARSENAL.weapons as any[]).find(w => w.id === id)?.tool?.desc ?? ''
const twEvo = (id: string, i: number): string => (TOWER_WEAPONS.EVO_DESCS[id] || [])[i] || twDesc(id)
const hidden = { text: '', visible: false }

function twRow(id: string, o: Partial<TowerWeaponRowView>): TowerWeaponRowView {
  return {
    id, name: TW_META[id]?.name ?? TOOL[id]?.name ?? id, lv: '', lvColor: 'yellow', desc: twDesc(id), stat: '',
    pin: hidden, free: hidden, up: hidden, act: { text: '装备', kind: 'primary' }, watch: hidden, equipped: false, ...o,
  }
}
/** 没拥有的超级武器（第 N 层首领解锁 / 已击破可看视频）；noAds 时同 tower-views.ts towerWeaponRow 的规则 */
function twLocked(id: string, best: number, noAds: boolean): TowerWeaponRowView {
  const req = TW_META[id].unlockFloor
  if (best >= req) {
    return twRow(id, { lv: `第${req}层首领已击破`, lvColor: 'yellow', stat: noAds ? '' : '可看视频免费永久解锁', act: hidden,
      watch: { text: '视频解锁', visible: !noAds } })
  }
  return twRow(id, { lv: `第${req}层首领解锁`, lvColor: 'orange', stat: noAds ? '通关对应首领层' : '通关对应首领层即可看视频拥有',
    act: { text: '未解锁', disabled: true, kind: 'secondary' } })
}

function towerSuper(tab: 'supers' | 'hammer', noAds = false): TowerSuperView {
  const best = 12
  const supers = (TOWER_TUNE.SUPER_WEAPONS as any[]).filter(m => m.id !== 'tower_hammer' && m.id !== 'ad_pulse')
  const rows: TowerWeaponRowView[] = [
    twRow('tower_hammer', { lv: '2段 · Lv.12/30 · 1.66×', lvColor: 'good', desc: twEvo('tower_hammer', 1), stat: '下级 1.86× · 范围0.87×',
      pin: { text: '✓携带', kind: 'accent' }, up: { text: '升 20,084', disabled: true, kind: 'secondary' }, act: { text: '装备', kind: 'primary' } }),
    twRow('ad_pulse', { lv: 'Lv.1/30 · 伤害0.54×', lvColor: 'good', desc: twEvo('ad_pulse', 0), stat: '下级 0.60× · 范围0.76×',
      pin: { text: '✓携带', kind: 'accent' }, up: { text: '升 11,236', disabled: true, kind: 'secondary' }, act: { text: '装备', kind: 'primary' } }),
    ...supers.map(m => twLocked(m.id, best, noAds)),
  ]
  const st = 2
  return {
    openSeq: 1, rev: 1, tab, coins: 8800, noAds,
    intro: noAds ? null : '打通首领层看视频解锁，或在第 1 层保留破城巨锤',
    note: noAds ? '' : '超级武器看视频永久拥有，金币升级',
    rows,
    hammer: {
      title: `破城巨锤（${st}/3）`, desc: noAds ? `已永久拥有（${st}/3）` : `已永久拥有（${st}/3）· 看视频强化到第 ${st + 1} 段`, progress: st / 3,
      watch: { text: `看视频强化(${st + 1}/3)`, visible: !noAds }, maxTag: false,
      stageTitle: noAds ? '阶段进阶' : '阶段进阶（看视频依次激活）',
      stages: ['1 段：近战 2 米大坑，每 3 锤一圈 4 米冲击波', '2 段：破壁威力跃升，直接敲穿坚固承重结构', '3 段：蓄满一锤震塌半面墙，毁天灭地']
        .map((text, i) => ({ text, on: st >= i + 1 })),
      evoTitle: noAds ? '武器升级强化' : '武器升级强化（保留后在超级武器页升级）',
      evos: (TOWER_WEAPONS.EVO_DESCS.tower_hammer as string[]).map((text, i) => ({ text, on: 12 >= (i + 1) * 10 })),
    },
  }
}

function towerPrep(): TowerPrepView {
  return {
    openSeq: 1, rev: 1, tab: 'weapons', coins: 8800,
    summary: '第13层 · 最高12 · 免费升×0（今日剩6/6）',
    buffLine: '本层词缀：开局加速(开局送加速卡 30 秒) | 本段增益：暂无（精英/Boss 后三选一）',
    pinSummary: '携带 4/9 把 · 城中村', startText: '开始第 13 层', overdrive: null, superBtn: true,
    weapons: [
      twRow('sledge', { lv: 'Lv.1/30 · 伤害1.50×', lvColor: 'good', stat: '下级 1.68× · 范围1.18×', equipped: true,
        pin: { text: '✓携带', kind: 'accent' }, up: { text: '升 803', kind: 'primary' }, act: { text: '使用中', disabled: true, kind: 'secondary' } }),
      twRow('drill', { lv: 'Lv.1/30 · 伤害16.10×', lvColor: 'good', stat: '下级 18.03× · 范围1.18×',
        pin: { text: '✓携带', kind: 'accent' }, up: { text: '升 1,755', kind: 'primary' }, act: { text: '装备', kind: 'primary' } }),
      twRow('jackhammer', { lv: '第8层已解锁', stat: '售价 6,570 金币', act: { text: '买 6,570', kind: 'primary' } }),
      twRow('cutter', { lv: '第15层解锁', lvColor: 'orange', stat: '继续攀登塔层解锁', act: { text: '未解锁', disabled: true, kind: 'secondary' } }),
    ],
    skills: [],
  }
}

function towerSuperScene(tab: 'supers' | 'hammer', noAds = false): UiView {
  const v = base(); towerHud(v)
  v.towerPrep = { ...towerPrep(), panel: 'super', super: towerSuper(tab, noAds) }
  return v
}

// ============================================================================ 场景
interface Scene {
  /** 对照的原版截图（资料/ 下的相对路径） */
  ref?: string
  view: () => UiView
  /** 渲染多少秒再截图（默认 0.5） */
  secs?: number
  after?: (ui: DomUi) => void
  bg?: 'street' | 'home' | 'dark'
}

const TRAIN_TOOLS = (coins: number) => [slot('hammer', 'active'), slot('crowbar', 'locked', 30, coins), slot('sledge', 'locked', 50, coins),
  slot('drill', 'locked', 120, coins), slot('excavator', 'locked', 300, coins), slot('vac_basic', 'locked', 60, coins)]

function trainingHud(v: UiView, coins: number, time: number) {
  v.hud.coins = coins
  v.hud.tools = TRAIN_TOOLS(coins)
  v.hud.upgradeDot = true
  v.hud.contract = { title: '新手训练场', timeLeft: time, demolish: 0, target: 0, clear: 0, reached: false }
}

const SCENES: Record<string, Scene> = {
  home_new: {
    ref: '界面v4截图-训练场/01_t01_home_entry.png', bg: 'home',
    view: () => ({ ...base(), page: 'home' }),
  },
  home_next: {
    ref: '界面v3截图/02_home_next.png', bg: 'home',
    view: () => {
      const v = base()
      v.page = 'home'
      v.home = { mainMode: 'next', mainSub: '#15 旧机关大院 · 价款 20,000', contractId: ORDER[14], rank: 'S 级', totalStars: 35, completed: 14,
        trainingFresh: false, daily: { title: '今日首单补给', sub: '开工多带一笔备用金' } }
      return v
    },
  },
  home_continue: {
    ref: '界面v3截图/09_home_continue.png', bg: 'home',
    view: () => {
      const v = base()
      v.page = 'home'
      v.home = { mainMode: 'continue', mainSub: '#30 医院大院 · 拆除 37%', rank: 'S 级', totalStars: 35, completed: 14, trainingFresh: false }
      return v
    },
  },
  catalog_seg1: { ref: '界面v3截图/03_catalog_seg1.png', bg: 'home', view: () => ({ ...base(), page: 'home', popups: ['shop'], shop: { ...catalogView(0), select: 'drill' } }) },
  catalog_seg7: { ref: '界面v3截图/04_catalog_seg7.png', bg: 'home', view: () => ({ ...base(), page: 'home', popups: ['shop'], shop: catalogView(6) }) },
  brief: {
    ref: '界面v3截图/05_brief.png',
    view: () => { const v = base(); hudSeg1(v); v.toast = null; v.popups = ['brief']; v.brief = briefView(); return v },
  },
  brief_stamped: {
    view: () => { const v = base(); hudSeg1(v); v.toast = null; v.popups = ['brief']; v.brief = briefView(); return v },
    after: ui => ui.debugStampPose(0.62),
  },
  hud_seg1: { ref: '界面v3截图/06_hud_seg1.png', view: () => { const v = base(); hudSeg1(v); return v } },
  hud_seg5: { ref: '界面v3截图/07_hud_seg5.png', view: () => { const v = base(); hudSeg5(v); return v } },
  hud_mini: {
    view: () => {
      const v = base(); hudSeg5(v); v.hud.contractMini = true; v.hud.contract!.demolish = 0.91; v.hud.contract!.clear = 0.42
      v.hud.contract!.main = 0.93; v.hud.contract!.reached = true; return v
    },
  },
  hud_banner: {
    view: () => {
      const v = base(); hudSeg5(v); v.hud.coins = 3
      v.hud.contract!.spent = 1840
      v.hud.banner = { kind: 'free_upkeep', text: '免耗材 3 分钟', remain: 2, total: 3 }
      v.hud.boost = { title: '铁皮工具箱开出「加速卡」：看视频时长 ×3', button: '看视频 · 时长 ×3', remain: 3, total: 5, left: 0.6 }
      v.hud.buffs = [{ id: 'speed', name: '加速卡', icon: 'ui_upgrade', remain: 21, total: 30 }, { id: 'free', name: '免耗材', icon: '⚡', remain: 4, total: 180 },
        { id: 'x2', name: '双倍金币', icon: '×2', remain: 75, total: 90 }]
      v.hud.group = '编组 2'
      v.hud.ult = { cd: 0 }
      v.hud.combo = 23
      v.hud.aimText = '混凝土太硬了！要用「电锤」或重型机械'
      v.hud.aim = 'warn'
      v.hud.hint = '渣土袋满了 → 去场地左边的粉碎机（黄线处）倒料'
      v.hud.floats = [{ id: 1, text: '+120', x: 420, y: 150, t: 0.3 }, { id: 2, text: '暴击×5 +600', x: 520, y: 190, t: 0.5, color: '#ff783c', size: 30 }]
      v.hud.labels = [{ id: 1, text: '医院大院 · 已拆 12%', x: 620, y: 120 }, { id: 2, text: '粉碎机（倒料换钱）', x: 250, y: 220, color: 'gold' }]
      return v
    },
  },
  pause: {
    ref: '界面v3截图/08_pause.png',
    view: () => {
      const v = base(); hudSeg5(v); v.hud.offer = null; v.popups = ['pause']
      v.pause = { state: 'working', index: 30, name: '医院大院', timeLeft: 1483, demolish: 0, target: 0.8, clear: 0, coins: 5182, shopDot: true }
      return v
    },
  },
  shop_tools: { ref: '界面v3截图/10_shop_tools.png', view: () => { const v = base(); hudSeg5(v); v.popups = ['shop']; v.shop = shopView('longarm'); return v } },
  shop_owned: { ref: '界面v3截图/11_shop_owned.png', view: () => { const v = base(); hudSeg5(v); v.popups = ['shop']; v.shop = shopView('shears'); return v } },
  shop_up: { ref: '界面v3截图/12_shop_up.png', view: () => { const v = base(); hudSeg5(v); v.popups = ['shop']; v.shop = shopView('longarm', 'up'); return v } },
  settings_sound: { ref: '界面v3截图/13_settings_sound.png', view: () => settingsScene('sound') },
  settings_graphics: { ref: '界面v3截图/14_settings_graphics.png', view: () => settingsScene('graphics') },
  settings_controls: { ref: '界面v3截图/15_settings_controls.png', view: () => settingsScene('controls') },
  settings_controls_mobile: { view: () => { const v = settingsScene('controls'); v.settings!.mobile = true; v.mobile = true; return v } },
  settings_other: { ref: '界面v3截图/16_settings_other.png', view: () => settingsScene('other') },
  settings_reset: { ref: '界面v3截图/17_settings_reset.png', view: () => settingsScene('other'), after: ui => ui.debugResetConfirm() },
  settings_dev: { ref: '界面v3截图/18_settings_dev.png', view: () => settingsScene('dev') },
  board_ch1: { ref: '界面v3截图/19_board_ch1.png', view: () => { const v = base(); hudSeg5(v); v.popups = ['board']; v.board = boardView(1); return v } },
  board_ch3: { ref: '界面v3截图/20_board_ch3.png', view: () => { const v = base(); hudSeg5(v); v.popups = ['board']; v.board = boardView(3); return v } },
  result: {
    ref: '界面v3截图/21_result.png', secs: 3.2,
    view: () => { const v = base(); hudSeg5(v); v.popups = ['result']; v.result = resultView(); return v },
  },
  result_fail: {
    secs: 3,
    view: () => {
      const v = base(); hudSeg5(v); v.popups = ['result']
      v.result = { ...resultView()!, met: false, reason: 'timeout', stars: 0, star2: false, star3: false, demolish: 0.62, timeLeft: 0, replay: null,
        pay: 0, bonus: 0, improved: false, net: -340, runLeft: 120, upkeep: { spent: 2140, explosive: 0, fuel: 1600, power: 540 } }
      return v
    },
  },
  result_training: {
    ref: '界面v4截图-训练场/15_t15_result.png', secs: 3,
    view: () => {
      const v = base(); trainingHud(v, 300, 1584); v.popups = ['result']
      v.result = { seq: 1, index: 0, name: '新手训练场', client: '公司培训部', training: true, met: true, stars: 2, demolish: 0, target: 0, clear: 0,
        clearTarget: 0.5, star2: false, star3: true, timeLeft: 1584, timeStar: 0.2, pay: 1000, deduct: 0, bonus: 300, debris: 0, earned: 0,
        net: 1300, runLeft: 300 }
      return v
    },
  },
  achieve: {
    ref: '界面v3截图/22_achieve.png',
    view: () => {
      const v = base(); hudSeg5(v); v.popups = ['achieve']
      const done = new Set(['first_job', 'big_hit', 'three_star'])
      const list = [['first_job', '开工大吉', '完成第一份合同（达标）'], ['big_hit', '一锤定音', '一下打碎 30 格以上'], ['collapse', '轰然倒塌', '一次塌下 300 格以上'],
        ['combo', '停不下来', '连击达到 50'], ['clean', '工完场清', '一份合同清运率 100%'], ['three_star', '金牌包工头', '任意合同拿到三星'],
        ['safes', '开箱有喜', '撬开 3 个保险箱'], ['precision', '绣花功夫', '烂尾写字楼：隔壁居民楼零损伤达标'], ['topple', '指哪倒哪', '老水塔倒进黄色区域'],
        ['blast', '爆破专家', '一次引爆 8 包炸药'], ['cells', '城市清道夫', '累计拆掉 50,000 格'], ['rank_top', '特级资质', '总星数达到 45']]
      v.achieve = { list: list.map(([id, name, desc]) => ({ id, name, desc, done: done.has(id) })) }
      return v
    },
  },
  records: { ref: '排行榜预览/最高合同榜/01_rank_top.png', bg: 'home', view: () => ({ ...base(), page: 'home', popups: ['records'], records: recordsView('records') }) },
  records_contract: { ref: '排行榜预览/最高合同榜/03_rank_time.png', bg: 'home', view: () => ({ ...base(), page: 'home', popups: ['records'], records: recordsView('records', ORDER[3]) }) },
  records_titles: { bg: 'home', view: () => ({ ...base(), page: 'home', popups: ['records'], records: recordsView('titles') }) },
  records_title_detail: { bg: 'home', view: () => ({ ...base(), page: 'home', popups: ['records'], records: recordsView('titles') }), after: ui => ui.debugTitle('S02') },
  train_buy: {
    ref: '界面v4截图-训练场/05_t05_s5_buy.png',
    view: () => {
      const v = base(); trainingHud(v, 60, 1742)
      v.training = { step: 5, total: 15, title: '买工具', body: '每单开工只带入门工具，其他用这单卖渣的钱买。点底部标着价格的「大锤」，一点就买下。',
        progress: '大锤 50 金币 · 本单资金 60', canSkip: true, pointAt: { tool: 'sledge' } }
      return v
    },
  },
  train_crates: {
    ref: '界面v4截图-训练场/09_t09_s10_crates.png',
    view: () => {
      const v = base(); trainingHud(v, 80, 1670)
      v.hud.tools = [slot('hammer', 'usable'), slot('crowbar', 'locked', 30, 80), slot('sledge', 'usable'), slot('drill', 'active'), slot('excavator', 'locked', 300, 80), slot('vac_basic', 'locked', 60, 80)]
      v.training = { step: 10, total: 15, title: '开箱', body: '木箱随便砸；铁皮工具箱要大锤；保险柜要电锤。开出金币和发光的道具气泡，走过去就捡。',
        progress: '木箱 ○　工具箱 ○　保险柜 ○　捡道具 ○', canSkip: true }
      v.hud.labels = [{ id: 6, text: '▼ 木箱', x: 340, y: 150, color: 'gold' }]
      return v
    },
  },
  train_special: {
    view: () => {
      const v = base(); trainingHud(v, 300, 1610)
      v.training = { step: 14, total: 15, title: '特殊验收', body: '有的单旁边是「保留建筑」（右边小仓库）：碰坏扣钱，零损伤才满星。定向倒塌单要让它倒进黄色区域。',
        canSkip: true, button: '明白了' }
      return v
    },
  },
  train_settle: {
    ref: '界面v4截图-训练场/14_t14_s15_settle.png',
    view: () => {
      const v = base(); trainingHud(v, 300, 1595)
      v.hud.contract!.reached = true
      v.hud.tools = [slot('hammer', 'usable'), slot('crowbar', 'locked', 30, 300), slot('sledge', 'active'), slot('drill', 'usable'), slot('excavator', 'usable'),
        slot('vac_basic', 'locked', 60, 300), slot('dynamite', 'usable'), slot('ad_rocket', 'usable', undefined, 0, true)]
      v.training = { step: 15, total: 15, title: '收工验收', body: '拆除率到线就能收工，清运率、剩余工期再各加一星。收工后本单的钱和工具全部清零。点上方「收工结算」。',
        canSkip: false, pointAt: 'settle' }
      return v
    },
  },
  train_upgrade: {
    ref: '界面v4截图-训练场/06_t06_s6_upgrade.png',
    view: () => {
      const v = base(); trainingHud(v, 80, 1700)
      v.training = { step: 6, total: 15, title: '升级', body: '点右上黄色「升级」：给工具升级加伤害，或买臂力、渣土袋等通用升级。随便升一级。',
        progress: '本单资金 80', canSkip: true, pointAt: 'upgrade', done: false }
      return v
    },
  },
  hud_upgrade_toast: {
    ref: '界面v4截图-训练场/18_t18_hud_upgrade.png',
    view: () => {
      const v = base(); v.hud.coins = 5000
      v.hud.tools = [slot('sledge', 'active'), slot('crowbar', 'locked', 102, 5000), slot('drill', 'locked', 240, 5000), slot('jackhammer', 'locked', 563, 5000),
        slot('cutter', 'locked', 896, 5000), slot('vac_basic', 'locked', 102, 5000)]
      v.hud.upgradeDot = true
      v.hud.contract = { title: '旧别墅', timeLeft: 626, demolish: 0, target: 0.85, clear: 0, reached: false }
      v.toast = { seq: 1, text: '这单藏着金色军火箱！砸开看视频，高级武器本单可用', color: 'gold', dur: 99 }
      return v
    },
  },
  crate_offer: {
    ref: '界面v4截图-训练场/10_t10_s11_gold.png',
    view: () => {
      const v = base(); trainingHud(v, 80, 1657); v.popups = ['crateOffer']
      v.crateOffer = { tool: 'ad_rocket', name: '重型爆破火箭筒', tierName: '神装 · 第 4 档',
        desc: '32 米远程发射高爆火箭弹，一炮轰断承重柱看整楼连环塌方\n平时要看一段视频，训练场免费领；这一单都能用（结算、换单时收回）',
        remain: 300, total: 300, watchText: '免费领取（训练场）' }
      return v
    },
  },
  short_ad: {
    ref: '界面v4截图-训练场/19_t19_short_ad.png',
    view: () => {
      const v = base(); v.hud.coins = 89; v.hud.tools = [slot('sledge', 'active'), slot('crowbar', 'locked', 102, 89), slot('drill', 'locked', 240, 89)]
      v.hud.contract = { title: '旧别墅', timeLeft: 613, demolish: 0, target: 0.85, clear: 0, reached: false }
      v.popups = ['short']
      v.short = { tool: 'vac_basic', name: '便携吸渣机', price: 102, have: 89, gap: 13, ad: { remain: 2, total: 2 } }
      return v
    },
  },
  short_plain: {
    ref: '界面v4截图-训练场/20_t20_short_plain.png',
    view: () => {
      const v = base(); v.hud.coins = 40; v.hud.tools = [slot('sledge', 'active'), slot('crowbar', 'locked', 102, 40), slot('drill', 'locked', 240, 40)]
      v.hud.contract = { title: '旧别墅', timeLeft: 613, demolish: 0, target: 0.85, clear: 0, reached: false }
      v.popups = ['short']
      v.short = { tool: 'drill', name: '电锤', price: 240, have: 40, gap: 200, ad: null }
      return v
    },
  },
  overtime: {
    view: () => {
      const v = base(); hudSeg5(v); v.hud.contract!.timeLeft = 0; v.popups = ['overtime']
      v.overtime = { demolish: 0.78, target: 0.85, remain: 1, total: 1 }
      return v
    },
  },
  pad_play: {
    ref: '截图/手机操作面板/pad_1_play.jpg',
    view: () => {
      const v = base(); v.mobile = true
      v.hud.coins = 12224
      v.hud.tools = [slot('fist', 'usable'), slot('hammer', 'active'), slot('crowbar', 'usable'), slot('sledge', 'usable'), slot('drill', 'usable'), slot('dynamite', 'usable')]
      v.hud.contract = { title: '路边小平房', timeLeft: 180, demolish: 0, target: 0.85, clear: 0, reached: false }
      v.hud.hint = '新手引导 1/5：按住右下出手键砸墙（按住拖动能转视角）· 左下摇杆走动 · 右半屏滑动看'
      v.toast = { seq: 1, text: '开工！工期 03:00', color: 'gold', dur: 99 }
      v.pad = { active: true, tool: 'hammer', charge: 0, charging: false, blast: 0, floating: true }
      return v
    },
    after: ui => {
      ui.pad.setLoop(true)
    },
  },
  pad_blast: {
    ref: '截图/手机操作面板/pad_2_blast.jpg',
    view: () => {
      const v = base(); v.mobile = true
      v.hud.coins = 12450
      v.hud.tools = [slot('fist', 'usable'), slot('hammer', 'usable'), slot('crowbar', 'usable'), slot('sledge', 'usable'), slot('drill', 'usable'), slot('dynamite', 'active')]
      v.hud.group = '编组 1'
      v.hud.contract = { title: '烂尾大厦', timeLeft: 420, demolish: 0, target: 0.85, clear: 0, reached: false, special: '炸药 16/24 · 点「引爆」', specialOk: true }
      v.pad = { active: true, tool: 'dynamite', charge: 0, charging: false, blast: 16, floating: true }
      return v
    },
  },
  pad_edit: {
    ref: '截图/手机操作面板/pad_3_edit.jpg',
    view: () => {
      const v = base(); v.mobile = true
      v.hud.coins = 12450
      v.hud.tools = [slot('fist', 'usable'), slot('hammer', 'active'), slot('crowbar', 'usable'), slot('sledge', 'usable'), slot('drill', 'usable'), slot('dynamite', 'usable')]
      v.hud.contract = { title: '烂尾大厦', timeLeft: 420, demolish: 0, target: 0.85, clear: 0, reached: false }
      v.pad = { active: true, tool: 'hammer', charge: 0, charging: false, blast: 16, floating: true, editing: true }
      return v
    },
  },
  title_toast: {
    view: () => {
      const v = base(); hudSeg1(v)
      v.toast = { seq: 1, text: '成就达成「金牌包工头」', color: 'gold', dur: 99 }
      v.titleToast = { seq: 1, name: '金牌包工头', icon: '🥇' }
      return v
    },
    after: ui => ui.pushTitleToast('速战速决', '⏩'),
  },
  loading: { bg: 'dark', view: () => ({ ...base(), page: 'loading', loading: { progress: 0.62, text: '正在搬运城市包建筑…' } }) },
  // 233 版永久免广告卡：首页右上小入口、购买弹窗（文案直接用 Iap.ts 的商品）
  home_iap: {
    bg: 'home',
    view: () => {
      const v = base()
      v.page = 'home'
      v.home = { mainMode: 'next', mainSub: '#15 旧机关大院 · 价款 20,000', contractId: ORDER[14], rank: 'S 级', totalStars: 35, completed: 14,
        trainingFresh: false, iap: { priceText: AD_FREE_PRODUCT.priceText, owned: false } }
      return v
    },
  },
  iap: {
    bg: 'home',
    view: () => ({
      ...base(), page: 'home', popups: ['iap'],
      iap: { openSeq: 1, productName: AD_FREE_PRODUCT.productName, description: AD_FREE_PRODUCT.description, priceText: AD_FREE_PRODUCT.priceText,
        owned: false, busy: false, message: '' },
    }),
  },
  // 爬塔 M2：右上「超武」方块（呼吸光暗 / 亮两帧）、整备底栏「超武」、超武面板两页（支持 / 不支持激励视频）
  tower_hud_super_a: { ref: '超武与首页入口-截图/hud_breath_a.png', view: () => { const v = base(); towerHud(v); return v }, after: () => breathAt(0) },
  tower_hud_super_b: { ref: '超武与首页入口-截图/hud_breath_b.png', view: () => { const v = base(); towerHud(v); return v }, after: () => breathAt(0.9) },
  tower_prep_super: {
    ref: '超武与首页入口-截图/prep_weapons.png',
    view: () => { const v = base(); towerHud(v); v.towerPrep = towerPrep(); return v }, after: () => breathAt(0.45),
  },
  tower_super_list: { ref: '超武与首页入口-截图/super_list.png', view: () => towerSuperScene('supers'), after: () => breathAt(0.9) },
  tower_super_hammer: { ref: '超武与首页入口-截图/super_hammer.png', view: () => towerSuperScene('hammer'), after: () => breathAt(0.9) },
  tower_super_list_noads: { view: () => towerSuperScene('supers', true), after: () => breathAt(0.9) },
  tower_super_hammer_noads: { view: () => towerSuperScene('hammer', true), after: () => breathAt(0.9) },
}

function settingsScene(page: 'sound' | 'graphics' | 'controls' | 'other' | 'dev'): UiView {
  const v = base(); hudSeg5(v)
  v.popups = ['settings']
  v.settings = { openSeq: 1, page, mobile: false, sfx: 1, mute: false, quality: 'high', fps: 60, sens: 1, floating: true, vibrate: true,
    version: '1.0.0', dev: { unlockAll: false } }
  return v
}

// ============================================================================ 背景（没有 3D 场景时的替身）
function background(kind: Scene['bg']) {
  const bg = document.createElement('div')
  bg.id = 'bg'
  if (kind === 'dark') {
    bg.style.background = '#14171b'
  } else {
    // 灰蒙蒙的天 + 远处楼块 + 人行道 + 马路（低多边形工地的替身）
    bg.innerHTML = `
      <div style="position:absolute;left:0;right:0;top:0;height:62%;background:linear-gradient(#c9d1d6,#e4e8ea);"></div>
      <div style="position:absolute;left:4%;top:8%;width:14%;height:50%;background:#aab3b8;"></div>
      <div style="position:absolute;left:30%;top:2%;width:22%;height:58%;background:#9ea7ad;"></div>
      <div style="position:absolute;left:58%;top:14%;width:16%;height:44%;background:#b5bdc1;"></div>
      <div style="position:absolute;left:18%;top:36%;width:30%;height:24%;background:#7a3a3a;"></div>
      <div style="position:absolute;left:18%;top:31%;width:30%;height:6%;background:#4c5258;"></div>
      <div style="position:absolute;left:62%;top:40%;width:34%;height:20%;background:#3d63a6;"></div>
      <div style="position:absolute;left:60%;top:35%;width:38%;height:6%;background:#3c4248;"></div>
      <div style="position:absolute;left:0;right:0;top:60%;height:9%;background:#d5d9dc;"></div>
      <div style="position:absolute;left:0;right:0;top:69%;bottom:0;background:linear-gradient(#a3a9ae,#8b9196);"></div>
      <div style="position:absolute;left:0;right:0;top:72%;height:0.6%;background:#e6e8ea;"></div>`
    if (kind === 'home') bg.style.filter = 'brightness(0.92)'
  }
  bg.style.cssText += 'position:fixed;left:0;top:0;width:100%;height:100%;overflow:hidden;z-index:0;'
  document.body.appendChild(bg)
}

// ============================================================================ 启动
const params = new URLSearchParams(location.search)
const name = params.get('s')

function listScenes() {
  document.body.style.cssText = 'margin:0;padding:16px;font:14px/1.6 sans-serif;background:#1b1e22;color:#eee;overflow:auto;'
  const h = document.createElement('div')
  h.innerHTML = '<h3>拆楼模拟器 · 界面预览</h3>' + Object.keys(SCENES).map(k =>
    `<div><a style="color:#ffc41e" href="?s=${k}">${k}</a> <span style="color:#888">${SCENES[k].ref || ''}</span></div>`).join('')
  document.body.appendChild(h)
  W.__scenes = Object.keys(SCENES)
  W.__ready = true
}

if (!name || !SCENES[name]) {
  listScenes()
} else {
  const sc = SCENES[name]
  background(sc.bg || 'street')
  let view = sc.view()
  const log = (n: string) => (...a: any[]) => console.log(['[cb]', n, ...a.map(x => (typeof x === 'string' ? x : JSON.stringify(x)))].join(' '))
  const cb: UiCallbacks = new Proxy({} as UiCallbacks, {
    get: (_t, prop: string) => {
      if (prop === 'onPopupClose') return (p: string) => { console.log('[cb] onPopupClose ' + p); view.popups = view.popups.filter(x => x !== p) }
      if (prop === 'onContractMini') return (m: boolean) => { view.hud.contractMini = m }
      if (prop === 'onSetting') return (k: string, val: any) => {
        const s = view.settings as any
        if (!s) return
        if (k === 'stick') s.floating = val === 'float'
        else s[k] = val
      }
      if (prop === 'onPadEditEnd') return (saved: boolean, layout: any) => { console.log('[cb] onPadEditEnd ' + saved); view.pad.editing = false; if (layout) view.pad.layout = layout }
      return log(prop)
    },
  })
  const ui = new DomUi(cb)
  W.__ui = ui
  W.__view = () => view
  W.__setView = (v: UiView) => (view = v)
  // 先按固定步长推进 secs 秒（截图稳定），再交给 requestAnimationFrame
  const step = 1 / 60
  const n = Math.round((sc.secs ?? 0.5) / step)
  for (let i = 0; i < n; i++) ui.update(view, step)
  if (sc.after) sc.after(ui)
  ui.update(view, 0)
  let last = performance.now()
  const frozen = params.get('freeze') === '1'
  const loop = (t: number) => {
    const dt = (t - last) / 1000
    last = t
    if (!frozen) ui.update(view, dt)
    requestAnimationFrame(loop)
  }
  requestAnimationFrame(loop)
  // 等图片加载完再告诉截图脚本
  const imgs = Array.from(document.images)
  Promise.all(imgs.map(im => (im.complete ? Promise.resolve() : new Promise(r => { im.onload = im.onerror = () => r(null) })))).then(() => {
    // 触控面板的图标是 canvas 里画的：等它们加载完再画一帧
    setTimeout(() => {
      ui.update(view, 0)
      W.__ready = true
    }, 300)
  })
}
