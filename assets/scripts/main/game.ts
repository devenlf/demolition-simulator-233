// 主循环 ≈ 原版 scripts/main.lua（2832 行）整个移植：场景搭建（街道、合同楼、大地块 + 按栋激活、训练场）、出手全部分支、
// 结构结算（倾倒、跨楼支撑、整栋拆平）、坍塌 / 炸药 / 经济回调、换工具、合同流程、中途存档读回、脱困、慢动作顿帧、昼夜、
// 成就称号、开箱、广告点位、训练场、HUD 运行时状态。不 import 'cc'：渲染全部走 world-api.ts 的 GameWorld，
// 界面状态放在这里，由 ui-glue.ts 拼成 ui/view.ts 的 UiView 喂给 DomUi。node 里配 NullWorld 能整局跑（tools/tests/game-*.test.mjs）。
//
// 函数名照原版改小驼峰，函数头注明「≈ main.lua 第 N 行 xxx」。规则（经济、合同、开箱、广告、成绩）尽量调 game/flow.ts 等已移植模块，
// 这里只做原版 main 里「碰场景 / 碰界面」的那一半。原版的 Dev / GameDebug 调试功能不搬，留 debugApi()（globalThis.__chailou）给自动测试。
import type { GameWorld, Handle } from '../world-api'
import { CONFIG } from '../game/data/config'
import { CFG, CONTRACT_ORDER, CONTRACTS, ContractDef, ToolDef, incomeMul } from '../game/config-fn'
import { Wall, WallCellRef } from '../game/wall'
import { Player, CameraPose } from '../game/player'
import { Tools } from '../game/tools'
import { Collapse } from '../game/collapse'
import { Debris } from '../game/debris'
import * as Synty from '../game/synty'
import { district, DistrictHost, DistrictSlot, DistrictWall } from '../game/district'
import { isPlotCleared, LEVEL_BY_NO, LEVEL_LIST, LEVEL_OX, LEVEL_OZ, LevelInfo, levelSiteInZone, levelSiteLoad, levelSiteLoaded, levelSiteLoadTowerWorld, levelSitePlaceProps,
  levelSitePlotClearedSlab, levelSitePlotInfo, levelSiteSlots, levelSiteSwitchTowerPlot, levelSiteUnload } from '../game/level-site'
import { BOUNDS as STREET_BOUNDS, GRINDER_POS, GRINDER_YAW, PLAYER_START, SHED_POS, streetBuild, streetProps } from '../game/street'
import { propsClear, propsDamage, propsDamageSphere, propsInit, propsList, propsRaycast, propsRemove, propsSetGround, propsSpawn, propsUpdate, PropInst, setPropsOnBreak, setPropsOnClear } from '../game/props'
import { furnish, furnishSlot, furnishSlotSteps, interiorReset, interiorSetGround, interiorUpdate } from '../game/interior'
import { SeqTarget, sequenceCheck, sequenceDescribe, sequenceTargets } from '../game/sequence'
import '../game/train-yard' // 注册 train_yard（≈ require("Game.TrainYard")）
import { State } from '../game/state'
import { Run } from '../game/run'
import { Contract } from '../game/contract'
import { Upkeep } from '../game/upkeep'
import { Buffs } from '../game/buffs'
import { Achieve } from '../game/achieve'
import { AdOffers, AdService } from '../game/ads'
import { Crates, CrateInst, CrateBubble, CrateWall, SpotGrid, OfferInfo, BoostInfo, PendingEntry } from '../game/crates'
import { Training } from '../game/training'
import { Growth } from '../game/growth'
import { Records, TITLE_BY_ID } from '../game/records'
import { Resume, applyWall, encodeIndices, decodeIndices, restoreRules } from '../game/resume'
import { Flow } from '../game/flow' // 必须 import：加载时接上成绩读 State 和加时沙漏
import { formatNum, formatTime, hooks, setHooks, ToastKind, Vec3 } from '../game/hooks'
import { VacuumFx } from '../game/art/vacuum-fx'
import { AdWeaponFx, buildBurst, buildProjectile, projectileQuat } from '../game/art/ad-weapon-fx'
import { VIEWMODEL_BUILDERS, palette, poseViewModel } from '../game/art/viewmodels'
import { euler, findChild, ModelNode, node, nodeQuat, Quat, Vec3 as MVec3, V3T } from '../game/art/meshkit'
import { part } from '../game/art/meshkit'
import { getBuilding } from '../game/buildings'
import { alpha as artAlpha, color as artColor } from '../game/art/mat-spec'
import { BlastSystem } from './blast'
import { GrinderSystem, LoopHandle } from './grinder'
import { SiteSystem } from './site'
import { LightWalls } from './light-walls'
import { PropsGlue, registerCrateDecor } from './props-glue'
import { HudState } from './hud-state'
import { Popups, PopupName } from './popups'
import { SYNTY_INDEX } from '../game/data/synty-index'
import { Tower } from '../game/tower/tower'
import { TowerSave } from '../game/tower/tower-save'
import { TowerCards } from '../game/tower/tower-cards'
import { TowerTune } from '../game/tower/tower-tune'
import { crumbleRestTargets } from '../game/tower/tower-hud'
import { TowerGlue, isTowerContract } from './tower-glue'
import { TowerFx } from '../game/art/tower-fx'
import { buildTowerBeacon } from '../game/art/tower-beacon'
import { buildTowerHammer, setWeaponGlow, WEAPON_GLB, WeaponMeshData } from '../game/art/tower-weapon-model'
import { ArsenalGlue } from './arsenal-glue'
import { TowerArsenal } from '../game/tower/tower-arsenal'

const { min, max, floor, sqrt, abs, sin, cos, atan2, ceil } = Math
const DEG = 180 / Math.PI

/** 主循环每帧的输入（键鼠 + 触控面板汇总，Boot.ts 拼好） */
export interface GameInput {
  /** 移动：左右、前后（前为正），长度 ≤ 1 */
  mx: number
  mz: number
  /** 视角增量（度）：右转为正、低头为正 */
  dyaw: number
  dpitch: number
  /** 出手键按着（鼠标左键 / 触控出手键） */
  fire: boolean
  /** 触控「连续」开着 */
  loopOn?: boolean
  /** 这一帧按下的键（小写 KeyboardEvent.key：'f' 'q' 'g' ' ' 'r' 'e' 'b' 'tab' 'c' 'p' 'escape' '1'..'9'） */
  keys: Set<string>
  /** 触控面板按一下的键 */
  press?: { blast?: boolean; jump?: boolean; skill?: boolean }
}

export function newGameInput(): GameInput {
  return { mx: 0, mz: 0, dyaw: 0, dpitch: 0, fire: false, loopOn: false, keys: new Set(), press: {} }
}

/** 主循环要的平台能力（Boot.ts 给；node 测试给假的） */
export interface GameDeps {
  world: GameWorld
  /** 城市包二进制：同步拿（node 测试 readFileSync） */
  syntySync?: (dir: 'bld' | 'decor' | 'proxy', name: string) => Uint8Array | null
  /** 城市包二进制：异步读（浏览器 cc.resources） */
  syntyFetch?: (dir: 'bld' | 'decor' | 'proxy', name: string) => Promise<Uint8Array | null>
  sfx?: { play(name: string, opts?: { gain?: number; minGap?: number; pitch?: number }): void; loop(name: string, gain: number): LoopHandle | null }
  vibrate?: (kind: 'light' | 'medium' | 'heavy') => void
  logEvent?: (event: string, params: Record<string, unknown>) => void
  /** 百度虚拟页面（/home、/playing/<合同>、/result/<合同>、/training） */
  trackPage?: (path: string) => void
  log?: (msg: string) => void
  /** 手机（显示触控面板） */
  mobile?: boolean
  /** 开机已经读好的城市包二进制（街景装饰 / 代理；建街道之前就要有） */
  preloaded?: { dir: 'bld' | 'decor' | 'proxy'; name: string; bytes: Uint8Array }[]
}

/** 承重提示的间隔（原版 0d4b045 main.lua LOAD_TIP_GAP） */
const LOAD_TIP_GAP = 60.0
/** 开工「先拆上层」不提醒的特殊单：定向倒塌 / 定向爆破 / 分段起爆本来就从底下下手，训练场有自己的步骤（原版 TOPDOWN_SKIP） */
const TOPDOWN_SKIP: Record<string, boolean> = { topple: true, blast: true, sequence: true, training: true }

/** 原版 Hud 颜色关键字 */
const GOLD: ToastKind = 'gold', WARN: ToastKind = 'warn', WHITE: ToastKind = 'white', GOOD: ToastKind = 'good'

/** 一个 tool 的模型（第一人称手持）；fallback：爬塔武器模型还没读到，先借的大锤模型 */
interface ViewModelInst { holder: ModelNode; model: ModelNode; handle: Handle; muzzle: ModelNode[] | null; fallback?: boolean }

/** 水平方向转 deg 度（≈ main.lua 第 805–809 行 rotateYawDir：原版左手系） */
function rotateYawDir(d: { x: number; y: number; z: number }, deg: number): [number, number, number] {
  const r = deg * Math.PI / 180, c = Math.cos(r), s = Math.sin(r)
  const x = d.x * c + d.z * s, y = d.y, z = -d.x * s + d.z * c
  const l = Math.sqrt(x * x + y * y + z * z) || 1
  return [x / l, y / l, z / l]
}

/** 爬塔里吃「防爆」词缀的爆炸类武器（≈ main.lua 第 993–995 行 EXPLOSIVE_TOOLS） */
/** 爬塔大体素（w.cell > 0.25m）公共打击半径保底缩放；0.25m 楼体与合同模式严格返回原值（原版 1.0.30 f04a5db towerVoxelScale） */
function towerVoxelScale(towerOn: boolean, wall: Wall | null | undefined, baseR: number,
  minCells?: number, rate?: number, maxScale?: number): [number, number, number] {
  const cell = (wall && wall.cell) || 0.25
  if (!towerOn || !wall || wall.protected || cell <= 0.251 || !baseR || baseR <= 0) {
    return [baseR, 1.0, cell]
  }
  const cs = cell / 0.25
  const scale = min(maxScale ?? 2.5, 1.0 + (rate ?? 0.55) * (cs - 1.0))
  return [max(baseR * scale, (minCells ?? 1.65) * cell), cs, cell]
}

const EXPLOSIVE_TOOLS: Record<string, boolean> = { ad_rocket: true, ad_airstrike: true, ad_nuke: true, ad_cluster: true, ad_blackhole: true }

function v(x: number, y: number, z: number): Vec3 { return { x, y, z } }

/** 从 root 找到名为 name 的子节点的路径（含 root 和目标） */
function pathTo(root: ModelNode, name: string): ModelNode[] | null {
  if (root.name === name) return [root]
  for (const c of root.children) {
    const p = pathTo(c, name)
    if (p) return [root, ...p]
  }
  return null
}

export class MainGame {
  readonly world: GameWorld
  readonly walls: Wall[] = []
  readonly player: Player
  readonly tools: Tools
  readonly site: SiteSystem
  /** 拆除区光墙的登记表和开关（原版 bf6a7dc Game/LightWall.lua） */
  readonly lightWalls: LightWalls
  readonly blast: BlastSystem
  readonly grinder: GrinderSystem
  readonly propsGlue: PropsGlue
  readonly hud = new HudState()
  readonly popups = new Popups()
  readonly vacuumFx = new VacuumFx()
  readonly adWeaponFx: AdWeaponFx
  readonly district = district
  /** 爬塔「拆遍全城」接线 + 爬塔界面状态（main/tower-glue.ts） */
  readonly tower: TowerGlue
  /** 爬塔超级武器（M4a：ctx / 分帧塌落队列 / 持续体 / 模型，main/arsenal-glue.ts） */
  readonly arsenal: ArsenalGlue
  random: () => number = Math.random

  // ------------------------------------------------------------------ main.lua 第 74–122 行的局部变量
  isMobile = false
  padForced = false
  /** 「切换」键换回的上一把工具 */
  prevTool: string | null = null
  hitstop = 0.0
  slowmo = 0.0
  combo = 0
  comboTimer = 0.0
  weakTimer = 0.0
  hardToastTimer = 0.0
  protectedToastTimer = 0.0
  depositAcc = 0.0
  /** 砸承重层的「从上往下拆」提示冷却（原版 0d4b045：每 LOAD_TIP_GAP 秒最多一次，原来每单一次） */
  loadTipT = 0.0
  bagFullWarned = false
  frame = 0
  /** 自由拆：拆平后多久重盖 */
  freeRebuildWait = -1.0
  toppleDone = false
  blasted = false
  toppleIn = 0.0
  toppleAll = 0.0
  seqTargets: SeqTarget[] = []
  safesOpened: number[][] = []
  blastDirty = new Set<Wall>()
  pendingSettle = new Set<Wall>()
  settleTimer = 0.0
  suppressBoardClose = false
  ultCd = 0.0
  /** 攻击键冷却倒计时（爬塔：挥完还要等冷却的武器；真实秒 / 剩余比例 ≈ main.lua atkCdLeft / atkCdFrac） */
  readonly atkCd = { left: 0, frac: 0 }
  propCash = false
  siteIncomeMul = 1.0
  resumeCrates: any = null
  resumeTimer = 0.0
  levelInfo: (LevelInfo & { loadMs?: number }) | null = null
  loopName: string | null = null
  loopHandle: LoopHandle | null = null
  aim = { text: undefined as string | undefined, warn: false, ok: false }
  /** 这一帧站在粉碎机倒料圈里（底部提示用） */
  inRangeNow = false
  propToastT = 0.0
  unstuckCd = 0.0
  stuckT = 0.0
  embeddedT = 0.0
  stuckHintCd = 0.0
  stuckAnchor = [0.0, 0.0, 0.0]
  unstuckCount = 0
  /** 训练场「再点一次」（≈ pendingPick_ = "training"） */
  private trainPendingT = 0.0
  /** 玩家亲手砸开的箱子（≈ Crates.SetPlayerHit） */
  private playerHit = false
  /** 楼内开箱：第 1–20 单的楼列表（CrateInst.wallIndex 1 基对应它） */
  private crateWalls: Wall[] = []
  private crateByProp = new Map<PropInst, CrateInst>()
  private bubbleModels = new Map<CrateBubble, { node: ModelNode; handle: Handle }>()
  /** 游戏累计时间（镜头抖动用 ≈ time.elapsedTime） */
  elapsed = 0
  lastCam: CameraPose = { x: 0, y: 1.6, z: 0, pitch: 0, yaw: 0, roll: 0, fov: 72 }
  private viewModels = new Map<string, ViewModelInst>()
  private adProj = new Map<number, Handle>()
  private adBursts = new Map<number, { handle: Handle; node: ModelNode }>()
  private trainMark: Handle | null = null
  /** 首页镜头慢摇（≈ Home.lua camT_ / cam0_ / camLast_） */
  private homeCam = { t: 0, cam0: null as null | { yaw: number; pitch: number }, last: null as null | { yaw: number; pitch: number } }
  /** 读城市包：已读到的二进制、这一轮缺的 */
  private bins = new Map<string, Uint8Array>()
  private missing = new Set<string>()
  /** 每帧逻辑耗时（ms）与性能统计 */
  updateMs = 0
  perf = { on: false, dts: [] as number[], logic: [] as number[], k: 0, t: 0, since: 0, worst1: 0, frames: 0, maxLogic: 0 }
  /** 调试：假装按住出手 / 推摇杆 / 冻结 */
  forceHeld = false
  debugMove: [number, number] | null = null
  frozen = false
  impacts = 0

  // ------------------------------------------------------------------ 界面状态（ui-glue.ts 拼成 UiView）
  ui = {
    briefSeq: 0,
    briefSupply: null as { text: string; note: string; done?: boolean; remain: number; total: number } | null,
    briefDaily: 0,
    stamping: false,
    resultSeq: 0,
    result: null as null | { r: any; def: ContractDef; training: boolean; extra: { text: string; emph?: boolean }[] },
    shop: { mode: 'shop' as 'shop' | 'catalog', openSeq: 0, rev: 0, tab: 'tools' as 'tools' | 'up', select: null as string | null, focus: null as string | null, seg: 0 },
    boardSeq: 0,
    boardRev: 0,
    settingsSeq: 0,
    settingsPage: null as any,
    recordsSeq: 0,
    recordsTab: 'records' as 'records' | 'titles',
    recordsSelect: null as string | null,
    shortId: null as string | null,
    shortSeq: 0,
    offer: null as OfferInfo | null,
    /** 右上「待领」（原版 0d4b045 Hud.SetPending：按剩余时间排好，第一条最快过期）；null 收起 */
    pending: null as null | PendingEntry[],
    /** 待领列表弹窗的内容（CratePanel.ShowPendList / UpdatePendList） */
    pendList: [] as PendingEntry[],
    boost: null as BoostInfo | null,
    boostLeft: 1,
    cratesModal: false,
    banner: null as null | { kind: string; text: string; remain?: number; total?: number },
    daily: null as null | { title: string; sub: string },
    group: null as string | null,
    padEditing: false,
    dev: false,
  }

  constructor(private deps: GameDeps) {
    this.world = deps.world
    this.isMobile = !!deps.mobile
    this.player = new Player(this.walls)
    this.tools = new Tools((tool, charge) => this.onImpact(tool, charge), (tool, charge) => this.onSwing(tool, charge), tool => this.arsenal.onRelease(tool))
    this.tools.defResolver = id => State.toolDef(id) // 爬塔要能拿破城巨锤（≈ Tools.lua toolDef = State.ToolDef）
    this.tools.arsenalOf = id => TowerArsenal.get(id) ?? null // 超级武器的专属姿态 / 防穿模参数（原版 W.poses / W.viewFit）
    this.arsenal = new ArsenalGlue(this)
    // 原版 2bf27d7 Tools.lua 读 State.towerProvider：爬塔里每把武器单独冷却、按 ToolCdMul 折算、暂停时冻结、点按缓冲
    this.tools.tower = { active: () => Tower.active(), cooldownPaused: () => Tower.isCooldownPaused(), cdMul: id => State.toolCdMul(id) }
    this.lightWalls = new LightWalls(this.world)
    this.site = new SiteSystem(this.world, this.walls, {
      addBox: (a, b, c, d, tag) => this.player.addBox(a, b, c, d, tag),
      removeBoxes: tag => this.player.removeBoxes(tag),
      log: m => this.log(m),
    }, this.lightWalls)
    this.blast = new BlastSystem(this.world)
    this.grinder = new GrinderSystem(this.world)
    this.propsGlue = new PropsGlue(this.world, {
      addBox: (a, b, c, d, tag, y0, y1) => this.player.addBox(a, b, c, d, tag, y0, y1),
      removeBoxes: tag => this.player.removeBoxes(tag),
    })
    this.adWeaponFx = new AdWeaponFx({
      dust: (x, y, z, size, kind, vx, vy, vz) => Debris.spawnDust(x, y, z, size, kind, vx, vy, vz),
      sound: (name, opts) => hooks.sfx(name, opts),
    })
    // 城市包数据：同步查表（Boot 预读 / node 同步读），没读到的记下来（ensureContractAssets 异步补读）
    Synty.setLoader((dir, name) => {
      const key = dir + '/' + name
      const b = this.bins.get(key)
      if (b) return b
      const s = deps.syntySync ? deps.syntySync(dir, name) : null
      if (s) { this.bins.set(key, s); return s }
      this.missing.add(key)
      return null
    })
    for (const p of deps.preloaded || []) this.putSynty(p.dir, p.name, p.bytes)
    this.installHooks()
    this.start()
    // 爬塔（≈ Start() 第 4315–4317 行 + Tower.Init）：塔存档在 wireRules 里接本机存储并读好
    this.tower = new TowerGlue(this)
    this.tower.install()
    // 爬塔武器模型（原版 Tools.Init 里建 buildTowerHammer）：开机就读 .glb，进塔前读好；读到之前手持先借大锤的模型
    this.loadWeaponMeshes()
    // 爬塔特效（≈ Start() 第 323–330 行 TowerFx.Init / SetGroundFinder、第 4477 行 SetFlashHandler(Hud.ScreenFlash)）
    TowerFx.init()
    TowerFx.setGroundFinder((gx: number, gy: number, gz: number) => {
      const r = this.projectileRay([gx, gy + 0.12, gz], [0, -1, 0], gy + 0.5)
      return r ? gy + 0.12 - r.t + 0.06 : 0.08
    })
    TowerFx.setFlashHandler((color: number[] | null | undefined, dur?: number, alpha?: number) => this.hud.screenFlash(color, dur, alpha))
  }

  /** 爬塔武器模型几何（world.loadWeaponMesh；读到了就把先借来的大锤模型换掉） */
  private weaponMeshes = new Map<string, WeaponMeshData>()
  private loadWeaponMeshes() {
    // 破城巨锤开机就读；超级武器第一次要建模型时才读（懒加载，arsenal-glue buildView）
    for (const id of Object.keys(WEAPON_GLB)) if (!this.arsenal.hasMesh(id)) this.loadWeaponMesh(id)
  }
  /** 读一把武器的 .glb 几何（读到了就把先借来的占位模型换掉） */
  loadWeaponMesh(id: string) {
    const w = this.world
    if (!w.loadWeaponMesh) return
    w.loadWeaponMesh(id).then(d => {
      if (!d) return
      this.weaponMeshes.set(id, d)
      const vm = this.viewModels.get(id)
      if (vm && vm.fallback) { this.world.remove(vm.handle); this.viewModels.delete(id) }
    }, e => this.log('[weapon] 读模型出错：' + String(e)))
  }

  log(msg: string) { if (this.deps.log) this.deps.log(msg) }
  /** 233 统计要的额外事件（原版没有）：开工 / 超时 / 放弃（见 PlatformGlue.ts 文件头第 4 条） */
  private event(name: string, params: Record<string, unknown>) { if (this.deps.logEvent) this.deps.logEvent(name, params) }
  private page(path: string) { if (this.deps.trackPage) this.deps.trackPage(path) }
  /** 百度虚拟页面（爬塔 TowerGrowth.page 也走这里） */
  trackPage(path: string) { this.page(path) }
  /** 没收工就走了（换单 / 回首页 / 再承包）：记一笔 */
  private noteAbandon(reason: 'home' | 'switch' | 'restart') {
    if (!Contract.working() || !Contract.def) return
    this.event('contract_abandon', { contract: Contract.def.id, sec: Math.floor(Contract.def.time - Contract.timeLeft), reason })
  }

  /** 规则层的副作用出口（hooks.ts）接到 HUD / 音效 / 埋点 / 镜头 */
  private installHooks() {
    this.hud.onLongTip = msg => this.log(msg)
    // 买到就换上，换在购买提示之前（原版 afterBarBuy / onShopTool 的顺序）；「金币不够」弹窗先关（原版 ShortPanel.Close 在 onBought / onFree / onAfford 之前）
    Flow.onBarBought = id => {
      if (this.popups.isOpen('short')) this.popups.close('short')
      this.afterBarBuyEquip(id)
    }
    Flow.onShopBought = id => this.equip(id)
    // 原版 1.0.30 Hud：弹窗开着时收起 / 挂起提示条；爬塔四张卡开着提示条整个压掉（TowerCards RegisterToastBlocker）
    this.hud.isModal = () => this.isModal()
    this.hud.isToastBlocked = () => TowerCards.isOpen()
    setHooks({
      toast: (text, kind, sec, opts) => this.hud.showToast(text, kind, sec, opts),
      float: (pos, text, kind, size) => {
        const p = pos ?? this.aheadPos(2.0)
        this.hud.float(p, text, kind, size)
      },
      pulseCoins: () => this.hud.pulseCoins(),
      sfx: (name, opts) => this.sfx(name, opts),
      logEvent: (event, params) => { if (this.deps.logEvent) this.deps.logEvent(event, params) },
      trauma: a => this.player.addTrauma(a),
    })
    // 激励视频（原版 7dfc5a9）：点了马上提示「视频加载中…」；每次真拉起视频的请求耗时记埋点 ad_timing（233 版上报百度）
    AdService.onRequest = () => this.hud.showToast('视频加载中…', WHITE, 2.4)
    AdService.onTiming = (placement, info) => {
      this.log(`[AdTiming] ${placement} ${info.result} 点击→视频 ${info.load_ms >= 0 ? info.load_ms : '?'} ms，点击→结果 ${info.total_ms} ms`)
      this.event('ad_timing', { placement, result: info.result, load_ms: info.load_ms, total_ms: info.total_ms, bg_seen: info.bg_seen })
    }
  }

  sfx(name: string, opts?: { gain?: number; minGap?: number; pitch?: number }) {
    if (this.deps.sfx) this.deps.sfx.play(name, opts)
  }

  vibrate(kind: 'light' | 'medium' | 'heavy') { if (this.deps.vibrate) this.deps.vibrate(kind) }

  eye(): Vec3 { const e = this.player.eyePos(); return v(e[0], e[1], e[2]) }
  aimDir(): Vec3 { const d = this.player.aimDir(); return v(d[0], d[1], d[2]) }
  /** 准星前方 d 米 */
  aheadPos(d: number): Vec3 {
    const e = this.eye(), a = this.aimDir()
    return v(e.x + a.x * d, e.y + a.y * d, e.z + a.z * d)
  }

  // ================================================================== 城市包数据（H5：按需异步读）
  /** Boot 预读好的二进制直接塞进来（decor / proxy 整个目录开机读） */
  putSynty(dir: 'bld' | 'decor' | 'proxy', name: string, bytes: Uint8Array) {
    this.bins.set(dir + '/' + name, bytes)
  }

  private async fetchMissing(): Promise<boolean> {
    const keys = Array.from(this.missing)
    this.missing.clear()
    if (keys.length === 0 || !this.deps.syntyFetch) return false
    let got = 0
    await Promise.all(keys.map(async key => {
      const [dir, name] = key.split('/') as ['bld' | 'decor' | 'proxy', string]
      const b = await this.deps.syntyFetch!(dir, name)
      if (b) { this.bins.set(key, b); got++ }
    }))
    return got > 0
  }

  /** 进单 / 回首页背景前把要用的楼型二进制读好（第三章起：地块里城市包楼的模型；第 1–20 单：试建一次蓝图看缺什么） */
  async ensureContractAssets(id: string): Promise<void> {
    const def = CONTRACTS[id]
    if (!def) return
    if (!this.deps.syntyFetch) return
    if (def.level) {
      const lv = LEVEL_BY_NO[def.level]
      if (lv) {
        for (const s of levelSiteSlots(lv)) if (s.model && !this.bins.has('bld/' + s.model)) this.missing.add('bld/' + s.model)
      }
      await this.fetchMissing()
      return
    }
    if (!def.building) return
    for (let round = 0; round < 6; round++) {
      this.missing.clear()
      const warn = console.warn
      console.warn = () => {}
      try { new Wall(this.buildingDef(def.building)) } catch { /* 缺数据时可能建不出来，下面补读后再试 */ } finally { console.warn = warn }
      if (this.missing.size === 0) return
      if (!(await this.fetchMissing())) return
    }
  }

  private buildingDef(id: string) {
    return getBuilding(id)
  }

  // ================================================================== 场景（≈ main.lua 第 127–276 行）
  /** 切换昼夜光照（第五章 #77 夜班拆除为夜色 + 玩家头灯）≈ applyLighting */
  applyLighting(isNight: boolean) {
    this.world.setNight(isNight)
  }

