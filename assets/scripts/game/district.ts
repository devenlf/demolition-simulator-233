// ≈ Game/District.lua：按栋激活（M2）：一块地上很多栋楼，远处的只是静态代理（一个合并网格，不建格子、不算支撑）。
//   · 激活：玩家走近（25 米内）、被爆炸 / 坍塌波及时，排队后台分帧建成可拆的 Wall（每帧 ≤4 毫秒），建好才换掉代理。
//   · 预算：同时可拆的格子合计 ≤10 万；要超了就把最远、5 秒没被动过、不在 25 米内的那栋冻结——
//     记下已拆的格子，当前（带破损的）网格留着当静态外观；走回来重新建、把已拆的格子再拆掉，和冻结前一致。
//   · 摆代理、算预算只用 SyntyIndex（格子尺寸、原点偏移、格子数），进图时不解析大数据文件。
//
// 这里是纯逻辑：状态机、排队、预算、冻结 / 复原、跨楼支撑、量方、存档。凡是要碰引擎 / 格子墙的地方（解析城市包数据、出蓝图、
// new Wall、建网格、摆代理、显示隐藏、删节点）都通过 DistrictHost 交给集成层（World.ts / wall.ts / synty.ts）。
// 原版的协程（coroutine）改成生成器：每个 yield 是一步，update 里按 frameMs 毫秒预算一步步推。
// 原版在 Synty 解析 / Wall.new / AnchorLoose 里面也会攒够一批活就让出（Yield.tick）；这里对应的是
// DistrictHost.loadVariantSteps（接 Synty.loadVariantSteps）、DistrictHost.newWallSteps（接 Wall.build）和
// DistrictWall.anchorLooseSteps：有就 yield* 进去一批批做，没有就退回一步做完（测试里的假墙就是这样）。
//
// 下标约定：格子下标 0 基（原版 1 基）；存档里的「已拆格子」列表也是 0 基（编码交给 resume，见 snapshotSlots）。
// 槽号 id 和原版一样从 1 起（存档键、蓝图名 "d<id>" 都用它）。
//
// 爬塔（原版 2bf27d7，爬塔 M3 移植）：towerMode（21–80 层）/ towerWholeWorld（41–80 整图）两个开关，默认关、普通合同保持原逻辑：
//   · towerMode：腾不出预算时 0.5 秒内不再为同样大（或更大）的楼重试（roomFail 退避）；代理不投影、170 米绘制距离；卸载时放掉楼型缓存
//   · towerWholeWorld：腾预算 / 超预算时多几档兜底（远楼 → 配楼 → 比它远的）
//   · 原版 1c2e7b6（e2deba7 lot 空壳预算修复）起整个 towerMode（21 层起，大地块也算）：冻结时整栋拆空的楼记 emptyDone（不再复建、不再唤醒）；
//     腾预算 / 超预算 / 每帧先冻结已经拆空（solid ≤ 0）的活楼（findDeadActiveVictim），0.5 秒退避只在真腾不出时生效
//   · 优先层（wakePlot）：本层主楼按格数从大到小插队；腾预算时不挤掉本层主楼
//   · freezeOutside / resetSlotsWhere / plotSlots / measurePlot：整图换层、重开本层、按层量方
// 原版 2bf27d7 建网格那一步改成「攒满 2 毫秒再让出」（只影响分帧节奏、不影响结果），233 照旧每块让出一次，合同模式的分帧步数不变。
import { SYNTY_INDEX } from './data/synty-index'
import { genBuild, genIsLoaded, genRelease } from './gen'
import type { GenData, GenMats } from './gen'
import { variantDims, variantKey, variantPoint } from './districts'
import { luaSort } from './lua-compat'
import type { Wall } from './wall'

const C = 0.25
/** 架空楼找挂点：分帧时每查这么多个表面格让出一次 */
const ATTACH_SLICE = 2048

/** District 要用到的格子墙（wall.ts 的 Wall）字段 / 方法 */
export interface DistrictWall {
  nx: number
  ny: number
  nz: number
  cell: number
  ox: number
  oy: number
  oz: number
  /** 每格血量（0 基；≤0 = 没了） */
  hp: { [i: number]: number, length: number }
  /** 每格蓝图材质字节（0 基；≥4 = 本来有东西，原版 cellb） */
  cellb: { [i: number]: number, length: number }
  /** 建出来的格子数 */
  total: number
  /** 还剩的实心格数 */
  solid: number
  /** 一格的体积（0.25 米格为 1） */
  vol?: number
  chunks: { dirty: boolean }[]
  incomeMul?: number
  /** 属于哪个地块槽（按栋激活） */
  district?: DistrictSlot | null
  /** 架空的楼：底层不算地面，靠 attach 挂在别的楼上 */
  elevated?: boolean
  attach?: AttachRef[]
  attachProbe?: (a: AttachRef) => boolean
  /** 开局钉住的悬空格（0 基下标 → 1 / 2；爬塔冻结重唤醒复原用） */
  anchors?: Map<number, number>
  /** 开局钉住悬空装饰（≈ Wall:AnchorLoose） */
  anchorLoose(): unknown
  /** anchorLoose 的分帧版（wall.ts 有；生成器，每 yield 一次是一步，结果和 anchorLoose 一样）；没有就用 anchorLoose 一步做完 */
  anchorLooseSteps?(): Generator<void, unknown, void>
  /** 重建一个分块网格（≈ Wall:BuildChunk；wall.ts 返回网格数据，交给 DistrictHost.applyChunk） */
  buildChunk(ch: { dirty: boolean }): unknown
  /** 世界坐标这一点是不是实心格（≈ Wall:SolidAt） */
  solidAt(x: number, y: number, z: number): boolean
}

/** 跨楼支撑：架空楼贴着别的楼的一格 */
export interface AttachRef {
  /** 格子下标（0 基） */
  i: number
  host: DistrictSlot
  px: number
  py: number
  pz: number
  dx: number
  dy: number
  dz: number
}

