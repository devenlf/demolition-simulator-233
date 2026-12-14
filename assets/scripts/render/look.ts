// 画面参数总表（纯计算，不 import 'cc'，node 里能测）：光照、阴影、雾、色调映射、泛光、画质分档全在这一个文件里。
// 2026-12-13 已对着手机真机（资料/手机实录-原版/adb/，一加 8T 画质高）校过：tools/browser/lookcal-shots.mjs 出同机位截图，
// tools/lookcal/compare.mjs 逐区域对色（过程和差值表见 PLAN 第 4 节 port/lookcal）。标「推算」的是没有手机参照的。
//
// 原版手机端（已核实，见 docs/port/SYNC-1.0.27-分析.md 第 3 节、PLAN 第 7 节）：
//   前向 CEMap（无 SSAO）→ 线性 HDR → 泛光 Legacy（阈值 1.0、权重 0.25）→ ACES（Narkowicz 拟合）→ sRGB（pow 1/2.4）。
//   泛光合成时场景乘 (1 - 权重) = 0.75、泛光乘权重（手机真机反推：天空是纯清屏色，(205, 213, 218) = ACES(0.75 × 雾色)，
//   不受光照参数影响；马路、屋顶、阴影里等各区域换算回 HDR 也都是 233 的 0.72–0.75 倍）→ exposure。
//   运行时 shader（UrhoXRuntime Res/shadercache_runtime/shadercache_metal.pak 里的 PBRLitSolid / BloomHDR / Unlit，zstd 字典解出来读的）：
//     · 环境漫反射 = SH L2（Daytime.xml 的 27 个系数，按 Unity「归一化」约定直接求值）× 环境强度 + AmbientColor（预烘焙模式恒 0）；
//     · 环境高光 = 预滤波立方体图（DaySpecularHDR，RGBM×6）× 环境强度 × 1/(a²+1) × Fresnel(F0 → 掠射角 min(光滑度+金属度, 0.02))；
//       233 不能带这张图：用同一组 SH（Daytime SH 就是这张图的余弦卷积，量过，见 envL1Gain）+ 一个球面高斯亮区（图里地平线上的太阳光晕，
//       见 envLobe）近似。粗糙面几乎一样；光滑金属（羊角锤镀铬锤面、金色饰条）朝光晕那边会一片亮白，和手机一致，但没有云、地平线的细节；
//     · 太阳 = NdotL ×（底色 ×（1-金属度）/ π + GGX 高光 D·V·F）× 灯色 × 阴影，阴影 = 0.05 + 0.95 × 阴影图结果（Shadow Intensity 0.05）；
//     · F0 = 0.08 × 高光强度（Mat.Color 的 MatSpecColor 0.3 → 0.024；VoxelPBR SPECULAR 0.5 → 0.04；贴图集 PBRDiff 默认 0.5）与底色按金属度插值；
//     · 聚光（夜班头灯）= 平方反比 × (1-(d/r)⁴)² 窗口 × 锥角 ((cos-cosOuter)/(cosInner-cosOuter))²；
//     · 雾 = 按到镜头的距离线性混合（雾色是线性 HDR 值，混合在色调映射之前）；叠加 pass 的雾色引擎换成黑（Urho3D Batch.cpp 惯例，
//       Unlit shader 本身只是 mix(cFogColor, c, f)，所以叠加特效在远处是变暗而不是变成雾色）；
//     · 清屏色 = 雾色（也在色调映射之前），所以天空 = ACES(雾色)。
// 233 的做法（见 render/meshes.ts、resources/effects/chailou.effect、render/post.ts）：
//   高 / 中：逐像素算上面这套，片元里直接做 ACES + sRGB 写进 RGBA8（不开浮点缓冲，WebGL1 也能跑）；不做全屏泛光，
//      只有发光件另画一张 1/2 分辨率的亮部图按原版泛光算法做光晕（GLOW，用户 2026-12-14 定）。
//   低：还是「不受光材质 + 光照在顶点里算」的省法（原来是 CPU 烘进顶点色），公式换成上面这套的逐顶点简化版，没有光晕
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
  /** 环境高光里 SH 那部分再乘的系数（亮区单独用 envLobe 补上以后，其余方向的天比 SH 截断暗：拟合 0.8） */
  envSpecScale: number
  /**
   * 环境高光里 SH 一阶 / 二阶项的放大（光滑面用，粗糙度 1 时退回 1）。Daytime SH 是环境图的余弦卷积（辐照度 / π），
   * 镜面反射要的是辐射度本身：按 Ramamoorthi–Hanrahan 卷积系数 A0 : A1 : A2 = π : 2π/3 : π/4 反卷积 → 一阶 × 1.5、二阶 × 4。
   */
  envL1Gain: number
  envL2Gain: number
  /**
   * 环境图里的亮区（原版 DaySpecularHDR：地平线上方的太阳光晕，RGBM 解出来峰值 ≈ 5–6），SH 截断成模糊一片，这里单独用一个球面高斯补上：
   * 方向（原版坐标：yaw 0 = +z、90 = +x；elev 仰角，已经算上 Env Cube Angle 290 + 63.97 的旋转）、锐度、峰值颜色（线性 HDR，乘环境强度前）。
   * 用的时候按材质粗糙度和 GGX 反射瓣卷积（总能量不变）：镀铬（粗糙 0.16）几乎原样，粗糙 0.8 以上摊平到 0.2 以下。
   */
  envLobe: { yaw: number; elev: number; sharpness: number; color: RGB }
  /**
   * 环境高光的地面项（chailou.effect groundMix）：反射方向从 y = 0.4 × 粗糙度（越粗糙取的 mip 越糊，暗的地面越往上渗）往下 width 那么宽，
   * 按 smoothstep 混成 color（乘环境强度 × envSpecScale 前）；粗糙 0.45 以上逐渐减弱、0.75 以上不加（原版环境图很糊的那几级地平线以下是中灰，
   * 墙面 / 路面这类粗糙非金属照旧用 SH）。
   * 原版环境图地平线以下是暗的暖褐色，SH 外推（放大过二阶）在那里是偏蓝的亮灰：中等粗糙的暗色金属（破城巨锤暗钢、羊角锤黑钢）朝下 / 平视的面
   * 偏亮偏蓝。port/fxcolor 用浏览器解出的原版环境图（只拿来拟合）对仰角 -90°–40° 拟合 + 对手机巨锤 / 羊角锤取色定的。
   */
  envGround: { color: RGB; width: number }
  // ---- 阴影（Shadow Intensity：阴影里保留多少直射光）
  shadowIntensity: number
  // ---- 雾 / 清屏（线性 HDR 值，原版 zone.fogColor）
  fog: RGB
  fogStart: number
  fogEnd: number
  // ---- 头灯（夜班，原版聚光 2.4 / 42 米 / 68°；内锥角原版没设，按 Urho 默认 spot 图的软边估）
  lamp: { on: boolean; color: RGB; brightness: number; range: number; fov: number; innerFov: number }
  // ---- 色调：色调映射前的总乘数。原版没开自动曝光，但 Legacy 泛光合成把场景乘了 (1 - 泛光权重) = 0.75（见文件头）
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
 * Daytime.xml 原本太阳 3、Use Temperature（默认色温 6590K，按 Urho3D 的公式 ≈ (1.04, 0.98, 1.05)，基本是白），脚本覆盖成 1.6；色温不乘
 * （手机上受光面并不偏品红 / 偏蓝，乘了反而差得更多）。
 * 手机真机校过（2026-12-13）：太阳、环境、阴影、雾全用原版值就对得上，只差合成里的 0.75（exposure）和环境高光的近似（envSpecScale / envL2Gain / envLobe）。
 */
