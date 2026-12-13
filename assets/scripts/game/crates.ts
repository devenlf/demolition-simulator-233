// ≈ Game/Crates.lua 的规则部分（不建节点）：楼内开箱（方案 4.1 / 4.2）——木箱、铁皮工具箱、保险柜、金色军火箱。
//   · 箱子是一种特殊的可砸道具：砸碎 = 开箱；楼板没了摔下去、被塌下来的楼块 / 爆炸砸到也算开箱。道具节点、外观、动画由集成层做
//     （Crates.ui 的 spawn / remove / dropFx …），这里管：每栋楼摆几个、摆哪（findSpots 读墙的格子）、开出什么、气泡 / 待领武器 /
//     加倍卡片的状态机、试用计时、中途存档。
//   · 摆放跟着楼走，确定性随机（同一单同一栋每次摆的一样）：第 1–20 单接单时摆好；第 21 单起大地块楼激活成格子楼时摆（onSlotActive）。
//   · 奖励：金币当场给；限时道具先变成发光气泡（走过去 / 对准就捡）；金色箱是一把本单试用武器，要看视频领
//     （233 版：有永久免广告卡就不放视频直接领，见 ads.ts）。
//   · 金币每一局都给，进本单资金（plan.cash；首页背景楼、自由拆重盖的楼不给——不给时木箱的金币换成短道具、保险柜只给道具）。
//   · 金色箱：第 2 单起（GOLD_FROM），每单 min(1, 0.60 + 0.25 × 连续没出现的单数)；内容从「本段之后 1–2 段的工具（含神装）、本单没买的」里抽，
//     神装在候选里时总权重 40%；本单试用；开出后 5 分钟领取窗口；广告不可用 / 无填充 → 力量增幅 60 秒 + 价款 3% 金币。
// 下标：格子 0 基（x + nx*(y + ny*z)），原版 1 基。
import { ContractDef, TOOLS, ToolDef, CFG } from './config-fn'
import { AdService, PLACEMENTS } from './ads'
import { Buffs } from './buffs'
import { Contract } from './contract'
import { formatNum, hooks, Vec3 } from './hooks'
import { Run } from './run'
import { State } from './state'
import { Records } from './records'

// ============================================================================ 常量（原版 Crates.lua 第 36–78 行）
export const OFFER_SEC = 300 // 金色箱领取窗口
export const BOOST_SEC = 20 // 「看视频加倍」卡片停留
export const PEND_SEC = 300 // 加倍卡片没看：留进「待领」，5 分钟内还能看视频补领（原版 0d4b045）
export const GOLD_FROM = 2 // 第几单起可能出金色箱（第 1 单新手单不出）
export const GOLD_BASE = 0.6 // 金色箱基础出现概率
export const GOLD_STEP = 0.25 // 每连续一单没出，概率再加这么多（60% → 85% → 100%）
export const GOD_WEIGHT = 0.4 // 神装在候选里时的总权重
export const FALLBACK_BUFF = { id: 'power', seconds: 60 }
export const FALLBACK_PAY = 0.03 // 广告不可用时的替代金币：价款 3%
export const PICK_R = 1.5 // 走到多近自动捡气泡（米，水平）
export const AIM_R = 10.0 // 对准多远能捡
export const WOOD_SEC = 20

// Synty.lua 第 18 行：房间种类
export const K_OUT = 0, K_AIR = 1, K_SHALLOW = 2, K_OPEN = 3, K_PATH = 4

export interface CrateType {
  label: string
  /** 打开要的硬度（工具 power ≥ 它） */
  power: number
  hp: number
  /** 宽 x、高 y、深 z（米） */
  size: [number, number, number]
  /** 头顶小标记的颜色 */
  marker: [number, number, number]
  /** 硬度不够也能撬的工具 → 伤害倍率 */
  pry?: Record<string, number>
  /** 打不开时的提示 */
  need: string
}

export const CRATE_TYPES: Record<string, CrateType> = {
  wood: { label: '木箱', power: 1, hp: 2.0, size: [0.62, 0.52, 0.52], marker: [1.0, 0.78, 0.45], need: '' },
  toolbox: {
    label: '铁皮工具箱', power: 3, hp: 5.0, size: [0.78, 0.44, 0.42], marker: [1.0, 0.25, 0.18],
    need: '要「大锤」以上（硬度 3）',
  },
  safe: {
    label: '保险柜', power: 4, hp: 8.0, size: [0.66, 0.86, 0.62], marker: [0.75, 0.85, 1.0],
    pry: { crowbar: CFG.WEAK_MUL * 3.0 }, need: '要「电锤」以上（硬度 4），撬棍能慢慢撬',
  },
  gold: { label: '金色军火箱', power: 1, hp: 3.0, size: [0.95, 0.62, 0.62], marker: [1.0, 0.86, 0.25], need: '' },
}
export const CRATE_ORDER = ['gold', 'safe', 'toolbox', 'wood']

/** 开出来的道具（权重）：木箱是 20 秒短道具（不出加时沙漏）；铁皮工具箱 / 保险柜按道具的基础时长 */
export const POOL_WOOD: [string, number][] = [['speed', 3], ['power', 3], ['noload', 2], ['double', 2], ['magnet', 3], ['crit', 2], ['free', 1]]
export const POOL_BIG: [string, number][] = [['speed', 2], ['power', 3], ['noload', 2], ['double', 2], ['magnet', 2], ['free', 2], ['hourglass', 2], ['crit', 2]]

// ============================================================================ 确定性随机
/** Park–Miller（和 Interior 一样），返回 [0,1) */
export function rng(seed: number): () => number {
  let s = ((seed % 2147483647) + 2147483647) % 2147483647 // Lua 的 % 是向下取整的模（负数也得正）
  if (s <= 0) s += 2147483646
  return () => {
    s = (s * 48271) % 2147483647 // s < 2^31，乘积 < 2^47，double 精确
    return s / 2147483647
  }
}

/** djb2 字符串哈希（按 UTF-8 字节，& 0x7fffffff） */
export function strHash(str: string): number {
  let h = 5381
  const bytes = utf8(str)
  for (let i = 0; i < bytes.length; i++) h = (h * 33 + bytes[i]) % 0x80000000 // == & 0x7fffffff（h 非负）
  return h
}

function utf8(s: string): number[] {
  const out: number[] = []
  for (let i = 0; i < s.length; i++) {
    let c = s.charCodeAt(i)
    if (c >= 0xd800 && c <= 0xdbff && i + 1 < s.length) {
      c = 0x10000 + ((c - 0xd800) << 10) + (s.charCodeAt(++i) - 0xdc00)
    }
    if (c < 0x80) out.push(c)
    else if (c < 0x800) out.push(0xc0 | (c >> 6), 0x80 | (c & 63))
    else if (c < 0x10000) out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63))
    else out.push(0xf0 | (c >> 18), 0x80 | ((c >> 12) & 63), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63))
  }
  return out
}

/** x × y 的低 31 位（Lua 整数乘法是 64 位，最后只留 & 0x7fffffff，所以只要低 31 位；拆成 16 位两半保证 double 精确，不用 BigInt） */
function mulLow31(x: number, y: number): number {
  const M31 = 2147483648
  x %= M31
  y %= M31
  const yh = Math.floor(y / 65536), yl = y % 65536
  const p1 = (((x * yh) % M31) * 65536) % M31
  const p2 = (x * yl) % M31
  return (p1 + p2) % M31
}

/** 这一单这一栋的种子：((no × 73856093) ~ (hash × 19349663) ~ 0x5bd1e995) & 0x7fffffff */
export function seedFor(no: number, key: string): number {
  return (mulLow31(no, 73856093) ^ mulLow31(strHash(key), 19349663) ^ 0x5bd1e995) & 0x7fffffff
}

/** 按权重抽：list = [[名字, 权重], ...] */
export function pickWeighted(list: [string, number][], r: () => number): string {
  let total = 0
  for (const e of list) total += e[1]
  let v = r() * total
  for (const e of list) {
    v -= e[1]
    if (v <= 0) return e[0]
  }
  return list[list.length - 1][0]
}

/** 楼的类型（≈ Interior.ThemeFor，原版 Interior.lua 第 127–133 行）：按城市包模型名 */
export function themeFor(modelName: string): string {
  if (modelName.includes('Shop')) return 'shop'
  if (modelName.includes('Station')) return 'station'
  if (modelName.includes('Office') || modelName.includes('CityHall')) return 'office'
  return 'house'
}

// ============================================================================ 数量 / 奖励 / 金色箱（纯函数）
/** 一栋楼摆几个木箱、几个铁皮工具箱：按体积（0.25 米格为 1）、类型、第几单；返回 [木箱, 工具箱] */
export function countsFor(vol: number, theme: string, no: number, r: () => number): [number, number] {
  let wood = 2 + Math.floor(Math.log2(Math.max(1, vol / 3000)))
  if (theme === 'house' && r() < 0.5) wood += 1
  wood = Math.max(2, Math.min(6, wood))
  let tb = 0
  const roll = r()
  if (no >= 3) {
    tb = vol >= 24000 ? 2 : vol >= 6000 ? 1 : 0
    if (theme !== 'house') tb += 1
    if (roll < 0.3) tb -= 1
    tb = Math.max(0, Math.min(2, tb))
  }
  return [wood, tb]
}

export interface CrateReward { coins: number; buff?: string; seconds: number }

/** 爬塔「宝箱运气」技能：主楼多摆木箱 ceil(lv/2)、工具箱 floor(lv/2)（原版 2bf27d7 Crates.ApplyLuck） */
export function applyLuck(wood: number, tb: number, luckLv: number): [number, number] {
  const lv = Math.max(0, Math.floor(luckLv || 0))
  if (lv <= 0) return [wood, tb]
  return [wood + Math.ceil(lv / 2), tb + Math.floor(lv / 2)]
}

/**
 * 开一个箱子掷出来的东西。原版 2bf27d7 加了爬塔两项（合同模式不传 = 和原来一样）：
 * luckLv 宝箱运气（木箱出金币概率每级 −5%、好道具权重每级 +5%、保险柜出道具 +5%）；tower 爬塔里不出 double / crit / magnet / free 四种道具
 */
