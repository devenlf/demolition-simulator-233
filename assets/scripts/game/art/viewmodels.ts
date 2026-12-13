// 第一人称手持工具的程序模型 ≈ 原版 Game/Tools.lua 的 palette() 与 18 个 build*（建模部分；出手节奏与姿态在 ../tools.ts）。
// 每个 build* 返回一棵 ModelNode 树，节点名字和原版一致，渲染层按名字找子部件做动画（对应 tools.ts 的 ViewPose，
// 每帧用文件末尾的 poseViewModel 摆，规则见那里）：
//   spin      电锤钻头 / 切割机锯片 / 脉冲钻钻矛（钻头建模时沿 +Y，靠 (90,0,0) 转到朝前）
//   rotor     吸渣器前口风扇 / 蓝焰炮加速环
//   midRotor  中 / 高级吸渣器中段涡轮
//   jawR/jawL 液压剪双刃
//   arm       挖掘机 / 长臂机动臂
//   boom      铁球吊车桁架吊臂；其下 pendulum 摆锤（枢轴在滑轮中心）
//   muzzle    吸口 / 炮口（空节点，只有位置：特效起点、Tools.MuzzleWorldPos）
// 层级：相机 → ViewModel 根（等比微缩 pose.scale）→ 工具节点（pose 位置 / 旋转；大锤 0.72、撬棍 0.78 缩放）→ Body 网格 + 子部件。
// 坐标沿用原版 UrhoX 左手系（见 meshkit.ts 文件头的换算说明）。所有网格节点原版都不投影（Tools.Init 里统一关掉）。
import { Builder, ModelNode, child, euler, findChild, meshChild, node, v3, Vec3, Quat } from './meshkit'
import type { ViewPose } from '../tools'
import { MatSpec, color, alpha, unlit } from './mat-spec'

const { sin, cos, min, PI: pi } = Math
const rad = (d: number) => d * pi / 180
const deg = (r: number) => r * 180 / pi

/** 统一 PBR 工业材质板（≈ Tools.lua palette()，所有工具风格一致） */
export function palette() {
  return {
    glove: color(0.88, 0.56, 0.12, 0.72, 0.02),     // 工程牛皮黄
    glovePad: color(0.68, 0.40, 0.08, 0.82, 0.0),   // 掌心耐磨皮
    knuckle: color(0.18, 0.19, 0.21, 0.58, 0.12),   // 防护指节甲
    sleeve: color(0.18, 0.32, 0.56, 0.85, 0.0),     // 藏青工装袖
    hiVis: color(0.95, 0.86, 0.14, 0.42, 0.05),     // 高亮反光条
    wood: color(0.64, 0.42, 0.21, 0.58, 0.0),       // 核桃木柄
    woodDark: color(0.46, 0.28, 0.13, 0.65, 0.0),   // 深色木纹收口
    rubber: color(0.11, 0.12, 0.13, 0.88, 0.0),     // 哑光防滑胶
    darkSteel: color(0.20, 0.22, 0.25, 0.42, 0.80), // 锻打黑钢
    gunmetal: color(0.14, 0.17, 0.21, 0.34, 0.82),  // 枪灰工业装甲
    steel: color(0.46, 0.49, 0.54, 0.30, 0.88),     // 工业拉丝钢
    titanium: color(0.68, 0.74, 0.80, 0.26, 0.88),  // 钛银合金
    titanWhite: color(0.90, 0.93, 0.97, 0.26, 0.25), // 钛白装甲漆
    chrome: color(0.80, 0.83, 0.86, 0.16, 0.96),    // 液压镀铬杆
    brass: color(0.82, 0.64, 0.22, 0.28, 0.88),     // 黄铜接头
    gold: color(0.94, 0.74, 0.20, 0.24, 0.90),      // 暗金合金
    catYellow: color(0.95, 0.66, 0.06, 0.36, 0.18), // 工程机械黄
    catOrange: color(0.92, 0.40, 0.06, 0.38, 0.15), // 安全橙漆
    crimson: color(0.78, 0.12, 0.10, 0.38, 0.28),   // 工程红漆
    teal: color(0.08, 0.46, 0.66, 0.36, 0.18),      // 电锤 / 吸渣炮蓝绿
    iron: color(0.17, 0.18, 0.20, 0.48, 0.76),      // 铸铁
    glass: alpha(0.70, 0.86, 0.96, 0.22),           // 驾驶室风挡玻璃
    ledGreen: unlit(0.22, 0.98, 0.42),
    ledRed: unlit(1.00, 0.18, 0.14),
    ledAmber: unlit(1.00, 0.74, 0.12),
    ledWhite: unlit(0.96, 0.98, 1.00),
    ledCyan: unlit(0.28, 0.95, 1.00),               // 气旋青蓝核心
    ledPale: unlit(0.76, 0.96, 1.00),               // 浅青柔光
    ledViolet: unlit(0.68, 0.42, 1.00),             // 黑洞电浆紫
    screenBg: color(0.07, 0.12, 0.15, 0.25, 0.1),
  }
}
export type Palette = ReturnType<typeof palette>

/** 在 mb 上雕刻一只紧握的劳保手套（pos 手心中心，rot 朝向，s 等比缩放；爬塔武器模型 tower-weapon-model.ts 也用） */
export function addGripHand(mb: Builder, P: Palette, pos: Vec3, rot: Quat | null, s?: number) {
  s = s ?? 1.0
  const p = (x: number, y: number, z: number) => {
    const v = v3(x * s, y * s, z * s)
    return pos.add(rot ? rot.rotate(v) : v)
  }
  const q = (rx: number, ry: number, rz: number) => {
    const lq = euler(rx, ry, rz)
    return rot ? rot.mul(lq) : lq
  }
  mb.chamferBox(P.glove, p(0, 0, -0.005), v3(0.092 * s, 0.082 * s, 0.095 * s), 0.015 * s, rot)
  mb.chamferBox(P.glovePad, p(0, -0.02, 0.01), v3(0.086 * s, 0.045 * s, 0.072 * s), 0.010 * s, rot)
  mb.chamferBox(P.rubber, p(0, 0, -0.062), v3(0.098 * s, 0.088 * s, 0.032 * s), 0.010 * s, rot)
  for (let i = 0; i <= 3; i++) {
    const fy = (-0.028 + i * 0.019) * s
    mb.chamferBox(P.glove, p(0.015, fy / s, 0.050), v3(0.068 * s, 0.017 * s, 0.036 * s), 0.004 * s, q(0, -10, 0))
    mb.chamferBox(P.knuckle, p(0.040, fy / s, 0.036), v3(0.020 * s, 0.015 * s, 0.022 * s), 0.003 * s, rot)
  }
  mb.chamferBox(P.glovePad, p(-0.044, 0.022, 0.026), v3(0.034 * s, 0.034 * s, 0.062 * s), 0.008 * s, q(15, 22, 0))
}

/** 多边形发光 / 金属圆环（沿 Z 轴，中心 pos，半径 R，管径 tr，segs 段默认 14） */
function addRing(mb: Builder, mat: MatSpec, pos: Vec3, R: number, tr: number, segs?: number) {
  segs = segs ?? 14
  for (let i = 0; i <= segs - 1; i++) {
    const a0 = (i / segs) * pi * 2.0
    const a1 = ((i + 1) / segs) * pi * 2.0
    const p0 = pos.add(v3(cos(a0) * R, sin(a0) * R, 0))
    const p1 = pos.add(v3(cos(a1) * R, sin(a1) * R, 0))
    mb.tube(mat, p0, p1, tr, tr, 6)
  }
}

// ---------------------------------------------------------------------------- 1. 劳保手套
function buildFist(parent: ModelNode, P: Palette) {
  const n = child(parent, 'fist')
  const mb = new Builder()
  mb.prism(P.sleeve, v3(0, -0.006, -0.26), 0.068, 0.060, 0.28, 10, euler(90, 0, 0))
  mb.prism(P.hiVis,  v3(0, -0.006, -0.155), 0.064, 0.063, 0.022, 10, euler(90, 0, 0))
  mb.prism(P.hiVis,  v3(0, -0.006, -0.195), 0.066, 0.065, 0.016, 10, euler(90, 0, 0))
  mb.chamferBox(P.glovePad, v3(0, -0.003, -0.095), v3(0.118, 0.098, 0.068), 0.016)
  mb.chamferBox(P.rubber,   v3(0,  0.044, -0.096), v3(0.092, 0.018, 0.036), 0.004)
  mb.box(P.chrome,          v3(0.042, 0.046, -0.096), v3(0.016, 0.020, 0.028))
  mb.chamferBox(P.glove,    v3(0, 0.004, 0.004),  v3(0.116, 0.088, 0.120), 0.020)
  mb.chamferBox(P.glovePad, v3(0, -0.032, 0.010), v3(0.104, 0.032, 0.100), 0.010)
  for (let i = 0; i <= 3; i++) {
    const fx = -0.039 + i * 0.026
    mb.chamferBox(P.glove,    v3(fx,  0.024, 0.072), v3(0.024, 0.048, 0.044), 0.006, euler(12, 0, 0))
    mb.chamferBox(P.glovePad, v3(fx, -0.014, 0.074), v3(0.023, 0.034, 0.034), 0.005, euler(-20, 0, 0))
    mb.chamferBox(P.knuckle,  v3(fx,  0.044, 0.056), v3(0.022, 0.018, 0.028), 0.005)
  }
  mb.chamferBox(P.glove,    v3(-0.062, -0.008, 0.028), v3(0.036, 0.042, 0.068), 0.010, euler(10, 18, -12))
  mb.chamferBox(P.glovePad, v3(-0.036, -0.022, 0.076), v3(0.052, 0.030, 0.032), 0.008, euler(0, -18, 0))
  meshChild(n, 'Body', mb, false)
  return n
}

