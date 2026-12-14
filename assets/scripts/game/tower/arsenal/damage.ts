// 超级武器 ctx 的墙体接口 ≈ 原版 2bf27d7 main.lua：damageWallSelective（第 1496–1593 行；1c2e7b6 第 1490–1637 行加了 groundBandHeight / clampToGroundBand）、ars_.expandPiecesCapped（1394–1427）、
// ctx.Damage（2184–2256）/ ctx.DamageBox（2257–2352）/ ctx.Raycast（2353–2384）/ ctx.RaycastAll（2385–2414）/ ctx.FindSolidCells（2415–2490）。
// 伤害照原版：每帧 3000 格预算（ArsenalFrame.remainingCellBudget）+ 可选配额（opts.quota）+ 每次上限 opts.maxCells；过图途中只伤本层地块的楼；
// 爬塔按命中格算承重减伤 / 降档（ignoreLoad 跳过）；承重格倍率（loadBearingMul / minLoadCells / maxGroundHeight 或 groundBandHeight / onlyLoadBearing）、
// 逐格回调（cellDamageFn）、不衰减（noFalloff）走 damageWallSelective（不加 damageSeq，同原版）；打碎的交给 ArsenalSettle.finishHit
// （喷碎渣、开保险箱、deferSettle 挂 3 帧 / 直接进分帧队列）。
// 纯逻辑（不 import 'cc'）：场景接口走 DamageHost（主循环 main/arsenal-glue.ts 接）。
// 和原版的差别：FindSolidCells 的 table.sort 用 lua-compat luaSort 复现（同距离的先后同原版）；外壳楼碎块格子顺序按下标（原版 pairs）。
import { CONFIG } from '../../data/config'
import { luaSort } from '../../lua-compat'
import type { Wall, WallCellRef } from '../../wall'
import { ArsenalFrame, ArsenalQuota } from '../arsenal-frame'
import { ArsenalSettle } from './settle'

const max = Math.max, min = Math.min, floor = Math.floor, sqrt = Math.sqrt

export interface V3 { x: number; y: number; z: number }

/** 主循环提供的场景接口（≈ main.lua 里被 ctx 调到的局部函数 / 模块） */
export interface DamageHost {
  /** walls_ */
  walls(): readonly Wall[]
  /** V2.Tower.InTransit() */
  inTransit(): boolean
  /** isCurrentTowerPlotWall(w) */
  isCurrentPlotWall(w: Wall): boolean
  /** District.Wake(x, z, r) */
  wake(x: number, z: number, r: number): void
  /** loadStoreys(w, ix, iy, iz) */
  loadStoreys(w: Wall, ix: number, iy: number, iz: number): number
  /** loadPenalty(storeys, tool) → [伤害倍率, 降档] */
  loadPenalty(storeys: number, tool: any): [number, number]
  /** finishTransitIfTargetHit(w, n, damaged) */
  finishTransit(w: Wall, n: number, damaged: number): void
  /** Crates.SetPlayerHit(true); Props.DamageSphere(...); Crates.SetPlayerHit(false) */
  propsDamageSphere(x: number, y: number, z: number, r: number, dmg: number, pow: number): void
  /** Props.Raycast(o, d, dist) → [道具, 距离] */
  propsRaycast?(o: V3, d: V3, dist: number): [any, number] | null
  /** 试用武器打碎的格子（Crates.NoteTrialCells / Training.Note("trial")；不是试用武器什么也不做） */
  noteTrial(n: number): void
  /** Tower.MaxStat("bestHit", n)（爬塔）/ State.stats.bestHit（合同） */
  noteBestHit(n: number, towerOn: boolean): void
  /** 连击（打碎了东西才调）：combo_ + 1、comboTimer_ = Config.Combo.window */
  bumpCombo(): void
}

/** 这一次出手 / 更新的武器状态（≈ ars_.tool / ars_.pow / ars_.towerOn） */
export interface DamageState { tool: any; pow: number; towerOn: boolean }

export interface DamageInfo { destroyed: number; damaged: number; blocked?: boolean }

