// #10 地震打桩机 quake_piler（100 层 Boss 解锁）≈ 原版 1c2e7b6 scripts/Game/Arsenal/quake_piler.lua（323 行，行号指它）。
// 砸地地震波专打半径 10 米内底层承重格（承重 ×3，上面压着 ≥4 格才算承重），靠抽底让楼自重塌方；
// Lv10 半径 14 米、Lv20 冷却 2.5 秒（tool.cooldown 跟着改）、Lv30 落地后 0.55 / 1.10 秒两次余震（半径 × 0.85 / 0.75、伤害 × 0.72 / 0.65）。
// 1c2e7b6 起（61db908 / 7956a10 / e8fc2ac）：震波落地高度按目标楼最低实心层找（地面楼 oy = 0、底层被抽空的悬空残留、hotel3 架空塔楼 oy = 14 米），
// 承重带 = 从球内最低实心层往上 max(3.5, 4 格) 米（ctx.Damage 的 groundBandHeight + clampToGroundBand，原来的 cellDamageFn 去掉），
// 半径至少 2.5 格；每次最多格数按震波半径 × 当层穿透比（ctx.HpScale）缩放（80–1400）；余震重新找落地高度。
import type { ArsenalWeapon } from '../tower-arsenal'
import type { Wall } from '../../wall'
import { ArsenalCtx, V3, add, critFactor, v } from './util'

const sqrt = Math.sqrt, max = Math.max, min = Math.min, floor = Math.floor, abs = Math.abs

interface Aftershock { pos: V3; radius: number; dmg: number; power: number; delay: number; targetCell: number }

/**
 * 第 75–151 行：(gx, gz) 附近最低实心层的世界底面高度 → [底面 y | null, 格子]。先查落点 max(2.5, 3 格) 内的柱子，没有再扩到震波圆域；
 * 给了 hitY 时不看比 hitY - searchR 还低的层（免得被远处角落的残渣锁死高度），都没找到再放开；还没有就全楼最低的实心层。
 */
function lowestSolidBaseY(w: Wall | null | undefined, gx: number, gz: number, searchR: number | null | undefined, hitY: number | null | undefined): [number | null, number] {
  if (!w || !w.hp || (w.solid || 0) <= 0 || !w.nx || !w.ny || !w.nz || !w.cell) return [null, 0.25]
  const cell = w.cell
  const hp = w.hp, nx = w.nx, ny = w.ny
  const maxYIdx = ny - 1
  let minYIdx = 0
  if (hitY != null && searchR != null) minYIdx = max(0, floor((hitY - searchR - w.oy) / cell))
  const scanCircle = (rad: number): number | null => {
    const rSq = rad * rad
    const x0 = max(floor((gx - w.ox - rad) / cell), 0)
    const x1 = min(floor((gx - w.ox + rad) / cell), nx - 1)
    const z0 = max(floor((gz - w.oz - rad) / cell), 0)
    const z1 = min(floor((gz - w.oz + rad) / cell), w.nz - 1)
    let bestIy: number | null = null
    if (x0 <= x1 && z0 <= z1) {
      for (let z = z0; z <= z1; z++) {
        const cz = w.oz + (z + 0.5) * cell - gz
        const dzSq = cz * cz
        if (dzSq <= rSq) {
          const zBase = nx * ny * z
          for (let x = x0; x <= x1; x++) {
            const cx = w.ox + (x + 0.5) * cell - gx
            if (cx * cx + dzSq <= rSq) {
              const colBase = zBase + x
              for (let y = minYIdx; y <= maxYIdx; y++) {
                if (hp[colBase + nx * y] > 0) {
                  if (bestIy == null || y < bestIy) bestIy = y
                  break
                }
              }
            }
          }
        }
      }
    }
    return bestIy
  }
  const rFull = searchR ?? 10.0
  const coreR = min(rFull, max(2.5, 3.0 * cell))
  let minIy = scanCircle(coreR) ?? scanCircle(rFull)
  if (minIy == null && minYIdx > 0) {
    minYIdx = 0
    minIy = scanCircle(rFull)
  }
  if (minIy == null) {
    for (let y = 0; y < ny && minIy == null; y++) {
      for (let z = 0; z < w.nz && minIy == null; z++) {
        const base = nx * (y + ny * z)
        for (let x = 0; x < nx; x++) {
          if (hp[base + x] > 0) { minIy = y; break }
        }
      }
    }
  }
  if (minIy == null) return [null, cell]
  return [(w.oy ?? 0.0) + minIy * cell, cell]
}

