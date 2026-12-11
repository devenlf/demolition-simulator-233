// 合批（纯计算，不 import 'cc'）：把很多份「原版坐标的网格 + 变换 + 材质」摊成世界（或局部）坐标、换到 Cocos 右手系、
// 按法线烘好顶点色（sRGB 字节），攒进一份大缓冲。渲染层再把缓冲交给 Cocos 建一个网格 = 一次绘制。
//
// 换算（见 coords.ts）：原版左手系 → Cocos：位置 / 法线 z 取反；三角形绕序反过来（a, b, c → a, c, b）；
// 变换里缩放有奇数个负号时本身就镜像了一次，绕序不用再翻。
// 一份缓冲最多 65535 个顶点（16 位索引，老手机 WebGL1 也能画）；装不下由 BuilderSet 自动开新的一份。
import { bakeU8, LightRig, lightRig, ShadeMat, withColor } from './light'

/** 一份源网格（原版左手系；MeshData / BuiltMesh 的一段 / 内置模型都能直接给） */
export interface SrcGeo {
  positions: ArrayLike<number>
  normals: ArrayLike<number>
  /** 贴图坐标（贴图集） */
  uvs?: ArrayLike<number> | null
  /** 每顶点底色 rgba（0–1，线性；格子面）。给了就用它当底色（材质只提供高光 / 金属度） */
  colors?: ArrayLike<number> | null
  indices?: ArrayLike<number> | null
  vertexCount?: number
  indexCount?: number
}

/** 变换（原版左手系）：位置、四元数 (w, x, y, z)、缩放 */
export interface Xform {
  px: number; py: number; pz: number
  qw: number; qx: number; qy: number; qz: number
  sx: number; sy: number; sz: number
}

export const IDENTITY_XF: Readonly<Xform> = { px: 0, py: 0, pz: 0, qw: 1, qx: 0, qy: 0, qz: 0, sx: 1, sy: 1, sz: 1 }

export function xform(px = 0, py = 0, pz = 0, q: ArrayLike<number> | null = null, sx = 1, sy = sx, sz = sx): Xform {
  return { px, py, pz, qw: q ? q[0] : 1, qx: q ? q[1] : 0, qy: q ? q[2] : 0, qz: q ? q[3] : 0, sx, sy, sz }
}

/** 绕 y 轴转 yaw 度（原版 Quaternion(0, yaw, 0)）的四元数 [w, x, y, z] */
export function yawQuat(yaw: number): [number, number, number, number] {
  const h = yaw * Math.PI / 360
  return [Math.cos(h), 0, Math.sin(h), 0]
}

/** 欧拉角（度，原版 Quaternion(pitch, yaw, roll)：先 Z、再 X、最后 Y）→ [w, x, y, z] */
export function eulerQuat(x: number, y: number, z: number): [number, number, number, number] {
  const D = Math.PI / 360
  x *= D; y *= D; z *= D
  const sx = Math.sin(x), cx = Math.cos(x), sy = Math.sin(y), cy = Math.cos(y), sz = Math.sin(z), cz = Math.cos(z)
  return [
    cy * cx * cz + sy * sx * sz,
    cy * sx * cz + sy * cx * sz,
    sy * cx * cz - cy * sx * sz,
    cy * cx * sz - sy * sx * cz,
  ]
}

/** 四元数相乘 a·b（先 b 后 a），[w, x, y, z] */
export function quatMul(a: ArrayLike<number>, b: ArrayLike<number>): [number, number, number, number] {
  return [
    a[0] * b[0] - a[1] * b[1] - a[2] * b[2] - a[3] * b[3],
    a[0] * b[1] + a[1] * b[0] + a[2] * b[3] - a[3] * b[2],
    a[0] * b[2] + a[2] * b[0] + a[3] * b[1] - a[1] * b[3],
    a[0] * b[3] + a[3] * b[0] + a[1] * b[2] - a[2] * b[1],
  ]
}

