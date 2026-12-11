// ≈ Game/Gen/Core.lua：程序生成的楼（M3）的公共部分：格子、画法、楼体（楼层 / 外墙 / 窗 / 门 / 柱 / 楼梯 / 屋顶）、碎块、外壳。
// 输出和城市包楼一样的数据（SyntyData：格子种类、碎块、色板贴图外壳），砸、塌、碎块、室内道具、存档、按栋激活都走同一套代码。
// 外观：城市包色板上的纯色块（墙色、屋顶、窗玻璃、檐口……），和城市包的楼放在一起不突兀。
//
// 下标约定（和原版不同）：原版格子下标 1 基（1 + x + nx*(y + ny*z)），这里 0 基（x + nx*(y + ny*z)）；
// 碎块号原版 1 基，这里 0 基（pieceOf 没有碎块的格是 -1）；顶点 / 三角形下标原版就是 0 基，不变。
// 原版的 Yield.tick（分帧让出）这里不做：生成是同步的（耗时见 tools/tests/gen.test.mjs 打印的基线）。
import { luaMod } from '../lua-compat'

// 格子种类（和 Synty 一致）
const K_OUT = 0, K_AIR = 1, K_OPEN = 3, K_PATH = 4
const K_WALL = 10, K_ROOF = 11, K_SLAB = 12, K_PART = 13, K_COL = 14, K_GLASS = 15, K_STAIR = 16
export const K = {
  OUT: K_OUT, AIR: K_AIR, OPEN: K_OPEN, PATH: K_PATH,
  WALL: K_WALL, ROOF: K_ROOF, SLAB: K_SLAB, PART: K_PART, COL: K_COL, GLASS: K_GLASS, STAIR: K_STAIR,
}

//////////////////////////////////////////////////////////////// 色板（城市包贴图 PolygonMinis_Texture_01 上的纯色块中心）
export interface Swatch { u: number, v: number, rgb: number[] }

function sw(x: number, y: number, hex: string): Swatch {
  const r = parseInt(hex.substring(0, 2), 16), g = parseInt(hex.substring(2, 4), 16), b = parseInt(hex.substring(4, 6), 16)
  return { u: (x + 0.5) / 1024, v: (y + 0.5) / 1024, rgb: [r / 255, g / 255, b / 255] }
}

/** 色块（原版 Core.SW，顺序照抄；SW_NAMES 的下标 + 1 就是格子上记的颜色号，0 = 没写） */
export const SW: Record<string, Swatch> = {
  roofDark: sw(165, 401, '444a4e'), roofBrown: sw(48, 401, '614637'), trim: sw(126, 355, 'a49e96'),
  concrete: sw(691, 449, '939393'), steel: sw(848, 241, '537998'), lightSteel: sw(243, 311, 'a8acb1'),
  glass: sw(672, 95, 'a3c3d3'), pane: sw(470, 260, '223a57'), frame: sw(440, 210, 'abb2ac'),
  yellow: sw(397, 50, 'd1a44c'), white: sw(801, 449, 'dbdbdb'), red: sw(475, 379, 'b22234'),
  brick: sw(231, 50, '944741'), rust: sw(48, 355, '7f5b46'), dark: sw(165, 446, '34373a'),
  green: sw(452, 50, '619153'), wood: sw(287, 95, '90643d'), stone: sw(126, 311, 'b3ada4'),
  cream: sw(87, 219, 'caba93'), warm: sw(314, 50, 'c6794e'), cement: sw(339, 219, '93918b'),
  blueGrey: sw(165, 311, '6f7a80'), beige: sw(68, 311, '95826e'),
}
export const SW_NAMES: string[] = Object.keys(SW)
const SW_LIST: Swatch[] = SW_NAMES.map(n => SW[n])
const SW_IDX: Record<string, number> = {}
SW_NAMES.forEach((n, i) => { SW_IDX[n] = i + 1 })

/** 色块名 → 颜色号（1 起；不认识的名字 / 空 = 0） */
export function swatchIndex(name: string | null | undefined): number {
  return (name && SW_IDX[name]) || 0
}

/** 主楼外墙可选的颜色（按种子挑） */
export const WALLS = ['cream', 'warm', 'cement', 'blueGrey', 'beige', 'stone', 'white', 'brick']

