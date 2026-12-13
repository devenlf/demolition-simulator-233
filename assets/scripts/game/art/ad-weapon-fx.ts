// 3 款激励超级武器的 3D 特效与飞行弹道 ≈ 原版 Game/AdWeaponFx.lua：
//   1m 超频脉冲破壁钻：命中点蓝电脉冲闪光（0.08 秒缩没）
//   3m 重型爆破火箭筒：实体飞行火箭弹（金属弹体 + 红弹头 + 尾焰）+ 尾烟 + 火球与冲击波环
//   5m 超载蓝焰拆楼炮：持续蓝紫等离子光束（内外两层圆柱 + 命中光球 + 3 道流动光环）+ 10 秒 CD 大招「奇点坍缩弹」飞掠与紫蓝震爆
// 纯逻辑：弹道推进（launch / update / projectileCount）照原版逐帧算，射线检测、命中回调、扬尘、音效、随机数都由外面注入；
// 每帧的可见实例（光束、闪光、弹体位置 / 旋转、爆炸火球与冲击波缩放）原地更新，渲染层照着摆。
// 坐标沿用原版 UrhoX 左手系（见 meshkit.ts 文件头）。
import { Geometry, ModelNode, Q4T, Quat, V3T, Vec3, euler, fromTo, node, part, v3 } from './meshkit'
import { additive, color } from './mat-spec'
import { newInst, ringGeometry, setPos, setRot, setScale } from './fx-common'

const { sin, max, PI: pi } = Math

/** 特效材质（原版 AdWeaponFx.Init 的 mats_；叠加发光 + 弹体 PBR） */
export const AD_MATS = {
  cyanCore: additive(0.75, 0.96, 1.00),
  cyanOuter: additive(0.16, 0.62, 1.00),
  violetGlow: additive(0.60, 0.28, 1.00),
  fireCore: additive(1.00, 0.72, 0.18),
  fireOuter: additive(1.00, 0.36, 0.08),
  warhead: color(0.86, 0.14, 0.10, 0.38, 0.35),
  metal: color(0.24, 0.26, 0.30, 0.40, 0.85),
  gold: color(0.95, 0.74, 0.20, 0.26, 0.88),
}

/** 冲击波 / 光束光环的网格：单位半径，20 段 × 6 边，管径 0.06（≈ AdWeaponFx 的 buildRingModel） */
export function adRingGeometry(): Geometry {
  return ringGeometry(20, 6, 0.06)
}

/** 弹道参数：奇点弹 26 米 / 秒、火箭弹 44 米 / 秒，默认最远 32 米；爆炸半径 5.2 / 3.0，持续 0.6 / 0.45 秒 */
export const AD_PROJ = {
  singularity: { speed: 26.0, burstR: 5.2, burstLife: 0.60, dust: 10, dustSize: 2.4, trailSize: 0.55, gain: 1.0 },
  rocket: { speed: 44.0, burstR: 3.0, burstLife: 0.45, dust: 6, dustSize: 1.6, trailSize: 0.35, gain: 0.9 },
  maxDist: 32.0, trailEvery: 0.03, groundY: 0.05, groundLift: 0.08, rayExtra: 0.25,
}

/** 射线检测：从 origin 沿 dir 查 dist 米，命中返回距离（和可选的法线），没中返回 null */
export type AdRayFn = (origin: V3T, dir: V3T, dist: number) => { t: number; normal?: V3T } | null
/** 命中回调：爆点与法线（打到地面法线朝上，飞满射程没打到东西 = 反向飞行方向） */
export type AdHitFn = (pos: V3T, normal: V3T) => void

export interface AdFxHooks {
  /** 随机数（≈ math.random），默认 Math.random */
  rand?: () => number
  /** 扬尘（≈ Debris.SpawnDust(x, y, z, size, kind, vx, vy, vz)） */
  dust?: (x: number, y: number, z: number, size: number, kind: string, vx: number, vy: number, vz: number) => void
  /** 音效（≈ Sfx.Play(name, opts)） */
  sound?: (name: string, opts: { gain: number; minGap: number }) => void
}

