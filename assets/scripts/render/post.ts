// 泛光 + 合成（原版 BloomHDR Legacy：阈值 1.0、权重 0.25），挂进 Cocos 3.8 的 Builtin 渲染管线：
//   Builtin 管线每帧读相机的 pipelineSettings（同 BuiltinPipelineSettings 组件给的那份），里面 `_passes` 是自定义的
//   PipelinePassBuilder（builtin-pipeline.ts _preparePipelinePasses）。这里给它一份设置：MSAA（WebGL2）+ 我们自己的后处理 pass，
//   Builtin 自己的泛光 / 色调映射 / FXAA 全关。开了泛光，Builtin 的前向 pass 就画到离屏 Radiance0（RGBA8），我们再：
//     1/4 分辨率亮部（ACES 反函数推回 HDR，(L-阈值)/L 软阈值）→ 1/8 → 1/16 → 1/32 → 逐级往上「模糊 + 本级」叠加 →
//     全分辨率合成到屏幕：ACES(场景 HDR + 泛光 × 权重) → sRGB。
//   一共多一次全屏读写（合成）+ 几张小图；不开泛光（低画质）时前向 pass 直接画到屏幕，和原来一样。
// 原版 Bright2 那一级（1/4 宽 × 1/2 高）只用来再降到 1/4，这里亮部直接从全分辨率取到 1/4（4 个双线性采样盖 4×4 像素）。
import { EffectAsset, Material, Vec4, gfx, renderer, rendering } from 'cc'
import { BLOOM } from './look'

/** 泛光最多几级（1/4、1/8、1/16、1/32） */
const MAX_LEVELS = 4

const clearBlack = new gfx.Color(0, 0, 0, 0)

