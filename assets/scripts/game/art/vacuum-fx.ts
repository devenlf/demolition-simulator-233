// 远程吸渣器 3D 负压旋风特效 ≈ 原版 Game/VacuumFx.lua（参考《大海捞针》飓风吸草机，按初 / 中 / 高三档逐级强化）：
//   初级：12 条淡青流线风丝 + 2 道收缩气环 + 10 颗翻滚尘石
//   中级：24 条高饱和青蓝螺旋风刃 + 3 道霓虹青负压环 + 20 颗翻滚碎石 + 吸口辉光核
//   高级：36 条紫蓝 / 金白双层暴风旋涡 + 4 道脉冲引力环 + 32 颗翻滚碎石 + 吸口电浆黑洞核
// 纯逻辑：update() 每帧原地改好全部实例（位置 / 四元数 / 缩放 / 材质 / 可见），渲染层照着摆
// （风丝 = Box 拉长、碎石 = Chunk 网格、气环 = Ring 网格、核心 = Sphere；风丝 / 气环 / 核心是叠加发光材质）。
// 坐标沿用原版 UrhoX 左手系（见 meshkit.ts 文件头）。
import { Geometry, V3T, Vec3, euler, fromTo, v3 } from './meshkit'
import { MatSpec, additive, color } from './mat-spec'
import { FxInst, newInst, ringGeometry, setPos, setRot, setScale, unitCross } from './fx-common'

const { sin, cos, min, max, PI: pi, abs, sqrt } = Math

export const VAC_MAX_WINDS = 36
export const VAC_MAX_ROCKS = 32
export const VAC_MAX_RINGS = 4

/** 三档参数（原版 TIER_CFG） */
export const VAC_TIER_CFG = {
  1: { winds: 12, rocks: 10, rings: 2, maxLen: 4.2, speed: 2.0, twist: 3.8, swirl: 10.5, radScale: 0.75, showCore: false },
  2: { winds: 24, rocks: 20, rings: 3, maxLen: 6.2, speed: 2.6, twist: 4.8, swirl: 14.0, radScale: 1.00, showCore: true },
  3: { winds: 36, rocks: 32, rings: 4, maxLen: 8.6, speed: 3.3, twist: 6.0, swirl: 18.5, radScale: 1.32, showCore: true },
}

/** 三档差异化配色（风丝 / 气环 / 核心是叠加发光，碎石是 PBR） */
export const VAC_MATS: Record<number, { windA: MatSpec; windB: MatSpec; windC?: MatSpec; ring: MatSpec; ringB?: MatSpec; core: MatSpec; rockA: MatSpec; rockB: MatSpec }> = {
  1: {
    windA: additive(0.32, 0.56, 0.68), windB: additive(0.48, 0.72, 0.80), ring: additive(0.28, 0.54, 0.68), core: additive(0.35, 0.65, 0.75),
    rockA: color(0.60, 0.56, 0.52, 0.88, 0.0), rockB: color(0.72, 0.44, 0.34, 0.86, 0.0),
  },
  2: {
    windA: additive(0.10, 0.58, 0.94), windB: additive(0.30, 0.84, 1.00), ring: additive(0.12, 0.55, 0.90), core: additive(0.24, 0.82, 1.00),
    rockA: color(0.56, 0.55, 0.54, 0.85, 0.0), rockB: color(0.76, 0.40, 0.28, 0.85, 0.0),
  },
  3: {
    windA: additive(0.48, 0.22, 0.98), windB: additive(0.26, 0.88, 1.00), windC: additive(0.95, 0.72, 0.22),
    ring: additive(0.52, 0.28, 1.00), ringB: additive(0.24, 0.84, 1.00), core: additive(0.62, 0.32, 1.00),
    rockA: color(0.52, 0.50, 0.56, 0.80, 0.1), rockB: color(0.84, 0.56, 0.24, 0.72, 0.2),
  },
}

/** 负压气环的网格：单位半径，24 段 × 6 边，管径 0.045（≈ buildRingModel） */
export function vacRingGeometry(): Geometry {
  return ringGeometry(24, 6, 0.045)
}