/** 四元数 → 3×3 旋转矩阵（行主序 m[0..8]） */
export function quatMat(qw: number, qx: number, qy: number, qz: number, m: number[] = new Array(9)): number[] {
  const l = Math.hypot(qw, qx, qy, qz) || 1
  qw /= l; qx /= l; qy /= l; qz /= l
  m[0] = 1 - 2 * (qy * qy + qz * qz); m[1] = 2 * (qx * qy - qw * qz); m[2] = 2 * (qx * qz + qw * qy)
  m[3] = 2 * (qx * qy + qw * qz); m[4] = 1 - 2 * (qx * qx + qz * qz); m[5] = 2 * (qy * qz - qw * qx)
  m[6] = 2 * (qx * qz - qw * qy); m[7] = 2 * (qy * qz + qw * qx); m[8] = 1 - 2 * (qx * qx + qy * qy)
  return m
}

export const MAX_VERTS = 65535

const R = new Array(9), SR = new Array(9)
const cm: ShadeMat = { kind: 'lit', r: 1, g: 1, b: 1, a: 1, spec: 0, metal: 0, rough: 1 }

/** 一份合并缓冲（Cocos 坐标、sRGB 字节顶点色、可选 uv、16 位索引） */
export class GeoBuilder {
  pos: Float32Array
  col: Uint8Array
  uv: Float32Array | null
  idx: Uint16Array
  nv = 0
  ni = 0
  min = [Infinity, Infinity, Infinity]
  max = [-Infinity, -Infinity, -Infinity]
  /** 源三角形的重心距离排序用（半透明可选） */
  constructor(readonly hasUv: boolean, vcap = 1024, icap = 1536) {
    this.pos = new Float32Array(vcap * 3)
    this.col = new Uint8Array(vcap * 4)
    this.uv = hasUv ? new Float32Array(vcap * 2) : null
    this.idx = new Uint16Array(icap)
  }

  reset() {
    this.nv = 0; this.ni = 0
    this.min[0] = this.min[1] = this.min[2] = Infinity
    this.max[0] = this.max[1] = this.max[2] = -Infinity
  }

  /** 还能不能再装 nv 个顶点 */
  fits(nv: number): boolean {
    return this.nv + nv <= MAX_VERTS
  }

  reserve(addV: number, addI: number) {
    const needV = this.nv + addV
    if (needV * 3 > this.pos.length) {
      let cap = Math.max(64, this.pos.length / 3)
      while (cap < needV) cap *= 2
      const p = new Float32Array(cap * 3); p.set(this.pos.subarray(0, this.nv * 3)); this.pos = p
      const c = new Uint8Array(cap * 4); c.set(this.col.subarray(0, this.nv * 4)); this.col = c
      if (this.uv) { const u = new Float32Array(cap * 2); u.set(this.uv.subarray(0, this.nv * 2)); this.uv = u }
    }
    const needI = this.ni + addI
    if (needI > this.idx.length) {
      let cap = Math.max(96, this.idx.length)
      while (cap < needI) cap *= 2
      const n = new Uint16Array(cap); n.set(this.idx.subarray(0, this.ni)); this.idx = n
    }
  }

