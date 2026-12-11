// 程序模型（game/art 的 ModelNode / BuiltMesh）、特效实例（FxInst）、场景清单零件（SceneSpec）的显示。
// TODO(render)：主循环分支上「够在浏览器里试玩 / 截图」的最小实现，合并时以渲染同伴的正式实现为准。
//
// 坐标：game/art 和场景清单都是原版 UrhoX 左手系，统一 z 镜像换到 Cocos（见 coords.ts、meshkit.ts 文件头）：
//   位置 (x, y, z) → (x, y, -z)；四元数 (w, x, y, z) → Cocos Quat(-x, -y, z, w)；缩放不变；
//   网格顶点 / 法线 z 取反、三角形绕序反过来。每一层节点的本地变换都这样换，父子关系照搬，挂在相机下（第一人称）也成立。
// 材质：233 的构建里只打进了 builtin-unlit（没有 builtin-standard），所以全部不受光：
//   明暗按法线烘进顶点色（meshes.ts 的 shade()，灰度），颜色放材质 mainColor；夜里给「受光类」材质统一乘夜色（setLitTint）。
import { Color, Material, Mesh, MeshRenderer, Node } from 'cc'
import type { BuiltMesh, Geometry, MeshPart, ModelNode, PrimModel } from '../game/art/meshkit'
import { euler, primitiveMesh } from '../game/art/meshkit'
import type { MatSpec as ArtMat } from '../game/art/mat-spec'
import { color as artColor } from '../game/art/mat-spec'
import type { FxInst } from '../game/art/fx-common'
import { adRingGeometry } from '../game/art/ad-weapon-fx'
import { vacChunkGeometry, vacRingGeometry } from '../game/art/vacuum-fx'
import type { MatSpec as SceneMat, SceneSpec } from '../game/scene-spec'
import { boxesToMesh } from '../game/scene-spec'
import type { GeoArrays } from './meshes'
import { meshFromGeo, shade } from './meshes'

// ================================================================== 材质（按 key 缓存；夜色统一改 mainColor）

type RGB = [number, number, number]
type RGBA = [number, number, number, number]

interface MatRec { mat: Material; c: RGBA; lit: boolean }

const ONE: RGB = [1, 1, 1]
let litTint: RGB = ONE
const matRecs = new Map<string, MatRec>()

const to255 = (v: number) => Math.max(0, Math.min(255, Math.round(v * 255)))

function writeColor(rec: MatRec) {
  const t = rec.lit ? litTint : ONE
  const c = rec.c
  rec.mat.setProperty('mainColor', new Color(to255(c[0] * t[0]), to255(c[1] * t[1]), to255(c[2] * t[2]), to255(c[3])))
}

/** TODO(render)：夜班的明暗——不受光材质没法吃灯光，夜里给受光类材质（不透明 / 半透明 PBR 那几种、墙、碎渣）乘一个夜色 */
export function setLitTint(t: RGB) {
  litTint = t
  for (const rec of matRecs.values()) if (rec.lit) writeColor(rec)
}

/** 把别处建的顶点色材质（墙、碎渣）也登记进夜色（底色白） */
export function trackTint(key: string, mat: Material) {
  const k = 'ext|' + key
  const hit = matRecs.get(k)
  if (hit && hit.mat === mat) return
  const rec: MatRec = { mat, c: [1, 1, 1, 1], lit: true }
  matRecs.set(k, rec)
  writeColor(rec)
}

/** builtin-unlit：technique 0 不透明 / 1 半透明 / 2 叠加（双面、不写深度） */
function unlitMat(key: string, technique: 0 | 1 | 2, vertexColor: boolean, c: RGBA, lit: boolean): Material {
  const hit = matRecs.get(key)
  if (hit) return hit.mat
  const mat = new Material()
  mat.initialize({ effectName: 'builtin-unlit', technique, defines: { USE_VERTEX_COLOR: vertexColor } })
  const rec: MatRec = { mat, c, lit }
  writeColor(rec)
  matRecs.set(key, rec)
  return mat
}

/**
 * game/art/mat-spec 的材质 → Cocos 材质（按 MatSpec.key 缓存）。TODO(render)：都是近似——
 *   color 不透明（顶点明暗 × 颜色；金属稍微提亮一点，没有反射）、alpha 半透明（同上）、
 *   glow 半透明不受光（颜色 × 0.8 + 自发光）、unlit 不受光、add 叠加不受光。
 */
