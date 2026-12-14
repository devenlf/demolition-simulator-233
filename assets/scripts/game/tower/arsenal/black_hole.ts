// #7 黑洞坍缩器 black_hole（70 层 Boss 解锁）≈ 原版 1c2e7b6 scripts/Game/Arsenal/black_hole.lua（794 行，行号指 2bf27d7 版 744 行；ea83b40 的改动另注）：紫黑 + 品红。
// 双模：出手键中程引力脉冲弹（冷却 0.6 秒，34 米 / 秒直飞，命中半径 1.8 爆开 + 吸附 r + 2.5 米碎渣）；
// 通用技能键投小黑洞（冷却 6 秒，Lv20 4 秒；种子 32 米 / 秒、最远 18 米）：停在命中面前 0.65 米、存在 3 秒——
// 每 0.06 秒按 18 个黄金角球面方向轮流剥蚀一个 1.45 米小球（伤害 = 大招 60 × 0.3），每 0.15 秒把吸附半径（5.5 米，Lv10 8 米）里的碎渣吸向涡心，
// 最后 0.22 秒按 u² 压缩（暗核 / 能量球 / 吸积环收缩、压缩环由 3.8 收到 0.3），第 3 秒内爆（半径 4.5，Lv10 5.5；伤害 180 + 吸收格数 × 0.6（≤ 240）），
// 再吸一次碎渣、塌方分帧收尾。场上最多 1 个（Lv30 2 个，多了先内爆最老的）。Boss 层大招开 60% 配额，种子落地转交给黑洞。
// 视觉：暗核 + 能量球 + 2 个吸积环（压缩时 980° / 860° 每秒）+ 14 个绕行碎块 + 压缩环，内爆双层立体冲击环（./fx-scene.ts，主循环并进 TowerFx 一起画）。
// 1c2e7b6（ea83b40）：脉冲弹 / 吸附 / 剥蚀 / 内爆半径按目标楼格径放宽（Shared.gridRadius；剥蚀小球 ≤4.6 米、每拍最多 600 格），0.25 米楼不变。
// 碎渣吸附走 ctx.PullDebris（game/debris.ts pullSphere，爬塔里碎块到涡心直接折现）。
import type { ArsenalWeapon } from '../tower-arsenal'
import type { Wall } from '../../wall'
import type { ModelNode } from '../../art/meshkit'
import { euler, fromTo, v3 } from '../../art/meshkit'
import { color } from '../../art/mat-spec'
import type { Palette } from '../../art/viewmodels'
import type { WeaponMeshData } from '../../art/tower-weapon-model'
import type { ArsenalQuota } from '../arsenal-frame'
import { ArsenalShared, M4bRc, Shared } from './shared'
import type { FxNode } from './fx-scene'
import { buildM4bWeaponView, m4bGlowMat } from './view'
import { ArsenalCtx, V3, add, mul, sub, v } from './util'

const sin = Math.sin, cos = Math.cos, min = Math.min, max = Math.max, floor = Math.floor, pi = Math.PI, sqrt = Math.sqrt

/** 第 73–74 行 */
const ORB_COUNT = 18
const GOLDEN_ANGLE = pi * (3.0 - sqrt(5.0))

/** 第 78–90 行：18 个均匀球壳采样方向（分帧表层剥蚀用） */
let shellDirs_: V3[] | null = null
function getShellDirs(): V3[] {
  if (shellDirs_) return shellDirs_
  const dirs: V3[] = []
  for (let i = 1; i <= ORB_COUNT; i++) {
    const y = 1.0 - ((i - 0.5) / ORB_COUNT) * 2.0
    const r = sqrt(max(0.0, 1.0 - y * y))
    const theta = GOLDEN_ANGLE * (i - 1)
    dirs.push(v(cos(theta) * r, y, sin(theta) * r))
  }
  shellDirs_ = dirs
  return dirs
}

