// 拆楼模拟器 233 版入口（Cocos 组件，挂在 Main.scene 的 Game 节点上）≈ 原版 main.lua 的 Start() / Stop() / HandleUpdate 外壳：
//   平台层（存储、激励视频、免广告卡、百度统计、震动、前后台）→ 界面（DomUi，先显示加载页）→ 资源（贴图集、音效、城市包装饰 / 代理）→
//   3D 场景（render/World 实现 world-api 的 GameWorld）→ 主循环（main/game.ts）→ 首页。
// 每帧：键鼠 / 触控面板 → 主循环 update → 拼界面数据（main/ui-glue.ts）→ DomUi.update。
// 调试口 globalThis.__chailou（自动试玩 tools/browser/play.mjs 用）：game、ui、world、keys、ready，加上 main/game.ts debugApi()
// （≈ 原版 GameDebug 的一部分）。加 ?perf=1 打开性能面板（每帧逻辑耗时、帧率）；?pad=1 电脑上用手机按键。
// 233 版稳定性（迁移验收 P4，照农场 233 版 Boot / Engine）：手机渲染分辨率最多 1.5 倍设备像素；启动失败、连续出错（30 帧且 2 秒以上）、
// WebGL 上下文丢失 → 停帧、静音、弹「重新加载」（ui/FatalScreen.ts）、上报 flow/fatal/<类型>_<阶段>；单帧出错只记日志。
import { _decorator, BufferAsset, Component, ResolutionPolicy, Texture2D, director, game, resources, screen, sys, view } from 'cc'
import { World } from './render/World'
import { previewParams, runPreview } from './render/Preview'
import { RenderAssets } from './render/WallView'
import { Keys, newInputFrame } from './input/Keys'
import { Debris } from './game/debris'
import { Collapse } from './game/collapse'
import { CONFIG } from './game/data/config'
import { State, SAVE_KEY, setSaveSink } from './game/state'
import { Records, RECORDS_KEY, setRecordsSink } from './game/records'
import { AdService } from './game/ads'
import { MainGame, newGameInput, GameInput } from './main/game'
import { UiGlue, wireRules, toolbarIdsSafe } from './main/ui-glue'
import { Prefs } from './main/prefs'
import { DomUi } from './ui/DomUi'
import type { UiCallbacks } from './ui/view'
import { initPlatform, PlatformApi } from './PlatformGlue'
import { Sfx } from './Sfx'
import { fatalStage, trackFatal } from './Analytics'
import { showFatalScreen } from './ui/FatalScreen'
import { gateContent, renderGate } from './ui/LoginGate'
import { Ranking } from './game/ranking'

/** 连续这么多帧、且持续这么久都出错，就判定游戏没法继续（迁移验收 P4） */
const FATAL_FRAMES = 30
const FATAL_MS = 2000
type FatalKind = 'oom' | 'gl_lost' | 'js'
const FATAL_TEXT: Record<FatalKind, string> = {
  oom: '手机内存不够用了。请关掉其他应用后点「重新加载」；还不行就退出 233 乐园再进。',
  gl_lost: '画面被系统中断了。请点「重新加载」；还不行就退出 233 乐园再进。',
  js: '游戏遇到了问题。请点「重新加载」；还不行就退出 233 乐园再进。',
}
/** 出错原因归类（只看类型，不上报原文） */
function classifyFailure(e: unknown): FatalKind {
  const msg = String((e as any)?.message ?? e ?? '')
  if (/out of memory|allocation failed|Array buffer allocation|Invalid array length|Maximum call stack/i.test(msg)) return 'oom'
  if (/context lost|CONTEXT_LOST/i.test(msg)) return 'gl_lost'
  return 'js'
}
const clockMs = () => (typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now())

const json = (s: string | null): unknown => { try { return s ? JSON.parse(s) : null } catch { return null } }

function loadRes<T>(path: string, type: any): Promise<T | null> {
  return new Promise(res => resources.load(path, type, (err: any, a: any) => res(err ? null : a)))
}
function loadDir(path: string, type: any): Promise<any[]> {
  return new Promise(res => resources.loadDir(path, type, (err: any, list: any[]) => res(err ? [] : list || [])))
}
function urlFlag(name: string): boolean {
  try { return new URLSearchParams((globalThis as any).location?.search || '').has(name) } catch { return false }
}

