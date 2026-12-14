// ≈ 原版 scripts/Game/Debris.lua：碎渣与粒子——可收集碎块（pieces）、飞溅碎屑（chips）、粉尘（dust）、金币（coins）、
// 倒料飞块（flyers）。全部是自写的简易弹道（重力 + 地面反弹 + 墙格碰撞），不依赖物理世界。纯逻辑，不 import 'cc'。
//
// 和原版的对应：原版每个碎块是一个场景节点（StaticModel），位置 / 旋转 / 缩放 / 材质随时改；这里每个碎块是一个 Particle 对象，
// 节点上的东西变成“渲染字段”（rx/ry/rz 显示位置、rAngle + rax/ray/raz 显示旋转、sx/sy/sz 缩放、spec 材质、model 模型），
// 在原版改节点的同一时刻改（原版没改节点时渲染字段也不变，比如静止的碎渣）。渲染层每帧遍历 pieces / chips / dust / coins / flyers
// 做实例化绘制即可（rock 模型的网格见 rockMesh，box / cylinder 用引擎自带的方块、圆柱）。
// 对象池照原版（释放的碎块放回池里复用），所以渲染层别长期持有 Particle 引用。
//
// 随机数：random 字段（默认 Math.random），测试里换成和 Lua 同公式的 LCG，调用顺序和原版逐个对应。
// 音效：原版 Debris 不放音效。
// 下标：原版 random(1, n) 取 1 基下标，这里换成 0 基（randInt(1, n) - 1）。
// 代码里写死的常数（速度、尺寸、概率、寿命等）全部照抄原版同名函数，逐行对应。
import { CONFIG } from './data/config'
import type { Wall, WallCellRef } from './wall'
import { MeshBuf, MeshData } from './geom'
import { MatSpec, slotMaterial, dustMaterials, coinMaterial, sparkMaterial, DUST_STEPS } from './mat'

/** 碎渣的模型：rock = 不规则碎石（rockMesh(rock + 1)），box = 方块，cylinder = 圆柱（金币） */
export type ParticleModel = 'rock' | 'box' | 'cylinder'

/** 一个碎块 / 粒子（≈ 原版 Piece） */
export interface Particle {
  // ---- 物理（字段名照原版）
  x: number
  y: number
  z: number
  vx: number
  vy: number
  vz: number
  /** 旋转轴（单位向量）；倒料飞块借用来存终点 */
  ax: number
  ay: number
  az: number
  /** 旋转角（度） */
  angle: number
  /** 自转角速度（度 / 秒） */
  spin: number
  size: number
  /** 卖钱的价值 */
  value: number
  /** 这块碎渣代表几格墙（清运率用） */
  cells: number
  mat: string
  /** 碎渣：1 飞行 2 静止 3 被吸；粉尘：透明度档 1–5（0 = 刚生成）；金币：1 喷出 2 飞向玩家 */
  state: number
  age: number
  life: number
  /** 被远程吸渣器卷入时的吸附飞行速度 */
  pullSpeed: number | null
  /**
   * 球形吸附（≈ 原版 2bf27d7 p.pullMode = "sphere"：黑洞 / 龙卷风 PullSphere）：被吸向 (ptx, pty, ptz)，不算吸渣数；
   * 碎块到了爬塔里直接折现（onTowerSpawn），碎屑到了就消失。合同模式从不设
   */
  pullMode: 'sphere' | null
  ptx: number | null
  pty: number | null
  ptz: number | null
  /** 倒料飞块落进料斗时的回调 */
  onArrive: (() => void) | null
  // ---- 渲染（≈ 原版 node 的位置 / 旋转 / 缩放 / 材质）
  rx: number
  ry: number
  rz: number
  /** 显示旋转：绕 (rax, ray, raz) 转 rAngle 度（轴不一定单位化，同 Urho Quaternion(angle, axis)） */
  rAngle: number
  rax: number
  ray: number
  raz: number
  sx: number
  sy: number
  sz: number
  spec: MatSpec
  model: ParticleModel
  /** rock 模型用第几块（0 基，0–3） */
  rock: number
}

/** 场上的墙（碰撞用）：只要这几个方法 */
export type DebrisWall = Pick<Wall, 'isSolidAt' | 'cellCenter' | 'bounds'> & { vol?: number; cs?: number; incomeMul?: number }

/** 不规则碎石模型个数（原版 Debris.Init 建 4 个） */
export const ROCK_COUNT = 4

const FLYER_AXIS = (() => { const l = Math.hypot(0.3, 1, 0.2); return [0.3 / l, 1 / l, 0.2 / l] })()

