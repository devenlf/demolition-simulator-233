// 程序模型（game/art 的 ModelNode / BuiltMesh / FxInst）→ 合批网格（纯计算，不 import 'cc'）。
//   - BuiltMesh：原版每个材质一段子几何；材质参数写进顶点属性以后（light.ts），同一种混合方式（不透明 / 半透明 / 叠加）的段合成一份，
//     一个网格节点最多三次绘制（另外每路自发光通道一份：爬塔武器 glow 槽，自发光色走材质 uniform）。光照在 shader 里按世界法线算，网格不分朝向。
//     flattenModel / FxMerger（摊平的静态模型、特效）不分自发光通道：带通道的段当普通受光材质画（没有自发光），目前没有用到。
//     够亮的半透明 Mat.Glow（light.ts bloomOf：Lv30 震裂区圆盘）也单独一份（bloom：渲染层用发光件变体材质，进光晕，port/glowbloom）。
//   - 内置模型零件（Mat.Part）：按（模型、材质）缓存一份局部网格。
//   - 节点树的局部变换（原版左手系）→ Cocos：位置 z 取反、四元数 (w, x, y, z) → (w, -x, -y, z)。
//   - flattenModel：整棵树摊成世界坐标合成几份（不动的模型、测试用）。
import type { BuiltMesh, ModelNode, Geometry } from '../game/art/meshkit'
import type { GlowChannel, MatSpec } from '../game/art/mat-spec'
import type { FxInst } from '../game/art/fx-common'
import { adRingGeometry } from '../game/art/ad-weapon-fx'
import { vacChunkGeometry, vacRingGeometry } from '../game/art/vacuum-fx'
import { towerRingGeometry } from '../game/art/tower-fx'
import { blendOf, bloomOf, BlendMode, fromArtMat, ShadeMat } from './light'
import { GeoBuilder, MergedGeo, quatMul, eulerQuat, SrcGeo, Xform } from './merge'
import { primGeo } from './prims'

const shadeCache = new Map<string, ShadeMat>()
/** 程序模型材质 → 光照参数（按原版缓存键缓存） */
export function shadeOfArt(m: MatSpec): ShadeMat {
  let s = shadeCache.get(m.key)
  if (!s) { s = fromArtMat(m); shadeCache.set(m.key, s) }
  return s
}

/**
 * 一种混合方式一份；带自发光通道（mat-spec opaqueGlow）的段单独一份（渲染层给它单独一个材质，自发光色走 uniform）；
 * 够亮的半透明 Mat.Glow 单独一份（bloom：进光晕）
 */
export interface BlendGeo { blend: BlendMode; geo: MergedGeo; glow?: GlowChannel; bloom?: boolean }

/** 特效 / 零件用的网格：内置模型或 Ring / Chunk（layer = 'vacuum' 时用吸渣器的圆环 / 碎石，'towerfx' 用爬塔特效的躺平圆环，其余用激励武器的圆环） */
const ringAd = (() => { let g: Geometry | null = null; return () => (g ||= adRingGeometry()) })()
const ringVac = (() => { let g: Geometry | null = null; return () => (g ||= vacRingGeometry()) })()
const ringTower = (() => { let g: Geometry | null = null; return () => (g ||= towerRingGeometry()) })()
const chunkVac = (() => { let g: Geometry | null = null; return () => (g ||= vacChunkGeometry()) })()
export function modelGeo(model: string, layer?: string): SrcGeo {
  if (model === 'Ring') return layer === 'vacuum' ? ringVac() : layer === 'towerfx' ? ringTower() : ringAd()
  if (model === 'Chunk') return chunkVac()
  return primGeo(model)
}

