// 发光件光晕（port/glowbloom，用户 2026-12-14 定：只给巨锤 / 超级武器这类 HDR 自发光件加，高 / 中开、低不开，不做全屏泛光；参数 look.ts GLOW）。
// 挂进 Cocos 3.8 的 Builtin 渲染管线：管线每帧读相机的 pipelineSettings，里面 `_passes` 是自定义的 PipelinePassBuilder
// （builtin-pipeline.ts _preparePipelinePasses）。Builtin 自己的泛光 / 色调映射 / FXAA / MSAA 全关，前向 pass 永远直接画到屏幕（画布自带抗锯齿）。
// 每帧（configCamera）先看画面里有没有亮着的发光件（ModelView / FxView 登记的渲染器：开着、在视锥里、自发光不为 0）：
//   · 没有（街边拿羊角锤、合同模式全程）：什么都不加，和不开一样；
//   · 有：前向画完以后再加
//       1. 发光件 pass（1/2 分辨率，chailou.effect 的 chailou-glow 相位）：只画带这个相位的材质——发光件（自发光通道 / 够亮的半透明 Mat.Glow）
//          写原版亮部 HDR × max(L-1, 0)/L，手持模型别的零件只写深度（挡住锤身后面的发光件）；a 记这一点出屏的亮度（没画到的地方填天色亮度）；
//       2. 四级 2× 降采样、从小往大「低一级 ±0.643 纹素 4 点平均 + 本级」（原版 BloomHDR Legacy 的四级）。第 0 级按屏幕物理像素定
//          （原版原生分辨率渲染，1/4 屏幕起到 1/32；GLOW.levelPx）：3 倍屏手机上 233 画布只有屏幕一半，第 0 级就是发光件图本身（1/2 画布），
//          以前按画布 1/4 起，光晕比手机宽一倍、近处弱（PLAN 第 4 节 port/glowbloom 的线扩散对照）；
//       3. 合成：screen 混合画回屏幕，系数按 1 里记的亮度算到和原版 ACES(场景 + 泛光 × 权重) 一致（look.ts glowScreen）。
//     3 倍屏一共 8 个 pass（1 个画场景物体、3 个降采样、3 个累加、1 个全屏合成；第 0 级另开一张时 9 个）。
//     缓冲 RGBA16F（能渲染 + 线性过滤时，WebGL2 / 带半浮点扩展的 WebGL1）或 RGBA8（都没有时：亮部 × store，暗处一级 ≈ 1–1.5 个屏幕色阶，尾巴会断成一圈）。
import { EffectAsset, Material, MeshRenderer, Vec4, game, geometry, gfx, renderer, rendering } from 'cc'
import { GLOW } from './look'
import type { GlowChannel } from '../game/art/mat-spec'

// ---------------------------------------------------------------- 发光件登记

interface Emitter { ch: GlowChannel | null }
const emitters = new Map<MeshRenderer, Emitter>()

/** 登记一个画发光件的渲染器（ch：自发光通道，自发光为 0 时不算；半透明 Mat.Glow 给 null） */
export function addGlowEmitter(r: MeshRenderer, ch: GlowChannel | null) { emitters.set(r, { ch }) }
export function removeGlowEmitter(r: MeshRenderer) { emitters.delete(r) }

/** 自发光通道亮度（Rec.709 × 倍数）低于这个当关着 */
const MIN_EMIT = 0.05

/** 这一帧画面里亮着的发光件有几个（渲染器开着、模型在视锥里、自发光不为 0）；删掉的渲染器顺手清掉 */
export function glowEmittersVisible(cam: renderer.scene.Camera): number {
  let n = 0
  for (const [r, e] of emitters) {
    if (!r.isValid) { emitters.delete(r); continue }
    if (!r.enabledInHierarchy) continue
    const m = r.model
    if (!m || !m.enabled) continue
    const c = e.ch
    if (c && (0.2126 * c.rgb[0] + 0.7152 * c.rgb[1] + 0.0722 * c.rgb[2]) * c.mult < MIN_EMIT) continue
    const wb = m.worldBounds
    if (wb && !geometry.intersect.aabbFrustum(wb, cam.frustum)) continue
    n++
  }
  return n
}

/** 登记了几个（测试 / 统计） */
export function glowEmitterCount(): number { return emitters.size }

// ---------------------------------------------------------------- 管线 pass

const clearBlack = new gfx.Color(0, 0, 0, 0)

