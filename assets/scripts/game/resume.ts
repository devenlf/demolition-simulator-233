// ≈ Game/Resume.lua：合同中途存档。干到一半退出 / 切后台 / 闪退，下次进游戏接着干。
//   · 每栋楼一份「已拆格子位图」：只按实心格的顺序记「没拆 / 已拆」交替的行程长度（变长整数），再 base64（和原版逐字节一样）。
//   · 另存：合同（编号、剩余工期、已清运、已挣、达标、保留建筑损伤、倾倒结果）、玩家位置朝向、已贴的炸药、
//     地上的碎渣（≤16 堆）、还在塌的块；本单经济（Run.snapshot）、耗材账、试用武器、开箱、限时道具、本单广告次数（buildSave 一起拼）。
//   · 只留「当前进行中」一份 + 一份备份；带版本号，坏档回退到备份；合同结束就删掉。
// 233 版：不直接读写文件，存储由平台层注入（ResumeStorage：getItem / setItem / removeItem，键名 RESUME_KEY / RESUME_BAK_KEY）。
// 墙的格子：wall.ts 的墙给出 cellb（蓝图格子字节，≥ 4 = 实心）和 hp（≤ 0 = 已拆），0 基下标；集成层也可以只实现 ResumeWall 这几样。
import { AdService } from './ads'
import { Buffs } from './buffs'
import { Contract } from './contract'
import { Crates } from './crates'
import { Run } from './run'
import { State } from './state'
import { Upkeep } from './upkeep'

export const RESUME_VERSION = 1
export const RESUME_KEY = 'chailou233.v1.resume'
export const RESUME_BAK_KEY = 'chailou233.v1.resume.bak'

/** 平台层的本机存储（localStorage 形状） */
export interface ResumeStorage {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
  removeItem(key: string): void
}

/** 中途存档读墙用到的那几样（wall.ts 的 Wall 满足即可） */
export interface ResumeWall {
  name: string
  total: number
  solid: number
  /** 蓝图格子字节（≥ 4 = 实心），0 基 */
  cellb: ArrayLike<number>
  /** 每格耐久（≤ 0 = 已拆），0 基 */
  hp: { [i: number]: number; length: number }
  /** 分块网格（标脏重建） */
  chunks?: { dirty: boolean }[]
}

// ============================================================================ base64（原版不补 '='，按 \0 补齐后照常编码）
const ALPHA = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
const DEC: Record<number, number> = {}
for (let i = 0; i < 64; i++) DEC[ALPHA.charCodeAt(i)] = i

/** 字节串 → base64（和原版 b64 一样：长度不是 3 的倍数时补 \0，不出 '='） */
export function b64(bytes: ArrayLike<number>): string {
  const n = bytes.length
  const pad = (3 - (n % 3)) % 3
  let out = ''
  for (let i = 0; i < n + pad; i += 3) {
    const a = i < n ? bytes[i] : 0, b = i + 1 < n ? bytes[i + 1] : 0, c = i + 2 < n ? bytes[i + 2] : 0
    const v = (a << 16) | (b << 8) | c
    out += ALPHA[v >> 18] + ALPHA[(v >> 12) & 63] + ALPHA[(v >> 6) & 63] + ALPHA[v & 63]
  }
  return out
}

/** base64 → 字节（和原版 unb64 一样：只吃完整的 4 字符组） */
export function unb64(s: string): number[] {
  const out: number[] = []
  for (let i = 0; i + 3 < s.length; i += 4) {
    const v = (DEC[s.charCodeAt(i)] << 18) | (DEC[s.charCodeAt(i + 1)] << 12) | (DEC[s.charCodeAt(i + 2)] << 6) | DEC[s.charCodeAt(i + 3)]
    out.push(v >> 16, (v >> 8) & 255, v & 255)
  }
  return out
}

function putVarint(out: number[], v: number) {
  while (v >= 128) {
    out.push((v % 128) | 128)
    v = Math.floor(v / 128)
  }
  out.push(v)
}

