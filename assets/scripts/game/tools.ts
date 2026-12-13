// 手持工具的出手节奏与姿态 ≈ 原版 Game/Tools.lua 的逻辑部分（模型在渲染层 viewmodel）。
// 模式：挥击（大锤可蓄力）/ 连续出手（电锤、风镐、切割机、液压剪、神装）/ 远程吸渣 / 放置（炸药）/ 载具（挖掘机、长臂机、铁球吊车）。
// 命中在挥到位那一帧（或连续出手的每一拍）回调 onImpact(tool, charge)。
// 每帧 update 之后，pose 里是视图模型的姿态（相机局部坐标，原版 UrhoX 左手系；角度为度），渲染层照着摆。
//
// 爬塔（原版 2bf27d7 Tools.lua，主循环通过 tower 钩子告诉这里「在不在塔里 / 冷却停没停 / 单武器冷却倍率」）：
//   · 出手冷却分开记：合同模式所有工具共用一份（CONTRACT_CD_KEY），爬塔每把武器一份（"tower:<id>"），
//     爬塔里按 State.ToolCdMul（Tower.ToolCdMul）折算：冷却按 dt / 倍率走（第 1358–1378 行 tickToolCds）；暂停（整备 / 卡片 / 广告）时冻结；
//   · 冷却倍率 < 1 的武器（快枪）动作也一起加快（第 1776–1778 行 animScale）；
//   · 点按缓冲 0.45 秒（第 45–47、1685–1691、1783 行）：冷却 / 收招 / 切枪期间点下的那一下先记住，能出手时立即补出；
//   · 爬塔武器（破城巨锤 / 超级武器）：待机呼吸按真实时间、幅度 0.006 频率 14（原版 1664–1665 行）、切枪 0.25 秒、蓄满抖动 0.009；
//   · 巨锤 glow 槽自发光（第 1668–1671 行）：蓄力 1.2 + 3.0·蓄力，否则 1.1 + 0.25·sin(6t)（glowPulse()，渲染层按它调亮）。
// 爬塔 M4a（原版 2bf27d7 Tools.lua 第 1380–1395 / 1536–1600 / 1672–1677 / 1820–1878 行）：超级武器的专属姿态 / 防穿模参数取模块的 W.poses / W.viewFit
// （arsenalOf 钩子；缺的键按近战 / 枪械默认补，hold / returnPose 只有按住型有）；按住型（tool.hold，巨型铁球链枷）：挥到位先打一次（charge = 1），
// 还按着就 holding（姿态停在 hold、微抖、glow 1.5 + 0.4·sin(10t)），松手 return_strike 收回再打一次（charge = -1，挥前 onSwing(-1)）；
// 按住中切枪 / 弹窗打断（cancelAction）调 onRelease。AnimateView 原版 9 把都没用到，没搬。
import { CONFIG } from './data/config'

/** 透视等比微缩防穿模：base 统一缩放，maxZ 未缩放前模型最远前端距相机的估算 Z（米） */
export const VIEW_FIT: Record<string, { base: number; maxZ: number }> = {
  fist: { base: 0.30, maxZ: 0.92 }, hammer: { base: 0.30, maxZ: 0.95 }, sledge: { base: 0.28, maxZ: 1.05 },
  crowbar: { base: 0.30, maxZ: 0.96 }, drill: { base: 0.30, maxZ: 0.98 }, jackhammer: { base: 0.28, maxZ: 1.05 },
  cutter: { base: 0.30, maxZ: 0.92 }, shears: { base: 0.30, maxZ: 0.98 }, dynamite: { base: 0.30, maxZ: 0.92 },
  vac_basic: { base: 0.28, maxZ: 1.05 }, vac_mid: { base: 0.27, maxZ: 1.15 }, vac_pro: { base: 0.26, maxZ: 1.24 },
  ad_pulse: { base: 0.29, maxZ: 1.08 }, ad_rocket: { base: 0.26, maxZ: 1.32 }, ad_plasma: { base: 0.27, maxZ: 1.22 },
  tower_hammer: { base: 0.24, maxZ: 2.10 },
  excavator: { base: 0.088, maxZ: 3.60 }, longarm: { base: 0.062, maxZ: 5.60 }, ball: { base: 0.082, maxZ: 4.40 },
}
/** 原版第 58 行 DEFAULT_VIEW_FIT（超级武器没给 viewFit 时） */
const DEFAULT_VIEW_FIT = { base: 0.27, maxZ: 1.28 }

