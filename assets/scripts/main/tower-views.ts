// 爬塔界面的视图构建器（原版 2bf27d7 / 1c2e7b6 TowerPanel.lua Refresh / refreshWeaponRow、Home.lua 第 336–344 行、Hud.lua UpdateContract
// 爬塔分支、Hud.ToolbarIds 爬塔分支里「拼数据」的那一半），返回 ui/view.ts 的类型。不 import 'cc'、不碰 DOM、不改游戏状态。
// 233 版：不支持激励视频时（AdService.adsSupported() 为假）所有看视频按钮不出（用户 2026-12-13 定：同原版规则、不给替代）。
import type {
  TowerCardsView, TowerHammerView, TowerHudView, TowerPrepView, TowerSkillRowView, TowerSuperView, TowerWeaponRowView, ToolSlotView,
} from '../ui/view'
import { AdService } from '../game/ads'
import { Contract } from '../game/contract'
import { formatNum } from '../game/hooks'
import { State } from '../game/state'
import { Tower } from '../game/tower/tower'
import { TowerSave } from '../game/tower/tower-save'
import { TowerTune, WeaponMetaDef } from '../game/tower/tower-tune'
import { TowerWeapons } from '../game/tower/tower-weapons'
import { TowerBuffs } from '../game/tower/tower-buffs'
import { TowerCards } from '../game/tower/tower-cards'
import { towerHudInfo, towerHudLine } from '../game/tower/tower-hud'
import { arsenalPorted } from '../game/tower/arsenal/index'

const fmt = formatNum
const MAX_SLOTS = 9

/** 工具栏 / 整备上的短名（≈ Hud.lua 第 223 行 SHORT_TOOL 的 tower_hammer = 「破城巨锤」+ TowerTune.WeaponShortName） */
export function towerShortName(id: string): string {
  if (id === 'tower_hammer') return '破城巨锤'
  const s = TowerTune.weaponShortName(id)
  return s && s !== id ? s : (State.toolDef(id)?.name ?? id)
}

/** 工具栏格子上的字（≈ Hud.lua styleToolSlot：SHORT_TOOL[id] or def.barLabel or def.shortName or def.name；空袭信标 barLabel =「空袭标」） */
export function towerBarName(id: string): string {
  if (id === 'tower_hammer') return '破城巨锤'
  const bar = (State.toolDef(id) as any)?.barLabel
  return typeof bar === 'string' && bar !== '' ? bar : towerShortName(id)
}

// ============================================================================ 首页「无限爬塔」
/** 第二按钮小字 ≈ Home.lua 第 336–344 行 Home.Refresh */
export function homeTowerSub(): string {
  const best = Tower.best()
  const f = Tower.floor()
  if (best > 0) return `第 ${f} 层 · 最高 ${best} 层`
  if (!Tower.isFirstEntry()) return `从第 ${f} 层开拆`
  return '从第 1 层开拆'
}

// ============================================================================ 工具栏
/** ≈ Hud.ToolbarIds 爬塔分支（第 385–403 行）：Tower.ToolbarIds（勾选携带 + 本层试用，最多 9 格）+ 允许炸药时加一格 */
export function towerToolbarIds(allowBlast: boolean): string[] {
  const out: string[] = []
  const seen: Record<string, boolean> = {}
  for (const id of Tower.toolbarIds()) {
    if (out.length < MAX_SLOTS && !seen[id]) { out.push(id); seen[id] = true }
  }
  if (allowBlast && !seen.dynamite) {
    if (out.length < MAX_SLOTS) out.push('dynamite')
    else out[MAX_SLOTS - 1] = 'dynamite'
  }
  return out
}