//////////////////////////////////////////////////////////////// 生成的楼的数据（和城市包楼 SyntyData 同形，0 基）
export interface GenData {
  name: string
  ver: number
  nx: number
  ny: number
  nz: number
  cell: number
  served: number[]
  wallColor: number[]
  roofColor: number[]
  /** 每格种类（0 基下标 x + nx*(y + ny*z)） */
  kinds: Uint8Array
  /** 格 → 碎块号（0 基；不是实心格 = -1） */
  pieceOf: Int32Array
  /** 碎块 → 锚点格（0 基下标） */
  pieceAnchor: Int32Array
  /** 碎块 → 第一个三角形（0 基） */
  pieceTriStart: Int32Array
  pieceTriCount: Int32Array
  /** 外壳顶点（米，相对格子原点）、贴图坐标 */
  vx: Float32Array
  vy: Float32Array
  vz: Float32Array
  vu: Float32Array
  vv: Float32Array
  /** 三角形顶点下标，3 个一组 */
  tri: Uint32Array
  generated: true
  /** 实心格数 */
  solid: number
}

//////////////////////////////////////////////////////////////// 楼体参数
export interface GenShellOpts {
  /** 每个占地格的层数（退台 / 拼合）；没有就都是 floors。下标 = x + nx*z */
  floorsAt?: ArrayLike<number> | null
  floors?: number
  /** 层高（格） */
  storey?: number
  /** 底层楼板所在格 */
  y0?: number
  /** 外墙色 */
  wall?: string
  /** 屋顶色 */
  roof?: string
  /** 开窗（默认开） */
  windows?: boolean
  winW?: number
  winH?: number
  winEvery?: number
  /** 一楼朝南整面玻璃（底商 / 裙楼） */
  shopFront?: boolean
  /** 柱网间距（米） */
  cols?: number
  /** 楼梯通到第几层（0 不修） */
  stairs?: number
  /** 女儿墙 */
  parapet?: boolean
  /** 门的个数（南 / 北各一） */
  doors?: number
  /** 底层要楼板（默认要） */
  groundSlab?: boolean
}

export interface ShellInfo {
  storey: number
  top: number
  doors: { x: number, z: number }[]
  stair?: { x: number, z: number, w: number, l: number, floors: number } | null
}

/** 平面格子集合：mask[x + nx*z] = 1；list 按 z、x 排好的键 */
export interface Mask { mask: Uint8Array, list: number[] }

//////////////////////////////////////////////////////////////// 格子
export class GenGrid {
  nx: number
  ny: number
  nz: number
  cell: number
  /** 每格种类（0 = 屋外） */
  k: Uint8Array
  /** 每格颜色号（swatchIndex；0 = 没写，按种类默认） */
  paint: Uint8Array
  /** 种类 → 默认色块名 */
  def: Record<number, string> = {}

  constructor(nx: number, ny: number, nz: number, cell: number) {
    this.nx = nx; this.ny = ny; this.nz = nz; this.cell = cell
    const n = nx * ny * nz
    this.k = new Uint8Array(n)
    this.paint = new Uint8Array(n)
    this.def[K_WALL] = 'cream'
    this.def[K_PART] = 'cream'
    this.def[K_ROOF] = 'roofDark'
    this.def[K_SLAB] = 'trim'
    this.def[K_COL] = 'concrete'
    this.def[K_GLASS] = 'pane'
    this.def[K_STAIR] = 'concrete'
  }

  /** 0 基下标 */
  i(x: number, y: number, z: number): number {
    return x + this.nx * (y + this.ny * z)
  }

  in(x: number, y: number, z: number): boolean {
    return x >= 0 && y >= 0 && z >= 0 && x < this.nx && y < this.ny && z < this.nz
  }

  /** 写一格（出界不写）；paint 不给就清掉颜色（和原版 paint[i] = nil 一样） */
  set(x: number, y: number, z: number, kind: number, paint?: string | null): void {
    if (x < 0 || y < 0 || z < 0 || x >= this.nx || y >= this.ny || z >= this.nz) return
    const i = x + this.nx * (y + this.ny * z)
    this.k[i] = kind
    this.paint[i] = paint ? (SW_IDX[paint] || 0) : 0
  }