function fitOf(id: string, W?: ToolsArsenalSpec | null): { base: number; maxZ: number } {
  return (W && W.viewFit) || VIEW_FIT[id] || DEFAULT_VIEW_FIT
}

type Pose6 = [number, number, number, number, number, number]
type PoseSet = { idle: Pose6; windup: Pose6; strike: Pose6 }
/** 姿态：{ 位置 x,y,z, 旋转 pitch,yaw,roll }（相机局部坐标，未乘微缩前）— 原版 Tools.lua POSES 照抄 */
export const POSES: Record<string, PoseSet> = {
  fist: { idle: [0.30, -0.30, 0.46, 8, -12, -6], windup: [0.36, -0.30, 0.28, 18, -20, -14], strike: [0.07, -0.13, 0.78, -6, -2, 4] },
  hammer: { idle: [0.36, -0.40, 0.56, -12, -14, 0], windup: [0.40, -0.20, 0.38, -78, -22, 8], strike: [0.12, -0.30, 0.66, 52, -6, -4] },
  sledge: { idle: [0.44, -0.62, 0.80, -10, -26, 8], windup: [0.30, -0.12, 0.34, -95, -14, 10], strike: [0.06, -0.40, 0.70, 58, -4, -2] },
  crowbar: { idle: [0.34, -0.42, 0.56, -20, -18, 10], windup: [0.38, -0.22, 0.36, -70, -24, 14], strike: [0.12, -0.26, 0.72, 40, -6, -6] },
  drill: { idle: [0.30, -0.34, 0.52, 0, -6, 0], windup: [0.30, -0.34, 0.52, 0, -6, 0], strike: [0.16, -0.22, 0.70, 0, -2, 0] },
  jackhammer: { idle: [0.26, -0.70, 0.70, 60, -10, 0], windup: [0.26, -0.70, 0.70, 60, -10, 0], strike: [0.12, -0.52, 0.80, 64, -4, 0] },
  cutter: { idle: [0.30, -0.34, 0.54, 0, -10, -80], windup: [0.30, -0.34, 0.54, 0, -10, -80], strike: [0.14, -0.20, 0.66, 0, -4, -80] },
  excavator: { idle: [0.0, -1.1, 0.0, 0, 0, 0], windup: [0.0, -0.9, 0.0, -24, 0, 0], strike: [0.0, -1.3, 0.0, 26, 0, 0] },
  shears: { idle: [0.28, -0.30, 0.52, 0, -8, 0], windup: [0.30, -0.27, 0.44, -8, -10, 0], strike: [0.16, -0.22, 0.72, 6, -4, 0] },
  longarm: { idle: [0.0, -1.1, 0.0, 0, 0, 0], windup: [0.0, -0.8, 0.0, -18, 0, 0], strike: [0.0, -1.25, 0.0, 16, 0, 0] },
  // 铁球吊车：第 4 位是摆锤绕顶部滑轮的前后摆角（正 = 向后拉回蓄力，负 = 向前甩出砸墙）
  ball: { idle: [0.0, -1.1, 0.0, 0, 0, 0], windup: [0.0, -1.1, 0.0, 34, 0, 0], strike: [0.0, -1.1, 0.0, -44, 0, 0] },
  dynamite: { idle: [0.30, -0.32, 0.50, 10, -16, -8], windup: [0.32, -0.28, 0.40, -10, -20, -10], strike: [0.10, -0.14, 0.80, 20, -4, 4] },
  vac_basic: { idle: [0.30, -0.24, 0.44, -3, -8, 2], windup: [0.30, -0.24, 0.44, -3, -8, 2], strike: [0.26, -0.21, 0.48, -2, -5, 1] },
  vac_mid: { idle: [0.31, -0.24, 0.42, -4, -9, 2], windup: [0.31, -0.24, 0.42, -4, -9, 2], strike: [0.27, -0.21, 0.46, -2, -5, 1] },
  vac_pro: { idle: [0.32, -0.25, 0.41, -4, -9, 2], windup: [0.32, -0.25, 0.41, -4, -9, 2], strike: [0.27, -0.22, 0.45, -2, -5, 1] },
  ad_pulse: { idle: [0.30, -0.28, 0.48, 0, -7, 0], windup: [0.30, -0.28, 0.48, 0, -7, 0], strike: [0.20, -0.22, 0.58, 0, -3, 0] },
  ad_rocket: { idle: [0.33, -0.22, 0.38, -2, -6, 0], windup: [0.34, -0.22, 0.34, -4, -7, 0], strike: [0.36, -0.18, 0.22, -14, -5, 2] },
  ad_plasma: { idle: [0.31, -0.24, 0.42, -3, -8, 1], windup: [0.31, -0.24, 0.42, -3, -8, 1], strike: [0.26, -0.20, 0.46, -1, -4, 0] },
  // 原版 2bf27d7 第 190–194 行：爬塔破城巨锤
  tower_hammer: { idle: [1.01, -0.59, 1.30, -8, -26, 2], windup: [0.50, -0.22, 0.56, -86, -16, 10], strike: [0.14, -0.44, 0.88, 64, -4, -4] },
}
/** 原版第 59–68 行：没有专属姿态的（超级武器没给 poses 时）按近战 / 枪械两套默认 */
const DEFAULT_POSES_MELEE: PoseSet = { idle: [0.48, -0.44, 0.72, -8, -18, 4], windup: [0.40, -0.22, 0.50, -56, -14, 8], strike: [0.14, -0.34, 0.80, 42, -4, -4] }
const DEFAULT_POSES_GUN: PoseSet = { idle: [0.40, -0.32, 0.60, -2, -9, 0], windup: [0.40, -0.31, 0.54, -4, -9, 0], strike: [0.43, -0.28, 0.42, -12, -8, 2] }

