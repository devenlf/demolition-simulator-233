// 材质参数 → 顶点属性（纯计算，不 import 'cc'，node 里能测）。光照本身在 shader 里算（resources/effects/chailou.effect），
// 参数表在 look.ts。
//
// 统一的顶点格式（所有画质一样，换画质只换材质的 define，不重建网格）：
//   a_normal RGBA8：xyz = 法线 × 0.5 + 0.5（Cocos 坐标）、w = 粗糙度
//   a_color  RGBA8：rgb = √底色（线性值开平方存，暗部精度够；shader 里平方）、a = 透明度
//   a_mat    RGBA8：x = 金属度、y = 高光强度（原版 MatSpecColor 灰度 / VoxelPBR SPECULAR）、z = 自发光倍数 / 8、w = 种类 × 64
//            种类：0 受光、1 不受光（Mat.Unlit、NoTextureAdd）、2 发光（Mat.Glow：自发光 = 底色 ×(1.1, 0.75, 0.3)）、3 自发光 = 底色 × 倍数
//
// 低画质的逐顶点光照（原来在 CPU 上按半球光「烘焙公式」烘进顶点色；现在在顶点着色器里按同一张参数表算，lowLinear 是 JS 版，测试对照用）：
//   线性光照 = 底色 ×（1 - 金属度）×（SH(N) × 环境强度 + 太阳 × max(0, N·L) / π）+ F0 × SH 环境反射(N)（地平线以下混成地面色）× 环境强度 / (a² + 1)
//            F0 = 0.08 × 高光强度（非金属）→ 底色（金属），a = 粗糙度²
//   屏幕色 = sRGB(ACES(线性光照 × 贴图(平方解码) 混雾))，同高画质出屏
import type { Look } from './look'
import { LOOK_DAY, matGlowBloom, shEvalPacked, shUniforms, sunFromUrhoDir, toScreen } from './look'

export type { RGB } from './look'

/** 材质的光照参数（三种 MatSpec 统一成这个）：kind 决定走哪条路 */
export interface ShadeMat {
  /** lit：受光（PBR 纯色）；tex：贴图集（底色 = 贴图）；unlit / add：不受光（颜色原样）；glow：受光 + 自发光 */
  kind: 'lit' | 'tex' | 'unlit' | 'add' | 'glow'
  r: number
  g: number
  b: number
  a: number
  /** 高光灰度（原版 MatSpecColor）：Mat.Color 0.3、Mat.Alpha 0.1、glow 0、格子墙 VoxelPBR 0.5、贴图集 PBRDiff 默认 0.5 */
  spec: number
  metal: number
  rough: number
  emissive?: number[] | null
}

// ---------------------------------------------------------------- 顶点属性编码

const clamp01 = (v: number) => (v > 0 ? (v < 1 ? v : 1) : 0)
const byte = (v: number) => Math.round(clamp01(v) * 255)

/** 种类编码（a_mat.w） */
export const KIND_LIT = 0, KIND_UNLIT = 1, KIND_GLOW = 2, KIND_EMIT = 3

/** 一个材质的 a_mat 四个字节（metal, spec, 自发光 / 8, 种类 × 64）和底色是否要换掉（贴图集 = 白） */
export interface MatBytes { m0: number; m1: number; m2: number; m3: number; rough: number }

const matBytesCache = new WeakMap<ShadeMat, MatBytes>()

/** 材质 → a_mat 字节 + 粗糙度字节（按对象缓存） */
export function matBytes(m: ShadeMat): MatBytes {
  let b = matBytesCache.get(m)
  if (b) return b
  let kind = KIND_LIT, emis = 0
  if (m.kind === 'unlit' || m.kind === 'add') kind = KIND_UNLIT
  else if (m.emissive && (m.emissive[0] > 0 || m.emissive[1] > 0 || m.emissive[2] > 0)) {
    const e = m.emissive
    const glowLike = Math.abs(e[0] - m.r * 1.1) < 1e-4 && Math.abs(e[1] - m.g * 0.75) < 1e-4 && Math.abs(e[2] - m.b * 0.3) < 1e-4
    if (glowLike) { kind = KIND_GLOW; emis = 1 } else {
      kind = KIND_EMIT
      // 自发光 = 底色 × 倍数（光墙 emissiveAlpha、原版 Tools.MakeGlowMat 都是这个形状）：取最大的那个比值
      emis = Math.max(m.r > 1e-4 ? e[0] / m.r : 0, m.g > 1e-4 ? e[1] / m.g : 0, m.b > 1e-4 ? e[2] / m.b : 0)
    }
  }
  const metal = kind === KIND_UNLIT ? 0 : m.metal
  const spec = kind === KIND_UNLIT ? 0 : m.spec
  b = { m0: byte(metal), m1: byte(spec), m2: byte(emis / 8), m3: kind * 64, rough: byte(m.rough) }
  matBytesCache.set(m, b)
  return b
}

/**
 * 写一个顶点的三组属性（o4 = 顶点下标 × 4）：法线（Cocos 坐标、单位向量）+ 粗糙度、底色 + 透明度、材质。
 * 贴图集（kind 'tex'）的底色是白（颜色来自贴图）。
 */