function newParticle(model: ParticleModel): Particle {
  return {
    x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, ax: 0, ay: 1, az: 0, angle: 0, spin: 0, size: 0.1, value: 0, cells: 1,
    mat: 'brick', state: 1, age: 0, life: 1, pullSpeed: null, pullMode: null, ptx: null, pty: null, ptz: null, onArrive: null,
    rx: 0, ry: 0, rz: 0, rAngle: 0, rax: 0, ray: 1, raz: 0, sx: 1, sy: 1, sz: 1,
    spec: slotMaterial('brick', 1, false), model, rock: 0,
  }
}

export class DebrisSystem {
  /** 随机数（[0,1)）；测试里换成确定性的 */
  random: () => number = Math.random
  /** 正在飞向吸口 / 玩家的碎渣块数（≈ Debris.suckCount） */
  suckCount = 0
  /**
   * 爬塔「碎渣生成即折现」（原版 2bf27d7 Debris.onTowerSpawn = Tower.OnDebrisSpawn）：设了就不生成可收集碎块，
   * 只出一块小碎屑 + 回调（价值照常算），没有渣土袋 / 粉碎机；退塔时清回 null
   */
  onTowerSpawn: ((x: number, y: number, z: number, value: number, matKey: string, cells: number) => void) | null = null
  walls: DebrisWall[] = []
  /** 可收集碎块 */
  pieces: Particle[] = []
  /** 飞溅碎屑（不可收集，短命） */
  chips: Particle[] = []
  /** 粉尘团 */
  dust: Particle[] = []
  /** 金币粒子 */
  coins: Particle[] = []
  /** 倒料飞块 */
  flyers: Particle[] = []
  private freePieces: Particle[] = []
  private freeChips: Particle[] = []
  private freeDust: Particle[] = []
  private freeCoins: Particle[] = []

  /** ≈ Debris.Init（场景、材质、碎石模型的部分归渲染层） */
  init(walls: DebrisWall[]): void {
    this.walls = walls
  }

  private randInt(m: number, n: number): number {
    return m + Math.floor(this.random() * (n - m + 1))
  }

  private acquire(pool: Particle[], model: ParticleModel): Particle {
    const p = pool.pop()
    if (p) return p
    return newParticle(model)
  }

  /** ≈ 原版 release(p, pool)（2bf27d7 起放回池时清掉球形吸附 / 吸附速度） */
  private release(p: Particle, pool: Particle[]): void {
    p.ptx = null; p.pty = null; p.ptz = null
    p.pullSpeed = null
    p.pullMode = null
    pool.push(p)
  }

  private randAxis(p: Particle): void {
    const R = this.random
    let ax = R() - 0.5, ay = R() - 0.5, az = R() - 0.5
    let l = Math.sqrt(ax * ax + ay * ay + az * az)
    if (l < 1e-4) { ax = 0; ay = 1; az = 0; l = 1 }
    p.ax = ax / l; p.ay = ay / l; p.az = az / l
  }

  /** 原版 placeNode：节点位置 / 旋转跟上物理 */
  private place(p: Particle): void {
    p.rx = p.x; p.ry = p.y; p.rz = p.z
    p.rAngle = p.angle; p.rax = p.ax; p.ray = p.ay; p.raz = p.az
  }

  /** 任何一栋楼这一点是实心的 */
  solidAt(x: number, y: number, z: number): boolean {
    const W = this.walls
    for (let i = 0; i < W.length; i++) if (W[i].isSolidAt(x, y, z)) return true
    return false
  }

  /** 可收集碎块 ≈ Debris.SpawnPiece；超上限时价值并入一块已存在的碎渣 */
  spawnPiece(x: number, y: number, z: number, vx: number, vy: number, vz: number, size: number, value: number, matKey: string, tone: number, cells = 1): void {
    const R = this.random
    if (this.onTowerSpawn) {
      // 原版 2bf27d7 Debris.SpawnPiece：爬塔只出一块小碎屑，价值直接折现
      this.spawnChip(x, y, z, vx, vy, vz, Math.max(0.05, size * 0.45), matKey, tone, false)
      this.onTowerSpawn(x, y, z, value, matKey, cells)
      return
    }
    if (this.pieces.length >= CONFIG.Debris.maxPieces) {
      // 超上限：价值并入一块已存在的碎渣
      const target = this.pieces[this.randInt(1, this.pieces.length) - 1]
      target.value += value
      target.cells += cells
      const s = Math.min(0.62, 0.2 * Math.pow(target.cells / 3, 1 / 3))
      if (s > target.size + 0.02) {
        target.size = s
        target.sx = s; target.sy = s * 0.75; target.sz = s * 0.9
        if (target.state === 2) {
          target.y = Math.max(target.y, s * 0.5)
          this.place(target)
        }
      }
      return
    }
    const p = this.acquire(this.freePieces, 'rock')
    p.model = 'rock'
    p.rock = this.randInt(1, ROCK_COUNT) - 1
    p.x = x; p.y = y; p.z = z
    p.vx = vx; p.vy = vy; p.vz = vz
    p.size = size
    p.value = value
    p.cells = cells
    p.mat = matKey
    p.state = 1
    p.age = 0
    p.angle = R() * 360
    p.spin = 200 + R() * 500
    this.randAxis(p)
    p.spec = slotMaterial(matKey, tone, false)
    p.sx = size; p.sy = size * (0.65 + R() * 0.35); p.sz = size * (0.75 + R() * 0.25)
    this.place(p)
    this.pieces.push(p)
  }

