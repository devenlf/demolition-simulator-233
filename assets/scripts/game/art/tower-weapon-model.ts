// 爬塔武器的第一人称模型 ≈ 原版 2bf27d7 Tools.lua 第 1065–1092 行 buildTowerHammer（MeshData.BuildNode + 双手手套）。
// 原版运行时用 Data/WeaponMeshes/<id>.lua 的三角面表、按槽名套调色板；233 用 tools/weapons 从同一份 .blend 导出的 .glb
// （Body：不透明槽一槽一段 / Body_Glow：glow 槽 / muzzle 空节点；逐三角形和原版一致，见 TOWER-PLAN §6），
// 渲染层读 Cocos 导入的网格，按槽给几何（WeaponMeshData，已换回原版左手系坐标），这里只当几何用，颜色照原版调色板重新套。
//
// glow 槽的自发光：原版每帧改 glowMat 的 MatEmissiveColor = (1.0, 0.76, 0.16) × pulse（pulse 由 tools.ts glowPulse() 给）。
// 233 照原版：glow_gold 是不透明自发光材质 opaqueGlow（底色 (1.0, 0.84, 0.26)、MatSpecColor 最大分量 0.25、金属 0.05、粗糙 0.32），
// 自发光色走自发光通道 glowChannel（mat-spec.ts）：渲染层给这一路单独一个材质、每帧改 uniform（chailou.effect emisColor），
// 颜色逐通道和原版一样、亮度不量化，也不用每级缓存一份网格（port/fxcolor 前是「底色 × 倍数」写进顶点、8/255 一级换网格，
// 发光色因此是 (1.0, 0.84, 0.26) × pulse，比原版偏亮黄）。
// 爬塔超级武器（M4，原版 TowerArsenal.BuildMeshView / Arsenal/*.lua）照同一个办法：glow 槽 = opaqueGlow(glowChannel(…), glowRgb…)，
// 每帧 setGlowPulse(通道, colors.glow, pulse)（见 PLAN 第 4 节 port/fxcolor）。
import { color, glowChannel, GlowChannel, MatSpec, opaqueGlow } from './mat-spec'
import { Builder, MeshPart, ModelNode, child, euler, findChild, meshChild, node, v3 } from './meshkit'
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

/**
 * 武器 id → .glb 文件名（assets/resources/weapons/<名>.glb）。破城巨锤开机就读；超级武器第一次装备时才读（懒加载，main/arsenal-glue.ts）。
 * M4a 五把（BuildMeshView：导出数据 viewSpec 套调色板）；M4b 四把（自建调色板：模块里的 W.BuildView）
 */
export const WEAPON_GLB: Record<string, string> = {
  tower_hammer: 'titan_hammer',
  chain_hammer: 'chain_hammer', cluster_gun: 'cluster_gun', flail: 'flail', railgun: 'railgun', quake_piler: 'quake_piler',
  black_hole: 'black_hole', airstrike: 'airstrike', tornado: 'tornado', nuke: 'nuke',
}

/** 原版 Tools.lua 第 1078–1083 行：破城巨锤的调色板（glow_gold 是 1070–1076 行的不透明强自发光材质，见 hammerGlowMat） */
export function hammerPalette(): Record<string, MatSpec> {
  return {
    dark_steel: color(0.14, 0.16, 0.20, 0.36, 0.86),
    steel: color(0.68, 0.72, 0.78, 0.22, 0.92),
    gold: color(0.96, 0.72, 0.16, 0.18, 0.95),
  }
}

/** 原版第 1670 行：每帧 MatEmissiveColor = HAMMER_GLOW_RGB × pulse */
export const HAMMER_GLOW_RGB: readonly [number, number, number] = [1.0, 0.76, 0.16]
/** 原版第 1074 行：建材质时的初始自发光（第一帧 Update 就被 pulse 覆盖） */
const HAMMER_GLOW_INIT: readonly [number, number, number] = [1.25, 0.86, 0.18]

/**
 * 原版第 1070–1076 行 glowMat（hammerGlowMat_，全局一个）：PBRNoTexture、MatDiffColor (1.0, 0.84, 0.26)、MatSpecColor (0.25, 0.20, 0.05)
 * （原版运行时 F0 = 0.08 × 最大分量 → 0.25）、Metallic 0.05、Roughness 0.32、自发光走通道 'tower_hammer.glow_gold'。
 */
export function hammerGlowMat(): MatSpec {
  const ch = glowChannel('tower_hammer.glow_gold', HAMMER_GLOW_INIT, 1)
  return opaqueGlow(ch, 1.0, 0.84, 0.26, 0.32, 0.05, 0.25)
}

/** 一路自发光这一帧的颜色（≈ glowMat:SetShaderParameter("MatEmissiveColor", rgb × pulse)；渲染层 updateModel 时把它推进 uniform） */
export function setGlowPulse(ch: GlowChannel, rgb: readonly number[], pulse: number) {
  ch.rgb[0] = rgb[0]; ch.rgb[1] = rgb[1]; ch.rgb[2] = rgb[2]
  ch.mult = pulse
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
  const gm = hammerGlowMat()
  const ch = gm.glow!
  ch.rgb[0] = HAMMER_GLOW_INIT[0]; ch.rgb[1] = HAMMER_GLOW_INIT[1]; ch.rgb[2] = HAMMER_GLOW_INIT[2]; ch.mult = 1
  if (data.glow.length) glowNode.mesh = { parts: data.glow.map(s => flatPart(s, gm)) }
  // 原版第 1086–1090 行：补全双手劳保手套（对齐大锤双持规范）
  const hb = new Builder()
  addGripHand(hb, P, v3(0, -0.05, 0), null, 1.15)
  addGripHand(hb, P, v3(0, 0.24, 0), euler(0, 180, 0), 1.15)
  meshChild(n, 'Hands', hb, false)
  if (data.muzzle) child(n, 'muzzle', [data.muzzle[0], data.muzzle[1], data.muzzle[2]])
  return n
}

/** 这把武器 glow 槽的自发光通道（没有 glow 槽 / 不是 opaqueGlow 的给 null） */
export function weaponGlowChannel(model: ModelNode): GlowChannel | null {
  const g = findChild(model, 'Body_Glow', true)
  const p = g && g.mesh ? g.mesh.parts[0] : undefined
  return p && p.material.glow ? p.material.glow : null
}

/**
 * 每帧调 glow 槽亮度（≈ 第 1670 行 hammerGlowMat_:SetShaderParameter("MatEmissiveColor", (1.0, 0.76, 0.16) × pulse)）：只改自发光通道，
 * 网格不动（ModelView.updateModel 把通道推进材质 uniform）。返回这一帧的倍数（不量化；没有 glow 槽返回 0）。
 */
export function setWeaponGlow(model: ModelNode, pulse: number): number {
  const ch = weaponGlowChannel(model)
  if (!ch) return 0
  setGlowPulse(ch, HAMMER_GLOW_RGB, pulse)
  return pulse
}