export function encodeVertex(col: Uint8Array, nrm: Uint8Array, mat: Uint8Array, o4: number, m: ShadeMat,
  nx: number, ny: number, nz: number, mb: MatBytes = matBytes(m)) {
  nrm[o4] = Math.round((nx * 0.5 + 0.5) * 255)
  nrm[o4 + 1] = Math.round((ny * 0.5 + 0.5) * 255)
  nrm[o4 + 2] = Math.round((nz * 0.5 + 0.5) * 255)
  nrm[o4 + 3] = mb.rough
  if (m.kind === 'tex') {
    col[o4] = col[o4 + 1] = col[o4 + 2] = 255
  } else {
    col[o4] = byte(Math.sqrt(clamp01(m.r)))
    col[o4 + 1] = byte(Math.sqrt(clamp01(m.g)))
    col[o4 + 2] = byte(Math.sqrt(clamp01(m.b)))
  }
  col[o4 + 3] = byte(m.a)
  mat[o4] = mb.m0; mat[o4 + 1] = mb.m1; mat[o4 + 2] = mb.m2; mat[o4 + 3] = mb.m3
}

// ---------------------------------------------------------------- 低画质逐顶点光照（JS 版，和 chailou.effect 的低画质顶点着色器一样）

/** 线性 → 2.2 次方编码，截到 0–1 */
export function linToSrgb(v: number): number {
  if (!(v > 0)) return 0
  if (v >= 1) return 1
  return Math.pow(v, 1 / 2.2)
}

export function srgbToLin(v: number): number {
  return v > 0 ? Math.pow(v, 2.2) : 0
}

let sh_: number[] | null = null
const lerp = (a: number, b: number, t: number) => a + (b - a) * t

/**
 * 一个面（法线，Cocos 坐标，单位向量）的线性光照写进 out[0..2]；返回 out。公式见文件头。
 * 底色按顶点里存的精度（√ 后 8 位）算，和 shader 里一样；贴图集按白贴图算。
 */
export function lowLinear(m: ShadeMat, nx: number, ny: number, nz: number, out: number[], look: Look = LOOK_DAY): number[] {
  const q = (v: number) => { const s = Math.round(Math.sqrt(clamp01(v)) * 255) / 255; return s * s }
  const r = m.kind === 'tex' ? 1 : q(m.r), g = m.kind === 'tex' ? 1 : q(m.g), b = m.kind === 'tex' ? 1 : q(m.b)
  if (m.kind === 'unlit' || m.kind === 'add') {
    out[0] = r; out[1] = g; out[2] = b
    return out
  }
  const sh = sh_ || (sh_ = shUniforms())
  const E = shEvalPacked(sh, nx, ny, nz)
  const s = sunFromUrhoDir(look.sunDirUrho)
  const k = Math.max(0, nx * s[0] + ny * s[1] + nz * s[2]) / Math.PI
  const amb = look.ambientIntensity, sb = look.sunBrightness
  const mb = matBytes(m)
  const metal = mb.m0 / 255, spec = mb.m1 / 255
  const rough = Math.min(1, Math.max(0.04, mb.rough / 255)), a = rough * rough
  const gl = 1 - rough
  // 环境反射：按法线取 SH（越光滑一阶 / 二阶越放大，和高画质一样的放大，只是方向用法线不用反射向量），地平线以下混成地面色（同 chailou.effect groundMix）
  const g1 = lerp(1, look.envL1Gain, gl), g2 = lerp(1, look.envL2Gain, gl)
  const c = [sh[3], sh[15], sh[27]]
  const t = Math.min(1, Math.max(0, (0.4 * rough - ny) / Math.max(1e-3, look.envGround.width)))
  const ws = t * t * (3 - 2 * t) * Math.min(1, Math.max(0, (0.75 - rough) * 3.3333))
  const env = [0, 1, 2].map(ch => {
    const o = ch * 12
    const l1 = sh[o] * nx + sh[o + 1] * ny + sh[o + 2] * nz
    const l2 = sh[o + 4] * nx * nx + sh[o + 5] * ny * ny + sh[o + 6] * nz * nz + sh[o + 8] * nx * ny + sh[o + 9] * ny * nz + sh[o + 10] * nx * nz
    const v = Math.max(0, c[ch] + l1 * g1 + l2 * g2)
    return lerp(v, look.envGround.color[ch], ws) * amb * look.envSpecScale
  })
  const alb = [r, g, b]
  for (let ch = 0; ch < 3; ch++) {
    const light = E[ch] * amb + look.sunColor[ch] * sb * k
    const F0 = lerp(0.08 * spec, alb[ch], metal)
    out[ch] = alb[ch] * (1 - metal) * light + F0 * env[ch] / (a * a + 1)
  }
  if (mb.m3 === KIND_GLOW * 64) { out[0] += r * 1.1; out[1] += g * 0.75; out[2] += b * 0.3 }
  else if (mb.m3 === KIND_EMIT * 64) { const e = mb.m2 / 255 * 8; out[0] += r * e; out[1] += g * e; out[2] += b * e }
  return out
}

