// ≈ 原版 Game/LightWall.lua（maker工程 bf6a7dc 新加）的几何部分：拆除区光墙。
//   沿拆卸区黄黑警示带那一圈立一道半透明青色光墙，下深上浅（颜色由深到浅、透明度由浓到淡，8 层叠上去）+ 贴地一道亮线；
//   墙上隔一段写「拆除区」（原版 Text3D：绕竖轴看向镜头，两边看都是正的）。
//   · 和警示带同一个矩形、同一个门口（门口不立墙），警示带跳过的地方（河面）也跳过——原版由 HazardTape.Build 末尾顺手调用，
//     这里给 lightWallForTape（同样的门口算法），由调用警示条的地方（level-site.ts、main/site.ts）一起调。
//   · 只是给人看的：不挡人、不挡碎渣、不挡瞄准，不投影子。
//   · 设置 → 画面 →「拆除区光墙」能关（Prefs.lightWall）；登记表、开关、建显示在 main/light-walls.ts（原版同一个文件的后半）。
// 这里只算数据（不 import 'cc'）：每层一段网格（BuiltMesh，顶点顺序、法线、材质参数和原版 CustomGeometry 一样），字的位置。
// 坐标沿用原版 UrhoX 左手系（世界米）。
import type { BuiltMesh, MeshPart, ModelNode } from './art/meshkit'
import { node } from './art/meshkit'
import { emissiveAlpha, MatSpec } from './art/mat-spec'

const { floor, max, min } = Math

/** 原版 LightWall 表头的常数 */
export const LIGHT_WALL = {
  /** 墙高（米） */
  HEIGHT: 2.6,
  /** 下深上浅：叠几层 */
  BANDS: 8,
  TEXT: '拆除区',
  /** 长边每隔多少米写一次字 */
  TEXT_STEP: 18.0,
  TEXT_Y: 1.7,
}

/**
 * 「拆除区」字的样子（原版 addText：Text3D，MiSans-Regular 56 号、节点缩放 1.4、白字、TE_STROKE 描边 (0, 0.30, 0.48) 粗 4、
 * FC_LOOKAT_Y 绕竖轴看向镜头、居中对齐）。渲染层照这个画（233 版没有 Text3D，见 render/LightWallView.ts）。
 */
export const LIGHT_WALL_TEXT = {
  font: 'MiSans-Regular',
  fontSize: 56,
  scale: 1.4,
  color: [1.0, 1.0, 1.0, 1.0] as [number, number, number, number],
  stroke: [0.0, 0.30, 0.48, 1.0] as [number, number, number, number],
  strokePx: 4,
}

/** 底下深青、顶上浅白青 */
const DEEP = [0.00, 0.42, 0.80]
const PALE = [0.78, 0.96, 1.00]

/** 第 i 层（0 = 最底下）的颜色和透明度：越往上越浅、越淡（≈ LightWall.BandColor） */
export function lightWallBandColor(i: number): [number, number, number, number] {
  const B = LIGHT_WALL.BANDS
  const t = (B > 1) ? (i / (B - 1)) : 0
  const r = DEEP[0] + (PALE[0] - DEEP[0]) * t
  const g = DEEP[1] + (PALE[1] - DEEP[1]) * t
  const b = DEEP[2] + (PALE[2] - DEEP[2]) * t
  const a = 0.05 + 0.50 * Math.pow(1 - t, 1.3)
  return [r, g, b, a]
}

/** ≈ lightMat(r, g, b, a, glow)：自发光 = 底色 × glow */
function lightMat(r: number, g: number, b: number, a: number, glow: number): MatSpec {
  return emissiveAlpha(r, g, b, a, r * glow, g * glow, b * glow)
}

let mats_: MatSpec[] | null = null
/** 每层一个材质（最后一个是贴地亮线）≈ materials() */
export function lightWallMats(): MatSpec[] {
  if (mats_) return mats_
  const B = LIGHT_WALL.BANDS
  const out: MatSpec[] = []
  for (let i = 0; i < B; i++) {
    const [r, g, b, a] = lightWallBandColor(i)
    out.push(lightMat(r, g, b, a, 0.35 + 0.45 * (1 - i / max(1, B - 1))))
  }
  out.push(lightMat(DEEP[0], DEEP[1], DEEP[2], 0.75, 1.0)) // 贴地亮线
  mats_ = out
  return out
}