interface Bolt { kind: 'pulse' | 'seed'; node: FxNode | null; pos: V3; dir: V3; speed: number; traveled: number; maxDist: number; rc: M4bRc; ctx: ArsenalCtx | null; quota?: ArsenalQuota | null }
interface Orb { node: FxNode; phase: number; tilt: number; speed: number }
interface Hole {
  pos: V3; t: number; duration: number; shrinkWindow: number; shrinkStarted: boolean; erodeAcc: number; settleAcc: number; sampleIdx: number
  absorbedCells: number; attractR: number; erodeR: number; dmgMul: number; radiusMul: number; power: number; level: number
  targetCell: number; cs: number; hitRef: { wall: Wall } | null
  quota: ArsenalQuota | null; ctx: ArsenalCtx | null
  node: FxNode | null; core: FxNode | null; halo: FxNode | null; ring1: FxNode | null; ring2: FxNode | null; shrinkRing: FxNode | null; orbs: Orb[]
  hitWalls?: Wall[]; hitWallSeen?: Set<Wall>
}
interface Burst { node: FxNode; orb: FxNode; ring: FxNode; ringTilt: FxNode | null; t: number; life: number; maxR: number; isImplode: boolean }

function newStats() {
  return {
    fires: 0, skills: 0, erodeSteps: 0, compressCount: 0, implodes: 0, absorbedCells: 0, debrisPulled: 0, activeSphereDebris: 0,
    maxActiveHoles: 0, maxStepMs: 0.0, lastDmgMul: 0.0, lastRange: 0.0, lastIsCrit: false, lastTargetCell: 0.25, lastEffRadius: 0.0,
  }
}