/** 集成层要提供的引擎操作（节点句柄 any：渲染层自己定） */
export interface DistrictHost {
  /** 解析一栋城市包楼的变体数据（≈ Synty.LoadVariant；不转不换色时就是 Synty.Load） */
  loadVariant(model: string, v: any): any
  /**
   * loadVariant 的分帧版（可选；有就用它，没有用 loadVariant 一步做完）：生成器，每 yield 一次是一步，跑完 return 数据。
   * synty.ts 现成的是 Synty.loadVariantSteps，接法：loadVariantSteps: (m, v) => Synty.loadVariantSteps(m, v)
   */
  loadVariantSteps?(model: string, v: any): Generator<void, any, void>
  /** 只解析原模型（预解析用；≈ Synty.Load） */
  loadSynty?(model: string): any
  /**
   * 出蓝图（≈ Synty.Blueprint(model, def)）：def = { name, label, origin, contract, seed, materials, data, cell, protected }
   * 生成的楼 model 是 GenData.name，def.data 是 GenData
   */
  blueprint(model: string, def: any): any
  /** 建可拆的楼（≈ Wall.new(scene, bp)） */
  newWall(bp: any): DistrictWall
  /**
   * 分帧建可拆的楼（可选；有就用它，没有用 newWall 一步建完）：生成器，每 yield 一次是一步（District 按每帧 frameMs 毫秒推），
   * 跑完 return 建好的楼。wall.ts 现成的是 Wall.build(bp)，接法：
   *   newWallSteps: function* (bp) { const wall = yield* Wall.build(bp); world.addWall(wall, { deferMesh: true }); return wall }
   * 中途可能被扔掉（换图 unload 时正在建）：所以要碰场景的事（addWall 之类）放在 yield* Wall.build 之后、生成器最后做。
   */
  newWallSteps?(bp: any): Generator<void, DistrictWall, void>
  /** 分块网格建好了（wall.buildChunk 的返回值，wall.ts 里是 ChunkMesh）：渲染层更新这一块的网格 */
  applyChunk?(w: DistrictWall, ch: { dirty: boolean }, mesh: unknown): void
  /** 显示 / 隐藏可拆的楼 */
  setWallEnabled(w: DistrictWall, on: boolean): void
  /** 删掉可拆的楼（节点、网格） */
  destroyWall(w: DistrictWall): void
  /** 冻结：格子数据扔掉，当前网格留下当静态外观；返回那个外观的句柄 */
  freezeWall(w: DistrictWall): any
  /** 城市包楼的整栋代理：放在 (x, 0, z)、缩放 6.5、按变体转向 / 镜像 / 换色（≈ Synty.PlaceProxy） */
  placeProxy(model: string, x: number, z: number, v: { rot?: number, mirror?: boolean, pal?: number }): any
  /** 生成楼的代理：整栋外壳一个静态模型放在 origin（≈ Gen.SkinModel） */
  placeGenProxy(d: GenData, origin: { x: number, y: number, z: number }): any
  /** 显示 / 隐藏代理或冻结外观 */
  setNodeEnabled(node: any, on: boolean): void
  removeNode(node: any): void
  /** 城市包数据的解析缓存（按栋激活时放掉没人用的楼型省内存） */
  isSyntyLoaded?(key: string): boolean
  releaseSynty?(key: string): void
  /**
   * （爬塔 M3，原版 2bf27d7 District.Load / SetTowerMode 改代理的 StaticModel）代理 / 生成楼代理投不投影、绘制距离（米，0 = 不限）。
   * 可选：没有就不管（node 测试、预览）
   */
  setProxyRender?(node: any, castShadows: boolean, drawDistance: number): void
  /** 当前时间（毫秒，分帧预算用；默认 performance.now） */
  now?(): number
  log?(msg: string): void
}

export interface DistrictSlot {
  /** 槽号（1 起） */
  id: number
  model: string
  /** 变体缓存键（模型名，或 模型名|r90m|p3；生成的楼 = GenData.name） */
  key: string
  label: string
  /** 格子原点（世界） */
  origin: { x: number, y: number, z: number }
  /** 这一栋的配置（城市包 { model, x, z, rot?, mirror?, pal?, label?, materials?, contract?, keep?, main? }，或生成的楼 { gen, seed, ox?, oz? … }） */
  def: any
  /** 生成的楼：关卡里这一块的参数 */
  gen?: any
  seed?: number
  /** 生成的楼的材质组 */
  mats?: GenMats
  /** 实心格数（预算、量方用） */
  cells: number
  /** 一格的体积（0.25 米格为 1；0.5 米格 8） */
  vol: number
  /** 底面 / 顶面高度（米） */
  y0: number
  y1: number
  x0: number
  z0: number
  x1: number
  z1: number
  state: 'proxy' | 'queued' | 'building' | 'active' | 'frozen' | 'parse'
  /** 挂在这栋楼上的楼（连廊、桥面、裙楼上的塔楼） */
  dependents?: DistrictSlot[]
  proxy?: any
  wall?: DistrictWall | null
  /** 冻结后留下的静态网格（带破损） */
  frozenNode?: any
  /** 冻结时已拆的格子下标（0 基） */
  destroyed?: number[] | null
  /** （爬塔，原版 s.emptyDone；2bf27d7 只在整图，1c2e7b6 起整个 towerMode）冻结时已经拆空：不再复建、不再唤醒 */
  emptyDone?: boolean | null
  /** （爬塔 1.0.30，原版 3f29302 s.frozenAttachMeta）宿主冻结时保留已拆下标与蓝图尺寸，供架空从属楼探针判断支撑 */
  frozenAttachMeta?: {
    ox: number
    oy: number
    oz: number
    cell: number
    nx: number
    ny: number
    nz: number
    cellb: { [i: number]: number; length: number }
    dead: Set<number>
  } | null
  /** （爬塔 1.0.30，原版 3f29302 s.anchors / s.anchorsInit）按完好蓝图锁定的开局钉子，重唤醒不再重新 AnchorLoose */
  anchors?: Map<number, number> | null
  anchorsInit?: boolean
  lastTouch: number
  activeSince: number
  dist: number
}

export interface DistrictStats {
  activations: number
  restores: number
  freezes: number
  maxActive: number
  overBudget: number
  maxStepMs: number
  builds: number[]
  stepMs: Record<string, number>
  released?: number
}

function newStats(): DistrictStats {
  return { activations: 0, restores: 0, freezes: 0, maxActive: 0, overBudget: 0, maxStepMs: 0, builds: [], stepMs: {} }
}

function distTo(s: DistrictSlot, x: number, z: number): number {
  const dx = Math.max(s.x0 - x, 0, x - s.x1)
  const dz = Math.max(s.z0 - z, 0, z - s.z1)
  return Math.sqrt(dx * dx + dz * dz)
}

export class District {
  /** 同时可拆的格子合计上限 */
  budget = 100000
  /** 走近多少米开始激活 */
  radius = 25.0
  /** 每帧建楼最多花多少毫秒 */
  frameMs = 4.0
  /** 这块地的碎渣卖价系数（第三章按单压到价款的 1.2 倍，见 Data/Income.lua） */
  incomeMul = 1.0
  /** 多少秒没被动过才可能被冻结 */
  idleFreeze = 5.0
  /** 爬塔模式下启用 0.5 秒 makeRoom 退避限流；普通合同保持原逻辑（原版 2bf27d7 District.towerMode） */
  towerMode = false
  /** 爬塔 41–80 整图模式下启用单趟闲置兜底回收；普通合同保持原逻辑（原版 2bf27d7 District.towerWholeWorld） */
  towerWholeWorld = false
  /**
   * 【233 版省内存，原版没有】整图冻结时：一格没拆的楼不留冻结外观、退回代理（样子一样，再走近照样重建）；整栋拆空的（emptyDone）不留外观
   * （本来就什么都不剩）。只有拆了一部分的楼留冻结外观（同原版）。233 的冻结外观是带余量的动态网格、JS 里还留着一份，整图走一个区段
   * 冻结上百栋会吃掉几百 MB。只在整图模式生效，卸载时复位；默认关（对拍测试照原版）
   */
  leanFreeze = false
  /** 当前地块的布局名 */
  name: string | null = null
  /** 这几种楼型的解析缓存不放（当前场地的主楼等） */
  keep: Record<string, boolean> = {}
  near: Record<string, boolean> = {}
  /**
   * 一栋楼刚变成可拆的格子楼（第一次激活或冻结后复原）：(槽, 楼, 是不是复原)。合同主楼摆家具、楼内开箱在这里摆箱子。出错不影响建楼。
   * 可以返回一个生成器：接着在建楼的后台任务里分帧跑完（≈ 原版回调跑在 District 的协程里，Interior.FurnishSlot 里 Yield.tick 让出）
   */
  onActivate: ((s: DistrictSlot, w: DistrictWall, restored: boolean) => void | Generator<void, void, void>) | null = null

