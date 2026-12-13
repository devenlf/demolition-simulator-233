// ≈ 原版 scripts/Game/TowerGrowth.lua：爬塔埋点封装（tower_floor_start / tower_floor_end / tower_weapon_unlock / tower_upgrade /
// tower_revive / tower_overdrive / tower_reroll / tower_buff_pick），字段一律扁平（数字 / 字符串 / 布尔）。纯逻辑，不 import 'cc'。
// 233 版改动：原版发给 TapTap GameGrowth（AdService.LogEvent + Growth.Event）；这里只走 hooks.logEvent，
// 由平台层（PlatformGlue → Analytics.logGameEvent）转百度统计。页面切换（原版 Growth.Page）走 TowerGrowth.page，集成层接 platform.trackPage。
// HasRun（当前层有没有进行中的尝试）同时被 Tower 用来判断失败卡上的「续 30 秒」能不能点，所以照搬原版的状态。
import { hooks } from '../hooks'
import { TowerTune } from './tower-tune'
import { tonumber } from '../run'

interface RunSnap { floor: number; segment: number; kind: string; affix: string; weapon: string; attempt_no: number; weaken: boolean; revived: boolean }

let curRun_: RunSnap | null = null
const floor = Math.floor, max = Math.max

function flatten(raw: any): Record<string, string | number | boolean> {
  const out: Record<string, string | number | boolean> = {}
  if (!raw || typeof raw !== 'object') return out
  for (const k of Object.keys(raw)) {
    const v = raw[k]
    if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') out[k] = v
  }
  return out
}

function emit(name: string, payload: any) {
  const p = flatten(payload)
  hooks.logEvent(name, p)
  return p
}

/** Lua 的 tostring(x or 默认)：字符串原样，数字转字符串 */
function str(v: any, dflt: string): string {
  if (v === undefined || v === null || v === false) return dflt
  return String(v)
}