// ---------------------------------------------------------------------------- 2. 羊角锤
function buildHammer(parent: ModelNode, P: Palette) {
  const n = child(parent, 'hammer')
  const mb = new Builder()
  mb.prism(P.wood,     v3(0, 0.21, 0),  0.017, 0.014, 0.26, 8)
  mb.prism(P.rubber,   v3(0, 0.02, 0),  0.021, 0.019, 0.14, 8)
  for (let k = -2; k <= 2; k++) {
    mb.prism(P.darkSteel, v3(0, 0.02 + k * 0.024, 0), 0.022, 0.022, 0.005, 8)
  }
  mb.prism(P.catYellow, v3(0, -0.054, 0), 0.018, 0.021, 0.016, 8)
  mb.prism(P.darkSteel, v3(0, 0.325, 0), 0.018, 0.022, 0.040, 8)
  mb.chamferBox(P.darkSteel, v3(0, 0.362, 0.015), v3(0.046, 0.052, 0.095), 0.009)
  mb.prism(P.steel,  v3(0, 0.362, 0.082), 0.020, 0.027, 0.044, 8, euler(90, 0, 0))
  mb.prism(P.chrome, v3(0, 0.362, 0.112), 0.031, 0.029, 0.020, 8, euler(90, 0, 0))
  const clawPts = [
    [0.00,  0.022], [-0.045,  0.020], [-0.088,  0.004],
    [-0.118, -0.026], [-0.106, -0.034], [-0.068, -0.012],
    [-0.030, -0.004], [ 0.00, -0.014],
  ]
  mb.extrude2D(P.steel, clawPts, 0.015, v3(-0.014, 0.365, -0.028), euler(0, 90, 0))
  mb.extrude2D(P.steel, clawPts, 0.015, v3( 0.014, 0.365, -0.028), euler(0, 90, 0))
  addGripHand(mb, P, v3(0, 0.02, 0), euler(0, 0, 0), 0.92)
  meshChild(n, 'Body', mb, false)
  return n
}

// ---------------------------------------------------------------------------- 3. 大锤
function buildSledge(parent: ModelNode, P: Palette) {
  const n = child(parent, 'sledge')
  const mb = new Builder()
  mb.prism(P.wood,      v3(0, 0.34, 0), 0.022, 0.020, 0.72, 8)
  mb.prism(P.rubber,    v3(0, 0.04, 0), 0.025, 0.024, 0.18, 8)
  mb.prism(P.rubber,    v3(0, 0.30, 0), 0.024, 0.024, 0.13, 8)
  mb.prism(P.catYellow, v3(0, 0.56, 0), 0.026, 0.028, 0.09, 8)
  mb.prism(P.rubber,    v3(0, 0.56, 0), 0.0285, 0.0285, 0.022, 8)
  mb.prism(P.darkSteel, v3(0, 0.62, 0), 0.032, 0.036, 0.04, 8)
  mb.chamferBox(P.darkSteel, v3(0, 0.695, 0), v3(0.118, 0.118, 0.255), 0.024)
  mb.chamferBox(P.crimson,   v3(0, 0.695, 0), v3(0.123, 0.123, 0.056), 0.024)
  mb.prism(P.steel,  v3(0, 0.695,  0.142), 0.054, 0.046, 0.032, 8, euler(90, 0, 0))
  mb.prism(P.steel,  v3(0, 0.695, -0.142), 0.054, 0.046, 0.032, 8, euler(-90, 0, 0))
  mb.prism(P.chrome, v3(0, 0.695,  0.159), 0.045, 0.042, 0.008, 8, euler(90, 0, 0))
  mb.prism(P.chrome, v3(0, 0.695, -0.159), 0.045, 0.042, 0.008, 8, euler(-90, 0, 0))
  mb.chamferBox(P.chrome, v3(0, 0.758, 0), v3(0.034, 0.014, 0.050), 0.004)
  addGripHand(mb, P, v3(0, 0.04, 0), null, 1.0)
  addGripHand(mb, P, v3(0, 0.30, 0), euler(0, 180, 0), 1.0)
  meshChild(n, 'Body', mb, false)
  return n
}

// ---------------------------------------------------------------------------- 4. 撬棍
function buildCrowbar(parent: ModelNode, P: Palette) {
  const n = child(parent, 'crowbar')
  n.scale = [0.78, 0.78, 0.78]
  const mb = new Builder()
  mb.prism(P.crimson, v3(0, 0.22, 0), 0.016, 0.016, 0.54, 6)
  mb.prism(P.rubber,  v3(0, 0.04, 0), 0.022, 0.022, 0.17, 8)
  for (let k = -3; k <= 3; k++) {
    mb.prism(P.darkSteel, v3(0, 0.04 + k * 0.022, 0), 0.0235, 0.0235, 0.005, 8)
  }
  mb.taperBox(P.chrome, v3(0, -0.075, -0.014), 0.042, 0.006, 0.028, 0.022, 0.075, euler(-20, 0, 0))
  const g0 = v3(0, 0.48, 0)
  const g1 = v3(0, 0.54, 0.024)
  const g2 = v3(0, 0.575, 0.076)
  const g3 = v3(0, 0.552, 0.128)
  mb.tube(P.crimson, g0, g1, 0.016, 0.015, 6)
  mb.tube(P.crimson, g1, g2, 0.015, 0.015, 6)
  mb.tube(P.steel,   g2, g3, 0.015, 0.013, 6)
  mb.taperBox(P.chrome, v3(-0.015, 0.525, 0.148), 0.013, 0.005, 0.016, 0.014, 0.055, euler(52, 0, 0))
  mb.taperBox(P.chrome, v3( 0.015, 0.525, 0.148), 0.013, 0.005, 0.016, 0.014, 0.055, euler(52, 0, 0))
  addGripHand(mb, P, v3(0, 0.03, 0), null, 0.94)
  meshChild(n, 'Body', mb, false)
  return n
}

// ---------------------------------------------------------------------------- 5. 电锤
function buildDrill(parent: ModelNode, P: Palette) {
  const n = child(parent, 'drill')
  const mb = new Builder()
  mb.chamferBox(P.teal,      v3(0, 0.010, -0.01),  v3(0.096, 0.108, 0.235), 0.018)
  mb.chamferBox(P.rubber,    v3(0, 0.010, -0.115), v3(0.088, 0.098, 0.040), 0.014)
  mb.chamferBox(P.darkSteel, v3(0, 0.016,  0.095), v3(0.082, 0.088, 0.068), 0.014)
  for (let k = 0; k <= 3; k++) {
    const z = -0.085 + k * 0.022
    mb.box(P.rubber, v3( 0.049, 0.016, z), v3(0.006, 0.048, 0.010))
    mb.box(P.rubber, v3(-0.049, 0.016, z), v3(0.006, 0.048, 0.010))
  }
  mb.prism(P.crimson,   v3(-0.052, 0.020, 0.065), 0.016, 0.014, 0.012, 8, euler(0, 0, 90))
  mb.chamferBox(P.rubber, v3(0, -0.042, 0.102), v3(0.032, 0.024, 0.024), 0.005)
  mb.sphere(P.ledWhite, v3(0, -0.042, 0.115), 0.009, 4, 8)
  mb.chamferBox(P.rubber,  v3(0, -0.105, -0.068), v3(0.050, 0.155, 0.058), 0.010, euler(12, 0, 0))
  mb.chamferBox(P.crimson, v3(0, -0.068, -0.025), v3(0.022, 0.038, 0.032), 0.005, euler(18, 0, 0))
  mb.chamferBox(P.rubber,  v3(0, -0.195, -0.055), v3(0.086, 0.054, 0.118), 0.010)
  mb.box(P.catYellow,      v3(0, -0.172, -0.055), v3(0.088, 0.010, 0.112))
  for (let k = -1; k <= 1; k++) {
    mb.box(P.ledGreen, v3(k * 0.014, -0.195, 0.005), v3(0.008, 0.008, 0.004))
  }
  mb.prism(P.darkSteel, v3(0, 0.016, 0.138), 0.044, 0.044, 0.024, 10, euler(90, 0, 0))
  mb.prism(P.rubber,    v3(-0.085, -0.018, 0.138), 0.016, 0.014, 0.115, 8, euler(0, 0, 72))
  mb.tube(P.chrome, v3(-0.044, 0.040, 0.11), v3(-0.044, 0.040, 0.27), 0.004, 0.004, 6)
  mb.prism(P.darkSteel, v3(0, 0.016, 0.172), 0.032, 0.026, 0.056, 10, euler(90, 0, 0))
  mb.prism(P.chrome,    v3(0, 0.016, 0.205), 0.020, 0.016, 0.018, 8, euler(90, 0, 0))
  addGripHand(mb, P, v3(0, -0.115, -0.068), euler(12, 0, 0), 0.88)
  meshChild(n, 'Body', mb, false)

  const spinNode = child(n, 'spin')
  spinNode.position = [0, 0.016, 0.295]
  const sb = new Builder()
  sb.prism(P.steel, v3(0, 0, 0), 0.011, 0.011, 0.19, 8)
  for (let k = 0; k <= 5; k++) {
    const y = -0.065 + k * 0.026
    sb.prism(P.chrome, v3(0, y, 0), 0.0155, 0.012, 0.012, 6, euler(12, k * 45, 0))
  }
  sb.prism(P.chrome, v3(0, 0.105, 0), 0.014, 0.002, 0.028, 4)
  meshChild(spinNode, 'Bit', sb, false)
  return n
}

