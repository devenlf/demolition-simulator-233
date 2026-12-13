// ≈ 原版 scripts/Game/Collapse.lua：整块坍塌——失去支撑的格子按 8³ 切块（有外壳的楼按碎块锚点切），整块抖动 → 翻着往下掉 →
// 落地 / 砸到下面的结构摔成碎渣（交给 Debris），并回调 onImpact（主流程拿去砸坏下面的结构、震屏）、onPlayerHit（砸到玩家）；
// 高耸结构（烟囱、水塔）整体倾倒：Topple → 绕铰点转 → 落地沿倒向铺一路碎渣，回调 onTopple。纯逻辑，不 import 'cc'。
//
// 渲染（原版每个整块 / 倒塌体是一个 CustomGeometry 节点）：
//   - 每个 FallingChunk / ToppleBody 带 mesh（CellsMesh：solid / alpha / skin 三份 MeshData，顶点相对节点原点），
//     节点原点：整块 = 重心（gcx, gcy, gcz 对应的世界点），倒塌体 = 铰点（pivot）；
//   - 每帧读 rx / ry / rz（显示位置，抖动时带随机偏移）和 rot（四元数，Urho 数值约定，见 geom.ts）；
//   - onAdd(body) / onRemove(body) 回调：建 / 删节点（也可以每帧对 chunks / topples 列表按 id 同步）。
// 音效：onSfx(name, opts)（原版 Sfx.Play），名字照原版：rubble_fall、collapse_big。
// 随机数：random 字段（默认 Math.random；测试里换成和 Lua 同公式的 LCG），调用顺序和原版逐个对应。
// 时间预算：clock()（秒），原版用 os.clock 控制每帧建几个整块。
// 代码里写死的常数（速度、尺寸、概率、寿命等）全部照抄原版同名函数，逐行对应。
import { CONFIG } from './data/config'
import * as Synty from './synty'
import type { Wall, WallCellRef } from './wall'
import { emitFaces, FACES } from './wall'
import { MeshBuf, MeshData, Quat, quatAngleAxis, quatFromTo, quatIdentity, quatRotate } from './geom'
import { slotMaterial, keyBytes, MatSpec } from './mat'
import { Debris, DebrisSystem } from './debris'

/** 一组格子做成的整体网格（顶点相对节点原点）；格式同 wall.ts 的 ChunkMesh（solid / alpha 带顶点色和材质分段，skin 是外壳） */
export interface CellsMesh {
  solid: MeshData | null
  alpha: MeshData | null
  skin: MeshData | null
}

/** 正在掉的整块（≈ 原版 FallingChunk） */
export interface FallingChunk {
  kind: 'chunk'
  id: number
  wall: Wall
  /** 爬塔超武的配额来源（原版 2bf27d7 ch.quota：落地砸击也算进这个配额；合同模式 / 普通塌落为空） */
  quota?: any
  cells: WallCellRef[]
  mesh: CellsMesh
  px: number
  py: number
  pz: number
  vx: number
  vy: number
  vz: number
  /** 水平翻转轴 */
  ax: number
  az: number
  /** 翻转角（度） */
  angle: number
  angVel: number
  state: 'shake' | 'fall'
  t: number
  shakeTime: number
  /** 底面相对中心的高度（负数） */
  minY: number
  /** 半宽 */
  hx: number
  hy: number
  hz: number
  /** 已下落距离 */
  fell: number
  hitPlayer: boolean
  valueMul: number
  /** 下落前的中心（结构局部坐标，米） */
  gcx: number
  gcy: number
  gcz: number
  /** 显示位置（世界） */
  rx: number
  ry: number
  rz: number
  /** 显示旋转 */
  rot: Quat
}

