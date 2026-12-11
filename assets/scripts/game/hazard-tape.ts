// ≈ Game/HazardTape.lua 的几何部分：拆卸区域黄黑相间工地警示条 + 立柱。
// 四面围起拆卸区，南侧面向玩家留出宽敞施工入口（不设碰撞，绝不卡人）。
// 这里只算长方体（黄 / 黑两组）；渲染层把两组各做成一个子网格（scene-spec.boxesToMesh 给出和原版一样的顶点顺序），材质见 TAPE_MATS。
import { BatchSpec, Box6, matColor } from './scene-spec'

/** 警示条的两种材质（原版 HazardTape.Build 末尾） */
export const TAPE_MATS = { yellow: matColor(0.96, 0.78, 0.08, 0.55), black: matColor(0.11, 0.11, 0.12, 0.75) }

export interface TapeOpts {
  /** 南侧入口中心 x（世界），默认区域中间 */
  gateX?: number
  /** 入口宽（米），默认 6.4，至少 3.6、最多区域宽的 0.42 */
  gateW?: number
  /** 这一点不画（跨河老石桥自动跳过水面） */
  skipFn?: (x: number, z: number) => boolean
}

export interface TapeGeom {
  yellow: Box6[]
  black: Box6[]
  /** 原版调用参数（对拍 / 调试用） */
  x0: number
  z0: number
  x1: number
  z1: number
}

function pushBox(bucket: Box6[], x0: number, y0: number, z0: number, x1: number, y1: number, z1: number) {
  if (x1 <= x0 || y1 <= y0 || z1 <= z0) return
  bucket.push([x0, y0, z0, x1, y1, z1])
}

/** 围起矩形拆卸区 [x0, x1] × [z0, z1]（世界坐标；≈ HazardTape.Build 的几何部分） */
export function hazardTape(x0: number, z0: number, x1: number, z1: number, opts?: TapeOpts): TapeGeom {
  opts = opts || {}
  const yellowBoxes: Box6[] = [], blackBoxes: Box6[] = []
  const skipFn = opts.skipFn
  const gateX = opts.gateX ?? ((x0 + x1) * 0.5)
  const gateW = Math.min(opts.gateW ?? 6.4, Math.max(3.6, (x1 - x0) * 0.42))
  const gateL = Math.max(x0 + 1.0, Math.min(x1 - gateW - 1.0, gateX - gateW * 0.5))
  const gateR = gateL + gateW

  // 立柱：底座 + 黑黄分段杆身 + 顶部黄帽
  const addPost = (px: number, pz: number, tall: boolean) => {
    if (skipFn && skipFn(px, pz)) return
    const hw = tall ? 0.065 : 0.045
    const bh = tall ? 0.08 : 0.06
    const bw = tall ? 0.22 : 0.16
    const h = tall ? 1.48 : 1.18
    pushBox(blackBoxes, px - bw, 0.0, pz - bw, px + bw, bh, pz + bw)
    let y = bh
    let idx = 0
    const segH = 0.24
    while (y < h - 0.06) {
      const y1 = Math.min(h - 0.06, y + segH)
      pushBox((idx % 2 === 0) ? yellowBoxes : blackBoxes, px - hw, y, pz - hw, px + hw, y1, pz + hw)
      y = y1
      idx++
    }
    pushBox(yellowBoxes, px - hw - 0.015, h - 0.06, pz - hw - 0.015, px + hw + 0.015, h + 0.02, pz + hw + 0.015)
  }

  // 沿一条边铺双道黄黑交替警示带（主带 0.88–1.04m + 副带 0.46–0.58m）+ 均匀立柱
  const addEdge = (alongX: boolean, fixed: number, a: number, b: number, skipGate: boolean) => {
    if (b - a < 0.6) return
    const postStep = 4.8
    const stripeLen = 0.60
    const halfThick = 0.02
    const isGap = (t: number) => skipGate && (t > gateL && t < gateR)
    // 先铺非开口段
    const segs: [number, number, boolean, boolean][] = []
    if (skipGate && gateR > a + 0.3 && gateL < b - 0.3) {
      if (gateL > a + 0.2) segs.push([a, Math.min(b, gateL), false, true])
      if (b > gateR + 0.2) segs.push([Math.max(a, gateR), b, true, false])
    } else {
      segs.push([a, b, false, false])
    }
    for (const sg of segs) {
      const s0 = sg[0], s1 = sg[1], tallStart = sg[2], tallEnd = sg[3]
      const len = s1 - s0
      const nPosts = Math.max(1, Math.floor(len / postStep + 0.5))
      for (let i = 0; i <= nPosts; i++) {
        const t = s0 + len * (i / nPosts)
        const tall = (i === 0 && tallStart) || (i === nPosts && tallEnd)
        if (alongX) addPost(t, fixed, tall); else addPost(fixed, t, tall)
      }
      let t = s0
      let k = 0
      while (t < s1 - 0.01) {
        const t1 = Math.min(s1, t + stripeLen)
        const mid = (t + t1) * 0.5
        const wx = alongX ? mid : fixed, wz = alongX ? fixed : mid
        if (!isGap(mid) && !(skipFn && skipFn(wx, wz))) {
          // 上下两条错相黄黑交替，远近都极其醒目
          const bTop = (k % 2 === 0) ? yellowBoxes : blackBoxes
          const bBot = (k % 2 === 1) ? yellowBoxes : blackBoxes
          if (alongX) {
            pushBox(bTop, t, 0.88, fixed - halfThick, t1, 1.04, fixed + halfThick)
            pushBox(bBot, t, 0.46, fixed - halfThick, t1, 0.58, fixed + halfThick)
          } else {
            pushBox(bTop, fixed - halfThick, 0.88, t, fixed + halfThick, 1.04, t1)
            pushBox(bBot, fixed - halfThick, 0.46, t, fixed + halfThick, 0.58, t1)
          }
        }
        t = t1
        k++
      }
    }
  }

  // 四面围合：南边留施工入口，北/西/东三面完整围合
  addEdge(true, z0, x0, x1, true)
  addEdge(true, z1, x0, x1, false)
  addEdge(false, x0, z0, z1, false)
  addEdge(false, x1, z0, z1, false)
  return { yellow: yellowBoxes, black: blackBoxes, x0, z0, x1, z1 }
}

/** 警示条 → 合批清单（一个节点两组：黄 / 黑；不投影） */
export function tapeBatch(t: TapeGeom, group?: string): BatchSpec {
  return { name: 'HazardTape', groups: [{ boxes: t.yellow, mat: TAPE_MATS.yellow }, { boxes: t.black, mat: TAPE_MATS.black }], group }
}