export function rollReward(t: string, r: () => number, ctx: { bpay: number; pay: number; cash: boolean; luckLv?: number; tower?: boolean }): CrateReward {
  const out: CrateReward = { coins: 0, buff: undefined, seconds: 0 }
  const luckLv = Math.max(0, Math.floor(ctx.luckLv || 0))
  const pickPool = (pool: [string, number][]): string => {
    if (luckLv <= 0 && !ctx.tower) return pickWeighted(pool, r)
    let list: [string, number][] = []
    const good: Record<string, boolean> = { power: true, speed: true, noload: true, hourglass: true }
    for (const e of pool) {
      const id = e[0]
      let w = e[1]
      if (!(ctx.tower && (id === 'double' || id === 'crit' || id === 'magnet' || id === 'free'))) {
        if (luckLv > 0 && good[id]) w = w * (1.0 + 0.05 * luckLv)
        list.push([id, w])
      }
    }
    if (list.length === 0) list = pool
    return pickWeighted(list, r)
  }
  if (t === 'wood') {
    const u = r()
    const coinCut = Math.max(0.15, 0.70 - 0.05 * luckLv)
    if (u < coinCut && ctx.cash) {
      out.coins = Math.max(1, Math.floor(ctx.bpay * (0.005 + 0.005 * r()) + 0.5))
    } else {
      // 30% 短道具；这单不给现金时，本来出金币的也换成短道具
      out.buff = pickPool(POOL_WOOD)
      out.seconds = WOOD_SEC
    }
  } else if (t === 'toolbox') {
    out.buff = pickPool(POOL_BIG)
    out.seconds = (Buffs.def(out.buff) || { base: 30 }).base
    const u = r()
    if (ctx.cash) out.coins = Math.max(1, Math.floor(ctx.bpay * (0.002 + 0.002 * u) + 0.5))
  } else if (t === 'safe') {
    const u = r()
    if (ctx.cash) out.coins = Math.max(1, Math.floor(ctx.pay * (0.05 + 0.03 * u) + 0.5))
    const b = r()
    const itemProb = Math.min(1.0, 0.50 + 0.05 * luckLv)
    if (b < itemProb || !ctx.cash) {
      out.buff = pickPool(POOL_BIG)
      out.seconds = (Buffs.def(out.buff) || { base: 30 }).base
    }
  }
  return out
}

/** 金色箱这单出不出：[出不出, 概率] */
export function rollGold(no: number, miss: number, r: () => number): [boolean, number] {
  if (no < GOLD_FROM) return [false, 0.0]
  const p = Math.min(1.0, GOLD_BASE + GOLD_STEP * Math.max(0, miss))
  return [r() < p, p]
}

/** 玩家拥有的最高档（不算炸药） */
export function maxOwnedGrade(): number {
  let g = 1
  for (const t of TOOLS) if (State.owned[t.id] && !t.blastOnly) g = Math.max(g, t.grade || 1)
  return g
}

/** 金色箱的候选：本段之后 1–2 段才出现的工具（Run.goldPool），本单没买的；神装在候选里时总权重 40%（其余平分 60%） */
export function goldCandidates(): { id: string; w: number }[] {
  const list: ToolDef[] = []
  for (const id of Run.goldPool()) {
    const t = State.toolDef(id)
    if (t && !t.blastOnly && !State.owned[id]) list.push(t)
  }
  let gods = 0, others = 0
  for (const t of list) {
    if ((t.grade || 1) >= 4) gods++
    else others++
  }
  return list.map(t => {
    let w: number
    if (gods > 0 && others > 0) w = (t.grade || 1) >= 4 ? GOD_WEIGHT / gods : (1 - GOD_WEIGHT) / others
    else w = 1 / list.length
    return { id: t.id, w }
  })
}

export function pickGold(cands: { id: string; w: number }[], r: () => number): string | undefined {
  if (cands.length === 0) return undefined
  let v = r()
  for (const c of cands) {
    v -= c.w
    if (v <= 0) return c.id
  }
  return cands[cands.length - 1].id
}

// ============================================================================ 找位置
/** findSpots 读墙用的格子接口（集成层用 wall.ts 的墙包一层） */
export interface SpotGrid {
  nx: number
  ny: number
  nz: number
  /** 格边长（米） */
  cell: number
  /** 墙的世界原点 */
  ox: number
  oy: number
  oz: number
  /** 蓝图格子是不是实心（0 基下标 x + nx*(y + ny*z)；原版 byte(cellb, i) >= 4）。只看蓝图，不看当前破损 */
  solidAt(i: number): boolean
  /** 房间种类（K_OUT / K_AIR / K_SHALLOW / K_OPEN / K_PATH）；没有房间数据就不给 */
  kindAt?: (i: number) => number
  /** 种类数据里有没有 K_AIR（不给就扫一遍算）；一格都没有 = 敞开构筑物，按没有房间数据处理 */
  hasAirKind?: boolean
  /** 楼梯连通的楼层（原版 w.skin.served）；有数据时只往这些层摆 */
  served?: number[]
  /** 世界 AABB 里有没有活着的道具（avoidProps 时用；原版查 Props.list） */
  propOverlaps?: (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number) => boolean
}

/** 一个要摆的箱子：policy any 随便 / upper 上层优先 / core 中间优先；fixed 指定格子 [x, z] */
export interface CrateWant { type: string; policy: 'any' | 'upper' | 'core'; fixed?: [number, number] }

/** 找到的位置（世界米）：y 是脚下地面，cy 是格子层号 */
export interface CrateSpot { type: string; yaw: number; x: number; y: number; z: number; cy: number }

export interface CrateRegion { name?: string; x0: number; x1: number; z0?: number; z1?: number }

// 指定格子（原保险箱位置）放不下时，在旁边挪一两格再试（原版第 470 行）
const FIXED_OFF: [number, number][] = [[0, 0], [1, 0], [0, -1], [1, -1], [-1, 0], [0, 1], [-1, -1], [1, 1], [2, -1], [0, -2]]

/**
 * 在一栋楼里给一串箱子找位置（确定性：只看蓝图格子和房间数据，不看当前破损）。
 * 返回和 want 一一对应的位置（找不到的是 false）。r 的调用顺序和原版完全一致（对拍）。
 */