  /** 离开大地块关卡：收起场地、粉碎机挪回街边 ≈ leaveLevel */
  leaveLevel() {
    if (levelSiteLoaded()) {
      levelSiteUnload()
      this.lightWalls.forget('level')   // ≈ LevelSite.Unload 里的 LightWall.Forget("level")
      this.world.unloadScene('level')
      this.unloadTowerScenes()           // 爬塔整图的本层叠加 / 拆平底坪 / 指路光柱（合同模式没有，什么都不做）
      propsClear()
      this.grinder.moveTo(GRINDER_POS, GRINDER_YAW)
      // 大地块那几台的挡人框收掉，换回街边这台的（原版 2bf27d7 这里只收不加，回到街道后街边粉碎机不挡人；两边一起修，PLAN §6）。
      // 同原版修法（maker工程 5217c69）：粉碎机看得见（Grinder.Visible()，爬塔没藏街道）才加——爬塔里打街边楼也走 leaveLevel，不能加回看不见的挡人框
      this.player.removeBoxes('grinder_site')
      if (this.grinder.visible) {
        const fp = this.grinder.footprint()
        this.player.addBox(fp[0], fp[1], fp[2], fp[3], 'grinder_site')
      }
      this.player.removeBoxes('level_decor')
      this.applyLighting(false)
    }
    this.levelInfo = null
  }

  /** 装大地块关卡（第三至五章）：场地、片区（按栋激活）、活动范围、粉碎机、街边道具 ≈ loadLevelScene */
  loadLevelScene(no: number): (LevelInfo & { loadMs?: number }) | null {
    this.site.unload()
    interiorReset()
    propsClear()
    this.player.removeBoxes('level_decor')
    if (this.district.loaded()) this.district.unload()
    const t0 = now()
    this.lightWalls.forget('level')   // 原版 LevelSite.Load 先 Unload（LightWall.Forget("level")）
    const r = levelSiteLoad(no, State.contracts)
    if (!r) return null
    const info: LevelInfo & { loadMs?: number } = r.info
    this.unloadTowerScenes()           // 从爬塔整图退回来：本层叠加 / 拆平底坪 / 光柱（合同模式没有，什么都不做）
    this.world.unloadScene('level')
    this.world.loadScene(r.scene, 'level')
    // 拆除区光墙（原版 bf6a7dc：HazardTape.Build 顺手立的，归属 level）
    for (const lw of r.lightWalls) this.lightWalls.build(lw)
    for (const c of r.scene.colliders) this.player.addBox(c.minx, c.minz, c.maxx, c.maxz, c.tag ?? 'level_decor')
    this.district.load(info.list, 'level:' + no)
    info.loadMs = now() - t0
    this.player.setBounds(info.bounds[0], info.bounds[1], info.bounds[2], info.bounds[3])
    // 粉碎机：关卡给几台摆几台（大地块每 40 米一台，最多 3 台），每台都挡人
    this.grinder.setSites(info.crushers, 90)
    this.player.removeBoxes('grinder_site')
    for (let i = 0; i < this.grinder.siteCount(); i++) {
      const [a, b, c, d] = this.grinder.siteFootprint(i)
      this.player.addBox(a, b, c, d, 'grinder_site')
    }
    for (const p of levelSitePlaceProps(info)) propsSpawn(p.name, p.x, p.z, p.yaw)
    this.applyLighting(info.level.special === 'night')
    this.levelInfo = info
    this.log(`[Level] #${no} ${info.level.name}：${info.list.length} 栋，进图 ${info.loadMs.toFixed(0)} ms`)
    return info
  }

  /** 某一点脚下能落的最高面（地面 0 / 楼板 / 格子顶）≈ groundPoint */
  groundPoint(x: number, z: number, yTop: number): number {
    let best = 0.0
    for (const w of this.walls) {
      const t = w.topBelow(x - 0.1, z - 0.1, x + 0.1, z + 0.1, yTop, best)
      if (t !== null && t > best) best = t
    }
    return best
  }

  /** 主楼摆室内废弃道具（换楼、重盖之后）≈ furnishMain；小卖部的保险柜位置留空（原版 4b7df89：opts.avoid = Site.def.safes） */
  furnishMain() {
    interiorReset()
    const m = this.site.main
    if (m && m.skin) {
      const safes = this.site.def && this.site.def.safes ? (this.site.def.safes as number[][]) : undefined
      const n = furnish(m as any, m.skin.name, { avoid: safes })
      this.log(`[Interior] ${m.skin.name} 摆了 ${n} 件室内道具`)
    }
  }

  /** ≈ Street.PlaceProps：先清掉，再按街道清单摆 */
  placeStreetProps() {
    propsClear()
    for (const p of streetProps()) propsSpawn(p.name, p.x, p.z, p.yaw)
  }

  /** ≈ CreateScene + Start() 里各系统的 Init（第 237–276、1862–1911 行） */
  private start() {
    // 街道
    const street = streetBuild()
    this.world.loadScene(street, 'street')
    for (const c of street.colliders) this.player.addBox(c.minx, c.minz, c.maxx, c.maxz, c.tag ?? null)
    this.applyLighting(false)
    // 按栋激活
    this.district.init(this.districtHost(), this.walls as unknown as DistrictWall[])
    // 大地块的楼变成格子楼：合同主楼先摆家具（分帧，跑在按栋激活的后台任务里），再摆开箱（箱子避开家具）≈ 原版 4b7df89 main.lua
    const self = this
    this.district.onActivate = function* (s, w, restored) {
      const wall = w as unknown as Wall
      // 原版 2bf27d7 第 4374–4392 行：爬塔里楼一激活就按本层设墙系数（本层地块的才打折 / 加血 / 极脆，整图里别的地块不折现、保留楼只保本层的），
      // 绘制距离 / 投影按是不是本层；不是本层的不摆家具、不摆箱子
      if (Tower.active() && !self.towerActivate(s, wall, restored)) return
      try {
        const n = yield* furnishSlotSteps(s as any, wall as any, new Synty.YieldBatch())
        if (n > 0) self.log(`[Interior] 大地块 ${s.label || wall.skin?.name || s.model} 摆了 ${n} 件室内道具`)
      } catch (err) {
        self.log('[Interior] 大地块摆家具出错：' + String(err))
      }
      Crates.onSlotActive(s.id, self.spotGrid(wall), wall.hasStairs === true)
    }
    // 粉碎机
    this.grinder.build(GRINDER_POS, GRINDER_YAW)
    const fp = this.grinder.footprint()
    // 原版 2bf27d7 起街边粉碎机的挡人框也记成 grinder_site（爬塔藏街道时按这个标签收 / 放）；从大地块回到街道时 leaveLevel 再加回来（PLAN §6）
    this.player.addBox(fp[0], fp[1], fp[2], fp[3], 'grinder_site')
    this.player.setBounds(STREET_BOUNDS[0], STREET_BOUNDS[1], STREET_BOUNDS[2], STREET_BOUNDS[3])
    this.player.teleport(PLAYER_START.x, PLAYER_START.z)
    this.player.yaw = 0.0
    this.player.pitch = 6.0
    // 碎渣、坍塌、炸药
    Debris.init(this.walls)
    Collapse.init(this.walls)
    Collapse.onImpact = (x, y, z, cells, speed, quota) => this.onChunkImpact(x, y, z, cells, speed, quota)
    Collapse.onPlayerHit = () => this.onPlayerHit()
    Collapse.onTopple = (x, z, dx, dz, L) => this.onToppleLanded(x, z, dx, dz, L)
    Collapse.onSfx = (name, opts) => this.sfx(name, opts)
    this.blast.onExplode = (x, y, z, nx, ny, nz) => this.onExplode(x, y, z, nx, ny, nz)
    this.blast.onFinished = n => this.onBlastFinished(n)
    // 分段起爆：每组炸完先结算塌落，下一组再炸
    this.blast.onGroup = () => {
      for (const w of this.blastDirty) this.settleStructure(w)
      this.blastDirty.clear()
    }
    // 道具、室内、开箱
    registerCrateDecor()
    propsInit(this.propsGlue.propsHost())
    propsSetGround((x, z, y) => this.groundPoint(x, z, y))
    interiorSetGround((x, z, y) => this.groundPoint(x, z, y))
    setPropsOnBreak((p, coins, pos) => this.onPropBreak(p, coins, pos))
    setPropsOnClear(() => { Crates.onPropsCleared(); this.crateByProp.clear() })
    this.installCratesUi()
    this.installAdOffersUi()
    // 工具
    const cur = State.owned[State.tool] ? State.tool : Run.entry()
    const curDef = State.toolDef(cur)
    this.tools.equip(cur)
    this.player.setVehicle(!!(curDef && curDef.vehicle))
    // 粉碎机进账
    this.grinder.onFeed = cells => Flow.onGrinderFeed(cells)
    this.grinder.onPayout = (amount, crit, pos) => {
      Flow.onGrinderPayout(amount)
      if (crit > 1) {
        this.hud.float(pos, `暴击×${crit} +${formatNum(amount)}`, 'rgb(255,120,60)', crit >= 5 ? 30 : 24)
        if (crit >= 5) {
          this.hud.showToast('超级暴击×5！', GOLD, 1.8)
          this.player.addTrauma(0.2)
        }
      } else {
        this.hud.float(pos, '+' + formatNum(amount), GOLD, 20)
      }
    }
    this.grinder.loopSfx = (name, gain) => (this.deps.sfx ? this.deps.sfx.loop(name, gain) : null)
    // 新手训练场要用到的主流程接口（≈ V2.Training.Init）
    Training.init({
      isMobile: () => this.isMobile,
      equip: id => this.equip(id),
      grant: (id, doEquip) => {
        // 训练场借工具：直接拥有（不花钱），要的话顺手换上
        State.owned[id] = true
        State.toolLv[id] = State.toolLv[id] || 1
        if (doEquip) this.equip(id)
        this.hud.showToast('借你' + (State.toolDef(id) || { name: id }).name, GOLD, 2.0)
      },
      resetUnstuck: () => { this.unstuckCd = 0.0 },
      unstuckCount: () => this.unstuckCount,
      grinderPos: () => this.grinder.labelPos(),
      blastCount: () => this.blast.count(),
      exit: () => this.exitTraining(),
      walls: () => this.walls,
      player: () => ({ x: this.player.x, y: this.player.y, z: this.player.z, grounded: this.player.grounded, vehicle: this.player.vehicle }),
      // 靶子复原（原版 822cd97）：按名字找场地上的墙；重砌（推开压在里面的碎渣和人，从底往上逐行砌，每帧驱动在主循环的砌墙循环里）
      wall: name => this.walls.find(w => w.name === name) || null,
      restoreWall: name => {
        const w = this.walls.find(x => x.name === name)
        if (!w || w.rebuildRow >= 0) return false
        this.pendingSettle.delete(w)
        Debris.clearInside(w)
        if (this.player.insideWall(w)) this.player.pushOutOf(w)
        w.startRebuild()
        return true
      },
      collapsing: () => Collapse.count(),
    })
    // 弹窗：关掉时要做的事、✕ 返回来处
    this.popups.onClosed = {
      board: () => this.onBoardClose(),
      home: () => this.onHomeClosed(),
      shop: () => { this.ui.shop.focus = null; if (State.dirty) State.save() },
      settings: () => { if (State.dirty) State.save() },
      short: () => { this.ui.shortId = null },
      crateOffer: () => { this.ui.offer = null },
      brief: () => { this.ui.stamping = false },
    }
    this.popups.onReturn = origin => {
      if (origin === 'home') this.openHome()
      else if (origin === 'pause') this.openPause()
    }
  }

  /** 开局：有中途存档就把那一单装好（首页上「继续施工」）；否则背景放进度所在的场地 ≈ Start() 末尾 */
  async boot(): Promise<void> {
    // 上次新手训练练到一半就杀进程了：补报那一站 / 那一轮 quit_app（训练场不存中途存档；原版 2bf27d7 Training.ReportStale）
    try { Training.reportStale() } catch (e) { console.warn('[Training] 补报出错：', e) }
    const [data] = Resume.read()
    if (data && CONTRACTS[data.contract]) {
      await this.ensureContractAssets(data.contract)
      this.resumeContract(data)
    } else {
      await this.ensureContractAssets(Flow.homeBackdropContract())
      this.loadHomeBackdrop()
    }
    this.openHome()
    Growth.milestone('进入首页') // 新手漏斗第一个节点（原版 2bf27d7 Start 末尾；上报端每台设备只记一次）
  }

  // ------------------------------------------------------------------ 按栋激活的引擎操作
  private districtHost(): DistrictHost {
    const w = this.world
    return {
      loadVariant: (m, vv) => Synty.loadVariant(m, vv),
      loadSynty: m => Synty.load(m),
      blueprint: (m, def) => Synty.blueprint(m, def),
      newWall: bp => {
        const wall = new Wall(bp)
        w.addWall(wall, { deferMesh: true })
        return wall as unknown as DistrictWall
      },
      // 分帧版（≈ 原版 Yield.tick 让出点）：解析楼型、建墙每攒一批活让出一次，守住每帧 4 ms；墙建完才交给渲染层
      loadVariantSteps: (m, vv) => Synty.loadVariantSteps(m, vv),
      newWallSteps: function* (bp) {
        const wall = yield* Wall.build(bp)
        w.addWall(wall, { deferMesh: true })
        return wall as unknown as DistrictWall
      },
      applyChunk: (wall, _ch, mesh) => { if (mesh) w.applyChunk(wall as unknown as Wall, mesh as any) },
      setWallEnabled: (wall, on) => w.setWallVisible(wall as unknown as Wall, on),
      destroyWall: wall => w.removeWall(wall as unknown as Wall),
      freezeWall: wall => {
        const h = w.freezeWall(wall as unknown as Wall)
        // 爬塔：冻结外观沿用这栋墙的投影 / 绘制距离（原版冻结后留着的就是那栋墙的分块网格，SetRenderDistances 设过的）
        if (Tower.active() && this.district.towerMode && w.setRenderDistance) {
          const cur = this.isCurrentTowerPlotWall(wall as unknown as Wall)
          w.setRenderDistance(h, cur, cur ? 195.0 : 165.0)
        }
        return h
      },
      placeProxy: (model, x, z, vv) => {
        const p = Synty.proxyPlacement(model, x, z, vv)
        return w.placeSynty({ kind: 'proxy', model, x: p.x, y: p.y, z: p.z, yaw: p.yaw, scale: p.scale, mirror: p.mirror, pal: p.pal, castShadows: true, group: 'district' })
      },
      // 原版 2bf27d7 District.Load / SetTowerMode：爬塔里代理不投影、170 米绘制距离
      setProxyRender: (h, cast, dist) => { if (h && w.setRenderDistance) w.setRenderDistance(h, cast, dist) },
      placeGenProxy: (d, origin) => {
        const mesh = Synty.skinMesh(d as any)
        return mesh ? w.placeMesh(mesh, origin, true, 'district') : null
      },
      setNodeEnabled: (h, on) => { if (h) w.setVisible(h, on) },
      removeNode: h => { if (h) w.remove(h) },
      isSyntyLoaded: k => Synty.isLoaded(k),
      releaseSynty: k => Synty.release(k),
      log: m => this.log(m),
    }
  }

  /** findSpots 读墙用的格子接口 */
  spotGrid(w: Wall): SpotGrid {
    return {
      nx: w.nx, ny: w.ny, nz: w.nz, cell: w.cell, ox: w.ox, oy: w.oy, oz: w.oz,
      solidAt: i => w.cellb[i] >= 4,
      kindAt: w.kinds ? (i => w.kinds![i]) : undefined,
      served: w.skin ? w.skin.served : undefined,
      propOverlaps: (x0, y0, z0, x1, y1, z1) => {
        for (const p of propsList) {
          if (p.alive && p.maxx > x0 && p.minx < x1 && p.maxz > z0 && p.minz < z1 && p.maxy > y0 && p.miny < y1) return true
        }
        return false
      },
    }
  }

  private crateWallOf(w: Wall): CrateWall {
    return {
      protected: w.protected, district: !!w.district, total: w.total, vol: w.vol, nz: w.nz, label: w.label, hasStairs: w.hasStairs,
      skin: w.skin ? { name: w.skin.name, regions: w.skin.regions as any, served: w.skin.served } : undefined,
      grid: this.spotGrid(w),
    }
  }

  // ------------------------------------------------------------------ 开箱的界面 / 外观出口（≈ Crates.Init(scene, opts) + CratePanel）
  private installCratesUi() {
    const g = this
    Crates.ui = {
      spawn(c: CrateInst) {
        const p = propsSpawn('Crate_' + c.type, c.spot.x, c.spot.z, c.spot.yaw || 0, c.spot.y, true)
        if (!p) return false
        c.prop = p
        g.crateByProp.set(p, c)
        return true
      },
      remove(c: CrateInst) {
        const p = c.prop as PropInst | undefined
        if (p && p.alive) propsRemove(p)
        if (p) g.crateByProp.delete(p)
      },
      dropFx(c: CrateInst) { g.propsGlue.dropFx(c.prop) },
      spawnBubble(b: CrateBubble) {
        const n = g.propsGlue.bubbleModel(b.kind, b.buff)
        g.propsGlue.poseBubble(n, b.x, b.y, b.z, b.t)
        const handle = g.world.addModel(n, 'world')
        g.bubbleModels.set(b, { node: n, handle })
      },
      removeBubble(b: CrateBubble) {
        const m = g.bubbleModels.get(b)
        if (m) { g.world.remove(m.handle); g.bubbleModels.delete(b) }
      },
      showOffer(info: OfferInfo) {
        g.ui.offer = info
        g.popups.open('crateOffer')
      },
      hideOffer() { g.popups.close('crateOffer') },
      isOfferOpen() { return g.popups.isOpen('crateOffer') },
      setOfferRemain(sec: number) { if (g.ui.offer) g.ui.offer.remain = sec },
      setPending(list) { g.ui.pending = list },
      showPendList(list) { g.ui.pendList = list; g.popups.open('cratePend') },
      updatePendList(list) { g.ui.pendList = list },
      hidePendList() { g.popups.close('cratePend') },
      isPendListOpen() { return g.popups.isOpen('cratePend') },
      showBoost(info) { g.ui.boost = info; g.ui.boostLeft = 1 },
      setBoostLeft(frac: number) { g.ui.boostLeft = frac },
      setBuffs() { /* 界面每帧直接读 Buffs.list() */ },
      setModal(on: boolean) { g.ui.cratesModal = on },
      setBubbleLabel(pos, text) { g.hud.setLabel(6, pos, text, GOLD) },
      grantTrial(id: string) {
        State.setTrialTool(id)
        if (State.isTrialTool(id)) g.equip(id)
      },
      ground: (x, z, yTop) => g.groundPoint(x, z, yTop),
      isSupported(c: CrateInst) {
        const p = c.prop as PropInst | undefined
        if (!p) return true
        // ≈ Crates.lua supported：大地块的楼按槽里现在那个查（冻结了不查）
        let w: Wall | null = null
        if (c.slotId !== undefined) {
          const s = g.district.slots()[c.slotId - 1]
          w = s && s.wall ? (s.wall as unknown as Wall) : null
        } else if (c.wallIndex !== undefined) {
          w = g.crateWalls[c.wallIndex - 1] || null
        }
        if (!w) return true
        if (p.miny < w.oy + 0.05 && w.oy <= 0.01) return true // 落在地面上
        const t = w.topBelow(p.minx + 0.12, p.minz + 0.12, p.maxx - 0.12, p.maxz - 0.12, p.miny + 0.05, p.miny - 0.35)
        return t !== null
      },
      breakCrate(c: CrateInst) {
        const p = c.prop as PropInst | undefined
        if (p && p.alive) propsDamage(p, 999, 99, 0, 0)
      },
    }
  }

  /** 广告点位的界面出口（≈ Hud.SetAdBanner / HideOvertime / SetBriefSupply / RefreshShop、Home.SetDailyCrate / IsOpen） */
  private installAdOffersUi() {
    const g = this
    AdOffers.ui = {
      setAdBanner(kind, text, remain, total) {
        g.ui.banner = kind ? { kind, text: text || '', remain, total } : null
      },
      hideOvertime() { g.popups.close('overtime') },
      setBriefSupply(info, dailyNote) {
        g.ui.briefSupply = info
        g.ui.briefDaily = dailyNote
      },
      refreshShop() { g.ui.shop.rev++ },
      setDailyCrate(info) { g.ui.daily = info },
      homeOpen() { return g.popups.isOpen('home') },
    }
  }

  // ================================================================== 小工具（≈ main.lua 第 278–387 行）
  /** 砸得动这种材质的最便宜手持工具 ≈ hardestNeeded */
  hardestNeeded(matKey: string): ToolDef {
    const hard = CFG.Materials[matKey].hardness
    for (const t of CFG.Tools as ToolDef[]) {
      if (t.power >= hard && !t.vehicle && t.mode !== 'place' && t.id !== 'fist') return t
    }
    return CFG.Tools[CFG.Tools.length - 1]
  }

  /** 沿准星找最近命中的墙格 ≈ aimRay */
  aimRay(range: number): { wall: Wall | null; t: number; x: number; y: number; z: number; nx: number; ny: number; nz: number } {
    const eye = this.eye(), dir = this.aimDir()
    let bestW: Wall | null = null, bestT = Infinity
    let bx = 0, by = 0, bz = 0, bnx = 0, bny = 0, bnz = 0
    for (const w of this.walls) {
      const h = w.raycast(eye, dir, range)
      if (h && h.t < bestT) {
        bestW = w; bestT = h.t
        bx = h.x; by = h.y; bz = h.z; bnx = h.nx; bny = h.ny; bnz = h.nz
      }
    }
    return { wall: bestW, t: bestT, x: bx, y: by, z: bz, nx: bnx, ny: bny, nz: bnz }
  }

  /** ≈ checkAchievements（加 233 版称号） */
  checkAchievements() {
    if (Tower.active()) return // 原版：爬塔不触发合同成就
    this.announce(Achieve.check(), Records.checkTitles())
  }

  /** 新达成的成就、称号：提示 + 音效 */
  announce(achievements: { name: string }[], titles: string[]) {
    for (const a of achievements) {
      // 每单一局：没有长期钱包，成就只记荣誉、不发金币
      this.hud.showToast(`成就：${a.name}`, GOLD, 2.8)
      this.sfx('coin_ding', { minGap: 0.05 })
    }
    for (const id of titles) {
      const t = TITLE_BY_ID[id]
      if (t) this.hud.showTitle(t.name, t.icon)
    }
    if ((achievements.length > 0 || titles.length > 0)) { this.ui.boardRev++; Records.save() }
  }

  /**
   * 爬塔整图（41–80）里这栋楼是不是本层目标地块的 ≈ 原版 2bf27d7 main.lua 第 390–397 行 isCurrentTowerPlotWall：
   * 不在爬塔 / 不是整图 / 楼不属于哪块地都算是（按 Tower.DisplayFloor() 的 srcNo 判）
   */
  isCurrentTowerPlotWall(w: Wall | null | undefined): boolean {
    if (!w) return false
    if (!Tower.active() || !this.district.towerWholeWorld) return true
    const d = (w.district && (w.district as any).def) as any
    if (!d || !d.floorNo) return true
    const curMeta = TowerTune.floorMeta(Tower.displayFloor())
    return !(curMeta && curMeta.srcNo != null && d.floorNo !== curMeta.srcNo)
  }

  /** 过图行走期间：打中本层目标地块的楼（有伤到）就算到了，结束过图 ≈ 第 403–409 行 finishTransitIfTargetHit */
  finishTransitIfTargetHit(w: Wall | null | undefined, nDestroyed: number, damaged?: number) {
    if (!(Tower.active() && Tower.inTransit())) return
    if ((nDestroyed || 0) <= 0 && (damaged || 0) <= 0) return
    if (w && !w.protected && this.isCurrentTowerPlotWall(w)) Tower.finishTransitOnAction()
  }

  /** 碰坏保留建筑：计数 + 提示（限频）≈ hurtProtected */
  hurtProtected(w: Wall, n: number) {
    if (!w.protected || n <= 0) return
    // 原版 2bf27d7：整图里别的地块的保留楼（protected 只给本层的设）不算
    if (Tower.active() && this.district.towerWholeWorld && !this.isCurrentTowerPlotWall(w)) return
    Contract.onProtectedDamage(n)
    if (this.protectedToastTimer <= 0 && Contract.working()) {
      const pen = Contract.def ? (Contract.def.penalty || 0) : 0
      // 原版 2bf27d7：爬塔从塔钱包扣（Tower.OnProtectedHurt 自己提示「保留楼勿碰！」）
      if (Tower.active()) Tower.onProtectedHurt(n, pen)
      else this.hud.showToast(`碰坏扣${pen}金币`, WARN, 1.8)
      this.protectedToastTimer = 2.5
    }
  }

  /** 被打掉的格子里有保险箱：掉现金 ≈ lootSafes */
  lootSafes(w: Wall, cells: WallCellRef[]) {
    let n = 0, fresh = 0, lx = 0.0, ly = 0.0, lz = 0.0
    const R = this.random
    for (const c of cells) {
      if (c.mat !== 'safe') continue
      n++
      const p = w.cellCenter(c.x, c.y, c.z)
      lx = p.x; ly = p.y; lz = p.z
      let isFresh = true
      for (const s of this.safesOpened) {
        if (abs(s[0] - p.x) < 0.7 && abs(s[1] - p.y) < 0.7 && abs(s[2] - p.z) < 0.7) { isFresh = false; break }
      }
      if (isFresh) {
        this.safesOpened.push([p.x, p.y, p.z])
        fresh++
        this.hud.showToast('保险箱撬开了！', GOLD, 2.0)
        this.sfx('coin_ding', { minGap: 0.05 })
      }
      for (let k = 0; k < 2; k++) Debris.spawnCoin(p.x, p.y, p.z, (R() - 0.5) * 3, 2 + R() * 2, (R() - 0.5) * 3)
    }
    if (n === 0 && fresh === 0) return
    const amount = Flow.onSafeCells(n, fresh, this.propCash)
    if (amount > 0) this.hud.float(v(lx, ly + 0.4, lz), '现金 +' + formatNum(amount), GOLD, 24)
  }

  /** 打碎的格子变成碎渣：少量时逐格飞溅，大片时成堆落下 ≈ scatter */
  scatter(w: Wall, cells: WallCellRef[], nx: number, ny: number, nz: number, power01: number, valueMul: number) {
    const n = cells.length
    if (n === 0) return
    this.district.touch(w as unknown as DistrictWall)
    const R = this.random
    if (n > 28) {
      Debris.collapse(w, cells, valueMul)
      for (let k = 0; k < 10; k++) {
        const c = cells[floor(R() * n)]
        const p = w.cellCenter(c.x, c.y, c.z)
        Debris.spawnChip(p.x, p.y, p.z, nx * 5 + (R() - 0.5) * 5, 2 + R() * 4, nz * 5 + (R() - 0.5) * 5,
          0.06 + R() * 0.05, c.mat, c.tone, false)
      }
    } else {
      for (const c of cells) Debris.breakCell(w, c, nx, ny, nz, power01, valueMul)
    }
  }

  // ================================================================== 结构结算（≈ 第 389–475 行）
  /** 主楼拆平（剩余很少）：残渣全部塌落 ≈ onMainCleared */
  onMainCleared(w: Wall) {
    w.cleared = true
    const rest = w.crumbleAll()
    Debris.collapse(w, rest, 1.0)
    Flow.noteCells(rest.length * w.vol)
    this.sfx('collapse_big', { minGap: 0.2 })
    this.player.addTrauma(0.4)
    this.vibrate('heavy')
    if (Contract.working()) {
      // 原版 2bf27d7：爬塔「墙体全坍塌！」（通关卡已经弹出来时不提示）
      const towerOn = Tower.active()
      if (!towerOn || !this.isModal()) this.hud.showToast(towerOn ? '墙体全坍塌！' : '拆平了！快清运', GOLD, 3.0)
    } else if (Contract.state !== 'brief') {
      this.hud.showToast('拆平了！5秒后重盖', WHITE, 3.0)
      this.freeRebuildWait = 5.0
    }
  }