/** 第 153–189 行：震波落地基准高度 → [底面 y, 目标格子]（命中的楼优先；否则 searchR 内各楼按离脚下地面的远近挑，比脚下还低 0.5 米以上的加罚 8） */
function findQuakeAnchor(ctx: ArsenalCtx, hit: { y: number; wall?: Wall | null } | null, gx: number, gz: number, searchR: number): [number, number] {
  const hitY = hit ? hit.y : null
  const hw = hit ? hit.wall : null
  if (hw && !hw.protected && (hw.solid || 0) > 0) {
    const [bY, c] = lowestSolidBaseY(hw, gx, gz, searchR, hitY)
    if (bY != null) return [bY, c || 0.25]
  }
  const walls = ctx && ctx.Walls ? ctx.Walls() : null
  const refFloorY = max(0.0, ((ctx && ctx.origin ? ctx.origin.y : null) ?? 1.62) - 1.62)
  let bestBaseY: number | null = null, bestCell = 0.25, bestScore = 1e18
  if (walls) {
    const r = searchR ?? 10.0
    for (const w of walls) {
      if (w && !w.protected && (w.solid || 0) > 0) {
        const [wx0, , wz0, wx1, , wz1] = w.bounds()
        if (gx + r >= wx0 && gx - r <= wx1 && gz + r >= wz0 && gz - r <= wz1) {
          const [bY, c] = lowestSolidBaseY(w, gx, gz, r, hitY)
          if (bY != null) {
            const score = abs(bY - refFloorY) + ((bY + 0.5 < refFloorY) ? 8.0 : 0.0)
            if (score < bestScore) {
              bestScore = score
              bestBaseY = bY
              bestCell = c || 0.25
            }
          }
        }
      }
    }
  }
  if (bestBaseY != null) return [bestBaseY, bestCell]
  if (hitY != null) return [max(0.0, hitY - 0.5), 0.25]
  return [refFloorY, 0.25]
}