  /**
   * 追加一份源网格：位置按 xf（原版左手系）变换后换到 Cocos；顶点色按（变换后的）法线烘。
   * shadeQ：只给明暗用的额外旋转（局部网格摆在转过的节点下时，用节点的朝向烘明暗；[w, x, y, z]，原版左手系）。
   * 返回追加的顶点数（装不下返回 -1，调用方换一份缓冲）。
   */
  add(src: SrcGeo, xf: Readonly<Xform> | null, mat: ShadeMat, shadeQ: ArrayLike<number> | null = null, rig: LightRig = lightRig()): number {
    const nv = src.vertexCount ?? src.positions.length / 3
    if (nv === 0) return 0
    if (!this.fits(nv)) return -1
    const I = src.indices
    const ni = I ? (src.indexCount ?? I.length) : nv
    this.reserve(nv, ni)
    const x = xf || IDENTITY_XF
    quatMat(x.qw, x.qx, x.qy, x.qz, R)
    // 明暗用的旋转 = shadeQ · R
    if (shadeQ) {
      quatMat(shadeQ[0], shadeQ[1], shadeQ[2], shadeQ[3], SR)
      const a = SR, b = R
      const m = [
        a[0] * b[0] + a[1] * b[3] + a[2] * b[6], a[0] * b[1] + a[1] * b[4] + a[2] * b[7], a[0] * b[2] + a[1] * b[5] + a[2] * b[8],
        a[3] * b[0] + a[4] * b[3] + a[5] * b[6], a[3] * b[1] + a[4] * b[4] + a[5] * b[7], a[3] * b[2] + a[4] * b[5] + a[5] * b[8],
        a[6] * b[0] + a[7] * b[3] + a[8] * b[6], a[6] * b[1] + a[7] * b[4] + a[8] * b[7], a[6] * b[2] + a[7] * b[5] + a[8] * b[8],
      ]
      for (let k = 0; k < 9; k++) SR[k] = m[k]
    } else {
      for (let k = 0; k < 9; k++) SR[k] = R[k]
    }
    const sx = x.sx, sy = x.sy, sz = x.sz
    const isx = sx !== 0 ? 1 / sx : 0, isy = sy !== 0 ? 1 / sy : 0, isz = sz !== 0 ? 1 / sz : 0
    const P = src.positions, N = src.normals, U = src.uvs, C = src.colors
    const OP = this.pos, OC = this.col, OU = this.uv
    const base = this.nv
    const mn = this.min, mx = this.max
    for (let v = 0; v < nv; v++) {
      const i3 = v * 3
      const lx = P[i3] * sx, ly = P[i3 + 1] * sy, lz = P[i3 + 2] * sz
      const wx = R[0] * lx + R[1] * ly + R[2] * lz + x.px
      const wy = R[3] * lx + R[4] * ly + R[5] * lz + x.py
      const wz = -(R[6] * lx + R[7] * ly + R[8] * lz + x.pz)
      const o = (base + v) * 3
      OP[o] = wx; OP[o + 1] = wy; OP[o + 2] = wz
      if (wx < mn[0]) mn[0] = wx; if (wx > mx[0]) mx[0] = wx
      if (wy < mn[1]) mn[1] = wy; if (wy > mx[1]) mx[1] = wy
      if (wz < mn[2]) mn[2] = wz; if (wz > mx[2]) mx[2] = wz
      // 法线：R·(n / s)，单位化，z 取反
      const nx0 = N[i3] * isx, ny0 = N[i3 + 1] * isy, nz0 = N[i3 + 2] * isz
      let nx = SR[0] * nx0 + SR[1] * ny0 + SR[2] * nz0
      let ny = SR[3] * nx0 + SR[4] * ny0 + SR[5] * nz0
      let nz = SR[6] * nx0 + SR[7] * ny0 + SR[8] * nz0
      const l = Math.sqrt(nx * nx + ny * ny + nz * nz)
      if (l > 1e-12) { nx /= l; ny /= l; nz /= l }
      const m = C ? withColor(mat, C[v * 4], C[v * 4 + 1], C[v * 4 + 2], C[v * 4 + 3], cm) : mat
      bakeU8(OC, (base + v) * 4, m, nx, ny, -nz, rig)
      if (OU && U) { OU[(base + v) * 2] = U[v * 2]; OU[(base + v) * 2 + 1] = U[v * 2 + 1] }
    }
    // 绕序：z 镜像翻一次；缩放有奇数个负号再翻一次
    const flip = sx * sy * sz >= 0
    const OI = this.idx
    let w = this.ni
    if (I) {
      for (let i = 0; i + 2 < ni; i += 3) {
        OI[w++] = base + I[i]
        if (flip) { OI[w++] = base + I[i + 2]; OI[w++] = base + I[i + 1] } else { OI[w++] = base + I[i + 1]; OI[w++] = base + I[i + 2] }
      }
    } else {
      for (let i = 0; i + 2 < nv; i += 3) {
        OI[w++] = base + i
        if (flip) { OI[w++] = base + i + 2; OI[w++] = base + i + 1 } else { OI[w++] = base + i + 1; OI[w++] = base + i + 2 }
      }
    }
    this.ni = w
    this.nv = base + nv
    return nv
  }