  /**
   * 爬塔拆平过关（和合同「拆平了」同口径）≈ 原版 2bf27d7 main.lua 第 528–550 行 crumbleTowerRest：到线（96%）时把本层主楼剩下的残渣
   * 全部塌落，进度拉满 100%。单栋层走 onMainCleared；多栋地块层（M3）逐栋塌，音效 / 震屏 / 提示只来一次
   */
  crumbleTowerRest() {
    const def = Contract.def
    if (def && def.level) {
      // 原版 2bf27d7 第 532 行 District.PlotSlots(def.level)：整图里只塌本层那块地的主楼
      const targets = crumbleRestTargets(this.district.plotSlots(def.level).map(s => ({ wall: s.wall as unknown as Wall | null, def: s.def })))
      for (const w of targets) {
        w.cleared = true
        const rest = w.crumbleAll()
        Debris.collapse(w, rest, 1.0)
        Flow.noteCells(rest.length * w.vol)
      }
      if (targets.length > 0) {
        this.sfx('collapse_big', { minGap: 0.2 })
        this.player.addTrauma(0.4)
        this.vibrate('heavy')
      }
    } else {
      const m = this.site.main
      if (m && !m.cleared && m.solid > 0) this.onMainCleared(m)
    }
  }

  /** 高塔（水塔）：支架某一层砸掉一半以上 → 从这一层起整体朝缺口一侧倒下 ≈ tryTopple */
  tryTopple(w: Wall): boolean {
    const tp = this.site.def && this.site.def.topple
    if (!tp || this.toppleDone) return false
    for (let y = tp.minY; y <= tp.maxY; y++) {
      const ls = w.layerStats(y)
      const n = ls.n
      const baseN = (tp.layerBase && tp.layerBase[y]) || tp.ringCells
      if (baseN > 0 && n < baseN * tp.ratio) {
        this.toppleDone = true
        const cells = w.takeAbove(y)
        if (cells.length === 0) return true
        Flow.noteCells(cells.length * w.vol)
        let dx = tp.axisX - ls.cx, dz = tp.axisZ - ls.cz
        const len = sqrt(dx * dx + dz * dz)
        if (n === 0 || len < 0.35) {
          Collapse.spawn(w, cells, 1.0)
          Contract.onToppled('down')
          this.hud.showToast('水塔原地塌了', WARN, 2.6)
        } else {
          // 接近正方向时吸附过去（玩家砸的切口不可能完全对称）
          let ang = atan2(dx / len, dz / len) * DEG
          const snap = floor(ang / 90 + 0.5) * 90
          if (abs(ang - snap) < 15) ang = snap
          dx = sin(ang / DEG); dz = cos(ang / DEG)
          const rad = tp.radius ?? 4
          const pivot = v(w.ox + (tp.axisX + dx * rad) * w.cell, w.oy + y * w.cell, w.oz + (tp.axisZ + dz * rad) * w.cell)
          Collapse.topple(w, cells, pivot, { x: dx, z: dz }, 1.0)
          this.hud.showToast('水塔开始倾倒了！', GOLD, 2.6)
          this.slowmo = max(this.slowmo, 0.5)
          this.player.addTrauma(0.3)
        }
        return true
      }
    }
    return false
  }

  /** 打掉格子之后：倾倒判定 → 支撑力 → 塌落；返回塌落格子 ≈ settleStructure */
  settleStructure(w: Wall): WallCellRef[] {
    if (Tower.active()) return this.arsenal.settleStructure(w) // 原版 2bf27d7 第 634–709 行：爬塔统一进超武分帧队列
    if (w === this.site.main && this.tryTopple(w)) {
      if (!w.cleared && w.solid <= w.total * CFG.ClearThreshold) this.onMainCleared(w)
      return []
    }
    const fallen = w.solveSupport()
    if (fallen.length > 0) {
      Training.noteFall(w.name, fallen.length)
      Collapse.spawn(w, fallen, 1.0)
      Flow.noteCells(fallen.length * w.vol)
      Flow.noteCollapse(fallen.length)
      this.hurtProtected(w, fallen.length)
    }
    if (w === this.site.main && !w.cleared && w.solid <= w.total * CFG.ClearThreshold) this.onMainCleared(w)
    // 跨楼支撑：这栋塌了 / 被砸了，挂在它上面的连廊、桥面、塔楼跟着重算（只往下一层，防止来回递归）
    if (fallen.length > 0 || w.attachChanged) {
      for (const dep of this.district.dependentsOf(w as unknown as DistrictWall) as unknown as Wall[]) {
        if (dep !== w && !dep._settling) {
          dep._settling = true
          this.settleStructure(dep)
          dep._settling = false
        }
      }
    }
    return fallen
  }

  // ================================================================== 炸药（≈ 第 477–643 行）
  dynamiteDef(): ToolDef {
    return State.toolDef('dynamite') || CFG.Tools[CFG.Tools.length - 1]
  }

  /** 点火时按包扣炸药钱 ≈ payCharges */
  payCharges(): string | null {
    return Flow.payCharges(this.blast.count())
  }

  /** ≈ detonate */
  detonate() {
    if (this.blast.count() === 0 || this.blast.armed()) return
    const costText = this.payCharges()
    if (costText === null) return
    const fuse = this.dynamiteDef().fuse
    // 分段起爆单：点火时按贴的位置和编组判顺序（错了少一星，不判违约）
    if (Contract.working() && Contract.special() === 'sequence' && this.seqTargets.length > 0) {
      const [ok, why] = sequenceCheck(this.seqTargets, this.blast.charges())
      if (ok) {
        Contract.seqDone = true // 原版 2bf27d7（爬塔判层用）
      } else {
        Contract.seqWrong = true
        this.log('[Sequence] 顺序不对：' + why)
      }
      this.hud.showToast(`${ok ? '顺序对了！' : '顺序错了！'}${floor(fuse + 0.5)}秒起爆`, ok ? GOLD : WARN, 3.0)
      this.blast.arm(fuse)
      return
    }
    this.blast.arm(fuse)
    this.hud.showToast('点火！快退开', WARN, 2.5)
  }

  /** 炸药换下一组（G / 顶栏「编组」）≈ cycleGroup */
  cycleGroup() {
    const g = this.blast.cycleGroup()
    this.hud.showToast(`下面贴第${g}组`, WHITE, 1.6)
  }

  /** 承重：这一格上面压着几层 ≈ loadStoreys */
  loadStoreys(w: Wall, x: number, y: number, z: number): number {
    const sp = Contract.special()
    if (w.protected || sp === 'topple' || sp === 'blast' || !w.skin) return 0
    const L = CFG.Load
    const s = w.loadAbove(x, y, z) / (L.storeyCells / w.cs) // 一层的格数随格子尺寸换算
    // 原版 2bf27d7：爬塔「重压」词缀承重 +1 层
    const extra = Tower.active() && Tower.hasAffix('heavy_load') ? 1.0 : 0.0
    if (s < L.minStoreys && extra === 0) return 0
    // 没楼梯上不去的楼：只稍微硬一点，不要求换工具（不然玩家卡死）
    if (!w.hasStairs) return min(1.4 + extra, s + extra)
    return min(L.maxStoreys + extra, s + extra)
  }

  /** 当前合同 / 模式是否允许使用并展示炸药 ≈ blastAllowed */
  blastAllowed(): boolean { return Flow.blastAllowed() }

  /**
   * 承重带来的伤害倍率与工具档位折扣 ≈ loadPenalty。
   * 原版 4b7df89 加强底层：重型机械 / 神装（loadCap）减伤改按 Config.Load.vehiclePer / vehicleFloor（封顶 40%；原来写死 0.12 / 0.70）
   */
  loadPenalty(storeys: number, tool: ToolDef | null): [number, number] {
    if (storeys <= 0) return [1.0, 0]
    // 限时道具「无视承重」：手持工具不吃承重减伤、不降档（载具照旧）
    if (Buffs.ignoreLoad() && !(tool && tool.vehicle)) return [1.0, 0]
    const L = CFG.Load
    let mul: number, drop: number
    if (tool && (tool.vehicle || tool.loadCap)) { mul = max(L.vehicleFloor, 1.0 / (1.0 + L.vehiclePer * storeys)); drop = 0 }
    else { mul = 1.0 / (1.0 + L.perStorey * storeys); drop = storeys >= L.bumpStoreys ? 1 : 0 }
    if (Tower.active()) mul = Tower.applyLoadBuster(mul) // 原版 2bf27d7：爬塔「承重克星」技能 + 三选一
    return [mul, drop]
  }

  /** 工具实际硬度档（爬塔：破城巨锤 1 段 5、2/3 段 6）≈ 原版 2bf27d7 effectivePower */
  effectivePower(tool: ToolDef | null): number {
    if (!tool) return 1
    if (Tower.active()) return Tower.effectivePower(tool)
    return tool.power ?? 1
  }

  /** ≈ placeCharge */
  placeCharge(tool: ToolDef) {
    // 爆破许可：只有定向爆破 / 分段起爆合同和自由拆能用炸药
    if (!this.blastAllowed()) {
      if (this.hardToastTimer <= 0) {
        this.hud.showToast('这单不能用炸药', WARN, 2.2)
        this.hardToastTimer = 2.5
      }
      return
    }
    if (this.blast.armed()) {
      this.hud.showToast('已经点火了！快退开', WARN, 1.2)
      return
    }
    const r = this.aimRay(tool.range)
    if (!r.wall) {
      this.hud.showToast('对准墙柱再贴', WARN, 1.2)
      return
    }
    const price = Upkeep.packPrice()
    if (!Flow.canPlaceCharge(this.blast.count() + 1)) return
    const eye = this.eye(), dir = this.aimDir()
    const pos = v(eye.x + dir.x * r.t, eye.y + dir.y * r.t, eye.z + dir.z * r.t)
    if (this.blast.place(pos, v(r.nx, r.ny, r.nz), tool.maxCharges)) {
      const grp = Contract.special() === 'sequence' ? `第${this.blast.group}组 ` : ''
      this.hud.showToast(`${grp}已贴${this.blast.count()}包`, WHITE, 1.4)
      this.player.kickPitchBy(0.4)
    } else {
      this.hud.showToast(`最多${tool.maxCharges}包，先引爆`, WARN, 1.4)
    }
  }

  /** ≈ onExplode */
  onExplode(x: number, y: number, z: number, nx: number, _ny: number, nz: number) {
    const def = this.dynamiteDef()
    // 原版 2bf27d7：爬塔炸药伤害 × 楼层耐久（impactScale）× 防爆词缀，半径 × 三选一爆破范围
    const towerOn = Tower.active()
    const inTransit = towerOn && Tower.inTransit()
    const blastDmg = def.blastDamage * (towerOn ? Tower.impactScale() * Tower.explosiveMul() : 1.0)
    const blastRad = def.blastRadius * (towerOn ? Tower.radiusMul() : 1.0)
    this.district.wake(x, z, blastRad + 3.0)
    for (const w of this.walls.slice()) {
      // 原版 2bf27d7：整图过图途中只伤得到本层目标地块的楼；打中本层就算到了（结束过图）
      if (inTransit && !this.isCurrentTowerPlotWall(w)) continue
      const r = w.applyDamage(x, y, z, blastRad, blastDmg, 6, null, null, null, null)
      this.finishTransitIfTargetHit(w, r.destroyed.length, r.damaged)
      if (r.destroyed.length > 0) {
        this.scatter(w, r.destroyed, nx, 0.6, nz, 1.0, 1.0)
        this.lootSafes(w, r.destroyed)
        Flow.noteCells(r.destroyed.length * w.vol)
        this.hurtProtected(w, r.destroyed.length)
        this.blastDirty.add(w)
      }
    }
    propsDamageSphere(x, y, z, blastRad * 1.8, 30, 6)
    const d = sqrt((x - this.player.x) ** 2 + (z - this.player.z) ** 2)
    this.player.addTrauma(max(0.15, 0.95 - d / 18))
    if (d < 18) this.vibrate(d < 8 ? 'heavy' : 'medium')
    this.player.kickFov(6)
    this.hitstop = max(this.hitstop, 0.06)
    if (d < 3.2 && !this.player.stunned()) {
      this.player.stunFor(CFG.Collapse.stunTime * State.stunMul())
      Flow.noteStun()
      this.hud.showToast('离炸点太近！', WARN, 2.0)
    }
  }

  /** ≈ onBlastFinished */
  onBlastFinished(n: number) {
    for (const w of this.blastDirty) this.settleStructure(w)
    this.blastDirty.clear()
    this.blasted = true
    Flow.noteBlast(n) // 含 Training.Note("blast")
    this.site.hideChargeMarks()
    this.slowmo = max(this.slowmo, 0.8)
    this.hud.float(this.aheadPos(6), `${n} 包齐爆！`, GOLD, 30)
    this.checkAchievements()
  }

  // ================================================================== 街边道具（≈ 第 645–669 行）
  /** ≈ onPropBreak（箱子先交给 Crates.open） */
  onPropBreak(p: PropInst, coins: number, pos: Vec3) {
    if (p.def.crate) {
      const c = this.crateByProp.get(p)
      if (c) {
        this.crateByProp.delete(p)
        Crates.open(c, this.playerHit, { minx: p.minx, maxx: p.maxx, miny: p.miny, minz: p.minz, maxz: p.maxz })
      }
      return // 楼内开箱：箱子自己发奖
    }
    const label = p.def.label || '砸坏'
    const got = Flow.onPropBreak(coins, this.propCash)
    if (!this.propCash) {
      // 这单以前接过 / 首页背景楼：道具只出碎件，不给现金（方案 1.3）
      this.hud.float(pos, `${label} · 碎件`, WHITE, p.def.car ? 22 : 18)
      this.player.addTrauma(p.def.car ? 0.25 : 0.1)
      return
    }
    this.hud.float(pos, `${label} +${formatNum(got)}`, GOLD, p.def.car ? 26 : 20)
    this.player.addTrauma(p.def.car ? 0.25 : 0.1)
    if (p.def.car && this.propToastT <= 0) {
      this.hud.showToast('车砸了！碎件能卖', GOLD, 2.0)
      this.propToastT = 6.0
    }
  }

  // ================================================================== 命中结算（≈ 第 676–992 行）
  /** 电费 / 油费：打到东西才扣；付不起就这一下白挥 ≈ payUpkeep */
  payUpkeep(tool: ToolDef, pos: Vec3 | null): boolean {
    return Flow.payUpkeep(tool, pos)
  }

  /** 飞行弹道通用墙体射线（火箭弹与奇点坍缩弹）≈ projectileRay */
  projectileRay(origin: V3T, dir: V3T, dist: number): { t: number; normal?: V3T } | null {
    let bestT: number | null = null
    let bestN: V3T | undefined
    const o = v(origin[0], origin[1], origin[2]), d = v(dir[0], dir[1], dir[2])
    for (const w of this.walls) {
      const h = w.raycast(o, d, dist)
      if (h && (bestT === null || h.t < bestT)) { bestT = h.t; bestN = [h.nx, h.ny, h.nz] }
    }
    return bestT === null ? null : { t: bestT, normal: bestN }
  }

  /** ≈ GameDebug.lastHit / lastRadial（1.0.30 f04a5db / 6aeb039 大体素缩放调试记录） */
  lastHit: { id: string; towerOn: boolean; cell: number; cs: number; rawR: number; effR: number; inset: number; pierceLen?: number; pierceR?: number } | null = null
  lastRadial: { id: string | null; towerOn: boolean; rawR: number; maxEffR: number; gone: number } | null = null

  /** ≈ radialVoxelCell（原版 1.0.30 f04a5db）：爆心附近非保护活楼的最大格径 */
  private radialVoxelCell(pos: V3T, searchR?: number): [number, number] {
    let best = 0.25
    const sr = max(1.0, searchR ?? 2.0)
    const px = pos[0], py = pos[1], pz = pos[2]
    for (const w of this.walls) {
      if (w && !w.protected && (w.solid || 0) > 0 && w.cell && w.cell > best) {
        const [wx0, wy0, wz0, wx1, wy1, wz1] = w.bounds()
        if (px + sr >= wx0 && px - sr <= wx1 && py + sr >= wy0 && py - sr <= wy1 && pz + sr >= wz0 && pz - sr <= wz1) {
          best = w.cell
        }
      }
    }
    return [best, max(1.0, best / 0.25)]
  }

  /**
   * 范围爆破伤害（火箭弹 / 奇点坍缩弹 / 巨锤冲击波 / 震裂区共享）≈ applyRadialDemolish（原版 1a36961 第 1044–1105 行）。
   * 爬塔（tool 给了时）：爆炸类武器吃「防爆」词缀 ×0.6；按目标楼格径放宽打击半径（ad_rocket 另按 cs 补破甲）；每栋按爆心所在格算承重减伤 / 降档。
   * 爬塔把要结算的楼丢进超武分帧队列（ars_.queueTowerSettle，M4a 起），合同照旧 pendingSettle（下一拍结算）。
   */
  applyRadialDemolish(pos: V3T, normal: V3T, radius: number, damage: number, power: number, isUltimate: boolean, tool?: ToolDef | null) {
    const towerOn = Tower.active()
    const inTransit = towerOn && Tower.inTransit()
    const isExp = !tool || (tool as any).mode === 'rocket' || (tool as any).explosive === true || EXPLOSIVE_TOOLS[tool.id] === true
    const effDmg = damage * ((towerOn && isExp) ? Tower.explosiveMul() : 1.0)
    const r0 = radius || 1.0
    const wakeR = (towerOn ? r0 * 2.2 : r0) + 4.0
    this.district.wake(pos[0], pos[2], wakeR)
    let totalGone = 0
    const isLargeBlast = r0 > 3.0
    let maxWallR = r0
    for (const w of this.walls.slice()) {
      if (inTransit && !this.isCurrentTowerPlotWall(w)) continue // 原版 2bf27d7 第 1007 行
      let dmg = effDmg, pw = power
      const isRocketCoarse = towerOn && !!tool && tool.id === 'ad_rocket' && !w.protected && (w.cell || 0.25) > 0.251
      let wR: number, wCs: number
      if (isRocketCoarse) {
        [wR, wCs] = towerVoxelScale(towerOn, w, r0, 2.0, 0.72, 2.5)
        // 大体素墙体自带 cs^0.5 耐久放大且无 hitX 中心补偿，慢速单发火箭按 cs 补偿破甲，避免一炮留一圈残血格
        dmg = dmg * min(2.8, wCs)
      } else {
        [wR] = towerVoxelScale(towerOn, w, r0, 1.75, isLargeBlast ? 0.30 : 0.45, isLargeBlast ? 1.8 : 2.2)
      }
      if (wR > maxWallR) maxWallR = wR
      if (tool && towerOn && !w.protected && w.overlapsAABB(pos[0] - wR, pos[1] - wR, pos[2] - wR, pos[0] + wR, pos[1] + wR, pos[2] + wR)) {
        const ix = min(max(floor((pos[0] - w.ox) / w.cell), 0), w.nx - 1)
        const iy = min(max(floor((pos[1] - w.oy) / w.cell), 0), w.ny - 1)
        const iz = min(max(floor((pos[2] - w.oz) / w.cell), 0), w.nz - 1)
        const [loadMul, pDrop] = this.loadPenalty(this.loadStoreys(w, ix, iy, iz), tool)
        dmg = dmg * loadMul
        pw = pw - pDrop
      }
      const r = w.applyDamage(pos[0], pos[1], pos[2], wR, dmg, pw, null, null, null, null)
      this.finishTransitIfTargetHit(w, r.destroyed.length, r.damaged)
      if (r.destroyed.length > 0) {
        totalGone += r.destroyed.length
        this.scatter(w, r.destroyed, normal[0], max(0.4, normal[1]), normal[2], isUltimate ? 1.3 : 1.0, 1.25)
        this.lootSafes(w, r.destroyed)
        Flow.noteCells(r.destroyed.length * w.vol)
        this.hurtProtected(w, r.destroyed.length)
        if (towerOn) this.arsenal.queueTowerSettle(w) // 原版 2bf27d7 第 1027 行：爬塔进超武分帧队列
        else this.pendingSettle.add(w)
      }
    }
    propsDamageSphere(pos[0], pos[1], pos[2], radius * 1.6, isUltimate ? 60 : 35, 6)
    this.lastRadial = { id: tool ? tool.id : null, towerOn, rawR: r0, maxEffR: maxWallR, gone: totalGone }
    if (towerOn && totalGone > 0) this.arsenal.recordCellsUsed(totalGone) // 第 1036 行：算进每帧 3000 格预算
    if (State.trialTool && State.tool === State.trialTool) {
      Crates.noteTrialCells(totalGone)
      Training.noteTrial(totalGone)
    }
    Flow.noteHit(totalGone)
    if (totalGone > 0) {
      this.combo = this.comboTimer > 0 ? this.combo + 1 : 1
      this.comboTimer = CFG.Combo.window
    }
    this.player.addTrauma(isUltimate ? 0.78 : 0.52)
    this.player.kickFov(isUltimate ? 8.0 : 4.5)
    if (isUltimate) {
      this.slowmo = max(this.slowmo, 0.28)
      // 奇点坍缩顺带把周围碎渣吸向玩家
      const eye = this.eye(), dir = this.aimDir()
      Debris.pullCone(eye.x, eye.y, eye.z, dir.x, dir.y, dir.z, 38.0, 8.0, 36.0, 50, () => this.canSuck())
    }
  }

  /** 手上武器的主动技能状态（原版 2bf27d7 skillStatus：带 skill 的武器才有；合同模式就是「超载蓝焰拆楼炮」的奇点炮） */
  skillStatus(): { name: string; icon: string; cd: number; cdMax: number } | null {
    const tool = this.tools.current() as ToolDef | null
    const sk = tool ? (tool as any).skill : null
    if (!tool || !sk) return null
    const cdMax = Tower.active() ? Tower.skillCooldown(tool) : (sk.cd ?? tool.ultimateCd ?? 10.0) // 原版 2bf27d7：爬塔按武器等级 / 调参 / 三选一
    return { name: sk.name, icon: sk.icon || 'tool_' + tool.id, cd: this.ultCd, cdMax }
  }

  /**
   * 大招冷却按武器分开记（≈ main.lua skillCds_ / ars_.cdKey 第 1387–1392 行）：爬塔里蓝焰炮记在 "tower:ad_plasma"（和合同那份分开），
   * 其余按武器 id（M4 的双模超级武器各一份）。原版 1c2e7b6（f0f143e）起这张表在本次启动里跨层 / 退塔 / 接单都保留，
   * 按真实时间一直走，只有爬塔里暂停菜单开着或正在看视频时冻结（第 5779–5788 行）
   */
  readonly skillCds = new Map<string, number>()
  skillCdKey(tool: ToolDef | null): string | null {
    if (tool && tool.id === 'ad_plasma' && Tower.active()) return 'tower:ad_plasma'
    return tool ? tool.id : null
  }
  /**
   * ≈ ars_.clear(true)（进塔 / 换层 / 同图换层 / 接单 / 自由拆 / 开合同板 / 退塔）：清超武在途的队列 / 持续体和工具的出手冷却；
   * 原版 1c2e7b6（f0f143e）起大招冷却不再清（爬塔和合同的都跨层 / 退塔保留），只按当前手上的武器重读一次 ultCd
   */
  clearTowerSkillCds() {
    const cur = this.tools.current() as ToolDef | null
    const ck = this.skillCdKey(cur)
    this.ultCd = (ck && this.skillCds.get(ck)) || 0.0
    this.tools.resetTowerCooldowns()
    if (this.arsenal) this.arsenal.clear() // ars_.clear 的队列 / 预算 / 超武持续体部分
  }

  /**
   * 主动技能：神装「超载蓝焰拆楼炮」「奇点坍缩弹」≈ fireUltimate（原版 2bf27d7 第 2648–2705 行）：冷却按 tool.skill / 爬塔 Tower.SkillCooldown，
   * 伤害 × 爬塔伤害乘区 × 大招加成 × 暴击，半径 × 大招范围加成；爬塔蓝焰炮 Lv30 一次三发（±7°，每发 × 0.72）
   */
  fireUltimate() {
    const tool = this.tools.current() as ToolDef | null
    const sk = tool ? (tool as any).skill : null
    if (!tool || !sk) return
    const cdKey = this.skillCdKey(tool)
    const curCd = cdKey ? (this.skillCds.get(cdKey) ?? 0) : 0
    if (curCd > 0) {
      // 原版 1c2e7b6（f0f143e）：一分钟以上写 m:ss
      const c = ceil(curCd)
      this.hud.showToast(c >= 60 ? `冷却中 ${floor(c / 60)}:${String(c % 60).padStart(2, '0')}` : `充能中，还剩${c}秒`, WHITE, 1.2)
      return
    }
    const towerOn = Tower.active()
    const nextCd = towerOn ? Tower.skillCooldown(tool) : (sk.cd ?? tool.ultimateCd ?? 10.0)
    if (this.arsenal.fireSkill(tool, cdKey, nextCd)) return // 原版第 2659–2677 行：超级武器的大招（放成功才上冷却）
    if (cdKey) this.skillCds.set(cdKey, nextCd)
    this.ultCd = nextCd
    const eye = this.eye(), dir = this.aimDir()
    const start = this.muzzleWorldPos() ?? v(eye.x + dir.x * 0.5, eye.y + dir.y * 0.5, eye.z + dir.z * 0.5)
    this.sfx('whoosh', { gain: 1.0 })
    this.player.kickPitchBy(1.8)
    this.player.addTrauma(0.28)
    const [boostDmg, boostRadius] = State.ultBoost(tool)
    const dmgMul = towerOn ? State.damageMul() : 1.0
    const critMul = towerOn ? Tower.rollCrit()[0] : 1.0
    const ultDmg = (tool.ultDamage ?? 85.0) * dmgMul * boostDmg * Buffs.damageMul() * critMul
    const ultR = (tool.ultRadius ?? 4.6) * boostRadius
    const pow = this.effectivePower(tool)
    const lv = towerOn ? TowerSave.weaponLevel(tool.id) : 1
    const ray = (o: V3T, d: V3T, dist: number) => this.projectileRay(o, d, dist)
    if (tool.id === 'ad_plasma' && towerOn && lv >= 30) {
      for (const ang of [-7.0, 0.0, 7.0]) {
        this.adWeaponFx.launch('singularity', [start.x, start.y, start.z], rotateYawDir(dir, ang), 42.0, ray,
          (pos, nrm) => this.applyRadialDemolish(pos, nrm, ultR, ultDmg * 0.72, pow, true, tool))
      }
    } else {
      this.adWeaponFx.launch('singularity', [start.x, start.y, start.z], [dir.x, dir.y, dir.z], 42.0, ray,
        (pos, nrm) => this.applyRadialDemolish(pos, nrm, ultR, ultDmg, pow, true, tool))
    }
    this.hud.showToast('奇点坍缩弹发射！', GOLD, 1.4)
  }

