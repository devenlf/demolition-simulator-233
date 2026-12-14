// #12 微型核爆弹 nuke（120 层 Boss 解锁）≈ 原版 1c2e7b6 scripts/Game/Arsenal/nuke.lua（999 行，行号指 2bf27d7 版 962 行；ea83b40 的改动另注）：橄榄 + 辐射黄。
// 双模：出手键微核手雷（冷却 1.2 秒，抛物线 22 米 / 秒 + 上抛 3.2、重力 16）；通用技能键投微型核弹（冷却 30 秒，Lv10 22 秒；28 米 / 秒、重力 8），
// 落地：闪白 0.34 秒 + 慢动作 0.2 秒 + 蘑菇云（2.1 秒）+ 冲击波，半径 12 米（Lv20 16 米）的楼 0.4 秒内由内向外分 5 圈结算
// （每圈按 1.75 米小球切片、从楼顶往下每 2.05 米一层；第 k 圈 (k-1) × 0.072 秒解锁；单帧改动 ≤ 3000 格，软上限 1500 / 最后 3 帧 2400），
// 之后 ctx.Settle 分帧塌方（每次 2600 格、隔一帧、2 秒兜底）；Lv30 0.44 秒后追加 1.25 倍半径的二次冲击波（3 圈 0.24 秒，伤害 × shockMul）。
// Boss 层：大招开 60% 配额（核弹飞行时就拿、落地转交给爆心），直伤 / 塌方都扣这一个配额。普通楼一发夷平。
// 数据字段（name / tool / levels / skill / colors / viewFit / poses）从导出数据来，这里只挂函数（同 M4a 的模块）。
// 模型：自建调色板 + Shared.BuildWeaponView（第 119–128 行，P 一定有 MakeGlow → Tools.MakeGlowMat），几何是 .glb。
// 1c2e7b6（ea83b40）：手雷 / 核爆半径和切片小球按目标楼格径放宽（Shared.gridRadius），切片每次带 maxCells = 这一帧剩下的预算（因此一律走 damageWallSelective）。
// 特效节点（手雷 / 弹头 / 爆点 / 蘑菇云）挂在 Shared.ensureFxNode(ctx, 'NukeFx')（./fx-scene.ts，主循环并进 TowerFx 一起画）。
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
import { ArsenalCtx, V3, add, len, mul, v } from './util'

const sin = Math.sin, cos = Math.cos, min = Math.min, max = Math.max, floor = Math.floor, ceil = Math.ceil, pi = Math.PI

interface Bound { x0: number; y0: number; z0: number; x1: number; y1: number; z1: number }
interface Slice { ring: number; trackRing: boolean; unlockT: number; x: number; y: number; z: number; r: number }
interface Proj {
  kind: 'grenade' | 'nuke'; node: FxNode | null; pos: V3; vel: V3; gravity: number; traveled: number; maxDist: number
  rc: M4bRc; ctx: ArsenalCtx | null; quota?: ArsenalQuota | null; deferredPos?: V3 | null; deferredSolid?: boolean; hitRef?: { wall: Wall } | null
}
interface Blast {
  pos: V3; radius: number; subR: number; dmg: number; shockMul: number; power: number; level: number; isBoss: boolean; quota: ArsenalQuota | null
  totalKilled: number; t: number; bounds: Bound[]; targetWalls: Wall[]; slices: Slice[]; cursor: number
  waveSlices: Slice[] | null; waveCursor: number; waveT: number; ringsSeen: Set<number>; ringsDoneRecorded: boolean
  settleNeeded: boolean; settleCooldown: number; settleWaitT: number; settled: boolean; secondWavePending: boolean; secondWaveTime: number
  ctx: ArsenalCtx | null
}
interface Cloud { node: FxNode; stem: FxNode; cap: FxNode; capRim: FxNode; wave1: FxNode; wave2: FxNode; t: number; life: number; maxR: number }
interface Burst { node: FxNode; orb: FxNode; ring: FxNode; t: number; life: number; maxR: number }

function newStats() {
  return {
    fires: 0, skills: 0, nukesDetonated: 0, ringsProcessed: 0, maxSingleFrameKilled: 0, lastNukeKilled: 0, lastNukeStartCells: 0,
    lastNukeIsBoss: false, lastNukeDuration: 0.0, lastShockMul: 1.0, secondWaves: 0, settleCalls: 0, totalKilled: 0, maxStepMs: 0.0,
    sawScaledRealDt: false, lastDmgMul: 0.0, lastRange: 0.0, lastIsCrit: false, lastTargetCell: 0.25, lastEffRadius: 0.0,
    grenadesExploded: 0, grenadeExplodedDuringBlast: 0,
  }
}

