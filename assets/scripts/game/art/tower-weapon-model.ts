// 爬塔武器的第一人称模型 ≈ 原版 2bf27d7 Tools.lua 第 1065–1092 行 buildTowerHammer（MeshData.BuildNode + 双手手套）。
// 原版运行时用 Data/WeaponMeshes/<id>.lua 的三角面表、按槽名套调色板；233 用 tools/weapons 从同一份 .blend 导出的 .glb
// （Body：不透明槽一槽一段 / Body_Glow：glow 槽 / muzzle 空节点；逐三角形和原版一致，见 TOWER-PLAN §6），
// 渲染层读 Cocos 导入的网格，按槽给几何（WeaponMeshData，已换回原版左手系坐标），这里只当几何用，颜色照原版调色板重新套。
//
// glow 槽的自发光：原版每帧改 glowMat 的 MatEmissiveColor = (1.0, 0.76, 0.16) × pulse（pulse 由 tools.ts glowPulse() 给）。
// 233 的材质参数在顶点里（render/light.ts：a_mat.z = 自发光倍数 / 8，种类 3 = 底色 × 倍数），不能每帧改 uniform；
// 这里按 a_mat.z 的 8 位精度（8/255 一级）量化，每一级缓存一份 glow 网格（共用同一份位置 / 法线，只是材质不同），
// 每帧把 Body_Glow 节点的网格换成对应那一级（ModelView 换网格不重建节点）。
// 【移植改动】233 的「底色 × 倍数」只有一个倍数：自发光 = 底色 (1.0, 0.84, 0.26) × pulse，原版是 (1.0, 0.76, 0.16) × pulse
// （红通道一致，绿 / 蓝稍高一点，更偏亮黄）；要逐通道一致需要 chailou.effect 支持自发光色（见 PLAN 第 6 节，校色那一路）。
import { color, MatSpec } from './mat-spec'
import { Builder, BuiltMesh, MeshPart, ModelNode, child, euler, findChild, meshChild, node, v3 } from './meshkit'
import { addGripHand, Palette } from './viewmodels'

/** 一个槽的几何（原版左手系坐标；索引三角形，绕序同原版） */
export interface WeaponMeshSlot {
  /** 槽名（glb 材质名：dark_steel / gold / steel / glow_gold …） */
  name: string
  positions: Float32Array
  normals: Float32Array
  indices: Uint16Array | Uint32Array
}

/** 一把武器的几何（渲染层从 .glb 读出来、换好坐标） */
export interface WeaponMeshData {
  id: string
  /** Body 节点：不透明槽，按 glb 里的顺序 */
  body: WeaponMeshSlot[]
  /** Body_Glow 节点：glow_* 槽 */
  glow: WeaponMeshSlot[]
  /** muzzle 空节点位置（原版坐标） */
  muzzle: [number, number, number] | null
}

/** 武器 id → .glb 文件名（assets/resources/weapons/<名>.glb） */
export const WEAPON_GLB: Record<string, string> = { tower_hammer: 'titan_hammer' }

/** ≈ Mat.Color 再带自发光（种类 3：自发光 = 底色 × mult）；spec 是原版 MatSpecColor 的灰度 */
export function emissiveColor(r: number, g: number, b: number, rough: number, metal: number, spec: number, mult: number): MatSpec {
  const m = color(r, g, b, rough, metal)
  const key = `x${m.key}_${spec.toFixed(3)}_${mult.toFixed(4)}`
  let s = emisCache.get(key)
  if (!s) {
    s = { ...m, key, specular: spec, emissive: [r * mult, g * mult, b * mult] }
    emisCache.set(key, s)
  }
  return s
}
const emisCache = new Map<string, MatSpec>()

/** 原版 Tools.lua 第 1078–1083 行：破城巨锤的调色板（glow_gold 是 1070–1076 行的不透明强自发光材质） */
export function hammerPalette(): Record<string, MatSpec> {
  return {
    dark_steel: color(0.14, 0.16, 0.20, 0.36, 0.86),
    steel: color(0.68, 0.72, 0.78, 0.22, 0.92),
    gold: color(0.96, 0.72, 0.16, 0.18, 0.95),
  }
}
/** glow_gold：MatDiffColor (1.0, 0.84, 0.26)、MatSpecColor (0.25, 0.20, 0.05)（灰度按 Rec.709 ≈ 0.20）、Metallic 0.05、Roughness 0.32 */
const GLOW_RGB: [number, number, number] = [1.0, 0.84, 0.26]
const GLOW_SPEC = 0.2126 * 0.25 + 0.7152 * 0.20 + 0.0722 * 0.05
/** 原版第 1074 行：建材质时的初始自发光 (1.25, 0.86, 0.18)，第一帧 Update 就被 pulse 覆盖 */
const GLOW_INIT = 1.25