  /** 工具挥到位 / 连续出手的一拍 ≈ onImpact */
  onImpact(tool: ToolDef, charge: number) {
    this.impacts++
    if (this.arsenal.onImpact(tool, charge)) return // 原版 2bf27d7 第 2711–2724 行：超级武器 W.Fire
    if (tool.mode === 'place') {
      this.placeCharge(tool)
      return
    }
    const R = this.random
    if (tool.projectile === 'rocket') {
      const eye = this.eye(), dir = this.aimDir()
      const start = this.muzzleWorldPos() ?? v(eye.x + dir.x * 0.5, eye.y + dir.y * 0.5, eye.z + dir.z * 0.5)
      this.sfx('whoosh', { gain: 1.0 })
      this.player.kickPitchBy(1.4)
      this.player.addTrauma(0.22)
      if (!this.payUpkeep(tool, start)) return
      // 原版 2bf27d7 第 2736–2762 行：半径 × 工具范围加成、爬塔掷暴击；爬塔 Lv10 双发（±2.2°）、Lv30 三发（±3.5°）、Lv20 落点再炸 3 个子爆点
      const [boostDmg, boostRadius] = State.toolBoost(tool)
      const towerOn = Tower.active()
      const critMul = towerOn ? Tower.rollCrit()[0] : 1.0
      const rocketDmg = tool.damage * State.damageMul() * boostDmg * Buffs.damageMul() * critMul
      const rocketR = (tool.radius ?? 2.4) * boostRadius
      const pow = this.effectivePower(tool)
      const lv = towerOn ? TowerSave.weaponLevel(tool.id) : 1
      let angles = [0.0]
      if (towerOn && lv >= 30) angles = [-3.5, 0.0, 3.5]
      else if (towerOn && lv >= 10) angles = [-2.2, 2.2]
      for (const ang of angles) {
        const rdir: V3T = ang === 0.0 ? [dir.x, dir.y, dir.z] : rotateYawDir(dir, ang)
        this.adWeaponFx.launch('rocket', [start.x, start.y, start.z], rdir, tool.range ?? 32.0,
          (o, d, dist) => this.projectileRay(o, d, dist),
          (pos, nrm) => {
            this.applyRadialDemolish(pos, nrm, rocketR, rocketDmg, pow, false, tool)
            if (towerOn && lv >= 20) {
              const [, subCs] = this.radialVoxelCell(pos, rocketR)
              const subOff = subCs > 1.01 ? (1.4 * min(2.0, 1.0 + 0.35 * (subCs - 1.0))) : 1.4
              const subFxR = subCs > 1.01 ? (rocketR * 0.45 * min(2.0, 1.0 + 0.45 * (subCs - 1.0))) : (rocketR * 0.45)
              for (let k = 1; k <= 3; k++) {
                const theta = (k - 1) * (Math.PI * 2 / 3)
                const sub: V3T = [pos[0] + cos(theta) * subOff, pos[1] + 0.15, pos[2] + sin(theta) * subOff]
                TowerFx.spawnSubExplosion(v(sub[0], sub[1], sub[2]), subFxR)
                this.applyRadialDemolish(sub, [0, 1, 0], rocketR * 0.55, rocketDmg * 0.42, pow, false, tool)
              }
            }
          })
      }
      return
    }
    if (tool.mode === 'suck') {
      if (!tool.autoCompress && State.bagFull()) {
        if (!this.bagFullWarned) {
          this.bagFullWarned = true
          this.hud.showToast('袋满了，去粉碎机', WARN, 1.8)
        }
        return
      }
      const eye = this.eye(), dir = this.aimDir()
      const [pullMul, rangeMul] = State.vacBoost(tool)
      const suckRange = (tool.range ?? 10.0) * rangeMul + (State.up.magnet || 0) * CFG.Player.magnetPerLevel
      const allowSuck = tool.autoCompress ? () => true : () => this.canSuck()
      const r = Debris.pullCone(eye.x, eye.y, eye.z, dir.x, dir.y, dir.z,
        suckRange, tool.coneRadius ?? 2.4, tool.pullSpeed ?? 18.0, floor((tool.maxPull ?? 16) * pullMul + 0.5), allowSuck)
      if (r.grabbed > 0 || r.active > 0) {
        const mz = this.muzzleWorldPos() ?? v(eye.x + dir.x * 0.6, eye.y + dir.y * 0.6, eye.z + dir.z * 0.6)
        if (!this.payUpkeep(tool, mz)) return
        if (tool.shake && tool.shake > 0) this.player.addTrauma(tool.shake)
      }
      return
    }
    const auto = tool.mode === 'auto'
    // 原版 2bf27d7：爬塔硬度档按破城巨锤段数、每一下掷暴击
    const toolPow = this.effectivePower(tool)
    const towerOn = Tower.active()
    let critMul = 1.0, isCrit = false
    if (towerOn) [critMul, isCrit] = Tower.rollCrit()
    const [boostDmg, boostRadius, boostRange] = State.toolBoost(tool)
    const hit = this.aimRay(tool.range + boostRange)
    const wall = hit.wall
    {
      const eye0 = this.eye(), dir0 = this.aimDir()
      const [prop, pt] = propsRaycast(eye0, dir0, tool.range + boostRange)
      if (prop && (!wall || pt < hit.t)) {
        const hp = v(eye0.x + dir0.x * pt, eye0.y + dir0.y * pt, eye0.z + dir0.z * pt)
        if (!this.payUpkeep(tool, hp)) return
        const chargeK0 = tool.charge ? charge : 0
        let dmg = tool.damage * State.damageMul() * (1 + ((tool.chargeDamageMul ?? 1) - 1) * chargeK0) * boostDmg * Buffs.damageMul() * critMul
        if (tool.vehicle) dmg *= 2
        this.playerHit = true // 玩家亲手砸开的箱子：金色箱当场弹领取窗、道具气泡落在箱子原地
        const [broke, weak] = propsDamage(prop, dmg, toolPow, dir0.x, dir0.z, tool.id)
        this.playerHit = false
        for (let k = 0; k < 4; k++) {
          Debris.spawnChip(hp.x, hp.y, hp.z, -dir0.x * 3 + (R() - 0.5) * 3, 1 + R() * 2, -dir0.z * 3 + (R() - 0.5) * 3,
            0.04, 'sheet', 1, weak || tool.sparks === true)
        }
        this.sfx('impact_metal', { gain: weak ? 0.5 : 0.8, minGap: auto ? 0.12 : 0.0 })
        if (!auto) {
          this.player.addTrauma(tool.shake * (broke ? 1.6 : 0.8))
          this.hitstop = max(this.hitstop, tool.hitstop * (broke ? 1.5 : 1.0))
          this.player.kickPitchBy(0.5)
        }
        if (weak && this.hardToastTimer <= 0) {
          this.hud.showToast(Crates.hardText(prop.def.crate) || '太硬了，换工具', WARN, 1.6)
          this.hardToastTimer = 2.5
        }
        return
      }
    }
    // 原版 2bf27d7 第 2830 行：整图过图途中砸到别的地块的楼 = 挥空
    if (!wall || (towerOn && Tower.inTransit() && !this.isCurrentTowerPlotWall(wall))) {
      if (!auto) {
        this.sfx('whoosh', { gain: 0.5 + charge * 0.5 })
        this.player.addTrauma(0.04)
      }
      return
    }
    const eye = this.eye(), dir = this.aimDir()
    const t = hit.t, nx = hit.nx, ny = hit.ny, nz = hit.nz
    const px = eye.x + dir.x * t, py = eye.y + dir.y * t, pz = eye.z + dir.z * t
    if (!this.payUpkeep(tool, v(px, py, pz))) return
    const chargeK = tool.charge ? charge : 0
    const rawRadius = tool.radius * (1 + ((tool.chargeRadiusMul ?? 1) - 1) * chargeK) * boostRadius
    const isPlasmaCoarse = towerOn && tool.id === 'ad_plasma' && !wall.protected && (wall.cell || 0.25) > 0.251
    let radius: number, hitCs: number
    if (isPlasmaCoarse) {
      [radius, hitCs] = towerVoxelScale(towerOn, wall, rawRadius, 2.0, 1.15, 2.8)
    } else {
      [radius, hitCs] = towerVoxelScale(towerOn, wall, rawRadius, 1.65, 0.55, 2.5)
    }
    const hitInset = 0.06 * hitCs
    this.lastHit = { id: tool.id, towerOn, cell: wall.cell || 0.25, cs: hitCs, rawR: rawRadius, effR: radius, inset: hitInset }
    const cx = px - nx * hitInset, cy = py - ny * hitInset, cz = pz - nz * hitInset
    let damage = tool.damage * State.damageMul() * (1 + ((tool.chargeDamageMul ?? 1) - 1) * chargeK) * boostDmg * Buffs.damageMul() * critMul
    if (isPlasmaCoarse) {
      damage = damage * min(2.4, 1.0 + 0.60 * (hitCs - 1.0))
    }
    // 承重层：上面压着几层就硬几倍，基础工具压得多还要降档；重型机械无视降档直接破承重
    const storeys = this.loadStoreys(wall, hit.x, hit.y, hit.z)
    const [loadMul, powerDrop] = this.loadPenalty(storeys, tool)
    damage *= loadMul

    const res = wall.applyDamage(cx, cy, cz, radius, damage, toolPow - powerDrop, hit.x, hit.y, hit.z, tool.bonus)
    const destroyed = res.destroyed, blocked = res.blocked, matKey = res.matKey
    let nDestroyed = destroyed.length
    this.finishTransitIfTargetHit(wall, nDestroyed, res.damaged)
    // 原版 2bf27d7：爬塔三选一「余震」：命中处再来一圈小范围伤害
    if (towerOn && !wall.protected && nDestroyed > 0) {
      const [ashR, ashRatio] = Tower.aftershockInfo()
      if (ashR > 0) {
        const ash = wall.applyDamage(px, py, pz, ashR, damage * ashRatio, toolPow - powerDrop, null, null, null, tool.bonus)
        for (const ac of ash.destroyed) destroyed.push(ac)
        nDestroyed = destroyed.length
      }
    }
    if (isCrit && (nDestroyed > 0 || res.damaged > 0) && !auto) this.hud.float(v(px, py + 0.35, pz), '暴击！', GOLD, 22)
    Training.noteHit(wall.name, nDestroyed, blocked, matKey)
    if (tool.vehicle) Training.noteVehicle(nDestroyed)
    const matDef = CFG.Materials[matKey]

    // 连击：有效命中才累加
    if (nDestroyed > 0 || (res.damaged > 0 && !blocked && !auto)) {
      this.combo = this.comboTimer > 0 ? this.combo + 1 : 1
      this.comboTimer = CFG.Combo.window
      Flow.noteCombo(this.combo)
    }
    const valueMul = 1.0 + min(this.combo * CFG.Combo.bonusPer, CFG.Combo.bonusMax)
    const power01 = min(1.0, 0.25 + chargeK * 0.75 + (tool.power - 1) * 0.12)

    this.scatter(wall, destroyed, nx, ny, nz, power01, valueMul)
    this.lootSafes(wall, destroyed)
    Flow.noteCells(nDestroyed * wall.vol)
    // 原版 1a36961 第 3068–3070 行：爬塔里普通命中打碎的格子也算进每帧 3000 格预算
    if (towerOn && nDestroyed > 0) this.arsenal.recordCellsUsed(nDestroyed)
    Flow.noteHit(nDestroyed)
    this.hurtProtected(wall, nDestroyed)
    if (State.isTrialTool(tool.id)) {
      Crates.noteTrialCells(nDestroyed)
      Training.noteTrial(nDestroyed)
    }

    // 1m 超频脉冲破壁钻：枪口蓝电脉冲闪光（爬塔 Lv10 / 20 / 30 强化）；破城巨锤：打击特效 + 每 3 锤冲击波 + Lv30 震裂区；
    // 5m 超载蓝焰：扫射同时顺带强吸附近碎渣
    if (tool.id === 'ad_pulse') {
      this.adWeaponFx.pulseFlash([px + nx * 0.08, py + ny * 0.08, pz + nz * 0.08])
      if (towerOn) this.towerPulseEvo(tool, wall, px, py, pz, nx, ny, nz, radius, rawRadius, hitCs, damage, loadMul, toolPow, powerDrop, power01, valueMul, boostRange, boostRadius, nDestroyed)
    } else if (tool.id === 'tower_hammer') {
      this.towerHammerImpact(tool, wall, px, py, pz, nx, ny, nz, radius, damage, chargeK, isCrit, matKey, toolPow, boostRadius)
    } else if (tool.autoSuck) {
      Debris.pullCone(eye.x, eye.y, eye.z, dir.x, dir.y, dir.z, 26.0, 5.2, 30.0, 32, () => this.canSuck())
    }
    // 粉尘与碎屑（连续工具减量）
    const tone = wall.tone(wall.index(hit.x, hit.y, hit.z))
    if (!auto || R() < 0.35) {
      Debris.spawnDust(px + nx * 0.1, py, pz + nz * 0.1, 0.5 + min(nDestroyed, 40) * 0.05 + chargeK * 0.8, matKey, nx * 0.8, 0.3, nz * 0.8)
    }
    let chips = blocked ? 5 : (2 + min(nDestroyed, 6))
    if (auto) chips = tool.sparks ? 7 : 2
    for (let k = 0; k < chips; k++) {
      const spark = blocked || tool.sparks === true
      Debris.spawnChip(px + nx * 0.05, py, pz + nz * 0.05,
        nx * (2 + R() * 3) + (R() - 0.5) * 3, 1 + R() * 3, nz * (2 + R() * 3) + (R() - 0.5) * 3,
        tool.sparks ? (0.04 + R() * 0.03) : (blocked ? 0.03 : (0.035 + R() * 0.04)), matKey, tone, spark)
    }

    // 失去支撑的部分整块塌下来 / 水塔倾倒
    let fallen: WallCellRef[] = []
    if (nDestroyed > 0) {
      if (towerOn) fallen = this.arsenal.meleeSettle(wall, auto) // 原版第 3023–3030 行：爬塔进分帧队列 / 被拦下时提示推迟
      else if (auto) this.pendingSettle.add(wall)
      else fallen = this.settleStructure(wall)
    }

    // 手感反馈
    if (blocked && nDestroyed === 0) {
      this.sfx('impact_metal', { gain: auto ? 0.3 : 0.6, minGap: auto ? 0.15 : 0.0 })
      if (!auto) {
        this.sfx(matDef.sfx, { gain: 0.35 })
        this.player.addTrauma(0.06)
        this.hitstop = max(this.hitstop, 0.02)
        this.tools.recoil()
      }
      this.weakTimer = 0.25
      if (this.hardToastTimer <= 0) {
        if (powerDrop > 0 && toolPow >= matDef.hardness) {
          this.hud.showToast('底墙太硬，前往上层！', WARN, 2.6)
        } else {
          const need = this.hardestNeeded(matKey)
          this.hud.showToast(`太硬，要${need.name}`, WARN, 1.8)
        }
        this.hardToastTimer = 2.5
      }
    } else if (auto) {
      this.sfx(matDef.sfx, { gain: 0.35, minGap: 0.1, pitch: 0.9 + R() * 0.2 })
      this.player.addTrauma(tool.shake + min(nDestroyed, 6) * 0.004)
      this.player.kickPitchBy(0.12)
    } else {
      this.sfx(matDef.sfx, { gain: 0.75 + chargeK * 0.3, pitch: 1.0 - chargeK * 0.2 })
      if (tool.id === 'fist') this.sfx('body_hit', { gain: 0.5 })
      if (tool.vehicle) this.sfx('rubble_fall', { gain: 0.6, minGap: 0.2 })
      this.player.addTrauma(tool.shake * (1 + chargeK * 1.2) + min(nDestroyed, 10) * 0.008)
      let hs = tool.hitstop * (1 + chargeK * 0.9)
      if (tool.id === 'tower_hammer') hs = min(0.06, max(0.03, 0.03 + chargeK * 0.03)) // main.lua 第 3259 行
      this.hitstop = max(this.hitstop, hs)
      this.player.kickPitchBy(0.6 + chargeK * 2.0)
      if (chargeK > 0.6 || tool.vehicle) this.player.kickFov(4 + chargeK * 3)
    }

    // 砸到承重层：提示从上往下拆（原版 0d4b045：每 60 秒最多一次）
    if (storeys >= 1 && this.loadTipT <= 0 && !(blocked && nDestroyed === 0)) {
      this.loadTipT = LOAD_TIP_GAP
      this.hud.showToast('底层难砸，上楼更快', WHITE, 3.0)
    }

    if (fallen.length >= CFG.Collapse.shakeMinCells) {
      const c = fallen[max(0, floor(fallen.length / 2) - 1)]
      const fp = wall.cellCenter(c.x, c.y, c.z)
      this.hud.float(fp, '要塌了！×' + fallen.length, WARN, 26)
      this.player.addTrauma(0.15)
      for (const cell of fallen) {
        const p2 = wall.cellCenter(cell.x, cell.y, cell.z)
        if (abs(p2.x - this.player.x) < 0.6 && abs(p2.z - this.player.z) < 0.6) {
          this.hud.showToast('头顶要塌了！快跑！', WARN, 1.5)
          break
        }
      }
    } else if (fallen.length > 0) {
      this.player.addTrauma(0.08)
    }
  }

  /**
   * 破城巨锤一锤砸实 ≈ main.lua 第 2961–3000 行（原版 2bf27d7）：打击特效（蓄满 ≥0.85 或暴击出双环 + 闪屏）、闷响 / 镜头前冲；
   * 爬塔里每 3 锤（Lv20 起每 2 锤）一圈落地冲击波（蓄满必出并重新数），冲击波伤害按「轻点一锤」× 1.15 × 段位冲击倍率；
   * 蓄力 ≥0.90 再加顿帧和塌方声；Lv30 冲击波 / 蓄满时落地留 3 秒震裂区，每 0.5 秒一跳（伤害 × 0.45）。
   */
  private towerHammerImpact(tool: ToolDef, wall: Wall, px: number, py: number, pz: number, nx: number, ny: number, nz: number,
    radius: number, damage: number, chargeK: number, isCrit: boolean, matKey: string, toolPow: number, boostRadius: number) {
    const R = this.random
    const fullCharge = chargeK >= 0.85
    TowerFx.spawnHammerImpact(v(px + nx * 0.08, py + ny * 0.08, pz + nz * 0.08), v(nx, ny, nz), radius, fullCharge || isCrit, matKey)
    // 每一锤都要「砸实」：低沉闷响 + 镜头前冲一下；蓄满再加一层爆响
    this.sfx('impact_concrete', { gain: fullCharge ? 1.0 : 0.8, pitch: fullCharge ? 0.62 : (0.74 + R() * 0.08) })
    this.player.addTrauma(fullCharge ? 0.30 : 0.12)
    this.player.kickFov(fullCharge ? 6.0 : 2.2)
    if (fullCharge) this.sfx('explosion', { gain: 0.55, pitch: 1.15, minGap: 0.05 })
    if (!Tower.active()) return
    let [shocked, , evo] = Tower.recordHammerHit()
    // 蓄满必出落地冲击波（并重新数 3 锤）
    if (fullCharge && !shocked) {
      shocked = true
      Tower.resetHammerHits()
    }
    const shockR = ((tool as any).shockBaseR ?? 2.0) * boostRadius * (evo ? evo.shockRadiusMul : 1.0)
    const [shockFxR] = towerVoxelScale(true, wall, shockR, 1.75, 0.45, 2.2)
    const shockMul = TowerTune.tune(tool.id, Tower.effectiveStarterStage()).shockMul
    if (shocked) {
      // 冲击波伤害固定按「轻点一锤」算（蓄满只保证出冲击波，不再叠蓄力倍率）
      const tapDamage = damage / (1 + ((tool.chargeDamageMul ?? 1) - 1) * chargeK)
      TowerFx.spawnShockwave(v(px, py, pz), shockFxR, v(nx, ny, nz))
      this.applyRadialDemolish([px, py, pz], [nx, ny, nz], shockR, tapDamage * 1.15 * shockMul, toolPow, false, tool)
      this.hitstop = max(this.hitstop, 0.045)
      this.player.addTrauma(0.36)
      this.sfx('explosion', { gain: 0.72, minGap: 0.05 })
      this.hammerShockwaves++
    }
    if (chargeK >= 0.90) {
      this.hitstop = max(this.hitstop, 0.055)
      this.sfx('collapse_big', { gain: 0.85, minGap: 0.05 })
    }
    if (evo && evo.hasQuakeZone && (shocked || chargeK >= 0.90)) {
      const qPow = toolPow, qDmg = damage * 0.45 * shockMul, qRawR = shockR
      this.hammerQuakes++
      TowerFx.spawnQuakeZone(v(px, py, pz), shockFxR, evo.quakeSec ?? 3.0, evo.quakeInterval ?? 0.5,
        (qx: number, qy: number, qz: number) => this.applyRadialDemolish([qx, qy, qz], [0, 1, 0], qRawR, qDmg, qPow, false, tool))
    }
  }

  /**
   * 超频脉冲破壁钻爬塔强化 ≈ main.lua 第 3085–3150 行（原版 1.0.30 f04a5db）：
   * Lv10 右侧 0.42×hitCs 米（封顶 1.2m）再打一束（伤害 × 0.65、半径按该墙缩放 × 0.85）；
   * Lv20 穿透 0.55×hitCs 米再打一下（× 0.85、半径大体素保底 1.35×cell）；
   * Lv30 打碎东西时命中点再来一道电弧 + 1.6 米范围爆（× 0.45）。原版这几下不开保险箱、不算保留楼误伤，照搬。
   */
  private towerPulseEvo(tool: ToolDef, wall: Wall, px: number, py: number, pz: number, nx: number, ny: number, nz: number,
    radius: number, rawRadius: number, hitCs: number, damage: number, loadMul: number, toolPow: number, powerDrop: number, power01: number, valueMul: number,
    boostRange: number, boostRadius: number, nDestroyed: number) {
    const R = this.random
    const eye = this.eye(), dir = this.aimDir()
    const plv = TowerSave.weaponLevel('ad_pulse')
    if (plv >= 10) {
      // 右 = (0,1,0) × 视线（原版 Vector3:CrossProduct，左手系）
      let rx = dir.z, rz = -dir.x
      const rl = sqrt(rx * rx + rz * rz)
      if (rl < 0.01) { rx = 1; rz = 0 } else { rx /= rl; rz /= rl }
      const parOff = hitCs > 1.01 ? min(1.20, 0.42 * hitCs) : 0.42
      const o2 = v(eye.x + rx * parOff, eye.y, eye.z + rz * parOff)
      let bestW2: Wall | null = null, bestT2 = Infinity
      let h2: { x: number; y: number; z: number; nx: number; ny: number; nz: number } | null = null
      for (const w of this.walls) {
        const h = w.raycast(o2, dir, tool.range + boostRange)
        if (h && h.t < bestT2) { bestW2 = w; bestT2 = h.t; h2 = h }
      }
      if (bestW2 && h2 && !(Tower.inTransit() && !this.isCurrentTowerPlotWall(bestW2))) { // 原版 2bf27d7 第 2917 行
        const p2x = o2.x + dir.x * bestT2, p2y = o2.y + dir.y * bestT2, p2z = o2.z + dir.z * bestT2
        this.adWeaponFx.pulseFlash([p2x + h2.nx * 0.08, p2y + h2.ny * 0.08, p2z + h2.nz * 0.08])
        const [lm2, pd2] = this.loadPenalty(this.loadStoreys(bestW2, h2.x, h2.y, h2.z), tool)
        const [effR2, cs2] = towerVoxelScale(true, bestW2, rawRadius, 1.65, 0.55, 2.5)
        const inset2 = 0.06 * cs2
        const r2 = bestW2.applyDamage(p2x - h2.nx * inset2, p2y - h2.ny * inset2, p2z - h2.nz * inset2, effR2 * 0.85,
          damage * 0.65 * lm2 / max(0.01, loadMul), toolPow - pd2, h2.x, h2.y, h2.z, tool.bonus)
        this.finishTransitIfTargetHit(bestW2, r2.destroyed.length, r2.damaged)
        if (r2.destroyed.length > 0) {
          this.scatter(bestW2, r2.destroyed, h2.nx, h2.ny, h2.nz, power01, valueMul)
          Flow.noteCells(r2.destroyed.length * bestW2.vol)
          // 原版 1a36961 第 3113–3117 行：爬塔（脉冲强化只在爬塔走）算进每帧预算、进分帧塌落队列
          this.arsenal.recordCellsUsed(r2.destroyed.length)
          this.arsenal.queueTowerSettle(bestW2)
        }
      }
    }
    if (plv >= 20) {
      const po = v(px + dir.x * (0.28 * hitCs), py + dir.y * (0.28 * hitCs), pz + dir.z * (0.28 * hitCs))
      const h = wall.raycast(po, dir, 0.55 * hitCs)
      if (h) {
        const pInset = 0.06 * hitCs
        const k = h.t + pInset
        const pierceR = hitCs > 1.01 ? max(radius * 0.6, 1.35 * wall.cell) : (rawRadius * 0.6)
        if (this.lastHit) {
          this.lastHit.pierceLen = 0.55 * hitCs
          this.lastHit.pierceR = pierceR
        }
        const r3 = wall.applyDamage(po.x + dir.x * k, po.y + dir.y * k, po.z + dir.z * k, pierceR, damage * 0.85, toolPow - powerDrop, h.x, h.y, h.z, tool.bonus)
        if (r3.destroyed.length > 0) {
          this.scatter(wall, r3.destroyed, nx, ny, nz, power01, valueMul)
          Flow.noteCells(r3.destroyed.length * wall.vol)
          // 原版 1a36961 第 3137–3141 行
          this.arsenal.recordCellsUsed(r3.destroyed.length)
          this.arsenal.queueTowerSettle(wall)
        }
      }
    }
    if (plv >= 30 && nDestroyed > 0) {
      const arcTo = v(px + (R() - 0.5) * 2.2, py + (R() - 0.5) * 1.4, pz + (R() - 0.5) * 2.2)
      TowerFx.spawnArc(v(px, py, pz), arcTo)
      this.applyRadialDemolish([px, py, pz], [nx, ny, nz], 1.6 * boostRadius, damage * 0.45, toolPow, false, tool)
    }
  }

  /** 巨锤冲击波 / 震裂区出过几次（≈ GameDebug.hammerShockwaves；测试用） */
  hammerShockwaves = 0
  hammerQuakes = 0

  /** ≈ onSwing（原版 2bf27d7：破城巨锤挥下去拉一道拖尾，蓄力 ≥0.85 是金色加粗那种） */
  onSwing(tool: ToolDef, charge?: number) {
    if (this.arsenal.onSwing(tool, charge)) return // 原版第 3090–3099 行：超级武器 W.Swing
    if (tool.charge || tool.vehicle) this.sfx('whoosh', { gain: 0.7 })
    if (tool.id === 'tower_hammer') TowerFx.spawnSwingTrail(this.eye(), this.aimDir(), (charge ?? 0) >= 0.85)
  }

