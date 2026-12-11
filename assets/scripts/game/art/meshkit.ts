// 低多边形工业建模工具库 ≈ 原版 Game/MeshKit.lua（Synty POLYGON 风格硬面折角建模，按材质分桶合批）。
// 纯数据，不 import 'cc'：Builder 攒三角形，build() 产出 BuiltMesh（每个材质一段非索引平面着色网格）。
//
// ── 坐标系（重要）──────────────────────────────────────────────────────────────
// 这里所有坐标、法线、旋转都沿用原版 UrhoX 的左手系：x 右、y 上、z 前（相机看 +z），角度单位为度。
// 四元数语义与 Urho3D 一致：
//   euler(pitch, yaw, roll) = 原版 Quaternion(x, y, z)：先绕 Z 转 roll，再绕 X 转 pitch，最后绕 Y 转 yaw（q = qY·qX·qZ）
//   angleAxis(angle, axis)  = 原版 Quaternion(angle, axis)
//   fromTo(a, b)            = 原版 Quaternion(Vector3 a, Vector3 b)（FromRotationTo）
// 三角形绕序：原版保证 (b-a)×(c-a) 朝外（左手系下的外法线）。
//
// 渲染层换到 Cocos 右手系（x 右、y 上、相机看 -z）统一做 z 镜像：
//   位置 / 法线 (x, y, z) → (x, y, -z)；三角形绕序反过来（a, b, c → a, c, b）；
//   四元数 (w, x, y, z) → (w, -x, -y, z)；欧拉角先用 euler() 转成四元数再按上式换（Urho 与 Cocos 的欧拉顺序不同，不能直接搬角度）。
// 下面 toRightHanded / quatToRightHanded 就是这套换算，渲染层直接用。
// ─────────────────────────────────────────────────────────────────────────────
import { MatSpec } from './mat-spec'

const { sin, cos, sqrt, PI, min, max } = Math

// ---------------------------------------------------------------- 向量 / 四元数（Urho3D 语义）

export class Vec3 {
  constructor(public x = 0, public y = 0, public z = 0) {}
  add(b: Vec3) { return new Vec3(this.x + b.x, this.y + b.y, this.z + b.z) }
  sub(b: Vec3) { return new Vec3(this.x - b.x, this.y - b.y, this.z - b.z) }
  mul(s: number) { return new Vec3(this.x * s, this.y * s, this.z * s) }
  div(s: number) { return new Vec3(this.x / s, this.y / s, this.z / s) }
  neg() { return new Vec3(-this.x, -this.y, -this.z) }
  len() { return sqrt(this.x * this.x + this.y * this.y + this.z * this.z) }
  dot(b: Vec3) { return this.x * b.x + this.y * b.y + this.z * b.z }
  cross(b: Vec3) { return new Vec3(this.y * b.z - this.z * b.y, this.z * b.x - this.x * b.z, this.x * b.y - this.y * b.x) }
  /** 单位化（零向量原样返回） */
  normalized() { const l = this.len(); return l > 0 ? this.div(l) : new Vec3(this.x, this.y, this.z) }
  lerp(b: Vec3, f: number) { return new Vec3(this.x + (b.x - this.x) * f, this.y + (b.y - this.y) * f, this.z + (b.z - this.z) * f) }
  toArray(): V3T { return [this.x, this.y, this.z] }
}

export const v3 = (x = 0, y = 0, z = 0) => new Vec3(x, y, z)

export class Quat {
  constructor(public w = 1, public x = 0, public y = 0, public z = 0) {}
  /** 四元数乘法（this · r，先 r 后 this） */
  mul(r: Quat) {
    return new Quat(
      this.w * r.w - this.x * r.x - this.y * r.y - this.z * r.z,
      this.w * r.x + this.x * r.w + this.y * r.z - this.z * r.y,
      this.w * r.y + this.y * r.w + this.z * r.x - this.x * r.z,
      this.w * r.z + this.z * r.w + this.x * r.y - this.y * r.x,
    )
  }
  /** 旋转向量（原版 rot * v） */
  rotate(v: Vec3) {
    const c1x = this.y * v.z - this.z * v.y, c1y = this.z * v.x - this.x * v.z, c1z = this.x * v.y - this.y * v.x
    const c2x = this.y * c1z - this.z * c1y, c2y = this.z * c1x - this.x * c1z, c2z = this.x * c1y - this.y * c1x
    return new Vec3(v.x + 2 * (c1x * this.w + c2x), v.y + 2 * (c1y * this.w + c2y), v.z + 2 * (c1z * this.w + c2z))
  }
  toArray(): Q4T { return [this.w, this.x, this.y, this.z] }
}