/** 整体倾倒的高耸结构（≈ 原版 ToppleBody） */
export interface ToppleBody {
  kind: 'topple'
  id: number
  wall: Wall
  /** 同 FallingChunk.quota */
  quota?: any
  cells: WallCellRef[]
  mesh: CellsMesh
  /** 铰点（世界） */
  px: number
  py: number
  pz: number
  /** 铰点（结构局部米） */
  ox: number
  oy: number
  oz: number
  /** 倾倒方向（水平单位向量） */
  dx: number
  dz: number
  theta: number
  omega: number
  /** 高度（米） */
  L: number
  valueMul: number
  hitPlayer: boolean
  rx: number
  ry: number
  rz: number
  rot: Quat
}

interface Pending { wall: Wall; cells: WallCellRef[]; shake: boolean; valueMul: number; quota?: any }

/**
 * 把一组格子（结构局部格子坐标）做成一个可整体移动的网格；顶点相对 (offX, offY, offZ)（结构局部米）≈ Collapse.BuildGeometry。
 * 外壳楼：朝外的一面由外壳盖住，只画断开处（原本是实心的格子）和朝房间的面，外加这些格子所属碎块的外壳三角形。
 * random 用来决定每个材质槽开不开裂（原版 random() < 0.35，每个槽一次）。
 */
export function buildCellsMesh(wall: Wall, cells: WallCellRef[], set: Set<number> | null, offX: number, offY: number, offZ: number,
  random: () => number = Math.random): CellsMesh {
  const nx = wall.nx, ny = wall.ny, nz = wall.nz
  if (!set) {
    set = new Set()
    for (const c of cells) set.add(c.x + nx * (c.y + ny * c.z))
  }
  const groups = new Map<number, { spec: MatSpec; list: number[]; mat: string; tone: number; cracked: boolean; slot: number }>()
  const order: { spec: MatSpec; list: number[]; mat: string; tone: number; cracked: boolean; slot: number }[] = []
  const skinned = wall.skin !== undefined
  const kinds = wall.kinds
  for (const c of cells) {
    const kb = keyBytes(c.mat)
    // 原版槽号 (#mat*1000 + mat:byte(1))*100 + tone：长度和首字母相同的材质（sheet / steel）会并进同一组、用先出现那种的颜色，照搬
    const slot = (kb.len * 1000 + kb.first) * 100 + c.tone
    let g = groups.get(slot)
    if (!g) {
      const cracked = random() < 0.35
      g = { spec: slotMaterial(c.mat, c.tone, cracked), list: [], mat: c.mat, tone: c.tone, cracked, slot }
      groups.set(slot, g)
      order.push(g)
    }
    for (let fi = 0; fi < 6; fi++) {
      const d = FACES[fi].n
      const ax = c.x + d[0], ay = c.y + d[1], az = c.z + d[2]
      const inside = ax >= 0 && ax < nx && ay >= 0 && ay < ny && az >= 0 && az < nz
      const j = ax + nx * (ay + ny * az)
      let emit: boolean
      if (skinned) {
        emit = inside && !set.has(j) && (wall.cellb[j] >= 4 || (kinds !== undefined && Synty.isRoomAir(kinds[j])))
      } else {
        emit = !inside || !set.has(j)
      }
      if (emit) g.list.push(fi, c.x, c.y, c.z)
    }
  }
  // 外壳：这些格子所属的碎块
  const pieces: number[] = []
  if (skinned && wall.pieceOf) {
    const seen = new Set<number>()
    for (const c of cells) {
      const p = wall.pieceOf[c.x + nx * (c.y + ny * c.z)]
      if (p >= 0 && !seen.has(p)) { seen.add(p); pieces.push(p) }
    }
  }
  const solid = new MeshBuf({ color: true }, 256, 384)
  const alpha = new MeshBuf({ color: true }, 64, 96)
  for (const g of order) {
    const buf = g.spec.kind === 'alpha' ? alpha : solid
    const start = buf.ni
    emitFaces(buf, g.list, offX, offY, offZ, wall.jitter, wall.cell, g.spec)
    buf.groups.push({ start, count: buf.ni - start, slot: g.slot, mat: g.mat, tone: g.tone, cracked: g.cracked, smooth: false, spec: g.spec })
  }
  let skin: MeshData | null = null
  if (pieces.length > 0 && wall.skin) {
    const sb = new MeshBuf({ uv: true }, 256, 256)
    Synty.emitSkin(sb, wall.skin, pieces, offX, offY, offZ)
    skin = sb.finish()
  }
  return { solid: solid.finish(), alpha: alpha.finish(), skin }
}

