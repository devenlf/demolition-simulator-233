// 程序模型（game/art 的 ModelNode 节点树：手持工具、粉碎机、箱子、炸药、气泡、弹体……）→ Cocos 节点。
// ≈ 原版代码拼模型时建的 Node 树：一个 ModelNode 一个 Cocos 节点（名字一样），有网格的挂 MeshRenderer
// （BuiltMesh 按混合方式合成最多三份；内置模型零件按（模型、材质）共用一份网格）。
// 逻辑每帧原地改节点树（poseViewModel、开箱动画、粉碎机齿辊……），updateModel 把变换同步过来；
// 零件换了材质（炸药指示灯亮 / 灭）换网格；新长出来的子节点补建、没了的删掉。
// 句柄 = 一个「摆放节点」（placeModel 摆整体）+ 下面一棵节点树（updateModel 照逻辑摆）。
import { Mesh, MeshRenderer, Node, Quat, Vec3 } from 'cc'
import type { BuiltMesh, ModelNode } from '../game/art/meshkit'
import type { MatSpec } from '../game/art/mat-spec'
import { getMaterial, meshFromMerged } from './meshes'
import { builtMeshGeos, nodeQuatArr, partGeos, shadeKey, BlendGeo } from './model-geo'
import { quatMul } from './merge'

interface CachedMesh { blend: BlendGeo['blend']; mesh: Mesh }

// 网格按（来源、明暗朝向）缓存：明暗按节点建好时在世界里的朝向烘（粉碎机转 90° 摆，正面照样按朝东烘）
const builtCache = new WeakMap<BuiltMesh, Map<string, CachedMesh[]>>()
const partCache = new Map<string, CachedMesh[]>()

function meshesOf(geos: BlendGeo[]): CachedMesh[] {
  return geos.map(g => ({ blend: g.blend, mesh: meshFromMerged(g.geo) }))
}

function builtMeshes(m: BuiltMesh, q: number[] | null): CachedMesh[] {
  let byQ = builtCache.get(m)
  if (!byQ) { byQ = new Map(); builtCache.set(m, byQ) }
  const k = shadeKey(q)
  let c = byQ.get(k)
  if (!c) { c = meshesOf(builtMeshGeos(m, null, k ? q : null)); byQ.set(k, c) }
  return c
}

function partMeshes(model: string, mat: MatSpec, q: number[] | null): CachedMesh[] {
  const sk = shadeKey(q)
  const k = model + '|' + mat.key + '|' + sk
  let c = partCache.get(k)
  if (!c) { c = meshesOf(partGeos(model, mat, sk ? q : null)); partCache.set(k, c) }
  return c
}

const QI = [1, 0, 0, 0]

/** 节点树里一个节点对应的 Cocos 节点 */
interface Bound {
  node: Node
  /** 当前挂的网格来源（换了就重挂） */
  mesh?: BuiltMesh
  partKey?: string
  renderers: MeshRenderer[]
  /** 子节点（和 ModelNode.children 顺序对应） */
  kids: Map<ModelNode, Bound>
}

const q = new Quat()
const v = new Vec3()

export class ModelInst {
  readonly kind = 'model'
  /** 摆放节点（placeModel 改它） */
  readonly place: Node
  private bound: Bound
  visible = true
  stats = { nodes: 0, renderers: 0 }

  constructor(parent: Node, readonly model: ModelNode) {
    this.place = new Node('model_' + model.name)
    this.place.setParent(parent)
    this.bound = this.build(model, this.place, QI)
  }

  /** pq：父节点累计的朝向（原版四元数），明暗按 pq·本节点朝向 烘 */
  private build(n: ModelNode, parent: Node, pq: number[]): Bound {
    const node = new Node(n.name)
    node.setParent(parent)
    const b: Bound = { node, renderers: [], kids: new Map() }
    this.stats.nodes++
    this.applyXf(n, node)
    const q = quatMul(pq, nodeQuatArr(n))
    this.attachMeshes(n, b, q)
    for (const c of n.children) b.kids.set(c, this.build(c, node, q))
    return b
  }