/** 视图模型这一帧的姿态（渲染层照着摆；子部件角度没有的保持上次） */
export interface ViewPose {
  x: number; y: number; z: number; pitch: number; yaw: number; roll: number
  scale: number
  spin: number           // 电锤 / 切割机 / 神装的钻头、涡轮（度）
  rotor: number; midRotor: number
  jaw: number            // 液压剪单侧张角（度）：jawR = (0, jaw, 0)，jawL = (0, -jaw, 0)
  arm: number            // 挖掘机 / 长臂机动臂俯仰（度）
  boom: number; pendulum: number   // 铁球吊车：吊臂回震、摆锤摆角（度）
}

/** 主循环给的爬塔钩子（≈ 原版 Tools.lua 读 State.towerProvider / State.ToolCdMul） */
export interface ToolsTowerHooks {
  /** 在塔里（State.towerProvider.Active） */
  active(): boolean
  /** 爬塔冷却冻结（Tower.IsCooldownPaused：整备 / 卡片 / 广告 / 任何弹窗时） */
  cooldownPaused(): boolean
  /** 单武器出手冷却倍率（State.ToolCdMul；合同模式 1） */
  cdMul(id: string): number
}

type State = 'idle' | 'windup' | 'charging' | 'strike' | 'holding' | 'return_strike' | 'recover' | 'switch'
type PoseSetFull = PoseSet & { hold?: number[]; returnPose?: number[] }

/** 超级武器模块里和手持相关的字段（≈ 原版 W.poses / W.viewFit） */
export interface ToolsArsenalSpec {
  poses?: { idle?: number[]; windup?: number[]; strike?: number[]; hold?: number[]; returnPose?: number[] }
  viewFit?: { base: number; maxZ: number }
}
const lerp = (a: number, b: number, f: number) => a + (b - a) * f
const easeOut = (f: number) => 1 - (1 - f) * (1 - f)
const easeIn = (f: number) => f * f

/** 原版第 46 行：爬塔点击缓冲 */
export const TAP_BUFFER_SEC = 0.45
/** 原版第 1324 行：合同模式所有工具共用一份冷却 */
const CONTRACT_CD_KEY = '__contract__'

