// ≈ 原版 scripts/Game/Synty.lua：城市包（Synty POLYGON MINI City）建筑 / 装饰的离线数据解码、变体（转向 / 镜像 / 换色）、
// 片区拼接、Wall 蓝图、外壳三角形（按碎块）生成。纯逻辑，不 import 'cc'。
//
// 数据：原版 assets/Data/Synty/{,Decor/,Proxy/}<名>.json 里 base64 的二进制，已由 tools/sync-assets.mjs 原样解出来放在
// assets/resources/synty/{bld,decor,proxy}/<名>.bin；楼梯连通楼层（JSON 里的 served）在 data/synty-served.ts。
// 这里不读文件：渲染 / 启动层先把 .bin 读成 Uint8Array，用 setLoader 注册一个同步取数据的函数（见 setLoader）。
//
// ---------------- 0 基 / 1 基换算（重要） ----------------
//   格子线性下标  Lua: 1 + x + nx*(y + ny*z)     →  TS: x + nx*(y + ny*z)
//   kinds         Lua: 字符串，string.byte(kinds, i) →  TS: Uint8Array，kinds[i]（i 为 0 基）
//   pieceOf       Lua: 表，1 基格子 → 1 基碎块号（不在碎块里为 nil）
//                 TS: Int32Array（长度 = 格子数），0 基格子 → 0 基碎块号，不在碎块里为 -1
//   pieceAnchor   Lua: 1 基碎块 → 1 基格子；TS: 0 基碎块 → 0 基格子
//   pieceTriStart / pieceTriCount  Lua: 1 基碎块 → 0 基三角形；TS: 0 基碎块 → 0 基三角形（三角形号本来就是 0 基）
//   vx/vy/vz/vu/vv  两边都是 0 基顶点号；tri  Lua: 1 基表里存 0 基顶点号；TS: tri[3t + k]（t 为 0 基三角形）
//   碎块号列表（emitSkin 的 pieces、chunkPieces 等）一律 0 基
//   换色 pal：两边都是 1–6（0 = 原色）；PALETTES[pal - 1] 是第 pal 套
//   装饰 pieces：Lua 1 基表；TS 0 基数组（decorMesh 的 piece 参数也是 0 基，null = 整件）
//
// 分帧（≈ 原版 Game/Yield.lua）：按栋激活在后台解析楼型时用 loadSteps / loadVariantSteps（生成器，攒够一批活 yield 一次，
// 让出点照原版 Synty.lua 的 Yield.tick）；同步的 load / loadVariant / decodeBuilding / recolor 跑的是同一份代码（不让出），结果一样。
// 解码一栋大楼（Apartments_Block_01 约 0.8MB）+ 镜像换色在 node 里冷启动 5–10 毫秒。
import { CONFIG } from './data/config'
import { SYNTY_SERVED } from './data/synty-served'
import { SYNTY_VARIANTS } from './data/synty-variants'
import { MeshBuf, MeshData } from './geom'
import type { WallDef } from './wall'

// ---------------------------------------------------------------- 分帧（≈ 原版 Game/Yield.lua）
// 放在这里是因为 wall.ts 要 import 本文件（反过来会循环引用）；wall.ts 原样转出去。

/**
 * 分帧计数（≈ 原版 Yield.tick）：分帧干活时每做一点记一笔，攒够 batch 单位就该让出一次（生成器 yield 一下）。
 * 单位沿用原版：比如 Wall 格子填色每 2048 格记 300、支撑传播每处理 512 格记 160、Synty 碎块号每 1024 格记 128……
 * 原版是全局一个计数；这里每个生成器各带一个（不给就自己建一个），只影响在哪儿让出，不影响结果。
 */
export class YieldBatch {
  /** 已经攒了多少单位 */
  n = 0
  /** 攒够多少让出一次（原版 3000） */
  batch: number
  constructor(batch = 3000) { this.batch = batch }
  /** 记 k 单位活；返回 true = 攒够一批了，调用方该 yield 一次 */
  tick(k: number): boolean {
    this.n += k
    if (this.n >= this.batch) { this.n = 0; return true }
    return false
  }
}

/** 把一个分帧生成器一口气跑完，返回它的结果（同步 API 用这个跑同一份代码） */
export function runSteps<T>(g: Generator<void, T, void>): T {
  let r = g.next()
  while (!r.done) r = g.next()
  return r.value
}

// ---------------------------------------------------------------- 格子种类（与导出脚本一致；Synty.lua 第 18–20 行）
// 1 = 房间里的空气（v2：和屋里连通的都算；v1：离外面 3 格以上）；3 = 门洞 / 破窗；4 = 通道（门口、楼梯间，不摆道具）
export const K_OUT = 0, K_AIR = 1, K_SHALLOW = 2, K_OPEN = 3, K_PATH = 4
export const K_WALL = 10, K_ROOF = 11, K_SLAB = 12, K_PART = 13, K_COL = 14
export const K_GLASS = 15, K_STAIR = 16

/** 6 套换色：{ id, name, u, v, rgb }；第 pal 套（1–6）是 PALETTES[pal - 1] */
export const PALETTES: { id: string; name: string; u: number; v: number; rgb: number[] }[] = SYNTY_VARIANTS.palettes

/** 房间里的空气（断面朝它要画出来）≈ Synty.IsRoomAir */
export function isRoomAir(k: number | undefined | null): boolean {
  return k === 1 || k === 3 || k === 4
}

/** 变体的外壳顶点变换（画的时候现算） */
export interface SyntyXf { steps: number; mirror: boolean; W: number; D: number }

/** 片区里每栋楼占的格子范围 */
export interface SyntyRegion { name: string; x0: number; x1: number; z0: number; z1: number }

/** ≈ 原版 SyntyData（字段照 Synty.lua 第 29–56 行的 ---@field；下标换算见文件头） */
export interface SyntyData {
  name: string
  /** 变体的原模型名 */
  base?: string
  /** 变体参数 { rot, mirror, pal } */
  variant?: { rot: number; mirror: boolean; pal: number }
  /** 导出时的格子尺寸（米） */
  cell?: number
  /** 换色时改了多少个三角形 */
  recolored?: number
  /** 程序生成的楼（Gen） */
  generated?: boolean
  /** 实心格数（生成的楼才有） */
  solid?: number
  /** 变体的外壳顶点变换 */
  xf?: SyntyXf
  ver?: number
  nx: number
  ny: number
  nz: number
  /** 楼梯连通的各层地面高度（格） */
  served: number[]
  /** 拼起来的片区（combine）：楼梯能走上去的层数（几栋里最多的；原版 0d4b045，只给开工「先拆上层」提醒用） */
  floors?: number
  wallColor: number[]
  roofColor: number[]
  /** 每格 1 字节的种类，下标 x + nx*(y + ny*z)（y 朝上） */
  kinds: Uint8Array
  /** 0 基格子 → 0 基碎块号；-1 = 不在碎块里 */
  pieceOf: Int32Array
  /** 碎块 → 锚点格子（0 基） */
  pieceAnchor: ArrayLike<number>
  /** 碎块 → 第一个三角形（0 基） */
  pieceTriStart: ArrayLike<number>
  pieceTriCount: ArrayLike<number>
  /** 顶点（米，相对格子原点），0 基 */
  vx: ArrayLike<number>
  vy: ArrayLike<number>
  vz: ArrayLike<number>
  vu: ArrayLike<number>
  vv: ArrayLike<number>
  /** 三角形顶点号（0 基），3 个一组 */
  tri: ArrayLike<number>
  /** 拼起来的片区：每栋楼占的格子范围 */
  regions?: SyntyRegion[]
}

// ---------------------------------------------------------------- 取数据

