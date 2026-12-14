// #8 电磁轨道炮 railgun（80 层 Boss 解锁）≈ 原版 1a36961 scripts/Game/Arsenal/railgun.lua（6aeb039 起俯射地坪水平偏折、空庭院跳过空气、大体素波宽/上切/无衰减）。
// 按住蓄力 1.2 秒松开（伤害 × 蓄力，最少 0.35），直线贯穿 1.5 米隧道（每 0.85 米一个采样球、最多 64 个）+ 贯通线上每 4 米一道 3.2 米宽的横切冲击波；
// Lv10 隧道 2 米、Lv20 蓄力 0.8 秒（tool.charge 跟着改）、Lv30 贯通末端 0.2 秒后二次爆裂（半径 3.4 米、伤害 × 1.15 × 冲击倍率）。
import type { ArsenalWeapon } from '../tower-arsenal'
import type { Wall } from '../../wall'
import { ArsenalCtx, V3, add, along, critFactor, mul, perpAxes, sub, v } from './util'

const max = Math.max, min = Math.min, abs = Math.abs, floor = Math.floor, sqrt = Math.sqrt

interface EndBlast { pos: V3; radius: number; dmg: number; power: number; delay: number }

/** 第 66–116 行：射线穿过所有墙体包围盒（外扩 max(0.5, 格子)）的最近入点 / 最远出点（不超过 maxRange）+ 穿过的非保留楼最大格子 */
function rayWallsSpan(origin: V3, dir: V3, maxRange: number, walls: readonly Wall[]): [number | null, number | null, number] {
  let dMin: number | null = null, dMax: number | null = null
  let maxCell = 0.25
  for (const w of walls || []) {
    if ((w.solid ?? 0) <= 0) continue
    const [wx0, wy0, wz0, wx1, wy1, wz1] = w.bounds()
    const pad = max(0.5, w.cell ?? 0.25)
    let t0 = 0.0, t1 = maxRange
    const coords: [number, number, number, number][] = [
      [origin.x, dir.x, wx0 - pad, wx1 + pad],
      [origin.y, dir.y, wy0 - pad, wy1 + pad],
      [origin.z, dir.z, wz0 - pad, wz1 + pad],
    ]
    let hitBox = true
    for (const [o, d, b0, b1] of coords) {
      if (abs(d) < 1e-6) {
        if (o < b0 || o > b1) { hitBox = false; break }
      } else {
        const inv = 1.0 / d
        let ta = (b0 - o) * inv
        let tb = (b1 - o) * inv
        if (ta > tb) { const s = ta; ta = tb; tb = s }
        if (ta > t0) t0 = ta
        if (tb < t1) t1 = tb
        if (t0 > t1) { hitBox = false; break }
      }
    }
    if (hitBox && t1 > 0) {
      if (dMin == null || t0 < dMin) dMin = t0
      if (dMax == null || t1 > dMax) dMax = t1
      if (!w.protected && w.cell && w.cell > maxCell) maxCell = w.cell
    }
  }
  return [dMin, dMax, maxCell]
}

/** 快速判断球心附近是否存在活跃非保护实体格（用于跳过庭院/地下空空气段，零多余伤害扫查 ≈ 原版 6aeb039 hasSolidNear） */
function hasSolidNear(walls: readonly Wall[] | null | undefined, px: number, py: number, pz: number, r: number): boolean {
  if (!walls) return false
  const rad = max(0.35, r || 1.0)
  const rSq = rad * rad
  for (const w of walls) {
    if (w && !w.protected && (w.solid || 0) > 0 && typeof w.bounds === 'function') {
      const [wx0, wy0, wz0, wx1, wy1, wz1] = w.bounds()
      if (px + rad >= wx0 && px - rad <= wx1
        && py + rad >= wy0 && py - rad <= wy1
        && pz + rad >= wz0 && pz - rad <= wz1) {
        const c = w.cell || 0.25
        const lx = px - w.ox, ly = py - w.oy, lz = pz - w.oz
        const x0 = max(floor((lx - rad) / c), 0), x1 = min(floor((lx + rad) / c), w.nx - 1)
        const y0 = max(floor((ly - rad) / c), 0), y1 = min(floor((ly + rad) / c), w.ny - 1)
        const z0 = max(floor((lz - rad) / c), 0), z1 = min(floor((lz + rad) / c), w.nz - 1)
        for (let z = z0; z <= z1; z++) {
          const dz = (z + 0.5) * c - lz
          const dzSq = dz * dz
          if (dzSq <= rSq) {
            for (let y = y0; y <= y1; y++) {
              const dy = (y + 0.5) * c - ly
              const dyzSq = dy * dy + dzSq
              if (dyzSq <= rSq) {
                for (let x = x0; x <= x1; x++) {
                  const dx = (x + 0.5) * c - lx
                  if (dx * dx + dyzSq <= rSq && w.isSolid(x, y, z)) return true
                }
              }
            }
          }
        }
      }
    }
  }
  return false
}