  /** ≈ Debris.PieceCount */
  pieceCount(): number {
    return this.pieces.length
  }

  /**
   * 地上的碎渣按 2 米网格归成堆 ≈ Debris.Piles：{ x, z, value, cells, mat }（存档用；按格数从大到小，最多 max 堆，其余并进最近一堆）。
   * 和原版的差别：格数相同的堆原版 table.sort 不稳定、顺序不定，这里稳定排序（先出现的在前）。
   */
  piles(max: number): { x: number; z: number; value: number; cells: number; mat: string }[] {
    const bins = new Map<string, any>()
    const list: any[] = []
    for (const p of this.pieces) {
      if ((p.value || 0) > 0) {
        const k = Math.floor(p.x / 2) + ':' + Math.floor(p.z / 2)
        let b = bins.get(k)
        if (!b) {
          b = { x: 0, z: 0, value: 0, cells: 0, mat: p.mat, n: 0 }
          bins.set(k, b)
          list.push(b)
        }
        b.x += p.x; b.z += p.z; b.n++
        b.value += p.value; b.cells += p.cells || 1
      }
    }
    for (const b of list) { b.x = b.x / b.n; b.z = b.z / b.n }
    list.sort((a, b) => b.cells - a.cells)
    while (list.length > max) {
      const last = list.pop()
      let best = list[0], bd = Infinity
      for (const b of list) {
        const d = (b.x - last.x) ** 2 + (b.z - last.z) ** 2
        if (d < bd) { best = b; bd = d }
      }
      best.value += last.value; best.cells += last.cells
    }
    return list.map(b => ({ x: b.x, z: b.z, value: b.value, cells: b.cells, mat: b.mat }))
  }

  /** 地上还没吸走的碎渣合计（测试用）≈ Debris.Totals：价值、折合 0.25 米格数 */
  totals(): { value: number; cells: number } {
    let v = 0, c = 0
    for (const p of this.pieces) { v += p.value || 0; c += p.cells || 0 }
    return { value: v, cells: c }
  }

  /** 飞溅碎屑（不可收集，短命）≈ Debris.SpawnChip；spark = 火花（发光材质） */
  spawnChip(x: number, y: number, z: number, vx: number, vy: number, vz: number, size: number, matKey: string, tone: number, spark: boolean): void {
    const R = this.random
    if (this.chips.length >= CONFIG.Debris.maxChips) this.release(this.chips.shift()!, this.freeChips)
    const p = this.acquire(this.freeChips, 'box')
    p.model = 'box'
    p.x = x; p.y = y; p.z = z
    p.vx = vx; p.vy = vy; p.vz = vz
    p.size = size
    p.age = 0
    p.life = spark ? (0.18 + R() * 0.15) : (0.55 + R() * 0.5)
    p.angle = R() * 360
    p.spin = 400 + R() * 600
    this.randAxis(p)
    p.spec = spark ? sparkMaterial() : slotMaterial(matKey, tone, R() < 0.5)
    p.sx = size; p.sy = size; p.sz = size
    this.place(p)
    this.chips.push(p)
  }

  /** 粉尘团 ≈ Debris.SpawnDust（速度不给就随机） */
  spawnDust(x: number, y: number, z: number, size: number, matKey: string, vx?: number | null, vy?: number | null, vz?: number | null): void {
    const R = this.random
    if (this.dust.length >= CONFIG.Debris.maxDust) this.release(this.dust.shift()!, this.freeDust)
    const p = this.acquire(this.freeDust, 'box')
    p.model = 'box'
    p.x = x; p.y = y; p.z = z
    p.vx = vx ?? (R() - 0.5) * 0.6
    p.vy = vy ?? (0.3 + R() * 0.5)
    p.vz = vz ?? (R() - 0.5) * 0.6
    p.size = size
    p.age = 0
    p.life = 0.7 + R() * 0.5
    p.mat = matKey
    p.state = 0
    p.spec = dustMaterials(matKey)[0]
    p.angle = R() * 360
    p.spin = (R() - 0.5) * 90
    this.randAxis(p)
    this.place(p)
    p.sx = size * 0.4; p.sy = size * 0.4; p.sz = size * 0.4
    this.dust.push(p)
  }