export function artMaterial(s: ArtMat): Material {
  const k = 'art|' + s.key
  switch (s.kind) {
    case 'alpha': return unlitMat(k, 1, true, [s.r, s.g, s.b, s.a], true)
    case 'glow': {
      const e = s.emissive ?? [0, 0, 0]
      return unlitMat(k, 1, false, [s.r * 0.8 + e[0], s.g * 0.8 + e[1], s.b * 0.8 + e[2], s.a], false)
    }
    case 'unlit': return unlitMat(k, 0, false, [s.r, s.g, s.b, 1], false)
    case 'add': return unlitMat(k, 2, false, [s.r, s.g, s.b, 1], false)
    default: {
      const m = 1 + 0.35 * (s.metallic || 0)
      return unlitMat(k, 0, true, [s.r * m, s.g * m, s.b * m, 1], true)
    }
  }
}

// ================================================================== 网格

/** 原版坐标的一段几何 → Cocos 坐标（z 取反、绕序反过来），灰度明暗烘进顶点色（颜色由材质给） */
export function shadedGeo(g: { positions: Float32Array; normals: Float32Array; indices: ArrayLike<number> }): GeoArrays {
  const P = g.positions, N = g.normals, I = g.indices
  const nv = P.length / 3
  const positions = new Float32Array(nv * 3)
  const colors = new Float32Array(nv * 4)
  for (let v = 0; v < nv; v++) {
    const p = v * 3
    positions[p] = P[p]; positions[p + 1] = P[p + 1]; positions[p + 2] = -P[p + 2]
    const s = shade(N[p], N[p + 1], -N[p + 2])
    const c = v * 4
    colors[c] = s; colors[c + 1] = s; colors[c + 2] = s; colors[c + 3] = 1
  }
  const ni = I.length - (I.length % 3)
  const indices = new Uint32Array(ni)
  for (let i = 0; i < ni; i += 3) {
    indices[i] = I[i]; indices[i + 1] = I[i + 2]; indices[i + 2] = I[i + 1]
  }
  return { positions, colors, indices }
}

const DUMMY_MAT = artColor(1, 1, 1)
const primGeoCache = new Map<string, Geometry>()

/** 内置模型的几何（原版坐标、单位尺寸）：Box / Sphere / Cylinder / Cone / Plane（meshkit 的低多边形近似）+ 特效的 Ring / Chunk */
function primGeometry(model: string, ring: 'ad' | 'vac'): Geometry {
  const key = model === 'Ring' ? 'Ring|' + ring : model
  let g = primGeoCache.get(key)
  if (!g) {
    if (model === 'Ring') g = ring === 'vac' ? vacRingGeometry() : adRingGeometry()
    else if (model === 'Chunk') g = vacChunkGeometry()
    else {
      const m = (model === 'Sphere' || model === 'Cylinder' || model === 'Cone' || model === 'Plane') ? model : 'Box'
      g = primitiveMesh(m as PrimModel, DUMMY_MAT).parts[0]
    }
    primGeoCache.set(key, g)
  }
  return g
}

const primMeshCache = new Map<string, Mesh>()

/**
 * 内置模型的共享网格（Ring：吸渣旋风用 vac 的细环，其余用激励武器的环）。
 * TODO(render)：Sphere / Cylinder / Cone 是 meshkit 的刻面近似（原版是平滑着色），明暗按零件本地朝向烘（不随转动变）。
 */
export function primMesh(model: string, ring: 'ad' | 'vac' = 'ad'): Mesh {
  const key = model === 'Ring' ? 'Ring|' + ring : model
  let m = primMeshCache.get(key)
  if (!m) {
    m = meshFromGeo(shadedGeo(primGeometry(model, ring)))
    primMeshCache.set(key, m)
  }
  return m
}

const partMeshCache = new WeakMap<MeshPart, Mesh>()

/** BuiltMesh 的一段（同一个对象只建一次；多个实例共用，不随句柄销毁） */
export function builtPartMesh(p: MeshPart): Mesh {
  let m = partMeshCache.get(p)
  if (!m) {
    m = meshFromGeo(shadedGeo(p))
    partMeshCache.set(p, m)
  }
  return m
}

function addRenderer(n: Node, mesh: Mesh, mat: Material): MeshRenderer {
  const r = n.addComponent(MeshRenderer)
  r.shadowCastingMode = 0
  r.mesh = mesh
  r.setSharedMaterial(mat, 0)
  return r
}

// ================================================================== 程序模型（addModel / updateModel）