/** dir：'bld' 楼（原版 Data/Synty）、'decor' 装饰（Data/Synty/Decor）、'proxy' 按栋激活的静态代理（Data/Synty/Proxy） */
export type SyntyDir = 'bld' | 'decor' | 'proxy'
export type SyntyLoader = (dir: SyntyDir, name: string) => Uint8Array | null | undefined

let loader_: SyntyLoader | null = null

/**
 * 注册取数据的函数：给目录和名字，同步返回 .bin 的字节（没有返回 null）。
 * 游戏里：启动 / 进单前用 cc.resources 异步把要用的 synty/{bld,decor,proxy}/<名>.bin 读好放进表里，这里同步查表。
 * 测试里：直接 readFileSync。
 */
export function setLoader(fn: SyntyLoader | null): void {
  loader_ = fn
}

const cache_ = new Map<string, SyntyData>()

class Reader {
  dv: DataView
  p = 0
  constructor(public b: Uint8Array) {
    this.dv = new DataView(b.buffer, b.byteOffset, b.byteLength)
  }
  u8(): number { return this.b[this.p++] }
  u16(): number { const v = this.dv.getUint16(this.p, true); this.p += 2; return v }
  u32(): number { const v = this.dv.getUint32(this.p, true); this.p += 4; return v }
  f32(): number { const v = this.dv.getFloat32(this.p, true); this.p += 4; return v }
  magic(): string { const s = String.fromCharCode(this.b[this.p], this.b[this.p + 1], this.b[this.p + 2], this.b[this.p + 3]); this.p += 4; return s }
}

type HeadKinds = { ver: number; nx: number; ny: number; nz: number; cell: number; colors: number[]; big: number; kinds: Uint8Array; ki: number }

// 解码的热循环都放在普通函数里、按区间做（生成器只管切段和让出）：Cocos 构建会把生成器转成状态机，
// 生成器里的循环变量会变成闭包变量、慢不少；放在普通函数里同步、分帧都一样快。

/** 行程编码一共多少格（从字节位置 p 起 nruns 段，每段 kind:u8 count:u16） */
function rleTotal(b: Uint8Array, p: number, nruns: number): number {
  let ki = 0
  for (let k = 0; k < nruns; k++, p += 3) ki += b[p + 1] | (b[p + 2] << 8)
  return ki
}

/** 行程编码 [k0, k1) 段填进 kinds，从格子 at 开始；返回填到哪 */
function rleRange(r: Reader, kinds: Uint8Array, k0: number, k1: number, at: number): number {
  for (let k = k0; k < k1; k++) {
    const kv = r.u8(), cnt = r.u16()
    if (kv !== 0) kinds.fill(kv, at, at + cnt)
    at += cnt
  }
  return at
}

/** 格子 [i0, i1) 里的实心格按顺序取碎块号（第 si 个实心格的碎块号在 bytes[ps + si*2]）；返回下一个 si */
function pieceOfRange(kinds: Uint8Array, bytes: Uint8Array, ps: number, nsolid: number, pieceOf: Int32Array, i0: number, i1: number, si: number): number {
  for (let i = i0; i < i1; i++) {
    if (kinds[i] >= K_WALL) {
      if (si < nsolid) pieceOf[i] = bytes[ps + si * 2] | (bytes[ps + si * 2 + 1] << 8)
      si++
    }
  }
  return si
}

/** 顶点 [i0, i1)，从字节位置 p 读；返回读到哪 */
function vertRange(dv: DataView, p: number, i0: number, i1: number, vx: Float64Array, vy: Float64Array, vz: Float64Array, vu: Float64Array, vv: Float64Array): number {
  for (let i = i0; i < i1; i++, p += 10) {
    vx[i] = dv.getUint16(p, true) * 0.001
    vy[i] = dv.getUint16(p + 2, true) * 0.001
    vz[i] = dv.getUint16(p + 4, true) * 0.001
    vu[i] = dv.getUint16(p + 6, true) / 65535
    vv[i] = dv.getUint16(p + 8, true) / 65535
  }
  return p
}

/** 三角形顶点号 [i0, i1)，从字节位置 p 读（big = 1 是 u32）；返回读到哪 */
function triRange(dv: DataView, p: number, big: boolean, tri: Uint32Array, i0: number, i1: number): number {
  if (big) {
    for (let i = i0; i < i1; i++, p += 4) tri[i] = dv.getUint32(p, true)
  } else {
    for (let i = i0; i < i1; i++, p += 2) tri[i] = dv.getUint16(p, true)
  }
  return p
}

/** 读 CHLB 头和种类（行程编码），返回读到的位置；Load 和 ReadKinds 共用 */
function readHeadKinds(r: Reader): HeadKinds | null {
  return runSteps(readHeadKindsSteps(r, null))
}

/** readHeadKinds 的分帧版（原版每 256 段行程记 200，Synty.lua 第 160 行）；ys = null 一口气做完 */
function* readHeadKindsSteps(r: Reader, ys: YieldBatch | null): Generator<void, HeadKinds | null, void> {
  if (r.b.length < 27 || r.magic() !== 'CHLB') return null
  const ver = r.u16(), nx = r.u16(), ny = r.u16(), nz = r.u16(), cell = r.f32()
  const colors = [r.u8(), r.u8(), r.u8(), r.u8(), r.u8(), r.u8()]
  const big = r.u8()
  const nruns = r.u32()
  // 先数一遍总长（正常等于 nx*ny*nz）
  const ki = rleTotal(r.b, r.p, nruns)
  const kinds = new Uint8Array(Math.max(ki, nx * ny * nz))
  let at = 0
  const sl = ys ? 256 : Math.max(nruns, 1)
  for (let k0 = 0; k0 < nruns; k0 += sl) {
    at = rleRange(r, kinds, k0, Math.min(nruns, k0 + sl), at)
    if (ys && ys.tick(200)) yield
  }
  return { ver, nx, ny, nz, cell, colors, big, kinds, ki }
}

/**
 * 解码一栋楼的 CHLB 二进制（≈ Synty.Load 去掉读文件、缓存的部分）。
 * 格式（小端）：'CHLB' ver:u16 nx ny nz:u16 cell:f32 | 外墙 rgb、屋顶 rgb、big:u8 |
 *   nruns:u32 { kind:u8 count:u16 } | nsolid:u32 { 碎块号:u16 }（按线性下标顺序的实心格）|
 *   npieces:u32 { 锚点格:u32 三角形数:u16 } | nverts:u32 { x y z:u16(毫米) u v:u16(/65535) } | ntri:u32 { 顶点号:u16 或 u32(big=1) }×3
 */
export function decodeBuilding(name: string, bytes: Uint8Array, served?: number[]): SyntyData | null {
  return runSteps(decodeBuildingSteps(name, bytes, served, null))
}

/**
 * decodeBuilding 的分帧版：让出点照原版 Synty.Load（第 81–204 行）——碎块号每 1024 格记 128（外加读数每个 1/4）、
 * 顶点每 256 个记 128 + 320（读数）、三角形读数每个 1/4。ys = null 一口气做完。
 */