// ---------------------------------------------------------------------------- 6. 风镐
function buildJackhammer(parent: ModelNode, P: Palette) {
  const n = child(parent, 'jackhammer')
  const mb = new Builder()
  mb.prism(P.catYellow, v3(0, 0.02, 0), 0.072, 0.068, 0.36, 10)
  for (let k = -2; k <= 2; k++) {
    mb.prism(P.darkSteel, v3(0, 0.02 + k * 0.065, 0), 0.076, 0.076, 0.014, 10)
  }
  mb.prism(P.darkSteel, v3(0, 0.215, 0), 0.078, 0.064, 0.050, 10)
  for (const sx of [-0.095, 0.095]) {
    mb.tube(P.chrome, v3(sx, -0.15, 0), v3(sx, 0.22, 0), 0.011, 0.011, 8)
    for (let k = 0; k <= 4; k++) {
      mb.prism(P.darkSteel, v3(sx, 0.06 + k * 0.032, 0), 0.020, 0.020, 0.011, 8)
    }
  }
  mb.chamferBox(P.darkSteel, v3(0.088, 0.04, -0.02), v3(0.054, 0.145, 0.068), 0.010)
  mb.prism(P.brass, v3(0.115, 0.13, -0.02), 0.016, 0.014, 0.036, 6, euler(0, 0, -90))
  mb.tube(P.rubber, v3(0.132, 0.13, -0.02), v3(0.165, 0.04, -0.07), 0.014, 0.013, 8)
  mb.tube(P.darkSteel, v3(-0.22, 0.255, 0), v3(0.22, 0.255, 0), 0.018, 0.018, 8)
  mb.tube(P.rubber,    v3(-0.23, 0.255, 0), v3(-0.11, 0.255, 0), 0.024, 0.024, 8)
  mb.tube(P.rubber,    v3( 0.11, 0.255, 0), v3( 0.23, 0.255, 0), 0.024, 0.024, 8)
  mb.box(P.crimson,    v3(0.155, 0.225, 0), v3(0.095, 0.014, 0.020), euler(0, 0, -10))
  addGripHand(mb, P, v3(-0.175, 0.255, 0), euler(0, 0, 90), 0.85)
  addGripHand(mb, P, v3( 0.175, 0.255, 0), euler(0, 0, -90), 0.85)
  mb.prism(P.darkSteel, v3(0, -0.195, 0), 0.056, 0.042, 0.075, 8)
  mb.chamferBox(P.crimson, v3(0, -0.215, 0.048), v3(0.056, 0.024, 0.030), 0.005)
  mb.prism(P.steel,  v3(0, -0.345, 0), 0.021, 0.021, 0.25, 6)
  mb.prism(P.chrome, v3(0, -0.505, 0), 0.003, 0.022, 0.085, 6)
  meshChild(n, 'Body', mb, false)
  return n
}

// ---------------------------------------------------------------------------- 7. 切割机
function buildCutter(parent: ModelNode, P: Palette) {
  const n = child(parent, 'cutter')
  const mb = new Builder()
  mb.chamferBox(P.catOrange, v3(0, 0.005, -0.02), v3(0.088, 0.086, 0.225), 0.018)
  mb.chamferBox(P.steel,     v3(0, -0.010, 0.118), v3(0.078, 0.074, 0.078), 0.015)
  for (let k = 0; k <= 3; k++) {
    mb.box(P.rubber, v3( 0.045, 0.008, -0.09 + k * 0.022), v3(0.005, 0.042, 0.010))
    mb.box(P.rubber, v3(-0.045, 0.008, -0.09 + k * 0.022), v3(0.005, 0.042, 0.010))
  }
  mb.chamferBox(P.rubber,  v3(0, 0.015, -0.175), v3(0.052, 0.056, 0.115), 0.010)
  mb.chamferBox(P.crimson, v3(0, -0.014, -0.155), v3(0.026, 0.020, 0.055), 0.004)
  mb.prism(P.rubber, v3(-0.092, 0.00, 0.095), 0.016, 0.014, 0.115, 8, euler(0, 0, 82))
  mb.prism(P.crimson, v3(0, 0.032, 0.120), 0.014, 0.014, 0.014, 8)
  for (let i = 0; i <= 7; i++) {
    const a0 = -0.15 + (i / 8) * (pi + 0.3)
    const a1 = -0.15 + ((i + 1) / 8) * (pi + 0.3)
    const am = (a0 + a1) * 0.5
    const r = 0.115
    const q = euler(0, -deg(am), 0)
    mb.box(P.darkSteel, v3(cos(am) * r, -0.052, 0.150 + sin(am) * r), v3(0.016, 0.036, 0.052), q)
  }
  mb.prism(P.darkSteel, v3(0, -0.038, 0.150), 0.112, 0.112, 0.010, 12)
  addGripHand(mb, P, v3(0, 0.005, -0.175), euler(90, 0, 0), 0.90)
  meshChild(n, 'Body', mb, false)

  const spinNode = child(n, 'spin')
  spinNode.position = [0, -0.068, 0.150]
  const sb = new Builder()
  sb.prism(P.steel,   v3(0, 0, 0), 0.102, 0.102, 0.007, 16)
  sb.prism(P.crimson, v3(0, 0, 0), 0.064, 0.064, 0.009, 12)
  sb.prism(P.chrome,  v3(0, 0, 0), 0.022, 0.022, 0.018, 6)
  for (let k = 0; k <= 11; k++) {
    const a = (k / 12) * pi * 2.0
    const q = euler(0, -deg(a), 0)
    sb.box(P.chrome, v3(cos(a) * 0.105, 0, sin(a) * 0.105), v3(0.016, 0.010, 0.022), q)
    if (k % 2 === 0) {
      sb.prism(P.darkSteel, v3(cos(a) * 0.078, 0, sin(a) * 0.078), 0.008, 0.008, 0.010, 6)
    }
  }
  meshChild(spinNode, 'Disc', sb, false)
  return n
}

// ---------------------------------------------------------------------------- 8. 液压剪（带实时咬合双刃动画）
function buildShears(parent: ModelNode, P: Palette) {
  const n = child(parent, 'shears')
  const mb = new Builder()
  mb.chamferBox(P.catYellow, v3(0, 0.0, -0.02),  v3(0.125, 0.118, 0.30), 0.020)
  mb.chamferBox(P.darkSteel, v3(0, 0.0,  0.148), v3(0.112, 0.102, 0.068), 0.015)
  mb.tube(P.darkSteel, v3(0, 0.06, -0.12), v3(0, 0.112, -0.09), 0.012, 0.012, 8)
  mb.tube(P.rubber,    v3(0, 0.112, -0.09), v3(0, 0.112, 0.07), 0.014, 0.014, 8)
  mb.tube(P.darkSteel, v3(0, 0.112, 0.07), v3(0, 0.06, 0.10), 0.012, 0.012, 8)
  for (const sx of [-0.070, 0.070]) {
    mb.tube(P.darkSteel, v3(sx, 0.0, -0.13), v3(sx, 0.0, 0.05), 0.016, 0.016, 8)
    mb.tube(P.chrome,    v3(sx, 0.0,  0.05), v3(sx, 0.0, 0.16), 0.010, 0.010, 8)
  }
  mb.prism(P.chrome,   v3(-0.068, 0.048, -0.04), 0.020, 0.020, 0.014, 10, euler(0, 0, 90))
  mb.prism(P.ledWhite, v3(-0.076, 0.048, -0.04), 0.015, 0.015, 0.004, 10, euler(0, 0, 90))
  for (const sx of [-0.028, 0.028]) {
    mb.prism(P.brass, v3(sx, -0.01, -0.185), 0.016, 0.014, 0.036, 6, euler(90, 0, 0))
    mb.tube(P.rubber, v3(sx, -0.01, -0.20), v3(sx * 1.6, -0.08, -0.32), 0.012, 0.011, 8)
  }
  mb.chamferBox(P.rubber, v3(0, -0.105, 0.01), v3(0.052, 0.105, 0.052), 0.010)
  mb.prism(P.chrome, v3(0, 0.012, 0.175), 0.022, 0.022, 0.118, 6)
  addGripHand(mb, P, v3(0, -0.105, 0.01), null, 0.88)
  meshChild(n, 'Body', mb, false)

  const makeJaw = (name: string, side: number) => {
    const jn = child(n, name)
    jn.position = [side * 0.026, 0.012, 0.175]
    const jb = new Builder()
    const pts = [
      [0.0, 0.0],
      [side * 0.042, 0.040],
      [side * 0.058, 0.115],
      [side * 0.034, 0.195],
      [side * 0.004, 0.235],
      [side * 0.016, 0.145],
      [side * 0.008, 0.055],
    ]
    jb.extrude2D(P.darkSteel, pts, 0.026, v3(0, 0, 0), euler(90, 0, 0))
    jb.tube(P.chrome, v3(side * 0.010, 0, 0.055), v3(side * 0.016, 0, 0.145), 0.008, 0.007, 6)
    jb.tube(P.chrome, v3(side * 0.016, 0, 0.145), v3(side * 0.004, 0, 0.230), 0.007, 0.004, 6)
    meshChild(jn, 'Blade', jb, false)
    return jn
  }
  makeJaw('jawR',  1)
  makeJaw('jawL', -1)
  return n
}

