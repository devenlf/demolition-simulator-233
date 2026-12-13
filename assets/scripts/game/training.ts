// ≈ Game/Training.lua 的逻辑部分：新手训练场（首页「新手教程」进，不强制）——一条小街上 15 站，一站教一样，每一步都能跳过，随时能退出。
//   不算在 80 单里：不计星、不进成绩；做完记 State.tutorialDone（首页小按钮的红点消失）。
//   训练场里钱不够时自动补（训练场补贴），广告免费领（AdService.freeMode，不放视频）。
// 这里管：15 站的步骤数据、完成判定、跳过补给、补贴、事件计数（note*）、任务卡上的字和「目标在哪、指哪个界面按钮」。
// 界面（任务卡、黄框箭头、头顶标签）和场景（场地、黄圈）在集成层：每帧读 Training.card()。
// 场地坐标照 Game/TrainYard.lua 第 19–31 行（世界米：x 沿街西负东正，z 朝北；玩家从 (0, -7.2) 出发）。
import { AdService } from './ads'
import { Contract } from './contract'
import { Crates, CrateInst } from './crates'
import { formatNum, hooks, Vec3 } from './hooks'
import { Run } from './run'
import { State } from './state'
import { Upkeep } from './upkeep'

/** 训练场各站的位置（TrainYard.lua 第 19–31 行） */
export const TRAIN_YARD = {
  MOVE_MARK: { x: -4.6, z: -3.4, r: 1.1 }, // 第 1 站：走到这个黄圈
  WALL: { x0: -8.0, x1: -3.0, z: 3.0, brickX1: -4.5 }, // 练习墙：x0..brickX1 红砖，往右混凝土
  PAVILION: { x: 0.5, z: 5.0 }, // 砖柱门架中心（左柱在 x -1.0..-0.5）
  CRATES: {
    wood: { x: 4.0, z: 2.7 },
    toolbox: { x: 5.4, z: 2.7 },
    safe: { x: 6.8, z: 2.7 },
    gold: { x: 8.2, z: 2.4 },
  } as Record<string, { x: number; z: number }>,
  BOOTH: { x: 11.0, z: 5.5 }, // 岗亭中心
  PIER: { x: 15.25, z: 4.75 }, // 水泥墩中心
  KEEP: { x: 20.5, z: 5.5 }, // 保留小仓库中心
}

/** 训练场里的墙名（TrainYard 的蓝图名，判定 hit / fall 用） */
export const TRAIN_WALL = 'train_wall'
export const TRAIN_PAVILION = 'train_pavilion'

/** 集成层给训练场的动作（原版 Training.Init 的 ctx） */
export interface TrainingCtx {
  isMobile(): boolean
  /** 换上某件工具 */
  equip(id: string): void
  /** 借一件工具（买下不扣钱），equip = 顺手换上 */
  grant(id: string, equip: boolean): void
  /** 脱困冷却清零 */
  resetUnstuck(): void
  /** 一共脱困了几次 */
  unstuckCount(): number
  /** 粉碎机头顶的位置 */
  grinderPos(): Vec3 | null
  /** 已贴了几包炸药 */
  blastCount(): number
  /** 退出训练（回首页） */
  exit(): void
  /** 训练场上的结构（练习墙、门架、岗亭、水泥墩、保留小仓库），量拆除率用 */
  walls(): { protected?: boolean; total: number; solid: number; vol?: number }[]
  /** 玩家现在的状态 */
  player(): { x: number; y: number; z: number; grounded: boolean; vehicle: boolean }
}

/** 一站 */
export interface TrainStep {
  key: string
  title: string
  /** 电脑上的说明 */
  pc: string
  /** 手机上的说明（没有就用 pc） */
  mobile?: string
  /** 讲解步：卡片上出这个按钮（「明白了」） */
  button?: string
  setup?: () => void
  check: () => boolean
  progress?: () => string
  /** 场景里的目标（头顶「▼ 文字」） */
  target?: () => { pos: Vec3; text: string } | null
  /** 界面上的目标（黄框 + 跳动箭头）：tool:<工具 id> 工具栏那一格 / hud_upgrade 右上「升级」/ hud_unstuck「脱困」/ hud_settle「收工结算」 */
  ui?: () => string | null
  /** 跳过这一步时补上后面要用的东西 */
  skip?: () => void
}