const D2R2 = PI / 360

/** ≈ 原版 Quaternion(pitch, yaw, roll)：Urho3D FromEulerAngles（先 Z、再 X、最后 Y） */
export function euler(x: number, y: number, z: number): Quat {
  x *= D2R2; y *= D2R2; z *= D2R2
  const sx = sin(x), cx = cos(x), sy = sin(y), cy = cos(y), sz = sin(z), cz = cos(z)
  return new Quat(
    cy * cx * cz + sy * sx * sz,
    cy * sx * cz + sy * cx * sz,
    sy * cx * cz - cy * sx * sz,
    cy * cx * sz - sy * sx * cz,
  )
}

/** ≈ 原版 Quaternion(angle, axis)：绕 axis 转 angle 度 */
export function angleAxis(angle: number, axis: Vec3): Quat {
  const n = axis.normalized()
  const a = angle * D2R2
  const s = sin(a)
  return new Quat(cos(a), n.x * s, n.y * s, n.z * s)
}

/** ≈ 原版 Quaternion(start, end)：Urho3D FromRotationTo */
export function fromTo(start: Vec3, end: Vec3): Quat {
  const a = start.normalized(), b = end.normalized()
  const d = a.dot(b)
  if (d > -1 + 1e-6) {
    const c = a.cross(b)
    const s = sqrt((1 + d) * 2)
    const inv = 1 / s
    return new Quat(0.5 * s, c.x * inv, c.y * inv, c.z * inv)
  }
  let axis = new Vec3(1, 0, 0).cross(a)
  if (axis.len() < 1e-6) axis = new Vec3(0, 1, 0).cross(a)
  return angleAxis(180, axis)
}

export const IDENTITY = new Quat(1, 0, 0, 0)

// ---------------------------------------------------------------- 产出的数据结构

export type V3T = [number, number, number]
export type Q4T = [number, number, number, number]

/** 一段几何：非索引平面着色（每个三角形 3 个独立顶点，法线是面法线），indices 为 0..n-1 顺序 */
export interface Geometry {
  positions: Float32Array
  normals: Float32Array
  indices: Uint32Array
}

/** 一个材质一段 */
export interface MeshPart extends Geometry {
  material: MatSpec
}

/** ≈ 原版 Builder:Build 出来的多材质 CustomGeometry（第 i 段 = 第 i 个子几何，材质顺序同原版） */
export interface BuiltMesh {
  parts: MeshPart[]
}

/** 原版内置模型（Mat.Part / StaticModel）：都是单位尺寸、中心在原点
 *  Box 1×1×1；Sphere 直径 1；Cylinder 直径 1 高 1（沿 Y）；Cone 底面直径 1 高 1（尖朝 +Y，底在 y=-0.5）；Plane 1×1（XZ 平面朝 +Y） */
export type PrimModel = 'Box' | 'Sphere' | 'Cylinder' | 'Cone' | 'Plane'

export interface PartSpec {
  model: PrimModel | 'Ring'   // Ring = 特效用的单位半径圆环网格（mesh 字段给出几何）
  material: MatSpec
}

/** 节点树（≈ 原版 Node）：子节点名字和原版一致，渲染层按名字找子部件做动画 */
export interface ModelNode {
  name: string
  /** 本地位置（左手系） */
  position: V3T
  /** 本地旋转：欧拉角（度）= 原版 Quaternion(pitch, yaw, roll) 的参数 */
  rotation: V3T
  /** 本地旋转的四元数 [w, x, y, z]（原版用 Quaternion(from, to) 这类不是欧拉角的旋转时给出；有它时优先于 rotation） */
  quat?: Q4T
  scale: V3T
  /** 程序拼出的网格（原版 MeshKit Build 出来的 CustomGeometry） */
  mesh?: BuiltMesh
  /** 原版内置模型零件（Mat.Part / StaticModel） */
  part?: PartSpec
  /** 投影（原版 castShadows） */
  castShadows?: boolean
  children: ModelNode[]
}