export const LOOK_DAY: Look = {
  sunDirUrho: [-0.55, -0.72, 0.42],
  sunColor: [1.0, 0.98, 0.94],
  sunBrightness: 1.6,
  ambientIntensity: 0.9,
  envSpecScale: 0.8,
  envL1Gain: 1.5,
  envL2Gain: 4.0,
  // 从原版 DaySpecularHDR_QualityLow（64² 立方体，ASTC 6×6，RGBM × 6，浏览器 WebGL 解码）拟合：最小二乘「0.8 × SH(1.5, 4) + 球面高斯」。
  // 0 / 1 级 mip：锐度 24、峰值 ≈ 5.0–5.7；2 级 mip（镀铬面粗糙 0.16 在原版取 mip ≈ 1.9）：锐度 16、峰值 (3.4, 4.0, 3.9)，取 2 级。
  // 方向：按 GL 立方体约定读出来在 yaw 120°（太阳那一侧）、仰角 15°；但手机上羊角锤镀铬面在朝向 90° / 135° / 180° 亮白、225°–315° 发暗，
  // 233 里亮区放 120° 时最亮的是 180°、放 60° 时 90° / 135° 亮（和手机一样）。60° 正好是 120° 绕 x 轴的镜像（引擎采样立方体时 z 轴
  // 大概是反的；SH 的 z 分量很小，漫反射上看不出来），按手机取 60°。
  envLobe: { yaw: 60, elev: 15, sharpness: 16, color: [3.4, 4.0, 3.9] },
  // 原版环境图 mip 2–3（中等粗糙金属取到的那几级）地平线以下：仰角 -30° 一圈平均 ≈ (0.32, 0.26, 0.14)、-60° ≈ (0.19, 0.14, 0.06)、正下 ≈ (0.13, 0.10, 0.04)；
  // 拟合（对数误差，仰角 -90°–40°）：地面色 (0.25, 0.19, 0.085)、宽 0.8–1.2、起点 y 0.10–0.15（粗糙 0.36–0.4 的 mip）→ 起点取 0.4 × 粗糙度
  // （固定 0.15 时镀铬锤面朝地平线那几个朝向比手机暗 20 多级）。宽取 0.8（手机羊角锤黑钢 8 个朝向平均 ΔE 4.9 → 3.3）
  envGround: { color: [0.25, 0.19, 0.085], width: 0.8 },
  shadowIntensity: 0.05,
  fog: [0.66, 0.80, 0.95],
  fogStart: 55,
  fogEnd: 185,
  lamp: { on: false, color: [1.0, 0.95, 0.84], brightness: 2.4, range: 42, fov: 68, innerFov: 50 },
  exposure: 0.75,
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
  /** 逐像素 PBR（三档都是 true：原版低画质只关阴影；false = 旧的逐顶点简化版，chailou.effect CHAILOU_LIT=0，留着不用） */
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
   * 发光件光晕（用户 2026-12-14 定：只给巨锤 / 超级武器这类 HDR 自发光件加，高 / 中开、低不开，不做全屏泛光；做法和参数见下面 GLOW）。
   * 画面里没有发光件的帧（街边拿羊角锤、合同模式）整段跳过，不多一个 pass；有发光件时前向照旧直接上屏（不离屏、画布抗锯齿照旧），
   * 多 1 个 1/2 分辨率的发光件 pass（只画发光件和手持模型）+ 6 个小图 pass（第 0 级另开一张时 7 个）+ 1 次全屏合成。
   * 缓冲 RGBA16F（WebGL2 / 带半浮点扩展的 WebGL1），都没有时 RGBA8（post.ts halfFloatTargets）。
   */
  glow: boolean
}

