// ≈ Game/Buffs.lua：限时道具（方案 4.3）。开箱掉的发光气泡捡到才生效；同类叠加只延长（封顶 180 秒，看过广告的 300 秒），不同类同时生效。
// 每帧倒计时（和工期一样，弹窗 / 合同板打开时暂停）；结算、放弃、换单时清空；中途存档带着走。
// 这里只管「有没有、还剩多久」，效果由各系统查：
//   加速卡 移速 / 出手速度 ×1.3 · 力量增幅 伤害 ×2 · 无视承重 手持工具不吃承重减伤不降档 · 双倍碎渣 粉碎机售价 ×2
//   强力磁吸 8 米内碎渣自动吸 · 免耗材 电费油费炸药全免 · 加时沙漏 工期 +60 秒（立即）· 暴击卡 粉碎机暴击率 ×2

export interface BuffDef {
  id: string
  name: string
  /** 界面占位图标（字符；正式图标由界面按 id 对应） */
  icon: string
  /** 气泡 / 图标颜色 0–1 */
  color: [number, number, number]
  /** 基础时长（秒）；铁皮工具箱 / 保险柜开出的就是这个时长 */
  base: number
  /** 立即生效（加时沙漏） */
  instant?: boolean
  desc: string
  /** 道具表里的顺序（1 起，照原版） */
  order?: number
}

/** 一类道具的倒计时 */
export interface BuffState {
  id: string
  remain: number
  /** 倒计时圈的满格（叠加后取最大） */
  total: number
  /** 这一类看过广告（封顶 300） */
  ad: boolean
}

// 原版 Buffs.lua 第 19–28 行（写死在代码里的表，照抄）
export const BUFF_DEFS: BuffDef[] = [
  { id: 'speed', name: '加速卡', icon: '⚡', color: [0.35, 0.85, 1.0], base: 30, desc: '移速 +30%，出手速度 +30%' },
  { id: 'power', name: '力量增幅', icon: '✊', color: [1.0, 0.36, 0.25], base: 30, desc: '全部工具伤害 ×2' },
  { id: 'noload', name: '无视承重', icon: '▲', color: [0.75, 0.55, 1.0], base: 30, desc: '手持工具不吃承重减伤、不降档' },
  { id: 'double', name: '双倍碎渣', icon: '×2', color: [1.0, 0.82, 0.2], base: 45, desc: '粉碎机售价 ×2' },
  { id: 'magnet', name: '强力磁吸', icon: '◎', color: [0.3, 1.0, 0.55], base: 30, desc: '8 米内碎渣自动吸进渣土袋' },
  { id: 'free', name: '免耗材', icon: '⛽', color: [0.55, 1.0, 0.9], base: 60, desc: '电费、油费、炸药全免' },
  { id: 'hourglass', name: '加时沙漏', icon: '⌛', color: [1.0, 0.95, 0.75], base: 60, instant: true, desc: '工期 +60 秒（立即生效）' },
  { id: 'crit', name: '暴击卡', icon: '✦', color: [1.0, 0.5, 0.85], base: 45, desc: '粉碎机暴击率 ×2' },
]
export const BUFF_BY_ID: Record<string, BuffDef> = {}
BUFF_DEFS.forEach((d, i) => {
  BUFF_BY_ID[d.id] = d
  d.order = i + 1
})

let active_: Record<string, BuffState> = {}