function cellRef(w: Wall, i: number, x: number, y: number, z: number): WallCellRef {
  return { x, y, z, mat: w.matAt(i), tone: (w.cellb[i] & 3) + 1, i }
}

/** 碎块整块带下来（≈ ars_.expandPiecesCapped：有上限时 list 到上限就停；没上限 = Wall:ExpandPieces） */
export function expandPiecesCapped(w: Wall, destroyed: WallCellRef[], maxCells: number | null | undefined): void {
  if (!w.pieceOf || destroyed.length === 0) return
  w.expandPieces(destroyed, maxCells ?? null)
}

/** 按球体范围伤害一栋楼（支持承重格加倍、逐格回调、每次上限）≈ damageWallSelective → [打碎, 伤到几格, 硬度不够] */
export function damageWallSelective(host: DamageHost, w: Wall, cx: number, cy: number, cz: number, radius: number, damage: number, power: number,
  opts: any, _towerOn: boolean, tool: any, maxCellsCap?: number | null): [WallCellRef[], number, boolean] {
  const destroyed: WallCellRef[] = []
  let damaged = 0
  let blocked = false
  const maxCells: number | null = maxCellsCap ?? opts.maxCells ?? null
  if (maxCells != null && maxCells <= 0) return [destroyed, damaged, blocked]
  const r = max(0.001, radius)
  const lx = cx - w.ox, ly = cy - w.oy, lz = cz - w.oz
  const x0 = max(floor((lx - r) / w.cell), 0), x1 = min(floor((lx + r) / w.cell), w.nx - 1)
  let y0 = max(floor((ly - r) / w.cell), 0), y1 = min(floor((ly + r) / w.cell), w.ny - 1)
  const z0 = max(floor((lz - r) / w.cell), 0), z1 = min(floor((lz + r) / w.cell), w.nz - 1)
  const loadBearMul = opts.loadBearingMul
  const minLoad = opts.minLoadCells ?? 4
  // 1c2e7b6（e8fc2ac）：groundBandHeight = 承重带从球内最低实心层往上算（地震桩打架空 / 抽底后的楼），clampToGroundBand 只伤这一带
  let baseIy = 0
  if (opts.groundBandHeight != null) {
    const hp = w.hp
    const nx = w.nx, ny = w.ny, nz = w.nz, cell = w.cell
    const scanMinInSphere = (rad: number): number | null => {
      const rSq = rad * rad
      const sx0 = max(floor((lx - rad) / cell), 0), sx1 = min(floor((lx + rad) / cell), nx - 1)
      const sy0 = max(floor((ly - rad) / cell), 0), sy1 = min(floor((ly + rad) / cell), ny - 1)
      const sz0 = max(floor((lz - rad) / cell), 0), sz1 = min(floor((lz + rad) / cell), nz - 1)
      let best: number | null = null
      if (sx0 <= sx1 && sy0 <= sy1 && sz0 <= sz1) {
        for (let z = sz0; z <= sz1; z++) {
          const ccz = (z + 0.5) * cell - lz
          const dzSq = ccz * ccz
          if (dzSq <= rSq) {
            const zBase = nx * ny * z
            for (let x = sx0; x <= sx1; x++) {
              const ccx = (x + 0.5) * cell - lx
              const hSq = ccx * ccx + dzSq
              if (hSq <= rSq) {
                const colBase = zBase + x
                for (let y = sy0; y <= sy1; y++) {
                  if (hp[colBase + nx * y] > 0) {
                    const ccy = (y + 0.5) * cell - ly
                    if (hSq + ccy * ccy <= rSq) {
                      if (best == null || y < best) best = y
                      break
                    }
                  }
                }
              }
            }
          }
        }
      }
      return best
    }
    const coreR = min(r, max(2.5, 3.0 * cell))
    const foundMin = scanMinInSphere(coreR) ?? scanMinInSphere(r)
    if (foundMin != null) baseIy = foundMin
    const bandCells = floor(opts.groundBandHeight / w.cell)
    const maxBandY = min(ny - 1, baseIy + bandCells)
    if (opts.clampToGroundBand) {
      y0 = max(y0, baseIy)
      y1 = min(y1, maxBandY)
      if (y0 > y1) return [destroyed, damaged, blocked]
    }
  }
  const maxLoadY = opts.groundBandHeight != null
    ? min(w.ny - 1, baseIy + floor(opts.groundBandHeight / w.cell))
    : (opts.maxGroundHeight != null ? floor(opts.maxGroundHeight / w.cell) : (w.ny - 1))
  const onlyLoad = opts.onlyLoadBearing === true
  const bonus = opts.bonus ?? (tool ? tool.bonus : undefined)
  const cellFn = opts.cellDamageFn
  const hpScale = w.hpMul * (w.towerHpMul ?? 1.0)
  const nx = w.nx, ny = w.ny, nxy = nx * ny
  const hp = w.hp
  const L = CONFIG.Load
  const storeyDiv = L.storeyCells / (w.cs ?? 1.0)
  for (let z = z0; z <= z1; z++) {
    for (let x = x0; x <= x1; x++) {
      let above = 0
      if (loadBearMul || cellFn) {
        const colBase = x + nxy * z
        for (let uy = w.ny - 1; uy >= y1 + 1; uy--) if (hp[colBase + nx * uy] > 0) above++
      }
      for (let y = y1; y >= y0; y--) {
        if (maxCells != null && destroyed.length >= maxCells) break
        const i = x + nx * (y + ny * z)
        let h = hp[i]
        if (h > 0) {
          const ccx = (x + 0.5) * w.cell - lx, ccy = (y + 0.5) * w.cell - ly, ccz = (z + 0.5) * w.cell - lz
          const d = sqrt(ccx * ccx + ccy * ccy + ccz * ccz)
          if (d <= r) {
            const falloff = opts.noFalloff ? 1.0 : (1.0 - 0.5 * d / r)
            let effDmg = damage * falloff
            let effPow = power
            let storeys = 0
            if (!opts.ignoreLoad && !w.protected && w.skin) {
              storeys = above / storeyDiv
              if (storeys < L.minStoreys) storeys = 0
              else if (!w.hasStairs) storeys = min(1.4, storeys)
              else storeys = min(L.maxStoreys, storeys)
              const [lmul, pdrop] = host.loadPenalty(storeys, tool)
              effDmg = effDmg * lmul
              effPow = effPow - pdrop
            }
            if (loadBearMul) {
              const isBear = (above >= minLoad) && (y <= maxLoadY)
              if (isBear) effDmg = effDmg * loadBearMul
              else if (onlyLoad) effDmg = 0.0
            }
            const m = w.matAt(i)
            if (cellFn) effDmg = cellFn(w, x, y, z, m, above, effDmg) || 0.0
            if (effDmg > 0) {
              const def = CONFIG.Materials[m]
              if (bonus && bonus[m]) effDmg = effDmg * bonus[m]
              if (effPow < def.hardness) {
                effDmg = effDmg * CONFIG.WEAK_MUL
                blocked = true
              }
              const before = h
              h = h - effDmg
              damaged++
              if (h <= 0.001) {
                hp[i] = 0
                w.solid--
                destroyed.push(cellRef(w, i, x, y, z))
                w.markDirty(x, y, z)
              } else {
                hp[i] = h
                const crack = def.hp * hpScale * CONFIG.CRACK_RATIO
                if (before >= crack && h < crack) w.markDirty(x, y, z)
              }
            }
          }
          above++
        }
      }
      if (maxCells != null && destroyed.length >= maxCells) break
    }
    if (maxCells != null && destroyed.length >= maxCells) break
  }
  expandPiecesCapped(w, destroyed, maxCells)
  return [destroyed, damaged, blocked]
}