  /** 金币粒子：先喷出，再飞向玩家 ≈ Debris.SpawnCoin */
  spawnCoin(x: number, y: number, z: number, vx: number, vy: number, vz: number): void {
    const R = this.random
    if (this.coins.length >= CONFIG.Debris.maxCoins) this.release(this.coins.shift()!, this.freeCoins)
    const p = this.acquire(this.freeCoins, 'cylinder')
    p.model = 'cylinder'
    p.x = x; p.y = y; p.z = z
    p.vx = vx; p.vy = vy; p.vz = vz
    p.age = 0
    p.life = 0.55 + R() * 0.35
    p.state = 1
    p.angle = R() * 360
    p.spin = 500 + R() * 400
    this.randAxis(p)
    p.spec = coinMaterial()
    p.sx = 0.13; p.sy = 0.025; p.sz = 0.13
    this.place(p)
    this.coins.push(p)
  }

  /** 倒料飞块：从玩家飞进粉碎机料斗，到了回调 ≈ Debris.SpawnFlyer */
  spawnFlyer(fromX: number, fromY: number, fromZ: number, toPos: { x: number; y: number; z: number }, matKey: string, tone: number, onArrive: (() => void) | null): void {
    const R = this.random
    const p = this.acquire(this.freeChips, 'box')
    p.model = 'box'
    p.x = fromX; p.y = fromY; p.z = fromZ
    p.vx = fromX; p.vy = fromY; p.vz = fromZ          // 起点
    p.ax = toPos.x; p.ay = toPos.y; p.az = toPos.z     // 终点（复用字段）
    p.age = 0
    p.life = 0.32 + R() * 0.08
    p.angle = R() * 360
    p.spin = 600
    p.size = 0.16
    p.spec = slotMaterial(matKey, tone, false)
    p.sx = 0.16; p.sy = 0.12; p.sz = 0.14
    p.rx = fromX; p.ry = fromY; p.rz = fromZ
    p.onArrive = onArrive
    this.flyers.push(p)
  }

  /** 一格墙被打碎：生成可收集碎块 + 碎屑 ≈ Debris.BreakCell；(nx, ny, nz) 命中面法线（碎块往外飞），power 0..1 冲击强度 */
  breakCell(wall: DebrisWall, cell: WallCellRef, nx: number, ny: number, nz: number, power: number, valueMul: number): void {
    const R = this.random
    const c = wall.cellCenter(cell.x, cell.y, cell.z)
    const cx = c.x, cy = c.y, cz = c.z
    const def = CONFIG.Materials[cell.mat]
    const sp = 1.2 + power * 3.0
    const vol = wall.vol || 1, sz = Math.min(wall.cs || 1, 2)
    const vx = nx * sp * (0.5 + R()) + (R() - 0.5) * 2.2
    const vy = 1.0 + R() * 2.5 + ny * sp
    const vz = nz * sp * (0.5 + R()) + (R() - 0.5) * 2.2
    const size = (0.13 + R() * 0.06) * sz
    this.spawnPiece(cx, cy, cz, vx, vy, vz, size, def.value * valueMul * vol * (wall.incomeMul ?? 1), cell.mat, cell.tone, vol)
    for (let k = 0; k < 2; k++) {
      const a = nx * sp * 1.6 + (R() - 0.5) * 4
      const b = 1.5 + R() * 3
      const d = nz * sp * 1.6 + (R() - 0.5) * 4
      this.spawnChip(cx, cy, cz, a, b, d, 0.04 + R() * 0.04, cell.mat, cell.tone, false)
    }
  }

  /** 墙格塌落（不连地面、太碎不成整块的）：就地往下掉成碎渣 ≈ Debris.Collapse */
  collapse(wall: DebrisWall, cells: WallCellRef[], valueMul: number): void {
    const R = this.random
    const n = cells.length
    if (n === 0) return
    const vol = wall.vol || 1, sz = Math.min(wall.cs || 1, 2)
    let group = n >= 6 ? 3 : 1
    if (this.onTowerSpawn) {
      // 原版 2bf27d7：爬塔直转金币只要上限个飞溅碎屑，避免同帧建销几百个节点（全量格价值照样精确计入）
      const chipCap = Math.min(40, CONFIG.Debris.maxChips)
      if (Math.ceil(n / group) > chipCap) group = Math.ceil(n / chipCap)
    } else {
      const budget = Math.max(CONFIG.Debris.maxPieces - this.pieces.length, 0)
      if (budget > 0 && Math.ceil(n / group) > budget) group = Math.ceil(n / budget)
    }
    // 原版 `wall.incomeMul or 1`：Lua 里 0 不算假（爬塔保留楼 / 整图别的地块 incomeMul = 0 → 不折现），所以这里用 ??（爬塔 M3 修）
    const inc = wall.incomeMul ?? 1
    let i = 0
    while (i < n) {
      const c = cells[i]
      let value = 0
      const last = Math.min(i + group - 1, n - 1)
      for (let k = i; k <= last; k++) value += CONFIG.Materials[cells[k].mat].value * valueMul * vol * inc
      const p = wall.cellCenter(c.x, c.y, c.z)
      const vx = (R() - 0.5) * 0.8, vy = -0.2 - R() * 0.6, vz = (R() - 0.5) * 0.8
      const size = ((group > 1 ? 0.27 : 0.2) + R() * 0.05) * sz
      this.spawnPiece(p.x, p.y, p.z, vx, vy, vz, size, value, c.mat, c.tone, (last - i + 1) * vol)
      i += group
    }
    // 粉尘：沿塌落范围撒几团
    const step = Math.max(1, Math.floor(n / 14))
    for (let k = 0; k < n; k += step) {
      const c = cells[k]
      const p = wall.cellCenter(c.x, c.y, c.z)
      const x = p.x + (R() - 0.5) * 0.4, y = 0.3 + R() * 0.6, z = p.z + (R() - 0.5) * 0.6
      const size = 0.7 + R() * 0.6
      const vx = (R() - 0.5) * 1.6, vy = 0.5 + R() * 0.6, vz = (R() - 0.5) * 1.6
      this.spawnDust(x, y, z, size, c.mat, vx, vy, vz)
    }
  }