@_decorator.ccclass('ChailouGame')
export class Boot extends Component {
  private world!: World
  private game: MainGame | null = null
  private glue: UiGlue | null = null
  private cbs: UiCallbacks | null = null
  private ui: DomUi | null = null
  private keys!: Keys
  private platform!: PlatformApi
  private inp = newInputFrame()
  private input: GameInput = newGameInput()
  /** 出错兜底已经弹出来：不再跑帧 */
  private halted = false
  private badFrames = 0
  private badSince = 0
  private loggedErrors = 0
  private lastUpdateAt = 0
  private lateErrors = 0

  async start() {
    const pv = previewParams()   // 渲染预览（?preview=street / level&no=77 / train / models）：不跑主循环
    if (pv) { runPreview(new World(this.node), pv); return }
    this.installGuards()
    try {
      await this.startGame()
    } catch (e) {
      this.fail(e) // 启动失败：flow/fatal/<类型>_boot
    }
  }

  private async startGame() {
    view.setDesignResolutionSize(1280, 590, ResolutionPolicy.SHOW_ALL)
    // ---------------------------------------------------------------- 平台层（≈ PlatformGlue.ts 文件头的接线步骤）
    const platform = initPlatform()
    this.platform = platform
    State.load(json(platform.storage.getItem(SAVE_KEY)))
    Records.load(json(platform.storage.getItem(RECORDS_KEY)))
    Records.markDay()
    setSaveSink((key, data) => platform.storage.setItem(key, JSON.stringify(data)))
    setRecordsSink((key, data) => platform.storage.setItem(key, JSON.stringify(data)))
    wireRules({ storage: platform.storage, adFree: () => platform.adFree() })
    AdService.timeoutSec = 11 * 60 // 233 视频播放时游戏照跑，原版 45 秒兜底会让看完的人拿不到奖励（迁移验收 P3）
    AdService.allowMock = false
    Prefs.load()

    // ---------------------------------------------------------------- 界面（先出加载页；按钮回调等主循环建好再接上）
    // 只转发 on 开头的回调名（别的属性——toString、then……——照常返回 undefined）
    const forward = new Proxy({} as UiCallbacks, {
      get: (_t, k: string | symbol) => {
        if (typeof k !== 'string' || !k.startsWith('on')) return undefined
        return (...a: unknown[]) => {
          const f = this.cbs ? (this.cbs as any)[k] : null
          if (typeof f === 'function') return f(...a)
        }
      },
    })
    const ui = new DomUi(forward)
    this.ui = ui
    this.paintLoading(0.05, '正在加载…')
    // 233 登录 + 可玩校验（Sdk233.ts）：加载期间就可以登录；没登录好 / 不可玩时盖遮罩、停住游戏（applyGate）
    const sdk = platform.sdk
    if (sdk) {
      sdk.scoresNow = () => Ranking.scores()
      Ranking.sink = (board, score) => { void sdk.submit(board, score) }
      sdk.onChange(() => this.applyGate())
      this.applyGate()
    }

    // ---------------------------------------------------------------- 3D 场景、输入、音效、资源
    this.world = new World(this.node)
    // 存过的画质先生效（Prefs.load 在上面）：低 / 中画质的手机不要先按高画质建一遍离屏缓冲、阴影图
    this.world.setQuality(Prefs.quality)
    const canvas = typeof document !== 'undefined' ? document.querySelector('canvas') : null
    this.keys = new Keys(canvas as HTMLElement | null)
    const sfx = new Sfx(this.node)
    platform.bindAudio(sfx)
    const t0 = Date.now()
    let done = 0
    const step = (text: string) => { done++; this.paintLoading(0.1 + 0.8 * done / 4, text) }
    const [atlas, , decor, proxy] = await Promise.all([
      loadRes<Texture2D>('textures/synty_atlas/texture', Texture2D).then(a => { step('贴图'); return a }),
      sfx.load().then(() => { step('音效'); platform.logEvent('load', { stage: 'sfx' }) }),
      loadDir('synty/decor', BufferAsset).then(l => { step('街景'); return l }),
      loadDir('synty/proxy', BufferAsset).then(l => { step('楼群'); return l }),
      this.world.preload({}),   // 渲染层自己的材质效果（逐像素雾、夜班头灯）和贴图集
    ])
    RenderAssets.atlas = atlas
    if (!atlas) platform.logEvent('load_error', { stage: 'assets' })
    platform.logEvent('load', { stage: 'assets', ms: Date.now() - t0 })
    this.buildGround()
    this.world.attachSystems(Collapse, Debris)

    // ---------------------------------------------------------------- 主循环
    const mobile = platform.isMobile() || urlFlag('pad')
    const g = new MainGame({
      world: this.world as any,
      syntyFetch: async (dir, name) => {
        const a = await loadRes<BufferAsset>(`synty/${dir}/${name}`, BufferAsset)
        return a ? new Uint8Array(a.buffer()) : null
      },
      sfx: { play: (name, opts) => sfx.play(name, opts), loop: (name, gain) => sfx.loop(name, gain) },
      vibrate: kind => Prefs.vibrateNow(kind),
      logEvent: (e, p) => platform.logEvent(e, p),
      trackPage: p => platform.trackPage(p),
      log: m => console.log(m),
      mobile,
      preloaded: [
        ...(decor as any[]).map(a => ({ dir: 'decor' as const, name: a.name as string, bytes: new Uint8Array(a.buffer()) })),
        ...(proxy as any[]).map(a => ({ dir: 'proxy' as const, name: a.name as string, bytes: new Uint8Array(a.buffer()) })),
      ],
    })
    // 城市包二进制由主循环读、Synty.setLoader 由主循环设（world-api.ts preload 的说明），渲染层别再覆盖
    this.world.ownLoader = false
    g.padForced = urlFlag('pad') && !platform.isMobile()
    this.game = g
    // 偏好生效（≈ Prefs.ApplyAll）：音量、画质（阴影）、帧率；震动走平台
    Prefs.vibrateImpl = kind => platform.vibrate(kind)
    Prefs.onApply = p => {
      sfx.setVolume(p.sfx)
      sfx.setMuted(p.mute)
      this.world.setQuality(p.quality)
      if (p.fps) game.frameRate = p.fps
    }
    Prefs.applyAll()
    g.popups.onModalChanged = modal => {
      // ≈ setModalMouse：弹窗开着时松开鼠标指针
      if (modal && typeof document !== 'undefined' && document.pointerLockElement) document.exitPointerLock()
    }
    g.onLoopOff = () => ui.pad.setLoop(false)
    g.onResetInput = () => ui.pad.resetInput()
    g.hud.measure = (text, px) => ui.measureText(text, px)   // 飘字摆位置按真实字宽（≈ UI.MeasureTextWidth）
    const glue = new UiGlue(g, {
      onTryPad: () => { g.isMobile = true; g.padForced = true },
      leaderboard: () => !!platform.sdk && platform.sdk.ready,
      openLeaderboard: () => { if (platform.sdk) void platform.sdk.openLeaderboard() },
      iap: () => (platform.iap.available() || platform.iap.owned())
        ? { priceText: platform.iap.priceText, owned: platform.iap.owned(), productName: platform.iap.productName, description: platform.iap.description,
          busy: platform.iap.busy(), message: platform.iap.message(), retrySave: platform.iap.recovery() === 'saving' }
        : null,
      logEvent: (e, p) => platform.logEvent(e, p),
      iapBuy: () => platform.iap.buy(),
    })
    this.glue = glue
    this.cbs = glue.callbacks()
    platform.onVisibility(visible => {
      if (!visible) { g.onHide(); AdService.setPaused(true) } else AdService.setPaused(false)
    })
    this.paintLoading(0.95, '正在装场地…')
    await g.boot()
    this.booted = true
    this.applyGate()
    platform.logEvent('load', { stage: 'home' })
    if (urlFlag('perf')) g.togglePerf()
    ;(globalThis as any).__chailou = {
      ...g.debugApi(), boot: this, world: this.world, keys: this.keys, ui, glue, platform, sfx, ready: true,
    }
  }