/** 旋风裹挟的低多边形不规则碎石（扁一点的二十面体，半径约 0.026–0.036；≈ buildChunkModel） */
export function vacChunkGeometry(): Geometry {
  const t = (1 + sqrt(5)) / 2
  const V = [[-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0], [0, -1, t], [0, 1, t],
    [0, -1, -t], [0, 1, -t], [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1]]
  const F = [[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4],
    [11, 10, 2], [10, 7, 6], [7, 1, 8], [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9],
    [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]]
  const P = V.map((v, i0) => {
    const i = i0 + 1
    const l = sqrt(v[0] * v[0] + v[1] * v[1] + v[2] * v[2])
    const k = (0.72 + ((i * 37) % 10) * 0.04) * 0.036 / l
    return [v[0] * k, v[1] * k * 0.85, v[2] * k]
  })
  const positions = new Float32Array(F.length * 9), normals = new Float32Array(F.length * 9), indices = new Uint32Array(F.length * 3)
  let o = 0
  for (const f of F) {
    const a = P[f[0]]
    let b = P[f[1]], c = P[f[2]]
    let n = unitCross(a, b, c)
    if (n[0] * (a[0] + b[0] + c[0]) + n[1] * (a[1] + b[1] + c[1]) + n[2] * (a[2] + b[2] + c[2]) < 0) {
      const tmp = b; b = c; c = tmp
      n = [-n[0], -n[1], -n[2]]
    }
    for (const p of [a, b, c]) { positions.set(p, o * 3); normals.set(n, o * 3); indices[o] = o; o++ }
  }
  return { positions, normals, indices }
}

/** 准星方向的右 / 上基向量（≈ basis） */
function basis(fwd: Vec3) {
  const refUp = abs(fwd.y) > 0.92 ? v3(1, 0, 0) : v3(0, 1, 0)
  const right = refUp.cross(fwd).normalized()
  const up = fwd.cross(right).normalized()
  return { right, up }
}

/** 吸渣旋风（≈ VacuumFx 模块状态）：winds / rocks / rings / core 是固定数量的实例，每帧原地更新 */
export class VacuumFx {
  /** 特效是否开着（关着时全部实例 visible = false） */
  on = false
  /** 当前档位（0 = 还没应用过） */
  tier = 0
  /** 累计时间（只在开着时走） */
  time = 0
  readonly winds: FxInst[] = []
  readonly rocks: FxInst[] = []
  readonly rings: FxInst[] = []
  readonly core: FxInst
  private windCfg: { lane: number; phase: number; radMul: number }[] = []
  private rockCfg: { phase: number; angOff: number; radMul: number; spinX: number; spinY: number; spinZ: number }[] = []
  private ringCfg: { phase: number }[] = []

  constructor() {
    for (let i = 1; i <= VAC_MAX_WINDS; i++) {
      this.winds.push(newInst('Box', VAC_MATS[2].windA))
      this.windCfg.push({ lane: (i - 1) % 3, phase: (i - 1) / VAC_MAX_WINDS, radMul: 0.80 + 0.36 * (((i * 37) % 10) / 10) })
    }
    for (let i = 1; i <= VAC_MAX_ROCKS; i++) {
      this.rocks.push(newInst('Chunk', i % 2 === 1 ? VAC_MATS[2].rockA : VAC_MATS[2].rockB))
      this.rockCfg.push({
        phase: (i - 1) / VAC_MAX_ROCKS, angOff: i * 2.39996, radMul: 0.70 + 0.60 * (((i * 53) % 10) / 10),
        spinX: 380 + (i % 5) * 95, spinY: 310 + (i % 7) * 75, spinZ: 260 + (i % 4) * 85,
      })
    }
    for (let i = 1; i <= VAC_MAX_RINGS; i++) {
      this.rings.push(newInst('Ring', VAC_MATS[2].ring))
      this.ringCfg.push({ phase: (i - 1) / VAC_MAX_RINGS })
    }
    this.core = newInst('Sphere', VAC_MATS[3].core)
  }

