// 超级武器第一人称模型 ≈ 原版 2bf27d7 TowerArsenal.BuildMeshView（第 332–384 行）+ MeshData.BuildNode / ResolveMaterial + Tools.MakeGlowMat / AttachHands：
//   Body（不透明槽）+ Body_Glow（glow_* 槽，不透明自发光）+ Hands（黄色劳保手套，按 viewSpec.grips）+ muzzle。
// 几何来自 tools/weapons 从原版 .blend 导出的 .glb（逐三角形和原版 Data/WeaponMeshes 一致，见 TOWER-PLAN §6；渲染层读出来换回原版坐标），
// 颜色照原版调色板重套（导出数据 viewSpec：mainSlot / mainRgb / mainRough / mainMetal、glowSlot / glowRgb / glowMult、grips）：
//   通用槽 dark_steel / steel / gunmetal = 工具调色板（viewmodels.ts palette()），iron_black = Mat.Color(0.10, 0.11, 0.13, 0.34, 0.88)，
//   调色板里没有的槽：glow_* 按 MeshData GLOW_PRESETS 不受光，其余 Mat.Color(0.55, 0.58, 0.62, 0.35, 0.8)（这 5 把用不到）。
// glow 槽 = Tools.MakeGlowMat(glowRgb, glowMult)（底色 = glowRgb、MatSpecColor = glowRgb × 0.25 → 取最大分量、金属 0.05、粗糙 0.32）
//   → opaqueGlow(glowChannel('<id>.glow', glowRgb, glowMult), …)；之后每帧 setGlowPulse(通道, W.colors.glow, pulse)（原版 collectArsenalGlows 用的是 colors.glow，
//   不是 viewSpec.glowRgb：集束枪两者不同 (1.00, 0.22, 0.01) / (1.00, 0.20, 0.01)，照原版）。
// 纯逻辑，不 import 'cc'。
import { Builder, ModelNode, MeshPart, child, euler, findChild, meshChild, node, v3 } from '../../art/meshkit'
import { color, glowChannel, opaqueGlow, unlit, GlowChannel, MatSpec } from '../../art/mat-spec'
import { addGripHand, Palette } from '../../art/viewmodels'
import type { WeaponMeshData, WeaponMeshSlot } from '../../art/tower-weapon-model'

/** MeshData.lua GLOW_PRESETS（调色板没覆盖的 glow_* 槽，不受光） */
const GLOW_PRESETS: Record<string, [number, number, number]> = {
  gold: [1.00, 0.85, 0.25], yellow: [1.00, 0.90, 0.20], cyan: [0.25, 0.94, 1.00], orange: [1.00, 0.52, 0.14], red: [1.00, 0.20, 0.16],
  magenta: [0.96, 0.24, 0.88], violet: [0.68, 0.36, 1.00], green: [0.28, 0.96, 0.44], blue: [0.28, 0.68, 1.00], white: [0.96, 0.98, 1.00],
}

/** ≈ MeshData.ResolveMaterial */
function resolveMat(name: string, pal: Record<string, MatSpec>): MatSpec {
  if (pal[name]) return pal[name]
  if (name.slice(0, 5) === 'glow_') {
    const c = GLOW_PRESETS[name.slice(5)] ?? GLOW_PRESETS.white
    return unlit(c[0], c[1], c[2])
  }
  if (pal.default) return pal.default
  return color(0.55, 0.58, 0.62, 0.35, 0.8)
}

/** 三角形表 → 非索引平面几何（同 tower-weapon-model.ts flatPart） */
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

/** 这把武器 glow 槽的自发光通道键 */
export function arsenalGlowKey(id: string): string { return id + '.glow' }

/** ≈ BuildMeshView 的调色板（第 344–371 行） */
export function arsenalPalette(spec: any, P: Palette): Record<string, MatSpec> {
  const gRgb: number[] = spec.glowRgb ?? [0.3, 0.9, 1.0]
  const mult = spec.glowMult ?? 1.30
  const ch = glowChannel(arsenalGlowKey(spec.id), gRgb, mult)
  // Tools.MakeGlowMat(r, g, b, mult)：MatSpecColor = rgb × 0.25（原版运行时 F0 取最大分量）
  const glowMat = opaqueGlow(ch, gRgb[0], gRgb[1], gRgb[2], 0.32, 0.05, Math.max(gRgb[0], gRgb[1], gRgb[2]) * 0.25)
  const pal: Record<string, MatSpec> = {
    dark_steel: P.darkSteel,
    steel: P.steel,
    gunmetal: P.gunmetal,
    iron_black: color(0.10, 0.11, 0.13, 0.34, 0.88),
  }
  if (spec.mainSlot && spec.mainRgb) pal[spec.mainSlot] = color(spec.mainRgb[0], spec.mainRgb[1], spec.mainRgb[2], spec.mainRough ?? 0.30, spec.mainMetal ?? 0.45)
  if (spec.accentSlot && spec.accentRgb) pal[spec.accentSlot] = color(spec.accentRgb[0], spec.accentRgb[1], spec.accentRgb[2], spec.accentRough ?? 0.28, spec.accentMetal ?? 0.65)
  if (spec.glowSlot) pal[spec.glowSlot] = glowMat
  return pal
}

/**
 * ≈ W.BuildView(parent, P) → TowerArsenal.BuildMeshView(VIEW_SPEC, parent, P, W)：parent 下建 <id> 节点
 * （Body / Body_Glow / Hands / muzzle）。spec = 导出数据的 viewSpec；data = .glb 读出来的几何
 */
