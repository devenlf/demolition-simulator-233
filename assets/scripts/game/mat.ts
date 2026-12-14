// ≈ 原版 scripts/Game/Mat.lua 里和颜色 / 材质参数有关的纯计算（不建 Material）+ Wall.SlotMaterial + Debris 的粉尘色。
//
// 原版每种颜色建一个 Urho Material（PBRNoTexture / PBRNoTextureAlpha / NoTextureUnlit），按参数字符串缓存。
// 这里只产出“材质规格”MatSpec（颜色、粗糙度、金属度、透明度、自发光），渲染层按 spec.key 缓存 Cocos 材质，
// 或直接把 rgba 写进顶点色（格子墙分块网格就是这么做的，见 wall.ts）。
// 建模型零件的 Mat.Model / Mat.Part 属于渲染层，不在这里。
import { CONFIG } from './data/config'

/** Config.Materials 里一种材质的定义（原版 Config.lua 第 11–62 行；城市包楼运行时还会注册克隆出来的，见 synty.registerMaterials） */
export interface MaterialDef {
  name: string
  hardness: number
  hp: number
  value: number
  span?: number
  pattern?: string
  alpha?: number
  loot?: number
  tones: number[][]
  sfx?: string
  roughness?: number
  [k: string]: any
}

/** 材质定义（找不到按红砖算，同原版 `Config.Materials[k] or Config.Materials.brick`） */
export function matDef(key: string): MaterialDef {
  return CONFIG.Materials[key] || CONFIG.Materials.brick
}

/** 材质规格：渲染层按 key 缓存一份 Cocos 材质 */
export interface MatSpec {
  /** 与原版 Mat.lua 缓存键同格式（如 "o0.620_0.200_0.120_0.90_0.00"） */
  key: string
  /** color：PBR 不透明；alpha：PBR 半透明；glow：半透明 + 自发光；unlit：不受光 */
  kind: 'color' | 'alpha' | 'glow' | 'unlit'
  r: number
  g: number
  b: number
  a: number
  roughness: number
  metallic: number
  /** 高光色（灰度；原版 MatSpecColor） */
  spec: number
  /** 自发光色（只有 glow） */
  emissive: number[] | null
}

const cache_ = new Map<string, MatSpec>()

function f(n: number, d: number): string {
  return n.toFixed(d)
}

/** ≈ Mat.Color：不透明纯色（rough 默认 0.8，metal 默认 0） */
export function color(r: number, g: number, b: number, rough = 0.8, metal = 0.0): MatSpec {
  const key = `o${f(r, 3)}_${f(g, 3)}_${f(b, 3)}_${f(rough, 2)}_${f(metal, 2)}`
  let m = cache_.get(key)
  if (!m) {
    m = { key, kind: 'color', r, g, b, a: 1, roughness: rough, metallic: metal, spec: 0.3, emissive: null }
    cache_.set(key, m)
  }
  return m
}

/** ≈ Mat.Alpha：半透明纯色（粗糙度 1） */
export function alpha(r: number, g: number, b: number, a: number): MatSpec {
  const key = `a${f(r, 3)}_${f(g, 3)}_${f(b, 3)}_${f(a, 3)}`
  let m = cache_.get(key)
  if (!m) {
    m = { key, kind: 'alpha', r, g, b, a, roughness: 1, metallic: 0, spec: 0.1, emissive: null }
    cache_.set(key, m)
  }
  return m
}

/** ≈ Mat.Glow：半透明 + 自发光（火光、火花） */
export function glow(r: number, g: number, b: number, a: number): MatSpec {
  const key = `g${f(r, 3)}_${f(g, 3)}_${f(b, 3)}_${f(a, 3)}`
  let m = cache_.get(key)
  if (!m) {
    m = { key, kind: 'glow', r, g, b, a, roughness: 1, metallic: 0, spec: 0, emissive: [r * 1.1, g * 0.75, b * 0.3] }
    cache_.set(key, m)
  }
  return m
}

/** ≈ Mat.Unlit：不受光纯色 */
export function unlit(r: number, g: number, b: number): MatSpec {
  const key = `u${f(r, 3)}_${f(g, 3)}_${f(b, 3)}`
  let m = cache_.get(key)
  if (!m) {
    m = { key, kind: 'unlit', r, g, b, a: 1, roughness: 1, metallic: 0, spec: 0, emissive: null }
    cache_.set(key, m)
  }
  return m
}

/** 金属感的材质（原版 Wall.SlotMaterial：steel / sheet / safe 金属度 0.55） */
function metalOf(matKey: string): number {
  return (matKey === 'steel' || matKey === 'sheet' || matKey === 'safe') ? 0.55 : 0.0
}

/**
 * ≈ Wall.SlotMaterial(matKey, tone, cracked)：一格墙（某材质、第 tone 个色调、是否开裂）的材质。
 * tone 是 1 基（同原版，1..#tones；超出用第 1 个）；开裂（耐久低于 CRACK_RATIO）颜色乘 CRACK_DARKEN。
 */