  get(x: number, y: number, z: number): number {
    if (x < 0 || y < 0 || z < 0 || x >= this.nx || y >= this.ny || z >= this.nz) return K_OUT
    return this.k[x + this.nx * (y + this.ny * z)]
  }

  /** 实心盒子（含边界，格坐标） */
  box(x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, kind: number, paint?: string | null): void {
    const za = Math.max(0, z0), zb = Math.min(this.nz - 1, z1)
    const ya = Math.max(0, y0), yb = Math.min(this.ny - 1, y1)
    const xa = Math.max(0, x0), xb = Math.min(this.nx - 1, x1)
    const pi = paint ? (SW_IDX[paint] || 0) : 0
    for (let z = za; z <= zb; z++) {
      for (let y = ya; y <= yb; y++) {
        let i = xa + this.nx * (y + this.ny * z)
        for (let x = xa; x <= xb; x++, i++) { this.k[i] = kind; this.paint[i] = pi }
      }
    }
  }

  /** 米 → 格（四舍五入，至少 lo） */
  c(m: number, lo?: number): number {
    return Math.max(lo ?? 0, Math.floor(m / this.cell + 0.5))
  }

  /**
   * 按占地盖一栋楼：每层一块楼板、外圈外墙（开窗）、里面是房间空气、柱网、楼梯；每格按自己的层数封顶（退台 / 拼合楼）
   * ≈ G:Shell
   */
  shell(m: Mask, o: GenShellOpts): ShellInfo {
    const nx = this.nx, nzz = this.nz
    const mask = m.mask, list = m.list
    const c = this.cell
    const S = o.storey ?? this.c(3.3, 3)
    const y0 = o.y0 ?? 0
    const F = o.floors ?? 1
    const fl = o.floorsAt
    const wallP = o.wall
    // 键可能越界（门洞那里 x + k 会绕到下一行，原版同样如此）：越界 / 负数都当 0
    const floorsOf = (key: number): number => {
      if (fl) return (fl[key] as number) || 0
      return mask[key] ? F : 0
    }
    const fAt = (x: number, z: number): number => {
      if (x < 0 || z < 0 || x >= nx || z >= nzz) return 0
      return floorsOf(x + nx * z)
    }
    const P = this.c(o.winEvery ?? 3.0, 3)
    const W = this.c(o.winW ?? 1.25, 1)
    const sill = this.c(0.9, 1)
    const H = Math.min(S - sill - 1, this.c(o.winH ?? 1.25, 1))
    const wOff = Math.floor((P - W) / 2)
    const colP = o.cols ? this.c(o.cols, 3) : 0
    let maxF = 0
    for (const key of list) {
      const f = floorsOf(key)
      if (f > maxF) maxF = f
    }
    for (let f = 0; f < maxF; f++) {
      const yb = y0 + f * S
      for (const key of list) {
        const x = key % nx, z = Math.floor(key / nx)
        const nf = floorsOf(key)
        if (nf > f) {
          if (f > 0 || o.groundSlab !== false) this.set(x, yb, z, K_SLAB)
          // 这一层朝外的方向：1 西 2 东 4 南 8 北
          let b = 0
          if (fAt(x - 1, z) <= f) b |= 1
          if (fAt(x + 1, z) <= f) b |= 2
          if (fAt(x, z - 1) <= f) b |= 4
          if (fAt(x, z + 1) <= f) b |= 8
          for (let y = yb + 1; y <= yb + S - 1; y++) {
            if (b !== 0) {
              let kind = K_WALL
              const dy = y - yb - sill
              if (o.windows !== false && (b === 1 || b === 2 || b === 4 || b === 8)) {
                const t = (b <= 2) ? z : x
                const tm = t % P
                const inWin = tm >= wOff && tm < wOff + W
                if (dy >= 0 && dy < H && inWin) kind = K_GLASS
                if (o.shopFront && f === 0 && b === 4 && y > yb + 1 && y < yb + S - 1 && tm !== 0) kind = K_GLASS
              }
              this.set(x, y, z, kind, kind === K_WALL ? wallP : null)
            } else {
              const col = colP > 0 && (x % colP === Math.floor(colP / 2)) && (z % colP === Math.floor(colP / 2))
              this.set(x, y, z, col ? K_COL : K_AIR)
            }
          }
        }
      }
    }
    // 屋顶（每格在自己的层数上封顶）+ 女儿墙
    for (const key of list) {
      const x = key % nx, z = Math.floor(key / nx)
      const nf = floorsOf(key)
      if (nf > 0) {
        const yt = y0 + nf * S
        this.set(x, yt, z, K_ROOF, o.roof)
        if (o.parapet !== false) {
          if (fAt(x - 1, z) < nf || fAt(x + 1, z) < nf || fAt(x, z - 1) < nf || fAt(x, z + 1) < nf) {
            this.set(x, yt + 1, z, K_WALL, wallP)
          }
        }
      }
    }
    // 门：一楼南面 / 北面直墙中间开 1 米宽、2.25 米高的门洞
    const doorW = this.c(1.0, 1)
    const doorH = Math.min(S - 1, this.c(2.25, 2))
    const door = (dz: number): { x: number, z: number } | null => {
      let best: number | null = null, bx = 0
      let cx = 0
      for (const key of list) cx += key % nx
      cx = cx / Math.max(1, list.length)
      for (const key of list) {
        const x = key % nx, z = Math.floor(key / nx)
        if (floorsOf(key) > 0 && fAt(x, z + dz) === 0) {
          let ok = true
          for (let k = 0; k < doorW; k++) {
            if (floorsOf(x + k + nx * z) === 0 || fAt(x + k, z + dz) !== 0 || fAt(x + k, z - dz) === 0) ok = false
          }
          if (ok && fAt(x - 1, z) > 0 && fAt(x + doorW, z) > 0) {
            const d = Math.abs(x + doorW / 2 - cx) + (dz < 0 ? z : (this.nz - z)) * 0.25
            if (best === null || d < best) { best = d; bx = key }
          }
        }
      }
      if (best !== null) {
        const x = bx % nx, z = Math.floor(bx / nx)
        for (let k = 0; k < doorW; k++) {
          for (let y = y0 + 1; y <= y0 + doorH; y++) this.set(x + k, y, z, K_OPEN)
          this.set(x + k, y0 + 1, z - dz, K_PATH)
        }
        return { x, z }
      }
      return null
    }
    const info: ShellInfo = { storey: S, top: y0 + maxF * S, doors: [] }
    const nd = o.doors ?? 1
    if (nd >= 1) { const d = door(-1); if (d) info.doors.push(d) }
    if (nd >= 2) { const d = door(1); if (d) info.doors.push(d) }
    // 楼梯：两条并排的直跑，单数层走一条、双数层走另一条，上一层楼板在走的那条上开洞
    const stairsTo = Math.min(o.stairs ?? maxF, maxF - 1)
    if (stairsTo >= 1 && c <= 0.5) {
      info.stair = this.stairs(mask, list, floorsOf, y0, S, stairsTo, colP)
    }
    return info
  }

