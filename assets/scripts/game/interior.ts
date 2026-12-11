// ≈ Game/Interior.lua：室内废弃道具：用城市包贴图上的色块拼的简易家具（床垫、破沙发、桌椅、衣柜、冰箱、旧电视、货架、文件柜……）
// 注册成和城市包道具同格式的装饰模型，交给 props 管：能砸碎（每个零件是一块碎片）、掉金币、挡人、能站上去。
// furnish(wall)：按楼的类型（住宅/商店/车站/办公）在每层贴墙摆一批，留出门口和楼梯通道；
// update：楼板被打掉、脚下悬空的道具直接摔碎。
// 下标：wall.kinds / wall.hp 都是 0 基（x + nx*(y + ny*z)）。
import { DecorInfo, decorInfo, registerDecor } from './decor'
import { deg, rad, utf8Len } from './lua-compat'
import { PROP_TYPES, propsDamage, propsSpawn, PropInst } from './props'
import * as Synty from './synty'

const C = 0.25
const K_AIR = 1, K_OPEN = 3, K_PATH = 4, K_GLASS = 15

// 贴图集色块（城市包调色板上的纯色块中心，u 向右、v 向下）
const SW: Record<string, number[]> = {
  wood: [0.3008, 0.1211], wood_dark: [0.7930, 0.0820], wood_light: [0.7695, 0.5039],
  mattress: [0.0820, 0.1992], stain: [0.3555, 0.0352], fabric_green: [0.3164, 0.3789],
  fabric_red: [0.2227, 0.0820], fabric_blue: [0.5977, 0.0820], white: [0.7930, 0.4258],
  grey_light: [0.7070, 0.0352], grey: [0.3555, 0.2930], grey_dark: [0.1445, 0.8242],
  black: [0.1445, 0.4570], metal_blue: [0.5977, 0.6133], rust: [0.3164, 0.1289],
  orange: [0.3008, 0.0352], cardboard: [0.7695, 0.5039], brick: [0.2227, 0.0352],
  concrete: [0.6758, 0.6133], screen: [0.5977, 0.1680], yellow: [0.3867, 0.0664], cream: [0.1211, 0.2461],
}
/** 碎石颜色（材质主色） */
export const SWC: Record<string, number[]> = {
  wood: [0.50, 0.31, 0.19], wood_dark: [0.33, 0.19, 0.14], wood_light: [0.64, 0.48, 0.33],
  mattress: [0.79, 0.73, 0.58], fabric_green: [0.35, 0.38, 0.27], fabric_red: [0.51, 0.27, 0.22],
  white: [0.85, 0.85, 0.85], grey_light: [0.67, 0.70, 0.67], grey: [0.46, 0.49, 0.47],
  grey_dark: [0.25, 0.27, 0.28], black: [0.11, 0.12, 0.13], metal_blue: [0.29, 0.40, 0.49],
  rust: [0.50, 0.32, 0.20], cardboard: [0.64, 0.48, 0.33], brick: [0.58, 0.28, 0.25],
  concrete: [0.58, 0.56, 0.55], cream: [0.78, 0.75, 0.72],
}

/** 家具零件：[形状, 中心 x, 中心 y（离地）, 中心 z, 宽 x, 高 y, 深 z, 色块]；正面朝 +z，背面贴墙 */
type Part = [string, number, number, number, number, number, number, string]
export interface FurnDef { label: string, hp: number, power: number, coins: number, parts: Part[] }