/** ≈ Hud.Update 工具栏爬塔分支（第 2015–2023 行）：能拿 = Tower.CanEquip（炸药看许可），不标价格、没有试用橙边 */
export function towerToolbarView(curTool: string, allowBlast: boolean): ToolSlotView[] {
  const out: ToolSlotView[] = []
  for (const id of towerToolbarIds(allowBlast)) {
    const def = State.toolDef(id)
    if (!def) continue
    const usable = (def.blastOnly === true && allowBlast) || Tower.canEquip(id)
    const active = usable && curTool === id
    out.push({ id, name: towerBarName(id), state: active ? 'active' : usable ? 'usable' : 'locked', price: null, canBuy: false, trial: false })
  }
  return out
}

// ============================================================================ 局内顶栏
/**
 * ≈ main.lua 第 6033–6047 行 cinfo + Hud.lua 第 2992–3045 行（拼法在 tower-hud.ts）；
 * 右上「超武」方块 ≈ Hud.lua 第 1979 行：爬塔时一直显示（和「整备」一样，不看顶栏有没有）；
 * 「直达下一栋」≈ Hud.SetTowerNextVisible（next = TowerGlue.nextVisible，Tower 的 onTransitChanged 设）
 */
export function towerHudView(next = false): TowerHudView {
  const info = towerHudInfo(Contract)
  if (!info) return { bar: null, superTile: true, next }
  const l = towerHudLine(info)
  return {
    bar: { line: l.line, value: l.bar, ok: l.barOk, marker: l.marker, urgent: l.urgent, pulse: l.pulse, special: info.special, specialOk: info.specialOk },
    superTile: true,
    next,
  }
}

// ============================================================================ 整备面板
/** ≈ TowerPanel.lua currentEvoHint */
function currentEvoHint(id: string, lv: number): string {
  const list = TowerWeapons.evoDescs(id)
  if (!list || list.length === 0) return ''
  const unlocked = Math.floor((lv || 1) / 10)
  if (unlocked <= 0) return list[0]
  if (unlocked >= list.length) return '全强化已激活'
  return list[unlocked]
}

/** ≈ formatSkillCdSec（原版 1c2e7b6 f0f143e：一分钟以上写「X 分 Y 秒」） */
function formatSkillCdSec(cd: number): string {
  if (cd >= 60.0) {
    const total = Math.floor(cd + 0.5)
    return `${Math.floor(total / 60)} 分 ${total % 60} 秒`
  }
  if (Math.abs(cd - Math.floor(cd + 0.5)) < 0.05) return `${Math.floor(cd + 0.5)} 秒`
  return `${cd.toFixed(1)} 秒`
}

const f2 = (v: number) => v.toFixed(2)