  private host_: DistrictHost | null = null
  private walls_: DistrictWall[] = []
  private loaded_ = false
  private slots_: DistrictSlot[] = []
  private queue_: DistrictSlot[] = []
  private preparse_: string[] = []
  private keySlot_: Record<string, DistrictSlot> = {}
  private job_: { slot: DistrictSlot, co: Generator<void, void, void>, t0: number, wall?: DistrictWall } | null = null
  private clock_ = 0.0
  private releaseT_ = 0.0
  private stats_: DistrictStats = newStats()
  private step_ = '?'
  // 爬塔（原版 2bf27d7 roomFailUntil_ / roomFailCells_ / priorityFloor_）
  private roomFailUntil_ = 0.0
  private roomFailCells_: number | null = null
  private priorityFloor_: number | null = null

  private clearRoomFail() {
    this.roomFailUntil_ = 0.0
    this.roomFailCells_ = null
  }

  /** 本层（wakePlot 指定的层号）的主楼 */
  private isPriorityMain(s: DistrictSlot): boolean {
    return this.priorityFloor_ !== null && s.def != null && s.def.floorNo === this.priorityFloor_ && s.def.main === true
  }

  /** 代理的投影 / 绘制距离（原版：爬塔模式不投影、170 米；合同照旧投影、不限） */
  private applyProxyRender(node: any) {
    const h = this.host_
    if (!node || !h || !h.setProxyRender) return
    h.setProxyRender(node, !this.towerMode, this.towerMode ? 170.0 : 0.0)
  }

  /** @param walls 与其他模块共用的可拆结构列表（原地增删） */
  init(host: DistrictHost, walls: DistrictWall[]): void {
    this.host_ = host
    this.walls_ = walls
  }

  private get host(): DistrictHost {
    if (!this.host_) throw new Error('District 还没 init')
    return this.host_
  }

  private removeWall(w: DistrictWall) {
    for (let i = this.walls_.length - 1; i >= 0; i--) if (this.walls_[i] === w) this.walls_.splice(i, 1)
  }

  loaded(): boolean { return this.loaded_ }

  unload(): void {
    const h = this.host_
    for (const s of this.slots_) {
      if (s.wall) {
        this.removeWall(s.wall)
        if (h) h.destroyWall(s.wall)
        s.wall = null
      }
      if (s.frozenNode && h) h.removeNode(s.frozenNode)
      if (s.proxy && h) h.removeNode(s.proxy)
    }
    if (this.job_ && this.job_.wall && h) h.destroyWall(this.job_.wall)
    // 原版 2bf27d7：爬塔模式卸载时把这块地的楼型解析缓存一起放掉（整图几十种楼型，留着占内存）
    if (this.towerMode) {
      for (const s of this.slots_) {
        if (s.gen) {
          genRelease(s.key)
        } else if (h && h.releaseSynty && !this.keep[s.key] && !this.keep[s.model]) {
          h.releaseSynty(s.key)
          h.releaseSynty(s.model)
        }
      }
    }
    this.loaded_ = false
    this.slots_ = []
    this.queue_ = []
    this.preparse_ = []
    this.keySlot_ = {}
    this.job_ = null
    this.clock_ = 0.0
    this.clearRoomFail()
    this.priorityFloor_ = null
    this.towerMode = false
    this.towerWholeWorld = false
    this.leanFreeze = false
    this.stats_ = newStats()
  }

  /**
   * （原版 2bf27d7 District.SetTowerMode）改爬塔开关，已摆的代理跟着改投影 / 绘制距离
   */
  setTowerMode(towerMode: boolean, wholeWorld: boolean): void {
    this.towerMode = towerMode === true
    this.towerWholeWorld = wholeWorld === true
    for (const s of this.slots_) if (s.proxy) this.applyProxyRender(s.proxy)
  }

  /**
   * 装一块地：list = [{ model, x, z, rot?, mirror?, pal?, label?, materials?, contract? }, ...] 或生成的楼 { gen, seed, ox?, oz? … }
   * x / z 是（转过之后的）格子原点 = 占地的西南角；rot 0/90/180/270、mirror 镜像、pal 换色 1–6
   * @param name 布局名（Districts 里的，存档读档用）
   * @param opts 爬塔（原版 2bf27d7 第三个参数）：towerMode 21–80 层、wholeWorld 41–80 整图；不给 = 普通合同
   * @returns [minx, minz, maxx, maxz] 整块地的范围
   */
  load(list: any[], name?: string | null, opts?: { towerMode?: boolean; wholeWorld?: boolean } | null): [number, number, number, number] {
    this.unload()
    this.name = name ?? null
    if (opts) {
      this.towerMode = opts.towerMode === true
      this.towerWholeWorld = opts.wholeWorld === true
    }
    this.loaded_ = true
    let minx = Infinity, minz = Infinity, maxx = -Infinity, maxz = -Infinity
    const seen: Record<string, boolean> = {}
    list.forEach((b, idx) => {
      const i = idx + 1
      let s: DistrictSlot
      if (b.gen) {
        // 程序生成的楼：进图时生成一次（代理用它的整栋外壳），数据留在缓存里，激活时直接用
        const built = genBuild(b.gen, b.seed)
        const d = built.d, place = built.place
        const o = { x: place.x + (b.ox ?? 0), y: place.y, z: place.z + (b.oz ?? 0) }
        s = {
          id: i, model: d.name, key: d.name, gen: b.gen, seed: b.seed, mats: built.mats,
          label: b.label ?? b.gen.label ?? b.gen.gen, origin: o, def: b, cells: d.solid || 0,
          vol: (d.cell / C) ** 3, y0: o.y, y1: o.y + d.ny * d.cell,
          x0: o.x, z0: o.z, x1: o.x + d.nx * d.cell, z1: o.z + d.nz * d.cell,
          state: 'proxy', lastTouch: -1e9, activeSince: -1e9, dist: 1e9,
        }
        s.proxy = this.host_ ? this.host_.placeGenProxy(d, o) : null
        if (this.towerMode) this.applyProxyRender(s.proxy)
        this.keySlot_[s.key] = s
      } else {
        const key = variantKey(b.model, b)
        const ix = SYNTY_INDEX[b.model]
        if (!ix) throw new Error('SyntyIndex 里没有 ' + String(b.model))
        const [NX, NZ] = variantDims(ix.nx, ix.nz, b)
        const o = { x: b.x, y: 0, z: b.z }
        s = {
          id: i, model: b.model, key, label: b.label ?? b.model, origin: o, def: b, cells: ix.cells, vol: 1,
          y0: 0, y1: ix.ny * C,
          x0: o.x, z0: o.z, x1: o.x + NX * C, z1: o.z + NZ * C,
          state: 'proxy', lastTouch: -1e9, activeSince: -1e9, dist: 1e9,
        }
        if (!seen[key]) {
          seen[key] = true
          this.preparse_.push(key)
          this.keySlot_[key] = s
        }
        // 代理放在模型占地中心：原样时在 格子原点 - (ox, oz)；转向 / 镜像后这个点跟着格子一起变
        const [cx, cz] = variantPoint(ix.nx, ix.nz, -ix.ox, -ix.oz, b, C)
        s.proxy = this.host_ ? this.host_.placeProxy(b.model, o.x + cx, o.z + cz, b) : null
        if (this.towerMode) this.applyProxyRender(s.proxy)
      }
      this.slots_[idx] = s
      minx = Math.min(minx, s.x0); minz = Math.min(minz, s.z0)
      maxx = Math.max(maxx, s.x1); maxz = Math.max(maxz, s.z1)
    })
    return [minx, minz, maxx, maxz]
  }