const tmpV = { x: 0, y: 0, z: 0 }

export class CollapseSystem {
  /** 随机数（[0,1)） */
  random: () => number = Math.random
  /** 时钟（秒），给 flushPending 控制时间预算 */
  clock: () => number = () => (typeof performance !== 'undefined' ? performance.now() : Date.now()) / 1000
  /** 碎渣系统（默认全局那份） */
  debris: DebrisSystem = Debris
  walls: Wall[] = []
  /** 正在抖 / 掉的整块 */
  chunks: FallingChunk[] = []
  /** 排队等着建的整块 */
  pending: Pending[] = []
  /** 正在倒的高耸结构 */
  topples: ToppleBody[] = []
  private nextId = 1

  /** 整体倾倒落地：(落点 x, z, 方向 dx, dz, 长度) */
  onTopple: ((x: number, z: number, dx: number, dz: number, length: number) => void) | null = null
  /** 落地冲击：(x, y, z, 格数, 速度, 配额来源)（配额来源 = spawn / topple 时给的 quota，原版 2bf27d7 第 417 / 545 行） */
  onImpact: ((x: number, y: number, z: number, cells: number, speed: number, quota?: any) => void) | null = null
  /** 砸到玩家（倾倒体砸到时参数为 null） */
  onPlayerHit: ((chunk: FallingChunk | null) => void) | null = null
  /** 音效（原版 Sfx.Play(name, opts)） */
  onSfx: ((name: string, opts: { gain?: number; minGap?: number }) => void) | null = null
  /** 渲染：新建了一个整块 / 倒塌体 */
  onAdd: ((body: FallingChunk | ToppleBody) => void) | null = null
  /** 渲染：整块 / 倒塌体没了 */
  onRemove: ((body: FallingChunk | ToppleBody) => void) | null = null

  /** ≈ Collapse.Init（场景部分归渲染层） */
  init(walls: Wall[]): void {
    this.walls = walls
  }

  private randInt(m: number, n: number): number {
    return m + Math.floor(this.random() * (n - m + 1))
  }

  private sfx(name: string, opts: { gain?: number; minGap?: number }): void {
    if (this.onSfx) this.onSfx(name, opts)
  }

  /** 还在塌（排队、下落、倾倒）的块折算成碎渣（存档用，按落地处理）≈ Collapse.PendingDebris */
  pendingDebris(): { x: number; z: number; value: number; cells: number }[] {
    const out: { x: number; z: number; value: number; cells: number }[] = []
    const add = (x: number, z: number, list: WallCellRef[], valueMul: number, vol: number) => {
      let v = 0, n = 0
      for (const c of list) { v += CONFIG.Materials[c.mat].value * valueMul; n++ }
      if (n > 0) out.push({ x, z, value: v, cells: n * vol })
    }
    for (const p of this.pending) {
      const c = p.cells[0]
      if (c) {
        const w = p.wall.cellCenter(c.x, c.y, c.z)
        add(w.x, w.z, p.cells, p.valueMul * p.wall.vol, p.wall.vol)
      }
    }
    for (const ch of this.chunks) add(ch.px, ch.pz, ch.cells, ch.valueMul, ch.wall.vol)
    for (const tb of this.topples) add(tb.px, tb.pz, tb.cells, tb.valueMul, tb.wall.vol)
    return out
  }