  private booted = false
  private gatePaused = false

  /**
   * 233 登录 / 可玩遮罩：没登录好或不可玩 → 盖 LoginGate、存中途存档（≈ 切后台）、停帧；登录好且可玩 → 收起、继续。
   * 加载期间（还没进首页）SDK 还在登录时不盖（加载页本来就挡着），要点按钮的状态（端外登录 / 不可玩 / 出错）照样盖。
   */
  private applyGate() {
    const sdk = this.platform?.sdk
    if (!sdk) return
    const blocked = sdk.state !== 'ready'
    const content = blocked && (this.booted || sdk.state !== 'loading') ? gateContent(sdk.state, sdk.message) : null
    renderGate(content, () => { void sdk.retryOrLogin() })
    if (!this.booted) return
    if (blocked && !this.gatePaused) {
      this.gatePaused = true
      try { this.game?.onHide() } catch { /* 存不了也要停 */ }
      AdService.setPaused(true)
      try { game.pause() } catch { /* 停不了就只靠遮罩挡输入 */ }
    } else if (!blocked && this.gatePaused) {
      this.gatePaused = false
      AdService.setPaused(false)
      try { game.resume() } catch { /* 继续不了等下一次状态变化 */ }
    }
  }

  /** 加载页 */
  private paintLoading(progress: number, text: string) {
    if (!this.ui) return
    this.ui.update({
      page: 'loading', popups: [], mobile: false, loading: { progress, text },
      hud: { coins: 0, bag: 0, bagCap: 1, aim: 'none', charging: false, charge: 0, combo: 0, tools: [], upgradeDot: false, unstuckFlash: false, buffs: [], contractMini: false, floats: [], labels: [] },
      home: { mainMode: 'start', mainSub: '', rank: '', totalStars: 0, completed: 0, trainingFresh: false },
      pad: { active: false, tool: 'hammer', charge: 0, charging: false, blast: 0, floating: true },
    }, 0)
  }

