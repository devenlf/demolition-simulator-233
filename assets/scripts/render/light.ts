// 光照模型（纯计算，不 import 'cc'，node 里能测）：把原版 PBR 光照（太阳 + 天空环境光 + 环境反射）近似成「按法线烘进顶点色」。
//
// 原版（main.lua applyLighting + 引擎自带 LightGroup/Daytime.xml）：白天太阳 1.6、方向 (-0.55, -0.72, 0.42)、色 (1, 0.98, 0.94)，
// Zone 环境 0.9 + 天空盒漫反射 / 反射（IBL），雾 (0.66, 0.80, 0.95) 55–185 米；夜班太阳 0.52 偏蓝、环境 0.48、雾 (0.09, 0.12, 0.22) 36–145，
// 相机头灯（聚光 2.4、42 米、68°）。材质颜色按线性空间算光照，最后转 sRGB 显示——所以原版画面比「颜色 × 明暗」亮、淡。
//
// 这里的做法（H5 手机上最省：不受光材质 + 顶点色）：
//   线性光照 = 底色 ×（1 - 金属度）×（半球环境光(N) + 太阳色 × max(0, N·L)）
//            + 反射率 × 环境反射色(N)            反射率 = 高光灰度 ×（1 - 金属度）+ 底色 × 金属度（原版 MatSpecColor：Mat.Color 0.3、Mat.Alpha 0.1、贴图集 0）
//            环境反射色(N) = 朝上色 × h² + 朝下色 ×（1 - h）²，h = (1 + N.y) / 2（天空反射几乎只在朝上的面上看得见：马路、人行道泛蓝白）
//   顶点色   = sRGB(线性光照)（渲染时 shader 先把顶点色转回线性、乘贴图、加雾、再转 sRGB，所以屏幕上就是这个值）
//   贴图集（城市包外壳）：贴图颜色按线性值用（原版引擎不做 sRGB 解码），顶点色只放光照，除以 TEX_SCALE 存、材质 colorScale 乘回来。
// 参数（LIGHT_DAY）是拿当前版本的原版截图（发布素材 clean16x9 / 截图）逐块对颜色定的：
//   马路（0.25, 0.26, 0.29，朝上）原版屏幕色 (157–160, 168–171, 181–183) → 我们 (158, 171, 183)；
//   人行道（0.71, 0.69, 0.65，朝上）原版 (215, 217, 219) → 我们 (213, 218, 220)；
//   警示条黑段（0.11, 0.11, 0.12，朝相机的竖面）原版 (90–94, 97–100, 104–107) → 我们 (93, 99, 105)；黄段竖面原版 ≈ (192, 173, 88) → (190, 177, 102)；
//   天色 / 远处雾色 (204, 213, 217)。夜班没有原版截图，按原版参数的比例（太阳 0.52 / 1.6、环境 0.48 / 0.9）从白天缩。
// 法线一律用 Cocos 坐标（原版 z 取反之后）。
//
// 阴影：不做实时阴影。原版太阳在玩家身后偏东（光线朝西北走），影子大多落在楼背面、看不见，截图里几乎只有车底一点淡影；
// Cocos 的平面阴影要把每个投影的网格再画一遍（大地块上墙 + 代理几十万三角形，等于顶点工作量翻倍），阴影贴图在手机 H5 上更贵。
// 以后真要加，最便宜的是给车 / 道具脚下摆一张半透明暗斑（合成一份网格），不用改材质。

export type RGB = [number, number, number]

