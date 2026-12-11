// 原版引擎内置模型（Models/Box.mdl、Sphere、Cylinder、Cone、Plane）的网格（纯计算，不 import 'cc'）：
// 单位尺寸、中心在原点（Box 1×1×1；Sphere 直径 1；Cylinder 直径 1 高 1 沿 Y；Cone 底面直径 1 高 1 尖朝 +Y；Plane 1×1 朝 +Y）。
// 坐标照原版左手系、三角形 (b-a)×(c-a) 朝外（和 meshkit 一样），渲染层统一镜像。
// 原版的球 / 圆柱 / 圆锥是平滑着色的：侧面用平滑法线，盖子平的。
import type { SrcGeo } from './merge'

export type PrimName = 'Box' | 'Sphere' | 'Cylinder' | 'Cone' | 'Plane'

export interface PrimGeo extends SrcGeo {
  positions: Float32Array
  normals: Float32Array
  indices: Uint16Array
}

function finish(pos: number[], nrm: number[], idx: number[]): PrimGeo {
  const g: PrimGeo = { positions: new Float32Array(pos), normals: new Float32Array(nrm), indices: new Uint16Array(idx) }
  fixWinding(g)
  return g
}

/** 统一成「(b-a)×(c-a) 和三个顶点法线之和同向」 */
export function fixWinding(g: { positions: ArrayLike<number>; normals: ArrayLike<number>; indices: { [i: number]: number; length: number } }) {
  const P = g.positions, N = g.normals, I = g.indices
  for (let i = 0; i + 2 < I.length; i += 3) {
    const a = I[i] * 3, b = I[i + 1] * 3, c = I[i + 2] * 3
    const e1x = P[b] - P[a], e1y = P[b + 1] - P[a + 1], e1z = P[b + 2] - P[a + 2]
    const e2x = P[c] - P[a], e2y = P[c + 1] - P[a + 1], e2z = P[c + 2] - P[a + 2]
    const cx = e1y * e2z - e1z * e2y, cy = e1z * e2x - e1x * e2z, cz = e1x * e2y - e1y * e2x
    const nx = N[a] + N[b] + N[c], ny = N[a + 1] + N[b + 1] + N[c + 1], nz = N[a + 2] + N[b + 2] + N[c + 2]
    if (cx * nx + cy * ny + cz * nz < 0) { const s = I[i + 1]; I[i + 1] = I[i + 2]; I[i + 2] = s }
  }
}

function box(): PrimGeo {
  const pos: number[] = [], nrm: number[] = [], idx: number[] = []
  const F = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]
  for (const n of F) {
    const u = n[0] ? [0, 1, 0] : [1, 0, 0]
    const v = [n[1] * u[2] - n[2] * u[1], n[2] * u[0] - n[0] * u[2], n[0] * u[1] - n[1] * u[0]]
    const b = pos.length / 3
    for (const [a, c] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      pos.push((n[0] + u[0] * a + v[0] * c) * 0.5, (n[1] + u[1] * a + v[1] * c) * 0.5, (n[2] + u[2] * a + v[2] * c) * 0.5)
      nrm.push(n[0], n[1], n[2])
    }
    idx.push(b, b + 1, b + 2, b, b + 2, b + 3)
  }
  return finish(pos, nrm, idx)
}

function plane(): PrimGeo {
  return finish([-0.5, 0, -0.5, 0.5, 0, -0.5, 0.5, 0, 0.5, -0.5, 0, 0.5], [0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0], [0, 1, 2, 0, 2, 3])
}

/** 圆柱 / 圆锥：rTop = 0 是圆锥（尖朝 +Y）；侧面平滑法线 */
function lathe(seg: number, rBot: number, rTop: number): PrimGeo {
  const pos: number[] = [], nrm: number[] = [], idx: number[] = []
  const h = 1
  // 侧面法线的 y 分量（圆锥斜面）
  const slope = (rBot - rTop) / h
  const ny = slope / Math.hypot(1, slope), nr = 1 / Math.hypot(1, slope)
  for (let i = 0; i <= seg; i++) {
    const a = i / seg * Math.PI * 2
    const c = Math.cos(a), s = Math.sin(a)
    pos.push(c * rBot, -0.5, s * rBot, c * rTop, 0.5, s * rTop)
    nrm.push(c * nr, ny, s * nr, c * nr, ny, s * nr)
  }
  for (let i = 0; i < seg; i++) {
    const b = i * 2
    // 圆锥的尖是一个点：只留一个三角形（另一个退化）
    if (rTop > 0) idx.push(b, b + 1, b + 3)
    idx.push(b, b + 3, b + 2)
  }
  const cap = (y: number, r: number, dir: number) => {
    if (r <= 0) return
    const c0 = pos.length / 3
    pos.push(0, y, 0); nrm.push(0, dir, 0)
    for (let i = 0; i < seg; i++) {
      const a = i / seg * Math.PI * 2
      pos.push(Math.cos(a) * r, y, Math.sin(a) * r); nrm.push(0, dir, 0)
    }
    for (let i = 0; i < seg; i++) idx.push(c0, c0 + 1 + i, c0 + 1 + (i + 1) % seg)
  }
  cap(0.5, rTop, 1)
  cap(-0.5, rBot, -1)
  return finish(pos, nrm, idx)
}

function sphere(rings: number, segs: number): PrimGeo {
  const pos: number[] = [], nrm: number[] = [], idx: number[] = []
  for (let iy = 0; iy <= rings; iy++) {
    const phi = iy / rings * Math.PI
    for (let ix = 0; ix <= segs; ix++) {
      const th = ix / segs * Math.PI * 2
      const x = Math.sin(phi) * Math.cos(th), y = Math.cos(phi), z = Math.sin(phi) * Math.sin(th)
      pos.push(x * 0.5, y * 0.5, z * 0.5); nrm.push(x, y, z)
    }
  }
  const row = segs + 1
  for (let iy = 0; iy < rings; iy++) {
    for (let ix = 0; ix < segs; ix++) {
      const a = iy * row + ix, b = a + 1, c = a + row, d = c + 1
      if (iy > 0) idx.push(a, b, d)
      if (iy < rings - 1) idx.push(a, d, c)
    }
  }
  return finish(pos, nrm, idx)
}

const cache_ = new Map<string, PrimGeo>()

/** 内置模型网格（缓存，只读） */
export function primGeo(name: string): PrimGeo {
  let g = cache_.get(name)
  if (g) return g
  if (name === 'Sphere') g = sphere(10, 16)
  else if (name === 'Cylinder') g = lathe(20, 0.5, 0.5)
  else if (name === 'Cone') g = lathe(20, 0.5, 0)
  else if (name === 'Plane') g = plane()
  else g = box()
  cache_.set(name, g)
  return g
}