interface Rec {
  node: Node
  /** 上次摆上去的变换：0–2 位置，3–6 旋转（欧拉 3 个或四元数 4 个），7 旋转模式（0 欧拉 / 1 四元数），8–10 缩放 */
  last: Float64Array
  partR: MeshRenderer | null
  partModel: string | null
  partMat: ArtMat | null
  mesh: BuiltMesh | null
  meshNodes: Node[]
  seen: number
}

/**
 * 一棵 ModelNode 树的显示：第一次建时记下 ModelNode → Cocos 节点的对应表；
 * update() 按同一棵树同步（只在数值变了时才写变换；零件材质换了对象就换材质；新挂上的子节点补建，摘掉的藏起来）。
 */
export class ModelInst {
  readonly __handle = true as const
  readonly root: Node
  private recs = new Map<ModelNode, Rec>()
  private rootRec: Rec
  private stamp = 0

  constructor(readonly model: ModelNode, parent: Node) {
    this.root = this.build(model, parent)
    this.rootRec = this.recs.get(model)!
  }

  private build(m: ModelNode, parent: Node): Node {
    const n = new Node(m.name || 'node')
    n.setParent(parent)
    const rec: Rec = {
      node: n, last: new Float64Array(11).fill(NaN), partR: null, partModel: null, partMat: null, mesh: null, meshNodes: [], seen: this.stamp,
    }
    this.recs.set(m, rec)
    syncRec(m, rec)
    for (const c of m.children) this.build(c, n)
    return n
  }

  update(m: ModelNode) {
    const s = ++this.stamp
    this.walk(m, null, s)
    if (m !== this.model) return
    // 逻辑从树上摘掉的子节点：藏起来（重新挂回来时再显示）
    for (const rec of this.recs.values()) {
      if (rec === this.rootRec) continue
      const on = rec.seen === s
      if (rec.node.active !== on) rec.node.active = on
    }
  }

  private walk(m: ModelNode, parent: Node | null, s: number) {
    const rec = this.recs.get(m)
    if (!rec) {
      if (parent) this.build(m, parent)
      return
    }
    rec.seen = s
    syncRec(m, rec)
    for (const c of m.children) this.walk(c, rec.node, s)
  }

  destroy() {
    if (this.root.isValid) this.root.destroy()
    this.recs.clear()
  }
}

function syncRec(m: ModelNode, rec: Rec) {
  const L = rec.last, n = rec.node
  const p = m.position
  if (p[0] !== L[0] || p[1] !== L[1] || p[2] !== L[2]) {
    L[0] = p[0]; L[1] = p[1]; L[2] = p[2]
    n.setPosition(p[0], p[1], -p[2])
  }
  const q = m.quat
  if (q) {
    if (L[7] !== 1 || q[0] !== L[3] || q[1] !== L[4] || q[2] !== L[5] || q[3] !== L[6]) {
      L[3] = q[0]; L[4] = q[1]; L[5] = q[2]; L[6] = q[3]; L[7] = 1
      n.setRotation(-q[1], -q[2], q[3], q[0])
    }
  } else {
    const r = m.rotation
    if (L[7] !== 0 || r[0] !== L[3] || r[1] !== L[4] || r[2] !== L[5]) {
      L[3] = r[0]; L[4] = r[1]; L[5] = r[2]; L[6] = NaN; L[7] = 0
      const e = euler(r[0], r[1], r[2])
      n.setRotation(-e.x, -e.y, e.z, e.w)
    }
  }
  const s = m.scale
  if (s[0] !== L[8] || s[1] !== L[9] || s[2] !== L[10]) {
    L[8] = s[0]; L[9] = s[1]; L[10] = s[2]
    n.setScale(s[0], s[1], s[2])
  }
  // 内置模型零件：模型 / 材质换了才改
  const part = m.part
  if (part) {
    if (!rec.partR) {
      rec.partR = n.addComponent(MeshRenderer)
      rec.partR.shadowCastingMode = 0
    }
    if (rec.partModel !== part.model) {
      rec.partR.mesh = primMesh(part.model, 'ad')
      rec.partModel = part.model
    }
    if (rec.partMat !== part.material) {
      rec.partR.setSharedMaterial(artMaterial(part.material), 0)
      rec.partMat = part.material
    }
  } else if (rec.partR) {
    rec.partR.destroy()
    rec.partR = null; rec.partModel = null; rec.partMat = null
  }
  // 程序网格：换了对象才重挂（每段一个子节点）
  const mesh = m.mesh ?? null
  if (rec.mesh !== mesh) {
    for (const c of rec.meshNodes) c.destroy()
    rec.meshNodes = []
    rec.mesh = mesh
    if (mesh) {
      mesh.parts.forEach((pt, i) => {
        if (!pt.indices.length) return
        const c = new Node('mesh' + i)
        c.setParent(n)
        addRenderer(c, builtPartMesh(pt), artMaterial(pt.material))
        rec.meshNodes.push(c)
      })
    }
  }
}