  /** 两条并排直跑楼梯（每级 1 格高 1 格深）；找一块离外墙至少 1 格、各层都在楼里的矩形（≈ G:Stairs） */
  stairs(mask: Uint8Array, list: number[], floorsOf: (k: number) => number, y0: number, S: number, upTo: number, colP: number) {
    const nx = this.nx
    const rw = this.c(1.0, 2)          // 一跑的宽
    const L = S                         // 一跑的长（格）
    const W2 = rw * 2 + 2, L2 = L + 4   // 连同两头 2 格、两边 1 格的余量
    const need = upTo + 1
    let best: number | null = null, bx = 0, bz = 0
    let sx = 0, sz = 0, n = 0
    for (const key of list) { sx += key % nx; sz += Math.floor(key / nx); n++ }
    const cx = sx / Math.max(1, n), cz = sz / Math.max(1, n)
    for (const key of list) {
      const x0 = key % nx, z0 = Math.floor(key / nx)
      let ok = true
      for (let dz = 0; dz < L2 && ok; dz++) {
        for (let dx = 0; dx < W2; dx++) {
          const k2 = (x0 + dx) + nx * (z0 + dz)
          if (x0 + dx >= nx || !mask[k2] || floorsOf(k2) < need) { ok = false; break }
        }
      }
      if (ok) {
        const d = Math.abs(x0 + W2 / 2 - cx) + Math.abs(z0 + L2 / 2 - cz)
        if (best === null || d < best) { best = d; bx = x0; bz = z0 }
      }
    }
    if (best === null) return null
    const ax = bx + 1, az = bz + 2      // 第一跑的西南角
    for (let f = 0; f < upTo; f++) {
      const yb = y0 + f * S
      const odd = f % 2 === 1
      const x0 = odd ? ax + rw : ax
      for (let s = 1; s <= S; s++) {
        // 双数层朝北走、单数层朝南走
        const z = odd ? (az + L - s) : (az + s - 1)
        for (let dx = 0; dx < rw; dx++) {
          for (let y = yb + 1; y <= yb + s; y++) this.set(x0 + dx, y, z, K_STAIR)
          for (let y = yb + s + 1; y <= yb + S - 1; y++) this.set(x0 + dx, y, z, K_PATH)
          if (s < S) this.set(x0 + dx, yb + S, z, K_PATH)   // 上一层楼板在这跑上开洞（最后一级和楼板齐平，留着）
        }
      }
      // 楼梯口：两头各留 2 格通道（不摆道具）
      for (let dx = 0; dx < rw * 2; dx++) {
        for (let dz = 1; dz <= 2; dz++) {
          this.set(ax + dx, yb + 1, az - dz, K_PATH)
          this.set(ax + dx, yb + 1, az + L - 1 + dz, K_PATH)
        }
      }
    }
    // 楼梯里的柱子不要（原版只改种类，不动颜色）
    if (colP > 0) {
      for (let dz = 0; dz < L; dz++) {
        for (let dx = 0; dx < rw * 2; dx++) {
          for (let y = y0 + 1; y <= y0 + upTo * S; y++) {
            const i = this.i(ax + dx, y, az + dz)
            if (this.k[i] === K_COL) this.k[i] = K_PATH
          }
        }
      }
    }
    return { x: ax, z: az, w: rw * 2, l: L, floors: upTo }
  }