  // ================================================================== 坍塌回调（≈ 第 999–1061 行）
  /** 塌下来的整块落地：砸坏落点附近的结构，按距离震屏 ≈ onChunkImpact */
  onChunkImpact(x: number, y: number, z: number, cells: number, speed: number, quota?: any) {
    this.district.wake(x, z, 4.0)
    // 第三章定向倒塌：大块落地时记一笔，落够 400 格就判——六成以上落进黄区算倒对了
    if (this.levelInfo && Contract.working() && Contract.special() === 'topple' && Contract.toppled === undefined && cells >= 6) {
      this.toppleAll += cells
      if (levelSiteInZone(x, z)) this.toppleIn += cells
      if (this.toppleAll >= 400) {
        const ok = this.toppleIn / this.toppleAll >= 0.6
        Contract.onToppled(ok ? 'zone' : 'miss')
        this.hud.showToast(ok ? '倒进黄色落区了！' : '倒偏了！', ok ? GOLD : WARN, 2.6)
      }
    }
    const p = this.player
    const dist = sqrt((x - p.x) ** 2 + (z - p.z) ** 2)
    const near = max(0.0, 1.0 - dist / 18.0)
    p.addTrauma(min(0.55, 0.08 + cells / 160) * near)
    if (cells >= 40 && near > 0.4) this.hitstop = max(this.hitstop, 0.04)
    const radius = min(1.3, 0.4 + sqrt(cells) * 0.07)
    // 原版 2bf27d7：爬塔塌落砸击 × 楼层耐久（impactScale，和 towerHpMul 同比例）
    const damage = (CFG.Collapse.crushBase + speed * CFG.Collapse.crushPerSpeed) * (Tower.active() ? Tower.impactScale() : 1.0)
    propsDamageSphere(x, y + 0.5, z, radius + 0.8, damage * 2 + cells * 0.3, 4)
    // 原版 2bf27d7 第 3159–3186 行：爬塔受每帧 3000 格预算与碎块自带来源配额约束，deferSettle 进分帧队列；合同照旧同步
    if (Tower.active()) this.arsenal.chunkImpact(x, y, z, radius, damage, quota)
    else for (const w of this.walls.slice()) {
      const r = w.applyDamage(x, y + 0.12, z, radius, damage, 3, null, null, null, null)
      this.finishTransitIfTargetHit(w, r.destroyed.length, r.damaged)
      if (r.destroyed.length > 0) {
        this.scatter(w, r.destroyed, 0, 1, 0, 0.4, 1.0)
        this.lootSafes(w, r.destroyed)
        Flow.noteCells(r.destroyed.length * w.vol)
        this.hurtProtected(w, r.destroyed.length)
        this.settleStructure(w)
      }
    }
    if (cells >= 60) {
      this.hud.float(v(x, y + 1.0, z), '轰塌！', GOLD, 28)
      // 小规模坍塌给一点慢动作；整栋楼一起塌时保持正常速度
      if (Collapse.count() < 16) this.slowmo = max(this.slowmo, 0.25)
    }
  }

  /** ≈ onPlayerHit */
  /** 被砸眩晕倍率（爬塔：危楼词缀 ×1.5）≈ 原版 2bf27d7 `V2.Tower.Active() and V2.Tower.StunMul() or State.StunMul()` */
  stunMul(): number {
    return Tower.active() ? Tower.stunMul() : State.stunMul()
  }

  onPlayerHit() {
    if (this.player.stunned()) return
    this.player.stunFor(CFG.Collapse.stunTime * this.stunMul())
    Flow.noteStun()
    this.sfx('body_hit', { gain: 0.9 })
    this.vibrate('medium')
    this.hud.showToast('被砸中，头晕了！', WARN, 2.2)
    this.combo = 0
  }

  /** 水塔倒地 ≈ onToppleLanded */
  onToppleLanded(lx: number, lz: number, _dx: number, _dz: number, _L: number) {
    const z = this.site.def && this.site.def.zone
    if (z && lx >= z.x0 && lx <= z.x1 && lz >= z.z0 && lz <= z.z1) {
      Contract.onToppled('zone')
      Flow.noteToppleZone()
      this.hud.showToast('漂亮！正中落区', GOOD, 3.0)
      this.hud.float(v(lx, 1.8, lz), '指哪倒哪！', GOLD, 30)
    } else {
      Contract.onToppled('miss')
      this.hud.showToast('水塔倒偏了', WARN, 2.6)
    }
    this.player.addTrauma(0.6)
    this.slowmo = max(this.slowmo, 0.4)
    this.checkAchievements()
  }

  // ================================================================== 经济回调（≈ 第 1063–1085 行）
  /** 渣土袋还装得下 ≈ canSuck */
  canSuck(): boolean {
    return State.bag.count + Debris.suckCount < State.bagCap()
  }

  /** ≈ onCollect */
  onCollect(value: number, mat: string, cells: number) {
    const tool = this.tools.current() as ToolDef | null
    const r = Flow.onCollect(value, mat, cells, tool)
    this.sfx('pickup_pop', { minGap: 0.045 })
    if (r === 'compressed') return
    if (State.bagFull() && !this.bagFullWarned) {
      this.bagFullWarned = true
      this.hud.showToast('袋满了，去粉碎机', WARN, 2.2)
    }
  }

  /** 换车 / 下车时站的地方够不够大 ≈ roomForVehicle */
  roomForVehicle(): boolean {
    const r = CFG.Player.vehicleRadius
    const p = this.player
    for (const w of this.walls) {
      if (w.overlapsAABB(p.x - r, 0.1, p.z - r, p.x + r, 2.0, p.z + r)) return false
    }
    return true
  }

  /** 换工具 ≈ equip */
  equip(id: string) {
    const def = State.toolDef(id)
    if (!def) return
    if (Tower.active()) {
      // 原版 2bf27d7 equip 爬塔分支：只认 Tower.CanEquip（拥有 / 本层试用），不买、不提示
      if (def.blastOnly) {
        if (!this.blastAllowed()) return
      } else if (!Tower.canEquip(id)) {
        return
      }
      if (def.vehicle && !this.player.vehicle && !this.roomForVehicle()) {
        this.hud.showToast('太窄，先去空地', WARN, 1.8)
        return
      }
      if (State.tool !== id) this.prevTool = State.tool
      State.tool = id
      State.touchTool(id)
      Tower.onToolEquipped(id)
      this.tools.equip(id)
      this.player.setVehicle(def.vehicle === true)
      this.sfx('ui_click')
      return
    }
    if (def.blastOnly) {
      if (!this.blastAllowed()) return
    } else if (!State.hasTool(id)) {
      // 没有的工具：本段卖的才买（钱够直接买下换上，钱不够弹「金币不够」；第 4 档神装没试用过时不露面）
      if (State.toolVisible(id)) this.tryBuyFromBar(id)
      return
    }
    if (def.vehicle && !this.player.vehicle && !this.roomForVehicle()) {
      this.hud.showToast('太窄，先去空地', WARN, 1.8)
      return
    }
    if (State.tool !== id) this.prevTool = State.tool
    State.tool = id
    State.touchTool(id)
    State.dirty = true
    this.tools.equip(id)
    this.player.setVehicle(def.vehicle === true)
    this.sfx('ui_click')
    // 文案照原版 bbb1d77（≤10 字）
    if (def.vehicle) {
      this.hud.showToast(`开上${def.name}！`, WHITE, 2.2)
    } else if (def.mode === 'place') {
      this.hud.showToast('对准柱子贴炸药', WHITE, 2.2)
    } else if (def.mode === 'suck') {
      this.hud.showToast(`按住吸渣，射程${floor((def.range ?? 0) + 0.5)}米`, WHITE, 2.2)
    } else if ((def.grade || 1) >= 4) {
      this.hud.showToast(`${State.isTrialTool(id) ? '试用' : '神装'}${def.name}`, GOLD, 2.2)
    }
  }

  /** 买到以后（工具栏直接买 / 「金币不够」里看广告补齐差价）：换上 ≈ afterBarBuy 的场景那一半（规则那一半在 Flow.afterBarBuy） */
  afterBarBuyEquip(id: string) {
    // 买下时 State.tool 已经指向新工具；按手上实际拿的那把还原再走 equip：记住上一把、车辆要空地、换模型和提示
    const cur = this.tools.current()
    if (cur && cur.id !== id) State.tool = cur.id
    this.equip(id)
  }

  /** 工具栏点没买的工具 / 按它的数字键：钱够直接买下并换上，钱不够弹「金币不够」≈ tryBuyFromBar */
  tryBuyFromBar(id: string): boolean {
    const r = Flow.tryBuyFromBar(id)
    if (r === 'bought') return true // 换上在 Flow.afterBarBuy 里（onBarBought）
    // short = 金币不够；freeOffer = 这件能看视频直接拥有（原版 7dfc5a9：先弹「获取工具」，看视频还是花钱玩家自己选）
    if (r === 'short' || r === 'freeOffer') this.openShort(id)
    return false
  }

  /** 循环音效：电锤 / 风镐 / 切割机 / 吸渣器按住时响，重型机械一直怠速 ≈ updateLoops */
  updateLoops() {
    const tool = this.tools.current() as ToolDef | null
    let want: string | null = null
    if (tool) {
      if ((tool.mode === 'auto' || tool.mode === 'suck') && this.tools.isFiring()) want = tool.loop || null
      else if (tool.vehicle) want = 'engine_loop'
    }
    if (want !== this.loopName) {
      if (this.loopHandle) {
        try { this.loopHandle.stop(0.12) } catch { /* 停不了也不影响 */ }
      }
      this.loopHandle = want && this.deps.sfx ? this.deps.sfx.loop(want, want === 'engine_loop' ? 0.35 : 0.6) : null
      this.loopName = want
    }
  }

  // ================================================================== 起点 / 脱困（≈ 第 1196–1260 行）
  /** 把玩家放回本单起点，面朝主楼 ≈ placeAtStart */
  placeAtStart(main: Wall | null) {
    if (Tower.active()) {
      // 原版 2bf27d7 第 3513–3518 行：爬塔用安全出生点（按 Tower.Floor() 的层取 srcNo，不是 DisplayFloor，见 PLAN §6）
      const meta = TowerTune.floorMeta(Tower.floor())
      this.placeTowerFloorStart(this.levelInfo, meta ? meta.srcNo ?? null : null, main)
      return
    }
    if (this.levelInfo) {
      this.player.teleport(this.levelInfo.start.x, this.levelInfo.start.z, 0)
      this.player.yaw = 0; this.player.pitch = 4.0
      return
    }
    this.player.teleport(PLAYER_START.x, PLAYER_START.z)
    main = main || this.site.main
    if (main) {
      const [x0, , z0, x1, , z1] = main.bounds()
      this.player.yaw = atan2((x0 + x1) * 0.5 - this.player.x, (z0 + z1) * 0.5 - this.player.z) * DEG
      this.player.pitch = main.ny * main.cell > 12 ? -6.0 : 4.0
    }
  }

  /** 脱困：淡出一下回到本单起点；渣土袋、工具、工期都不变 ≈ unstuck */
  unstuck(): boolean {
    if (this.unstuckCd > 0) {
      this.hud.showToast(`脱困冷却${ceil(this.unstuckCd)}秒`, WHITE, 1.2)
      return false
    }
    this.unstuckCd = 5.0
    this.stuckT = 0.0; this.embeddedT = 0.0
    this.unstuckCount++
    this.hud.fadeIn(0.35)
    this.placeAtStart(null)
    this.hud.flashUnstuck(0)
    this.hud.showToast('回到起点了', WHITE, 1.2)
    this.sfx('whoosh', { gain: 0.6 })
    return true
  }

  /** 卡住检测 ≈ updateStuck */
  updateStuck(dt: number, moving: boolean) {
    this.unstuckCd = max(0, this.unstuckCd - dt)
    this.stuckHintCd = max(0, this.stuckHintCd - dt)
    const p = this.player
    if (p.stunned()) { this.stuckT = 0.0; return }
    const a = this.stuckAnchor
    const dx = p.x - a[0], dz = p.z - a[1], dy = p.y - a[2]
    if (!moving || dx * dx + dz * dz + dy * dy > 0.36) {
      a[0] = p.x; a[1] = p.z; a[2] = p.y
      this.stuckT = 0.0
    } else {
      this.stuckT += dt
    }
    if (p.embedded()) this.embeddedT += dt; else this.embeddedT = 0.0
    if ((this.stuckT > 3.0 || this.embeddedT > 1.0) && this.stuckHintCd <= 0) {
      this.stuckHintCd = 20.0
      this.hud.flashUnstuck(4.0)
      this.hud.showToast(this.isMobile ? '卡住了？点脱困' : '卡住了？按R脱困', WARN, 3.0)
    }
  }

  // ================================================================== 合同流程（≈ 第 1262–1648 行）
  /** 收回本单试用武器（结算、放弃、换单时）≈ reclaimTrial */
  reclaimTrial() {
    const id = State.trialTool
    const t = Flow.reclaimTrial(() => this.roomForVehicle())
    this.syncToolToState()
    if (id && this.prevTool === id) this.prevTool = null
    return t
  }

  /** 手里的模型 / 车跟 State.tool 对齐（规则层改了 State.tool 之后） */
  private syncToolToState() {
    const cur = this.tools.current()
    if (!cur || cur.id !== State.tool) {
      const fd = State.toolDef(State.tool)
      this.tools.equip(State.tool)
      this.player.setVehicle(!!(fd && fd.vehicle))
    }
  }

  /** 接单 ≈ startContract(id, resuming)：resuming = 接着中途存档干（不卖袋子、不弹合同书） */
  startContract(id: string, resuming = false) {
    const def = CONTRACTS[id]
    if (!def) return
    const training = def.special === 'training'
    if (!resuming) this.noteAbandon(Contract.def && Contract.def.id === id ? 'restart' : 'switch')
    this.resumeTimer = 0.0
    if (resuming) {
      // 接着中途存档干：没有合同书，直接把首页、合同板这些收起来
      this.suppressBoardClose = true
      this.popups.close('board')
      this.suppressBoardClose = false
      this.popups.close('home')
      this.popups.close('pause')
    }
    this.popups.close('result')
    this.popups.close('overtime')
    this.adWeaponFx.clear()
    this.clearTowerSkillCds() // ≈ ars_.clear(true)：爬塔大招 / 出手冷却清掉，合同那份留着
    this.tools.resetContractCooldown() // 原版 2bf27d7 startContract
    if (this.popups.isOpen('shop')) this.popups.close('shop')
    // 规则那一半：收训练卡、清补给条、放弃在干的单、收回试用 / 清道具 / 清本单广告次数、本单状态回到入门工具、耗材账清零
    const id0 = State.trialTool
    const prep = Flow.prepareContract(id, resuming)
    if (id0 && this.prevTool === id0) this.prevTool = null
    if (this.popups.isOpen('settings')) this.popups.close('settings')
    this.blast.clear()
    Collapse.clear()
    Debris.clearAll()
    this.toppleDone = false
    this.blasted = false
    this.safesOpened = []
    this.blastDirty.clear()
    this.pendingSettle.clear()
    this.freeRebuildWait = -1.0
    this.loadTipT = 0.0
    this.combo = 0
    this.forceHeld = false
    this.prevTool = null
    this.tools.equip(State.tool)
    this.player.setVehicle(false)
    this.toppleIn = 0.0; this.toppleAll = 0.0
    this.seqTargets = []
    let main: Wall | null = null
    // 碎渣卖价系数：碎渣原价 × 系数 = 价款 × K（方案 1.1）
    this.siteIncomeMul = prep.incomeMul
    this.district.incomeMul = this.siteIncomeMul
    this.propCash = prep.propCash
    if (def.level) {
      // 第三章起：一单是一整块地（多栋楼，按栋激活），合同按片区量
      this.loadLevelScene(def.level)
      this.placeAtStart(null)
      if (def.special === 'sequence') this.seqTargets = sequenceTargets(this.district.slots())
      // 楼内开箱：定计划，楼激活成格子楼时（District.onActivate）再摆
      this.crateWalls = []
      Crates.beginContract(def, { resuming, saved: this.resumeCrates, slots: this.district.slots() as any, cash: this.propCash })
    } else {
      if (this.district.loaded()) {
        this.district.unload()
        this.player.setBounds(STREET_BOUNDS[0], STREET_BOUNDS[1], STREET_BOUNDS[2], STREET_BOUNDS[3])
      }
      this.leaveLevel()
      main = this.site.load(def.building!)
      for (const w of this.walls) w.incomeMul = this.siteIncomeMul
      this.placeStreetProps()
      this.furnishMain()
      this.setTrainMark(false)
      // 楼内开箱：主楼 + 附楼当场摆（家具之后，避开家具）；小卖部原来的两个保险箱位置放保险柜；训练场箱子按站摆
      this.crateWalls = training ? [] : this.walls.slice()
      Crates.beginContract(def, {
        resuming, saved: this.resumeCrates, walls: this.crateWalls.map(w => this.crateWallOf(w)), cash: this.propCash,
        safeSpots: this.site.def && this.site.def.safes ? (this.site.def.safes as any) : undefined,
      })
      this.placeAtStart(main)
    }
    Contract.setup(id, main, def.level ? () => this.district.measure() : (training ? () => Training.measure() : null))
    if (training) {
      // 新手训练场：不弹合同书、不出开工补给、不占今日首单补给，直接开工
      this.popups.close('brief')
      this.popups.close('home')
      this.popups.close('pause')
      this.suppressBoardClose = true
      this.popups.close('board')
      this.suppressBoardClose = false
      this.popups.resumePlay()
      Flow.beginTraining()
      this.setTrainMark(Training.showMoveMark())
      this.event('contract_start', { contract: id, mode: 'new' })
      this.page('/training')
    } else if (!resuming) {
      this.showBrief()
      AdOffers.offerSupply() // 合同书上「开工补给」（广告 start_supply）+ 今日首单补给的提示
    }
  }

  /** 训练场第 1 站的黄圈（≈ Training.lua buildMark / dropMark） */
  private setTrainMark(on: boolean) {
    if (on && !this.trainMark) {
      const m = { x: -4.6, z: -3.4, r: 1.1 } // TrainYard.MOVE_MARK
      const n = node('TrainMark')
      const y = artColor(0.98, 0.78, 0.12, 0.9)
      const r = m.r
      part(n, 'Box', [m.x, 0.03, m.z - r], [r * 2, 0.03, 0.14], y)
      part(n, 'Box', [m.x, 0.03, m.z + r], [r * 2, 0.03, 0.14], y)
      part(n, 'Box', [m.x - r, 0.03, m.z], [0.14, 0.03, r * 2], y)
      part(n, 'Box', [m.x + r, 0.03, m.z], [0.14, 0.03, r * 2], y)
      part(n, 'Box', [m.x, 0.025, m.z], [r * 2, 0.02, r * 2], artAlpha(0.98, 0.80, 0.20, 0.25))
      this.trainMark = this.world.addModel(n, 'world')
    } else if (!on && this.trainMark) {
      this.world.remove(this.trainMark)
      this.trainMark = null
    }
  }

  /** 存一份进行中合同的快照（每 60 秒、切后台、退出、验收前）≈ saveResume */
  saveResume() {
    if (Tower.active()) return // 原版 2bf27d7：爬塔中不存合同中途存档（塔进度在塔存档里）
    if (!Contract.working() || !Contract.def) return
    if (isTowerContract(Contract.def)) return
    if (Contract.def.special === 'training') return // 新手训练场不存中途存档（退出重进从头练）
    const ws = this.walls.filter(w => !w.district)
    const piles: any[] = Debris.piles(16)
    for (const p of Collapse.pendingDebris()) piles.push({ x: p.x, z: p.z, value: p.value, cells: p.cells, mat: 'brick' })
    const ctx: any = {
      walls: ws, player: { x: this.player.x, y: this.player.y, z: this.player.z, yaw: this.player.yaw, pitch: this.player.pitch, vehicle: this.player.vehicle },
      charges: this.blast.snapshot(), piles, flags: { toppleDone: this.toppleDone, blasted: this.blasted },
    }
    if (this.district.loaded() && this.district.name) {
      // 下标 0 基、可能有 0：编码时整体 +1（原版 1 基不会遇到差值 0 被丢的问题）
      ctx.district = { name: this.district.name, slots: this.district.snapshotSlots(list => encodeIndices(list.map(i => i + 1))) }
    }
    const data = Resume.buildSave(ctx)
    if (Resume.write(data)) State.save()
    this.resumeTimer = 0.0
  }

  /** 接着中途存档干：重新装场地 → 把已拆的格子拆掉 → 合同、玩家、炸药、碎渣堆复原 ≈ resumeContract */
  resumeContract(data: any) {
    this.resumeCrates = data.crates && typeof data.crates === 'object' ? data.crates : null
    this.startContract(data.contract, true)
    this.resumeCrates = null
    Contract.begin()
    const dn = data.district && typeof data.district === 'object' ? data.district.name : null
    if (typeof dn === 'string' && dn.startsWith('level:')) {
      this.district.restoreSlots(data.district.slots, enc => decodeIndices(enc).map(i => i - 1)) // 关卡地块 startContract 已经装好了
    }
    let n = 0
    for (const w of this.walls) {
      const wd = data.walls ? data.walls[w.name] : null
      if (wd && typeof wd.bits === 'string') n += applyWall(w, wd.bits)
    }
    restoreRules(data) // 合同计数、耗材、本单经济、试用武器、限时道具、本单广告次数
    const p = data.player || {}
    if (typeof p.x === 'number' && typeof p.z === 'number') {
      this.player.teleport(p.x, p.z, p.y)
      this.player.yaw = p.yaw ?? this.player.yaw
      this.player.pitch = p.pitch ?? this.player.pitch
    }
    if (!State.hasTool(State.tool)) State.tool = Run.entry()
    const tdef = State.toolDef(State.tool)
    this.tools.equip(State.tool)
    this.player.setVehicle(!!(tdef && tdef.vehicle))
    for (const c of Array.isArray(data.charges) ? data.charges : []) {
      this.blast.place(v(c.x, c.y, c.z), v(c.nx, c.ny, c.nz), this.dynamiteDef().maxCharges, Number(c.group) || undefined)
    }
    for (const pl of Array.isArray(data.piles) ? data.piles : []) {
      const cells = Number(pl.cells) || 1
      const mat = CFG.Materials[pl.mat] ? pl.mat : 'brick'
      Debris.spawnPiece(pl.x, 0.4, pl.z, 0, 0, 0, min(0.62, 0.2 * (cells / 3) ** (1 / 3)), Number(pl.value) || 0, mat, 1, cells)
    }
    const f = data.flags || {}
    this.toppleDone = f.toppleDone === true
    this.blasted = f.blasted === true
    this.hud.showToast(`接着干，剩${formatTime(Contract.timeLeft)}`, GOLD, 2.4)
    this.event('contract_start', { contract: data.contract, mode: 'resume' })
    this.log(`[Resume] ${data.contract}：复原已拆 ${n} 格、${(data.piles || []).length} 堆碎渣、${(data.charges || []).length} 包炸药`)
  }

  /**
   * 这一单的楼能走楼梯上几层 ≈ 原版 0d4b045 main.lua contractFloors（承重规则只管城市包外壳的楼：单栋场地看合同楼本身，
   * 多栋地块看每栋合同楼的楼型）：街边单按楼的 served（拼起来的片区只有 floors）；大地块里生成的楼 0.5 米以下格子、主楼、2 层以上才算
   * （Gen/Mains 的 stairs 参数），城市包楼查 SyntyIndex.floors
   */
  contractFloors(): number {
    let best = 1
    for (const w of this.walls) {
      if (w.contract && !w.protected && !w.district && w.skin && w.hasStairs) {
        best = max(best, (w.skin.served || []).length, w.skin.floors || 0)
      }
    }
    if (this.district.loaded()) {
      for (const s of this.district.slots()) {
        const d = s.def || {}
        if (d.contract !== false && !d.keep) {
          if (s.gen) {
            const g = s.gen
            const f = Number(g.f) || 0
            if (d.main && f >= 2 && (Number(g.grid) || 0.25) <= 0.5) best = max(best, f)
          } else {
            const e = (SYNTY_INDEX as any)[s.model || '']
            if (e && e.floors) best = max(best, e.floors)
          }
        }
      }
    }
    return best
  }

  /** 开工提醒「先拆上层」≈ 原版 0d4b045 topDownTip：楼有二楼且能走楼梯上去的单都提醒（橙框提示条 5 秒）；返回提醒了没有 */
  topDownTip(): boolean {
    const sp = Contract.special()
    if (sp && TOPDOWN_SKIP[sp]) return false
    if (this.contractFloors() < 2) return false
    this.hud.showNotice('先上顶层，往下拆', 5.0)   // 文案照原版 bbb1d77（≤10 字）
    return true
  }

  /** 合同书盖章：开工 ≈ beginContract */
  beginContract() {
    this.popups.close('brief')
    this.popups.close('home')
    this.popups.resumePlay()
    const id = Contract.def ? Contract.def.id : ''
    const replay = !!State.contracts[id]
    this.topDownTip() // 原版 0d4b045：在 Run.Begin 之前（提示条和「开工！」toast 各走各的）
    Flow.beginContract() // 开工备用金、金色箱保底、今日首单补给、提示、新手提示
    this.event('contract_start', { contract: id, mode: replay ? 'replay' : 'new' })
    this.page('/playing/' + id)
  }

  /** 收工结算 ≈ settleContract(reason) */
  settleContract(reason: 'settle' | 'timeout') {
    if (!Contract.working()) return
    this.saveResume()
    const def = Contract.def!
    if (this.blast.count() > 0 && !this.blast.armed()) this.blast.clear()
    const trial = State.trialTool
    const out = Flow.settleContract(reason)
    if (!out) return
    this.syncToolToState()
    if (trial && this.prevTool === trial) this.prevTool = null
    this.forceHeld = false
    this.showResult(out.result, def, out.training)
    if (out.training) {
      this.sfx('collapse_big', { gain: 0.35 })
      this.setTrainMark(false)
    } else {
      this.sfx(out.result.met ? 'collapse_big' : 'impact_metal', { gain: out.result.met ? 0.35 : 0.6 })
    }
    this.announce(out.achievements, out.titles)
  }

  /** 「再承包一次」≈ restartContract */
  async restartContract() {
    const id = Contract.def ? Contract.def.id : 'shack'
    if (id === 'training') Training.setEntry('restart') // 验收单「再练一遍」（埋点入口）
    await this.requestStart(id)
  }

  /** 验收单上「继续自由拆」≈ freeMode */
  freeMode() {
    this.popups.close('result')
    this.popups.close('overtime')
    this.adWeaponFx.clear()
    this.clearTowerSkillCds() // ≈ ars_.clear(true)：爬塔大招 / 出手冷却清掉，合同那份留着
    this.tools.resetContractCooldown() // 原版 2bf27d7 freeMode
    Flow.enterFreeMode()
    this.popups.resumePlay()
    this.event('contract_start', { contract: Contract.def ? Contract.def.id : 'free', mode: 'free' })
  }

  /** 首页背景：进度所在的场地，玩家站在起点看着它 ≈ loadHomeBackdrop */
  loadHomeBackdrop() {
    const bg = Flow.homeBackdropContract()
    this.noteAbandon('home')
    if (Contract.working() || Contract.state !== 'none') Contract.abandon()
    this.blast.clear()
    Collapse.clear()
    Debris.clearAll()
    if (this.district.loaded()) {
      this.district.unload()
      this.player.setBounds(STREET_BOUNDS[0], STREET_BOUNDS[1], STREET_BOUNDS[2], STREET_BOUNDS[3])
    }
    this.leaveLevel()
    // 每单一局：离开原来的场地，本单状态清掉；背景楼上自由拆按那单的段给入门工具
    const trial = State.trialTool
    Flow.prepareHomeBackdrop()
    if (trial && this.prevTool === trial) this.prevTool = null
    this.prevTool = null
    this.tools.equip(State.tool)
    this.player.setVehicle(false)
    const main = this.site.load(CONTRACTS[bg].building!)
    // 首页背景这栋楼也按那单的系数卖渣；道具不给现金（方案 1.1 / 1.3）
    this.siteIncomeMul = incomeMul(CONTRACTS[bg])
    for (const w of this.walls) w.incomeMul = this.siteIncomeMul
    this.propCash = false
    this.placeStreetProps()
    this.furnishMain()
    this.placeAtStart(main)
    this.setTrainMark(false)
    this.freeRebuildWait = -1.0
    Contract.abandon()
  }