  /** 垫底的大地面（街道草地、马路在场景清单里；这块防止远处露底）：600 米见方、顶面 -0.07 米，颜色是原来屏幕色 (0.40, 0.46, 0.34) 的线性值 */
  private buildGround() {
    this.world.addGround(0.133, 0.180, 0.093, 600, -0.07)
  }

  /** 每帧输入：电脑键鼠 + 手机触控面板 → GameInput（≈ HandleKeys + 视角 / 移动 / 出手那几段读输入的部分） */
  private readInput(): GameInput {
    const g = this.game!
    const inp = this.input
    const sens = State.pad.sens || 1.0
    this.keys.sens = CONFIG.Player.mouseSens * sens
    const k = this.keys.frame(this.inp)
    inp.mx = k.mx; inp.mz = k.mz
    inp.dyaw = k.dyaw; inp.dpitch = k.dpitch
    inp.fire = k.fire
    inp.keys = k.pressed
    inp.loopOn = false
    inp.press = { jump: k.jump }
    const pad = this.ui ? this.ui.pad : null
    if (pad && g.isMobile) {
      const [mx, mz] = pad.movement()
      if (mx !== 0 || mz !== 0) { inp.mx = mx; inp.mz = mz }
      const [lx, ly] = pad.consumeLook()
      inp.dyaw += lx * CONFIG.Player.touchSens * sens
      inp.dpitch += ly * CONFIG.Player.touchSens * sens
      inp.fire = inp.fire || pad.hitHeld()
      inp.loopOn = pad.loopOn
      inp.press = { blast: pad.consumePress('blast'), jump: pad.consumePress('jump') || k.jump, skill: pad.consumePress('skill') }
    }
    return inp
  }

  update(dt: number) {
    this.lastUpdateAt = clockMs()
    this.lateErrors = 0
    this.keepRenderSize()
    const g = this.game
    if (this.halted || !g || !this.glue || !this.ui) return
    try {
      // 激励视频是启动后异步探测的：每帧同步一次（不支持时看视频按钮全不出）
      AdService.provider = this.platform.hasAds() ? this.platform.adProvider : null
      g.update(dt, this.readInput(), toolbarIdsSafe())
      const v = this.glue.build((x, y, z) => this.world.worldToScreen(x, y, z),
        { scale: this.ui.scale, w: window.innerWidth || 1, h: window.innerHeight || 1 })
      this.ui.update(v, dt)
      this.badFrames = 0
    } catch (e) {
      this.frameError(e)
    }
  }

  onDestroy() {
    // ≈ Stop()：存中途存档和进度（页面要关了：看视频时也马上存）
    if (this.game) this.game.onHide(true)
  }

  // ================================================================== 233 版：低内存与出错兜底（迁移验收 P4）
  /** 渲染分辨率上限：手机 1.5 倍设备像素、电脑 2 倍（同包塘 / 农场 233 版：低端安卓上 2～3 倍画布容易把 WebView 内存撑爆） */
  private maxRenderDpr(): number {
    return sys.isMobile || (this.platform ? this.platform.isMobile() : false) ? 1.5 : 2
  }