export function installQuakePiler(W: ArsenalWeapon): void {
  let aftershocks: Aftershock[] = []
  let lastHpScale = 1.0
  let lastCellCap = 420
  let lastQuake: any = { baseRadius: 10.0, radius: 10.0, cooldown: 4.0, aftershocksTriggered: 0, mainGone: 0, hpScale: 1.0, cellCap: 420 }
  const glow = () => W.colors!.glow

  // 第 191–222 行 → [打碎格数, 震波高度]
  function castQuakeWave(ctx: ArsenalCtx, gp: V3, radius: number, dmg: number, pow: number, maxCells: number | null, targetCell: number | null): [number, number] {
    const cell = max(0.25, targetCell ?? 0.25)
    const GROUND_H = max(3.5, 4.0 * cell) // 0.25 / 0.5 米楼维持底部 3.5 米；1 米大体素保证 4 格高承重带
    const effRadius = max(radius, 2.5 * cell)
    // 截断上限按震波半径与当层有效穿透比缩放（ctx.HpScale），守住单帧结算预算（≤1400 ≪ 3000）又恢复楼层衰减与升级成长
    const hpScale = (ctx.HpScale && ctx.HpScale()) || 1.0
    const effRatio = dmg / max(1e-6, 6.0 * hpScale)
    const penFactor = effRatio / (effRatio + 1.20)
    const rScale = max(0.55, (effRadius / W.tool.radius) ** 1.5)
    const cellCap = min(1400, max(80, floor((maxCells ?? 420) * 1.90 * rScale * penFactor + 0.5)))
    lastHpScale = hpScale
    lastCellCap = cellCap
    const baseY = max(0.0, (gp ? gp.y : 0.2) - 0.2)
    const waveY = baseY + max(0.9, 0.5 * cell)
    ctx.Fx.SpawnRing(v(gp.x, baseY + 0.18, gp.z), effRadius * 0.45, glow(), 0.26)
    ctx.Fx.SpawnRing(v(gp.x, baseY + 0.15, gp.z), effRadius * 0.92, glow(), 0.34)
    ctx.Fx.SpawnBurst(v(gp.x, baseY + 0.35, gp.z), 1.6, glow(), 0.22)
    ctx.Fx.SpawnDebrisBurst(v(gp.x, baseY + 0.40, gp.z), 7, 'concrete', true, 7.2)
    const gone = ctx.Damage(gp.x, waveY, gp.z, effRadius, dmg, pow, {
      ignoreLoad: true,
      loadBearingMul: 3.0,
      minLoadCells: 4,
      groundBandHeight: GROUND_H,
      clampToGroundBand: true,
      maxCells: cellCap,
      deferSettle: true,
      hitX: gp.x, hitY: baseY + 0.6, hitZ: gp.z,
    })
    ctx.Settle(null, 2600)
    return [gone, waveY]
  }

  // 第 224–226 行
  W.SyncStats = (lv: number) => { W.tool.cooldown = (lv ?? 1) >= 20 ? 2.5 : 4.0 }

  W.Swing = (ctx: ArsenalCtx) => { ctx.Sfx.Play('whoosh', { gain: 0.80 }) }

  // 第 236–286 行
  W.Fire = (ctx: ArsenalCtx) => {
    const lv = ctx.level ?? ctx.lv ?? 1
    W.SyncStats!(lv)
    const b: any = ctx.boost ?? {}
    const rMul = b.radius ?? 1.0
    const shockMul = b.shockMul ?? 1.0
    const [critMul, isCrit] = critFactor(ctx)
    const dmg = W.tool.damage * (b.dmg ?? 1.0) * shockMul * critMul
    const baseR = lv >= 10 ? 14.0 : W.tool.radius
    const quakeR = baseR * rMul
    const pow = b.power ?? W.tool.power

    let hx = ctx.dir.x, hz = ctx.dir.z
    const hLen = sqrt(hx * hx + hz * hz)
    if (hLen > 1e-4) { hx = hx / hLen; hz = hz / hLen } else { hx = 0; hz = 1 }

    // 原版第 253 行：射程不乘范围加成
    const hit = ctx.Raycast(ctx.origin, ctx.dir, W.tool.range)
    const gx = hit ? hit.x : (ctx.origin.x + hx * 2.6)
    const gz = hit ? hit.z : (ctx.origin.z + hz * 2.6)
    const [baseY, targetCell] = findQuakeAnchor(ctx, hit, gx, gz, quakeR)
    const gp = v(gx, baseY + 0.2, gz)

    const [gone, waveY] = castQuakeWave(ctx, gp, quakeR, dmg, pow, 420, targetCell)
    lastQuake = {
      baseRadius: baseR, radius: quakeR, cooldown: W.tool.cooldown, aftershocksTriggered: 0, mainGone: gone,
      hpScale: lastHpScale, cellCap: lastCellCap, waveY, targetCell,
    }
    if (gone > 0 && isCrit) ctx.Float(add(gp, v(0, 1.0, 0)), '暴击！', null, 24)

    aftershocks = []
    if (lv >= 30) {
      aftershocks.push({ pos: gp, radius: quakeR * 0.85, dmg: dmg * 0.72, power: pow, delay: 0.55, targetCell })
      aftershocks.push({ pos: gp, radius: quakeR * 0.75, dmg: dmg * 0.65, power: pow, delay: 1.10, targetCell })
    }
    ctx.Shake(0.48)
    ctx.Hitstop(0.05)
    ctx.Sfx.Play('explosion', { gain: 0.72 })
    ctx.Sfx.Play('rubble_fall', { gain: 0.62 })
  }

  // 第 288–306 行（余震重新找落地高度）
  W.Update = (dt: number, ctx: ArsenalCtx) => {
    W.SyncStats!(ctx.level ?? ctx.lv ?? 1)
    let i = 0
    while (i < aftershocks.length) {
      const a = aftershocks[i]
      a.delay -= dt
      if (a.delay <= 0) {
        aftershocks.splice(i, 1)
        lastQuake.aftershocksTriggered++
        const [newBaseY, newCell] = findQuakeAnchor(ctx, null, a.pos.x, a.pos.z, a.radius)
        const ap = v(a.pos.x, newBaseY + 0.2, a.pos.z)
        castQuakeWave(ctx, ap, a.radius, a.dmg, a.power, 240, max(a.targetCell ?? 0.25, newCell))
        ctx.Shake(0.32)
        ctx.Sfx.Play('rubble_fall', { gain: 0.55 })
      } else {
        i++
      }
    }
  }

  W.HasActive = () => aftershocks.length > 0

  W.Clear = () => {
    aftershocks = []
    lastHpScale = 1.0
    lastCellCap = 420
    lastQuake = { baseRadius: 10.0, radius: 10.0, cooldown: 4.0, aftershocksTriggered: 0, mainGone: 0, hpScale: 1.0, cellCap: 420 }
  }

  W._DebugState = () => lastQuake
}
