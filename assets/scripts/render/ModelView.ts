// 程序模型（game/art 的 ModelNode 节点树：手持工具、粉碎机、箱子、炸药、气泡、弹体……）→ Cocos 节点。
// ≈ 原版代码拼模型时建的 Node 树：一个 ModelNode 一个 Cocos 节点（名字一样），有网格的挂 MeshRenderer
// （BuiltMesh 按混合方式合成最多三份；内置模型零件按（模型、材质）共用一份网格）。
// 逻辑每帧原地改节点树（poseViewModel、开箱动画、粉碎机齿辊……），updateModel 把变换同步过来；
// 零件换了材质（炸药指示灯亮 / 灭）换网格；新长出来的子节点补建、没了的删掉。
// 句柄 = 一个「摆放节点」（placeModel 摆整体）+ 下面一棵节点树（updateModel 照逻辑摆）。
// 明暗在 shader 里按世界法线实时算（手持工具转身、开箱动画、粉碎机齿辊的亮面都跟着变），网格只按来源缓存一份。
// 投影：世界里的模型（粉碎机、箱子、炸药、道具）投影；挂在镜头上的第一人称手持模型不投影（同原版）。
// 自发光通道（爬塔武器 glow 槽，mat-spec opaqueGlow）：那一段单独一个 MeshRenderer + 这一路自己的材质，update 时把通道的颜色推进 uniform
// （≈ 原版每帧 SetShaderParameter("MatEmissiveColor")；网格不换）。
// 光晕（port/glowbloom，render/post.ts）：带自发光通道的渲染器 / 够亮的半透明 Mat.Glow 登记成发光件（画面里有亮着的才跑光晕那几个 pass）；
// 挂镜头的手持模型（vm）不透明零件用发光件变体材质，发光件 pass 里占深度挡住锤身后面的发光件。
import { Mesh, MeshRenderer, Node, Quat, Vec3 } from 'cc'
import type { BuiltMesh, ModelNode } from '../game/art/meshkit'
import type { GlowChannel, MatSpec } from '../game/art/mat-spec'
import { getMaterial, meshFromMerged, setShadowFlags, syncGlow } from './meshes'
import { builtMeshGeos, nodeQuatArr, partGeos, BlendGeo } from './model-geo'
import { addGlowEmitter, removeGlowEmitter } from './post'

interface CachedMesh { blend: BlendGeo['blend']; mesh: Mesh; glow?: GlowChannel; bloom?: boolean }

const builtCache = new WeakMap<BuiltMesh, CachedMesh[]>()
const partCache = new Map<string, CachedMesh[]>()

function meshesOf(geos: BlendGeo[]): CachedMesh[] {
  return geos.map(g => ({ blend: g.blend, mesh: meshFromMerged(g.geo), glow: g.glow, bloom: g.bloom }))
}

/** 渲染器子节点名：混合方式（+ 自发光通道 / 进光晕的半透明） */
const slotName = (cm: CachedMesh) => '#' + cm.blend + (cm.glow ? '~' + cm.glow.key : cm.bloom ? '~bloom' : '')

function builtMeshes(m: BuiltMesh): CachedMesh[] {
  let c = builtCache.get(m)
  if (!c) { c = meshesOf(builtMeshGeos(m)); builtCache.set(m, c) }
  return c
}