export interface LightRig {
  /** 指向太阳的单位向量（Cocos 坐标） */
  sun: RGB
  /** 太阳光（已乘亮度，线性） */
  sunColor: RGB
  /** 半球环境光：朝上 / 朝下的面（线性），侧面取中间 */
  sky: RGB
  ground: RGB
  /** 环境反射色（朝上 / 朝下），乘材质反射率后加上去 */
  envUp: RGB
  envDown: RGB
  /** 曝光（整体乘） */
  exposure: number
  /** 天色（清屏色、sRGB 0–1）与雾（sRGB 0–1、起止米） */
  clear: RGB
  fog: RGB
  fogStart: number
  fogEnd: number
  /** 整体色调（材质 mainColor，线性乘；夜班压暗用；白天 1） */
  tint: RGB
  /** 头灯：强度（0 = 关）、照多远（米）、外角 / 内角（度，全角） */
  lamp: { on: boolean; intensity: number; range: number; outer: number; inner: number; color: RGB }
}

const norm = (x: number, y: number, z: number): RGB => {
  const l = Math.hypot(x, y, z) || 1
  return [x / l, y / l, z / l]
}

/** 原版方向（光线前进方向，左手系）→ 指向太阳（Cocos 坐标） */
export function sunFromUrhoDir(dx: number, dy: number, dz: number): RGB {
  return norm(-dx, -dy, dz)
}

/** 白天（原版 Daytime：太阳 1.6，方向 (-0.55, -0.72, 0.42)） */
export const LIGHT_DAY: LightRig = {
  sun: sunFromUrhoDir(-0.55, -0.72, 0.42),
  sunColor: [1.0 * 0.63, 0.95 * 0.63, 0.89 * 0.63],
  sky: [0.25, 0.25, 0.26],
  ground: [0.19, 0.185, 0.18],
  envUp: [0.71, 1.0, 1.21],
  envDown: [0.12, 0.12, 0.12],
  exposure: 1.0,
  clear: [204 / 255, 213 / 255, 217 / 255],
  fog: [204 / 255, 213 / 255, 217 / 255],
  fogStart: 55,
  fogEnd: 185,
  tint: [1, 1, 1],
  lamp: { on: false, intensity: 0, range: 42, outer: 68, inner: 40, color: [1.0, 0.95, 0.84] },
}

/**
 * 夜班（原版：太阳 0.52 色 (0.62, 0.74, 1.0)、环境 0.48、雾 (0.09, 0.12, 0.22) 36–145，相机头灯 2.4 / 42 米 / 68°）。
 * 烘焙参数和白天一样（顶点色不用重烘：主循环先摆场景再 setNight 也对），夜色靠材质整体色调 tint 压暗偏蓝——
 * 按原版夜班 / 白天的太阳、环境光比例算下来，朝上的面和竖面都在白天的 0.27–0.37 倍；头灯在 shader 里按片元提亮。
 */
export const LIGHT_NIGHT: LightRig = {
  ...LIGHT_DAY,
  clear: [0.09, 0.12, 0.22],
  fog: [0.09, 0.12, 0.22],
  fogStart: 36,
  fogEnd: 145,
  tint: [0.27, 0.29, 0.38],
  lamp: { on: true, intensity: 2.4, range: 42, outer: 68, inner: 36, color: [1.0, 0.95, 0.84] },
}

/** 贴图集材质的顶点色缩放：顶点色 = sRGB(光照 / TEX_SCALE)，材质 colorScale = TEX_SCALE */
export const TEX_SCALE = 2.0

/** 当前烘焙用的光照（建网格时读；setNight 换） */
let rig_: LightRig = LIGHT_DAY
export function lightRig(): LightRig { return rig_ }
export function setLightRig(r: LightRig) { rig_ = r }

/** 复制一份（预览调参用） */
export function cloneRig(r: LightRig): LightRig {
  return JSON.parse(JSON.stringify(r))
}

/** 线性 → sRGB（和 Cocos shader 的 pow 2.2 互逆），截到 0–1 */
export function linToSrgb(v: number): number {
  if (!(v > 0)) return 0
  if (v >= 1) return 1
  return Math.pow(v, 1 / 2.2)
}

export function srgbToLin(v: number): number {
  return v > 0 ? Math.pow(v, 2.2) : 0
}