  /**
   * 打包成和城市包楼一样的数据（≈ G:Finish）
   * @param name 缓存键 / 材质键用的名字
   * @param opts { block?: 碎块边长（格，默认 2）, wall?: 色块名, roof?: 色块名 }
   */
  finish(name: string, opts?: { block?: number, wall?: string, roof?: string }): GenData {
    opts = opts || {}
    const nx = this.nx, ny = this.ny, nz = this.nz, c = this.cell
    const N = nx * ny * nz
    const k = this.k, paint = this.paint, def = this.def
    const kinds = new Uint8Array(k)
    // 碎块：B×B×B 一块，玻璃单独成块
    const B = opts.block ?? 2
    const bx = Math.floor((nx + B - 1) / B), by = Math.floor((ny + B - 1) / B), bz = Math.floor((nz + B - 1) / B)
    const keyPid = new Int32Array(bx * by * bz * 2).fill(-1)
    const pieceOf = new Int32Array(N).fill(-1)
    const anchorL: number[] = []
    const cellsOf: number[][] = []
    let solidN = 0
    for (let i = 0; i < N; i++) {
      const kv = k[i]
      if (kv >= K_WALL) {
        solidN++
        const x = i % nx, y = Math.floor(i / nx) % ny, z = Math.floor(i / (nx * ny))
        const key = (Math.floor(x / B) + bx * (Math.floor(y / B) + by * Math.floor(z / B))) * 2 + (kv === K_GLASS ? 1 : 0)
        let p = keyPid[key]
        if (p < 0) {
          p = anchorL.length
          keyPid[key] = p
          anchorL.push(i)
          cellsOf.push([])
        }
        pieceOf[i] = p
        cellsOf[p].push(i)
      }
    }
    const np = anchorL.length
    // 外壳：朝屋外（种类 0 / 2、出界）的面；同一碎块里同一平面、同一颜色的面合成一个矩形
    const vx: number[] = [], vy: number[] = [], vz: number[] = [], vu: number[] = [], vv: number[] = [], tri: number[] = []
    let nv = 0, nt = 0
    const triStart = new Int32Array(np), triCount = new Int32Array(np)
    const outside = (x: number, y: number, z: number): boolean => {
      if (x < 0 || y < 0 || z < 0 || x >= nx || y >= ny || z >= nz) return true
      const kv = k[x + nx * (y + ny * z)]
      return kv === 0 || kv === 2
    }
    const quad = (p1: number[], p2: number[], p3: number[], p4: number[], n: number[], s: Swatch) => {
      // 按 EmitSkin 的法线公式（(b-a)×(c-a)）定绕向，朝外
      const ux = p2[0] - p1[0], uy = p2[1] - p1[1], uz = p2[2] - p1[2]
      const wx = p3[0] - p1[0], wy = p3[1] - p1[1], wz = p3[2] - p1[2]
      const cx = uy * wz - uz * wy
      const cy = uz * wx - ux * wz
      const cz = ux * wy - uy * wx
      if (cx * n[0] + cy * n[1] + cz * n[2] < 0) { const t = p2; p2 = p4; p4 = t }
      const base = nv
      for (const p of [p1, p2, p3, p4]) {
        vx.push(p[0]); vy.push(p[1]); vz.push(p[2]); vu.push(s.u); vv.push(s.v)
        nv++
      }
      tri.push(base, base + 1, base + 2, base, base + 2, base + 3)
      nt += 2
    }
    // 默认色块名 → 颜色号
    const defIdx: number[] = []
    for (let kv = 0; kv < 32; kv++) defIdx[kv] = def[kv] ? (SW_IDX[def[kv]] || -1) : -1
    const concreteIdx = SW_IDX.concrete
    for (let p = 0; p < np; p++) {
      triStart[p] = nt
      const t0 = nt
      // 分组：面方向 + 平面坐标 + 颜色 → 面上格子 (a, b)。键：fi + 8*(颜色号 + 64*平面)
      const groups = new Map<number, { fi: number, plane: number, s: number, cells: number[] }>()
      for (const i of cellsOf[p]) {
        const x = i % nx, y = Math.floor(i / nx) % ny, z = Math.floor(i / (nx * ny))
        const kv = k[i]
        // 原版：paint[i] or def[kv] or "concrete"（颜色名不在色板里时，下面 SW[...] or SW.concrete 兜底，结果同色）
        let si = paint[i]
        if (!si) si = defIdx[kv] > 0 ? defIdx[kv] : concreteIdx
        for (let fi = 1; fi <= 6; fi++) {
          const n = FACE[fi - 1]
          if (outside(x + n[0], y + n[1], z + n[2])) {
            let plane: number, a: number, b: number
            if (fi <= 2) { plane = x; a = z; b = y } else if (fi <= 4) { plane = y; a = x; b = z } else { plane = z; a = x; b = y }
            const gk = fi + 8 * (si + 64 * plane)
            let gl = groups.get(gk)
            if (!gl) { gl = { fi, plane, s: si, cells: [] }; groups.set(gk, gl) }
            gl.cells.push(a, b)
          }
        }
      }
      for (const gl of groups.values()) {
        const fi = gl.fi, plane = gl.plane, s = SW_LIST[gl.s - 1]
        const n = FACE[fi - 1]
        let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity
        const cl = gl.cells
        for (let j = 0; j < cl.length; j += 2) {
          const a = cl[j], b = cl[j + 1]
          if (a < a0) a0 = a
          if (a > a1) a1 = a
          if (b < b0) b0 = b
          if (b > b1) b1 = b
        }
        let rects: number[][]
        if ((a1 - a0 + 1) * (b1 - b0 + 1) === cl.length / 2) {
          rects = [[a0, a1, b0, b1]]
        } else {
          rects = []
          for (let j = 0; j < cl.length; j += 2) rects.push([cl[j], cl[j], cl[j + 1], cl[j + 1]])
        }
        // 平面位置：朝负方向的面在格子下沿，朝正方向的在上沿
        const pc = (plane + ((n[0] + n[1] + n[2]) > 0 ? 1 : 0)) * c
        for (const r of rects) {
          const A0 = r[0] * c, A1 = (r[1] + 1) * c, B0 = r[2] * c, B1 = (r[3] + 1) * c
          if (fi <= 2) {        // x 面：a = z, b = y
            quad([pc, B0, A0], [pc, B0, A1], [pc, B1, A1], [pc, B1, A0], n, s)
          } else if (fi <= 4) { // y 面：a = x, b = z
            quad([A0, pc, B0], [A1, pc, B0], [A1, pc, B1], [A0, pc, B1], n, s)
          } else {              // z 面：a = x, b = y
            quad([A0, B0, pc], [A1, B0, pc], [A1, B1, pc], [A0, B1, pc], n, s)
          }
        }
      }
      triCount[p] = nt - t0
    }
    // 断面 / 碎渣的颜色：外墙、屋顶里用得最多的颜色
    // （原版用 pairs 遍历挑最多的，并列时顺序不定；这里取先出现的那个）
    const cntW = new Map<number, number>(), cntR = new Map<number, number>()
    for (let i = 0; i < N; i++) {
      const kv = k[i]
      if (kv === K_WALL || kv === K_ROOF) {
        const si = paint[i] || (defIdx[kv] > 0 ? defIdx[kv] : 0)
        const t = kv === K_WALL ? cntW : cntR
        t.set(si, (t.get(si) || 0) + 1)
      }
    }
    const top = (t: Map<number, number>, fb: string): Swatch | undefined => {
      let best = -1, bn = -1
      for (const [si, n] of t) if (n > bn) { best = si; bn = n }
      if (best < 0) return SW[fb]
      return best > 0 ? SW_LIST[best - 1] : undefined
    }
    const wallS = (opts.wall ? SW[opts.wall] : top(cntW, def[K_WALL])) || SW.cream
    const roofS = (opts.roof ? SW[opts.roof] : top(cntR, def[K_ROOF])) || SW.roofDark
    return {
      name, ver: 3, nx, ny, nz, cell: c, served: [],
      wallColor: wallS.rgb, roofColor: roofS.rgb,
      kinds, pieceOf, pieceAnchor: Int32Array.from(anchorL), pieceTriStart: triStart, pieceTriCount: triCount,
      vx: Float32Array.from(vx), vy: Float32Array.from(vy), vz: Float32Array.from(vz),
      vu: Float32Array.from(vu), vv: Float32Array.from(vv), tri: Uint32Array.from(tri),
      generated: true, solid: solidN,
    }
  }
}