  private integrateBallistic(p: Particle, dt: number, collide: boolean): void {
    p.vy = p.vy - CONFIG.Debris.gravity * dt
    let nx = p.x + p.vx * dt, ny = p.y + p.vy * dt, nz = p.z + p.vz * dt
    const half = p.size * 0.5
    if (collide && this.solidAt(nx, ny, nz)) {
      if (p.vy < 0 && !this.solidAt(p.x, p.y, p.z) && this.solidAt(p.x, ny, p.z)) {
        // 落在墙顶上
        ny = p.y
        p.vy = 0
        p.vx = p.vx * 0.5; p.vz = p.vz * 0.5
      } else {
        nx = p.x; nz = p.z
        p.vx = -p.vx * 0.3; p.vz = -p.vz * 0.3
        if (this.solidAt(nx, ny, nz)) { ny = p.y; p.vy = 0 }
      }
    }
    if (ny < half) {
      ny = half
      if (p.vy < -2.0) p.vy = -p.vy * 0.25
      else p.vy = 0
      p.vx = p.vx * 0.55; p.vz = p.vz * 0.55
      p.spin = p.spin * 0.5
    }
    p.x = nx; p.y = ny; p.z = nz
    p.angle = p.angle + p.spin * dt
  }

  /**
   * 远程涡轮吸渣器：沿准星射线把射程与覆盖半径内的碎渣强力卷入吸入态 ≈ Debris.PullCone。
   * 返回本次新卷入的块数、当前空中飞向吸口的总块数。
   */
  pullCone(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, range: number, coneR: number,
    pullSpeed: number | null, maxPull: number | null, canSuck: () => boolean): { grabbed: number; active: number } {
    let grabbed = 0
    const cap = maxPull || 24
    const P = this.pieces
    for (let i = 0; i < P.length; i++) {
      const p = P[i]
      if (p.state !== 3 && p.age > 0.10) {
        if (this.suckCount >= cap || !canSuck()) break
        const rx = p.x - ox, ry = p.y - oy, rz = p.z - oz
        const proj = rx * dx + ry * dy + rz * dz
        if (proj >= 0.15 && proj <= range) {
          const px = rx - dx * proj, py = ry - dy * proj, pz = rz - dz * proj
          const perp2 = px * px + py * py + pz * pz
          const u = proj / range
          // 近处保留保底吸口宽，远处按锥角展开覆盖大片碎渣堆
          const rad = Math.max(1.05, coneR * (0.42 + 0.68 * u))
          if (perp2 <= rad * rad) {
            p.state = 3
            p.life = 0
            p.pullSpeed = pullSpeed || 24.0
            p.vx = p.vx * 0.2 - dx * 2.5
            p.vy = Math.max(p.vy * 0.2, 2.2)
            p.vz = p.vz * 0.2 - dz * 2.5
            this.suckCount++
            grabbed++
          }
        }
      }
    }
    return { grabbed, active: this.suckCount }
  }

