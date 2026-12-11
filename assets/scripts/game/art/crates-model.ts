// 楼内开箱的外观 ≈ 原版 Game/Crates.lua 的 visualFor / attachVisual / SpawnBubble 与 Crates.Update 里的外观动画：
//   · 四种箱子（木箱、铁皮工具箱、保险柜、金色军火箱）的纯色合批模型（挂在道具节点下的 CrateVisual，投影）
//   · 头顶小标记（不受光小方块，上下浮 + 自转）；金色箱再加光柱、光晕、绕圈金星；保险柜 / 工具箱有淡光晕
//   · 开出来的道具气泡（发光球壳 + 不受光核心方块，上下浮 + 自转）
// 摆放、开箱、奖励这些规则在 game/crates.ts，这里只管长什么样、怎么动。
// 道具节点的原点在箱子底面中心（原版 Props.Spawn 摆的）。坐标沿用原版 UrhoX 左手系（见 meshkit.ts 文件头）。
import { BuiltMesh, Builder, ModelNode, V3T, euler, node, part, v3 } from './meshkit'
import { color, glow, unlit } from './mat-spec'

const { sin, cos } = Math

export type CrateKind = 'wood' | 'toolbox' | 'safe' | 'gold'

/** 箱子尺寸（宽 x、高 y、深 z，米）与头顶标记颜色：照抄原版 Crates.TYPES（Crates.lua:62-69） */
export const CRATE_LOOK: Record<CrateKind, { size: V3T; marker: V3T }> = {
  wood: { size: [0.62, 0.52, 0.52], marker: [1.0, 0.78, 0.45] },
  toolbox: { size: [0.78, 0.44, 0.42], marker: [1.0, 0.25, 0.18] },
  safe: { size: [0.66, 0.86, 0.62], marker: [0.75, 0.85, 1.0] },
  gold: { size: [0.95, 0.62, 0.62], marker: [1.0, 0.86, 0.25] },
}

/** 武器气泡的颜色（原版 BUBBLE_GOLD，Crates.lua:1208）；道具气泡用道具自己的颜色（Buffs 定义） */
export const BUBBLE_GOLD: V3T = [1.0, 0.82, 0.2]

const visuals = new Map<string, BuiltMesh>()

