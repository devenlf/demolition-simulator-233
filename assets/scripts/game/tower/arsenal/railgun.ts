// #8 电磁轨道炮 railgun（80 层 Boss 解锁）≈ 原版 1c2e7b6 scripts/Game/Arsenal/railgun.lua（317 行，行号指它；e8fc2ac 起大体素楼按格径放大隧道 / 横切 / 末端爆裂）。
// 按住蓄力 1.2 秒松开（伤害 × 蓄力，最少 0.35），直线贯穿 1.5 米隧道（每 0.85 米一个采样球、最多 64 个）+ 贯通线上每 4 米一道 3.2 米宽的横切冲击波；
// Lv10 隧道 2 米、Lv20 蓄力 0.8 秒（tool.charge 跟着改）、Lv30 贯通末端 0.2 秒后二次爆裂（半径 3.4 米、伤害 × 1.15 × 冲击倍率）。
import type { ArsenalWeapon } from '../tower-arsenal'
import type { Wall } from '../../wall'
import { ArsenalCtx, V3, add, along, critFactor, mul, perpAxes, sub, v } from './util'

const max = Math.max, min = Math.min, abs = Math.abs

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

    const firstHit = ctx.Raycast(ctx.origin, ctx.dir, range)
    const [spanEntry, spanExit, spanCell] = rayWallsSpan(ctx.origin, ctx.dir, range, ctx.Walls())
    const fw = firstHit ? firstHit.wall : null
    const hitCell = (fw && !fw.protected && fw.cell) || 0.25
    const targetCell = max(0.25, spanCell ?? 0.25, hitCell)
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
      waveR = max(waveR, 1.8 * targetCell)
      sliceHalf = max(sliceHalf, waveR * 1.4)
    }
    const d0 = firstHit ? firstHit.dist! : spanEntry
    let dExit = spanExit != null ? min(range, spanExit) : (d0 != null ? min(range, d0 + 6.0) : range)
    if (d0 != null && dExit < d0) dExit = min(range, d0 + 1.0)

    const muz = ctx.muzzle ?? along(ctx.origin, ctx.dir, 0.55)
    const endPt = along(ctx.origin, ctx.dir, dExit)
    ctx.Fx.SpawnBeam(muz, endPt, 0.08 * (0.7 + 0.4 * c), glow(), 0.24)
    ctx.Fx.SpawnBurst(muz, 0.42, glow(), 0.14)

    const waveDmg = baseDmg * 0.85 * shockMul
    lastShot = { baseTunnelW, tunnelW, effTunnelW, targetCell, transverseDmg: waveDmg, transverseCount: 0, transversePts: [], endBlast: false, exitDist: dExit }

    if (d0 == null) {
      ctx.KickPitch(1.8 * c)
      ctx.Shake(0.22 * c)
      ctx.Sfx.Play('cutter_loop', { gain: 0.45 })
      return
    }

    // 1. 直线贯穿隧道（0.25 米楼每 0.85 米采样；大体素按格子尺寸同步步长）
    const step = cs > 1.01 ? min(0.85 * cs, max(0.85, tunnelR * 1.15 * 1.25)) : 0.85
    let sampleD = max(0.5, d0)
    let totalGone = 0
    const tunnelDmg = baseDmg
    let idx = 0
    while (sampleD <= dExit + 0.1 && idx < 64) {
      idx++
      const pt = along(ctx.origin, ctx.dir, sampleD)
      totalGone += ctx.Damage(pt.x, pt.y, pt.z, tunnelR * 1.15, tunnelDmg, pow, {
        noFalloff: true, maxCells: 48, noScatter: idx % 2 === 0, deferSettle: true, hitX: pt.x, hitY: pt.y, hitZ: pt.z,
      })
      if (idx % 3 === 1) ctx.Fx.SpawnBurst(pt, tunnelR * 0.85, glow(), 0.16)
      sampleD += step
    }

    // 2. 贯通线上每 4 米触发一次横切冲击波（波宽 3.2 米；自入墙 1.5 米起步每 4 米采样，保证常见 6–10 米楼体也有多次横切）
    const [right, up] = perpAxes(ctx.dir)
    const stations: number[] = []
    const spanLen = dExit - d0
    if (spanLen >= 0.4) {
      let sd = d0 + min(1.5, spanLen * 0.5)
      while (sd <= dExit + 0.1 && stations.length < 15) {
        stations.push(sd)
        sd += 4.0
      }
    }
    const latOff = max(0.75 * cs, sliceHalf - waveR * 0.55)
    for (const stD of stations) {
      const sp = along(ctx.origin, ctx.dir, stD)
      lastShot.transverseCount++
      lastShot.transversePts.push(sp)
      ctx.Fx.SpawnBeam(sub(sp, mul(right, sliceHalf)), add(sp, mul(right, sliceHalf)), 0.11, glow(), 0.28)
      ctx.Fx.SpawnRing(v(sp.x, max(0.15, sp.y), sp.z), sliceHalf, glow(), 0.26)
      for (const signX of [-1, 0, 1]) {
        const wp = add(sp, mul(right, signX * latOff))
        totalGone += ctx.Damage(wp.x, wp.y, wp.z, waveR, waveDmg, pow, {
          maxCells: 55, noScatter: signX !== 0, deferSettle: true, hitX: wp.x, hitY: wp.y, hitZ: wp.z,
        })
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