// ---------------------------------------------------------------------------- 共享：重型拆楼机装甲驾驶室
function addCabFrame(mb: Builder, P: Palette, withRockGuard: boolean) {
  mb.chamferBox(P.darkSteel, v3(-0.80, 1.00, 0.76), v3(0.082, 1.32, 0.088), 0.014, euler(0, 0, -4))
  mb.chamferBox(P.darkSteel, v3( 0.80, 1.00, 0.76), v3(0.082, 1.32, 0.088), 0.014, euler(0, 0,  4))
  mb.chamferBox(P.darkSteel, v3( 0.00, 1.66, 0.74), v3(1.66, 0.085, 0.18), 0.016)
  mb.box(P.catYellow,        v3( 0.00, 1.71, 0.73), v3(1.68, 0.032, 0.16))
  mb.chamferBox(P.catYellow, v3( 0.00, 0.48, 0.74), v3(1.68, 0.12, 0.34), 0.022)
  mb.chamferBox(P.darkSteel, v3( 0.00, 0.56, 0.70), v3(1.48, 0.07, 0.24), 0.014)
  mb.chamferBox(P.rubber,   v3(-0.36, 0.62, 0.68), v3(0.32, 0.15, 0.06), 0.010, euler(-28, 12, 0))
  mb.box(P.screenBg,        v3(-0.36, 0.62, 0.65), v3(0.27, 0.11, 0.01), euler(-28, 12, 0))
  mb.box(P.ledGreen,        v3(-0.42, 0.64, 0.64), v3(0.08, 0.018, 0.008), euler(-28, 12, 0))
  mb.box(P.ledAmber,        v3(-0.31, 0.61, 0.64), v3(0.09, 0.014, 0.008), euler(-28, 12, 0))
  for (const sx of [-0.46, 0.46]) {
    mb.prism(P.rubber,    v3(sx, 0.59, 0.54), 0.042, 0.026, 0.045, 8)
    mb.tube(P.darkSteel,  v3(sx, 0.60, 0.54), v3(sx * 0.96, 0.75, 0.56), 0.012, 0.012, 8)
    mb.prism(P.rubber,    v3(sx * 0.96, 0.77, 0.56), 0.022, 0.020, 0.075, 8)
    mb.sphere(P.crimson,  v3(sx * 0.96, 0.815, 0.56), 0.022, 5, 8)
  }
  if (withRockGuard) {
    for (let k = 0; k <= 2; k++) {
      mb.tube(P.darkSteel, v3(-0.76, 1.56 - k * 0.085, 0.79), v3(0.76, 1.56 - k * 0.085, 0.79), 0.010, 0.010, 6)
    }
    mb.prism(P.ledAmber, v3(-0.80, 1.77, 0.76), 0.038, 0.032, 0.068, 8)
  }
}

// ---------------------------------------------------------------------------- 9. 挖掘机
function buildExcavator(parent: ModelNode, P: Palette) {
  const n = child(parent, 'excavator')
  const cab = new Builder()
  addCabFrame(cab, P, false)
  meshChild(n, 'Cab', cab, false)

  const arm = child(n, 'arm')
  arm.position = [0.56, 0.74, 0.88]
  const ab = new Builder()
  ab.taperBox(P.catYellow, v3(0, 0.28, 0.95), 0.22, 0.24, 0.17, 0.19, 1.95, euler(78, 0, 0))
  for (let k = 0; k <= 3; k++) {
    const z = 0.45 + k * 0.28
    ab.box(P.rubber, v3(-0.105, 0.19 + k * 0.06, z), v3(0.012, 0.11, 0.10), euler(-12, 0, 0))
  }
  ab.tube(P.darkSteel, v3(0, 0.56, 0.25), v3(0, 0.64, 1.12), 0.056, 0.056, 10)
  ab.tube(P.chrome,    v3(0, 0.64, 1.12), v3(0, 0.46, 1.85), 0.036, 0.036, 10)
  ab.prism(P.chrome,   v3(0, 0.44, 1.88), 0.058, 0.058, 0.28, 10, euler(0, 0, 90))
  ab.taperBox(P.catYellow, v3(0, 0.02, 2.06), 0.13, 0.14, 0.18, 0.18, 0.98, euler(22, 0, 0))
  ab.tube(P.darkSteel, v3(0, 0.34, 1.72), v3(0, 0.04, 1.86), 0.042, 0.042, 8)
  ab.tube(P.chrome,    v3(0, 0.04, 1.86), v3(0, -0.34, 2.12), 0.026, 0.026, 8)
  ab.prism(P.chrome,   v3(0, -0.38, 2.22), 0.046, 0.046, 0.24, 8, euler(0, 0, 90))
  const cheekPts = [
    [-0.22,  0.18], [0.14,  0.18], [0.26,  0.04],
    [ 0.22, -0.20], [0.02, -0.28], [-0.24, -0.22],
    [-0.28, -0.02],
  ]
  ab.extrude2D(P.darkSteel, cheekPts, 0.044, v3(-0.26, -0.50, 2.34), euler(0, 90, 0))
  ab.extrude2D(P.darkSteel, cheekPts, 0.044, v3( 0.26, -0.50, 2.34), euler(0, 90, 0))
  ab.chamferBox(P.steel,     v3(0, -0.34, 2.16), v3(0.54, 0.34, 0.075), 0.014, euler(18, 0, 0))
  ab.chamferBox(P.steel,     v3(0, -0.66, 2.24), v3(0.54, 0.08, 0.38),  0.014, euler(10, 0, 0))
  ab.chamferBox(P.darkSteel, v3(0, -0.71, 2.42), v3(0.56, 0.065, 0.11), 0.010, euler(12, 0, 0))
  for (let k = -2; k <= 2; k++) {
    ab.taperBox(P.chrome, v3(k * 0.115, -0.76, 2.52), 0.056, 0.052, 0.026, 0.016, 0.16, euler(112, 0, 0))
  }
  meshChild(arm, 'Arm', ab, false)
  return n
}

// ---------------------------------------------------------------------------- 10. 长臂拆楼机
function buildLongarm(parent: ModelNode, P: Palette) {
  const n = child(parent, 'longarm')
  const cab = new Builder()
  addCabFrame(cab, P, true)
  meshChild(n, 'Cab', cab, false)

  const arm = child(n, 'arm')
  arm.position = [0.58, 0.78, 0.96]
  const ab = new Builder()
  ab.taperBox(P.catYellow, v3(0, 1.25, 1.50), 0.28, 0.28, 0.20, 0.20, 3.65, euler(48, 0, 0))
  for (let k = 0; k <= 4; k++) {
    const f = k / 4
    ab.box(P.rubber, v3(-0.135, 0.45 + f * 1.65, 0.62 + f * 1.85), v3(0.014, 0.14, 0.12), euler(-42, 0, 0))
  }
  ab.tube(P.darkSteel, v3(0, 0.28, 0.50), v3(0, 1.15, 1.18), 0.068, 0.068, 10)
  ab.tube(P.chrome,    v3(0, 1.15, 1.18), v3(0, 1.98, 1.86), 0.044, 0.044, 10)
  ab.tube(P.rubber,    v3(-0.15, 0.32, 0.45), v3(-0.13, 2.40, 2.72), 0.024, 0.024, 6)
  ab.prism(P.chrome,   v3(0, 2.46, 2.74), 0.072, 0.072, 0.34, 10, euler(0, 0, 90))
  ab.taperBox(P.catYellow, v3(0, 2.66, 3.45), 0.20, 0.20, 0.15, 0.15, 1.75, euler(80, 0, 0))
  ab.tube(P.darkSteel, v3(0, 2.86, 2.65), v3(0, 2.94, 3.42), 0.046, 0.046, 8)
  ab.tube(P.chrome,    v3(0, 2.94, 3.42), v3(0, 2.76, 4.18), 0.030, 0.030, 8)
  ab.prism(P.darkSteel, v3(0, 2.66, 4.22), 0.14, 0.13, 0.26, 10, euler(90, 0, 0))
  ab.chamferBox(P.catOrange, v3(0, 2.66, 4.42), v3(0.28, 0.26, 0.22), 0.028)
  const jawPts = [
    [0.0, 0.0], [0.16, 0.08], [0.22, 0.32],
    [0.12, 0.56], [0.01, 0.62], [0.06, 0.36], [0.04, 0.12],
  ]
  ab.extrude2D(P.darkSteel, jawPts, 0.16, v3( 0.06, 2.66, 4.48), euler(90, 0, 0))
  const jawPtsL = [
    [0.0, 0.0], [-0.16, 0.08], [-0.22, 0.32],
    [-0.12, 0.56], [-0.01, 0.62], [-0.06, 0.36], [-0.04, 0.12],
  ]
  ab.extrude2D(P.darkSteel, jawPtsL, 0.16, v3(-0.06, 2.66, 4.48), euler(90, 0, 0))
  for (let k = 0; k <= 2; k++) {
    const z = 4.66 + k * 0.14
    ab.prism(P.chrome, v3( 0.07, 2.66, z), 0.032, 0.006, 0.075, 4, euler(0, 0, 90))
    ab.prism(P.chrome, v3(-0.07, 2.66, z), 0.032, 0.006, 0.075, 4, euler(0, 0, -90))
  }
  meshChild(arm, 'Arm', ab, false)
  return n
}