  /**
   * 切层 / 退塔清场前，把还在排队 / 下落 / 倾倒的块按材质价值结算（爬塔碎渣即时折现，清掉会丢钱）≈ 原版 2bf27d7 Collapse.FlushPendingCoins；
   * 返回合计价值（payFn 拿到的是原始小数，由 Tower.settleDeferredCoins 取整入账）
   */
  flushPendingCoins(payFn?: ((amount: number) => void) | null): number {
    if (this.pending.length === 0 && this.chunks.length === 0 && this.topples.length === 0) return 0
    let total = 0
    const sum = (cells: WallCellRef[], mul: number) => {
      if (!cells || mul <= 0) return
      for (const c of cells) {
        const def = CONFIG.Materials[c.mat]
        if (def && def.value) total += def.value * mul
      }
    }
    for (const p of this.pending) sum(p.cells, (p.valueMul ?? 1) * (p.wall ? p.wall.vol : 1) * (p.wall ? (p.wall.incomeMul ?? 1) : 1))
    for (const ch of this.chunks) sum(ch.cells, ch.valueMul || 0)
    for (const tb of this.topples) sum(tb.cells, tb.valueMul || 0)
    if (total > 0 && payFn) payFn(total)
    return total
  }

  /** 正在掉的 + 排队的整块数 ≈ Collapse.Count */
  count(): number {
    return this.chunks.length + this.pending.length
  }

  /** ≈ Collapse.ToppleCount */
  toppleCount(): number {
    return this.topples.length
  }

  private solidAt(x: number, y: number, z: number): boolean {
    const W = this.walls
    for (let i = 0; i < W.length; i++) if (W[i].isSolidAt(x, y, z)) return true
    return false
  }

  /** 用一组格子建一个整块（原版 makeChunk） */
  private makeChunk(wall: Wall, cells: WallCellRef[], shake: boolean, valueMul: number, quota?: any): void {
    const R = this.random
    const nx = wall.nx, ny = wall.ny
    const set = new Set<number>()
    let sx = 0, sy = 0, sz = 0
    let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity
    for (const c of cells) {
      set.add(c.x + nx * (c.y + ny * c.z))
      sx += c.x; sy += c.y; sz += c.z
      if (c.x < x0) x0 = c.x; if (c.y < y0) y0 = c.y; if (c.z < z0) z0 = c.z
      if (c.x > x1) x1 = c.x; if (c.y > y1) y1 = c.y; if (c.z > z1) z1 = c.z
    }
    const n = cells.length
    const C = wall.cell
    // 中心（格子坐标，含 0.5 偏移后乘 C 是局部米数）
    const gcx = (sx / n + 0.5) * C, gcy = (sy / n + 0.5) * C, gcz = (sz / n + 0.5) * C
    const mesh = buildCellsMesh(wall, cells, set, gcx, gcy, gcz, R)
    const px = wall.ox + gcx, py = wall.oy + gcy, pz = wall.oz + gcz
    // 随机水平翻转轴
    const a = R() * Math.PI * 2
    const vx = (R() - 0.5) * 0.6
    const vz = (R() - 0.5) * 0.6
    const angVel = 12 + R() * 30
    const shakeTime = shake ? (CONFIG.Collapse.shakeTime * (0.8 + R() * 0.5)) : 0.0
    const ch: FallingChunk = {
      kind: 'chunk', id: this.nextId++, wall, cells, mesh,
      px, py, pz, vx, vy: 0, vz,
      ax: Math.cos(a), az: Math.sin(a), angle: 0, angVel,
      state: shake ? 'shake' : 'fall', t: 0, shakeTime,
      minY: y0 * C - gcy, hx: (x1 - x0 + 1) * C * 0.5, hy: (y1 - y0 + 1) * C * 0.5, hz: (z1 - z0 + 1) * C * 0.5,
      fell: 0, hitPlayer: false, valueMul: valueMul * wall.vol * (wall.incomeMul ?? 1), gcx, gcy, gcz,
      rx: px, ry: py, rz: pz, rot: quatIdentity(),
    }
    if (quota != null) ch.quota = quota
    this.chunks.push(ch)
    if (this.onAdd) this.onAdd(ch)
  }