/** ≈ ctx.Damage(x, y, z, radius, dmg, power, opts) → [打碎格数, { destroyed, damaged, blocked }] */
export function arsenalDamage(host: DamageHost, st: DamageState, x: number, y: number, z: number, radius: number | null | undefined,
  dmg: number | null | undefined, power: number | null | undefined, opts: any): [number, DamageInfo] {
  opts = opts || {}
  const quota: ArsenalQuota | null = opts.quota ?? null
  let remCap = ArsenalFrame.remainingCellBudget(opts.maxCells, quota)
  if (remCap <= 0) return [0, { destroyed: 0, damaged: 0, blocked: false }]
  const tool = st.tool
  const towerOn = st.towerOn
  const inTransit = towerOn && host.inTransit()
  const r = max(0.05, radius ?? 1.0)
  const p = power ?? st.pow
  const baseDmg = dmg ?? 0.0
  host.wake(x, z, r + 4.0)
  let totalGone = 0, totalDamaged = 0, anyBlocked = false
  for (const w of host.walls().slice()) {
    const curCap = min(remCap, ArsenalFrame.quotaRemaining(quota) ?? remCap)
    if (curCap <= 0) break
    if (inTransit && !host.isCurrentPlotWall(w)) continue
    const [wx0, wy0, wz0, wx1, wy1, wz1] = w.bounds()
    if (!(x + r >= wx0 && x - r <= wx1 && y + r >= wy0 && y - r <= wy1 && z + r >= wz0 && z - r <= wz1)) continue
    let destroyed: WallCellRef[], damaged: number, blocked: boolean
    const nilMask = ArsenalSettle.beginNilCleanTrack(w, quota)
    if (opts.loadBearingMul || opts.maxCells != null || opts.cellDamageFn) {
      [destroyed, damaged, blocked] = damageWallSelective(host, w, x, y, z, r, baseDmg, p, opts, towerOn, tool, curCap)
    } else {
      let effDmg = baseDmg, effPow = p
      if (!opts.ignoreLoad && towerOn && !w.protected) {
        const ix = min(max(floor((x - w.ox) / w.cell), 0), w.nx - 1)
        const iy = min(max(floor((y - w.oy) / w.cell), 0), w.ny - 1)
        const iz = min(max(floor((z - w.oz) / w.cell), 0), w.nz - 1)
        const [lmul, pdrop] = host.loadPenalty(host.loadStoreys(w, ix, iy, iz), tool)
        effDmg = effDmg * lmul
        effPow = effPow - pdrop
      }
      const res = w.applyDamage(x, y, z, r, effDmg, effPow, opts.hitX, opts.hitY, opts.hitZ, opts.bonus ?? (tool ? tool.bonus : null), curCap)
      destroyed = res.destroyed; damaged = res.damaged; blocked = res.blocked
    }
    ArsenalSettle.endNilCleanTrack(w, quota, nilMask)
    host.finishTransit(w, destroyed.length, damaged)
    totalDamaged += damaged || 0
    if (blocked) anyBlocked = true
    if (destroyed.length > 0) {
      remCap -= destroyed.length
      ArsenalFrame.recordCellsUsed(destroyed.length)
      ArsenalFrame.consumeQuota(quota, destroyed.length)
      totalGone += ArsenalSettle.finishHit(w, destroyed, opts.nx, opts.ny, opts.nz, opts)
    }
  }
  if (!opts.noProps) host.propsDamageSphere(x, y, z, r * 1.4, max(baseDmg, 1.0), p)
  host.noteTrial(totalGone)
  host.noteBestHit(totalGone, towerOn)
  if (totalGone > 0) host.bumpCombo()
  return [totalGone, { destroyed: totalGone, damaged: totalDamaged, blocked: anyBlocked }]
}