export function slotMaterial(matKey: string, tone: number, cracked: boolean): MatSpec {
  const def = matDef(matKey)
  const c = def.tones[tone - 1] || def.tones[0]
  const k = cracked ? CONFIG.CRACK_DARKEN : 1.0
  if (def.alpha) return alpha(c[0] * k, c[1] * k, c[2] * k, def.alpha)
  return color(c[0] * k, c[1] * k, c[2] * k, def.roughness, metalOf(matKey))
}

/**
 * ≈ Wall.lua slotStyle：格子墙网格的顶点样式（原版格子墙走 VoxelPBR，粗糙度 / 金属度写在顶点 uv 里）。
 * 和 slotMaterial（碎渣 / 塌落块用的 Mat.Alpha / Mat.Color）只差半透明：粗糙度 = def.roughness ?? 0.1（玻璃 0.1，Mat.Alpha 是 1），金属度 0。
 */
export function slotStyleMaterial(matKey: string, tone: number, cracked: boolean): MatSpec {
  const def = matDef(matKey)
  if (!(def.alpha !== undefined && def.alpha < 1)) return slotMaterial(matKey, tone, cracked)
  const c = def.tones[tone - 1] || def.tones[0]
  const k = cracked ? CONFIG.CRACK_DARKEN : 1.0
  const r = c[0] * k, g = c[1] * k, b = c[2] * k, rough = def.roughness ?? 0.1
  const key = `v${f(r, 3)}_${f(g, 3)}_${f(b, 3)}_${f(def.alpha, 3)}_${f(rough, 2)}`
  let m = cache_.get(key)
  if (!m) {
    m = { key, kind: 'alpha', r, g, b, a: def.alpha, roughness: rough, metallic: 0, spec: 0.1, emissive: null }
    cache_.set(key, m)
  }
  return m
}

/** 粉尘逐渐变淡的 5 档透明度（原版 Debris.lua 第 60 行 DUST_STEPS） */
export const DUST_STEPS = [0.34, 0.26, 0.18, 0.11, 0.05]

const dust_ = new Map<string, MatSpec[]>()

/** ≈ Debris.lua dustFor(key)：某材质粉尘的 5 档半透明材质（颜色 = 第一色调 × 0.6 + 偏灰白） */
export function dustMaterials(key: string): MatSpec[] {
  let list = dust_.get(key)
  if (list) return list
  const c = matDef(key).tones[0]
  const r = c[0] * 0.6 + 0.35, g = c[1] * 0.6 + 0.33, b = c[2] * 0.6 + 0.30
  list = DUST_STEPS.map(a => alpha(Math.min(r, 1), Math.min(g, 1), Math.min(b, 1), a))
  dust_.set(key, list)
  return list
}

/** 金币（原版 Debris.Init：Mat.Color(1.0, 0.78, 0.18, 0.35, 0.85)） */
export function coinMaterial(): MatSpec {
  return color(1.0, 0.78, 0.18, 0.35, 0.85)
}

/** 火花碎屑（原版 Debris.Init：Mat.Unlit(1.0, 0.85, 0.35)） */
export function sparkMaterial(): MatSpec {
  return unlit(1.0, 0.85, 0.35)
}

// ---------------------------------------------------------------- 材质键的 UTF-8 字节信息
// 原版用 #matKey、m:byte(1)、m:byte(#m) 算色调哈希和分组槽号（Lua 字符串按 UTF-8 字节算）。
// 城市包楼的材质键里带中文显示名（如 "wall:SM_Bld_House_01@brick/12/砖墙"），JS 的 length 是 UTF-16 长度，要换成字节。

export interface KeyBytes {
  /** UTF-8 字节数（Lua #s） */
  len: number
  /** 第一个字节（Lua s:byte(1)） */
  first: number
  /** 最后一个字节（Lua s:byte(#s)） */
  last: number
}

const keyBytes_ = new Map<string, KeyBytes>()

/** 字符串的 UTF-8 字节（不依赖 TextEncoder，小游戏环境不一定有） */
export function utf8Bytes(s: string): number[] {
  const out: number[] = []
  for (let i = 0; i < s.length; i++) {
    let c = s.charCodeAt(i)
    if (c >= 0xd800 && c <= 0xdbff && i + 1 < s.length) {
      const d = s.charCodeAt(i + 1)
      if (d >= 0xdc00 && d <= 0xdfff) { c = 0x10000 + ((c - 0xd800) << 10) + (d - 0xdc00); i++ }
    }
    if (c < 0x80) out.push(c)
    else if (c < 0x800) out.push(0xc0 | (c >> 6), 0x80 | (c & 63))
    else if (c < 0x10000) out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63))
    else out.push(0xf0 | (c >> 18), 0x80 | ((c >> 12) & 63), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63))
  }
  return out
}

/** 材质键的 UTF-8 字节数、首字节、末字节（缓存） */
export function keyBytes(s: string): KeyBytes {
  let k = keyBytes_.get(s)
  if (!k) {
    const b = utf8Bytes(s)
    k = { len: b.length, first: b.length ? b[0] : 0, last: b.length ? b[b.length - 1] : 0 }
    keyBytes_.set(s, k)
  }
  return k
}