  /**
   * 把球形范围内的碎渣和飞溅碎屑吸向中心点（黑洞 / 龙卷风）≈ 原版 2bf27d7 Debris.PullSphere（第 541–591 行）：
   * 已在球形吸附的只改目标点 / 速度（在球里才改），新进球的碎块（没在被吸的）转成被吸、速度 × 0.25；碎屑寿命至少再撑 1.2 秒。
   * 到了中心：碎块在爬塔里直接折现（onTowerSpawn）、合同模式照常收集回调，碎屑消失（见 update）。
   * 返回 [本次新卷入数, 当前球形吸附中的总数]
   */
  pullSphere(cx: number, cy: number, cz: number, radius?: number | null, strength?: number | null): [number, number] {
    const r = Math.max(0.25, radius ?? 8.0)
    const r2 = r * r
    const sp = Math.max(4.0, (typeof strength === 'number' && !isNaN(strength)) ? strength : 24.0)
    let grabbed = 0
    let active = 0
    for (const p of this.pieces) {
      const rx = p.x - cx, ry = p.y - cy, rz = p.z - cz
      const inSphere = (rx * rx + ry * ry + rz * rz) <= r2
      if (p.state === 3 && p.pullMode === 'sphere') {
        if (inSphere) {
          p.ptx = cx; p.pty = cy; p.ptz = cz
          p.pullSpeed = sp
        }
        active++
      } else if (p.state !== 3 && inSphere) {
        p.state = 3
        p.life = 0.0
        p.pullMode = 'sphere'
        p.ptx = cx; p.pty = cy; p.ptz = cz
        p.pullSpeed = sp
        p.vx = p.vx * 0.25; p.vy = p.vy * 0.25; p.vz = p.vz * 0.25
        grabbed++
        active++
      }
    }
    for (const p of this.chips) {
      const rx = p.x - cx, ry = p.y - cy, rz = p.z - cz
      const inSphere = (rx * rx + ry * ry + rz * rz) <= r2
      if (p.pullMode === 'sphere') {
        if (inSphere) {
          p.ptx = cx; p.pty = cy; p.ptz = cz
          p.pullSpeed = sp
          p.life = Math.max(p.life, p.age + 1.2)
        }
        active++
      } else if (inSphere) {
        p.pullMode = 'sphere'
        p.ptx = cx; p.pty = cy; p.ptz = cz
        p.pullSpeed = sp
        p.life = Math.max(p.life, p.age + 1.2)
        grabbed++
        active++
      }
    }
    return [grabbed, active]
  }