/** 平铺的方块 / 零件（世界坐标）：街道、场地标记这类直接摆的 Mat.Part，由 flattenParts 从节点树算出 */
export interface Block {
  model: PrimModel | 'Ring'
  /** 世界坐标中心 */
  center: V3T
  /** 尺寸（= 世界缩放；内置模型都是单位尺寸） */
  size: V3T
  /** 世界旋转四元数 [w, x, y, z] */
  quat: Q4T
  material: MatSpec
  castShadows: boolean
  /** 所在节点名（如 Box）和父节点名（如 Shed、ChargeMark），方便渲染层分组 */
  name: string
  parent: string
}

/** 新建一个空节点 */
export function node(name: string, position: V3T = [0, 0, 0], rotation: V3T = [0, 0, 0], scale: V3T = [1, 1, 1]): ModelNode {
  return { name, position, rotation, scale, children: [] }
}

/** ≈ parent:CreateChild(name) */
export function child(parent: ModelNode, name: string, position: V3T = [0, 0, 0]): ModelNode {
  const n = node(name, position)
  parent.children.push(n)
  return n
}

/** ≈ Mat.Part(parent, model, pos, scale, mat, rot)：子节点名字 = 模型名，原版默认投影 */
export function part(parent: ModelNode | null, model: PrimModel | 'Ring', pos: V3T, scale: V3T, material: MatSpec, rot?: V3T): ModelNode {
  const n: ModelNode = { name: model, position: pos, rotation: rot ?? [0, 0, 0], scale, part: { model, material }, castShadows: true, children: [] }
  if (parent) parent.children.push(n)
  return n
}

/** ≈ mb:Build(parent, name, castShadows)：在 parent 下建名为 name 的子节点挂上网格（没有三角形时只建空节点，同原版） */
export function meshChild(parent: ModelNode, name: string, mb: Builder, castShadows?: boolean): ModelNode {
  const n = node(name)
  const m = mb.build()
  if (m.parts.length) n.mesh = m
  n.castShadows = !!castShadows
  parent.children.push(n)
  return n
}

/** 节点的本地旋转四元数（quat 优先，否则欧拉角） */
export function nodeQuat(n: ModelNode): Quat {
  return n.quat ? new Quat(n.quat[0], n.quat[1], n.quat[2], n.quat[3]) : euler(n.rotation[0], n.rotation[1], n.rotation[2])
}

/** 把节点树里所有内置模型零件（part）平铺成世界坐标方块列表（位置 = 父位置 + 父旋转·(父缩放 × 本地位置)，旋转相乘，缩放相乘） */
export function flattenParts(root: ModelNode, out: Block[] = [], pPos = new Vec3(), pRot = IDENTITY, pScale = new Vec3(1, 1, 1), pName = ''): Block[] {
  const lp = new Vec3(root.position[0] * pScale.x, root.position[1] * pScale.y, root.position[2] * pScale.z)
  const pos = pPos.add(pRot.rotate(lp))
  const rot = pRot.mul(nodeQuat(root))
  const scale = new Vec3(pScale.x * root.scale[0], pScale.y * root.scale[1], pScale.z * root.scale[2])
  if (root.part) {
    out.push({ model: root.part.model, center: pos.toArray(), size: scale.toArray(), quat: rot.toArray(), material: root.part.material,
      castShadows: !!root.castShadows, name: root.name, parent: pName })
  }
  for (const c of root.children) flattenParts(c, out, pos, rot, scale, root.name)
  return out
}

/** 按名字找子节点（≈ GetChild(name, recursive)） */
export function findChild(n: ModelNode, name: string, recursive = true): ModelNode | null {
  for (const c of n.children) {
    if (c.name === name) return c
    if (recursive) {
      const r = findChild(c, name, true)
      if (r) return r
    }
  }
  return null
}

// ---------------------------------------------------------------- Builder

function xform(p: Vec3, pos: Vec3, rot?: Quat | null) {
  if (rot) p = rot.rotate(p)
  return pos.add(p)
}

export class Builder {
  /** 材质桶顺序（≈ self.mats） */
  mats: MatSpec[] = []
  /** 每个材质桶：{ ax,ay,az, bx,by,bz, cx,cy,cz, nx,ny,nz, ... }（≈ self.tris，双精度） */
  tris: number[][] = []
  private idx = new Map<string, number>()

  private bucket(mat: MatSpec) {
    let i = this.idx.get(mat.key)
    if (i === undefined) {
      i = this.mats.length
      this.mats.push(mat)
      this.idx.set(mat.key, i)
      this.tris.push([])
    }
    return this.tris[i]
  }

