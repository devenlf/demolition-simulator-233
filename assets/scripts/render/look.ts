// 画面参数总表（纯计算，不 import 'cc'，node 里能测）：光照、阴影、雾、色调映射、泛光、画质分档全在这一个文件里，
// 以后拿到手机实录（资料/手机实录-原版/）逐镜对色只改这里。标「待手机校」的是推算值。
//
// 原版手机端（已核实，见 docs/port/SYNC-1.0.27-分析.md 第 3 节、PLAN 第 7 节）：
//   前向 CEMap（无 SSAO）→ 线性 HDR → 泛光 Legacy（阈值 1.0、权重 0.25）→ ACES（Narkowicz 拟合，不乘曝光）→ sRGB（pow 1/2.4）。
//   运行时 shader（UrhoXRuntime Res/shadercache_runtime/shadercache_metal.pak 里的 PBRLitSolid / BloomHDR / Unlit，zstd 字典解出来读的）：
//     · 环境漫反射 = SH L2（Daytime.xml 的 27 个系数，按 Unity「归一化」约定直接求值）× 环境强度 + AmbientColor（预烘焙模式恒 0）；
//     · 环境高光 = 预滤波立方体图（DaySpecularHDR，RGBM×6）× 环境强度 × 1/(a²+1) × Fresnel(F0 → 掠射角 min(光滑度+金属度, 0.02))；
//       233 不能带这张图：用同一组 SH 当「模糊的天空」近似（见 envL1Gain / envL2Gain），粗糙面几乎一样，光滑金属的反射轮廓会糊一些；
//     · 太阳 = NdotL ×（底色 ×（1-金属度）/ π + GGX 高光 D·V·F）× 灯色 × 阴影，阴影 = 0.05 + 0.95 × 阴影图结果（Shadow Intensity 0.05）；
//     · F0 = 0.08 × 高光强度（Mat.Color 的 MatSpecColor 0.3 → 0.024；VoxelPBR SPECULAR 0.5 → 0.04；贴图集 PBRDiff 默认 0.5）与底色按金属度插值；
//     · 聚光（夜班头灯）= 平方反比 × (1-(d/r)⁴)² 窗口 × 锥角 ((cos-cosOuter)/(cosInner-cosOuter))²；
//     · 雾 = 按到镜头的距离线性混合（雾色是线性 HDR 值，混合在色调映射之前）；叠加 pass 的雾色引擎换成黑（Urho3D Batch.cpp 惯例，
//       Unlit shader 本身只是 mix(cFogColor, c, f)，所以叠加特效在远处是变暗而不是变成雾色）；
//     · 清屏色 = 雾色（也在色调映射之前），所以天空 = ACES(雾色)。
// 233 的做法（见 render/meshes.ts、resources/effects/chailou.effect、render/post.ts）：
//   高 / 中：逐像素算上面这套，片元里直接做 ACES + sRGB 写进 RGBA8（不开浮点缓冲，WebGL1 也能跑）；泛光从这张图反推 HDR（ACES 反函数）再做。
//   低：还是「不受光材质 + 光照在顶点里算」的省法（原来是 CPU 烘进顶点色），公式换成上面这套的逐顶点简化版
//      （SH 环境 + 太阳 N·L/π + 按法线取的环境反射，没有阴影 / GGX 高光 / 随视角的反射），片元里同样 ACES + sRGB。
//      参数和高画质是同一张表，切画质亮度不跳；原来对着电脑截图手调的那套半球光参数（git 历史 render/light.ts LIGHT_DAY）不再用。

export type RGB = [number, number, number]

// ---------------------------------------------------------------- 原版数值（只读常量，出处见注释）

/** LightGroup/Daytime.xml 的 SphericalHarmonicsL2（27 个 float，R 9 个、G 9 个、B 9 个；Unity 顺序 1, y, z, x, xy, yz, 3z²-1, xz, x²-y²） */
export const DAYTIME_SH: readonly number[] = decodeShBytes(
  '139 48 48 63 252 65 123 62 52 40 126 189 186 106 140 62 172 162 210 61 96 34 132 189 180 110 84 188 60 68 185 189 253 226 213 61 ' +
  '186 30 73 63 185 253 186 62 248 191 151 189 113 22 181 62 57 205 248 61 2 128 133 189 24 115 45 188 214 215 222 189 251 106 231 61 ' +
  '6 110 82 63 223 105 1 63 218 32 139 189 129 70 195 62 196 150 2 62 97 126 106 189 176 30 83 187 92 189 242 189 81 185 195 61')