  /**
   * 每帧更新 ≈ Debris.Update。dt 模拟时间；(px, py, pz) 玩家脚底；magnetR 吸附半径；
   * onCollect(value, mat, cells) 碎渣吸到时回调；suckTarget 吸渣器吸口（不给就飞向玩家胸口）。
   */
  update(dt: number, px: number, py: number, pz: number, magnetR: number, canSuck: () => boolean,
    onCollect: (value: number, mat: string, cells: number) => void, suckTarget?: { x: number; y: number; z: number } | null): void {
    const tx = suckTarget ? suckTarget.x : px
    const ty = suckTarget ? suckTarget.y : (py + 1.0)
    const tz = suckTarget ? suckTarget.z : pz
    const mr2 = magnetR * magnetR
    const collectD = suckTarget ? 0.58 : 0.45
    // 可收集碎块
    const P = this.pieces
    let i = 0
    while (i < P.length) {
      const p = P[i]
      p.age += dt
      let removed = false
      if (p.state === 3) {
        // 原版 2bf27d7：球形吸附（黑洞 / 龙卷风）的目标是漩涡中心、0.65 米算到，不算吸渣数；爬塔里到了直接折现
        const isSphere = p.pullMode === 'sphere'
        const goalX = isSphere ? p.ptx! : tx
        const goalY = isSphere ? p.pty! : ty
        const goalZ = isSphere ? p.ptz! : tz
        const arriveD = isSphere ? 0.65 : collectD
        const dx = goalX - p.x, dy = goalY - p.y, dz = goalZ - p.z
        const d = Math.sqrt(dx * dx + dy * dy + dz * dz)
        if (d < arriveD) {
          if (!isSphere) this.suckCount = Math.max(this.suckCount - 1, 0)
          p.pullSpeed = null
          if (isSphere && this.onTowerSpawn) this.onTowerSpawn(goalX, goalY, goalZ, p.value, p.mat, p.cells)
          else onCollect(p.value, p.mat, p.cells)
          this.release(p, this.freePieces)
          P[i] = P[P.length - 1]
          P.pop()
          removed = true
        } else {
          // 朝吸口 / 玩家（球形吸附：漩涡中心）加速，同时把切向速度慢慢收掉，避免绕圈
          p.life += dt
          const maxSp = p.pullSpeed || 16.0
          const k = Math.min(dt * (maxSp > 20 ? 8.5 : 5.0), 0.72)
          const want = Math.min(maxSp, 6 + p.life * (maxSp * 1.15))
          p.vx = p.vx * (1 - k) + dx / d * want * k
          p.vy = p.vy * (1 - k) + dy / d * want * k
          p.vz = p.vz * (1 - k) + dz / d * want * k
          const sp = Math.sqrt(p.vx * p.vx + p.vy * p.vy + p.vz * p.vz)
          if (sp > maxSp) { p.vx = p.vx / sp * maxSp; p.vy = p.vy / sp * maxSp; p.vz = p.vz / sp * maxSp }
          p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt
          p.angle += (maxSp > 20 ? 1080 : 720) * dt
          const s = p.size * Math.max(0.32, Math.min(1.0, d / 1.4))
          p.sx = s; p.sy = s; p.sz = s
          this.place(p)
        }
      } else {
        if (p.state === 1) {
          this.integrateBallistic(p, dt, true)
          const sp2 = p.vx * p.vx + p.vy * p.vy + p.vz * p.vz
          if (p.y <= p.size * 0.5 + 0.001 && sp2 < 0.3) {
            p.state = 2
            p.vx = 0; p.vy = 0; p.vz = 0
          }
          this.place(p)
        } else if (p.state === 2 && p.y > p.size * 0.5 + 0.01 && !this.solidAt(p.x, p.y - p.size, p.z)) {
          p.state = 1   // 下面的墙没了，继续掉
        }
        if (p.age > 0.35) {
          const dx = px - p.x, dy = (py + 1.0) - p.y, dz = pz - p.z
          if (dx * dx + dy * dy * 0.25 + dz * dz < mr2 && canSuck()) {
            p.state = 3
            p.life = 0
            p.pullSpeed = null
            p.vx = p.vx * 0.3; p.vy = 2.5; p.vz = p.vz * 0.3
            this.suckCount++
          }
        }
      }
      if (!removed) i++
    }

    // 碎屑
    const CH = this.chips
    i = 0
    while (i < CH.length) {
      const p = CH[i]
      p.age += dt
      if (p.pullMode === 'sphere' && p.ptx != null) {
        // 原版 2bf27d7：球形吸附的碎屑直奔漩涡中心（0.55 米内或到寿命就消失），缩放不再变
        const dx = p.ptx - p.x, dy = p.pty! - p.y, dz = p.ptz! - p.z
        const d = Math.sqrt(dx * dx + dy * dy + dz * dz)
        if (d < 0.55 || p.age >= p.life) {
          this.release(p, this.freeChips)
          CH.splice(i, 1)
        } else {
          p.life = Math.max(p.life, p.age + 0.4)
          const maxSp = p.pullSpeed || 24.0
          const k = Math.min(dt * 8.0, 0.72)
          p.vx = p.vx * (1 - k) + (dx / d) * maxSp * k
          p.vy = p.vy * (1 - k) + (dy / d) * maxSp * k
          p.vz = p.vz * (1 - k) + (dz / d) * maxSp * k
          p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt
          p.angle += p.spin * dt
          this.place(p)
          i++
        }
      } else if (p.age >= p.life) {
        this.release(p, this.freeChips)
        CH.splice(i, 1)
      } else {
        this.integrateBallistic(p, dt, false)
        const k = 1.0 - Math.pow(p.age / p.life, 2)
        const s = p.size * Math.max(k, 0.05)
        p.sx = s; p.sy = s; p.sz = s
        this.place(p)
        i++
      }
    }

    // 粉尘
    const D = this.dust
    const NS = DUST_STEPS.length
    i = 0
    while (i < D.length) {
      const p = D[i]
      p.age += dt
      if (p.age >= p.life) {
        this.release(p, this.freeDust)
        D.splice(i, 1)
      } else {
        const f = p.age / p.life
        p.vx = p.vx * (1 - dt * 1.5); p.vz = p.vz * (1 - dt * 1.5)
        p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt
        const s = p.size * (0.4 + 0.6 * (1 - Math.pow(1 - f, 2)))
        p.angle += p.spin * dt
        this.place(p)
        p.sx = s; p.sy = s * 0.85; p.sz = s
        const stage = Math.min(NS, 1 + Math.floor(f * NS))
        if (stage !== p.state) {
          p.state = stage
          p.spec = dustMaterials(p.mat)[stage - 1]
        }
        i++
      }
    }

    // 金币
    const CO = this.coins
    i = 0
    while (i < CO.length) {
      const p = CO[i]
      p.age += dt
      if (p.state === 1) {
        this.integrateBallistic(p, dt, false)
        if (p.age > p.life) p.state = 2
        this.place(p)
        i++
      } else {
        const dx = tx - p.x, dy = ty + 0.4 - p.y, dz = tz - p.z
        const d = Math.sqrt(dx * dx + dy * dy + dz * dz)
        if (d < 0.5) {
          this.release(p, this.freeCoins)
          CO.splice(i, 1)
        } else {
          const sp = 9 + p.age * 12
          p.x += dx / d * sp * dt; p.y += dy / d * sp * dt; p.z += dz / d * sp * dt
          p.angle += p.spin * dt
          this.place(p)
          i++
        }
      }
    }

    // 倒料飞块
    const F = this.flyers
    i = 0
    while (i < F.length) {
      const p = F[i]
      p.age += dt
      const f = Math.min(p.age / p.life, 1.0)
      const x = p.vx + (p.ax - p.vx) * f
      const z = p.vz + (p.az - p.vz) * f
      const y = p.vy + (p.ay - p.vy) * f + Math.sin(f * Math.PI) * 1.1
      p.angle += p.spin * dt
      p.rx = x; p.ry = y; p.rz = z
      p.rAngle = p.angle; p.rax = FLYER_AXIS[0]; p.ray = FLYER_AXIS[1]; p.raz = FLYER_AXIS[2]
      if (f >= 1.0) {
        const cb = p.onArrive
        p.onArrive = null
        this.release(p, this.freeChips)
        F.splice(i, 1)
        if (cb) cb()
      } else {
        i++
      }
    }
  }

