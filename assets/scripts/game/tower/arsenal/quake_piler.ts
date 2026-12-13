// #10 地震打桩机 quake_piler（100 层 Boss 解锁）≈ 原版 2bf27d7 scripts/Game/Arsenal/quake_piler.lua（181 行，行号指它）。
// 砸地地震波专打 10 米内底层（3.5 米以下）承重格（承重 ×3，上面压着 ≥4 格才算承重），靠抽底让楼自重塌方；
// Lv10 半径 14 米、Lv20 冷却 2.5 秒（tool.cooldown 跟着改）、Lv30 落地后 0.55 / 1.10 秒两次余震（半径 × 0.85 / 0.75、伤害 × 0.72 / 0.65、每次最多 240 格）。
import type { ArsenalWeapon } from '../tower-arsenal'
import { ArsenalCtx, V3, add, critFactor, v } from './util'

const sqrt = Math.sqrt

interface Aftershock { pos: V3; radius: number; dmg: number; power: number; delay: number }

export function installQuakePiler(W: ArsenalWeapon): void {
  let aftershocks: Aftershock[] = []
  let lastQuake = { baseRadius: 10.0, radius: 10.0, cooldown: 4.0, aftershocksTriggered: 0, mainGone: 0 }
  const glow = () => W.colors!.glow

  // 第 64–89 行
  function castQuakeWave(ctx: ArsenalCtx, gp: V3, radius: number, dmg: number, pow: number, maxCells: number | null): number {
    const GROUND_H = 3.5 // 底层承重波限定在底部 3.5 米
    ctx.Fx.SpawnRing(v(gp.x, 0.18, gp.z), radius * 0.45, glow(), 0.26)
    ctx.Fx.SpawnRing(v(gp.x, 0.15, gp.z), radius * 0.92, glow(), 0.34)
    ctx.Fx.SpawnBurst(v(gp.x, 0.35, gp.z), 1.6, glow(), 0.22)
    ctx.Fx.SpawnDebrisBurst(v(gp.x, 0.40, gp.z), 7, 'concrete', true, 7.2)
    const gone = ctx.Damage(gp.x, 0.9, gp.z, radius, dmg, pow, {
      ignoreLoad: true,
      loadBearingMul: 3.0,
      minLoadCells: 4,
      maxGroundHeight: GROUND_H,
      maxCells: maxCells ?? 420,
      deferSettle: true,
      hitX: gp.x, hitY: 0.6, hitZ: gp.z,
      // 专打底层 3.5 米，更高楼层交给抽底后的自重塌方
      cellDamageFn: (w: any, _x: number, iy: number, _z: number, _m: string, _above: number, curDmg: number) => (iy * (w.cell ?? 0.25) > GROUND_H ? 0.0 : curDmg),
    })
    ctx.Settle(null, 2600)
    return gone
  }

  // 第 91–93 行
  W.SyncStats = (lv: number) => { W.tool.cooldown = (lv ?? 1) >= 20 ? 2.5 : 4.0 }

  W.Swing = (ctx: ArsenalCtx) => { ctx.Sfx.Play('whoosh', { gain: 0.80 }) }

  // 第 103–148 行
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

    // 原版第 120 行：射程不乘范围加成
    const hit = ctx.Raycast(ctx.origin, ctx.dir, W.tool.range)
    const gx = hit ? hit.x : (ctx.origin.x + hx * 2.6)
    const gz = hit ? hit.z : (ctx.origin.z + hz * 2.6)
    const gp = v(gx, 0.2, gz)

    const gone = castQuakeWave(ctx, gp, quakeR, dmg, pow, 420)
    lastQuake = { baseRadius: baseR, radius: quakeR, cooldown: W.tool.cooldown, aftershocksTriggered: 0, mainGone: gone }
    if (gone > 0 && isCrit) ctx.Float(add(gp, v(0, 1.0, 0)), '暴击！', null, 24)

    aftershocks = []
    if (lv >= 30) {
      aftershocks.push({ pos: gp, radius: quakeR * 0.85, dmg: dmg * 0.72, power: pow, delay: 0.55 })
      aftershocks.push({ pos: gp, radius: quakeR * 0.75, dmg: dmg * 0.65, power: pow, delay: 1.10 })
    }
    ctx.Shake(0.48)
    ctx.Hitstop(0.05)
    ctx.Sfx.Play('explosion', { gain: 0.72 })
    ctx.Sfx.Play('rubble_fall', { gain: 0.62 })
  }

  // 第 150–166 行
  W.Update = (dt: number, ctx: ArsenalCtx) => {
    W.SyncStats!(ctx.level ?? ctx.lv ?? 1)
    let i = 0
    while (i < aftershocks.length) {
      const a = aftershocks[i]
      a.delay -= dt
      if (a.delay <= 0) {
        aftershocks.splice(i, 1)
        lastQuake.aftershocksTriggered++
        castQuakeWave(ctx, a.pos, a.radius, a.dmg, a.power, 240)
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
    lastQuake = { baseRadius: 10.0, radius: 10.0, cooldown: 4.0, aftershocksTriggered: 0, mainGone: 0 }
  }

  W._DebugState = () => lastQuake
}