/** Daytime.xml：Env Cube Angle 290 + Env Cube Follow Angle 63.9666（引擎文档：实际旋转角 = 两者之和） */
export const DAYTIME_ENV_ANGLE = 290 + 63.9666

function decodeShBytes(s: string): number[] {
  const b = s.trim().split(/\s+/).map(Number)
  const dv = new DataView(new ArrayBuffer(b.length))
  b.forEach((v, i) => dv.setUint8(i, v))
  const out: number[] = []
  for (let i = 0; i + 3 < b.length; i += 4) out.push(dv.getFloat32(i, true))
  return out
}

// ---------------------------------------------------------------- 一套光照（白天 / 夜班各一份）

export interface Look {
  // ---- 太阳（原版 applyLighting：方向是光线前进方向、原版左手系）
  sunDirUrho: RGB
  sunColor: RGB
  sunBrightness: number
  // ---- 环境光（Zone.ambientIntensity 同时设漫反射 / 高光两路强度）
  ambientIntensity: number
  /** 环境高光再乘的系数（没有原版的立方体图，用 SH 近似；待手机校） */
  envSpecScale: number
  /** 环境高光里 SH 一阶 / 二阶项的放大（越大天地反差越强、越像镜面；光滑面用，粗糙度 1 时退回 1；待手机校） */
  envL1Gain: number
  envL2Gain: number
  // ---- 阴影（Shadow Intensity：阴影里保留多少直射光）
  shadowIntensity: number
  // ---- 雾 / 清屏（线性 HDR 值，原版 zone.fogColor）
  fog: RGB
  fogStart: number
  fogEnd: number
  // ---- 头灯（夜班，原版聚光 2.4 / 42 米 / 68°；内锥角原版没设，按 Urho 默认 spot 图的软边估）
  lamp: { on: boolean; color: RGB; brightness: number; range: number; fov: number; innerFov: number }
  // ---- 色调（原版没有曝光：Zone 没开 autoExposure；留一个总乘数给手机校色）
  exposure: number
}

const norm3 = (x: number, y: number, z: number): RGB => {
  const l = Math.hypot(x, y, z) || 1
  return [x / l, y / l, z / l]
}

/** 原版方向（光线前进方向，左手系）→ 指向太阳（Cocos 坐标） */
export function sunFromUrhoDir(d: readonly number[]): RGB {
  return norm3(-d[0], -d[1], d[2])
}

/**
 * 白天（原版 applyLighting(false)：太阳 1.6、(1, 0.98, 0.94)、方向 (-0.55, -0.72, 0.42)；Zone 环境 0.9、雾 (0.66, 0.80, 0.95) 55–185）。
 * Daytime.xml 原本太阳 3、Use Temperature（默认色温 6590K ≈ 白），脚本覆盖成 1.6；色温乘的那点暖色忽略。
 */
export const LOOK_DAY: Look = {
  sunDirUrho: [-0.55, -0.72, 0.42],
  sunColor: [1.0, 0.98, 0.94],
  sunBrightness: 1.6,
  ambientIntensity: 0.9,
  envSpecScale: 1.0,
  envL1Gain: 1.5,
  envL2Gain: 1.5,
  shadowIntensity: 0.05,
  fog: [0.66, 0.80, 0.95],
  fogStart: 55,
  fogEnd: 185,
  lamp: { on: false, color: [1.0, 0.95, 0.84], brightness: 2.4, range: 42, fov: 68, innerFov: 50 },
  exposure: 1.0,
}

