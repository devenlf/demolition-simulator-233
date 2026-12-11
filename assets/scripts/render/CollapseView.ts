// 塌落整块 / 倾倒体（game/collapse.ts）的显示：每个 body 一个节点（实心 / 玻璃 / 外壳最多三份网格），每帧照 rx/ry/rz + rot 摆。
// ≈ 原版 Collapse.lua 里给每个 FallingChunk / ToppleBody 建的 CustomGeometry 节点。
// 明暗在建的时候按当时的朝向烘（之后跟着整块转，倒下去的楼顶面还是亮的——一两秒的事，看不出来）。
import { MeshRenderer, Node, Quat } from 'cc'
import type { CollapseSystem, FallingChunk, ToppleBody } from '../game/collapse'
import { meshFromMerged } from './meshes'
import { wallMaterials } from './WallView'
import { chunkGeo, concatGeos } from './wallgeo'

type Body = FallingChunk | ToppleBody

const q = new Quat()

export class CollapseView {
  readonly node: Node
  private nodes = new Map<number, Node>()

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
    const parts: [any, any, boolean][] = [[b.mesh.solid, m.solid, false], [b.mesh.alpha, m.alpha, false], [b.mesh.skin, m.skin, true]]
    for (const [md, mat, tex] of parts) {
      if (!md) continue
      for (const g of concatGeos([chunkGeo(md, tex)])) {
        const c = new Node('m')
        c.setParent(n)
        const r = c.addComponent(MeshRenderer)
        r.mesh = meshFromMerged(g)
        r.material = mat
        r.shadowCastingMode = 0
        r.receiveShadow = 0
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
