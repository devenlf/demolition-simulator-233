// 拆卸区黄黑相间工地警示条 + 立柱 ≈ 原版 Game/HazardTape.lua（一个网格两段材质：黄 / 黑；不投影、不挡人）。
// 四面围起拆卸区 [x0, x1] × [z0, z1]（世界坐标），南边（z0 一侧）面向玩家留出施工入口。
// 坐标沿用原版 UrhoX 左手系（见 meshkit.ts 文件头）。
import { BuiltMesh, ModelNode, node } from './meshkit'
import { color } from './mat-spec'

const { min, max, floor } = Math

/** 警示条两种颜色（原版 HazardTape.lua:152-153） */
export const TAPE_YELLOW = color(0.96, 0.78, 0.08, 0.55)
export const TAPE_BLACK = color(0.11, 0.11, 0.12, 0.75)

/** 和 Wall.FACES 一致的 6 个外朝向面（n 法线，c 四个角：0 取小端、1 取大端） */
const BOX_FACES: { n: number[]; c: number[][] }[] = [
  { n: [1, 0, 0], c: [[1, 0, 0], [1, 1, 0], [1, 1, 1], [1, 0, 1]] },
  { n: [-1, 0, 0], c: [[0, 0, 0], [0, 0, 1], [0, 1, 1], [0, 1, 0]] },
  { n: [0, 1, 0], c: [[0, 1, 0], [0, 1, 1], [1, 1, 1], [1, 1, 0]] },
  { n: [0, -1, 0], c: [[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1]] },
  { n: [0, 0, 1], c: [[0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]] },
  { n: [0, 0, -1], c: [[0, 0, 0], [0, 1, 0], [1, 1, 0], [1, 0, 0]] },
]

export interface TapeOpts {
  /** 入口中心 x（默认区域中点） */
  gateX?: number
  /** 入口宽（默认 6.4，夹在 [3.6, 区域宽 × 0.42] 之间） */
  gateW?: number
  /** 这里不摆（贴近保留建筑时留缝不穿墙） */
  skipFn?: (x: number, z: number) => boolean
}

/** 轴对齐盒子 [x0, y0, z0, x1, y1, z1] */
export type AABB = [number, number, number, number, number, number]

/** 算出黄 / 黑两组盒子（≈ HazardTape.Build 的摆放部分） */
export function hazardTapeBoxes(x0: number, z0: number, x1: number, z1: number, opts: TapeOpts = {}): { yellow: AABB[]; black: AABB[] } {
  const yellow: AABB[] = [], black: AABB[] = []
  const push = (b: AABB[], ax: number, ay: number, az: number, bx: number, by: number, bz: number) => {
    if (bx <= ax || by <= ay || bz <= az) return
    b.push([ax, ay, az, bx, by, bz])
  }
  const skipFn = opts.skipFn
  const gateX = opts.gateX ?? ((x0 + x1) * 0.5)
  const gateW = min(opts.gateW ?? 6.4, max(3.6, (x1 - x0) * 0.42))
  const gateL = max(x0 + 1.0, min(x1 - gateW - 1.0, gateX - gateW * 0.5))
  const gateR = gateL + gateW

  // 立柱：底座 + 黑黄分段杆身 + 顶部黄帽
  const addPost = (px: number, pz: number, tall: boolean) => {
    if (skipFn && skipFn(px, pz)) return
    const hw = tall ? 0.065 : 0.045
    const bh = tall ? 0.08 : 0.06
    const bw = tall ? 0.22 : 0.16
    const h = tall ? 1.48 : 1.18
    push(black, px - bw, 0.0, pz - bw, px + bw, bh, pz + bw)
    let y = bh
    let idx = 0
    const segH = 0.24
    while (y < h - 0.06) {
      const y1 = min(h - 0.06, y + segH)
      push(idx % 2 === 0 ? yellow : black, px - hw, y, pz - hw, px + hw, y1, pz + hw)
      y = y1
      idx++
    }
    push(yellow, px - hw - 0.015, h - 0.06, pz - hw - 0.015, px + hw + 0.015, h + 0.02, pz + hw + 0.015)
  }

  // 沿一条边铺双道黄黑交替警示带（主带 0.88–1.04 米 + 副带 0.46–0.58 米）+ 均匀立柱
  const addEdge = (alongX: boolean, fixed: number, a: number, b: number, skipGate: boolean) => {
    if (b - a < 0.6) return
    const postStep = 4.8
    const stripeLen = 0.60
    const halfThick = 0.02
    const isGap = (t: number) => skipGate && (t > gateL && t < gateR)
    // 先铺非开口段：[起点, 终点, 起点立柱加高, 终点立柱加高]
    const segs: [number, number, boolean, boolean][] = []
    if (skipGate && gateR > a + 0.3 && gateL < b - 0.3) {
      if (gateL > a + 0.2) segs.push([a, min(b, gateL), false, true])
      if (b > gateR + 0.2) segs.push([max(a, gateR), b, true, false])
    } else {
      segs.push([a, b, false, false])
    }
    for (const [s0, s1, tallStart, tallEnd] of segs) {
      const len = s1 - s0
      const nPosts = max(1, floor(len / postStep + 0.5))
      for (let i = 0; i <= nPosts; i++) {
        const t = s0 + len * (i / nPosts)
        const tall = (i === 0 && tallStart) || (i === nPosts && tallEnd)
        if (alongX) addPost(t, fixed, tall)
        else addPost(fixed, t, tall)
      }
      let t = s0
      let k = 0
      while (t < s1 - 0.01) {
        const t1 = min(s1, t + stripeLen)
        const mid = (t + t1) * 0.5
        const wx = alongX ? mid : fixed, wz = alongX ? fixed : mid
        if (!isGap(mid) && !(skipFn && skipFn(wx, wz))) {
          // 上下两条错相黄黑交替，远近都醒目
          const bTop = k % 2 === 0 ? yellow : black
          const bBot = k % 2 === 1 ? yellow : black
          if (alongX) {
            push(bTop, t, 0.88, fixed - halfThick, t1, 1.04, fixed + halfThick)
            push(bBot, t, 0.46, fixed - halfThick, t1, 0.58, fixed + halfThick)
          } else {
            push(bTop, fixed - halfThick, 0.88, t, fixed + halfThick, 1.04, t1)
            push(bBot, fixed - halfThick, 0.46, t, fixed + halfThick, 0.58, t1)
          }
        }
        t = t1
        k++
      }
    }
  }

  // 四面围合：南边留施工入口，北 / 西 / 东三面完整围合
  addEdge(true, z0, x0, x1, true)
  addEdge(true, z1, x0, x1, false)
  addEdge(false, x0, z0, z1, false)
  addEdge(false, x1, z0, z1, false)
  return { yellow, black }
}