// ============================================================================ 位图
/** 一栋楼的已拆格子：实心格顺序上「没拆 / 已拆」交替的行程长度（从「没拆」开始），变长整数 + base64；返回 [编码, 已拆格数] */
export function encodeWall(w: ResumeWall): [string, number] {
  const cb = w.cellb, hp = w.hp
  const out: number[] = []
  let cur = false, run = 0, gone = 0
  for (let i = 0; i < cb.length; i++) {
    if (cb[i] >= 4) {
      const d = hp[i] <= 0
      if (d) gone++
      if (d === cur) {
        run++
      } else {
        putVarint(out, run)
        cur = d
        run = 1
      }
    }
  }
  putVarint(out, run)
  return [b64(out), gone]
}

/** 把位图里已拆的格子拆掉（楼要是刚建好、完好的）；返回拆了几格 */
export function applyWall(w: ResumeWall, enc: string): number {
  const s = unb64(enc)
  let pos = 0
  const len = s.length
  const get = (): number | undefined => {
    let v = 0, mul = 1
    while (pos < len) {
      const b = s[pos++]
      v += (b & 127) * mul
      if (b < 128) return v
      mul *= 128
    }
    return undefined
  }
  const cb = w.cellb, hp = w.hp
  let cur = false
  let left = get() ?? 0
  let gone = 0
  for (let i = 0; i < cb.length; i++) {
    if (cb[i] >= 4) {
      while (left === 0) {
        const v = get()
        // 照原版：数据比楼短（楼变了）就直接返回，不扣 solid、不标脏（原版第 116 行，见 PLAN 第 6 节）
        if (v === undefined) return gone
        cur = !cur
        left = v
      }
      if (cur && hp[i] > 0) {
        hp[i] = 0
        gone++
      }
      left--
    }
  }
  w.solid -= gone
  if (w.chunks) for (const ch of w.chunks) ch.dirty = true
  return gone
}

/** 一串递增的格子下标（冻结的楼、片区里的楼用）：相邻差值的变长整数 + base64 */
export function encodeIndices(list: number[]): string {
  const out: number[] = []
  let prev = 0
  for (const i of list) {
    putVarint(out, i - prev)
    prev = i
  }
  return b64(out)
}

export function decodeIndices(enc: string): number[] {
  const s = unb64(enc)
  const list: number[] = []
  let pos = 0, prev = 0
  while (pos < s.length) {
    let v = 0, mul = 1
    while (pos < s.length) {
      const b = s[pos++]
      v += (b & 127) * mul
      if (b < 128) break
      mul *= 128
    }
    if (v > 0) { // 下标严格递增，差值 ≥ 1；0 只会是 base64 补位
      prev += v
      list.push(prev)
    }
  }
  return list
}

// ============================================================================ 快照
/** 集成层给的零碎（玩家、炸药、碎渣堆、main 里的标记、大地块） */
export interface ResumeCtx {
  walls: ResumeWall[]
  player: { x: number; y: number; z: number; yaw: number; pitch: number; vehicle?: boolean }
  /** blast 的快照（已贴的炸药） */
  charges: unknown[]
  /** 地上碎渣堆 + 还在塌的块 */
  piles: unknown[]
  flags: Record<string, unknown>
  /** 大地块：{ name, slots } */
  district?: unknown
}

/** 拍一张进行中合同的快照（原版 Resume.Snapshot 的字段） */
export function snapshot(ctx: ResumeCtx): any {
  const C = Contract
  const walls: Record<string, { bits: string; gone: number; total: number }> = {}
  for (const w of ctx.walls) {
    const [bits, gone] = encodeWall(w)
    walls[w.name] = { bits, gone, total: w.total }
  }
  const P = ctx.player
  const out: any = {
    contract: C.def!.id, building: C.def!.building,
    timeLeft: C.timeLeft, delivered: C.delivered, earned: C.earned, debris: C.debris, reached: C.reached,
    protectedDamage: C.protectedDamage,
    player: { x: P.x, y: P.y, z: P.z, yaw: P.yaw, pitch: P.pitch, vehicle: P.vehicle || false },
    walls, charges: ctx.charges, piles: ctx.piles, flags: ctx.flags,
  }
  if (C.toppled !== undefined) out.toppled = C.toppled
  return out
}

