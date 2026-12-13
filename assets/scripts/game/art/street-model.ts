// 街道场景里用纯色方块拼的部分 ≈ 原版 Game/Street.lua 的 Street.Build 里所有 Mat.Part：
// 草地、东西主干道、人行道、路缘石、两端南北向十字支路、后街次干道、工地地坪、车道线、斑马线、停车位标线、
// 工地蓝色围挡、街角花坛树池、工地板房（工具棚）、粉碎机旁黄线。
// 城市包装饰楼、行道树、天际线、街边可砸道具（Synty 模型）不在这里（楼与地块 / 道具那边按原版列表摆）。
// 坐标：x 东西，z 南北（北为 +z），原版 UrhoX 左手系（见 meshkit.ts 文件头）。主马路 z ∈ [-11, -2]。
import { Block, ModelNode, V3T, child, flattenParts, node, part } from './meshkit'
import { color } from './mat-spec'

const { abs } = Math

/** 原版写死的几何常量（Street.lua:13-15、20） */
export const STREET_SHED_POS: V3T = [9.6, 0, -9.0]
export const STREET_GRINDER_POS: V3T = [-9.0, 0, -4.6]
const ROAD_Z0 = -11.0, ROAD_Z1 = -2.0

/** ≈ Street.Build 的方块部分：名为 Street 的节点，子节点顺序同原版（装饰楼 / 树 / 天际线那些 Synty 节点除外），Shed 是板房子节点 */
export function buildStreet(): ModelNode {
  const root = node('Street')
  // 地面、马路、人行道
  const grass = color(0.40, 0.54, 0.29, 0.95)
  const dirt = color(0.46, 0.40, 0.32, 0.95)
  const asphalt = color(0.25, 0.26, 0.29, 0.9)
  const walk = color(0.71, 0.69, 0.65, 0.9)
  const curb = color(0.56, 0.55, 0.53, 0.85)
  const yellow = color(0.95, 0.76, 0.15, 0.7)
  const white = color(0.92, 0.92, 0.90, 0.7)
  const pad = color(0.52, 0.50, 0.47, 0.9)
  const planter = color(0.58, 0.54, 0.48, 0.85)
  const soil = color(0.32, 0.25, 0.18, 0.95)
  /** 地面板：中心 (cx, cz)，尺寸 sx × sz，顶面高 top，厚 0.1，不投影 */
  const slab = (cx: number, cz: number, sx: number, sz: number, top: number, mat: typeof grass) => {
    const p = part(root, 'Box', [cx, top - 0.05, cz], [sx, 0.1, sz], mat)
    p.castShadows = false
    return p
  }

  slab(0, 0, 280, 280, -0.03, grass)
  // 东西主干道
  slab(0, (ROAD_Z0 + ROAD_Z1) * 0.5, 190, ROAD_Z1 - ROAD_Z0, 0.0, asphalt)
  slab(0, -0.7, 190, 2.6, 0.05, walk)
  slab(0, -12.3, 190, 2.6, 0.05, walk)
  slab(0, -2.0, 190, 0.22, 0.09, curb)
  slab(0, -11.0, 190, 0.22, 0.09, curb)

  // 东西两端南北向十字支路（x = ±27.5）与后街次干道
  for (const rx of [-27.5, 27.5]) {
    slab(rx, 4.0, 8.0, 130, 0.002, asphalt)
    slab(rx - 5.1, 4.0, 2.2, 130, 0.045, walk)
    slab(rx + 5.1, 4.0, 2.2, 130, 0.045, walk)
    slab(rx - 4.0, 4.0, 0.2, 130, 0.085, curb)
    slab(rx + 4.0, 4.0, 0.2, 130, 0.085, curb)
    slab(rx, 32.0, 0.16, 62.0, 0.014, yellow)
    slab(rx, -37.0, 0.16, 48.0, 0.014, yellow)
    // 支路斑马线（主街南北两口）
    for (const cz of [ROAD_Z1 + 1.8, ROAD_Z0 - 1.8]) {
      for (let k = -2; k <= 2; k++) slab(rx + k * 1.25, cz, 0.52, 2.2, 0.015, white)
    }
  }
  // 北侧工地后方次干道 & 南侧背后平行街道
  slab(0, 29.0, 190, 7.2, 0.0, asphalt)
  slab(0, 24.4, 190, 2.0, 0.04, walk)
  slab(0, 33.6, 190, 2.0, 0.04, walk)
  slab(0, 29.0, 190, 0.16, 0.012, yellow)

  slab(0, -35.0, 190, 7.2, 0.0, asphalt)
  slab(0, -35.0, 190, 0.16, 0.012, yellow)

  slab(0, 9.5, 45, 17.8, -0.01, dirt)
  slab(0, 9.0, 26, 15.2, 0.0, pad) // 工地地坪
  // 主干道车道线：中间黄色虚线、两侧白实线、斑马线、路边停车位框
  for (let x = -88; x <= 88; x += 4) {
    if (abs(x - 27.5) > 5 && abs(x + 27.5) > 5) slab(x, -6.5, 2.2, 0.16, 0.012, yellow)
  }
  slab(0, -2.5, 190, 0.12, 0.012, white)
  slab(0, -10.5, 190, 0.12, 0.012, white)
  for (const cx of [-19.5, 19.5]) {
    for (let k = 0; k <= 7; k++) slab(cx, -10.0 + k * 1.1, 2.6, 0.55, 0.013, white)
  }
  // 南侧路边停车位标线
  for (const px of [-14.0, -3.2, 5.6, 19.0]) {
    slab(px, -8.35, 5.2, 0.1, 0.013, white)
    slab(px - 2.6, -9.4, 0.1, 2.1, 0.013, white)
    slab(px + 2.6, -9.4, 0.1, 2.1, 0.013, white)
  }

  // 工地围挡（蓝色彩钢板 + 顶部警示带 + 立柱）：地块背面，投影
  const blue = color(0.20, 0.42, 0.72, 0.6)
  const stripe = color(0.92, 0.84, 0.18, 0.6)
  const pillar = color(0.32, 0.34, 0.38, 0.7)
  for (let x = -21.25; x <= 21.25; x += 2.5) {
    part(root, 'Box', [x, 1.1, 17.4], [2.46, 2.2, 0.06], blue)
    part(root, 'Box', [x, 2.26, 17.4], [2.46, 0.14, 0.08], stripe)
    part(root, 'Box', [x - 1.24, 1.18, 17.4], [0.1, 2.36, 0.1], pillar)
  }

  // 街角花坛与树池
  for (const pt of [[-24, -12.6], [-11.5, -12.6], [12, -12.6], [25.5, -12.7], [-22.2, 0.2], [22.2, 0.2]]) {
    slab(pt[0], pt[1], 1.7, 1.7, 0.16, planter)
    slab(pt[0], pt[1], 1.4, 1.4, 0.18, soil)
  }

  // 工地板房（升级站点）
  const shed = child(root, 'Shed', [STREET_SHED_POS[0], STREET_SHED_POS[1], STREET_SHED_POS[2]])
  const shedWall = color(0.86, 0.88, 0.90, 0.6)
  const roof = color(0.22, 0.45, 0.78, 0.6)
  const door = color(0.35, 0.37, 0.40, 0.5)
  const win = color(0.55, 0.75, 0.90, 0.15, 0.2)
  part(shed, 'Box', [0, 1.2, 0], [4.0, 2.4, 2.4], shedWall)
  part(shed, 'Box', [0, 2.5, 0], [4.2, 0.2, 2.6], roof)
  part(shed, 'Box', [1.1, 1.0, 1.21], [0.8, 2.0, 0.04], door)
  part(shed, 'Box', [-0.8, 1.5, 1.21], [1.4, 0.8, 0.04], win)
  part(shed, 'Box', [0, 2.85, 1.25], [2.6, 0.5, 0.06], color(0.95, 0.75, 0.15, 0.6))
  // 粉碎机旁的黄线（原版 2bf27d7 放进子节点 GrinderLine：爬塔里整个藏起来，合同里照常显示）
  const line = child(root, 'GrinderLine', [0, 0, 0])
  part(line, 'Box', [STREET_GRINDER_POS[0] + 2.6, 0.015, STREET_GRINDER_POS[2]], [0.12, 0.01, 4.0], yellow)
  return root
}

/** 街道方块的世界坐标列表（中心、尺寸、旋转四元数、材质、投影） */
export function streetBlocks(): Block[] {
  return flattenParts(buildStreet())
}
