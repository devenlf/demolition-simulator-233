// 塌落整块 / 倾倒体（game/collapse.ts）的显示：每个 body 一个节点（实心 / 玻璃 / 外壳三份网格），每帧照 rx/ry/rz + rot 摆。
// ≈ 原版 Collapse.lua 里给每个 FallingChunk / ToppleBody 建的 CustomGeometry 节点。
import { MeshRenderer, Node, Quat } from 'cc'
import type { CollapseSystem, FallingChunk, ToppleBody } from '../game/collapse'
import { geoFromMeshData, meshFromGeo } from './meshes'
import { wallMaterials } from './WallView'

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
    const parts: [any, any][] = [[b.mesh.solid, m.solid], [b.mesh.alpha, m.alpha], [b.mesh.skin, m.skin]]
    for (const [md, mat] of parts) {
      if (!md) continue
      const r = n.addComponent(MeshRenderer)
      r.mesh = meshFromGeo(geoFromMeshData(md))
      r.material = mat
      r.shadowCastingMode = 0
    }
    this.nodes.set(b.id, n)
    this.place(b, n)
  }

  private remove(b: Body) {
    const n = this.nodes.get(b.id)
    if (!n) return
    // 网格是这一个节点独占的：连同网格一起释放
    for (const r of n.getComponents(MeshRenderer)) r.mesh?.destroy()
    n.destroy()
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

  clear() {
    for (const [, n] of this.nodes) {
      for (const r of n.getComponents(MeshRenderer)) r.mesh?.destroy()
      n.destroy()
    }
    this.nodes.clear()
  }
}
