// 格子墙分块网格（wall.ts 的 ChunkMesh：原版坐标、平面着色、按材质槽分段）→ Cocos 坐标 + 顶点属性（纯计算，不 import 'cc'）。
// 一块转一次（脏了才转），几块拼成一份绘制（WallView 按 4×4×4 块一组拼，少画几次）。
// 每段的材质规格（groups[].spec：颜色、透明度、粗糙度、金属度）写进底色 / 材质属性（原版 VoxelPBR：顶点色 = 底色、
// UV.x = 粗糙度、UV.y = 金属度、SPECULAR 0.5）；外壳（贴图集）底色是白、颜色来自贴图。光照在 shader 里算。
import { encodeVertex, fromCellMat, matBytes, ShadeMat, TEX_MAT } from './light'
import { MAX_VERTS, MergedGeo, weld } from './merge'

/** 原版网格数据（game/geom.ts 的 MeshData，只用到这些字段） */
export interface MeshDataLike {
  positions: Float32Array
  normals: Float32Array
  colors: Float32Array | null
  uvs: Float32Array | null
  indices: Uint16Array | Uint32Array
  vertexCount: number
  indexCount: number
  groups: { start: number; count: number; spec?: any }[]
}

/** 转好的一块（Cocos 坐标，局部索引） */
export interface ChunkGeo {
  positions: Float32Array
  colors: Uint8Array
  normals: Uint8Array
  mats: Uint8Array
  uvs: Float32Array | null
  indices: Uint32Array
  nv: number
}

const DEFAULT_LIT: ShadeMat = { kind: 'lit', r: 1, g: 1, b: 1, a: 1, spec: 0.5, metal: 0, rough: 0.8 }

/**
 * 一份原版网格 → ChunkGeo。textured = 外壳（贴图集：顶点色只放光照）。
 * 有 groups[].spec 的按段烘（格子面）；没有的有顶点色就按顶点色当底色。
 * 外壳每个三角形 3 个独立顶点（平面着色），先合并重复顶点：顶点数降到一半左右（每块 0.1 毫秒上下）。
 */
export function chunkGeo(src: MeshDataLike, textured: boolean): ChunkGeo {
  const md = textured ? (weld(src) as unknown as MeshDataLike) : src
  const nv = md.vertexCount
  const P = md.positions, N = md.normals, C = md.colors, I = md.indices
  const positions = new Float32Array(nv * 3)
  const colors = new Uint8Array(nv * 4)
  const normals = new Uint8Array(nv * 4)
  const mats = new Uint8Array(nv * 4)
  // 每个顶点属于哪一段（每个面的顶点不共用，段之间不会抢顶点）
  let vm: Int32Array | null = null
  const segMats: ShadeMat[] = []
  if (!textured && md.groups && md.groups.length && md.groups[0].spec) {
    vm = new Int32Array(nv).fill(-1)
    md.groups.forEach((g, gi) => {
      segMats.push(g.spec ? cellShade(g.spec) : DEFAULT_LIT)
      for (let i = g.start; i < g.start + g.count; i++) vm![I[i]] = gi
    })
  }
  const tmpMat: ShadeMat = { ...DEFAULT_LIT }
  for (let v = 0; v < nv; v++) {
    const p = v * 3
    positions[p] = P[p]; positions[p + 1] = P[p + 1]; positions[p + 2] = -P[p + 2]
    let m: ShadeMat
    if (textured) m = TEX_MAT
    else if (vm && vm[v] >= 0) m = segMats[vm[v]]
    else if (C) {
      tmpMat.r = C[v * 4]; tmpMat.g = C[v * 4 + 1]; tmpMat.b = C[v * 4 + 2]; tmpMat.a = C[v * 4 + 3]
      m = tmpMat
    } else m = DEFAULT_LIT
    encodeVertex(colors, normals, mats, v * 4, m, N[p], N[p + 1], -N[p + 2], m === tmpMat ? DEFAULT_MB : matBytes(m))
  }
  const ni = md.indexCount
  const indices = new Uint32Array(ni)
  for (let i = 0; i + 2 < ni; i += 3) {
    indices[i] = I[i]; indices[i + 1] = I[i + 2]; indices[i + 2] = I[i + 1]
  }
  return { positions, colors, normals, mats, uvs: textured && md.uvs ? md.uvs.slice(0, nv * 2) : null, indices, nv }
}

