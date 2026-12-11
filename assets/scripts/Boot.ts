// 拆楼模拟器 233 版入口（Cocos 组件，挂在 Main.scene 的 Game 节点上）≈ 原版 main.lua 的 Start() / Stop() / HandleUpdate 外壳：
//   平台层（存储、激励视频、免广告卡、百度统计、震动、前后台）→ 界面（DomUi，先显示加载页）→ 资源（贴图集、音效、城市包装饰 / 代理）→
//   3D 场景（render/World 实现 world-api 的 GameWorld）→ 主循环（main/game.ts）→ 首页。
// 每帧：键鼠 / 触控面板 → 主循环 update → 拼界面数据（main/ui-glue.ts）→ DomUi.update。
// 调试口 globalThis.__chailou（自动试玩 tools/browser/play.mjs 用）：game、ui、world、keys、ready，加上 main/game.ts debugApi()
// （≈ 原版 GameDebug 的一部分）。加 ?perf=1 打开性能面板（每帧逻辑耗时、帧率）；?pad=1 电脑上用手机按键。
import { _decorator, BufferAsset, Component, MeshRenderer, Node, ResolutionPolicy, Texture2D, game, primitives, resources, utils, view } from 'cc'
import { World } from './render/World'
import { previewParams, runPreview } from './render/Preview'
import { RenderAssets } from './render/WallView'
import { flatMaterial } from './render/meshes'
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

  async start() {
    const pv = previewParams()   // 渲染预览（?preview=street / level&no=77 / train / models）：不跑主循环
    if (pv) { runPreview(new World(this.node), pv); return }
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

    // ---------------------------------------------------------------- 3D 场景、输入、音效、资源
    this.world = new World(this.node)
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
    const glue = new UiGlue(g, {
      onTryPad: () => { g.isMobile = true; g.padForced = true },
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
    platform.logEvent('load', { stage: 'home' })
    if (urlFlag('perf')) g.togglePerf()
    ;(globalThis as any).__chailou = {
      ...g.debugApi(), boot: this, world: this.world, keys: this.keys, ui, glue, platform, ready: true,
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

  /** 垫底的大地面（街道草地、马路在场景清单里；这块防止远处露底） */
  private buildGround() {
    const n = new Node('Ground')
    n.setParent(this.world.root)
    const r = n.addComponent(MeshRenderer)
    r.mesh = utils.MeshUtils.createMesh(primitives.box({ width: 600, height: 0.1, length: 600 }))
    r.material = flatMaterial(0.40, 0.46, 0.34)
    n.setPosition(0, -0.12, 0)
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
      inp.press = { swap: pad.consumePress('swap'), blast: pad.consumePress('blast'), jump: pad.consumePress('jump') || k.jump }
    }
    return inp
  }

  update(dt: number) {
    const g = this.game
    if (!g || !this.glue || !this.ui) return
    // 激励视频是启动后异步探测的：每帧同步一次（不支持时看视频按钮全不出）
    AdService.provider = this.platform.hasAds() ? this.platform.adProvider : null
    g.update(dt, this.readInput(), toolbarIdsSafe())
    const v = this.glue.build((x, y, z) => this.world.worldToScreen(x, y, z))
    this.ui.update(v, dt)
  }

  onDestroy() {
    // ≈ Stop()：存中途存档和进度
    if (this.game) this.game.onHide()
  }
}