export function findSpots(w: SpotGrid, r: () => number, want: CrateWant[], opts?: { region?: CrateRegion; avoidProps?: boolean }): (CrateSpot | false)[] {
  opts = opts || {}
  const { nx, ny, nz } = w
  const c = w.cell
  let K = w.kindAt
  if (K) {
    let hasAir = w.hasAirKind
    if (hasAir === undefined) {
      hasAir = false
      const n = nx * ny * nz
      for (let i = 0; i < n; i++) if (K(i) === K_AIR) { hasAir = true; break }
    }
    if (!hasAir) K = undefined
  }
  const head = Math.max(3, Math.ceil(1.9 / c))
  const coverN = Math.ceil(8.0 / c)
  let rx0 = 1, rx1 = nx - 2, rz0 = 1, rz1 = nz - 2
  const rg = opts.region
  if (rg) {
    rx0 = Math.max(rx0, rg.x0)
    rx1 = Math.min(rx1, rg.x1)
    rz0 = Math.max(rz0, rg.z0 ?? 0)
    rz1 = Math.min(rz1, rg.z1 ?? nz - 1)
  }
  if (rx1 < rx0 || rz1 < rz0) return want.map(() => false as const)
  const idx = (x: number, y: number, z: number) => x + nx * (y + ny * z)
  const solid = (x: number, y: number, z: number) => {
    if (x < 0 || y < 0 || z < 0 || x >= nx || y >= ny || z >= nz) return false
    return w.solidAt(idx(x, y, z))
  }
  const air = (x: number, y: number, z: number) => {
    if (x < 0 || y < 0 || z < 0 || x >= nx || y >= ny || z >= nz) return false
    const i = idx(x, y, z)
    if (w.solidAt(i)) return false
    if (K) return K(i) === K_AIR
    return true
  }
  const covered = (x: number, y: number, z: number) => {
    for (let yy = y + head; yy <= Math.min(ny - 1, y + coverN); yy++) if (solid(x, yy, z)) return true
    return false
  }
  const served = w.served
  const hasServed = served != null && served.length > 0
  const reachable = (y: number, lowest: number) => {
    if (!hasServed || y === lowest) return true
    for (const s of served!) if (Math.abs(y - s) <= 1) return true
    return false
  }
  const colCache = new Map<number, number[]>()
  const floorsAt = (x: number, z: number): number[] => {
    const key = x + 4096 * z
    let l = colCache.get(key)
    if (l) return l
    l = []
    for (let y = 0; y <= ny - head; y++) {
      if (air(x, y, z) && (y === 0 || solid(x, y - 1, z))) {
        let ok = true
        for (let yy = y + 1; yy <= y + head - 1; yy++) {
          if (!air(x, yy, z)) { ok = false; break }
        }
        if (ok && (K || covered(x, y, z))) l.push(y)
      }
    }
    colCache.set(key, l)
    return l
  }
  const used = new Set<number>()
  const ukey = (x: number, y: number, z: number) => x + 4096 * (z + 4096 * y)
  /** 以 (x0, z0) 为一角的 fx × fz 块在 y 层能不能放 */
  const fits = (x0: number, z0: number, y: number, fx: number, fz: number, hc: number) => {
    for (let z = z0; z <= z0 + fz - 1; z++) {
      for (let x = x0; x <= x0 + fx - 1; x++) {
        if (x < 0 || z < 0 || x >= nx || z >= nz) return false
        if (used.has(ukey(x, y, z))) return false
        if (!(y === 0 || solid(x, y - 1, z))) return false
        for (let yy = y; yy <= y + hc - 1; yy++) if (!air(x, yy, z)) return false
      }
    }
    if (K) {
      // 门洞、楼梯口旁边一圈不摆（别堵路）
      for (let z = z0 - 1; z <= z0 + fz; z++) {
        for (let x = x0 - 1; x <= x0 + fx; x++) {
          if (x >= 0 && z >= 0 && x < nx && z < nz) {
            const k = K(idx(x, y, z))
            if (k === K_OPEN || k === K_PATH) return false
          }
        }
      }
    }
    if (opts!.avoidProps && w.propOverlaps) {
      const wx0 = w.ox + x0 * c - 0.1, wz0 = w.oz + z0 * c - 0.1
      const wx1 = w.ox + (x0 + fx) * c + 0.1, wz1 = w.oz + (z0 + fz) * c + 0.1
      const wy0 = w.oy + y * c, wy1 = w.oy + (y + hc) * c
      if (w.propOverlaps(wx0, wy0, wz0, wx1, wy1, wz1)) return false
    }
    return true
  }
  const out: (CrateSpot | false)[] = []
  for (let wi = 0; wi < want.length; wi++) {
    const wt = want[wi]
    const T = CRATE_TYPES[wt.type]
    const yaw = Math.floor(r() * 4) * 90
    let sx = T.size[0], sz = T.size[2]
    if (yaw % 180 !== 0) { const t = sx; sx = sz; sz = t }
    const fx = Math.max(1, Math.ceil(sx / c)), fz = Math.max(1, Math.ceil(sz / c))
    const hc = Math.max(1, Math.ceil((T.size[1] + 0.35) / c))
    let found = false
    let policies: string[] = [wt.policy]
    if (wt.policy === 'upper') policies = ['upper', 'core', 'any']
    else if (wt.policy === 'core') policies = ['core', 'any']
    if (wt.fixed) policies.unshift('fixed')
    for (const pol of policies) {
      const tries = pol === 'fixed' ? FIXED_OFF.length : pol === 'core' ? 60 : 90
      for (let k = 1; k <= tries; k++) {
        let x: number, z: number
        if (pol === 'fixed') {
          const f = wt.fixed!
          x = f[0] + FIXED_OFF[k - 1][0]
          z = f[1] + FIXED_OFF[k - 1][1]
        } else if (pol === 'core') {
          const spread = 0.12 + 0.02 * k
          x = Math.floor((rx0 + rx1) * 0.5 + (r() - 0.5) * (rx1 - rx0) * spread * 2 + 0.5)
          z = Math.floor((rz0 + rz1) * 0.5 + (r() - 0.5) * (rz1 - rz0) * spread * 2 + 0.5)
        } else {
          x = rx0 + Math.floor(r() * (rx1 - rx0 + 1))
          z = rz0 + Math.floor(r() * (rz1 - rz0 + 1))
        }
        x = Math.max(rx0, Math.min(rx1, x))
        z = Math.max(rz0, Math.min(rz1, z))
        const fl = floorsAt(x, z)
        const pick = r()
        if (fl.length > 0) {
          const lowest = fl[0]
          const cand: number[] = []
          for (const y of fl) {
            if (pol === 'core' || pol === 'fixed') {
              if (y === lowest) cand.push(y)
            } else if (reachable(y, lowest)) {
              if (pol !== 'upper' || (y > 0 && y >= ny * 0.45)) cand.push(y)
            }
          }
          if (cand.length > 0) {
            const y = cand[Math.floor(pick * cand.length)]
            const x0 = x - Math.floor((fx - 1) / 2)
            const z0 = z - Math.floor((fz - 1) / 2)
            if (fits(x0, z0, y, fx, fz, hc)) {
              for (let zz = z0 - 1; zz <= z0 + fz; zz++) {
                for (let xx = x0 - 1; xx <= x0 + fx; xx++) used.add(ukey(xx, y, zz))
              }
              out[wi] = {
                type: wt.type, yaw, y: w.oy + y * c, cy: y,
                x: w.ox + (x0 + fx * 0.5) * c, z: w.oz + (z0 + fz * 0.5) * c,
              }
              found = true
              break
            }
          }
        }
      }
      if (found) break
    }
    if (!found) out[wi] = false
  }
  return out
}

// ============================================================================ 状态
/** 第 1–20 单场地上的一栋楼（集成层用 wall.ts 的墙和 Site 的数据填） */
export interface CrateWall {
  protected?: boolean
  /** 属于大地块（按栋激活的楼另走 slots） */
  district?: boolean
  total: number
  vol?: number
  nz: number
  label?: string
  hasStairs?: boolean
  skin?: { name?: string; regions?: CrateRegion[]; served?: number[] }
  /** findSpots 读的格子 */
  grid: SpotGrid
}

/** 第 21 单起大地块的一个楼位（District 的 slot） */
export interface CrateSlot {
  id: number
  def: { keep?: boolean; contract?: boolean; main?: boolean }
  origin: { y: number }
  cells: number
  vol?: number
  model?: string
}

export interface CrateBuilding {
  key: string
  vol: number
  /** 本栋价款（合同价款 × 本栋体积占比） */
  bpay: number
  theme: string
  main: boolean
  region?: CrateRegion
  wallIndex?: number
  slotId?: number
  wood: number
  toolbox: number
  safes: number
  gold: boolean
}

export interface CratePlan {
  id: string
  no: number
  pay: number
  cash: boolean
  gold?: string
  goldProb: number
  goldB?: string
  /** 有没有参与金色箱掷骰（GOLD_FROM 单起、有候选） */
  rolled: boolean
  /** 保底计数已落账（开工时） */
  counted?: boolean
  buildings: Record<string, CrateBuilding>
  order: string[]
  totalVol: number
  safeSpots?: [number, number][]
  /** 爬塔层（原版 2bf27d7）：钱进塔钱包、统计进塔存档、不出金色箱、找不到位置时在楼前排一排 */
  tower?: boolean
  noGold?: boolean
  /** 爬塔「宝箱运气」等级 */
  luckLv?: number
}

/** 场上一个箱子（prop = 集成层的道具句柄） */
export interface CrateInst {
  key: string
  type: string
  bkey: string
  bpay: number
  /** 金色箱里的武器 */
  tool?: string
  spot: { x: number; y: number; z: number; yaw: number }
  wallIndex?: number
  slotId?: number
  prop?: any
  checkT: number
}

export interface CrateBubble {
  id: number
  kind: 'buff' | 'weapon'
  buff?: string
  seconds: number
  ad: boolean
  tool?: string
  x: number
  y: number
  z: number
  t: number
  /** 集成层挂的节点 */
  node?: any
}

/** 开箱弹窗（金色箱领武器）要显示的东西 */
export interface OfferInfo {
  tool: string
  name: string
  tierName: string
  remain: number
  total: number
  /** 这单还能看几次（免费领的时候 undefined） */
  adRemain?: number
  adTotal?: number
  /** 按钮文字（免费领时有：训练场 / 免广告卡） */
  watchText?: string
  /** 免费领的原因 */
  free?: 'training' | 'ad_free'
  desc: string
}

export interface BoostInfo { title: string; button: string; remain?: number; total?: number; free?: boolean }

/**
 * 右上「待领」的一条（≈ 原版 0d4b045 Crates.lua pendingEntries）：金色箱武器（key = gold）+ 没看的开箱加倍（key = b<seq>）；
 * icon = 图标名（tool_<id> / icon_coin / 道具的 ui_ 图标）或一个字符（道具字形）
 */
export interface PendingEntry {
  key: string
  id: string
  name: string
  title: string
  desc: string
  icon: string
  remain: number
  total: number
  /** 这条由免广告卡直接领（233 版：金色箱 / 开箱加倍有卡不放视频） */
  free?: boolean
}

/** 没看的开箱加倍（卡片 20 秒到了 / 点了「不用」/ 又开出新的顶掉）：5 分钟内在右上「待领」里补领 */
interface PendBoost {
  seq: number
  kind: 'time' | 'coins'
  type: string
  bubble: CrateBubble | null
  buff?: string
  seconds: number
  coins: number
  remain: number
  total: number
}

/** 道具箱的外观 / 界面出口（集成层实现；默认空） */
export interface CratesUi {
  /** 摆一个箱子（建道具 + 外观，把句柄放进 c.prop）；放不下返回 false */
  spawn(c: CrateInst): boolean
  /** 合同结束：收掉没开的箱子 */
  remove(c: CrateInst): void
  /** 开箱后收掉外观（标记、光晕、金星） */
  dropFx(c: CrateInst): void
  spawnBubble(b: CrateBubble): void
  removeBubble(b: CrateBubble): void
  showOffer(info: OfferInfo): void
  hideOffer(): void
  isOfferOpen(): boolean
  setOfferRemain(sec: number): void
  /** 右上「待领」按钮（原版 0d4b045 Hud.SetPending）：按剩余时间排好的待领列表（第一条最快过期）；null 收起 */
  setPending(list: PendingEntry[] | null): void
  /** 待领列表弹窗（原版 CratePanel.ShowPendList / UpdatePendList / HidePendList / IsPendListOpen） */
  showPendList?(list: PendingEntry[]): void
  updatePendList?(list: PendingEntry[]): void
  hidePendList?(): void
  isPendListOpen?(): boolean
  /** 加倍卡片（null 收起） */
  showBoost(info: BoostInfo | null): void
  setBoostLeft(frac: number): void
  /** 限时道具倒计时列表 */
  setBuffs(list: ReturnType<typeof Buffs.list>): void
  setModal(on: boolean): void
  /** 最近一个气泡头顶的名字（原版 Hud.SetWorldLabel(6, …)）；pos 为 null 收起 */
  setBubbleLabel(pos: Vec3 | null, text: string): void
  /** 发试用武器并换上（原版 main 的 grantTrial）；不给就只 State.setTrialTool */
  grantTrial?(id: string): void
  /** 楼塌了摔开时，气泡落到下面能站的地方（原版 opts.ground） */
  ground?(x: number, z: number, yTop: number): number
  /** 箱子脚下还有没有东西托着（原版 supported：查墙的 TopBelow）；不给 = 一直托着 */
  isSupported?(c: CrateInst): boolean
  /** 让箱子的道具碎掉（之后集成层的道具碎裂回调再调 Crates.open(c, false, box)） */
  breakCrate?(c: CrateInst): void
}

const noop = () => {}