  /** 追加一个三角形；给了 hint 就保证 (b-a)×(c-a) 和 hint 同向（外朝向） */
  tri(mat: MatSpec, ax: number, ay: number, az: number, bx: number, by: number, bz: number, cx: number, cy: number, cz: number,
    hx?: number, hy?: number, hz?: number) {
    const ux = bx - ax, uy = by - ay, uz = bz - az
    const vx = cx - ax, vy = cy - ay, vz = cz - az
    let nx = uy * vz - uz * vy
    let ny = uz * vx - ux * vz
    let nz = ux * vy - uy * vx
    const len = sqrt(nx * nx + ny * ny + nz * nz)
    if (len < 1e-8) return
    nx /= len; ny /= len; nz /= len
    if (hx !== undefined && hx !== null) {
      if (nx * hx + ny * hy + nz * hz < 0) {
        let t = bx; bx = cx; cx = t
        t = by; by = cy; cy = t
        t = bz; bz = cz; cz = t
        nx = -nx; ny = -ny; nz = -nz
      }
    }
    this.bucket(mat).push(ax, ay, az, bx, by, bz, cx, cy, cz, nx, ny, nz)
  }

  /** 平面四边形（p1..p4 顺次） */
  quad(mat: MatSpec, p1: Vec3, p2: Vec3, p3: Vec3, p4: Vec3, hint?: Vec3) {
    const hx = hint?.x, hy = hint?.y, hz = hint?.z
    this.tri(mat, p1.x, p1.y, p1.z, p2.x, p2.y, p2.z, p3.x, p3.y, p3.z, hx, hy, hz)
    this.tri(mat, p1.x, p1.y, p1.z, p3.x, p3.y, p3.z, p4.x, p4.y, p4.z, hx, hy, hz)
  }

  /** 任意朝向长方体 */
  box(mat: MatSpec, pos: Vec3, size: Vec3, rot?: Quat | null) {
    this.taperBox(mat, pos, size.x, size.z, size.x, size.z, size.y, rot)
  }

  /** 上下不同尺寸的梯形台（中心 pos，高 h，底宽 / 深 bw,bd，顶宽 / 深 tw,td） */
  taperBox(mat: MatSpec, pos: Vec3, bw: number, bd: number, tw: number, td: number, h: number, rot?: Quat | null) {
    const hbw = bw * 0.5, hbd = bd * 0.5
    const htw = tw * 0.5, htd = td * 0.5
    const hh = h * 0.5
    const b1 = xform(v3(-hbw, -hh, -hbd), pos, rot)
    const b2 = xform(v3(hbw, -hh, -hbd), pos, rot)
    const b3 = xform(v3(hbw, -hh, hbd), pos, rot)
    const b4 = xform(v3(-hbw, -hh, hbd), pos, rot)
    const t1 = xform(v3(-htw, hh, -htd), pos, rot)
    const t2 = xform(v3(htw, hh, -htd), pos, rot)
    const t3 = xform(v3(htw, hh, htd), pos, rot)
    const t4 = xform(v3(-htw, hh, htd), pos, rot)
    const face = (p1: Vec3, p2: Vec3, p3: Vec3, p4: Vec3) => {
      const fc = p1.add(p2).add(p3).add(p4).mul(0.25).sub(pos)
      this.quad(mat, p1, p2, p3, p4, fc)
    }
    face(t1, t4, t3, t2) // 顶
    face(b1, b2, b3, b4) // 底
    face(b1, t1, t2, b2) // -Z
    face(b3, t3, t4, b4) // +Z
    face(b2, t2, t3, b3) // +X
    face(b4, t4, t1, b1) // -X
  }

