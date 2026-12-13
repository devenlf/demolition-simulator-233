// 碎渣 / 碎屑 / 粉尘 / 金币 / 倒料飞块（game/debris.ts）的显示。
// 原版每块一个 StaticModel 节点；H5 上几百个节点太贵，这里每帧把所有碎块按各自的位置 / 旋转 / 缩放 / 颜色
// 合并成动态网格（不透明一份、半透明粉尘一份；超过 65535 顶点再开一份），一共 2 次左右绘制。
// 法线按每块当前的世界朝向写（每帧重算），明暗在 shader 里算。碎渣不投影（原版 Debris.lua sm.castShadows = false）。
// 粉尘是半透明的：每帧按离镜头从远到近排好再合（原版每块一个节点，引擎按距离排序；合成一份以后要自己排，不然叠在一起会穿插）。
import { Node } from 'cc'
import type { DebrisSystem, Particle } from '../game/debris'
import { rockMesh, ROCK_COUNT } from '../game/debris'
import { DynamicMeshSlot, getMaterial } from './meshes'
import { fromCellMat, ShadeMat } from './light'
import { GeoBuilder, SrcGeo, Xform } from './merge'
import { primGeo } from './prims'

/** 一层：每帧清空重攒，按 65535 顶点分份 */
class Layer {
  private builders: GeoBuilder[] = []
  private slots: DynamicMeshSlot[] = []
  private used = 0
  constructor(private parent: Node, private name: string, private transparent: boolean) {}

  begin() {
    this.used = 0
    if (this.builders[0]) this.builders[0].reset()
  }

  add(src: SrcGeo, xf: Xform, mat: ShadeMat) {
    let b = this.builders[this.used]
    if (!b) { b = new GeoBuilder(false, 4096, 6144); this.builders[this.used] = b }
    if (b.add(src, xf, mat) < 0) {
      this.used++
      let nb = this.builders[this.used]
      if (!nb) { nb = new GeoBuilder(false, 4096, 6144); this.builders[this.used] = nb }
      nb.reset()
      nb.add(src, xf, mat)
    }
  }

  flush() {
    const n = this.builders[0] && this.builders[0].ni > 0 ? this.used + 1 : 0
    for (let i = 0; i < Math.max(n, this.slots.length); i++) {
      if (i < n) {
        if (!this.slots[i]) this.slots[i] = new DynamicMeshSlot(this.parent, `${this.name}${i}`, getMaterial(this.transparent ? 'alpha' : 'opaque'), false, true)
        this.slots[i].set(this.builders[i].view())
      } else if (this.slots[i]) this.slots[i].set(null)
    }
  }

  stats() {
    let verts = 0, draws = 0
    for (const s of this.slots) if (s.tris > 0) { verts += s.verts; draws++ }
    return { verts, draws }
  }

  clear() { for (const s of this.slots) s.set(null) }
}

const xf: Xform = { px: 0, py: 0, pz: 0, qw: 1, qx: 0, qy: 0, qz: 0, sx: 1, sy: 1, sz: 1 }
const matCache = new Map<string, ShadeMat>()
function shadeOf(spec: any): ShadeMat {
  const k = spec.key as string
  let m = matCache.get(k)
  if (!m) { m = fromCellMat(spec); matCache.set(k, m) }
  return m
}

export class DebrisView {
  readonly node: Node
  private rocks: SrcGeo[] = []
  private solid: Layer
  private dust: Layer

  constructor(parent: Node, private sys: DebrisSystem) {
    this.node = new Node('debris')
    this.node.setParent(parent)
    for (let i = 1; i <= ROCK_COUNT; i++) {
      const md = rockMesh(i)
      this.rocks.push({ positions: md.positions, normals: md.normals, indices: md.indices, vertexCount: md.vertexCount, indexCount: md.indexCount })
    }
    this.solid = new Layer(this.node, 'solid', false)
    this.dust = new Layer(this.node, 'dust', true)
  }

  private keys = new Float64Array(256)
  private idx = new Uint32Array(256)

  /** 每帧（Debris.update 之后）；cam = 镜头位置（原版坐标），粉尘按它从远到近排 */
  sync(cam?: { x: number; y: number; z: number } | null) {
    const s = this.solid, d = this.dust
    s.begin()
    d.begin()
    const sys = this.sys
    for (const p of sys.pieces) this.emit(s, p)
    for (const p of sys.chips) this.emit(s, p)
    for (const p of sys.coins) this.emit(s, p)
    for (const p of sys.flyers) this.emit(s, p)
    const dust = sys.dust
    const n = dust.length
    if (cam && n > 1) {
      if (this.keys.length < n) { this.keys = new Float64Array(n * 2); this.idx = new Uint32Array(n * 2) }
      const keys = this.keys
      for (let i = 0; i < n; i++) {
        const p = dust[i]
        keys[i] = (p.rx - cam.x) ** 2 + (p.ry - cam.y) ** 2 + (p.rz - cam.z) ** 2
        this.idx[i] = i
      }
      const ord = this.idx.subarray(0, n)
      ord.sort((a, b) => keys[b] - keys[a])
      for (let i = 0; i < n; i++) this.emit(d, dust[ord[i]])
    } else {
      for (const p of dust) this.emit(d, p)
    }
    s.flush()
    d.flush()
  }

  private emit(layer: Layer, p: Particle) {
    const t = p.model === 'rock' ? this.rocks[p.rock] || this.rocks[0] : primGeo(p.model === 'cylinder' ? 'Cylinder' : 'Box')
    // 旋转：Urho Quaternion(angle, axis)（轴会单位化）
    let ax = p.rax, ay = p.ray, az = p.raz
    const al = Math.hypot(ax, ay, az)
    if (al > 1e-6) { ax /= al; ay /= al; az /= al } else { ax = 0; ay = 1; az = 0 }
    const h = p.rAngle * Math.PI / 360
    const sn = Math.sin(h)
    xf.qw = Math.cos(h); xf.qx = ax * sn; xf.qy = ay * sn; xf.qz = az * sn
    xf.px = p.rx; xf.py = p.ry; xf.pz = p.rz
    xf.sx = p.sx; xf.sy = p.sy; xf.sz = p.sz
    layer.add(t, xf, shadeOf(p.spec))
  }

  stats() {
    const a = this.solid.stats(), b = this.dust.stats()
    return { verts: a.verts + b.verts, draws: a.draws + b.draws }
  }

  clear() {
    this.solid.clear()
    this.dust.clear()
  }
}