/** ≈ visualFor(t)：每种箱子的外观网格（按材质合批，所有同种箱子共用；原点在底面中心） */
export function crateVisual(t: CrateKind): BuiltMesh {
  const cached = visuals.get(t)
  if (cached) return cached
  const mb = new Builder()
  if (t === 'wood') {
    const body = color(0.62, 0.40, 0.19, 0.85)
    const dark = color(0.34, 0.20, 0.09, 0.9)
    const nail = color(0.55, 0.55, 0.58, 0.4, 0.8)
    mb.chamferBox(body, v3(0, 0.26, 0), v3(0.62, 0.50, 0.52), 0.02)
    for (const y of [0.05, 0.26, 0.47]) {
      mb.box(dark, v3(0, y, 0), v3(0.645, 0.07, 0.545))
    }
    for (const sx of [-0.29, 0.29]) {
      for (const sz of [-0.24, 0.24]) mb.box(dark, v3(sx, 0.26, sz), v3(0.07, 0.52, 0.07))
    }
    mb.box(dark, v3(0, 0.26, 0.266), v3(0.62, 0.06, 0.012), euler(0, 0, 38))
    for (const sx of [-0.2, 0.2]) mb.box(nail, v3(sx, 0.47, 0.276), v3(0.03, 0.03, 0.01))
  } else if (t === 'toolbox') {
    const red = color(0.86, 0.10, 0.06, 0.45, 0.25)
    const redDark = color(0.62, 0.06, 0.04, 0.5, 0.25)
    const steel = color(0.78, 0.80, 0.84, 0.25, 0.9)
    const black = color(0.08, 0.08, 0.09, 0.6, 0.2)
    mb.chamferBox(red, v3(0, 0.16, 0), v3(0.78, 0.32, 0.42), 0.025)
    mb.chamferBox(redDark, v3(0, 0.37, 0), v3(0.80, 0.10, 0.44), 0.02)
    mb.box(black, v3(0, 0.47, 0), v3(0.36, 0.04, 0.06))
    for (const sx of [-0.16, 0.16]) mb.box(black, v3(sx, 0.44, 0), v3(0.04, 0.06, 0.05))
    for (const sx of [-0.26, 0.26]) mb.box(steel, v3(sx, 0.31, 0.215), v3(0.08, 0.08, 0.02))
    mb.box(steel, v3(0, 0.33, 0.222), v3(0.80, 0.012, 0.006))
  } else if (t === 'safe') {
    const body = color(0.26, 0.29, 0.33, 0.35, 0.7)
    const door = color(0.42, 0.45, 0.50, 0.3, 0.75)
    const chrome = color(0.85, 0.87, 0.90, 0.15, 0.95)
    const black = color(0.05, 0.05, 0.06, 0.5, 0.3)
    const gold = color(0.95, 0.72, 0.20, 0.3, 0.9)
    mb.chamferBox(body, v3(0, 0.45, 0), v3(0.66, 0.82, 0.62), 0.03)
    mb.chamferBox(door, v3(0, 0.45, 0.31), v3(0.54, 0.70, 0.03), 0.01)
    mb.prism(black, v3(0.10, 0.52, 0.335), 0.075, 0.075, 0.03, 12, euler(90, 0, 0))
    mb.prism(chrome, v3(0.10, 0.52, 0.352), 0.03, 0.03, 0.02, 8, euler(90, 0, 0))
    mb.box(chrome, v3(-0.12, 0.40, 0.335), v3(0.04, 0.20, 0.03))
    mb.box(gold, v3(0, 0.76, 0.33), v3(0.30, 0.04, 0.01))
    for (const sx of [-0.27, 0.27]) {
      for (const sz of [-0.25, 0.25]) mb.box(black, v3(sx, 0.02, sz), v3(0.08, 0.04, 0.08))
    }
  } else { // gold
    const gold = color(1.0, 0.74, 0.12, 0.25, 0.9)
    const goldHi = color(1.0, 0.88, 0.40, 0.2, 0.95)
    const band = color(0.14, 0.10, 0.06, 0.6, 0.3)
    const red = unlit(1.0, 0.22, 0.12)
    mb.chamferBox(gold, v3(0, 0.22, 0), v3(0.95, 0.44, 0.62), 0.03)
    mb.chamferBox(goldHi, v3(0, 0.53, 0), v3(0.97, 0.18, 0.64), 0.04)
    for (const sx of [-0.33, 0.33]) mb.box(band, v3(sx, 0.31, 0), v3(0.07, 0.64, 0.66))
    mb.box(band, v3(0, 0.30, 0.322), v3(0.16, 0.18, 0.02))
    mb.box(red, v3(0, 0.30, 0.335), v3(0.09, 0.09, 0.01), euler(0, 0, 45))
  }
  const m = mb.build()
  visuals.set(t, m)
  return m
}

/** 箱子外观节点（挂在道具节点下，名字同原版 CrateVisual，投影） */
export function buildCrateVisual(t: CrateKind): ModelNode {
  const n = node('CrateVisual')
  n.mesh = crateVisual(t)
  n.castShadows = true
  return n
}

export interface CrateFx {
  /** 名为 CrateFx 的节点（挂在道具节点下） */
  fx: ModelNode
  marker: ModelNode
  halo: ModelNode | null
  sparks: ModelNode[] | null
}