/** 一行武器 ≈ TowerPanel.lua 第 476–628 行 refreshWeaponRow */
export function towerWeaponRow(meta: WeaponMetaDef, eq: string, freeUps: number): TowerWeaponRowView {
  const id = meta.id
  const d = TowerSave.data
  const def = State.toolDef(id) as any
  const isHammer = id === 'tower_hammer'
  const isSuperAd = meta.kind === 'ad' && !isHammer
  const owned = TowerSave.hasWeapon(id)
  const pinned = TowerSave.isPinned(id)
  const lv = TowerSave.weaponLevel(id)
  const starter = d.starter ?? 0
  const stEff = isHammer ? Math.max(1, starter) : starter
  const tune = TowerTune.weaponTune(id, stEff)
  const noAds = !AdService.adsSupported()
  const row: TowerWeaponRowView = {
    id, name: meta.name, lv: '', lvColor: 'yellow', desc: meta.desc || (def && def.desc) || '', stat: '',
    pin: { text: '携带', visible: false, kind: 'secondary' }, free: { text: '免费升', visible: false, kind: 'accent' },
    up: { text: '升级', visible: false, kind: 'primary' }, act: { text: '装备', visible: true, kind: 'primary' },
    watch: { text: '看视频解锁', visible: false }, equipped: false,
  }
  let cdStr: string | undefined
  // 原版 1c2e7b6（f0f143e）：再乘三选一「极速装填」（TowerBuffs.CooldownMul，和真放大招时同一个数）
  if (def && def.skill) cdStr = formatSkillCdSec(TowerWeapons.skillCooldown(def, owned ? lv : 1) * (tune.ultCdMul || 1.0) * TowerBuffs.cooldownMul())
  let baseDesc = row.desc
  if (cdStr && baseDesc !== '') {
    // 说明里有「N 秒 CD」就换掉，没有就在末尾补一句（原版 1c2e7b6）
    const cdRe = /\d+\.?\d*\s*秒\s*CD/
    baseDesc = cdRe.test(baseDesc) ? baseDesc.replace(/\d+\.?\d*\s*秒\s*CD/g, cdStr + ' CD') : `${baseDesc} · 技能 ${cdStr} CD`
  }

  if (owned) {
    const [dmgMul, radMul] = TowerTune.weaponPanelStats(id, lv, stEff)
    const cost = TowerTune.weaponUpCost(id, lv)
    const maxed = lv >= TowerTune.WEAPON_LV_MAX || cost == null
    const canCoinUp = !maxed && (d.coins ?? 0) >= (cost ?? Infinity)
    const implemented = State.toolDef(id) != null
    row.lv = isHammer
      ? `${Math.max(1, starter)}段 · Lv.${lv}/${TowerTune.WEAPON_LV_MAX} · ${f2(dmgMul)}×`
      : `Lv.${lv}/${TowerTune.WEAPON_LV_MAX} · 伤害${f2(dmgMul)}×`
    row.lvColor = 'good'
    const evoTip = currentEvoHint(id, lv)
    if (!implemented) row.stat = '敬请期待实装'
    else if (!maxed) {
      const [nd, nr] = TowerTune.weaponPanelStats(id, lv + 1, stEff)
      row.stat = `下级 ${f2(nd)}× · 范围${f2(nr)}×`
    } else row.stat = `已满级 · 伤害${f2(dmgMul)}× · 范围${f2(radMul)}×`
    row.desc = evoTip !== '' ? (cdStr ? `${evoTip} · 技能 ${cdStr} CD` : evoTip) : baseDesc
    row.pin = { text: pinned ? '✓携带' : '携带', visible: implemented, kind: pinned ? 'accent' : 'secondary' }
    row.up = { text: maxed ? '已满级' : '升 ' + fmt(cost!), visible: implemented, disabled: !implemented || maxed || !canCoinUp, kind: canCoinUp ? 'primary' : 'secondary' }
    row.free = { text: '免费升', visible: implemented && !maxed && freeUps > 0, kind: 'accent' }
    if (!implemented) row.act = { text: '已解锁', visible: true, disabled: true, kind: 'secondary' }
    else row.act = { text: eq === id ? '使用中' : '装备', visible: true, disabled: eq === id, kind: eq === id ? 'secondary' : 'primary' }
    row.equipped = eq === id && implemented
    return row
  }

  row.desc = baseDesc
  if (isHammer) {
    row.lv = `进度 ${starter}/3`
    row.lvColor = 'orange'
    row.stat = noAds ? '第 1 层免费试用' : '第 1 层免费试用 · 看 1 次视频即可永久保留'
    row.act = { text: '装备', visible: false }
    row.watch = { text: '保留(1/3)', visible: !noAds }
  } else if (isSuperAd) {
    const [unlocked, req] = Tower.isSuperWeaponUnlocked(id)
    if (unlocked) {
      row.lv = `第${req}层首领已击破`
      row.lvColor = 'yellow'
      row.stat = noAds ? '' : '可看视频免费永久解锁'
      row.act = { text: '装备', visible: false }
      row.watch = { text: '视频解锁', visible: !noAds }
    } else {
      row.lv = `第${req}层首领解锁`
      row.lvColor = 'orange'
      row.stat = noAds ? '通关对应首领层' : '通关对应首领层即可看视频拥有'
      row.act = { text: '未解锁', visible: true, disabled: true, kind: 'secondary' }
    }
  } else {
    const [unlocked, req] = Tower.isCoinToolUnlocked(id)
    if (unlocked) {
      const price = TowerTune.coinToolPrice(id) ?? 0
      const canBuy = (d.coins ?? 0) >= price
      row.lv = `第${req}层已解锁`
      row.lvColor = 'yellow'
      row.stat = `售价 ${fmt(price)} 金币`
      row.act = { text: canBuy ? '买 ' + fmt(price) : '需 ' + fmt(price), visible: true, disabled: !canBuy, kind: canBuy ? 'primary' : 'secondary' }
    } else {
      row.lv = `第${req}层解锁`
      row.lvColor = 'orange'
      row.stat = '继续攀登塔层解锁'
      row.act = { text: '未解锁', visible: true, disabled: true, kind: 'secondary' }
    }
  }
  return row
}

