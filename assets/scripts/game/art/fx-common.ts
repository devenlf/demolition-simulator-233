// 特效共用：每帧实例数据（位置 / 四元数 / 缩放 / 材质 / 可见）与特效用的程序网格（单位圆环）。
// 特效模块每帧原地改 FxInst（不新建对象），渲染层把它们摆到对应的节点 / 实例上。坐标沿用原版 UrhoX 左手系。
import { Geometry, Quat, Vec3 } from './meshkit'
import { MatSpec } from './mat-spec'

const { sin, cos, PI, sqrt } = Math

/** 一个特效实例这一帧的样子（model 是用哪个网格：内置模型或 Ring / Chunk） */
export interface FxInst {
  model: 'Box' | 'Sphere' | 'Cylinder' | 'Cone' | 'Ring' | 'Chunk'
  visible: boolean
  px: number; py: number; pz: number
  /** 旋转四元数（w, x, y, z） */
  qw: number; qx: number; qy: number; qz: number
  sx: number; sy: number; sz: number
  material: MatSpec
}

export function newInst(model: FxInst['model'], material: MatSpec): FxInst {
  return { model, visible: false, px: 0, py: 0, pz: 0, qw: 1, qx: 0, qy: 0, qz: 0, sx: 1, sy: 1, sz: 1, material }
}

export function setPos(i: FxInst, p: Vec3) { i.px = p.x; i.py = p.y; i.pz = p.z }
export function setRot(i: FxInst, q: Quat) { i.qw = q.w; i.qx = q.x; i.qy = q.y; i.qz = q.z }
export function setScale(i: FxInst, x: number, y: number, z: number) { i.sx = x; i.sy = y; i.sz = z }

/** 单位半径圆环（沿 Z 轴，XY 平面）：segs 段 × sides 边，管径 tr（≈ VacuumFx / AdWeaponFx 的 buildRingModel；
 *  每个小四边形 a b c / a c d 两个三角形共用 (b-a)×(c-a) 的面法线，顶点顺序同原版） */
export function ringGeometry(segs: number, sides: number, tr: number, R = 1.0): Geometry {
  const pts: number[][][] = []
  for (let i = 0; i < segs; i++) {
    const th = (i / segs) * PI * 2.0
    const cth = cos(th), sth = sin(th)
    const row: number[][] = []
    for (let j = 0; j < sides; j++) {
      const ph = (j / sides) * PI * 2.0
      const r = R + tr * cos(ph)
      row.push([r * cth, r * sth, tr * sin(ph)])
    }
    pts.push(row)
  }
  const nv = segs * sides * 6
  const positions = new Float32Array(nv * 3), normals = new Float32Array(nv * 3), indices = new Uint32Array(nv)
  let o = 0
  for (let i = 0; i < segs; i++) {
    const ni = (i + 1) % segs
    for (let j = 0; j < sides; j++) {
      const nj = (j + 1) % sides
      const a = pts[i][j], b = pts[ni][j], c = pts[ni][nj], d = pts[i][nj]
      const n = unitCross(a, b, c)
      for (const p of [a, b, c, a, c, d]) {
        positions.set(p, o * 3); normals.set(n, o * 3); indices[o] = o; o++
      }
    }
  }
  return { positions, normals, indices }
}

/** (b-a)×(c-a) 单位化（零向量原样） */
export function unitCross(a: number[], b: number[], c: number[]) {
  const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2]
  const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2]
  const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx
  const l = sqrt(x * x + y * y + z * z)
  return l > 0 ? [x / l, y / l, z / l] : [x, y, z]
}