/** pulse → a_mat.z 的那一级（8 位、上限 8 倍） */
export function glowLevel(pulse: number): number {
  return Math.max(0, Math.min(255, Math.round(pulse / 8 * 255)))
}

/** 三角形表 → 非索引平面几何（BuiltMesh 的约定：每个三角形 3 个独立顶点） */
function flatPart(s: WeaponMeshSlot, material: MatSpec): MeshPart {
  const n = s.indices.length
  const positions = new Float32Array(n * 3), normals = new Float32Array(n * 3), indices = new Uint32Array(n)
  for (let i = 0; i < n; i++) {
    const k = s.indices[i] * 3
    positions[i * 3] = s.positions[k]; positions[i * 3 + 1] = s.positions[k + 1]; positions[i * 3 + 2] = s.positions[k + 2]
    normals[i * 3] = s.normals[k]; normals[i * 3 + 1] = s.normals[k + 1]; normals[i * 3 + 2] = s.normals[k + 2]
    indices[i] = i
  }
  return { positions, normals, indices, material }
}

/** 一把武器的 glow 网格按级缓存（同一份几何，换材质） */
interface GlowCache { geo: MeshPart[]; levels: Map<number, BuiltMesh> }
const glowCaches = new WeakMap<ModelNode, GlowCache>()

/**
 * ≈ buildTowerHammer：parent 下建 tower_hammer 节点（Body 不透明三槽 / Body_Glow / Hands 双手手套 / muzzle）。
 * 槽名不认识的退回钢色（同原版导出脚本「槽为空回退 steel」）。
 */
export function buildTowerHammer(parent: ModelNode, P: Palette, data: WeaponMeshData): ModelNode {
  const n = child(parent, 'tower_hammer')
  const pal = hammerPalette()
  const body = node('Body')
  body.castShadows = false
  body.mesh = { parts: data.body.map(s => flatPart(s, pal[s.name] ?? pal.steel)) }
  n.children.push(body)
  const glowNode = node('Body_Glow')
  glowNode.castShadows = false
  n.children.push(glowNode)
  const geo = data.glow.map(s => flatPart(s, emissiveColor(GLOW_RGB[0], GLOW_RGB[1], GLOW_RGB[2], 0.32, 0.05, GLOW_SPEC, GLOW_INIT)))
  glowCaches.set(glowNode, { geo, levels: new Map() })
  setWeaponGlow(n, GLOW_INIT)
  // 原版第 1086–1090 行：补全双手劳保手套（对齐大锤双持规范）
  const hb = new Builder()
  addGripHand(hb, P, v3(0, -0.05, 0), null, 1.15)
  addGripHand(hb, P, v3(0, 0.24, 0), euler(0, 180, 0), 1.15)
  meshChild(n, 'Hands', hb, false)
  if (data.muzzle) child(n, 'muzzle', [data.muzzle[0], data.muzzle[1], data.muzzle[2]])
  return n
}

/**
 * 每帧调 glow 槽亮度（≈ hammerGlowMat_:SetShaderParameter("MatEmissiveColor", rgb × pulse)）：把 Body_Glow 的网格换成这一级的
 * （ModelView.updateModel 发现网格换了只换 MeshRenderer.mesh）。返回这一帧实际用的倍数（量化后）。
 */
export function setWeaponGlow(model: ModelNode, pulse: number): number {
  const g = findChild(model, 'Body_Glow', true)
  const c = g ? glowCaches.get(g) : undefined
  if (!g || !c || c.geo.length === 0) return 0
  const lv = glowLevel(pulse)
  let m = c.levels.get(lv)
  if (!m) {
    const mult = lv * 8 / 255
    const mat = emissiveColor(GLOW_RGB[0], GLOW_RGB[1], GLOW_RGB[2], 0.32, 0.05, GLOW_SPEC, mult)
    m = { parts: c.geo.map(p => ({ positions: p.positions, normals: p.normals, indices: p.indices, material: mat })) }
    c.levels.set(lv, m)
  }
  g.mesh = m
  return lv * 8 / 255
}

/** 这把武器的 glow 网格缓存了几级（测试 / 性能面板） */
export function weaponGlowLevels(model: ModelNode): number {
  const g = findChild(model, 'Body_Glow', true)
  const c = g ? glowCaches.get(g) : undefined
  return c ? c.levels.size : 0
}