/** 技能一行 ≈ TowerPanel.lua 第 721–744 行 */
function towerSkillRow(sk: { id: string; name: string; maxLv: number; desc: string }, coins: number, freeUps: number): TowerSkillRowView {
  const lv = Tower.skillLevel(sk.id)
  const cost = TowerTune.skillUpCost(sk.id, lv)
  const maxed = lv >= sk.maxLv || cost == null
  const canCoin = !maxed && coins >= (cost ?? Infinity)
  return {
    id: sk.id, name: sk.name, lv: `Lv.${lv}/${sk.maxLv}`, lvColor: lv > 0 ? 'good' : 'yellow',
    eff: maxed
      ? `当前：${TowerTune.skillEffectText(sk.id, lv)}（已满级）`
      : `当前：${TowerTune.skillEffectText(sk.id, lv)}  →  下级：${TowerTune.skillEffectText(sk.id, lv + 1)}`,
    desc: sk.desc,
    free: { text: '免费升', visible: !maxed && freeUps > 0, kind: 'accent' },
    up: { text: maxed ? '已满级' : '升 ' + fmt(cost!), disabled: maxed || !canCoin, kind: canCoin ? 'primary' : 'secondary', visible: true },
  }
}

/**
 * 整备面板 ≈ TowerPanel.lua 第 663–720 行 TowerPanel.Refresh（整备那块：武器页只放金币工具线，破城巨锤和超级武器在超武面板 towerSuperView）。
 * 注意：Refresh 里原版调了 TowerBuffs.EnsureSegment(f)（会改存档里的区段）；这里在打开面板时由主循环调一次，视图不改状态
 */
export function towerPrepView(openSeq: number, rev: number, tab: 'weapons' | 'skills'): TowerPrepView {
  const d = TowerSave.data
  const f = d.floor ?? 1
  const meta = TowerTune.floorMeta(f)
  const [, dailyCap, remainToday, freeUps] = Tower.dailyFreeUpInfo()
  const [affs] = Tower.previewAffixes(f)
  let affPart = ''
  if (affs.length > 0) affPart = '本层词缀：' + affs.map(a => `${a.name}(${a.desc})`).join(' · ') + ' | '
  const noAds = !AdService.adsSupported()
  let overdrive: TowerPrepView['overdrive'] = null
  const od = Tower.overdriveState()
  if (od && od.armedForFloor === f) {
    const odText = od.kind === 'frenzy' ? '狂暴 30 秒（伤害×2 · 攻速×1.5）' : '本层试用：' + towerShortName(od.toolId || '')
    overdrive = { label: '已准备助推：' + odText, frenzy: false, trial: null }
  } else if (!noAds && Tower.canOverdrive(f)) {
    const ns = Tower.nextLockedSuperWeapon()
    overdrive = { label: '本层战前助推（二选一）：', frenzy: true, trial: ns ? '试用' + towerShortName(ns.id) : null }
  }
  const eq = TowerSave.equipped()
  const weapons = TowerTune.COIN_TOOLS.map(w => towerWeaponRow(w as WeaponMetaDef, eq, freeUps))
  const skills = TowerTune.SKILLS.map(sk => towerSkillRow(sk, d.coins ?? 0, freeUps))
  return {
    openSeq, rev, tab, coins: d.coins ?? 0,
    summary: `第${f}层 · 最高${d.best ?? 0} · 免费升×${freeUps}（今日剩${remainToday}/${dailyCap}）`,
    buffLine: affPart + TowerBuffs.summaryText(),
    pinSummary: `携带 ${TowerSave.pinCount()}/${TowerTune.MAX_TOOLBAR_SLOTS} 把 · ${meta.name}`,
    startText: `开始第 ${f} 层`,
    overdrive, weapons, skills, superBtn: true,
  }
}

