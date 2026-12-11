// 粉碎机外观 ≈ 原版 Game/Grinder.lua 的 buildBody（钢梁底座、倒角机身、加强筋料斗、双排锯齿破碎辊、柴油排气管、
// 电控柜与警示灯、出币滑槽）+ 摆放几何（料斗 / 出币口 / 头顶标签 / 占地）+ 齿辊转动、机身抖动的动画参数。
// 倒料排队、结算、暴击这些规则在 game/grinder.ts（经济规则），这里只管长什么样、东西在哪。
// 节点树同原版：Grinder（摆放：位置 + 绕 Y 转 yaw）→ Body（抖动偏移）→ Chassis（网格，投影）+ Roller1 / Roller2（齿辊，绕本地 Z 转）→ Drum。
// 坐标沿用原版 UrhoX 左手系（见 meshkit.ts 文件头）。
import { Builder, ModelNode, V3T, child, euler, meshChild, node, v3 } from './meshkit'
import { color, unlit } from './mat-spec'

const { min, max, abs } = Math

/** 料斗口高度（原版 buildBody 的 hopperY） */
export const HOPPER_Y = 1.62

/** 一台粉碎机的模型（≈ buildBody；name 是外层摆放节点名，原版第一台叫 Grinder，其余 Grinder2、Grinder3…） */
export function buildGrinder(name = 'Grinder'): ModelNode {
  const root = node(name)
  const body = child(root, 'Body')
  const yellow = color(0.95, 0.64, 0.06, 0.38, 0.18)
  const darkSteel = color(0.18, 0.20, 0.23, 0.45, 0.78)
  const steel = color(0.48, 0.51, 0.56, 0.30, 0.88)
  const chrome = color(0.78, 0.81, 0.85, 0.18, 0.94)
  const rubber = color(0.09, 0.09, 0.10, 0.88, 0.0)
  const orange = color(0.92, 0.38, 0.06, 0.40, 0.14)
  const crimson = color(0.84, 0.14, 0.10, 0.38, 0.20)
  const screenBg = color(0.06, 0.12, 0.16, 0.25, 0.10)
  const ledGreen = unlit(0.20, 1.00, 0.38)
  const ledAmber = unlit(1.00, 0.72, 0.12)

  const mb = new Builder()

  // 1. 重型工字钢橇座 + 四角减震垫脚
  mb.chamferBox(darkSteel, v3(0, 0.18, 0), v3(2.48, 0.26, 2.08), 0.04)
  for (const sx of [-1.06, 1.06]) {
    for (const sz of [-0.88, 0.88]) {
      mb.chamferBox(rubber, v3(sx, 0.04, sz), v3(0.36, 0.09, 0.34), 0.02)
      mb.prism(chrome, v3(sx, 0.33, sz), 0.05, 0.05, 0.05, 6)
    }
  }

  // 2. 工程黄倒角装甲机身 + 四角黑钢防撞护柱 + 侧面百叶散热栅
  mb.chamferBox(yellow, v3(0, 0.96, 0), v3(2.14, 1.32, 1.74), 0.08)
  for (const sx of [-1.02, 1.02]) {
    for (const sz of [-0.82, 0.82]) {
      mb.chamferBox(darkSteel, v3(sx, 0.96, sz), v3(0.18, 1.30, 0.18), 0.03)
    }
  }
  for (let k = 0; k <= 3; k++) {
    const y = 0.62 + k * 0.18
    mb.box(darkSteel, v3(-1.08, y, 0.0), v3(0.04, 0.08, 0.92))
  }
  // 前后两面斜纹黑黄警示条
  for (const sz of [-0.88, 0.88]) {
    mb.box(yellow, v3(0, 0.44, sz), v3(1.88, 0.24, 0.02))
    for (let i = 0; i <= 5; i++) {
      mb.box(rubber, v3(-0.86 + i * 0.34, 0.44, sz + (sz > 0 ? 0.015 : -0.015)),
        v3(0.15, 0.23, 0.02), euler(0, 0, 32))
    }
  }

  // 3. 喇叭口安全橙料斗 + 外部加劲肋 + 顶口黑钢防撞护圈
  const hopperY = HOPPER_Y
  mb.chamferBox(orange, v3(0, hopperY + 0.38, 0.96), v3(2.44, 0.92, 0.11), 0.02, euler(26, 0, 0))
  mb.chamferBox(orange, v3(0, hopperY + 0.38, -0.96), v3(2.44, 0.92, 0.11), 0.02, euler(-26, 0, 0))
  mb.chamferBox(orange, v3(1.18, hopperY + 0.38, 0), v3(0.11, 0.92, 1.98), 0.02, euler(0, 0, -26))
  mb.chamferBox(orange, v3(-1.18, hopperY + 0.38, 0), v3(0.11, 0.92, 1.98), 0.02, euler(0, 0, 26))
  // 料斗外部加强钢肋
  for (const sx of [-0.68, 0.0, 0.68]) {
    mb.box(darkSteel, v3(sx, hopperY + 0.36, 1.04), v3(0.08, 0.88, 0.08), euler(26, 0, 0))
    mb.box(darkSteel, v3(sx, hopperY + 0.36, -1.04), v3(0.08, 0.88, 0.08), euler(-26, 0, 0))
  }
  for (const sz of [-0.52, 0.52]) {
    mb.box(darkSteel, v3(1.26, hopperY + 0.36, sz), v3(0.08, 0.88, 0.08), euler(0, 0, -26))
    mb.box(darkSteel, v3(-1.26, hopperY + 0.36, sz), v3(0.08, 0.88, 0.08), euler(0, 0, 26))
  }
  // 料斗顶沿防撞黑钢边框
  mb.box(darkSteel, v3(0, hopperY + 0.78, 1.17), v3(2.74, 0.09, 0.11))
  mb.box(darkSteel, v3(0, hopperY + 0.78, -1.17), v3(2.74, 0.09, 0.11))
  mb.box(darkSteel, v3(1.38, hopperY + 0.78, 0), v3(0.11, 0.09, 2.34))
  mb.box(darkSteel, v3(-1.38, hopperY + 0.78, 0), v3(0.11, 0.09, 2.34))

  // 4. 左侧柴油动力罩 + 竖直镀铬消音排气管与防雨帽
  mb.chamferBox(darkSteel, v3(-1.18, 0.86, -0.42), v3(0.26, 0.72, 0.62), 0.04)
  mb.prism(darkSteel, v3(-1.26, 1.56, -0.52), 0.085, 0.085, 0.58, 10)
  mb.prism(chrome, v3(-1.26, 2.08, -0.52), 0.058, 0.058, 0.56, 10)
  mb.prism(darkSteel, v3(-1.26, 2.38, -0.52), 0.074, 0.068, 0.04, 10, euler(18, 0, 0))

  // 5. 出币滑槽（朝本地 +Z：钢槽底 + 两侧挡边 + 垂挂橡胶防尘帘 + 接币唇）
  mb.chamferBox(steel, v3(0, 0.74, 1.08), v3(0.76, 0.12, 0.66), 0.02, euler(20, 0, 0))
  mb.chamferBox(darkSteel, v3(0.36, 0.86, 1.06), v3(0.08, 0.28, 0.62), 0.02, euler(20, 0, 0))
  mb.chamferBox(darkSteel, v3(-0.36, 0.86, 1.06), v3(0.08, 0.28, 0.62), 0.02, euler(20, 0, 0))
  mb.chamferBox(darkSteel, v3(0, 0.99, 0.96), v3(0.80, 0.09, 0.28), 0.02)
  for (let k = -2; k <= 2; k++) {
    mb.box(rubber, v3(k * 0.12, 0.86, 1.06), v3(0.10, 0.20, 0.03), euler(8, 0, 0))
  }
  mb.chamferBox(yellow, v3(0, 0.58, 1.38), v3(0.70, 0.07, 0.24), 0.015, euler(12, 0, 0))

  // 6. 右侧工业电控柜（液晶显示面板 + 急停红菇按钮 + 运行绿灯 + 顶置琥珀色警示信标）
  mb.chamferBox(darkSteel, v3(1.22, 1.02, 0.42), v3(0.30, 0.64, 0.54), 0.04)
  mb.box(screenBg, v3(1.375, 1.14, 0.42), v3(0.02, 0.20, 0.32))
  mb.box(ledGreen, v3(1.39, 1.17, 0.48), v3(0.015, 0.06, 0.12))
  mb.prism(crimson, v3(1.39, 0.88, 0.32), 0.048, 0.054, 0.06, 10, euler(0, 0, -90)) // 急停蘑菇头
  mb.sphere(ledGreen, v3(1.39, 0.88, 0.52), 0.042, 6, 8)
  mb.prism(darkSteel, v3(1.22, 1.40, 0.42), 0.072, 0.062, 0.12, 8)
  mb.prism(ledAmber, v3(1.22, 1.54, 0.42), 0.060, 0.048, 0.16, 8)

  meshChild(body, 'Chassis', mb, true)

  // 7. 双排对旋重型锯齿破碎辊（每根合批为单节点）
  ;[-0.34, 0.34].forEach((x, i0) => {
    const i = i0 + 1
    const r = child(body, 'Roller' + i, [x, hopperY + 0.06, 0])
    const rb = new Builder()
    rb.prism(steel, v3(), 0.21, 0.21, 1.54, 10, euler(90, 0, 0))
    rb.prism(chrome, v3(), 0.09, 0.09, 1.72, 8, euler(90, 0, 0))
    for (let k = 0; k <= 5; k++) {
      const a = k * 60 + (i === 2 ? 30 : 0)
      const q = euler(0, 0, a)
      // 每排 5 颗交错锻钢破碎齿
      for (let j = -2; j <= 2; j++) {
        const z = j * 0.29 + ((k % 2) * 0.08 - 0.04)
        rb.taperBox(darkSteel, q.rotate(v3(0.24, 0, z)), 0.09, 0.14, 0.04, 0.07, 0.11, q.mul(euler(0, 0, -90)))
      }
    }
    meshChild(r, 'Drum', rb, true)
  })
  return root
}