/** 一段要立墙的边：[沿 x？, 固定的那个坐标, 起, 止]（≈ 原版 edges 的 { alongX, fixed, a, b }） */
export type LightEdge = [boolean, number, number, number]

export interface LightWallOpts {
  /** 南边（z0）门口 [gateL, gateR] 不立 */
  gateL?: number
  gateR?: number
  /** 为真的地方跳过（河面） */
  skipFn?: (x: number, z: number) => boolean
  /** 归属：'site' 街边单 / 'level' 大地块（场地卸载时按它忘掉） */
  owner?: string
}

export interface LightWallGeom {
  owner: string
  /** 调用参数 [x0, z0, x1, z1] */
  rect: [number, number, number, number]
  edges: LightEdge[]
  /** 「拆除区」字的位置（字中心，世界米） */
  texts: [number, number, number][]
  /** BANDS + 1 段：第 i 段 = 第 i 层（0 最底下），最后一段 = 贴地亮线；不投影 */
  mesh: BuiltMesh
}

/** 往一段里加一块竖直的双面矩形（沿 x 或沿 z）≈ quad(g, alongX, fixed, a, b, y0, y1)：每面 6 个顶点、不共用 */
function quad(pos: number[], nrm: number[], alongX: boolean, fixed: number, a: number, b: number, y0: number, y1: number) {
  let p1: number[], p2: number[], p3: number[], p4: number[], n: number[]
  if (alongX) {
    p1 = [a, y0, fixed]; p2 = [b, y0, fixed]; p3 = [b, y1, fixed]; p4 = [a, y1, fixed]
    n = [0, 0, -1]
  } else {
    p1 = [fixed, y0, b]; p2 = [fixed, y0, a]; p3 = [fixed, y1, a]; p4 = [fixed, y1, b]
    n = [-1, 0, 0]
  }
  const m = [n[0] * -1, n[1] * -1, n[2] * -1]
  // 正面 p1 p3 p2 / p1 p4 p3，反面 p1 p2 p3 / p1 p3 p4（同原版顺序）
  for (const p of [p1, p3, p2, p1, p4, p3]) { pos.push(p[0], p[1], p[2]); nrm.push(n[0], n[1], n[2]) }
  for (const p of [p1, p2, p3, p1, p3, p4]) { pos.push(p[0], p[1], p[2]); nrm.push(m[0], m[1], m[2]) }
}

function toPart(pos: number[], nrm: number[], material: MatSpec): MeshPart {
  const n = pos.length / 3
  const indices = new Uint32Array(n)
  for (let i = 0; i < n; i++) indices[i] = i
  return { positions: new Float32Array(pos), normals: new Float32Array(nrm), indices, material }
}

/**
 * 沿矩形 [x0, x1] × [z0, z1] 立光墙的几何（世界坐标；南边 z0 门口 [gateL, gateR] 不立；skipFn(x, z) 为真的地方跳过）
 * ≈ LightWall.Build 的计算部分。太小（任一边 < 1 米）或一段都不剩时返回 null（原版不建节点）。
 */