/** ≈ ctx.DamageBox(x0, y0, z0, x1, y1, z1, dmg, power, opts)（dmg 不给 = 1e9 直接打穿、不看硬度） */
export function arsenalDamageBox(host: DamageHost, st: DamageState, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number,
  dmg: number | null | undefined, power: number | null | undefined, opts: any): [number, DamageInfo] {
  opts = opts || {}
  const quota: ArsenalQuota | null = opts.quota ?? null
  let remCap = ArsenalFrame.remainingCellBudget(opts.maxCells, quota)
  if (remCap <= 0) return [0, { destroyed: 0, damaged: 0 }]
  const tool = st.tool
  const towerOn = st.towerOn
  const inTransit = towerOn && host.inTransit()
  const bx0 = min(x0, x1), bx1 = max(x0, x1)
  const by0 = min(y0, y1), by1 = max(y0, y1)
  const bz0 = min(z0, z1), bz1 = max(z0, z1)
  const cx = (bx0 + bx1) * 0.5, cy = (by0 + by1) * 0.5, cz = (bz0 + bz1) * 0.5
  const span = max(bx1 - bx0, bz1 - bz0) * 0.5
  host.wake(cx, cz, span + 4.0)
  let totalGone = 0, totalDamaged = 0
  const p = power ?? st.pow
  for (const w of host.walls().slice()) {
    const curCap = min(remCap, ArsenalFrame.quotaRemaining(quota) ?? remCap)
    if (curCap <= 0) break
    if (inTransit && !host.isCurrentPlotWall(w)) continue
    const [wx0, wy0, wz0, wx1, wy1, wz1] = w.bounds()
    if (!(bx1 >= wx0 && bx0 <= wx1 && by1 >= wy0 && by0 <= wy1 && bz1 >= wz0 && bz0 <= wz1)) continue
    const lx0 = max(floor((bx0 - w.ox) / w.cell), 0), lx1 = min(floor((bx1 - w.ox) / w.cell), w.nx - 1)
    const ly0 = max(floor((by0 - w.oy) / w.cell), 0), ly1 = min(floor((by1 - w.oy) / w.cell), w.ny - 1)
    const lz0 = max(floor((bz0 - w.oz) / w.cell), 0), lz1 = min(floor((bz1 - w.oz) / w.cell), w.nz - 1)
    const destroyed: WallCellRef[] = []
    const nilMask = ArsenalSettle.beginNilCleanTrack(w, quota)
    let effDmg = dmg ?? 1e9, effPow = p
    if (dmg != null && !opts.ignoreLoad && towerOn && !w.protected) {
      const ix = min(max(floor((cx - w.ox) / w.cell), 0), w.nx - 1)
      const iy = min(max(floor((cy - w.oy) / w.cell), 0), w.ny - 1)
      const iz = min(max(floor((cz - w.oz) / w.cell), 0), w.nz - 1)
      const [lmul, pdrop] = host.loadPenalty(host.loadStoreys(w, ix, iy, iz), tool)
      effDmg = effDmg * lmul
      effPow = effPow - pdrop
    }
    const bonus = opts.bonus ?? (tool ? tool.bonus : undefined)
    const hpScale = w.hpMul * (w.towerHpMul ?? 1.0)
    const hp = w.hp
    for (let wz = lz0; wz <= lz1; wz++) {
      if (destroyed.length >= curCap) break
      for (let wy = ly0; wy <= ly1; wy++) {
        if (destroyed.length >= curCap) break
        for (let wx = lx0; wx <= lx1; wx++) {
          if (destroyed.length >= curCap) break
          const i = wx + w.nx * (wy + w.ny * wz)
          let h = hp[i]
          if (h > 0) {
            const m = w.matAt(i)
            const def = CONFIG.Materials[m]
            let d = effDmg
            if (dmg != null) {
              d = (bonus && bonus[m]) ? (effDmg * bonus[m]) : effDmg
              if (effPow < def.hardness) d = d * CONFIG.WEAK_MUL
            }
            const before = h
            h = h - d
            totalDamaged++
            if (h <= 0.001) {
              hp[i] = 0
              w.solid--
              destroyed.push(cellRef(w, i, wx, wy, wz))
              w.markDirty(wx, wy, wz)
            } else {
              hp[i] = h
              const crack = def.hp * hpScale * CONFIG.CRACK_RATIO
              if (before >= crack && h < crack) w.markDirty(wx, wy, wz)
            }
          }
        }
      }
    }
    // 原版第 2331 行：传的是累计 totalDamaged（不是这栋的）
    host.finishTransit(w, destroyed.length, totalDamaged)
    if (destroyed.length > 0) {
      expandPiecesCapped(w, destroyed, curCap)
      ArsenalSettle.endNilCleanTrack(w, quota, nilMask)
      remCap -= destroyed.length
      ArsenalFrame.recordCellsUsed(destroyed.length)
      ArsenalFrame.consumeQuota(quota, destroyed.length)
      totalGone += ArsenalSettle.finishHit(w, destroyed, opts.nx, opts.ny, opts.nz, opts)
    }
  }
  if (!opts.noProps) {
    const r = max(0.5, max(bx1 - bx0, by1 - by0, bz1 - bz0) * 0.6)
    host.propsDamageSphere(cx, cy, cz, r, dmg ?? 999, p)
  }
  if (towerOn && totalGone > 0) host.noteBestHit(totalGone, true)
  return [totalGone, { destroyed: totalGone, damaged: totalDamaged }]
}