// ---------------------------------------------------------------- 摆放几何（≈ place / HopperPos / LabelPos / Footprint）

export interface GrinderPlace {
  /** 外层节点位置、旋转（欧拉度 (0, yaw, 0)） */
  position: V3T
  rotation: V3T
  /** 料斗口（倒料点，世界坐标）= pos + rot·(0, 1.8, 0) */
  hopper: V3T
  /** 出币口 = pos + rot·(0, 0.75, 1.4) */
  spout: V3T
  /** 出币方向 = rot·(0, 0, 1) */
  spoutDir: V3T
}

/** ≈ place(site, pos, yaw)：pos 是底座中心（地面），yaw 是出币口朝向（度） */
export function grinderPlace(pos: V3T, yaw: number): GrinderPlace {
  const rot = euler(0, yaw, 0)
  const p = v3(pos[0], pos[1], pos[2])
  return {
    position: [pos[0], pos[1], pos[2]],
    rotation: [0, yaw, 0],
    hopper: p.add(rot.rotate(v3(0, 1.6 + 0.2, 0))).toArray(),
    spout: p.add(rot.rotate(v3(0, 0.75, 1.4))).toArray(),
    spoutDir: rot.rotate(v3(0, 0, 1)).toArray(),
  }
}

/** ≈ Grinder.LabelPos：料斗上方 1.3 米（头顶「粉碎机」标签） */
export function grinderLabelPos(hopper: V3T): V3T {
  return [hopper[0], hopper[1] + 1.3, hopper[2]]
}