// hp / power / coins：耐久、要几档威力、砸坏给多少钱
export const FURN: Record<string, FurnDef> = {
  mattress: { label: '破床垫', hp: 2, power: 1, coins: 10, parts: [
    ['box', 0, 0.11, 0, 0.95, 0.22, 1.9, 'mattress'], ['box', 0.15, 0.225, -0.3, 0.45, 0.012, 0.6, 'stain']] },
  bed: { label: '旧床', hp: 4, power: 1, coins: 20, parts: [
    ['box', 0, 0.2, 0.05, 1.0, 0.18, 1.9, 'wood'], ['box', 0, 0.37, 0.07, 0.92, 0.16, 1.8, 'mattress'],
    ['box', 0, 0.55, -0.92, 1.0, 0.9, 0.08, 'wood_dark'], ['box', -0.2, 0.47, -0.65, 0.45, 0.1, 0.3, 'cream']] },
  sofa: { label: '破沙发', hp: 4, power: 1, coins: 18, parts: [
    ['box', 0, 0.22, 0.03, 1.8, 0.44, 0.8, 'fabric_green'], ['box', 0, 0.66, -0.3, 1.8, 0.5, 0.2, 'fabric_green'],
    ['box', -0.82, 0.52, 0.03, 0.16, 0.2, 0.8, 'fabric_green'], ['box', 0.82, 0.52, 0.03, 0.16, 0.2, 0.8, 'fabric_green'],
    ['box', 0.35, 0.47, 0.08, 0.7, 0.07, 0.55, 'cream']] },
  table: { label: '木桌', hp: 3, power: 1, coins: 12, parts: [
    ['box', 0, 0.74, 0, 1.2, 0.06, 0.75, 'wood'],
    ['box', -0.54, 0.36, -0.3, 0.07, 0.72, 0.07, 'wood_dark'], ['box', 0.54, 0.36, -0.3, 0.07, 0.72, 0.07, 'wood_dark'],
    ['box', -0.54, 0.36, 0.3, 0.07, 0.72, 0.07, 'wood_dark'], ['box', 0.54, 0.36, 0.3, 0.07, 0.72, 0.07, 'wood_dark']] },
  chair: { label: '椅子', hp: 2, power: 1, coins: 6, parts: [
    ['box', 0, 0.46, 0, 0.46, 0.05, 0.46, 'wood'], ['box', 0, 0.78, -0.2, 0.46, 0.55, 0.05, 'wood'],
    ['box', -0.19, 0.22, 0.19, 0.05, 0.44, 0.05, 'wood_dark'], ['box', 0.19, 0.22, 0.19, 0.05, 0.44, 0.05, 'wood_dark'],
    ['box', -0.19, 0.22, -0.19, 0.05, 0.44, 0.05, 'wood_dark'], ['box', 0.19, 0.22, -0.19, 0.05, 0.44, 0.05, 'wood_dark']] },
  wardrobe: { label: '衣柜', hp: 5, power: 1, coins: 22, parts: [
    ['box', -0.25, 0.95, 0, 0.5, 1.9, 0.55, 'wood_light'], ['box', 0.25, 0.95, 0, 0.5, 1.9, 0.55, 'wood_light'],
    ['box', 0, 1.92, 0, 1.04, 0.06, 0.58, 'wood_dark'],
    ['box', -0.05, 1.0, 0.285, 0.03, 0.22, 0.02, 'black'], ['box', 0.05, 1.0, 0.285, 0.03, 0.22, 0.02, 'black']] },
  fridge: { label: '旧冰箱', hp: 6, power: 2, coins: 30, parts: [
    ['box', 0, 0.55, 0, 0.66, 1.1, 0.64, 'white'], ['box', 0, 1.4, 0, 0.66, 0.6, 0.64, 'white'],
    ['box', 0.24, 1.05, 0.33, 0.04, 0.4, 0.04, 'grey_dark'], ['box', -0.18, 0.3, 0.325, 0.22, 0.25, 0.01, 'rust']] },
  tv: { label: '旧电视', hp: 3, power: 1, coins: 25, parts: [
    ['box', 0, 0.25, 0, 0.9, 0.5, 0.45, 'wood_dark'], ['box', 0, 0.74, -0.03, 0.62, 0.48, 0.46, 'grey_dark'],
    ['box', 0, 0.75, 0.205, 0.5, 0.37, 0.02, 'screen']] },
  boxes: { label: '纸箱堆', hp: 1, power: 1, coins: 5, parts: [
    ['box', -0.25, 0.25, 0, 0.55, 0.5, 0.5, 'cardboard'], ['box', 0.32, 0.2, 0.05, 0.45, 0.4, 0.45, 'cardboard'],
    ['box', -0.05, 0.68, -0.02, 0.45, 0.36, 0.42, 'wood_light']] },
  rubble: { label: '碎砖堆', hp: 2, power: 1, coins: 6, parts: [
    ['box', -0.3, 0.12, 0.1, 0.5, 0.24, 0.42, 'concrete'], ['box', 0.22, 0.1, -0.12, 0.45, 0.2, 0.5, 'brick'],
    ['box', 0.02, 0.29, 0.0, 0.36, 0.16, 0.3, 'concrete'], ['box', 0.38, 0.06, 0.3, 0.26, 0.12, 0.25, 'brick']] },
  barrel: { label: '油桶', hp: 4, power: 2, coins: 15, parts: [
    ['cyl', 0, 0.45, 0, 0.6, 0.9, 0.6, 'rust'], ['cyl', 0, 0.28, 0, 0.62, 0.05, 0.62, 'grey_dark'],
    ['cyl', 0, 0.66, 0, 0.62, 0.05, 0.62, 'grey_dark']] },
  pallet: { label: '木托盘', hp: 2, power: 1, coins: 6, parts: [
    ['box', -0.45, 0.05, 0, 0.1, 0.1, 1.0, 'wood_light'], ['box', 0, 0.05, 0, 0.1, 0.1, 1.0, 'wood_light'],
    ['box', 0.45, 0.05, 0, 0.1, 0.1, 1.0, 'wood_light'],
    ['box', 0, 0.12, -0.4, 1.1, 0.04, 0.16, 'wood'], ['box', 0, 0.12, 0, 1.1, 0.04, 0.16, 'wood'],
    ['box', 0, 0.12, 0.4, 1.1, 0.04, 0.16, 'wood']] },
  shelf: { label: '货架', hp: 5, power: 2, coins: 24, parts: [
    ['box', -0.58, 0.9, -0.2, 0.05, 1.8, 0.05, 'metal_blue'], ['box', 0.58, 0.9, -0.2, 0.05, 1.8, 0.05, 'metal_blue'],
    ['box', -0.58, 0.9, 0.2, 0.05, 1.8, 0.05, 'metal_blue'], ['box', 0.58, 0.9, 0.2, 0.05, 1.8, 0.05, 'metal_blue'],
    ['box', 0, 0.15, 0, 1.2, 0.04, 0.45, 'grey_light'], ['box', 0, 0.62, 0, 1.2, 0.04, 0.45, 'grey_light'],
    ['box', 0, 1.09, 0, 1.2, 0.04, 0.45, 'grey_light'], ['box', 0, 1.56, 0, 1.2, 0.04, 0.45, 'grey_light'],
    ['box', -0.3, 0.8, 0, 0.35, 0.3, 0.3, 'cardboard'], ['box', 0.25, 1.24, 0.02, 0.4, 0.26, 0.3, 'fabric_red']] },
  counter: { label: '收银台', hp: 5, power: 1, coins: 28, parts: [
    ['box', 0, 0.5, 0, 1.6, 1.0, 0.6, 'wood_light'], ['box', 0, 1.02, 0, 1.7, 0.05, 0.7, 'grey_dark'],
    ['box', 0.45, 1.16, -0.02, 0.36, 0.22, 0.3, 'grey']] },
  freezer: { label: '冰柜', hp: 5, power: 2, coins: 26, parts: [
    ['box', 0, 0.45, 0, 1.4, 0.9, 0.7, 'white'], ['box', 0, 0.915, 0, 1.3, 0.03, 0.6, 'metal_blue']] },
  desk: { label: '办公桌', hp: 4, power: 1, coins: 18, parts: [
    ['box', 0, 0.74, 0, 1.4, 0.05, 0.7, 'grey_light'], ['box', -0.66, 0.36, 0, 0.05, 0.72, 0.66, 'grey'],
    ['box', 0.45, 0.42, 0.02, 0.42, 0.6, 0.6, 'grey'],
    ['box', -0.15, 0.97, -0.12, 0.45, 0.4, 0.36, 'cream'], ['box', -0.15, 0.98, 0.065, 0.36, 0.29, 0.01, 'screen']] },
  office_chair: { label: '办公椅', hp: 2, power: 1, coins: 8, parts: [
    ['box', 0, 0.48, 0, 0.5, 0.08, 0.5, 'black'], ['box', 0, 0.83, -0.22, 0.46, 0.55, 0.06, 'black'],
    ['box', 0, 0.25, 0, 0.06, 0.42, 0.06, 'grey_dark'], ['box', 0, 0.03, 0, 0.56, 0.06, 0.56, 'grey_dark']] },
  filing: { label: '文件柜', hp: 5, power: 2, coins: 20, parts: [
    ['box', 0, 0.66, 0, 0.5, 1.32, 0.6, 'grey_light'],
    ['box', 0, 0.38, 0.305, 0.44, 0.02, 0.01, 'grey_dark'], ['box', 0, 0.76, 0.305, 0.44, 0.02, 0.01, 'grey_dark'],
    ['box', 0, 1.12, 0.305, 0.44, 0.02, 0.01, 'grey_dark']] },
  cooler: { label: '饮水机', hp: 2, power: 1, coins: 12, parts: [
    ['box', 0, 0.55, 0, 0.34, 1.1, 0.34, 'white'], ['cyl', 0, 1.3, 0, 0.3, 0.4, 0.3, 'metal_blue']] },
  bookcase: { label: '书架', hp: 4, power: 1, coins: 16, parts: [
    ['box', 0, 0.9, -0.15, 0.9, 1.8, 0.05, 'wood'], ['box', -0.43, 0.9, 0, 0.04, 1.8, 0.34, 'wood'],
    ['box', 0.43, 0.9, 0, 0.04, 1.8, 0.34, 'wood'], ['box', 0, 0.6, 0, 0.86, 0.04, 0.32, 'wood'],
    ['box', 0, 1.2, 0, 0.86, 0.04, 0.32, 'wood'],
    ['box', -0.15, 0.78, 0, 0.5, 0.32, 0.26, 'fabric_red'], ['box', 0.12, 1.38, 0, 0.55, 0.32, 0.26, 'fabric_blue']] },
  vending: { label: '售货机', hp: 7, power: 2, coins: 40, parts: [
    ['box', 0, 0.95, 0, 0.86, 1.9, 0.75, 'fabric_red'], ['box', -0.1, 1.15, 0.38, 0.5, 1.0, 0.02, 'screen'],
    ['box', 0.3, 1.0, 0.38, 0.15, 0.6, 0.02, 'grey_dark']] },
}

