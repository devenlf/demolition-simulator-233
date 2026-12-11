// 主循环（≈ 原版 main.lua）：场上的楼、玩家、工具、出手结算、结构塌落、碎渣。
// 现在是第一个可玩切片：路边小平房 + 第一人称走动 + 羊角锤砸墙（伤害 / 碎渣 / 失去支撑整块塌落 / 落地砸坏下面）。
// 合同、经济、界面、广告等由各自模块合并进来后逐步接上（函数名照原版，方便对照）。
import { CONFIG } from './game/data/config'
import { Wall, WallCellRef } from './game/wall'
import { Player } from './game/player'
import { Tools } from './game/tools'
import { Collapse } from './game/collapse'
import { Debris } from './game/debris'
import * as Synty from './game/synty'
import type { InputFrame } from './input/Keys'

const random = Math.random
const sqrt = Math.sqrt, min = Math.min, max = Math.max, abs = Math.abs

/** 渲染层要实现的接口（render/World.ts） */
export interface GameWorld {
  addWall(w: Wall): void
  removeWall(w: Wall): void
  setCamera(p: ReturnType<Player['cameraPose']>): void
  sync(): void
}

/** 音效 / 提示（接 Sfx.ts、界面之前先空着） */
export interface GameFx {
  sfx(name: string, opts?: { gain?: number; minGap?: number; pitch?: number }): void
  toast(text: string, color?: string, dur?: number): void
}

// 原版 Buildings.lua MAT_HOUSE
const MAT_HOUSE = {
  wall: { base: 'brick', span: 12, name: '砖墙' }, roof: { base: 'wood', span: 14, name: '木屋顶' },
  slab: { base: 'wood', span: 14, name: '木楼板' }, part: { base: 'wood', span: 10, name: '木隔墙' },
  col: { base: 'wood', span: 10, name: '木柱' },
}
const LOT_FRONT_Z = 1.5
const PLAYER_START = { x: 0, z: -7.2 }
const BOUNDS: [number, number, number, number] = [-23.0, -12.9, 23.0, 17.6]

export class Game {
  readonly walls: Wall[] = []
  readonly player: Player
  readonly tools: Tools
  main: Wall | null = null
  hitstop = 0
  slowmo = 0
  combo = 0
  comboTimer = 0
  weakTimer = 0
  hardToastTimer = 0
  elapsed = 0
  impacts = 0
  stats = { cells: 0, bestHit: 0, bigCollapse: 0, collected: 0, money: 0 }
  private pendingSettle = new Set<Wall>()

  constructor(private world: GameWorld, private fx: GameFx) {
    this.player = new Player(this.walls)
    this.tools = new Tools((tool, charge) => this.onImpact(tool, charge), tool => this.onSwing(tool))
    Collapse.init(this.walls)
    Debris.init(this.walls)
    Collapse.onImpact = (x, y, z, cells, speed) => this.onChunkImpact(x, y, z, cells, speed)
    Collapse.onPlayerHit = () => this.onPlayerHit()
    Collapse.onSfx = (name, opts) => this.fx.sfx(name, opts)
    this.player.setBounds(BOUNDS[0], BOUNDS[1], BOUNDS[2], BOUNDS[3])
    this.player.teleport(PLAYER_START.x, PLAYER_START.z)
    this.player.yaw = 0
    this.player.pitch = 6
    this.tools.equip('hammer')
  }

  /** 路边小平房（原版 Buildings syn_shack 的主楼；邻楼装饰等街道接进来再加） */
  loadShack(): Wall | null {
    const d = Synty.load('SM_Bld_House_01')
    if (!d) return null
    const bp = Synty.blueprint('SM_Bld_House_01', {
      name: 'syn_shack', label: '路边小平房', contract: true, seed: 11, materials: MAT_HOUSE,
      origin: { x: -d.nx * CONFIG.CELL * 0.5, y: 0, z: LOT_FRONT_Z },
    } as any)
    if (!bp) return null
    const w = new Wall(bp)
    this.addWall(w)
    this.main = w
    return w
  }

  addWall(w: Wall) {
    this.walls.push(w)
    this.world.addWall(w)
  }