/** 飞行中的弹 */
export interface AdProjectile {
  id: number
  kind: 'rocket' | 'singularity'
  /** 弹体节点的世界位置 / 旋转（奇点弹每帧自转） */
  pos: Vec3
  rot: Quat
  dir: Vec3
  speed: number
  traveled: number
  maxDist: number
  trailT: number
  rayFn: AdRayFn | null
  onHit: AdHitFn | null
}

/** 爆炸火球 + 冲击波环 */
export interface AdBurst {
  id: number
  violet: boolean
  pos: V3T
  t: number
  life: number
  maxR: number
  /** 火球（Orb，Sphere）缩放；冲击波（Wave，Ring，本地旋转 (90,0,0) 躺平）缩放 */
  orbScale: V3T
  waveScale: V3T
}

/** 弹体模型（挂在弹节点下，节点本身按 pos / rot 摆）：
 *  奇点弹 = Core 青白球 0.42 + Halo 紫光球 0.68 + R1 / R2 两道交叉光环；火箭弹 = Tube 金属圆柱 + Nose 红弹头锥 + Flame 尾焰球 */
export function buildProjectile(kind: 'rocket' | 'singularity'): ModelNode {
  const isSing = kind === 'singularity'
  const n = node(isSing ? 'SingularityOrb' : 'RocketProj')
  const p = (name: string, model: 'Sphere' | 'Ring' | 'Cylinder' | 'Cone', pos: V3T, scale: V3T, mat, rot?: V3T) => {
    const c = part(n, model, pos, scale, mat, rot)
    c.name = name
    c.castShadows = false
    return c
  }
  if (isSing) {
    p('Core', 'Sphere', [0, 0, 0], [0.42, 0.42, 0.42], AD_MATS.cyanCore)
    p('Halo', 'Sphere', [0, 0, 0], [0.68, 0.68, 0.68], AD_MATS.violetGlow)
    p('R1', 'Ring', [0, 0, 0], [0.56, 0.56, 0.16], AD_MATS.cyanOuter)
    p('R2', 'Ring', [0, 0, 0], [0.56, 0.56, 0.16], AD_MATS.violetGlow, [90, 0, 0])
  } else {
    p('Tube', 'Cylinder', [0, 0, 0], [0.11, 0.48, 0.11], AD_MATS.metal, [90, 0, 0])
    p('Nose', 'Cone', [0, 0, 0.30], [0.13, 0.22, 0.13], AD_MATS.warhead, [90, 0, 0])
    p('Flame', 'Sphere', [0, 0, -0.30], [0.18, 0.18, 0.34], AD_MATS.fireCore)
  }
  return n
}

/** 爆炸模型：Orb 火球（紫 / 火色）+ Wave 冲击波环（躺平），缩放每帧按 AdBurst.orbScale / waveScale 改 */
export function buildBurst(violet: boolean): ModelNode {
  const n = node('Burst')
  const orb = part(n, 'Sphere', [0, 0, 0], [1, 1, 1], violet ? AD_MATS.violetGlow : AD_MATS.fireCore)
  orb.name = 'Orb'; orb.castShadows = false
  const ring = part(n, 'Ring', [0, 0, 0], [1, 1, 1], violet ? AD_MATS.cyanCore : AD_MATS.fireOuter, [90, 0, 0])
  ring.name = 'Wave'; ring.castShadows = false
  return n
}

export class AdWeaponFx {
  /** 特效时间（update 推进） */
  time = 0
  /** 蓝焰光束：on 时 core / outer（Cylinder）、hitOrb（Sphere）、rings（Ring ×3）可见 */
  readonly beam = {
    on: false,
    core: newInst('Cylinder', AD_MATS.cyanCore),
    outer: newInst('Cylinder', AD_MATS.cyanOuter),
    hitOrb: newInst('Sphere', AD_MATS.violetGlow),
    rings: [1, 2, 3].map(i => newInst('Ring', i % 2 === 1 ? AD_MATS.cyanOuter : AD_MATS.violetGlow)),
  }
  /** 脉冲闪光（Sphere，青白） */
  readonly pulse = newInst('Sphere', AD_MATS.cyanCore)
  pulseT = 0
  readonly projectiles: AdProjectile[] = []
  readonly bursts: AdBurst[] = []
  private seq = 0
  private rand: () => number
  constructor(private hooks: AdFxHooks = {}) {
    this.rand = hooks.rand ?? Math.random
  }

