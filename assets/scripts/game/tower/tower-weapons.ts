// ≈ 原版 scripts/Game/TowerWeapons.lua：爬塔专属武器定义与强化规则（破城巨锤三段 + 已注册的 M4 超级武器）。纯逻辑，不 import 'cc'。
// 另外放了原版 State.ToolDef 的爬塔那一半（towerToolDef）：合同工具表找不到时，再找破城巨锤和超级武器注册表。
// 数据（LIST / EVO_DESCS）由 tools/export-tower.lua 导出到 game/data/tower-weapons.ts。
import { TOWER_WEAPONS } from '../data/tower-weapons'
import { toolDef as configToolDef } from '../config-fn'
import { TowerTune, WeaponMetaDef } from './tower-tune'
import { TowerArsenal, ArsenalWeapon } from './tower-arsenal'

export interface HammerEvo { shockEvery: number; shockRadiusMul: number; hasQuakeZone: boolean; quakeSec: number; quakeInterval: number }

const LIST: any[] = TOWER_WEAPONS.LIST
const BY_ID = new Map<string, any>()
for (const w of LIST) BY_ID.set(w.id, w)
const EVO_RAW: Record<string, string[]> = TOWER_WEAPONS.EVO_DESCS

/** W.levels 的 Lv10/20/30 描述（≈ formatArsenalEvos） */
function formatArsenalEvos(W: ArsenalWeapon): string[] {
  const out: string[] = []
  if (!W.levels || typeof W.levels !== 'object') return out
  for (const lv of [10, 20, 30]) {
    const entry = W.levels[lv]
    if (entry != null) {
      let desc = typeof entry === 'object' ? (entry.desc ?? entry.text ?? entry.label ?? '') : String(entry)
      if (desc !== '') {
        if (desc.slice(0, 2) !== 'Lv') desc = `Lv${lv} ${desc}`
        out.push(desc)
      }
    }
  }
  return out
}

export const TowerWeapons = {
  LIST,
  BY_ID,
  /** 爬塔 7 个广告点位（≈ AdService.TOWER_PLACEMENTS；接 233 激励视频时并进 game/ads.ts 的点位表） */
  TOWER_PLACEMENTS: TOWER_WEAPONS.TOWER_PLACEMENTS as Record<string, { id: string; name: string; dailyCap: number; perContract?: number; addSeconds?: number; tower: true }>,

  /** 爬塔武器定义（破城巨锤 → 超级武器模块的 tool；peekOnly 不触发注册表加载） */
  def(id: string | null | undefined, peekOnly?: boolean): any {
    if (typeof id !== 'string' || id === '') return undefined
    const w = BY_ID.get(id)
    if (w) return w
    const m = peekOnly ? TowerArsenal.peek(id) : TowerArsenal.get(id)
    return m ? m.tool : undefined
  },

  getModule(id: string): ArsenalWeapon | undefined {
    return TowerArsenal.get(id)
  },

  /** 破城巨锤硬度档：1 段 5，2 / 3 段 6 */
  hammerPower(starterStage: number): number {
    return (starterStage ?? 1) >= 2 ? 6 : 5
  },

  /** 破城巨锤按等级：冲击波间隔（Lv20 起每 2 锤）、范围（Lv10 起 ×1.5）、震裂区（Lv30） */
  hammerEvo(lv: number): HammerEvo {
    lv = lv ?? 1
    return {
      shockEvery: lv >= 20 ? 2 : 3,
      shockRadiusMul: lv >= 10 ? 1.5 : 1.0,
      hasQuakeZone: lv >= 30,
      quakeSec: 3.0,
      quakeInterval: 0.5,
    }
  },

  /** 整备 / 图鉴用 Lv10/20/30 强化描述（原表没有的按武器模块 levels 现拼，同原版 __index 回退） */
  evoDescs(id: string): string[] | undefined {
    if (EVO_RAW[id]) return EVO_RAW[id]
    const w = TowerArsenal.get(id)
    if (!w) return undefined
    return formatArsenalEvos(w)
  },

  /** 全部已实装超级武器元数据（不含破城巨锤；M2 三把 + 注册表，按解锁层升序） */
  superWeaponMetas(): WeaponMetaDef[] {
    const list: { meta: any; order: number }[] = []
    const seen = new Set<string>()
    TowerTune.M2_SUPER_IDS.forEach((sid, i) => {
      const meta = TowerTune.weaponMeta(sid)
      if (meta) {
        seen.add(sid)
        list.push({ meta, order: i + 1 })
      }
    })
    TowerArsenal.all().forEach((w, i) => {
      if (w.id !== 'tower_hammer' && !seen.has(w.id) && w._meta) {
        seen.add(w.id)
        list.push({ meta: w._meta, order: 100 + i + 1 })
      }
    })
    list.sort((a, b) => {
      const fa = a.meta.unlockFloor ?? 999, fb = b.meta.unlockFloor ?? 999
      if (fa !== fb) return fa - fb
      return a.order - b.order
    })
    return list.map(e => e.meta)
  },

  /** 大招冷却（蓝焰炮 Lv20 −30%；注册表武器优先用模块的 SkillCooldown / levels 的 skillCd / skillCdMul） */
  skillCooldown(tool: any, weaponLv?: number | null): number {
    if (!tool || !tool.skill) return 0.0
    const lv = weaponLv ?? 1
    const w = TowerArsenal.get(tool.id)
    if (w) {
      if (typeof w.SkillCooldown === 'function') return w.SkillCooldown(lv)
      let cd = (w.skill && w.skill.cd) ?? tool.skill.cd ?? 10.0
      if (w.levels && typeof w.levels === 'object') {
        for (const tlv of [10, 20, 30]) {
          const ev = w.levels[tlv]
          if (lv >= tlv && ev && typeof ev === 'object') {
            if (ev.skillCd != null) cd = ev.skillCd
            if (ev.skillCdMul != null) cd = cd * ev.skillCdMul
          }
        }
      }
      return cd
    }
    let cd = tool.skill.cd ?? tool.ultimateCd ?? 10.0
    if (tool.id === 'ad_plasma' && lv >= 20) cd = cd * 0.7
    return cd
  },
}

/**
 * ≈ 原版 State.ToolDef 的完整查法：合同工具表（Config.Tools）→ 破城巨锤 → 超级武器注册表。
 * towerOn = false 时同原版只「偷看」已加载的武器模块（不触发加载）。
 */
export function towerToolDef(id: string | null | undefined, towerOn = true): any {
  if (typeof id !== 'string' || id === '') return undefined
  const t = configToolDef(id)
  if (t) return t
  return TowerWeapons.def(id, !towerOn)
}