/** 材质的光照参数（三种 MatSpec 统一成这个）：kind 决定走哪条路 */
export interface ShadeMat {
  /** lit：受光（PBR 纯色）；tex：贴图集（顶点色只放光照）；unlit / add：不受光（颜色原样）；glow：受光 + 自发光 */
  kind: 'lit' | 'tex' | 'unlit' | 'add' | 'glow'
  r: number
  g: number
  b: number
  a: number
  /** 高光灰度（原版 MatSpecColor）：Mat.Color 0.3、Mat.Alpha 0.1、glow 0 */
  spec: number
  metal: number
  rough: number
  emissive?: number[] | null
}

/**
 * 一个面（法线，Cocos 坐标，单位向量）的线性颜色写进 out[0..2]；返回 out。
 * 公式见文件头。glow 加自发光；unlit / add 直接是底色（原版不受光材质的颜色也按线性显示）。
 */
export function litLinear(m: ShadeMat, nx: number, ny: number, nz: number, out: number[], rig: LightRig = rig_): number[] {
  if (m.kind === 'unlit' || m.kind === 'add') {
    out[0] = m.r; out[1] = m.g; out[2] = m.b
    return out
  }
  const s = rig.sun
  const d = nx * s[0] + ny * s[1] + nz * s[2]
  const k = d > 0 ? d : 0
  const h = 0.5 + 0.5 * ny
  const sc = rig.sunColor, sk = rig.sky, gr = rig.ground
  // 漫反射光
  const lr = gr[0] + (sk[0] - gr[0]) * h + sc[0] * k
  const lg = gr[1] + (sk[1] - gr[1]) * h + sc[1] * k
  const lb = gr[2] + (sk[2] - gr[2]) * h + sc[2] * k
  const ex = rig.exposure
  if (m.kind === 'tex') {
    out[0] = lr * ex; out[1] = lg * ex; out[2] = lb * ex
    return out
  }
  const metal = m.metal > 0 ? (m.metal < 1 ? m.metal : 1) : 0
  const dif = 1 - metal
  // 环境反射：粗糙面接近漫反射环境色；越光滑反射越强一点
  const eu = rig.envUp, ed = rig.envDown
  const gloss = 0.75 + 0.5 * (1 - (m.rough > 1 ? 1 : m.rough))
  const hu = h * h, hd = (1 - h) * (1 - h)
  const er = (ed[0] * hd + eu[0] * hu) * gloss
  const eg = (ed[1] * hd + eu[1] * hu) * gloss
  const eb = (ed[2] * hd + eu[2] * hu) * gloss
  const sp = m.spec * dif
  out[0] = (m.r * dif * lr + (sp + m.r * metal) * er) * ex
  out[1] = (m.g * dif * lg + (sp + m.g * metal) * eg) * ex
  out[2] = (m.b * dif * lb + (sp + m.b * metal) * eb) * ex
  if (m.kind === 'glow' && m.emissive) {
    out[0] += m.emissive[0]; out[1] += m.emissive[1]; out[2] += m.emissive[2]
  }
  return out
}

const tmp: number[] = [0, 0, 0]

/** 烘一个顶点的颜色（sRGB 0–255）写进 u8[o..o+3]；贴图集按 TEX_SCALE 缩 */
export function bakeU8(u8: Uint8Array, o: number, m: ShadeMat, nx: number, ny: number, nz: number, rig: LightRig = rig_) {
  litLinear(m, nx, ny, nz, tmp, rig)
  const s = m.kind === 'tex' ? 1 / TEX_SCALE : 1
  u8[o] = Math.round(linToSrgb(tmp[0] * s) * 255)
  u8[o + 1] = Math.round(linToSrgb(tmp[1] * s) * 255)
  u8[o + 2] = Math.round(linToSrgb(tmp[2] * s) * 255)
  const a = m.a
  u8[o + 3] = a >= 1 ? 255 : a <= 0 ? 0 : Math.round(a * 255)
}