  /** 倒角工业方块（四条竖棱 45° 切角 + 上下收口斜角）；bevel 默认最小边 × 0.16 */
  chamferBox(mat: MatSpec, pos: Vec3, size: Vec3, bevel?: number | null, rot?: Quat | null) {
    const hx = size.x * 0.5, hy = size.y * 0.5, hz = size.z * 0.5
    let b = bevel ?? (min(size.x, size.y, size.z) * 0.16)
    b = min(b, hx * 0.45, hy * 0.45, hz * 0.45)
    if (b < 1e-4) {
      this.box(mat, pos, size, rot)
      return
    }
    // 4 层八边形截面：最底 y=-hy，下折 y=-hy+b，上折 y=hy-b，最顶 y=hy
    const ring = (y: number, ix: number, iz: number) => {
      const ox = ix - b, oz = iz - b
      const pts = [
        v3(-ox, y, -iz), v3(ox, y, -iz),
        v3(ix, y, -oz), v3(ix, y, oz),
        v3(ox, y, iz), v3(-ox, y, iz),
        v3(-ix, y, oz), v3(-ix, y, -oz),
      ]
      return pts.map(p => xform(p, pos, rot))
    }
    const r0 = ring(-hy, hx - b * 0.65, hz - b * 0.65)
    const r1 = ring(-hy + b, hx, hz)
    const r2 = ring(hy - b, hx, hz)
    const r3 = ring(hy, hx - b * 0.65, hz - b * 0.65)
    const stitch = (ra: Vec3[], rb: Vec3[]) => {
      for (let i = 0; i < 8; i++) {
        const j = (i + 1) % 8
        const fc = ra[i].add(ra[j]).add(rb[j]).add(rb[i]).mul(0.25).sub(pos)
        this.quad(mat, ra[i], rb[i], rb[j], ra[j], fc)
      }
    }
    stitch(r0, r1)
    stitch(r1, r2)
    stitch(r2, r3)
    // 顶底盖（中心扇形）
    const topC = xform(v3(0, hy, 0), pos, rot)
    const botC = xform(v3(0, -hy, 0), pos, rot)
    const up = rot ? rot.rotate(v3(0, 1, 0)) : v3(0, 1, 0)
    const dn = up.neg()
    for (let i = 0; i < 8; i++) {
      const j = (i + 1) % 8
      this.tri(mat, topC.x, topC.y, topC.z, r3[i].x, r3[i].y, r3[i].z, r3[j].x, r3[j].y, r3[j].z, up.x, up.y, up.z)
      this.tri(mat, botC.x, botC.y, botC.z, r0[j].x, r0[j].y, r0[j].z, r0[i].x, r0[i].y, r0[i].z, dn.x, dn.y, dn.z)
    }
  }

  /** 多棱柱 / 圆台 / 圆锥（沿本地 Y，中心 pos）；sides 默认 8，最少 3 */
  prism(mat: MatSpec, pos: Vec3, rBot: number, rTop: number, h: number, sides?: number | null, rot?: Quat | null) {
    sides = max(3, sides ?? 8)
    const hh = h * 0.5
    const bot: Vec3[] = [], top: Vec3[] = []
    for (let i = 0; i < sides; i++) {
      const a = (i / sides) * PI * 2.0
      const ca = cos(a), sa = sin(a)
      bot.push(xform(v3(ca * rBot, -hh, sa * rBot), pos, rot))
      top.push(xform(v3(ca * rTop, hh, sa * rTop), pos, rot))
    }
    const topC = xform(v3(0, hh, 0), pos, rot)
    const botC = xform(v3(0, -hh, 0), pos, rot)
    const up = rot ? rot.rotate(v3(0, 1, 0)) : v3(0, 1, 0)
    const dn = up.neg()
    for (let i = 0; i < sides; i++) {
      const j = (i + 1) % sides
      if (rBot > 1e-5 && rTop > 1e-5) {
        const fc = bot[i].add(bot[j]).add(top[j]).add(top[i]).mul(0.25).sub(pos)
        this.quad(mat, bot[i], top[i], top[j], bot[j], fc)
      } else if (rTop <= 1e-5) {
        const fc = bot[i].add(bot[j]).add(topC).div(3.0).sub(pos)
        this.tri(mat, bot[i].x, bot[i].y, bot[i].z, topC.x, topC.y, topC.z, bot[j].x, bot[j].y, bot[j].z, fc.x, fc.y, fc.z)
      } else {
        const fc = top[i].add(top[j]).add(botC).div(3.0).sub(pos)
        this.tri(mat, botC.x, botC.y, botC.z, top[i].x, top[i].y, top[i].z, top[j].x, top[j].y, top[j].z, fc.x, fc.y, fc.z)
      }
      if (rTop > 1e-5) {
        this.tri(mat, topC.x, topC.y, topC.z, top[i].x, top[i].y, top[i].z, top[j].x, top[j].y, top[j].z, up.x, up.y, up.z)
      }
      if (rBot > 1e-5) {
        this.tri(mat, botC.x, botC.y, botC.z, bot[j].x, bot[j].y, bot[j].z, bot[i].x, bot[i].y, bot[i].z, dn.x, dn.y, dn.z)
      }
    }
  }