export const QUALITY: Record<QualityName, QualityTier> = {
  // 高：阴影 2 级 42 米（同原版）；前向直接上屏用画布自带的抗锯齿；发光件光晕开
  high: { lit: true, shadows: true, shadowMapSize: 1024, cascades: 2, shadowDistance: 42, shadowOccluderRange: 40, cascadeLambda: 0.75, pcf: 1, glow: true },
  // 中：阴影图减半（同原版）；另外只用 1 级、画 30 米（2 级时大地块的格子楼要在两级阴影图里各画一遍）；发光件光晕开
  mid: { lit: true, shadows: true, shadowMapSize: 512, cascades: 1, shadowDistance: 30, shadowOccluderRange: 30, cascadeLambda: 0.75, pcf: 1, glow: true },
  // 低：同高画质的逐像素 PBR，只关阴影（原版 Prefs.ApplyQuality 低 = 关阴影，手机上和高只差阴影）；不开光晕（用户 2026-12-14 定）
  low: { lit: true, shadows: false, shadowMapSize: 512, cascades: 1, shadowDistance: 0, shadowOccluderRange: 0, cascadeLambda: 0.75, pcf: 0, glow: false },
}

/**
 * 发光件光晕（port/glowbloom，用户 2026-12-14 定范围）。原版手机端是全屏泛光 Legacy（Daytime.xml：Bloom Threshold 1.0、Bloom Weight 0.25；
 * BloomHDR：亮度 Rec.709、亮部 = HDR × max(L - 阈值, 0) / L，1/4 起四级 2× 降采样、从小往大「低一级 ±0.643 纹素 4 点平均 + 本级」相加，
 * 合成 ACES(场景 × 0.75 + 泛光 × 权重)）。233 只让发光件进泛光（render/post.ts、chailou.effect 的 chailou-glow 相位）：
 *   · 进光晕的：带自发光通道的材质（mat-spec opaqueGlow：破城巨锤 glow_gold、超级武器 glow 槽、超武挂的不透明 Mat.Glow——新武器只要走 glowChannel 就自动进），
 *     亮部按原版公式在 shader 里用真的 HDR 算（不再从 8 位颜色反推），所以「超过 1 才泛」和原版一样；
 *     半透明 Mat.Glow 按 matGlowBloom 判（原版里合成后够亮的才进：只有 Lv30 震裂区圆盘；火球 / 金箱光柱 / 信标 / 气泡 / 光墙原版几乎不过阈值，手机上看不出光晕，不进）。
 *   · 手持模型（挂镜头的）别的零件也画进发光件 pass，只写深度和亮度（挡住锤身后面的发光件、合成时知道底下多亮），weaponMetal 打开时金属高光也按阈值进（原版 08_tower_9
 *     金色竖条旁的亮边、右端钢板、08_tower_5 手柄金环的月牙亮边其实是金属反射环境图亮区，不是自发光件——Body_Glow 只在锤头 y 0.82–1.06；用户定的范围不含，默认关）。
 * 参数：threshold / weight 是原版值；模糊核照 render2 读出来的原版 shader（4 级 2× 降采样、±0.643 纹素 4 点相加）。
 *   扩散：原版手机原生分辨率渲染、泛光 1/4 屏起（手机截图边缘是 1 像素硬台阶，没缩放），第 0 级按屏幕物理像素定（levelPx）。
 *   08_tower_9 两处亮源外的光晕剖面（HDR 增量按离亮边 8 像素归一化）和「1/4 屏起」的一维模拟 RMS 0.09–0.18；以前按画布 1/4 起（3 倍屏上 = 1/8 屏）宽一倍、RMS 0.27–0.38
 *   （tools/lookcal/glowcal.mjs 第一部分）。
 *   强度：08_tower_1 / 08_tower_9 发光件旁暗钢的提亮（每张按锤头对齐，开 − 停光晕）：手机 11.8 / 7.9 / 3.4 级，233 pulse 1.1 时 gain 0.25 → 11.4 / 8.8 / 2.4、
 *   0.3 → 13.2 / 10.1 / 3.0。手机的呼吸相位不知道（0.85–1.35，待机时亮部 (L-1)/L 对它非常敏感：同一 gain 下 p0.85 / 1.35 差 5–6 倍），按 1.1 取 gain 0.3（等效权重 0.075）；
 *   要是手机那两张其实在 1.35 附近，gain 应在 0.15–0.2。标定过程见 PLAN 第 4 节 port/glowbloom。
 */