export function lightWallGeom(x0: number, z0: number, x1: number, z1: number, opts: LightWallOpts = {}): LightWallGeom | null {
  if (x1 - x0 < 1.0 || z1 - z0 < 1.0) return null
  const skipFn = opts.skipFn
  // 一条边拆成要立墙的若干段：去掉门口、去掉 skipFn 的地方（按 1 米一格判断再合并）
  const runs = (alongX: boolean, fixed: number, a: number, b: number, gate: boolean): [number, number][] => {
    const out: [number, number][] = []
    let cuts: [number, number][] = [[a, b]]
    const gL = opts.gateL, gR = opts.gateR
    if (gate && gL != null && gR != null && gR > a && gL < b) {
      cuts = []
      if (gL > a + 0.2) cuts.push([a, min(b, gL)])
      if (b > gR + 0.2) cuts.push([max(a, gR), b])
    }
    for (const c of cuts) {
      if (!skipFn) {
        out.push([c[0], c[1]])
      } else {
        const n = max(1, floor((c[1] - c[0]) / 1.0 + 0.5))
        const step = (c[1] - c[0]) / n
        let s: number | null = null
        for (let k = 0; k <= n - 1; k++) {
          const t0 = c[0] + k * step
          const mid = t0 + step * 0.5
          const wx = alongX ? mid : fixed, wz = alongX ? fixed : mid
          const skip = skipFn(wx, wz)
          if (!skip && s === null) s = t0
          if (skip && s !== null) { out.push([s, t0]); s = null }
        }
        if (s !== null) out.push([s, c[1]])
      }
    }
    return out
  }
  const edges: LightEdge[] = []
  for (const r of runs(true, z0, x0, x1, true)) edges.push([true, z0, r[0], r[1]])
  for (const r of runs(true, z1, x0, x1, false)) edges.push([true, z1, r[0], r[1]])
  for (const r of runs(false, x0, z0, z1, false)) edges.push([false, x0, r[0], r[1]])
  for (const r of runs(false, x1, z0, z1, false)) edges.push([false, x1, r[0], r[1]])
  if (edges.length === 0) return null

  const mats = lightWallMats()
  const B = LIGHT_WALL.BANDS, H = LIGHT_WALL.HEIGHT
  const parts: MeshPart[] = []
  for (let i = 0; i <= B - 1; i++) {
    const y0 = H * i / B, y1 = H * (i + 1) / B
    const pos: number[] = [], nrm: number[] = []
    for (const e of edges) quad(pos, nrm, e[0], e[1], e[2], e[3], y0, y1)
    parts.push(toPart(pos, nrm, mats[i]))
  }
  {
    const pos: number[] = [], nrm: number[] = []
    for (const e of edges) quad(pos, nrm, e[0], e[1], e[2], e[3], 0.0, 0.06)
    parts.push(toPart(pos, nrm, mats[B]))
  }
  // 「拆除区」：每段太短（< 5 米）不写（免得拐角处两个字叠在一起）；长段每 TEXT_STEP 米写一个
  const texts: [number, number, number][] = []
  for (const e of edges) {
    const len = e[3] - e[2]
    if (len >= 5.0) {
      const n = max(1, floor(len / LIGHT_WALL.TEXT_STEP + 0.5))
      for (let k = 1; k <= n; k++) {
        const t = e[2] + len * (k - 0.5) / n
        if (e[0]) texts.push([t, LIGHT_WALL.TEXT_Y, e[1]])
        else texts.push([e[1], LIGHT_WALL.TEXT_Y, t])
      }
    }
  }
  return { owner: opts.owner || 'site', rect: [x0, z0, x1, z1], edges, texts, mesh: { parts } }
}

/** 警示条入口：中心 gateX（默认区域中点）、宽 gateW（默认 6.4，夹在 [3.6, 区域宽 × 0.42]）→ [gateL, gateR]（≈ HazardTape.Build 开头） */
export function tapeGate(x0: number, x1: number, gateX?: number, gateW?: number): [number, number] {
  const gx = gateX ?? ((x0 + x1) * 0.5)
  const gw = min(gateW ?? 6.4, max(3.6, (x1 - x0) * 0.42))
  const gateL = max(x0 + 1.0, min(x1 - gw - 1.0, gx - gw * 0.5))
  return [gateL, gateL + gw]
}

/**
 * 警示条顺手立的光墙 ≈ HazardTape.Build 末尾 LightWall.Build(parent, x0, z0, x1, z1, { gateL, gateR, skipFn, owner })：
 * 同一个矩形、同一个门口、同样跳过 skipFn 的地方。tape = 警示条的参数（gateX / gateW / skipFn）。
 */
export function lightWallForTape(x0: number, z0: number, x1: number, z1: number,
  tape: { gateX?: number; gateW?: number; skipFn?: (x: number, z: number) => boolean } | null | undefined, owner?: string): LightWallGeom | null {
  const t = tape || {}
  const [gateL, gateR] = tapeGate(x0, x1, t.gateX, t.gateW)
  return lightWallGeom(x0, z0, x1, z1, { gateL, gateR, skipFn: t.skipFn, owner })
}

/**
 * 原版节点树的样子（对拍 / 调试用）：名为 LightWall 的节点挂这块网格（不投影），下面每个字一个 LightWallText 子节点
 * （位置 = 字中心、缩放 1.4；字本身原版是 Text3D 组件，ModelNode 里没有，渲染层另画）。
 */
export function lightWallNode(g: LightWallGeom): ModelNode {
  const n = node('LightWall')
  n.mesh = g.mesh
  n.castShadows = false
  const s = LIGHT_WALL_TEXT.scale
  for (const p of g.texts) n.children.push(node('LightWallText', [p[0], p[1], p[2]], [0, 0, 0], [s, s, s]))
  return n
}