/** 第 207–223 行 collectTargetBounds：没保护、还有实心格的楼的包围盒 */
function collectTargetBounds(ctx: any): Bound[] {
  const walls: Wall[] | null = (ctx && typeof ctx.Walls === 'function') ? ctx.Walls() : null
  const list: Bound[] = []
  if (Array.isArray(walls)) {
    for (const w of walls) {
      if (!w.protected && (w.solid ?? 0) > 0) {
        const [x0, y0, z0, x1, y1, z1] = w.bounds()
        list.push({ x0, y0, z0, x1, y1, z1 })
      }
    }
  }
  return list
}

/** 第 234–242 行 */
function overlapsAnyBound(bounds: Bound[], x: number, y: number, z: number, r: number): boolean {
  if (bounds.length === 0) return true
  for (const b of bounds) {
    if (x + r >= b.x0 && x - r <= b.x1 && y + r >= b.y0 && y - r <= b.y1 && z + r >= b.z0 && z - r <= b.z1) return true
  }
  return false
}

/** 第 253–338 行 buildRingSlices：由内向外分圈的切片队列（覆盖目标楼实际高度，不按 pos.y + R 截断） */
function buildRingSlices(pos: V3, R: number, ringCount: number, windowSec: number, subR: number, bounds: Bound[], trackRings: boolean): Slice[] {
  const slices: Slice[] = []
  subR = max(1.75, subR ?? 1.75)
  const ringW = R / ringCount
  let yHi = max(14.0, pos.y + R)
  for (const b of bounds) {
    if (pos.x + R + subR >= b.x0 && pos.x - R - subR <= b.x1 && pos.z + R + subR >= b.z0 && pos.z - R - subR <= b.z1) yHi = max(yHi, b.y1)
  }
  const yStep = subR <= 1.76 ? 2.05 : (subR * 1.17) // 1c2e7b6：切片球放大时层距跟着放大
  const ySteps: number[] = []
  let yCur = yHi
  while (yCur >= 1.2) {
    ySteps.push(yCur)
    yCur = yCur - yStep
  }
  if (ySteps.length === 0 || ySteps[ySteps.length - 1] > 1.2) ySteps.push(1.0)
  const ringRadii: number[][] = []
  for (let rIdx = 1; rIdx <= ringCount; rIdx++) {
    const rIn = (rIdx - 1) * ringW
    const rOut = rIdx * ringW
    const radialLayers: number[] = []
    if (rIdx === 1) {
      radialLayers.push(0.0)
      const rSubN = max(1, ceil((rOut - subR * 0.4) / (subR * 1.10)))
      for (let ri = 1; ri <= rSubN; ri++) radialLayers.push((ri / (rSubN + 0.25)) * rOut)
    } else {
      const rSubN = max(1, ceil(ringW / (subR * 1.10)))
      for (let ri = 1; ri <= rSubN; ri++) radialLayers.push(rIn + ((ri - 0.5) / rSubN) * ringW)
    }
    ringRadii[rIdx] = radialLayers
  }
  for (let rIdx = 1; rIdx <= ringCount; rIdx++) {
    // 留 1 帧安全余量使末圈能在 <= 0.40s 严格完结（第 296–297 行）
    const unlockT = (rIdx - 1) * ((windowSec * 0.90) / ringCount)
    let addedInRing = 0
    for (const rad of ringRadii[rIdx]) {
      if (rad <= 0.05) {
        for (const yy of ySteps) {
          if (overlapsAnyBound(bounds, pos.x, yy, pos.z, subR)) {
            slices.push({ ring: rIdx, trackRing: trackRings, unlockT, x: pos.x, y: yy, z: pos.z, r: subR })
            addedInRing++
          }
        }
      } else {
        const segs = max(6, ceil((2.0 * pi * rad) / yStep))
        for (let s = 0; s <= segs - 1; s++) {
          const ang = (s / segs) * pi * 2.0
          const sx = pos.x + cos(ang) * rad
          const sz = pos.z + sin(ang) * rad
          for (const yy of ySteps) {
            if (overlapsAnyBound(bounds, sx, yy, sz, subR)) {
              slices.push({ ring: rIdx, trackRing: trackRings, unlockT, x: sx, y: yy, z: sz, r: subR })
              addedInRing++
            }
          }
        }
      }
    }
    if (addedInRing === 0) slices.push({ ring: rIdx, trackRing: trackRings, unlockT, x: pos.x, y: max(1.0, pos.y), z: pos.z, r: subR })
  }
  return slices
}