  /**
   * 存档：每栋已拆的格子（活着的从格子里读，冻结的用记下的），只存拆过的楼
   * @param encode 下标列表的编码（resume 的 EncodeIndices；注意下标是 0 基、可能有 0）。不给就原样存数组
   * @returns 槽号 → 编码后的下标
   */
  snapshotSlots(encode?: (list: number[]) => any): Record<string, any> {
    const out: Record<string, any> = {}
    for (const s of this.slots_) {
      let list: number[] | null = null
      if (s.wall) {
        list = []
        const cb = s.wall.cellb, hp = s.wall.hp
        for (let i = 0; i < cb.length; i++) if (cb[i] >= 4 && hp[i] <= 0) list.push(i)
      } else if (s.destroyed) {
        list = s.destroyed
      }
      if (list && list.length > 0) out[String(s.id)] = encode ? encode(list) : list.slice()
    }
    return out
  }

  /**
   * 读档：刚装好的地块，把拆过的楼标成“冻结”（先显示代理，走近时建起来、再把这些格子拆掉）
   * @param decode 和 snapshotSlots 的 encode 配对；不给就要求存的是数组
   * @returns 恢复了几栋
   */
  restoreSlots(t: Record<string, any> | null | undefined, decode?: (enc: any) => number[]): number {
    let n = 0
    for (const k of Object.keys(t || {})) {
      const enc = (t as any)[k]
      const s = this.slots_[(Number(k) || 0) - 1]
      const list = decode ? (typeof enc === 'string' ? decode(enc) : null) : (Array.isArray(enc) ? enc.slice() : null)
      if (s && list && s.state === 'proxy') {
        s.destroyed = list
        s.state = 'frozen'
        n++
      }
    }
    return n
  }

  slots(): DistrictSlot[] { return this.slots_ }

  /** 正在占预算的格子数（已激活 + 排队 / 正在建的） */
  activeCells(): number {
    let n = 0
    for (const s of this.slots_) {
      if (s.state === 'active' || s.state === 'building' || s.state === 'queued') n += s.cells
    }
    return n
  }

  stats(): DistrictStats { return this.stats_ }

  /** 冻结：记下已拆的格子，网格留着当静态外观，格子数据扔掉 */
  freeze(s: DistrictSlot): void {
    const w = s.wall
    if (s.state !== 'active' || !w) return
    const list: number[] = []
    let deadSet: Set<number> | null = null
    const trackHost = this.towerMode && s.dependents != null && s.dependents.length > 0 && w.solid > 0
    const cb = w.cellb, hp = w.hp
    for (let i = 0; i < cb.length; i++) {
      if (cb[i] >= 4 && hp[i] <= 0) {
        list.push(i)
        if (trackHost) {
          if (!deadSet) deadSet = new Set<number>()
          deadSet.add(i)
        }
      }
    }
    // 原版 1c2e7b6 这里爬塔拆空的楼先 RebuildDirty 再冻结（冻结外观别留着拆之前的块）：233 的 freezeWall 本来就先把脏块画上（World.freezeWall v.sync()）
    s.destroyed = list
    // 原版 1c2e7b6（e2deba7）：爬塔里拆空了的楼冻结后不再复建（`towerMode and (solid <= 0) or nil`；2bf27d7 只在整图）
    s.emptyDone = this.towerMode && w.solid <= 0 ? true : null
    if (trackHost && deadSet) {
      s.frozenAttachMeta = {
        ox: w.ox, oy: w.oy, oz: w.oz, cell: w.cell,
        nx: w.nx, ny: w.ny, nz: w.nz, cellb: cb, dead: deadSet,
      }
    } else {
      s.frozenAttachMeta = null
    }
    this.removeWall(w)
    if (this.leanFreeze && this.towerWholeWorld && (list.length === 0 || s.emptyDone)) {
      // 233 版省内存（见 leanFreeze）：没拆过的退回代理，拆空的什么都不留
      this.host.destroyWall(w)
      s.wall = null
      s.frozenNode = null
      if (list.length === 0) {
        s.destroyed = null
        s.state = 'proxy'
        if (s.proxy) this.host.setNodeEnabled(s.proxy, true)
      } else {
        s.state = 'frozen'
      }
      this.clearRoomFail()
      this.stats_.freezes++
      return
    }
    s.frozenNode = this.host.freezeWall(w)
    s.wall = null
    s.state = 'frozen'
    this.clearRoomFail()
    this.stats_.freezes++
  }

  /** 爬塔（原版 1c2e7b6 findDeadActiveVictim）：已经拆空（solid ≤ 0）、不在建的活楼里格数最多的那栋（冻结它马上腾出预算、不会再复建）；不是爬塔返回 null */
  private findDeadActiveVictim(keep: DistrictSlot | null): DistrictSlot | null {
    if (!this.towerMode) return null
    let best: DistrictSlot | null = null, bestCells = -1
    for (const s of this.slots_) {
      if (s !== keep && s.state === 'active' && s.wall && s.wall.solid <= 0
        && !(this.job_ && this.job_.slot === s) && s.cells > bestCells) {
        best = s; bestCells = s.cells
      }
    }
    return best
  }