  /** 全部实例（渲染层遍历用） */
  all(): FxInst[] {
    return [...this.winds, ...this.rocks, ...this.rings, this.core]
  }

  private setAllVisible(v: boolean) {
    for (const i of this.winds) i.visible = v
    for (const i of this.rocks) i.visible = v
    for (const i of this.rings) i.visible = v
    this.core.visible = v
  }

  /** ≈ applyTierMaterials：换档时换材质、开关多出来的实例 */
  private applyTier(tier: number) {
    if (this.tier === tier) return
    this.tier = tier
    const m = VAC_MATS[tier] ?? VAC_MATS[2]
    const cfg = VAC_TIER_CFG[tier] ?? VAC_TIER_CFG[2]
    for (let i = 1; i <= VAC_MAX_WINDS; i++) {
      const w = this.winds[i - 1]
      if (i <= cfg.winds) {
        w.material = tier === 3 && i % 4 === 0 ? m.windC : (i % 2 === 1 ? m.windA : m.windB)
        w.visible = true
      } else w.visible = false
    }
    for (let i = 1; i <= VAC_MAX_ROCKS; i++) {
      const r = this.rocks[i - 1]
      if (i <= cfg.rocks) {
        r.material = i % 2 === 1 ? m.rockA : m.rockB
        r.visible = true
      } else r.visible = false
    }
    for (let i = 1; i <= VAC_MAX_RINGS; i++) {
      const rg = this.rings[i - 1]
      if (i <= cfg.rings) {
        rg.material = tier === 3 && i % 2 === 0 ? m.ringB : m.ring
        rg.visible = true
      } else rg.visible = false
    }
    this.core.material = m.core
    this.core.visible = cfg.showCore
  }

  /**
   * 每帧更新（≈ VacuumFx.Update）
   * @param dt 真实时间
   * @param active 吸渣器在工作
   * @param tier 1 | 2 | 3
   * @param origin 吸口世界坐标
   * @param aimDir 准星方向
   * @param reachDist 实际可见旋风长度（受墙距裁剪）
   * @param coneR 吸口覆盖视觉半径（工具的 coneRadius）
   */
  update(dt: number, active: boolean, tier: number, origin: V3T | null, aimDir: V3T | null, reachDist?: number | null, coneR?: number | null) {
    if (!active || !origin || !aimDir) {
      if (this.on) {
        this.on = false
        this.setAllVisible(false)
      }
      return
    }
    tier = max(1, min(3, tier ?? 1))
    if (!this.on) {
      this.on = true
      this.tier = 0
    }
    this.applyTier(tier)
    this.time += dt
    this.layout(this.time, tier, origin, aimDir, reachDist, coneR)
  }