let plan_: CratePlan | null = null
let crates_: CrateInst[] = []
let opened_: Record<string, boolean> = {}
let placed_: Record<string, boolean> = {}
let bubbles_: CrateBubble[] = []
let bubbleSeq_ = 0
let offer_: { tool: string; remain: number; total: number } | null = null
let boost_: { kind: 'time' | 'coins'; type: string; bubble: CrateBubble | null; buff?: string; seconds: number; coins: number; remain: number } | null = null
let pend_: PendBoost[] = []
let pendSeq_ = 0
let pendTipShown_ = false
let hintShown_ = false
let hintT_ = -1.0
let checkIdx_ = 0
let trialTool_: string | null = null
let trialT_ = 0.0
let trialCells_ = 0
let lastBuffN_ = -1
let pendingSent_ = false

function contractId(): string {
  return plan_ ? plan_.id : Contract.def ? Contract.def.id : 'free'
}

function toolName(id: string): string {
  const d = State.toolDef(id)
  return d ? d.name : id
}

function giveCoins(amount: number, pos: Vec3 | null, label: string) {
  if (amount <= 0) return
  if (plan_ && plan_.tower && Crates.onTowerCoins) {
    Crates.onTowerCoins(amount) // 原版 2bf27d7：爬塔层的开箱金币进塔钱包
  } else {
    State.addCoins(amount)
    Contract.onEarned(amount)
  }
  hooks.pulseCoins()
  hooks.float(pos, `${label} +${formatNum(amount)}`, 'gold', 24)
  hooks.sfx('coin_ding', { minGap: 0.05 })
}

function removeBubble(b: CrateBubble) {
  Crates.ui.removeBubble(b)
  const i = bubbles_.indexOf(b)
  if (i >= 0) bubbles_.splice(i, 1)
  if (boost_ && boost_.bubble === b) boost_.bubble = null
  for (const e of pend_) if (e.bubble === b) e.bubble = null
}

function clearBubbles() {
  for (const b of bubbles_) Crates.ui.removeBubble(b)
  bubbles_ = []
}

function hideBoost() {
  boost_ = null
  Crates.ui.showBoost(null)
}

/** 右上「待领」按钮：list = 按剩余时间排好的待领（金色箱武器 + 没看的开箱加倍）；空 / null 收起 */
function setPending(list: PendingEntry[] | null) {
  if (list && list.length === 0) list = null
  Crates.ui.setPending(list)
  pendingSent_ = list !== null
}

function pendListOpen(): boolean {
  return Crates.ui.isPendListOpen ? Crates.ui.isPendListOpen() : false
}

function clearPend() {
  pend_ = []
  pendTipShown_ = false
  if (pendListOpen() && Crates.ui.hidePendList) Crates.ui.hidePendList()
}

function clearOffer() {
  offer_ = null
  Crates.ui.hideOffer()
  if (pendingSent_) setPending(null)
}

/** 免费领的原因：训练场 / 免广告卡（233 版）；要看视频返回 undefined */
function freeReason(placement: string): 'training' | 'ad_free' | undefined {
  if (AdService.freeMode) return 'training'
  if (AdService.coveredByCard(placement)) return 'ad_free'
  return undefined
}

/** 广告不可用 / 无填充：力量增幅 60 秒 + 价款 3% 金币 */
function giveFallback(why: string) {
  const plan = plan_
  const fb = FALLBACK_BUFF
  Buffs.add(fb.id, fb.seconds)
  let coins = 0
  if (plan && plan.cash) coins = Math.floor(plan.pay * FALLBACK_PAY + 0.5)
  if (coins > 0) giveCoins(coins, null, '替代奖励')
  // 文案照原版 bbb1d77（≤10 字，本来就不提广告，支持 / 不支持激励视频都用这句）
  hooks.toast(`改发力量增幅${fb.seconds}秒`, 'gold', 3.2)
  AdService.logEvent('crate_reward', { type: 'gold', reward: 'fallback:' + why })
}

/** 开出金色箱（或捡到武器气泡）：弹窗，5 分钟内都能领 */
function startOffer(tool: string) {
  if (!AdService.canShow('crate_weapon')) {
    giveFallback('unavailable')
    return
  }
  offer_ = { tool, remain: OFFER_SEC, total: OFFER_SEC }
  AdService.trackOffer('crate_weapon', contractId())
  Crates.openOffer()
}

/** 铁皮工具箱（道具时长 ×3）/ 保险柜（金币 ×2）开出后的「看视频加倍」 */
function offerBoost(t: string, reward: CrateReward, bubble: CrateBubble | null) {
  if (!AdService.canShow('crate_boost')) return
  if (boost_) {
    // 又开出新的：旧卡片收起，留进待领（原版 0d4b045）
    const old = boost_
    hideBoost()
    parkBoost(old)
  }
  let text: string, button: string
  if (t === 'toolbox' && reward.buff) {
    const d = Buffs.def(reward.buff) || { name: reward.buff }
    text = `开出${d.name}${reward.seconds}秒`   // 文案照原版 bbb1d77（≤10 字）
    button = `时长×3 · ${reward.seconds * 3}秒`
    boost_ = { kind: 'time', type: t, bubble, buff: reward.buff, seconds: reward.seconds, coins: 0, remain: BOOST_SEC }
  } else if (t === 'safe' && reward.coins > 0) {
    text = `开出${formatNum(reward.coins)}金币`
    button = `金币 ×2（再拿 ${formatNum(reward.coins)}）`
    boost_ = { kind: 'coins', type: t, bubble: null, buff: undefined, seconds: 0, coins: reward.coins, remain: BOOST_SEC }
  } else {
    return
  }
  AdService.trackOffer('crate_boost', contractId())
  const free = freeReason('crate_boost') !== undefined
  Crates.ui.showBoost({
    title: text, button, free,
    remain: AdService.remainingThisContract('crate_boost'), total: PLACEMENTS.crate_boost.perContract,
  })
}

// ============================================================================ 开箱加倍：发奖、没看的留进待领（原版 0d4b045）
/** 加倍这一条叫什么（待领列表 / 卡片） */
function boostTitle(e: { kind: 'time' | 'coins'; buff?: string; coins: number }): string {
  if (e.kind === 'time') {
    const d = Buffs.def(e.buff || '') || { name: '道具' }
    return `「${d.name}」时长 ×3`
  }
  return `保险柜金币 ×2（再拿 ${formatNum(e.coins || 0)}）`
}

/** 本单开箱加倍还能看几次（待领条数不超过它） */
function boostLeft(): number {
  if (AdService.freeMode) return 99
  return AdService.remainingThisContract('crate_boost') ?? 0
}

/**
 * 看完视频（或免广告卡）：发加倍奖励。气泡还在地上 → 气泡时长 ×3；已经捡了 / 过期了 → 同款道具再加原时长 ×2（正好是 ×3 多出来的）；
 * 保险柜 → 再给一份同样的金币。late = 从待领里补领。之后待领条数不超过本单剩余次数（多出来的最快过期的先丢）
 */
function grantBoost(e: { kind: 'time' | 'coins'; type: string; bubble: CrateBubble | null; buff?: string; seconds: number; coins: number },
  late: boolean, via: Record<string, unknown>) {
  if (e.kind === 'time') {
    const b = e.bubble
    const d = Buffs.def(e.buff || '') || { name: '道具' }
    if (b && bubbles_.includes(b)) {
      b.seconds = b.seconds * 3
      b.ad = true
      hooks.toast(`${d.name}时长×3！`, 'good', 2.4)
    } else if (e.buff) {
      Buffs.add(e.buff, e.seconds * 2, true)
      hooks.toast(late ? `补领${d.name}` : `${d.name}时长×3！`, 'good', 2.4)
    }
    AdService.logEvent('crate_reward', { type: e.type, reward: (late ? 'late_' : '') + 'boost_time:' + String(e.buff), ...via })
  } else {
    giveCoins(e.coins, null, late ? '补领金币 ×2' : '金币 ×2')
    AdService.logEvent('crate_reward', { type: e.type, reward: (late ? 'late_' : '') + 'boost_coins:' + e.coins, ...via })
  }
  hooks.sfx('coin_ding')
  const left = boostLeft()
  if (pend_.length > left) {
    pend_.sort((a, b) => b.remain - a.remain)
    while (pend_.length > left) pend_.pop()
    hooks.toast(left <= 0 ? '加倍次数用完了' : `加倍只剩${left}次`, 'white', 2.4)
  }
}

/** 加倍卡片没看：留进待领（新手训练场不留；本单次数不够 / 不能看（没通道也没免广告卡）不留）；返回留了没有 */
function parkBoost(bst: typeof boost_): boolean {
  if (!bst || AdService.freeMode) return false
  if (!AdService.canShow('crate_boost') || pend_.length >= boostLeft()) return false
  pendSeq_ += 1
  pend_.push({
    seq: pendSeq_, kind: bst.kind, type: bst.type, bubble: bst.bubble, buff: bst.buff, seconds: bst.seconds, coins: bst.coins,
    remain: PEND_SEC, total: PEND_SEC,
  })
  if (!pendTipShown_) {
    pendTipShown_ = true
    hooks.toast('已存入右上待领', 'white', 2.6)
  }
  return true
}

function findPend(seq: number): [PendBoost | undefined, number] {
  const i = pend_.findIndex(e => e.seq === seq)
  return [i >= 0 ? pend_[i] : undefined, i]
}

/** 右上「待领」现在有哪些（按剩余时间排，最快过期的在前）≈ pendingEntries */
function pendingEntries(): PendingEntry[] {
  const list: PendingEntry[] = []
  const o = offer_
  if (o && !Crates.ui.isOfferOpen()) {
    list.push({
      key: 'gold', id: o.tool, name: toolName(o.tool), title: '金色军火箱：' + toolName(o.tool), desc: '本单试用，免耗材，结算时收回',
      icon: 'tool_' + o.tool, remain: o.remain, total: o.total, free: freeReason('crate_weapon') !== undefined,
    })
  }
  const free = freeReason('crate_boost') !== undefined
  for (const e of pend_) {
    const d = e.kind === 'time' ? Buffs.def(e.buff || '') : null
    list.push({
      key: 'b' + e.seq, id: 'boost' + e.seq, name: '开箱加倍', title: boostTitle(e),
      desc: e.kind === 'time' ? (e.bubble && bubbles_.includes(e.bubble) ? '地上的道具气泡时长 ×3' : '补领：同款道具再加原时长 ×2') : '保险柜开出的金币再给一份',
      icon: e.kind === 'coins' ? 'icon_coin' : ((d && d.icon) || '×3'), remain: e.remain, total: e.total, free,
    })
  }
  list.sort((a, b) => a.remain - b.remain)
  return list
}