  /** ≈ toggleBoard */
  toggleBoard() {
    if (this.popups.isOpen('board')) {
      this.popups.close('board')
    } else {
      this.popups.close('result')
      this.popups.close('overtime')
      this.adWeaponFx.clear()
      this.clearTowerSkillCds() // ≈ ars_.clear(true)：爬塔大招 / 出手冷却清掉，合同那份留着
      this.tools.resetContractCooldown() // 原版 2bf27d7 toggleBoard
      AdOffers.resetContract()
      this.openBoard()
    }
  }

  /** 合同板上点了一单 ≈ onBoardPick */
  async onBoardPick(id: string) {
    if (Flow.boardPick(id) === 'confirm') return
    await this.requestStart(id)
  }

  /** 合同板关了 ≈ onBoardClose */
  onBoardClose() {
    if (this.suppressBoardClose) return
    // 被别的面板顶掉、或者要回首页 / 暂停菜单：不切自由拆
    if (this.popups.isSilentClose() || this.popups.origin() !== null) return
    // 看了合同书点「再想想」回到合同板、又直接关掉：这单不接，就在这栋楼上自由拆
    const declined = Contract.state === 'brief' && !this.popups.isOpen('brief')
    if (Contract.state === 'none' || Contract.state === 'done' || declined) {
      Contract.free()
      this.hud.showToast('自由拆，随便砸', WHITE, 2.4)
    }
  }

  /** 读好楼型数据再接单（H5：楼型二进制按需读；读的时候提示一下） */
  async requestStart(id: string, resumingData?: any) {
    await this.ensureContractAssets(id)
    if (resumingData) this.resumeContract(resumingData)
    else this.startContract(id)
  }

  /** 新手训练场退出：回首页背景 ≈ Training ctx.exit */
  async exitTraining() {
    await this.ensureContractAssets(Flow.homeBackdropContract())
    this.loadHomeBackdrop()
    this.openHome()
  }

  /** 首页「新手教程」：进训练场。正在练 → 接着练；正在干别的单 → 再点一次才放弃它 ≈ Home onTraining */
  /** entry：home 首页小按钮 / ask 第一次进首页的询问弹窗（埋点 training_start.entry） */
  async onHomeTraining(entry = 'home') {
    if (Contract.working() && Contract.def) {
      if (Contract.def.special === 'training') {
        this.popups.close('home')
        this.popups.resumePlay()
        return
      }
      if (this.trainPendingT <= 0) {
        this.trainPendingT = 3.0
        this.hud.showToast('再点一次去训练', WARN, 3.0)
        return
      }
    }
    this.trainPendingT = 0
    Training.setEntry(entry || 'home')
    await this.requestStart('training')
  }

  /**
   * 回答首页「要不要开始新手教程」≈ Home.AnswerTutorial（原版 bf6a7dc）：两个按钮都记成问过（存档）、记一笔点击；
   * 要 → 和点「新手教程」一样进训练场（Home.PressTraining），不要 → 留在首页
   */
  async answerTutorial(yes: boolean) {
    State.tutorialAsked = true
    State.dirty = true
    State.save()
    this.event('home_click', { button: yes ? 'tutorial_ask_yes' : 'tutorial_ask_no' })
    this.event('tutorial_ask', { answer: yes ? 'yes' : 'no' }) // 原版 2bf27d7 Home.trackAsk
    if (yes) await this.onHomeTraining('ask')
  }

  // ================================================================== 爬塔「拆遍全城」（原版 2bf27d7 Tower.Init 回调的场景那一半；接线在 tower-glue.ts）
  /** 首页「无限爬塔」≈ Home.onTower：收首页，第一次进塔直接开打第 1 层（巨锤免费试用），之后先到整备 */
  onHomeTower() {
    this.popups.close('home')
    this.popups.resumePlay()
    Tower.enterFromHome()
  }

  /** 切层 / 传送 / 进图后主玩 HUD、世界标签、手里工具恢复可见 ≈ ensureTowerPlayUiVisible */
  ensureTowerPlayUiVisible() {
    this.popups.close('home')
    this.popups.resumePlay()
    this.hud.labelsHidden = false
    this.tools.setHidden(false)
  }

  /** 进塔前（≈ Tower.Init onBeforeEnter）：合同干到一半先存中途存档（退塔时接着干）；训练场收起任务卡（233：训练场不存中途存档） */
  onTowerBeforeEnter() {
    if (Contract.working() && Contract.def && !isTowerContract(Contract.def)) {
      if (Contract.def.special !== 'training') this.saveResume()
      else Training.stop('home')
    }
  }

  /** 爬塔藏起街边清运设施 ≈ main.lua 第 3771 行 setTowerStreetHidden：粉碎机（含黄线）不显示、不挡人；退塔放回来 */
  setTowerStreetHidden(hide: boolean) {
    this.grinder.setVisible(!hide)
    this.world.setGroupVisible?.('grinder_line', !hide) // ≈ Street.SetTowerMode：粉碎机旁黄线跟着藏
    this.player.removeBoxes('grinder_site')
    if (!hide) {
      const fp = this.grinder.footprint()
      this.player.addBox(fp[0], fp[1], fp[2], fp[3], 'grinder_site')
    }
  }

  /** 楼型二进制缺不缺（试建一次蓝图看 Synty 读表时缺什么；node 测试同步读，永远不缺） */
  private buildingMissing(building: string): boolean {
    if (!this.deps.syntyFetch) return false
    this.missing.clear()
    const warn = console.warn
    console.warn = () => {}
    try { new Wall(this.buildingDef(building)) } catch { /* 缺数据时建不出来 */ } finally { console.warn = warn }
    return this.missing.size > 0
  }

  /** 爬塔大地块 / 整图要用到的城市包楼型（第 21–40 层一块地；41–80 整张图上没拆平的地块 + 本层） */
  private towerLevelModels(def: any, meta: any, opts?: any): string[] {
    const out = new Set<string>()
    const add = (lv: any) => { if (lv) for (const s of levelSiteSlots(lv)) if (s.model) out.add(s.model) }
    if (opts && opts.wholeWorld && meta && meta.map) {
      const cleared = TowerSave.clearedMap((opts.clearedKey as string) || meta.map)
      for (const lv of LEVEL_LIST) if (lv.map === meta.map && (lv.no === def.level || !isPlotCleared(lv.no, cleared))) add(lv)
    } else {
      add(LEVEL_BY_NO[def.level])
    }
    return Array.from(out)
  }

  /**
   * 装第 N 层（≈ Tower.Init onLoadFloor）。浏览器里楼型二进制按需读：缺数据时先挂「搬运中…」遮罩、读好再装（遮罩算弹窗，
   * Tower 的倒计时暂停）；node 测试同步读，直接装。第 21 层起的大地块 / 整图先把这块地（整张图）用到的楼型都读好
   */
  loadTowerFloor(def: any, hpMul: number, meta: any, opts?: any) {
    let need: (() => boolean) | null = null
    if (def.building && !def.level) need = () => this.buildingMissing(def.building)
    else if (def.level && this.deps.syntyFetch) {
      const models = this.towerLevelModels(def, meta, opts)
      need = () => {
        this.missing.clear()
        for (const m of models) if (!this.bins.has('bld/' + m)) this.missing.add('bld/' + m)
        return this.missing.size > 0
      }
    }
    if (need && need()) {
      if (Contract.working() || Contract.state !== 'none') Contract.abandon()
      this.tower.assetBusy = true
      this.tower.loadingText = '搬运中…'
      const go = async () => {
        for (let round = 0; round < 6 && need!(); round++) {
          if (!(await this.fetchMissing())) break
        }
      }
      go().catch(e => this.log('[Tower] 读楼型出错：' + String(e))).finally(() => {
        this.tower.assetBusy = false
        this.tower.loadingText = null
        // 读的时候玩家可能已经退塔 / 换了别的层：只装还是当前这一层的
        if (Tower.active() && Contract.def !== def && CONTRACTS[def.id] === def) {
          this.loadTowerFloorNow(def, hpMul, meta, opts)
          // 同步装的时候 Tower 随后会换上本层该拿的武器（试用超级武器 / 第 1 层巨锤试用）；异步装完要自己补上这一步
          const want = Tower.trialWeapon() || (Tower.isF1HammerTrial() ? 'tower_hammer' : null)
          if (want && Tower.canEquip(want)) this.equip(want)
        }
      })
      return
    }
    this.loadTowerFloorNow(def, hpMul, meta, opts)
  }

  /** 换层 / 换图前的清场（≈ onLoadFloor / onSwitchFloor 开头那一串：合同放弃不记、碎渣折现、炸药 / 塌落 / 碎渣 / 道具 / 特效 / 标签清掉） */
  private towerFloorReset() {
    if (Contract.working() || Contract.state !== 'none') Contract.abandon() // 不记放弃（进塔暂存不算放弃，原版 suppressAbandonReport_）
    this.blast.clear()
    this.tower.flushPendingCoins()
    Collapse.clear()
    Debris.clearAll()
    Buffs.clear()
    propsClear()
    this.player.removeBoxes('level_decor')
    this.adWeaponFx.clear()
    TowerFx.clear()
    for (let i = 1; i <= 6; i++) this.hud.setLabel(i, null) // ≈ Hud.ClearWorldLabels
    Tower.resetHammerHits()
    this.toppleDone = false
    this.blasted = false
    this.safesOpened = []
    this.blastDirty.clear()
    this.pendingSettle.clear()
    this.loadTipT = 0.0
    this.combo = 0
    this.toppleIn = 0.0; this.toppleAll = 0.0
    this.seqTargets = []
  }

  /**
   * ≈ 原版 2bf27d7 main.lua 第 4694–4833 行 onLoadFloor：街边单原地换楼；第 21–40 层装一块大地块；41–80 层 LoadTowerWorld 装整张图；
   * M5：81–120 层（全城加固，lot / park / town 交替）和 121 层起的无限层同样按 meta.map 走大地块 / 整图，整图的拆平记录按 opts.clearedKey
   * （reinforce_<图> / endless_<圈>_<图>，原版 2bf27d7 第 4764–4765 行）读
   */
  private loadTowerFloorNow(def: any, hpMul: number, meta: any, opts?: any) {
    this.towerFloorReset()
    this.clearTowerSkillCds() // ≈ ars_.clear(true)
    this.freeRebuildWait = -1.0
    this.propCash = true
    this.forceHeld = false
    if (this.onLoopOff) this.onLoopOff() // ≈ TouchPad.SetLoop(false)
    this.setTowerNext(false)       // ≈ Hud.SetTowerNextVisible(false)
    this.setTowerBeacon(null)      // ≈ LevelSite.SetTowerBeacon(nil)
    // 碎渣生成即折现、开箱金币 / 统计进塔存档（原版 Debris.onTowerSpawn / Crates.onTowerCoins / onTowerStat）
    Debris.onTowerSpawn = (x, y, z, value, mat, cells) => Tower.onDebrisSpawn(x, y, z, value, mat, cells)
    this.propsGlue.towerMode = true // ≈ Props.SetTowerMode(true)：街边道具不投影、68 米绘制距离
    Crates.onTowerCoins = amount => { Tower.addCoins(amount) }
    Crates.onTowerStat = kind => {
      Tower.addStat('crates', 1)
      if (kind === 'safe') Tower.addStat('safes', 1)
    }
    this.setTowerStreetHidden(true)
    const isNight = (meta && meta.night === true) || def.special === 'night'
    const extraSafes = meta && meta.kind === 'gold_rush' ? 5 : 0          // 原版 4750 行：黄金屋 +5 保险柜
    const extraCrates = Tower.hasAffix('crate_floor') ? 3 : 0             // 原版 4751 行：宝箱楼词缀 +3 箱
    const cratePay = TowerTune.floorIncome(def.towerFloor)
    this.siteIncomeMul = Tower.incomeMul(def.towerFloor)
    this.district.incomeMul = this.siteIncomeMul
    const isFrag = Tower.isFragile(def.towerFloor)
    const lossMul = Tower.supportLossMul()
    if (def.level) {
      // 第 21 层起：大地块（lot）/ 整图（park、town），楼都交给 District 按栋激活（爬塔模式）
      this.site.unload()
      interiorReset()
      if (this.district.loaded()) this.district.unload()
      let info: LevelInfo | null
      if (opts && opts.wholeWorld) {
        const clearedKey = (opts.clearedKey as string) || meta.map
        info = this.loadTowerWorldScene(meta.map, TowerSave.clearedMap(clearedKey), def.level)
      } else {
        info = this.loadTowerLotScene(def.level, TowerSave.clearedMap(meta.map || 'lot'))
      }
      if (info) {
        this.player.setBounds(info.bounds[0], info.bounds[1], info.bounds[2], info.bounds[3])
        this.levelInfo = info
        for (const p of levelSitePlaceProps(info)) propsSpawn(p.name, p.x, p.z, p.yaw)
        this.district.wakePlot(def.level)
      }
      this.applyLighting(isNight)
      const pSlots = this.district.plotSlots(def.level)
      if (def.special === 'sequence') this.seqTargets = sequenceTargets(pSlots)
      this.placeTowerFloorStart(info, def.level, null)
      Crates.beginContract(def, {
        resuming: false, slots: pSlots as any, cash: true, tower: true, noGold: true,
        luckLv: Tower.skillLevel('luck'), cratePay, extraSafes, extraCrates,
      })
      const lvNo = def.level as number
      Contract.setup(def.id, null, () => this.district.measurePlot(lvNo, true))
    } else {
      if (this.district.loaded()) {
        this.district.unload()
        this.player.setBounds(STREET_BOUNDS[0], STREET_BOUNDS[1], STREET_BOUNDS[2], STREET_BOUNDS[3])
      }
      this.leaveLevel()
      this.setTowerStreetHidden(true) // leaveLevel 会把粉碎机挪回街边、收掉挡人框：再藏一次
      this.applyLighting(isNight)
      const main = def.building ? this.site.load(def.building) : null
      for (const w of this.walls) {
        if (w.protected) {
          w.incomeMul = 0.0
        } else {
          w.incomeMul = this.siteIncomeMul
          w.setTowerHpMul(hpMul)
          w.setTowerSupportLossMul(lossMul)
          w.setTowerFragile(isFrag)
        }
      }
      this.placeStreetProps()
      this.furnishMain()
      this.setTrainMark(false)
      this.crateWalls = this.walls.slice()
      Crates.beginContract(def, {
        resuming: false, walls: this.crateWalls.map(w => this.crateWallOf(w)), cash: true,
        safeSpots: this.site.def && this.site.def.safes ? (this.site.def.safes as any) : undefined,
        tower: true, noGold: true, luckLv: Tower.skillLevel('luck'), cratePay, extraSafes, extraCrates,
      })
      this.placeTowerFloorStart(null, null, main)
      Contract.setup(def.id, main, null)
    }
    Contract.begin()
    this.syncTowerFloorEquip()
    this.ensureTowerPlayUiVisible()
    this.log(`[Tower] 第 ${def.towerFloor} 层 ${meta ? meta.name : ''}：耐久 ×${hpMul.toFixed(2)}、工期 ${Math.round(def.time)} 秒` +
      (def.level ? `、${opts && opts.wholeWorld ? '整图' : '大地块'} ${this.district.slots().length} 栋` : ''))
  }

  // ------------------------------------------------------------------ 爬塔大地块 / 整图的场景（≈ LevelSite.Load / LoadTowerWorld / SwitchTowerPlot 的显示部分）
  /** 整图的本层叠加层、拆平底坪挂在哪些清单标签上（换层 / 退塔一起收） */
  private towerScenes = new Set<string>()
  /** 指路光柱（≈ LevelSite beaconRoot_） */
  private beacon: Handle | null = null
  /** 指路光柱立在哪（测试 / 截图看；null = 没有） */
  beaconPos: { x: number; z: number } | null = null

  /** 收掉爬塔整图额外装的清单（本层叠加、拆平底坪）和光柱；没装过什么都不做（合同模式不受影响） */
  private unloadTowerScenes() {
    for (const t of this.towerScenes) this.world.unloadScene(t)
    this.towerScenes.clear()
    this.setTowerBeacon(null)
  }

  /** 第 21–40 层：装一块大地块（≈ LevelSite.Load(Scene_, def.level, nil, cleared) + District.Load(…, { towerMode = true })） */
  private loadTowerLotScene(no: number, cleared: Record<string, boolean>): LevelInfo | null {
    this.lightWalls.forget('level')
    const r = levelSiteLoad(no, cleared)
    if (!r) return null
    this.unloadTowerScenes()
    this.world.unloadScene('level')
    this.world.loadScene(r.scene, 'level')
    for (const lw of r.lightWalls) this.lightWalls.build(lw)
    // 原版爬塔这里不传 addCollider：周边装饰楼不挡人（合同模式挡；照搬，见 PLAN §6）
    this.district.load(r.info.list, 'tower_lot_' + no, { towerMode: true })
    return r.info
  }

  /** 第 41–80 层（和 81 层起 park / town 的层）：整张厂区 / 小镇一次装好（≈ LevelSite.LoadTowerWorld + District.Load(…, { towerMode = true, wholeWorld = true })） */
  private loadTowerWorldScene(mapKind: string, cleared: Record<string, boolean>, firstNo: number): LevelInfo | null {
    this.lightWalls.forget('level')
    const r = levelSiteLoadTowerWorld(mapKind, cleared, firstNo)
    if (!r) return null
    this.unloadTowerScenes()
    this.world.unloadScene('level')
    this.world.loadScene(r.scene, 'level')
    this.world.loadScene(r.overlay, 'level-plotfx')
    this.towerScenes.add('level-plotfx')
    for (const lw of r.lightWalls) this.lightWalls.build(lw)
    this.district.load(r.info.list, 'tower_' + mapKind, { towerMode: true, wholeWorld: true })
    this.district.leanFreeze = true // 233 版省内存：整图冻结时没拆过的退回代理、拆空的不留外观（PLAN §6）
    this.towerWorldLoads++
    return r.info
  }
  /** 整图装了几次（同区段换层不重载：测试看这个数不变） */
  towerWorldLoads = 0

  /** ≈ LevelSite.SetTowerBeacon：指路光柱（null 清掉） */
  setTowerBeacon(pos: { x: number; z: number } | null) {
    if (this.beacon) { this.world.remove(this.beacon); this.beacon = null }
    this.beaconPos = null
    if (!pos || !levelSiteLoaded()) return
    const m = buildTowerBeacon(pos.x, pos.z)
    this.beacon = this.world.addStaticModel ? this.world.addStaticModel(m, 'level') : this.world.addModel(m, 'world')
    this.beaconPos = { x: pos.x, z: pos.z }
  }

  /** ≈ Hud.SetTowerNextVisible：右上「直达下一栋」 */
  setTowerNext(on: boolean) {
    this.tower.nextVisible = on === true
  }

  /** ≈ main.lua 第 4287–4291 行 applyTowerWallDistances：本层地块的墙投影、195 米；别的地块不投影、165 米 */
  private applyTowerWallDistances(w: Wall, isCurPlot: boolean) {
    if (this.world.setWallRender) this.world.setWallRender(w, isCurPlot, isCurPlot ? 195.0 : 165.0)
  }

  /**
   * District.onActivate 的爬塔那段（≈ 原版 1a36961 main.lua 第 4562–4587 行）：返回 false = 不是本层地块的楼（不摆家具、不摆箱子）
   */
  private towerActivate(s: DistrictSlot, w: Wall, restored = false): boolean {
    const f = (Contract.def && (Contract.def as any).towerFloor) || Tower.displayFloor()
    const meta = TowerTune.floorMeta(f)
    const isCurPlot = !(s.def && s.def.floorNo && meta.srcNo != null && s.def.floorNo !== meta.srcNo)
    if (this.district.towerWholeWorld) w.protected = (s.def && s.def.keep === true) ? isCurPlot : false
    if (w.protected || !isCurPlot) {
      w.incomeMul = 0.0
    } else {
      w.incomeMul = this.siteIncomeMul
      w.setTowerHpMul(Tower.hpMul(f))
      w.setTowerSupportLossMul(Tower.supportLossMul())
      w.setTowerFragile(Tower.isFragile(f))
    }
    this.applyTowerWallDistances(w, isCurPlot)
    if (!isCurPlot) return false
    if (w.solid > 0 && ((w.elevated && this.district.hasDetachedAttach(w as unknown as DistrictWall)) || (restored && s.destroyed && s.destroyed.length > 0))) {
      this.arsenal.queueTowerSettle(w)
    }
    return true
  }

  /** ≈ Tower.Init CanSwitchPlot：同一张图里有这块地的楼就能不重载换层 */
  canSwitchTowerPlot(srcNo: number | null | undefined): boolean {
    return srcNo != null && levelSiteLoaded() && this.district.loaded() && this.district.hasPlotSlots(srcNo)
  }

  /** 切入/重开爬塔层时同步 State/Tools/Arsenal 与载具状态（原版 1.0.30 6aeb039 syncTowerFloorEquip） */
  private syncTowerFloorEquip() {
    this.prevTool = null
    const eq = State.tool || TowerSave.equipped()
    const eqDef = State.toolDef(eq)
    this.arsenal.syncTool(eq)
    State.tool = eq
    this.tools.equip(eq)
    this.player.setVehicle(!!(eqDef && eqDef.vehicle))
  }

  /**
   * 整图同区段换层（≈ 原版 1a36961 第 5050–5155 行 onSwitchFloor）：不重载大地形和 District，只复原这一块拆过的楼、换叠加层 / 光墙 /
   * 墙系数 / 保留楼；过图（walkTransit）时立指路光柱让玩家走过去（不计时），否则直接传送到这块的出生点
   */
  switchTowerFloor(def: any, hpMul: number, meta: any, swOpts?: any) {
    this.towerFloorReset()
    this.clearTowerSkillCds() // ≈ ars_.clear(true)（原版 1c2e7b6 onSwitchFloor 加的：同图换层也清超武在途的东西 / 出手冷却）
    const isNight = (meta && meta.night === true) || def.special === 'night'
    this.applyLighting(isNight)
    const srcNo: number = def.level ?? (meta && meta.srcNo)
    this.siteIncomeMul = Tower.incomeMul(def.towerFloor)
    this.district.incomeMul = this.siteIncomeMul
    const isFrag = Tower.isFragile(def.towerFloor)
    const lossMul = Tower.supportLossMul()
    // 重开同一块（或需复原的未破 / 已破地块）时只重置这块地的楼，不重载其余地块
    this.district.resetSlotsWhere(s => {
      if (!(s.def && s.def.floorNo === srcNo)) return false
      if (s.destroyed && s.destroyed.length > 0) return true
      if (s.wall && s.wall.solid < s.wall.total) return true
      return false
    })
    const sw = levelSiteSwitchTowerPlot(srcNo)
    let info: LevelInfo | null = null
    if (sw) {
      info = sw.info
      this.levelInfo = info
      this.lightWalls.forget('level')
      this.world.unloadScene('level-plotfx')
      this.world.loadScene(sw.overlay, 'level-plotfx')
      this.towerScenes.add('level-plotfx')
      for (const lw of sw.lightWalls) this.lightWalls.build(lw)
      this.player.setBounds(info.bounds[0], info.bounds[1], info.bounds[2], info.bounds[3])
      for (const p of levelSitePlaceProps(info)) propsSpawn(p.name, p.x, p.z, p.yaw)
    }
    const whole = this.district.towerWholeWorld
    const pSlots = this.district.plotSlots(srcNo)
    for (const s of pSlots) {
      const w = s.wall as unknown as Wall | null
      if (!w) continue
      if (whole) w.protected = !!(s.def && s.def.keep === true)
      if (w.protected) {
        w.incomeMul = 0.0
      } else {
        w.incomeMul = this.siteIncomeMul
        w.setTowerHpMul(hpMul)
        w.setTowerSupportLossMul(lossMul)
        w.setTowerFragile(isFrag)
      }
      this.applyTowerWallDistances(w, true)
    }
    for (const s of this.district.slots()) {
      const w = s.wall as unknown as Wall | null
      if (w && s.def && s.def.floorNo !== srcNo) {
        if (whole) w.protected = false
        w.incomeMul = 0.0
        this.applyTowerWallDistances(w, false)
      }
    }
    if (def.special === 'sequence') this.seqTargets = sequenceTargets(pSlots)
    Crates.beginContract(def, {
      resuming: false, slots: pSlots as any, cash: true, tower: true, noGold: true,
      luckLv: Tower.skillLevel('luck'), cratePay: TowerTune.floorIncome(def.towerFloor),
      extraSafes: meta && meta.kind === 'gold_rush' ? 5 : 0,
      extraCrates: Tower.hasAffix('crate_floor') ? 3 : 0,
    })
    // 已经是格子楼的本层楼：当场摆家具、摆箱子（还是代理的等激活时在 onActivate 里摆）
    for (const s of pSlots) {
      const w = s.wall as unknown as Wall | null
      if (!w) continue
      try { furnishSlot(s as any, w as any) } catch (err) { this.log('[Interior] 大地块摆家具出错：' + String(err)) }
      Crates.onSlotActive(s.id, this.spotGrid(w), w.hasStairs === true)
    }
    if (info) {
      if (swOpts && swOpts.walkTransit) {
        this.setTowerBeacon(info.center || info.start)
      } else {
        this.district.freezeOutside(info.start.x, info.start.z, this.district.radius + 6.0, srcNo)
        this.placeTowerFloorStart(info, srcNo, null)
      }
      this.district.wakePlot(srcNo)
    }
    Contract.setup(def.id, null, () => this.district.measurePlot(srcNo, true))
    Contract.begin()
    if (!(swOpts && swOpts.walkTransit)) {
      this.forceHeld = false
      if (this.onLoopOff) this.onLoopOff()
      if (this.onResetInput) this.onResetInput()
    }
    this.syncTowerFloorEquip()
    this.ensureTowerPlayUiVisible()
    this.towerSwitches++
    this.log(`[Tower] 第 ${def.towerFloor} 层 ${meta ? meta.name : ''}：同图换层（${swOpts && swOpts.walkTransit ? '走过去' : '传送'}）`)
  }
  /** 同图换层了几次（测试看） */
  towerSwitches = 0

  /** ≈ Tower.Init onPlotCleared：这块地通关了，底坪换成拆平的碎石色（≈ LevelSite.MarkTowerPlotCleared） */
  markTowerPlotCleared(srcNo: number | null | undefined) {
    if (srcNo == null) return
    const s = levelSitePlotClearedSlab(srcNo)
    if (!s) return
    if (this.world.setGroupVisible) this.world.setGroupVisible('plot' + srcNo, false)
    const tag = 'level-plot' + srcNo
    this.world.loadScene(s, tag)
    this.towerScenes.add(tag)
  }

  /** ≈ onTransitFinished：走到了（或打中了本层），光柱和「直达下一栋」收起 */
  onTowerTransitFinished() {
    this.setTowerBeacon(null)
    this.setTowerNext(false)
  }