/** 低画质屏幕色（0–255，没算雾）：贴图集按白贴图算 */
export function lowScreen(m: ShadeMat, nx: number, ny: number, nz: number, look: Look = LOOK_DAY): number[] {
  return toScreen(lowLinear(m, nx, ny, nz, [0, 0, 0], look), look.exposure).map(v => Math.round(v * 255))
}

// ---------------------------------------------------------------- 三种 MatSpec → ShadeMat

/** game/art/mat-spec.ts 的 MatSpec（程序模型）。叠加（原版 NoTextureAdd）：不受光、颜色原样，混合在材质里（chailou.effect 技术 2） */
export function fromArtMat(m: { kind: string; r: number; g: number; b: number; a: number; roughness: number; metallic: number; specular: number; emissive: number[] | null }): ShadeMat {
  if (m.kind === 'add') return { kind: 'add', r: m.r, g: m.g, b: m.b, a: 1, spec: 0, metal: 0, rough: 1, emissive: null }
  const kind = m.kind === 'color' || m.kind === 'alpha' ? 'lit' : m.kind === 'glow' ? 'glow' : 'unlit'
  return { kind, r: m.r, g: m.g, b: m.b, a: m.a, spec: m.specular, metal: m.metallic, rough: m.roughness, emissive: m.emissive }
}

/** game/scene-spec.ts 的 MatSpec（场景清单） */
export function fromSceneMat(m: { kind: string; r: number; g: number; b: number; a?: number; rough?: number; metal?: number }): ShadeMat {
  if (m.kind === 'unlit') return { kind: 'unlit', r: m.r, g: m.g, b: m.b, a: 1, spec: 0, metal: 0, rough: 1 }
  if (m.kind === 'alpha') return { kind: 'lit', r: m.r, g: m.g, b: m.b, a: m.a ?? 1, spec: 0.1, metal: 0, rough: 1 }
  return { kind: 'lit', r: m.r, g: m.g, b: m.b, a: 1, spec: 0.3, metal: m.metal ?? 0, rough: m.rough ?? 0.8 }
}

/**
 * game/mat.ts 的 MatSpec（格子 / 碎渣）。格子墙在原版是 VoxelPBR（顶点色 = 底色、SPECULAR 0.5、粗糙度下限 0.04），
 * 碎渣 / 粉尘 / 金币是 Mat.Color / Mat.Alpha / Mat.Unlit；voxel = true 按 VoxelPBR 的高光强度。
 */
export function fromCellMat(m: { kind: string; r: number; g: number; b: number; a: number; roughness: number; metallic: number; spec: number; emissive: number[] | null }, voxel = false): ShadeMat {
  const kind = m.kind === 'glow' ? 'glow' : m.kind === 'unlit' ? 'unlit' : 'lit'
  const spec = voxel && kind === 'lit' ? VOXEL_SPECULAR : m.spec
  return { kind, r: m.r, g: m.g, b: m.b, a: m.a, spec, metal: m.metallic, rough: voxel ? Math.max(0.04, m.roughness) : m.roughness, emissive: m.emissive }
}

/** 原版 VoxelPBR.shader 的 specular_value 默认 0.5 */
export const VOXEL_SPECULAR = 0.5

/** 贴图集（城市包外壳）：原版 PBRDiff，粗糙 0.9、金属 0、MatSpecColor 用技术默认 0.5 */
export const TEX_MAT: ShadeMat = { kind: 'tex', r: 1, g: 1, b: 1, a: 1, spec: 0.5, metal: 0, rough: 0.9 }

/** 顶点色已经是底色（格子面 / 断面：颜色由 wall.ts 算好）：按这个材质的高光 / 金属度 */
export function withColor(m: ShadeMat, r: number, g: number, b: number, a: number, out: ShadeMat): ShadeMat {
  out.kind = m.kind; out.r = r; out.g = g; out.b = b; out.a = a
  out.spec = m.spec; out.metal = m.metal; out.rough = m.rough; out.emissive = m.emissive
  return out
}

/** 混合方式：不透明 / 半透明 / 叠加（决定用哪个 Cocos 材质） */
export type BlendMode = 'opaque' | 'alpha' | 'add'
export function blendOf(m: ShadeMat): BlendMode {
  if (m.kind === 'add') return 'add'
  return m.a < 0.999 ? 'alpha' : 'opaque'
}

const bloomCache = new WeakMap<ShadeMat, boolean>()
/**
 * 半透明 Mat.Glow（自发光 = 底色 ×(1.1, 0.75, 0.3)）里原版合成后够亮、进光晕的（look.ts matGlowBloom：只有 Lv30 震裂区圆盘）：
 * 合批时单独一份、用发光件变体的材质（render/meshes.ts GlowVariant 'bloom'）。光墙（自定自发光）、火球、金箱光柱都不进。
 */
export function bloomOf(m: ShadeMat): boolean {
  let b = bloomCache.get(m)
  if (b === undefined) {
    b = m.kind === 'glow' && blendOf(m) === 'alpha' && matBytes(m).m3 === KIND_GLOW * 64 && matGlowBloom(m)
    bloomCache.set(m, b)
  }
  return b
}