  // ------------------------------------------------------------------ 出手
  /** 沿准星找最近命中的墙格 ≈ aimRay */
  aimRay(range: number) {
    const [ex, ey, ez] = this.player.eyePos()
    const [dx, dy, dz] = this.player.aimDir()
    const eye = { x: ex, y: ey, z: ez }, dir = { x: dx, y: dy, z: dz }
    let best: Wall | null = null
    let hit: ReturnType<Wall['raycast']> = null
    for (const w of this.walls) {
      const h = w.raycast(eye, dir, range)
      if (h && (!hit || h.t < hit.t)) { best = w; hit = h }
    }
    return { wall: best, hit, eye, dir }
  }

  private scatter(w: Wall, cells: WallCellRef[], nx: number, ny: number, nz: number, power01: number, valueMul: number) {
    const n = cells.length
    if (n === 0) return
    if (n > 28) {
      Debris.collapse(w, cells, valueMul)
      for (let k = 0; k < 10; k++) {
        const c = cells[Math.floor(random() * n)]
        const p = w.cellCenter(c.x, c.y, c.z)
        Debris.spawnChip(p.x, p.y, p.z, nx * 5 + (random() - 0.5) * 5, 2 + random() * 4, nz * 5 + (random() - 0.5) * 5,
          0.06 + random() * 0.05, c.mat, c.tone, false)
      }
    } else {
      for (const c of cells) Debris.breakCell(w, c, nx, ny, nz, power01, valueMul)
    }
  }

  private onMainCleared(w: Wall) {
    w.cleared = true
    const rest = w.crumbleAll()
    Debris.collapse(w, rest, 1.0)
    this.stats.cells += rest.length * w.vol
    this.fx.sfx('collapse_big', { minGap: 0.2 })
    this.player.addTrauma(0.4)
    this.fx.toast('整栋拆平了！把碎渣送进粉碎机，再收工结算', 'gold', 3.0)
  }

  /** 打掉格子之后：支撑力 → 塌落 ≈ settleStructure（倾倒、跨楼支撑等合并关卡后接上） */
  settleStructure(w: Wall): WallCellRef[] {
    const fallen = w.solveSupport()
    if (fallen.length > 0) {
      Collapse.spawn(w, fallen, 1.0)
      this.stats.cells += fallen.length * w.vol
      if (fallen.length > this.stats.bigCollapse) this.stats.bigCollapse = fallen.length
    }
    if (w === this.main && !w.cleared && w.solid <= w.total * CONFIG.ClearThreshold) this.onMainCleared(w)
    return fallen
  }

  private loadStoreys(w: Wall, x: number, y: number, z: number): number {
    if (w.protected || !w.skin) return 0
    const L = CONFIG.Load
    const s = w.loadAbove(x, y, z) / (L.storeyCells / w.cs)
    if (s < L.minStoreys) return 0
    if (!w.hasStairs) return min(1.4, s)
    return min(L.maxStoreys, s)
  }

  private loadPenalty(storeys: number, tool: any): [number, number] {
    if (storeys <= 0) return [1.0, 0]
    if (tool && (tool.vehicle || tool.loadCap)) return [max(0.70, 1.0 / (1.0 + 0.12 * storeys)), 0]
    const L = CONFIG.Load
    return [1.0 / (1.0 + L.perStorey * storeys), storeys >= L.bumpStoreys ? 1 : 0]
  }