interface TrainState {
  active: boolean
  /** 这一轮已经收工验收 */
  done: boolean
  /** 当前第几步（1..15） */
  i: number
  /** 这一步做了多久 */
  t: number
  /** 这一步刚完成：停 0.8 秒显示「完成」再进下一步 */
  okT: number
  /** 第 13 站起工具栏出炸药 */
  blast: boolean
  /** 这一步的计数 */
  c: Record<string, any>
  crates: Record<string, CrateInst | null>
  /** 一共补了多少钱 */
  subsidy: number
  skipped: number
}

const T: TrainState = { active: false, done: false, i: 0, t: 0, okT: -1, blast: false, c: {}, crates: {}, subsidy: 0, skipped: 0 }
let ctx_: Partial<TrainingCtx> = {}

const tick = (b: boolean) => (b ? '✓' : '○')
const mobile = () => (ctx_.isMobile ? ctx_.isMobile() : false)

/** 训练场补贴：钱不够 need 就补到 need */
function topUp(need: number) {
  if (State.coins >= need) return
  const add = need - State.coins
  State.coins = need
  T.subsidy += add
  hooks.pulseCoins()
  hooks.toast(`补贴+${formatNum(add)}`, 'gold', 1.6)   // 原版 bbb1d77（≤10 字）
}

const price = (id: string) => Run.toolPrice(id) ?? 0

/** 工具等级 + 通用升级的总和（第 6 站看它有没有涨） */
function levelSum(): number {
  let n = 0
  for (const k of Object.keys(State.up || {})) n += Number(State.up[k]) || 0
  for (const k of Object.keys(State.toolLv || {})) n += Number(State.toolLv[k]) || 0
  return n
}

/** 箱子开没开（开了就从列表里拿掉了） */
function opened(c: CrateInst | null | undefined): boolean {
  if (!c) return false
  return Crates.opened()[c.key] === true
}

function spawnCrate(t: string): CrateInst | null {
  const cur = T.crates[t]
  if (cur) return cur
  const p = TRAIN_YARD.CRATES[t]
  const c = Crates.spawnAt(t, p.x, p.z, 0.0)
  T.crates[t] = c
  return c
}

const W = TRAIN_YARD.WALL
const v3 = (x: number, y: number, z: number): Vec3 => ({ x, y, z })

