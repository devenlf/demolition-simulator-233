// #6 巨型铁球链枷 flail（60 层 Boss 解锁）≈ 原版 1c2e7b6 scripts/Game/Arsenal/flail.lua（291 行，行号指它；61db908 / 7956a10 截断上限按铁球半径 × 当层穿透比（ctx.HpScale），e8fc2ac 大体素楼按格径放大铁球 / 弧线）。
// 按住甩 2.5 米铁球沿弧线横扫（tool.hold：挥到位打一次 charge = 1，松手收回再打一次 charge = -1），沿水平弧线 4 点各打一球；
// Lv10 球径 3 米、Lv20 双球（上方 1.4 米第二球 × 0.65）、Lv30 收回时冲击波（半径 × 1.45、伤害 × 0.9 × 冲击倍率）。
// 甩球残影挂在 ctx.Fx.Root()（0.3 秒、每秒自转 420°）。原版铁球发光带 Mat.Glow(1.00, 0.10, 0.08, 1.7) 把发光倍率当透明度传了（PLAN 第 6 节）：
// 233 按不透明自发光（fx-root opaqueMatGlow）。
import type { ArsenalWeapon } from '../tower-arsenal'
import { ModelNode, node, part } from '../../art/meshkit'
import { color } from '../../art/mat-spec'
import { ArsenalCtx, add, along, critFactor, mul, perpAxes, sub, targetCellInfo, v } from './util'
import { ArsenalFxRoot, opaqueMatGlow } from './fx-root'

const max = Math.max, min = Math.min, sin = Math.sin, pi = Math.PI, floor = Math.floor