// ---------------------------------------------------------------------------- 11. 铁球吊车（桁架吊臂稳住 + 铁球绕滑轮枢轴前后摆动砸墙）
function buildBall(parent: ModelNode, P: Palette) {
  const n = child(parent, 'ball')
  const cab = new Builder()
  addCabFrame(cab, P, false)
  meshChild(n, 'Cab', cab, false)

  // 上方黄色钢管桁架吊臂 + 顶部滑轮（稳在头顶，仅出球撞击时轻微回震）
  const boom = child(n, 'boom')
  boom.position = [0.0, 0.80, 1.15]
  const bb = new Builder()
  const b0L = v3(-0.42, 1.55, 0.25), b0R = v3(0.42, 1.55, 0.25)
  const t0L = v3(-0.34, 2.10, 0.25), t0R = v3(0.34, 2.10, 0.25)
  const b1L = v3(-0.22, 2.65, 2.38), b1R = v3(0.22, 2.65, 2.38)
  const t1L = v3(-0.18, 3.05, 2.38), t1R = v3(0.18, 3.05, 2.38)
  bb.tube(P.catYellow, b0L, b1L, 0.036, 0.028, 6)
  bb.tube(P.catYellow, b0R, b1R, 0.036, 0.028, 6)
  bb.tube(P.catYellow, t0L, t1L, 0.032, 0.026, 6)
  bb.tube(P.catYellow, t0R, t1R, 0.032, 0.026, 6)
  for (let k = 0; k <= 3; k++) {
    const f = k / 3
    const fn = min(1.0, (k + 1) / 3)
    const pBL = b0L.lerp(b1L, f), pBR = b0R.lerp(b1R, f)
    const pTL = t0L.lerp(t1L, f), pTR = t0R.lerp(t1R, f)
    bb.tube(P.catYellow, pBL, pBR, 0.020, 0.020, 6)
    bb.tube(P.catYellow, pTL, pTR, 0.020, 0.020, 6)
    bb.tube(P.catYellow, pBL, pTL, 0.020, 0.020, 6)
    bb.tube(P.catYellow, pBR, pTR, 0.020, 0.020, 6)
    if (k < 3) {
      bb.tube(P.darkSteel, pBL, t0L.lerp(t1L, fn), 0.015, 0.015, 6)
      bb.tube(P.darkSteel, pBR, t0R.lerp(t1R, fn), 0.015, 0.015, 6)
    }
  }
  // 顶部滑轮轮毂（枢轴点）
  const pivot = v3(0, 2.82, 2.40)
  bb.prism(P.darkSteel, pivot, 0.22, 0.22, 0.14, 12, euler(0, 0, 90))
  bb.prism(P.chrome,    pivot, 0.06, 0.06, 0.24, 8,  euler(0, 0, 90))
  meshChild(boom, 'BoomMesh', bb, false)

  // 摆锤节点：枢轴严格落在顶部滑轮中心，绕 X 轴前后摆荡砸墙（+角向后蓄力，-角向前砸墙）
  const pend = child(boom, 'pendulum')
  pend.position = pivot.toArray()
  const pb = new Builder()
  pb.tube(P.steel, v3(0, 0.0, 0), v3(0, -1.86, 0), 0.030, 0.030, 8)
  pb.chamferBox(P.darkSteel, v3(0, -1.90, 0), v3(0.14, 0.16, 0.14), 0.025)
  pb.prism(P.chrome, v3(0, -2.04, 0), 0.11, 0.14, 0.10, 8)
  pb.sphere(P.iron, v3(0, -2.54, 0), 0.50, 8, 14)
  pb.prism(P.darkSteel, v3(0, -2.54, 0), 0.525, 0.525, 0.11, 14)
  for (let k = 0; k <= 7; k++) {
    const a = (k / 8) * pi * 2.0
    pb.sphere(P.steel, v3(cos(a) * 0.52, -2.54, sin(a) * 0.52), 0.048, 4, 6)
  }
  meshChild(pend, 'PendulumMesh', pb, false)
  return n
}

// ---------------------------------------------------------------------------- 12. 炸药
function buildDynamite(parent: ModelNode, P: Palette) {
  const n = child(parent, 'dynamite')
  const mb = new Builder()
  const offs = [
    [-0.052, 0.00,  0.00], [0.00, 0.006, 0.00], [0.052, 0.00, 0.00],
    [-0.026, 0.003, 0.042], [0.026, 0.003, 0.042],
  ]
  for (const o of offs) {
    mb.prism(P.crimson,   v3(o[0], 0.065 + o[1], o[2]), 0.024, 0.024, 0.23, 10)
    mb.prism(P.woodDark,  v3(o[0], 0.184 + o[1], o[2]), 0.022, 0.017, 0.014, 10)
    mb.prism(P.woodDark,  v3(o[0], -0.052 + o[1], o[2]), 0.017, 0.022, 0.014, 10)
    mb.prism(P.brass,     v3(o[0], 0.194 + o[1], o[2]), 0.008, 0.007, 0.018, 6)
  }
  mb.chamferBox(P.rubber,    v3(0,  0.115, 0.018), v3(0.162, 0.028, 0.098), 0.006)
  mb.chamferBox(P.catYellow, v3(0,  0.115, 0.018), v3(0.165, 0.010, 0.100), 0.003)
  mb.chamferBox(P.rubber,    v3(0,  0.012, 0.018), v3(0.162, 0.028, 0.098), 0.006)
  mb.chamferBox(P.darkSteel, v3(0, 0.065, -0.036), v3(0.088, 0.068, 0.034), 0.007)
  mb.box(P.screenBg,         v3(-0.008, 0.068, -0.054), v3(0.054, 0.030, 0.005))
  mb.box(P.ledRed,           v3(-0.012, 0.068, -0.057), v3(0.034, 0.014, 0.004))
  mb.sphere(P.ledRed,        v3(0.028, 0.072, -0.054), 0.008, 4, 6)
  mb.tube(P.catYellow, v3(0.018, 0.100, -0.034), v3(0.026, 0.210, 0.015), 0.005, 0.005, 6)
  mb.tube(P.crimson,   v3(-0.018, 0.100, -0.034), v3(-0.026, 0.210, 0.025), 0.005, 0.005, 6)
  addGripHand(mb, P, v3(0, -0.040, 0.010), null, 0.96)
  meshChild(n, 'Body', mb, false)
  return n
}

// ---------------------------------------------------------------------------- 13. 初级远程吸渣器：便携吸渣机（参考《大海捞针》单筒轻型版）
function buildVacBasic(parent: ModelNode, P: Palette) {
  const n = child(parent, 'vac_basic')
  const mb = new Builder()
  // 工地安全橙 + 枪灰装甲单筒主风机匣
  mb.chamferBox(P.gunmetal,  v3(0, 0.0, 0.08), v3(0.14, 0.135, 0.28), 0.022)
  mb.prism(P.catOrange,      v3(0, 0.008, 0.10), 0.082, 0.082, 0.23, 12, euler(90, 0, 0))
  mb.prism(P.steel,          v3(0, 0.008, -0.03), 0.076, 0.068, 0.045, 12, euler(90, 0, 0))
  // 顶部提手与电量灯
  mb.tube(P.darkSteel, v3(0, 0.085, -0.02), v3(0, 0.118, 0.01), 0.012, 0.012, 8)
  mb.tube(P.rubber,    v3(0, 0.118,  0.01), v3(0, 0.118, 0.17), 0.014, 0.014, 8)
  mb.tube(P.darkSteel, v3(0, 0.118,  0.17), v3(0, 0.085, 0.20), 0.012, 0.012, 8)
  mb.sphere(P.ledGreen, v3(-0.048, 0.078, 0.04), 0.012, 5, 8)
  // 右侧单尘滤气旋筒 + 黄铜卡箍
  mb.prism(P.gunmetal,  v3(0.102, -0.036, 0.09), 0.038, 0.038, 0.22, 10, euler(90, 0, 0))
  mb.prism(P.brass,     v3(0.102, -0.036, 0.00), 0.042, 0.042, 0.018, 10, euler(90, 0, 0))
  mb.prism(P.brass,     v3(0.102, -0.036, 0.18), 0.042, 0.042, 0.018, 10, euler(90, 0, 0))
  // 单级扩口金属吸嘴 + 浅青发光吸口环 + 4 根加强筋
  mb.prism(P.darkSteel, v3(0, 0.008, 0.26), 0.072, 0.084, 0.11, 12, euler(90, 0, 0))
  mb.prism(P.steel,     v3(0, 0.008, 0.37), 0.084, 0.118, 0.12, 12, euler(90, 0, 0))
  mb.prism(P.rubber,    v3(0, 0.008, 0.365), 0.078, 0.102, 0.11, 12, euler(90, 0, 0))
  addRing(mb, P.catYellow, v3(0, 0.008, 0.425), 0.118, 0.012, 12)
  addRing(mb, P.ledPale,   v3(0, 0.008, 0.440), 0.122, 0.008, 12)
  for (let k = 0; k <= 3; k++) {
    const a = (k / 4) * pi * 2.0 + pi * 0.25
    mb.tube(P.titanium, v3(cos(a) * 0.082, 0.008 + sin(a) * 0.082, 0.29),
      v3(cos(a) * 0.114, 0.008 + sin(a) * 0.114, 0.42), 0.008, 0.008, 6)
  }
  // 后握把 + 护手 + 手套
  mb.chamferBox(P.rubber, v3(0, -0.105, -0.02), v3(0.046, 0.125, 0.050), 0.009, euler(-14, 0, 0))
  mb.chamferBox(P.darkSteel, v3(0, -0.085, 0.22), v3(0.044, 0.080, 0.042), 0.008, euler(12, 0, 0))
  addGripHand(mb, P, v3(0, -0.108, -0.02), euler(-14, 0, 0), 0.88)
  meshChild(n, 'Body', mb, false)

  // 4 叶高速旋转钢制风扇
  const rotor = child(n, 'rotor')
  rotor.position = [0, 0.008, 0.405]
  const rb = new Builder()
  rb.sphere(P.ledPale, v3(0, 0, 0.012), 0.024, 5, 8)
  rb.prism(P.brass,    v3(0, 0, 0), 0.030, 0.030, 0.024, 8, euler(90, 0, 0))
  for (let k = 0; k <= 3; k++) {
    const ang = k * 90
    const r = rad(ang)
    rb.box(P.titanium, v3(cos(r) * 0.058, sin(r) * 0.058, 0), v3(0.068, 0.020, 0.007), euler(24, 0, ang))
  }
  meshChild(rotor, 'Blades', rb, false)

  const muzzle = child(n, 'muzzle')
  muzzle.position = [0, 0.008, 0.46]
  return n
}