  /** 按时间预算建排队中的整块（秒）；至少建一个 ≈ Collapse.FlushPending */
  flushPending(budget: number): void {
    const t0 = this.clock()
    let n = 0
    while (this.pending.length > 0) {
      const p = this.pending.shift()!
      this.makeChunk(p.wall, p.cells, p.shake, p.valueMul, p.quota)
      n++
      if (this.clock() - t0 > budget && n >= 1) break
    }
  }

  /**
   * 失去支撑的格子（已从网格移除）交给这里 ≈ Collapse.Spawn：按 blockSize³ 切块（同一碎块的格子一定同组）→ 整块下落；
   * 太小的（< minChunk 格）或整块数到上限的直接就地碎成碎渣（Debris.collapse）。一次塌得多（≥ shakeMinCells）先抖动预警、掉灰。
   */
  spawn(wall: Wall, cells: WallCellRef[], valueMul: number, quota?: any): void {
    const R = this.random
    const CC = CONFIG.Collapse
    const total = cells.length
    if (total === 0) return
    const shake = total >= CC.shakeMinCells
    const B = CC.blockSize
    // 按 8³ 块分组（同一块内的格子一起掉）
    const blocks = new Map<number, WallCellRef[]>()
    const keys: number[] = []
    for (const c of cells) {
      const k = wall.groupKey(c, B)
      let list = blocks.get(k)
      if (!list) { list = []; blocks.set(k, list); keys.push(k) }
      list.push(c)
    }
    const loose: WallCellRef[] = []
    for (const k of keys) {
      const list = blocks.get(k)!
      if (list.length >= CC.minChunk && this.chunks.length + this.pending.length < CC.maxChunks) {
        // 大楼整栋塌时一次要建上百个整块：排队，每帧按时间预算建一部分（避免卡一大帧）
        this.pending.push(quota != null ? { wall, cells: list, shake, valueMul, quota } : { wall, cells: list, shake, valueMul })
      } else {
        for (const c of list) loose.push(c)
      }
    }
    if (!this.debris.onTowerSpawn) this.flushPending(0.004) // 原版 2bf27d7：爬塔里排队的整块交给每帧预算建
    if (loose.length > 0) this.debris.collapse(wall, loose, valueMul)
    if (shake) {
      this.sfx('rubble_fall', { gain: 0.45, minGap: 0.2 })
      // 预警：塌落区域下方掉灰
      const step = Math.max(1, Math.floor(total / 10))
      for (let k = 0; k < total; k += step) {
        const c = cells[k]
        const p = wall.cellCenter(c.x, c.y, c.z)
        const size = 0.35 + R() * 0.3
        const vx = (R() - 0.5) * 0.3
        const vz = (R() - 0.5) * 0.3
        this.debris.spawnDust(p.x, p.y - 0.2, p.z, size, c.mat, vx, -0.6, vz)
      }
    }
  }