  /** 换场地：清掉所有碎渣、碎屑、烟尘、金币、倒料飞块（已经倒出去的料照样回调进粉碎机）≈ Debris.ClearAll */
  clearAll(): void {
    for (const p of this.pieces) this.release(p, this.freePieces)
    this.pieces = []
    for (const p of this.chips) this.release(p, this.freeChips)
    this.chips = []
    for (const p of this.dust) this.release(p, this.freeDust)
    this.dust = []
    for (const p of this.coins) this.release(p, this.freeCoins)
    this.coins = []
    // 同原版：回调里新倒出的料也在这一轮里处理掉（原版 ipairs 会走到新追加的）
    const fl = this.flyers
    for (let i = 0; i < fl.length; i++) {
      const p = fl[i]
      const cb = p.onArrive
      p.onArrive = null
      this.release(p, this.freeChips)
      if (cb) cb()
    }
    this.flyers = []
    this.suckCount = 0
  }

  /** 墙重新砌起时，把压在墙里的碎渣推出来 ≈ Debris.ClearInside */
  clearInside(wall: DebrisWall): void {
    const [x0, , z0, x1, y1, z1] = wall.bounds()
    for (const p of this.pieces) {
      if (p.x > x0 && p.x < x1 && p.z > z0 && p.z < z1 && p.y < y1 + 0.5) {
        const cz = (z0 + z1) * 0.5
        if (p.z < cz) p.z = z0 - 0.25; else p.z = z1 + 0.25
        p.y = Math.max(p.y, p.size * 0.5)
        p.state = 1
        this.place(p)
      }
    }
  }
}

/** 全局一份（≈ 原版模块级的 Debris） */
export const Debris = new DebrisSystem()

/**
 * 不规则碎石模型（≈ Debris.lua buildRock(seed)）：二十面体顶点随机伸缩、平面着色，半径约 0.25–0.4（乘碎块缩放）。
 * seed 1–4（原版建 4 个）；碎块的 rock 字段 r 用 rockMesh(r + 1)。
 */
export function rockMesh(seed: number): MeshData {
  const t = (1 + Math.sqrt(5)) / 2
  const V = [[-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0], [0, -1, t], [0, 1, t],
    [0, -1, -t], [0, 1, -t], [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1]]
  const F = [[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4],
    [11, 10, 2], [10, 7, 6], [7, 1, 8], [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9],
    [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]]
  let rnd = seed * 9301 + 49297
  const r01 = () => {
    rnd = (Math.imul(rnd, 1103515245) + 12345) & 0x7fffffff
    return rnd / 2147483648
  }
  const P: number[][] = []
  for (const v of V) {
    const l = Math.sqrt(v[0] * v[0] + v[1] * v[1] + v[2] * v[2])
    const k = (0.62 + r01() * 0.5) * 0.5 / l
    P.push([v[0] * k, v[1] * k * (0.7 + r01() * 0.25), v[2] * k])
  }
  const buf = new MeshBuf({}, 64, 64)
  buf.reserve(60, 60)
  for (const f of F) {
    const a = P[f[0]]
    let b = P[f[1]], c = P[f[2]]
    const e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], e2 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]]
    let n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]]
    const l = Math.hypot(n[0], n[1], n[2]) || 1
    n = n.map(v => v / l)
    const mid = [a[0] + b[0] + c[0], a[1] + b[1] + c[1], a[2] + b[2] + c[2]]
    if (n[0] * mid[0] + n[1] * mid[1] + n[2] * mid[2] < 0) { const s = b; b = c; c = s; n = n.map(v => -v) }
    const i0 = buf.vertex(a[0], a[1], a[2], n[0], n[1], n[2])
    const i1 = buf.vertex(b[0], b[1], b[2], n[0], n[1], n[2])
    const i2 = buf.vertex(c[0], c[1], c[2], n[0], n[1], n[2])
    buf.tri(i0, i1, i2)
  }
  return buf.finish()!
}