function refreshPending() {
  const list = pendingEntries()
  if (list.length > 0) setPending(list)
  else if (pendingSent_) setPending(null)
  if (pendListOpen()) {
    if (list.length === 0) { if (Crates.ui.hidePendList) Crates.ui.hidePendList() } else if (Crates.ui.updatePendList) Crates.ui.updatePendList(list)
  }
}

function spawnCrate(t: string, sp: { x: number; y: number; z: number; yaw: number }, key: string, b: CrateBuilding | null): CrateInst | null {
  const plan = plan_
  const c: CrateInst = {
    key, type: t, bkey: b ? b.key : 'debug', bpay: b ? b.bpay : plan ? plan.pay : 0, spot: { x: sp.x, y: sp.y, z: sp.z, yaw: sp.yaw || 0 },
    wallIndex: b ? b.wallIndex : undefined, slotId: b ? b.slotId : undefined, checkT: 0.0,
  }
  if (t === 'gold') {
    if (typeof Crates.debugGold === 'string') c.tool = Crates.debugGold
    else c.tool = (plan && plan.gold) || pickGold(goldCandidates(), () => Crates.rand())
  }
  if (!Crates.ui.spawn(c)) return null
  crates_.push(c)
  return c
}

/** 一栋楼要摆的箱子（金色 → 保险柜 → 工具箱 → 木箱，和原版 placeBuilding 一样的顺序） */
export function wantsFor(b: CrateBuilding, plan: CratePlan, hasStairs: boolean): CrateWant[] {
  const want: CrateWant[] = []
  if (b.gold) want.push({ type: 'gold', policy: hasStairs ? 'upper' : 'core' })
  for (let i = 0; i < b.safes; i++) {
    const fixed = b.wallIndex === 1 && !b.region && plan.safeSpots ? plan.safeSpots[i] : undefined
    want.push({ type: 'safe', policy: 'any', fixed })
  }
  for (let i = 0; i < b.toolbox; i++) want.push({ type: 'toolbox', policy: 'any' })
  for (let i = 0; i < b.wood; i++) want.push({ type: 'wood', policy: 'any' })
  return want
}

/** 一栋楼按计划摆箱子（箱子键 = 楼键:序号，1 起） */
function placeBuilding(b: CrateBuilding, grid: SpotGrid, hasStairs: boolean, _isSlot: boolean) {   // _isSlot：原版 4b7df89 起不再用（都避开道具）
  const plan = plan_
  if (!plan || placed_[b.key]) return
  placed_[b.key] = true
  const r = rng(seedFor(plan.no, b.key))
  const want = wantsFor(b, plan, hasStairs)
  // 原版 4b7df89：大地块的主楼也摆家具了，一样避开道具（原来只有街边单避开：avoidProps = slot == nil）
  const spots = findSpots(grid, r, want, { region: b.region, avoidProps: true })
  spots.forEach((sp0, i) => {
    let sp = sp0
    if (!sp && plan.tower) {
      // 原版 2bf27d7：爬塔层楼里找不到位置（宝箱楼 +3 / 黄金屋 +5）就在楼前马路上排一排，奖励一个都不能少
      const cols = Math.max(2, Math.floor((grid.nx * grid.cell - 1.2) / 1.2))
      const col = i % cols, row = Math.floor(i / cols)
      const lx = grid.ox + 0.8 + col * 1.15
      const lz = grid.oz - 1.1 - row * 1.15
      const ly = Crates.ui.ground ? Crates.ui.ground(lx, lz, grid.oy + 0.2) : grid.oy
      sp = { x: lx, y: ly, z: lz, yaw: ((i + 1) * 47) % 360 } as CrateSpot
    }
    if (!sp) return
    const key = b.key + ':' + (i + 1)
    if (!opened_[key]) spawnCrate(want[i].type, sp, key, b)
  })
}