/** 同上，写 0–1 浮点（动态网格用 Float32 顶点色） */
export function bakeF32(f: Float32Array, o: number, m: ShadeMat, nx: number, ny: number, nz: number, rig: LightRig = rig_) {
  litLinear(m, nx, ny, nz, tmp, rig)
  const s = m.kind === 'tex' ? 1 / TEX_SCALE : 1
  f[o] = linToSrgb(tmp[0] * s)
  f[o + 1] = linToSrgb(tmp[1] * s)
  f[o + 2] = linToSrgb(tmp[2] * s)
  f[o + 3] = m.a
}

// ---------------------------------------------------------------- 三种 MatSpec → ShadeMat

/**
 * 叠加发光材质（吸渣旋风的风丝 / 气环、激励武器光束）的画法：原版截图里这些在亮天空前是半透明的淡彩色（比天还暗的通道都有），
 * 不是纯叠加（纯叠加在白天的浅色背景前会一片死白）。这里按半透明画：颜色往白色提一点，透明度 ADD_LOOK.alpha。
 */
export const ADD_LOOK = { alpha: 0.7, lift: 0.2 }

/** game/art/mat-spec.ts 的 MatSpec（程序模型） */
export function fromArtMat(m: { kind: string; r: number; g: number; b: number; a: number; roughness: number; metallic: number; specular: number; emissive: number[] | null }): ShadeMat {
  if (m.kind === 'add') {
    // 线性底色 → 往白色提 lift（在线性里提，转 sRGB 后接近原版的淡彩）
    const L = ADD_LOOK.lift
    const up = (v: number) => srgbToLin(linToSrgb(v) * (1 - L) + L)
    return { kind: 'unlit', r: up(m.r), g: up(m.g), b: up(m.b), a: ADD_LOOK.alpha, spec: 0, metal: 0, rough: 1, emissive: null }
  }
  const kind = m.kind === 'color' || m.kind === 'alpha' ? 'lit' : m.kind === 'glow' ? 'glow' : 'unlit'
  return { kind, r: m.r, g: m.g, b: m.b, a: m.a, spec: m.specular, metal: m.metallic, rough: m.roughness, emissive: m.emissive }
}

/** game/scene-spec.ts 的 MatSpec（场景清单） */
export function fromSceneMat(m: { kind: string; r: number; g: number; b: number; a?: number; rough?: number; metal?: number }): ShadeMat {
  if (m.kind === 'unlit') return { kind: 'unlit', r: m.r, g: m.g, b: m.b, a: 1, spec: 0, metal: 0, rough: 1 }
  if (m.kind === 'alpha') return { kind: 'lit', r: m.r, g: m.g, b: m.b, a: m.a ?? 1, spec: 0.1, metal: 0, rough: 1 }
  return { kind: 'lit', r: m.r, g: m.g, b: m.b, a: 1, spec: 0.3, metal: m.metal ?? 0, rough: m.rough ?? 0.8 }
}

/** game/mat.ts 的 MatSpec（格子 / 碎渣） */
export function fromCellMat(m: { kind: string; r: number; g: number; b: number; a: number; roughness: number; metallic: number; spec: number; emissive: number[] | null }): ShadeMat {
  const kind = m.kind === 'glow' ? 'glow' : m.kind === 'unlit' ? 'unlit' : 'lit'
  return { kind, r: m.r, g: m.g, b: m.b, a: m.a, spec: m.spec, metal: m.metallic, rough: m.roughness, emissive: m.emissive }
}

/** 贴图集（城市包外壳）：原版 PBRDiff，粗糙 0.9、不设高光 */
export const TEX_MAT: ShadeMat = { kind: 'tex', r: 1, g: 1, b: 1, a: 1, spec: 0, metal: 0, rough: 0.9 }

/** 顶点色已经是底色（格子面 / 断面：颜色由 wall.ts 算好）：按这个材质的高光 / 金属度烘 */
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