export class Tools {
  cur: any = null
  hidden = false
  private state: State = 'idle'
  private firing = false
  private spin = 0
  private t = 0
  private charge = 0
  /** 出手冷却（合同一份 / 爬塔每把一份，≈ 原版 toolCds_） */
  private cds = new Map<string, number>()
  private switchT = 0
  private idleT = 0
  private tapBuf = 0
  private prevHeld = false
  private wallClearance = 10
  /** 爬塔武器 glow 槽这一帧的自发光倍数（≈ 原版 MatEmissiveColor 的 pulse；不是爬塔武器时 0） */
  private glow = 0
  viewScale = 0.30
  readonly pose: ViewPose = { x: 0, y: 0, z: 0, pitch: 0, yaw: 0, roll: 0, scale: 0.3, spin: 0, rotor: 0, midRotor: 0, jaw: 14, arm: 0, boom: 0, pendulum: 0 }
  /** 抖动用的随机数（测试可换成固定序列） */
  rand: () => number = Math.random
  /**
   * 工具定义从哪查（默认合同工具表 Config.Tools）。爬塔要能拿破城巨锤 / 超级武器（≈ 原版 Tools.lua toolDef = State.ToolDef），
   * 主循环设成 State.toolDef
   */
  defResolver: ((id: string) => any) | null = null
  /** 爬塔钩子（主循环接 Tower / State；默认不在塔里） */
  tower: ToolsTowerHooks = { active: () => false, cooldownPaused: () => false, cdMul: () => 1 }
  /** 超级武器模块（≈ 原版 Tools.lua 里 def.arsenal 时 TowerArsenal.Get(id)；主循环接注册表，只看 poses / viewFit） */
  arsenalOf: ((id: string) => ToolsArsenalSpec | null | undefined) | null = null

  constructor(private onImpact: (tool: any, charge: number) => void, private onSwing: (tool: any, charge?: number) => void,
    private onRelease: ((tool: any) => void) | null = null) {}

  private arsenalW(): ToolsArsenalSpec | null {
    return this.cur && this.cur.arsenal && this.arsenalOf ? (this.arsenalOf(this.cur.id) ?? null) : null
  }

  /** 按住型武器正在挥 / 按着 / 收回（≈ 原版 wasHoldActive） */
  private holdActive(): boolean {
    const st = this.state
    return !!this.cur && !!this.cur.hold && (st === 'windup' || st === 'strike' || st === 'holding' || st === 'return_strike')
  }

  /**
   * 弹窗打断当前蓄力 / 按住（≈ Tools.CancelAction，原版 main.lua 第 5602 行：超级武器在弹窗 / 加载时调）：只取消超级武器的动作
   * （force = 普通工具也取消）；起手 / 蓄力中的退还冷却，按住型调 onRelease
   */
  cancelAction(force = false) {
    this.tapBuf = 0
    const cur = this.cur
    if (!cur) return
    if (!force && !cur.arsenal) return
    const st = this.state
    if (!(st === 'windup' || st === 'charging' || st === 'strike' || st === 'holding' || st === 'return_strike')) return
    if (st === 'windup' || st === 'charging') this.setCd(cur.id, 0)
    if (cur.arsenal && this.holdActive() && this.onRelease) this.onRelease(cur)
    this.firing = false
    this.charge = 0
    this.t = 0
    this.state = 'idle'
  }

  /** ≈ Tools.IsHolding */
  isHolding() { return this.state === 'holding' }

  // ---------------------------------------------------------------- 冷却（原版第 1337–1378 行）
  private cdKey(id: string | null | undefined): string | null {
    if (!id) return null
    return this.tower.active() ? 'tower:' + id : CONTRACT_CD_KEY
  }
  private getCd(id: string | null | undefined): number {
    const k = this.cdKey(id)
    return (k && this.cds.get(k)) || 0
  }
  private setCd(id: string | null | undefined, v: number | null | undefined) {
    const k = this.cdKey(id)
    if (!k) return
    if (v && v > 0) this.cds.set(k, v)
    else this.cds.delete(k)
  }
  private tickCds(dt: number) {
    if (dt <= 0) return
    const towerOn = this.tower.active()
    if (towerOn && this.tower.cooldownPaused()) return
    if (!towerOn) {
      const cd = this.cds.get(CONTRACT_CD_KEY)
      if (cd) {
        const nv = cd - dt
        if (nv > 0) this.cds.set(CONTRACT_CD_KEY, nv); else this.cds.delete(CONTRACT_CD_KEY)
      }
      return
    }
    for (const [k, cd] of Array.from(this.cds)) {
      if (k.slice(0, 6) !== 'tower:') continue
      const mul = this.tower.cdMul(k.slice(6))
      const nv = cd - (mul > 0 ? dt / mul : dt)
      if (nv > 0) this.cds.set(k, nv); else this.cds.delete(k)
    }
  }