/** 整份中途存档（≈ main.lua saveResume 拼的那份）：合同 + 本单经济 + 耗材 + 试用 + 开箱 + 道具 + 本单广告次数 */
export function buildSave(ctx: ResumeCtx): any {
  const data = snapshot(ctx)
  if (ctx.district) data.district = ctx.district
  data.upkeep = Upkeep.snapshot()
  data.run = Run.snapshot()
  if (State.trialTool) data.trial = State.trialTool
  const cr = Crates.snapshot()
  if (cr) data.crates = cr
  data.buffs = Buffs.snapshot()
  data.adContract = AdService.contractSnapshot()
  data.v = RESUME_VERSION
  return data
}

/**
 * 读中途存档时规则层这一半（≈ main.lua resumeContract 里不碰场景的部分）：
 * 调之前集成层已经 startContract(id, resuming = true)（Run.reset、Contract.setup、Crates.beginContract 带 saved）、Contract.begin()，
 * 并按 data.walls 用 applyWall 把楼拆回去。这里复原合同计数、耗材、本单经济、试用武器、限时道具、本单广告次数。
 */
export function restoreRules(data: any) {
  const num = (v: unknown) => (typeof v === 'number' && isFinite(v) ? v : undefined)
  Contract.timeLeft = num(data.timeLeft) ?? Contract.timeLeft
  Contract.delivered = num(data.delivered) ?? 0
  Contract.earned = num(data.earned) ?? 0
  Contract.debris = num(data.debris) ?? 0
  Upkeep.reset()
  Upkeep.restore(data.upkeep)
  Run.restore(data.run)
  Run.active = true
  if (typeof data.trial === 'string' && State.toolDef(data.trial)) State.setTrialTool(data.trial)
  Buffs.restore(data.buffs)
  AdService.restoreContract(data.adContract)
  Contract.reached = data.reached === true
  Contract.protectedDamage = num(data.protectedDamage) ?? 0
  Contract.toppled = typeof data.toppled === 'string' ? data.toppled : undefined
  if (!State.hasTool(State.tool)) State.tool = Run.entry()
}

/** 存档能不能用：版本对、有合同 id、有墙表 */
export function validate(data: any): boolean {
  return !!data && typeof data === 'object' && data.v === RESUME_VERSION && typeof data.contract === 'string' &&
    !!data.walls && typeof data.walls === 'object'
}

// ============================================================================ 存储（平台层注入）
let storage_: ResumeStorage | null = null

export const Resume = {
  VERSION: RESUME_VERSION,
  KEY: RESUME_KEY,
  BAK: RESUME_BAK_KEY,
  b64, unb64, encodeWall, applyWall, encodeIndices, decodeIndices, snapshot, buildSave, restoreRules, validate,

  setStorage(s: ResumeStorage | null) {
    storage_ = s
  },

  /** 写存档：先把上一份挪成备份，再写新的 */
  write(data: any): boolean {
    const st = storage_
    if (!st) return false
    data.v = RESUME_VERSION
    let text: string
    try { text = JSON.stringify(data) } catch { return false }
    try {
      const old = st.getItem(RESUME_KEY)
      if (old != null) st.setItem(RESUME_BAK_KEY, old)
      st.setItem(RESUME_KEY, text)
      return true
    } catch {
      return false
    }
  },

  /** 读存档：坏了就用备份；都没有返回 [null, null]。第二个值是来源 main / backup */
  read(): [any, 'main' | 'backup' | null] {
    const st = storage_
    if (!st) return [null, null]
    const parse = (key: string) => {
      try {
        const t = st.getItem(key)
        if (t == null) return null
        const d = JSON.parse(t)
        return validate(d) ? d : null
      } catch {
        return null
      }
    }
    let d = parse(RESUME_KEY)
    if (d) return [d, 'main']
    d = parse(RESUME_BAK_KEY)
    if (d) return [d, 'backup']
    return [null, null]
  },

  exists(): boolean {
    const st = storage_
    if (!st) return false
    try { return st.getItem(RESUME_KEY) != null || st.getItem(RESUME_BAK_KEY) != null } catch { return false }
  },

  /** 合同结束（验收、放弃、换单）：删掉 */
  clear() {
    const st = storage_
    if (!st) return
    try {
      st.removeItem(RESUME_KEY)
      st.removeItem(RESUME_BAK_KEY)
    } catch { /* 存储坏了也不影响游戏 */ }
  },

  /** 存档多大（字节，测试用） */
  size(): number {
    const st = storage_
    if (!st) return 0
    const t = st.getItem(RESUME_KEY)
    return t ? t.length : 0
  },
}
