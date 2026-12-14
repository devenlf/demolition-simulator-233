// #5 集束爆破枪 cluster_gun（50 层 Boss 解锁）≈ 原版 1a36961 scripts/Game/Arsenal/cluster_gun.lua（6aeb039 起装弹 0.90s、每帧最多炸 6 颗、粘弹悬空重力下落重附、空爆点跳向最近实心格、大体素无衰减）。
// 粘性炸弹贴墙 1 秒后起爆，相邻 2 米内连环引爆，弹匣 6、打空装弹 0.9 秒（免耗材）；Lv10 弹匣 10、Lv20 引信 0.5 秒、Lv30 连爆范围 ×1.5。
// 场上最多 20 颗（多了先炸最老的），每帧最多炸 6 颗；粘弹模型挂在 ctx.Fx.Root()（233：ArsenalFxRoot 的 ModelNode）。
// 原版粘弹发光核 Mat.Glow(1.00, 0.22, 0.01, 1.55) 把发光倍率当透明度传了（PLAN 第 6 节）：233 按不透明自发光（fx-root opaqueMatGlow）。
import type { ArsenalWeapon } from '../tower-arsenal'
import type { Wall } from '../../wall'
import { ModelNode, node, part } from '../../art/meshkit'
import { color } from '../../art/mat-spec'
import { ArsenalCtx, V3, along, critFactor, targetCellInfo, v } from './util'
import { ArsenalFxRoot, opaqueMatGlow } from './fx-root'

const max = Math.max, min = Math.min, sin = Math.sin

/** 第 46–47 行 */
const MAX_BOMBS = 20
const RELOAD_SEC = 0.90

interface StickyBomb {
  node: ModelNode | null
  /** 挂在哪个根下（Clear 不带 ctx，靠它删节点） */
  root: ArsenalFxRoot | null
  pos: V3
  timer: number
  maxFuse: number
  dmg: number
  radius: number
  chainRadius: number
  power: number
  chained: boolean
  cs: number
  anchorWall: Wall | null
  anchorIx: number | null
  anchorIy: number | null
  anchorIz: number | null
  floorBaseY: number
  vy: number
}