export function* decodeBuildingSteps(name: string, bytes: Uint8Array, served: number[] | undefined, ys: YieldBatch | null): Generator<void, SyntyData | null, void> {
  const r = new Reader(bytes)
  const h = yield* readHeadKindsSteps(r, ys)
  if (!h) return null
  const { nx, ny, nz, kinds, ki } = h
  const c = h.colors
  // 实心格的碎块号
  const nsolid = r.u32()
  const pieceOf = new Int32Array(kinds.length).fill(-1)
  let si = 0
  const ps = r.p
  const sl = ys ? 1024 : Math.max(ki, 1)
  for (let i0 = 0; i0 < ki; i0 += sl) {
    const s0 = si
    si = pieceOfRange(kinds, bytes, ps, nsolid, pieceOf, i0, Math.min(ki, i0 + sl), si)
    if (ys && ys.tick(128 + ((si - s0) >> 2))) yield
  }
  r.p += nsolid * 2
  // 碎块表
  const npieces = r.u32()
  const pieceAnchor = new Int32Array(npieces)
  const pieceTriStart = new Int32Array(npieces)
  const pieceTriCount = new Int32Array(npieces)
  let acc = 0
  for (let p = 0; p < npieces; p++) {
    pieceAnchor[p] = r.u32()
    const tc = r.u16()
    pieceTriStart[p] = acc
    pieceTriCount[p] = tc
    acc += tc
  }
  // 顶点
  const nverts = r.u32()
  const vx = new Float64Array(nverts), vy = new Float64Array(nverts), vz = new Float64Array(nverts)
  const vu = new Float64Array(nverts), vv = new Float64Array(nverts)
  const dv = r.dv
  let p = r.p
  const sv = ys ? 256 : Math.max(nverts, 1)
  for (let i0 = 0; i0 < nverts; i0 += sv) {
    p = vertRange(dv, p, i0, Math.min(nverts, i0 + sv), vx, vy, vz, vu, vv)
    if (ys && ys.tick(448)) yield
  }
  r.p = p
  const ntri = r.u32()
  const tri = new Uint32Array(ntri * 3)
  const nidx = ntri * 3
  p = r.p
  const st = ys ? 4096 : Math.max(nidx, 1)
  for (let i0 = 0; i0 < nidx; i0 += st) {
    p = triRange(dv, p, h.big === 1, tri, i0, Math.min(nidx, i0 + st))
    if (ys && ys.tick(1024)) yield
  }
  r.p = p
  return {
    name, ver: h.ver, nx, ny, nz, served: (served || SYNTY_SERVED[name] || []).slice(), cell: h.cell,
    wallColor: [c[0] / 255, c[1] / 255, c[2] / 255], roofColor: [c[3] / 255, c[4] / 255, c[5] / 255],
    kinds, pieceOf, pieceAnchor, pieceTriStart, pieceTriCount, vx, vy, vz, vu, vv, tri,
  }
}

/** 读取并解码一栋楼的数据（带缓存）≈ Synty.Load；没有数据返回 null */
export function load(name: string): SyntyData | null {
  return runSteps(loadSteps(name, null))
}

/**
 * load 的分帧版（按栋激活在后台解析用）：生成器，攒够一批活 yield 一次，跑完返回数据（结果和 load 一样、也进缓存）。
 * 中途别处同步 load 了同一栋：跑完时用缓存里那份（同一栋只留一份数据）。
 * @param ys 分帧计数（不给就新建一个，原版批量 3000；传 null = 不让出）
 */
export function* loadSteps(name: string, ys: YieldBatch | null = new YieldBatch()): Generator<void, SyntyData | null, void> {
  const d = cache_.get(name)
  if (d) return d
  const bytes = loader_ ? loader_('bld', name) : null
  if (!bytes) {
    console.warn('[Synty] 找不到数据 ' + name)
    return null
  }
  const nd = yield* decodeBuildingSteps(name, bytes, undefined, ys)
  if (!nd) {
    console.warn('[Synty] 数据格式不对 ' + name)
    return null
  }
  const again = cache_.get(name)
  if (again) return again
  cache_.set(name, nd)
  return nd
}

/** 只读格子种类（测试用，不缓存）≈ Synty.ReadKinds；kinds 下标 x + nx*(y + ny*z)（0 基） */
export function readKinds(name: string): { nx: number; ny: number; nz: number; kinds: Uint8Array; served: number[] } | null {
  const bytes = loader_ ? loader_('bld', name) : null
  if (!bytes) return null
  const h = readHeadKinds(new Reader(bytes))
  if (!h) return null
  return { nx: h.nx, ny: h.ny, nz: h.nz, kinds: h.kinds, served: (SYNTY_SERVED[name] || []).slice() }
}

/** 放掉一栋楼型的解析缓存 ≈ Synty.Release */
export function release(name: string): void {
  cache_.delete(name)
}

/** ≈ Synty.IsLoaded */
export function isLoaded(name: string): boolean {
  return cache_.has(name)
}

// ---------------------------------------------------------------- 材质注册、片区、蓝图

/** registerMaterials 的选项：每种格子 { base = 基础材质键, span = 支撑跨度（格）, name = 显示名 } */
export interface KindMatOpt { base?: string; span?: number; name?: string }
export interface KindMatOpts { wall?: KindMatOpt; roof?: KindMatOpt; slab?: KindMatOpt; part?: KindMatOpt; col?: KindMatOpt; glass?: KindMatOpt; stair?: KindMatOpt; inner?: KindMatOpt }
/** 格子种类 → 材质键；inner = 屋里粉刷面 */
export interface KindMats { [kind: number]: string; inner: string }

function luaStr(v: any): string {
  return v === undefined || v === null ? 'nil' : String(v)
}

/** Lua 的真值：只有 nil / false 算假（0 和 '' 都算真） */
function lt(v: any): boolean {
  return v !== undefined && v !== null && v !== false
}

/**
 * ≈ Synty.RegisterMaterials：为这栋楼注册材质（每种格子各一份克隆，断面 / 碎渣颜色、跨度可单独设），返回 种类 → 材质键。
 * 和原版一样直接往 CONFIG.Materials 里加（键 "wall:<模型名>[@base/span/name]"），已有就不覆盖。
 * 这不是建 Material，只是材质定义表，Wall 的血量 / 硬度 / 跨度 / 色调都查它。
 */
export function registerMaterials(d: SyntyData, opts?: KindMatOpts | null): KindMats {
  const o_ = opts || {}
  const M = CONFIG.Materials
  const clone = (kindName: string, defaultBase: string, color: number[] | null): string => {
    const o: KindMatOpt = (o_ as any)[kindName] || {}
    // 键里带上材质组：同一个模型在街道合同（自定材质）和大地块（默认材质）里各用各的
    let key = kindName + ':' + d.name
    if (lt(o.base) || lt(o.span) || lt(o.name)) key = key + '@' + luaStr(o.base) + '/' + luaStr(o.span) + '/' + luaStr(o.name)
    if (M[key]) return key
    const b = M[lt(o.base) ? o.base : defaultBase] || M.brick
    const t: any = {}
    for (const k in b) t[k] = b[k]
    if (color) {
      const r = color[0] * 0.82, g = color[1] * 0.80, bl = color[2] * 0.78
      t.tones = [
        [r, g, bl], [r * 0.92, g * 0.92, bl * 0.92],
        [Math.min(1, r * 1.06), Math.min(1, g * 1.06), Math.min(1, bl * 1.06)], [r * 0.86, g * 0.86, bl * 0.86],
      ]
      t.pattern = 'solid'
    }
    if (lt(o.span)) t.span = o.span
    if (lt(o.name)) t.name = o.name
    M[key] = t
    return key
  }
  const out: any = {}
  out[K_WALL] = clone('wall', 'brick', d.wallColor)
  out[K_ROOF] = clone('roof', 'concrete', d.roofColor)
  out[K_SLAB] = clone('slab', 'rc', null)
  out[K_PART] = clone('part', 'brick', null)
  out[K_COL] = clone('col', 'rc', null)
  out[K_GLASS] = clone('glass', 'glass', null)
  out[K_STAIR] = clone('stair', 'concrete', null)
  out.inner = clone('inner', 'plaster', null)
  return out as KindMats
}