  /** 合同模式的出手冷却清零（接单、自由拆、开合同板时；原版 2bf27d7 Tools.ResetContractCooldown） */
  resetContractCooldown() {
    this.cds.delete(CONTRACT_CD_KEY)
  }
  /** 爬塔各武器冷却清零（原版 Tools.ResetArsenalCooldowns：进塔 / 换层时） */
  resetTowerCooldowns() {
    for (const k of Array.from(this.cds.keys())) if (k.slice(0, 6) === 'tower:') this.cds.delete(k)
  }
  /** 当前（或指定）武器剩余冷却（≈ Tools.CooldownOf） */
  cooldownOf(id?: string): number {
    return this.getCd(id ?? (this.cur ? this.cur.id : null))
  }
  /**
   * 主攻击按钮倒计时用（≈ Tools.CooldownStatus）：挥完动作后仍在等冷却时返回 [剩余, 剩余比例]（连续出手 / 吸渣类不显示）。
   * 剩余是冷却计时单位：真实秒 = 剩余 × State.ToolCdMul ÷ 出手加速
   */
  cooldownStatus(): [number, number] {
    const cur = this.cur
    if (!cur || cur.mode === 'auto' || cur.mode === 'suck') return [0, 0]
    if (this.state !== 'idle' && this.state !== 'switch') return [0, 0]
    const total = cur.cooldown || 0
    if (total <= 0) return [0, 0]
    const left = this.getCd(cur.id)
    if (left <= 0) return [0, 0]
    return [left, Math.min(1, left / total)]
  }
  /** 丢弃还没补出的爬塔点击缓冲（弹窗 / 加载遮罩 / 砸晕期间，免得关掉后自己挥一下；≈ Tools.ClearTapBuffer） */
  clearTapBuffer() { this.tapBuf = 0 }
  /** 点击缓冲还剩多少秒（测试用） */
  tapBuffer(): number { return this.tapBuf }

  equip(id: string) {
    const def = this.defResolver ? this.defResolver(id) : CONFIG.Tools.find((t: any) => t.id === id)
    if (!def) return
    if (this.cur && this.cur.id === id) return
    // 原版第 1384–1389 行：按住型超级武器挥着 / 按着时切走，先轻量收回
    if (this.cur && this.cur.arsenal && this.holdActive() && this.onRelease) this.onRelease(this.cur)
    this.cur = def
    this.firing = false
    this.state = 'switch'
    this.switchT = 0
    this.charge = 0
    this.t = 0
    this.tapBuf = 0
    this.viewScale = fitOf(id, def.arsenal && this.arsenalOf ? this.arsenalOf(id) : null).base ?? 0.30
    this.pose.scale = this.viewScale
  }
  setHidden(h: boolean) { this.hidden = !!h }
  setWallClearance(d: number | null) { this.wallClearance = d ?? 10 }
  current() { return this.cur }
  chargeLevel() { return this.state === 'charging' && this.cur?.charge ? this.charge : 0 }
  isCharging() { return this.state === 'charging' }
  isFiring() { return this.firing }
  /** 动作阶段（测试 / 调试用；≈ Tools.DebugState().state） */
  phase(): State { return this.state }
  /** 爬塔武器 glow 槽这一帧的自发光倍数（巨锤：蓄力 1.2 + 3.0·蓄力，否则 1.1 + 0.25·sin(6t)；不是爬塔武器 0） */
  glowPulse(): number { return this.glow }
  /** 打到硬物：往回弹一点 */
  recoil() { if (this.state === 'recover') this.t = 0 }