export const GLOW = {
  threshold: 1.0,
  weight: 0.25,
  /** 总强度标定（乘在 weight 上，见上） */
  gain: 0.3,
  /** 模糊几级（原版 1/4、1/8、1/16、1/32 屏幕） */
  levels: 4,
  /**
   * 第 0 级一个纹素占几个屏幕物理像素（原版手机按原生分辨率渲染、泛光从 1/4 起 → 4）。233 手机上画布最多 1.5 倍设备像素，
   * 3 倍屏的画布只有屏幕一半 → 第 0 级 = 1/2 画布 = 发光件图本身（post.ts）。运行时改了要 World.glowResize() 才生效
   */
  levelPx: 4,
  /** 亮部写进缓冲前乘的系数（RGBA8 时亮部 4 以内不截断；半浮点一样乘，省得分两套） */
  store: 0.25,
  /**
   * 设备支持就用 RGBA16F 缓冲（post.ts halfFloatTargets）。RGBA8 一级 = 0.3 / 255 HDR，在暗钢（40–70 级）上就是 1–1.5 个屏幕色阶，
   * 光晕的尾巴会截成一圈台阶；false = 一律 RGBA8（测降级用，改了 World.glowResize()）
   */
  halfFloat: true,
  /** 半透明发光件算「合成后的亮度」时估的背景（线性 HDR，≈ 马路 / 墙；发光件 pass 里没有背景） */
  bgRef: 0.3,
  /** 半透明 Mat.Glow 进光晕的门槛：朝上的面盖在 bgRef 上、原版合成后亮部系数 (L-1)/L 至少这么多 */
  matGlowMin: 0.1,
  /** 手持模型的金属高光也按阈值进光晕（默认关，见上） */
  weaponMetal: false,
}

const lum3 = (c: readonly number[]) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]

