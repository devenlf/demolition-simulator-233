// 手持工具的出手节奏与姿态 ≈ 原版 Game/Tools.lua 的逻辑部分（模型在渲染层 viewmodel）。
// 模式：挥击（大锤可蓄力）/ 连续出手（电锤、风镐、切割机、液压剪、神装）/ 远程吸渣 / 放置（炸药）/ 载具（挖掘机、长臂机、铁球吊车）。
// 命中在挥到位那一帧（或连续出手的每一拍）回调 onImpact(tool, charge)。
// 每帧 update 之后，pose 里是视图模型的姿态（相机局部坐标，原版 UrhoX 左手系；角度为度），渲染层照着摆。
import { CONFIG } from './data/config'

/** 透视等比微缩防穿模：base 统一缩放，maxZ 未缩放前模型最远前端距相机的估算 Z（米） */
export const VIEW_FIT: Record<string, { base: number; maxZ: number }> = {
  fist: { base: 0.30, maxZ: 0.92 }, hammer: { base: 0.30, maxZ: 0.95 }, sledge: { base: 0.28, maxZ: 1.05 },
  crowbar: { base: 0.30, maxZ: 0.96 }, drill: { base: 0.30, maxZ: 0.98 }, jackhammer: { base: 0.28, maxZ: 1.05 },
  cutter: { base: 0.30, maxZ: 0.92 }, shears: { base: 0.30, maxZ: 0.98 }, dynamite: { base: 0.30, maxZ: 0.92 },
  vac_basic: { base: 0.28, maxZ: 1.05 }, vac_mid: { base: 0.27, maxZ: 1.15 }, vac_pro: { base: 0.26, maxZ: 1.24 },
  ad_pulse: { base: 0.29, maxZ: 1.08 }, ad_rocket: { base: 0.26, maxZ: 1.32 }, ad_plasma: { base: 0.27, maxZ: 1.22 },
  excavator: { base: 0.088, maxZ: 3.60 }, longarm: { base: 0.062, maxZ: 5.60 }, ball: { base: 0.082, maxZ: 4.40 },
}

/** 爬塔破城巨锤 M1 借大锤的模型，视野缩放也借大锤的（原版 VIEW_FIT.tower_hammer = 0.24 / 2.10 配它自己的大模型，M2 换上） */
function fitOf(id: string): { base: number; maxZ: number } | undefined {
  return VIEW_FIT[id] ?? (id === 'tower_hammer' ? VIEW_FIT.sledge : undefined)
}

type Pose6 = [number, number, number, number, number, number]
/** 姿态：{ 位置 x,y,z, 旋转 pitch,yaw,roll }（相机局部坐标，未乘微缩前）— 原版 Tools.lua POSES 照抄 */
export const POSES: Record<string, { idle: Pose6; windup: Pose6; strike: Pose6 }> = {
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
}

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

type State = 'idle' | 'windup' | 'charging' | 'strike' | 'recover' | 'switch'
const lerp = (a: number, b: number, f: number) => a + (b - a) * f
const easeOut = (f: number) => 1 - (1 - f) * (1 - f)
const easeIn = (f: number) => f * f

export class Tools {
  cur: any = null
  hidden = false
  private state: State = 'idle'
  private firing = false
  private spin = 0
  private t = 0
  private charge = 0
  private cooldown = 0
  private switchT = 0
  private idleT = 0
  private wallClearance = 10
  viewScale = 0.30
  readonly pose: ViewPose = { x: 0, y: 0, z: 0, pitch: 0, yaw: 0, roll: 0, scale: 0.3, spin: 0, rotor: 0, midRotor: 0, jaw: 14, arm: 0, boom: 0, pendulum: 0 }
  /** 抖动用的随机数（测试可换成固定序列） */
  rand: () => number = Math.random
  /**
   * 工具定义从哪查（默认合同工具表 Config.Tools）。爬塔要能拿破城巨锤 / 超级武器（≈ 原版 Tools.lua toolDef = State.ToolDef），
   * 主循环设成 State.toolDef。爬塔武器没有自己的姿态 / 视野缩放时借大锤的（破城巨锤的模型和手感是 M2）
   */
  defResolver: ((id: string) => any) | null = null

  constructor(private onImpact: (tool: any, charge: number) => void, private onSwing: (tool: any) => void) {}

  /** 合同模式的出手冷却清零（接单、自由拆、开合同板时；原版 2bf27d7 Tools.ResetContractCooldown——原版冷却按「合同 / 爬塔各工具」分开记，合同模式这一份就是这里的 cooldown） */
  resetContractCooldown() {
    this.cooldown = 0
  }