  /** ≈ AdWeaponFx.PulseFlash：1m 脉冲钻命中点闪一下 */
  pulseFlash(pos: V3T | null) {
    if (!pos) return
    this.pulse.px = pos[0]; this.pulse.py = pos[1]; this.pulse.pz = pos[2]
    setScale(this.pulse, 0.22, 0.22, 0.22)
    this.pulse.visible = true
    this.pulseT = 0.08
  }

  private beamVisible(v: boolean) {
    this.beam.on = v
    this.beam.core.visible = v; this.beam.outer.visible = v; this.beam.hitOrb.visible = v
    for (const r of this.beam.rings) r.visible = v
  }

  /** ≈ AdWeaponFx.SetPlasmaBeam：5m 蓝焰炮开火时每帧给炮口和光束终点（不开火传 false） */
  setPlasmaBeam(active: boolean, fromPos?: V3T | null, toPos?: V3T | null, widthMul?: number) {
    if (!active || !fromPos || !toPos) {
      if (this.beam.on) this.beamVisible(false)
      return
    }
    const from = v3(fromPos[0], fromPos[1], fromPos[2]), to = v3(toPos[0], toPos[1], toPos[2])
    const seg = to.sub(from)
    const len = seg.len()
    if (len < 0.08) {
      if (this.beam.on) this.beamVisible(false)
      return
    }
    if (!this.beam.on) this.beamVisible(true)
    const time = this.time
    const dir = seg.div(len)
    const mid = from.add(to).mul(0.5)
    const qCyl = dir.y < -0.9999 ? euler(180, 0, 0) : fromTo(v3(0, 1, 0), dir)
    const qFwd = fromTo(v3(0, 0, 1), dir)
    // 原版 2bf27d7：widthMul（爬塔蓝焰炮 Lv10 光束 ×1.65 × 单武器范围调参）同时放大光束、命中光球、旋环
    const wm = widthMul ?? 1.0
    const pulse = (1.0 + sin(time * 42.0) * 0.22) * wm
    const B = this.beam
    setPos(B.core, mid); setRot(B.core, qCyl); setScale(B.core, 0.042 * pulse, len, 0.042 * pulse)
    setPos(B.outer, mid); setRot(B.outer, qCyl); setScale(B.outer, 0.115 * pulse, len, 0.115 * pulse)
    setPos(B.hitOrb, to)
    const hs = (0.42 + sin(time * 34.0) * 0.12) * wm
    setScale(B.hitOrb, hs, hs, hs)
    B.rings.forEach((rn, i0) => {
      const i = i0 + 1
      const u = ((i - 1) / 3.0 + time * 2.8) % 1.0
      setPos(rn, from.add(dir.mul(len * u)))
      setRot(rn, qFwd.mul(euler(0, 0, time * 360 + i * 90)))
      const rr = (0.09 + 0.24 * sin(u * pi)) * wm
      setScale(rn, rr, rr, 0.12)
    })
  }

  private spawnBurst(pos: Vec3, maxRadius: number, violet: boolean) {
    this.bursts.push({ id: ++this.seq, violet, pos: pos.toArray(), t: 0, life: violet ? AD_PROJ.singularity.burstLife : AD_PROJ.rocket.burstLife,
      maxR: maxRadius, orbScale: [1, 1, 1], waveScale: [1, 1, 1] })
  }

  /** ≈ AdWeaponFx.Launch：发射 3m 火箭弹（'rocket'）或 5m 大招奇点坍缩弹（'singularity'） */
  launch(kind: 'rocket' | 'singularity', startPos: V3T, dir: V3T, maxDist: number | null, rayFn: AdRayFn | null, onHit: AdHitFn | null): AdProjectile {
    const d = v3(dir[0], dir[1], dir[2]).normalized()
    const isSing = kind === 'singularity'
    const p: AdProjectile = {
      id: ++this.seq, kind, pos: v3(startPos[0], startPos[1], startPos[2]), rot: fromTo(v3(0, 0, 1), d), dir: d,
      speed: isSing ? AD_PROJ.singularity.speed : AD_PROJ.rocket.speed,
      traveled: 0, maxDist: maxDist ?? AD_PROJ.maxDist, trailT: 0, rayFn, onHit,
    }
    this.projectiles.push(p)
    return p
  }