/** 原版亮部（BloomHDR Legacy）：HDR × max(L - 阈值, 0) / L */
export function brightPass(c: readonly number[], threshold = GLOW.threshold): RGB {
  const L = lum3(c)
  const k = L > threshold ? (L - threshold) / L : 0
  return [c[0] * k, c[1] * k, c[2] * k]
}

/**
 * 光晕合成（post.ts 合成 pass 的 JS 版）：硬件混合是 screen（out = dst + s × (1 - dst)），s 按底下这一点的亮度 d（0–1，屏幕色）算，
 * 使得亮度 d 的地方正好 = 原版 ACES(场景 + 泛光 × 权重)：s = (T(T⁻¹(d) + Δ) - d) / (1 - d)，T = ACES → sRGB（场景已乘曝光）。
 * 用亮度不用逐通道：一张 RGBA8 的 alpha 就装得下；对暗钢 / 天 / 马路 / 红墙逐通道误差 ≤ 5 级（金色这种蓝通道远低于亮度的，蓝通道在亮光晕里差 8–17 级）。
 */
export function glowScreen(d: number, delta: readonly number[]): RGB {
  const dd = Math.min(Math.max(d, 0), 0.999)
  const x0 = acesInv(decodeSrgb(dd))
  return [0, 1, 2].map(c => Math.min(1, Math.max(0, (encodeSrgb(aces(x0 + delta[c])) - dd) / (1 - dd)))) as RGB
}

/**
 * 半透明 Mat.Glow（自发光 = 底色 ×(1.1, 0.75, 0.3)）进不进光晕：按原版公式算朝上的面（SH 环境 × 环境强度 + 太阳 N·L/π）+ 自发光，
 * 按透明度盖在 GLOW.bgRef 上，亮部系数 (L-1)/L ≥ matGlowMin 才进。光墙（自定自发光）、不透明的不归这里管。
 */
export function matGlowBloom(m: { r: number; g: number; b: number; a: number }, look: Look = LOOK_DAY): boolean {
  if (!(m.a < 0.999)) return false
  const E = shEvalPacked(shPacked(), 0, 1, 0)
  const s = sunFromUrhoDir(look.sunDirUrho)
  const k = Math.max(0, s[1]) / Math.PI
  const alb = [m.r, m.g, m.b], em = [m.r * 1.1, m.g * 0.75, m.b * 0.3]
  const c = alb.map((v, i) => m.a * (v * (E[i] * look.ambientIntensity + look.sunColor[i] * look.sunBrightness * k) + em[i]) + (1 - m.a) * GLOW.bgRef)
  const L = lum3(c)
  return L > 1 && (L - 1) / L >= GLOW.matGlowMin
}

/**
 * 233 在 RGBA8（已经 ACES + sRGB）里混合半透明 / 叠加，近似原版「线性 HDR 里混合、×0.75、最后整张 ACES」（chailou.effect 文件头）：
 *   半透明：透明度换成 α' = 1 - (1-α)^m，m = alphaM0 + alphaA × clamp((L - alphaL0) / alphaW)，L = 这一层出屏颜色的亮度。
 *           随机颜色 / 透明度 / 背景、1–4 层叠加和「HDR 里混合」比最小二乘：0.8 / 1.2 / 0.4 / 0.5，RMS 11 级（照搬 α 混合 21 级）。
 *           手机上看得出来的就是这个：拆除区光墙是一层奶白青色、盖住后面的房子，粉尘、火球「偏白偏亮」。
 *   叠加：原版 = T(T⁻¹(背景) + 颜色)（T = ×0.75 → ACES → sRGB），对背景是凸的；233 取 out = src × (1 - dst) + dst × (1 - a)
 *         （chailou.effect 叠加技术的混合因子 ONE_MINUS_DST_COLOR / ONE_MINUS_SRC_ALPHA），src = ACES(颜色)^addPow、a = addDim × max(src)。
 *         addDim = 0 就是以前的 screen 混合（port/lookcal：addPow 0.65）；screen 在中亮背景上比原版亮 10–16 级（巨锤蓄满的冲击环偏黄偏亮）。
 *         2026-12-14（port/fxcolor）定 0.6 / 0.03：
 *           · 真实画面（tools/browser/fxcolor-shots.mjs 冻结同一帧、tools/lookcal/addref.mjs 按原版公式出逐像素参照，扫 addPow 0.5–0.9 × addDim 0–0.05）：
 *             蓄满砸中 90 毫秒 / 200 毫秒、轻点 60 毫秒三帧平均 ΔE 5.9 → 5.2（200 毫秒 7.2 → 5.8、轻点 5.2 → 3.9；90 毫秒那帧叠了很多层、接近纯白，5.4 → 6.0）；
 *           · 合成数据（1–3 层叠加、爬塔 / 吸渣 / 激励武器的全部叠加色、巨锤场景的背景）：ΔE 4.2–5.0 → 2.6–3.2（RGB 均方根 9 → 4.6–4.8 级）。
 *         代价：a > 0 时一层层叠下去最亮只到 1/(1+addDim) ≈ 97%（248 级）：蓄满中心叠了很多层的地方原版是纯白，233 差几级；addDim 再大这里差得更多。
 * 不是原版参数，是混合方式的近似系数；半透明那组改了要重新对 02 砸墙粉尘、拆除区光墙、11 起爆火球（它们不走叠加，改 addPow / addDim 不影响）。
 */