/** 一次性的程序网格（addBuiltMesh）：每段一个子节点；网格是这个句柄独占的，返回给调用方在 remove 时销毁 */
export function buildBuiltMesh(mesh: BuiltMesh, parent: Node, name: string): { node: Node; owned: Mesh[] } {
  const node = new Node(name)
  node.setParent(parent)
  const owned: Mesh[] = []
  mesh.parts.forEach((pt, i) => {
    if (!pt.indices.length) return
    const m = meshFromGeo(shadedGeo(pt))
    owned.push(m)
    const c = new Node('mesh' + i)
    c.setParent(node)
    addRenderer(c, m, artMaterial(pt.material))
  })
  return { node, owned }
}

// ================================================================== 特效（drawFx：每层一个节点池，按下标复用）

interface FxSlot { node: Node; r: MeshRenderer; model: string; mat: ArtMat | null }

export class FxLayer {
  readonly node: Node
  private slots: FxSlot[] = []
  private ring: 'ad' | 'vac'

  constructor(parent: Node, readonly name: string) {
    this.node = new Node('fx_' + name)
    this.node.setParent(parent)
    this.ring = name === 'vacuum' ? 'vac' : 'ad'
  }

  draw(list: readonly FxInst[]) {
    let k = 0
    for (let i = 0; i < list.length; i++) {
      const f = list[i]
      if (!f || !f.visible) continue
      let s = this.slots[k]
      if (!s) {
        const n = new Node('fx' + k)
        n.setParent(this.node)
        const r = n.addComponent(MeshRenderer)
        r.shadowCastingMode = 0
        s = { node: n, r, model: '', mat: null }
        this.slots.push(s)
      }
      k++
      if (!s.node.active) s.node.active = true
      if (s.model !== f.model) {
        s.r.mesh = primMesh(f.model, this.ring)
        s.model = f.model
      }
      if (s.mat !== f.material) {
        s.r.setSharedMaterial(artMaterial(f.material), 0)
        s.mat = f.material
      }
      s.node.setPosition(f.px, f.py, -f.pz)
      s.node.setRotation(-f.qx, -f.qy, f.qz, f.qw)
      s.node.setScale(f.sx, f.sy, f.sz)
    }
    for (let i = k; i < this.slots.length; i++) {
      if (this.slots[i].node.active) this.slots[i].node.active = false
    }
  }

  destroy() {
    if (this.node.isValid) this.node.destroy()
    this.slots = []
  }
}

// ================================================================== 场景清单的零件 / 合批长方体：烘成几份顶点色大网格

/** 往一份大网格里追加（原版坐标进，Cocos 坐标出；颜色 × 明暗烘进顶点色） */
class Acc {
  pos: number[] = []
  col: number[] = []
  idx: number[] = []

  /** xf：位置 + 旋转矩阵（行主序 3×3）+ 缩放；null = 已是世界坐标 */
  add(P: ArrayLike<number>, N: ArrayLike<number>, I: ArrayLike<number> | null, c: RGBA, shaded: boolean,
    xf: { p: number[]; s: number[]; m: number[] } | null) {
    const base = this.pos.length / 3
    const nv = Math.floor(P.length / 3)
    const isx = xf && xf.s[0] ? 1 / xf.s[0] : 0, isy = xf && xf.s[1] ? 1 / xf.s[1] : 0, isz = xf && xf.s[2] ? 1 / xf.s[2] : 0
    for (let v = 0; v < nv; v++) {
      const o = v * 3
      let x = P[o], y = P[o + 1], z = P[o + 2]
      let nx = N[o], ny = N[o + 1], nz = N[o + 2]
      if (xf) {
        const m = xf.m
        const lx = x * xf.s[0], ly = y * xf.s[1], lz = z * xf.s[2]
        x = m[0] * lx + m[1] * ly + m[2] * lz + xf.p[0]
        y = m[3] * lx + m[4] * ly + m[5] * lz + xf.p[1]
        z = m[6] * lx + m[7] * ly + m[8] * lz + xf.p[2]
        // 法线：非等比缩放用逆缩放
        const ax = nx * isx, ay = ny * isy, az = nz * isz
        nx = m[0] * ax + m[1] * ay + m[2] * az
        ny = m[3] * ax + m[4] * ay + m[5] * az
        nz = m[6] * ax + m[7] * ay + m[8] * az
        const l = Math.hypot(nx, ny, nz) || 1
        nx /= l; ny /= l; nz /= l
      }
      this.pos.push(x, y, -z)
      const k = shaded ? shade(nx, ny, -nz) : 1
      this.col.push(c[0] * k, c[1] * k, c[2] * k, c[3])
    }
    const ni = I ? I.length : nv
    for (let t = 0; t + 2 < ni; t += 3) {
      const a = I ? I[t] : t, b = I ? I[t + 1] : t + 1, d = I ? I[t + 2] : t + 2
      this.idx.push(base + a, base + d, base + b)   // 镜像后绕序反过来
    }
  }