// 楼的类型 → 能摆什么（权重）
const THEMES: Record<string, [string, number][]> = {
  house: [['bed', 2], ['mattress', 2], ['sofa', 2], ['table', 2], ['chair', 2], ['wardrobe', 2],
    ['fridge', 1], ['tv', 2], ['boxes', 2]],
  shop: [['shelf', 5], ['counter', 1], ['freezer', 2], ['boxes', 3], ['pallet', 2], ['barrel', 1]],
  station: [['vending', 2], ['counter', 1], ['boxes', 2], ['pallet', 2], ['barrel', 1], ['chair', 2],
    ['SM_Prop_ParkBench_01', 3], ['SM_Prop_RubbishBin_01', 2]],
  office: [['desk', 4], ['office_chair', 3], ['filing', 3], ['cooler', 1], ['bookcase', 2], ['boxes', 2]],
}
// 不靠墙也行的（散落在屋中间）
const LOOSE = ['rubble', 'boxes', 'barrel', 'pallet', 'chair', 'office_chair']

/** 楼型 → 主题（≈ Interior.ThemeFor） */
export function themeFor(modelName: string): string {
  if (modelName.includes('Shop')) return 'shop'
  if (modelName.includes('Station')) return 'station'
  if (modelName.includes('Office') || modelName.includes('CityHall')) return 'office'
  return 'house'
}