export const BLEND = { alphaM0: 0.8, alphaA: 1.2, alphaL0: 0.4, alphaW: 0.5, addPow: 0.6, addDim: 0.03 }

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

// ---------------------------------------------------------------- 高 / 中画质的环境高光（port/metalenv2）

/**
 * 原版环境图 DaySpecularHDR_QualityLow（64² 立方体、7 级 mip，原版手机上唯一的一张）各级 mip 的参数化拟合，chailou.effect envSpec 用。
 * 原版 PBRLitSolid（运行时 shadercache_metal.pak 解出来的 Metal 源码）：反射向量 2 sat(N·V) N − V、选级 mip = 6 r (1.7 − 0.7 r)、
 * 采样 × RGBM 6 × u_EnvTextureIntensity.y × 1/(a²+1) × Fresnel。图本身不进包，只放拟合出的参数（tools/lookcal/envspec-fit.mjs，
 * 误差在「× 0.72 × F0 0.8 / 0.15 × 曝光 0.75 → ACES → sRGB」的屏幕色里算，mip 0.5–6 按游戏里金属粗糙度加权）。
 *   天 = mix(skyH, skyZ, y^ps)、地 = mix(gndH, gndN, (−y)^pg)，按第 m 级的地平线半宽 / 偏移 smoothstep 混，再按 k 趋同到 avg；
 *   加 lobes 个球面高斯（envmap 坐标的方位 / 仰角，λ 锐度、rgb 峰值），和第 m 级的糊 λb 卷积。
 * mips[i] = [λb, 地平线半宽, 地平线偏移, 趋同 k]（第 i 级，级间线性插值）。数值是线性 HDR、乘环境高光强度（ambientIntensity × envSpecScale）前。
 */
export interface EnvSpecFit {
  /** 天的地平线色按方位：常数、cosφ、sinφ、cos2φ、sin2φ（方位是原版环境坐标：0 = +z、90 = +x） */
  skyH: [RGB, RGB, RGB, RGB, RGB]
  /** 地的地平线色按方位：常数、cosφ、sinφ */
  gndH: [RGB, RGB, RGB]
  skyZ: RGB; gndN: RGB; avg: RGB; ps: number; pg: number
  mips: [number, number, number, number][]
  lobes: { yaw: number; el: number; lam: number; rgb: RGB }[]
}

// ENV_SPEC 开始（tools/lookcal/envspec-fit.mjs 拟合、tools/lookcal/envspec-ts.mjs 写进来，别手改）
export const ENV_SPEC: EnvSpecFit = {
  // 拟合误差：屏幕色（0–1）均方根 0.0300（tools/lookcal/envspec-fit.mjs）
  skyH: [[0.83, 1.182, 1.567], [0.033, 0.035, 0.016], [0.8, 1.12, 1.419], [-0.337, -0.283, -0.071], [-0.188, -0.305, -0.388]],
  gndH: [[0.507, 0.393, 0.188], [0.209, 0.159, 0.086], [-0.074, -0.035, -0.002]],
  skyZ: [0, 0, 0.195], gndN: [0.108, 0.078, 0.023], avg: [0.433, 0.385, 0.29], ps: 1.635, pg: 1.006,
  mips: [[171.45, 0.037, 0.061, 0], [42.18, 0.127, 0.046, 0], [17.75, 0.604, 0.069, 0.062], [9.27, 0.746, 0.015, 0.176], [4.35, 0.845, -0.113, 0.454], [3.05, 0.997, -0.215, 0.528], [2.34, 1, -0.3, 0.631]],
  lobes: [
    { yaw: 106.6, el: 20.4, lam: 12.09, rgb: [3.142, 3.28, 2.467] },
    { yaw: 229.4, el: 42.9, lam: 13.18, rgb: [1.57, 1.942, 2.054] },
    { yaw: 189.2, el: 9, lam: 50.06, rgb: [1.49, 1.475, 0.675] },
    { yaw: 18, el: 48.2, lam: 45.26, rgb: [0.855, 0.97, 0.727] },
    { yaw: 294.1, el: 33.9, lam: 20.01, rgb: [1.009, 1.299, 1.615] },
    { yaw: 86.3, el: 81.5, lam: 46.57, rgb: [1.166, 2.013, 2.6] },
  ],
}
// ENV_SPEC 结束

