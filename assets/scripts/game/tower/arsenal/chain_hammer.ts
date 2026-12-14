// #3 雷霆链锤 chain_hammer（30 层 Boss 解锁）≈ 原版 1c2e7b6 scripts/Game/Arsenal/chain_hammer.lua（187 行，行号指它；e8fc2ac 起大体素楼按格径放大坑 / 跳跃 / 落雷）。
// 10 米甩链砸墙，引爆 6 米内 4 处实心格电弧各炸 1 米坑；Lv10 跳 6 次、Lv20 每 5 击落雷（3 米）、Lv30 跳跃不衰减。
// 数据字段（名字、tool、levels、colors、viewSpec）从导出数据来（game/data/tower-arsenal.ts），这里只挂函数（install 到注册表的模块对象上）。
import type { ArsenalWeapon } from '../tower-arsenal'
import { ArsenalCtx, V3, add, along, critFactor, targetCellInfo, v } from './util'

const max = Math.max, min = Math.min

export function installChainHammer(W: ArsenalWeapon): void {
  let hitCount = 0
  let lastShot: { jumps: number; jumpDmgs: number[]; thunder: boolean; hit: boolean; targetCell?: number; pitR?: number } = { jumps: 0, jumpDmgs: [], thunder: false, hit: false }
  const glow = () => W.colors!.glow

  // 第 66–70 行
  W.Swing = (ctx: ArsenalCtx) => {
    ctx.Sfx.Play('whoosh', { gain: 0.65 })
    const muz = ctx.muzzle ?? along(ctx.origin, ctx.dir, 0.45)
    ctx.Fx.SpawnBeam(muz, along(ctx.origin, ctx.dir, 2.4), 0.04, glow(), 0.08)
  }

  // 第 72–173 行
  W.Fire = (ctx: ArsenalCtx) => {
    const lv = ctx.level ?? ctx.lv ?? 1
    const b: any = ctx.boost ?? {}
    const rMul = b.radius ?? 1.0
    const shockMul = b.shockMul ?? 1.0
    const range = W.tool.range * (b.range ?? 1.0)
    const [critMul, isCrit] = critFactor(ctx)
    const baseDmg = W.tool.damage * (b.dmg ?? 1.0) * critMul
    const pow = b.power ?? W.tool.power

    const hit = ctx.Raycast(ctx.origin, ctx.dir, range)
    let hp: V3 | null = hit ? v(hit.x, hit.y, hit.z) : null
    const tip = along(ctx.origin, ctx.dir, range)
    let [targetCell, cs] = targetCellInfo(ctx, hit, hp ?? tip, 2.5)
    if (!hp) {
      const nearR = max(1.25, 2.0 * targetCell)
      const near = ctx.FindSolidCells(tip.x, tip.y, tip.z, nearR, 1, 0.1)
      if (near.length > 0) {
        hp = near[0].pos
        ;[targetCell, cs] = targetCellInfo(ctx, null, hp, 2.5)
      }
    }

    // 第 97–100 行：0.25 米楼照旧；大体素楼坑 / 跳跃搜寻 / 间距 / 落雷按格径保底放大
    const pitR = cs > 1.01 ? max(W.tool.radius * rMul * min(2.8, cs), 1.8 * targetCell) : (W.tool.radius * rMul)
    const jumpSearchR = 6.0 * (cs > 1.01 ? min(2.0, 1.0 + 0.5 * (cs - 1.0)) : 1.0)
    const minSep = max(1.1, 1.5 * targetCell)
    const thunderR = cs > 1.01 ? max(3.0 * rMul * min(2.2, 1.0 + 0.4 * (cs - 1.0)), 2.5 * targetCell) : (3.0 * rMul)

    lastShot = { jumps: 0, jumpDmgs: [], thunder: false, hit: hp != null, targetCell, pitR }
    const muz = ctx.muzzle ?? along(ctx.origin, ctx.dir, 0.5)
    if (!hp) {
      const farPt = tip
      ctx.Fx.SpawnBeam(muz, farPt, 0.045, glow(), 0.12)
      ctx.Fx.SpawnArcChain(muz, farPt, glow(), 4, 0.24, 0.14)
      return
    }

    ctx.Fx.SpawnBeam(muz, hp, 0.052, glow(), 0.15)
    ctx.Fx.SpawnBurst(hp, 0.95 * rMul, glow(), 0.16)
    ctx.Fx.SpawnDebrisBurst(hp, 4, 'concrete', true, 5.2)

    const gone = ctx.Damage(hp.x, hp.y, hp.z, pitR, baseDmg, pow, { maxCells: 80, deferSettle: true, hitX: hp.x, hitY: hp.y, hitZ: hp.z })
    if (isCrit && gone > 0) ctx.Float(add(hp, v(0, 0.55, 0)), '暴击！', null, 24)

    // 6 米内搜寻 4 处（Lv10：6 处）实心格跳跃电弧，各炸 1 米坑（大体素楼按格子尺度保底放大）
    const jumpCount = lv >= 10 ? 6 : 4
    const targets = ctx.FindSolidCells(hp.x, hp.y, hp.z, jumpSearchR, jumpCount, minSep, hp)
    let prevPt = hp
    for (let i = 1; i <= min(jumpCount, targets.length); i++) {
      const t = targets[i - 1]
      const tp = t.pos ?? v(t.x, t.y, t.z)
      const decay = lv >= 30 ? 1.0 : 0.82 ** i
      const jDmg = baseDmg * decay
      lastShot.jumps++
      lastShot.jumpDmgs[i - 1] = jDmg
      ctx.Fx.SpawnArcChain(prevPt, tp, glow(), 3, 0.28, 0.20)
      ctx.Fx.SpawnBurst(tp, 0.72 * rMul, glow(), 0.14)
      ctx.Damage(tp.x, tp.y, tp.z, pitR, jDmg, pow, { maxCells: 65, noScatter: i % 2 === 0, deferSettle: true, hitX: tp.x, hitY: tp.y, hitZ: tp.z })
      prevPt = tp
    }

    // Lv20：每 5 击在命中共振点落下 3 米苍穹落雷
    hitCount++
    if (lv >= 20 && hitCount % 5 === 0) {
      lastShot.thunder = true
      const skyTop = add(hp, v(0, 14.0, 0))
      ctx.Fx.SpawnBeam(skyTop, hp, 0.16, glow(), 0.24)
      ctx.Fx.SpawnArcChain(skyTop, hp, glow(), 5, 0.45, 0.26)
      ctx.Fx.SpawnRing(v(hp.x, max(0.15, hp.y), hp.z), thunderR, glow(), 0.28)
      ctx.Fx.SpawnBurst(hp, 1.9 * rMul, glow(), 0.22)
      ctx.Fx.SpawnDebrisBurst(hp, 6, 'concrete', true, 7.5)
      ctx.Damage(hp.x, hp.y, hp.z, thunderR, baseDmg * 2.5 * shockMul, pow, { maxCells: 200, deferSettle: true, hitX: hp.x, hitY: hp.y, hitZ: hp.z })
      ctx.Float(add(hp, v(0, 0.9, 0)), '天雷轰顶！', null, 26)
      ctx.Shake(0.42)
      ctx.Hitstop(0.05)
      ctx.Sfx.Play('explosion', { gain: 0.65 })
    } else {
      ctx.Shake(0.24)
      ctx.Hitstop(0.032)
      ctx.Sfx.Play('impact_metal', { gain: 0.68 })
    }
    ctx.Settle(null, 2600)
  }

  W.Clear = () => {
    hitCount = 0
    lastShot = { jumps: 0, jumpDmgs: [], thunder: false, hit: false }
  }

  W._DebugState = () => ({ hitCount, lastShot })
}