/** 往按混合方式分的几份缓冲里加一份（每份满了开新的）；带自发光通道的按通道另分（都是不透明） */
export class BlendBuilders {
  readonly lists: Record<BlendMode, GeoBuilder[]> = { opaque: [], alpha: [], add: [] }
  readonly glows = new Map<GlowChannel, GeoBuilder[]>()
  readonly bloom: GeoBuilder[] = []
  add(src: SrcGeo, xf: Xform | null, mat: ShadeMat, glow?: GlowChannel) {
    let l: GeoBuilder[]
    if (glow) {
      l = this.glows.get(glow) || []
      this.glows.set(glow, l)
    } else if (bloomOf(mat)) l = this.bloom
    else l = this.lists[blendOf(mat)]
    let b = l[l.length - 1]
    if (!b || b.add(src, xf, mat) < 0) {
      b = new GeoBuilder(false, 256, 384)
      l.push(b)
      b.add(src, xf, mat)
    }
  }
  finish(): BlendGeo[] {
    const out: BlendGeo[] = []
    for (const blend of ['opaque', 'alpha', 'add'] as BlendMode[]) for (const b of this.lists[blend]) {
      const geo = b.finish()
      if (geo) out.push({ blend, geo })
    }
    for (const [glow, l] of this.glows) for (const b of l) {
      const geo = b.finish()
      if (geo) out.push({ blend: 'opaque', geo, glow })
    }
    for (const b of this.bloom) {
      const geo = b.finish()
      if (geo) out.push({ blend: 'alpha', geo, bloom: true })
    }
    return out
  }
}

/** BuiltMesh（局部坐标）→ 按混合方式合好的几份 */
export function builtMeshGeos(m: BuiltMesh, xf: Xform | null = null): BlendGeo[] {
  const bb = new BlendBuilders()
  for (const p of m.parts) bb.add(p, xf, shadeOfArt(p.material), p.material.glow)
  return bb.finish()
}

/** 内置模型零件（局部坐标，单位尺寸；缩放由节点给） */
export function partGeos(model: string, mat: MatSpec): BlendGeo[] {
  const bb = new BlendBuilders()
  bb.add(modelGeo(model), null, shadeOfArt(mat), mat.glow)
  return bb.finish()
}

/** 节点的本地四元数 [w, x, y, z]（原版） */
export function nodeQuatArr(n: ModelNode): [number, number, number, number] {
  return n.quat ? [n.quat[0], n.quat[1], n.quat[2], n.quat[3]] : eulerQuat(n.rotation[0], n.rotation[1], n.rotation[2])
}

/** 旋转向量（四元数 [w, x, y, z]） */
function rot(q: ArrayLike<number>, x: number, y: number, z: number): [number, number, number] {
  const w = q[0], qx = q[1], qy = q[2], qz = q[3]
  const c1x = qy * z - qz * y, c1y = qz * x - qx * z, c1z = qx * y - qy * x
  const c2x = qy * c1z - qz * c1y, c2y = qz * c1x - qx * c1z, c2z = qx * c1y - qy * c1x
  return [x + 2 * (c1x * w + c2x), y + 2 * (c1y * w + c2y), z + 2 * (c1z * w + c2z)]
}

/**
 * 整棵节点树摊成世界坐标（原版 flattenParts 的规则：位置 = 父位置 + 父旋转·(父缩放 × 本地位置)，旋转相乘，缩放相乘），
 * 按混合方式合成几份。不动的模型（警示条、场地标记、街道方块）和测试用。
 */