export function buildArsenalMeshView(spec: any, parent: ModelNode, P: Palette, data: WeaponMeshData): ModelNode {
  const n = child(parent, spec.id)
  const pal = arsenalPalette(spec, P)
  // MeshData.BuildNode：不透明槽一个节点、glow_* 槽 Body_Glow（不投影）
  const body = node('Body')
  body.castShadows = false
  if (data.body.length) body.mesh = { parts: data.body.map(s => flatPart(s, resolveMat(s.name, pal))) }
  n.children.push(body)
  if (data.glow.length) {
    const g = node('Body_Glow')
    g.castShadows = false
    g.mesh = { parts: data.glow.map(s => flatPart(s, resolveMat(s.name, pal))) }
    n.children.push(g)
  }
  // P.AttachHands(n, spec.grips) → Tools.AttachHands：每个握点一只手套
  if (spec.grips && spec.grips.length > 0) {
    const hb = new Builder()
    for (const gp of spec.grips) {
      const rot = gp.rot && gp.rot.euler ? euler(gp.rot.euler[0], gp.rot.euler[1], gp.rot.euler[2]) : null
      addGripHand(hb, P, v3(gp.pos.x, gp.pos.y, gp.pos.z), rot, gp.scale ?? 1.0)
    }
    meshChild(n, 'Hands', hb, false)
  }
  const mp = data.muzzle
  child(n, 'muzzle', mp ? [mp[0], mp[1], mp[2]] : [0, 0.1, 0.6])
  return n
}

/**
 * ≈ 原版 P.MakeGlow(rgb, mult) → Tools.MakeGlowMat（Tools.lua 第 1100–1110 行）：M4b 四把 BuildView 的 glow 槽（自建调色板，不走 BuildMeshView）。
 * 底色 = rgb、MatSpecColor = rgb × 0.25（原版运行时 F0 取最大分量）、金属 0.05、粗糙 0.32；自发光走通道 '<id>.glow'，之后每帧 colors.glow × 呼吸
 */
export function m4bGlowMat(id: string, rgb: readonly number[], mult: number): MatSpec {
  return opaqueGlow(glowChannel(arsenalGlowKey(id), rgb, mult), rgb[0], rgb[1], rgb[2], 0.32, 0.05, Math.max(rgb[0], rgb[1], rgb[2]) * 0.25)
}

/**
 * ≈ 原版 _shared.lua Shared.BuildWeaponView（第 217–230 行，M4b 四把用）：parent 下建 <id> 节点——MeshData.BuildNode(n, "Body", data, pal)
 * （Body 不透明槽 / Body_Glow glow 槽 / muzzle）+ 手套：主手 (0, -0.008, 0) 转 (-14, 0, 0) × 0.96，前手 foreGrip 转 (12, 14, 0) × 0.90。
 * pal = 各武器模块自己的调色板（槽名 → 材质），调色板里没有的 glow_* 槽按 MeshData GLOW_PRESETS 不受光
 */
export function buildM4bWeaponView(id: string, parent: ModelNode, P: Palette, data: WeaponMeshData, pal: Record<string, MatSpec>,
  foreGrip: { x: number; y: number; z: number } | null): ModelNode {
  const n = child(parent, id)
  const body = node('Body')
  body.castShadows = false
  if (data.body.length) body.mesh = { parts: data.body.map(s => flatPart(s, resolveMat(s.name, pal))) }
  n.children.push(body)
  if (data.glow.length) {
    const g = node('Body_Glow')
    g.castShadows = false
    g.mesh = { parts: data.glow.map(s => flatPart(s, resolveMat(s.name, pal))) }
    n.children.push(g)
  }
  const mp = data.muzzle
  if (mp) child(n, 'muzzle', [mp[0], mp[1], mp[2]])
  const hb = new Builder()
  addGripHand(hb, P, v3(0, -0.008, 0.0), euler(-14, 0, 0), 0.96)
  if (foreGrip) addGripHand(hb, P, v3(foreGrip.x, foreGrip.y, foreGrip.z), euler(12, 14, 0), 0.90)
  meshChild(n, 'Hands', hb, false)
  return n
}

/**
 * ≈ Tools.lua buildFallbackModel（第 1166–1182 行）：模型还没读到 / 读失败时的占位（黑钢长方块 + 一只手套 + muzzle）。
 * 233 浏览器里 .glb 是第一次装备时才读（懒加载），读到之前先用它
 */
export function buildArsenalFallback(id: string, parent: ModelNode, P: Palette): ModelNode {
  const n = child(parent, id + '_fallback')
  const mb = new Builder()
  mb.chamferBox(P.darkSteel, v3(0, 0.02, 0.22), v3(0.09, 0.09, 0.42), 0.012)
  addGripHand(mb, P, v3(0, -0.04, 0.0), null, 0.92)
  meshChild(n, 'Body', mb, false)
  child(n, 'muzzle', [0, 0.02, 0.45])
  return n
}

/** 模型里 glow 槽的自发光通道（Body_Glow 各段的材质，去重；≈ collectArsenalGlows） */
export function arsenalGlowChannels(model: ModelNode): GlowChannel[] {
  const g = findChild(model, 'Body_Glow', true)
  const out: GlowChannel[] = []
  if (g && g.mesh) for (const p of g.mesh.parts) if (p.material.glow && out.indexOf(p.material.glow) < 0) out.push(p.material.glow)
  return out
}