  /**
   * 腾预算：先撤掉比它远、还在排队的；再冻结比它远（或在 25 米外）、5 秒没被动过的已激活楼，从最远的开始。
   * 爬塔（原版 2bf27d7）：不挤掉本层主楼（除非要建的就是本层主楼）；整图另有几档兜底（1.25 倍半径外 → 配楼 → 比它远的）；
   * 原版 1c2e7b6：爬塔先冻结已经拆空的空壳（findDeadActiveVictim），没有再走上面这些
   */
  private makeRoom(need: number, keep: DistrictSlot): boolean {
    const keepPri = keep ? this.isPriorityMain(keep) : false
    while (this.activeCells() + need > this.budget) {
      const deadVictim = this.findDeadActiveVictim(keep)
      if (deadVictim) { this.freeze(deadVictim); continue }
      let qi = -1, qd = keep.dist
      this.queue_.forEach((s, i) => { if (s !== keep && s.dist > qd && (keepPri || !this.isPriorityMain(s))) { qi = i; qd = s.dist } })
      if (qi >= 0) {
        const s = this.queue_.splice(qi, 1)[0]
        s.state = s.destroyed ? 'frozen' : 'proxy'
      } else {
        let victim: DistrictSlot | null = null, vd = -1
        if (!this.towerWholeWorld) {
          for (const s of this.slots_) {
            if (s !== keep && s.state === 'active'
              && (s.dist > this.radius || s.dist > keep.dist + 5.0 || (this.towerMode && keepPri && !this.isPriorityMain(s)))
              && this.clock_ - Math.max(s.lastTouch, s.activeSince) > this.idleFreeze && s.dist > vd) {
              victim = s; vd = s.dist
            }
          }
        } else {
          let vFar: DistrictSlot | null = null, farDist = -1
          let vAux: DistrictSlot | null = null, auxDist = -1
          let vDist: DistrictSlot | null = null, anyDist = -1
          for (const s of this.slots_) {
            if (s !== keep && s.state === 'active') {
              const idle = this.clock_ - Math.max(s.lastTouch, s.activeSince) > this.idleFreeze
              const pri = this.isPriorityMain(s)
              if (idle && (!pri || keepPri) && (s.dist > this.radius || s.dist > keep.dist + 5.0) && s.dist > vd) {
                victim = s; vd = s.dist
              }
              // 超过 1.25 倍唤醒半径的槽位不会被 update 自动唤起，可安全淘汰（同样遵守 idleFreeze 冷却）
              if (idle && !pri && s.dist > this.radius * 1.25 && s.dist > farDist) { vFar = s; farDist = s.dist }
              if (idle && !pri && !(s.def && s.def.main) && s.dist > auxDist) { vAux = s; auxDist = s.dist }
              if (idle && (!pri || keepPri) && s.dist > keep.dist && s.dist > anyDist) { vDist = s; anyDist = s.dist }
            }
          }
          victim = victim || vFar || vAux || vDist
        }
        if (!victim) return false
        this.freeze(victim)
      }
    }
    return true
  }

  /** 超预算时冻结（预算调小、或者别的原因超了）：爬塔先冻结已经拆空的空壳（原版 1c2e7b6），再撤排队的，再冻结最远、没在用的；爬塔整图再兜底 1.35 倍半径外的 */
  private enforce(): void {
    while (this.activeCells() > this.budget) {
      const vDead = this.findDeadActiveVictim(null)
      if (vDead) {
        this.freeze(vDead)
      } else if (this.queue_.length > 0) {
        const s = this.queue_.pop()!
        s.state = s.destroyed ? 'frozen' : 'proxy'
      } else {
        let victim: DistrictSlot | null = null, vd = -1
        let vFar: DistrictSlot | null = null, farDist = -1
        const useFallback = this.towerWholeWorld === true
        for (const s of this.slots_) {
          if (s.state === 'active') {
            const idle = this.clock_ - Math.max(s.lastTouch, s.activeSince) > this.idleFreeze
            if (idle && s.dist > this.radius && s.dist > vd) {
              victim = s; vd = s.dist
            } else if (useFallback && idle && s.dist > this.radius * 1.35 && s.dist > farDist) {
              vFar = s; farDist = s.dist
            }
          }
        }
        victim = victim || vFar
        if (!victim) return
        this.freeze(victim)
      }
    }
  }

  /** 改预算（格子数），调小的话马上冻结多出来的 */
  setBudget(n: number): void {
    this.budget = n
    this.clearRoomFail()
    this.enforce()
  }

  /** 申请激活（排队）；front = 插到最前（被炸 / 被砸到时） */
  request(s: DistrictSlot, front?: boolean): boolean {
    if (s.state !== 'proxy' && s.state !== 'frozen') return true
    // 原版 2bf27d7：爬塔里刚腾不出预算，0.5 秒内同样大（或更大）的楼不再重试（省掉每帧整表扫描）；
    // 1c2e7b6：预算其实够、或者有拆空的空壳可冻结时不退避
    if (this.towerMode && this.roomFailCells_ !== null && this.clock_ < this.roomFailUntil_ && s.cells >= this.roomFailCells_
      && this.activeCells() + s.cells > this.budget && !this.findDeadActiveVictim(s)) return false
    if (!this.makeRoom(s.cells, s)) {
      if (this.towerMode) {
        this.roomFailUntil_ = this.clock_ + 0.5
        this.roomFailCells_ = (this.roomFailCells_ === null || s.cells < this.roomFailCells_) ? s.cells : this.roomFailCells_
      }
      this.stats_.overBudget++
      return false
    }
    s.state = 'queued'
    if (front) this.queue_.unshift(s); else this.queue_.push(s)
    return true
  }

  /** 被爆炸、坍塌波及：范围里还没激活的楼马上排到最前（整图里拆空的不再唤醒） */
  wake(x: number, z: number, r: number): void {
    for (const s of this.slots_) {
      if (!s.emptyDone && (s.state === 'proxy' || s.state === 'frozen') && distTo(s, x, z) <= r) {
        s.dist = distTo(s, x, z)
        this.request(s, true)
      }
    }
  }

  /**
   * （原版 2bf27d7 District.WakePlot）优先唤醒指定楼层地块的全部槽位：主楼按格数从大到小插到最前（避免小配楼先占满预算挤掉大主楼），
   * 配楼排在后面；之后每帧 update 也优先补本层主楼。floorNo = null 取消优先层。同格数的几栋按 Lua table.sort 的排法（luaSort）
   */
  wakePlot(floorNo: number | null | undefined): void {
    this.priorityFloor_ = floorNo ?? null
    if (floorNo == null) return
    const mains: DistrictSlot[] = []
    for (const s of this.slots_) {
      if (!s.emptyDone && s.def && s.def.floorNo === floorNo && s.def.main === true && (s.state === 'proxy' || s.state === 'frozen')) mains.push(s)
    }
    // 原版 table.sort 不稳定：同格数的几栋按 Lua 的排法排（luaSort），先后和原版一样
    luaSort(mains, (a, b) => (a.cells || 0) > (b.cells || 0))
    for (const s of mains) this.request(s, true)
    for (const s of this.slots_) {
      if (!s.emptyDone && s.def && s.def.floorNo === floorNo && s.def.main !== true && (s.state === 'proxy' || s.state === 'frozen')) this.request(s, false)
    }
  }

