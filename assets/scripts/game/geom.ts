// 纯数据几何工具（不 import 'cc'）：
//   - MeshBuf / MeshData：格子墙分块、外壳碎块、塌落整块、装饰模型的网格都先生成成这种“顶点数组 + 索引”，
//     渲染层（World.ts）拿去建 Cocos 网格（utils.MeshUtils.createMesh / 自定义 Mesh）。
//   - 四元数：塌落整块的旋转（≈ Urho3D Quaternion 的 FromAngleAxis / FromRotationTo / q * v）。
//
// 坐标约定：所有顶点、四元数都照原版（Urho3D，左手系，y 朝上；三角形正面 = 顶点顺序 (b-a)×(c-a) 指向的那一侧，
// 在 Urho 里看是顺时针）。Cocos 是右手系、正面逆时针：渲染层换算时要么整体镜像 z（顶点 z 取反、每个三角形交换后两个索引、
// 四元数 (x, y, z, w) → (-x, -y, z, w)），要么不换算、接受左右镜像。这一层不做换算，方便和原版对拍。

/** 网格里的一段索引（按材质 / 碎块分组） */
export interface MeshGroup {
  /** 第一个索引的位置（indices 下标） */
  start: number
  /** 索引个数（三角形数 × 3） */
  count: number
  /** 附加信息：材质槽（墙面）或碎块号（外壳） */
  [key: string]: any
}

/** 生成好的一份网格数据（全是平面着色：每个面 / 三角形的顶点各自带法线） */
export interface MeshData {
  /** 顶点位置 xyz（米，相对所属节点） */
  positions: Float32Array
  /** 法线 xyz */
  normals: Float32Array
  /** 顶点色 rgba（0..1）；外壳 / 装饰（贴图集）没有，为 null */
  colors: Float32Array | null
  /** 贴图坐标 uv（贴图集）；格子断面没有贴图，为 null */
  uvs: Float32Array | null
  /** 三角形索引（顶点数 ≤ 65535 时是 Uint16Array） */
  indices: Uint16Array | Uint32Array
  vertexCount: number
  indexCount: number
  /** 索引分段（见各生成函数的说明）；没有分段时是空数组 */
  groups: MeshGroup[]
}

/** 可增长的网格缓冲：生成时往里写，finish() 拷出一份紧凑的 MeshData */
export class MeshBuf {
  readonly hasColor: boolean
  readonly hasUv: boolean
  pos: Float32Array
  nrm: Float32Array
  col: Float32Array | null
  uv: Float32Array | null
  idx: Uint32Array
  /** 已写的顶点数 */
  nv = 0
  /** 已写的索引数 */
  ni = 0
  groups: MeshGroup[] = []

  constructor(opts: { color?: boolean; uv?: boolean } = {}, vcap = 1024, icap = 1536) {
    this.hasColor = !!opts.color
    this.hasUv = !!opts.uv
    this.pos = new Float32Array(vcap * 3)
    this.nrm = new Float32Array(vcap * 3)
    this.col = this.hasColor ? new Float32Array(vcap * 4) : null
    this.uv = this.hasUv ? new Float32Array(vcap * 2) : null
    this.idx = new Uint32Array(icap)
  }

  /** 清空（保留容量，复用） */
  reset(): void {
    this.nv = 0
    this.ni = 0
    this.groups = []
  }

  /** 保证还能再写 addV 个顶点、addI 个索引 */
  reserve(addV: number, addI: number): void {
    const needV = this.nv + addV
    if (needV * 3 > this.pos.length) {
      let cap = this.pos.length / 3
      while (cap < needV) cap *= 2
      this.pos = grow(this.pos, cap * 3)
      this.nrm = grow(this.nrm, cap * 3)
      if (this.col) this.col = grow(this.col, cap * 4)
      if (this.uv) this.uv = grow(this.uv, cap * 2)
    }
    const needI = this.ni + addI
    if (needI > this.idx.length) {
      let cap = this.idx.length
      while (cap < needI) cap *= 2
      const n = new Uint32Array(cap)
      n.set(this.idx.subarray(0, this.ni))
      this.idx = n
    }
  }

  /** 写一个顶点（调用前先 reserve），返回顶点号 */
  vertex(x: number, y: number, z: number, nx: number, ny: number, nz: number): number {
    const v = this.nv++
    const p = v * 3
    const P = this.pos, N = this.nrm
    P[p] = x; P[p + 1] = y; P[p + 2] = z
    N[p] = nx; N[p + 1] = ny; N[p + 2] = nz
    return v
  }