/** 夜班 #77（原版 applyLighting(true)：太阳 0.52、(0.62, 0.74, 1.0)、方向 (-0.35, -0.78, 0.50)；环境 0.48；雾 (0.09, 0.12, 0.22) 36–145；头灯开） */
export const LOOK_NIGHT: Look = {
  ...LOOK_DAY,
  sunDirUrho: [-0.35, -0.78, 0.50],
  sunColor: [0.62, 0.74, 1.0],
  sunBrightness: 0.52,
  ambientIntensity: 0.48,
  fog: [0.09, 0.12, 0.22],
  fogStart: 36,
  fogEnd: 145,
  lamp: { ...LOOK_DAY.lamp, on: true },
}

export function cloneLook(l: Look): Look {
  return JSON.parse(JSON.stringify(l))
}

// ---------------------------------------------------------------- 画质分档（原版 Prefs.ApplyQuality：高 = 阴影全开、中 = 阴影贴图减半、低 = 关阴影）

export type QualityName = 'low' | 'mid' | 'high'

export interface QualityTier {
  /** 逐像素 PBR（false = 低画质烘焙公式，不受光材质 + 顶点着色器里算光） */
  lit: boolean
  shadows: boolean
  /**
   * 阴影图边长（2 级级联各占一个象限：1024 → 每级 512）。
   * 原版：Shadow Resolution 0.6 × 引擎默认 1024 ≈ 每级 614 → 2 的幂 512；中画质减半 → 256。
   */
  shadowMapSize: number
  /** 级联数（原版移动端最多 2 级；1 级时整张图给一级） */
  cascades: 1 | 2
  /** 阴影画多远（米）：原版合同楼 Wall:SetRenderDistances 阴影 42 米；超过的物体不进阴影图 */
  shadowDistance: number
  /** 视野外还要算进阴影图的遮挡距离（米，朝太阳方向；Cocos 默认 200 会把身后一大片楼都画进阴影图） */
  shadowOccluderRange: number
  /** 级联切分（Cocos csmLayerLambda：0 = 均分、1 = 对数）；2 级时第一级 ≈ 12 米（爬塔是 14 / 46） */
  cascadeLambda: number
  /** PCF：0 硬、1 软 2×2（原版手机 PCF 4 次采样） */
  pcf: 0 | 1
  /**
   * 泛光（原版各档都有）。233 开泛光要离屏渲染再合成，Cocos 的 JS 渲染图每帧多出 1.4 ms 左右 CPU（Mac 实测，和泛光几级关系不大），
   * 手机上要 ×3–5：只在高画质开，中画质前向直接上屏（还能用画布自带的抗锯齿）。
   */
  bloom: boolean
  /** 泛光几级（1/4 起每级减半，最多 4 级；原版 5 级） */
  bloomLevels: number
  /** WebGL2 上开 MSAA（泛光要离屏渲染，画布自带的抗锯齿用不上了）；0 = 不开，2 / 4 = 采样数 */
  msaa: 0 | 2 | 4
}

export const QUALITY: Record<QualityName, QualityTier> = {
  high: { lit: true, shadows: true, shadowMapSize: 1024, cascades: 2, shadowDistance: 42, shadowOccluderRange: 40, cascadeLambda: 0.75, pcf: 1, bloom: true, bloomLevels: 4, msaa: 2 },
  // 中：阴影图减半（同原版）；另外只用 1 级、画 30 米（2 级时大地块的格子楼要在两级阴影图里各画一遍）；不开泛光（见 bloom）
  mid: { lit: true, shadows: true, shadowMapSize: 512, cascades: 1, shadowDistance: 30, shadowOccluderRange: 30, cascadeLambda: 0.75, pcf: 1, bloom: false, bloomLevels: 0, msaa: 0 },
  low: { lit: false, shadows: false, shadowMapSize: 512, cascades: 1, shadowDistance: 0, shadowOccluderRange: 0, cascadeLambda: 0.75, pcf: 0, bloom: false, bloomLevels: 0, msaa: 0 },
}

/** 泛光（原版 Daytime.xml：Bloom Threshold 1.0、Bloom Weight 0.25；BloomHDR shader：亮度 Rec.709、(L-阈值)/L 软阈值，四级模糊相加） */
export const BLOOM = { threshold: 1.0, weight: 0.25 }

// ---------------------------------------------------------------- 色调映射（和 shader 里一样，测试 / 清屏色 / 预览用）