export const Buffs = {
  DEFS: BUFF_DEFS,
  BY_ID: BUFF_BY_ID,
  /** 同类叠加封顶（秒） */
  CAP: 180,
  /** 看过广告（时长 ×3）的封顶 */
  CAP_AD: 300,
  MOVE_MUL: 1.3,
  SWING_MUL: 1.3,
  DMG_MUL: 2.0,
  PRICE_MUL: 2.0,
  CRIT_MUL: 2.0,
  MAGNET_R: 8.0,

  /** 立即生效类（加时沙漏）的回调：(id, 秒数)；集成层接成「工期 +秒」 */
  onInstant: null as ((id: string, seconds: number) => void) | null,

  def(id: string): BuffDef | undefined {
    return BUFF_BY_ID[id]
  },

  /** 加一个道具；同类只延长（封顶），返回实际加上的秒数。ad = 看过广告（时长 ×3），这一类封顶放宽到 300 秒 */
  add(id: string, seconds: number, ad?: boolean): number {
    const def = BUFF_BY_ID[id]
    if (!def || !seconds || seconds <= 0) return 0
    if (def.instant) {
      if (Buffs.onInstant) Buffs.onInstant(id, seconds)
      return seconds
    }
    let b = active_[id]
    if (!b) {
      b = { id, remain: 0.0, total: 0.0, ad: false }
      active_[id] = b
    }
    if (ad) b.ad = true
    const cap = b.ad ? Buffs.CAP_AD : Buffs.CAP
    const before = b.remain
    b.remain = Math.min(cap, b.remain + seconds)
    if (b.remain > b.total) b.total = b.remain
    return b.remain - before
  },

  active(id: string): boolean {
    const b = active_[id]
    return b !== undefined && b.remain > 0
  },

  remain(id: string): number {
    const b = active_[id]
    return b ? b.remain : 0.0
  },

  /** 每帧倒计时 */
  tick(dt: number) {
    for (const id of Object.keys(active_)) {
      const b = active_[id]
      b.remain -= dt
      if (b.remain <= 0) delete active_[id]
    }
  },

  /** 结算 / 放弃 / 换单：全部清空 */
  clear() {
    active_ = {}
  },

  count(): number {
    return Object.keys(active_).length
  },

  /** 给界面：{ id, name, icon, remain, total }，按道具表顺序 */
  list(): { id: string; name: string; icon: string; remain: number; total: number }[] {
    const out: { id: string; name: string; icon: string; remain: number; total: number }[] = []
    for (const d of BUFF_DEFS) {
      const b = active_[d.id]
      if (b && b.remain > 0) out.push({ id: d.id, name: d.name, icon: d.icon, remain: b.remain, total: b.total })
    }
    return out
  },

  // ------------------------------------------------------------------ 效果（各系统查）
  moveMul(): number { return Buffs.active('speed') ? Buffs.MOVE_MUL : 1.0 },
  swingMul(): number { return Buffs.active('speed') ? Buffs.SWING_MUL : 1.0 },
  damageMul(): number { return Buffs.active('power') ? Buffs.DMG_MUL : 1.0 },
  ignoreLoad(): boolean { return Buffs.active('noload') },
  priceMul(): number { return Buffs.active('double') ? Buffs.PRICE_MUL : 1.0 },
  critMul(): number { return Buffs.active('crit') ? Buffs.CRIT_MUL : 1.0 },
  /** 自动吸附半径（0 = 没有这个道具） */
  magnetRange(): number { return Buffs.active('magnet') ? Buffs.MAGNET_R : 0.0 },
  freeUpkeep(): boolean { return Buffs.active('free') },

  // ------------------------------------------------------------------ 中途存档
  snapshot(): { id: string; remain: number; total: number; ad: boolean }[] {
    const t: { id: string; remain: number; total: number; ad: boolean }[] = []
    for (const id of Object.keys(active_)) {
      const b = active_[id]
      if (b.remain > 0) t.push({ id, remain: b.remain, total: b.total, ad: b.ad })
    }
    return t
  },

  restore(t: any) {
    active_ = {}
    if (!Array.isArray(t)) return
    for (const e of t) {
      if (e && typeof e === 'object' && typeof e.id === 'string' && BUFF_BY_ID[e.id] && !BUFF_BY_ID[e.id].instant) {
        let remain = typeof e.remain === 'number' ? e.remain : 0
        if (remain > 0) {
          const cap = e.ad ? Buffs.CAP_AD : Buffs.CAP
          remain = Math.min(cap, remain)
          const total = typeof e.total === 'number' ? e.total : remain
          active_[e.id] = { id: e.id, remain, total: Math.max(remain, total), ad: e.ad === true }
        }
      }
    }
  },
}