  /** 设第 v 个顶点的颜色 */
  color(v: number, r: number, g: number, b: number, a: number): void {
    const c = this.col!, o = v * 4
    c[o] = r; c[o + 1] = g; c[o + 2] = b; c[o + 3] = a
  }

  /** 设第 v 个顶点的贴图坐标 */
  texCoord(v: number, u: number, w: number): void {
    const t = this.uv!, o = v * 2
    t[o] = u; t[o + 1] = w
  }

  /** 写一个三角形的索引（调用前先 reserve） */
  tri(a: number, b: number, c: number): void {
    const I = this.idx, i = this.ni
    I[i] = a; I[i + 1] = b; I[i + 2] = c
    this.ni = i + 3
  }

  /** 拷出紧凑的 MeshData；一个顶点都没有时返回 null */
  finish(): MeshData | null {
    if (this.nv === 0 || this.ni === 0) return null
    const nv = this.nv, ni = this.ni
    const indices = nv <= 65535 ? new Uint16Array(ni) : new Uint32Array(ni)
    indices.set(this.idx.subarray(0, ni))
    return {
      positions: this.pos.slice(0, nv * 3),
      normals: this.nrm.slice(0, nv * 3),
      colors: this.col ? this.col.slice(0, nv * 4) : null,
      uvs: this.uv ? this.uv.slice(0, nv * 2) : null,
      indices,
      vertexCount: nv,
      indexCount: ni,
      groups: this.groups.slice(),
    }
  }
}

function grow(a: Float32Array, len: number): Float32Array {
  const n = new Float32Array(len)
  n.set(a)
  return n
}

// ---------------------------------------------------------------- 四元数（w, x, y, z；与 Urho3D 数值一致）

export interface Quat { w: number; x: number; y: number; z: number }

export function quatIdentity(): Quat {
  return { w: 1, x: 0, y: 0, z: 0 }
}

/** ≈ Urho3D Quaternion(angle, axis)：绕 axis（自动单位化）转 angle 度 */
export function quatAngleAxis(angleDeg: number, ax: number, ay: number, az: number, out: Quat = quatIdentity()): Quat {
  let l = Math.sqrt(ax * ax + ay * ay + az * az)
  if (l === 0) l = 1
  const h = angleDeg * Math.PI / 360
  const s = Math.sin(h)
  out.w = Math.cos(h)
  out.x = ax / l * s
  out.y = ay / l * s
  out.z = az / l * s
  return out
}

/** ≈ Urho3D Quaternion(start, end)（FromRotationTo）：把 start 方向转到 end 方向的最短旋转 */
export function quatFromTo(sx: number, sy: number, sz: number, ex: number, ey: number, ez: number, out: Quat = quatIdentity()): Quat {
  let l = Math.sqrt(sx * sx + sy * sy + sz * sz) || 1
  sx /= l; sy /= l; sz /= l
  l = Math.sqrt(ex * ex + ey * ey + ez * ez) || 1
  ex /= l; ey /= l; ez /= l
  const d = sx * ex + sy * ey + sz * ez
  if (d > -1 + 1e-6) {
    const cx = sy * ez - sz * ey, cy = sz * ex - sx * ez, cz = sx * ey - sy * ex
    const s = Math.sqrt((1 + d) * 2)
    const inv = 1 / s
    out.x = cx * inv; out.y = cy * inv; out.z = cz * inv; out.w = 0.5 * s
    return out
  }
  // 正好反向：绕任一垂直轴转 180°
  let ax = 0, ay = -sz, az = sy           // RIGHT × start
  if (Math.sqrt(ax * ax + ay * ay + az * az) < 1e-6) { ax = sz; ay = 0; az = -sx }   // UP × start
  return quatAngleAxis(180, ax, ay, az, out)
}

/** q * v（把向量按 q 旋转），结果写进 out（{x, y, z}） */
export function quatRotate(q: Quat, vx: number, vy: number, vz: number, out: { x: number; y: number; z: number }): { x: number; y: number; z: number } {
  // 与 Urho3D Quaternion::operator*(Vector3) 一致：v + 2 (w (q×v) + q×(q×v))
  const qx = q.x, qy = q.y, qz = q.z, w = q.w
  const c1x = qy * vz - qz * vy, c1y = qz * vx - qx * vz, c1z = qx * vy - qy * vx
  const c2x = qy * c1z - qz * c1y, c2y = qz * c1x - qx * c1z, c2z = qx * c1y - qy * c1x
  out.x = vx + 2 * (c1x * w + c2x)
  out.y = vy + 2 * (c1y * w + c2y)
  out.z = vz + 2 * (c1z * w + c2z)
  return out
}