// ---------------------------------------------------------------------------- 14. 中级远程吸渣器：旋风涡轮吸渣炮（深度致敬《大海捞针》重型吸草机）
function buildVacMid(parent: ModelNode, P: Palette) {
  const n = child(parent, 'vac_mid')
  const mb = new Builder()
  // 1. 重型青蓝 + 枪灰主涡轮机匣 + 顶部提把 + 黄铜压力表 + 警示黄散热条
  mb.chamferBox(P.gunmetal, v3(0, 0.0, 0.08), v3(0.160, 0.150, 0.32), 0.024)
  mb.prism(P.teal,          v3(0, 0.008, 0.10), 0.092, 0.092, 0.26, 12, euler(90, 0, 0))
  mb.prism(P.titanium,      v3(0, 0.008, -0.04), 0.088, 0.080, 0.048, 12, euler(90, 0, 0))
  mb.tube(P.titanium, v3(0, 0.088, -0.04), v3(0, 0.122, -0.02), 0.013, 0.013, 8)
  mb.tube(P.gunmetal, v3(0, 0.122, -0.02), v3(0, 0.122,  0.16), 0.015, 0.015, 8)
  mb.tube(P.titanium, v3(0, 0.122,  0.16), v3(0, 0.088,  0.18), 0.013, 0.013, 8)
  mb.prism(P.brass,     v3(-0.052, 0.096, 0.06), 0.022, 0.022, 0.024, 10, euler(0, 0, 22))
  mb.sphere(P.ledCyan,  v3(-0.058, 0.110, 0.06), 0.012, 5, 8)
  for (let i = 0; i <= 2; i++) {
    mb.box(P.catYellow, v3(0, 0.082, -0.01 + i * 0.070), v3(0.112, 0.008, 0.022))
  }
  // 2. 两侧外置双旋风增压筒 + 黄铜箍环 + 青蓝发光负压窗
  for (const sx of [-0.116, 0.116]) {
    mb.prism(P.gunmetal, v3(sx, -0.040, 0.10), 0.041, 0.041, 0.28, 10, euler(90, 0, 0))
    mb.prism(P.teal,     v3(sx, -0.040, 0.10), 0.044, 0.044, 0.14, 10, euler(90, 0, 0))
    mb.prism(P.brass,    v3(sx, -0.040, -0.025), 0.046, 0.046, 0.024, 10, euler(90, 0, 0))
    mb.prism(P.brass,    v3(sx, -0.040,  0.225), 0.046, 0.046, 0.024, 10, euler(90, 0, 0))
    mb.box(P.ledCyan,    v3(sx * 1.33, -0.040, 0.10), v3(0.010, 0.020, 0.13))
  }
  // 3. 中段可视透明气旋加速舱（4 根外骨骼护栏撑杆 + 3 道发光气旋环）
  mb.prism(P.rubber,   v3(0, 0.010, 0.31), 0.036, 0.036, 0.15, 10, euler(90, 0, 0))
  mb.prism(P.titanium, v3(0, 0.010, 0.245), 0.086, 0.086, 0.032, 12, euler(90, 0, 0))
  for (let k = 0; k <= 3; k++) {
    const a = (k / 4) * pi * 2.0 + pi * 0.25
    mb.tube(P.gunmetal, v3(cos(a) * 0.090, 0.010 + sin(a) * 0.090, 0.245),
      v3(cos(a) * 0.090, 0.010 + sin(a) * 0.090, 0.385), 0.008, 0.008, 6)
  }
  addRing(mb, P.ledCyan, v3(0, 0.010, 0.280), 0.086, 0.007, 12)
  addRing(mb, P.ledCyan, v3(0, 0.010, 0.315), 0.090, 0.007, 12)
  addRing(mb, P.ledCyan, v3(0, 0.010, 0.350), 0.086, 0.007, 12)
  // 4. 多级渐扩涡轮集风罩（3 级厚重金属扩口环 + 6 根外骨骼导流翼 + 青白/琥珀双发光环）
  mb.prism(P.gunmetal, v3(0, 0.010, 0.405), 0.086, 0.092, 0.068, 12, euler(90, 0, 0))
  mb.prism(P.rubber,   v3(0, 0.010, 0.475), 0.082, 0.132, 0.145, 12, euler(90, 0, 0))
  addRing(mb, P.titanium, v3(0, 0.010, 0.440), 0.102, 0.016, 14)
  addRing(mb, P.teal,     v3(0, 0.010, 0.495), 0.128, 0.018, 14)
  addRing(mb, P.brass,    v3(0, 0.010, 0.548), 0.152, 0.016, 14)
  addRing(mb, P.ledAmber, v3(0, 0.010, 0.532), 0.144, 0.008, 14)
  addRing(mb, P.ledCyan,  v3(0, 0.010, 0.574), 0.162, 0.010, 14)
  for (let k = 0; k <= 5; k++) {
    const a = (k / 6) * pi * 2.0
    mb.tube(P.titanium, v3(cos(a) * 0.094, 0.010 + sin(a) * 0.094, 0.415),
      v3(cos(a) * 0.156, 0.010 + sin(a) * 0.156, 0.555), 0.010, 0.010, 6)
  }
  // 5. 握把与前护手
  mb.chamferBox(P.rubber,   v3(0, -0.105, -0.02), v3(0.046, 0.128, 0.050), 0.009, euler(-16, 0, 0))
  mb.chamferBox(P.gunmetal, v3(0, -0.095,  0.26), v3(0.048, 0.088, 0.044), 0.008, euler(12, 0, 0))
  addGripHand(mb, P, v3(0, -0.108, -0.02), euler(-16, 0, 0), 0.90)
  meshChild(n, 'Body', mb, false)

  // 中段高速旋转青白涡轮叶片
  const midRotor = child(n, 'midRotor')
  midRotor.position = [0, 0.010, 0.315]
  const mrb = new Builder()
  for (let k = 0; k <= 3; k++) {
    const ang = k * 90
    const r = rad(ang)
    mrb.box(P.ledCyan, v3(cos(r) * 0.052, sin(r) * 0.052, 0), v3(0.062, 0.014, 0.088), euler(0, 22, ang))
  }
  meshChild(midRotor, 'MidBlades', mrb, false)

  // 前进风口 6 叶高速涡轮风扇
  const rotor = child(n, 'rotor')
  rotor.position = [0, 0.010, 0.530]
  const rb = new Builder()
  rb.sphere(P.ledCyan, v3(0, 0, 0.016), 0.032, 5, 8)
  rb.prism(P.brass,    v3(0, 0, 0), 0.042, 0.042, 0.030, 10, euler(90, 0, 0))
  for (let k = 0; k <= 5; k++) {
    const ang = k * 60
    const r = rad(ang)
    rb.box(P.titanium, v3(cos(r) * 0.076, sin(r) * 0.076, 0), v3(0.088, 0.022, 0.008), euler(26, 0, ang))
  }
  meshChild(rotor, 'FrontBlades', rb, false)

  const muzzle = child(n, 'muzzle')
  muzzle.position = [0, 0.010, 0.59]
  return n
}