  /** 紧凑拷贝（建 Cocos 网格用） */
  finish(): MergedGeo | null {
    if (this.ni === 0) return null
    return {
      positions: this.pos.slice(0, this.nv * 3),
      colors: this.col.slice(0, this.nv * 4),
      uvs: this.uv ? this.uv.slice(0, this.nv * 2) : null,
      indices: this.idx.slice(0, this.ni),
      min: [this.min[0], this.min[1], this.min[2]],
      max: [this.max[0], this.max[1], this.max[2]],
    }
  }

  /** 不拷贝的视图（每帧重建的动态网格用；下次 add / reset 前有效） */
  view(): MergedGeo | null {
    if (this.ni === 0) return null
    return {
      positions: this.pos.subarray(0, this.nv * 3),
      colors: this.col.subarray(0, this.nv * 4),
      uvs: this.uv ? this.uv.subarray(0, this.nv * 2) : null,
      indices: this.idx.subarray(0, this.ni),
      min: this.min, max: this.max,
    }
  }
}

/** 合并结果（Cocos 坐标） */
export interface MergedGeo {
  positions: Float32Array
  colors: Uint8Array
  uvs: Float32Array | null
  indices: Uint16Array
  min: number[]
  max: number[]
}

/** 按键分桶、每桶装满 65535 顶点自动开新的一份（静态场景合批用） */
export class BuilderSet {
  readonly buckets = new Map<string, { hasUv: boolean; list: GeoBuilder[] }>()

  add(key: string, hasUv: boolean, src: SrcGeo, xf: Readonly<Xform> | null, mat: ShadeMat, shadeQ: ArrayLike<number> | null = null): void {
    let b = this.buckets.get(key)
    if (!b) { b = { hasUv, list: [] }; this.buckets.set(key, b) }
    let g = b.list[b.list.length - 1]
    const nv = src.vertexCount ?? src.positions.length / 3
    if (!g || !g.fits(nv)) {
      if (nv > MAX_VERTS) {
        // 一份源网格就超过 65535 顶点：按三角形拆开（很少见：最大的城市包整栋代理）
        splitAdd(this, key, hasUv, src, xf, mat, shadeQ)
        return
      }
      g = new GeoBuilder(hasUv, Math.min(MAX_VERTS, Math.max(1024, nv)))
      b.list.push(g)
    }
    g.add(src, xf, mat, shadeQ)
  }

  /** 每个桶的结果：{ key, geo } */
  finish(): { key: string; geo: MergedGeo }[] {
    const out: { key: string; geo: MergedGeo }[] = []
    for (const [key, b] of this.buckets) for (const g of b.list) {
      const geo = g.finish()
      if (geo) out.push({ key, geo })
    }
    return out
  }

  get vertexCount(): number {
    let n = 0
    for (const [, b] of this.buckets) for (const g of b.list) n += g.nv
    return n
  }
}