//////////////////////////////////////////////////////////////////////////// 造模型（注册成装饰数据）
/** 拼模型用的装饰数据（顶点 0 基；tri 每 3 个一组） */
export interface FurnMesh { vx: number[], vy: number[], vz: number[], vu: number[], vv: number[], tri: number[], nv: number }

/** 一个长方体零件（≈ Interior.EmitBox；开箱的碎片模型也用它） */
export function emitBox(d: FurnMesh, cx: number, cy: number, cz: number, sx: number, sy: number, sz: number, swatch: string): void {
  const uv = SW[swatch] || SW.grey
  const x0 = cx - sx / 2, x1 = cx + sx / 2, y0 = cy - sy / 2, y1 = cy + sy / 2, z0 = cz - sz / 2, z1 = cz + sz / 2
  const faces: number[][][] = [
    [[x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1], [1, 0, 0]],
    [[x0, y0, z1], [x0, y1, z1], [x0, y1, z0], [x0, y0, z0], [-1, 0, 0]],
    [[x0, y1, z0], [x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [0, 1, 0]],
    [[x0, y0, z1], [x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [0, -1, 0]],
    [[x1, y0, z1], [x1, y1, z1], [x0, y1, z1], [x0, y0, z1], [0, 0, 1]],
    [[x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [x1, y0, z0], [0, 0, -1]],
  ]
  for (const f of faces) {
    const base = d.nv
    for (let k = 0; k < 4; k++) {
      const p = f[k]
      d.vx[d.nv] = p[0]; d.vy[d.nv] = p[1]; d.vz[d.nv] = p[2]; d.vu[d.nv] = uv[0]; d.vv[d.nv] = uv[1]
      d.nv++
    }
    // (b-a)×(c-a) 要和外法线同向
    const a = f[0], b = f[1], c = f[2]
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2]
    const wx = c[0] - a[0], wy = c[1] - a[1], wz = c[2] - a[2]
    const n = f[4]
    const dot = (uy * wz - uz * wy) * n[0] + (uz * wx - ux * wz) * n[1] + (ux * wy - uy * wx) * n[2]
    if (dot >= 0) d.tri.push(base, base + 1, base + 2, base, base + 2, base + 3)
    else d.tri.push(base, base + 2, base + 1, base, base + 3, base + 2)
  }
}

/** 一个圆柱零件（10 边） */
function emitCyl(d: FurnMesh, cx: number, cy: number, cz: number, dx: number, h: number, _dz: number, swatch: string): void {
  const uv = SW[swatch] || SW.grey
  const r = dx / 2, N = 10
  const y0 = cy - h / 2, y1 = cy + h / 2
  const vert = (x: number, y: number, z: number) => {
    d.vx[d.nv] = x; d.vy[d.nv] = y; d.vz[d.nv] = z; d.vu[d.nv] = uv[0]; d.vv[d.nv] = uv[1]
    d.nv++
    return d.nv - 1
  }
  const tri = (a: number, b: number, c: number, nx: number, ny: number, nz: number) => {
    const ux = d.vx[b] - d.vx[a], uy = d.vy[b] - d.vy[a], uz = d.vz[b] - d.vz[a]
    const wx = d.vx[c] - d.vx[a], wy = d.vy[c] - d.vy[a], wz = d.vz[c] - d.vz[a]
    const dot = (uy * wz - uz * wy) * nx + (uz * wx - ux * wz) * ny + (ux * wy - uy * wx) * nz
    if (dot >= 0) d.tri.push(a, b, c); else d.tri.push(a, c, b)
  }
  for (let i = 0; i < N; i++) {
    const a0 = i / N * 2 * Math.PI, a1 = (i + 1) / N * 2 * Math.PI
    const x0 = cx + Math.cos(a0) * r, z0 = cz + Math.sin(a0) * r, x1 = cx + Math.cos(a1) * r, z1 = cz + Math.sin(a1) * r
    const nx = Math.cos((a0 + a1) / 2), nz = Math.sin((a0 + a1) / 2)
    const p1 = vert(x0, y0, z0), p2 = vert(x1, y0, z1), p3 = vert(x1, y1, z1), p4 = vert(x0, y1, z0)
    tri(p1, p2, p3, nx, 0, nz); tri(p1, p3, p4, nx, 0, nz)
    const c1 = vert(cx, y1, cz), q1 = vert(x0, y1, z0), q2 = vert(x1, y1, z1)
    tri(c1, q1, q2, 0, 1, 0)
    const c2 = vert(cx, y0, cz), r1 = vert(x0, y0, z0), r2 = vert(x1, y0, z1)
    tri(c2, r1, r2, 0, -1, 0)
  }
}

let built_ = false

/** 把家具零件拼成装饰数据（每个零件一块碎片），注册给 decor / synty / props（≈ Interior.BuildModels；只做一次） */
export function buildModels(): void {
  if (built_) return
  built_ = true
  for (const id of Object.keys(FURN)) {
    const f = FURN[id]
    const name = 'Furn_' + id
    const m: FurnMesh = { vx: [], vy: [], vz: [], vu: [], vv: [], tri: [], nv: 0 }
    const pieces: DecorInfo['pieces'] = []
    const mn = [1e9, 1e9, 1e9], mx = [-1e9, -1e9, -1e9]
    const colors: number[][] = []
    for (const p of f.parts) {
      const t0 = Math.floor(m.tri.length / 3)
      if (p[0] === 'cyl') emitCyl(m, p[1], p[2], p[3], p[4], p[5], p[6], p[7])
      else emitBox(m, p[1], p[2], p[3], p[4], p[5], p[6], p[7])
      const col = SWC[p[7]] || [0.5, 0.5, 0.5]
      colors.push(col)
      pieces.push({ triStart: t0, triCount: Math.floor(m.tri.length / 3) - t0, cx: p[1], cy: p[2], cz: p[3], color: col })
      mn[0] = Math.min(mn[0], p[1] - p[4] / 2); mn[1] = Math.min(mn[1], p[2] - p[5] / 2); mn[2] = Math.min(mn[2], p[3] - p[6] / 2)
      mx[0] = Math.max(mx[0], p[1] + p[4] / 2); mx[1] = Math.max(mx[1], p[2] + p[5] / 2); mx[2] = Math.max(mx[2], p[3] + p[6] / 2)
    }
    mn[1] = 0.0
    const d: DecorInfo = {
      name, pieces, min: mn, size: [mx[0] - mn[0], mx[1] - mn[1], mx[2] - mn[2]], color: colors[0],
      vx: m.vx, vy: m.vy, vz: m.vz, vu: m.vu, vv: m.vv, tri: m.tri,
    }
    registerDecor(name, d)
    Synty.registerDecor(name, d as any)          // 渲染层用 synty.decorMesh(name) 拿网格
    PROP_TYPES[name] = { h: d.size[1], hp: f.hp, power: f.power, coins: f.coins, label: f.label, indoor: true }
  }
}

//////////////////////////////////////////////////////////////////////////// 摆放
let placed_: PropInst[] = []
let checkT_ = 0.0
let groundFn_: ((x: number, z: number, yTop: number) => number) | null = null

export function interiorSetGround(fn: ((x: number, z: number, yTop: number) => number) | null): void {
  groundFn_ = fn
}

/** 简单的确定性随机（Park–Miller；s × 48271 < 2^47，double 里精确） */
function rng(seed: number): () => number {
  let s = seed % 2147483647
  if (s <= 0) s += 2147483646
  return () => {
    s = (s * 48271) % 2147483647
    return s / 2147483647
  }
}

/** 主题里的短名 → 道具名（家具注册成 Furn_xxx，城市包道具用原名） */
function propName(id: string): string {
  if (id.substring(0, 3) === 'SM_') return id
  return 'Furn_' + id
}

function pickWeighted(list: [string, number][], r: () => number): string {
  let total = 0
  for (const e of list) total += e[1]
  let v = r() * total
  for (const e of list) {
    v -= e[1]
    if (v <= 0) return propName(e[0])
  }
  return propName(list[list.length - 1][0])
}

/** 道具的占地（局部米）：宽 x、高 y、深 z */
function dims(name: string): [number, number, number] {
  const d = decorInfo(name)
  if (!d) return [0.5, 0.5, 0.5]
  const def = PROP_TYPES[name]
  const s = def && def.h ? (def.h / d.size[1]) : 1
  return [d.size[0] * s, d.size[1] * s, d.size[2] * s]
}

/** furnish 要用到的格子墙字段（wall.ts 的 Wall；下标 0 基） */
export interface InteriorWall {
  kinds?: Uint8Array | null
  skin?: { ver?: number, regions?: { name: string, x0: number, x1: number }[] } | null
  nx: number
  ny: number
  nz: number
  hp: { [i: number]: number }
  ox: number
  oy: number
  oz: number
}

/** 给一栋（外壳）楼摆室内道具；返回摆了几件（≈ Interior.Furnish） */
export function furnish(wall: InteriorWall | null, modelName: string): number {
  buildModels()
  // 只有 v2 数据（导出时生成了房间、门窗、楼梯）才摆；水塔这类构筑物没有室内
  if (!wall || !wall.kinds || !wall.skin || (wall.skin.ver ?? 1) < 2) return 0
  const K = wall.kinds
  const nx = wall.nx, ny = wall.ny, nz = wall.nz
  const hp = wall.hp
  const theme = THEMES[themeFor(modelName)] || THEMES.house
  const regions = wall.skin.regions
  // 片区：这格属于哪栋楼 → 用那栋楼的主题
  const themeAt = (x: number) => {
    if (regions) {
      for (const rg of regions) if (x >= rg.x0 && x <= rg.x1) return THEMES[themeFor(rg.name)] || theme
    }
    return theme
  }
  const r = rng(utf8Len(modelName) * 7919 + nx * 131 + nz * 17 + 12345)
  const idx = (x: number, y: number, z: number) => x + nx * (y + ny * z)
  const solid = (x: number, y: number, z: number) => {
    if (x < 0 || y < 0 || z < 0 || x >= nx || y >= ny || z >= nz) return false
    const i = idx(x, y, z)
    return hp[i] > 0 && K[i] !== K_GLASS
  }
  const freeAir = (x: number, y: number, z: number) => {
    if (x < 0 || y < 0 || z < 0 || x >= nx || y >= ny || z >= nz) return false
    const i = idx(x, y, z)
    return K[i] === K_AIR && hp[i] <= 0
  }
  // 每层的地面格：房间空气、脚下是实心（或者是一楼地面），头顶 2 米都空
  const floors = new Map<number, number[][]>()
  for (let z = 1; z <= nz - 2; z++) {
    for (let x = 1; x <= nx - 2; x++) {
      for (let y = 0; y <= ny - 9; y++) {
        if (freeAir(x, y, z) && (y === 0 || solid(x, y - 1, z))) {
          let ok = true
          for (let yy = y + 1; yy <= y + 7; yy++) if (!freeAir(x, yy, z)) { ok = false; break }
          if (ok) {
            let l = floors.get(y)
            if (!l) { l = []; floors.set(y, l) }
            l.push([x, z])
          }
        }
      }
    }
  }
  const used = new Set<number>()
  const key = (x: number, y: number, z: number) => x + 4096 * (z + 4096 * y)
  let count = 0
  const ys = Array.from(floors.keys()).sort((a, b) => a - b)
  for (const y of ys) {
    const cells = floors.get(y)!
    if (cells.length < 24) continue
    // 打乱（原版 1 基 for i = n, 2, -1：j = 1 + floor(r() * i)）
    for (let i = cells.length - 1; i >= 1; i--) {
      const j = Math.floor(r() * (i + 1))
      const t = cells[i]; cells[i] = cells[j]; cells[j] = t
    }
    const want = Math.min(regions ? 28 : 14, Math.max(2, Math.floor(cells.length / 110)))
    const loose = Math.max(1, Math.floor(want / 3))
    let placedHere = 0
    const tryPlace = (name: string, x: number, z: number, backX: number, backZ: number): boolean => {
      const [w, h, dp] = dims(name)
      // 背靠墙：朝向（正面朝 -back）。0 - b 而不是 -b：避免 -0（原版整数没有 -0，atan2(-0, -1) 会差 360°）
      let yaw = 0
      if (backX !== 0 || backZ !== 0) yaw = deg(Math.atan2(0 - backX, 0 - backZ))
      else yaw = Math.floor(r() * 4) * 90 + (r() - 0.5) * 30
      const yr = rad(yaw)
      const ca = Math.abs(Math.cos(yr)), sa = Math.abs(Math.sin(yr))
      const ex = (w * ca + dp * sa) / 2, ez = (w * sa + dp * ca) / 2
      // 世界位置：贴墙那一侧的格子边往里退半个进深
      let wx = (x + 0.5) * C
      let wz = (z + 0.5) * C
      if (backX !== 0) wx = (backX > 0 ? (x + 1) * C : x * C) - backX * (ex + 0.02)
      if (backZ !== 0) wz = (backZ > 0 ? (z + 1) * C : z * C) - backZ * (ez + 0.02)
      const cx0 = Math.floor((wx - ex) / C), cx1 = Math.floor((wx + ex - 1e-4) / C)
      const cz0 = Math.floor((wz - ez) / C), cz1 = Math.floor((wz + ez - 1e-4) / C)
      const hc = Math.max(1, Math.ceil(h / C))
      for (let cz = cz0; cz <= cz1; cz++) {
        for (let cx = cx0; cx <= cx1; cx++) {
          if (used.has(key(cx, y, cz))) return false
          for (let yy = y; yy <= y + hc - 1; yy++) if (!freeAir(cx, yy, cz)) return false
          if (y > 0 && !solid(cx, y - 1, cz)) return false
        }
      }
      // 门洞、破窗旁边一圈不摆（别堵门）
      for (let cz = cz0 - 1; cz <= cz1 + 1; cz++) {
        for (let cx = cx0 - 1; cx <= cx1 + 1; cx++) {
          if (cx >= 0 && cz >= 0 && cx < nx && cz < nz) {
            const k = K[idx(cx, y, cz)]
            if (k === K_OPEN || k === K_PATH) return false
          }
        }
      }
      // 占住（多留一圈走道）
      for (let cz = cz0 - 1; cz <= cz1 + 1; cz++) {
        for (let cx = cx0 - 1; cx <= cx1 + 1; cx++) used.add(key(cx, y, cz))
      }
      const p = propsSpawn(name, wall.ox + wx, wall.oz + wz, yaw, wall.oy + y * C, true)
      if (p) {
        placed_.push(p)
        count++
        placedHere++
      }
      return p !== null
    }
    // 靠墙的
    let tries = 0
    for (const c of cells) {
      if (placedHere >= want || tries > 400) break
      const x = c[0], z = c[1]
      for (const dir of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        if (solid(x + dir[0], y + 3, z + dir[1]) && solid(x + dir[0], y + 1, z + dir[1])) {
          tries++
          if (tryPlace(pickWeighted(themeAt(x), r), x, z, dir[0], dir[1])) break
        }
      }
    }
    // 散落的
    let n = 0
    for (let i = cells.length - 1; i >= 0; i--) {
      if (n >= loose) break
      const c = cells[i]
      if (tryPlace(propName(LOOSE[Math.floor(r() * LOOSE.length)]), c[0], c[1], 0, 0)) n++
    }
  }
  return count
}

/** 场地换楼时由 props 清空一起清掉；这里只清自己的列表 */
export function interiorReset(): void {
  placed_ = []
}

export function interiorCount(): number {
  let n = 0
  for (const p of placed_) if (p.alive) n++
  return n
}

export function interiorList(): PropInst[] {
  return placed_
}

/** 楼板被打掉、脚下悬空的道具摔碎（≈ Interior.Update） */
export function interiorUpdate(dt: number): void {
  checkT_ += dt
  if (checkT_ < 0.3 || !groundFn_) return
  checkT_ = 0.0
  for (const p of placed_) {
    if (p.alive && p.miny > 0.05) {
      const cx = (p.minx + p.maxx) * 0.5, cz = (p.minz + p.maxz) * 0.5
      const g = groundFn_(cx, cz, p.miny + 0.05)
      if (g < p.miny - 0.3) propsDamage(p, 999, 99, 0, 0)
    }
  }
}