export function installClusterGun(W: ArsenalWeapon): void {
  let bombs: StickyBomb[] = []
  let ammo = 6
  let maxAmmo = 6
  let reloadT = 0.0
  let detonateCount = 0
  let chainDetonations = 0
  let lastTargetCell = 0.25
  let lastRadius = 1.4
  let lastChainR = 2.0
  const glow = () => W.colors!.glow

  // 第 85–93 行（粘弹材质）
  const mats = () => ({
    shell: color(0.20, 0.34, 0.14, 0.40, 0.28),
    glow: opaqueMatGlow('cluster_gun.bomb', 1.00, 0.22, 0.01),
  })

  // 第 95–116 行
  function createBombNode(ctx: ArsenalCtx, pos: V3): ModelNode | null {
    const root = ctx.Fx.Root()
    if (!root) return null
    const m = mats()
    const n = node('StickyBomb', [pos.x, pos.y, pos.z])
    const shell = part(n, 'Sphere', [0, 0, 0], [0.22, 0.22, 0.22], m.shell)
    shell.name = 'Shell'
    shell.castShadows = false
    const core = part(n, 'Sphere', [0, 0.08, 0], [0.14, 0.14, 0.14], m.glow)
    core.name = 'Core'
    core.castShadows = false
    root.add(n)
    return n
  }

  // 第 118–157 行
  function detonateBomb(b: StickyBomb, ctx: ArsenalCtx) {
    if (b.node) {
      if (b.root) b.root.remove(b.node)
      b.node = null
    }
    detonateCount++
    if (b.chained) chainDetonations++
    let p = b.pos
    ctx.Fx.SpawnBurst(p, b.radius * 0.85, glow(), 0.20)
    ctx.Fx.SpawnRing(v(p.x, max(0.12, p.y), p.z), b.radius * 0.95, glow(), 0.22)
    ctx.Fx.SpawnDebrisBurst(p, 5, 'concrete', true, 6.2)
    const gone = ctx.Damage(p.x, p.y, p.z, b.radius, b.dmg, b.power, {
      isExplosion: true,
      noFalloff: (b.cs && b.cs > 1.01) || undefined,
      maxCells: 180,
      deferSettle: true,
      hitX: p.x, hitY: p.y, hitZ: p.z,
    })
    // 若首爆点已被先前集束弹轰空或塌净（gone==0），跳转最近残余实心结构起爆，避免集束连炸浪费在空弹坑中
    if (gone === 0 && ctx.FindSolidCells) {
      const hopR = max(b.radius * 1.85, 4.5)
      const near = ctx.FindSolidCells(p.x, p.y, p.z, hopR, 1, 0.1)
      if (near && near.length > 0 && near[0].pos) {
        const np = near[0].pos
        ctx.Fx.SpawnBeam(p, np, 0.045, glow(), 0.14)
        ctx.Fx.SpawnBurst(np, b.radius * 0.75, glow(), 0.18)
        p = np
        ctx.Damage(np.x, np.y, np.z, b.radius, b.dmg, b.power, {
          isExplosion: true,
          noFalloff: (b.cs && b.cs > 1.01) || undefined,
          maxCells: 180,
          deferSettle: true,
          hitX: np.x, hitY: np.y, hitZ: np.z,
        })
      }
    }
    ctx.Settle(null, 2600)
    ctx.Shake(0.26)
    ctx.Hitstop(0.03)
    ctx.Sfx.Play('explosion', { gain: 0.56 })
    // 连锁引爆相邻 2 米（Lv30：3 米）内其他未引爆粘性弹
    const crSq = b.chainRadius * b.chainRadius
    for (const other of bombs) {
      if (other !== b && other.timer > 0.06) {
        const dx = other.pos.x - p.x, dy = other.pos.y - p.y, dz = other.pos.z - p.z
        if (dx * dx + dy * dy + dz * dz <= crSq) {
          other.timer = min(other.timer, 0.06)
          other.chained = true
          ctx.Fx.SpawnBeam(p, other.pos, 0.045, glow(), 0.12)
        }
      }
    }
  }

  // 第 159–169 行
  W.SyncStats = (lv: number) => {
    const newMax = (lv ?? 1) >= 10 ? 10 : 6
    if (newMax !== maxAmmo) {
      const diff = newMax - maxAmmo
      maxAmmo = newMax
      W.tool.magSize = newMax
      if (diff > 0 && reloadT <= 0) ammo = min(maxAmmo, ammo + diff)
    }
  }

  W.Swing = (ctx: ArsenalCtx) => { ctx.Sfx.Play('whoosh', { gain: 0.52 }) }

  // 第 179–184 行（准星文字：装弹中 / 粘弹 n/m）
  W.AimText = () => (reloadT > 0 ? '装弹中' : `粘弹 ${ammo}/${maxAmmo}`)

  // 第 189–244 行
  W.Fire = (ctx: ArsenalCtx) => {
    const lv = ctx.level ?? ctx.lv ?? 1
    W.SyncStats!(lv)
    if (reloadT > 0 || ammo <= 0) {
      if (reloadT <= 0) reloadT = RELOAD_SEC
      ctx.Sfx.Play('ui_click', { gain: 0.45 })
      ctx.Toast('装弹中', [255, 110, 90, 255], 0.7)
      return
    }
    ammo--
    if (ammo <= 0) reloadT = RELOAD_SEC

    const b: any = ctx.boost ?? {}
    const rMul = b.radius ?? 1.0
    const range = W.tool.range * (b.range ?? 1.0)
    const [critMul] = critFactor(ctx)
    const dmg = W.tool.damage * (b.dmg ?? 1.0) * critMul
    let hit = ctx.Raycast(ctx.origin, ctx.dir, range)
    let hp = hit ? v(hit.x, hit.y, hit.z) : along(ctx.origin, ctx.dir, min(16.0, range))
    if (!hit && ctx.FindSolidCells) {
      const near = ctx.FindSolidCells(hp.x, hp.y, hp.z, 2.0, 1, 0.1)
      if (near && near.length > 0 && near[0].pos) {
        hp = near[0].pos
        hit = { t: 0, wall: near[0].wall, ix: near[0].ix, iy: near[0].iy, iz: near[0].iz, x: hp.x, y: hp.y, z: hp.z, nx: 0, ny: 1, nz: 0 }
      }
    }
    const [targetCell, cs] = targetCellInfo(ctx, hit, hp, 2.5)
    const rScaleGrid = cs > 1.01 ? min(2.4, 1.0 + 0.5 * (cs - 1.0)) : 1.0
    const radius = cs > 1.01 ? max(W.tool.radius * rMul * rScaleGrid, 2.0 * targetCell) : (W.tool.radius * rMul)
    const fuse = lv >= 20 ? 0.5 : 1.0
    const baseChainR = 2.0 * (lv >= 30 ? 1.5 : 1.0)
    const chainR = cs > 1.01 ? max(baseChainR, radius * 1.15) : baseChainR
    lastTargetCell = targetCell
    lastRadius = radius
    lastChainR = chainR
    const muz = ctx.muzzle ?? along(ctx.origin, ctx.dir, 0.45)
    ctx.Fx.SpawnBeam(muz, hp, 0.036, glow(), 0.11)
    ctx.Fx.SpawnBurst(hp, 0.35, glow(), 0.12)
    ctx.KickPitch(0.8)
    ctx.Shake(0.10)
    ctx.Sfx.Play('pickup_pop', { gain: 0.55 })

    if (bombs.length >= MAX_BOMBS) {
      const oldest = bombs.shift()!
      detonateBomb(oldest, ctx)
    }
    const anchorWall = (hit && hit.wall && !hit.wall.protected) ? hit.wall : null
    const floorBaseY = (anchorWall ? (anchorWall.oy ?? 0.0) : 0.0) + max(0.15, targetCell * 0.45)
    const bn = createBombNode(ctx, hp)
    bombs.push({
      node: bn, root: bn ? ctx.Fx.Root() : null, pos: hp, timer: fuse, maxFuse: fuse, dmg, radius, chainRadius: chainR,
      power: b.power ?? W.tool.power, chained: false,
      cs,
      anchorWall,
      anchorIx: anchorWall ? (hit!.ix ?? null) : null,
      anchorIy: anchorWall ? (hit!.iy ?? null) : null,
      anchorIz: anchorWall ? (hit!.iz ?? null) : null,
      floorBaseY,
      vy: 0.0,
    })
  }

  // 第 246–274 行
  W.Update = (dt: number, ctx: ArsenalCtx) => {
    W.SyncStats!(ctx.level ?? ctx.lv ?? 1)
    if (reloadT > 0) {
      reloadT = max(0.0, reloadT - dt)
      if (reloadT <= 0) {
        ammo = maxAmmo
        ctx.Sfx.Play('pickup_pop', { gain: 0.35 })
      }
    }
    let popped = 0
    let i = 0
    let moved = false
    while (i < bombs.length) {
      const b = bombs[i]
      b.timer -= dt
      // 若所附着的墙格在引信倒计时期间已被拆毁或塌落，粘弹随重力落到下方楼板/残墙上再重附着，避免高空炸空气
      if (!b.chained && b.timer > 0.0) {
        if (b.anchorWall) {
          const w = b.anchorWall
          const liveWalls = ctx.Walls ? ctx.Walls() : null
          const inWorld = !liveWalls || liveWalls.indexOf(w) >= 0
          const intact = inWorld && (w.solid || 0) > 0
            && b.anchorIx != null && b.anchorIy != null && b.anchorIz != null
            && w.isSolid(b.anchorIx, b.anchorIy, b.anchorIz)
          if (!intact) b.anchorWall = null
        }
        if (!b.anchorWall && b.pos.y > b.floorBaseY + 0.05 && ctx.Raycast) {
          b.vy = (b.vy || 0.0) - 24.0 * dt
          const stepDown = max(0.25, -b.vy * dt)
          const downHit = ctx.Raycast(v(b.pos.x, b.pos.y + 0.05, b.pos.z), v(0, -1, 0), stepDown + 0.15)
          if (downHit && downHit.wall && !downHit.wall.protected) {
            b.pos = v(downHit.x, downHit.y, downHit.z)
            b.anchorWall = downHit.wall
            b.anchorIx = downHit.ix ?? null
            b.anchorIy = downHit.iy ?? null
            b.anchorIz = downHit.iz ?? null
            b.vy = 0.0
          } else {
            b.pos = v(b.pos.x, max(b.floorBaseY, b.pos.y - stepDown), b.pos.z)
          }
          if (b.node) {
            b.node.position = [b.pos.x, b.pos.y, b.pos.z]
            moved = true
          }
        }
      }
      if (b.node) {
        const prog = 1.0 - max(0.0, b.timer / max(0.05, b.maxFuse))
        const pulse = 1.0 + sin(prog * 22.0) * (0.12 + 0.15 * prog)
        b.node.scale = [pulse, pulse, pulse]
        moved = true
      }
      if (b.timer <= 0 && popped < 6) {
        bombs.splice(i, 1)
        popped++
        detonateBomb(b, ctx)
      } else {
        i++
      }
    }
    if (moved) { const root = ctx.Fx.Root(); if (root) root.dirty = true }
  }

  W.HasActive = () => bombs.length > 0 || reloadT > 0

  // 第 280–294 行
  W.Clear = () => {
    for (const b of bombs) if (b.node && b.root) b.root.remove(b.node)
    bombs = []
    maxAmmo = 6
    ammo = maxAmmo
    reloadT = 0.0
    W.tool.magSize = maxAmmo
    detonateCount = 0
    chainDetonations = 0
    lastTargetCell = 0.25
    lastRadius = 1.4
    lastChainR = 2.0
  }

  W._DebugState = () => ({
    ammo, maxAmmo, reloading: reloadT > 0, activeBombs: bombs.length, detonations: detonateCount, chainDetonations, bombs,
    targetCell: lastTargetCell, lastRadius, lastChainR,
  })
}