/**
 * 光晕缓冲能不能用 RGBA16F（能当渲染目标、能线性过滤）。Cocos 3.8.8 的 WebGL2 设备只在有 OES_texture_half_float_linear 时才给半浮点标
 * LINEAR_FILTER，可这个扩展 WebGL2 里不暴露（半浮点线性过滤是 WebGL2 自带的），getFormatFeatures 永远说不行 → 以前一直退回 RGBA8；
 * 反过来它不看 EXT_color_buffer_float 就标了能渲染。所以 WebGL2 直接看 EXT_color_buffer_float / EXT_color_buffer_half_float，
 * WebGL1 照 Cocos 的标记（OES_texture_half_float + _linear + EXT_color_buffer_half_float）。
 */
function halfFloatTargets(dev: gfx.Device): boolean {
  if (!GLOW.halfFloat) return false
  if (dev.gfxAPI === gfx.API.WEBGL2) {
    const gl = (dev as unknown as { gl?: WebGL2RenderingContext }).gl
    try { return !!gl && !!(gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float')) } catch { return false }
  }
  const need = gfx.FormatFeatureBit.RENDER_TARGET | gfx.FormatFeatureBit.SAMPLED_TEXTURE | gfx.FormatFeatureBit.LINEAR_FILTER
  return (dev.getFormatFeatures(gfx.Format.RGBA16F) & need) === need
}

/** 屏幕物理像素宽（画布 CSS 宽 × 设备像素比；Cocos 的 screen.windowSize 按封顶 2 的像素比算，3 倍屏上不对） */
function physicalWidth(): number {
  const c = game.canvas as HTMLCanvasElement | null
  const dpr = typeof window !== 'undefined' && window.devicePixelRatio > 0 ? window.devicePixelRatio : 1
  return c && c.clientWidth > 0 ? Math.round(c.clientWidth * dpr) : 0
}

/** Builtin 管线的设置（字段照 builtin-pipeline-types.ts makePipelineSettings；Builtin 只读这些） */
function makeSettings(pass: GlowPass): any {
  return {
    msaa: { enabled: false, sampleCount: gfx.SampleCount.X2 },
    enableShadingScale: false,
    shadingScale: 1.0,
    bloom: { enabled: false, type: 0, material: null, kawaseFilterMaterial: null, mipmapFilterMaterial: null, enableAlphaMask: false, iterations: 3, threshold: 0.8, intensity: 1 },
    toneMapping: { material: null },
    colorGrading: { enabled: false, material: null, contribute: 1, colorGradingMap: null },
    fsr: { enabled: false, material: null, sharpness: 0.8 },
    fxaa: { enabled: false, material: null },
    depthOfField: { enabled: false, material: null, focusDistance: 0, focusRange: 0, bokehRadius: 1 },
    _passes: [pass],
  }
}

export class GlowPass implements rendering.PipelinePassBuilder {
  /** 开光晕（高 / 中画质，look.ts QUALITY.glow） */
  enabled = false
  /** 校色工具临时停掉（World.fxDebug：叠加原始值 / 反射方向截图时不能带光晕） */
  suspended = false
  material: Material | null = null
  /** 天色亮度（sRGB 0–1 的 Rec.709 亮度；发光件 pass 清屏填进 a：手持模型以外的地方合成时按天色算） */
  skyLum = 0.8
  /** 缓冲格式（windowResize 时按设备定） */
  format: gfx.Format = gfx.Format.RGBA8
  /** 统计：画过光晕的帧、开着但画面里没有发光件整段跳过的帧、上一帧亮着的发光件数 */
  frames = 0
  skipped = 0
  visible = 0
  private active = false
  private readonly params = new Vec4()
  private readonly clearSrc = new gfx.Color(0, 0, 0, 0.8)
  private winId = -1
  private srcName = ''
  private depthName = ''
  private srcW = 1
  private srcH = 1
  private names: string[] = []
  private widths: number[] = []
  private heights: number[] = []
  /** 第 0 级就是发光件图本身（3 倍屏手机：画布是屏幕的一半） */
  private l0IsSrc = false

  getConfigOrder(): number { return 0 }
  /** 在前向（100）之后、Builtin 色调映射（300）和界面（1000）之前 */
  getRenderOrder(): number { return 200 }

  configCamera(camera: Readonly<renderer.scene.Camera>, _ppl: any, cameraConfigs: any): void {
    this.active = false
    if (!this.enabled || this.suspended || !this.material || !cameraConfigs.enableFullPipeline) return
    this.visible = glowEmittersVisible(camera as renderer.scene.Camera)
    this.active = this.visible > 0
    if (!this.active) this.skipped++
    // 不加 remainingPasses：前向照旧直接画到屏幕，光晕最后 screen 混合画上去
  }

  windowResize(ppl: rendering.BasicPipeline, _pplConfigs: any, cameraConfigs: any, window: renderer.RenderWindow): void {
    if (!this.enabled) return
    const id = window.renderWindowId
    this.format = halfFloatTargets(ppl.device) ? gfx.Format.RGBA16F : gfx.Format.RGBA8
    this.winId = id
    const W = Math.max(1, cameraConfigs.width), H = Math.max(1, cameraConfigs.height)
    this.srcW = Math.max(1, Math.floor(W / 2))
    this.srcH = Math.max(1, Math.floor(H / 2))
    this.srcName = `ChGlowSrc${id}`
    this.depthName = `ChGlowDepth${id}`
    // 常驻（PERSISTENT）：默认 MANAGED 的缓冲，渲染图觉得「这一帧没用到」就在帧末删掉、下一帧重建（深度缓冲清了不存，正好被当成没用到），
    // 每帧重建贴图 + 帧缓冲（gl.checkFramebufferStatus 同步等 GPU）在 Mac 上就要 0.8 ms
    const keep = rendering.ResourceResidency.PERSISTENT
    ppl.addRenderTarget(this.srcName, this.format, this.srcW, this.srcH, keep)
    ppl.addDepthStencil(this.depthName, gfx.Format.DEPTH_STENCIL, this.srcW, this.srcH, keep)
    // 第 0 级按屏幕物理像素定：原版手机按原生分辨率渲染、泛光 1/4 起，一个纹素 = GLOW.levelPx 个物理像素。233 手机上画布最多 1.5 倍设备像素
    // （Boot.fitScreen），3 倍屏上画布只有屏幕的一半 → 第 0 级 = 发光件图本身（1/2 画布），不另开一张，直接往它的 rgb 上累加（a 不动）；
    // 画布 = 屏幕（1 倍屏电脑）时第 0 级 = 1/4 画布；2 倍屏手机 1/3 画布
    const phys = Math.max(W, physicalWidth())
    const l0 = Math.min(this.srcW, Math.max(1, Math.round(phys / Math.max(1, GLOW.levelPx))))
    this.l0IsSrc = l0 >= this.srcW
    this.names.length = this.widths.length = this.heights.length = 0
    let w = this.l0IsSrc ? this.srcW : l0
    let h = this.l0IsSrc ? this.srcH : Math.max(1, Math.round(this.srcH * l0 / this.srcW))
    for (let i = 0; i < 4; i++) {
      if (i > 0) { w = Math.max(1, Math.floor(w / 2)); h = Math.max(1, Math.floor(h / 2)) }
      const name = i === 0 && this.l0IsSrc ? this.srcName : `ChGlow${id}_${i}`
      this.names.push(name); this.widths.push(w); this.heights.push(h)
      if (name !== this.srcName) ppl.addRenderTarget(name, this.format, w, h, keep)
    }
  }

  /** 统计 / 测试：缓冲格式、发光件图和各级的尺寸 */
  sizes() { return { src: [this.srcW, this.srcH], levels: this.widths.map((w, i) => [w, this.heights[i]]), l0IsSrc: this.l0IsSrc } }

  setup(ppl: rendering.BasicPipeline, pplConfigs: any, cameraConfigs: any, camera: renderer.scene.Camera, context: any,
    prev?: rendering.BasicRenderPassBuilder): rendering.BasicRenderPassBuilder | undefined {
    if (!this.active) return prev
    const id = camera.window.renderWindowId
    if (this.winId !== id || this.names.length !== 4) this.windowResize(ppl, pplConfigs, cameraConfigs, camera.window)
    this.frames++
    const mat = this.material!
    const QH = rendering.QueueHint, SF = rendering.SceneFlags
    const LoadOp = gfx.LoadOp, StoreOp = gfx.StoreOp
    const P = this.params
    const light = camera.scene ? camera.scene.mainLight || undefined : undefined
    const LEVELS = Math.max(1, Math.min(4, GLOW.levels | 0))

    // 1. 发光件 pass（1/2）：发光件写亮部，手持模型的别的零件只占深度；a = 出屏亮度，没画到的地方是天色亮度
    this.clearSrc.w = this.skyLum
    let pass = ppl.addRenderPass(this.srcW, this.srcH, 'default')
    pass.name = 'ChailouGlowSource'
    pass.addRenderTarget(this.srcName, LoadOp.CLEAR, StoreOp.STORE, this.clearSrc)
    pass.addDepthStencil(this.depthName, LoadOp.CLEAR, StoreOp.DISCARD, 1, 0, gfx.ClearFlagBit.DEPTH_STENCIL)
    if (cameraConfigs.enableMainLightShadowMap) pass.addTexture(`ShadowMap${id}`, 'cc_shadowMap')
    pass.addQueue(QH.OPAQUE, 'chailou-glow').addScene(camera, SF.OPAQUE, light)
    pass.addQueue(QH.BLEND, 'chailou-glow').addScene(camera, SF.BLEND, light)

    // 2. 发光件图 → 第 0 级（第 0 级就是发光件图本身时没有这一步）
    if (!this.l0IsSrc) {
      pass = ppl.addRenderPass(this.widths[0], this.heights[0], 'chailou-glow-down0')
      pass.addRenderTarget(this.names[0], LoadOp.CLEAR, StoreOp.STORE, clearBlack)
      pass.addTexture(this.srcName, 'srcTex')
      P.set(0, 0, 1 / this.srcW, 1 / this.srcH)
      pass.setVec4('glowParams', P)
      pass.addQueue(QH.OPAQUE).addFullscreenQuad(mat, 0)
    }
    // 3. 逐级降采样
    for (let i = 1; i < LEVELS; i++) {
      pass = ppl.addRenderPass(this.widths[i], this.heights[i], 'chailou-glow-down')
      pass.addRenderTarget(this.names[i], LoadOp.CLEAR, StoreOp.STORE, clearBlack)
      pass.addTexture(this.names[i - 1], 'bloomTex')
      P.set(0, 0, 1 / this.widths[i - 1], 1 / this.heights[i - 1])
      pass.setVec4('glowParams', P)
      pass.addQueue(QH.OPAQUE).addFullscreenQuad(mat, 1)
    }
    // 4. 从小往大：本级 += 低一级的模糊（第 0 级是发光件图时只加到 rgb，混合方式保住 a）
    for (let i = LEVELS - 2; i >= 0; i--) {
      pass = ppl.addRenderPass(this.widths[i], this.heights[i], 'chailou-glow-up')
      pass.addRenderTarget(this.names[i], LoadOp.LOAD, StoreOp.STORE)
      pass.addTexture(this.names[i + 1], 'bloomTex')
      P.set(0, 0, 1 / this.widths[i + 1], 1 / this.heights[i + 1])
      pass.setVec4('glowParams', P)
      pass.addQueue(QH.BLEND).addFullscreenQuad(mat, 2)
    }
    // 5. 合成：画回前向画好的那张（屏幕），screen 混合；之后 Builtin 的界面 pass 接在它后面
    const target: string = context.colorName || cameraConfigs.colorName
    const toScreen = target === cameraConfigs.colorName
    pass = ppl.addRenderPass(toScreen ? cameraConfigs.nativeWidth : cameraConfigs.width, toScreen ? cameraConfigs.nativeHeight : cameraConfigs.height,
      'chailou-glow-composite')
    pass.name = 'ChailouGlowComposite'
    pass.addRenderTarget(target, LoadOp.LOAD, StoreOp.STORE)
    pass.addTexture(this.names[0], 'bloomTex')
    pass.addTexture(this.srcName, 'srcTex')
    P.set(GLOW.weight * GLOW.gain / GLOW.store, 0, 0, 0)
    pass.setVec4('glowParams', P)
    pass.addQueue(QH.BLEND).addFullscreenQuad(mat, 3)
    return pass
  }
}

/** 一台相机一份：设置对象 + 光晕 pass */
export class PostChain {
  readonly pass = new GlowPass()
  readonly settings = makeSettings(this.pass)
  private bound: renderer.scene.Camera | null = null

  /** 读 effect 建材质（effect 读不到就不开光晕） */
  init(effect: EffectAsset | null) {
    if (!effect || this.pass.material) return
    const m = new Material()
    m.initialize({ effectAsset: effect })
    this.pass.material = m
  }

  /** 挂到相机上（Builtin 管线每帧读 camera.pipelineSettings） */
  bind(cam: renderer.scene.Camera | null) {
    if (!cam || this.bound === cam) return
    cam.pipelineSettings = this.settings
    this.bound = cam
  }

  /** 开关光晕（换画质）；开的时候要建缓冲，通知管线重建 */
  configure(glow: boolean) {
    const changed = this.pass.enabled !== glow
    this.pass.enabled = glow
    if (changed) {
      try { rendering?.forceResizeAllWindows() } catch { /* 管线还没起来：第一帧会自己建 */ }
    }
  }
}
