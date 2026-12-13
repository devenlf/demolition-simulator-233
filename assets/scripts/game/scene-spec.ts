// 场景描述（纯数据）：街道 / 大地块 / 警示条这些模块不建节点，产出这份清单，渲染层（World.ts）照着建。
// 对应原版里直接建节点的几种调用：
//   Mat.Part(parent, "Box"|"Cylinder", pos, scale, mat, rot?)   → PartSpec（引擎内置模型，中心 pos、缩放 size）
//   CustomGeometry 合批长方体（河道、铁路、围墙、远处剪影、警示条）→ BatchSpec（每组一种材质；网格用 boxesToMesh）
//   Synty.PlaceDecor(scene, parent, name, x, z, yaw, scale, y?)   → DecorSpec（城市包装饰：楼、树、远景）
//   Synty.PlaceProxy(scene, parent, name, x, z, variant)           → ProxySpec（按栋激活的整栋静态代理，缩放 6.5）
//   addCollider(minx, minz, maxx, maxz, tag)                        → ColliderSpec（玩家碰撞盒）
// 坐标都是世界米；yaw 是绕 y 轴的角度（度，引擎正向，和原版 Quaternion(0, yaw, 0) 一样）。

/** 纯色材质参数（≈ Mat.Color / Mat.Alpha / Mat.Unlit 的入参） */
export type MatSpec =
  | { kind: 'color', r: number, g: number, b: number, rough: number, metal: number }
  | { kind: 'alpha', r: number, g: number, b: number, a: number }
  | { kind: 'unlit', r: number, g: number, b: number }

/** Mat.Color(r, g, b, rough?, metal?)：PBR 纯色（默认粗糙 0.8、金属 0） */
export function matColor(r: number, g: number, b: number, rough?: number, metal?: number): MatSpec {
  return { kind: 'color', r, g, b, rough: rough ?? 0.8, metal: metal ?? 0.0 }
}
/** Mat.Alpha(r, g, b, a)：半透明 */
export function matAlpha(r: number, g: number, b: number, a: number): MatSpec {
  return { kind: 'alpha', r, g, b, a }
}
/** Mat.Unlit(r, g, b)：不受光 */
export function matUnlit(r: number, g: number, b: number): MatSpec {
  return { kind: 'unlit', r, g, b }
}

/** 引擎内置模型零件（Box 边长 1、Cylinder 直径 1 高 1，中心在原点）：放在 pos、缩放 size */
export interface PartSpec {
  model: 'Box' | 'Cylinder'
  pos: number[]
  size: number[]
  mat: MatSpec
  castShadows: boolean
  /** 旋转（欧拉角，度：绕 x、y、z；原版 Quaternion(pitch, yaw, roll)） */
  rot?: number[]
  /** 挂在哪组下面（同一个父节点的一起删）：'site' 地块 / 'neighbors' 邻地 / 'shed' 工具棚（局部坐标相对 SHED_POS）…… */
  group?: string
}

/** 一个轴对齐长方体：[x0, y0, z0, x1, y1, z1]（世界米） */
export type Box6 = number[]

/** 合批长方体：一个节点、每组一个子网格一种材质；不投影 */
export interface BatchSpec {
  name: string
  groups: { boxes: Box6[], mat: MatSpec }[]
  group?: string
}

/** 城市包装饰（StaticModel，贴图集材质） */
export interface DecorSpec {
  model: string
  x: number
  y: number
  z: number
  yaw: number
  scale: number
  castShadows: boolean
  group?: string
  /**
   * 绘制距离（米；原版 StaticModel.drawDistance，爬塔整图的树 125 / 远景 240，原版 2bf27d7 LevelSite.lua）。
   * 不给 = 不限；渲染层可以不管（233 的静态清单按 64 米格子合成大网格，见 PLAN §6）
   */
  drawDistance?: number
}

/** 按栋激活的整栋静态代理（缩放 6.5；rot 0/90/180/270、mirror 镜像、pal 换色 0–6） */
export interface ProxySpec {
  model: string
  x: number
  z: number
  rot: number
  mirror: boolean
  pal: number
  castShadows: boolean
  group?: string
}

/** 玩家碰撞盒（平面） */
export interface ColliderSpec {
  minx: number
  minz: number
  maxx: number
  maxz: number
  tag?: string
}

/** 一份场景清单 */
export interface SceneSpec {
  parts: PartSpec[]
  batches: BatchSpec[]
  decor: DecorSpec[]
  proxies: ProxySpec[]
  colliders: ColliderSpec[]
}

export function emptyScene(): SceneSpec {
  return { parts: [], batches: [], decor: [], proxies: [], colliders: [] }
}

// 与 Wall.FACES 一致的 6 个外朝向面（绕序朝外），角点 0 = 小端、1 = 大端
const BOX_FACES: { n: number[], c: number[][] }[] = [
  { n: [1, 0, 0], c: [[1, 0, 0], [1, 1, 0], [1, 1, 1], [1, 0, 1]] },
  { n: [-1, 0, 0], c: [[0, 0, 0], [0, 0, 1], [0, 1, 1], [0, 1, 0]] },
  { n: [0, 1, 0], c: [[0, 1, 0], [0, 1, 1], [1, 1, 1], [1, 1, 0]] },
  { n: [0, -1, 0], c: [[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1]] },
  { n: [0, 0, 1], c: [[0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]] },
  { n: [0, 0, -1], c: [[0, 0, 0], [0, 1, 0], [1, 1, 0], [1, 0, 0]] },
]

/**
 * 一组长方体 → 三角形网格（每面 2 个三角形、不共用顶点；顶点顺序、绕向、法线和原版 emitBoxes / emitBatchedBoxes 一样）。
 * 空的长方体（任一边 ≤ 0）跳过。
 */
export function boxesToMesh(boxes: Box6[]): { positions: Float32Array, normals: Float32Array } {
  const ok = boxes.filter(b => b[3] > b[0] && b[4] > b[1] && b[5] > b[2])
  const positions = new Float32Array(ok.length * 36 * 3)
  const normals = new Float32Array(ok.length * 36 * 3)
  let o = 0
  for (const b of ok) {
    for (const f of BOX_FACES) {
      const p = f.c.map(c => [c[0] === 0 ? b[0] : b[3], c[1] === 0 ? b[1] : b[4], c[2] === 0 ? b[2] : b[5]])
      for (const k of [0, 1, 2, 0, 2, 3]) {
        positions[o] = p[k][0]; positions[o + 1] = p[k][1]; positions[o + 2] = p[k][2]
        normals[o] = f.n[0]; normals[o + 1] = f.n[1]; normals[o + 2] = f.n[2]
        o += 3
      }
    }
  }
  return { positions, normals }
}