// ============================================================================ 15 站（原版 Training.lua 第 120–317 行）
export const TRAIN_STEPS: TrainStep[] = [
  {
    key: 'move', title: '走动和跳跃',
    pc: 'WASD 走进前面地上的黄圈，再按空格跳一下。鼠标转视角。',
    mobile: '左下摇杆走进前面地上的黄圈，再点右下「跳」。右半屏滑动转视角。',
    check: () => T.c.reached === true && T.c.jumped === true,
    progress: () => `${tick(T.c.reached)} 走到黄圈　${tick(T.c.jumped)} 跳一下`,
    target: () => ({ pos: v3(TRAIN_YARD.MOVE_MARK.x, 0.9, TRAIN_YARD.MOVE_MARK.z), text: '走到这里' }),
  },
  {
    key: 'smash', title: '砸墙',
    pc: '对准红砖墙按住左键连砸。再砸一下右边灰色的混凝土——砸不动，就是工具不够硬。',
    mobile: '对准红砖墙按住右下出手键连砸。再砸一下右边灰色的混凝土——砸不动，就是工具不够硬。',
    check: () => (T.c.brick || 0) >= 8 && T.c.hard === true,
    progress: () => `砸掉红砖 ${Math.min(8, Math.floor(T.c.brick || 0))}/8　${tick(T.c.hard)} 试砸混凝土`,
    target: () => {
      if ((T.c.brick || 0) < 8) return { pos: v3((W.x0 + W.brickX1) * 0.5, 2.9, W.z), text: '红砖墙' }
      return { pos: v3((W.brickX1 + W.x1) * 0.5, 2.9, W.z), text: '混凝土' }
    },
  },
  {
    key: 'collect', title: '收碎渣',
    pc: '砸下来的碎渣走近就自动吸进渣土袋（左上角）。把地上的碎渣捡起来，不够就再砸几下。',
    setup: () => { T.c.del0 = Contract.delivered },
    check: () => State.bag.count + (Contract.delivered - (T.c.del0 || 0)) >= 8,
    progress: () => `渣土袋 ${Math.min(8, State.bag.count)}/8`,
    target: () => ({ pos: v3((W.x0 + W.brickX1) * 0.5, 0.8, W.z - 1.0), text: '碎渣' }),
  },
  {
    key: 'sell', title: '卖钱',
    pc: '背着碎渣走到左边粉碎机的黄线里，自动倒料，碎渣马上变成钱（偶尔暴击 ×2、×5）。',
    setup: () => { T.c.del0 = Contract.delivered; T.c.bag0 = State.bag.count },
    check: () => {
      const got = Contract.delivered - (T.c.del0 || 0)
      return got >= 6 || (got > 0 && State.bag.count === 0)
    },
    progress: () => `已倒料 ${Math.floor(Contract.delivered - (T.c.del0 || 0))} 块 · 本单资金 ${formatNum(State.coins)}`,
    target: () => {
      // 指料斗那一截（粉碎机头顶已经有大字招牌，别叠在一起）——原版 bf6a7dc：grinderPos() 往下 1.5 米、「走进黄线倒料」
      const p = ctx_.grinderPos ? ctx_.grinderPos() : null
      return p ? { pos: v3(p.x, p.y - 1.5, p.z), text: '走进黄线倒料' } : null
    },
  },
  {
    key: 'buy', title: '买工具',
    pc: '每单开工只带入门工具，其他用这单卖渣的钱买。点底部标着价格的「大锤」，一点就买下。',
    setup: () => topUp(price('sledge') + 10),
    check: () => State.hasTool('sledge'),
    progress: () => `大锤 ${formatNum(price('sledge'))} 金币 · 本单资金 ${formatNum(State.coins)}`,
    ui: () => 'tool:sledge',
    skip: () => { if (ctx_.grant) ctx_.grant('sledge', true) },
  },
  {
    key: 'upgrade', title: '升级',
    pc: '点右上黄色「升级」：给工具升级加伤害，或买臂力、渣土袋等通用升级。随便升一级。',
    setup: () => {
      T.c.sum0 = levelSum()
      topUp(80)
    },
    check: () => levelSum() > (T.c.sum0 || 0),
    progress: () => '本单资金 ' + formatNum(State.coins),
    ui: () => 'hud_upgrade',
  },
  {
    key: 'collapse', title: '楼塌了',
    pc: '用大锤从下面砸断门架左边的砖柱，上面没了支撑就塌——砸断马上退开，别站在下面！',
    setup: () => {
      if (State.hasTool('sledge') && State.tool !== 'sledge' && ctx_.equip) ctx_.equip('sledge')
    },
    check: () => (T.c.fall || 0) >= 6,
    progress: () => ((T.c.fall || 0) > 0 ? '塌下来了！' : '砸断一根柱子'),
    target: () => ({ pos: v3(TRAIN_YARD.PAVILION.x - 1.25, 2.8, TRAIN_YARD.PAVILION.z), text: '砸断这根柱子' }),
  },
  {
    key: 'unstuck', title: '脱困',
    pc: '卡住出不来时点右上「脱困」（或按 R）回到起点，渣和工具都不丢。点一下试试。',
    mobile: '卡住出不来时点右上「脱困」回到起点，渣和工具都不丢。点一下试试。',
    setup: () => {
      if (ctx_.resetUnstuck) ctx_.resetUnstuck()
      T.c.n0 = ctx_.unstuckCount ? ctx_.unstuckCount() : 0
    },
    check: () => (ctx_.unstuckCount ? ctx_.unstuckCount() : 0) > (T.c.n0 || 0),
    ui: () => 'hud_unstuck',
  },
  {
    key: 'upkeep', title: '耗材',
    pc: '借你一把「电锤」：打得穿混凝土，但每下都扣电费，钱花光就打不动（手工工具不花钱）。打掉一块混凝土。',
    setup: () => {
      if (ctx_.grant) ctx_.grant('drill', true)
      topUp(80)
      T.c.up0 = Upkeep.total()
    },
    check: () => (T.c.concrete || 0) >= 8 && Upkeep.total() > (T.c.up0 || 0),
    progress: () =>
      `打掉混凝土 ${Math.min(8, Math.floor(T.c.concrete || 0))}/8 · 已扣电费 ${formatNum(Math.max(0, Upkeep.total() - (T.c.up0 || 0)))}`,
    target: () => ({ pos: v3((W.brickX1 + W.x1) * 0.5, 2.9, W.z), text: '用电锤打这里' }),
  },
  {
    key: 'crates', title: '开箱',
    pc: '木箱随便砸；铁皮工具箱要大锤；保险柜要电锤。开出金币和发光的道具气泡，走过去就捡。',
    setup: () => {
      spawnCrate('wood'); spawnCrate('toolbox'); spawnCrate('safe')
      T.c.pick0 = Crates.pickCount || 0
      topUp(60)
    },
    check: () => opened(T.crates.wood) && opened(T.crates.toolbox) && opened(T.crates.safe) && (Crates.pickCount || 0) > (T.c.pick0 || 0),
    progress: () =>
      `木箱 ${tick(opened(T.crates.wood))}　工具箱 ${tick(opened(T.crates.toolbox))}　保险柜 ${tick(opened(T.crates.safe))}　捡道具 ${tick((Crates.pickCount || 0) > (T.c.pick0 || 0))}`,
    target: () => {
      for (const k of ['wood', 'toolbox', 'safe']) {
        const c = T.crates[k]
        if (c && !opened(c)) {
          const p = TRAIN_YARD.CRATES[k]
          return { pos: v3(p.x, 1.3, p.z), text: Crates.TYPES[k].label }
        }
      }
      const b = Crates.bubbles()[0]
      if (b) return { pos: v3(b.x, b.y + 0.7, b.z), text: '捡道具' }
      return null
    },
  },
  {
    key: 'gold', title: '金色军火箱',
    pc: '金色箱开出高级武器，看视频本单能用（训练场免费）。砸开它领「火箭筒」，对着岗亭打一发！',
    setup: () => {
      const c = spawnCrate('gold')
      if (c && !opened(c)) c.tool = 'ad_rocket'
    },
    check: () => (T.c.trial || 0) >= 1,
    progress: () => {
      if (!opened(T.crates.gold)) return '砸开金色箱'
      if (!State.trialTool) return '在弹窗里领武器'
      return '对着岗亭打一发'
    },
    target: () => {
      if (!opened(T.crates.gold)) {
        const p = TRAIN_YARD.CRATES.gold
        return { pos: v3(p.x, 1.4, p.z), text: '金色军火箱' }
      }
      const b = TRAIN_YARD.BOOTH
      return { pos: v3(b.x, 3.3, b.z), text: '岗亭' }
    },
  },
  {
    key: 'vehicle', title: '重型机械',
    pc: '借你一台「挖掘机」：点工具栏上的它开上去，砸混凝土岗亭。换别的工具就下车。',
    setup: () => {
      if (ctx_.grant) ctx_.grant('excavator', false)
      topUp(300) // 挖掘机每铲扣油费
    },
    check: () => (T.c.vcells || 0) >= 30,
    progress: () => {
      const p = ctx_.player ? ctx_.player() : null
      if (!p || !p.vehicle) return '先开上挖掘机'
      return `挖掘机砸掉 ${Math.min(30, Math.floor(T.c.vcells || 0))}/30 格`
    },
    target: () => ({ pos: v3(TRAIN_YARD.BOOTH.x, 3.3, TRAIN_YARD.BOOTH.z), text: '岗亭' }),
    ui: () => {
      const p = ctx_.player ? ctx_.player() : null
      if (p && p.vehicle) return null
      return 'tool:excavator'
    },
  },
  {
    key: 'blast', title: '炸药',
    pc: '拿「炸药」对准水泥墩上的两个红叉各贴一包，按 F 引爆，赶紧退开！引爆时按包扣钱。',
    mobile: '拿「炸药」对准水泥墩上的两个红叉各贴一包，点「引爆」，赶紧退开！引爆时按包扣钱。',
    setup: () => {
      T.blast = true
      topUp(60)
    },
    check: () => (T.c.blasts || 0) >= 1,
    progress: () => {
      const n = ctx_.blastCount ? ctx_.blastCount() : 0
      if (n > 0) return `已贴 ${n} 包 · ${mobile() ? '点「引爆」' : '按 F 引爆'}`
      return '贴炸药'
    },
    target: () => ({ pos: v3(TRAIN_YARD.PIER.x, 3.0, TRAIN_YARD.PIER.z), text: '贴在红叉上' }),
    ui: () => (State.tool === 'dynamite' ? null : 'tool:dynamite'),
  },
  {
    key: 'special', title: '特殊验收',
    pc: '有的单旁边是「保留建筑」（右边小仓库）：碰坏扣钱，零损伤才满星。定向倒塌单要让它倒进黄色区域。',
    button: '明白了',
    check: () => T.c.confirmed === true,
    target: () => ({ pos: v3(TRAIN_YARD.KEEP.x, 4.4, TRAIN_YARD.KEEP.z), text: '这就是保留建筑' }),
  },
  {
    key: 'settle', title: '收工验收',
    pc: '拆除率到线就能收工，清运率、剩余工期再各加一星。收工后本单的钱和工具全部清零。点上方「收工结算」。',
    check: () => T.done,
    ui: () => 'hud_settle',
  },
]