/** shader 里最多几个亮区（chailou.effect envSgA0–5 / envSgC0–5） */
export const ENV_SG_MAX = 6

/** envmap 坐标（= shEvalUrho 坐标：原版左手系、转过环境角）的方位 / 仰角 → Cocos 世界方向（shUniforms 里那个变换 T 的逆，T 是对称正交的，逆 = 自己） */
export function envDirToWorld(yawDeg: number, elDeg: number, angleDeg = DAYTIME_ENV_ANGLE): RGB {
  const y = yawDeg * Math.PI / 180, e = elDeg * Math.PI / 180
  const v = [Math.sin(y) * Math.cos(e), Math.sin(e), Math.cos(y) * Math.cos(e)]
  const a = angleDeg * Math.PI / 180, S = Math.sin(a), C = Math.cos(a)
  return [C * v[0] - S * v[2], v[1], -S * v[0] - C * v[2]]
}

/** 原版选级：mip = 6 r (1.7 − 0.7 r)，夹 0–6 */
export function envMipOf(rough: number): number {
  return Math.min(6, Math.max(0, 6 * rough * (1.7 - 0.7 * rough)))
}

/** envSpec 的 uniform（名字 → vec4），同 chailou.effect 的打包 */
export function envSpecUniforms(f: EnvSpecFit = ENV_SPEC, angleDeg = DAYTIME_ENV_ANGLE): Record<string, [number, number, number, number]> {
  const a = angleDeg * Math.PI / 180
  const w4 = (c: RGB, w = 0): [number, number, number, number] => [c[0], c[1], c[2], w]
  const u: Record<string, [number, number, number, number]> = {
    envSkyH0: w4(f.skyH[0], f.ps), envSkyH1: w4(f.skyH[1], f.pg), envSkyH2: w4(f.skyH[2]), envSkyH3: w4(f.skyH[3]), envSkyH4: w4(f.skyH[4]),
    envGndH0: w4(f.gndH[0], Math.cos(a)), envGndH1: w4(f.gndH[1], Math.sin(a)), envGndH2: w4(f.gndH[2]),
    envSkyZ: w4(f.skyZ), envGndN: w4(f.gndN), envAvg: w4(f.avg),
  }
  for (let i = 0; i < 7; i++) u['envMip' + i] = [...f.mips[i]] as [number, number, number, number]
  for (let i = 0; i < ENV_SG_MAX; i++) {
    const l = f.lobes[i]
    if (!l) { u['envSgA' + i] = [0, 1, 0, 10]; u['envSgC' + i] = [0, 0, 0, 0]; continue }
    const d = envDirToWorld(l.yaw, l.el, angleDeg)
    u['envSgA' + i] = [d[0], d[1], d[2], l.lam]
    u['envSgC' + i] = [l.rgb[0], l.rgb[1], l.rgb[2], 0]
  }
  return u
}