/**
 * 片区：把几栋楼并排拼成一块地（一个可破坏体）≈ Synty.Combine。
 * parts = [[模型名, dx, dz], ...]，dx/dz 是这栋楼格子原点的偏移（格）；缓存键 "combo:" + key。
 */
export function combine(key: string, parts: [string, number, number][]): SyntyData | null {
  const ck = 'combo:' + key
  const cached = cache_.get(ck)
  if (cached) return cached
  const list: { d: SyntyData; dx: number; dz: number }[] = []
  let nx = 0, ny = 0, nz = 0
  for (const p of parts) {
    const d = load(p[0])
    if (!d) return null
    list.push({ d, dx: p[1], dz: p[2] })
    nx = Math.max(nx, p[1] + d.nx)
    ny = Math.max(ny, d.ny)
    nz = Math.max(nz, p[2] + d.nz)
  }
  const first = list[0].d
  const N = nx * ny * nz
  const kinds = new Uint8Array(N)
  const pieceOf = new Int32Array(N).fill(-1)
  let npieces = 0, nverts = 0, ntri3 = 0
  for (const e of list) { npieces += e.d.pieceAnchor.length; nverts += e.d.vx.length; ntri3 += e.d.tri.length }
  const pieceAnchor = new Int32Array(npieces), pieceTriStart = new Int32Array(npieces), pieceTriCount = new Int32Array(npieces)
  const vx = new Float64Array(nverts), vy = new Float64Array(nverts), vz = new Float64Array(nverts)
  const vu = new Float64Array(nverts), vv = new Float64Array(nverts)
  const tri = new Uint32Array(ntri3)
  const regions: SyntyRegion[] = []
  let pieceBase = 0, vertBase = 0, triBase = 0, triPos = 0
  const C = 0.25
  for (const e of list) {
    const { d, dx, dz } = e
    const dnx = d.nx, dny = d.ny
    const remap = (i0: number): number => {
      const x = i0 % dnx, y = Math.floor(i0 / dnx) % dny, z = Math.floor(i0 / (dnx * dny))
      return (x + dx) + nx * (y + ny * (z + dz))
    }
    const dk = d.kinds, dpo = d.pieceOf
    for (let i = 0; i < dk.length; i++) {
      const k = dk[i]
      if (k !== 0) {
        const j = remap(i)
        kinds[j] = k
        const p = dpo[i]
        if (p >= 0) pieceOf[j] = p + pieceBase
      }
    }
    const np = d.pieceAnchor.length
    for (let p = 0; p < np; p++) {
      pieceAnchor[p + pieceBase] = remap(d.pieceAnchor[p])
      pieceTriStart[p + pieceBase] = d.pieceTriStart[p] + triBase
      pieceTriCount[p + pieceBase] = d.pieceTriCount[p]
    }
    const nv = d.vx.length
    for (let i = 0; i < nv; i++) {
      vx[i + vertBase] = d.vx[i] + dx * C
      vy[i + vertBase] = d.vy[i]
      vz[i + vertBase] = d.vz[i] + dz * C
      vu[i + vertBase] = d.vu[i]
      vv[i + vertBase] = d.vv[i]
    }
    for (let i = 0; i < d.tri.length; i++) tri[triPos + i] = d.tri[i] + vertBase
    triPos += d.tri.length
    regions.push({ name: d.name, x0: Math.floor(dx), x1: Math.floor(dx + dnx - 1), z0: Math.floor(dz), z1: Math.floor(dz + d.nz - 1) })
    pieceBase += np
    vertBase += nv
    triBase += Math.floor(d.tri.length / 3)
  }
  // 楼梯能走上去的层数：取几栋里最多的那栋（原版 0d4b045 Synty.Combine：只给开工「先拆上层」提醒用；不设 served，开箱摆放照旧不按层限制）
  let floors = 1
  for (const e of list) floors = Math.max(floors, (e.d.served || []).length)
  const out: SyntyData = {
    name: ck, ver: 2, nx, ny, nz, served: [], floors, wallColor: first.wallColor, roofColor: first.roofColor,
    kinds, pieceOf, pieceAnchor, pieceTriStart, pieceTriCount, vx, vy, vz, vu, vv, tri, regions,
  }
  cache_.set(ck, out)
  return out
}

/** blueprint 的参数（照原版 def：name, label, origin, contract?, protected?, seed?, materials?…；其余字段原样抄进蓝图） */
export interface SyntyBlueprintDef {
  name: string
  label?: string
  origin: { x: number; y: number; z: number }
  contract?: boolean
  protected?: boolean
  seed?: number
  materials?: KindMatOpts | null
  /** 片区里每栋楼的材质组（模型名 → 选项） */
  regionMaterials?: Record<string, KindMatOpts>
  /** 直接给数据（片区 / 变体 / 生成的楼），不给就按模型名 load */
  data?: SyntyData
  jitter?: number
  /** 额外往蓝图里加格子 */
  extra?: (set: (x: number, y: number, z: number, mat: string | false | null) => void) => void
  [k: string]: any
}

/** 生成 Wall 用的蓝图 ≈ Synty.Blueprint（返回的对象直接 new Wall(bp)） */
export function blueprint(modelName: string, def: SyntyBlueprintDef): WallDef | null {
  const d = def.data || load(modelName)
  if (!d) return null
  const kindMat = registerMaterials(d.regions ? load(d.regions[0].name)! : d, def.materials)
  // 片区：每栋楼用自己的外墙色和材质组
  let regionMats: { x0: number; x1: number; mats: KindMats }[] | null = null
  if (d.regions) {
    regionMats = []
    for (const r of d.regions) {
      const rd = load(r.name)
      regionMats.push({
        x0: r.x0, x1: r.x1,
        mats: rd ? registerMaterials(rd, (def.regionMaterials && def.regionMaterials[r.name]) || def.materials) : kindMat,
      })
    }
  }
  const bp: any = {}
  for (const k in def) bp[k] = def[k]
  bp.nx = d.nx; bp.ny = d.ny; bp.nz = d.nz
  bp.material = kindMat[K_WALL]
  bp.innerMat = kindMat.inner      // 屋里看外墙 / 屋顶内侧用的粉刷色
  bp.skin = d
  bp.jitter = def.jitter ?? 0.045   // 原版 `def.jitter or 0.045`：传 0 就是 0
  type SetFn = (x: number, y: number, z: number, mat: string | false | null) => void
  // 扫下标 [i0, i1) 的格子，实心的按种类给材质
  const scan = (set: SetFn, i0: number, i1: number) => {
    const kinds = d.kinds
    const nx = d.nx, ny = d.ny
    for (let i = i0; i < i1; i++) {
      const k = kinds[i]
      if (k >= K_WALL) {
        const x = i % nx
        let km = kindMat
        if (regionMats) {
          for (const r of regionMats) {
            if (x >= r.x0 && x <= r.x1) { km = r.mats; break }
          }
        }
        set(x, Math.floor(i / nx) % ny, Math.floor(i / (nx * ny)), km[k] || bp.material)
      }
    }
  }
  const build = (set: SetFn) => {
    scan(set, 0, d.kinds.length)
    if (def.extra) def.extra(set)
  }
  // 分帧版（Wall.build 用）：同样顺序，每扫 16384 格 yield 一次（原版在 Wall.new 的 set 里每 512 次记一笔，见 wall.ts）
  build.steps = function* (set: SetFn): Generator<void, void, void> {
    const n = d.kinds.length
    for (let i0 = 0; i0 < n; i0 += 16384) {
      scan(set, i0, Math.min(n, i0 + 16384))
      yield
    }
    if (def.extra) def.extra(set)
  }
  bp.build = build
  return bp as WallDef
}

// ---------------------------------------------------------------- 变体（M3）：四个朝向、左右镜像、6 套换色