  equip(id: string) {
    const def = this.defResolver ? this.defResolver(id) : CONFIG.Tools.find((t: any) => t.id === id)
    if (!def) return
    if (this.cur && this.cur.id === id) return
    this.cur = def
    this.firing = false
    this.state = 'switch'
    this.switchT = 0
    this.charge = 0
    this.t = 0
    this.viewScale = fitOf(id)?.base ?? 0.30
    this.pose.scale = this.viewScale
  }
  setHidden(h: boolean) { this.hidden = !!h }
  setWallClearance(d: number | null) { this.wallClearance = d ?? 10 }
  current() { return this.cur }
  chargeLevel() { return this.state === 'charging' && this.cur?.charge ? this.charge : 0 }
  isCharging() { return this.state === 'charging' }
  isFiring() { return this.firing }
  /** 打到硬物：往回弹一点 */
  recoil() { if (this.state === 'recover') this.t = 0 }

  /** 统一防穿模：贴墙时再平滑缩小，保证模型最远端在墙前 */
  private updateAntiClip(dt: number) {
    const fit = fitOf(this.cur.id) ?? { base: 0.30, maxZ: 1.0 }
    let want = fit.base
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

  /** dt 模拟时间（顿帧时很小）；held 攻击键按住；bob / bobPhase 走路起伏；weakHint 抖一下表示砸不动 */
  update(dt: number, held: boolean, bob: number, bobPhase: number, weakHint: boolean) {
    const cur = this.cur
    if (!cur) return
    this.updateAntiClip(dt)
    const poses = POSES[cur.id] || POSES.sledge
    this.cooldown = Math.max(0, this.cooldown - dt)
    this.idleT += dt
    const swayX = Math.sin(bobPhase) * 0.012 * bob
    const swayY = -Math.abs(Math.cos(bobPhase)) * 0.018 * bob + Math.sin(this.idleT * 1.7) * 0.004

    if (this.state === 'switch') {
      this.switchT += dt
      const f = Math.min(this.switchT / 0.18, 1)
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
        if (this.cooldown <= 0) {
          this.cooldown = cur.cooldown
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
        if (this.cooldown <= 0) {
          this.cooldown = cur.cooldown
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

    if (this.state === 'idle') {
      const ballIdle = cur.id === 'ball' ? Math.sin(this.idleT * 2.2) * 3.5 : undefined
      this.applyPose(poses.idle, poses.idle, 0, swayX, swayY, 0, 0, ballIdle)
      if (held && this.cooldown <= 0) {
        this.t = 0
        if (cur.charge) { this.state = 'charging'; this.charge = 0 } else this.state = 'windup'
        this.cooldown = cur.cooldown
      }
    } else if (this.state === 'windup') {
      this.t += dt
      const f = Math.min(this.t / cur.windup, 1)
      this.applyPose(poses.idle, poses.windup, easeOut(f), swayX, swayY, 0, 0)
      if (f >= 1) {
        this.state = 'strike'; this.t = 0
        this.onSwing(cur)
      }
    } else if (this.state === 'charging') {
      this.t += dt
      this.charge = Math.min(this.t / cur.charge, 1)
      const f = Math.min(this.t / cur.windup, 1)
      // 原版 2bf27d7（31116c6）：蓄力没满时抖动 = 满蓄力抖动 × 0.4 × 蓄力（原来 0.002 × 蓄力）
      const baseShake = 0.006
      const shake = this.charge >= 1 ? baseShake : baseShake * 0.4 * this.charge
      const b = poses.windup
      const hi = [b[0], b[1] + 0.06 * this.charge, b[2] - 0.04 * this.charge, b[3] - 18 * this.charge, b[4], b[5]]
      this.applyPose(poses.idle, hi, easeOut(f), swayX + (this.rand() - 0.5) * shake, swayY + (this.rand() - 0.5) * shake, 0, 0)
      if (!held) {
        this.state = 'strike'; this.t = 0
        this.onSwing(cur)
      }
    } else if (this.state === 'strike') {
      this.t += dt
      const f = Math.min(this.t / cur.strike, 1)
      let from: number[] = poses.windup
      if (cur.charge) from = [from[0], from[1] + 0.06 * this.charge, from[2] - 0.04 * this.charge, from[3] - 18 * this.charge, from[4], from[5]]
      this.applyPose(from, poses.strike, easeIn(f), 0, 0, 0, 0)
      if (f >= 1) {
        this.state = 'recover'; this.t = 0
        const c = this.charge
        this.charge = 0
        this.onImpact(cur, c)
      }
    } else if (this.state === 'recover') {
      this.t += dt
      const f = Math.min(this.t / cur.recover, 1)
      if (cur.id === 'ball') {
        const damp = (1 - f) * (1 - f)
        const ang = -44 * Math.cos(f * Math.PI * 1.75) * damp
        this.applyPose(poses.strike, poses.idle, easeOut(f), swayX, swayY, 0, 0, ang)
      } else {
        const wobble = weakHint ? Math.sin(this.t * 60) * 0.01 * (1 - f) : 0
        this.applyPose(poses.strike, poses.idle, easeOut(f), swayX + wobble, swayY, 0, 0)
      }
      if (f >= 1) this.state = 'idle'
    }
  }
}