/** 盒子列表 → 平面着色网格（每盒 6 面 × 2 三角形，顶点顺序同原版 emitBoxes：p1 p2 p3 / p1 p3 p4） */
function boxesToPart(boxes: AABB[]) {
  const nv = boxes.length * 36
  const positions = new Float32Array(nv * 3)
  const normals = new Float32Array(nv * 3)
  const indices = new Uint32Array(nv)
  let o = 0
  for (const b of boxes) {
    for (const f of BOX_FACES) {
      const corner = (c: number[]) => [c[0] === 0 ? b[0] : b[3], c[1] === 0 ? b[1] : b[4], c[2] === 0 ? b[2] : b[5]]
      const p1 = corner(f.c[0]), p2 = corner(f.c[1]), p3 = corner(f.c[2]), p4 = corner(f.c[3])
      for (const p of [p1, p2, p3, p1, p3, p4]) {
        positions[o * 3] = p[0]; positions[o * 3 + 1] = p[1]; positions[o * 3 + 2] = p[2]
        normals[o * 3] = f.n[0]; normals[o * 3 + 1] = f.n[1]; normals[o * 3 + 2] = f.n[2]
        indices[o] = o
        o++
      }
    }
  }
  return { positions, normals, indices }
}

/** 警示条网格：第 0 段黄、第 1 段黑（同原版子几何顺序，哪段没有盒子也留着空段） */
export function hazardTapeMesh(x0: number, z0: number, x1: number, z1: number, opts: TapeOpts = {}): BuiltMesh {
  const { yellow, black } = hazardTapeBoxes(x0, z0, x1, z1, opts)
  return {
    parts: [
      { material: TAPE_YELLOW, ...boxesToPart(yellow) },
      { material: TAPE_BLACK, ...boxesToPart(black) },
    ],
  }
}

/** ≈ HazardTape.Build：返回名为 HazardTape 的节点（网格是世界坐标，节点本身不偏移；不投影） */
export function buildHazardTape(x0: number, z0: number, x1: number, z1: number, opts: TapeOpts = {}): ModelNode {
  const n = node('HazardTape')
  n.mesh = hazardTapeMesh(x0, z0, x1, z1, opts)
  n.castShadows = false
  return n
}