/** 超大的源网格拆成几段（按三角形顺序，每段 ≤ 60000 顶点，顶点重新编号） */
function splitAdd(set: BuilderSet, key: string, hasUv: boolean, src: SrcGeo, xf: Readonly<Xform> | null, mat: ShadeMat, shadeQ: ArrayLike<number> | null) {
  const nv = src.vertexCount ?? src.positions.length / 3
  const I = src.indices
  const ni = I ? (src.indexCount ?? I.length) : nv
  const LIMIT = 60000
  let t = 0
  while (t < ni) {
    const remap = new Map<number, number>()
    const pos: number[] = [], nrm: number[] = [], uv: number[] = [], col: number[] = [], idx: number[] = []
    while (t < ni && remap.size < LIMIT - 3) {
      for (let k = 0; k < 3; k++) {
        const v = I ? I[t + k] : t + k
        let j = remap.get(v)
        if (j === undefined) {
          j = remap.size
          remap.set(v, j)
          pos.push(src.positions[v * 3], src.positions[v * 3 + 1], src.positions[v * 3 + 2])
          nrm.push(src.normals[v * 3], src.normals[v * 3 + 1], src.normals[v * 3 + 2])
          if (src.uvs) uv.push(src.uvs[v * 2], src.uvs[v * 2 + 1])
          if (src.colors) col.push(src.colors[v * 4], src.colors[v * 4 + 1], src.colors[v * 4 + 2], src.colors[v * 4 + 3])
        }
        idx.push(j)
      }
      t += 3
    }
    set.add(key, hasUv, { positions: pos, normals: nrm, uvs: src.uvs ? uv : null, colors: src.colors ? col : null, indices: idx }, xf, mat, shadeQ)
  }
  void nv
}

/**
 * 合并重复顶点（位置、法线、uv、颜色都一样的）：城市包外壳每个三角形 3 个独立顶点（平面着色），
 * 同一平面上相邻的三角形共用的角点其实一模一样，合起来顶点数少三成多。结果带索引。
 */
export function weld(src: SrcGeo): SrcGeo & { positions: Float32Array; normals: Float32Array; indices: Uint32Array; vertexCount: number; indexCount: number } {
  const nv = src.vertexCount ?? src.positions.length / 3
  const I = src.indices
  const ni = I ? (src.indexCount ?? I.length) : nv
  const P = src.positions, N = src.normals, U = src.uvs, C = src.colors
  const map = new Map<string, number>()
  const remap = new Int32Array(nv)
  const pos: number[] = [], nrm: number[] = [], uv: number[] = [], col: number[] = []
  const q = (v: number, s: number) => Math.round(v * s)
  for (let v = 0; v < nv; v++) {
    let k = q(P[v * 3], 1e4) + ',' + q(P[v * 3 + 1], 1e4) + ',' + q(P[v * 3 + 2], 1e4) + '|' +
      q(N[v * 3], 1e3) + ',' + q(N[v * 3 + 1], 1e3) + ',' + q(N[v * 3 + 2], 1e3)
    if (U) k += '|' + q(U[v * 2], 1e5) + ',' + q(U[v * 2 + 1], 1e5)
    if (C) k += '|' + q(C[v * 4], 1e3) + ',' + q(C[v * 4 + 1], 1e3) + ',' + q(C[v * 4 + 2], 1e3) + ',' + q(C[v * 4 + 3], 1e3)
    let j = map.get(k)
    if (j === undefined) {
      j = pos.length / 3
      map.set(k, j)
      pos.push(P[v * 3], P[v * 3 + 1], P[v * 3 + 2])
      nrm.push(N[v * 3], N[v * 3 + 1], N[v * 3 + 2])
      if (U) uv.push(U[v * 2], U[v * 2 + 1])
      if (C) col.push(C[v * 4], C[v * 4 + 1], C[v * 4 + 2], C[v * 4 + 3])
    }
    remap[v] = j
  }
  const idx = new Uint32Array(ni)
  for (let i = 0; i < ni; i++) idx[i] = remap[I ? I[i] : i]
  return {
    positions: new Float32Array(pos), normals: new Float32Array(nrm), uvs: U ? new Float32Array(uv) : null, colors: C ? new Float32Array(col) : null,
    indices: idx, vertexCount: pos.length / 3, indexCount: ni,
  }
}

/** 空间分格键（按物体中心落在哪个 size 米的格子；远处的格子整块被视锥剔除） */
export function cellKey(x: number, z: number, size: number): string {
  return Math.floor(x / size) + ',' + Math.floor(z / size)
}