export interface VariantOpt { rot?: number; mirror?: boolean; pal?: number }

/** 变体参数规整：rot 0/90/180/270 → steps 0–3，mirror，pal 0–6 */
export function variantParts(v?: VariantOpt | null): { steps: number; mirror: boolean; pal: number } {
  if (!v) return { steps: 0, mirror: false, pal: 0 }
  const steps = ((Math.floor((v.rot || 0) / 90 + 0.5) % 4) + 4) % 4
  let pal = Math.floor(v.pal || 0)
  if (pal < 0 || pal > PALETTES.length) pal = 0
  return { steps, mirror: !!v.mirror, pal }
}

/** 变体的缓存键：原样（不转、不镜像、原色）就是模型名 ≈ Synty.VariantKey */
export function variantKey(name: string, v?: VariantOpt | null): string {
  const { steps, mirror, pal } = variantParts(v)
  if (steps === 0 && !mirror && pal === 0) return name
  return `${name}|r${steps * 90}${mirror ? 'm' : ''}|p${pal}`
}

/** 变体的占地（格数，x 方向宽、z 方向深）：转 90° / 270° 宽深互换 ≈ Synty.VariantDims */
export function variantDims(nx: number, nz: number, v?: VariantOpt | null): [number, number] {
  const { steps } = variantParts(v)
  if (steps % 2 === 1) return [nz, nx]
  return [nx, nz]
}

/** 格子坐标系里的一个点（米）经过变体变换后的位置（和 loadVariant 的顶点变换一致）≈ Synty.VariantPoint */
export function variantPoint(nx: number, nz: number, x: number, z: number, v?: VariantOpt | null, cell?: number): [number, number] {
  const { steps, mirror } = variantParts(v)
  const c = cell || 0.25
  const Wm = nx * c, Dm = nz * c
  if (mirror) x = Wm - x
  if (steps === 1) return [z, Wm - x]
  if (steps === 2) return [Wm - x, Dm - z]
  if (steps === 3) return [Dm - z, x]
  return [x, z]
}

export interface RecolorResult {
  vx: ArrayLike<number>; vy: ArrayLike<number>; vz: ArrayLike<number>
  vu: ArrayLike<number>; vv: ArrayLike<number>; tri: ArrayLike<number>
  /** 换了色的三角形数 */
  changed: number
}

/**
 * ≈ Synty.lua 局部函数 recolor：主色三角形（三角形 uv 重心落在 SYNTY_VARIANTS.sig[name] 的色块矩形里）换到第 pal 套的色块。
 * 一个顶点既被主色三角形用、又被别的三角形用时，复制一份给主色三角形（追加在顶点表末尾），别的颜色不受影响。
 * 和原版的差别：原版按 pairs(sigTri) 的顺序给复制出的顶点编号（哈希顺序），这里按三角形号从小到大；几何完全一样。
 */
export function recolor(name: string, pal: number, vx: ArrayLike<number>, vy: ArrayLike<number>, vz: ArrayLike<number>,
  vu: ArrayLike<number>, vv: ArrayLike<number>, tri: ArrayLike<number>): RecolorResult {
  return runSteps(recolorSteps(name, pal, vx, vy, vz, vu, vv, tri, null))
}

/** 换色的中间状态（分帧时跨几步；热循环在下面几个普通函数里，理由见解码那里） */
interface RecolorWork {
  rects: number[][]
  P: { u: number; v: number }
  vx: ArrayLike<number>; vy: ArrayLike<number>; vz: ArrayLike<number>; vu: ArrayLike<number>; vv: ArrayLike<number>; tri: ArrayLike<number>
  /** 顶点 → 1 只被主色用 / 2 只被别的用 / 3 都有 */
  mark: Uint8Array
  /** 三角形是不是主色 */
  sigTri: Uint8Array
  changed: number
  nu: Float64Array | null; nv: Float64Array | null
  nx2: Float64Array | null; ny2: Float64Array | null; nz2: Float64Array | null
  nt: Uint32Array | null
  /** 顶点 → 复制出的新顶点号（-1 = 还没复制） */
  dup: Int32Array | null
  top: number
}

/** 三角形 [t0, t1)：重心落在主色块里的标出来，顶点记下被谁用 */
function recolorMark(w: RecolorWork, t0: number, t1: number): void {
  const tri = w.tri, vu = w.vu, vv = w.vv, rects = w.rects, mark = w.mark, sigTri = w.sigTri
  const K = 1024 / 3
  let changed = w.changed
  for (let t = t0; t < t1; t++) {
    const b = t * 3
    const a = tri[b], bb = tri[b + 1], c = tri[b + 2]
    const px = (vu[a] + vu[bb] + vu[c]) * K
    const py = (vv[a] + vv[bb] + vv[c]) * K
    let hit = false
    for (const r of rects) {
      if (px >= r[0] && px < r[2] + 1 && py >= r[1] && py < r[3] + 1) { hit = true; break }
    }
    const m = hit ? 1 : 2
    if (hit) { sigTri[t] = 1; changed++ }
    mark[a] |= m
    mark[bb] |= m
    mark[c] |= m
  }
  w.changed = changed
}

/** 顶点 [i0, i1) 的新 uv：只被主色用的换到色块，别的照旧 */
function recolorUV(w: RecolorWork, i0: number, i1: number): void {
  const mark = w.mark, nu = w.nu!, nv = w.nv!, vu = w.vu, vv = w.vv, P = w.P
  for (let i = i0; i < i1; i++) {
    if (mark[i] === 1) { nu[i] = P.u; nv[i] = P.v } else { nu[i] = vu[i]; nv[i] = vv[i] }
  }
}

/** 三角形 [t0, t1)：主色三角形用到的共用顶点换成复制出来的那份（第一次用到时复制） */
function recolorDup(w: RecolorWork, t0: number, t1: number): void {
  const sigTri = w.sigTri, nt = w.nt!, mark = w.mark, dup = w.dup!, P = w.P
  const vx = w.vx, vy = w.vy, vz = w.vz, nx2 = w.nx2!, ny2 = w.ny2!, nz2 = w.nz2!, nu = w.nu!, nv = w.nv!
  let top = w.top
  for (let t = t0; t < t1; t++) {
    if (!sigTri[t]) continue
    const b = t * 3
    for (let k = 0; k < 3; k++) {
      const i = nt[b + k]
      if (mark[i] === 3) {
        let j = dup[i]
        if (j < 0) {
          j = top++
          dup[i] = j
          nx2[j] = vx[i]; ny2[j] = vy[i]; nz2[j] = vz[i]; nu[j] = P.u; nv[j] = P.v
        }
        nt[b + k] = j
      }
    }
  }
  w.top = top
}

/** 数组前 n 个里等于 v 的个数 */
function countEq(a: Uint8Array, n: number, v: number): number {
  let c = 0
  for (let i = 0; i < n; i++) if (a[i] === v) c++
  return c
}

/** 拷前 n 个 */
function copyN(dst: Float64Array | Uint32Array, src: ArrayLike<number>, n: number): void {
  for (let i = 0; i < n; i++) dst[i] = src[i]
}