  /** 整块摔碎：每个格子按当前旋转换到世界坐标，三格一块生成碎渣（原版 shatter） */
  private shatter(ch: FallingChunk, speed: number): void {
    const R = this.random
    const D = this.debris
    const q = ch.rot
    const wall = ch.wall
    const cells = ch.cells
    const n = cells.length
    let group = n >= 6 ? 3 : 1
    if (D.onTowerSpawn && Math.ceil(n / group) > 16) group = Math.ceil(n / 16) // 原版 2bf27d7：爬塔直转金币，碎屑最多 16 块
    const C = wall.cell, vol = wall.vol, sz = Math.min(wall.cs, 2)
    let i = 0
    while (i < n) {
      const c = cells[i]
      const last = Math.min(i + group - 1, n - 1)
      let value = 0
      for (let k = i; k <= last; k++) value += CONFIG.Materials[cells[k].mat].value * ch.valueMul
      quatRotate(q, (c.x + 0.5) * C - ch.gcx, (c.y + 0.5) * C - ch.gcy, (c.z + 0.5) * C - ch.gcz, tmpV)
      const x = ch.px + tmpV.x, y = Math.max(ch.py + tmpV.y, 0.15), z = ch.pz + tmpV.z
      const vx = ch.vx * 0.3 + (R() - 0.5) * (1.5 + speed * 0.25)
      const vy = 1.0 + R() * (1.0 + speed * 0.2)
      const vz = ch.vz * 0.3 + (R() - 0.5) * (1.5 + speed * 0.25)
      const size = ((group > 1 ? 0.27 : 0.2) + R() * 0.05) * sz
      D.spawnPiece(x, y, z, vx, vy, vz, size, value, c.mat, c.tone, (last - i + 1) * vol)
      i = last + 1
    }
    // 烟尘
    const puffs = Math.min(10, 2 + Math.floor(n / 12))
    for (let k = 0; k < puffs; k++) {
      const c = cells[this.randInt(1, n) - 1]
      const x = ch.px + (R() - 0.5) * ch.hx * 2
      const y = Math.max(ch.py + ch.minY, 0.1) + R() * 0.4
      const z = ch.pz + (R() - 0.5) * ch.hz * 2
      const size = 0.8 + R() * 0.8
      const vx = (R() - 0.5) * 2.0, vy = 0.4 + R() * 0.8, vz = (R() - 0.5) * 2.0
      D.spawnDust(x, y, z, size, c.mat, vx, vy, vz)
    }
    const nchips = Math.min(8, 2 + Math.floor(n / 10))
    for (let k = 0; k < nchips; k++) {
      const c = cells[this.randInt(1, n) - 1]
      const vx = (R() - 0.5) * 6, vy = 2 + R() * 3, vz = (R() - 0.5) * 6
      D.spawnChip(ch.px, Math.max(ch.py + ch.minY, 0.1), ch.pz, vx, vy, vz, 0.05 + R() * 0.05, c.mat, c.tone, false)
    }
  }

  /**
   * 高耸结构整体倾倒 ≈ Collapse.Topple：cells 已从网格移除（wall.takeAbove）；绕铰点 pivot（世界坐标）朝水平方向 dir 倒下。
   */
  topple(wall: Wall, cells: WallCellRef[], pivot: { x: number; y: number; z: number }, dir: { x: number; z: number }, valueMul: number, quota?: any): void {
    const ox = pivot.x - wall.ox, oy = pivot.y - wall.oy, oz = pivot.z - wall.oz
    const mesh = buildCellsMesh(wall, cells, null, ox, oy, oz, this.random)
    const C = wall.cell
    let top = 0
    for (const c of cells) top = Math.max(top, (c.y + 1) * C - oy)
    const l = Math.hypot(dir.x, dir.z)
    const dx = l > 0 ? dir.x / l : 0, dz = l > 0 ? dir.z / l : 0
    const tb: ToppleBody = {
      kind: 'topple', id: this.nextId++, wall, cells, mesh,
      px: pivot.x, py: pivot.y, pz: pivot.z, ox, oy, oz,
      dx, dz, theta: 0.025, omega: 0.06, L: Math.max(top, 1.0),
      valueMul: valueMul * wall.vol * (wall.incomeMul ?? 1), hitPlayer: false,
      rx: pivot.x, ry: pivot.y, rz: pivot.z, rot: quatIdentity(),
    }
    if (quota != null) tb.quota = quota
    this.topples.push(tb)
    if (this.onAdd) this.onAdd(tb)
    this.sfx('rubble_fall', { gain: 0.8, minGap: 0.1 })
  }

