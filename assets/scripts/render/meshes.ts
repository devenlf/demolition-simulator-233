// 渲染层的网格与材质工具：
//   - 统一用不受光的材质（builtin-unlit + 顶点色，带雾），明暗按面朝向「烘」进顶点色（shade()）——手机 H5 上最省；
//   - DynamicMeshSlot：格子墙分块这种频繁重建的网格，容量不够自动换大的；
//   - staticMesh：一次建好的网格（城市包外壳、道具、手持工具模型）。
// 坐标约定见 coords.ts：传进来的数据已经是 Cocos 坐标（z 已取反、绕序已翻）。
import { Color, Material, Mesh, MeshRenderer, Node, Texture2D, utils } from 'cc'

/** 太阳（原版白天光照：方向 (-0.55, -0.72, 0.42)，Cocos 坐标 z 取反），用于烘明暗 */
const SUN = (() => {
  const x = -0.55, y = -0.72, z = -0.42
  const l = Math.hypot(x, y, z)
  return [-x / l, -y / l, -z / l]   // 指向太阳
})()
export const LIGHT = { ambient: 0.58, diffuse: 0.62 }

/** 按法线（Cocos 坐标）算明暗系数 */
export function shade(nx: number, ny: number, nz: number): number {
  const d = nx * SUN[0] + ny * SUN[1] + nz * SUN[2]
  return LIGHT.ambient + LIGHT.diffuse * (d > 0 ? d : 0)
}

const matCache = new Map<string, Material>()

/** 顶点色、不受光、带雾的材质（可选贴图、透明） */
export function vertexColorMaterial(opts: { texture?: Texture2D; transparent?: boolean; doubleSided?: boolean; key?: string } = {}): Material {
  const key = opts.key ?? `vc|${opts.texture ? opts.texture.uuid || 'tex' : ''}|${opts.transparent ? 't' : ''}|${opts.doubleSided ? 'd' : ''}`
  const hit = matCache.get(key)
  if (hit) return hit
  const m = new Material()
  m.initialize({
    effectName: 'builtin-unlit',
    technique: opts.transparent ? 1 : 0,
    defines: { USE_VERTEX_COLOR: true, USE_TEXTURE: !!opts.texture },
    states: opts.doubleSided ? { rasterizerState: { cullMode: 0 } } : undefined,
  })
  if (opts.texture) m.setProperty('mainTexture', opts.texture)
  matCache.set(key, m)
  return m
}

/** 纯色、不受光的材质 */
export function flatMaterial(r: number, g: number, b: number, a = 1): Material {
  const key = `flat|${r.toFixed(3)}|${g.toFixed(3)}|${b.toFixed(3)}|${a.toFixed(3)}`
  const hit = matCache.get(key)
  if (hit) return hit
  const m = new Material()
  m.initialize({ effectName: 'builtin-unlit', technique: a < 1 ? 1 : 0 })
  m.setProperty('mainColor', new Color(r * 255, g * 255, b * 255, a * 255))
  matCache.set(key, m)
  return m
}

export interface GeoArrays {
  positions: Float32Array
  colors?: Float32Array      // rgba，每顶点 4 个
  uvs?: Float32Array
  indices: Uint32Array
}

function bounds(pos: Float32Array) {
  let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity
  for (let i = 0; i < pos.length; i += 3) {
    const x = pos[i], y = pos[i + 1], z = pos[i + 2]
    if (x < x0) x0 = x; if (x > x1) x1 = x
    if (y < y0) y0 = y; if (y > y1) y1 = y
    if (z < z0) z0 = z; if (z > z1) z1 = z
  }
  if (x0 === Infinity) return { min: { x: 0, y: 0, z: 0 }, max: { x: 0, y: 0, z: 0 } }
  return { min: { x: x0, y: y0, z: z0 }, max: { x: x1, y: y1, z: z1 } }
}

/** 一次建好的网格 */
export function staticMesh(g: GeoArrays): Mesh {
  const b = bounds(g.positions)
  return utils.MeshUtils.createMesh({
    positions: Array.from(g.positions), colors: g.colors ? Array.from(g.colors) : undefined,
    uvs: g.uvs ? Array.from(g.uvs) : undefined, indices: Array.from(g.indices),
    minPos: b.min as any, maxPos: b.max as any,
  } as any, undefined, { calculateBounds: false })
}

