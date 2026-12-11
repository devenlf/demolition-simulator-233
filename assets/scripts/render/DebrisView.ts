// 碎渣 / 碎屑 / 粉尘 / 金币 / 倒料飞块（game/debris.ts）的显示。
// 原版每块一个 StaticModel 节点；H5 上几百个节点太贵，这里每帧把所有碎块按各自的位置 / 旋转 / 缩放 / 颜色
// 合并成两份动态网格（不透明一份、半透明粉尘一份），一共 2 次绘制。
import { Node } from 'cc'
import type { DebrisSystem, Particle } from '../game/debris'
import { rockMesh, ROCK_COUNT } from '../game/debris'
import { DynamicMeshSlot, shade, vertexColorMaterial } from './meshes'

interface Template { pos: Float32Array; nrm: Float32Array; idx: Uint16Array | Uint32Array; nv: number; ni: number }

function boxTemplate(): Template {
  const pos: number[] = [], nrm: number[] = [], idx: number[] = []
  const F = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]
  for (const n of F) {
    // 面上两个切向
    const u = n[0] ? [0, 1, 0] : [1, 0, 0]
    const v = [n[1] * u[2] - n[2] * u[1], n[2] * u[0] - n[0] * u[2], n[0] * u[1] - n[1] * u[0]]
    const b = pos.length / 3
    for (const [a, c] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      pos.push((n[0] + u[0] * a + v[0] * c) * 0.5, (n[1] + u[1] * a + v[1] * c) * 0.5, (n[2] + u[2] * a + v[2] * c) * 0.5)
      nrm.push(n[0], n[1], n[2])
    }
    // 绕序按 Urho（左手系）正面：(b-a)×(c-a) 朝外
    idx.push(b, b + 2, b + 1, b, b + 3, b + 2)
  }
  return fixWinding({ pos: new Float32Array(pos), nrm: new Float32Array(nrm), idx: new Uint16Array(idx), nv: pos.length / 3, ni: idx.length })
}

function cylinderTemplate(seg = 12): Template {
  const pos: number[] = [], nrm: number[] = [], idx: number[] = []
  for (let i = 0; i < seg; i++) {
    const a0 = i / seg * Math.PI * 2, a1 = (i + 1) / seg * Math.PI * 2
    const x0 = Math.cos(a0) * 0.5, z0 = Math.sin(a0) * 0.5, x1 = Math.cos(a1) * 0.5, z1 = Math.sin(a1) * 0.5
    const am = (a0 + a1) / 2
    let b = pos.length / 3
    pos.push(x0, -0.5, z0, x1, -0.5, z1, x1, 0.5, z1, x0, 0.5, z0)
    for (let k = 0; k < 4; k++) nrm.push(Math.cos(am), 0, Math.sin(am))
    idx.push(b, b + 1, b + 2, b, b + 2, b + 3)
    b = pos.length / 3
    pos.push(0, 0.5, 0, x0, 0.5, z0, x1, 0.5, z1)
    for (let k = 0; k < 3; k++) nrm.push(0, 1, 0)
    idx.push(b, b + 1, b + 2)
    b = pos.length / 3
    pos.push(0, -0.5, 0, x1, -0.5, z1, x0, -0.5, z0)
    for (let k = 0; k < 3; k++) nrm.push(0, -1, 0)
    idx.push(b, b + 1, b + 2)
  }
  return fixWinding({ pos: new Float32Array(pos), nrm: new Float32Array(nrm), idx: new Uint16Array(idx), nv: pos.length / 3, ni: idx.length })
}

/** 统一成「(b-a)×(c-a) 与法线同向」（Urho 正面约定），之后镜像时再统一翻 */
function fixWinding(t: Template): Template {
  const P = t.pos, N = t.nrm, I = t.idx
  for (let i = 0; i < t.ni; i += 3) {
    const a = I[i] * 3, b = I[i + 1] * 3, c = I[i + 2] * 3
    const e1x = P[b] - P[a], e1y = P[b + 1] - P[a + 1], e1z = P[b + 2] - P[a + 2]
    const e2x = P[c] - P[a], e2y = P[c + 1] - P[a + 1], e2z = P[c + 2] - P[a + 2]
    const cx = e1y * e2z - e1z * e2y, cy = e1z * e2x - e1x * e2z, cz = e1x * e2y - e1y * e2x
    if (cx * N[a] + cy * N[a + 1] + cz * N[a + 2] < 0) { const s = I[i + 1]; I[i + 1] = I[i + 2]; I[i + 2] = s }
  }
  return t
}

function fromMeshData(md: ReturnType<typeof rockMesh>): Template {
  return { pos: md.positions, nrm: md.normals, idx: md.indices, nv: md.vertexCount, ni: md.indexCount }
}