  /** ≈ AdWeaponFx.Update：推进脉冲闪光、弹道（撞墙 / 落地 / 飞满射程就爆）、爆炸火球与冲击波 */
  update(dt: number) {
    this.time += dt
    const rand = this.rand
    if (this.pulseT > 0) {
      this.pulseT -= dt
      if (this.pulseT <= 0) this.pulse.visible = false
      else {
        const s = 0.08 + 0.22 * (this.pulseT / 0.08)
        setScale(this.pulse, s, s, s)
      }
    }

    let i = 0
    while (i < this.projectiles.length) {
      const p = this.projectiles[i]
      const step = p.speed * dt
      let hitT: number | null = null
      let hitN: Vec3 | null = null
      if (p.rayFn) {
        const h = p.rayFn(p.pos.toArray(), p.dir.toArray(), step + AD_PROJ.rayExtra)
        if (h) {
          hitT = h.t
          if (h.normal) hitN = v3(h.normal[0], h.normal[1], h.normal[2])
        }
      }
      let nextPos = p.pos.add(p.dir.mul(hitT ?? step))
      const hitGround = nextPos.y <= AD_PROJ.groundY
      if (hitGround && hitT === null) {
        nextPos = v3(nextPos.x, AD_PROJ.groundLift, nextPos.z)
        hitN = v3(0, 1, 0)
      }
      p.traveled += hitT ?? step
      if (hitT !== null || hitGround || p.traveled >= p.maxDist) {
        const isSing = p.kind === 'singularity'
        const P = isSing ? AD_PROJ.singularity : AD_PROJ.rocket
        this.spawnBurst(nextPos, P.burstR, isSing)
        this.hooks.sound?.('explosion', { gain: P.gain, minGap: 0.05 })
        for (let k = 0; k < P.dust; k++) {
          const x = nextPos.x + (rand() - 0.5) * 1.4
          const y = max(0.2, nextPos.y + rand() * 1.2)
          const z = nextPos.z + (rand() - 0.5) * 1.4
          const vx = (rand() - 0.5) * 4, vy = 1.5 + rand() * 2.5, vz = (rand() - 0.5) * 4
          this.hooks.dust?.(x, y, z, P.dustSize, 'concrete', vx, vy, vz)
        }
        this.projectiles.splice(i, 1)
        p.onHit?.(nextPos.toArray(), (hitN ?? p.dir.neg()).toArray())
      } else {
        p.pos = nextPos
        if (p.kind === 'singularity') p.rot = p.rot.mul(euler(180 * dt, 260 * dt, 140 * dt))
        p.trailT += dt
        if (p.trailT >= AD_PROJ.trailEvery) {
          p.trailT = 0
          this.hooks.dust?.(nextPos.x, nextPos.y, nextPos.z, p.kind === 'singularity' ? AD_PROJ.singularity.trailSize : AD_PROJ.rocket.trailSize,
            'concrete', 0, 0.4, 0)
        }
        i++
      }
    }

    let j = 0
    while (j < this.bursts.length) {
      const b = this.bursts[j]
      b.t += dt
      const k = b.t / b.life
      if (k >= 1.0) {
        this.bursts.splice(j, 1)
      } else {
        const ease = 1.0 - (1.0 - k) * (1.0 - k)
        const os = max(0.05, b.maxR * 0.65 * sin(k * pi))
        b.orbScale = [os, os, os]
        const rs = b.maxR * (0.25 + 0.95 * ease)
        b.waveScale = [rs, rs, max(0.04, 0.32 * (1.0 - k))]
        j++
      }
    }
  }

  isBeamActive() {
    return this.beam.on
  }

  projectileCount() {
    return this.projectiles.length
  }

  /** ≈ AdWeaponFx.Clear：关光束、清空弹和爆炸 */
  clear() {
    this.setPlasmaBeam(false)
    this.projectiles.length = 0
    this.bursts.length = 0
  }
}

/** 弹体节点的世界旋转（四元数 [w, x, y, z]） */
export function projectileQuat(p: AdProjectile): Q4T {
  return p.rot.toArray()
}