/** 任务卡上要画的东西（集成层每帧读） */
export interface TrainCard {
  /** 「新手训练 i/15」 */
  no: string
  /** 进度条 0–100 */
  barPct: number
  title: string
  body: string
  progress: string
  /** 刚完成这一步（亮「✓ 完成！」） */
  done: boolean
  /** 讲解步的按钮文字（没有 = 不出按钮） */
  button: string | null
  /** 出不出「跳过这步」（最后一站不出） */
  canSkip: boolean
  /** 场景目标（头顶「▼ 文字」）；有弹窗时集成层自己藏 */
  target: { pos: Vec3; text: string } | null
  /** 界面目标 id（见 TrainStep.ui） */
  ui: string | null
}

function enter(i: number) {
  T.i = i
  T.t = 0.0
  T.okT = -1.0
  T.c = {}
  const s = TRAIN_STEPS[i - 1]
  if (s && s.setup) s.setup()
  AdService.logEvent('training_step', { step: i, key: s ? s.key : '' })
}

/** 进下一步（做完 / 跳过） */
function advance() {
  if (T.i >= TRAIN_STEPS.length) return
  hooks.sfx('coin_ding', { gain: 0.6 })
  enter(T.i + 1)
}

export const Training = {
  STEPS: TRAIN_STEPS,
  state: T,

  /** 接上集成层的动作 */
  init(ctx: Partial<TrainingCtx>) {
    ctx_ = ctx || {}
  },

  /** 开始训练（场地已经装好、合同已经开工） */
  start() {
    T.active = true
    T.done = false
    T.blast = false
    T.crates = {}
    T.subsidy = 0
    T.skipped = 0
    AdService.freeMode = true
    enter(1)
    AdService.logEvent('training_start', {})
  },

  /** 收起训练（离开训练场：换单、回首页背景、退出） */
  stop() {
    if (!T.active) return
    T.active = false
    T.blast = false
    AdService.freeMode = false
  },

  isActive(): boolean {
    return T.active
  },

  /** [当前第几步, 步骤键] */
  step(): [number, string | undefined] {
    const s = TRAIN_STEPS[T.i - 1]
    return [T.i, s ? s.key : undefined]
  },

  /** 工具栏出不出炸药（第 13 站起） */
  blastAllowed(): boolean {
    return T.active && T.blast
  },

  /** 合同条上出不出「收工结算」（最后一站） */
  canSettle(): boolean {
    return T.active && T.i >= TRAIN_STEPS.length
  },

  /** 第 1 站要画黄圈（集成层据此摆 / 收黄圈） */
  showMoveMark(): boolean {
    return T.active && T.i === 1
  },

  /** 跳过这一步（补上后面要用的东西，比如没买的大锤） */
  skip() {
    if (!T.active || T.i >= TRAIN_STEPS.length) return
    const s = TRAIN_STEPS[T.i - 1]
    if (s && s.skip) s.skip()
    T.skipped += 1
    AdService.logEvent('training_skip', { step: T.i, key: s ? s.key : '' })
    advance()
  },

  /** 讲解步的「明白了」 */
  confirm() {
    if (!T.active) return
    T.c.confirmed = true
  },

  /** 退出训练（回首页，不算完成） */
  exit() {
    if (!T.active) return
    AdService.logEvent('training_exit', { step: T.i })
    if (ctx_.exit) ctx_.exit()
    else Training.stop()
  },

  /** 训练场收工验收了（收工流程里调）：记已完成，收起任务卡 */
  finish() {
    T.done = true
    State.tutorialDone = true
    State.dirty = true
    AdService.logEvent('training_done', { skipped: T.skipped, subsidy: T.subsidy })
    Training.stop()
  },

  // ------------------------------------------------------------------ 集成层发来的事件
  /** 命中：墙名、打掉几格、被挡（太硬）、材质 */
  noteHit(wallName: string, n: number, blocked: boolean, mat: string) {
    if (!T.active) return
    const cnt = T.c
    if (wallName !== TRAIN_WALL) return
    if (mat === 'brick') cnt.brick = (cnt.brick || 0) + n
    if (mat === 'concrete') {
      cnt.concrete = (cnt.concrete || 0) + n
      if (blocked && n === 0) cnt.hard = true
    }
  },
  /** 塌落：墙名、塌了几格 */
  noteFall(wallName: string, n: number) {
    if (!T.active) return
    if (wallName === TRAIN_PAVILION) T.c.fall = (T.c.fall || 0) + (n || 0)
  },
  /** 开着重型机械打掉几格 */
  noteVehicle(n: number) {
    if (!T.active) return
    T.c.vcells = (T.c.vcells || 0) + (n || 0)
  },
  /** 试用武器打掉几格 */
  noteTrial(n: number) {
    if (!T.active) return
    if ((n || 0) > 0) T.c.trial = (T.c.trial || 0) + n
  },
  /** 起爆了一轮 */
  noteBlast() {
    if (!T.active) return
    T.c.blasts = (T.c.blasts || 0) + 1
  },

  /** 训练场的拆除量：整块场地（保留小仓库不算），给合同条和验收单用（Contract.setup 的 measure） */
  measure(): { total: number; gone: number; mainTotal: number; mainGone: number } {
    let total = 0, gone = 0
    for (const w of ctx_.walls ? ctx_.walls() : []) {
      if (!w.protected) {
        const v = w.vol ?? 1
        total += w.total * v
        gone += (w.total - w.solid) * v
      }
    }
    return { total, gone, mainTotal: total, mainGone: gone }
  },

  /** 测试 / 截图：直接跳到第 i 步（前面的步骤按跳过处理） */
  goto(i: number) {
    if (!T.active) return
    while (T.i < i && T.i < TRAIN_STEPS.length) Training.skip()
  },

  // ------------------------------------------------------------------ 每帧
  /** 每帧推进：第 1 站位置判定、开箱站补气泡、补贴、完成判定。modal = 有弹窗（任务卡藏起来，判定照走） */
  update(dt: number) {
    if (!T.active) return
    T.t += dt
    const s = TRAIN_STEPS[T.i - 1]
    if (!s) return
    // 第 1 站：走到黄圈、跳一下
    if (s.key === 'move' && ctx_.player) {
      const p = ctx_.player()
      const m = TRAIN_YARD.MOVE_MARK
      const dx = p.x - m.x, dz = p.z - m.z
      if (Math.sqrt(dx * dx + dz * dz) <= m.r + 0.2) T.c.reached = true
      if (!p.grounded && p.y > 0.25) T.c.jumped = true
    }
    // 开箱站：三个都开了却一个道具都没冒出来（只开出金币），补一个气泡
    if (s.key === 'crates' && opened(T.crates.wood) && opened(T.crates.toolbox) && opened(T.crates.safe) &&
      (Crates.pickCount || 0) <= (T.c.pick0 || 0) && Crates.bubbles().length === 0 && !T.c.bubbleGiven) {
      T.c.bubbleGiven = true
      const p = TRAIN_YARD.CRATES.toolbox
      Crates.spawnBubble('buff', p.x, 0.85, p.z, { buff: 'speed', seconds: 20 })
    }
    // 训练场补贴：钱快花光了就补一点（买、升级、耗材都不卡住）
    if (T.i >= 5 && T.i < TRAIN_STEPS.length && State.coins < 25 && T.t > 1.0) topUp(120)
    // 完成判定（停 0.8 秒显示「完成」）
    if (T.okT >= 0) {
      T.okT += dt
      if (T.okT >= 0.8) advance()
    } else if (s.check() && T.i < TRAIN_STEPS.length) {
      T.okT = 0.0
      hooks.sfx('pickup_pop', { gain: 0.8 })
    }
  },

  /** 任务卡现在该画什么（没在训练返回 null） */
  card(): TrainCard | null {
    const s = TRAIN_STEPS[T.i - 1]
    if (!T.active || !s) return null
    const n = TRAIN_STEPS.length
    return {
      no: `新手训练 ${T.i}/${n}`,
      barPct: Math.floor(((T.i - 1) * 100) / n + 0.5),
      title: s.title,
      body: AdService.adWording(mobile() && s.mobile ? s.mobile : s.pc), // 233 版：不支持激励视频时去掉「看视频」说法
      progress: s.progress ? s.progress() : '',
      done: T.okT >= 0,
      button: s.button || null,
      canSkip: T.i < n,
      target: s.target ? s.target() : null,
      ui: s.ui ? s.ui() : null,
    }
  },

  /** 测试用：回到初始状态 */
  _resetForTest() {
    T.active = false; T.done = false; T.i = 0; T.t = 0; T.okT = -1; T.blast = false; T.c = {}; T.crates = {}; T.subsidy = 0; T.skipped = 0
    ctx_ = {}
  },
}