  /** 这栋楼刚被动过（砸、炸、塌）：5 秒内不会被冻结 */
  touch(w: DistrictWall | null | undefined): void {
    const s = w && w.district
    if (s) s.lastTouch = this.clock_
  }

  /** 世界坐标这一点落在哪栋楼的外接框里（除了 self；原版 1.0.30 3f29302：只挂地面或更低楼层形成 DAG，防同高互挂环） */
  private hostAt(self: DistrictSlot, x: number, y: number, z: number): DistrictSlot | null {
    const sy = self.origin ? self.origin.y : 0.0
    for (const h of this.slots_) {
      const hy = h.origin ? h.origin.y : 0.0
      if (h !== self && (hy <= 0.01 || hy < sy - 0.01)
        && x >= h.x0 && x <= h.x1 && z >= h.z0 && z <= h.z1 && y >= h.y0 - 0.01 && y <= h.y1 + 0.01) return h
    }
    return null
  }

  /** 查宿主槽在世界坐标处是否还有实心格（活着查 solidAt；爬塔冻结/拆平时按 frozenAttachMeta / emptyDone 判定 ≈ 原版 3f29302 slotSolidAt） */
  private slotSolidAt(host: DistrictSlot, wx: number, wy: number, wz: number): boolean {
    const hw = host.wall
    if (hw) return hw.solidAt(wx, wy, wz)
    if (this.towerMode) {
      if (host.emptyDone) return false
      const fm = host.frozenAttachMeta
      if (fm) {
        const c = fm.cell
        const x = Math.floor((wx - fm.ox) / c)
        const y = Math.floor((wy - fm.oy) / c)
        const z = Math.floor((wz - fm.oz) / c)
        if (x < 0 || y < 0 || z < 0 || x >= fm.nx || y >= fm.ny || z >= fm.nz) return false
        const i = x + fm.nx * (y + fm.ny * z)
        return !fm.dead.has(i) && fm.cellb[i] >= 4
      }
    }
    return true
  }

  /** 架空的楼（连廊、桥面、站在裙楼上的塔楼）：找出贴着别的楼的那一圈格子，挂上去（跨楼支撑） */
  attachElevated(s: DistrictSlot, w: DistrictWall): void {
    const it = this.attachElevatedSteps(s, w)
    while (!it.next().done) { /* 一口气做完 */ }
  }

  /** attachElevated 的分帧版：表面每查 ATTACH_SLICE 格 yield 一次（原版这里没让出；查一格要扫一遍所有楼的外接框） */
  private *attachElevatedSteps(s: DistrictSlot, w: DistrictWall): Generator<void, void, void> {
    const nx = w.nx, ny = w.ny, nz = w.nz, c = w.cell
    const hp = w.hp
    const list: AttachRef[] = []
    const eps = 0.12
    let n = 0
    const tryAt = (x: number, y: number, z: number, dx: number, dy: number, dz: number) => {
      n++
      const i = x + nx * (y + ny * z)
      if (hp[i] <= 0) return
      const px = w.ox + (x + 0.5 + dx * 0.5) * c + dx * eps
      const py = w.oy + (y + 0.5 + dy * 0.5) * c + dy * eps
      const pz = w.oz + (z + 0.5 + dz * 0.5) * c + dz * eps
      const h = this.hostAt(s, px, py, pz)
      if (h) {
        list.push({ i, host: h, px, py, pz, dx, dy, dz })
        h.dependents = h.dependents || []
        if (!h.dependents.includes(s)) h.dependents.push(s)
      }
    }
    // 每查够一批就让出（按行 / 列做完再看，查的顺序和一口气做完一样）
    let n0 = 0
    for (let z = 0; z < nz; z++) {
      for (let y = 0; y < ny; y++) {
        tryAt(0, y, z, -1, 0, 0)
        tryAt(nx - 1, y, z, 1, 0, 0)
      }
      if (n - n0 >= ATTACH_SLICE) { n0 = n; yield }
    }
    for (let x = 0; x < nx; x++) {
      for (let y = 0; y < ny; y++) {
        tryAt(x, y, 0, 0, 0, -1)
        tryAt(x, y, nz - 1, 0, 0, 1)
      }
      for (let z = 0; z < nz; z++) tryAt(x, 0, z, 0, -1, 0)
      if (n - n0 >= ATTACH_SLICE) { n0 = n; yield }
    }
    w.elevated = true
    w.attach = list
    // 对面那栋：活着直接查 solidAt；爬塔冻结/拆平时也按实心记录/空壳判断，不再误当完好（原版 1.0.30 3f29302）
    w.attachProbe = (a: AttachRef) => {
      const host = a.host
      for (let k = 0; k <= 3; k++) {
        if (this.slotSolidAt(host, a.px + a.dx * 0.25 * k, a.py + a.dy * 0.25 * k, a.pz + a.dz * 0.25 * k)) return true
      }
      return false
    }
  }

  /** 检查架空楼是否存在宿主已被破坏的外挂点（重唤醒/滞后唤醒时触发坍塌结算 ≈ 原版 3f29302 District.HasDetachedAttach） */
  hasDetachedAttach(w: DistrictWall | null | undefined): boolean {
    if (!w || !w.attach || w.attach.length === 0) return false
    const probe = w.attachProbe
    if (!probe) return false
    const hp = w.hp
    for (const a of w.attach) {
      if (hp[a.i] > 0 && !probe(a)) return true
    }
    return false
  }

  /** 挂在这栋楼上的楼（活着的），主流程塌完一栋后跟着重算它们 */
  dependentsOf(w: DistrictWall | null | undefined): DistrictWall[] {
    const s = w && w.district
    const out: DistrictWall[] = []
    if (s && s.dependents) {
      for (const d of s.dependents) if (d.wall) out.push(d.wall)
    }
    return out
  }