  /** 工具打中 ≈ onImpact（墙格部分；道具、吸渣器、火箭、炸药等后面接） */
  onImpact(tool: any, charge: number) {
    this.impacts++
    const auto = tool.mode === 'auto'
    const { wall, hit } = this.aimRay(tool.range)
    if (!wall || !hit) {
      if (!auto) {
        this.fx.sfx('whoosh', { gain: 0.5 + charge * 0.5 })
        this.player.addTrauma(0.04)
      }
      return
    }
    const [ex, ey, ez] = this.player.eyePos()
    const [dx, dy, dz] = this.player.aimDir()
    const t = hit.t, nx = hit.nx, ny = hit.ny, nz = hit.nz
    const px = ex + dx * t, py = ey + dy * t, pz = ez + dz * t
    const cx = px - nx * 0.06, cy = py - ny * 0.06, cz = pz - nz * 0.06
    const chargeK = tool.charge ? charge : 0
    const radius = tool.radius * (1 + ((tool.chargeRadiusMul ?? 1) - 1) * chargeK)
    let damage = tool.damage * (1 + ((tool.chargeDamageMul ?? 1) - 1) * chargeK)
    const storeys = this.loadStoreys(wall, hit.x, hit.y, hit.z)
    const [loadMul, powerDrop] = this.loadPenalty(storeys, tool)
    damage *= loadMul

    const r = wall.applyDamage(cx, cy, cz, radius, damage, tool.power - powerDrop, hit.x, hit.y, hit.z, tool.bonus)
    const nDestroyed = r.destroyed.length
    const matDef = CONFIG.Materials[r.matKey]
    if (nDestroyed > 0 || (r.damaged > 0 && !r.blocked && !auto)) {
      this.combo = this.comboTimer > 0 ? this.combo + 1 : 1
      this.comboTimer = CONFIG.Combo.window
    }
    const valueMul = 1.0 + min(this.combo * CONFIG.Combo.bonusPer, CONFIG.Combo.bonusMax)
    const power01 = min(1.0, 0.25 + chargeK * 0.75 + (tool.power - 1) * 0.12)
    this.scatter(wall, r.destroyed, nx, ny, nz, power01, valueMul)
    this.stats.cells += nDestroyed * wall.vol
    if (nDestroyed > this.stats.bestHit) this.stats.bestHit = nDestroyed

    const tone = wall.tone(wall.index(hit.x, hit.y, hit.z))
    if (!auto || random() < 0.35) {
      Debris.spawnDust(px + nx * 0.1, py, pz + nz * 0.1, 0.5 + min(nDestroyed, 40) * 0.05 + chargeK * 0.8, r.matKey,
        nx * 0.8, 0.3, nz * 0.8)
    }
    let chips = r.blocked ? 5 : (2 + min(nDestroyed, 6))
    if (auto) chips = tool.sparks ? 7 : 2
    for (let k = 0; k < chips; k++) {
      const spark = r.blocked || tool.sparks === true
      Debris.spawnChip(px + nx * 0.05, py, pz + nz * 0.05,
        nx * (2 + random() * 3) + (random() - 0.5) * 3, 1 + random() * 3, nz * (2 + random() * 3) + (random() - 0.5) * 3,
        tool.sparks ? (0.04 + random() * 0.03) : (r.blocked ? 0.03 : (0.035 + random() * 0.04)), r.matKey, tone, spark)
    }

    let fallen: WallCellRef[] = []
    if (nDestroyed > 0) {
      if (auto) this.pendingSettle.add(wall)
      else fallen = this.settleStructure(wall)
    }

    if (r.blocked && nDestroyed === 0) {
      this.fx.sfx('impact_metal', { gain: auto ? 0.3 : 0.6, minGap: auto ? 0.15 : 0.0 })
      if (!auto) {
        this.fx.sfx(matDef.sfx, { gain: 0.35 })
        this.player.addTrauma(0.06)
        this.hitstop = max(this.hitstop, 0.02)
        this.tools.recoil()
      }
      this.weakTimer = 0.25
      if (this.hardToastTimer <= 0) {
        this.fx.toast(`${matDef.name}太硬了！要用更硬的工具或重型机械`, 'warn', 1.8)
        this.hardToastTimer = 2.5
      }
    } else if (auto) {
      this.fx.sfx(matDef.sfx, { gain: 0.35, minGap: 0.1, pitch: 0.9 + random() * 0.2 })
      this.player.addTrauma(tool.shake + min(nDestroyed, 6) * 0.004)
      this.player.kickPitchBy(0.12)
    } else {
      this.fx.sfx(matDef.sfx, { gain: 0.75 + chargeK * 0.3, pitch: 1.0 - chargeK * 0.2 })
      if (tool.id === 'fist') this.fx.sfx('body_hit', { gain: 0.5 })
      this.player.addTrauma(tool.shake * (1 + chargeK * 1.2) + min(nDestroyed, 10) * 0.008)
      this.hitstop = max(this.hitstop, tool.hitstop * (1 + chargeK * 0.9))
      this.player.kickPitchBy(0.6 + chargeK * 2.0)
      if (chargeK > 0.6 || tool.vehicle) this.player.kickFov(4 + chargeK * 3)
    }

    if (fallen.length >= CONFIG.Collapse.shakeMinCells) {
      this.player.addTrauma(0.15)
      for (const cell of fallen) {
        const c = wall.cellCenter(cell.x, cell.y, cell.z)
        if (abs(c.x - this.player.x) < 0.6 && abs(c.z - this.player.z) < 0.6) {
          this.fx.toast('头顶要塌了！快跑！', 'warn', 1.5)
          break
        }
      }
    } else if (fallen.length > 0) {
      this.player.addTrauma(0.08)
    }
  }