  private fitting = false
  /** Cocos 3.8.8 直接渲染到交换链尺寸：把 root / 画布缩到 min(DPR, 上限) 倍，画布 CSS 照旧铺满（照农场 Boot.fitScreen） */
  private readonly fitScreen = () => {
    if (this.fitting) return
    const ws = screen.windowSize
    if (!ws || !ws.width || !ws.height) return
    this.fitting = true
    try {
      const dpr = Math.max(1, screen.devicePixelRatio || (typeof window !== 'undefined' ? window.devicePixelRatio : 1) || 1)
      const scale = Math.min(1, this.maxRenderDpr() / dpr)
      const renderW = Math.max(2, Math.round(ws.width * scale))
      const renderH = Math.max(2, Math.round(ws.height * scale))
      const canvas = (game as { canvas?: HTMLCanvasElement | null }).canvas
      const root = director.root as unknown as { resize?: (w: number, h: number) => void; mainWindow?: { width: number; height: number } } | null
      if (root?.resize && (root.mainWindow?.width !== renderW || root.mainWindow?.height !== renderH)) root.resize(renderW, renderH)
      if (canvas) {
        if (canvas.width !== renderW) canvas.width = renderW
        if (canvas.height !== renderH) canvas.height = renderH
        canvas.style.width = '100%'
        canvas.style.height = '100%'
      }
    } catch (e) {
      console.warn('[boot] fitScreen', e)
    } finally {
      this.fitting = false
    }
  }

  /**
   * Cocos 自己改画布尺寸（设计分辨率、横竖屏、窗口变化）时会把 canvas.width 设回满分辨率、却不动已经缩小的 root 窗口，
   * 结果 3D 只画在左下角一块（实测 844×390@3：画布 1688×780、相机 1266×585）。每帧对一下，不一致就重新缩。
   */
  private keepRenderSize() {
    const c = (game as { canvas?: HTMLCanvasElement | null }).canvas
    const w = (director.root as unknown as { mainWindow?: { width: number; height: number } } | null)?.mainWindow
    if (c && w && (c.width !== w.width || c.height !== w.height)) this.fitScreen()
  }

  /** 开机装一次：分辨率上限、WebGL 丢失、全局报错计数、主循环卡死看门狗 */
  private installGuards() {
    this.fitScreen()
    view.on('canvas-resize', this.fitScreen, this)
    if (typeof window === 'undefined') return
    window.addEventListener('resize', () => this.fitScreen())
    const canvas = (game as { canvas?: HTMLCanvasElement | null }).canvas
    // WebGL 被系统收回：Cocos 不会恢复，只能重新加载
    canvas?.addEventListener('webglcontextlost', e => {
      e.preventDefault()
      this.fail(new Error('WebGL context lost'), 'gl_lost')
    })
    // 单个错误只记日志（百度那边由 index.html 的引导脚本记一次 runtime_error）；这里只数一数，给看门狗用
    window.addEventListener('error', () => { this.lateErrors++ })
    window.addEventListener('unhandledrejection', () => { this.lateErrors++ })
    // 引擎主循环自己抛错停掉时 update 不再来：页面在前台、2 秒以上没有帧、期间有报错 → 当作卡死
    window.setInterval(() => {
      if (this.halted || !this.game || this.lastUpdateAt === 0) return
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return
      if (clockMs() - this.lastUpdateAt >= FATAL_MS + 1000 && this.lateErrors > 0) this.fail(new Error('main loop stopped'))
    }, 1000)
  }

  /** 这一帧出错：只记日志；连续 30 帧且 2 秒以上都出错才弹兜底 */
  private frameError(e: unknown) {
    if (++this.loggedErrors <= 20) console.error('[frame]', e)
    const t = clockMs()
    if (this.badFrames++ === 0) this.badSince = t
    if (this.badFrames >= FATAL_FRAMES && t - this.badSince >= FATAL_MS) this.fail(e)
  }

  /** 游戏没法继续：停帧、静音、存一下（画面丢了时逻辑还好好的）、弹「重新加载」、上报 flow/fatal/<类型>_<阶段> */
  fail(err: unknown, kind?: FatalKind) {
    if (this.halted) return
    this.halted = true
    const k = kind ?? classifyFailure(err)
    const stage = fatalStage()
    console.error(`[fatal] ${k}-${stage}`, err)
    if (k === 'gl_lost' && this.game) { try { this.game.onHide(true) } catch { /* 存不了就算了 */ } }
    try {
      if (this.platform) this.platform.fatal(k)
      else trackFatal(k)
    } catch { /* 统计失败不影响兜底 */ }
    try { game.pause() } catch { /* 停不了也要弹 */ }
    showFatalScreen({
      title: stage === 'play' ? '游戏出错了' : '游戏加载失败',
      text: FATAL_TEXT[k],
      code: `${k}-${stage}`,
    })
  }
}