  geo(): GeoArrays | null {
    if (!this.idx.length) return null
    return { positions: new Float32Array(this.pos), colors: new Float32Array(this.col), indices: new Uint32Array(this.idx) }
  }
}

/** 原版四元数（w, x, y, z）→ 旋转矩阵（行主序） */
function quatMat(w: number, x: number, y: number, z: number): number[] {
  return [
    1 - 2 * (y * y + z * z), 2 * (x * y - w * z), 2 * (x * z + w * y),
    2 * (x * y + w * z), 1 - 2 * (x * x + z * z), 2 * (y * z - w * x),
    2 * (x * z - w * y), 2 * (y * z + w * x), 1 - 2 * (x * x + y * y),
  ]
}

const IDENT3 = [1, 0, 0, 0, 1, 0, 0, 0, 1]

export interface BakedScene { name: string; geo: GeoArrays; mat: Material }

/**
 * TODO(render)：场景清单的 parts（Box / Cylinder）和 batches（长方体合批）都是静止的，这里按材质种类烘成三份大网格
 * （不透明受光 / 半透明受光 / 不受光），颜色 × 明暗写进顶点色——几百个零件 3 次绘制。decor / proxies 由 World 摆城市包模型。
 */
export function bakeScene(spec: SceneSpec): BakedScene[] {
  const lit = new Acc(), alpha = new Acc(), flat = new Acc()
  const put = (mat: SceneMat, P: ArrayLike<number>, N: ArrayLike<number>, I: ArrayLike<number> | null,
    xf: { p: number[]; s: number[]; m: number[] } | null) => {
    if (mat.kind === 'alpha') alpha.add(P, N, I, [mat.r, mat.g, mat.b, mat.a], true, xf)
    else if (mat.kind === 'unlit') flat.add(P, N, I, [mat.r, mat.g, mat.b, 1], false, xf)
    else {
      const k = 1 + 0.35 * (mat.metal || 0)
      lit.add(P, N, I, [mat.r * k, mat.g * k, mat.b * k, 1], true, xf)
    }
  }
  for (const p of spec.parts || []) {
    const g = primGeometry(p.model, 'ad')
    let m = IDENT3
    if (p.rot && (p.rot[0] || p.rot[1] || p.rot[2])) {
      const q = euler(p.rot[0] || 0, p.rot[1] || 0, p.rot[2] || 0)
      m = quatMat(q.w, q.x, q.y, q.z)
    }
    put(p.mat, g.positions, g.normals, g.indices, { p: p.pos, s: p.size, m })
  }
  for (const b of spec.batches || []) {
    for (const grp of b.groups) {
      const mm = boxesToMesh(grp.boxes)
      if (mm.positions.length) put(grp.mat, mm.positions, mm.normals, null, null)
    }
  }
  const out: BakedScene[] = []
  const g1 = lit.geo(), g2 = alpha.geo(), g3 = flat.geo()
  if (g1) out.push({ name: 'parts_lit', geo: g1, mat: unlitMat('scene|lit', 0, true, [1, 1, 1, 1], true) })
  if (g2) out.push({ name: 'parts_alpha', geo: g2, mat: unlitMat('scene|alpha', 1, true, [1, 1, 1, 1], true) })
  if (g3) out.push({ name: 'parts_unlit', geo: g3, mat: unlitMat('scene|unlit', 0, true, [1, 1, 1, 1], false) })
  return out
}