// ============================================================================ 超武面板
/** 巨锤三段说明：原版写死在 TowerPanel.lua 第 261–263 行 buildHammerTab（导出数据里没有），照抄 */
const HAMMER_STAGE_TEXT = [
  '1 段：近战 2 米大坑，每 3 锤一圈 4 米冲击波',
  '2 段：破壁威力跃升，直接敲穿坚固承重结构',
  '3 段：蓄满一锤震塌半面墙，毁天灭地',
]

/** 已移植、能真用的超级武器（破城巨锤 + M2 三把 + M4 已移植的，game/tower/arsenal/index.ts；M4a 五把，M4b 四把还没移植的照旧拦下） */
export function towerSuperPorted(id: string): boolean {
  return id === 'tower_hammer' || TowerTune.M2_SUPER_IDS.indexOf(id) >= 0 || arsenalPorted(id)
}

/**
 * 超武面板 ≈ TowerPanel.lua 第 361–380 行（超级武器页：说明条 + 破城巨锤 + TowerWeapons.SuperWeaponMetas 各行）、
 * 第 421–450 行（面板 / 底栏）、Refresh 第 688–720 行（武器行）和第 746–771 行（巨锤页）。
 * 原版写死的字照抄：说明条第 368 行、底栏第 436 行、两个小标题第 305 / 307 行、满阶标签第 252 行。
 * 233 版不支持激励视频（AdService.adsSupported() 为假，用户 2026-12-13 定：同原版规则隐藏、不给替代）：
 *   说明条（「打通首领层看视频解锁…」）整条不出；底栏说明（「超级武器看视频永久拥有…」）不写；
 *   巨锤页看视频按钮不出，状态说明去掉「看视频…」那半句，两个小标题去掉括号里的看视频 / 保留提示；武器行同 towerWeaponRow 的 noAds。
 */