/** ACES（Narkowicz 拟合，原版 BloomHDR 最后一步：不乘 0.6 曝光） */
export function aces(x: number): number {
  if (!(x > 0)) return 0
  const v = (x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14)
  return v > 1 ? 1 : v
}

/** ACES 的反函数（0..1 → HDR；1 以上全部按 8 封顶）：泛光从色调映射后的颜色反推 HDR 用 */
export function acesInv(y: number): number {
  if (!(y > 0)) return 0
  if (y >= 0.9999) return 8
  // (2.51 - 2.43y) x² + (0.03 - 0.59y) x - 0.14y = 0
  const a = 2.51 - 2.43 * y, b = 0.03 - 0.59 * y, c = -0.14 * y
  const x = (-b + Math.sqrt(b * b - 4 * a * c)) / (2 * a)
  return x > 8 ? 8 : x
}

/** 线性 → sRGB（原版最后一步：pow(x, 1/2.4) × 1.055 - 0.055，下限 0；不分段） */
export function encodeSrgb(x: number): number {
  if (!(x > 0)) return 0
  const v = Math.pow(x, 1 / 2.4) * 1.055 - 0.055
  return v < 0 ? 0 : v > 1 ? 1 : v
}

export function decodeSrgb(v: number): number {
  if (!(v > 0)) return 0
  return Math.pow((v + 0.055) / 1.055, 2.4)
}

/** HDR 线性色 → 屏幕色（0–1），同高画质 shader 的出屏 */
export function toScreen(c: readonly number[], exposure = 1): RGB {
  return [encodeSrgb(aces(c[0] * exposure)), encodeSrgb(aces(c[1] * exposure)), encodeSrgb(aces(c[2] * exposure))]
}

// ---------------------------------------------------------------- 球谐：原版空间 → Cocos 空间，打包成 shader 用的 9 个 vec4

/**
 * Daytime 的 SH L2 在 Cocos 坐标里的二次型：E(n) = dot(A.xyz, n) + A.w + dot(B.xyz, n²) + dot(C.xyz, (xy, yz, xz))，
 * 每个通道 3 个 vec4（R 的 A B C、G 的 A B C、B 的 A B C，共 36 个 float）。
 * 原版 shader 先把法线绕 y 转环境角（u_SinCosEnvCubeAngle），再按 Unity 归一化 SH 求值（SHAr = (c3, c1, c2, c0 - c6)、
 * SHB = (c4, c5, 3c6, c7)、SHC = c8 (x² - y²)）。这里把「Cocos → 原版（z 取反）→ 转环境角」合成一个线性变换 T，
 * 二次型 vᵀMv + bᵀv + c 换成 nᵀ(TᵀMT)n + (Tᵀb)ᵀn + c，shader 里直接用世界法线求值。
 */
export function shUniforms(sh: readonly number[] = DAYTIME_SH, angleDeg = DAYTIME_ENV_ANGLE): number[] {
  const a = angleDeg * Math.PI / 180
  const S = Math.sin(a), C = Math.cos(a)
  // v = T n：x' = C nx - S nz、y' = ny、z' = -S nx - C nz（原版 x' = z_u S + x_u C、z' = z_u C - x_u S，z_u = -nz）
  const T = [C, 0, -S, 0, 1, 0, -S, 0, -C]
  const out: number[] = []
  for (let ch = 0; ch < 3; ch++) {
    const c = sh.slice(ch * 9, ch * 9 + 9)
    const b = [c[3], c[1], c[2]]
    const k = c[0] - c[6]
    const M = [c[8], c[4] / 2, c[7] / 2, c[4] / 2, -c[8], c[5] / 2, c[7] / 2, c[5] / 2, 3 * c[6]]
    // b' = Tᵀ b
    const bp = [0, 1, 2].map(j => T[0 * 3 + j] * b[0] + T[1 * 3 + j] * b[1] + T[2 * 3 + j] * b[2])
    // M' = Tᵀ M T
    const MT = new Array(9).fill(0)
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) for (let q = 0; q < 3; q++) MT[i * 3 + j] += M[i * 3 + q] * T[q * 3 + j]
    const Mp = new Array(9).fill(0)
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) for (let q = 0; q < 3; q++) Mp[i * 3 + j] += T[q * 3 + i] * MT[q * 3 + j]
    out.push(bp[0], bp[1], bp[2], k)
    out.push(Mp[0], Mp[4], Mp[8], 0)
    out.push(2 * Mp[1], 2 * Mp[5], 2 * Mp[2], 0)
  }
  return out
}