// ---------------------------------------------------------------------------- 15. 高级远程吸渣器：工业黑洞吸渣巨炮（钛白暗金四联增压终极形态）
function buildVacPro(parent: ModelNode, P: Palette) {
  const n = child(parent, 'vac_pro')
  const mb = new Builder()
  // 1. 钛白 + 暗金黑重型装甲主炮匣 + 顶部战备双护梁 + 全息能量表
  mb.chamferBox(P.titanWhite, v3(0, 0.006, 0.08), v3(0.178, 0.168, 0.34), 0.028)
  mb.chamferBox(P.gunmetal,   v3(0, 0.006, 0.08), v3(0.184, 0.075, 0.25), 0.015)
  mb.prism(P.gold,            v3(0, 0.008, -0.07), 0.095, 0.082, 0.052, 12, euler(90, 0, 0))
  mb.tube(P.gold,     v3(-0.04, 0.105, -0.04), v3(-0.04, 0.135, 0.18), 0.012, 0.012, 6)
  mb.tube(P.gold,     v3( 0.04, 0.105, -0.04), v3( 0.04, 0.135, 0.18), 0.012, 0.012, 6)
  mb.box(P.gunmetal,  v3(0, 0.135, 0.07), v3(0.10, 0.022, 0.06))
  mb.box(P.ledViolet, v3(0, 0.148, 0.07), v3(0.064, 0.008, 0.036))
  // 2. 四联星形外置真空/磁暴增压罐（45° 四方位，暗金箍环 + 紫蓝电浆发光窗）
  for (let k = 0; k <= 3; k++) {
    const a = (k / 4) * pi * 2.0 + pi * 0.25
    const cx = cos(a) * 0.128, cy = 0.006 + sin(a) * 0.128
    mb.prism(P.gunmetal,  v3(cx, cy, 0.11), 0.038, 0.038, 0.30, 10, euler(90, 0, 0))
    mb.prism(P.gold,      v3(cx, cy, -0.02), 0.043, 0.043, 0.022, 10, euler(90, 0, 0))
    mb.prism(P.gold,      v3(cx, cy,  0.24), 0.043, 0.043, 0.022, 10, euler(90, 0, 0))
    const glowM = (k % 2 === 0) ? P.ledViolet : P.ledCyan
    mb.prism(glowM, v3(cx * 1.16, cy * 1.14, 0.11), 0.012, 0.012, 0.16, 6, euler(90, 0, 0))
  }
  // 3. 强磁黑洞加速舱（4 根金钛护杆 + 紫蓝双色能量环）
  mb.prism(P.rubber, v3(0, 0.008, 0.34), 0.040, 0.040, 0.17, 10, euler(90, 0, 0))
  mb.prism(P.gold,   v3(0, 0.008, 0.265), 0.098, 0.098, 0.032, 12, euler(90, 0, 0))
  for (let k = 0; k <= 3; k++) {
    const a = (k / 4) * pi * 2.0
    mb.tube(P.gold, v3(cos(a) * 0.104, 0.008 + sin(a) * 0.104, 0.265),
      v3(cos(a) * 0.104, 0.008 + sin(a) * 0.104, 0.425), 0.009, 0.009, 6)
  }
  addRing(mb, P.ledViolet, v3(0, 0.008, 0.305), 0.098, 0.009, 14)
  addRing(mb, P.ledCyan,   v3(0, 0.008, 0.345), 0.104, 0.009, 14)
  addRing(mb, P.ledViolet, v3(0, 0.008, 0.385), 0.098, 0.009, 14)
  // 4. 超宽八角电磁聚能喇叭口 + 8 根金钛外骨骼导流翼 + 紫金/冰蓝双色引力环
  mb.prism(P.titanWhite, v3(0, 0.008, 0.445), 0.098, 0.108, 0.070, 8, euler(90, 0, 0))
  mb.prism(P.rubber,     v3(0, 0.008, 0.525), 0.096, 0.162, 0.165, 8, euler(90, 0, 0))
  addRing(mb, P.titanWhite, v3(0, 0.008, 0.480), 0.122, 0.018, 8)
  addRing(mb, P.gunmetal,   v3(0, 0.008, 0.542), 0.156, 0.020, 8)
  addRing(mb, P.gold,       v3(0, 0.008, 0.602), 0.184, 0.018, 8)
  addRing(mb, P.ledViolet,  v3(0, 0.008, 0.585), 0.175, 0.010, 16)
  addRing(mb, P.ledCyan,    v3(0, 0.008, 0.630), 0.194, 0.011, 16)
  for (let k = 0; k <= 7; k++) {
    const a = (k / 8) * pi * 2.0
    mb.tube(P.gold, v3(cos(a) * 0.108, 0.008 + sin(a) * 0.108, 0.445),
      v3(cos(a) * 0.188, 0.008 + sin(a) * 0.188, 0.610), 0.011, 0.011, 6)
  }
  // 5. 重型握把与护手
  mb.chamferBox(P.rubber,   v3(0, -0.118, -0.02), v3(0.050, 0.135, 0.054), 0.010, euler(-16, 0, 0))
  mb.chamferBox(P.gunmetal, v3(0, -0.108,  0.29), v3(0.052, 0.095, 0.048), 0.009, euler(12, 0, 0))
  addGripHand(mb, P, v3(0, -0.120, -0.02), euler(-16, 0, 0), 0.92)
  meshChild(n, 'Body', mb, false)

  // 中段反向高速旋转紫蓝电浆涡轮
  const midRotor = child(n, 'midRotor')
  midRotor.position = [0, 0.008, 0.345]
  const mrb = new Builder()
  for (let k = 0; k <= 5; k++) {
    const ang = k * 60
    const r = rad(ang)
    mrb.box(k % 2 === 0 ? P.ledViolet : P.ledCyan,
      v3(cos(r) * 0.060, sin(r) * 0.060, 0), v3(0.068, 0.015, 0.096), euler(0, -24, ang))
  }
  meshChild(midRotor, 'MidBlades', mrb, false)

  // 前口 8 叶电浆黑洞转子 + 中心黑洞核心球
  const rotor = child(n, 'rotor')
  rotor.position = [0, 0.008, 0.578]
  const rb = new Builder()
  rb.sphere(P.ledViolet, v3(0, 0, 0.020), 0.040, 6, 10)
  rb.prism(P.gold,       v3(0, 0, 0), 0.050, 0.050, 0.032, 8, euler(90, 0, 0))
  for (let k = 0; k <= 7; k++) {
    const ang = k * 45
    const r = rad(ang)
    rb.box(k % 2 === 0 ? P.titanWhite : P.ledCyan,
      v3(cos(r) * 0.092, sin(r) * 0.092, 0), v3(0.105, 0.022, 0.008), euler(28, 0, ang))
  }
  meshChild(rotor, 'FrontBlades', rb, false)

  const muzzle = child(n, 'muzzle')
  muzzle.position = [0, 0.008, 0.65]
  return n
}

// ---------------------------------------------------------------------------- 16. 激励武器一档（1m）：超频脉冲破壁钻
function buildAdPulse(parent: ModelNode, P: Palette) {
  const n = child(parent, 'ad_pulse')
  const mb = new Builder()
  // 枪灰 + 电光蓝双导轨主机匣 + 双紫铜电磁线圈 + 底部超频电池包
  mb.chamferBox(P.gunmetal,  v3(0, 0.012, -0.02), v3(0.112, 0.120, 0.28), 0.020)
  mb.chamferBox(P.teal,      v3(0, 0.036,  0.00), v3(0.098, 0.068, 0.24), 0.014)
  mb.box(P.ledCyan,          v3( 0.058, 0.016, 0.02), v3(0.008, 0.024, 0.21))
  mb.box(P.ledCyan,          v3(-0.058, 0.016, 0.02), v3(0.008, 0.024, 0.21))
  // 两组外露电磁紫铜线圈 + 发光脉冲环
  mb.prism(P.brass,   v3(0, 0.016, 0.145), 0.064, 0.064, 0.038, 10, euler(90, 0, 0))
  mb.prism(P.brass,   v3(0, 0.016, 0.205), 0.058, 0.058, 0.036, 10, euler(90, 0, 0))
  addRing(mb, P.ledCyan, v3(0, 0.016, 0.175), 0.068, 0.009, 12)
  addRing(mb, P.ledCyan, v3(0, 0.016, 0.238), 0.058, 0.008, 12)
  // 握把 + 护弓 + 亮蓝电池组 + 侧握把
  mb.chamferBox(P.rubber,    v3(0, -0.108, -0.07), v3(0.050, 0.155, 0.058), 0.010, euler(12, 0, 0))
  mb.chamferBox(P.gunmetal,  v3(0, -0.198, -0.05), v3(0.092, 0.056, 0.130), 0.010)
  mb.box(P.ledCyan,          v3(0, -0.174, -0.05), v3(0.094, 0.012, 0.118))
  mb.prism(P.rubber,         v3(-0.092, -0.02, 0.13), 0.017, 0.015, 0.115, 8, euler(0, 0, 74))
  addGripHand(mb, P, v3(0, -0.118, -0.07), euler(12, 0, 0), 0.88)
  meshChild(n, 'Body', mb, false)

  // 高速旋转电浆冲锤钻矛
  const spinNode = child(n, 'spin')
  spinNode.position = [0, 0.016, 0.345]
  const sb = new Builder()
  sb.prism(P.chrome,  v3(0, 0, 0), 0.016, 0.016, 0.22, 8)
  for (let k = 0; k <= 4; k++) {
    sb.prism(P.ledCyan, v3(0, -0.075 + k * 0.036, 0), 0.025, 0.018, 0.015, 6, euler(15, k * 50, 0))
  }
  sb.prism(P.ledWhite, v3(0, 0.125, 0), 0.022, 0.003, 0.042, 4)
  meshChild(spinNode, 'PulseBit', sb, false)

  const muzzle = child(n, 'muzzle')
  muzzle.position = [0, 0.016, 0.48]
  return n
}

// ---------------------------------------------------------------------------- 17. 激励武器二档（3m）：重型爆破火箭筒
function buildAdRocket(parent: ModelNode, P: Palette) {
  const n = child(parent, 'ad_rocket')
  const mb = new Builder()
  // 军工黑钢 + 暗金箍环主发射筒 + 后部扩口尾喷口
  mb.prism(P.gunmetal,  v3(0, 0.02, 0.06), 0.082, 0.082, 0.68, 12, euler(90, 0, 0))
  mb.prism(P.darkSteel, v3(0, 0.02, -0.32), 0.108, 0.082, 0.12, 12, euler(90, 0, 0))
  mb.prism(P.catYellow, v3(0, 0.02,  0.24), 0.086, 0.086, 0.075, 12, euler(90, 0, 0))
  mb.prism(P.gold,      v3(0, 0.02,  0.37), 0.092, 0.092, 0.048, 12, euler(90, 0, 0))
  mb.prism(P.gold,      v3(0, 0.02, -0.18), 0.088, 0.088, 0.042, 12, euler(90, 0, 0))
  // 顶部光学瞄准镜 + 红点镜片
  mb.chamferBox(P.darkSteel, v3(-0.045, 0.122, 0.08), v3(0.042, 0.042, 0.18), 0.008)
  mb.prism(P.gunmetal,  v3(-0.045, 0.122, 0.08), 0.026, 0.026, 0.21, 10, euler(90, 0, 0))
  mb.sphere(P.ledRed,   v3(-0.045, 0.122, 0.19), 0.018, 5, 8)
  // 外露红色高爆弹头锥
  mb.prism(P.crimson,   v3(0, 0.02, 0.47), 0.084, 0.036, 0.15, 10, euler(90, 0, 0))
  mb.prism(P.gold,      v3(0, 0.02, 0.56), 0.036, 0.006, 0.05, 10, euler(90, 0, 0))
  // 前后双握把 + 手套
  mb.chamferBox(P.rubber,  v3(0, -0.095, -0.04), v3(0.046, 0.135, 0.050), 0.009, euler(-12, 0, 0))
  mb.chamferBox(P.crimson, v3(0, -0.062,  0.00), v3(0.020, 0.035, 0.028), 0.004)
  mb.chamferBox(P.rubber,  v3(0, -0.092,  0.22), v3(0.044, 0.115, 0.046), 0.009, euler(10, 0, 0))
  addGripHand(mb, P, v3(0, -0.105, -0.04), euler(-12, 0, 0), 0.90)
  meshChild(n, 'Body', mb, false)

  const muzzle = child(n, 'muzzle')
  muzzle.position = [0, 0.02, 0.62]
  return n
}