  /** 两点之间的管 / 连杆 / 液压缸（r1 默认 = r0，sides 默认 8） */
  tube(mat: MatSpec, p0: Vec3, p1: Vec3, r0: number, r1?: number | null, sides?: number | null) {
    r1 = r1 ?? r0
    const d = p1.sub(p0)
    const len = d.len()
    if (len < 1e-5) return
    const dir = d.div(len)
    const q = dir.y < -0.9999 ? euler(180, 0, 0) : fromTo(v3(0, 1, 0), dir)
    this.prism(mat, p0.add(p1).mul(0.5), r0, r1, len, sides ?? 8, q)
  }

  /** 2D 剪影沿本地 Z 挤出（pts = [[x, y], ...]，顺逆时针都行；thick 为 Z 向厚度） */
  extrude2D(mat: MatSpec, pts: number[][], thick: number, pos: Vec3, rot?: Quat | null) {
    const n = pts.length
    if (n < 3) return
    const hz = thick * 0.5
    let cx = 0, cy = 0
    for (let i = 0; i < n; i++) { cx += pts[i][0]; cy += pts[i][1] }
    cx /= n; cy /= n
    let area = 0
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n
      area += pts[i][0] * pts[j][1] - pts[j][0] * pts[i][1]
    }
    const ccw = area >= 0
    const fPts: Vec3[] = [], bPts: Vec3[] = []
    for (let i = 0; i < n; i++) {
      fPts.push(xform(v3(pts[i][0], pts[i][1], hz), pos, rot))
      bPts.push(xform(v3(pts[i][0], pts[i][1], -hz), pos, rot))
    }
    const fC = xform(v3(cx, cy, hz), pos, rot)
    const bC = xform(v3(cx, cy, -hz), pos, rot)
    const fwd = rot ? rot.rotate(v3(0, 0, 1)) : v3(0, 0, 1)
    const bak = fwd.neg()
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n
      this.tri(mat, fC.x, fC.y, fC.z, fPts[i].x, fPts[i].y, fPts[i].z, fPts[j].x, fPts[j].y, fPts[j].z, fwd.x, fwd.y, fwd.z)
      this.tri(mat, bC.x, bC.y, bC.z, bPts[j].x, bPts[j].y, bPts[j].z, bPts[i].x, bPts[i].y, bPts[i].z, bak.x, bak.y, bak.z)
      const ex = pts[j][0] - pts[i][0], ey = pts[j][1] - pts[i][1]
      const onx = ccw ? ey : -ey, ony = ccw ? -ex : ex
      const outN = rot ? rot.rotate(v3(onx, ony, 0)) : v3(onx, ony, 0)
      this.quad(mat, fPts[i], bPts[i], bPts[j], fPts[j], outN)
    }
  }

  /** 低多边形刻面球（rings 默认 6 最少 3，segs 默认 10 最少 5） */
  sphere(mat: MatSpec, pos: Vec3, r: number, rings?: number | null, segs?: number | null) {
    rings = max(3, rings ?? 6)
    segs = max(5, segs ?? 10)
    const rows: Vec3[][] = []
    for (let iy = 0; iy <= rings; iy++) {
      const phi = (iy / rings) * PI
      const sp = sin(phi), cp = cos(phi)
      const row: Vec3[] = []
      for (let ix = 0; ix < segs; ix++) {
        const th = (ix / segs) * PI * 2.0
        row.push(pos.add(v3(r * sp * cos(th), r * cp, r * sp * sin(th))))
      }
      rows.push(row)
    }
    for (let iy = 1; iy <= rings; iy++) {
      const rA = rows[iy - 1], rB = rows[iy]
      for (let ix = 0; ix < segs; ix++) {
        const jx = (ix + 1) % segs
        if (iy === 1) {
          const fc = rA[0].add(rB[ix]).add(rB[jx]).div(3.0).sub(pos)
          this.tri(mat, rA[0].x, rA[0].y, rA[0].z, rB[jx].x, rB[jx].y, rB[jx].z, rB[ix].x, rB[ix].y, rB[ix].z, fc.x, fc.y, fc.z)
        } else if (iy === rings) {
          const fc = rA[ix].add(rA[jx]).add(rB[0]).div(3.0).sub(pos)
          this.tri(mat, rA[ix].x, rA[ix].y, rA[ix].z, rA[jx].x, rA[jx].y, rA[jx].z, rB[0].x, rB[0].y, rB[0].z, fc.x, fc.y, fc.z)
        } else {
          const fc = rA[ix].add(rA[jx]).add(rB[jx]).add(rB[ix]).mul(0.25).sub(pos)
          this.quad(mat, rA[ix], rA[jx], rB[jx], rB[ix], fc)
        }
      }
    }
  }

  /** 三角形总数 */
  triCount() {
    let n = 0
    for (const b of this.tris) n += b.length / 12
    return n
  }

  /** ≈ Builder:Build 的几何部分：每个材质桶一段（顺序同原版），每三角形 3 个顶点共用面法线 */
  build(): BuiltMesh {
    const parts: MeshPart[] = []
    for (let gi = 0; gi < this.mats.length; gi++) {
      const b = this.tris[gi]
      const nt = b.length / 12
      const positions = new Float32Array(nt * 9)
      const normals = new Float32Array(nt * 9)
      const indices = new Uint32Array(nt * 3)
      for (let t = 0; t < nt; t++) {
        const s = t * 12, o = t * 9
        for (let k = 0; k < 9; k++) positions[o + k] = b[s + k]
        for (let v = 0; v < 3; v++) {
          normals[o + v * 3] = b[s + 9]
          normals[o + v * 3 + 1] = b[s + 10]
          normals[o + v * 3 + 2] = b[s + 11]
        }
        indices[t * 3] = t * 3; indices[t * 3 + 1] = t * 3 + 1; indices[t * 3 + 2] = t * 3 + 2
      }
      parts.push({ material: this.mats[gi], positions, normals, indices })
    }
    return { parts }
  }
}