/** 原版求值（测试用）：法线是原版坐标、已经转过环境角 */
export function shEvalUrho(sh: readonly number[], x: number, y: number, z: number): RGB {
  const out: RGB = [0, 0, 0]
  for (let ch = 0; ch < 3; ch++) {
    const c = sh.slice(ch * 9, ch * 9 + 9)
    out[ch] = c[3] * x + c[1] * y + c[2] * z + c[0] - c[6] + c[4] * x * y + c[5] * y * z + 3 * c[6] * z * z + c[7] * x * z + c[8] * (x * x - y * y)
  }
  return out
}

/** 用 shUniforms 打包的结果求值（Cocos 世界法线；和 shader 一样） */
export function shEvalPacked(u: readonly number[], nx: number, ny: number, nz: number): RGB {
  const out: RGB = [0, 0, 0]
  for (let ch = 0; ch < 3; ch++) {
    const o = ch * 12
    out[ch] = u[o] * nx + u[o + 1] * ny + u[o + 2] * nz + u[o + 3] +
      u[o + 4] * nx * nx + u[o + 5] * ny * ny + u[o + 6] * nz * nz +
      u[o + 8] * nx * ny + u[o + 9] * ny * nz + u[o + 10] * nx * nz
  }
  return out
}

/** 天空（清屏色，屏幕 sRGB 0–1）= ACES(雾色)（原版清屏色就是雾色，也过色调映射） */
export function clearColorOf(l: Look): RGB {
  return toScreen(l.fog, l.exposure)
}

// ---------------------------------------------------------------- 材质参数（chailou.effect 的 Constant 块，所有共享材质一样）

const shCache = new Map<string, number[]>()
function shPacked(): number[] {
  let u = shCache.get('day')
  if (!u) { u = shUniforms(); shCache.set('day', u) }
  return u
}

/** 一套光照 → 材质参数（名字 → vec4）。高 / 中 / 低画质用同一套（低画质逐顶点算，见 chailou.effect） */
export function lookUniforms(l: Look): Record<string, [number, number, number, number]> {
  const sun = sunFromUrhoDir(l.sunDirUrho)
  const sb = l.sunBrightness
  const sh = shPacked()
  const lamp = l.lamp
  const cosO = Math.cos(lamp.fov * Math.PI / 360), cosI = Math.cos(lamp.innerFov * Math.PI / 360)
  // 低画质头灯是乘法近似：按「朝上的面的环境光」当分母
  const ambLevel = l.ambientIntensity * shEvalPacked(sh, 0, 1, 0)[1]
  const u: Record<string, [number, number, number, number]> = {
    mainColor: [1, 1, 1, 1],
    texParams: [1, 0.5, 0, 0],
    sunDir: [sun[0], sun[1], sun[2], 0],
    sunColor: [l.sunColor[0] * sb, l.sunColor[1] * sb, l.sunColor[2] * sb, l.shadowIntensity],
    envParams: [l.ambientIntensity, l.ambientIntensity * l.envSpecScale, l.envL1Gain, l.envL2Gain],
    fogColor: [l.fog[0], l.fog[1], l.fog[2], l.exposure],
    fogParams: [l.fogStart, 1 / Math.max(1, l.fogEnd - l.fogStart), 0, 0],
    lampParams: [lamp.on ? lamp.brightness : 0, 1 / Math.max(1, lamp.range), cosO, 1 / Math.max(1e-3, cosI - cosO)],
    lampColor: [lamp.color[0], lamp.color[1], lamp.color[2], ambLevel],
  }
  const names = ['shRA', 'shRB', 'shRC', 'shGA', 'shGB', 'shGC', 'shBA', 'shBB', 'shBC']
  names.forEach((n, i) => { u[n] = [sh[i * 4], sh[i * 4 + 1], sh[i * 4 + 2], sh[i * 4 + 3]] })
  return u
}