  private isTowerWeapon(): boolean {
    return !!this.cur && (this.cur.id === 'tower_hammer' || this.cur.arsenal === true)
  }

  /** 统一防穿模：贴墙时再平滑缩小，保证模型最远端在墙前 */
  private updateAntiClip(dt: number) {
    const fit = fitOf(this.cur.id, this.arsenalW())
    let want = fit.base ?? 0.28
    const safeMax = Math.max(0.055, this.wallClearance * 0.80)
    if (fit.maxZ * want > safeMax) want = Math.max(0.042, safeMax / fit.maxZ)
    const k = Math.min(1, (dt || 0.016) * 22)
    this.viewScale += (want - this.viewScale) * k
    this.pose.scale = this.viewScale
  }

  private applyPose(a: number[], b: number[], f: number, ex: number, ey: number, ez: number, eroll: number, ballAng?: number) {
    const p = this.pose
    if (this.cur.id === 'ball') {
      p.x = ex * 0.4; p.y = -1.1 + ey * 0.4; p.z = 0; p.pitch = 0; p.yaw = 0; p.roll = 0
      const pend = ballAng !== undefined ? ballAng : lerp(a[3], b[3], f)
      p.boom = -pend * 0.06
      p.pendulum = pend
      return
    }
    if (this.cur.vehicle) {
      p.x = ex * 0.5; p.y = -1.1 + ey * 0.5; p.z = 0; p.pitch = 0; p.yaw = 0; p.roll = 0
      p.arm = lerp(a[3], b[3], f)
      return
    }
    p.x = lerp(a[0], b[0], f) + ex; p.y = lerp(a[1], b[1], f) + ey; p.z = lerp(a[2], b[2], f) + ez
    p.pitch = lerp(a[3], b[3], f); p.yaw = lerp(a[4], b[4], f); p.roll = lerp(a[5], b[5], f) + eroll
  }

  /** 姿态表（≈ 原版第 1573–1585 行 resolvePoses）：超级武器的 W.poses 优先，缺的键按专属表 / 近战 / 枪械默认补 */
  private resolvePoses(cur: any): PoseSetFull {
    const def: PoseSetFull = POSES[cur.id] || ((cur.charge || (cur.range ?? 0) > 12) ? DEFAULT_POSES_GUN : DEFAULT_POSES_MELEE)
    const W = this.arsenalW()
    const wp = W && W.poses
    if (!wp || typeof wp !== 'object') return def
    return {
      idle: (wp.idle || def.idle) as Pose6,
      windup: (wp.windup || wp.idle || def.windup) as Pose6,
      strike: (wp.strike || wp.idle || def.strike) as Pose6,
      hold: wp.hold || def.hold,
      returnPose: wp.returnPose || def.returnPose,
    }
  }