/** 同 chailou.effect envSpec（R：Cocos 世界反射方向，单位向量）→ 线性 HDR（乘环境高光强度前）；测试、校色工具用 */
export function envSpecEval(R: readonly number[], rough: number, f: EnvSpecFit = ENV_SPEC, angleDeg = DAYTIME_ENV_ANGLE): RGB {
  const m = envMipOf(rough)
  const t = [0, 0, 0, 0]
  for (let i = 0; i < 7; i++) {
    const w = i === 0 ? Math.min(1, Math.max(0, 1 - m)) : i === 6 ? Math.min(1, Math.max(0, m - 5)) : Math.min(1, Math.max(0, 1 - Math.abs(m - i)))
    for (let k = 0; k < 4; k++) t[k] += f.mips[i][k] * w
  }
  const a = angleDeg * Math.PI / 180, S = Math.sin(a), C = Math.cos(a)
  let cx = -S * R[0] - C * R[2], sx = C * R[0] - S * R[2]
  const hl = Math.max(1e-3, Math.hypot(cx, sx)); cx /= hl; sx /= hl
  const hb = [cx, sx, cx * cx - sx * sx, 2 * cx * sx]
  const y = R[1]
  const ys = Math.pow(Math.max(y, 0), f.ps), yg = Math.pow(Math.max(-y, 0), f.pg)
  let h = Math.min(1, Math.max(0, (y - t[2] + t[1]) / (2 * t[1])))
  h = h * h * (3 - 2 * h)
  const out: RGB = [0, 0, 0]
  for (let c = 0; c < 3; c++) {
    const hs = f.skyH[0][c] + f.skyH[1][c] * hb[0] + f.skyH[2][c] * hb[1] + f.skyH[3][c] * hb[2] + f.skyH[4][c] * hb[3]
    const hg = f.gndH[0][c] + f.gndH[1][c] * hb[0] + f.gndH[2][c] * hb[1]
    const sky = hs + (f.skyZ[c] - hs) * ys
    const gnd = hg + (f.gndN[c] - hg) * yg
    const b = gnd + (sky - gnd) * h
    out[c] = b + (f.avg[c] - b) * t[3]
  }
  for (const l of f.lobes.slice(0, ENV_SG_MAX)) {
    const d = envDirToWorld(l.yaw, l.el, angleDeg)
    const lp = l.lam * t[0] / (l.lam + t[0])
    const g = (lp / l.lam) * Math.exp(lp * (R[0] * d[0] + R[1] * d[1] + R[2] * d[2] - 1))
    for (let c = 0; c < 3; c++) out[c] += l.rgb[c] * g
  }
  for (let c = 0; c < 3; c++) out[c] = Math.min(6, Math.max(0, out[c]))
  return out
}

/** 环境图亮区方向（Cocos 世界坐标，单位向量）：原版坐标 yaw / 仰角 → (sin yaw cos el, sin el, cos yaw cos el) → z 取反 */
export function envLobeDir(l: Look): RGB {
  const y = l.envLobe.yaw * Math.PI / 180, e = l.envLobe.elev * Math.PI / 180
  return [Math.sin(y) * Math.cos(e), Math.sin(e), -Math.cos(y) * Math.cos(e)]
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
    texParams: [BLEND.addDim, 0.5, BLEND.alphaM0, BLEND.alphaA],
    sunDir: [sun[0], sun[1], sun[2], BLEND.addPow],
    sunColor: [l.sunColor[0] * sb, l.sunColor[1] * sb, l.sunColor[2] * sb, l.shadowIntensity],
    envParams: [l.ambientIntensity, l.ambientIntensity * l.envSpecScale, l.envL1Gain, l.envL2Gain],
    fogColor: [l.fog[0], l.fog[1], l.fog[2], l.exposure],
    fogParams: [l.fogStart, 1 / Math.max(1, l.fogEnd - l.fogStart), BLEND.alphaL0, 1 / BLEND.alphaW],
    lampParams: [lamp.on ? lamp.brightness : 0, 1 / Math.max(1, lamp.range), cosO, 1 / Math.max(1e-3, cosI - cosO)],
    lampColor: [lamp.color[0], lamp.color[1], lamp.color[2], ambLevel],
    envLobe: [...envLobeDir(l), l.envLobe.sharpness] as [number, number, number, number],
    envLobeColor: [l.envLobe.color[0], l.envLobe.color[1], l.envLobe.color[2], 0],
    envGround: [l.envGround.color[0], l.envGround.color[1], l.envGround.color[2], l.envGround.width],
    // 发光件 pass（chailou.effect glow 入口）：阈值、亮部写缓冲的系数、半透明发光件估的背景
    glowParams: [GLOW.threshold, GLOW.store, GLOW.bgRef, 0],
    ...envSpecUniforms(),
  }
  const names = ['shRA', 'shRB', 'shRC', 'shGA', 'shGB', 'shGC', 'shBA', 'shBB', 'shBC']
  names.forEach((n, i) => { u[n] = [sh[i * 4], sh[i * 4 + 1], sh[i * 4 + 2], sh[i * 4 + 3]] })
  return u
}