export interface ArsenalRayHit {
  t: number; dist?: number; x: number; y: number; z: number; nx: number; ny: number; nz: number
  wall?: Wall; ix?: number; iy?: number; iz?: number; mat?: string; prop?: any
}

function unit(d: V3): V3 {
  const l = sqrt(d.x * d.x + d.y * d.y + d.z * d.z)
  return l > 0 ? { x: d.x / l, y: d.y / l, z: d.z / l } : { x: 0, y: 0, z: 0 }
}

/** ≈ ctx.Raycast(ro, rd, maxDist, opts)：最近的墙（opts.includeProps 再比道具）；没打中 null */
export function arsenalRaycast(host: DamageHost, st: DamageState, o: V3, rd: V3, maxDist: number | null | undefined, opts?: any): ArsenalRayHit | null {
  const d = unit(rd)
  const dist = maxDist ?? (st.tool ? (st.tool.range ?? 10.0) : 10.0)
  let bestW: Wall | null = null, bestT = dist + 1e-6
  let bx = 0, by = 0, bz = 0, bnx = 0, bny = 0, bnz = 0
  for (const w of host.walls()) {
    const h = w.raycast(o, d, dist)
    if (h && h.t < bestT) {
      bestW = w; bestT = h.t
      bx = h.x; by = h.y; bz = h.z; bnx = h.nx; bny = h.ny; bnz = h.nz
    }
  }
  if (opts && opts.includeProps && host.propsRaycast) {
    const pr = host.propsRaycast(o, d, dist)
    if (pr && pr[0] && (!bestW || pr[1] < bestT)) {
      const pt = pr[1]
      return { t: pt, x: o.x + d.x * pt, y: o.y + d.y * pt, z: o.z + d.z * pt, nx: -d.x, ny: -d.y, nz: -d.z, prop: pr[0] }
    }
  }
  if (!bestW) return null
  return {
    t: bestT, dist: bestT, x: o.x + d.x * bestT, y: o.y + d.y * bestT, z: o.z + d.z * bestT,
    nx: bnx, ny: bny, nz: bnz, wall: bestW, ix: bx, iy: by, iz: bz, mat: bestW.matAt(bestW.index(bx, by, bz)),
  }
}

