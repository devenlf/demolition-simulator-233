// #9 空袭信标 airstrike（90 层 Boss 解锁）≈ 原版 1c2e7b6 scripts/Game/Arsenal/airstrike.lua（843 行，行号指 2bf27d7 版 793 行；ea83b40 的改动另注）：沙黄 + 红灯。
// 双模：出手键高能激光点射（冷却 0.45 秒，射程 48 米，命中半径 1.5，光束 0.13 秒渐细）；
// 通用技能键扔信标（冷却 9 秒，Lv20 6 秒）：先多点宽幅 + 高层扫描找最近的前立面（5 × 3 条水平射线），信标 0.28 秒抛到立面前，
// 立面上 4 个呼吸闪烁的落点预警圈 + 红灯慢闪 / 急闪 + 区域环，飞行 + 预警合计 3 秒后每 0.15 秒投 1 枚航弹，共 8 枚（Lv10 12 枚），
// 沿立面横向 + 三层错落分布（水平射线贴合前立面、纵深不超 1.4 米）；航弹从视角上方斜向俯冲（29 米 / 秒，烟迹每 0.045 秒一团），
// 落点半径 2.8、伤害 70；Lv30 收尾 0.25 秒后追加 1 枚巨弹（半径 × 1.8、伤害 × 2.6）。Boss 层开 60% 配额（同一波航弹共用，最后一枚落地才收尾释放）。
// 1c2e7b6（ea83b40）：激光 / 航弹 / 巨弹的半径按目标楼格径放宽（Shared.gridRadius），架空楼（oy ≥ 0.5）的立面分排从 oy + 1.4 起步、探高跟着抬。
// 特效节点（信标 / 预警圈 / 航弹 / 激光 / 爆点）挂在 Shared.ensureFxNode(ctx, 'AirstrikeFx')（./fx-scene.ts，主循环并进 TowerFx 一起画）。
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
import { ArsenalCtx, V3, add, cross, len, mul, sub, v } from './util'

const sin = Math.sin, min = Math.min, max = Math.max, pi = Math.PI, abs = Math.abs

const dot = (a: V3, b: V3) => a.x * b.x + a.y * b.y + a.z * b.z
const unit = (a: V3): V3 => { const l = len(a); return l > 0 ? mul(a, 1 / l) : v(a.x, a.y, a.z) }

interface Laser { node: FxNode; core: FxNode; outer: FxNode; len: number; t: number; life: number }
interface QuotaRef { quota: ArsenalQuota | null; token: any; refs: number; ctx: ArsenalCtx | null; pos: V3; radius: number; hitWalls: Wall[]; hitWallSeen: Set<Wall> }
interface Beacon {
  state: 'fly' | 'arming' | 'bombing'; flyT: number; flyDur: number; startPos: V3; pos: V3; facadePos: V3; facadeMaxY: number; facadeYBase: number; facadeYStep: number
  fwd: V3; right: V3; t: number; delay: number; chirpAcc: number; bombTotal: number; bombsLaunched: number; bombAcc: number
  hasMega: boolean; megaPending: boolean; megaDelay: number; dmgMul: number; radiusMul: number; power: number; ctx: ArsenalCtx | null
  targetWall: Wall | null; targetCell: number; cs: number
  node: FxNode | null; lamp: FxNode | null; beam: FxNode | null; ring: FxNode | null; previewRings: { node: FxNode; phase: number }[]
  quota: ArsenalQuota | null; quotaRef: QuotaRef | null
}
interface Bomb {
  node: FxNode | null; trail: FxNode | null; warnNode: FxNode | null; warnBaseScale: number; pos: V3; target: V3; fwd: V3; dir: V3
  speed: number; traveled: number; maxDist: number; smokeAcc: number; isMega: boolean; dmgMul: number; radiusMul: number; power: number
  targetWall: Wall | null; targetCell: number; cs: number
  quota: ArsenalQuota | null; quotaRef: QuotaRef | null; ctx: ArsenalCtx | null
}
interface Burst { node: FxNode; orb: FxNode; ring: FxNode; t: number; life: number; maxR: number }

function newStats() {
  return {
    fires: 0, skills: 0, bombsSpawned: 0, bombsExploded: 0, megaBombsExploded: 0, warnRingsCreated: 0, smokePuffsSpawned: 0,
    totalKilled: 0, lastBombTargets: [] as V3[], lastDmgMul: 0.0, lastRange: 0.0, lastIsCrit: false, lastTargetCell: 0.25, lastEffRadius: 0.0,
  }
}