/** ≈ attachVisual 的特效部分：头顶标记；金色箱加光柱 + 光晕 + 3 颗金星；保险柜 / 工具箱加淡光晕。全部不投影 */
export function buildCrateFx(t: CrateKind): CrateFx {
  const T = CRATE_LOOK[t]
  const fx = node('CrateFx')
  const mk = T.marker
  const h = T.size[1]
  const marker = part(fx, 'Box', [0, h + 0.38, 0], [0.13, 0.13, 0.13], unlit(mk[0], mk[1], mk[2]), [45, 0, 45])
  marker.castShadows = false
  let halo: ModelNode | null = null
  let sparks: ModelNode[] | null = null
  if (t === 'gold') {
    const beam = part(fx, 'Cylinder', [0, h + 3.2, 0], [0.42, 6.0, 0.42], glow(1.0, 0.84, 0.22, 0.30))
    beam.castShadows = false
    halo = part(fx, 'Box', [0, h * 0.5, 0], [T.size[0] * 1.12, h * 1.12, T.size[2] * 1.12], glow(1.0, 0.85, 0.3, 0.22))
    halo.castShadows = false
    sparks = []
    for (let i = 1; i <= 3; i++) {
      const s = part(fx, 'Box', [0, h, 0], [0.07, 0.07, 0.07], unlit(1.0, 0.95, 0.55), [45, 45, 0])
      s.castShadows = false
      sparks.push(s)
    }
  } else if (t === 'safe' || t === 'toolbox') {
    halo = part(fx, 'Box', [0, h * 0.5, 0], [T.size[0] * 1.08, h * 1.08, T.size[2] * 1.08], glow(mk[0], mk[1], mk[2], 0.12))
    halo.castShadows = false
  }
  return { fx, marker, halo, sparks }
}

/** 第 k 个箱子的初始动画相位（原版 (#crates_ * 0.37) % 6.28，k 从 0 数） */
export function cratePhase0(k: number) {
  return (k * 0.37) % 6.28
}

/** ≈ Crates.Update 里的外观动画：phase 每帧 += realDt；把标记、光晕、金星摆到这一帧的位置（直接改 CrateFx 里的节点） */
export function poseCrateFx(t: CrateKind, c: CrateFx, phase: number) {
  const T = CRATE_LOOK[t]
  c.marker.position = [0, T.size[1] + 0.38 + sin(phase * 2.6) * 0.06, 0]
  c.marker.rotation = [45, phase * 90, 45]
  if (c.halo) {
    const s = 1.0 + 0.05 * sin(phase * 4.0)
    c.halo.scale = [T.size[0] * 1.1 * s, T.size[1] * 1.1 * s, T.size[2] * 1.1 * s]
  }
  if (c.sparks) {
    c.sparks.forEach((s, i0) => {
      const i = i0 + 1
      const a = phase * 1.8 + i * 2.094
      s.position = [cos(a) * 0.62, T.size[1] * (0.5 + 0.45 * sin(phase * 2.2 + i)), sin(a) * 0.62]
    })
  }
}

/** ≈ SpawnBubble 的外观：kind = 'weapon'（金色武器气泡，大）或 'buff'（道具气泡，用道具颜色）；名为 CrateBubble，零件不投影 */
export function buildBubble(kind: 'buff' | 'weapon', col: V3T): ModelNode {
  const n = node('CrateBubble')
  const big = kind === 'weapon' ? 0.75 : 0.5
  const shell = part(n, 'Sphere', [0, 0, 0], [big, big, big], glow(col[0], col[1], col[2], 0.42))
  shell.castShadows = false
  const core = part(n, 'Box', [0, 0, 0], [big * 0.34, big * 0.34, big * 0.34], unlit(col[0], col[1], col[2]), [45, 0, 45])
  core.castShadows = false
  return n
}

/** 气泡这一帧的位置 / 旋转（t 为出现后经过的秒数）：上下浮 0.12 米、每秒绕 Y 转 70 度 */
export function poseBubble(n: ModelNode, x: number, y: number, z: number, t: number) {
  n.position = [x, y + sin(t * 2.4) * 0.12, z]
  n.rotation = [0, t * 70, 0]
}