  /** ≈ onTeleportNext：「直达下一栋」——别的楼冻结、传到这块的出生点、本层主楼插队 */
  teleportToTowerPlot(srcNo: number) {
    const p = levelSitePlotInfo(srcNo)
    if (p) {
      this.district.freezeOutside(p.start.x, p.start.z, this.district.radius + 6.0, srcNo)
      this.placeTowerFloorStart({ start: p.start, center: p.center, region: p.region } as any, srcNo, null)
      this.district.wakePlot(srcNo)
    }
    this.setTowerBeacon(null)
    this.setTowerNext(false)
    this.ensureTowerPlayUiVisible()
  }

  /** ≈ PlotRegion / IsInRegion：玩家在不在这块地（往外放 pad 米，默认 10）里 */
  towerPlotRegion(srcNo: number): number[] | null {
    const p = levelSitePlotInfo(srcNo)
    return p ? p.region : null
  }
  inTowerRegion(r: number[] | null | undefined, pad?: number): boolean {
    if (!r) return false
    const p = pad ?? 10.0
    const x = this.player.x, z = this.player.z
    return x >= r[0] - p && x <= r[2] + p && z >= r[1] - p && z <= r[3] + p
  }

  /**
   * 爬塔出生点 ≈ 原版 2bf27d7 placeTowerFloorStart + findSafeSpawn + minTowerBoxDist（第 3404–3509 行）：
   * 街边单从马路起点出发、朝主楼中下部；大地块 / 整图从这块地的出生点出发、朝本层最大的主楼（高 × 100 + 占地面积最大）；
   * 离所有楼 ≥ 4.2 米（大地块按 District 的楼外接框算，拆空的不算），不出活动范围
   */
  placeTowerFloorStart(info: { start: { x: number; z: number }; center?: { x: number; z: number }; region?: number[]; bounds?: number[] } | null,
    srcNo: number | null, main: Wall | null) {
    let aimX = 0.0, aimY = 4.0, aimZ = 0.0
    let sx = PLAYER_START.x, sz = PLAYER_START.z
    let slots: DistrictSlot[] | null = null
    let b: number[] = this.player.getBounds() || STREET_BOUNDS
    if (info) {
      sx = info.start.x; sz = info.start.z
      slots = this.district.loaded() ? this.district.slots() : null
      const targetSlots = (srcNo != null && this.district.loaded()) ? this.district.plotSlots(srcNo) : slots
      let bestSlot: DistrictSlot | null = null, bestScore = -1
      for (const s of targetSlots || []) {
        if (s.def && s.def.main && !s.def.keep && !s.emptyDone) {
          const sc = (s.y1 - s.y0) * 100.0 + (s.x1 - s.x0) * (s.z1 - s.z0)
          if (sc > bestScore) { bestSlot = s; bestScore = sc }
        }
      }
      if (bestSlot) {
        aimX = (bestSlot.x0 + bestSlot.x1) * 0.5
        aimZ = (bestSlot.z0 + bestSlot.z1) * 0.5
        aimY = bestSlot.y0 + min(10.0, (bestSlot.y1 - bestSlot.y0) * 0.45)
      } else if (info.center) {
        aimX = info.center.x; aimZ = info.center.z
      } else if (info.region) {
        aimX = (info.region[0] + info.region[2]) * 0.5
        aimZ = (info.region[1] + info.region[3]) * 0.5
      }
      b = info.bounds || b
    } else {
      main = main || this.site.main
      if (main) {
        const [x0, y0, z0, x1, y1, z1] = main.bounds()
        aimX = (x0 + x1) * 0.5; aimZ = (z0 + z1) * 0.5
        aimY = y0 + min(10.0, (y1 - y0) * 0.45)
      }
    }
    // ≈ minTowerBoxDist：大地块按槽的外接框（拆空的 / 没格子了的不算），街边按墙
    const minDist = (px: number, pz: number) => {
      let md = 1e9
      if (slots && slots.length > 0) {
        for (const s of slots) {
          if (!s.emptyDone && (!s.wall || s.wall.solid > 0)) {
            const dx = max(s.x0 - px, 0.0, px - s.x1), dz = max(s.z0 - pz, 0.0, pz - s.z1)
            md = min(md, sqrt(dx * dx + dz * dz))
          }
        }
      } else {
        for (const w of this.walls) {
          if (w.solid <= 0) continue
          const [x0, , z0, x1, , z1] = w.bounds()
          const dx = max(x0 - px, 0.0, px - x1), dz = max(z0 - pz, 0.0, pz - z1)
          md = min(md, sqrt(dx * dx + dz * dz))
        }
      }
      return md
    }
    // ≈ findSafeSpawn
    const clampB = (x: number, z: number): [number, number] => [max(b[0] + 1.2, min(b[2] - 1.2, x)), max(b[1] + 1.2, min(b[3] - 1.2, z))]
    ;[sx, sz] = clampB(sx, sz)
    const MIN_DIST = 4.2
    if (minDist(sx, sz) < MIN_DIST) {
      let bx = sx, bz = sz, bestDist = minDist(sx, sz)
      const vx = sx - aimX, vz = sz - aimZ
      const vl = sqrt(vx * vx + vz * vz)
      const ux = vl > 0.1 ? vx / vl : 0.0, uz = vl > 0.1 ? vz / vl : -1.0
      const dirs: [number, number][] = [[ux, uz], [0, -1], [-1, 0], [1, 0], [0, 1]]
      for (let a = 0; a < 12; a++) dirs.push([cos(a * Math.PI / 6), sin(a * Math.PI / 6)])
      let found = false
      for (const step of [1.5, 2.5, 4.0, 6.0, 8.5, 12.0]) {
        for (const d of dirs) {
          const [cx, cz] = clampB(sx + d[0] * step, sz + d[1] * step)
          const dd = minDist(cx, cz)
          if (dd >= MIN_DIST) { bx = cx; bz = cz; found = true; break }
          if (dd > bestDist) { bx = cx; bz = cz; bestDist = dd }
        }
        if (found) break
      }
      sx = bx; sz = bz
    }
    this.player.teleport(sx, sz, 0)
    const hdist = max(1.0, sqrt((aimX - sx) ** 2 + (aimZ - sz) ** 2))
    this.player.yaw = atan2(aimX - sx, aimZ - sz) * DEG
    this.player.pitch = max(-14.0, min(4.0, -atan2(aimY - 1.62, hdist) * DEG))
  }

  /**
   * 退塔（≈ Tower.Init onRestoreMode）：碎渣折现 / 开箱回调摘掉、清场、灯光和街边设施复原，有合同中途存档就接着干，否则回首页背景，再开首页。
   * State 快照已经由 Tower.exit 还原（合同统计 / 钱包零污染）
   */
  restoreFromTower() {
    Debris.onTowerSpawn = null
    this.propsGlue.towerMode = false // ≈ Props.SetTowerMode(false)
    Crates.onTowerCoins = null
    Crates.onTowerStat = null
    this.setTowerBeacon(null)
    this.setTowerNext(false)
    for (let i = 1; i <= 6; i++) this.hud.setLabel(i, null)
    propsClear()
    this.player.removeBoxes('level_decor')
    this.tower.prepOpen = false
    TowerCards.closeAll()
    this.adWeaponFx.clear()
    TowerFx.clear()
    this.clearTowerSkillCds() // ≈ ars_.clear(true)
    if (Contract.working() || Contract.state !== 'none') Contract.abandon()
    this.applyLighting(false)
    this.setTowerStreetHidden(false)
    const [data] = Resume.read()
    const resumeId = data && CONTRACTS[data.contract] && !isTowerContract(CONTRACTS[data.contract]) ? data.contract as string : null
    const finish = () => {
      if (resumeId) this.resumeContract(data)
      else this.loadHomeBackdrop()
      this.openHome()
    }
    if (!this.deps.syntyFetch) { finish(); return }
    // 浏览器：要用的楼型先读好（遮罩挡着）
    this.tower.assetBusy = true
    this.tower.loadingText = '搬运中…'
    this.ensureContractAssets(resumeId || Flow.homeBackdropContract())
      .catch(e => this.log('[Tower] 读楼型出错：' + String(e)))
      .finally(() => {
        this.tower.assetBusy = false
        this.tower.loadingText = null
        if (!Tower.active()) finish()
      })
  }

  // ================================================================== 弹窗（≈ Hud.ShowBrief / ShowResult / ShowOvertime、Board / Home / Pause / Shop / Settings …）
  showBrief() {
    this.ui.briefSeq++
    this.ui.stamping = false
    this.popups.open('brief')
  }
  /** 「再想想」≈ Hud.BriefBack：回合同板 */
  briefBack() {
    if (!this.popups.isOpen('brief') || this.ui.stamping) return
    this.openBoard()
    if (this.popups.isOpen('brief')) this.popups.close('brief')
  }
  showResult(r: any, def: ContractDef, training: boolean) {
    this.ui.resultSeq++
    this.ui.result = { r, def, training, extra: [] }
    this.popups.open('result')
    this.page('/result/' + def.id)
  }
  showOvertime() { this.popups.open('overtime') }
  openBoard() {
    this.ui.boardSeq++
    this.popups.open('board')
  }
  openHome() {
    const was = this.popups.isOpen('home')
    this.popups.open('home')
    if (!was) this.page('/home')
    AdOffers.refreshHome()
    if (!was) {
      this.homeCam.t = 0
      this.homeCam.cam0 = { yaw: this.player.yaw, pitch: this.player.pitch }
      this.homeCam.last = null
      this.hud.labelsHidden = true
      this.tools.setHidden(true)
    }
  }
  private onHomeClosed() {
    const p = this.player, hc = this.homeCam
    if (hc.cam0 && hc.last && p.yaw === hc.last.yaw && p.pitch === hc.last.pitch) {
      p.yaw = hc.cam0.yaw; p.pitch = hc.cam0.pitch
    }
    hc.cam0 = null
    hc.last = null
    this.hud.labelsHidden = false
    this.tools.setHidden(false)
  }
  /** 首页镜头慢摇 ≈ Home.Update */
  private homeUpdate(dt: number) {
    const hc = this.homeCam, p = this.player
    if (!this.popups.isOpen('home') || !hc.cam0) return
    hc.t += dt
    if (hc.last && (p.yaw !== hc.last.yaw || p.pitch !== hc.last.pitch)) {
      hc.cam0 = { yaw: p.yaw, pitch: p.pitch }
      hc.t = 0
    }
    p.yaw = hc.cam0.yaw + sin(hc.t * 0.16) * 9.0
    p.pitch = hc.cam0.pitch + sin(hc.t * 0.11) * 1.5
    hc.last = { yaw: p.yaw, pitch: p.pitch }
  }
  openPause() { this.popups.open('pause') }
  closePause() { this.popups.close('pause'); this.popups.resumePlay() }
  /** 工具棚（opts.tool：从工具栏点没买的工具进来，买到就关）≈ Shop.Open */
  openShop(opts: { tab?: 'tools' | 'up'; tool?: string | null; select?: string | null } = {}) {
    const s = this.ui.shop
    s.mode = 'shop'
    s.openSeq++
    s.tab = opts.tab === 'up' && !opts.tool ? 'up' : 'tools'
    s.select = opts.tool || opts.select || null
    s.focus = opts.tool || null
    this.popups.open('shop')
  }
  /** 首页「工具图鉴」≈ Shop.OpenCatalog */
  openCatalog(seg?: number) {
    const s = this.ui.shop
    s.mode = 'catalog'
    s.openSeq++
    s.focus = null
    s.select = null
    s.seg = seg ?? (Run.windowIndex() - 1)
    this.popups.open('shop')
  }
  closeShop() { this.popups.close('shop') }
  openSettings(page?: any) { this.ui.settingsSeq++; this.ui.settingsPage = page ?? null; this.popups.open('settings') }
  openAchieve() { this.popups.open('achieve') }
  openRecords(select?: string | null, tab?: 'records' | 'titles') {
    this.ui.recordsSeq++
    this.ui.recordsSelect = select ?? null
    this.ui.recordsTab = tab ?? 'records'
    this.popups.open('records')
  }
  /** 「金币不够」≈ ShortPanel.Open */
  openShort(id: string) {
    if (!Flow.shortInfo(id, false)) return   // 露出埋点在界面第一次拼这个弹窗时记（ui-glue）
    this.ui.shortId = id
    this.ui.shortSeq++
    this.popups.open('short')
  }

  /** 弹窗 ✕（≈ 各面板 onClose：工具棚 / 合同板 / 设置 / 成就 / 成绩 → Theme.Back；暂停 → 继续；金色箱 → 稍后再领；超时 → 违约结算） */
  closePopup(p: PopupName) {
    switch (p) {
      case 'pause': this.closePause(); break
      case 'brief': this.briefBack(); break
      case 'result': this.popups.close('result'); break
      case 'overtime': this.popups.close('overtime'); this.settleContract('timeout'); break
      case 'crateOffer': Crates.laterOffer(); break
      case 'cratePend': this.popups.close('cratePend'); break   // ≈ CratePanel.HidePendList（局内弹的，回到游戏）
      case 'short': this.popups.close('short'); break
      case 'home': this.popups.close('home'); break
      default:
        this.popups.close(p)
        this.popups.back(p)
    }
  }

  /**
   * 换回上一把；没有就换下一把当前可用的工具 ≈ swapTool。
   * 原版 4b7df89 去掉了手机右侧的「切换」键（换工具直接点底部工具栏），这个函数只留给测试入口（≈ GameDebug.SwapTool）
   */
  swapTool() {
    const cur = State.tool
    const allowBlast = this.blastAllowed()
    const usable = (id: string | null) => {
      if (!id) return false
      if (id === 'dynamite') return allowBlast
      return State.hasTool(id)
    }
    let target: string | null = this.prevTool
    if (!target || target === cur || !usable(target)) {
      target = null
      const list: string[] = []
      let idx = 0
      for (const def of CFG.Tools as ToolDef[]) {
        if (usable(def.id)) {
          list.push(def.id)
          if (def.id === cur) idx = list.length - 1
        }
      }
      if (list.length > 1) target = list[(idx + 1) % list.length]
    }
    if (target) this.equip(target)
  }

  /** 有弹窗（≈ Hud.IsModalOpen） */
  isModal(): boolean { return this.popups.anyOpen() || (this.tower ? this.tower.modal() : false) }

  /** 键盘 ≈ HandleKeys；toolbar = 底部工具栏顺序（数字键 1–9） */
  handleKeys(keys: Set<string>, toolbar: string[]) {
    const modal = this.isModal()
    if (!modal) {
      for (let i = 1; i <= 9; i++) if (keys.has(String(i)) && toolbar[i - 1]) this.equip(toolbar[i - 1])
      if (keys.has('f')) this.detonate()
      if (keys.has('q')) this.fireUltimate()
      if (keys.has('g') && State.tool === 'dynamite') this.cycleGroup()
      if (keys.has(' ')) this.player.requestJump()
      if (keys.has('r')) this.unstuck()
      if (keys.has('e')) Crates.onInteractKey() // 开箱加倍 / 打开待领武器
    }
    if (keys.has('b') || keys.has('tab')) {
      if (Tower.active()) {
        this.tower.togglePrep(modal) // 原版 2bf27d7：爬塔里 B / Tab 开关整备
      } else if (this.popups.isOpen('shop')) {
        this.popups.close('shop')
        this.popups.back('shop')
      } else if (!modal) {
        this.openShop()
      }
    }
    if (keys.has('c') && !Tower.active() && (!modal || this.popups.isOpen('board'))) this.toggleBoard()
    if (keys.has('p')) {
      if (this.popups.isOpen('pause')) this.closePause()
      else if (!modal) this.openPause()
    }
    if (keys.has('escape')) {
      // Esc = 面板右上的 ✕；什么都没开时打开暂停菜单
      const top = this.popups.top()
      if (this.ui.padEditing) { this.ui.padEditing = false; if (this.onPadEditEscape) this.onPadEditEscape() }
      else if (top === 'pause') this.closePopup(top)
      else if (Tower.active() && this.tower.escape()) { /* 爬塔整备 / 卡片（原版 HandleKeys 第 4211–4214 行） */ }
      // 原版 HandleKeys 第 4395–4417 行：验收单 / 超时救援（和首页）按 Esc 不响应——超时救援不能一按就违约，验收单不能关掉丢了出口
      else if (top && top !== 'home' && top !== 'result' && top !== 'overtime') this.closePopup(top)
      else if (!top && !modal) this.openPause()
    }
  }

  // ================================================================== 合同条上的特殊条件（≈ 第 1799–1859 行 specialStatus）
  /** 合同条特殊说明要读的场景状态（拼字在 views.ts contractSpecial / contractBarView） */
  specialScene() {
    return {
      mobile: this.isMobile, blastCount: this.blast.count(), blastArmed: this.blast.armed(), blastFuse: this.blast.fuse,
      maxCharges: this.dynamiteDef().maxCharges, blasted: this.blasted, group: this.blast.group, groupCounts: this.blast.groupCounts(),
      maxGroup: this.blast.MAXGROUP, seqOrder: this.seqTargets.length > 0 ? sequenceDescribe(this.seqTargets) : '',
      toppleIn: this.toppleIn, toppleAll: this.toppleAll, toppleCount: Collapse.toppleCount(),
    }
  }

  /** 底部提示要读的场景状态（≈ 第 2735–2749 行；拼字在 views.ts hudHint） */
  hintScene() {
    return { inRange: this.inRangeNow, stunned: this.player.stunned(), blastArmed: this.blast.armed(), mobile: this.isMobile, modal: this.isModal() }
  }

  // ================================================================== 第一人称手持模型（≈ Tools.lua 的节点部分）
  private viewModel(id: string): ViewModelInst | null {
    let vm = this.viewModels.get(id)
    if (vm) return vm
    const holder = node('ViewModel')
    let model: ModelNode
    let fallback = false
    const wm = WEAPON_GLB[id] ? this.weaponMeshes.get(id) : undefined
    const av = this.arsenal.hasMesh(id) ? this.arsenal.buildView(id, holder, palette(), wm) : null
    if (av) {
      // 爬塔超级武器（原版 TowerArsenal.BuildMeshView）：.glb 几何 + 原版调色板 + 手套；没读到先占位（懒加载）
      model = av.model
      fallback = av.fallback
    } else if (id === 'tower_hammer' && wm) {
      // 原版 2bf27d7 Tools.lua buildTowerHammer：.glb 几何 + 原版调色板 + 双手手套
      model = buildTowerHammer(holder, palette(), wm)
    } else {
      // 爬塔武器模型还没读到（浏览器里 .glb 异步读 / node 测试没塞）：先借大锤的模型（M1 的做法），读到了换掉
      const b = VIEWMODEL_BUILDERS[id] || (id === 'tower_hammer' ? VIEWMODEL_BUILDERS.sledge : undefined)
      if (!b) return null
      model = b(holder, palette())
      if (id === 'sledge' || id === 'tower_hammer') model.scale = [0.72, 0.72, 0.72]
      fallback = id === 'tower_hammer'
    }
    const handle = this.world.addModel(holder, 'camera')
    vm = { holder, model, handle, muzzle: pathTo(holder, 'muzzle'), fallback }
    this.viewModels.set(id, vm)
    return vm
  }

  private syncViewModel() {
    const cur = this.tools.current()
    for (const [id, vm] of this.viewModels) {
      const on = !!cur && cur.id === id && !this.tools.hidden
      this.world.setVisible(vm.handle, on)
    }
    if (!cur || this.tools.hidden) return
    const vm = this.viewModel(cur.id)
    if (!vm) return
    this.world.setVisible(vm.handle, true)
    poseViewModel(vm.holder, vm.model, cur, this.tools.pose)
    // 原版 Tools.lua 第 1668–1671 行：巨锤 glow 槽每帧按 pulse 调亮（待机呼吸 / 蓄力最高 ×4.2）
    if (cur.id === 'tower_hammer' && !vm.fallback) setWeaponGlow(vm.model, this.tools.glowPulse())
    else if ((cur as any).arsenal && !vm.fallback) this.arsenal.syncGlow(cur.id, vm.model, this.tools.glowPulse())
    this.world.updateModel(vm.handle, vm.holder)
  }

  /** 炮口 / 吸口的世界坐标（≈ Tools.MuzzleWorldPos：当前工具模型里的 muzzle 节点） */
  muzzleWorldPos(): Vec3 | null {
    const cur = this.tools.current()
    if (!cur) return null
    const vm = this.viewModel(cur.id)
    if (!vm || !vm.muzzle) return null
    poseViewModel(vm.holder, vm.model, cur, this.tools.pose)
    // 从叶到根：v = 位置 + 旋转 ·（缩放 × v）
    let p = new MVec3(0, 0, 0)
    for (let i = vm.muzzle.length - 1; i >= 0; i--) {
      const n = vm.muzzle[i]
      const s = new MVec3(p.x * n.scale[0], p.y * n.scale[1], p.z * n.scale[2])
      p = new MVec3(n.position[0], n.position[1], n.position[2]).add(nodeQuat(n).rotate(s))
    }
    const c = this.lastCam
    const q: Quat = euler(c.pitch, c.yaw, c.roll)
    const w = q.rotate(p)
    return v(c.x + w.x, c.y + w.y, c.z + w.z)
  }

  /** 激励武器的弹体 / 爆炸模型：按 id 建、摆、收（光束 / 脉冲闪光走 drawFx） */
  private syncAdWeaponFx() {
    const fx = this.adWeaponFx
    const B = fx.beam
    this.world.drawFx('adfx', [B.core, B.outer, B.hitOrb, ...B.rings, fx.pulse])
    const seenP = new Set<number>()
    for (const p of fx.projectiles) {
      seenP.add(p.id)
      let h = this.adProj.get(p.id)
      if (!h) { h = this.world.addModel(buildProjectile(p.kind), 'world'); this.adProj.set(p.id, h) }
      this.world.placeModel(h, [p.pos.x, p.pos.y, p.pos.z], projectileQuat(p), null)
    }
    for (const [id, h] of this.adProj) if (!seenP.has(id)) { this.world.remove(h); this.adProj.delete(id) }
    const seenB = new Set<number>()
    for (const b of fx.bursts) {
      seenB.add(b.id)
      let e = this.adBursts.get(b.id)
      if (!e) {
        const n = buildBurst(b.violet)
        n.position = [b.pos[0], b.pos[1], b.pos[2]]
        e = { node: n, handle: this.world.addModel(n, 'world') }
        this.adBursts.set(b.id, e)
      }
      const orb = findChild(e.node, 'Orb', false), wave = findChild(e.node, 'Wave', false)
      if (orb) orb.scale = [b.orbScale[0], b.orbScale[1], b.orbScale[2]]
      if (wave) wave.scale = [b.waveScale[0], b.waveScale[1], b.waveScale[2]]
      this.world.updateModel(e.handle, e.node)
    }
    for (const [id, e] of this.adBursts) if (!seenB.has(id)) { this.world.remove(e.handle); this.adBursts.delete(id) }
  }

  // ================================================================== 每帧（≈ HandleUpdate / HandleUpdateInner 第 2402–2832 行）
  /** toolbar = 底部工具栏顺序（ui-glue 给，数字键用） */
  update(realDtIn: number, input: GameInput, toolbar: string[] = []) {
    const t0 = now()
    this.updateInner(realDtIn, input, toolbar)
    this.updateMs = now() - t0
    this.perfTick(min(realDtIn, 0.25))
  }