const DEFAULT_MB = matBytes(DEFAULT_LIT)
const cellCache = new Map<string, ShadeMat>()
/** 格子材质（按原版缓存键缓存）：VoxelPBR 的高光强度 0.5、粗糙度下限 0.04 */
function cellShade(spec: any): ShadeMat {
  const k = spec.key as string | undefined
  let m = k ? cellCache.get(k) : undefined
  if (!m) { m = fromCellMat(spec, true); if (k) cellCache.set(k, m) }
  return m
}

/** 几块拼成一份或几份（每份 ≤ 65535 顶点）合并网格 */
export function concatGeos(list: (ChunkGeo | null | undefined)[]): MergedGeo[] {
  const out: MergedGeo[] = []
  let batch: ChunkGeo[] = []
  let nv = 0
  const flush = () => {
    if (!batch.length) return
    out.push(concatOne(batch, nv))
    batch = []
    nv = 0
  }
  for (const g of list) {
    if (!g || g.nv === 0) continue
    if (nv + g.nv > MAX_VERTS) flush()
    if (g.nv > MAX_VERTS) { out.push(...splitBig(g)); continue }
    batch.push(g)
    nv += g.nv
  }
  flush()
  return out
}

function concatOne(list: ChunkGeo[], nv: number): MergedGeo {
  let ni = 0
  const hasUv = !!list[0].uvs
  for (const g of list) ni += g.indices.length
  const positions = new Float32Array(nv * 3), colors = new Uint8Array(nv * 4)
  const normals = new Uint8Array(nv * 4), mats = new Uint8Array(nv * 4)
  const uvs = hasUv ? new Float32Array(nv * 2) : null
  const indices = new Uint16Array(ni)
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity]
  let vo = 0, io = 0
  for (const g of list) {
    positions.set(g.positions, vo * 3)
    colors.set(g.colors, vo * 4)
    normals.set(g.normals, vo * 4)
    mats.set(g.mats, vo * 4)
    if (uvs && g.uvs) uvs.set(g.uvs, vo * 2)
    const I = g.indices
    for (let i = 0; i < I.length; i++) indices[io + i] = I[i] + vo
    const P = g.positions
    for (let i = 0; i < P.length; i += 3) {
      const x = P[i], y = P[i + 1], z = P[i + 2]
      if (x < min[0]) min[0] = x; if (x > max[0]) max[0] = x
      if (y < min[1]) min[1] = y; if (y > max[1]) max[1] = y
      if (z < min[2]) min[2] = z; if (z > max[2]) max[2] = z
    }
    vo += g.nv
    io += I.length
  }
  return { positions, colors, normals, mats, uvs, indices, min, max }
}

/** 一块就超过 65535 顶点（不会出现在 8³ 分块里，整栋外壳可能）：按三角形顺序拆 */
function splitBig(g: ChunkGeo): MergedGeo[] {
  const out: MergedGeo[] = []
  const I = g.indices
  let t = 0
  while (t < I.length) {
    const remap = new Map<number, number>()
    const idx: number[] = []
    while (t < I.length && remap.size < 60000) {
      for (let k = 0; k < 3; k++) {
        const v = I[t + k]
        let j = remap.get(v)
        if (j === undefined) { j = remap.size; remap.set(v, j) }
        idx.push(j)
      }
      t += 3
    }
    const n = remap.size
    const sub: ChunkGeo = { positions: new Float32Array(n * 3), colors: new Uint8Array(n * 4), normals: new Uint8Array(n * 4), mats: new Uint8Array(n * 4),
      uvs: g.uvs ? new Float32Array(n * 2) : null, indices: new Uint32Array(idx), nv: n }
    for (const [v, j] of remap) {
      sub.positions.set(g.positions.subarray(v * 3, v * 3 + 3), j * 3)
      sub.colors.set(g.colors.subarray(v * 4, v * 4 + 4), j * 4)
      sub.normals.set(g.normals.subarray(v * 4, v * 4 + 4), j * 4)
      sub.mats.set(g.mats.subarray(v * 4, v * 4 + 4), j * 4)
      if (sub.uvs && g.uvs) sub.uvs.set(g.uvs.subarray(v * 2, v * 2 + 2), j * 2)
    }
    out.push(concatOne([sub], n))
  }
  return out
}