/** Builtin 管线的设置（字段照 builtin-pipeline-types.ts makePipelineSettings；Builtin 只读这些） */
function makeSettings(pass: ChailouPostPass): any {
  return {
    msaa: { enabled: false, sampleCount: gfx.SampleCount.X4 },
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

export class ChailouPostPass implements rendering.PipelinePassBuilder {
  /** 开泛光（高 / 中画质） */
  enabled = false
  material: Material | null = null
  threshold = BLOOM.threshold
  weight = BLOOM.weight
  /**
   * 场景图里已经乘过的曝光（look.ts exposure = 原版合成时场景乘的 1 - 权重）。原版亮部按没乘过的 HDR 取阈值、合成时泛光乘权重；
   * 233 的场景图是乘过的，所以亮部阈值 × 曝光、泛光权重 ÷ 曝光，结果和原版「场景 × 0.75 + 泛光 × 0.25」一样。World.applyLook 设。
   */
  exposure = 1
  /** 用几级（1–4）：每级多两个渲染 pass，Cocos 的 JS 渲染图每个 pass 都有不小的 CPU 开销（look.ts QUALITY.bloomLevels） */
  levels = 3
  private readonly params = new Vec4()
  /** 跑过几帧（调试 / 测试看泛光是不是真的接上了） */
  frames = 0
  private names: string[] = []
  private widths: number[] = []
  private heights: number[] = []

  getConfigOrder(): number { return 0 }
  /** 在前向（100）之后、Builtin 色调映射（300）和界面（1000）之前 */
  getRenderOrder(): number { return 200 }

  private active(cameraConfigs: any): boolean {
    return this.enabled && !!this.material && !!cameraConfigs.enableFullPipeline
  }

  configCamera(_camera: Readonly<renderer.scene.Camera>, _ppl: any, cameraConfigs: any): void {
    if (this.active(cameraConfigs)) ++cameraConfigs.remainingPasses
  }

  windowResize(ppl: rendering.BasicPipeline, _pplConfigs: any, cameraConfigs: any, window: renderer.RenderWindow): void {
    const id = window.renderWindowId
    let w = cameraConfigs.width, h = cameraConfigs.height
    this.names.length = this.widths.length = this.heights.length = 0
    for (let i = 0; i < MAX_LEVELS; i++) {
      w = Math.max(1, Math.floor(w / (i === 0 ? 4 : 2)))
      h = Math.max(1, Math.floor(h / (i === 0 ? 4 : 2)))
      const name = `ChBloom${id}_${i}`
      this.names.push(name); this.widths.push(w); this.heights.push(h)
      ppl.addRenderTarget(name, gfx.Format.RGBA8, w, h)
    }
  }

  setup(ppl: rendering.BasicPipeline, _pplConfigs: any, cameraConfigs: any, camera: renderer.scene.Camera, context: any,
    prev?: rendering.BasicRenderPassBuilder): rendering.BasicRenderPassBuilder | undefined {
    if (!this.active(cameraConfigs)) return prev
    --cameraConfigs.remainingPasses
    this.frames++
    const mat = this.material!
    const id = camera.window.renderWindowId
    if (this.names.length !== MAX_LEVELS || !this.names[0].startsWith(`ChBloom${id}_`)) this.windowResize(ppl, _pplConfigs, cameraConfigs, camera.window)
    const LEVELS = Math.max(1, Math.min(MAX_LEVELS, this.levels | 0))
    const scene = context.colorName as string
    const QH = rendering.QueueHint
    const P = this.params
    const e = Math.max(1e-3, this.exposure)
    const thr = this.threshold * e, wgt = this.weight / e
    // 1. 亮部：全分辨率 → 1/4
    let pass = ppl.addRenderPass(this.widths[0], this.heights[0], 'chailou-bloom-prefilter')
    pass.addRenderTarget(this.names[0], gfx.LoadOp.CLEAR, gfx.StoreOp.STORE, clearBlack)
    pass.addTexture(scene, 'sceneTex')
    P.set(thr, wgt, 1 / Math.max(1, cameraConfigs.width), 1 / Math.max(1, cameraConfigs.height))
    pass.setVec4('bloomParams', P)
    pass.addQueue(QH.OPAQUE).addFullscreenQuad(mat, 0)
    // 2. 逐级降采样
    for (let i = 1; i < LEVELS; i++) {
      pass = ppl.addRenderPass(this.widths[i], this.heights[i], 'chailou-bloom-down')
      pass.addRenderTarget(this.names[i], gfx.LoadOp.CLEAR, gfx.StoreOp.STORE, clearBlack)
      pass.addTexture(this.names[i - 1], 'bloomTex')
      P.set(thr, wgt, 1 / this.widths[i - 1], 1 / this.heights[i - 1])
      pass.setVec4('bloomParams', P)
      pass.addQueue(QH.OPAQUE).addFullscreenQuad(mat, 1)
    }
    // 3. 从小往大：本级 += 上一级（小一级）的模糊
    for (let i = LEVELS - 2; i >= 0; i--) {
      pass = ppl.addRenderPass(this.widths[i], this.heights[i], 'chailou-bloom-up')
      pass.addRenderTarget(this.names[i], gfx.LoadOp.LOAD, gfx.StoreOp.STORE)
      pass.addTexture(this.names[i + 1], 'bloomTex')
      P.set(thr, wgt, 1 / this.widths[i + 1], 1 / this.heights[i + 1])
      pass.setVec4('bloomParams', P)
      pass.addQueue(QH.BLEND).addFullscreenQuad(mat, 2)
    }
    // 4. 合成：最后一个 pass 就画到屏幕（之后 Builtin 的界面 pass 接在它后面）
    const toScreen = cameraConfigs.remainingPasses === 0
    const out = toScreen ? cameraConfigs.colorName : `LdrColor${scene.endsWith(`0_${id}`) ? 1 : 0}_${id}`
    const w = toScreen ? cameraConfigs.nativeWidth : cameraConfigs.width
    const h = toScreen ? cameraConfigs.nativeHeight : cameraConfigs.height
    pass = ppl.addRenderPass(w, h, 'chailou-composite')
    pass.addRenderTarget(out, gfx.LoadOp.CLEAR, gfx.StoreOp.STORE, clearBlack)
    pass.addTexture(scene, 'sceneTex')
    pass.addTexture(this.names[0], 'bloomTex')
    P.set(thr, wgt, 0, 0)
    pass.setVec4('bloomParams', P)
    pass.addQueue(QH.OPAQUE).addFullscreenQuad(mat, 3)
    if (!toScreen) context.colorName = out
    return pass
  }
}

/** 一台相机一份：设置对象 + 后处理 pass */
export class PostChain {
  readonly pass = new ChailouPostPass()
  readonly settings = makeSettings(this.pass)
  private bound: renderer.scene.Camera | null = null

  /** 读 effect 建材质（effect 读不到就不开泛光） */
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

  /** 开关泛光 / MSAA（换画质；msaa = 采样数，0 不开）；开关会改离屏缓冲，通知管线重建 */
  configure(bloom: boolean, msaa: number) {
    const on = msaa >= 2
    const count = msaa >= 4 ? gfx.SampleCount.X4 : gfx.SampleCount.X2
    const changed = this.pass.enabled !== bloom || this.settings.msaa.enabled !== on || (on && this.settings.msaa.sampleCount !== count)
    this.pass.enabled = bloom
    this.settings.msaa.enabled = on
    if (on) this.settings.msaa.sampleCount = count
    if (changed) {
      try { rendering?.forceResizeAllWindows() } catch { /* 管线还没起来：第一帧会自己建 */ }
    }
  }
}