  private updateInner(realDtIn: number, input: GameInput, toolbar: string[]) {
    const realDt = min(realDtIn, 0.05)
    this.arsenal.beginFrame() // 原版 2bf27d7 第 5500 行 ars_.beginFrame
    this.frame++
    if (this.frozen) return
    const towerOn = Tower.active()
    if (towerOn) Wall.beginFrame() // 极脆层连环脆裂的每帧预算（原版 2bf27d7 Wall.BeginFrame）

    // 顿帧与慢动作
    let scale = 1.0
    if (this.hitstop > 0) {
      this.hitstop -= realDt
      scale = 0.05
    } else if (this.slowmo > 0) {
      this.slowmo -= realDt
      scale = 0.35
    }
    const dt = realDt * scale
    this.elapsed += realDt

    this.handleKeys(input.keys, toolbar)
    this.homeUpdate(realDt)
    const modal = this.isModal()
    this.trainPendingT = max(0, this.trainPendingT - realDt)
    this.protectedToastTimer = max(0, this.protectedToastTimer - realDt)

    // 视角（电脑鼠标 / 手机拖屏，Boot 已乘好灵敏度）
    if (!modal && (input.dyaw || input.dpitch)) this.player.look(input.dyaw, input.dpitch)

    // 移动
    let mx = 0.0, mz = 0.0
    if (!modal) { mx = input.mx; mz = input.mz }
    if (this.debugMove) { mx = this.debugMove[0]; mz = this.debugMove[1] }
    if (!modal && input.press && input.press.jump) this.player.requestJump()
    this.player.speedMul = State.speedMul() * Buffs.moveMul() // 劳保鞋 × 加速卡
    this.player.update(realDt * (this.hitstop > 0 ? 0.3 : 1.0), mx, mz)
    this.district.update(realDt, this.player.x, this.player.z)
    if (Contract.working()) {
      this.resumeTimer += realDt
      if (this.resumeTimer >= 60.0) this.saveResume()
    }
    this.updateStuck(realDt, !modal && abs(mx) + abs(mz) > 0.5)
    if (this.player.landed > 0) {
      this.hud.showToast('摔晕了！', WARN, 1.6)
      this.sfx('rubble_fall', { gain: 0.6 })
      this.player.landed = 0.0
    }

    // 出手（「连续」开着时自动出手：蓄力工具蓄满就松一下）
    // 原版 2bf27d7：爬塔「搬运中…」遮罩期间也冻结出手
    const actionBlocked = modal || (towerOn && this.tower.loading())
    const curTool = this.tools.current() as ToolDef | null
    let loopHeld = false
    // 原版第 5789 行：有弹窗 / 遮罩时「连续」不动（贴炸药也不在弹窗开着时关连续、不提示）
    if (!actionBlocked && input.loopOn && curTool) {
      if (curTool.mode === 'place') {
        input.loopOn = false
        if (this.onLoopOff) this.onLoopOff()
        this.hud.showToast('贴炸药时关连续', WHITE, 1.6)
      } else if (curTool.charge) {
        loopHeld = !(this.tools.isCharging() && this.tools.chargeLevel() >= 1)
      } else if ((curTool as any).hold) {
        // 原版第 5795 行：按住型（链枷）出完一下松开、再按，不然一直停在按住姿势
        loopHeld = !this.tools.isHolding()
      } else {
        loopHeld = true
      }
    }
    const held = !actionBlocked && !this.player.stunned() && (input.fire || loopHeld || this.forceHeld)
    // 原版 2bf27d7 第 5584 行：弹窗 / 加载遮罩 / 砸晕期间丢掉还没补出的点按缓冲（免得关掉后自己挥一下）
    if (actionBlocked || this.player.stunned()) this.tools.clearTapBuffer()
    // 原版 4b7df89 去掉了「切换」键（TouchPad.ConsumePress("swap") 那一行删了）
    if (!actionBlocked && input.press) {
      if (input.press.blast) this.detonate()
      if (input.press.skill) this.fireUltimate() // 触控面板「技能」键（原版 2bf27d7 TouchPad.ConsumePress("skill")）
    }
    this.weakTimer = max(0, this.weakTimer - realDt)
    this.hardToastTimer = max(0, this.hardToastTimer - realDt)
    this.loadTipT = max(0, this.loadTipT - realDt)
    // 防穿模墙距探测：确保第一人称工具与重型机械绝不没入房屋模型
    const clear = this.aimRay(2.5)
    this.tools.setWallClearance(clear.wall ? clear.t : 10.0)
    // 加速卡：出手 ×1.3；爬塔再乘手速技能 / 三选一 / 狂暴（原版 2bf27d7 swingMul）
    this.arsenal.beforeTools(actionBlocked) // 原版第 5597–5604 行：超武按等级同步数值、弹窗时打断蓄力 / 按住
    const swingMul = Buffs.swingMul() * (towerOn ? Tower.swingMul() : 1.0)
    // 原版 2bf27d7 第 5606 行：出手按 dt × 加速，爬塔武器的呼吸 / 点按缓冲按真实时间
    this.tools.update(dt * swingMul, held, this.player.bobAmount, this.player.bobPhase, this.weakTimer > 0, realDt)
    this.updateLoops()
    // 原版 2bf27d7 第 5624–5632 行：爬塔里挥完还要等冷却的武器，攻击键上显示倒计时（真实秒 = 剩余 × ToolCdMul ÷ 出手加速）
    this.atkCd.left = 0; this.atkCd.frac = 0
    if (towerOn && curTool) {
      const [cdRaw, cdFrac] = this.tools.cooldownStatus()
      if (cdRaw > 0) {
        this.atkCd.left = cdRaw * State.toolCdMul(curTool.id) / max(0.01, swingMul)
        this.atkCd.frac = cdFrac
      }
    }

    // 连击计时
    if (this.comboTimer > 0) {
      this.comboTimer -= realDt
      if (this.comboTimer <= 0) this.combo = 0
    }

    // 炸药、整块坍塌、水塔倾倒
    this.blast.update(realDt)
    Collapse.update(dt, this.player.x, this.player.y, this.player.z, CFG.Player.radius, CFG.Player.height)

    // 连续工具攒下的支撑力结算（爬塔：超武持续体 + 分帧塌落队列，原版 2bf27d7 第 5670–5720 行）
    if (towerOn) {
      this.arsenal.update(dt, realDt, modal, held)
    } else {
      this.settleTimer += realDt
      if (this.settleTimer >= 0.15 || !this.tools.isFiring()) {
        this.settleTimer = 0.0
        for (const w of Array.from(this.pendingSettle)) {
          this.pendingSettle.delete(w)
          if (this.walls.includes(w)) this.settleStructure(w)
        }
      }
    }
    this.propToastT = max(0, this.propToastT - realDt)
    propsUpdate(dt)
    interiorUpdate(dt)
    const eye = this.eye(), dirv = this.aimDir()
    Crates.update(realDt, modal, {
      player: v(this.player.x, this.player.y, this.player.z), eye, dir: dirv,
      rayWall: range => { const r = this.aimRay(range); return r.wall ? r.t : undefined },
    })
    this.propsGlue.animate(realDt)
    for (const [b, m] of this.bubbleModels) {
      this.propsGlue.poseBubble(m.node, b.x, b.y, b.z, b.t)
      this.world.updateModel(m.handle, m.node)
    }

    // 大招冷却（原版 1c2e7b6 第 5779–5788 行：按武器分开记、按真实时间一直走；只有爬塔里暂停菜单开着 / 正在看视频时冻结，
    // 整备、卡片、过图、回首页照常走——2bf27d7 是 Tower.IsCooldownPaused 时都冻结）
    const pauseSkill = towerOn && (AdService.isBusy() || this.popups.isOpen('pause'))
    if (!pauseSkill) {
      for (const [sid, scd] of Array.from(this.skillCds)) {
        const ncd = max(0.0, scd - realDt)
        if (ncd > 0) this.skillCds.set(sid, ncd); else this.skillCds.delete(sid)
      }
    }
    const curCdKey = this.skillCdKey(curTool)
    this.ultCd = (curCdKey && this.skillCds.get(curCdKey)) || 0.0

    // 5m 超载蓝焰等离子光束 & 飞行弹道更新（原版 1a36961 第 5951–5963 行：爬塔 Lv10 光束 ×1.65 粗、乘单武器范围调参、大体素放粗）
    const plasmaActive = !!curTool && curTool.id === 'ad_plasma' && this.tools.isFiring()
    if (plasmaActive) {
      const mzp = this.muzzleWorldPos() ?? this.aheadPos(0.4)
      const bt = this.aimRay(curTool!.range ?? 36.0)
      const endPos = this.aheadPos(bt.wall ? bt.t : (curTool!.range ?? 36.0))
      let wMul = (towerOn && TowerSave.weaponLevel('ad_plasma') >= 10) ? 1.65 : 1.0
      if (towerOn) {
        wMul = wMul * Tower.toolRadiusTuneMul('ad_plasma')
        if (bt.wall && !bt.wall.protected && bt.wall.cell && bt.wall.cell > 0.251) {
          wMul = wMul * min(2.0, 1.0 + 0.35 * (bt.wall.cell / 0.25 - 1.0))
        }
      }
      this.adWeaponFx.setPlasmaBeam(true, [mzp.x, mzp.y, mzp.z], [endPos.x, endPos.y, endPos.z], wMul)
    } else {
      this.adWeaponFx.setPlasmaBeam(false, null, null, 1.0)
    }
    this.adWeaponFx.update(dt)
    this.syncAdWeaponFx()
    // 爬塔武器特效（原版 2bf27d7 第 5742 行 TowerFx.Update(dt)：跟着顿帧 / 慢动作走）
    TowerFx.update(dt)
    this.world.drawFx('towerfx', TowerFx.list())
    this.arsenal.syncFx() // 超武自己挂的场景节点（粘弹 / 甩球残影）

    // 碎渣与吸附（吸渣器开火时开启 3D 负压旋风并把碎渣直接拉进吸口）
    const vacActive = !!curTool && curTool.mode === 'suck' && this.tools.isFiring() && (curTool.autoCompress || !State.bagFull())
    const muzzlePos = vacActive ? this.muzzleWorldPos() : null
    if (vacActive && muzzlePos) {
      const vacRange = (curTool!.range ?? 10.0) * State.vacBoost(curTool!)[1] + (State.up.magnet || 0) * CFG.Player.magnetPerLevel
      const hr = this.aimRay(vacRange)
      const visLen = hr.wall ? max(0.35, hr.t - 0.15) : vacRange
      this.vacuumFx.update(realDt, true, curTool!.tier || 1, [muzzlePos.x, muzzlePos.y, muzzlePos.z], [dirv.x, dirv.y, dirv.z], visLen, curTool!.coneRadius ?? 2.4)
    } else {
      this.vacuumFx.update(realDt, false, 1, null, null, 0, 0)
    }
    this.world.drawFx('vacuum', this.vacuumFx.all())
    // 强力磁吸：8 米内碎渣自动吸（和「吸渣范围」升级取大的）
    Debris.update(dt, this.player.x, this.player.y, this.player.z, max(State.magnetR(), Buffs.magnetRange()),
      () => this.canSuck(), (value, mat, cells) => this.onCollect(value, mat, cells), muzzlePos)
    if (!State.bagFull()) this.bagFullWarned = false

    // 倒料（爬塔模式下跳过粉碎机，main.lua 第 5986 行）
    const inRange = !Tower.active() && this.grinder.inRange(this.player.x, this.player.z)
    if (!Tower.active()) {
      if (inRange && State.bag.count > 0) {
        this.depositAcc += realDt * CFG.Grinder.depositRate
        const hop = this.grinder.hopperPos()
        const R = this.random
        while (this.depositAcc >= 1.0 && State.bag.count > 0) {
          this.depositAcc -= 1.0
          const [value, mat, cells] = State.takeFromBag()
          const e2 = this.eye(), a2 = this.aimDir()
          Debris.spawnFlyer(e2.x + a2.x * 0.7, e2.y - 0.75, e2.z + a2.z * 0.7,
            v(hop.x + (R() - 0.5) * 0.8, hop.y, hop.z + (R() - 0.5) * 0.6), mat, 1 + floor(R() * 3),
            () => this.grinder.feed(value, cells))
        }
        this.sfx('rubble_fall', { gain: 0.25, minGap: 0.35 })
      } else {
        this.depositAcc = 0.0
      }
      this.grinder.critScale = Buffs.critMul() // 暴击卡：暴击率 ×2
      this.grinder.update(realDt, State.grinderRate(), State.grinderPriceMul() * Buffs.priceMul()) // 双倍碎渣：售价 ×2
    }

    // 自由拆：拆平后重盖
    const main = this.site.main
    if (this.freeRebuildWait >= 0 && main) {
      this.freeRebuildWait -= realDt
      if (this.freeRebuildWait < 0) {
        Collapse.clear()
        this.player.pushOutOf(main)
        Debris.clearInside(main)
        main.startRebuild()
        // 重盖的楼碎渣只值 10%，道具也不再给现金（方案 1.3）
        main.incomeMul = this.siteIncomeMul * CFG.Econ.rebuildMul
        this.propCash = false
        this.toppleDone = false
        this.safesOpened = []
      }
    }
    for (const w of this.walls) {
      if (w.rebuildRow >= 0) {
        if (w.updateRebuild(realDt) && w === this.site.main) {
          // 自由拆重盖好了：室内道具重新摆一遍
          this.placeStreetProps()
          this.furnishMain()
        }
        if (this.player.insideWall(w)) this.player.pushOutOf(w)
      }
    }

    // 镜头
    this.lastCam = this.player.cameraPose(realDt, this.elapsed, this.lastCam)
    this.world.setCamera(this.lastCam)
    this.syncViewModel()

    // 广告超时计时 & 合同计时（看合同板 / 超时救援时暂停；局内直接开工具棚不暂停，从首页 / 暂停菜单进的工具棚暂停）
    const paused = modal && !(this.popups.isOpen('shop') && this.popups.origin() === null)
    // 爬塔的工期由 Tower 管（暂停条件不同：整备 / 卡片 / 广告 / 任何弹窗 / 分帧加载），合同那套计时这一帧不走
    const fr = Flow.frame(realDt, paused || Tower.active())
    if (this.saveAfterAd && !AdService.isBusy()) {
      this.saveAfterAd = false
      this.saveResume()
      if (Tower.active()) TowerSave.save()
    }
    // 只有超时才报（达标那一帧 fr.event = 'reached'，以前也报成了超时）
    if ((fr.event === 'offerOvertime' || fr.event === 'settleTimeout') && Contract.def) this.event('contract_timeout', { contract: Contract.def.id })
    if (fr.event === 'offerOvertime') this.showOvertime()
    else if (fr.event === 'settleTimeout') this.settleContract('timeout')
    this.announce(fr.achievements, fr.titles)
    // ≈ 原版 2bf27d7 第 5839–5849 行：爬塔每帧 Tower.Tick；没暂停时推进工期，达标 → 塌光残渣 → 通关卡，超时 → 失败卡
    Tower.tick(realDt)
    if (Tower.active() && !Tower.isPaused()) {
      if (Contract.working()) Buffs.tick(realDt)
      const ev = Contract.tick(realDt)
      if (ev === 'reached') {
        this.crumbleTowerRest()
        Tower.onReached()
      } else if (ev === 'timeout') {
        Tower.onTimeout()
      }
    }
    this.setTrainMark(Training.showMoveMark())

    // 准星信息
    this.updateAim(modal)
    this.inRangeNow = inRange
    // 世界标签
    this.updateLabels()
    this.ui.group = State.tool === 'dynamite' && !this.blast.armed() ? `编组 ${this.blast.group}` : null
    this.hud.update(realDt, this.tower ? this.tower.loading() : false)

    this.world.sync(realDt)
  }

  /** 触控「连续」被主循环关掉时（贴炸药）：Boot 接到 ui.pad */
  onLoopOff: (() => void) | null = null
  /** 切层清掉在按的触摸输入（原版 1.0.30 6aeb039 TouchPad.ResetInput） */
  onResetInput: (() => void) | null = null
  /** 编辑按键布局时按 Esc：取消编辑（≈ TouchPad.EndEdit(false)），Boot 接到 ui.pad */
  onPadEditEscape: (() => void) | null = null

  /** 准星信息 ≈ HandleUpdateInner 第 2688–2733 行 */
  private updateAim(modal: boolean) {
    const tool = this.tools.current() as ToolDef | null
    const aim = this.aim
    aim.text = undefined; aim.warn = false; aim.ok = false
    if (tool && !modal && tool.mode === 'suck') {
      const vacRange = (tool.range ?? 10.0) * State.vacBoost(tool)[1] + (State.up.magnet || 0) * CFG.Player.magnetPerLevel
      if (State.bagFull() && !tool.autoCompress) {
        aim.text = '袋满了，去粉碎机'
        aim.warn = true
      } else {
        aim.text = (State.bagFull() && tool.autoCompress) ? '黑洞压缩折现中' : `按住吸渣·${vacRange.toFixed(0)}米`
        aim.ok = true
      }
    } else if (tool && !modal && tool.mode !== 'place') {
      const reach = tool.range + State.toolBoost(tool)[2] + 0.6
      const r = this.aimRay(reach)
      const w = r.wall
      // 准星对着箱子：说明打不打得开
      const [cp, ct] = propsRaycast(this.eye(), this.aimDir(), reach)
      let crateText: string | undefined, crateWarn = false
      if (cp && cp.def.crate && (!w || ct < r.t)) [crateText, crateWarn] = Crates.aimText(cp.def.crate, tool)
      if (crateText) {
        aim.text = crateText; aim.warn = crateWarn; aim.ok = !crateWarn
      } else if (w) {
        const matKey = w.matAt(w.index(r.x, r.y, r.z))
        const def = CFG.Materials[matKey]
        const storeys = this.loadStoreys(w, r.x, r.y, r.z)
        const [loadMul, powerDrop] = this.loadPenalty(storeys, tool)
        if (w.protected) {
          aim.text = '保留建筑，别碰坏'
          aim.warn = true
        } else if (tool.power < def.hardness) {
          aim.text = `太硬，要${this.hardestNeeded(matKey).name}`
          aim.warn = true
        } else if (tool.power - powerDrop < def.hardness) {
          aim.text = '底墙太硬，前往上层！'
          aim.warn = true
        } else if (storeys >= 1 && !tool.vehicle) {
          aim.text = `承重层，伤害÷${(1 / loadMul).toFixed(1)}`
          aim.ok = true
        } else {
          aim.ok = true
        }
      }
      if (!modal) this.arsenal.aimText(tool, aim) // 原版第 5923–5934 行：超武自己的准星文字
    } else if (tool && !modal && tool.mode === 'place') {
      aim.ok = this.aimRay(tool.range + State.toolBoost(tool)[2]).wall !== null
    }
  }

  /** 世界标签 ≈ 第 2751–2787 行（6 号槽：开箱气泡名 / 训练目标，在 Crates.update / 训练场里设） */
  private updateLabels() {
    const H = this.hud
    const main = this.site.main
    if (Tower.active()) {
      // 原版 2bf27d7：爬塔不用清运，粉碎机招牌、工具棚浮牌、楼名 · 已拆% 都不出
      H.setLabel(1, null)
      H.setLabel(4, null)
      H.setLabel(2, null)
    } else {
    H.setLabel(1, this.grinder.labelPos(), this.grinder.queue > 0 ? '粉碎机 · 处理中…' : '粉碎机', GOLD)
    if (!levelSiteLoaded()) H.setLabel(4, v(SHED_POS.x, SHED_POS.y + 3.4, SHED_POS.z), this.isMobile ? '工具棚（暂停菜单里）' : '工具棚（B）', WHITE)
    else H.setLabel(4, null)
    if (main) {
      let text: string | undefined
      if (main.rebuildRow >= 0) text = '工人重盖中…'
      else if (this.freeRebuildWait >= 0) text = `拆平了！${ceil(this.freeRebuildWait)} 秒后重盖`
      else if (!Contract.working()) text = `${main.label} · 已拆 ${floor(main.progress() * 100 + 0.5)}%`
      H.setLabel(2, text ? main.topCenter() : null, text || '', WHITE)
    } else {
      H.setLabel(2, null)
    }
    }
    const prot = this.site.protected[0]
    // 原版 2bf27d7（11c7e0b）：大地块里没有单栋场地的保留建筑时，标第一栋还没拆光的保留楼（不一定是最近那栋，同原版）
    let protW: Wall | null = prot || null
    if (!protW && this.levelInfo) {
      // 原版 2bf27d7 第 5985 行：爬塔整图只标本层地块的保留楼（合同模式 isCurrentTowerPlotWall 恒为真）
      for (const w of this.walls) if (w.protected && w.solid > 0 && this.isCurrentTowerPlotWall(w)) { protW = w; break }
    }
    if (protW) H.setLabel(3, protW.topCenter(), '保留建筑，别碰坏', WARN)
    else H.setLabel(3, null)
    const sdef = this.site.def
    const lzones = this.levelInfo && this.levelInfo.level ? (this.levelInfo.level as any).zones as any[] | undefined : undefined
    if (sdef && sdef.zone && Contract.toppled === undefined && Collapse.toppleCount() === 0) {
      const z = sdef.zone
      H.setLabel(5, v((z.x0 + z.x1) * 0.5, 0.6, (z.z0 + z.z1) * 0.5), '倒向区域', GOLD)
    } else if (lzones && lzones.length > 0 && Contract.working() && Contract.special() === 'topple' && Contract.toppled === undefined) {
      // 原版 2bf27d7：大地块定向倒塌单倒之前，第一个落区中心也标「倒向区域」
      const z = lzones[0]
      const zx = z[0] === 'rect' ? LEVEL_OX + z[1] + z[3] * 0.5 : LEVEL_OX + z[1]
      const zz = z[0] === 'rect' ? LEVEL_OZ + z[2] + z[4] * 0.5 : LEVEL_OZ + z[2]
      H.setLabel(5, v(zx, 0.6, zz), '倒向区域', GOLD)
    } else if (sdef && sdef.charges && this.blast.count() === 0 && !this.blasted && main && main.progress() < 0.3 && Contract.special() !== 'training') {
      const c = sdef.charges[0]
      H.setLabel(5, v(c.x, 1.9, c.z), '炸药贴在柱子红叉处', WARN)
    } else {
      H.setLabel(5, null)
    }
    // 训练场的场景目标（≈ Training.Update 末尾 SetWorldLabel(6, …)，在开箱气泡名之后设，同一个槽）
    if (Training.isActive()) {
      const card = Training.card()
      if (card && card.target && !this.isModal()) H.setLabel(6, card.target.pos, '▼ ' + (card.target.text || ''), GOLD)
      else H.setLabel(6, null)
    }
  }

  // ================================================================== 性能（≈ perfTick / togglePerf，测试期面板）
  private perfTick(dt: number) {
    const p = this.perf
    p.k = (p.k % 120) + 1
    p.dts[p.k - 1] = dt * 1000
    p.logic[p.k - 1] = this.updateMs
    if (this.updateMs > p.maxLogic) p.maxLogic = this.updateMs
    p.frames++
    p.since += dt
    p.t += dt
    if (!p.on || p.t < 0.5) return
    p.t = 0
    const n = p.dts.length
    let sum = 0, lsum = 0, lmax = 0
    for (let i = 0; i < n; i++) { sum += p.dts[i]; lsum += p.logic[i]; if (p.logic[i] > lmax) lmax = p.logic[i] }
    const sorted = p.dts.slice().sort((a, b) => a - b)
    const low1 = sorted[max(0, n - 1 - floor(n * 0.01))]
    if (p.since > 3 && low1 > p.worst1) p.worst1 = low1
    const avg = sum / n
    const active = this.district.loaded() ? this.district.activeCells() : 0
    this.hud.perf = `FPS ${(1000 / avg).toFixed(0)}（1%低 ${(1000 / low1).toFixed(0)}，本局最差 ${p.worst1 > 0 ? (1000 / p.worst1).toFixed(0) : 0}）· 帧 ${avg.toFixed(1)} ms · 逻辑 ${(lsum / n).toFixed(1)} / 峰 ${lmax.toFixed(1)} ms\n` +
      `活跃 ${(active / 10000).toFixed(1)} 万格 · 碎渣 ${Debris.pieceCount()} · 塌落 ${Collapse.count()} · ${p.since.toFixed(0)} 秒`
  }

  togglePerf() {
    const p = this.perf
    p.on = !p.on
    p.dts = []; p.logic = []; p.k = 0; p.t = 0; p.since = 0; p.worst1 = 0; p.frames = 0; p.maxLogic = 0
    if (!p.on) this.hud.perf = null
  }

  /** 测试用：全部合同解锁 + 这一局拿到全部工具、本单资金 100 万 ≈ unlockAllForTest */
  unlockAllForTest() {
    State.unlockAllForTest()
    this.ui.shop.rev++
    this.ui.boardRev++
    this.sfx('coin_ding')
    this.hud.showToast('测试：全部解锁', GOOD, 2.4)
  }

  /** 设置里「清空存档重来」≈ Settings onReset */
  async resetProgress() {
    State.reset()
    Resume.clear()
    Records.reset()
    Records.save()
    TowerSave.reset() // 原版 Settings onReset：塔存档一起清
    if (Tower.active()) {
      Tower.exit() // → restoreFromTower：回首页背景
      this.hud.showToast('进度已重置', WHITE, 1.5)
      return
    }
    this.equip('hammer')
    await this.ensureContractAssets(Flow.homeBackdropContract())
    this.loadHomeBackdrop()
    this.openHome()
    this.hud.showToast('进度已重置', WHITE, 1.5)
  }

  /** 测试区「下一张关卡样机」：装第 21–80 单的大地块，站到入口（≈ GameDebug.NextLevel） */
  private debugLevelNo = 20
  async debugNextLevel() {
    this.debugLevelNo = this.debugLevelNo >= 80 ? 21 : this.debugLevelNo + 1
    if (Contract.working()) Contract.abandon()
    this.popups.closeAll()
    const id = CONTRACT_ORDER.find(c => CONTRACTS[c].level === this.debugLevelNo)
    if (id) await this.ensureContractAssets(id)
    const info = this.loadLevelScene(this.debugLevelNo)
    if (!info) return
    this.player.teleport(info.start.x, info.start.z, 0)
    this.player.yaw = 0; this.player.pitch = 0
    this.hud.showToast(`关卡样机#${this.debugLevelNo}`, GOLD, 4.0)
  }

  /**
   * 切后台 / 失去焦点：存一份中途存档 ≈ HandleInputFocus。原版 7dfc5a9：看视频时失焦不当场存（避免和弹视频抢同一帧），
   * 视频结束后下一帧补存（saveAfterAd，updateInner 里）；force = 页面要关了（onDestroy / WebGL 丢了）照样马上存
   */
  onHide(force = false) {
    // 爬塔（原版 Stop() 先 Tower.OnStop()；233 切后台只落盘，页面要关了才 onStop）：还在路上的碎块金币先折进钱包
    if (Tower.active()) {
      this.tower.flushPendingCoins()
      TowerSave.save()
      if (force) Tower.onStop()
    }
    if (!force && AdService.isBusy()) {
      this.saveAfterAd = true
      return
    }
    this.saveResume()
    if (State.dirty) State.save()
  }
  /** 看视频时切走了：视频结束后补存一次中途存档（原版 saveAfterAd_） */
  saveAfterAd = false

  // ================================================================== 调试口（globalThis.__chailou，自动测试用；≈ GameDebug 的一部分）
  debugApi() {
    const g = this
    return {
      game: g,
      state: State, contract: Contract, run: Run, crates: Crates, buffs: Buffs, training: Training, records: Records, ads: AdService, adOffers: AdOffers,
      district: g.district, debris: Debris, collapse: Collapse, flow: Flow,
      /** 出手一次（不看出手节奏） */
      impact(toolId: string, charge = 0) { const d = State.toolDef(toolId); if (d) g.onImpact(d, charge) },
      place(x: number, z: number, yaw?: number, pitch?: number, y?: number) {
        g.player.teleport(x, z, y)
        if (yaw !== undefined) g.player.yaw = yaw
        if (pitch !== undefined) g.player.pitch = pitch
      },
      equipForce(id: string) {
        State.owned[id] = true
        const def = State.toolDef(id)
        if (State.tool !== id) g.prevTool = State.tool
        State.tool = id
        g.tools.equip(id)
        g.player.setVehicle(!!(def && def.vehicle))
      },
      start: (id: string) => g.requestStart(id),
      begin: () => g.beginContract(),
      settle: () => g.settleContract('settle'),
      setTimeLeft: (t: number) => { Contract.timeLeft = t },
      detonate: () => g.detonate(),
      hold: (on: boolean) => { g.forceHeld = on },
      move: (mx: number, mz: number) => { g.debugMove = mx || mz ? [mx, mz] : null },
      /** 世界坐标处打掉一团（测试切口、柱子） */
      damage(x: number, y: number, z: number, radius: number, settle = true) {
        let n = 0
        for (const w of g.walls.slice()) {
          const r = w.applyDamage(x, y, z, radius, 999, 9, null, null, null, null)
          if (r.destroyed.length > 0) {
            g.scatter(w, r.destroyed, 0, 0.5, -1, 0.6, 1.0)
            g.lootSafes(w, r.destroyed)
            g.hurtProtected(w, r.destroyed.length)
            Flow.noteCells(r.destroyed.length)
            n += r.destroyed.length
            if (settle) g.settleStructure(w)
          }
        }
        return n
      },
      placeMarkedCharges() {
        const def = g.site.def
        if (!def || !def.charges) return 0
        for (const c of def.charges) g.blast.place(v(c.x, c.y, c.z), v(c.nx, 0, c.nz), g.dynamiteDef().maxCharges)
        return g.blast.count()
      },
      cheatClear() {
        const w = g.site.main
        if (!w) return
        const rest = w.crumbleAll()
        Debris.collapse(w, rest, 1.0)
        w.cleared = true
        Contract.delivered = w.total * 0.95
      },
      resumeSave: () => g.saveResume(),
      loadLevel: (no: number) => g.loadLevelScene(no),
      togglePerf: () => g.togglePerf(),
      unlockAll: () => g.unlockAllForTest(),
      popups: () => g.popups.list(),
      toasts: () => g.hud.log.map(t => t.text),
      // 爬塔（≈ GameDebug.TowerStart / TowerWin / TowerFail / TowerSetCoins / TowerSetConsecFails）
      tower: Tower, towerSave: TowerSave, towerCards: TowerCards, towerGlue: g.tower,
      towerStart: (n: number) => Tower.startFloor(n),
      towerWin: () => { g.crumbleTowerRest(); Tower.onReached() },
      towerFail: () => Tower.onTimeout(),
      towerSetCoins: (n: number) => {
        TowerSave.data.coins = Math.max(0, Math.floor(n || 0))
        if (Tower.active()) State.coins = TowerSave.data.coins
        TowerSave.save()
      },
      towerSetConsecFails: (k: number) => { TowerSave.data.consecFails = Math.max(0, Math.floor(k || 0)); TowerSave.save() },
      // 爬塔 M2（验收截图 / 场景测试用）：特效、武器等级、拥有、放大招
      towerFx: TowerFx,
      // 爬塔 M4a：超武框架（分帧队列统计 / 调试）
      arsenal: g.arsenal, towerArsenal: TowerArsenal,
      towerOwn: (id: string) => { TowerSave.ownWeapon(id, false); TowerSave.syncToState(State as any, Run as any) },
      towerSetWeaponLevel: (id: string, lv: number) => TowerSave.setWeaponLevel(id, lv),
      skill: () => g.fireUltimate(),
      // 爬塔 M3（验收截图 / 性能场景用）：楼层表、整图清单
      towerTune: TowerTune,
      plotInfo: (no: number) => levelSitePlotInfo(no),
    }
  }
}

function now(): number {
  return typeof performance !== 'undefined' ? performance.now() : Date.now()
}