export function installBlackHole(W: ArsenalWeapon): void {
  let bolts: Bolt[] = []
  let holes: Hole[] = []
  let bursts: Burst[] = []
  let tailSettles: any[] = []
  let lastCtx: ArsenalCtx | null = null
  let stats = newStats()
  const T = () => W.tool as any

  // 第 121–123 行
  W.SkillCooldown = (lv: number) => ((lv ?? 1) >= 20 ? 4.0 : 6.0)

  // 第 128–137 行
  W.BuildView = (parent: ModelNode, P: Palette, data: WeaponMeshData) => buildM4bWeaponView(W.id, parent, P, data, {
    purple_dark: color(0.11, 0.06, 0.18, 0.40, 0.58),
    gunmetal: P.gunmetal,
    silver: P.titanium,
    glow_magenta: m4bGlowMat(W.id, [0.94, 0.12, 0.78], 1.25),
  }, v(0, 0.015, 0.21))

  // 第 143–179 行
  function spawnBurst(ctx: any, pos: V3, maxR: number, isImplode: boolean) {
    const fxRoot = Shared.ensureFxNode(ctx, 'BlackHoleFx')
    if (!fxRoot) return
    if (!Shared.getScene(ctx)) return
    const n = fxRoot.createChild('BHBurst')
    n.position = v(pos.x, pos.y, pos.z)
    const orb = n.createChild('Orb').setModel('Sphere', Shared.makeAddMat(isImplode ? 1.00 : 0.86, isImplode ? 0.34 : 0.18, isImplode ? 0.94 : 0.84))
    const ring = n.createChild('Ring').setModel('Ring', Shared.makeAddMat(isImplode ? 0.96 : 0.68, 0.14, 0.98))
    let ringTilt: FxNode | null = null
    if (isImplode) {
      ringTilt = n.createChild('ShockTilt').setModel('Ring', Shared.makeAddMat(0.68, 0.22, 1.00))
      ringTilt.rotation = euler(64, 0, 28)
    }
    bursts.push({ node: n, orb, ring, ringTilt, t: 0.0, life: isImplode ? 0.45 : 0.24, maxR, isImplode })
  }

  // 第 184–226 行：内爆（伤害 = 180 + 吸收格数 × 0.6 封顶 240）、塌方收尾、再吸一次碎渣
  function implodeHole(ctx: any, bh: Hole): number {
    stats.implodes++
    const activeCtx = bh.ctx ?? ctx
    const baseImplodeR = (bh.level >= 10 ? 5.5 : T().implodeRadius) * bh.radiusMul
    const [implodeR, targetCell] = Shared.gridRadius(activeCtx, baseImplodeR, bh.hitRef, bh.pos, {
      searchR: max(2.5, baseImplodeR + 2.0), minCells: 2.4, maxScale: 2.0, rate: 0.35,
    })
    stats.lastTargetCell = max(stats.lastTargetCell ?? 0.25, targetCell ?? 0.25)
    stats.lastEffRadius = implodeR
    const dmg = (T().implodeDamage + min(240.0, bh.absorbedCells * 0.6)) * bh.dmgMul
    const [killed] = Shared.damage(activeCtx, bh.pos.x, bh.pos.y, bh.pos.z, implodeR, dmg, bh.power, {
      kind: 'black_hole_implode', settle: false, deferSettle: true, quota: bh.quota, gridScaled: true, hit: bh.hitRef,
    })
    bh.absorbedCells += killed
    stats.absorbedCells += killed
    bh.hitWalls = bh.hitWalls ?? []
    bh.hitWallSeen = bh.hitWallSeen ?? new Set()
    if (killed > 0) Shared.appendAffectedWalls(bh.hitWalls, bh.hitWallSeen, activeCtx, bh.pos, implodeR)
    // 统一走 ctx.Settle（分帧预算接管），传受影响的墙，收尾做完再放配额
    ArsenalShared.finishOrQueueBossSettle(tailSettles, activeCtx, bh.quota, bh, { walls: bh.hitWalls, maxCells: 2600, pos: bh.pos, radius: implodeR })
    // 内爆收尾：把附近碎渣吸向涡心（爬塔里到了直接折现）
    const [pulled, activeS] = Shared.pullDebris(activeCtx, bh.pos.x, bh.pos.y, bh.pos.z, bh.attractR, 42.0)
    stats.debrisPulled += pulled
    stats.activeSphereDebris = activeS
    Shared.spawnChips(bh.pos.x, bh.pos.y, bh.pos.z, implodeR, 10, 'concrete', true)
    Shared.spawnDust(bh.pos.x, bh.pos.y, bh.pos.z, min(2.4, implodeR * 0.4))
    spawnBurst(activeCtx, bh.pos, implodeR * 0.95, true)
    Shared.playSfx(activeCtx, 'collapse_big', { gain: 0.95, minGap: 0.04 })
    Shared.playSfx(activeCtx, 'explosion', { gain: 0.90, minGap: 0.04 })
    Shared.shake(activeCtx, 0.65)
    Shared.hitstop(activeCtx, 0.05)
    if (bh.node) bh.node.remove()
    return killed
  }

  // 第 233–340 行
  function spawnBlackHole(ctx: any, pos: V3, rc: M4bRc, quota: ArsenalQuota | null | undefined, seedToken: any, hitRef: { wall: Wall } | null) {
    const maxActive = rc.level >= 30 ? 2 : 1
    while (holes.length >= maxActive) {
      const old = holes.shift()!
      implodeHole(ctx, old)
    }
    const baseAttractR = (rc.level >= 10 ? 8.0 : T().ultRadius) * rc.radiusMul
    const [attractR, targetCell, cs] = Shared.gridRadius(ctx, baseAttractR, hitRef, pos, {
      searchR: max(6.0, baseAttractR + 2.0), minCells: 3.0, maxScale: 1.75, rate: 0.25,
    })
    stats.lastTargetCell = targetCell
    stats.lastEffRadius = attractR
    const bh: Hole = {
      pos, t: 0.0, duration: T().duration, shrinkWindow: 0.22, shrinkStarted: false, erodeAcc: 0.0, settleAcc: 0.0, sampleIdx: 0,
      absorbedCells: 0, attractR, erodeR: attractR * 0.82, targetCell, cs, hitRef,
      dmgMul: rc.dmgMul, radiusMul: rc.radiusMul, power: rc.power, level: rc.level,
      quota: quota ?? null, ctx, node: null, core: null, halo: null, ring1: null, ring2: null, shrinkRing: null, orbs: [],
    }
    if (quota) ArsenalShared.transferBossQuota(seedToken, bh, W.id)
    const fxRoot = Shared.ensureFxNode(ctx, 'BlackHoleFx')
    if (fxRoot && Shared.getScene(ctx)) {
      const n = fxRoot.createChild('BlackHoleEntity')
      n.position = pos
      const core = n.createChild('Core').setModel('Sphere', color(0.06, 0.03, 0.10, 0.4, 0.2))
      core.scale = v(0.48, 0.48, 0.48)
      const halo = n.createChild('EnergyBall').setModel('Sphere', Shared.makeAddMat(0.92, 0.12, 0.78))
      halo.scale = v(0.68, 0.68, 0.68)
      const r1 = n.createChild('Accretion1').setModel('Ring', Shared.makeAddMat(0.96, 0.22, 0.86))
      r1.scale = v(1.15, 0.35, 1.15)
      const r2 = n.createChild('Accretion2').setModel('Ring', Shared.makeAddMat(0.54, 0.14, 0.94))
      r2.rotation = euler(58, 0, 32)
      r2.scale = v(1.42, 0.30, 1.42)
      // 吸聚碎渣形成环绕能量球颗粒（固定 14 个轻量立方块，非物理刚体）
      const orbMatA = Shared.makeAddMat(0.98, 0.26, 0.88)
      const orbMatB = color(0.55, 0.52, 0.58, 0.7, 0.1)
      for (let k = 1; k <= 14; k++) {
        const on = n.createChild('DebrisOrb_' + k).setModel('Box', (k % 3 === 0) ? orbMatB : orbMatA)
        bh.orbs[k - 1] = { node: on, phase: (k - 1) / 14, tilt: (k % 5 - 2) * 0.35, speed: 1.1 + (k % 4) * 0.25 }
      }
      const shrinkRing = n.createChild('CompressRing').setModel('Ring', Shared.makeAddMat(1.00, 0.24, 0.92))
      shrinkRing.scale = v(3.6, 0.24, 3.6)
      shrinkRing.setEnabled(false)
      bh.node = n; bh.core = core; bh.halo = halo; bh.ring1 = r1; bh.ring2 = r2; bh.shrinkRing = shrinkRing
    }
    holes.push(bh)
    if (holes.length > stats.maxActiveHoles) stats.maxActiveHoles = holes.length
  }

  // 第 345–383 行：普攻中程引力脉冲弹
  W.Fire = (ctx: ArsenalCtx, _charge?: number) => {
    if (ctx) lastCtx = ctx
    stats.fires++
    const rc = Shared.resolveCtx(ctx, W.tool)
    const startPos = rc.muzzle
    const maxDist = T().range * rc.rangeMul + rc.rangeAdd
    stats.lastDmgMul = rc.dmgMul
    stats.lastRange = maxDist
    stats.lastIsCrit = rc.isCrit
    Shared.playSfx(ctx, 'whoosh', { gain: 0.82, minGap: 0.04 })
    Shared.shake(ctx, 0.12)
    let node: FxNode | null = null
    const fxRoot = Shared.ensureFxNode(ctx, 'BlackHoleFx')
    if (fxRoot) {
      node = fxRoot.createChild('GravBolt')
      node.position = startPos
      const core = node.createChild('C').setModel('Sphere', Shared.makeAddMat(0.96, 0.18, 0.84))
      core.scale = v(0.24, 0.24, 0.34)
      node.rotation = fromTo(v3(0, 0, 1), v3(rc.dir.x, rc.dir.y, rc.dir.z))
    }
    bolts.push({ kind: 'pulse', node, pos: startPos, dir: rc.dir, speed: 34.0, traveled: 0.0, maxDist, rc, ctx })
  }

  // 第 387–444 行：大招投小黑洞
  W.Skill = (ctx: ArsenalCtx) => {
    if (ctx) lastCtx = ctx
    stats.skills++
    const rc = Shared.resolveCtx(ctx, W.tool)
    const seedRange = 18.0 * rc.rangeMul + rc.rangeAdd
    stats.lastDmgMul = rc.dmgMul
    stats.lastRange = seedRange
    stats.lastIsCrit = rc.isCrit
    const maxActive = rc.level >= 30 ? 2 : 1
    while (W.ActiveCount!() >= maxActive) {
      if (holes.length > 0) {
        const old = holes.shift()!
        implodeHole(ctx, old)
      } else {
        let removedSeed = false
        for (let idx = 0; idx < bolts.length; idx++) {
          const b = bolts[idx]
          if (b.kind === 'seed') {
            ArsenalShared.releaseBossQuota(b)
            if (b.node) b.node.remove()
            bolts.splice(idx, 1)
            removedSeed = true
            break
          }
        }
        if (!removedSeed) break
      }
    }
    const startPos = rc.muzzle
    Shared.playSfx(ctx, 'whoosh', { gain: 1.0, minGap: 0.04 })
    Shared.shake(ctx, 0.24)
    let node: FxNode | null = null
    const fxRoot = Shared.ensureFxNode(ctx, 'BlackHoleFx')
    if (fxRoot) {
      node = fxRoot.createChild('BlackHoleSeed').setModel('Sphere', Shared.makeAddMat(0.98, 0.16, 0.86))
      node.position = startPos
      node.scale = v(0.36, 0.36, 0.36)
    }
    const seedBolt: Bolt = { kind: 'seed', node, pos: startPos, dir: rc.dir, speed: 32.0, traveled: 0.0, maxDist: seedRange, rc, ctx }
    seedBolt.quota = ArsenalShared.acquireBossQuota(ctx, W.id, seedBolt, 0.60, rc.isBoss)
    bolts.push(seedBolt)
  }

  // 第 450–500 行：一拍分帧表层剥蚀（每帧最多采样 2 个方向点）+ 每 0.15 秒吸一次碎渣
  function stepErosion(ctx: any, bh: Hole, dt: number) {
    bh.erodeAcc += dt
    const interval = 0.06
    if (bh.erodeAcc < interval) return
    const steps = min(2, floor(bh.erodeAcc / interval))
    bh.erodeAcc -= steps * interval
    // 贴近黑洞表面向外逐步剥蚀：0.25 米楼每拍只扫 1.45 米小球（≤2.2 米）；1c2e7b6 起格子 > 0.25 米按格径放宽到 ≥2 格（≤4.6 米、每拍最多 600 格）
    const baseSubR = min(2.2, 1.45 * bh.radiusMul)
    let subR = baseSubR
    let erodeCellCap: number | undefined = undefined
    if ((bh.cs ?? 1.0) > 1.01) {
      subR = Shared.gridRadius(bh.ctx ?? ctx, baseSubR, bh.hitRef, bh.pos, { searchR: max(2.5, bh.attractR + 1.5), minCells: 2.0, maxScale: 2.4, rate: 0.45, maxR: 4.6 })[0]
      erodeCellCap = 600
    }
    const stepDmg = (T().ultDamage * bh.dmgMul) * 0.30
    bh.hitWalls = bh.hitWalls ?? []
    bh.hitWallSeen = bh.hitWallSeen ?? new Set()
    const shellDirs = getShellDirs()
    for (let s = 0; s < steps; s++) {
      if (bh.quota && bh.quota.exhausted()) break
      bh.sampleIdx = (bh.sampleIdx % ORB_COUNT) + 1
      const sdir = shellDirs[bh.sampleIdx - 1]
      const ringFrac = 0.35 + 0.55 * ((bh.sampleIdx % 3) / 2.0)
      const sx = bh.pos.x + sdir.x * bh.erodeR * ringFrac
      const sy = max(0.25, bh.pos.y + sdir.y * bh.erodeR * ringFrac)
      const sz = bh.pos.z + sdir.z * bh.erodeR * ringFrac
      const [killed] = Shared.damage(bh.ctx ?? ctx, sx, sy, sz, subR, stepDmg, bh.power, {
        kind: 'black_hole_erode', settle: false, deferSettle: true, quota: bh.quota, gridScaled: true, hit: bh.hitRef, maxCells: erodeCellCap,
      })
      stats.erodeSteps++
      if (killed > 0) {
        bh.absorbedCells += killed
        stats.absorbedCells += killed
        Shared.appendAffectedWalls(bh.hitWalls, bh.hitWallSeen, bh.ctx ?? ctx, v(sx, sy, sz), subR)
        if (bh.sampleIdx % 3 === 0) Shared.spawnChips(sx, sy, sz, 0.8, 2, 'concrete', false)
      }
    }
    // 定期吸向涡心（支撑结算推迟到第 3 秒内爆收尾，免得剥蚀中途同步重算支撑引起帧尖刺）
    bh.settleAcc += interval * steps
    if (bh.settleAcc >= 0.15) {
      bh.settleAcc = 0.0
      const [pulled, activeS] = Shared.pullDebris(bh.ctx ?? ctx, bh.pos.x, bh.pos.y, bh.pos.z, bh.attractR, 36.0)
      stats.debrisPulled += pulled
      stats.activeSphereDebris = activeS
    }
  }

  // 第 504–686 行
  W.Update = (dt: number, ctx: ArsenalCtx) => {
    if (ctx) lastCtx = ctx
    if (Shared.isPaused(ctx ?? lastCtx)) return
    if (dt <= 0) return
    const pulseSettleWalls: Wall[] = []
    const pulseSettleSeen = new Set<Wall>()

    // 1. 飞行弹道（普攻引力弹 & 大招黑洞种子）
    let i = 0
    while (i < bolts.length) {
      const b = bolts[i]
      const step = b.speed * dt
      const [hitDist, hitPos, , hitWall] = Shared.raycast(b.ctx ?? ctx, b.pos, b.dir, step + 0.25)
      let nextPos = hitPos ?? add(b.pos, mul(b.dir, step))
      const hitGround = nextPos.y <= 0.12
      if (hitGround && hitDist == null) nextPos = v(nextPos.x, 0.45, nextPos.z)
      b.traveled += hitDist ?? step
      if (hitDist != null || hitGround || b.traveled >= b.maxDist) {
        const hitRef = hitWall ? { wall: hitWall } : null
        if (b.kind === 'pulse') {
          const baseR = T().radius * b.rc.radiusMul
          const [r, targetCell] = Shared.gridRadius(b.ctx ?? ctx, baseR, hitRef, nextPos, { searchR: max(2.0, baseR + 1.5), minCells: 1.9, maxScale: 2.4, rate: 0.45 })
          stats.lastTargetCell = targetCell
          stats.lastEffRadius = r
          const d = T().damage * b.rc.dmgMul
          const [killed] = Shared.damage(b.ctx ?? ctx, nextPos.x, nextPos.y, nextPos.z, r, d, b.rc.power, { kind: 'black_hole_fire', settle: false, deferSettle: true, gridScaled: true, hit: hitRef })
          if (killed > 0) Shared.appendAffectedWalls(pulseSettleWalls, pulseSettleSeen, b.ctx ?? ctx, nextPos, r)
          stats.absorbedCells += killed
          Shared.spawnChips(nextPos.x, nextPos.y, nextPos.z, r, 6, 'concrete', true)
          Shared.spawnDust(nextPos.x, nextPos.y, nextPos.z, 1.1)
          spawnBurst(b.ctx ?? ctx, nextPos, r, false)
          Shared.playSfx(b.ctx ?? ctx, 'explosion', { gain: 0.8, minGap: 0.04 })
          Shared.shake(b.ctx ?? ctx, T().shake)
          Shared.hitstop(b.ctx ?? ctx, T().hitstop)
          const [pPulled, pActive] = Shared.pullDebris(b.ctx ?? ctx, nextPos.x, nextPos.y, nextPos.z, r + 2.5, 28.0)
          stats.debrisPulled += pPulled
          stats.activeSphereDebris = pActive
        } else {
          // 黑洞停在碰撞表面前方一点，避免埋死在实心墙内部
          let deployPos = sub(nextPos, mul(b.dir, hitDist != null ? 0.65 : 0.0))
          deployPos = v(deployPos.x, max(0.85, deployPos.y), deployPos.z)
          spawnBlackHole(b.ctx ?? ctx, deployPos, b.rc, b.quota, b, hitRef)
          spawnBurst(b.ctx ?? ctx, deployPos, 1.6, false)
          Shared.playSfx(b.ctx ?? ctx, 'alert_chirp_high', { gain: 0.75, minGap: 0.05 })
        }
        if (b.node) b.node.remove()
        bolts.splice(i, 1)
      } else {
        b.pos = nextPos
        if (b.node) {
          b.node.position = nextPos
          b.node.rotation = b.node.rotation.mul(euler(0, 0, 420 * dt))
        }
        i++
      }
    }

    // 2. 活跃黑洞：分帧剥蚀 + 碎渣能量球 + 内爆前 0.22 秒坍缩压缩 + 第 3 秒内爆冲击波
    let j = 0
    while (j < holes.length) {
      const bh = holes[j]
      bh.t += dt
      const shrinkStart = max(0.0, bh.duration - (bh.shrinkWindow ?? 0.22))
      if (bh.t >= bh.duration) {
        holes.splice(j, 1)
        implodeHole(ctx, bh)
      } else if (bh.t >= shrinkStart) {
        if (!bh.shrinkStarted) {
          bh.shrinkStarted = true
          stats.compressCount++
          if (bh.shrinkRing) bh.shrinkRing.setEnabled(true)
          Shared.playSfx(bh.ctx ?? ctx, 'alert_chirp_high', { gain: 0.72, pitch: 1.48, minGap: 0.04 })
        }
        const u = min(1.0, (bh.t - shrinkStart) / max(0.05, bh.shrinkWindow ?? 0.22))
        const squeeze = u * u
        if (bh.node) {
          const inv = max(0.14, 1.0 - 0.84 * squeeze)
          if (bh.core) {
            const cs = 0.62 * inv
            bh.core.scale = v(cs, cs, cs)
          }
          if (bh.halo) {
            const hs = u < 0.25 ? (1.15 + 0.35 * sin(u / 0.25 * pi)) : max(0.16, 1.15 * (1.0 - 0.86 * squeeze))
            bh.halo.scale = v(hs, hs, hs)
          }
          if (bh.ring1) {
            bh.ring1.rotation = bh.ring1.rotation.mul(euler(120 * dt, 980 * dt, 0))
            const s1 = 1.15 * max(0.18, 1.0 - 0.82 * squeeze)
            bh.ring1.scale = v(s1, 0.35 * max(0.25, inv), s1)
          }
          if (bh.ring2) {
            bh.ring2.rotation = bh.ring2.rotation.mul(euler(-320 * dt, -860 * dt, 180 * dt))
            const s2 = 1.42 * max(0.18, 1.0 - 0.82 * squeeze)
            bh.ring2.scale = v(s2, 0.30 * max(0.25, inv), s2)
          }
          if (bh.shrinkRing) {
            const cr = max(0.20, 3.8 * (1.0 - 0.92 * squeeze))
            bh.shrinkRing.scale = v(cr, 0.28 + 0.20 * u, cr)
          }
          for (const orb of bh.orbs) {
            const rad = max(0.06, 1.8 * (1.0 - squeeze))
            const ang = orb.phase * pi * 2.0 + bh.t * 14.0
            orb.node.position = v(cos(ang) * rad, sin(ang * 0.7 + orb.tilt) * rad * 0.40, sin(ang) * rad)
            const orbScale = max(0.05, 0.16 * (1.0 - 0.55 * squeeze))
            orb.node.scale = v(orbScale, orbScale, orbScale)
          }
        }
        j++
      } else {
        stepErosion(ctx, bh, dt)
        if (bh.node) {
          const k = bh.t / bh.duration
          const pulse = 1.0 + 0.14 * sin(bh.t * 14.0)
          const growth = min(0.75, bh.absorbedCells / 260.0)
          if (bh.core) {
            const cs = (0.45 + growth * 0.35) * pulse
            bh.core.scale = v(cs, cs, cs)
          }
          if (bh.halo) {
            const hs = (0.68 + growth * 0.65 + k * 0.32) * pulse
            bh.halo.scale = v(hs, hs, hs)
          }
          if (bh.ring1) bh.ring1.rotation = bh.ring1.rotation.mul(euler(40 * dt, 260 * dt, 0))
          if (bh.ring2) bh.ring2.rotation = bh.ring2.rotation.mul(euler(-120 * dt, -220 * dt, 60 * dt))
          for (const orb of bh.orbs) {
            const u = 1.0 - ((orb.phase + bh.t * orb.speed) % 1.0)
            const rad = 0.35 + (bh.attractR * 0.55) * Math.pow(u, 1.2)
            const ang = orb.phase * pi * 2.0 + bh.t * 5.2 + (1.0 - u) * 4.5
            orb.node.position = v(cos(ang) * rad, sin(ang * 0.7 + orb.tilt) * rad * 0.45, sin(ang) * rad)
            const orbScale = 0.08 + 0.12 * sin(u * pi)
            orb.node.scale = v(orbScale, orbScale, orbScale)
          }
        }
        j++
      }
    }

    // 3. 爆点冲击环（内爆从压缩点骤然向外炸开双层立体冲击环）
    let k = 0
    while (k < bursts.length) {
      const br = bursts[k]
      br.t += dt
      const f = br.t / br.life
      if (f >= 1.0) {
        if (br.node) br.node.remove()
        bursts.splice(k, 1)
      } else {
        const ease = 1.0 - (1.0 - f) * (1.0 - f)
        const orbScale = max(0.06, br.maxR * (br.isImplode ? 0.64 : 0.45) * sin(f * pi))
        br.orb.scale = v(orbScale, orbScale, orbScale)
        const rs = max(0.15, br.maxR * (br.isImplode ? (0.28 + 1.25 * ease) : (0.20 + 0.95 * ease)))
        br.ring.scale = v(rs, max(0.05, (br.isImplode ? 0.42 : 0.25) * (1.0 - f)), rs)
        if (br.ringTilt) {
          const ts = max(0.12, br.maxR * (0.20 + 1.05 * ease))
          br.ringTilt.scale = v(ts, max(0.04, 0.32 * (1.0 - f)), ts)
        }
        k++
      }
    }

    ArsenalShared.tickTailSettles(tailSettles, dt, ctx ?? lastCtx)
    if (pulseSettleWalls.length > 0) Shared.settle(ctx ?? lastCtx, { walls: pulseSettleWalls, maxCells: 2600, incremental: true })
  }

  // 第 688–701 行
  W.Clear = (ctx?: any) => {
    for (const b of bolts) if (b.node) b.node.remove()
    for (const bh of holes) if (bh.node) bh.node.remove()
    for (const br of bursts) if (br.node) br.node.remove()
    bolts = []; holes = []; bursts = []; tailSettles = []
    ArsenalShared.clearBossQuotaForMod(W.id)
    Shared.removeFxNode('BlackHoleFx', ctx ?? lastCtx)
    lastCtx = null
    stats = newStats()
  }

  /** 第 705–706 行：不是按住型，切枪 / 松手不打断已投出的黑洞 */
  W.Release = (_ctx?: any) => {}
  /** 第 709–715 行：黑洞 + 飞行中的种子 */
  W.ActiveCount = () => {
    let n = holes.length
    for (const b of bolts) if (b.kind === 'seed') n++
    return n
  }
  W.HasActive = () => bolts.length > 0 || holes.length > 0 || bursts.length > 0 || tailSettles.length > 0
  W.GetStats = () => ({ ...stats, activeHoles: holes.length, activeBolts: bolts.length, activeBursts: bursts.length })
  W._DebugState = () => ({ bolts, holes, bursts, tailSettles: tailSettles.length, stats: W.GetStats!() })
}