/** recolor 的分帧版：原版三角形每 512 个记 64、顶点每 1024 个记 64（Synty.lua 第 478、485 行），复制共用顶点这边也按三角形记 */
function* recolorSteps(name: string, pal: number, vx: ArrayLike<number>, vy: ArrayLike<number>, vz: ArrayLike<number>,
  vu: ArrayLike<number>, vv: ArrayLike<number>, tri: ArrayLike<number>, ys: YieldBatch | null): Generator<void, RecolorResult, void> {
  const rects: number[][] | undefined = SYNTY_VARIANTS.sig[name]
  const P = PALETTES[pal - 1]
  if (!rects || !P || pal < 1) return { vx, vy, vz, vu, vv, tri, changed: 0 }
  const ntri = Math.floor(tri.length / 3)
  const n = vu.length
  const w: RecolorWork = { rects, P, vx, vy, vz, vu, vv, tri, mark: new Uint8Array(n), sigTri: new Uint8Array(ntri), changed: 0,
    nu: null, nv: null, nx2: null, ny2: null, nz2: null, nt: null, dup: null, top: n }
  const st = ys ? 512 : Math.max(ntri, 1)
  for (let t0 = 0; t0 < ntri; t0 += st) {
    recolorMark(w, t0, Math.min(ntri, t0 + st))
    if (ys && ys.tick(64)) yield
  }
  const changed = w.changed
  if (changed === 0) return { vx, vy, vz, vu, vv, tri, changed: 0 }
  const shared = countEq(w.mark, n, 3)
  const total = n + shared
  const nu = w.nu = new Float64Array(total), nv = w.nv = new Float64Array(total)
  const sv = ys ? 1024 : Math.max(n, 1)
  for (let i0 = 0; i0 < n; i0 += sv) {
    recolorUV(w, i0, Math.min(n, i0 + sv))
    if (ys && ys.tick(64)) yield
  }
  if (shared === 0) return { vx, vy, vz, vu: nu, vv: nv, tri, changed }
  // 两种颜色共用的顶点：复制给主色三角形
  const nx2 = w.nx2 = new Float64Array(total), ny2 = w.ny2 = new Float64Array(total), nz2 = w.nz2 = new Float64Array(total)
  copyN(nx2, vx, n); copyN(ny2, vy, n); copyN(nz2, vz, n)
  const nt = w.nt = new Uint32Array(tri.length)
  copyN(nt, tri, tri.length)
  if (ys && ys.tick(n >> 4)) yield
  w.dup = new Int32Array(n).fill(-1)
  for (let t0 = 0; t0 < ntri; t0 += st) {
    recolorDup(w, t0, Math.min(ntri, t0 + st))
    if (ys && ys.tick(32)) yield
  }
  return { vx: nx2, vy: ny2, vz: nz2, vu: nu, vv: nv, tri: nt, changed }
}

/** 变体：格子 [i0, i1) 的种类、碎块号搬到变换后的位置 */
function variantRemap(bk: Uint8Array, bpo: Int32Array, kinds: Uint8Array, po: Int32Array, mapIdx: (i: number) => number, i0: number, i1: number): void {
  for (let i = i0; i < i1; i++) {
    const j = mapIdx(i)
    kinds[j] = bk[i]
    if (bpo[i] >= 0) po[j] = bpo[i]
  }
}

/** 每个下标都变换一下（碎块锚点） */
function mapAll(a: ArrayLike<number>, mapIdx: (i: number) => number): Int32Array {
  const out = new Int32Array(a.length)
  for (let p = 0; p < a.length; p++) out[p] = mapIdx(a[p])
  return out
}

/**
 * 读一栋楼的变体（带缓存）≈ Synty.LoadVariant：先镜像（x 翻转）、再按 90° 一步步转（(x, z) → (z, 宽 - x)），最后换主色。
 * 格子、碎块一起变换；外壳顶点不复制，画的时候按 xf 现算（emitSkin / skinPos）。不转不换色时和 load 同一份。
 */
export function loadVariant(name: string, v?: VariantOpt | null): SyntyData | null {
  return runSteps(loadVariantSteps(name, v, null))
}

/**
 * loadVariant 的分帧版（按栋激活在后台解析用）：生成器，攒够一批活 yield 一次，跑完返回数据（结果和 loadVariant 一样、也进缓存）。
 * 让出点照原版 Synty.LoadVariant：格子每一行记 nx/2、碎块记 500、换色见 recolorSteps；原模型没解析过的先分帧解析（loadSteps）。
 * 中途别处同步解析了同一个变体：跑完时用缓存里那份。
 * @param ys 分帧计数（不给就新建一个，原版批量 3000；传 null = 不让出）
 */
export function* loadVariantSteps(name: string, v?: VariantOpt | null, ys: YieldBatch | null = new YieldBatch()): Generator<void, SyntyData | null, void> {
  const key = variantKey(name, v)
  if (key === name) return yield* loadSteps(name, ys)
  const cached = cache_.get(key)
  if (cached) return cached
  const b = yield* loadSteps(name, ys)
  if (!b) return null
  const { steps, mirror: mir, pal } = variantParts(v)
  const nx = b.nx, ny = b.ny, nz = b.nz
  const c = b.cell || 0.25
  const Wm = nx * c, Dm = nz * c
  const [NX, NZ] = variantDims(nx, nz, v)
  const nd: SyntyData = {
    name: key, base: name, variant: { rot: steps * 90, mirror: mir, pal },
    ver: b.ver, nx: NX, ny, nz: NZ, cell: c, served: b.served,
    wallColor: b.wallColor, roofColor: b.roofColor,
    kinds: b.kinds, pieceOf: b.pieceOf, pieceAnchor: b.pieceAnchor,
    pieceTriStart: b.pieceTriStart, pieceTriCount: b.pieceTriCount,
    vx: b.vx, vy: b.vy, vz: b.vz, vu: b.vu, vv: b.vv, tri: b.tri,
  }
  if (steps !== 0 || mir) {
    const nxy = nx * ny, NXY = NX * ny
    const mapIdx = (i: number): number => {
      let x = i % nx
      const y = Math.floor(i / nx) % ny
      let z = Math.floor(i / nxy)
      if (mir) x = nx - 1 - x
      let X = x, Z = z
      if (steps === 1) { X = z; Z = nx - 1 - x } else if (steps === 2) { X = nx - 1 - x; Z = nz - 1 - z } else if (steps === 3) { X = nz - 1 - z; Z = x }
      return X + NX * y + NXY * Z
    }
    const N = nx * ny * nz
    const kinds = new Uint8Array(N)
    const po = new Int32Array(N).fill(-1)
    const bk = b.kinds, bpo = b.pieceOf
    // 一次一层 z（原版每一行 y 记 nx/2）
    const sl = ys ? Math.max(nxy, 1) : Math.max(N, 1)
    const k = ny * (nx >> 1)
    for (let i0 = 0; i0 < N; i0 += sl) {
      variantRemap(bk, bpo, kinds, po, mapIdx, i0, Math.min(N, i0 + sl))
      if (ys && ys.tick(k)) yield
    }
    nd.kinds = kinds
    nd.pieceOf = po
    nd.pieceAnchor = mapAll(b.pieceAnchor, mapIdx)
    nd.xf = { steps, mirror: mir, W: Wm, D: Dm }
    if (ys && ys.tick(500)) yield
  }
  if (pal > 0) {
    const r = yield* recolorSteps(name, pal, nd.vx, nd.vy, nd.vz, nd.vu, nd.vv, nd.tri, ys)
    nd.vx = r.vx; nd.vy = r.vy; nd.vz = r.vz; nd.vu = r.vu; nd.vv = r.vv; nd.tri = r.tri
    nd.recolored = r.changed
    nd.wallColor = PALETTES[pal - 1].rgb
  }
  const again = cache_.get(key)
  if (again) return again
  cache_.set(key, nd)
  return nd
}

// ---------------------------------------------------------------- 外壳三角形

