// 纯色材质参数 ≈ 原版 Game/Mat.lua 的颜色 / 材质部分（不 import 'cc'，只产出参数，渲染层照它建 Cocos 材质）。
//
// 原版五种材质（都没有贴图，方便迁 233）：
//   Mat.Color(r,g,b,rough=0.8,metal=0)  PBRNoTexture.xml          不透明 PBR，MatSpecColor 0.3
//   Mat.Alpha(r,g,b,a)                  PBRNoTextureAlpha.xml     半透明 PBR，粗糙 1 金属 0，MatSpecColor 0.1
//   Mat.Glow(r,g,b,a)                   PBRNoTextureAlpha.xml     半透明 + 自发光（火光、光晕）：自发光 = (r×1.1, g×0.75, b×0.3)
//   Mat.Unlit(r,g,b)                    NoTextureUnlit.xml        不受光（指示灯、警示红叉）
//   makeAddMat(r,g,b)                   NoTextureAdd.xml          叠加混合不受光（VacuumFx / AdWeaponFx 的风丝、光束）
// 原版按 string.format 的键缓存（同键同一个 Material）；这里同样按键缓存，同键返回同一个 MatSpec 对象，
// 渲染层也可以按 key 缓存 Cocos Material。MeshKit 按材质分桶时用的就是这个 key。

export type MatKind = 'color' | 'alpha' | 'glow' | 'unlit' | 'add'

export interface MatSpec {
  /** 原版缓存键（如 "o0.880_0.560_0.120_0.72_0.02"），同键同材质 */
  key: string
  kind: MatKind
  /** 漫反射颜色（MatDiffColor），a 为不透明度 */
  r: number; g: number; b: number; a: number
  /** PBR 粗糙度 / 金属度（unlit / add 没有这两个参数，填 1 / 0） */
  roughness: number
  metallic: number
  /** 不受光照（unlit、add） */
  unlit: boolean
  /** 需要透明混合（alpha、glow、add） */
  alpha: boolean
  /** 叠加混合（add：src + dst） */
  additive: boolean
  /** 自发光颜色（glow 才有） */
  emissive: [number, number, number] | null
  /** 原版 MatSpecColor 的灰度（Cocos 标准 PBR 用不上，留作参考；unlit / add 为 0） */
  specular: number
  /** 原版 technique 路径（对照用） */
  technique: string
}

const cache = new Map<string, MatSpec>()

/** C 的 %.Nf（原版缓存键用 string.format；toFixed 只在恰好 .5 的二进制值上和 C 的银行家舍入不同，颜色值用不到） */
const f = (v: number, n: number) => v.toFixed(n)

function make(key: string, m: Omit<MatSpec, 'key'>): MatSpec {
  let s = cache.get(key)
  if (s) return s
  s = { key, ...m }
  cache.set(key, s)
  return s
}

/** ≈ Mat.Color：不透明 PBR 纯色（rough 默认 0.8，metal 默认 0） */
export function color(r: number, g: number, b: number, rough?: number, metal?: number): MatSpec {
  const ro = rough ?? 0.8
  const me = metal ?? 0.0
  return make(`o${f(r, 3)}_${f(g, 3)}_${f(b, 3)}_${f(ro, 2)}_${f(me, 2)}`, {
    kind: 'color', r, g, b, a: 1, roughness: ro, metallic: me, unlit: false, alpha: false, additive: false,
    emissive: null, specular: 0.3, technique: 'Techniques/PBR/PBRNoTexture.xml',
  })
}

/** ≈ Mat.Alpha：半透明 PBR（粗糙 1、金属 0） */
export function alpha(r: number, g: number, b: number, a: number): MatSpec {
  return make(`a${f(r, 3)}_${f(g, 3)}_${f(b, 3)}_${f(a, 3)}`, {
    kind: 'alpha', r, g, b, a, roughness: 1, metallic: 0, unlit: false, alpha: true, additive: false,
    emissive: null, specular: 0.1, technique: 'Techniques/PBR/PBRNoTextureAlpha.xml',
  })
}

/** ≈ Mat.Glow：半透明 + 自发光（火光、火花、光晕），阴影里也是亮的 */
export function glow(r: number, g: number, b: number, a: number): MatSpec {
  return make(`g${f(r, 3)}_${f(g, 3)}_${f(b, 3)}_${f(a, 3)}`, {
    kind: 'glow', r, g, b, a, roughness: 1, metallic: 0, unlit: false, alpha: true, additive: false,
    emissive: [r * 1.1, g * 0.75, b * 0.3], specular: 0, technique: 'Techniques/PBR/PBRNoTextureAlpha.xml',
  })
}

/**
 * ≈ Game/LightWall.lua 的 lightMat（原版 bf6a7dc 拆除区光墙）：半透明 PBR + 自定自发光
 * （MatDiffColor = r,g,b,a；MatSpecColor 0；MatEmissiveColor = er,eg,eb；粗糙 1、金属 0）。渲染层按 glow 画（受光 + 自发光）。
 */
export function emissiveAlpha(r: number, g: number, b: number, a: number, er: number, eg: number, eb: number): MatSpec {
  return make(`e${f(r, 3)}_${f(g, 3)}_${f(b, 3)}_${f(a, 3)}_${f(er, 3)}_${f(eg, 3)}_${f(eb, 3)}`, {
    kind: 'glow', r, g, b, a, roughness: 1, metallic: 0, unlit: false, alpha: true, additive: false,
    emissive: [er, eg, eb], specular: 0, technique: 'Techniques/PBR/PBRNoTextureAlpha.xml',
  })
}

/** ≈ Mat.Unlit：不受光纯色 */
export function unlit(r: number, g: number, b: number): MatSpec {
  return make(`u${f(r, 3)}_${f(g, 3)}_${f(b, 3)}`, {
    kind: 'unlit', r, g, b, a: 1, roughness: 1, metallic: 0, unlit: true, alpha: false, additive: false,
    emissive: null, specular: 0, technique: 'Techniques/NoTextureUnlit.xml',
  })
}

/** ≈ VacuumFx / AdWeaponFx 里的 makeAddMat：叠加混合不受光（原版每次 new，不缓存；这里按颜色缓存，参数一样） */
export function additive(r: number, g: number, b: number): MatSpec {
  return make(`d${f(r, 3)}_${f(g, 3)}_${f(b, 3)}`, {
    kind: 'add', r, g, b, a: 1, roughness: 1, metallic: 0, unlit: true, alpha: true, additive: true,
    emissive: null, specular: 0, technique: 'Techniques/NoTextureAdd.xml',
  })
}

/** 已建过的全部材质（渲染层预热 / 预览用） */
export function allMats(): MatSpec[] {
  return Array.from(cache.values())
}