  /** 建一栋（生成器：每个 yield 是一步，由 update 控制每帧时间） */
  private *build(s: DistrictSlot): Generator<void, void, void> {
    const host = this.host
    const wasFrozen = !!s.destroyed
    this.step_ = 'parse'
    const data: any = s.gen ? genBuild(s.gen, s.seed).d
      : host.loadVariantSteps ? yield* host.loadVariantSteps(s.model, s.def) : host.loadVariant(s.model, s.def)
    yield
    this.step_ = 'blueprint'
    const bp = host.blueprint(s.model, {
      name: 'd' + s.id, label: s.label, origin: s.origin, contract: s.def.contract !== false,
      seed: 100 + s.id, materials: s.gen ? s.mats : s.def.materials, data, cell: data.cell,
      protected: s.def.keep || undefined, towerMode: this.towerMode,
    })
    yield
    this.step_ = 'wall'
    // 建格子墙：集成层给了分帧版就一批批建（≈ 原版协程里 Wall.new 的 Yield.tick），没给就一步建完
    const w = host.newWallSteps ? yield* host.newWallSteps(bp) : host.newWall(bp)
    w.incomeMul = this.incomeMul
    host.setWallEnabled(w, false)
    if (this.job_) this.job_.wall = w
    yield
    this.step_ = 'support'
    if (s.origin.y > 0.01) yield* this.attachElevatedSteps(s, w)
    if (this.towerMode) {
      if (!s.anchorsInit) {
        // 开局钉住只按完好蓝图判定（爬塔架空楼即使宿主先塌，也不得把整栋悬空结构钉死；原版 1.0.30 3f29302）
        const savedProbe = w.attachProbe
        if (w.elevated) w.attachProbe = undefined
        if (w.anchorLooseSteps) yield* w.anchorLooseSteps()
        else w.anchorLoose()
        w.attachProbe = savedProbe
        if (w.anchors && w.anchors.size > 0) s.anchors = new Map(w.anchors)
        else s.anchors = null
        s.anchorsInit = true
      } else if (s.anchors) {
        w.anchors = new Map(s.anchors)
      }
    } else {
      if (w.anchorLooseSteps) yield* w.anchorLooseSteps()
      else w.anchorLoose()
    }
    yield
    this.step_ = 'restore'
    // 复原：把冻结前已拆的格子再拆掉（锚点按完好时的算，和第一次激活一致）
    if (s.destroyed) {
      const hp = w.hp
      let n = 0
      for (const i of s.destroyed) {
        if (hp[i] > 0) { hp[i] = 0; n++ }
      }
      w.solid = w.solid - n
      for (const ch of w.chunks) ch.dirty = true
    }
    this.step_ = 'mesh'
    for (const ch of w.chunks) {
      if (ch.dirty) {
        ch.dirty = false
        const mesh = w.buildChunk(ch)
        if (host.applyChunk) host.applyChunk(w, ch, mesh)
        yield
      }
    }
    this.step_ = 'swap'
    // 换上：可拆的楼出现，代理 / 冻结网格撤掉
    host.setWallEnabled(w, true)
    if (s.proxy) host.setNodeEnabled(s.proxy, false)
    if (s.frozenNode) { host.removeNode(s.frozenNode); s.frozenNode = null }
    s.frozenAttachMeta = null
    w.district = s
    s.wall = w
    s.cells = w.total          // 以建出来的格子为准（合同量法、预算都用它）
    s.vol = w.vol ?? s.vol
    s.state = 'active'
    s.activeSince = this.clock_
    this.clearRoomFail()
    this.walls_.push(w)
    if (wasFrozen) this.stats_.restores++; else this.stats_.activations++
    if (this.onActivate) {
      yield
      this.step_ = 'activate'
      if (s.wall === w) {
        try {
          const job = this.onActivate(s, w, wasFrozen)
          if (job && typeof job.next === 'function') yield* job
        } catch (err) {
          this.log('[District] 激活回调出错：' + String(err))
        }
      }
    }
  }

  private log(msg: string) {
    if (this.host_ && this.host_.log) this.host_.log(msg)
    else console.log(msg)
  }

  /**
   * 每帧（≈ District.Update）
   * @param dt 秒
   * @param px 玩家位置
   * @param pz
   */
  update(dt: number, px: number, pz: number): void {
    if (!this.loaded_) return
    const host = this.host
    const now = host.now ? () => host.now!() : () => (typeof performance !== 'undefined' ? performance.now() : Date.now())
    this.clock_ += dt
    // 走近的排队（近的先建）；55 米内的楼型可以先在后台解析；没有活楼在用的楼型放掉解析缓存
    const want: DistrictSlot[] = []
    const near: Record<string, boolean> = {}, used: Record<string, boolean> = {}
    for (const s of this.slots_) {
      s.dist = distTo(s, px, pz)
      if (!s.emptyDone && s.dist <= this.radius && (s.state === 'proxy' || s.state === 'frozen')) want.push(s)
      // 变体的楼只记变体键：原模型的解析缓存建完变体就能放（变体只借它的顶点表，不靠缓存）
      if (s.dist <= this.radius + 30) near[s.key] = true
      if (s.state !== 'proxy' && s.state !== 'frozen') used[s.key] = true
    }
    this.near = near
    this.releaseT_ += dt
    if (this.releaseT_ > 2.0 && !this.job_) {
      this.releaseT_ = 0.0
      for (const s of this.slots_) {
        if (s.gen) {
          if (!used[s.key] && !near[s.key] && genIsLoaded(s.key)) {
            genRelease(s.key)
            this.stats_.released = (this.stats_.released || 0) + 1
          }
        } else if (host.isSyntyLoaded && host.releaseSynty) {
          for (const k of [s.key, s.model]) {
            if (!used[k] && !near[k] && host.isSyntyLoaded(k) && !this.keep[k] && !this.keep[s.model]) {
              host.releaseSynty(k)
              this.stats_.released = (this.stats_.released || 0) + 1
            }
          }
        }
      }
    }
    // 原版 table.sort 不稳定，同距离的先后可能不同（只影响同一帧排队顺序）
    want.sort((a, b) => a.dist - b.dist)
    // 原版 1c2e7b6（e2deba7）：爬塔里已经拆空、0.25 秒没被动过的活楼马上冻结（不占预算、不再复建）
    if (this.towerMode) {
      for (const s of this.slots_) {
        if (s.state === 'active' && s.wall && s.wall.solid <= 0 && !(this.job_ && this.job_.slot === s)
          && this.clock_ - Math.max(s.lastTouch, s.activeSince) > 0.25) this.freeze(s)
      }
    }
    this.enforce()
    // 原版 2bf27d7：有优先层（爬塔本层）时每帧先补本层主楼（大的先）
    if (this.priorityFloor_ !== null) {
      const priWant: DistrictSlot[] = []
      for (const s of this.slots_) {
        if (!s.emptyDone && this.isPriorityMain(s) && (s.state === 'proxy' || s.state === 'frozen')) priWant.push(s)
      }
      luaSort(priWant, (a, b) => (a.cells || 0) > (b.cells || 0))
      for (const s of priWant) this.request(s, true)
    }
    for (const s of want) this.request(s, false)
    // 分帧建：这一帧最多 frameMs 毫秒
    const t0 = now()
    while (now() - t0 < this.frameMs) {
      if (!this.job_) {
        const s = this.queue_.shift()
        if (s) {
          s.state = 'building'
          this.job_ = { slot: s, co: this.build(s), t0: this.clock_ }
        } else {
          let m: string | null = null
          for (let i = 0; i < this.preparse_.length; i++) {
            if (this.near[this.preparse_[i]]) { m = this.preparse_.splice(i, 1)[0]; break }
          }
          if (!m) break
          const owner = this.keySlot_[m]
          const dummy = { id: 0, model: owner ? owner.model : m, key: m, state: 'parse' } as DistrictSlot
          const self = this
          const mm = m
          this.job_ = { slot: dummy, co: (function* () {
            self.step_ = 'preparse'
            if (owner && owner.gen) genBuild(owner.gen, owner.seed)
            else if (owner && host.loadVariantSteps) yield* host.loadVariantSteps(owner.model, owner.def)
            else if (owner) host.loadVariant(owner.model, owner.def)
            else if (host.loadSynty) host.loadSynty(mm)
          })(), t0: this.clock_ }
        }
      }
      const job = this.job_!
      const ts = now()
      let ok = true, done = false, err: any = null
      try {
        done = !!job.co.next().done
      } catch (e) {
        ok = false
        err = e
      }
      const ms = now() - ts
      if (ms > this.stats_.maxStepMs) this.stats_.maxStepMs = ms
      if (ms > (this.stats_.stepMs[this.step_] || 0)) this.stats_.stepMs[this.step_] = ms
      if (!ok) {
        this.log('[District] 建楼出错：' + String(err && err.stack || err))
        if (job.slot.state !== 'parse') job.slot.state = job.slot.destroyed ? 'frozen' : 'proxy'
        this.job_ = null
      } else if (done) {
        if (job.slot.state !== 'parse') this.stats_.builds.push(this.clock_ - job.t0)
        this.job_ = null
      }
    }
    const a = this.activeCells()
    if (a > this.stats_.maxActive) this.stats_.maxActive = a
  }