/** ≈ ctx.RaycastAll(ro, rd, maxDist, maxHits)：沿射线连穿（每次跳过 max(0.28, 格子 × 1.15) 米） */
export function arsenalRaycastAll(host: DamageHost, st: DamageState, o: V3, rd: V3, maxDist?: number | null, maxHits?: number | null): ArsenalRayHit[] {
  const d = unit(rd)
  const dist = maxDist ?? (st.tool ? (st.tool.range ?? 60.0) : 60.0)
  const limit = maxHits ?? 32
  const hits: ArsenalRayHit[] = []
  let curT = 0.0
  while (curT < dist && hits.length < limit) {
    const sub = { x: o.x + d.x * curT, y: o.y + d.y * curT, z: o.z + d.z * curT }
    const rem = dist - curT
    let bestW: Wall | null = null, bestT = rem + 1e-6
    let bx = 0, by = 0, bz = 0, bnx = 0, bny = 0, bnz = 0
    for (const w of host.walls()) {
      const h = w.raycast(sub, d, rem)
      if (h && h.t < bestT) { bestW = w; bestT = h.t; bx = h.x; by = h.y; bz = h.z; bnx = h.nx; bny = h.ny; bnz = h.nz }
    }
    if (!bestW) break
    const totalT = curT + bestT
    hits.push({
      t: totalT, dist: totalT, x: o.x + d.x * totalT, y: o.y + d.y * totalT, z: o.z + d.z * totalT,
      nx: bnx, ny: bny, nz: bnz, wall: bestW, ix: bx, iy: by, iz: bz, mat: bestW.matAt(bestW.index(bx, by, bz)),
    })
    curT = totalT + max(0.28, (bestW.cell ?? 0.25) * 1.15)
  }
  return hits
}