  /** 按累计时间 time 摆好这一档全部实例（update 的后半段；tier 已夹到 1..3） */
  layout(time: number, tier: number, origin: V3T, aimDir: V3T, reachDist?: number | null, coneR?: number | null) {
    const cfg = VAC_TIER_CFG[tier]
    const o = v3(origin[0], origin[1], origin[2])
    const fwd = v3(aimDir[0], aimDir[1], aimDir[2]).normalized()
    const { right, up } = basis(fwd)
    const len = max(0.35, min(cfg.maxLen, reachDist ?? cfg.maxLen))
    const r = max(0.25, min(1.8, (coneR ?? 2.4) * 0.22 * cfg.radScale))
    const pi2 = pi * 2.0
    const at = (along: number, ang: number, rad: number) =>
      o.add(fwd.mul(along)).add(right.mul(cos(ang)).add(up.mul(sin(ang))).mul(rad))

    // 1. 反向高速旋入吸口的螺旋流线风刃（Box 沿 +Z 拉长指向下一段）
    for (let i = 0; i < cfg.winds; i++) {
      const w = this.winds[i], c = this.windCfg[i]
      const u = 1.0 - ((c.phase + time * cfg.speed) % 1.0)
      const uNext = max(0.0, u - 0.085)
      const radNow = (0.024 + r * 1.15 * (u ** 1.32)) * c.radMul
      const radNext = (0.024 + r * 1.15 * (uNext ** 1.32)) * c.radMul
      const angNow = c.lane * (pi2 / 3.0) + u * cfg.twist - time * cfg.swirl
      const angNext = c.lane * (pi2 / 3.0) + uNext * cfg.twist - time * cfg.swirl
      const p0 = at(len * u, angNow, radNow)
      const p1 = at(len * uNext, angNext, radNext)
      const seg = p1.sub(p0)
      const sl = seg.len()
      setPos(w, p0)
      if (sl > 0.001) setRot(w, fromTo(v3(0, 0, 1), seg.div(sl)))
      const env = sin(u * pi)
      const thick = (tier === 3 ? 0.015 : tier === 2 ? 0.011 : 0.008) * (0.55 + 0.75 * env)
      setScale(w, thick, thick, max(0.06, sl * 1.35))
    }

    // 2. 被强风卷起翻滚吸入炮口的碎石 / 渣土粒
    for (let i = 0; i < cfg.rocks; i++) {
      const rk = this.rocks[i], c = this.rockCfg[i], n = i + 1
      const u = 1.0 - ((c.phase + time * (cfg.speed * 0.82)) % 1.0)
      const radNow = (0.030 + r * 1.65 * (u ** 1.18)) * c.radMul
      const ang = c.angOff + u * (cfg.twist * 1.35) - time * (cfg.swirl * 0.85)
      setPos(rk, at(len * u, ang, radNow))
      setRot(rk, euler((time * c.spinX + n * 73) % 360, (time * c.spinY + n * 41) % 360, (time * c.spinZ + n * 29) % 360))
      const sc = min(1.0, u * 4.5) * min(1.0, (1.0 - u) * 5.0) * (tier === 3 ? 1.35 : tier === 2 ? 1.05 : 0.80)
      setScale(rk, sc, sc, sc)
    }

    // 3. 紧贴吸口逐级向内收缩的负压引力气环
    const qFwd = fromTo(v3(0, 0, 1), fwd)
    for (let i = 0; i < cfg.rings; i++) {
      const rg = this.rings[i], c = this.ringCfg[i]
      const u = 1.0 - ((c.phase + time * (cfg.speed * 1.1)) % 1.0)
      const dist = 0.02 + u * min(0.95 * cfg.radScale, len * 0.35)
      const rr = 0.048 + u * (r * 0.78)
      const env = sin(u * pi)
      setPos(rg, o.add(fwd.mul(dist)))
      setRot(rg, qFwd)
      setScale(rg, rr, rr, 0.06 + 0.14 * env)
    }

    // 4. 中 / 高级炮口脉冲核心辉光球
    if (cfg.showCore) {
      const pulse = 1.0 + sin(time * 26.0) * 0.18
      const cs = (tier === 3 ? 0.068 : 0.042) * pulse
      setPos(this.core, o.add(fwd.mul(0.03)))
      setScale(this.core, cs, cs, cs)
    }
  }

  isActive() {
    return this.on
  }

  /** ≈ VacuumFx.Clear */
  clear() {
    if (this.on) {
      this.on = false
      this.setAllVisible(false)
    }
  }
}

/**
 * 纯函数版：旋风开着、累计走了 time 秒时这一帧的全部实例（风丝 36 + 碎石 32 + 气环 4 + 核心 1，顺序同 VacuumFx.all()）。
 * 和 VacuumFx 逐帧 update 到同一个 time 的结果一样（风丝方向在段长 ≤ 1 毫米时原版沿用上一帧，这里没有上一帧就是默认朝向；实际段长不会这么短）。
 */
export function vacuumFrame(time: number, tier: number, origin: V3T, aimDir: V3T, reachDist?: number | null, coneR?: number | null): FxInst[] {
  const fx = new VacuumFx()
  tier = max(1, min(3, tier ?? 1))
  fx.on = true
  ;(fx as any).applyTier(tier)
  fx.time = time
  fx.layout(time, tier, origin, aimDir, reachDist, coneR)
  return fx.all()
}