  onSwing(tool: any) {
    if (tool.charge || tool.vehicle) this.fx.sfx('whoosh', { gain: 0.7 })
  }

  /** 塌下来的整块落地 ≈ onChunkImpact */
  onChunkImpact(x: number, y: number, z: number, cells: number, speed: number) {
    const p = this.player
    const dist = sqrt((x - p.x) ** 2 + (z - p.z) ** 2)
    const near = max(0.0, 1.0 - dist / 18.0)
    p.addTrauma(min(0.55, 0.08 + cells / 160) * near)
    if (cells >= 40 && near > 0.4) this.hitstop = max(this.hitstop, 0.04)
    const radius = min(1.3, 0.4 + sqrt(cells) * 0.07)
    const damage = CONFIG.Collapse.crushBase + speed * CONFIG.Collapse.crushPerSpeed
    for (const w of this.walls) {
      const r = w.applyDamage(x, y + 0.12, z, radius, damage, 3, null, null, null, null)
      if (r.destroyed.length > 0) {
        this.scatter(w, r.destroyed, 0, 1, 0, 0.4, 1.0)
        this.stats.cells += r.destroyed.length * w.vol
        this.settleStructure(w)
      }
    }
    if (cells >= 60 && Collapse.count() < 16) this.slowmo = max(this.slowmo, 0.25)
  }

  onPlayerHit() {
    if (this.player.stunned()) return
    this.player.stunFor(CONFIG.Collapse.stunTime)
    this.fx.sfx('body_hit', { gain: 0.9 })
    this.fx.toast('被砸中了！头晕眼花——别站在要塌的东西下面', 'warn', 2.2)
    this.combo = 0
  }

  // ------------------------------------------------------------------ 每帧
  update(realDt: number, inp: InputFrame) {
    realDt = min(realDt, 0.05)
    let scale = 1.0
    if (this.hitstop > 0) { this.hitstop -= realDt; scale = 0.05 } else if (this.slowmo > 0) { this.slowmo -= realDt; scale = 0.35 }
    const dt = realDt * scale
    this.elapsed += dt
    this.comboTimer = max(0, this.comboTimer - dt)
    this.weakTimer = max(0, this.weakTimer - realDt)
    this.hardToastTimer = max(0, this.hardToastTimer - realDt)

    const p = this.player
    if (inp.dyaw || inp.dpitch) p.look(inp.dyaw, inp.dpitch)
    if (inp.jump) p.requestJump()
    if (inp.slot > 0) {
      const t = CONFIG.Tools[inp.slot - 1]
      if (t && !t.vehicle && t.mode !== 'place') this.tools.equip(t.id)
    }
    p.update(dt, inp.mx, inp.mz)
    // 贴墙时工具模型缩小防穿模：准星方向到墙的距离
    const near = this.aimRay(1.2)
    this.tools.setWallClearance(near.hit ? near.hit.t : null)
    this.tools.update(dt, inp.fire && !p.stunned(), p.bobAmount, p.bobPhase, this.weakTimer > 0)

    for (const w of this.pendingSettle) this.settleStructure(w)
    this.pendingSettle.clear()

    Collapse.update(dt, p.x, p.y, p.z, CONFIG.Player.radius, CONFIG.Player.height)
    Debris.update(dt, p.x, p.y, p.z, CONFIG.Player.baseMagnet, () => true, (value, _mat, cells) => {
      this.stats.money += value
      this.stats.collected += cells
    })

    this.world.setCamera(p.cameraPose(realDt, this.elapsed))
    this.world.sync()
  }
}