export const Crates = {
  TYPES: CRATE_TYPES,
  ORDER: CRATE_ORDER,
  POOL_WOOD, POOL_BIG, WOOD_SEC, OFFER_SEC, BOOST_SEC, PEND_SEC, GOLD_FROM, GOLD_BASE, GOLD_STEP, GOD_WEIGHT,
  FALLBACK_BUFF, FALLBACK_PAY, PICK_R, AIM_R,
  rng, strHash, seedFor, pickWeighted, themeFor, countsFor, rollReward, rollGold, maxOwnedGrade, goldCandidates, pickGold, findSpots,

  /** 开箱掷骰（测试换成固定序列） */
  rand: Math.random as () => number,
  /** 爬塔层（原版 2bf27d7 Crates.onTowerCoins / onTowerStat）：开箱金币进塔钱包、开箱统计进塔存档；集成层进塔时接、退塔清空 */
  onTowerCoins: null as null | ((amount: number) => void),
  onTowerStat: null as null | ((type: string) => void),
  applyLuck,
  /** 测试：undefined 正常掷；false 不出；工具 id 必出这把 */
  debugGold: undefined as undefined | false | string,
  /** 捡了几个气泡（新手训练场看它） */
  pickCount: 0,
  /** 测试 / 训练场摆箱子的编号 */
  spawnSeq: 0,
  ui: {
    spawn: () => true, remove: noop, dropFx: noop, spawnBubble: noop, removeBubble: noop, showOffer: noop, hideOffer: noop,
    isOfferOpen: () => false, setOfferRemain: noop, setPending: noop, showBoost: noop, setBoostLeft: noop, setBuffs: noop,
    setModal: noop, setBubbleLabel: noop,
  } as CratesUi,

  /** 道具全清之后（箱子节点已经没了）：只丢掉列表 */
  onPropsCleared() {
    crates_ = []
  },

  /** 合同结束（结算、放弃、换单、没接）：没开的箱子收走、气泡和待领武器作废 */
  endContract() {
    for (const c of crates_) Crates.ui.remove(c)
    crates_ = []
    clearBubbles()
    clearOffer()
    hideBoost()
    clearPend()
    if (pendingSent_) setPending(null)
    plan_ = null
    placed_ = {}
    opened_ = {}
    Crates.ui.setBubbleLabel(null, '')
  },

  /**
   * 接单（或读中途存档接着干）时定这单的箱子计划；第 1–20 单的楼（ctx.walls）当场摆好，大地块（ctx.slots）等楼激活再摆。
   * ctx.saved = 中途存档里的 crates 段（Crates.snapshot 的格式）
   */
  beginContract(def: ContractDef, ctx: {
    resuming?: boolean; saved?: any; walls?: CrateWall[]; slots?: CrateSlot[]; cash: boolean; safeSpots?: [number, number][]
    /** 爬塔层（原版 2bf27d7）：tower / noGold 不出金色箱、cratePay 开箱金币按楼层收入算、luckLv 宝箱运气、extraSafes 黄金屋 +5、extraCrates 宝箱楼 +3 */
    tower?: boolean; noGold?: boolean; luckLv?: number; cratePay?: number; extraSafes?: number; extraCrates?: number
  }) {
    Crates.endContract()
    const saved = ctx.resuming && ctx.saved && typeof ctx.saved === 'object' && ctx.saved.contract === def.id ? ctx.saved : null
    const no = def.no ?? 1 // Lua 的 or：训练场 no = 0 照样是 0
    const plan: CratePlan = {
      id: def.id, no, pay: (typeof ctx.cratePay === 'number' ? ctx.cratePay : def.pay) || 0, cash: ctx.cash, gold: undefined, goldProb: 0.0, goldB: undefined,
      rolled: false, buildings: {}, order: [], totalVol: 0, safeSpots: ctx.safeSpots,
    }
    if (ctx.tower) { plan.tower = true; plan.luckLv = Math.max(0, Math.floor(ctx.luckLv || 0)) }
    if (ctx.noGold) plan.noGold = true
    if (saved) plan.cash = saved.cash === true
    const list: CrateBuilding[] = []
    if (ctx.walls) {
      ctx.walls.forEach((w, i0) => {
        const i = i0 + 1
        if (w.protected || w.district) return
        const total = w.total * (w.vol ?? 1)
        const regions = w.skin && w.skin.regions
        if (regions && regions.length > 1) {
          let area = 0
          for (const rg of regions) area += (rg.x1 - rg.x0 + 1) * ((rg.z1 ?? w.nz - 1) - (rg.z0 ?? 0) + 1)
          regions.forEach((rg, j0) => {
            const a = (rg.x1 - rg.x0 + 1) * ((rg.z1 ?? w.nz - 1) - (rg.z0 ?? 0) + 1)
            list.push({
              key: 'w' + i + 'r' + (j0 + 1), vol: (total * a) / Math.max(1, area), theme: themeFor(rg.name || ''),
              main: i === 1, region: rg, wallIndex: i, bpay: 0, wood: 0, toolbox: 0, safes: 0, gold: false,
            })
          })
        } else {
          list.push({
            key: 'w' + i, vol: total, theme: themeFor((w.skin && w.skin.name) || w.label || ''), main: i === 1, wallIndex: i,
            bpay: 0, wood: 0, toolbox: 0, safes: 0, gold: false,
          })
        }
      })
    } else if (ctx.slots) {
      for (const s of ctx.slots) {
        const d = s.def
        if (!d.keep && d.contract !== false && s.origin.y <= 0.01) {
          list.push({
            key: 's' + s.id, vol: s.cells * (s.vol ?? 1), theme: themeFor(s.model || ''),
            main: d.main === true, slotId: s.id, bpay: 0, wood: 0, toolbox: 0, safes: 0, gold: false,
          })
        }
      }
    }
    for (const b of list) plan.totalVol += b.vol
    const pr = rng(seedFor(no, 'plan'))
    for (const b of list) {
      b.bpay = (plan.pay * b.vol) / Math.max(1, plan.totalVol)
      const [wood, tb] = countsFor(b.vol, b.theme, no, rng(seedFor(no, b.key + '#n')))
      b.wood = wood
      b.toolbox = tb
      plan.buildings[b.key] = b
      plan.order.push(b.key)
    }
    // 保险柜（每单 1–2）和金色箱放在主楼：主楼按体积从大到小
    let mains = list.filter(b => b.main)
    if (mains.length === 0) mains = list.slice()
    mains.sort((a, b) => (a.vol !== b.vol ? b.vol - a.vol : a.key < b.key ? -1 : a.key > b.key ? 1 : 0))
    if (mains.length > 0) {
      if ((plan.luckLv || 0) > 0) [mains[0].wood, mains[0].toolbox] = applyLuck(mains[0].wood, mains[0].toolbox, plan.luckLv!)
      let nSafe = 1 + (pr() < (def.level ? 0.6 : 0.35) ? 1 : 0)
      if (plan.safeSpots && plan.safeSpots.length > 0) {
        // 小卖部原来的两个保险箱（楼体材质）并成保险柜，摆在原位置
        nSafe = plan.safeSpots.length
        const first = plan.buildings['w1'] || mains[0]
        first.safes = nSafe
      } else {
        for (let k = 1; k <= nSafe; k++) {
          const b = mains[(k - 1) % mains.length]
          b.safes += 1
        }
      }
      // 原版 2bf27d7：黄金屋 +5 保险柜、宝箱楼词缀 +3 箱（每 3 个里 1 个工具箱）
      const extraSafes = Math.max(0, Math.floor(ctx.extraSafes || 0))
      for (let k = 1; k <= extraSafes; k++) mains[(k - 1) % mains.length].safes += 1
      const extraCrates = Math.max(0, Math.floor(ctx.extraCrates || 0))
      for (let k = 1; k <= extraCrates; k++) {
        const b = mains[(k - 1) % mains.length]
        if (k % 3 === 1) b.toolbox += 1
        else b.wood += 1
      }
    }
    // 金色箱
    if (saved) {
      plan.gold = typeof saved.gold === 'string' && State.toolDef(saved.gold) ? saved.gold : undefined
      plan.rolled = saved.rolled === true
      plan.goldProb = typeof saved.goldProb === 'number' ? saved.goldProb : 0
    } else if (no >= GOLD_FROM && !plan.tower && !plan.noGold) {
      const cands = goldCandidates()
      if (cands.length > 0) {
        plan.rolled = true
        let [present, p] = rollGold(no, State.crates.miss || 0, () => Crates.rand())
        plan.goldProb = p
        if (Crates.debugGold !== undefined) present = Crates.debugGold !== false
        if (present) {
          plan.gold = typeof Crates.debugGold === 'string' ? Crates.debugGold : pickGold(cands, () => Crates.rand())
        }
      }
    }
    if (plan.gold && mains.length > 0) {
      mains[0].gold = true
      plan.goldB = mains[0].key
    }
    plan_ = plan
    if (saved) {
      for (const k of Array.isArray(saved.opened) ? saved.opened : []) if (typeof k === 'string') opened_[k] = true
      for (const e of Array.isArray(saved.bubbles) ? saved.bubbles : []) {
        if (e && typeof e === 'object' && typeof e.x === 'number' && typeof e.y === 'number' && typeof e.z === 'number') {
          Crates.spawnBubble(e.kind === 'weapon' ? 'weapon' : 'buff', e.x, e.y, e.z,
            { buff: e.buff, seconds: typeof e.seconds === 'number' ? e.seconds : 0, ad: e.ad === true, tool: e.tool })
        }
      }
      if (saved.offer && typeof saved.offer === 'object' && typeof saved.offer.tool === 'string' && State.toolDef(saved.offer.tool)) {
        offer_ = { tool: saved.offer.tool, remain: Math.min(OFFER_SEC, Number(saved.offer.remain) || 0), total: OFFER_SEC }
        if (offer_.remain <= 0) offer_ = null
      }
      // 待领的开箱加倍（原版 0d4b045：杀进程时显示着的卡片也存成一条）
      for (const e of Array.isArray(saved.boosts) ? saved.boosts : []) {
        if (e && typeof e === 'object' && (e.kind === 'time' || e.kind === 'coins') && (Number(e.remain) || 0) > 0) {
          pendSeq_ += 1
          pend_.push({
            seq: pendSeq_, kind: e.kind, type: String(e.type ?? ''), bubble: null, buff: typeof e.buff === 'string' ? e.buff : undefined,
            seconds: Number(e.seconds) || 0, coins: Math.floor(Number(e.coins) || 0), remain: Math.min(PEND_SEC, Number(e.remain) || 0), total: PEND_SEC,
          })
        }
      }
      if (saved.trial && typeof saved.trial === 'object' && typeof saved.trial.tool === 'string') {
        trialTool_ = saved.trial.tool
        trialT_ = Number(saved.trial.t) || 0
        trialCells_ = Math.floor(Number(saved.trial.cells) || 0)
      }
    }
    // 第 1–20 单：楼已经在场上，当场摆
    if (ctx.walls) {
      for (const key of plan.order) {
        const b = plan.buildings[key]
        const w = ctx.walls[(b.wallIndex || 1) - 1]
        if (w) placeBuilding(b, w.grid, w.hasStairs === true, false)
      }
    }
  },

  /** 大地块一栋楼变成格子楼（District.onActivate）：按计划摆这栋 */
  onSlotActive(slotId: number, grid: SpotGrid, hasStairs: boolean) {
    if (!plan_) return
    const b = plan_.buildings['s' + slotId]
    if (b) placeBuilding(b, grid, hasStairs, true)
  },

  /** 开工（盖章）：金色箱的保底计数落账（没盖章退回去不算；读档接着干不重复算） */
  onBegin() {
    const plan = plan_
    if (!plan) return
    if (plan.rolled && !plan.counted && !plan.tower && !plan.noGold) {
      plan.counted = true
      if (plan.gold) State.crates.miss = 0
      else State.crates.miss = (State.crates.miss || 0) + 1
      State.dirty = true
    }
    // 第一次开工、或者这单有金色箱：过 3 秒提示一句
    if (!hintShown_ || plan.gold) hintT_ = 3.0
  },

  // ------------------------------------------------------------------ 开箱
  /**
   * 箱子被砸开（集成层的道具碎裂回调调）。byPlayer = 玩家亲手砸开（金色箱当场弹领取窗、气泡落在原地）；
   * 否则是楼塌了摔开（气泡落到 ui.ground 给的地面）。box = 道具的世界 AABB
   */
  open(c: CrateInst, byPlayer: boolean, box: { minx: number; maxx: number; miny: number; minz: number; maxz: number }) {
    const i = crates_.indexOf(c)
    if (i >= 0) crates_.splice(i, 1)
    opened_[c.key] = true
    Crates.ui.dropFx(c)
    const T = CRATE_TYPES[c.type]
    if (plan_ && plan_.tower && Crates.onTowerStat) {
      Crates.onTowerStat(c.type) // 原版 2bf27d7：爬塔层开箱只记进塔统计，不碰合同统计 / 成绩
    } else {
      State.stats.crates = (State.stats.crates || 0) + 1
      if (c.type === 'safe') State.stats.safes = (State.stats.safes || 0) + 1
      Records.noteCrate(c.type)
    }
    AdService.logEvent('crate_open', { type: c.type, contract: contractId() })
    const cx = (box.minx + box.maxx) * 0.5, cz = (box.minz + box.maxz) * 0.5
    let floorY = box.miny
    if (!byPlayer && Crates.ui.ground) floorY = Crates.ui.ground(cx, cz, box.miny + 0.05)
    const pos = { x: cx, y: box.miny + 0.6, z: cz }
    const plan = plan_
    if (c.type === 'gold') {
      const tool = c.tool
      if (tool) {
        if (byPlayer) startOffer(tool)
        else Crates.spawnBubble('weapon', cx, floorY + 0.95, cz, { tool })
      }
      hooks.sfx('stamp', { gain: 0.9 })
      hooks.trauma(0.2)
      return
    }
    const reward = rollReward(c.type, () => Crates.rand(), {
      bpay: c.bpay, pay: plan ? plan.pay : 0, cash: plan !== null && plan.cash, luckLv: plan ? plan.luckLv || 0 : 0, tower: !!(plan && plan.tower),
    })
    if (reward.coins > 0) giveCoins(reward.coins, pos, T.label)
    let bubble: CrateBubble | null = null
    if (reward.buff) bubble = Crates.spawnBubble('buff', cx, floorY + 0.85, cz, { buff: reward.buff, seconds: reward.seconds })
    AdService.logEvent('crate_reward', {
      type: c.type,
      reward: (reward.coins > 0 ? 'coins:' + reward.coins : '') + (reward.buff ? ' buff:' + reward.buff + ':' + reward.seconds : ''),
    })
    if (reward.coins <= 0 && reward.buff) hooks.float(pos, `${T.label} · ${(Buffs.def(reward.buff) || { name: '' }).name}`, 'white', 20)
    if (c.type === 'toolbox' || c.type === 'safe') offerBoost(c.type, reward, bubble)
    if (byPlayer) hooks.trauma(0.12)
  },

  /** 按箱子键找场上的箱子 */
  find(key: string): CrateInst | undefined {
    return crates_.find(c => c.key === key)
  },

  // ------------------------------------------------------------------ 金色箱领取
  /** 重新打开领取弹窗（右上角倒计时按钮 / E） */
  openOffer() {
    const o = offer_
    if (!o) return
    const def = State.toolDef(o.tool)
    if (!def) return
    const grade = def.grade || 1
    const tierName = `${['手工', '电动', '机械', '神装'][grade - 1] || ''} · 第 ${grade} 档`
    const free = freeReason('crate_weapon')
    Crates.ui.showOffer({
      tool: o.tool, name: def.name, tierName, remain: o.remain, total: o.total,
      adRemain: free ? undefined : AdService.remainingThisContract('crate_weapon'),
      adTotal: PLACEMENTS.crate_weapon.perContract,
      watchText: free === 'training' ? '免费领取（训练场）' : free === 'ad_free' ? '免费领取（免广告卡）' : undefined,
      free,
      desc: free === 'training'
        ? AdService.adWording(`${def.desc || ''}\n平时要看一段视频，训练场免费领；这一单都能用（结算、换单时收回）`)
        : free === 'ad_free'
          ? `${def.desc || ''}\n已开通永久免广告卡，直接领；这一单都能用（试用期间免耗材；结算、放弃、换单时收回）`
          : `${def.desc || ''}\n看一段视频，这一单都能用（试用期间免耗材；结算、放弃、换单时收回）`,
    })
  },

  /** 稍后再领（弹窗的「稍后再领」和 ✕）：关弹窗，右上角留倒计时 */
  laterOffer() {
    Crates.ui.hideOffer()
  },

  /** 放弃：这把不领了（待领作废，不发替代奖励） */
  declineOffer() {
    const o = offer_
    if (!o) {
      Crates.ui.hideOffer()
      return
    }
    clearOffer()
    hooks.toast('已放弃', 'white', 1.8)
    AdService.logEvent('crate_reward', { type: 'gold', reward: 'declined:' + o.tool })
  },

  /** 看视频领武器（免广告卡 / 训练场直接领）；返回领到没有 */
  async watchWeapon(): Promise<boolean> {
    const o = offer_
    if (!o) return false
    const r = await AdService.show('crate_weapon', { contract: contractId() })
    if (offer_ !== o) return false
    if (r.ok) {
      clearOffer()
      if (Crates.ui.grantTrial) Crates.ui.grantTrial(o.tool)
      else State.setTrialTool(o.tool)
      trialTool_ = o.tool
      trialT_ = 0.0
      trialCells_ = 0
      Records.noteTrial(o.tool)
      hooks.sfx('coin_ding')
      hooks.toast(`拿到${toolName(o.tool)}`, 'gold', 3.0)
      const ev: Record<string, unknown> = { type: 'gold', reward: 'trial:' + o.tool }
      if (r.via === 'ad_free') ev.via = 'ad_free'
      AdService.logEvent('crate_reward', ev)
      return true
    }
    if (AdService.isNoFill(r.reason)) {
      clearOffer()
      giveFallback(r.reason)
    } else {
      const why = AdService.failText('crate_weapon', r.reason)
      if (why) hooks.toast(why, 'white', 2.4)
    }
    return false
  },

  /** 看视频加倍（免广告卡 / 训练场直接加倍）；返回加倍了没有 */
  async watchBoost(): Promise<boolean> {
    const bst = boost_
    if (!bst) return false
    const r = await AdService.show('crate_boost', { contract: contractId() })
    if (boost_ !== bst) return false
    if (!r.ok) {
      // 没看完 / 没填充：卡片留着（还在 20 秒内可以再点），不扣次数
      const why = AdService.failText('crate_boost', r.reason)
      if (why) hooks.toast(why, 'white', 2.0)
      return false
    }
    hideBoost()
    grantBoost(bst, false, r.via === 'ad_free' ? { via: 'ad_free' } : {})
    refreshPending()
    return true
  },

  /** 加倍卡片「不用」：不作废，留进待领（5 分钟内还能补领）≈ 原版 0d4b045 Crates.DismissBoost */
  dismissBoost() {
    const bst = boost_
    hideBoost()
    parkBoost(bst)
    refreshPending()
  },

  // ------------------------------------------------------------------ 右上「待领」（原版 0d4b045）
  /** 点右上「待领」：只有金色箱一条 → 直接开它的领取弹窗；别的情况 → 列表弹窗（每条单独计时、单独领） */
  openPending() {
    const list = pendingEntries()
    if (list.length === 0) return
    if (list.length === 1 && list[0].key === 'gold') {
      Crates.openOffer()
      return
    }
    if (Crates.ui.showPendList) Crates.ui.showPendList(list)
  },

  /** 待领列表里点「看视频领取」（key = gold / b<seq>）；有免广告卡直接领（233 版）。返回领到没有 */
  async watchPending(key: string): Promise<boolean> {
    if (key === 'gold') return Crates.watchWeapon()
    const m = /^b(\d+)$/.exec(String(key))
    const [e] = m ? findPend(Number(m[1])) : [undefined, -1]
    if (!e) return false
    const r = await AdService.show('crate_boost', { contract: contractId() })
    const [cur, i] = findPend(e.seq)
    if (!cur || i < 0) return false
    if (!r.ok) {
      const why = AdService.failText('crate_boost', r.reason)
      if (why) hooks.toast(why, 'white', 2.0)
      return false
    }
    pend_.splice(i, 1)
    grantBoost(cur, true, r.via === 'ad_free' ? { via: 'ad_free' } : {})
    refreshPending()
    return true
  },

  /** 待领列表里点「放弃」 */
  dropPending(key: string) {
    if (key === 'gold') {
      Crates.declineOffer()
    } else {
      const m = /^b(\d+)$/.exec(String(key))
      const [, i] = m ? findPend(Number(m[1])) : [undefined, -1]
      if (i >= 0) {
        const e = pend_.splice(i, 1)[0]
        AdService.logEvent('crate_reward', { type: e.type, reward: 'boost_declined' })
      }
    }
    refreshPending()
  },

  /** 待领的开箱加倍（测试用） */
  pending() { return pend_ },
  /** 右上「待领」现在的条目（测试 / 界面用） */
  pendingEntries(): PendingEntry[] { return pendingEntries() },

  // ------------------------------------------------------------------ 气泡
  /** 地上冒一个发光气泡（集成层 ui.spawnBubble 建节点） */
  spawnBubble(kind: 'buff' | 'weapon', x: number, y: number, z: number,
    data: { buff?: string; seconds?: number; ad?: boolean; tool?: string }): CrateBubble | null {
    if (kind === 'buff') {
      if (!Buffs.def(data.buff || '')) return null
    } else if (!(data.tool && State.toolDef(data.tool))) {
      return null
    }
    bubbleSeq_ += 1
    const b: CrateBubble = {
      id: bubbleSeq_, kind, buff: data.buff, seconds: data.seconds || 0, ad: data.ad === true, tool: data.tool, x, y, z, t: 0.0,
    }
    bubbles_.push(b)
    Crates.ui.spawnBubble(b)
    return b
  },

  /** 气泡头顶的字 */
  bubbleText(b: CrateBubble): string {
    if (b.kind === 'weapon') {
      // 233 版：不支持激励视频时捡起来是替代奖励（startOffer → giveFallback），不写武器名和「看视频领」
      if (!AdService.adsSupported() && !AdService.coveredByCard('crate_weapon') && !AdService.freeMode) return '金色军火箱'
      const how = AdService.coveredByCard('crate_weapon') ? '免广告卡直接领' : '看视频领'
      return `金色军火箱 · ${toolName(b.tool || '')}（${how}）`
    }
    const d = Buffs.def(b.buff || '')
    if (d && d.instant) return `${d.name} · 工期 +${Math.floor(b.seconds + 0.5)} 秒`
    return `${d ? d.name : '道具'} ${Math.floor(b.seconds + 0.5)} 秒${b.ad ? '（×3）' : ''}`
  },

  /** 捡起一个气泡 */
  pickBubble(b: CrateBubble) {
    removeBubble(b)
    Crates.pickCount += 1
    if (b.kind === 'weapon') {
      if (b.tool) startOffer(b.tool)
      return
    }
    const id = b.buff || ''
    const got = Buffs.add(id, b.seconds, b.ad)
    const d = Buffs.def(id)
    if (!d) return
    if (!(plan_ && plan_.tower)) Records.noteBuff(id) // 爬塔层捡的道具不进合同成绩（称号）
    hooks.sfx('pickup_pop', { gain: 0.9 })
    hooks.sfx('coin_ding', { gain: 0.5, minGap: 0.05 })
    if (d.instant) {
      hooks.toast(`工期+${Math.floor(b.seconds + 0.5)}秒！`, 'good', 2.2)
    } else {
      hooks.toast(got < b.seconds - 0.5 ? `${d.name}已满${Math.floor(Buffs.remain(id) + 0.5)}秒` : `${d.name}+${Math.floor(b.seconds + 0.5)}秒`, 'good', 2.2)
    }
    AdService.logEvent('buff_pick', { buff: id })
  },

  // ------------------------------------------------------------------ 试用武器计时（埋点 trial_use）
  /** 试用武器打掉了几格（命中结算里报） */
  noteTrialCells(n: number) {
    if (n > 0 && State.trialTool) trialCells_ += n
  },

  /** 试用收回（结算、放弃、换单）：记一笔 trial_use */
  onTrialEnd(id: string | null) {
    if (!id) return
    AdService.logEvent('trial_use', { tool: id, seconds: Math.floor(trialT_ + 0.5), cells: trialCells_ })
    trialTool_ = null
    trialT_ = 0.0
    trialCells_ = 0
  },

  /** 试用计时（测试 / 界面） */
  trialInfo(): { tool: string | null; t: number; cells: number } {
    return { tool: trialTool_, t: trialT_, cells: trialCells_ }
  },

  // ------------------------------------------------------------------ 每帧
  /**
   * 每帧（原版 Crates.Update 的规则部分）。modal = 有弹窗（倒计时暂停）。
   * env.player / eye / dir：玩家脚下位置、眼睛、准星方向（单位向量）；env.rayWall(range) → 准星方向墙的命中距离（没打到 undefined）
   */
  update(realDt: number, modal: boolean, env?: { player: Vec3; eye: Vec3; dir: Vec3; rayWall?: (range: number) => number | undefined }) {
    // 合同没在干（没接 / 退回去自由拆 / 结算了）：收摊
    if (plan_ && Contract.state !== 'work' && Contract.state !== 'brief') Crates.endContract()
    Crates.ui.setModal(modal && !Crates.ui.isOfferOpen())
    if (hintT_ > 0 && !modal) {
      hintT_ -= realDt
      if (hintT_ <= 0 && plan_ && Contract.working()) {
        hintShown_ = true
        // 233 版：不支持激励视频（也没免广告卡）时金色箱只发替代奖励，提示用普通箱子那句；文案照原版 bbb1d77（≤10 字）
        const goldTip = plan_.gold && (AdService.adsSupported() || AdService.coveredByCard('crate_weapon'))
        hooks.toast(goldTip ? '这单有金色军火箱！' : '楼里藏着宝箱！', 'gold', 3.4)
      }
    }

    // 楼板没了：箱子摔开（每帧轮着查几个，每个 0.25 秒查一次）
    let n = crates_.length
    if (n > 0 && Crates.ui.isSupported && Crates.ui.breakCrate) {
      const k = Math.min(n, 10)
      for (let j = 0; j < k; j++) {
        checkIdx_ = (checkIdx_ % n) + 1
        const c = crates_[checkIdx_ - 1]
        if (c) {
          c.checkT += (realDt * n) / k
          if (c.checkT >= 0.25) {
            c.checkT = 0.0
            if (!Crates.ui.isSupported(c)) {
              Crates.ui.breakCrate(c)
              n = crates_.length
              if (n === 0) break
            }
          }
        }
      }
    }

    // 气泡：走过去 / 对准就捡（浮动动画由集成层按 b.t 画）
    let nearest: CrateBubble | null = null
    let nd = 15.0
    let i = 0
    while (i < bubbles_.length) {
      const b = bubbles_[i]
      b.t += realDt
      let picked = false
      if (env && !modal && Contract.state === 'work') {
        const px = env.player.x, py = env.player.y, pz = env.player.z
        const dx = b.x - px, dz = b.z - pz
        const dh = Math.sqrt(dx * dx + dz * dz)
        if (dh < PICK_R && b.y > py - 0.6 && b.y < py + 2.6) {
          picked = true
        } else {
          const eye = env.eye, dir = env.dir
          const rx = b.x - eye.x, ry = b.y - eye.y, rz = b.z - eye.z
          const along = rx * dir.x + ry * dir.y + rz * dir.z
          if (along > 0.3 && along < AIM_R) {
            const qx = rx - dir.x * along, qy = ry - dir.y * along, qz = rz - dir.z * along
            if (qx * qx + qy * qy + qz * qz < 0.55 * 0.55) {
              const wallT = env.rayWall ? env.rayWall(along) : undefined
              if (wallT === undefined || wallT > along - 0.3) picked = true
            }
          }
        }
        if (!picked) {
          const d = Math.sqrt(dx * dx + dz * dz + (b.y - py) * (b.y - py))
          if (d < nd) { nearest = b; nd = d }
        }
      }
      if (picked) Crates.pickBubble(b)
      else i++
    }
    if (nearest) Crates.ui.setBubbleLabel({ x: nearest.x, y: nearest.y + 0.7, z: nearest.z }, Crates.bubbleText(nearest))
    else Crates.ui.setBubbleLabel(null, '')

    // 待领武器倒计时（弹窗 / 合同板打开时暂停，和工期一样）
    const o = offer_
    if (o) {
      if (!modal) o.remain -= realDt
      if (o.remain <= 0) {
        clearOffer()
        hooks.toast('军火箱奖励过期了', 'warn', 2.6)
        AdService.logEvent('crate_reward', { type: 'gold', reward: 'expired:' + o.tool })
      } else if (Crates.ui.isOfferOpen()) {
        Crates.ui.setOfferRemain(o.remain)
      }
    }
    // 没看的开箱加倍：各自 5 分钟倒计时（弹窗 / 合同板打开时暂停）
    if (pend_.length > 0 && !modal) {
      for (let k = pend_.length - 1; k >= 0; k--) {
        const e = pend_[k]
        e.remain -= realDt
        if (e.remain <= 0) {
          pend_.splice(k, 1)
          hooks.toast('开箱加倍过期了', 'warn', 2.4)
          AdService.logEvent('crate_reward', { type: e.type, reward: 'boost_expired' })
        }
      }
    }
    if (offer_ || pend_.length > 0 || pendingSent_) refreshPending()

    // 加倍卡片
    const bst = boost_
    if (bst && !modal) {
      bst.remain -= realDt
      if (bst.remain <= 0) {
        hideBoost()
        parkBoost(bst) // 20 秒没点：留进待领
      } else {
        Crates.ui.setBoostLeft(bst.remain / BOOST_SEC)
      }
    }

    // 试用计时
    if (State.trialTool) {
      if (trialTool_ !== State.trialTool) { trialTool_ = State.trialTool; trialT_ = 0.0; trialCells_ = 0 }
      if (!modal) trialT_ += realDt
    }

    // 道具倒计时显示
    const list = Buffs.list()
    if (list.length > 0 || lastBuffN_ !== 0) {
      Crates.ui.setBuffs(list)
      lastBuffN_ = list.length
    }
  },

  /** 按键 E：加倍卡片在就看视频加倍；否则有待领就打开（只有金色箱 → 领取弹窗，否则列表）；返回用掉了这次按键没有 */
  onInteractKey(): boolean {
    if (boost_) {
      void Crates.watchBoost()
      return true
    }
    if ((offer_ || pend_.length > 0) && !Crates.ui.isOfferOpen() && !pendListOpen()) {
      Crates.openPending()
      return true
    }
    return false
  },

  // ------------------------------------------------------------------ 准星提示 / 太硬提示
  /** 准星对着箱子：[提示, 是不是警告]；不是箱子返回 [undefined, false] */
  aimText(crateType: string | undefined, tool: ToolDef): [string | undefined, boolean] {
    if (!crateType) return [undefined, false]
    const T = CRATE_TYPES[crateType]
    if (!T) return [undefined, false]
    if ((tool.power || 0) >= T.power) {
      if (crateType === 'gold') return ['砸开领神装试用', false]
      return [T.label + '·砸开', false]
    }
    if (T.pry && T.pry[tool.id]) return ['撬棍慢慢撬', false]
    return [Crates.needText(T), true]
  },

  hardText(crateType: string | undefined): string | undefined {
    if (!crateType) return undefined
    const T = CRATE_TYPES[crateType]
    if (!T) return undefined
    return Crates.needText(T)
  },

  /** 砸不开时的短提示「要大锤才砸得开」（工具名从 need 里的「」取）≈ 原版 bbb1d77 Crates.NeedText */
  needText(T: CrateType): string {
    const m = /「(.*?)」/.exec(T.need || '')
    return m ? `要${m[1]}才砸得开` : '太硬，换工具'
  },

  // ------------------------------------------------------------------ 中途存档
  snapshot(): any {
    const plan = plan_
    if (!plan) return null
    const opened = Object.keys(opened_).sort()
    const bubbles = bubbles_.map(b => {
      const e: any = { kind: b.kind, seconds: b.seconds, x: b.x, y: b.y, z: b.z }
      if (b.buff !== undefined) e.buff = b.buff
      if (b.ad) e.ad = true
      if (b.tool !== undefined) e.tool = b.tool
      return e
    })
    const out: any = {
      v: 1, contract: plan.id, cash: plan.cash, gold: plan.gold || false, rolled: plan.rolled, goldProb: plan.goldProb,
      opened, bubbles,
    }
    if (offer_) out.offer = { tool: offer_.tool, remain: offer_.remain }
    // 待领的加倍 + 正在显示的卡片（杀进程时卡片也不丢，读档后留在待领里）≈ 原版 0d4b045 Crates.Snapshot boosts
    const boosts: any[] = []
    for (const e of pend_) boosts.push({ kind: e.kind, type: e.type, buff: e.buff, seconds: e.seconds, coins: e.coins, remain: e.remain })
    const b = boost_
    if (b && !AdService.freeMode && boosts.length < boostLeft()) {
      boosts.push({ kind: b.kind, type: b.type, buff: b.buff, seconds: b.seconds, coins: b.coins, remain: PEND_SEC })
    }
    if (boosts.length > 0) out.boosts = boosts
    if (State.trialTool) out.trial = { tool: State.trialTool, t: trialT_, cells: trialCells_ }
    return out
  },

  // ------------------------------------------------------------------ 测试 / 调试 / 训练场
  list(): CrateInst[] { return crates_ },
  bubbles(): CrateBubble[] { return bubbles_ },
  offer(): { tool: string; remain: number; total: number } | null { return offer_ },
  boost() { return boost_ },
  plan(): CratePlan | null { return plan_ },
  opened(): Record<string, boolean> { return opened_ },

  /** 按种类数现有的箱子 */
  count(): Record<string, number> {
    const t: Record<string, number> = { wood: 0, toolbox: 0, safe: 0, gold: 0 }
    for (const c of crates_) t[c.type] = (t[c.type] || 0) + 1
    return t
  },

  /** 在某处摆一个箱子（不属于哪栋楼，不查楼板；测试和新手训练场用） */
  spawnAt(t: string, x: number, z: number, y?: number): CrateInst | null {
    if (!CRATE_TYPES[t]) return null
    // 编号一直往上加（开过的箱子会从列表里拿掉，按个数编号会和开过的重号）
    Crates.spawnSeq += 1
    return spawnCrate(t, { x, z, y: y ?? 0.0, yaw: 0 }, 'debug:' + Crates.spawnSeq, null)
  },

  /** 测试用：整个模块回到初始状态 */
  _resetForTest() {
    plan_ = null
    crates_ = []
    opened_ = {}
    placed_ = {}
    bubbles_ = []
    bubbleSeq_ = 0
    offer_ = null
    boost_ = null
    pend_ = []
    pendSeq_ = 0
    pendTipShown_ = false
    hintShown_ = false
    hintT_ = -1
    checkIdx_ = 0
    trialTool_ = null
    trialT_ = 0
    trialCells_ = 0
    lastBuffN_ = -1
    pendingSent_ = false
    Crates.pickCount = 0
    Crates.spawnSeq = 0
    Crates.debugGold = undefined
  },
}