/** 频繁重建的网格槽（格子墙分块、碎渣批次） */
export class DynamicMeshSlot {
  readonly node: Node
  readonly renderer: MeshRenderer
  private mesh: Mesh | null = null
  private capV = 0
  private capI = 0
  constructor(parent: Node, name: string, mat: Material) {
    this.node = new Node(name)
    this.node.setParent(parent)
    this.renderer = this.node.addComponent(MeshRenderer)
    this.renderer.material = mat
    this.renderer.shadowCastingMode = 0
  }

  set(g: GeoArrays | null) {
    if (!g || g.indices.length === 0) {
      this.renderer.enabled = false
      return
    }
    this.renderer.enabled = true
    const nv = g.positions.length / 3
    const b = bounds(g.positions)
    const geo: any = { positions: g.positions, indices32: g.indices, minPos: b.min, maxPos: b.max }
    if (g.colors) geo.colors = g.colors
    if (g.uvs) geo.uvs = g.uvs
    if (!this.mesh || nv > this.capV || g.indices.length > this.capI) {
      // 容量按 1.5 倍往上留，少换几次
      this.capV = Math.max(64, Math.ceil(nv * 1.5))
      this.capI = Math.max(96, Math.ceil(g.indices.length * 1.5))
      this.mesh = utils.MeshUtils.createDynamicMesh(0, geo, undefined, {
        maxSubMeshes: 1, maxSubMeshVertices: this.capV, maxSubMeshIndices: this.capI,
      })
      this.renderer.mesh = this.mesh
    } else {
      this.mesh.updateSubMesh(0, geo)
    }
  }

  destroy() { this.node.destroy() }
}

// ---------------------------------------------------------------- 原版网格数据（game/geom.ts 的 MeshData）→ 可渲染数组

interface MeshDataLike {
  positions: Float32Array
  normals: Float32Array
  colors: Float32Array | null
  uvs: Float32Array | null
  indices: Uint16Array | Uint32Array
  vertexCount: number
  indexCount: number
}

/**
 * 原版坐标的网格 → Cocos 坐标：z 取反、绕序翻转；明暗按法线烘进顶点色。
 *   有顶点色（格子面）：颜色 × 明暗；没有（外壳贴图）：生成灰度明暗色，渲染时乘贴图。
 *   tint：额外乘一个颜色（比如开裂变暗、夜色）。
 */
export function geoFromMeshData(md: MeshDataLike, tint?: [number, number, number]): GeoArrays {
  const nv = md.vertexCount
  const P = md.positions, N = md.normals
  const positions = new Float32Array(nv * 3)
  const colors = new Float32Array(nv * 4)
  const C = md.colors
  const tr = tint ? tint[0] : 1, tg = tint ? tint[1] : 1, tb = tint ? tint[2] : 1
  for (let v = 0; v < nv; v++) {
    const p = v * 3
    positions[p] = P[p]; positions[p + 1] = P[p + 1]; positions[p + 2] = -P[p + 2]
    const s = shade(N[p], N[p + 1], -N[p + 2])
    const c = v * 4
    if (C) {
      colors[c] = C[c] * s * tr; colors[c + 1] = C[c + 1] * s * tg; colors[c + 2] = C[c + 2] * s * tb; colors[c + 3] = C[c + 3]
    } else {
      colors[c] = s * tr; colors[c + 1] = s * tg; colors[c + 2] = s * tb; colors[c + 3] = 1
    }
  }
  const ni = md.indexCount
  const indices = new Uint32Array(ni)
  const I = md.indices
  for (let i = 0; i + 2 < ni; i += 3) {
    indices[i] = I[i]; indices[i + 1] = I[i + 2]; indices[i + 2] = I[i + 1]
  }
  return { positions, colors, uvs: md.uvs ? md.uvs.slice(0, nv * 2) : undefined, indices }
}

/** 一次性网格（塌落整块、外壳碎块）：用动态网格接口建，直接吃 TypedArray，不用转普通数组 */
export function meshFromGeo(g: GeoArrays): Mesh {
  const b = bounds(g.positions)
  const geo: any = { positions: g.positions, indices32: g.indices, minPos: b.min, maxPos: b.max }
  if (g.colors) geo.colors = g.colors
  if (g.uvs) geo.uvs = g.uvs
  return utils.MeshUtils.createDynamicMesh(0, geo, undefined, {
    maxSubMeshes: 1, maxSubMeshVertices: Math.max(4, g.positions.length / 3), maxSubMeshIndices: Math.max(6, g.indices.length),
  })
}