export function towerSuperView(openSeq: number, rev: number, tab: 'supers' | 'hammer'): TowerSuperView {
  const d = TowerSave.data
  const [, , , freeUps] = Tower.dailyFreeUpInfo()
  const eq = TowerSave.equipped()
  const noAds = !AdService.adsSupported()
  // 超级武器页：破城巨锤（TowerTune.SUPER_WEAPONS 第一项）+ 已实装超级武器（按解锁层升序）
  const rows: TowerWeaponRowView[] = []
  const hammerMeta = TowerTune.SUPER_WEAPONS[0]
  if (hammerMeta && hammerMeta.id === 'tower_hammer') rows.push(towerWeaponRow(hammerMeta, eq, freeUps))
  for (const m of TowerWeapons.superWeaponMetas()) {
    if (m.id !== 'tower_hammer') rows.push(towerWeaponRow(m, eq, freeUps))
  }
  // 巨锤进阶页
  const st = d.starter ?? 0
  const hLv = TowerSave.weaponLevel('tower_hammer')
  const hOwned = TowerSave.hasWeapon('tower_hammer')
  let desc: string
  if (st >= 3) desc = `已解锁全部三段！当前 Lv.${hLv}/${TowerTune.WEAPON_LV_MAX}，可在超级武器页继续升级`
  else if (st === 0) desc = noAds ? '第 1 层开局免费试用' : '第 1 层开局免费试用 · 看 1 次视频即可永久保留（1/3）'
  else desc = noAds ? `已永久拥有（${st}/3）` : `已永久拥有（${st}/3）· 看视频强化到第 ${st + 1} 段`
  const evoList = TowerWeapons.evoDescs('tower_hammer') || []
  const hammer: TowerHammerView = {
    title: `破城巨锤（${st}/3）`,
    desc,
    progress: Math.max(0, Math.min(1, st / 3)),
    watch: { text: `看视频${st === 0 ? '保留' : '强化'}(${st + 1}/3)`, visible: st < 3 && !noAds },
    maxTag: st >= 3,
    stageTitle: noAds ? '阶段进阶' : '阶段进阶（看视频依次激活）',
    stages: HAMMER_STAGE_TEXT.map((text, i) => ({ text, on: st >= i + 1 })),
    evoTitle: noAds ? '武器升级强化' : '武器升级强化（保留后在超级武器页升级）',
    evos: evoList.map((text, i) => ({ text, on: hOwned && hLv >= (i + 1) * 10 })),
  }
  return {
    openSeq, rev, tab, coins: d.coins ?? 0,
    intro: noAds ? null : '打通首领层看视频解锁，或在第 1 层保留破城巨锤',
    note: noAds ? '' : '超级武器看视频永久拥有，金币升级',
    rows, hammer, noAds,
  }
}

/** 整备面板签名（金币、存档里和面板有关的字段变了就重排） */
export function towerPrepSig(): string {
  const d = TowerSave.data
  return [d.coins, d.floor, d.best, d.starter, d.freeUps, d.equipped, JSON.stringify(d.weapons), JSON.stringify(d.coinTools), JSON.stringify(d.skills),
    JSON.stringify(d.toolbarPins), d.consecFails, JSON.stringify(Tower.overdriveState()), Tower.dailyFreeUpInfo().join(','), AdService.adsSupported()].join('|')
}

// ============================================================================ 四张卡
/** 卡片控件状态原样给界面（TowerCards.view()），加上「不支持激励视频」：看视频的按钮一律不出（233 版） */
export function towerCardsView(rev: number): TowerCardsView | null {
  const v = TowerCards.view()
  if (!v.winOpen && !v.failOpen && !v.starterOpen && !v.buffOpen) return null
  const noAds = !AdService.adsSupported()
  const out: TowerCardsView = { rev, winOpen: v.winOpen, failOpen: v.failOpen, starterOpen: v.starterOpen, buffOpen: v.buffOpen, win: v.win, fail: v.fail, starter: v.starter, buff: v.buff, noAds }
  if (noAds) {
    // 不支持激励视频：看视频的按钮和「看视频…」的提示一律不出（控件状态拷一份改，不动 TowerCards 自己的）
    const hide = <T extends { visible: boolean }>(w: T): T => ({ ...w, visible: false })
    out.win = { ...v.win, starterBtn: hide(v.win.starterBtn), weaponBtn: hide(v.win.weaponBtn), doubleBtn: hide(v.win.doubleBtn), adStrip: hide(v.win.adStrip), freeUpBtn: hide(v.win.freeUpBtn), adHint: hide(v.win.adHint) }
    out.fail = { ...v.fail, reviveBtn: hide(v.fail.reviveBtn), frenzyBtn: hide(v.fail.frenzyBtn), trialBtn: hide(v.fail.trialBtn), odBox: hide(v.fail.odBox), adHint: hide(v.fail.adHint) }
    out.starter = { ...v.starter, watchBtn: hide(v.starter.watchBtn), adHint: hide(v.starter.adHint) }
    out.buff = { ...v.buff, rerollBtn: hide(v.buff.rerollBtn) }
  }
  return out
}