/** 外壳第 i 个顶点（0 基）在格子坐标系里的位置（米），变体的转向 / 镜像算进去 ≈ Synty.SkinPos */
export function skinPos(d: SyntyData, i: number, out: number[] = [0, 0, 0]): number[] {
  let x = d.vx[i]
  const y = d.vy[i], z = d.vz[i]
  const xf = d.xf
  if (!xf) { out[0] = x; out[1] = y; out[2] = z; return out }
  if (xf.mirror) x = xf.W - x
  if (xf.steps === 1) { out[0] = z; out[1] = y; out[2] = xf.W - x }
  else if (xf.steps === 2) { out[0] = xf.W - x; out[1] = y; out[2] = xf.D - z }
  else if (xf.steps === 3) { out[0] = xf.D - z; out[1] = y; out[2] = x }
  else { out[0] = x; out[1] = y; out[2] = z }
  return out
}

/**
 * ≈ Synty.EmitSkin：把若干碎块（0 基碎块号）的外壳三角形追加进 buf（要带 uv 的 MeshBuf），坐标减去 offset（米）。
 * 每个三角形 3 个独立顶点、平面法线 (b-a)×(c-a)（退化三角形跳过，同原版）；变体镜像时交换后两个顶点保持法线朝外。
 * 每个碎块在 buf.groups 里记一段 { piece, start, count }（渲染层想单独藏某块外壳时用；没写出三角形的碎块不记）。
 * 返回写出的三角形数。
 */
export function emitSkin(buf: MeshBuf, d: SyntyData, pieces: ArrayLike<number>, offX = 0, offY = 0, offZ = 0): number {
  const vx = d.vx, vy = d.vy, vz = d.vz, vu = d.vu, vv = d.vv, tri = d.tri
  const starts = d.pieceTriStart, counts = d.pieceTriCount
  const xf = d.xf
  let steps = 0, mir = false, Wm = 0, Dm = 0
  if (xf) { steps = xf.steps; mir = xf.mirror; Wm = xf.W; Dm = xf.D }
  let emitted = 0
  const P = [0, 0, 0, 0, 0, 0, 0, 0, 0]
  const tx = (i: number, o: number) => {
    let x = vx[i]
    const z = vz[i]
    if (mir) x = Wm - x
    let X = x, Z = z
    if (steps === 1) { X = z; Z = Wm - x } else if (steps === 2) { X = Wm - x; Z = Dm - z } else if (steps === 3) { X = Dm - z; Z = x }
    P[o] = X - offX; P[o + 1] = vy[i] - offY; P[o + 2] = Z - offZ
  }
  for (let pi = 0; pi < pieces.length; pi++) {
    const p = pieces[pi]
    const t0 = starts[p], tc = counts[p]
    if (tc <= 0) continue
    buf.reserve(tc * 3, tc * 3)
    const gStart = buf.ni
    for (let t = t0; t < t0 + tc; t++) {
      const b = t * 3
      const a = tri[b]
      let bb = tri[b + 1], c = tri[b + 2]
      if (mir) { const s = bb; bb = c; c = s }
      if (xf) {
        tx(a, 0); tx(bb, 3); tx(c, 6)
      } else {
        P[0] = vx[a] - offX; P[1] = vy[a] - offY; P[2] = vz[a] - offZ
        P[3] = vx[bb] - offX; P[4] = vy[bb] - offY; P[5] = vz[bb] - offZ
        P[6] = vx[c] - offX; P[7] = vy[c] - offY; P[8] = vz[c] - offZ
      }
      const ux = P[3] - P[0], uy = P[4] - P[1], uz = P[5] - P[2]
      const wx = P[6] - P[0], wy = P[7] - P[1], wz = P[8] - P[2]
      const nx = uy * wz - uz * wy, ny = uz * wx - ux * wz, nz = ux * wy - uy * wx
      const l = Math.sqrt(nx * nx + ny * ny + nz * nz)
      if (l > 1e-9) {
        const ix = nx / l, iy = ny / l, iz = nz / l
        const v0 = buf.vertex(P[0], P[1], P[2], ix, iy, iz); buf.texCoord(v0, vu[a], vv[a])
        const v1 = buf.vertex(P[3], P[4], P[5], ix, iy, iz); buf.texCoord(v1, vu[bb], vv[bb])
        const v2 = buf.vertex(P[6], P[7], P[8], ix, iy, iz); buf.texCoord(v2, vu[c], vv[c])
        buf.tri(v0, v1, v2)
        emitted++
      }
    }
    if (buf.ni > gStart) buf.groups.push({ piece: p, start: gStart, count: buf.ni - gStart })
  }
  return emitted
}

/** 便捷：若干碎块的外壳做成一份 MeshData（贴图集 uv）；pieces 不给 = 全部碎块（Gen.SkinModel 整栋代理用） */
export function skinMesh(d: SyntyData, pieces?: ArrayLike<number> | null, offX = 0, offY = 0, offZ = 0): MeshData | null {
  let list = pieces
  if (!list) {
    const all = new Int32Array(d.pieceAnchor.length)
    for (let i = 0; i < all.length; i++) all[i] = i
    list = all
  }
  const buf = new MeshBuf({ uv: true })
  emitSkin(buf, d, list, offX, offY, offZ)
  return buf.finish()
}

// ---------------------------------------------------------------- 装饰 / 可砸道具（只有外壳，可分几块碎片）

export interface SyntyDecorPiece {
  triStart: number
  triCount: number
  /** 碎片中心（装饰坐标） */
  cx: number
  cy: number
  cz: number
  color: number[]
}

/** ≈ 原版 SyntyDecor */
export interface SyntyDecor {
  name: string
  /** 包围盒最小角（原始单位，引擎坐标） */
  min: number[]
  size: number[]
  /** 主色 */
  color: number[]
  /** 0 基碎片表 */
  pieces: SyntyDecorPiece[]
  vx: ArrayLike<number>
  vy: ArrayLike<number>
  vz: ArrayLike<number>
  vu: ArrayLike<number>
  vv: ArrayLike<number>
  tri: ArrayLike<number>
}

const decor_ = new Map<string, SyntyDecor>()

/**
 * 解码装饰的 CHLD 二进制（≈ Synty.LoadDecor 去掉读文件的部分）。
 * 格式：'CHLD' ver:u16 | min xyz、size xyz:f32 主色 rgb:u8 np:u16 | { 三角形数:u32 中心 xyz:f32 rgb:u8 }×np |
 *   nv:u32 { x y z u v:u16（xyz = min + raw/65535 × size） } | nt:u32 big:u8 { 顶点号 }×3nt
 */
export function decodeDecor(name: string, bytes: Uint8Array): SyntyDecor | null {
  const r = new Reader(bytes)
  if (bytes.length < 6 || r.magic() !== 'CHLD') return null
  r.u16()
  const mnx = r.f32(), mny = r.f32(), mnz = r.f32(), sx = r.f32(), sy = r.f32(), sz = r.f32()
  const cr = r.u8(), cg = r.u8(), cb = r.u8()
  const np = r.u16()
  const pieces: SyntyDecorPiece[] = []
  let acc = 0
  for (let i = 0; i < np; i++) {
    const tc = r.u32(), cx = r.f32(), cy = r.f32(), cz = r.f32(), pr = r.u8(), pg = r.u8(), pb = r.u8()
    pieces.push({ triStart: acc, triCount: tc, cx, cy, cz, color: [pr / 255, pg / 255, pb / 255] })
    acc += tc
  }
  const nv = r.u32()
  const vx = new Float64Array(nv), vy = new Float64Array(nv), vz = new Float64Array(nv)
  const vu = new Float64Array(nv), vv = new Float64Array(nv)
  const dv = r.dv
  let p = r.p
  for (let i = 0; i < nv; i++, p += 10) {
    vx[i] = mnx + dv.getUint16(p, true) / 65535 * sx
    vy[i] = mny + dv.getUint16(p + 2, true) / 65535 * sy
    vz[i] = mnz + dv.getUint16(p + 4, true) / 65535 * sz
    vu[i] = dv.getUint16(p + 6, true) / 65535
    vv[i] = dv.getUint16(p + 8, true) / 65535
  }
  r.p = p
  const nt = r.u32()
  const big = r.u8()
  const tri = new Uint32Array(nt * 3)
  p = r.p
  if (big === 1) for (let i = 0; i < nt * 3; i++, p += 4) tri[i] = dv.getUint32(p, true)
  else for (let i = 0; i < nt * 3; i++, p += 2) tri[i] = dv.getUint16(p, true)
  return { name, min: [mnx, mny, mnz], size: [sx, sy, sz], color: [cr / 255, cg / 255, cb / 255], pieces, vx, vy, vz, vu, vv, tri }
}