export function flattenModel(root: ModelNode, base: Xform | null = null): BlendGeo[] {
  const bb = new BlendBuilders()
  const walk = (n: ModelNode, pp: number[], pq: ArrayLike<number>, ps: number[]) => {
    const lp = rot(pq, n.position[0] * ps[0], n.position[1] * ps[1], n.position[2] * ps[2])
    const pos = [pp[0] + lp[0], pp[1] + lp[1], pp[2] + lp[2]]
    const q = quatMul(pq, nodeQuatArr(n))
    const s = [ps[0] * n.scale[0], ps[1] * n.scale[1], ps[2] * n.scale[2]]
    const xf: Xform = { px: pos[0], py: pos[1], pz: pos[2], qw: q[0], qx: q[1], qy: q[2], qz: q[3], sx: s[0], sy: s[1], sz: s[2] }
    if (n.mesh) for (const p of n.mesh.parts) bb.add(p, xf, shadeOfArt(p.material))
    if (n.part) bb.add(modelGeo(n.part.model), xf, shadeOfArt(n.part.material))
    for (const c of n.children) walk(c, pos, q, s)
  }
  const b = base || { px: 0, py: 0, pz: 0, qw: 1, qx: 0, qy: 0, qz: 0, sx: 1, sy: 1, sz: 1 }
  walk(root, [b.px, b.py, b.pz], [b.qw, b.qx, b.qy, b.qz], [b.sx, b.sy, b.sz])
  return bb.finish()
}

/** 特效合批的分份：三种混合方式 + 进光晕的半透明 Mat.Glow（bloom，渲染层用发光件变体材质） */
export type FxBucket = BlendMode | 'bloom'
export const FX_BUCKETS: readonly FxBucket[] = ['opaque', 'alpha', 'add', 'bloom']

/**
 * 一层特效实例每帧合成几份（≈ 原版每个实例一个节点）：半透明的按离相机远近从远到近排（camPos 原版坐标，不给就不排）。
 * 复用 builders（每帧 reset），返回不拷贝的视图。
 */
export class FxMerger {
  private builders: Record<FxBucket, GeoBuilder[]> = { opaque: [], alpha: [], add: [], bloom: [] }
  private used: Record<FxBucket, number> = { opaque: 0, alpha: 0, add: 0, bloom: 0 }
  private xf: Xform = { px: 0, py: 0, pz: 0, qw: 1, qx: 0, qy: 0, qz: 0, sx: 1, sy: 1, sz: 1 }
  private order: FxInst[] = []

  build(layer: string, list: readonly FxInst[], camPos?: { x: number; y: number; z: number } | null): Record<FxBucket, MergedGeo[]> {
    for (const k of FX_BUCKETS) {
      this.used[k] = 0
      if (this.builders[k][0]) this.builders[k][0].reset()
    }
    const ord = this.order
    ord.length = 0
    for (const i of list) if (i.visible) ord.push(i)
    if (camPos) {
      const d = (i: FxInst) => (i.px - camPos.x) ** 2 + (i.py - camPos.y) ** 2 + (i.pz - camPos.z) ** 2
      ord.sort((a, b) => d(b) - d(a))
    }
    const xf = this.xf
    for (const i of ord) {
      const m = shadeOfArt(i.material)
      const blend: FxBucket = bloomOf(m) ? 'bloom' : blendOf(m)
      xf.px = i.px; xf.py = i.py; xf.pz = i.pz
      xf.qw = i.qw; xf.qx = i.qx; xf.qy = i.qy; xf.qz = i.qz
      xf.sx = i.sx; xf.sy = i.sy; xf.sz = i.sz
      const src = modelGeo(i.model, layer)
      const l = this.builders[blend]
      let b = l[this.used[blend]]
      if (!b) { b = new GeoBuilder(false, 2048, 3072); l[this.used[blend]] = b }
      if (b.add(src, xf, m) < 0) {
        this.used[blend]++
        let nb = l[this.used[blend]]
        if (!nb) { nb = new GeoBuilder(false, 2048, 3072); l[this.used[blend]] = nb }
        nb.reset()
        nb.add(src, xf, m)
      }
    }
    const out: Record<FxBucket, MergedGeo[]> = { opaque: [], alpha: [], add: [], bloom: [] }
    for (const k of FX_BUCKETS) {
      const l = this.builders[k]
      for (let j = 0; j <= this.used[k] && j < l.length; j++) {
        const v = l[j].view()
        if (v) out[k].push(v)
      }
    }
    return out
  }
}