export function installAirstrike(W: ArsenalWeapon): void {
  let lasers: Laser[] = []
  let beacons: Beacon[] = []
  let bombs: Bomb[] = []
  let bursts: Burst[] = []
  let tailSettles: any[] = []
  let lastCtx: ArsenalCtx | null = null
  let stats = newStats()
  const T = () => W.tool as any

  // 第 103–105 行
  W.SkillCooldown = (lv: number) => ((lv ?? 1) >= 20 ? 6.0 : 9.0)

  // 第 110–119 行
  W.BuildView = (parent: ModelNode, P: Palette, data: WeaponMeshData) => buildM4bWeaponView(W.id, parent, P, data, {
    sand: color(0.78, 0.60, 0.24, 0.42, 0.24),
    olive_dark: color(0.18, 0.17, 0.14, 0.62, 0.35),
    steel: P.steel,
    glow_red: m4bGlowMat(W.id, [0.98, 0.10, 0.08], 1.25),
  }, v(0, 0.02, 0.22))

  // 第 124–148 行：激光束（芯 + 外辉两根圆柱）
  function spawnLaserBeam(ctx: any, fromPos: V3, toPos: V3) {
    const fxRoot = Shared.ensureFxNode(ctx, 'AirstrikeFx')
    if (!fxRoot) return
    const seg = sub(toPos, fromPos)
    const l = len(seg)
    if (l < 0.08) return
    const dir = mul(seg, 1 / l)
    const mid = mul(add(fromPos, toPos), 0.5)
    const qCyl = dir.y < -0.9999 ? euler(180, 0, 0) : fromTo(v3(0, 1, 0), v3(dir.x, dir.y, dir.z))
    const n = fxRoot.createChild('LaserBeam')
    const core = n.createChild('Core').setModel('Cylinder', Shared.makeAddMat(1.00, 0.68, 0.52))
    core.position = mid; core.rotation = qCyl; core.scale = v(0.036, l, 0.036)
    const outer = n.createChild('Outer').setModel('Cylinder', Shared.makeAddMat(1.00, 0.14, 0.10))
    outer.position = mid; outer.rotation = qCyl; outer.scale = v(0.095, l, 0.095)
    lasers.push({ node: n, core, outer, len: l, t: 0.0, life: 0.13 })
  }

  // 第 156–171 行：立面上面向玩家的红色落点预警圈
  function createWarnRing(ctx: any, pos: V3, fwd: V3, scale: number): FxNode | null {
    const fxRoot = Shared.ensureFxNode(ctx, 'AirstrikeFx')
    if (!(fxRoot && Shared.getScene(ctx))) return null
    const n = fxRoot.createChild('DropWarnRing').setModel('Ring', Shared.makeAddMat(1.00, 0.14, 0.08))
    n.position = sub(pos, mul(fwd, 0.28))
    n.rotation = fromTo(v3(0, 1, 0), v3(-fwd.x, -fwd.y, -fwd.z))
    n.scale = v(scale, 0.22, scale)
    stats.warnRingsCreated++
    return n
  }

  // 第 177–203 行
  function spawnBurst(ctx: any, pos: V3, maxR: number, isMega: boolean) {
    const fxRoot = Shared.ensureFxNode(ctx, 'AirstrikeFx')
    if (!fxRoot) return
    if (!Shared.getScene(ctx)) return
    const n = fxRoot.createChild('AirBurst')
    n.position = v(pos.x, pos.y, pos.z)
    const orb = n.createChild('Orb').setModel('Sphere', Shared.makeAddMat(1.00, isMega ? 0.62 : 0.42, 0.10))
    const ring = n.createChild('Ring').setModel('Ring', Shared.makeAddMat(1.00, 0.18, 0.08))
    bursts.push({ node: n, orb, ring, t: 0.0, life: isMega ? 0.42 : 0.22, maxR })
  }

  // 第 208–245 行：普攻高能激光点射
  W.Fire = (ctx: ArsenalCtx, _charge?: number) => {
    if (ctx) lastCtx = ctx
    stats.fires++
    const rc = Shared.resolveCtx(ctx, W.tool)
    const range = T().range * rc.rangeMul + rc.rangeAdd
    stats.lastDmgMul = rc.dmgMul
    stats.lastRange = range
    stats.lastIsCrit = rc.isCrit
    const [hitDist, hitPos, , hitWall] = Shared.raycast(ctx, rc.origin, rc.dir, range)
    const endPos = hitPos ?? add(rc.origin, mul(rc.dir, min(range, 36.0)))
    spawnLaserBeam(ctx, rc.muzzle, endPos)
    Shared.playSfx(ctx, 'impact_metal', { gain: 0.78, pitch: 1.35, minGap: 0.03 })
    if (hitDist != null && hitPos) {
      const baseR = T().radius * rc.radiusMul
      const hitRef = hitWall ? { wall: hitWall } : null
      const [r, targetCell] = Shared.gridRadius(ctx, baseR, hitRef, hitPos, { searchR: max(2.0, baseR + 1.5), minCells: 1.9, maxScale: 2.4, rate: 0.45 })
      stats.lastTargetCell = targetCell
      stats.lastEffRadius = r
      const d = T().damage * rc.dmgMul
      const [killed] = Shared.damage(ctx, hitPos.x, hitPos.y, hitPos.z, r, d, rc.power, { kind: 'airstrike_laser', settle: false, deferSettle: true, gridScaled: true, hit: hitRef })
      stats.totalKilled += killed
      if (killed > 0) {
        const hitWalls = Shared.collectAffectedWalls(ctx, hitPos, r)
        if (hitWalls.length > 0) Shared.settle(ctx, { walls: hitWalls, maxCells: 2600, pos: hitPos, radius: r, incremental: true })
      }
      Shared.spawnChips(hitPos.x, hitPos.y, hitPos.z, r, 6, 'concrete', true)
      Shared.spawnDust(hitPos.x, hitPos.y, hitPos.z, 0.9)
      spawnBurst(ctx, hitPos, r * 0.72, false)
      Shared.shake(ctx, T().shake)
      Shared.hitstop(ctx, T().hitstop)
    } else {
      Shared.shake(ctx, 0.08)
    }
  }

  // 第 253–277 行：沿瞄准的楼面横向 + 立面错层均匀分布落点（水平朝楼面打射线，高楼也落在楼面附近）
  function computeBombTarget(bc: Beacon, idx: number, total: number, isMega: boolean): V3 {
    if (isMega) return v(bc.facadePos.x, max(1.0, bc.facadePos.y), bc.facadePos.z)
    const frac = total > 1 ? ((idx - 1) / (total - 1) - 0.5) : 0.0
    const spanW = min(14.0, 9.0 + total * 0.35)
    const rowY = bc.facadeYBase + ((idx - 1) % 3) * bc.facadeYStep
    const ty = max(bc.facadeYBase, min(bc.facadeMaxY, rowY)) // 1c2e7b6：下限从 1.2 改成分排起点（架空楼不往底层空气里投）
    for (const scaleW of [1.0, 0.55, 0.0]) {
      const tx = bc.facadePos.x + bc.right.x * (frac * spanW * scaleW)
      const tz = bc.facadePos.z + bc.right.z * (frac * spanW * scaleW)
      // 从立面前方 6 米朝楼面水平探测，纵深贴合前立面（防窗洞穿射打到后墙 / 屋顶深处）
      const rayStart = v(tx - bc.fwd.x * 6.0, ty, tz - bc.fwd.z * 6.0)
      let [, hitPos] = Shared.raycast(bc.ctx, rayStart, bc.fwd, 10.5)
      if (hitPos) {
        const depthPast = dot(sub(hitPos, bc.facadePos), bc.fwd)
        if (depthPast > 1.4) hitPos = sub(hitPos, mul(bc.fwd, depthPast - 0.7))
        return hitPos
      }
    }
    return v(bc.facadePos.x, ty, bc.facadePos.z)
  }

  // 第 282–357 行：从视角上方天际斜向俯冲的航弹（弹体 + 红色弹尖 + 长烟尾锥）
  function launchBomb(bc: Beacon, targetPos: V3, isMega: boolean) {
    stats.bombsSpawned++
    const spawnOffset = v(-bc.fwd.x * 2.2 - bc.right.x * 2.8, 12.2, -bc.fwd.z * 2.2 - bc.right.z * 2.8)
    const startPos = add(targetPos, spawnOffset)
    const seg = sub(targetPos, startPos)
    const dist = len(seg)
    const dir = dist > 1e-4 ? mul(seg, 1 / dist) : v(0, -1, 0)
    const warnNode = createWarnRing(bc.ctx, targetPos, bc.fwd, isMega ? 3.4 : 2.2)
    let node: FxNode | null = null, trailNode: FxNode | null = null
    const fxRoot = Shared.ensureFxNode(bc.ctx, 'AirstrikeFx')
    if (fxRoot) {
      node = fxRoot.createChild(isMega ? 'MegaBomb' : 'AirBomb')
      node.position = startPos
      node.rotation = fromTo(v3(0, 0, 1), v3(dir.x, dir.y, dir.z))
      const s = isMega ? 1.65 : 1.0
      const body = node.createChild('Body').setModel('Cylinder', color(isMega ? 0.94 : 0.86, isMega ? 0.74 : 0.68, 0.24, 0.32, 0.50))
      body.rotation = euler(90, 0, 0)
      body.scale = v(0.38 * s, 1.25 * s, 0.38 * s)
      const tip = node.createChild('Tip').setModel('Cone', Shared.makeAddMat(1.00, 0.16, 0.08))
      tip.position = v(0, 0, 0.76 * s)
      tip.rotation = euler(90, 0, 0)
      tip.scale = v(0.42 * s, 0.48 * s, 0.42 * s)
      trailNode = node.createChild('SmokeTrail').setModel('Cone', Shared.makeAddMat(0.98, 0.84, 0.62))
      trailNode.position = v(0, 0, -2.1 * s)
      trailNode.rotation = euler(-90, 0, 0)
      trailNode.scale = v(0.28 * s, 3.2 * s, 0.28 * s)
    }
    Shared.spawnDust(startPos.x, startPos.y, startPos.z, isMega ? 1.6 : 1.0)
    stats.smokePuffsSpawned++
    if (bc.quotaRef) bc.quotaRef.refs++
    bombs.push({
      node, trail: trailNode, warnNode, warnBaseScale: isMega ? 3.4 : 2.2, pos: startPos, target: targetPos, fwd: bc.fwd, dir,
      speed: isMega ? 23.0 : 29.0, traveled: 0.0, maxDist: dist, smokeAcc: 0.0, isMega, dmgMul: bc.dmgMul, radiusMul: bc.radiusMul,
      power: bc.power, targetWall: bc.targetWall, targetCell: bc.targetCell, cs: bc.cs, quota: bc.quota, quotaRef: bc.quotaRef, ctx: bc.ctx,
    })
  }

  // 第 361–498 行：大招扔信标
  W.Skill = (ctx: ArsenalCtx) => {
    if (ctx) lastCtx = ctx
    stats.skills++
    const rc = Shared.resolveCtx(ctx, W.tool)
    const scanRange = max(38.0, 38.0 * rc.rangeMul + rc.rangeAdd)
    stats.lastDmgMul = rc.dmgMul
    stats.lastRange = scanRange
    stats.lastIsCrit = rc.isCrit
    const startPos = rc.muzzle
    const throwDir = rc.dir
    let hFwd = v(throwDir.x, 0, throwDir.z)
    if (len(hFwd) < 0.05) hFwd = v(0, 0, 1)
    else hFwd = unit(hFwd)
    const hRight = unit(cross(v(0, 1, 0), hFwd))
    // 多点宽幅 + 高层扫描取最近的前立面深度（防普攻 / 窗洞让准星穿射把后墙当立面），轰炸中心照旧对准准星
    const baseY = max(1.6, rc.origin.y)
    const [, hitPos, , hitWall] = Shared.raycast(ctx, rc.origin, throwDir, scanRange)
    let bestFwd: number | null = hitPos ? dot(sub(hitPos, rc.origin), hFwd) : null
    let bestWall: Wall | null = (hitWall && !hitWall.protected) ? hitWall : null
    for (const yOff of [0.0, 2.8, 5.2]) {
      for (const sideOff of [0.0, -1.8, 1.8, -3.2, 3.2]) {
        if (!(yOff === 0.0 && sideOff === 0.0)) {
          const pStart = v(rc.origin.x + hRight.x * sideOff, baseY + yOff, rc.origin.z + hRight.z * sideOff)
          const [dSide, , , dWall] = Shared.raycast(ctx, pStart, hFwd, scanRange)
          if (dSide != null && (bestFwd == null || dSide < bestFwd)) {
            bestFwd = dSide
            if (dWall && !dWall.protected) bestWall = dWall
          }
        }
      }
    }
    let facadePos: V3, landPos: V3
    if (bestFwd != null) {
      const aimY = hitPos ? hitPos.y : baseY
      facadePos = v(rc.origin.x + hFwd.x * bestFwd, aimY, rc.origin.z + hFwd.z * bestFwd)
      landPos = v(facadePos.x - hFwd.x * 0.45, max(0.15, min(2.4, aimY)), facadePos.z - hFwd.z * 0.45)
    } else {
      const endP = add(rc.origin, mul(throwDir, 20.0))
      facadePos = v(endP.x, max(1.5, rc.origin.y), endP.z)
      landPos = v(endP.x, 0.15, endP.z)
    }
    // 1c2e7b6 第 419–443 行：探测立面实际高度范围，纵向均匀分排；架空高层（oy ≥ 0.5 米）按底面 oy + 1.4 起步，免得下面两排炸弹落进底层空气
    const initHitRef = bestWall ? { wall: bestWall } : (hitWall ? { wall: hitWall } : null)
    const [targetCell, cs, probeWall] = Shared.targetCellInfo(ctx, initHitRef, facadePos, 4.5)
    const wallOy = (probeWall && !probeWall.protected) ? probeWall.oy : 0.0
    const isElevatedWall = wallOy >= 0.5 && facadePos.y >= (wallOy - 0.5)
    const facadeYBase = isElevatedWall ? (wallOy + 1.4) : 1.4
    let facadeMaxY = max(facadeYBase + 3.1, facadePos.y + 3.0)
    const probesY = isElevatedWall ? [facadeYBase + 4.6, facadeYBase + 7.6, facadeYBase + 10.6] : [6.0, 9.0, 12.0]
    for (const probeH of probesY) {
      const rayStart = v(facadePos.x - hFwd.x * 5.0, probeH, facadePos.z - hFwd.z * 5.0)
      const [, topHit] = Shared.raycast(ctx, rayStart, hFwd, 9.0)
      if (topHit) facadeMaxY = max(facadeMaxY, topHit.y)
    }
    const facadeYStep = max(1.6, (facadeMaxY - facadeYBase) / 2.2)
    const [effUltR] = Shared.gridRadius(ctx, T().ultRadius * rc.radiusMul, probeWall ? { wall: probeWall } : initHitRef, facadePos, { searchR: 4.5, minCells: 2.0, maxScale: 2.2, rate: 0.40 })
    stats.lastTargetCell = targetCell
    stats.lastEffRadius = effUltR
    Shared.playSfx(ctx, 'whoosh', { gain: 0.85, minGap: 0.04 })
    Shared.shake(ctx, 0.15)
    let node: FxNode | null = null, lampNode: FxNode | null = null, beamNode: FxNode | null = null, ringNode: FxNode | null = null
    const fxRoot = Shared.ensureFxNode(ctx, 'AirstrikeFx')
    if (fxRoot && Shared.getScene(ctx)) {
      node = fxRoot.createChild('AirstrikeBeacon')
      node.position = startPos
      const body = node.createChild('Can').setModel('Cylinder', color(0.82, 0.64, 0.26, 0.38, 0.30))
      body.scale = v(0.30, 0.50, 0.30)
      lampNode = node.createChild('RedLamp').setModel('Sphere', Shared.makeAddMat(1.00, 0.12, 0.08))
      lampNode.position = v(0, 0.34, 0)
      lampNode.scale = v(0.32, 0.32, 0.32)
      beamNode = node.createChild('LaserGuide').setModel('Cylinder', Shared.makeAddMat(1.00, 0.14, 0.10))
      beamNode.position = v(0, 12.0, 0)
      beamNode.scale = v(0.11, 24.0, 0.11)
      beamNode.setEnabled(false)
      ringNode = node.createChild('ZoneRing').setModel('Ring', Shared.makeAddMat(1.00, 0.18, 0.10))
      ringNode.scale = v(3.4, 0.22, 3.4)
      ringNode.setEnabled(false)
    }
    const flyDur = 0.28
    const bombTotal = rc.level >= 10 ? 12 : T().bombCount
    const bc: Beacon = {
      state: 'fly', flyT: 0.0, flyDur, startPos, pos: landPos, facadePos, facadeMaxY, facadeYBase, facadeYStep, fwd: hFwd, right: hRight,
      t: 0.0, delay: max(0.2, T().beaconDelay - flyDur), // 飞行 + 预警合计严格 3.0 秒开始投弹
      chirpAcc: 0.0, bombTotal, bombsLaunched: 0, bombAcc: 0.0, hasMega: rc.level >= 30, megaPending: rc.level >= 30, megaDelay: 0.25,
      dmgMul: rc.dmgMul, radiusMul: rc.radiusMul, power: rc.power, targetWall: probeWall ?? bestWall ?? hitWall, targetCell, cs,
      ctx, node, lamp: lampNode, beam: beamNode, ring: ringNode, previewRings: [],
      quota: null, quotaRef: null,
    }
    bc.quota = ArsenalShared.acquireBossQuota(ctx, W.id, bc, 0.60, rc.isBoss)
    bc.quotaRef = { quota: bc.quota, token: bc, refs: 1, ctx, pos: facadePos, radius: effUltR, hitWalls: [], hitWallSeen: new Set() }
    beacons.push(bc)
  }

  // 第 502–730 行
  W.Update = (dt: number, ctx: ArsenalCtx) => {
    if (ctx) lastCtx = ctx
    if (Shared.isPaused(ctx ?? lastCtx)) return
    if (dt <= 0) return

    // 1. 激光束渐消
    let li = 0
    while (li < lasers.length) {
      const l = lasers[li]
      l.t += dt
      const k = l.t / l.life
      if (k >= 1.0) {
        if (l.node) l.node.remove()
        lasers.splice(li, 1)
      } else {
        const f = 1.0 - k
        l.core.scale = v(0.036 * f, l.len, 0.036 * f)
        l.outer.scale = v(0.095 * f, l.len, 0.095 * f)
        li++
      }
    }

    // 2. 信标飞行、3 秒预警倒计时、依次投航弹
    const finishedWaveRefs: QuotaRef[] = []
    let bi = 0
    while (bi < beacons.length) {
      const bc = beacons[bi]
      const activeCtx = bc.ctx ?? ctx
      if (bc.state === 'fly') {
        bc.flyT += dt
        const u = min(1.0, bc.flyT / bc.flyDur)
        if (bc.node) {
          const cur = add(bc.startPos, mul(sub(bc.pos, bc.startPos), u))
          cur.y = cur.y + sin(u * pi) * 1.8
          bc.node.position = cur
        }
        if (u >= 1.0) {
          bc.state = 'arming'
          bc.t = 0.0
          if (bc.node) bc.node.position = bc.pos
          if (bc.beam) bc.beam.setEnabled(true)
          if (bc.ring) bc.ring.setEnabled(true)
          // 立面正对玩家处放 4 个呼吸闪烁的落点预警圈，提前锁定轰炸带
          for (const idxSample of [1, 3, 6, 8]) {
            const pIdx = min(bc.bombTotal, idxSample)
            const tPreview = computeBombTarget(bc, pIdx, bc.bombTotal, false)
            const wn = createWarnRing(activeCtx, tPreview, bc.fwd, 2.1)
            if (wn) bc.previewRings.push({ node: wn, phase: bc.previewRings.length * 0.7 })
          }
          Shared.playSfx(activeCtx, 'alert_chirp_high', { gain: 0.8, minGap: 0.04 })
        }
        bi++
      } else if (bc.state === 'arming') {
        bc.t += dt
        const remain = max(0.0, bc.delay - bc.t)
        const chirpGap = remain > 1.2 ? 0.45 : 0.20
        bc.chirpAcc += dt
        if (bc.chirpAcc >= chirpGap) {
          bc.chirpAcc = 0.0
          Shared.playSfx(activeCtx, 'alert_chirp_high', { gain: 0.65, pitch: remain > 1.2 ? 1.0 : 1.25, minGap: 0.05 })
        }
        if (bc.lamp) {
          // 强对比明灭闪烁红灯（前段 2.2Hz 慢闪，末段 5.5Hz 急闪）
          const freq = remain > 1.2 ? 2.2 : 5.5
          const flashOn = ((bc.t * freq) % 1.0) < 0.55
          const blink = flashOn ? 0.56 : 0.12
          bc.lamp.scale = v(blink, blink, blink)
        }
        if (bc.ring) {
          const prog = 1.0 - remain / bc.delay
          const s = 2.6 + 2.2 * prog
          bc.ring.scale = v(s, 0.24, s)
        }
        for (const pr of bc.previewRings) {
          if (pr.node) {
            const pulse = 1.65 + 0.65 * abs(sin(bc.t * 7.5 + pr.phase))
            pr.node.scale = v(pulse, 0.22, pulse)
          }
        }
        if (bc.t >= bc.delay) {
          bc.state = 'bombing'
          bc.bombAcc = 0.15 // 立即投出第 1 枚
          if (bc.beam) { bc.beam.remove(); bc.beam = null }
          for (const pr of bc.previewRings) if (pr.node) pr.node.remove()
          bc.previewRings = []
        }
        bi++
      } else {
        if (bc.bombsLaunched < bc.bombTotal) {
          const gap = 0.15
          bc.bombAcc += dt
          while (bc.bombAcc >= gap && bc.bombsLaunched < bc.bombTotal) {
            bc.bombAcc -= gap
            bc.bombsLaunched++
            const tpos = computeBombTarget(bc, bc.bombsLaunched, bc.bombTotal, false)
            launchBomb(bc, tpos, false)
          }
          bi++
        } else if (bc.megaPending) {
          bc.megaDelay -= dt
          if (bc.megaDelay <= 0) {
            bc.megaPending = false
            const mpos = computeBombTarget(bc, 1, 1, true)
            launchBomb(bc, mpos, true)
          }
          bi++
        } else {
          if (bc.quotaRef) {
            bc.quotaRef.refs--
            if (bc.quotaRef.refs <= 0) finishedWaveRefs.push(bc.quotaRef)
          }
          if (bc.node) bc.node.remove()
          beacons.splice(bi, 1)
        }
      }
    }

    // 3. 航弹俯冲、沿途烟团、预警圈收缩锁定、命中爆炸
    const bombHitWalls: Wall[] = []
    const bombHitWallSeen = new Set<Wall>()
    let bombHitQuota: ArsenalQuota | null = null
    let mi = 0
    while (mi < bombs.length) {
      const m = bombs[mi]
      const step = m.speed * dt
      m.traveled += step
      if (m.traveled >= m.maxDist) {
        const pos = m.target
        const baseR = m.isMega ? (T().ultRadius * 1.8) : T().ultRadius
        const baseD = m.isMega ? (T().ultDamage * 2.6) : T().ultDamage
        const hitRef = m.targetWall ? { wall: m.targetWall } : null
        const [r, bTargetCell] = Shared.gridRadius(m.ctx ?? ctx, baseR * m.radiusMul, hitRef, pos, {
          searchR: max(2.5, baseR * m.radiusMul + 2.0), minCells: m.isMega ? 2.8 : 2.0, maxScale: 2.2, rate: 0.40,
        })
        stats.lastTargetCell = max(stats.lastTargetCell ?? 0.25, bTargetCell ?? 0.25)
        stats.lastEffRadius = r
        const d = baseD * m.dmgMul
        const [killed] = Shared.damage(m.ctx ?? ctx, pos.x, pos.y, pos.z, r, d, m.power, {
          kind: m.isMega ? 'airstrike_mega' : 'airstrike_bomb', settle: false, deferSettle: true, quota: m.quota, gridScaled: true, hit: hitRef,
        })
        if (killed > 0) {
          Shared.appendAffectedWalls(bombHitWalls, bombHitWallSeen, m.ctx ?? ctx, pos, r)
          if (m.quotaRef) Shared.appendAffectedWalls(m.quotaRef.hitWalls, m.quotaRef.hitWallSeen, m.ctx ?? ctx, pos, r)
          if (m.quota) bombHitQuota = m.quota
        }
        stats.totalKilled += killed
        stats.bombsExploded++
        stats.lastBombTargets.push(pos)
        if (m.isMega) stats.megaBombsExploded++
        Shared.spawnChips(pos.x, pos.y, pos.z, r, m.isMega ? 12 : 6, 'concrete', true)
        Shared.spawnDust(pos.x, pos.y, pos.z, m.isMega ? 2.4 : 1.4)
        spawnBurst(m.ctx ?? ctx, pos, r, m.isMega)
        Shared.playSfx(m.ctx ?? ctx, m.isMega ? 'collapse_big' : 'explosion', { gain: m.isMega ? 1.0 : 0.85, minGap: 0.04 })
        Shared.shake(m.ctx ?? ctx, m.isMega ? 0.72 : 0.30)
        if (m.isMega) Shared.hitstop(m.ctx ?? ctx, 0.05)
        if (m.quotaRef) {
          m.quotaRef.refs--
          if (m.quotaRef.refs <= 0) {
            m.quotaRef.pos = pos
            m.quotaRef.radius = r
            m.quotaRef.ctx = m.ctx ?? ctx
            finishedWaveRefs.push(m.quotaRef)
          }
        }
        if (m.warnNode) m.warnNode.remove()
        if (m.node) m.node.remove()
        bombs.splice(mi, 1)
      } else {
        m.pos = add(m.pos, mul(m.dir, step))
        if (m.node) m.node.position = m.pos
        const remFrac = max(0.15, 1.0 - (m.traveled / max(0.1, m.maxDist)))
        if (m.warnNode) {
          const ws = m.warnBaseScale * (0.45 + 0.55 * remFrac)
          m.warnNode.scale = v(ws, 0.22, ws)
        }
        m.smokeAcc += dt
        if (m.smokeAcc >= 0.045) {
          m.smokeAcc = 0.0
          Shared.spawnDust(m.pos.x - m.dir.x * 1.1, max(0.2, m.pos.y - m.dir.y * 1.1), m.pos.z - m.dir.z * 1.1, m.isMega ? 1.45 : 0.85)
          stats.smokePuffsSpawned++
        }
        mi++
      }
    }
    if (bombHitWalls.length > 0) {
      Shared.settle(ctx ?? lastCtx, {
        walls: bombHitWalls, maxCells: (bombHitQuota && bombHitQuota.exhausted()) ? 0 : 2600, incremental: true, quota: bombHitQuota,
      })
    }
    for (const qRef of finishedWaveRefs) {
      ArsenalShared.finishOrQueueBossSettle(tailSettles, qRef.ctx ?? ctx ?? lastCtx, qRef.quota, qRef.token, {
        walls: qRef.hitWalls, maxCells: 2600, pos: qRef.pos, radius: qRef.radius,
      })
    }
    ArsenalShared.tickTailSettles(tailSettles, dt, ctx ?? lastCtx)

    // 4. 爆点冲击环
    let ki = 0
    while (ki < bursts.length) {
      const br = bursts[ki]
      br.t += dt
      const f = br.t / br.life
      if (f >= 1.0) {
        if (br.node) br.node.remove()
        bursts.splice(ki, 1)
      } else {
        const ease = 1.0 - (1.0 - f) * (1.0 - f)
        const orbScale = max(0.05, br.maxR * 0.5 * sin(f * pi))
        br.orb.scale = v(orbScale, orbScale, orbScale)
        const rs = max(0.1, br.maxR * (0.25 + 0.90 * ease))
        br.ring.scale = v(rs, max(0.04, 0.26 * (1.0 - f)), rs)
        ki++
      }
    }
  }

  // 第 732–755 行
  W.Clear = (ctx?: any) => {
    for (const l of lasers) if (l.node) l.node.remove()
    for (const b of beacons) {
      for (const pr of b.previewRings ?? []) if (pr.node) pr.node.remove()
      if (b.node) b.node.remove()
    }
    for (const m of bombs) {
      if (m.warnNode) m.warnNode.remove()
      if (m.node) m.node.remove()
    }
    for (const br of bursts) if (br.node) br.node.remove()
    lasers = []; beacons = []; bombs = []; bursts = []; tailSettles = []
    ArsenalShared.clearBossQuotaForMod(W.id)
    Shared.removeFxNode('AirstrikeFx', ctx ?? lastCtx)
    lastCtx = null
    stats = newStats()
  }

  /** 第 759–760 行：切枪 / 松手不打断已扔出的信标和航弹 */
  W.Release = (_ctx?: any) => {}
  W.ActiveCount = () => beacons.length + bombs.length
  W.HasActive = () => lasers.length > 0 || beacons.length > 0 || bombs.length > 0 || bursts.length > 0 || tailSettles.length > 0
  W.GetStats = () => ({ ...stats, activeBeacons: beacons.length, activeBombs: bombs.length, activeBursts: bursts.length })
  W._DebugState = () => ({ lasers, beacons, bombs, bursts, tailSettles: tailSettles.length, stats: W.GetStats!() })
}