/**
 * ≈ Synty.LoadDecor：读装饰（带缓存）。dir 照原版写 'Decor'（默认）或 'Proxy'（按栋激活的静态代理）。
 * 程序生成的装饰（室内家具）先用 registerDecor 注册，按名字取。
 */
export function loadDecor(name: string, dir?: 'Decor' | 'Proxy' | null): SyntyDecor | null {
  const key = dir ? dir + '/' + name : name
  const d = decor_.get(key)
  if (d) return d
  const bytes = loader_ ? loader_(dir === 'Proxy' ? 'proxy' : 'decor', name) : null
  if (!bytes) {
    console.warn('[Synty] 找不到装饰 ' + name)
    return null
  }
  const nd = decodeDecor(name, bytes)
  if (!nd) return null
  decor_.set(key, nd)
  return nd
}

/** 注册程序生成的装饰（室内家具），之后和城市包道具一样用 ≈ Synty.RegisterDecor */
export function registerDecor(name: string, d: SyntyDecor): void {
  decor_.set(name, d)
}

const decorMeshes_ = new Map<string, MeshData | null>()

/**
 * ≈ Synty.DecorModel 的数据部分：装饰模型的三角形（整件 piece = null，或第 piece 块碎片（0 基），碎片顶点相对碎片中心）。
 * mirror：左右镜像（装饰坐标 x 以占地中心为 0：翻 x，三角形绕向跟着反）；pal：换色 1–6（0 / 省略 = 原色）。
 * 渲染层拿去建 Model（贴图集材质），按返回对象缓存即可（这里也按参数缓存）。
 */
export function decorMesh(name: string, piece: number | null = null, dir: 'Decor' | 'Proxy' | null = null, mirror = false, pal = 0): MeshData | null {
  const key = (dir || '') + name + '#' + (piece === null ? 'all' : piece) + (mirror ? 'm' : '') + (pal > 0 ? 'p' + pal : '')
  if (decorMeshes_.has(key)) return decorMeshes_.get(key)!
  const d = loadDecor(name, dir)
  if (!d) return null
  let vx: ArrayLike<number> = d.vx, vy = d.vy, vz = d.vz, vu = d.vu, vv = d.vv, tri: ArrayLike<number> = d.tri
  if (mirror) {
    const mx = new Float64Array(vx.length)
    for (let i = 0; i < vx.length; i++) mx[i] = -vx[i]
    const nt = new Uint32Array(tri.length)
    for (let i = 0; i + 2 < tri.length; i += 3) { nt[i] = tri[i]; nt[i + 1] = tri[i + 2]; nt[i + 2] = tri[i + 1] }
    vx = mx; tri = nt
  }
  if (pal > 0) {
    const r = recolor(name, pal, vx, vy, vz, vu, vv, tri)
    vx = r.vx; vy = r.vy; vz = r.vz; vu = r.vu; vv = r.vv; tri = r.tri
  }
  const list: number[] = []
  let ox = 0, oy = 0, oz = 0
  if (piece !== null) {
    list.push(piece)
    const p = d.pieces[piece]
    ox = p.cx; oy = p.cy; oz = p.cz
  } else {
    for (let i = 0; i < d.pieces.length; i++) list.push(i)
  }
  const starts = new Int32Array(d.pieces.length), counts = new Int32Array(d.pieces.length)
  d.pieces.forEach((p, i) => { starts[i] = p.triStart; counts[i] = p.triCount })
  const buf = new MeshBuf({ uv: true })
  emitSkin(buf, {
    name, nx: 0, ny: 0, nz: 0, served: [], wallColor: d.color, roofColor: d.color,
    kinds: new Uint8Array(0), pieceOf: new Int32Array(0), pieceAnchor: starts,
    pieceTriStart: starts, pieceTriCount: counts, vx, vy, vz, vu, vv, tri,
  }, list, ox, oy, oz)
  const m = buf.finish()
  decorMeshes_.set(key, m)
  return m
}

/** 摆装饰的参数（≈ Synty.PlaceDecor 建节点前算的东西）：位置、偏航角（度）、缩放；模型用 decorMesh(name) */
export function decorPlacement(x: number, z: number, yaw: number, scale: number, y?: number): { x: number; y: number; z: number; yaw: number; scale: number } {
  return { x, y: y || 0, z, yaw, scale }
}

/**
 * 按栋激活用的静态代理（≈ Synty.PlaceProxy 建节点前算的东西）：整栋外观一个合并网格，放在 (x, 0, z)、缩放 6.5，
 * 转 steps×90°（引擎偏航角正向，与 loadVariant 的格子变换一致）。模型用 decorMesh(name, null, 'Proxy', mirror, pal)。
 */
export function proxyPlacement(name: string, x: number, z: number, v?: VariantOpt | null): { name: string; x: number; y: number; z: number; yaw: number; scale: number; mirror: boolean; pal: number } {
  const { steps, mirror, pal } = variantParts(v)
  return { name, x, y: 0, z, yaw: steps * 90, scale: 6.5, mirror, pal }
}

/** 装饰在地面上的占地（世界 XZ，按朝向取轴对齐外接框）≈ Synty.Footprint；返回 [x0, z0, x1, z1] */
export function footprint(name: string, x: number, z: number, yaw: number, scale: number, pad?: number): [number, number, number, number] {
  const d = loadDecor(name)
  if (!d) return [x, z, x, z]
  pad = pad || 0
  const hx = d.size[0] * 0.5 * scale, hz = d.size[2] * 0.5 * scale
  const cx = (d.min[0] + d.size[0] * 0.5) * scale, cz = (d.min[2] + d.size[2] * 0.5) * scale
  const r = yaw * Math.PI / 180
  const c = Math.abs(Math.cos(r)), s = Math.abs(Math.sin(r))
  const ex = hx * c + hz * s, ez = hx * s + hz * c
  const wx = x + cx * Math.cos(r) + cz * Math.sin(r)
  const wz = z - cx * Math.sin(r) + cz * Math.cos(r)
  return [wx - ex - pad, wz - ez - pad, wx + ex + pad, wz + ez + pad]
}

/**
 * 断面顶点打乱：按格点坐标确定（相邻面共用的角点移动一致，不会裂缝）≈ Synty.Jitter。
 * 结果 -1..1 三个数写进 out。原版 64 位整数乘法后取低 31 位，这里用 Math.imul 取低 32 位再与 0x7fffffff，结果相同。
 */
export function jitter(ix: number, iy: number, iz: number, out: number[] = [0, 0, 0]): number[] {
  const a0 = Math.floor(ix), b0 = Math.floor(iy), c0 = Math.floor(iz)
  const h = (Math.imul(a0, 73856093) ^ Math.imul(b0, 19349663) ^ Math.imul(c0, 83492791)) & 0x7fffffff
  out[0] = (h % 1000) / 500 - 1
  out[1] = (Math.floor(h / 1000) % 1000) / 500 - 1
  out[2] = (Math.floor(h / 1000000) % 1000) / 500 - 1
  return out
}