  /** 倾倒体落地：沿倒向铺碎渣、扬尘、冲击（原版 landTopple） */
  private landTopple(tb: ToppleBody): void {
    const R = this.random
    const D = this.debris
    const q = tb.rot
    const cells = tb.cells
    const n = cells.length
    const group = n >= 400 ? 6 : 3
    const C = tb.wall.cell, vol = tb.wall.vol
    let i = 0
    while (i < n) {
      const c = cells[i]
      const last = Math.min(i + group - 1, n - 1)
      let value = 0
      for (let k = i; k <= last; k++) value += CONFIG.Materials[cells[k].mat].value * tb.valueMul
      quatRotate(q, (c.x + 0.5) * C - tb.ox, (c.y + 0.5) * C - tb.oy, (c.z + 0.5) * C - tb.oz, tmpV)
      const vx = tb.dx * 2 + (R() - 0.5) * 3
      const vy = 1.5 + R() * 2.5
      const vz = tb.dz * 2 + (R() - 0.5) * 3
      const size = ((group > 3 ? 0.32 : 0.27) + R() * 0.05) * Math.min(tb.wall.cs, 2)
      D.spawnPiece(tb.px + tmpV.x, Math.max(tb.py + tmpV.y, 0.2), tb.pz + tmpV.z, vx, vy, vz, size, value, c.mat, c.tone, (last - i + 1) * vol)
      i = last + 1
    }
    // 沿倒下的方向一路扬尘 + 冲击
    const seg = Math.max(1, Math.floor(tb.L))
    for (let k = 0; k <= seg; k++) {
      const d = k + 0.5
      const x = tb.px + tb.dx * d, z = tb.pz + tb.dz * d
      const c = cells[this.randInt(1, n) - 1]
      const size = 1.2 + R() * 0.8
      const vx = (R() - 0.5) * 2, vy = 0.6 + R(), vz = (R() - 0.5) * 2
      D.spawnDust(x, 0.3, z, size, c.mat, vx, vy, vz)
      if (this.onImpact) this.onImpact(x, 0.0, z, Math.floor(n / (seg + 1)), 12.0, tb.quota)
    }
    this.sfx('collapse_big', { minGap: 0.05, gain: 1.0 })
    if (this.onTopple) this.onTopple(tb.px + tb.dx * tb.L, tb.pz + tb.dz * tb.L, tb.dx, tb.dz, tb.L)
  }

  private updateTopples(dt: number, px: number, py: number, pz: number, pr: number, ph: number): void {
    const G = CONFIG.Debris.gravity
    let i = 0
    while (i < this.topples.length) {
      const tb = this.topples[i]
      const alpha = 1.5 * G / tb.L * Math.sin(tb.theta) + 0.15
      tb.omega += alpha * dt
      tb.theta += tb.omega * dt
      const s = Math.sin(tb.theta), c = Math.cos(tb.theta)
      quatFromTo(0, 1, 0, tb.dx * s, c, tb.dz * s, tb.rot)
      // 砸到玩家：玩家在倒下的线上、离铰点距离小于长度、身体高度被扫到
      if (!tb.hitPlayer) {
        const rx = px - tb.px, rz = pz - tb.pz
        const along = rx * tb.dx + rz * tb.dz
        const side = Math.abs(rx * tb.dz - rz * tb.dx)
        if (along > 0 && along < tb.L && side < 1.2 + pr) {
          const hAt = along / Math.max(s, 0.05)           // 该处离铰点沿杆的距离
          const yAt = tb.py + (along * c / Math.max(s, 0.05))
          if (hAt <= tb.L && yAt < py + ph && tb.theta > 0.6) {
            tb.hitPlayer = true
            if (this.onPlayerHit) this.onPlayerHit(null)
          }
        }
      }
      if (tb.theta >= 1.48) {
        this.landTopple(tb)
        this.topples.splice(i, 1)
        if (this.onRemove) this.onRemove(tb)
      } else {
        i++
      }
    }
  }