export const TowerGrowth = {
  /** 页面切换（≈ Growth.Page(名字, 类别)）：集成层换成 platform.trackPage */
  page: (_name: string, _kind: string): void => {},

  segment(floorNo?: number | null): number {
    const f = max(1, floor(tonumber(floorNo) ?? 1))
    return floor((f - 1) / 20) + 1
  },

  formatAffix(affix: any): string {
    if (typeof affix === 'string') return affix
    if (Array.isArray(affix)) {
      const buf: string[] = []
      for (const v of affix) {
        if (v === undefined || v === null) break // ipairs
        if (typeof v === 'string' && v !== '') buf.push(v)
        else if (typeof v === 'object' && typeof v.id === 'string' && v.id !== '') buf.push(v.id)
      }
      return buf.join(',')
    }
    return ''
  },

  hasRun(): boolean {
    return curRun_ != null
  },

  floorStart(info: any) {
    info = info || {}
    const f = max(1, floor(tonumber(info.floor) ?? 1))
    const seg = max(1, floor(tonumber(info.segment) ?? TowerGrowth.segment(f)))
    const kind = str(info.kind ?? TowerTune.kind(f), 'normal')
    const affix = TowerGrowth.formatAffix(info.affix)
    const weapon = str(info.weapon, 'sledge')
    const attemptNo = max(1, floor(tonumber(info.attempt_no) ?? 1))
    const weaken = info.weaken === true
    const overdrive = str(info.overdrive, 'none')
    curRun_ = { floor: f, segment: seg, kind, affix, weapon, attempt_no: attemptNo, weaken, revived: false }
    TowerGrowth.page('爬塔·拆楼', 'gameplay')
    return emit('tower_floor_start', { floor: f, segment: seg, kind, affix, weapon, attempt_no: attemptNo, weaken, overdrive })
  },

  setRunWeapon(weapon: any): void {
    if (curRun_ && typeof weapon === 'string' && weapon !== '') curRun_.weapon = weapon
  },

  markRevived(): void {
    if (curRun_) curRun_.revived = true
  },

  floorEnd(info: any) {
    info = info || {}
    const run = curRun_
    curRun_ = null
    const f = max(1, floor(tonumber(info.floor ?? (run ? run.floor : undefined)) ?? 1))
    const seg = max(1, floor(tonumber(info.segment ?? (run ? run.segment : undefined)) ?? TowerGrowth.segment(f)))
    const kind = str(info.kind ?? (run ? run.kind : undefined) ?? TowerTune.kind(f), 'normal')
    const affix = info.affix != null ? TowerGrowth.formatAffix(info.affix) : (run ? run.affix : '')
    const weapon = str((info.weapon && info.weapon !== '' ? info.weapon : undefined) ?? (run ? run.weapon : undefined), 'sledge')
    const attemptNo = max(1, floor(tonumber(info.attempt_no ?? (run ? run.attempt_no : undefined)) ?? 1))
    const weaken = info.weaken != null ? info.weaken === true : (run ? run.weaken === true : false)
    const revived = info.revived != null ? info.revived === true : (run ? run.revived === true : false)
    const result = str(info.result ?? (info.win ? 'win' : 'lose'), 'lose')
    const timeS = max(0, floor(tonumber(info.time_s) ?? 0))
    const coins = max(0, floor(tonumber(info.coins) ?? 0))
    return emit('tower_floor_end', {
      floor: f, segment: seg, kind, affix, weapon, time_s: timeS, result, win: result === 'win', revived, attempt_no: attemptNo, weaken, coins,
    })
  },

  weaponUnlock(info: any) {
    info = info || {}
    const f = max(1, floor(tonumber(info.floor) ?? (curRun_ ? curRun_.floor : undefined) ?? 1))
    return emit('tower_weapon_unlock', {
      weapon: str(info.weapon, ''), via: str(info.via, 'coin'),
      price: max(0, floor(tonumber(info.price) ?? 0)), stage: max(0, floor(tonumber(info.stage) ?? 0)),
      floor: f, segment: TowerGrowth.segment(f),
    })
  },

  upgrade(info: any) {
    info = info || {}
    const f = max(1, floor(tonumber(info.floor) ?? (curRun_ ? curRun_.floor : undefined) ?? 1))
    return emit('tower_upgrade', {
      kind: str(info.kind, 'weapon'), item_id: str(info.item_id ?? info.id, ''),
      lv: max(0, floor(tonumber(info.lv) ?? 1)), cost: max(0, floor(tonumber(info.cost) ?? 0)),
      free: info.free === true, floor: f, segment: TowerGrowth.segment(f),
    })
  },

  revive(floorNo?: number | null) {
    const f = max(1, floor(tonumber(floorNo) ?? (curRun_ ? curRun_.floor : undefined) ?? 1))
    return emit('tower_revive', { floor: f, segment: TowerGrowth.segment(f) })
  },

  overdrive(floorNo: number | null | undefined, choice?: string | null, toolId?: string | null) {
    const f = max(1, floor(tonumber(floorNo) ?? (curRun_ ? curRun_.floor : undefined) ?? 1))
    return emit('tower_overdrive', { floor: f, segment: TowerGrowth.segment(f), choice: str(choice, 'frenzy'), tool: str(toolId, '') })
  },

  reroll(floorNo?: number | null, kind?: string | null) {
    const f = max(1, floor(tonumber(floorNo) ?? (curRun_ ? curRun_.floor : undefined) ?? 1))
    return emit('tower_reroll', { floor: f, segment: TowerGrowth.segment(f), kind: str(kind ?? TowerTune.kind(f), 'elite') })
  },

  buffPick(floorNo: number | null | undefined, buffId: string, lv?: number | null, rerolled?: boolean) {
    const f = max(1, floor(tonumber(floorNo) ?? (curRun_ ? curRun_.floor : undefined) ?? 1))
    return emit('tower_buff_pick', {
      floor: f, segment: TowerGrowth.segment(f), buff_id: str(buffId, ''), lv: max(1, floor(tonumber(lv) ?? 1)), rerolled: rerolled === true,
    })
  },

  reset(): void {
    curRun_ = null
  },
}