function partMeshes(model: string, mat: MatSpec): CachedMesh[] {
  const k = model + '|' + mat.key
  let c = partCache.get(k)
  if (!c) { c = meshesOf(partGeos(model, mat)); partCache.set(k, c) }
  return c
}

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
  /** 这棵树里用到的自发光通道（update 时推进材质） */
  private glows = new Set<GlowChannel>()
  visible = true
  stats = { nodes: 0, renderers: 0 }

  /** cast：投影（第一人称手持模型 false）；vm：挂镜头的手持模型（不透明零件进发光件 pass 占深度） */
  constructor(parent: Node, readonly model: ModelNode, readonly cast = true, readonly vm = false) {
    this.place = new Node('model_' + model.name)
    this.place.setParent(parent)
    this.bound = this.build(model, this.place)
  }

  private build(n: ModelNode, parent: Node): Bound {
    const node = new Node(n.name)
    node.setParent(parent)
    const b: Bound = { node, renderers: [], kids: new Map() }
    this.stats.nodes++
    this.applyXf(n, node)
    this.attachMeshes(n, b)
    for (const c of n.children) b.kids.set(c, this.build(c, node))
    return b
  }

  private applyXf(n: ModelNode, node: Node) {
    node.setPosition(n.position[0], n.position[1], -n.position[2])
    const r = nodeQuatArr(n)
    // 原版 (w, x, y, z) → Cocos (w, -x, -y, z)；Cocos Quat.set 顺序是 (x, y, z, w)
    node.setRotation(q.set(-r[1], -r[2], r[3], r[0]))
    node.setScale(n.scale[0], n.scale[1], n.scale[2])
  }

  private attachMeshes(n: ModelNode, b: Bound) {
    const partKey = n.part ? n.part.model + '|' + n.part.material.key : undefined
    if (b.mesh === n.mesh && b.partKey === partKey && (b.renderers.length > 0 || (!n.mesh && !n.part))) return
    b.mesh = n.mesh
    b.partKey = partKey
    const list: CachedMesh[] = []
    if (n.mesh) list.push(...builtMeshes(n.mesh))
    if (n.part) list.push(...partMeshes(n.part.model, n.part.material))
    for (const cm of list) if (cm.glow) { this.glows.add(cm.glow); syncGlow(cm.glow) }
    // 份数和混合方式都没变（炸药指示灯亮 / 灭这种只换颜色）：直接换网格，不重建节点
    if (list.length === b.renderers.length && list.every((cm, i) => b.renderers[i].node.name === slotName(cm))) {
      list.forEach((cm, i) => { b.renderers[i].mesh = cm.mesh })
      return
    }
    for (const r of b.renderers) { removeGlowEmitter(r); r.node.destroy() }
    b.renderers = []
    for (const cm of list) {
      // 网格挂在子节点上（同一个节点挂多个 MeshRenderer 不稳）；子节点不带变换
      const c = new Node(slotName(cm))
      c.setParent(b.node)
      const r = c.addComponent(MeshRenderer)
      r.mesh = cm.mesh
      r.material = getMaterial(cm.blend, false, false, cm.glow, cm.bloom ? 'bloom' : this.vm ? 'vm' : undefined)
      setShadowFlags(r, this.cast && cm.blend === 'opaque', true)
      if (cm.glow || cm.bloom) addGlowEmitter(r, cm.glow || null)
      b.renderers.push(r)
      this.stats.renderers++
    }
  }

  /** 节点树原地改过之后同步（变换、换材质、增删子节点、自发光通道的颜色） */
  update(n: ModelNode = this.model) {
    this.sync(n, this.bound)
    for (const ch of this.glows) syncGlow(ch)
  }

  private sync(n: ModelNode, b: Bound) {
    this.applyXf(n, b.node)
    const changed = b.mesh !== n.mesh || (n.part ? n.part.model + '|' + n.part.material.key : undefined) !== b.partKey
    const kids = n.children
    const kidsChanged = kids.length !== b.kids.size || kids.some(c => !b.kids.has(c))
    if (changed) this.attachMeshes(n, b)
    if (kidsChanged) {
      // 子节点变了：删掉没了的、补建新的
      const keep = new Set(kids)
      for (const [mn, kb] of b.kids) if (!keep.has(mn)) { kb.node.destroy(); b.kids.delete(mn) }
      for (const c of kids) if (!b.kids.has(c)) b.kids.set(c, this.build(c, b.node))
    }
    for (const c of kids) this.sync(c, b.kids.get(c)!)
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