/** 一批合并网格的缓冲 */
class Batch {
  pos = new Float32Array(3 * 4096)
  col = new Float32Array(4 * 4096)
  idx = new Uint32Array(6 * 4096)
  nv = 0
  ni = 0
  readonly slot: DynamicMeshSlot
  constructor(parent: Node, name: string, transparent: boolean) {
    this.slot = new DynamicMeshSlot(parent, name, vertexColorMaterial({ transparent, key: 'debris_' + name }))
  }
  reserve(v: number, i: number) {
    if ((this.nv + v) * 3 > this.pos.length) {
      let cap = this.pos.length / 3
      while (cap < this.nv + v) cap *= 2
      const p = new Float32Array(cap * 3); p.set(this.pos); this.pos = p
      const c = new Float32Array(cap * 4); c.set(this.col); this.col = c
    }
    if (this.ni + i > this.idx.length) {
      let cap = this.idx.length
      while (cap < this.ni + i) cap *= 2
      const n = new Uint32Array(cap); n.set(this.idx); this.idx = n
    }
  }
  flush() {
    if (this.ni === 0) { this.slot.set(null); return }
    this.slot.set({
      positions: this.pos.subarray(0, this.nv * 3), colors: this.col.subarray(0, this.nv * 4), indices: this.idx.subarray(0, this.ni),
    })
  }
}

export class DebrisView {
  readonly node: Node
  private rocks: Template[] = []
  private box = boxTemplate()
  private cyl = cylinderTemplate()
  private solid: Batch
  private dust: Batch

  constructor(parent: Node, private sys: DebrisSystem) {
    this.node = new Node('debris')
    this.node.setParent(parent)
    for (let i = 1; i <= ROCK_COUNT; i++) this.rocks.push(fromMeshData(rockMesh(i)))
    this.solid = new Batch(this.node, 'solid', false)
    this.dust = new Batch(this.node, 'dust', true)
  }

  /** 每帧（Debris.update 之后） */
  sync() {
    const s = this.solid, d = this.dust
    s.nv = s.ni = 0
    d.nv = d.ni = 0
    const sys = this.sys
    for (const p of sys.pieces) this.emit(s, p)
    for (const p of sys.chips) this.emit(s, p)
    for (const p of sys.coins) this.emit(s, p)
    for (const p of sys.flyers) this.emit(s, p)
    for (const p of sys.dust) this.emit(d, p)
    s.flush()
    d.flush()
  }

  private emit(b: Batch, p: Particle) {
    const t = p.model === 'rock' ? this.rocks[p.rock] || this.rocks[0] : p.model === 'cylinder' ? this.cyl : this.box
    b.reserve(t.nv, t.ni)
    // 旋转：Urho Quaternion(angle, axis)（轴会单位化）→ 旋转矩阵
    let ax = p.rax, ay = p.ray, az = p.raz
    const al = Math.hypot(ax, ay, az)
    if (al > 1e-6) { ax /= al; ay /= al; az /= al } else { ax = 0; ay = 1; az = 0 }
    const h = p.rAngle * Math.PI / 360
    const sw = Math.cos(h), sn = Math.sin(h)
    const qx = ax * sn, qy = ay * sn, qz = az * sn, qw = sw
    const m00 = 1 - 2 * (qy * qy + qz * qz), m01 = 2 * (qx * qy - qw * qz), m02 = 2 * (qx * qz + qw * qy)
    const m10 = 2 * (qx * qy + qw * qz), m11 = 1 - 2 * (qx * qx + qz * qz), m12 = 2 * (qy * qz - qw * qx)
    const m20 = 2 * (qx * qz - qw * qy), m21 = 2 * (qy * qz + qw * qx), m22 = 1 - 2 * (qx * qx + qy * qy)
    const sx = p.sx, sy = p.sy, sz = p.sz
    const spec = p.spec
    const lit = spec.kind !== 'unlit' && spec.kind !== 'glow'
    const cr = spec.r, cg = spec.g, cb = spec.b, ca = spec.kind === 'alpha' || spec.kind === 'glow' ? spec.a : 1
    const P = t.pos, N = t.nrm
    const base = b.nv
    const OP = b.pos, OC = b.col
    for (let v = 0; v < t.nv; v++) {
      const i3 = v * 3
      const lx = P[i3] * sx, ly = P[i3 + 1] * sy, lz = P[i3 + 2] * sz
      const wx = m00 * lx + m01 * ly + m02 * lz + p.rx
      const wy = m10 * lx + m11 * ly + m12 * lz + p.ry
      const wz = m20 * lx + m21 * ly + m22 * lz + p.rz
      const o = (base + v) * 3
      OP[o] = wx; OP[o + 1] = wy; OP[o + 2] = -wz
      let k = 1
      if (lit) {
        const nx = N[i3], ny = N[i3 + 1], nz = N[i3 + 2]
        const rnx = m00 * nx + m01 * ny + m02 * nz, rny = m10 * nx + m11 * ny + m12 * nz, rnz = m20 * nx + m21 * ny + m22 * nz
        k = shade(rnx, rny, -rnz)
      }
      const c = (base + v) * 4
      OC[c] = cr * k; OC[c + 1] = cg * k; OC[c + 2] = cb * k; OC[c + 3] = ca
    }
    const I = t.idx, OI = b.idx
    let w = b.ni
    // 镜像后绕序翻转
    for (let i = 0; i < t.ni; i += 3) {
      OI[w++] = base + I[i]; OI[w++] = base + I[i + 2]; OI[w++] = base + I[i + 1]
    }
    b.ni = w
    b.nv = base + t.nv
  }

  clear() {
    this.solid.slot.set(null)
    this.dust.slot.set(null)
  }
}