  /** 合同量法（多栋地块）：保留建筑不算；活着的楼按格子算、冻结的按记下的已拆格子、还没激活的算完好；体积加权 */
  measure(): { total: number, gone: number, mainTotal: number, mainGone: number } {
    const m = { total: 0, gone: 0, mainTotal: 0, mainGone: 0 }
    for (const s of this.slots_) {
      const d = s.def
      if (!d.keep && d.contract !== false) {
        const v = s.vol || 1
        const tot = s.cells * v
        let g = 0
        if (s.wall) g = (s.wall.total - s.wall.solid) * v
        else if (s.destroyed) g = s.destroyed.length * v
        m.total += tot; m.gone += g
        if (d.main) { m.mainTotal += tot; m.mainGone += g }
      }
    }
    return m
  }

  /** 整块地的拆除进度（按格子数加权） */
  progress(): number {
    let tot = 0, gone = 0
    for (const s of this.slots_) {
      tot += s.cells
      if (s.wall) gone += s.wall.total - s.wall.solid
      else if (s.destroyed) gone += s.destroyed.length
    }
    return tot > 0 ? gone / tot : 0
  }

  // ------------------------------------------------------------------ 爬塔（原版 2bf27d7 District.lua 第 799–919 行）
  /**
   * 冻结离 (px, pz) 超过 minDist 的已激活楼（整图传送 / 换栋时立刻放预算）；给了 keepFloorNo 时别的层的楼不论远近都冻结、排队的也撤掉
   * @returns 冻结了几栋
   */
  freezeOutside(px: number, pz: number, minDist?: number | null, keepFloorNo?: number | null): number {
    const r = minDist ?? (this.radius + 8.0)
    let n = 0
    this.clearRoomFail()
    if (keepFloorNo != null) {
      for (let i = this.queue_.length - 1; i >= 0; i--) {
        const s = this.queue_[i]
        if (s.def && s.def.floorNo && s.def.floorNo !== keepFloorNo) {
          this.queue_.splice(i, 1)
          s.state = s.destroyed ? 'frozen' : 'proxy'
        }
      }
    }
    for (const s of this.slots_) {
      if (s.state === 'active' && (distTo(s, px, pz) > r || (keepFloorNo != null && s.def && s.def.floorNo !== keepFloorNo))) {
        this.freeze(s)
        n++
      }
    }
    return n
  }

  /**
   * 把符合条件的楼重置回没激活的代理（整图重开同一层：只复原这一层拆过的楼，不重载别的地块）
   * @returns 重置了几栋
   */
  resetSlotsWhere(pred: (s: DistrictSlot) => boolean): number {
    if (!pred) return 0
    this.clearRoomFail()
    const h = this.host_
    let n = 0
    const job = this.job_
    if (job && job.slot && job.slot.state !== 'parse' && pred(job.slot)) {
      // 正在建的那栋扔掉（已经换上去的在下面按 s.wall 删）
      if (job.wall && job.wall !== job.slot.wall && h) h.destroyWall(job.wall)
      this.job_ = null
    }
    for (let i = this.queue_.length - 1; i >= 0; i--) {
      const s = this.queue_[i]
      if (pred(s)) {
        this.queue_.splice(i, 1)
        s.state = 'proxy'
      }
    }
    for (const s of this.slots_) {
      if (pred(s)) {
        if (s.wall) {
          this.removeWall(s.wall)
          if (h) h.destroyWall(s.wall)
          s.wall = null
        }
        if (s.frozenNode) {
          if (h) h.removeNode(s.frozenNode)
          s.frozenNode = null
        }
        s.destroyed = null
        s.emptyDone = null
        s.frozenAttachMeta = null
        s.anchors = null
        s.anchorsInit = undefined
        s.state = 'proxy'
        s.lastTouch = -1e9
        s.activeSince = -1e9
        if (s.proxy && h) h.setNodeEnabled(s.proxy, true)
        n++
      }
    }
    return n
  }

  /** 这块地上有没有第 floorNo 层（关卡号）的楼 */
  hasPlotSlots(floorNo: number): boolean {
    for (const s of this.slots_) if (s.def && s.def.floorNo === floorNo) return true
    return false
  }

  /** 第 floorNo 层（关卡号）的楼 */
  plotSlots(floorNo: number): DistrictSlot[] {
    const out: DistrictSlot[] = []
    for (const s of this.slots_) if (s.def && s.def.floorNo === floorNo) out.push(s)
    return out
  }

  /** 只按第 floorNo 层的楼量方（41–80 整图单层验收，不受同图别的地块干扰）；mainOnly 且有主楼时只算主楼 */
  measurePlot(floorNo: number, mainOnly?: boolean): { total: number, gone: number, mainTotal: number, mainGone: number } {
    const m = { total: 0, gone: 0, mainTotal: 0, mainGone: 0 }
    let allTot = 0, allGone = 0
    for (const s of this.slots_) {
      const d = s.def
      if (d && d.floorNo === floorNo && !d.keep && d.contract !== false) {
        const v = s.vol || 1
        const tot = s.cells * v
        let g = 0
        if (s.wall) g = (s.wall.total - s.wall.solid) * v
        else if (s.destroyed) g = s.destroyed.length * v
        allTot += tot
        allGone += g
        if (d.main) { m.mainTotal += tot; m.mainGone += g }
      }
    }
    if (mainOnly && m.mainTotal > 0) { m.total = m.mainTotal; m.gone = m.mainGone }
    else { m.total = allTot; m.gone = allGone }
    return m
  }
}

// 编译期检查：wall.ts 的 Wall 能直接当 DistrictWall 用（字段改了这里会报错）
type _WallFits = Wall extends DistrictWall ? true : never
export const WALL_FITS_DISTRICT: _WallFits = true

/** 全局一份（原版 District 是模块单例） */
export const district = new District()