  private applyXf(n: ModelNode, node: Node) {
    node.setPosition(n.position[0], n.position[1], -n.position[2])
    const r = nodeQuatArr(n)
    // 原版 (w, x, y, z) → Cocos (w, -x, -y, z)；Cocos Quat.set 顺序是 (x, y, z, w)
    node.setRotation(q.set(-r[1], -r[2], r[3], r[0]))
    node.setScale(n.scale[0], n.scale[1], n.scale[2])
  }

  private attachMeshes(n: ModelNode, b: Bound, q: number[]) {
    const partKey = n.part ? n.part.model + '|' + n.part.material.key : undefined
    if (b.mesh === n.mesh && b.partKey === partKey && (b.renderers.length > 0 || (!n.mesh && !n.part))) return
    b.mesh = n.mesh
    b.partKey = partKey
    const list: CachedMesh[] = []
    if (n.mesh) list.push(...builtMeshes(n.mesh, q))
    if (n.part) list.push(...partMeshes(n.part.model, n.part.material, q))
    // 份数和混合方式都没变（炸药指示灯亮 / 灭这种只换颜色）：直接换网格，不重建节点
    if (list.length === b.renderers.length && list.every((cm, i) => b.renderers[i].node.name === '#' + cm.blend)) {
      list.forEach((cm, i) => { b.renderers[i].mesh = cm.mesh })
      return
    }
    for (const r of b.renderers) r.node.destroy()
    b.renderers = []
    for (const cm of list) {
      // 网格挂在子节点上（同一个节点挂多个 MeshRenderer 不稳）；子节点不带变换
      const c = new Node('#' + cm.blend)
      c.setParent(b.node)
      const r = c.addComponent(MeshRenderer)
      r.mesh = cm.mesh
      r.material = getMaterial(cm.blend)
      r.shadowCastingMode = 0
      r.receiveShadow = 0
      b.renderers.push(r)
      this.stats.renderers++
    }
  }

  /** 节点树原地改过之后同步（变换、换材质、增删子节点） */
  update(n: ModelNode = this.model) {
    this.sync(n, this.bound, QI)
  }

  private sync(n: ModelNode, b: Bound, pq: number[]) {
    this.applyXf(n, b.node)
    const changed = b.mesh !== n.mesh || (n.part ? n.part.model + '|' + n.part.material.key : undefined) !== b.partKey
    const kids = n.children
    const kidsChanged = kids.length !== b.kids.size || kids.some(c => !b.kids.has(c))
    // 朝向只在要（重）建网格 / 子节点时才算
    const q = changed || kidsChanged || kids.length ? quatMul(pq, nodeQuatArr(n)) : pq
    if (changed) this.attachMeshes(n, b, q)
    if (kidsChanged) {
      // 子节点变了：删掉没了的、补建新的
      const keep = new Set(kids)
      for (const [mn, kb] of b.kids) if (!keep.has(mn)) { kb.node.destroy(); b.kids.delete(mn) }
      for (const c of kids) if (!b.kids.has(c)) b.kids.set(c, this.build(c, b.node, q))
    }
    for (const c of kids) this.sync(c, b.kids.get(c)!, q)
  }

  /** 摆整体（原版坐标、四元数 (w, x, y, z)、缩放） */
  placeAt(pos: ArrayLike<number>, quat?: ArrayLike<number> | null, scale?: ArrayLike<number> | null) {
    this.place.setPosition(v.set(pos[0], pos[1], -pos[2]))
    if (quat) this.place.setRotation(q.set(-quat[1], -quat[2], quat[3], quat[0]))
    if (scale) this.place.setScale(scale[0], scale[1], scale[2])
  }

  setVisible(on: boolean) {
    this.visible = on
    this.place.active = on
  }

  destroy() {
    // 网格是缓存共用的，不跟着删
    this.place.destroy()
  }
}