// ---------------------------------------------------------------------------- 18. 激励武器三档（5m）：超载蓝焰拆楼炮（对标《大海捞针》蓝焰终极炮）
function buildAdPlasma(parent: ModelNode, P: Palette) {
  const n = child(parent, 'ad_plasma')
  const mb = new Builder()
  // 钛白 + 暗金黑双能重型炮匣
  mb.chamferBox(P.titanWhite, v3(0, 0.01, 0.06), v3(0.165, 0.155, 0.34), 0.028)
  mb.chamferBox(P.gunmetal,   v3(0, 0.01, 0.06), v3(0.172, 0.065, 0.26), 0.014)
  mb.prism(P.gold,            v3(0, 0.01, -0.09), 0.090, 0.078, 0.050, 12, euler(90, 0, 0))
  // 双侧冰蓝 / 电浆紫能量蓄能罐 + 暗金卡箍
  for (const [i0, sx] of [-0.115, 0.115].entries()) {
    const i = i0 + 1
    const gmat = (i === 1) ? P.ledCyan : P.ledViolet
    mb.prism(P.gunmetal, v3(sx, -0.025, 0.08), 0.039, 0.039, 0.28, 10, euler(90, 0, 0))
    mb.prism(gmat,       v3(sx, -0.025, 0.08), 0.042, 0.042, 0.15, 10, euler(90, 0, 0))
    mb.prism(P.gold,     v3(sx, -0.025, -0.04), 0.045, 0.045, 0.022, 10, euler(90, 0, 0))
    mb.prism(P.gold,     v3(sx, -0.025,  0.20), 0.045, 0.045, 0.022, 10, euler(90, 0, 0))
  }
  // 三叉磁轨炮口护翼 + 双发光聚焦环 + 能量核心球
  mb.prism(P.gunmetal, v3(0, 0.01, 0.32), 0.068, 0.056, 0.20, 12, euler(90, 0, 0))
  for (let k = 0; k <= 2; k++) {
    const a = (k / 3) * pi * 2.0 + pi * 0.5
    mb.tube(P.titanWhite, v3(cos(a) * 0.082, 0.01 + sin(a) * 0.082, 0.22),
      v3(cos(a) * 0.118, 0.01 + sin(a) * 0.118, 0.56), 0.016, 0.012, 6)
    mb.tube(P.gold, v3(cos(a) * 0.118, 0.01 + sin(a) * 0.118, 0.50),
      v3(cos(a) * 0.095, 0.01 + sin(a) * 0.095, 0.60), 0.010, 0.008, 6)
  }
  addRing(mb, P.ledCyan,   v3(0, 0.01, 0.44), 0.115, 0.011, 14)
  addRing(mb, P.ledViolet, v3(0, 0.01, 0.54), 0.128, 0.012, 14)
  mb.sphere(P.ledWhite,    v3(0, 0.01, 0.48), 0.048, 6, 10)
  // 顶部提梁 + 握把
  mb.tube(P.gold, v3(0, 0.095, -0.05), v3(0, 0.132, 0.16), 0.013, 0.013, 6)
  mb.chamferBox(P.rubber, v3(0, -0.112, -0.02), v3(0.048, 0.132, 0.052), 0.010, euler(-16, 0, 0))
  addGripHand(mb, P, v3(0, -0.115, -0.02), euler(-16, 0, 0), 0.90)
  meshChild(n, 'Body', mb, false)

  // 旋转电浆加速环
  const rotor = child(n, 'rotor')
  rotor.position = [0, 0.01, 0.36]
  const rb = new Builder()
  for (let k = 0; k <= 5; k++) {
    const ang = k * 60
    const r = rad(ang)
    rb.box(k % 2 === 0 ? P.ledCyan : P.ledViolet,
      v3(cos(r) * 0.088, sin(r) * 0.088, 0), v3(0.045, 0.016, 0.080), euler(0, 20, ang))
  }
  meshChild(rotor, 'AccelRing', rb, false)

  const muzzle = child(n, 'muzzle')
  muzzle.position = [0, 0.01, 0.62]
  return n
}

/** 18 把工具的建模函数（顺序同原版 Tools.Init） */
export const VIEWMODEL_BUILDERS: Record<string, (parent: ModelNode, P: Palette) => ModelNode> = {
  fist: buildFist, hammer: buildHammer, sledge: buildSledge, crowbar: buildCrowbar, drill: buildDrill,
  jackhammer: buildJackhammer, cutter: buildCutter, excavator: buildExcavator, dynamite: buildDynamite,
  shears: buildShears, longarm: buildLongarm, ball: buildBall, vac_basic: buildVacBasic, vac_mid: buildVacMid,
  vac_pro: buildVacPro, ad_pulse: buildAdPulse, ad_rocket: buildAdRocket, ad_plasma: buildAdPlasma,
}
export const VIEWMODEL_IDS = Object.keys(VIEWMODEL_BUILDERS)

/** ≈ Tools.Init 的建模部分：相机下挂一个 ViewModel 根节点，18 把工具都在它下面（大锤外层 0.72 缩放照原版） */
export function buildViewModels(): { root: ModelNode; models: Record<string, ModelNode> } {
  const root = node('ViewModel')
  const P = palette()
  const models: Record<string, ModelNode> = {}
  for (const id of VIEWMODEL_IDS) models[id] = VIEWMODEL_BUILDERS[id](root, P)
  models.sledge.scale = [0.72, 0.72, 0.72]
  return { root, models }
}

/** 单独建一把（不挂根节点；大锤同样带 0.72 缩放） */
export function buildViewModel(id: string): ModelNode | null {
  const b = VIEWMODEL_BUILDERS[id]
  if (!b) return null
  const holder = node('ViewModel')
  const m = b(holder, palette())
  if (id === 'sledge') m.scale = [0.72, 0.72, 0.72]
  return m
}

/**
 * 把 tools.ts 每帧算好的 ViewPose 摆到节点上（≈ Tools.lua 的 applyPose + Update 里的子部件旋转）：
 *   root（ViewModel 根节点，挂在相机下）等比缩放 pose.scale；m（当前工具）位置 / 旋转；
 *   子部件只在原版会转它的模式下转（tool = 工具定义，要 id / mode / vehicle）：
 *     连续出手（auto）：spin（切割机 (0,spin,0)，其余 (90,0,0)·(0,spin,0)）、rotor (0,0,rotor)、液压剪双刃 jaw
 *     远程吸渣（suck）：rotor (0,0,rotor)、midRotor (0,0,midRotor)
 *     铁球吊车：boom (boom,0,0)、pendulum (pendulum,0,0)；挖掘机 / 长臂机：arm (arm,0,0)
 *   其余模式子部件一直保持建模时的角度（比如液压剪现在是挥击工具，双刃一直合着）。
 * 注意：原版换工具后 0.18 秒的切换动画里也不转子部件（停在上次的角度，第一次拿电锤时钻头会朝上一闪），这里切换时照样按 pose 摆。
 */
export function poseViewModel(root: ModelNode | null, m: ModelNode, tool: { id: string; mode?: string; vehicle?: boolean }, p: ViewPose) {
  const id = tool.id
  if (root) root.scale = [p.scale, p.scale, p.scale]
  m.position = [p.x, p.y, p.z]
  m.rotation = [p.pitch, p.yaw, p.roll]
  if (tool.mode === 'suck') {
    const rotor = findChild(m, 'rotor', true)
    if (rotor) rotor.rotation = [0, 0, p.rotor]
    const midRotor = findChild(m, 'midRotor', true)
    if (midRotor) midRotor.rotation = [0, 0, p.midRotor]
  } else if (tool.mode === 'auto') {
    const spin = findChild(m, 'spin', true)
    if (spin) {
      if (id === 'cutter') { spin.rotation = [0, p.spin, 0]; spin.quat = undefined }
      else spin.quat = euler(90, 0, 0).mul(euler(0, p.spin, 0)).toArray()
    }
    const rotor = findChild(m, 'rotor', true)
    if (rotor) rotor.rotation = [0, 0, p.rotor]
    const jawR = findChild(m, 'jawR', false), jawL = findChild(m, 'jawL', false)
    if (jawR && jawL) { jawR.rotation = [0, p.jaw, 0]; jawL.rotation = [0, -p.jaw, 0] }
  }
  if (id === 'ball') {
    const boom = findChild(m, 'boom', false)
    if (boom) {
      boom.rotation = [p.boom, 0, 0]
      const pend = findChild(boom, 'pendulum', false)
      if (pend) pend.rotation = [p.pendulum, 0, 0]
    }
  } else if (tool.vehicle) {
    const arm = findChild(m, 'arm', false)
    if (arm) arm.rotation = [p.arm, 0, 0]
  }
}