export function installNuke(W: ArsenalWeapon): void {
  let projs: Proj[] = []
  let blasts: Blast[] = []
  let clouds: Cloud[] = []
  let bursts: Burst[] = []
  let lastCtx: ArsenalCtx | null = null
  let stats = newStats()
  const T = () => W.tool as any

  // 第 112–114 行
  W.SkillCooldown = (lv: number) => ((lv ?? 1) >= 10 ? 22.0 : 30.0)

  // 第 119–128 行（P 有 MakeGlow：Tools.MakeGlowMat）
  W.BuildView = (parent: ModelNode, P: Palette, data: WeaponMeshData) => buildM4bWeaponView(W.id, parent, P, data, {
    olive: color(0.26, 0.35, 0.16, 0.46, 0.22),
    dark_steel: P.darkSteel,
    brass: P.brass,
    glow_yellow: m4bGlowMat(W.id, [0.98, 0.80, 0.06], 1.25),
  }, v(0, 0.015, 0.24))

  // 第 133–159 行
  function spawnBurst(ctx: any, pos: V3, maxR: number) {
    const fxRoot = Shared.ensureFxNode(ctx, 'NukeFx')
    if (!fxRoot) return
    if (!Shared.getScene(ctx)) return
    const n = fxRoot.createChild('NukeGrenadeBurst')
    n.position = v(pos.x, pos.y, pos.z)
    const orb = n.createChild('Orb').setModel('Sphere', Shared.makeAddMat(1.00, 0.78, 0.12))
    const ring = n.createChild('Ring').setModel('Ring', Shared.makeAddMat(0.95, 0.45, 0.08))
    bursts.push({ node: n, orb, ring, t: 0.0, life: 0.30, maxR })
  }

  // 第 165–202 行：低多边形蘑菇云 + 两道径向冲击环
  function spawnMushroomCloud(ctx: any, pos: V3, R: number) {
    const fxRoot = Shared.ensureFxNode(ctx, 'NukeFx')
    if (!fxRoot) return
    if (!Shared.getScene(ctx)) return
    const n = fxRoot.createChild('NukeMushroomCloud')
    n.position = v(pos.x, max(0.05, pos.y), pos.z)
    const stem = n.createChild('Stem').setModel('Cylinder', Shared.makeAddMat(0.95, 0.56, 0.14))
    const cap = n.createChild('Cap').setModel('Sphere', Shared.makeAddMat(1.00, 0.78, 0.16))
    const capRim = n.createChild('CapRim').setModel('Ring', Shared.makeAddMat(0.98, 0.38, 0.08))
    const wave1 = n.createChild('ShockRing1').setModel('Ring', Shared.makeAddMat(1.00, 0.88, 0.24))
    const wave2 = n.createChild('ShockRing2').setModel('Ring', Shared.makeAddMat(0.98, 0.44, 0.10))
    clouds.push({ node: n, stem, cap, capRim, wave1, wave2, t: 0.0, life: 2.1, maxR: R })
  }

  // 第 345–410 行
  function detonateNuke(ctx: any, pos: V3, rc: M4bRc, quota: ArsenalQuota | null | undefined, projToken: any, hitRef: { wall: Wall } | null) {
    stats.nukesDetonated++
    const baseR = (rc.level >= 20 ? 16.0 : T().ultRadius) * rc.radiusMul
    // 1c2e7b6（ea83b40）：格子 > 0.25 米的楼爆炸半径略放宽（×≤1.35、≥4 格）、切片小球放宽（×≤1.8、≥2 格）
    const [targetCell, cs] = Shared.targetCellInfo(ctx, hitRef, pos, baseR + 2.0)
    let R = baseR
    let sliceSubR = 1.75
    if (cs > 1.01) {
      R = Shared.gridRadius(ctx, baseR, hitRef, pos, { searchR: baseR + 2.0, rate: 0.12, maxScale: 1.35, minCells: 4.0 })[0]
      sliceSubR = Shared.gridRadius(ctx, 1.75, hitRef, pos, { searchR: baseR + 2.0, rate: 0.28, maxScale: 1.80, minCells: 2.0 })[0]
    }
    stats.lastTargetCell = targetCell
    stats.lastEffRadius = R
    const dmg = T().ultDamage * rc.dmgMul
    const startCells = Shared.remainingTargetCells(ctx)
    const isBoss = rc.isBoss === true
    stats.lastNukeStartCells = startCells
    stats.lastNukeIsBoss = isBoss
    stats.lastNukeKilled = 0
    stats.lastNukeDuration = 0.0
    Shared.triggerFlash(ctx, 0.34)
    Shared.slowmo(ctx, 0.20)
    Shared.shake(ctx, 0.95)
    Shared.hitstop(ctx, 0.06)
    Shared.playSfx(ctx, 'collapse_big', { gain: 1.0, minGap: 0.04 })
    Shared.playSfx(ctx, 'explosion', { gain: 1.0, minGap: 0.04 })
    spawnMushroomCloud(ctx, pos, R)
    Shared.spawnDust(pos.x, max(0.4, pos.y), pos.z, 2.5)
    Shared.spawnChips(pos.x, max(0.5, pos.y), pos.z, R * 0.5, 8, 'concrete', true)
    const bounds = collectTargetBounds(ctx)
    const scanR = rc.level >= 30 ? (R * 1.25) : R
    const targetWalls = Shared.collectAffectedWalls(ctx, pos, scanR, true)
    const slices = buildRingSlices(pos, R, T().ringCount, T().settleWindow, sliceSubR, bounds, true)
    stats.lastShockMul = rc.shockMul
    const bl: Blast = {
      pos, radius: R, subR: sliceSubR, dmg, shockMul: rc.shockMul, power: rc.power, level: rc.level, isBoss, quota: null, totalKilled: 0, t: 0.0,
      bounds, targetWalls, slices, cursor: 0, waveSlices: null, waveCursor: 0, waveT: 0.0, ringsSeen: new Set(), ringsDoneRecorded: false,
      settleNeeded: false, settleCooldown: 0, settleWaitT: 0.0, settled: false, secondWavePending: rc.level >= 30, secondWaveTime: 0.44, ctx,
    }
    if (isBoss) {
      if (quota) {
        ArsenalShared.transferBossQuota(projToken, bl, W.id)
        bl.quota = quota
      } else {
        bl.quota = ArsenalShared.acquireBossQuota(ctx, W.id, bl, T().bossMaxRatio, true)
      }
    }
    blasts.push(bl)
  }

  // 第 415–457 行：普攻微核手雷
  W.Fire = (ctx: ArsenalCtx, _charge?: number) => {
    if (ctx) lastCtx = ctx
    stats.fires++
    const rc = Shared.resolveCtx(ctx, W.tool)
    const maxDist = T().range * rc.rangeMul + rc.rangeAdd
    stats.lastDmgMul = rc.dmgMul
    stats.lastRange = maxDist
    stats.lastIsCrit = rc.isCrit
    const startPos = rc.muzzle
    const vel = add(mul(rc.dir, 22.0), v(0.0, 3.2, 0.0))
    Shared.playSfx(ctx, 'whoosh', { gain: 0.90, minGap: 0.04 })
    Shared.shake(ctx, 0.16)
    let node: FxNode | null = null
    const fxRoot = Shared.ensureFxNode(ctx, 'NukeFx')
    if (fxRoot) {
      node = fxRoot.createChild('MiniGrenade')
      node.position = startPos
      const body = node.createChild('Body').setModel('Sphere', color(0.28, 0.36, 0.16, 0.45, 0.25))
      body.scale = v(0.28, 0.28, 0.28)
      const glow = node.createChild('GlowBand').setModel('Cylinder', Shared.makeAddMat(1.00, 0.85, 0.12))
      glow.scale = v(0.32, 0.08, 0.32)
    }
    projs.push({ kind: 'grenade', node, pos: startPos, vel, gravity: 16.0, traveled: 0.0, maxDist, rc, ctx })
  }

  // 第 461–506 行：大招微型核弹（Boss 层先拿 60% 配额，落地转交给爆心）
  W.Skill = (ctx: ArsenalCtx) => {
    if (ctx) lastCtx = ctx
    stats.skills++
    const rc = Shared.resolveCtx(ctx, W.tool)
    const nukeRange = 26.0 * rc.rangeMul + rc.rangeAdd
    stats.lastDmgMul = rc.dmgMul
    stats.lastRange = nukeRange
    stats.lastIsCrit = rc.isCrit
    const startPos = rc.muzzle
    const vel = add(mul(rc.dir, 28.0), v(0.0, 1.4, 0.0))
    Shared.playSfx(ctx, 'whoosh', { gain: 1.0, pitch: 0.78, minGap: 0.04 })
    Shared.shake(ctx, 0.32)
    let node: FxNode | null = null
    const fxRoot = Shared.ensureFxNode(ctx, 'NukeFx')
    if (fxRoot) {
      node = fxRoot.createChild('FatManWarhead')
      node.position = startPos
      node.rotation = fromTo(v3(0, 0, 1), v3(rc.dir.x, rc.dir.y, rc.dir.z))
      const body = node.createChild('Shell').setModel('Cylinder', color(0.28, 0.36, 0.16, 0.42, 0.25))
      body.rotation = euler(90, 0, 0); body.scale = v(0.32, 0.64, 0.32)
      const tip = node.createChild('GlowNose').setModel('Sphere', Shared.makeAddMat(1.00, 0.88, 0.14))
      tip.position = v(0, 0, 0.30); tip.scale = v(0.30, 0.30, 0.30)
    }
    const nukeProj: Proj = { kind: 'nuke', node, pos: startPos, vel, gravity: 8.0, traveled: 0.0, maxDist: nukeRange, rc, ctx }
    nukeProj.quota = ArsenalShared.acquireBossQuota(ctx, W.id, nukeProj, T().bossMaxRatio, rc.isBoss)
    projs.push(nukeProj)
  }

  /**
   * 第 519–570 行 drainSliceQueue：按确定性帧分片推进（单帧 ≤ 3000 格、按窗口完成；Boss 层直伤 + 塌落共用配额句柄）。
   * 游标 0 基（原版 1 基：#slices + 1 = 做完 ↔ 这里 = slices.length）
   */
  function drainSliceQueue(slices: Slice[], cursorKey: 'cursor' | 'waveCursor', bl: Blast, activeCtx: any, tClock: number, windowSec: number,
    stepAddedBefore: number, dt: number, damageKind: string): [number, number] {
    const frameMax = T().maxCellsPerFrame
    const remainTime = max(0.0, windowSec - tClock)
    const remainFrames = max(1, floor(remainTime / max(0.008, dt) + 0.5))
    const softCap = min(frameMax, remainFrames <= 3 ? 2400 : 1500)
    const remSlices = slices.length - bl[cursorKey]
    const minBatchAir = max(16, ceil(max(1, remSlices) / remainFrames))
    let added = 0
    const settledAdded = 0
    let slicesRun = 0
    while (bl[cursorKey] < slices.length) {
      const sl = slices[bl[cursorKey]]
      if (sl.unlockT > tClock) break
      if (bl.quota && bl.quota.exhausted()) {
        bl[cursorKey] = slices.length
        break
      }
      const totalNow = stepAddedBefore + added + settledAdded
      if (totalNow >= frameMax || (slicesRun > 0 && totalNow >= softCap)) break
      if (slicesRun >= minBatchAir && added === 0 && remainFrames > 2) break
      if (sl.trackRing && !bl.ringsSeen.has(sl.ring)) {
        bl.ringsSeen.add(sl.ring)
        stats.ringsProcessed++
      }
      const dmgOpts = { kind: damageKind, ring: sl.ring, settle: false, deferSettle: true, quota: bl.quota, gridScaled: true, maxCells: max(1, frameMax - totalNow) }
      const sliceDmg = (damageKind === 'nuke_second_wave') ? (bl.dmg * (bl.shockMul ?? 1.0)) : bl.dmg
      const [k] = Shared.damage(activeCtx, sl.x, sl.y, sl.z, sl.r, sliceDmg, bl.power, dmgOpts)
      added += k
      bl.totalKilled += k
      stats.totalKilled += k
      stats.lastNukeKilled = bl.quota ? bl.quota.usedCells() : bl.totalKilled
      bl[cursorKey]++
      slicesRun++
    }
    return [added, settledAdded]
  }

  // 第 576–669 行 updateBlast
  function updateBlast(bl: Blast, dt: number, ctx: any): [boolean, number, number] {
    const activeCtx = bl.ctx ?? ctx
    bl.t += dt
    let blastDirect = 0
    let blastSettle = 0
    // 阶段 A：主爆 5 圈（≤ 0.40 秒内由内向外分帧完成）
    if (bl.cursor < bl.slices.length) {
      const [dK, sK] = drainSliceQueue(bl.slices, 'cursor', bl, activeCtx, bl.t, T().settleWindow, 0, dt, 'nuke_ring')
      blastDirect += dK
      blastSettle += sK
    }
    const primaryDone = bl.cursor >= bl.slices.length
    if (primaryDone && !bl.ringsDoneRecorded) {
      bl.ringsDoneRecorded = true
      stats.lastNukeDuration = bl.t
      bl.settleNeeded = true
    }
    // 阶段 B：Lv30 二次冲击波（3 圈 0.24 秒，共享单帧 3000 预算、Boss 配额）
    if (bl.secondWavePending && bl.t >= bl.secondWaveTime) {
      bl.secondWavePending = false
      stats.secondWaves++
      const waveR = bl.radius * 1.25
      spawnBurst(activeCtx, bl.pos, waveR)
      Shared.playSfx(activeCtx, 'explosion', { gain: 0.90, minGap: 0.04 })
      Shared.shake(activeCtx, 0.55)
      if (!bl.quota || !bl.quota.exhausted()) {
        bl.waveSlices = buildRingSlices(bl.pos, waveR, 3, 0.24, bl.subR ?? 1.75, bl.bounds ?? [], false)
        bl.waveCursor = 0
        bl.waveT = 0.0
        bl.settleNeeded = true
      }
    }
    if (bl.waveSlices && bl.waveCursor < bl.waveSlices.length) {
      bl.waveT += dt
      const [dK, sK] = drainSliceQueue(bl.waveSlices, 'waveCursor', bl, activeCtx, bl.waveT, 0.24, blastDirect + blastSettle, dt, 'nuke_second_wave')
      blastDirect += dK
      blastSettle += sK
      if (bl.waveCursor >= bl.waveSlices.length) bl.settleNeeded = true
    }
    // 阶段 C：ctx.Settle 分帧支撑与塌方（传 targetWalls + 2 秒兜底；Boss 传配额）
    const waveDone = !bl.waveSlices || bl.waveCursor >= bl.waveSlices.length
    if (primaryDone && waveDone && !bl.secondWavePending && bl.settleNeeded) {
      bl.settleWaitT = (bl.settleWaitT ?? 0.0) + dt
      if (bl.quota && bl.quota.exhausted()) {
        stats.settleCalls++
        Shared.settle(activeCtx, { walls: bl.targetWalls, maxCells: 0, quota: bl.quota })
        stats.lastNukeKilled = bl.quota.usedCells()
        bl.settleNeeded = false
        bl.settled = true
      } else if (bl.settleWaitT >= 2.0) {
        bl.settleNeeded = false
        bl.settled = true
      } else if (bl.settleCooldown && bl.settleCooldown > 0) {
        bl.settleCooldown--
      } else if ((bl.targetWalls ?? []).length === 0) {
        bl.settleNeeded = false
        bl.settled = true
      } else {
        stats.settleCalls++
        const [done, settledCells, remainCells] = Shared.settle(activeCtx, {
          walls: bl.targetWalls, maxCells: 2600, pos: bl.pos, radius: bl.radius, incremental: true, quota: bl.quota,
        })
        blastSettle += settledCells ?? 0
        if (bl.quota) stats.lastNukeKilled = bl.quota.usedCells()
        if ((bl.quota && bl.quota.exhausted()) || (done !== false && (remainCells ?? 0) === 0)) {
          bl.settleNeeded = false
          bl.settled = true
        } else {
          bl.settleCooldown = 1
        }
      }
    }
    const finished = primaryDone && !bl.secondWavePending && waveDone && !bl.settleNeeded && bl.settled
    return [finished, blastDirect, blastSettle]
  }

  // 第 673–897 行
  W.Update = (dt: number, ctx: ArsenalCtx) => {
    if (ctx) lastCtx = ctx
    if (Shared.isPaused(ctx ?? lastCtx)) return
    if (ctx && typeof ctx.realDt === 'number' && ctx.realDt > 0 && dt < ctx.realDt * 0.6) stats.sawScaledRealDt = true
    // 闪白必须先于 dt <= 0 早退（用真实时间），不因顿帧 / 慢动作拖超 0.5 秒
    Shared.updateFlash(dt, ctx ?? lastCtx)
    if (dt <= 0) return
    const activeFrameCtx = ctx ?? lastCtx
    let stepUsed = 0
    let blastDirectDamage = false
    const blastSettleWalls: Wall[] = []
    const blastSettleSeen = new Set<Wall>()
    let blastQuota: ArsenalQuota | null = null
    let grenadeDirectDamage = false
    const grenadeSettleWalls: Wall[] = []
    const grenadeSettleSeen = new Set<Wall>()

    // 1. 分 5 圈核爆结算（放在抛射物之前，避免引爆建切片与首圈破坏落入同一帧）
    let bi = 0
    while (bi < blasts.length) {
      const bl = blasts[bi]
      const [done, dB, sB] = updateBlast(bl, dt, ctx)
      stepUsed += dB + sB
      if (dB > 0) {
        blastDirectDamage = true
        if (bl.quota) blastQuota = bl.quota
        Shared.mergeWalls(blastSettleWalls, blastSettleSeen, bl.targetWalls)
      }
      if (done) {
        ArsenalShared.releaseBossQuota(bl)
        blasts.splice(bi, 1)
      } else {
        bi++
      }
    }

    // 2. 抛射物推进（手雷 & 核弹；叠加大招时共享单帧 3000 预算，实心撞击遇 0 预算就停在撞击点排队）
    let piIdx = 0
    while (piIdx < projs.length) {
      const p = projs[piIdx]
      const activeCtx = p.ctx ?? ctx
      let stepLen = 0.0
      let hitDist: number | null = null, hitPos: V3 | null = null, hitWall: Wall | null = null
      let nextPos: V3, hitGround: boolean
      if (p.deferredPos) {
        nextPos = p.deferredPos
        hitGround = true
      } else {
        p.vel = v(p.vel.x, p.vel.y - p.gravity * dt, p.vel.z)
        const stepVec = mul(p.vel, dt)
        stepLen = len(stepVec)
        const stepDir = stepLen > 1e-5 ? mul(stepVec, 1 / stepLen) : v(0, 0, 1)
        ;[hitDist, hitPos, , hitWall] = Shared.raycast(activeCtx, p.pos, stepDir, stepLen + 0.25)
        nextPos = hitPos ?? add(p.pos, stepVec)
        hitGround = nextPos.y <= 0.12
        if (hitGround && hitDist == null) nextPos = v(nextPos.x, 0.20, nextPos.z)
        p.traveled += hitDist ?? stepLen
      }
      if (p.deferredPos || hitDist != null || hitGround || p.traveled >= p.maxDist) {
        const hitRef = hitWall ? { wall: hitWall } : (p.hitRef ?? null)
        if (p.kind === 'grenade') {
          const baseR = T().radius * p.rc.radiusMul
          const [r, targetCell] = Shared.gridRadius(activeCtx, baseR, hitRef, nextPos, { searchR: max(2.5, baseR + 1.5), minCells: 2.0, maxScale: 2.4, rate: 0.45 })
          stats.lastTargetCell = targetCell
          stats.lastEffRadius = r
          const d = T().damage * p.rc.dmgMul
          let hitSolid = p.deferredSolid || (hitDist != null && (!hitWall || !hitWall.protected))
          const gWalls = Shared.collectAffectedWalls(activeCtx, nextPos, r)
          const hasLiveWalls = gWalls.length > 0
          if (hitSolid && !hasLiveWalls) hitSolid = false
          let killed = 0
          let waitForBudget = false
          if (blasts.length > 0 && stepUsed >= T().maxCellsPerFrame && hasLiveWalls) {
            waitForBudget = true
          } else {
            const [k, dmgInfo] = Shared.damage(activeCtx, nextPos.x, nextPos.y, nextPos.z, r, d, p.rc.power, { kind: 'nuke_grenade', settle: false, deferSettle: true, gridScaled: true, hit: hitRef })
            killed = k
            const damaged = (dmgInfo && typeof dmgInfo === 'object') ? (dmgInfo.damaged ?? 0) : 0
            const blocked = (dmgInfo && typeof dmgInfo === 'object') ? (dmgInfo.blocked === true) : false
            // 单帧共享预算这一帧是 0：手雷停在撞击点排队，等有预算的帧再结算
            if (hitSolid && hasLiveWalls && killed === 0 && damaged === 0 && !blocked) waitForBudget = true
          }
          if (waitForBudget) {
            p.deferredPos = nextPos
            p.deferredSolid = hitSolid
            p.hitRef = hitRef
            piIdx++
          } else {
            stepUsed += killed
            if (killed > 0) {
              grenadeDirectDamage = true
              Shared.mergeWalls(grenadeSettleWalls, grenadeSettleSeen, gWalls)
            }
            stats.totalKilled += killed
            stats.grenadesExploded++
            if (blasts.length > 0) stats.grenadeExplodedDuringBlast++
            Shared.spawnChips(nextPos.x, nextPos.y, nextPos.z, r, 8, 'concrete', true)
            Shared.spawnDust(nextPos.x, nextPos.y, nextPos.z, 1.3)
            spawnBurst(activeCtx, nextPos, r)
            Shared.playSfx(activeCtx, 'explosion', { gain: 0.88, minGap: 0.04 })
            Shared.shake(activeCtx, T().shake)
            Shared.hitstop(activeCtx, T().hitstop)
            if (p.node) p.node.remove()
            projs.splice(piIdx, 1)
          }
        } else {
          detonateNuke(activeCtx, nextPos, p.rc, p.quota, p, hitRef)
          if (p.node) p.node.remove()
          projs.splice(piIdx, 1)
        }
      } else {
        p.pos = nextPos
        if (p.node) {
          p.node.position = nextPos
          if (p.kind === 'nuke') {
            const l = len(p.vel)
            const spdDir = l > 0 ? mul(p.vel, 1 / l) : p.vel
            p.node.rotation = fromTo(v3(0, 0, 1), v3(spdDir.x, spdDir.y, spdDir.z))
          } else {
            p.node.rotation = p.node.rotation.mul(euler(360 * dt, 240 * dt, 0))
          }
        }
        piIdx++
      }
    }

    // 核爆大招直接打到目标墙：只给大招这一路带配额；手雷不挂大招配额（免得被之前大招的配额卡住）
    if (blastDirectDamage && blastSettleWalls.length > 0) {
      stats.settleCalls++
      const [, sCells] = Shared.settle(activeFrameCtx, {
        walls: blastSettleWalls, maxCells: (blastQuota && blastQuota.exhausted()) ? 0 : 2600, incremental: true, quota: blastQuota,
      })
      stepUsed += sCells ?? 0
    }
    if (grenadeDirectDamage && grenadeSettleWalls.length > 0) {
      stats.settleCalls++
      const [, sCells] = Shared.settle(activeFrameCtx, { walls: grenadeSettleWalls, maxCells: 2600, incremental: true })
      stepUsed += sCells ?? 0
    }
    if (stepUsed > stats.maxSingleFrameKilled) stats.maxSingleFrameKilled = stepUsed

    // 3. 蘑菇云动画（第 836–872 行）
    let ci = 0
    while (ci < clouds.length) {
      const cl = clouds[ci]
      cl.t += dt
      const f = cl.t / cl.life
      if (f >= 1.0) {
        if (cl.node) cl.node.remove()
        clouds.splice(ci, 1)
      } else {
        const rise = 1.0 - Math.pow(1.0 - min(1.0, f * 1.6), 2)
        const fade = max(0.05, 1.0 - max(0.0, (f - 0.55) / 0.45))
        const stemH = 2.0 + rise * 11.5
        const stemW = (1.1 + rise * 0.8) * fade
        cl.stem.position = v(0, stemH * 0.5, 0)
        cl.stem.scale = v(stemW, stemH, stemW)
        const capW = (2.2 + rise * 4.2) * fade
        cl.cap.position = v(0, stemH, 0)
        cl.cap.scale = v(capW, capW * 0.58, capW)
        cl.capRim.position = v(0, stemH - 0.35, 0)
        cl.capRim.scale = v(capW * 0.72, 0.25 * fade, capW * 0.72)
        const w1k = min(1.0, cl.t / 0.50)
        const w1r = max(0.5, cl.maxR * w1k)
        cl.wave1.scale = v(w1r, max(0.02, 0.26 * (1.0 - w1k)), w1r)
        cl.wave1.setEnabled(w1k < 1.0)
        const w2k = min(1.0, cl.t / 0.72)
        const w2r = max(0.4, cl.maxR * 0.88 * w2k)
        cl.wave2.scale = v(w2r, max(0.02, 0.20 * (1.0 - w2k)), w2r)
        cl.wave2.setEnabled(w2k < 1.0)
        ci++
      }
    }

    // 4. 爆点冲击环（第 874–891 行）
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
        const orbScale = max(0.05, br.maxR * 0.48 * sin(f * pi))
        br.orb.scale = v(orbScale, orbScale, orbScale)
        const rs = max(0.1, br.maxR * (0.20 + 0.90 * ease))
        br.ring.scale = v(rs, max(0.04, 0.25 * (1.0 - f)), rs)
        ki++
      }
    }
  }

  // 第 899–916 行
  W.Clear = (ctx?: any) => {
    for (const p of projs) if (p.node) p.node.remove()
    for (const cl of clouds) if (cl.node) cl.node.remove()
    for (const br of bursts) if (br.node) br.node.remove()
    projs = []; blasts = []; clouds = []; bursts = []
    ArsenalShared.clearBossQuotaForMod(W.id)
    Shared.clearFlash()
    Shared.removeFxNode('NukeFx', ctx ?? lastCtx)
    lastCtx = null
    stats = newStats()
  }

  /** 第 920–921 行：切枪 / 松手不打断已发射的核弹、分圈结算与蘑菇云 */
  W.Release = (_ctx?: any) => {}
  W.ActiveCount = () => projs.length + blasts.length + clouds.length
  W.HasActive = () => projs.length > 0 || blasts.length > 0 || clouds.length > 0 || bursts.length > 0 || Shared.hasFlash()
  W.GetStats = () => ({ ...stats, activeBlasts: blasts.length, activeClouds: clouds.length, flashVisible: Shared.isFlashVisible() })
  W._DebugState = () => ({ projs, blasts, clouds, bursts, stats: W.GetStats!() })
}
