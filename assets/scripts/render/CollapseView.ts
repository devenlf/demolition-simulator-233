// 塌落整块 / 倾倒体（game/collapse.ts）的显示：每个 body 一个节点（实心 / 玻璃 / 外壳最多三份网格），每帧照 rx/ry/rz + rot 摆。
// ≈ 原版 Collapse.lua 里给每个 FallingChunk / ToppleBody 建的 CustomGeometry 节点。
// 明暗在 shader 里按世界法线实时算（整块翻滚时亮面跟着变）；塌落块投影（原版 Collapse.lua g.castShadows = true）。
// 整栋塌的时候同时有上百块，每块要在阴影图里各画一遍：原版每块都投影，233 同（maxCast 默认不限；测性能时 tools/browser/scenarios/perf.mjs --max-cast 可以临时限）。
import { MeshRenderer, Node, Quat } from 'cc'
import type { CollapseSystem, FallingChunk, ToppleBody } from '../game/collapse'
import { meshFromMerged, setShadowFlags } from './meshes'
import { wallMaterials } from './WallView'
import { chunkGeo, concatGeos } from './wallgeo'

type Body = FallingChunk | ToppleBody

/** 同时投影的塌落块上限默认值（不限 = 同原版 Collapse.lua 每块 castShadows = true） */
export const MAX_CAST = Infinity

const q = new Quat()

export class CollapseView {
  readonly node: Node
  private nodes = new Map<number, Node>()
  /** 同时投影的塌落块上限（先来的投；倾倒体都是整栋的大块，先来的一般就是它们） */
  maxCast = MAX_CAST

  constructor(parent: Node, private sys: CollapseSystem) {
    this.node = new Node('collapse')
    this.node.setParent(parent)
    sys.onAdd = b => this.add(b)
    sys.onRemove = b => this.remove(b)
  }

  private add(b: Body) {
    const n = new Node(`${b.kind}_${b.id}`)
    n.setParent(this.node)
    const m = wallMaterials()
    const cast = this.nodes.size < this.maxCast
    const parts: [any, any, boolean][] = [[b.mesh.solid, m.solid, false], [b.mesh.alpha, m.alpha, false], [b.mesh.skin, m.skin, true]]
    for (const [md, mat, tex] of parts) {
      if (!md) continue
      for (const g of concatGeos([chunkGeo(md, tex)])) {
        const c = new Node('m')
        c.setParent(n)
        const r = c.addComponent(MeshRenderer)
        r.mesh = meshFromMerged(g)
        r.material = mat
        setShadowFlags(r, cast) // 玻璃也投（原版整块一个 CustomGeometry，castShadows = true）
      }
    }
    this.nodes.set(b.id, n)
    this.place(b, n)
  }

  private release(n: Node) {
    // 网格是这一个节点独占的：连同网格一起释放
    for (const r of n.getComponentsInChildren(MeshRenderer)) r.mesh?.destroy()
    n.destroy()
  }

  private remove(b: Body) {
    const n = this.nodes.get(b.id)
    if (!n) return
    this.release(n)
    this.nodes.delete(b.id)
  }

  private place(b: Body, n: Node) {
    n.setPosition(b.rx, b.ry, -b.rz)
    // Urho 四元数（左手系）z 镜像：(w, x, y, z) → (w, -x, -y, z)
    q.set(-b.rot.x, -b.rot.y, b.rot.z, b.rot.w)
    n.setRotation(q)
  }

  /** 每帧（Collapse.update 之后） */
  sync() {
    for (const b of this.sys.chunks) {
      const n = this.nodes.get(b.id)
      if (n) this.place(b, n)
    }
    for (const b of this.sys.topples) {
      const n = this.nodes.get(b.id)
      if (n) this.place(b, n)
    }
  }

  get count(): number { return this.nodes.size }

  clear() {
    for (const [, n] of this.nodes) this.release(n)
    this.nodes.clear()
  }
}