// 六个面的法线（顺序同原版 FACE）
const FACE: number[][] = [[-1, 0, 0], [1, 0, 0], [0, -1, 0], [0, 1, 0], [0, 0, -1], [0, 0, 1]]

/** 新建格子（≈ Core.Grid） */
export function grid(nx: number, ny: number, nz: number, cell: number): GenGrid {
  return new GenGrid(nx, ny, nz, cell)
}

//////////////////////////////////////////////////////////////// 占地（平面上的格子集合）
/** 点在不在多边形里（射线法，≈ Core.Inside）；ring 是 [x, z] 点列 */
export function inside(px: number, pz: number, ring: number[][]): boolean {
  let c = false
  const n = ring.length
  for (let i = 0; i < n; i++) {
    const a = ring[i], b = ring[(i + 1) % n]
    if ((a[1] > pz) !== (b[1] > pz)) {
      if (px < a[0] + (pz - a[1]) * (b[0] - a[0]) / (b[1] - a[1])) c = !c
    }
  }
  return c
}

/** 平面格子集合：polys（外轮廓，取并）减去 holes；坐标是米，相对格子原点（≈ Core.MaskPolys） */
export function maskPolys(g: GenGrid, polys: number[][][], holes?: number[][][] | null): Mask {
  const mask = new Uint8Array(g.nx * g.nz)
  const list: number[] = []
  const c = g.cell
  for (let z = 0; z < g.nz; z++) {
    const pz = (z + 0.5) * c
    for (let x = 0; x < g.nx; x++) {
      const px = (x + 0.5) * c
      let hit = false
      for (const r of polys) {
        if (inside(px, pz, r)) { hit = true; break }
      }
      if (hit && holes) {
        for (const r of holes) {
          if (inside(px, pz, r)) { hit = false; break }
        }
      }
      if (hit) {
        const key = x + g.nx * z
        mask[key] = 1
        list.push(key)
      }
    }
  }
  return { mask, list }
}

/** 矩形占地（米，相对格子原点；≈ Core.MaskRect） */
export function maskRect(g: GenGrid, x: number, z: number, w: number, d: number): Mask {
  return maskPolys(g, [[[x, z], [x + w, z], [x + w, z + d], [x, z + d]]])
}

/** Lua 的 % 在下面几个生成器里会碰到负数（看台环的角度），统一用这个 */
export const mod = luaMod