export function installRailgun(W: ArsenalWeapon): void {
  let pendingEndBlast: EndBlast | null = null
  let lastShot: any = { baseTunnelW: 1.5, tunnelW: 1.5, transverseCount: 0, transversePts: [], endBlast: false, exitDist: 0, targetCell: 0.25 }
  const glow = () => W.colors!.glow

  // 第 118–120 行
  W.SyncStats = (lv: number) => { W.tool.charge = (lv ?? 1) >= 20 ? 0.8 : 1.2 }

  W.Swing = (ctx: ArsenalCtx) => { ctx.Sfx.Play('whoosh', { gain: 0.72 }) }

  W.AimText = () => null

  // 第 134–277 行
  W.Fire = (ctx: ArsenalCtx, charge?: number) => {
    const lv = ctx.level ?? ctx.lv ?? 1
    W.SyncStats!(lv)
    const b: any = ctx.boost ?? {}
    const rMul = b.radius ?? 1.0
    const shockMul = b.shockMul ?? 1.0
    const range = W.tool.range * (b.range ?? 1.0)
    const c = max(0.35, min(1.0, charge ?? 1.0))
    const [critMul, isCrit] = critFactor(ctx)
    const baseDmg = W.tool.damage * (b.dmg ?? 1.0) * c * critMul
    const baseTunnelW = lv >= 10 ? 2.0 : 1.5
    const tunnelW = baseTunnelW * rMul
    const pow = b.power ?? W.tool.power

    const walls = ctx.Walls()
    const firstHit = ctx.Raycast(ctx.origin, ctx.dir, range)
    let [spanEntry, spanExit, spanCell] = rayWallsSpan(ctx.origin, ctx.dir, range, walls)
    const fw = firstHit ? firstHit.wall : null
    const hitCell = (fw && !fw.protected && fw.cell) || 0.25
    let targetCell = max(0.25, spanCell ?? 0.25, hitCell)

    // 俯射接地板时沿地坪水平滑行偏折，防止后续 30m 贯通束与横切波全部钻入 y<0 地下打空
    let deflected = false
    let splitD = range
    let splitPos: V3 | null = null
    let horizDir: V3 | null = null
    if (ctx.dir.y < -0.015) {
      let floorBaseY = 0.0
      if (fw && !fw.protected && (fw.oy || 0.0) <= ctx.origin.y) {
        floorBaseY = fw.oy || 0.0
      }
      const skimY = floorBaseY + min(0.55, max(0.25, targetCell * 0.55))
      if (ctx.origin.y > skimY) {
        const hitGroundD = (skimY - ctx.origin.y) / ctx.dir.y
        const hLenSq = ctx.dir.x * ctx.dir.x + ctx.dir.z * ctx.dir.z
        if (hitGroundD > 0.1 && hitGroundD < range && hLenSq > 1e-4) {
          const hLen = sqrt(hLenSq)
          const hDir = v(ctx.dir.x / hLen, 0.0, ctx.dir.z / hLen)
          const sPos = along(ctx.origin, ctx.dir, hitGroundD)
          const [en1, ex1, cell1] = rayWallsSpan(ctx.origin, ctx.dir, hitGroundD, walls)
          const [en2, ex2, cell2] = rayWallsSpan(sPos, hDir, range - hitGroundD, walls)
          if (ex2 != null || (ex1 != null && ex1 >= hitGroundD - 0.5)) {
            deflected = true
            splitD = hitGroundD
            splitPos = sPos
            horizDir = hDir
            spanEntry = en1 != null ? en1 : (en2 != null ? (hitGroundD + en2) : null)
            spanExit = ex2 != null ? (hitGroundD + ex2) : ex1
            targetCell = max(targetCell, cell1 || 0.25, cell2 || 0.25)
          }
        }
      }
    }

    const cs = max(1.0, targetCell / 0.25)
    let effTunnelW = tunnelW * cs
    let tunnelR = effTunnelW * 0.5
    if (cs > 1.01) {
      // 大体素楼体至少保证 1.65–1.9 格半径覆盖，防止格子中心漏穿；0.25 米楼 cs = 1 不变
      tunnelR = max(tunnelR, (1.65 * targetCell) / 1.15)
      effTunnelW = tunnelR * 2.0
    }
    let sliceHalf = (W.tool.sliceWidth * 0.5) * rMul * cs
    let waveR = 0.95 * rMul * cs
    if (cs > 1.01) {
      waveR = max(waveR * 1.15, 2.2 * targetCell)
      sliceHalf = max(sliceHalf * 1.15, waveR * 1.55)
    }
    const d0 = firstHit ? firstHit.dist! : spanEntry
    let dExit = spanExit != null ? min(range, spanExit) : (d0 != null ? min(range, d0 + 6.0) : range)
    if (d0 != null && dExit < d0) dExit = min(range, d0 + 1.0)

    const beamAt = (dist: number): [V3, V3] => {
      if (deflected && dist > splitD && splitPos && horizDir) {
        return [along(splitPos, horizDir, dist - splitD), horizDir]
      }
      return [along(ctx.origin, ctx.dir, dist), ctx.dir]
    }

    const muz = ctx.muzzle ?? along(ctx.origin, ctx.dir, 0.55)
    const [endPt] = beamAt(dExit)
    if (deflected && splitPos && dExit > splitD + 0.15 && (d0 == null || splitD >= d0 - 0.25)) {
      ctx.Fx.SpawnBeam(muz, splitPos, 0.08 * (0.7 + 0.4 * c), glow(), 0.24)
      ctx.Fx.SpawnBeam(splitPos, endPt, 0.08 * (0.7 + 0.4 * c), glow(), 0.24)
    } else {
      ctx.Fx.SpawnBeam(muz, endPt, 0.08 * (0.7 + 0.4 * c), glow(), 0.24)
    }
    ctx.Fx.SpawnBurst(muz, 0.42, glow(), 0.14)

    const waveDmg = baseDmg * 0.85 * shockMul
    lastShot = { baseTunnelW, tunnelW, effTunnelW, targetCell, transverseDmg: waveDmg, transverseCount: 0, transversePts: [], endBlast: false, exitDist: dExit }

    if (d0 == null) {
      ctx.KickPitch(1.8 * c)
      ctx.Shake(0.22 * c)
      ctx.Sfx.Play('cutter_loop', { gain: 0.45 })
      return
    }

    const latOff = max(0.75 * cs, sliceHalf - waveR * 0.55)
    const hasWaveSolidAt = (pt: V3, tanDir: V3): boolean => {
      const [right] = perpAxes(tanDir)
      for (const signX of [0, -1, 1]) {
        const wp = signX === 0 ? pt : add(pt, mul(right, signX * latOff))
        if (hasSolidNear(walls, wp.x, wp.y, wp.z, waveR)) return true
      }
      return false
    }

    // 预先规划横切站位（必须在隧道破坏中心路径前计算，避免 0.25m 墙体先被隧道打空后误跳站）
    const stations: { dist: number; pt: V3; dir: V3 }[] = []
    const spanLen = dExit - d0
    if (spanLen >= 0.4) {
      if (cs <= 1.01) {
        let sd = d0 + min(1.5, spanLen * 0.5)
        while (sd <= dExit + 0.1 && stations.length < 15) {
          const [pt, tanDir] = beamAt(sd)
          stations.push({ dist: sd, pt, dir: tanDir })
          sd += 4.0
        }
      } else {
        const firstMinD = d0 + min(0.85, spanLen * 0.35)
        let lastStationD: number | null = null
        const checkStep = min(1.0, max(0.5, targetCell))
        let sd = firstMinD
        while (sd <= dExit + 0.1 && stations.length < 15) {
          if (lastStationD == null || (sd - lastStationD) >= 4.0 - 1e-4) {
            const [pt, tanDir] = beamAt(sd)
            if (hasWaveSolidAt(pt, tanDir)) {
              stations.push({ dist: sd, pt, dir: tanDir })
              lastStationD = sd
              sd += 4.0
            } else {
              sd += checkStep
            }
          } else {
            sd = lastStationD + 4.0
          }
        }
        if (stations.length === 0) {
          const [pt, tanDir] = beamAt(d0 + min(0.5, spanLen * 0.25))
          if (hasWaveSolidAt(pt, tanDir)) {
            stations.push({ dist: d0, pt, dir: tanDir })
          }
        }
      }
    }

    // 1. 直线贯穿隧道（遇到庭院/空隙空气段自动跳过，只对近邻存在实体的路径段落造伤与生粒子）
    const step = cs > 1.01 ? min(0.85 * cs, max(0.85, tunnelR * 1.15 * 1.25)) : 0.85
    const tunnelMaxCells = cs > 1.01 ? 120 : 48
    let sampleD = max(0.5, d0)
    let totalGone = 0
    const tunnelDmg = baseDmg
    let idx = 0
    while (sampleD <= dExit + 0.1 && idx < 64) {
      idx++
      const [pt] = beamAt(sampleD)
      if (hasSolidNear(walls, pt.x, pt.y, pt.z, tunnelR * 1.15)) {
        const gone = ctx.Damage(pt.x, pt.y, pt.z, tunnelR * 1.15, tunnelDmg, pow, {
          noFalloff: true, maxCells: tunnelMaxCells, noScatter: idx % 2 === 0, deferSettle: true, hitX: pt.x, hitY: pt.y, hitZ: pt.z,
        })
        totalGone += gone
        if (idx % 3 === 1) ctx.Fx.SpawnBurst(pt, tunnelR * 0.85, glow(), 0.16)
      }
      sampleD += step
    }

    // 2. 贯通线上沿真实命中段每 4 米触发一次横切冲击波
    const waveMaxCells = cs > 1.01 ? 120 : 55
    const waveNoFalloff = cs > 1.01
    for (const st of stations) {
      const sp = st.pt
      const [right, up] = perpAxes(st.dir)
      lastShot.transverseCount++
      lastShot.transversePts.push(sp)
      ctx.Fx.SpawnBeam(sub(sp, mul(right, sliceHalf)), add(sp, mul(right, sliceHalf)), 0.11, glow(), 0.28)
      ctx.Fx.SpawnRing(v(sp.x, max(0.15, sp.y), sp.z), sliceHalf, glow(), 0.26)
      for (const signX of [-1, 0, 1]) {
        const wp = add(sp, mul(right, signX * latOff))
        if (cs <= 1.01 || hasSolidNear(walls, wp.x, wp.y, wp.z, waveR)) {
          totalGone += ctx.Damage(wp.x, wp.y, wp.z, waveR, waveDmg, pow, {
            noFalloff: waveNoFalloff, maxCells: waveMaxCells, noScatter: signX !== 0, deferSettle: true, hitX: wp.x, hitY: wp.y, hitZ: wp.z,
          })
        }
      }
      if (cs > 1.01) {
        const upPt = add(sp, mul(up, waveR * 0.78))
        if (hasSolidNear(walls, upPt.x, upPt.y, upPt.z, waveR * 0.85)) {
          totalGone += ctx.Damage(upPt.x, upPt.y, upPt.z, waveR * 0.90, waveDmg, pow, {
            noFalloff: true, maxCells: waveMaxCells, noScatter: true, deferSettle: true, hitX: upPt.x, hitY: upPt.y, hitZ: upPt.z,
          })
        }
      }
      // 上下延伸薄切，强化横切感
      ctx.Fx.SpawnDebrisBurst(add(sp, mul(up, 0.45)), 3, 'concrete', true, 5.8)
    }

    // 3. Lv30：贯通末端二次爆裂（在 Update 0.2 秒后触发延迟轰爆）
    if (lv >= 30) {
      pendingEndBlast = { pos: endPt, radius: max(3.4 * rMul * cs, cs > 1.01 ? (2.5 * targetCell) : 0.0), dmg: baseDmg * 1.15 * shockMul, power: pow, delay: 0.20 }
      ctx.Fx.SpawnBurst(endPt, 1.4 * rMul, glow(), 0.25)
    }

    if (totalGone > 0 && isCrit) {
      const hp = along(ctx.origin, ctx.dir, d0)
      ctx.Float(add(hp, v(0, 0.65, 0)), '暴击！', null, 24)
    }
    ctx.KickPitch(3.2 * c)
    ctx.KickFov(3.8 * c)
    ctx.Shake(0.45 * c)
    ctx.Hitstop(0.05)
    ctx.Sfx.Play('explosion', { gain: 0.70 })
    ctx.Sfx.Play('cutter_loop', { gain: 0.42 })
    ctx.Settle(null, 2600)
  }

  // 第 279–302 行
  W.Update = (dt: number, ctx: ArsenalCtx) => {
    W.SyncStats!(ctx.level ?? ctx.lv ?? 1)
    if (pendingEndBlast) {
      pendingEndBlast.delay -= dt
      if (pendingEndBlast.delay <= 0) {
        const b = pendingEndBlast
        pendingEndBlast = null
        lastShot.endBlast = true
        const p = b.pos
        ctx.Fx.SpawnBurst(p, b.radius * 0.85, glow(), 0.26)
        ctx.Fx.SpawnRing(v(p.x, max(0.15, p.y), p.z), b.radius, glow(), 0.30)
        ctx.Fx.SpawnDebrisBurst(p, 7, 'concrete', true, 8.0)
        ctx.Damage(p.x, p.y, p.z, b.radius, b.dmg, b.power, { isExplosion: true, maxCells: 220, deferSettle: true, hitX: p.x, hitY: p.y, hitZ: p.z })
        ctx.Settle(null, 2600)
        ctx.Shake(0.42)
        ctx.Sfx.Play('explosion', { gain: 0.68 })
      }
    }
  }

  W.HasActive = () => pendingEndBlast != null

  W.Clear = () => {
    pendingEndBlast = null
    lastShot = { baseTunnelW: 1.5, tunnelW: 1.5, transverseCount: 0, transversePts: [], endBlast: false, exitDist: 0, targetCell: 0.25 }
  }

  W._DebugState = () => lastShot
}