export function installFlail(W: ArsenalWeapon): void {
  let forwardSweeps = 0
  let returnSweeps = 0
  let shockwaveCount = 0
  let ghostNode: ModelNode | null = null
  let ghostRoot: ArsenalFxRoot | null = null
  let ghostT = 0.0
  let lastHpScale = 1.0
  let lastMainCap = 200
  let lastTargetCell = 0.25
  let lastBallR = 2.5
  const glow = () => W.colors!.glow

  // 第 71–79 行
  const mats = () => ({ iron: color(0.11, 0.12, 0.14, 0.34, 0.88), glow: opaqueMatGlow('flail.ball', 1.00, 0.10, 0.08) })

  function removeGhost() {
    if (ghostNode && ghostRoot) ghostRoot.remove(ghostNode)
    ghostNode = null
    ghostRoot = null
  }

  // 第 81–116 行
  function spawnGhostArc(ctx: ArsenalCtx, phase: number, ballR: number, twin: boolean) {
    const root = ctx.Fx.Root()
    if (!root) return
    removeGhost()
    const m = mats()
    const n = node('FlailArcBall')
    const count = twin ? 2 : 1
    for (let b = 1; b <= count; b++) {
      const s = ballR * 0.42
      const sub0 = part(n, 'Sphere', b === 2 ? [0, 0.85, 0] : [0, 0, 0], [s, s, s], m.iron)
      sub0.name = 'Ball' + b
      sub0.castShadows = false
      const band = part(sub0, 'Cylinder', [0, 0, 0], [1.06, 0.22, 1.06], m.glow)
      band.name = 'GlowBand'
      band.castShadows = false
    }
    const [right] = perpAxes(ctx.dir)
    const signDir = (phase ?? 1.0) >= 0 ? -1 : 1
    const p = add(along(ctx.origin, ctx.dir, 4.2), mul(right, signDir * 1.4))
    n.position = [p.x, p.y, p.z]
    root.add(n)
    ghostNode = n
    ghostRoot = root
    ghostT = 0.30
  }

  // 第 122–131 行
  W.Swing = (ctx: ArsenalCtx, phase?: number) => {
    ctx.Sfx.Play('whoosh', { gain: 0.82 })
    const muz = ctx.muzzle ?? along(ctx.origin, ctx.dir, 0.5)
    const [right] = perpAxes(ctx.dir)
    const dirSign = (phase ?? 1.0) >= 0 ? 1 : -1
    const pL = sub(along(ctx.origin, ctx.dir, 3.8), mul(right, 2.2 * dirSign))
    const pR = add(along(ctx.origin, ctx.dir, 3.8), mul(right, 2.2 * dirSign))
    ctx.Fx.SpawnBeam(muz, pL, 0.055, glow(), 0.16)
    ctx.Fx.SpawnBeam(pL, pR, 0.09, glow(), 0.18)
  }

  // 第 137–239 行
  W.Fire = (ctx: ArsenalCtx, charge?: number) => {
    const isReturn = (charge ?? 1.0) < 0
    const lv = ctx.level ?? ctx.lv ?? 1
    const b: any = ctx.boost ?? {}
    const rMul = b.radius ?? 1.0
    const shockMul = b.shockMul ?? 1.0
    const [critMul, isCrit] = critFactor(ctx)
    const dmg = W.tool.damage * (b.dmg ?? 1.0) * critMul
    const ballR = (lv >= 10 ? 3.0 : W.tool.radius) * rMul
    const pow = b.power ?? W.tool.power
    const [right, up] = perpAxes(ctx.dir)
    const twin = lv >= 20

    const range = W.tool.range * (b.range ?? 1.0)
    const hit = ctx.Raycast(ctx.origin, ctx.dir, range)
    const fwdDist = hit ? max(1.8, min(range, hit.dist! + 0.6)) : min(range, 4.4)
    const center = along(ctx.origin, ctx.dir, fwdDist)
    const [targetCell, cs] = targetCellInfo(ctx, hit, center, ballR + 2.5)
    const arcScale = cs > 1.01 ? min(2.0, 1.0 + 0.35 * (cs - 1.0)) : 1.0
    const effBallR = cs > 1.01 ? max(ballR * arcScale, 2.0 * targetCell) : ballR
    const effArcScale = effBallR / max(0.01, ballR)
    lastTargetCell = targetCell
    lastBallR = effBallR

    spawnGhostArc(ctx, isReturn ? -1.0 : 1.0, effBallR, twin)
    const muz = ctx.muzzle ?? along(ctx.origin, ctx.dir, 0.5)
    // 原版第 154 行 W.colors.iron 不存在，恒用 { 0.45, 0.48, 0.52 }
    ctx.Fx.SpawnBeam(muz, center, 0.055, (W.colors as any).iron ?? [0.45, 0.48, 0.52], 0.18)

    let totalGone = 0
    const dirSign = isReturn ? -1 : 1
    // 第 168–178 行：截断上限按铁球半径缩放并结合当层有效穿透比（ctx.HpScale），守住单帧结算预算又恢复楼层衰减与升级成长
    const hpScale = (ctx.HpScale && ctx.HpScale()) || 1.0
    const effRatio = dmg / max(1e-6, 6.0 * hpScale)
    const penFactor = effRatio / (effRatio + 1.20)
    const rScale = max(0.55, (ballR / W.tool.radius) ** 1.5)
    const mainCap = min(280, max(24, floor(200 * rScale * penFactor + 0.5)))
    const twinCap = min(180, max(16, floor(130 * rScale * penFactor + 0.5)))
    const ringCap = min(480, max(48, floor(380 * rScale * penFactor + 0.5)))
    lastHpScale = hpScale
    lastMainCap = mainCap
    // 沿水平弧线 4 点扫过整面墙
    for (let s = 0; s <= 3; s++) {
      const u = s / 3.0
      const lat = (1.0 - 2.0 * u) * 2.2 * effArcScale * dirSign
      const arcFwd = sin(u * pi) * 0.9 * effArcScale
      const pt = add(add(center, mul(right, lat)), mul(ctx.dir, arcFwd))
      ctx.Fx.SpawnBurst(pt, effBallR * 0.45, glow(), 0.18)
      totalGone += ctx.Damage(pt.x, pt.y, pt.z, effBallR, dmg, pow, { maxCells: mainCap, noScatter: s % 2 === 1, deferSettle: true, hitX: pt.x, hitY: pt.y, hitZ: pt.z })
      if (twin) {
        const pt2 = sub(add(pt, mul(up, 1.4 * effArcScale)), mul(right, 0.4 * dirSign))
        ctx.Fx.SpawnBurst(pt2, effBallR * 0.38, glow(), 0.16)
        totalGone += ctx.Damage(pt2.x, pt2.y, pt2.z, effBallR * 0.85, dmg * 0.65, pow, { maxCells: twinCap, noScatter: true, deferSettle: true, hitX: pt2.x, hitY: pt2.y, hitZ: pt2.z })
      }
    }

    if (isReturn) {
      returnSweeps++
      if (lv >= 30) {
        shockwaveCount++
        const ringR = effBallR * 1.45
        ctx.Fx.SpawnRing(v(center.x, max(0.18, center.y), center.z), ringR, glow(), 0.28)
        ctx.Fx.SpawnBurst(center, ringR * 0.6, glow(), 0.22)
        totalGone += ctx.Damage(center.x, center.y, center.z, ringR, dmg * 0.90 * shockMul, pow, { isExplosion: true, maxCells: ringCap, deferSettle: true, hitX: center.x, hitY: center.y, hitZ: center.z })
        ctx.Shake(0.46)
        ctx.Hitstop(0.05)
        ctx.Sfx.Play('explosion', { gain: 0.62 })
      } else {
        ctx.Shake(0.32)
        ctx.Hitstop(0.04)
        ctx.Sfx.Play('impact_concrete', { gain: 0.72 })
      }
    } else {
      forwardSweeps++
      ctx.Shake(0.32)
      ctx.Hitstop(0.04)
      ctx.Sfx.Play('impact_concrete', { gain: 0.72 })
    }

    if (totalGone > 0) {
      ctx.Fx.SpawnDebrisBurst(center, 6, 'concrete', true, 6.5)
      if (isCrit) ctx.Float(add(center, v(0, 0.6, 0)), '暴击！', null, 24)
    }
    ctx.Settle(null, 2600)
  }

  // 第 241–250 行（ghostNode:Yaw(dt × 420)：绕自身 Y 轴累加）
  W.Update = (dt: number) => {
    if (ghostNode) {
      ghostT -= dt
      ghostNode.rotation = [ghostNode.rotation[0], ghostNode.rotation[1] + dt * 420, ghostNode.rotation[2]]
      if (ghostRoot) ghostRoot.dirty = true
      if (ghostT <= 0) removeGhost()
    }
  }

  W.HasActive = () => ghostNode != null

  // 第 256–262 行：按住中切枪的轻量收回
  W.Release = () => {
    removeGhost()
    ghostT = 0.0
  }

  W.Clear = () => {
    removeGhost()
    ghostT = 0.0
    forwardSweeps = 0
    returnSweeps = 0
    shockwaveCount = 0
    lastHpScale = 1.0
    lastMainCap = 200
    lastTargetCell = 0.25
    lastBallR = 2.5
  }

  W._DebugState = () => ({
    forwardSweeps, returnSweeps, shockwaves: shockwaveCount, ghost: ghostNode != null,
    hpScale: lastHpScale, mainCap: lastMainCap, targetCell: lastTargetCell, ballR: lastBallR,
  })
}