/** ≈ Grinder.Footprint / SiteFootprint：XZ 占地 [minx, minz, maxx, maxz]（半宽 1.25 × 1.1，出币口朝 ±X 时对调） */
export function grinderFootprint(pos: V3T, yaw: number): [number, number, number, number] {
  const fwd = euler(0, yaw, 0).rotate(v3(0, 0, 1))
  let hx = 1.25, hz = 1.1
  if (abs(fwd.x) > abs(fwd.z)) { hx = 1.1; hz = 1.25 }
  return [pos[0] - hx, pos[2] - hz, pos[0] + hx, pos[2] + hz]
}

// ---------------------------------------------------------------- 动画（≈ Grinder.Update 的齿辊 / 抖动部分）

/** 齿辊目标转速（度 / 秒）：有料 900、空转 60，每秒按 dt×4 逼近；进一块料抖动 +0.15（上限 1），有料时不低于 0.35，每秒衰减 2 */
export const GRINDER_ANIM = { spinWork: 900, spinIdle: 60, spinLerp: 4, shakeFeed: 0.15, shakeWork: 0.35, shakeDecay: 2, jitter: [0.05, 0.04, 0.05] as V3T }

/** 齿辊与机身的动画状态（渲染层每帧调 step，再把 rollerAngle / bodyOffset 摆到节点上） */
export class GrinderAnim {
  /** 当前转速（度 / 秒） */
  spin = 0
  /** 抖动强度 0..1 */
  shake = 0
  /** 两根齿辊绕本地 Z 的累计角（度）：Roller1 = (0, 0, rollerAngle[0])，Roller2 = (0, 0, rollerAngle[1])，两根反向 */
  rollerAngle: [number, number] = [0, 0]
  /** Body 节点的抖动偏移 */
  bodyOffset: V3T = [0, 0, 0]
  /** 抖动用的随机数（测试可换成固定序列） */
  rand: () => number = Math.random

  /** 进了一块料（≈ Grinder.Feed 的抖动部分） */
  feed() {
    this.shake = min(1.0, this.shake + GRINDER_ANIM.shakeFeed)
  }

  /** 推进一帧：working = 料斗里还有没处理完的块（≈ Grinder.queue > 0） */
  step(dt: number, working: boolean) {
    const A = GRINDER_ANIM
    const target = working ? A.spinWork : A.spinIdle
    this.spin = this.spin + (target - this.spin) * min(1, dt * A.spinLerp)
    this.rollerAngle[0] += this.spin * dt
    this.rollerAngle[1] -= this.spin * dt
    this.shake = max(working ? A.shakeWork : 0.0, this.shake - dt * A.shakeDecay)
    const s = this.shake
    this.bodyOffset[0] = (this.rand() - 0.5) * A.jitter[0] * s
    this.bodyOffset[1] = (this.rand() - 0.5) * A.jitter[1] * s
    this.bodyOffset[2] = (this.rand() - 0.5) * A.jitter[2] * s
  }
}

/** 第 i 根（0 / 1）齿辊这一帧的旋转（欧拉度） */
export function rollerRotation(anim: GrinderAnim, i: number): V3T {
  return [0, 0, anim.rollerAngle[i]]
}