export interface SolidCellPick { x: number; y: number; z: number; pos: V3; dist2: number; wall: Wall; ix: number; iy: number; iz: number; mat: string }

/**
 * ≈ ctx.FindSolidCells(cx, cy, cz, radius, maxCount, minSep, excludePos)：半径内（每栋楼每轴最多采 8 步）的实心格按距离排，
 * 先挑彼此间隔 ≥ minSep 的，不够再按距离补（不重复同一格）；excludePos 附近（< minSep，默认 0.6）的不要
 */
export function arsenalFindSolidCells(host: DamageHost, cx: number, cy: number, cz: number, radius?: number | null, maxCount?: number | null,
  minSep?: number | null, excludePos?: V3 | null): SolidCellPick[] {
  const r = radius ?? 6.0
  const need = maxCount ?? 4
  const sepSq = (minSep ?? 1.0) ** 2
  const exSq = excludePos ? (minSep ?? 0.6) ** 2 : 0
  const cands: SolidCellPick[] = []
  for (const w of host.walls()) {
    const [wx0, wy0, wz0, wx1, wy1, wz1] = w.bounds()
    if (!(cx + r >= wx0 && cx - r <= wx1 && cy + r >= wy0 && cy - r <= wy1 && cz + r >= wz0 && cz - r <= wz1)) continue
    const lx = cx - w.ox, ly = cy - w.oy, lz = cz - w.oz
    const x0 = max(floor((lx - r) / w.cell), 0), x1 = min(floor((lx + r) / w.cell), w.nx - 1)
    const y0 = max(floor((ly - r) / w.cell), 0), y1 = min(floor((ly + r) / w.cell), w.ny - 1)
    const z0 = max(floor((lz - r) / w.cell), 0), z1 = min(floor((lz + r) / w.cell), w.nz - 1)
    const stepX = max(1, floor((x1 - x0 + 1) / 8))
    const stepY = max(1, floor((y1 - y0 + 1) / 8))
    const stepZ = max(1, floor((z1 - z0 + 1) / 8))
    for (let gz = z0; gz <= z1; gz += stepZ) {
      for (let gy = y0; gy <= y1; gy += stepY) {
        for (let gx = x0; gx <= x1; gx += stepX) {
          const idx = gx + w.nx * (gy + w.ny * gz)
          if (w.hp[idx] > 0) {
            const c = w.cellCenter(gx, gy, gz)
            const dx = c.x - cx, dy = c.y - cy, dz = c.z - cz
            const d2 = dx * dx + dy * dy + dz * dz
            if (d2 <= r * r) {
              let okEx = true
              if (excludePos) {
                const ex = c.x - excludePos.x, ey = c.y - excludePos.y, ez = c.z - excludePos.z
                if (ex * ex + ey * ey + ez * ez < exSq) okEx = false
              }
              if (okEx) cands.push({ x: c.x, y: c.y, z: c.z, pos: { x: c.x, y: c.y, z: c.z }, dist2: d2, wall: w, ix: gx, iy: gy, iz: gz, mat: w.matAt(idx) })
            }
          }
        }
      }
    }
  }
  luaSort(cands, (a, b) => a.dist2 < b.dist2)
  const picked: SolidCellPick[] = []
  for (const c of cands) {
    let farEnough = true
    for (const p of picked) {
      const dx = c.x - p.x, dy = c.y - p.y, dz = c.z - p.z
      if (dx * dx + dy * dy + dz * dz < sepSq) { farEnough = false; break }
    }
    if (farEnough) {
      picked.push(c)
      if (picked.length >= need) break
    }
  }
  if (picked.length < need) {
    for (const c of cands) {
      let dup = false
      for (const p of picked) if (p.wall === c.wall && p.ix === c.ix && p.iy === c.iy && p.iz === c.iz) { dup = true; break }
      if (!dup) {
        picked.push(c)
        if (picked.length >= need) break
      }
    }
  }
  return picked
}