  /**
   * dt 模拟时间（顿帧时很小，已乘出手加速）；held 攻击键按住；bob / bobPhase 走路起伏；weakHint 抖一下表示砸不动；
   * realDt 真实时间（爬塔武器的待机呼吸 / 点击缓冲按它走；不给 = dt）
   */
  update(dt: number, held: boolean, bob: number, bobPhase: number, weakHint: boolean, realDt?: number) {
    const cur = this.cur
    if (!cur) return
    const towerOn = this.tower.active()
    const isTowerWep = this.isTowerWeapon()
    const animDt = (towerOn && isTowerWep && realDt != null) ? realDt : dt
    this.updateAntiClip(dt)
    const poses = this.resolvePoses(cur)
    this.idleT += animDt
    const swayX = Math.sin(bobPhase) * 0.012 * bob
    const idleAmp = isTowerWep ? 0.006 : 0.004
    const idleFreq = isTowerWep ? 14.0 : 1.7
    const swayY = -Math.abs(Math.cos(bobPhase)) * 0.018 * bob + Math.sin(this.idleT * idleFreq) * idleAmp

    // 原版第 1668–1671 行：巨锤 glow 槽自发光（超级武器的 glows：蓄力 1.2 + 3.2·蓄力 / 按住 1.5 + 0.4·sin(10t) / 1.05 + 0.25·sin(6t)，按住型是 M4）
    if (cur.id === 'tower_hammer') {
      this.glow = this.state === 'charging' ? 1.2 + 3.0 * this.charge : 1.1 + 0.25 * Math.sin(this.idleT * 6.0)
    } else if (cur.arsenal === true) {
      this.glow = this.state === 'charging' ? 1.2 + 3.2 * this.charge
        : this.state === 'holding' ? 1.5 + 0.4 * Math.sin(this.idleT * 10.0)
          : 1.05 + 0.25 * Math.sin(this.idleT * 6.0)
    } else {
      this.glow = 0
    }

    // 切枪动画期间同步推进各自剩余冷却（爬塔暂停期间冻结）
    this.tickCds(dt)

    // 爬塔点击缓冲（仅挥砍 / 蓄力类；连续出手工具按住就打，不需要）：按下沿记一次，0.45 秒内能出手就补出
    const pressed = held && !this.prevHeld
    this.prevHeld = held
    if (this.tapBuf > 0) this.tapBuf = Math.max(0, this.tapBuf - (realDt ?? dt))
    if (pressed && cur.mode !== 'auto' && cur.mode !== 'suck' && towerOn) this.tapBuf = TAP_BUFFER_SEC

    if (this.state === 'switch') {
      this.switchT += dt
      const f = Math.min(this.switchT / (isTowerWep ? 0.25 : 0.18), 1)
      this.applyPose(poses.idle, poses.idle, 0, swayX, swayY - (1 - easeOut(f)) * 0.3, 0, 0)
      if (f >= 1) this.state = 'idle'
      return
    }

    // 远程吸渣：按住持续高速转内外双涡轮、高频微震
    if (cur.mode === 'suck') {
      if (held) {
        this.firing = true
        this.spin += dt * (cur.tier === 3 ? 2800 : cur.tier === 2 ? 2200 : 1600)
        const amp = cur.tier === 3 ? 0.010 : cur.tier === 2 ? 0.007 : 0.005
        this.applyPose(poses.idle, poses.strike, 0.8, swayX + (this.rand() - 0.5) * amp, swayY + (this.rand() - 0.5) * amp, 0, 0)
        if (this.getCd(cur.id) <= 0) {
          this.setCd(cur.id, cur.cooldown)
          this.onImpact(cur, 0)
        }
      } else {
        this.firing = false
        this.spin += dt * 160
        this.applyPose(poses.idle, poses.idle, 0, swayX, swayY, 0, 0)
      }
      this.pose.rotor = this.spin
      this.pose.midRotor = -this.spin * 1.35
      return
    }

    // 连续出手：按住就按 cooldown 节奏一直打
    if (cur.mode === 'auto') {
      if (held) {
        this.firing = true
        this.spin += dt * 2400
        this.applyPose(poses.idle, poses.strike, 0.7, swayX + (this.rand() - 0.5) * 0.014, swayY + (this.rand() - 0.5) * 0.014, 0, 0)
        if (this.getCd(cur.id) <= 0) {
          this.setCd(cur.id, cur.cooldown)
          this.onImpact(cur, 0)
        }
        this.pose.jaw = 14 - (Math.sin(this.idleT * 34) * 0.5 + 0.5) * 18
      } else {
        this.firing = false
        this.spin += dt * 200
        this.applyPose(poses.idle, poses.idle, 0, swayX, swayY, 0, 0)
        this.pose.jaw = 14
      }
      this.pose.spin = this.spin
      this.pose.rotor = this.spin * 0.9
      return
    }
    this.firing = false

    // 原版第 1776–1778 行：冷却倍率 < 1 的武器动作一起加快
    const cdMul = this.tower.cdMul(cur.id)
    const animScale = (cdMul > 0 && cdMul < 1.0) ? cdMul : 1.0
    const stepDt = dt / animScale

    if (this.state === 'idle') {
      const ballIdle = cur.id === 'ball' ? Math.sin(this.idleT * 2.2) * 3.5 : undefined
      this.applyPose(poses.idle, poses.idle, 0, swayX, swayY, 0, 0, ballIdle)
      if ((held || this.tapBuf > 0) && this.getCd(cur.id) <= 0) {
        this.tapBuf = 0
        this.t = 0
        if (cur.charge) { this.state = 'charging'; this.charge = 0 } else this.state = 'windup'
        this.setCd(cur.id, cur.cooldown)
      }
    } else if (this.state === 'windup') {
      this.t += stepDt
      const f = Math.min(this.t / cur.windup, 1)
      this.applyPose(poses.idle, poses.windup, easeOut(f), swayX, swayY, 0, 0)
      if (f >= 1) {
        this.state = 'strike'; this.t = 0
        this.onSwing(cur, 1.0)
      }
    } else if (this.state === 'charging') {
      this.t += stepDt
      this.charge = Math.min(this.t / cur.charge, 1)
      const f = Math.min(this.t / cur.windup, 1)
      // 原版 2bf27d7（31116c6）：蓄力没满时抖动 = 满蓄力抖动 × 0.4 × 蓄力；爬塔武器满蓄力抖 0.009
      const baseShake = isTowerWep ? 0.009 : 0.006
      const shake = this.charge >= 1 ? baseShake : baseShake * 0.4 * this.charge
      const b = poses.windup
      const hi = [b[0], b[1] + 0.06 * this.charge, b[2] - 0.04 * this.charge, b[3] - 18 * this.charge, b[4], b[5]]
      this.applyPose(poses.idle, hi, easeOut(f), swayX + (this.rand() - 0.5) * shake, swayY + (this.rand() - 0.5) * shake, 0, 0)
      if (!held) {
        this.state = 'strike'; this.t = 0
        this.onSwing(cur, this.charge)
      }
    } else if (this.state === 'strike') {
      this.t += stepDt
      const f = Math.min(this.t / cur.strike, 1)
      let from: number[] = poses.windup
      if (cur.charge) from = [from[0], from[1] + 0.06 * this.charge, from[2] - 0.04 * this.charge, from[3] - 18 * this.charge, from[4], from[5]]
      this.applyPose(from, poses.strike, easeIn(f), 0, 0, 0, 0)
      if (f >= 1) {
        const c = this.charge
        this.charge = 0
        if (cur.hold) {
          // 原版第 1829–1838 行：按住型挥到位先打一次，还按着就停住，松了直接收回
          this.onImpact(cur, 1.0)
          if (held) {
            this.state = 'holding'; this.t = 0
          } else {
            this.state = 'return_strike'; this.t = 0
            this.onSwing(cur, -1.0)
          }
        } else {
          this.state = 'recover'; this.t = 0
          this.onImpact(cur, c)
        }
      }
    } else if (this.state === 'holding') {
      // 第 1842–1851 行（按 dt 计时，不乘出手加速换算）
      this.t += dt
      const holdPose = poses.hold || poses.strike
      this.applyPose(holdPose, holdPose, 0, swayX + (this.rand() - 0.5) * 0.005, swayY + (this.rand() - 0.5) * 0.005, 0, 0)
      if (!held) {
        this.state = 'return_strike'; this.t = 0
        this.onSwing(cur, -1.0)
      }
    } else if (this.state === 'return_strike') {
      // 第 1852–1863 行
      this.t += stepDt
      const dur = cur.returnDur ?? cur.strike ?? 0.14
      const f = Math.min(this.t / dur, 1)
      this.applyPose(poses.hold || poses.strike, poses.returnPose || poses.windup, easeIn(f), 0, 0, 0, 0)
      if (f >= 1) {
        this.state = 'recover'; this.t = 0
        this.onImpact(cur, -1.0)
      }
    } else if (this.state === 'recover') {
      this.t += stepDt
      const f = Math.min(this.t / cur.recover, 1)
      if (cur.id === 'ball') {
        const damp = (1 - f) * (1 - f)
        const ang = -44 * Math.cos(f * Math.PI * 1.75) * damp
        this.applyPose(poses.strike, poses.idle, easeOut(f), swayX, swayY, 0, 0, ang)
      } else {
        const wobble = weakHint ? Math.sin(this.t * 60) * 0.01 * (1 - f) : 0
        const fromPose = cur.hold ? (poses.returnPose || poses.windup) : poses.strike
        this.applyPose(fromPose, poses.idle, easeOut(f), swayX + wobble, swayY, 0, 0)
      }
      if (f >= 1) this.state = 'idle'
    }
  }
}