  /** 每帧更新 ≈ Collapse.Update；dt 模拟时间，(px, py, pz) 玩家脚底，pr 玩家半径，ph 玩家身高 */
  update(dt: number, px: number, py: number, pz: number, pr: number, ph: number): void {
    const R = this.random
    const G = CONFIG.Debris.gravity
    if (this.pending.length > 0) this.flushPending(0.005)
    this.updateTopples(dt, px, py, pz, pr, ph)
    let i = 0
    while (i < this.chunks.length) {
      const ch = this.chunks[i]
      let removed = false
      ch.t += dt
      if (ch.state === 'shake') {
        const k = ch.t / ch.shakeTime
        const j = 0.012 + 0.03 * k
        ch.rx = ch.px + (R() - 0.5) * j
        ch.ry = ch.py + (R() - 0.5) * j * 0.5
        ch.rz = ch.pz + (R() - 0.5) * j
        if (R() < dt * 6) {
          const c = ch.cells[this.randInt(1, ch.cells.length) - 1]
          const x = ch.px + (R() - 0.5) * ch.hx * 2
          const z = ch.pz + (R() - 0.5) * ch.hz * 2
          this.debris.spawnDust(x, ch.py + ch.minY - 0.1, z, 0.3 + R() * 0.25, c.mat, 0, -0.8, 0)
        }
        if (ch.t >= ch.shakeTime) {
          ch.state = 'fall'
          ch.t = 0
        }
      } else {
        ch.vy -= G * dt
        ch.px += ch.vx * dt; ch.py += ch.vy * dt; ch.pz += ch.vz * dt
        ch.fell -= ch.vy * dt
        ch.angVel += 40 * dt
        ch.angle += ch.angVel * dt
        ch.rx = ch.px; ch.ry = ch.py; ch.rz = ch.pz
        quatAngleAxis(ch.angle, ch.ax, 0, ch.az, ch.rot)
        // 砸到玩家
        if (!ch.hitPlayer) {
          const bottom = ch.py + ch.minY, top = ch.py + ch.hy * 2 + ch.minY
          if (bottom < py + ph && top > py && Math.abs(px - ch.px) < ch.hx + pr && Math.abs(pz - ch.pz) < ch.hz + pr) {
            ch.hitPlayer = true
            if (this.onPlayerHit) this.onPlayerHit(ch)
          }
        }
        // 落地 / 落到下面的结构上
        // 原版 math.sin(math.rad(min(angle, 60)))：math.rad(x) = x × (π / 180)
        const bottom = ch.py + ch.minY - Math.sin(Math.min(ch.angle, 60) * (Math.PI / 180)) * Math.max(ch.hx, ch.hz) * 0.5
        let impact = bottom <= 0.02
        if (!impact && ch.fell > 0.15) {
          const yy = bottom - 0.06
          for (let sxi = -1; sxi <= 1 && !impact; sxi++) {
            for (let szi = -1; szi <= 1 && !impact; szi++) {
              if (this.solidAt(ch.px + sxi * ch.hx * 0.7, yy, ch.pz + szi * ch.hz * 0.7)) impact = true
            }
          }
        }
        if (impact) {
          const speed = -ch.vy
          this.shatter(ch, speed)
          const n = ch.cells.length
          if (n >= 30) this.sfx('collapse_big', { minGap: 0.25, gain: Math.min(1.0, 0.5 + n / 200) })
          else this.sfx('rubble_fall', { minGap: 0.08, gain: Math.min(1.0, 0.4 + n / 60) })
          if (this.onImpact) this.onImpact(ch.px, Math.max(bottom, 0.0), ch.pz, n, speed, ch.quota)
          this.chunks.splice(i, 1)
          if (this.onRemove) this.onRemove(ch)
          removed = true
        }
      }
      if (!removed) i++
    }
  }

  /** 清掉所有正在下落的整块（重开合同时）≈ Collapse.Clear */
  clear(): void {
    const all: (FallingChunk | ToppleBody)[] = [...this.chunks, ...this.topples]
    this.chunks = []
    this.pending = []
    this.topples = []
    if (this.onRemove) for (const b of all) this.onRemove(b)
  }
}

/** 全局一份（≈ 原版模块级的 Collapse） */
export const Collapse = new CollapseSystem()