/** ≈ MeshKit.New() */
export function newBuilder() {
  return new Builder()
}

// ---------------------------------------------------------------- 换算到 Cocos 右手系（渲染层用）

/** 网格 z 镜像到右手系：位置 / 法线 z 取反，三角形绕序反过来（返回新对象，不改原网格） */
export function toRightHanded(m: BuiltMesh): BuiltMesh {
  return {
    parts: m.parts.map(p => {
      const positions = new Float32Array(p.positions)
      const normals = new Float32Array(p.normals)
      for (let i = 2; i < positions.length; i += 3) { positions[i] = -positions[i]; normals[i] = -normals[i] }
      const indices = new Uint32Array(p.indices.length)
      for (let i = 0; i < indices.length; i += 3) {
        indices[i] = p.indices[i]; indices[i + 1] = p.indices[i + 2]; indices[i + 2] = p.indices[i + 1]
      }
      return { material: p.material, positions, normals, indices }
    }),
  }
}

/** 四元数换到右手系（z 镜像）：(w, x, y, z) → (w, -x, -y, z) */
export function quatToRightHanded(q: Quat | Q4T): Q4T {
  const [w, x, y, z] = q instanceof Quat ? q.toArray() : q
  return [w, -x, -y, z]
}

/** 欧拉角（原版参数）→ 右手系四元数 [w, x, y, z] */
export function eulerToRightHanded(r: V3T): Q4T {
  return quatToRightHanded(euler(r[0], r[1], r[2]))
}

/** 位置换到右手系 */
export function posToRightHanded(p: V3T): V3T {
  return [p[0], p[1], -p[2]]
}

// ---------------------------------------------------------------- 内置模型的近似网格（预览 / 没有现成图元时用）

/** 原版内置模型的低多边形近似（Box 精确；Sphere / Cylinder / Cone 用刻面近似，原版是平滑着色的） */
export function primitiveMesh(model: PrimModel, mat: MatSpec): BuiltMesh {
  const mb = new Builder()
  if (model === 'Box') mb.box(mat, v3(), v3(1, 1, 1))
  else if (model === 'Sphere') mb.sphere(mat, v3(), 0.5, 8, 14)
  else if (model === 'Cylinder') mb.prism(mat, v3(), 0.5, 0.5, 1, 16)
  else if (model === 'Cone') mb.prism(mat, v3(), 0.5, 0, 1, 16)
  else mb.box(mat, v3(), v3(1, 0.0001, 1))
  return mb.build()
}
