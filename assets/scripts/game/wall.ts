// ≈ 原版 scripts/Game/Wall.lua：可破坏结构（墙 / 整栋楼）。轴对齐格子网格（每格 cell 米，默认 CONFIG.CELL = 0.25），
// 每格可以是不同材质；伤害、射线、失去支撑的判定（支撑力传播，见 solveSupport）、取上方、拆完重砌，
// 以及按 8³ 分块生成网格数据（原版用 CustomGeometry 建，这里返回顶点数组给渲染层，见 buildChunk / ChunkMesh）。
// 纯逻辑，不 import 'cc'；不建场景节点（原版 self.node 的位置 = 格子原点 (ox, oy, oz)，渲染层自己建）。
//
// ---------------- 0 基 / 1 基换算（重要） ----------------
//   格子线性下标 i   Lua: 1 + x + nx*(y + ny*z)   →  TS: x + nx*(y + ny*z)（index(x, y, z)）
//   hp               Lua: 表 hp[i]                →  TS: Float64Array hp[i]（双精度，和原版伤害算术逐位一致）
//   cellb            Lua: 字符串 byte(cellb, i)    →  TS: Uint8Array cellb[i]（调色板号 ×4 + 色调 0–3；<4 = 蓝图里本来就没有）
//   pal              Lua: 1 基表 pal[b >> 2]       →  TS: pal[b >> 2] 同样写法（pal[0] 占位为 null）
//   mat[i]           Lua: 每格材质键表            →  TS: 不单存，matAt(i) 按 cellb 现查（建好后不会变，同原版）
//   kinds / pieceOf  见 synty.ts 文件头（0 基；碎块号 0 基，-1 = 不在碎块里）
//   anchors          Lua: 表 i → true / 2         →  TS: Map<0 基下标, 1 | 2>（1 = 原版 true：连着别的格；2 = 开局孤立的小装饰）
//   attach[].i       Lua: 1 基                     →  TS: 0 基
//   chunks           Lua: 1 基数组，ch.index 1 基  →  TS: 0 基数组，ch.index 0 基；块号 cx + ncx*(cy + ncy*cz)
//   FACES / 面号 fi  Lua: 1–6                      →  TS: 0–5（FACES[0] = +x … FACES[5] = -z，顺序同原版）
//   tone（色调）     两边都是 1 基（1..#tones），WallCellRef.tone 也是 1 基
//   index() / Index  Lua 返回 1 基；TS 返回 0 基
//
// 分帧（≈ 原版 Game/Yield.lua）：按栋激活在后台建楼时，建墙用 Wall.build(def)、开局钉悬空装饰用 anchorLooseSteps()，
// 两个都是生成器，每攒够一批活（YieldBatch，原版 3000 单位）yield 一次，让出点和记账单位照抄原版 Yield.tick 的位置
// （Wall.lua 第 164、192、207、424、910 行）。同步的 new Wall(def) / anchorLoose() / solveSupport() / fill() 跑的是同一份代码
// （传 ys = null 不让出、一口气跑完，见 runSteps），所以分帧建和一次建出来的格子逐格一样。
// 热点（支撑求解、分块网格）全用 TypedArray，不按格建对象。
// 代码里写死的常数（裂纹、贴地底面不画、重砌每行 0.05 / 0.07 秒、射线 1024 步等）照抄原版同名函数。
import { CONFIG } from './data/config'
import * as Synty from './synty'
import { YieldBatch, runSteps } from './synty'
import type { SyntyData } from './synty'
import { MeshBuf, MeshData } from './geom'
import { matDef, slotMaterial, slotStyleMaterial, keyBytes, MatSpec } from './mat'

const C: number = CONFIG.CELL
/** 分块边长（格）；原版 Wall.lua 第 11 行 */
export const CHUNK = 8

/** 蓝图里放一格：mat 为材质键，false / null = 这格挖空 */
export type WallSetFn = (x: number, y: number, z: number, mat: string | false | null) => void

/** 蓝图的填格子函数；steps = 可选的分帧版（结果必须和直接调一样） */
export type WallBuildFn = ((set: WallSetFn) => void) & { steps?: (set: WallSetFn) => Generator<void, void, void> }

/** Wall 的定义（≈ Wall.new 的 def；Synty.blueprint、Buildings、Gen 都产出这个） */
export interface WallDef {
  name: string
  label?: string
  /** 格子原点（最小角，世界坐标米） */
  origin: { x: number; y: number; z: number }
  nx: number
  ny: number
  nz: number
  material?: string
  pattern?: string
  patterns?: Record<string, string>
  seed?: number
  contract?: boolean
  protected?: boolean
  /** 格子边长（米，默认 CONFIG.CELL = 0.25；大楼 0.5 / 1） */
  cell?: number
  /** 爬塔模式标记：仅爬塔启用 cs^0.5 血量（原版 1.0.30 Wall.lua 4d66ad1）；合同保持 cs^2 */
  towerMode?: boolean
  /**
   * 填格子：按顺序调 set。函数上可以挂一个分帧版 steps（同样顺序调 set，每扫一段 yield 一次；Wall.build 分帧建时用它）。
   * 换掉 build 时 steps 跟着没了，不会用错。
   */
  build?: WallBuildFn
  /** 城市包外壳 */
  skin?: SyntyData
  jitter?: number
  innerMat?: string
  [k: string]: any
}

/** 一个被打掉 / 掉落的格子（≈ 原版 WallCellRef；i 是 TS 加的 0 基下标，方便查表） */
export interface WallCellRef {
  x: number
  y: number
  z: number
  /** 材质键 */
  mat: string
  /** 色调（1 基） */
  tone: number
  /** 0 基线性下标 */
  i: number
}

/** 分块（8³ 格） */
export interface WallChunk {
  /** 0 基块号 = cx + ncx*(cy + ncy*cz) */
  index: number
  x0: number
  y0: number
  z0: number
  /** 含 */
  x1: number
  y1: number
  z1: number
  /** 需要重建网格 */
  dirty: boolean
}

/**
 * 一块的网格数据（≈ 原版 BuildChunk / BuildChunkSkin 写进 CustomGeometry 的东西）。坐标相对墙的格子原点（米）。
 * 三份都为 null = 这块空了（原版 node:SetEnabled(false)）。
 *   solid：不透明格子面 / 断面，带顶点色（材质色调 × 开裂变暗）；groups 每段 = 原版一个子几何（一个材质槽）：
 *          { start, count, slot, mat, tone, cracked, smooth, spec }，spec 是该槽的材质规格（粗糙度、金属度…）
 *   alpha：半透明（玻璃），格式同 solid
 *   skin ：城市包外壳三角形（贴图集 uv，无顶点色）；groups 每段一个碎块 { piece, start, count }
 */
export interface ChunkMesh {
  chunk: WallChunk
  solid: MeshData | null
  alpha: MeshData | null
  skin: MeshData | null
}

/** 射线命中：t 距离（米）、格子坐标、命中面法线 */
export interface RayHit { t: number; x: number; y: number; z: number; nx: number; ny: number; nz: number }

/** applyDamage 的结果（原版四个返回值：destroyed, damagedCount, blocked, 命中格材质） */
export interface DamageResult {
  /** 被打碎的格子（有外壳的楼含整块带下来的） */
  destroyed: WallCellRef[]
  /** 吃到伤害的格数 */
  damaged: number
  /** 有格子因工具不够硬被削弱 */
  blocked: boolean
  /** 直击格的材质（没有直击格 = 墙的默认材质） */
  matKey: string
}

/** 跨楼支撑（District 挂上去的）：i 为 0 基格子下标 */
export interface WallAttach { i: number; host: any; px: number; py: number; pz: number; dx: number; dy: number; dz: number }

/** 六个方向：法线 n、面基点 base、切向 u / v（u × v = n，绕序朝外）≈ Wall.FACES（0 基） */
export const FACES: { n: number[]; base: number[]; u: number[]; v: number[] }[] = [
  { n: [1, 0, 0], base: [1, 0, 0], u: [0, 1, 0], v: [0, 0, 1] },
  { n: [-1, 0, 0], base: [0, 0, 0], u: [0, 0, 1], v: [0, 1, 0] },
  { n: [0, 1, 0], base: [0, 1, 0], u: [0, 0, 1], v: [1, 0, 0] },
  { n: [0, -1, 0], base: [0, 0, 0], u: [1, 0, 0], v: [0, 0, 1] },
  { n: [0, 0, 1], base: [0, 0, 1], u: [1, 0, 0], v: [0, 1, 0] },
  { n: [0, 0, -1], base: [0, 0, 0], u: [0, 1, 0], v: [1, 0, 0] },
]
// 拍平的方向表（热点里用）
const FN = new Int32Array(18), FB = new Int32Array(18), FU = new Int32Array(18), FV = new Int32Array(18)
FACES.forEach((f, k) => {
  for (let a = 0; a < 3; a++) { FN[k * 3 + a] = f.n[a]; FB[k * 3 + a] = f.base[a]; FU[k * 3 + a] = f.u[a]; FV[k * 3 + a] = f.v[a] }
})

/** 原版 Wall.lua 第 91–96 行 hash（64 位整数运算取低 32 位；Math.imul 结果相同） */
function hash(n: number): number {
  n = Math.imul(n, 2654435761) >>> 0
  n = (n ^ (n >>> 15)) >>> 0
  n = Math.imul(n, 2246822519) >>> 0
  return (n ^ (n >>> 13)) >>> 0
}

/** 每种材质横走一格的支撑衰减（跨度按 0.25 米格子定；cs = 格子边长 / 0.25）≈ Wall.lua lossOf */
export function lossOf(matKey: string, cs: number): number {
  const def = matDef(matKey)
  return Math.max(1, Math.ceil(CONFIG.Support.max * cs / (def.span || 8)))
}

// 分帧计数 YieldBatch（≈ 原版 Yield.tick）和 runSteps 定义在 synty.ts（本文件 import synty.ts，反过来会循环引用），这里转出去方便用
export { YieldBatch, runSteps }

// ---------------------------------------------------------------- 支撑求解的暂存
/** 每格支撑值 val + 按支撑值分的桶（bucket[v] 的前 blen[v] 个是格子下标）+ 传播进度（v, k：分帧时下次从这里接着做） */
interface SupportScratch { val: Uint8Array; bucket: Int32Array[]; blen: Int32Array; v: number; k: number }
function newScratch(): SupportScratch {
  return { val: new Uint8Array(0), bucket: [], blen: new Int32Array(256), v: 0, k: 0 }
}
/**
 * 只读支撑分析器的进度（≈ 原版 2bf27d7 BeginAnalyzeSupport 返回的 st）：阶段 seed（放种子）→ prop（传播）→ scan（收悬空格）→
 * 碎块预演多算一轮回 seed（最多 2 轮）→ done。val / excluded 每格一字节；buckets[v] 的前 blen[v] 个是支撑值 v 的格子下标
 */
export interface SupportAnalyzer {
  phase: 'seed' | 'prop' | 'scan' | 'done'
  round: number
  seedZ: number
  lvl: number
  k: number
  scanZ: number
  scanStartOut: number
  nTotal: number
  val: Uint8Array
  buckets: Int32Array[]
  blen: Int32Array
  excluded: Uint8Array
  out: WallCellRef[]
}

/** 同步求解共用一份（同步调用不会重入：碎块带下来的那几轮是在上一轮用完暂存之后才算的） */
const shared_ = newScratch()
/** 分帧求解备用的一份：中途让出时别的墙可能在同步求解，不能共用 shared_；同时有两个分帧求解时后来的自己新建 */
let stepScratch_: SupportScratch | null = newScratch()
/** 开局就孤立的钉子（kind 2）离真有支撑的格子多近还算搭着（格）：体素化时屋面和墙顶之间常差一两格（原版 1c2e7b6 Wall.lua LONE_GAP） */
const LONE_GAP = 2
/** resolveAnchors 的队列 / 待查的孤立小块（不重入，共用一份） */
let anchorQ_ = new Int32Array(256)
let anchorP_ = new Int32Array(64)
function bpush(s: SupportScratch, v: number, i: number): void {
  let a = s.bucket[v]
  const n = s.blen[v]
  if (n >= a.length) {
    const b = new Int32Array(a.length * 2)
    b.set(a)
    s.bucket[v] = a = b
  }
  a[n] = i
  s.blen[v] = n + 1
}

const J_ = [0, 0, 0]
const solidBuf_ = new MeshBuf({ color: true }, 4096, 6144)
const alphaBuf_ = new MeshBuf({ color: true }, 1024, 1536)
const skinBuf_ = new MeshBuf({ uv: true }, 4096, 4096)

/** 构造函数的暗号：Wall.build 分帧建时只做轻的部分（不导出，外面传不了） */
const DEFER_: unique symbol = Symbol('Wall.defer')

// 分帧版里的热循环放在普通函数 / 方法里按区间做（生成器只管切段和让出）：Cocos 构建会把生成器转成状态机，
// 生成器里的循环变量会变成闭包变量、慢不少。

/** 碎块表第一遍：格子 [i0, i1) 按碎块计数（start[p + 1]++） */
function csrCount(po: Int32Array, start: Int32Array, i0: number, i1: number): void {
  for (let i = i0; i < i1; i++) if (po[i] >= 0) start[po[i] + 1]++
}

/** 碎块表第二遍：格子 [i0, i1) 按下标顺序填进各碎块（fill[p] = 下一个空位） */
function csrFill(po: Int32Array, cells: Int32Array, fill: Int32Array, i0: number, i1: number): void {
  for (let i = i0; i < i1; i++) if (po[i] >= 0) cells[fill[po[i]]++] = i
}

/** 编调色板的中间状态（分帧时跨几步） */
interface PalBuild {
  /** 每格的临时材质号（按 set 顺序编的，0 = 空） */
  base: Uint16Array
  tmpPal: string[]
  /** 临时号 → 调色板号 */
  remap: Int32Array
  pal: (string | null)[]
  cellb: Uint8Array
  total: number
}

/** 分组中的一个材质槽（生成网格时用） */
interface SlotGroup {
  slot: number
  mat: string
  tone: number
  cracked: boolean
  smooth: boolean
  spec: MatSpec
  /** 面列表：fi, x, y, z, fi, x, y, z… */
  list: number[]
}

export class Wall {
  static FACES = FACES
  static CHUNK = CHUNK

  name: string
  label: string
  ox: number
  oy: number
  oz: number
  nx: number
  ny: number
  nz: number
  material: string
  pattern: string | undefined
  patterns: Record<string, string>
  seed: number
  contract: boolean
  protected: boolean
  /** 格子边长（米） */
  cell: number
  /** 边长 / 0.25 */
  cs: number
  /** 爬塔模式标记：仅爬塔启用 cs^0.5 血量，合同保持 cs^2（原版 1a36961 Wall.lua） */
  towerMode: boolean
  /** 血量倍率（合同截面 cs²；爬塔大格子 cs^0.5） */
  hpMul: number
  /** 碎渣倍率（体积 cs³） */
  vol: number
  rebuildTimer = -1
  rebuildRow = -1
  cleared = false
  /** 按栋激活：属于哪个地块槽（District 用） */
  district: any = null
  /** 碎渣卖价系数（第三章按单压价，默认 1） */
  incomeMul: number | undefined
  /** 架空的楼：底层不算地面，靠 attach 挂在别的楼上 */
  elevated: boolean | undefined
  attach: WallAttach[] | undefined
  attachProbe: ((a: WallAttach) => boolean) | undefined
  attachChanged: boolean | undefined
  _settling: boolean | undefined
  _expanding = false

  /** 每格血量（0 = 没了） */
  hp: Float64Array
  /** 每格 1 字节：蓝图材质（调色板号 ×4，0 = 本来就没有）+ 色调（低 2 位） */
  cellb: Uint8Array
  /** 这栋楼用到的材质（调色板，下标 1..63；pal[0] = null） */
  pal: (string | null)[]
  /** 蓝图实心格数 */
  total: number
  /** 现在还在的实心格数 */
  solid = 0
  ncx: number
  ncy: number
  ncz: number
  chunks: WallChunk[]
  /** 开局钉住的悬空格：0 基下标 → 1（连着别的格，四周打空了就松开）/ 2（开局就孤立的小装饰，一直钉着） */
  anchors = new Map<number, number>()
  /** 断面角点打乱幅度（米） */
  jitter = 0
  /** 城市包外壳（有外壳的楼按碎块掉落、断面打乱） */
  skin: SyntyData | undefined
  kinds: Uint8Array | undefined
  pieceOf: Int32Array | undefined
  /** 碎块 → 格子（CSR：pieceCells[pieceStart[p] .. pieceStart[p+1])，格子按下标从小到大） */
  pieceStart: Int32Array | undefined
  pieceCells: Int32Array | undefined
  /** 块号 → 锚点落在这块里的碎块号列表 */
  chunkPieces: number[][] | undefined
  innerMat: string | undefined
  /** 有没有楼梯（上不去楼的楼，承重规则放宽） */
  hasStairs: boolean | undefined
  /** 爬塔（≈ Wall.lua 2bf27d7 第 209–211 行）：耐久倍率 H(N)×疲软、支撑衰减倍率（危楼 1.8）、极脆层（全格 1 血 + 连环脆裂）。默认中性 */
  towerHpMul = 1.0
  towerSupportLossMul = 1.0
  towerFragile = false
  /**
   * 打碎过格子的次数（≈ 原版 2bf27d7 Wall.lua 第 1160 / 1746 行 self.damageSeq：ApplyDamage 打碎了东西、DestroyBox 时 +1；
   * DetachCells / SolveSupport 不加）。爬塔超武分帧塌落队列拿它判断「这栋楼外部被打过、要重新算支撑」。没打过时 undefined（同原版 nil）
   */
  damageSeq: number | undefined = undefined

  // 调色板缓存（下标 = 调色板号）
  private palHp = new Float64Array(64)
  private palCrack = new Float64Array(64)
  private palLoss = new Int32Array(64)
  private palSlotSkin = new Float64Array(64)
  private palNt = new Uint8Array(64)
  private palAlpha = new Uint8Array(64)
  private seenStamp: Int32Array | null = null
  private seenGen = 0

  /**
   * 同步建墙（≈ Wall.new）：一口气建完。
   * @param defer 内部用（Wall.build 传）：只做轻的部分，重活留给分帧生成器；别的地方别传
   */
  constructor(def: WallDef, defer?: typeof DEFER_) {
    this.name = def.name
    this.label = def.label ?? def.name
    this.ox = def.origin.x; this.oy = def.origin.y; this.oz = def.origin.z
    this.nx = def.nx; this.ny = def.ny; this.nz = def.nz
    this.material = def.material || 'brick'
    this.pattern = def.pattern
    this.patterns = def.patterns || {}
    this.seed = def.seed ?? 7
    this.contract = !!def.contract
    this.protected = !!def.protected
    // 格子边长：城市包楼 0.25；大楼 0.5 / 1（M2）。cs = 边长 / 0.25；爬塔大格子按 cs^0.5，合同保持 cs^2；碎渣按体积 cs³
    this.cell = def.cell ?? C
    this.cs = this.cell / C
    this.towerMode = def.towerMode === true
    this.hpMul = this.towerMode ? Math.sqrt(this.cs) : (this.cs * this.cs)
    this.vol = this.cs * this.cs * this.cs
    this.incomeMul = undefined
    this.towerHpMul = def.towerHpMul ?? 1.0
    this.towerSupportLossMul = def.towerSupportLossMul ?? 1.0
    this.towerFragile = def.towerFragile === true
    // 重活（格子填色、调色板、分块、外壳碎块表、填血量）：同步建一口气跑完；Wall.build 分帧建时交给生成器慢慢做
    if (defer !== DEFER_) runSteps(this.initSteps(def, null))
  }

  /**
   * 分帧建墙（≈ 原版协程里的 Wall.new，按栋激活用）：生成器，每攒够一批活 yield 一次，跑完返回建好的墙。
   * 结果和 new Wall(def) 逐格一样（同一份代码）。墙要等生成器跑完才拿得到；中途扔掉生成器不用清理（没碰别的东西）。
   * 蓝图的 build 函数上挂了分帧版 build.steps（synty.ts 的蓝图有）就连填格子也分帧，没有就那一步一口气做完。
   * @param ys 分帧计数（不给就新建一个，原版批量 3000）
   */
  static *build(def: WallDef, ys: YieldBatch = new YieldBatch()): Generator<void, Wall, void> {
    const w = new Wall(def, DEFER_)
    yield* w.initSteps(def, ys)
    return w
  }

  /** 构造的重活（ys = null：不让出，一口气做完） */
  private *initSteps(def: WallDef, ys: YieldBatch | null): Generator<void, void, void> {
    const nx = this.nx, ny = this.ny, nz = this.nz
    const n = nx * ny * nz
    // 蓝图：先按 set 的顺序给材质临时编号，再按下标顺序重新编调色板（和原版“按格子顺序第一次出现”一致）
    const base = new Uint16Array(n)
    const tmpPal: string[] = ['']
    const tmpIdx = new Map<string, number>()
    let calls = 0
    const set: WallSetFn = (x, y, z, matKey) => {
      if (x >= 0 && y >= 0 && z >= 0 && x < nx && y < ny && z < nz) {
        let k = 0
        if (matKey) {
          k = tmpIdx.get(matKey) || 0
          if (!k) { k = tmpPal.length; tmpPal.push(matKey); tmpIdx.set(matKey, k) }
        }
        base[x + nx * (y + ny * z)] = k
      }
      calls++
    }
    if (def.build) {
      const steps = ys ? def.build.steps : undefined
      if (steps) {
        // 原版每 set 512 次记 64（Wall.lua 第 164 行）
        const it = steps(set)
        let c0 = 0
        while (!it.next().done) {
          if (ys!.tick((calls - c0) >> 3)) yield
          c0 = calls
        }
      } else {
        def.build(set)
        if (ys && ys.tick(calls >> 3)) yield
      }
    } else {
      tmpPal.push(this.material)
      base.fill(1)
    }
    // 按下标顺序编调色板、算色调（原版每 2048 格记 300，第 192 行）
    const pb: PalBuild = { base, tmpPal, remap: new Int32Array(tmpPal.length), pal: [null], cellb: new Uint8Array(n), total: 0 }
    const sl = ys ? 2048 : Math.max(n, 1)
    for (let i0 = 0; i0 < n; i0 += sl) {
      this.paletteRange(pb, i0, Math.min(n, i0 + sl))
      if (ys && ys.tick(300)) yield
    }
    this.cellb = pb.cellb
    this.pal = pb.pal
    this.total = pb.total
    this.solid = 0
    this.hp = new Float64Array(n)
    this.refreshPalette()

    // 分块（原版每一层块记 ncx*ncy*8，第 207 行）
    this.ncx = Math.ceil(nx / CHUNK)
    this.ncy = Math.ceil(ny / CHUNK)
    this.ncz = Math.ceil(nz / CHUNK)
    this.chunks = []
    for (let cz = 0; cz < this.ncz; cz++) {
      if (ys && ys.tick(this.ncx * this.ncy * 8)) yield
      for (let cy = 0; cy < this.ncy; cy++) {
        for (let cx = 0; cx < this.ncx; cx++) {
          this.chunks.push({
            index: this.chunks.length,
            x0: cx * CHUNK, y0: cy * CHUNK, z0: cz * CHUNK,
            x1: Math.min((cx + 1) * CHUNK, nx) - 1,
            y1: Math.min((cy + 1) * CHUNK, ny) - 1,
            z1: Math.min((cz + 1) * CHUNK, nz) - 1,
            dirty: true,
          })
        }
      }
    }
    if (def.skin) {
      const d = def.skin
      this.skin = d
      this.kinds = d.kinds
      this.pieceOf = d.pieceOf
      this.jitter = def.jitter ?? 0
      this.innerMat = def.innerMat
      this.hasStairs = d.kinds.indexOf(Synty.K_STAIR) >= 0
      // 碎块 → 格子表（CSR）：先数每块几格，再按下标顺序填（原版这里没让出；这边每 16384 格记 300）
      const np = d.pieceAnchor.length
      const po = d.pieceOf
      const pn = po.length
      const start = new Int32Array(np + 1)
      const sk = ys ? 16384 : Math.max(pn, 1)
      for (let i0 = 0; i0 < pn; i0 += sk) {
        csrCount(po, start, i0, Math.min(pn, i0 + sk))
        if (ys && ys.tick(300)) yield
      }
      for (let p = 0; p < np; p++) start[p + 1] += start[p]
      const cells = new Int32Array(start[np])
      const fill = start.slice(0, np)
      for (let i0 = 0; i0 < pn; i0 += sk) {
        csrFill(po, cells, fill, i0, Math.min(pn, i0 + sk))
        if (ys && ys.tick(300)) yield
      }
      this.pieceStart = start
      this.pieceCells = cells
      const cp: number[][] = []
      for (let p = 0; p < np; p++) {
        const a = d.pieceAnchor[p]
        const ax = a % nx, ay = Math.floor(a / nx) % ny, az = Math.floor(a / (nx * ny))
        const ci = (ax >> 3) + this.ncx * ((ay >> 3) + this.ncy * (az >> 3))
        ;(cp[ci] || (cp[ci] = [])).push(p)
      }
      this.chunkPieces = cp
      this.seenStamp = new Int32Array(np)
    }
    yield* this.fillSteps(this.ny, ys)
  }

  /** 编调色板、算色调：处理下标 [i0, i1) 的格子（按下标顺序第一次出现的材质先编号） */
  private paletteRange(pb: PalBuild, i0: number, i1: number): void {
    const nx = this.nx, ny = this.ny
    const base = pb.base, tmpPal = pb.tmpPal, remap = pb.remap, pal = pb.pal, cellb = pb.cellb
    let total = pb.total
    let x = i0 % nx, y = Math.floor(i0 / nx) % ny, z = Math.floor(i0 / (nx * ny))
    for (let i = i0; i < i1; i++) {
      const m = base[i]
      if (m) {
        total++
        let k = remap[m]
        if (!k) {
          k = pal.length
          if (k > 63) throw new Error('一栋楼最多 63 种材质')
          pal.push(tmpPal[m])
          remap[m] = k
        }
        const t = this.toneFor(x, y, z, tmpPal[m])
        cellb[i] = k * 4 + (t - 1) % 4
      }
      if (++x === nx) { x = 0; if (++y === ny) { y = 0; z++ } }
    }
    pb.total = total
  }

  /** 按调色板重算血量、裂纹阈值、支撑衰减、分组槽号（CONFIG.Materials 改过时可再调） */
  refreshPalette(): void {
    for (let k = 1; k < this.pal.length; k++) {
      const m = this.pal[k]!
      const def = CONFIG.Materials[m] || matDef(m)
      this.palHp[k] = def.hp * this.hpMul
      this.palCrack[k] = def.hp * this.hpMul * this.towerHpMul * CONFIG.CRACK_RATIO
      this.palLoss[k] = lossOf(m, this.cs)
      const kb = keyBytes(m)
      this.palSlotSkin[k] = (kb.len * 1000 + kb.first + kb.last * 7) * 100
      this.palNt[k] = def.tones.length
      this.palAlpha[k] = def.alpha ? 1 : 0
    }
    this._towerLoss = null
  }

  // ---------------------------------------------------------------- 查表

  /** 0 基线性下标（原版 Index 返回 1 基） */
  index(x: number, y: number, z: number): number {
    return x + this.nx * (y + this.ny * z)
  }

  /** 这一格的材质键（原版 self.mat[i]：蓝图材质，蓝图里没有的格子 = 墙的默认材质） */
  matAt(i: number): string {
    const b = this.cellb[i]
    return b >= 4 ? this.pal[b >> 2]! : this.material
  }

  /** 蓝图里这一格是不是实心的（不管现在拆没拆）≈ InBlueprint */
  inBlueprint(i: number): boolean {
    return this.cellb[i] >= 4
  }

  /** 蓝图里这一格的材质（本来就没有返回 null）≈ BaseMat */
  baseMat(i: number): string | null {
    const b = this.cellb[i]
    return b >= 4 ? this.pal[b >> 2] : null
  }

  /** 这一格的色调（1 基）≈ Tone */
  tone(i: number): number {
    return (this.cellb[i] & 3) + 1
  }

  /** 外壳碎块 p（0 基）还在不在：锚点格还在就画（原版 BuildChunkSkin 的判断；碎块画在锚点所在的块里，见 chunkPieces） */
  pieceAlive(p: number): boolean {
    return this.skin !== undefined && this.hp[this.skin.pieceAnchor[p]] > 0
  }

  /** 总格数（含空气）≈ CellCount */
  cellCount(): number {
    return this.cellb.length
  }

  private ref(i: number, x: number, y: number, z: number): WallCellRef {
    const b = this.cellb[i]
    return { x, y, z, mat: b >= 4 ? this.pal[b >> 2]! : this.material, tone: (b & 3) + 1, i }
  }

  /** 色调（1 基）：按花纹（brick / plank / floor / block / sheet / concrete / solid）分块再哈希 ≈ ToneFor */
  toneFor(x: number, y: number, z: number, matKey: string): number {
    const def = matDef(matKey)
    const ntones = def.tones.length
    const pattern = this.patterns[matKey] || this.pattern || def.pattern || 'brick'
    const a = x + z
    const fl = Math.floor
    let id: number
    if (pattern === 'plank') {
      id = y * 31 + fl(a / 10)
    } else if (pattern === 'floor') {          // 楼板：沿 X 铺的木板
      id = z * 37 + fl(x / 12) + y * 101
    } else if (pattern === 'block') {
      const row = fl(y / 2)
      const off = (row % 2 === 1) ? 1 : 0
      id = row * 97 + fl((a + off) / 3)
    } else if (pattern === 'sheet') {          // 瓦楞铁皮：竖条纹
      return fl(a % ntones) + 1
    } else if (pattern === 'concrete') {       // 大块模板浇筑
      id = fl(a / 6) * 7 + fl(y / 5) * 13 + fl(x / 6) * 3
    } else if (pattern === 'solid') {
      id = fl(a / 4) + fl(y / 4) * 5
    } else {                                   // brick：两格一块，隔行错半块
      id = y * 131 + fl((a + (y % 2)) / 2)
    }
    return (hash(id + this.seed * 7919 + keyBytes(matKey).len * 13) % ntones) + 1
  }

  /** 按蓝图填满前 rows 行（rows = ny 即整栋）≈ Fill */
  fill(rows: number): void {
    runSteps(this.fillSteps(rows, null))
  }

  /** fill 的分帧版（原版每一层 z 记 nx*ny/6，Wall.lua 第 424 行）；ys = null 一口气做完 */
  private *fillSteps(rows: number, ys: YieldBatch | null): Generator<void, void, void> {
    const nz = this.nz
    const dz = ys ? 1 : Math.max(nz, 1)
    const k = Math.floor(this.nx * this.ny / 6)
    let solid = 0
    for (let z = 0; z < nz; z += dz) {
      if (ys && ys.tick(k)) yield
      solid += this.fillSlab(rows, z, Math.min(nz, z + dz))
    }
    this.solid = solid
    this.markAllDirty()
  }

  /** 填 z ∈ [z0, z1) 这几层，返回实心格数 */
  private fillSlab(rows: number, z0: number, z1: number): number {
    const nx = this.nx, ny = this.ny, nxy = nx * ny
    const cb = this.cellb, hp = this.hp, palHp = this.palHp
    const frag = this.towerFragile, tMul = this.towerHpMul
    let solid = 0
    let x = 0, y = 0
    const n = nxy * z1
    for (let i = nxy * z0; i < n; i++) {
      const b = cb[i]
      if (b >= 4 && y < rows) {
        hp[i] = frag ? 1.0 : palHp[b >> 2] * tMul
        solid++
      } else {
        hp[i] = 0
      }
      if (++x === nx) { x = 0; if (++y === ny) y = 0 }
    }
    return solid
  }

  isSolid(x: number, y: number, z: number): boolean {
    if (x < 0 || y < 0 || z < 0 || x >= this.nx || y >= this.ny || z >= this.nz) return false
    return this.hp[x + this.nx * (y + this.ny * z)] > 0
  }

  /** 世界坐标这一点所在的格子是不是实心的 ≈ SolidAt */
  solidAt(wx: number, wy: number, wz: number): boolean {
    const c = this.cell
    const x = Math.floor((wx - this.ox) / c)
    const y = Math.floor((wy - this.oy) / c)
    const z = Math.floor((wz - this.oz) / c)
    if (x < 0 || y < 0 || z < 0 || x >= this.nx || y >= this.ny || z >= this.nz) return false
    return this.hp[x + this.nx * (y + this.ny * z)] > 0
  }

  /** 世界坐标点是否在实心格子里 ≈ IsSolidAt */
  isSolidAt(wx: number, wy: number, wz: number): boolean {
    const lx = wx - this.ox, ly = wy - this.oy, lz = wz - this.oz
    if (lx < 0 || ly < 0 || lz < 0) return false
    return this.isSolid(Math.floor(lx / this.cell), Math.floor(ly / this.cell), Math.floor(lz / this.cell))
  }

  /** 格子中心（世界坐标）≈ CellCenter；out 可传入复用 */
  cellCenter(x: number, y: number, z: number, out: { x: number; y: number; z: number } = { x: 0, y: 0, z: 0 }): { x: number; y: number; z: number } {
    out.x = this.ox + (x + 0.5) * this.cell
    out.y = this.oy + (y + 0.5) * this.cell
    out.z = this.oz + (z + 0.5) * this.cell
    return out
  }

  /** 有外壳的楼：这个邻格方向要不要画断面（被打掉的格子，或楼里的房间）≈ CrossVisible */
  crossVisible(ax: number, ay: number, az: number): boolean {
    if (ax < 0 || ay < 0 || az < 0 || ax >= this.nx || ay >= this.ny || az >= this.nz) return false
    const j = ax + this.nx * (ay + this.ny * az)
    if (this.hp[j] > 0) return false
    if (this.cellb[j] >= 4) return true
    return this.kinds !== undefined && Synty.isRoomAir(this.kinds[j])
  }

  /** 碎块分组用的键（同一碎块的格子一定落在同一组）≈ GroupKey */
  groupKey(c: { x: number; y: number; z: number }, B: number): number {
    if (this.pieceOf && this.skin) {
      const p = this.pieceOf[c.x + this.nx * (c.y + this.ny * c.z)]
      if (p >= 0) {
        const a0 = this.skin.pieceAnchor[p]
        const x = a0 % this.nx, y = Math.floor(a0 / this.nx) % this.ny, z = Math.floor(a0 / (this.nx * this.ny))
        return Math.floor(x / B) + 64 * (Math.floor(y / B) + 64 * Math.floor(z / B))
      }
    }
    return Math.floor(c.x / B) + 64 * (Math.floor(c.y / B) + 64 * Math.floor(c.z / B))
  }

  // ---------------------------------------------------------------- 脏块

  private markChunk(cx: number, cy: number, cz: number): void {
    if (cx < 0 || cy < 0 || cz < 0 || cx >= this.ncx || cy >= this.ncy || cz >= this.ncz) return
    this.chunks[cx + this.ncx * (cy + this.ncy * cz)].dirty = true
  }

  /** 这一格变了：所在块要重建，贴着块边时邻块也要（邻块的面朝向它）≈ MarkDirty */
  markDirty(x: number, y: number, z: number): void {
    const cx = x >> 3, cy = y >> 3, cz = z >> 3
    this.markChunk(cx, cy, cz)
    const rx = x & 7, ry = y & 7, rz = z & 7
    if (rx === 0) this.markChunk(cx - 1, cy, cz); else if (rx === CHUNK - 1) this.markChunk(cx + 1, cy, cz)
    if (ry === 0) this.markChunk(cx, cy - 1, cz); else if (ry === CHUNK - 1) this.markChunk(cx, cy + 1, cz)
    if (rz === 0) this.markChunk(cx, cy, cz - 1); else if (rz === CHUNK - 1) this.markChunk(cx, cy, cz + 1)
  }

  /** 全部块标脏（原版好几处直接 for ch in chunks do ch.dirty = true） */
  markAllDirty(): void {
    for (const ch of this.chunks) ch.dirty = true
  }

  // ---------------------------------------------------------------- 碎块、钉子

  /**
   * 有外壳的楼：一格掉了，它所在的碎块整块掉（追加到 list 末尾）≈ ExpandPieces / ExpandPiecesCore。
   * maxCells（爬塔每帧格数预算）：list 到这么多格就停，碎块可能只掉一部分（同原版 2bf27d7 第 348–363 行）
   */
  expandPieces(list: WallCellRef[], maxCells?: number | null): WallCellRef[] {
    const pieceOf = this.pieceOf, start = this.pieceStart, cells = this.pieceCells
    if (!pieceOf || !start || !cells || !this.seenStamp) return list
    if (maxCells != null && list.length >= maxCells) return list
    const hp = this.hp, nx = this.nx, ny = this.ny
    const seen = this.seenStamp
    const gen = ++this.seenGen
    const n = list.length
    for (let k = 0; k < n; k++) {
      const c = list[k]
      const p = pieceOf[c.x + nx * (c.y + ny * c.z)]
      if (p >= 0 && seen[p] !== gen) {
        seen[p] = gen
        for (let q = start[p]; q < start[p + 1]; q++) {
          if (maxCells != null && list.length >= maxCells) return list
          const j = cells[q]
          if (hp[j] > 0) {
            hp[j] = 0
            this.solid--
            const x = j % nx, y = Math.floor(j / nx) % ny, z = Math.floor(j / (nx * ny))
            list.push(this.ref(j, x, y, z))
            this.markDirty(x, y, z)
          }
        }
      }
    }
    return list
  }

  private hasSolidNeighbor(i: number): boolean {
    const nx = this.nx, ny = this.ny, nz = this.nz, hp = this.hp, nxy = nx * ny
    const x = i % nx, y = Math.floor(i / nx) % ny, z = Math.floor(i / nxy)
    return (x > 0 && hp[i - 1] > 0) || (x < nx - 1 && hp[i + 1] > 0)
      || (y > 0 && hp[i - nx] > 0) || (y < ny - 1 && hp[i + nx] > 0)
      || (z > 0 && hp[i - nxy] > 0) || (z < nz - 1 && hp[i + nxy] > 0)
  }

  /** 开局：失去支撑的装饰件（屋顶广告牌、挑出的雨棚等）钉住，算作有支撑；返回钉住的格子数 ≈ AnchorLoose */
  anchorLoose(): number {
    return runSteps(this.anchorLooseRun(null))
  }

  /**
   * anchorLoose 的分帧版（按栋激活用）：生成器，每攒够一批活 yield 一次，跑完返回钉住的格子数；结果和 anchorLoose() 一样。
   * 中途墙不能给别人用（格子是半算完的）；District 建楼时墙还没放进场景，正好。
   * @param ys 分帧计数（不给就新建一个，原版批量 3000；传 null = 不让出）
   */
  anchorLooseSteps(ys: YieldBatch | null = new YieldBatch()): Generator<void, number, void> {
    return this.anchorLooseRun(ys)
  }

  /** anchorLoose / anchorLooseSteps 共用的一份（ys = null 一口气做完） */
  private *anchorLooseRun(ys: YieldBatch | null): Generator<void, number, void> {
    // 分帧时用自己的暂存（让出的时候别的墙可能在同步求解，会改共用的那份）
    let scr = shared_
    if (ys) {
      scr = stepScratch_ || newScratch()
      stepScratch_ = null
    }
    const loose = yield* this.solveSupportSteps(ys, scr)
    // 钉子不往外传支撑：钉完再算一遍，新冒出来的悬空格也钉上（最多几轮）
    for (let r = 0; r < 3; r++) {
      if (loose.length === 0) break
      for (const c of loose) if (!this.anchors.has(c.i)) this.anchors.set(c.i, 1)
      const more = yield* this.solveSupportSteps(ys, scr)
      if (more.length === 0) break
      for (const c of more) loose.push(c)
    }
    if (ys) stepScratch_ = scr
    for (const c of loose) {
      // 1：连着别的格（四周打空了就松开）；2：开局就孤零零的小装饰，一直钉着
      this.anchors.set(c.i, this.hasSolidNeighbor(c.i) ? 1 : 2)
    }
    if (loose.length > 0) yield* this.fillSteps(this.ny, ys)
    return loose.length
  }

  // ---------------------------------------------------------------- 射线、伤害

  /** 射线检测（世界坐标，d 为单位向量）；没打中返回 null ≈ Raycast */
  raycast(o: { x: number; y: number; z: number }, d: { x: number; y: number; z: number }, maxDist: number): RayHit | null {
    const lx = o.x - this.ox, ly = o.y - this.oy, lz = o.z - this.oz
    const dx = d.x, dy = d.y, dz = d.z
    const cell = this.cell
    const sx = this.nx * cell, sy = this.ny * cell, sz = this.nz * cell
    let tmin = 0.0, tmax = maxDist
    let enterAxis = 0
    const slab = (oc: number, dc: number, size: number, axis: number): boolean => {
      if (Math.abs(dc) < 1e-9) return !(oc < 0 || oc > size)
      let t1 = (0 - oc) / dc, t2 = (size - oc) / dc
      if (t1 > t2) { const s = t1; t1 = t2; t2 = s }
      if (t1 > tmin) { tmin = t1; enterAxis = axis }
      if (t2 < tmax) tmax = t2
      return tmin <= tmax
    }
    if (!slab(lx, dx, sx, 1)) return null
    if (!slab(ly, dy, sy, 2)) return null
    if (!slab(lz, dz, sz, 3)) return null
    let t = tmin
    const px = lx + dx * (t + 1e-5), py = ly + dy * (t + 1e-5), pz = lz + dz * (t + 1e-5)
    let ix = Math.min(Math.max(Math.floor(px / cell), 0), this.nx - 1)
    let iy = Math.min(Math.max(Math.floor(py / cell), 0), this.ny - 1)
    let iz = Math.min(Math.max(Math.floor(pz / cell), 0), this.nz - 1)
    const stepX = dx > 0 ? 1 : -1
    const stepY = dy > 0 ? 1 : -1
    const stepZ = dz > 0 ? 1 : -1
    const huge = Infinity
    let tMaxX = Math.abs(dx) > 1e-9 ? (((ix + (stepX > 0 ? 1 : 0)) * cell - lx) / dx) : huge
    let tMaxY = Math.abs(dy) > 1e-9 ? (((iy + (stepY > 0 ? 1 : 0)) * cell - ly) / dy) : huge
    let tMaxZ = Math.abs(dz) > 1e-9 ? (((iz + (stepZ > 0 ? 1 : 0)) * cell - lz) / dz) : huge
    const tDX = Math.abs(dx) > 1e-9 ? (cell / Math.abs(dx)) : huge
    const tDY = Math.abs(dy) > 1e-9 ? (cell / Math.abs(dy)) : huge
    const tDZ = Math.abs(dz) > 1e-9 ? (cell / Math.abs(dz)) : huge
    let nxv = 0, nyv = 0, nzv = 0
    if (enterAxis === 1) nxv = -stepX; else if (enterAxis === 2) nyv = -stepY; else if (enterAxis === 3) nzv = -stepZ
    for (let k = 0; k < 1024; k++) {
      if (this.isSolid(ix, iy, iz)) return { t, x: ix, y: iy, z: iz, nx: nxv, ny: nyv, nz: nzv }
      if (tMaxX < tMaxY && tMaxX < tMaxZ) {
        t = tMaxX; tMaxX = tMaxX + tDX; ix = ix + stepX
        nxv = -stepX; nyv = 0; nzv = 0
      } else if (tMaxY < tMaxZ) {
        t = tMaxY; tMaxY = tMaxY + tDY; iy = iy + stepY
        nxv = 0; nyv = -stepY; nzv = 0
      } else {
        t = tMaxZ; tMaxZ = tMaxZ + tDZ; iz = iz + stepZ
        nxv = 0; nyv = 0; nzv = -stepZ
      }
      if (t > maxDist) return null
      if (ix < 0 || iy < 0 || iz < 0 || ix >= this.nx || iy >= this.ny || iz >= this.nz) return null
    }
    return null
  }

  /**
   * 按球形范围造成伤害 ≈ ApplyDamage。cx/cy/cz 世界坐标中心；hitX/Y/Z 是直接命中的格子（一定吃满伤害；不传表示没有直击格）。
   * power 低于材质硬度时伤害 × WEAK_MUL（blocked = true）；bonus：对特定材质键的伤害倍率。
   * 爬塔（原版 2bf27d7）：maxCells = 这一次最多打掉几格（每帧 3000 格预算用，不传 = 不限）；极脆层每格至少吃 1 点伤害、不看硬度和
   * bonus，打碎后连环脆裂（见 fragileChain）。默认中性，合同模式结果不变。
   */
  applyDamage(cx: number, cy: number, cz: number, radius: number, damage: number, power: number,
    hitX?: number | null, hitY?: number | null, hitZ?: number | null, bonus?: Record<string, number> | null, maxCells?: number | null): DamageResult {
    const destroyed: WallCellRef[] = []
    let damaged = 0
    let blocked = false
    if (maxCells != null && maxCells <= 0) return { destroyed, damaged, blocked, matKey: this.material }
    const capped = maxCells != null
    const frag = this.towerFragile
    const cell = this.cell
    const r = Math.max(radius, 0.001)
    const lx = cx - this.ox, ly = cy - this.oy, lz = cz - this.oz
    const x0 = Math.max(Math.floor((lx - r) / cell), 0), x1 = Math.min(Math.floor((lx + r) / cell), this.nx - 1)
    const y0 = Math.max(Math.floor((ly - r) / cell), 0), y1 = Math.min(Math.floor((ly + r) / cell), this.ny - 1)
    const z0 = Math.max(Math.floor((lz - r) / cell), 0), z1 = Math.min(Math.floor((lz + r) / cell), this.nz - 1)
    const hasHit = hitX != null && hitY != null && hitZ != null
    let hitMat = this.material
    if (hasHit) hitMat = this.matAt(this.index(hitX!, hitY!, hitZ!))
    const hp = this.hp, cb = this.cellb, nx = this.nx, ny = this.ny
    const WEAK = CONFIG.WEAK_MUL
    const hitCell = (x: number, y: number, z: number, dmg: number) => {
      if (capped && destroyed.length >= maxCells!) return
      const i = x + nx * (y + ny * z)
      let h = hp[i]
      if (!(h > 0)) return
      const k = cb[i] >> 2
      const m = this.pal[k]!
      const def = CONFIG.Materials[m]
      if (frag) {
        dmg = Math.max(dmg, 1.0)
      } else {
        if (bonus && bonus[m]) dmg = dmg * bonus[m]
        if (power < def.hardness) {
          dmg = dmg * WEAK
          blocked = true
        }
      }
      const before = h
      h = h - dmg
      damaged++
      if (h <= 0.001) {
        hp[i] = 0
        this.solid--
        destroyed.push(this.ref(i, x, y, z))
        this.markDirty(x, y, z)
      } else {
        hp[i] = h
        const crack = this.palCrack[k]
        if (before >= crack && h < crack) this.markDirty(x, y, z)
      }
    }
    if (hasHit) hitCell(hitX!, hitY!, hitZ!, damage)
    if (radius > 0.001) {
      for (let z = z0; z <= z1; z++) {
        if (capped && destroyed.length >= maxCells!) break
        for (let y = y0; y <= y1; y++) {
          if (capped && destroyed.length >= maxCells!) break
          for (let x = x0; x <= x1; x++) {
            if (capped && destroyed.length >= maxCells!) break
            if (!(x === hitX && y === hitY && z === hitZ)) {
              const ccx = (x + 0.5) * cell - lx, ccy = (y + 0.5) * cell - ly, ccz = (z + 0.5) * cell - lz
              const d = Math.sqrt(ccx * ccx + ccy * ccy + ccz * ccz)
              if (d <= r) hitCell(x, y, z, damage * (1.0 - 0.5 * d / r))
            }
          }
        }
      }
    }
    if (frag && destroyed.length > 0 && Wall.fragFrameRemain > 0) this.fragileChain(destroyed, maxCells)
    if (this.pieceOf && destroyed.length > 0) this.expandPieces(destroyed, maxCells)
    if (destroyed.length > 0) this.damageSeq = (this.damageSeq ?? 0) + 1 // 原版 2bf27d7 第 1160 行
    return { destroyed, damaged, blocked, matKey: hitMat }
  }

  // ---------------------------------------------------------------- 爬塔（≈ 原版 2bf27d7 Wall.lua：字段第 209–211 行，
  // SetTowerHpMul / SetTowerSupportLossMul / SetTowerFragile 第 519–564 行，BeginFrame 第 85–88 行，ApplyDamage 极脆连环第 1109–1158 行，
  // 支撑衰减倍率第 1175–1192 行）。合同模式不调这些，字段保持 1 / 1 / false，所有结果和原来逐位一样。

  /** 极脆层连环脆裂：每帧全局最多扩散这么多格（多点同帧命中不卡顿） */
  static FRAG_FRAME_BUDGET = 420
  static fragFrameRemain = 420
  private static fragEpoch = 1
  private static fragSeen = new Int32Array(0)
  private static fragQ = new Int32Array(97 * 3)

  /** 每帧开始重置极脆层连环格数预算（≈ Wall.BeginFrame） */
  static beginFrame(): void {
    Wall.fragFrameRemain = Wall.FRAG_FRAME_BUDGET
  }

  /** 按 H(N) × 疲软缩放格子耐久（不改输入伤害，裂纹口径跟着变）≈ SetTowerHpMul */
  setTowerHpMul(mul: number | null | undefined): void {
    const nextMul = (mul != null && mul > 0) ? mul : 1.0
    const prevMul = this.towerHpMul
    if (nextMul === prevMul) return
    const ratio = nextMul / prevMul
    this.towerHpMul = nextMul
    this.refreshPalette()
    if (this.towerFragile) return
    const hp = this.hp
    for (let i = 0; i < hp.length; i++) if (hp[i] > 0) hp[i] = hp[i] * ratio
  }

  /** 危楼词缀：支撑衰减倍率（>1 更容易塌）≈ SetTowerSupportLossMul */
  setTowerSupportLossMul(mul: number | null | undefined): void {
    this.towerSupportLossMul = (mul != null && mul > 0) ? mul : 1.0
  }

  /** 极脆层（全格 1 血 + 命中连环脆裂）；关掉时按材质 × hpMul × towerHpMul 恢复 ≈ SetTowerFragile */
  setTowerFragile(on: boolean): void {
    const nextOn = on === true
    if (this.towerFragile === nextOn) return
    this.towerFragile = nextOn
    const hp = this.hp, cb = this.cellb, tMul = this.towerHpMul
    for (let i = 0; i < hp.length; i++) {
      if (hp[i] > 0) {
        if (nextOn) {
          hp[i] = 1.0
        } else {
          const b = cb[i]
          const m = b >= 4 ? this.pal[b >> 2]! : this.material
          const def = CONFIG.Materials[m] || CONFIG.Materials.brick
          hp[i] = def.hp * this.hpMul * tMul
        }
      }
    }
  }

  /** 危楼的横向支撑衰减表（按调色板；每格 max(1, floor(原衰减 × 倍率 + 0.5))） */
  private towerLossTable(): Int32Array {
    const smul = this.towerSupportLossMul
    if (this._towerLossMul !== smul || !this._towerLoss) {
      const t = new Int32Array(64)
      for (let k = 0; k < 64; k++) t[k] = Math.max(1, Math.floor(this.palLoss[k] * smul + 0.5))
      this._towerLoss = t
      this._towerLossMul = smul
    }
    return this._towerLoss
  }
  private _towerLoss: Int32Array | null = null
  private _towerLossMul = 0

  /**
   * 极脆层：本次打碎的格子向六邻连环脆裂（广度优先；种子只取前 36 格、队列最多 96 格；
   * 本次最多 min(本帧剩余, 220, max(16, 种子数×6)) 格，有 maxCells 时再扣掉种子数）
   */
  private fragileChain(destroyed: WallCellRef[], maxCells: number | null | undefined): void {
    const seedN = destroyed.length
    let maxChain = Math.min(Wall.fragFrameRemain, Math.min(220, Math.max(16, seedN * 6)))
    if (maxCells != null) maxChain = Math.min(maxChain, Math.max(0, maxCells - seedN))
    const nx = this.nx, ny = this.ny, nz = this.nz, hp = this.hp
    if (Wall.fragSeen.length < hp.length) Wall.fragSeen = new Int32Array(hp.length)
    const seen = Wall.fragSeen, Q = Wall.fragQ
    const epoch = ++Wall.fragEpoch
    let added = 0, qHead = 0, qTail = 0
    for (let k = 0; k < seedN; k++) {
      const c = destroyed[k]
      seen[c.x + nx * (c.y + ny * c.z)] = epoch
      if (k < 36) { Q[qTail * 3] = c.x; Q[qTail * 3 + 1] = c.y; Q[qTail * 3 + 2] = c.z; qTail++ }
    }
    while (qHead < qTail && added < maxChain) {
      const cx0 = Q[qHead * 3], cy0 = Q[qHead * 3 + 1], cz0 = Q[qHead * 3 + 2]
      qHead++
      for (let d = 0; d < 6; d++) {
        if (added >= maxChain) break
        // 原版 FRAG_DIRS：+x、−x、+y、−y、+z、−z
        const xx = cx0 + FN[d * 3], yy = cy0 + FN[d * 3 + 1], zz = cz0 + FN[d * 3 + 2]
        if (xx >= 0 && xx < nx && yy >= 0 && yy < ny && zz >= 0 && zz < nz) {
          const ii = xx + nx * (yy + ny * zz)
          if (seen[ii] !== epoch && hp[ii] > 0) {
            seen[ii] = epoch
            hp[ii] = 0
            this.solid--
            destroyed.push(this.ref(ii, xx, yy, zz))
            this.markDirty(xx, yy, zz)
            added++
            if (added < maxChain && qTail < 96) { Q[qTail * 3] = xx; Q[qTail * 3 + 1] = yy; Q[qTail * 3 + 2] = zz; qTail++ }
          }
        }
      }
    }
    Wall.fragFrameRemain -= added
  }

  // ---------------------------------------------------------------- 支撑

  /**
   * 支撑力传播 ≈ SolveSupport：贴地格子满值（Support.max）；往上传不衰减；横向按被支撑格子的材质衰减（lossOf）；
   * 往下挂衰减 hangLoss。挂在别的楼上的格子（attach，探针说对面还在）满值；开局钉住的悬空装饰传播完再补：只保住连着真支撑的那一片、不往外传（resolveAnchors，原版 1c2e7b6）。
   * 传不到（支撑力归零）的格子从网格移除并返回，交给坍塌系统；有外壳的楼按碎块整块掉，多拿掉的格子再算一两轮。
   * 返回顺序：先按 z、y、x 扫出的悬空格，再是碎块带下来的格子（同原版；碎块里的格子按下标从小到大，原版是 pairs 顺序）。
   */
  solveSupport(): WallCellRef[] {
    return runSteps(this.solveSupportSteps(null, shared_))
  }

  /** solveSupport 的分帧版（ys = null 一口气做完；scr = 这次用的暂存，分帧时不能用共用的那份） */
  private *solveSupportSteps(ys: YieldBatch | null, scr: SupportScratch): Generator<void, WallCellRef[], void> {
    this.supportSeed(scr)
    if (ys) {
      // 原版传播时每处理 512 格记 160（Wall.lua 第 910 行）
      while (!this.supportSpread(scr, 512)) if (ys.tick(160)) yield
    } else {
      this.supportSpread(scr, 0x7fffffff)
    }
    // 开局钉住的悬空装饰：只保住连着真支撑的那一片（原版这里不让出）
    this.resolveAnchors(scr.val, null, true)
    const out: WallCellRef[] = []
    const nz = this.nz
    // 收悬空格：原版这里没让出；分帧时按 fill 的记法每层 z 记 nx*ny/6
    const dz = ys ? 1 : Math.max(nz, 1)
    const k = Math.floor(this.nx * this.ny / 6)
    for (let z = 0; z < nz; z += dz) {
      this.supportCollect(scr, z, Math.min(nz, z + dz), out)
      if (ys && ys.tick(k)) yield
    }
    if (this.pieceOf && out.length > 0 && !this._expanding) {
      // 碎块整块掉；多拿掉的格子可能让别处也失去支撑，再算一两轮（上一轮的暂存已经用完，可以接着用）
      const n0 = out.length
      this.expandPieces(out)
      if (out.length > n0) {
        this._expanding = true
        for (let r = 0; r < 2; r++) {
          const more = yield* this.solveSupportSteps(ys, scr)
          if (more.length === 0) break
          for (const c of more) out.push(c)
          const n1 = out.length
          this.expandPieces(out)
          if (out.length === n1) break
        }
        this._expanding = false
      }
    }
    return out
  }

  /**
   * 开局钉住的悬空装饰（屋顶外挑、大跨屋面、雨棚、广告牌）≈ 原版 1c2e7b6 Wall.lua resolveAnchors（4f66ffd 修房顶悬空）：
   * 支撑传播算完以后，只保住和真有支撑的格子连着的那一片钉子；钉子之间互相挨着不算有支撑（以前每颗钉子只看身边有没有格子，
   * 一片钉子互相撑着，底下拆空了整片屋顶还挂在半空）。开局就孤立的小块（kind 2）再看 LONE_GAP 格内有没有真有支撑的（不是钉子的）格子。
   * 钉子本身不往外传支撑（只写 val、不入桶）。
   * val：传播结果（> 0 = 有支撑），给钉子记支撑 = 写 MAX；excluded：分析器的排除表（null = 真求解）；prune：顺手删掉已经没了的钉子。
   * 返回工作量（分析器记账，记法照抄原版：每颗钉子 1、顺着钉子走每格 1、孤立小块每查一次 8）。
   * 和原版的差别：原版用 pairs 遍历钉子（顺序不定），保住哪些格子和顺序无关；233 孤立小块按下标从小到大查，
   * 只有「孤立小块被前面的小块顺带保住、不用再查」时工作量和原版差 8 的倍数（只影响分析器分帧在哪儿让出）。
   */
  private resolveAnchors(val: Uint8Array, excluded: Uint8Array | null, prune: boolean): number {
    const anchors = this.anchors
    if (anchors.size === 0) return 0
    const hp = this.hp
    const nx = this.nx, ny = this.ny, nz = this.nz
    const nxy = nx * ny
    const MAX: number = CONFIG.Support.max
    if (anchorQ_.length < anchors.size) anchorQ_ = new Int32Array(anchors.size * 2)
    if (anchorP_.length < anchors.size) anchorP_ = new Int32Array(anchors.size * 2)
    const Q = anchorQ_, P = anchorP_
    let work = 0
    let qn = 0, pn = 0
    const sup = (j: number) => hp[j] > 0 && (!excluded || !excluded[j]) && val[j] > 0
    // 先找挨着真有支撑的格子的钉子（这时候还没给任何钉子记支撑，挨着的只可能是真支撑）
    for (const [i, kind] of anchors) {
      work++
      if (hp[i] <= 0) {
        if (prune) anchors.delete(i)
      } else if ((!excluded || !excluded[i]) && !(val[i] > 0)) {
        const x = i % nx, y = ((i / nx) | 0) % ny, z = (i / nxy) | 0
        const seed = (x > 0 && sup(i - 1)) || (x < nx - 1 && sup(i + 1))
          || (y > 0 && sup(i - nx)) || (y < ny - 1 && sup(i + nx))
          || (z > 0 && sup(i - nxy)) || (z < nz - 1 && sup(i + nxy))
        if (seed) Q[qn++] = i
        else if (kind === 2) P[pn++] = i
      }
    }
    // 顺着相连的钉子把整片记上支撑（只在钉子之间走）
    const visit = (j: number) => {
      if (anchors.has(j) && hp[j] > 0 && (!excluded || !excluded[j]) && !(val[j] > 0)) {
        val[j] = MAX
        Q[qn++] = j
      }
    }
    const flood = (head: number): number => {
      while (head < qn) {
        const i = Q[head++]
        work++
        const x = i % nx, y = ((i / nx) | 0) % ny, z = (i / nxy) | 0
        if (x > 0) visit(i - 1)
        if (x < nx - 1) visit(i + 1)
        if (y > 0) visit(i - nx)
        if (y < ny - 1) visit(i + nx)
        if (z > 0) visit(i - nxy)
        if (z < nz - 1) visit(i + nxy)
      }
      return head
    }
    for (let k = 0; k < qn; k++) val[Q[k]] = MAX
    let head = flood(0)
    // 开局就孤立的小块：附近 LONE_GAP 格内有真有支撑的（不算钉子）格子就还搭着，整片跟着保住
    // （按下标从小到大查：原版是 pairs 顺序，只影响工作量，见函数头）
    if (pn > 1) P.subarray(0, pn).sort()
    for (let k = 0; k < pn; k++) {
      const i = P[k]
      if (hp[i] > 0 && !(val[i] > 0)) {
        const x = i % nx, y = ((i / nx) | 0) % ny, z = (i / nxy) | 0
        let found = false
        for (let dz = Math.max(0, z - LONE_GAP), z1 = Math.min(nz - 1, z + LONE_GAP); dz <= z1 && !found; dz++) {
          for (let dy = Math.max(0, y - LONE_GAP), y1 = Math.min(ny - 1, y + LONE_GAP); dy <= y1 && !found; dy++) {
            const row = nx * (dy + ny * dz)
            for (let dx = Math.max(0, x - LONE_GAP), x1 = Math.min(nx - 1, x + LONE_GAP); dx <= x1; dx++) {
              const j = row + dx
              if (hp[j] > 0 && !anchors.has(j) && (!excluded || !excluded[j]) && val[j] > 0) { found = true; break }
            }
          }
        }
        work += 8
        if (found) {
          val[i] = MAX
          Q[qn++] = i
          head = flood(head)
        }
      }
    }
    return work
  }

  /** 支撑求解第一步：清暂存，放种子（贴地、跨楼挂点满值；钉子传播完再补，见 resolveAnchors） */
  private supportSeed(s: SupportScratch): void {
    const nx = this.nx, ny = this.ny, nz = this.nz
    const hp = this.hp
    const MAX: number = CONFIG.Support.max
    const nxy = nx * ny
    const n = nxy * nz
    if (s.val.length < n) s.val = new Uint8Array(Math.max(n, s.val.length * 2))
    const val = s.val
    val.fill(0, 0, n)
    for (let v = 0; v <= MAX; v++) {
      if (!s.bucket[v]) s.bucket[v] = new Int32Array(1024)
      s.blen[v] = 0
    }
    // 贴地的一层满支撑；架空的楼（连廊、桥面、站在裙楼上的塔楼）底层不算地面
    if (!this.elevated) {
      for (let z = 0; z < nz; z++) {
        for (let x = 0; x < nx; x++) {
          const i = x + nxy * z
          if (hp[i] > 0) { val[i] = MAX; bpush(s, MAX, i) }
        }
      }
    }
    // 挂在别的楼上的格子：对面那栋这里还在，就给满支撑（跨楼支撑，M4）
    if (this.attach) {
      const probe = this.attachProbe
      for (const a of this.attach) {
        const i = a.i
        if (hp[i] > 0 && !val[i] && (!probe || probe(a))) { val[i] = MAX; bpush(s, MAX, i) }
      }
    }
    // 开局钉住的悬空装饰不在这里放种子：传播完再按「连着真支撑的那一片」补（resolveAnchors，原版 1c2e7b6）
    s.v = MAX
    s.k = 0
  }

  /**
   * 支撑求解第二步：按支撑值从大到小一桶桶往外传。从 s.v / s.k 接着做，最多处理 limit 个格子（含过期的）就停；
   * 传完返回 true（分帧时没传完返回 false，下次接着调）
   */
  private supportSpread(s: SupportScratch, limit: number): boolean {
    const nx = this.nx, ny = this.ny, nz = this.nz
    const hp = this.hp, cb = this.cellb
    const smul = this.towerSupportLossMul
    const loss = smul === 1.0 ? this.palLoss : this.towerLossTable()
    const HANG: number = smul === 1.0 ? CONFIG.Support.hangLoss : Math.max(1, Math.floor(CONFIG.Support.hangLoss * smul + 0.5))
    const nxy = nx * ny
    const val = s.val, bucket = s.bucket, blen = s.blen
    let work = 0
    let v = s.v, k = s.k
    for (; v >= 1; v--, k = 0) {
      while (k < blen[v]) {
        if (work >= limit) { s.v = v; s.k = k; return false }
        work++
        const i = bucket[v][k++]
        if (val[i] !== v) continue
        const x = i % nx
        const y = ((i / nx) | 0) % ny
        const z = (i / nxy) | 0
        // 往上：不衰减（同一层继续处理）
        if (y < ny - 1) {
          const j = i + nx
          if (hp[j] > 0 && val[j] < v) { val[j] = v; bpush(s, v, j) }
        }
        // 往下挂
        if (y > 0 && v > HANG) {
          const j = i - nx
          const nv = v - HANG
          if (hp[j] > 0 && val[j] < nv) { val[j] = nv; bpush(s, nv, j) }
        }
        // 横向四邻
        if (x > 0) {
          const j = i - 1
          if (hp[j] > 0) { const nv = v - loss[cb[j] >> 2]; if (nv > 0 && val[j] < nv) { val[j] = nv; bpush(s, nv, j) } }
        }
        if (x < nx - 1) {
          const j = i + 1
          if (hp[j] > 0) { const nv = v - loss[cb[j] >> 2]; if (nv > 0 && val[j] < nv) { val[j] = nv; bpush(s, nv, j) } }
        }
        if (z > 0) {
          const j = i - nxy
          if (hp[j] > 0) { const nv = v - loss[cb[j] >> 2]; if (nv > 0 && val[j] < nv) { val[j] = nv; bpush(s, nv, j) } }
        }
        if (z < nz - 1) {
          const j = i + nxy
          if (hp[j] > 0) { const nv = v - loss[cb[j] >> 2]; if (nv > 0 && val[j] < nv) { val[j] = nv; bpush(s, nv, j) } }
        }
      }
    }
    s.v = 0
    s.k = 0
    return true
  }

  /** 支撑求解第三步：z ∈ [z0, z1) 里传不到支撑的格子拿掉，按 z、y、x 顺序追加到 out */
  private supportCollect(s: SupportScratch, z0: number, z1: number, out: WallCellRef[]): void {
    const nx = this.nx, ny = this.ny
    const hp = this.hp, val = s.val
    const y0 = this.elevated ? 0 : 1
    for (let z = z0; z < z1; z++) {
      for (let y = y0; y < ny; y++) {
        let i = nx * (y + ny * z)
        for (let x = 0; x < nx; x++, i++) {
          if (hp[i] > 0 && !val[i]) {
            hp[i] = 0
            this.solid--
            out.push(this.ref(i, x, y, z))
            this.markDirty(x, y, z)
          }
        }
      }
    }
  }

  /** 兼容旧名 ≈ DetachFloating */
  detachFloating(): WallCellRef[] {
    return this.solveSupport()
  }

  // ---------------------------------------------------------------- 只读支撑分析器（爬塔超武分帧塌落用）
  // ≈ 原版 2bf27d7 Wall.lua 第 1412–1695 行 BeginAnalyzeSupport / StepAnalyzeSupport / AnalyzeSupport / DetachCells（合同模式不用）。
  // 和 solveSupport 一样的传播规则（贴地 / 跨楼挂点满值、往上不衰减、横向按材质衰减、往下挂 hangLoss、钉子只保连着真支撑的那一片、危楼倍率），
  // 但只读：失去支撑的格子记进分析器自己的 excluded 表、不改网格，碎块整块带下来也只是「预演」（最多再算两轮）。
  // 分帧：按工作量预算推进，返回 [done, fallen, usedWork]；工作量记法照抄原版（种子每层 z 记 nx·ny/4、传播每处理一格记 1、
  // 收集每层 z 记 nx·ny·0.4、多算一轮记 1），超预算就停在当前位置，下次接着做。分析完由调用方按批 detachCells 真正抠掉。
  // 返回顺序：每一轮先按 z、y、x 扫出的悬空格，再是碎块带下来的格子（碎块里按下标从小到大，原版是 pairs 顺序）。
  // 和原版的差别：钉子的遍历顺序（原版 pairs）不影响结果（钉子只设值、不入桶）；只影响 resolveAnchors 记的工作量（见那里）。

  /** 新建一个分析器（≈ BeginAnalyzeSupport） */
  beginAnalyzeSupport(): SupportAnalyzer {
    const MAX: number = CONFIG.Support.max
    const n = this.nx * this.ny * this.nz
    const buckets: Int32Array[] = []
    for (let v = 0; v <= MAX; v++) buckets.push(new Int32Array(v === MAX ? 256 : 64))
    return {
      phase: 'seed', round: 0, seedZ: 0, lvl: MAX, k: 0, scanZ: 0, scanStartOut: 0, nTotal: n,
      val: new Uint8Array(n), buckets, blen: new Int32Array(MAX + 1), excluded: new Uint8Array(n), out: [],
    }
  }

  /** 按工作量预算推进分析：[done, fallen（没做完是 null）, usedWork]（≈ StepAnalyzeSupport；budget 不给 = 不限） */
  stepAnalyzeSupport(st: SupportAnalyzer | null, workBudget?: number | null): [boolean, WallCellRef[] | null, number] {
    if (!st || st.phase === 'done') return [true, st ? st.out : [], 0]
    const nx = this.nx, ny = this.ny, nz = this.nz
    const hp = this.hp, cb = this.cellb
    const MAX: number = CONFIG.Support.max
    const smul = this.towerSupportLossMul
    const mul1 = smul === 1.0
    const HANG: number = mul1 ? CONFIG.Support.hangLoss : Math.max(1, Math.floor(CONFIG.Support.hangLoss * smul + 0.5))
    const loss = mul1 ? this.palLoss : this.towerLossTable()
    const nxy = nx * ny
    const budget = workBudget ?? 1e9
    let work = 0
    const val = st.val, excluded = st.excluded, blen = st.blen
    const push = (v: number, i: number) => {
      let a = st.buckets[v]
      const m = blen[v]
      if (m >= a.length) { const b = new Int32Array(a.length * 2); b.set(a); st.buckets[v] = a = b }
      a[m] = i
      blen[v] = m + 1
    }
    while (st.phase !== 'done') {
      if (st.phase === 'seed') {
        while (st.seedZ < nz) {
          const z = st.seedZ
          st.seedZ = z + 1
          const base = nxy * z
          val.fill(0, base, base + nxy)
          if (!this.elevated) {
            for (let x = 0; x < nx; x++) {
              const i = base + x
              if (hp[i] > 0 && !excluded[i]) { val[i] = MAX; push(MAX, i) }
            }
          }
          work += nxy * 0.25
          if (work >= budget && st.seedZ < nz) return [false, null, work]
        }
        if (this.attach) {
          const probe = this.attachProbe
          for (const a of this.attach) {
            const i = a.i
            if (hp[i] > 0 && !excluded[i] && val[i] === 0 && (!probe || probe(a))) { val[i] = MAX; push(MAX, i) }
          }
        }
        // 钉子不在这里放种子：传播完再补（resolveAnchors，原版 1c2e7b6）
        st.phase = 'prop'
        st.lvl = MAX
        st.k = 0
      } else if (st.phase === 'prop') {
        while (st.lvl >= 1) {
          const v = st.lvl
          let k = st.k
          while (k < blen[v]) {
            const i = st.buckets[v][k++]
            if (val[i] === v) {
              work += 1
              const x = i % nx
              const y = ((i / nx) | 0) % ny
              const z = (i / nxy) | 0
              if (y < ny - 1) {
                const j = i + nx
                if (hp[j] > 0 && !excluded[j] && val[j] < v) { val[j] = v; push(v, j) }
              }
              if (y > 0 && v > HANG) {
                const j = i - nx
                const nv = v - HANG
                if (hp[j] > 0 && !excluded[j] && val[j] < nv) { val[j] = nv; push(nv, j) }
              }
              if (x > 0) {
                const j = i - 1
                if (hp[j] > 0 && !excluded[j]) { const nv = v - loss[cb[j] >> 2]; if (nv > 0 && val[j] < nv) { val[j] = nv; push(nv, j) } }
              }
              if (x < nx - 1) {
                const j = i + 1
                if (hp[j] > 0 && !excluded[j]) { const nv = v - loss[cb[j] >> 2]; if (nv > 0 && val[j] < nv) { val[j] = nv; push(nv, j) } }
              }
              if (z > 0) {
                const j = i - nxy
                if (hp[j] > 0 && !excluded[j]) { const nv = v - loss[cb[j] >> 2]; if (nv > 0 && val[j] < nv) { val[j] = nv; push(nv, j) } }
              }
              if (z < nz - 1) {
                const j = i + nxy
                if (hp[j] > 0 && !excluded[j]) { const nv = v - loss[cb[j] >> 2]; if (nv > 0 && val[j] < nv) { val[j] = nv; push(nv, j) } }
              }
            }
            if (work >= budget) { st.k = k; return [false, null, work] }
          }
          st.lvl = v - 1
          st.k = 0
        }
        // 开局钉住的悬空装饰：只保住连着真支撑的那一片（只读：不删钉子）
        work += this.resolveAnchors(val, excluded, false)
        st.phase = 'scan'
        st.scanZ = 0
        st.scanStartOut = st.out.length
      } else {
        // scan
        const y0 = this.elevated ? 0 : 1
        const out = st.out
        while (st.scanZ < nz) {
          const z = st.scanZ
          st.scanZ = z + 1
          for (let y = y0; y < ny; y++) {
            let i = nx * (y + ny * z)
            for (let x = 0; x < nx; x++, i++) {
              if (hp[i] > 0 && !excluded[i] && val[i] === 0) {
                excluded[i] = 1
                out.push(this.ref(i, x, y, z))
              }
            }
          }
          work += nxy * 0.4
          if (work >= budget && st.scanZ < nz) return [false, null, work]
        }
        let needNextPass = false
        if (this.pieceOf && out.length > st.scanStartOut) {
          const before = out.length
          this.expandPiecesExcluded(out, excluded)
          if (out.length > before && st.round < 2) needNextPass = true
        }
        if (needNextPass) {
          st.round++
          st.phase = 'seed'
          st.seedZ = 0
          blen.fill(0)
          work += 1
          if (work >= budget) return [false, null, work]
        } else {
          st.phase = 'done'
        }
      }
    }
    return [true, st.out, work]
  }

  /** 只读求解：一口气分析完，返回失去支撑的格子（网格不动）≈ AnalyzeSupport */
  analyzeSupport(): WallCellRef[] {
    const st = this.beginAnalyzeSupport()
    let r = this.stepAnalyzeSupport(st, 1e9)
    while (!r[0]) r = this.stepAnalyzeSupport(st, 1e9)
    return r[1]!
  }

  /**
   * 把一批已经定下本帧要掉的格子真正从网格抠掉（≈ DetachCells；和 Collapse.spawn 同一帧做，空洞和掉落同帧出现）：
   * 还在的才抠（hp 清零、实心数 −1、标脏），返回实际抠掉的那些（outBuf 给了就复用）。不加 damageSeq（同原版）
   */
  detachCells(cells: readonly WallCellRef[], outBuf?: WallCellRef[] | null): WallCellRef[] {
    const out = outBuf ?? []
    let cnt = 0
    const hp = this.hp, nx = this.nx, ny = this.ny
    for (let k = 0; k < cells.length; k++) {
      const c = cells[k]
      const idx = c.x + nx * (c.y + ny * c.z)
      if (hp[idx] > 0) {
        hp[idx] = 0
        this.solid--
        this.markDirty(c.x, c.y, c.z)
        out[cnt++] = c
      }
    }
    out.length = cnt
    return out
  }

  /** 碎块整块掉的只读预演（≈ ExpandPiecesCore(list, excluded)）：还在、没排除的格子记进 excluded 并追加到 list，网格不动 */
  private expandPiecesExcluded(list: WallCellRef[], excluded: Uint8Array): void {
    const pieceOf = this.pieceOf, start = this.pieceStart, cells = this.pieceCells
    if (!pieceOf || !start || !cells || !this.seenStamp) return
    const hp = this.hp, nx = this.nx, ny = this.ny, nxy = nx * ny
    const seen = this.seenStamp
    const gen = ++this.seenGen
    const n = list.length
    for (let k = 0; k < n; k++) {
      const c = list[k]
      const p = pieceOf[c.x + nx * (c.y + ny * c.z)]
      if (p >= 0 && seen[p] !== gen) {
        seen[p] = gen
        for (let q = start[p]; q < start[p + 1]; q++) {
          const j = cells[q]
          if (hp[j] > 0 && !excluded[j]) {
            excluded[j] = 1
            list.push(this.ref(j, j % nx, Math.floor(j / nx) % ny, Math.floor(j / nxy)))
          }
        }
      }
    }
  }

  // ---------------------------------------------------------------- 批量移除、统计

  /** 剩余格子全部移除（拆完收尾）≈ CrumbleAll */
  crumbleAll(): WallCellRef[] {
    const out: WallCellRef[] = []
    const nx = this.nx, ny = this.ny, n = this.cellb.length, hp = this.hp
    let x = 0, y = 0, z = 0
    for (let i = 0; i < n; i++) {
      if (hp[i] > 0) {
        hp[i] = 0
        out.push(this.ref(i, x, y, z))
      }
      if (++x === nx) { x = 0; if (++y === ny) { y = 0; z++ } }
    }
    this.solid = 0
    this.markAllDirty()
    return out
  }

  /** 世界坐标框内的格子全部打掉（测试 / 截图用），按碎块扩展 ≈ DestroyBox */
  destroyBox(wx0: number, wy0: number, wz0: number, wx1: number, wy1: number, wz1: number): WallCellRef[] {
    const out: WallCellRef[] = []
    const c = this.cell
    const x0 = Math.max(Math.floor((wx0 - this.ox) / c), 0), x1 = Math.min(Math.floor((wx1 - this.ox) / c), this.nx - 1)
    const y0 = Math.max(Math.floor((wy0 - this.oy) / c), 0), y1 = Math.min(Math.floor((wy1 - this.oy) / c), this.ny - 1)
    const z0 = Math.max(Math.floor((wz0 - this.oz) / c), 0), z1 = Math.min(Math.floor((wz1 - this.oz) / c), this.nz - 1)
    for (let z = z0; z <= z1; z++) {
      for (let y = y0; y <= y1; y++) {
        for (let x = x0; x <= x1; x++) {
          const i = x + this.nx * (y + this.ny * z)
          if (this.hp[i] > 0) {
            this.hp[i] = 0
            this.solid--
            out.push(this.ref(i, x, y, z))
            this.markDirty(x, y, z)
          }
        }
      }
    }
    if (out.length > 0) {
      this.expandPieces(out)
      this.damageSeq = (this.damageSeq ?? 0) + 1 // 原版 2bf27d7 第 1746 行
    }
    return out
  }

  /** 第 y0 层及以上的格子全部移出网格（烟囱 / 水塔整体倾倒用）≈ TakeAbove */
  takeAbove(y0: number): WallCellRef[] {
    const out: WallCellRef[] = []
    for (let z = 0; z < this.nz; z++) {
      for (let y = Math.max(y0, 0); y < this.ny; y++) {
        for (let x = 0; x < this.nx; x++) {
          const i = x + this.nx * (y + this.ny * z)
          if (this.hp[i] > 0) {
            this.hp[i] = 0
            this.solid--
            out.push(this.ref(i, x, y, z))
            this.markDirty(x, y, z)
          }
        }
      }
    }
    return out
  }

  /** 某一层剩余格子数与重心（格子坐标）≈ LayerStats */
  layerStats(y: number): { n: number; cx: number; cz: number } {
    let n = 0, sx = 0, sz = 0
    for (let z = 0; z < this.nz; z++) {
      for (let x = 0; x < this.nx; x++) {
        if (this.hp[x + this.nx * (y + this.ny * z)] > 0) {
          n++
          sx += x + 0.5
          sz += z + 0.5
        }
      }
    }
    if (n > 0) return { n, cx: sx / n, cz: sz / n }
    return { n: 0, cx: 0, cz: 0 }
  }

  /** 0..1 已拆比例 ≈ Progress */
  progress(): number {
    if (this.total <= 0) return 1.0
    return 1.0 - this.solid / this.total
  }

  /** 与 AABB（世界坐标）是否有实心格子重叠 ≈ OverlapsAABB */
  overlapsAABB(minx: number, miny: number, minz: number, maxx: number, maxy: number, maxz: number): boolean {
    const c = this.cell
    const lx0 = minx - this.ox, lx1 = maxx - this.ox
    const ly0 = miny - this.oy, ly1 = maxy - this.oy
    const lz0 = minz - this.oz, lz1 = maxz - this.oz
    if (lx1 <= 0 || ly1 <= 0 || lz1 <= 0) return false
    if (lx0 >= this.nx * c || ly0 >= this.ny * c || lz0 >= this.nz * c) return false
    const x0 = Math.max(Math.floor(lx0 / c), 0), x1 = Math.min(Math.floor((lx1 - 1e-6) / c), this.nx - 1)
    const y0 = Math.max(Math.floor(ly0 / c), 0), y1 = Math.min(Math.floor((ly1 - 1e-6) / c), this.ny - 1)
    const z0 = Math.max(Math.floor(lz0 / c), 0), z1 = Math.min(Math.floor((lz1 - 1e-6) / c), this.nz - 1)
    for (let z = z0; z <= z1; z++) {
      for (let y = y0; y <= y1; y++) {
        for (let x = x0; x <= x1; x++) {
          if (this.hp[x + this.nx * (y + this.ny * z)] > 0) return true
        }
      }
    }
    return false
  }

  /** 承重：(x, y, z) 这格上面压着多少实心格（取周围 3×3 列里最多的那列）≈ LoadAbove */
  loadAbove(x: number, y: number, z: number): number {
    const nx = this.nx, ny = this.ny, nz = this.nz, hp = this.hp
    let best = 0
    for (let dz = -1; dz <= 1; dz++) {
      const cz = z + dz
      if (cz < 0 || cz >= nz) continue
      for (let dx = -1; dx <= 1; dx++) {
        const cx = x + dx
        if (cx < 0 || cx >= nx) continue
        let n = 0
        const base = cx + nx * ny * cz
        for (let cy = y + 1; cy < ny; cy++) if (hp[base + nx * cy] > 0) n++
        if (n > best) best = n
      }
    }
    return best
  }

  /** 一块水平范围里、顶面不高于 yTop 的最高实心格顶面（世界坐标）；往下最多找到 yMin，找不到返回 null ≈ TopBelow */
  topBelow(minx: number, minz: number, maxx: number, maxz: number, yTop: number, yMin: number): number | null {
    const c = this.cell
    const lx0 = minx - this.ox, lx1 = maxx - this.ox
    const lz0 = minz - this.oz, lz1 = maxz - this.oz
    if (lx1 <= 0 || lz1 <= 0 || lx0 >= this.nx * c || lz0 >= this.nz * c) return null
    const ly = yTop - this.oy
    if (ly <= 0) return null
    const x0 = Math.max(Math.floor(lx0 / c), 0), x1 = Math.min(Math.floor((lx1 - 1e-6) / c), this.nx - 1)
    const z0 = Math.max(Math.floor(lz0 / c), 0), z1 = Math.min(Math.floor((lz1 - 1e-6) / c), this.nz - 1)
    const yHi = Math.min(Math.floor(ly / c + 1e-4) - 1, this.ny - 1)
    const yLo = Math.max(Math.floor((yMin - this.oy) / c), 0)
    let best = -1
    const hp = this.hp, nx = this.nx, ny = this.ny
    for (let z = z0; z <= z1; z++) {
      for (let x = x0; x <= x1; x++) {
        const lo = Math.max(yLo, best + 1)
        for (let y = yHi; y >= lo; y--) {
          if (hp[x + nx * (y + ny * z)] > 0) { best = y; break }
        }
      }
    }
    if (best < 0) return null
    return this.oy + (best + 1) * c
  }

  /** 世界坐标的包围盒 [x0, y0, z0, x1, y1, z1] ≈ Bounds */
  bounds(): [number, number, number, number, number, number] {
    return [this.ox, this.oy, this.oz, this.ox + this.nx * this.cell, this.oy + this.ny * this.cell, this.oz + this.nz * this.cell]
  }

  /** 头顶标签位置 ≈ TopCenter */
  topCenter(): { x: number; y: number; z: number } {
    return { x: this.ox + this.nx * this.cell * 0.5, y: this.oy + this.ny * this.cell + 0.45, z: this.oz + this.nz * this.cell * 0.5 }
  }

  // ---------------------------------------------------------------- 重砌（练习墙）

  /** 开始“工人砌墙”动画：从底往上逐行出现 ≈ StartRebuild */
  startRebuild(): void {
    this.rebuildRow = 0
    this.rebuildTimer = 0
    this.cleared = false
    this.fill(0)
  }

  /** 返回是否在这一帧完成砌墙 ≈ UpdateRebuild */
  updateRebuild(dt: number): boolean {
    if (this.rebuildRow < 0) return false
    this.rebuildTimer += dt
    const rowTime = this.ny > 16 ? 0.05 : 0.07
    let changed = false
    while (this.rebuildTimer >= rowTime && this.rebuildRow < this.ny) {
      this.rebuildTimer -= rowTime
      this.rebuildRow++
      changed = true
    }
    if (changed) this.fill(this.rebuildRow)
    if (this.rebuildRow >= this.ny) {
      this.rebuildRow = -1
      this.cleared = false
      return true
    }
    return false
  }

  // ---------------------------------------------------------------- 分块网格

  /** 一块的网格数据（不改 dirty）≈ BuildChunk / BuildChunkSkin */
  buildChunk(ch: WallChunk): ChunkMesh {
    return this.skin ? this.buildChunkSkin(ch) : this.buildChunkPlain(ch)
  }

  /** 重建所有脏块，返回它们的网格（渲染层逐个替换）≈ RebuildDirty */
  rebuildDirty(): ChunkMesh[] {
    const out: ChunkMesh[] = []
    for (const ch of this.chunks) {
      if (ch.dirty) {
        ch.dirty = false
        out.push(this.buildChunk(ch))
      }
    }
    return out
  }

  /** 整栋所有块的网格（开局建一次；同时清掉 dirty） */
  buildAll(): ChunkMesh[] {
    const out: ChunkMesh[] = []
    for (const ch of this.chunks) {
      ch.dirty = false
      out.push(this.buildChunk(ch))
    }
    return out
  }

  private buildChunkPlain(ch: WallChunk): ChunkMesh {
    const groups = new Map<number, SlotGroup>()
    const order: SlotGroup[] = []
    const nx = this.nx, ny = this.ny, nz = this.nz
    const hp = this.hp, cb = this.cellb
    for (let z = ch.z0; z <= ch.z1; z++) {
      for (let y = ch.y0; y <= ch.y1; y++) {
        for (let x = ch.x0; x <= ch.x1; x++) {
          const i = x + nx * (y + ny * z)
          const h = hp[i]
          if (!(h > 0)) continue
          const b = cb[i], k = b >> 2
          const cracked = h < this.palCrack[k]
          let tone = (b & 3) + 1
          if (tone > this.palNt[k]) tone = 1   // 原版 slotStyle(…, wrapTone = false)：超出用第 1 个色调
          // 槽号：原版 2bf27d7 起普通楼也带末字节 (#m*1000 + 首字节 + 末字节*7)*100 + 色调*2 + 开裂（4b7df89 只看长度和首字节，
          // 铁皮 sheet / 钢梁 steel 撞号串色；现在不撞了）。撞了号的用这一块里先出现的那种的颜色（见 PLAN 第 6 节）
          let slot = this.palSlotSkin[k] + tone * 2 + (cracked ? 1 : 0)
          if (!Wall.slotCollide) slot = slot * 64 + k
          let g = groups.get(slot)
          if (!g) {
            const m = this.pal[k]!
            g = { slot, mat: m, tone, cracked, smooth: false, spec: slotStyleMaterial(m, tone, cracked), list: [] }
            groups.set(slot, g)
            order.push(g)
          }
          const list = g.list
          for (let fi = 0; fi < 6; fi++) {
            const ax = x + FN[fi * 3], ay = y + FN[fi * 3 + 1], az = z + FN[fi * 3 + 2]
            let exposed: boolean
            if (ax < 0 || ay < 0 || az < 0 || ax >= nx || ay >= ny || az >= nz) {
              exposed = !(fi === 3 && y === 0)   // 贴地的底面看不见
            } else {
              exposed = hp[ax + nx * (ay + ny * az)] <= 0
            }
            if (exposed) list.push(fi, x, y, z)
          }
        }
      }
    }
    return this.finishChunk(ch, order, null)
  }

  private buildChunkSkin(ch: WallChunk): ChunkMesh {
    const groups = new Map<number, SlotGroup>()
    const order: SlotGroup[] = []
    const nx = this.nx, ny = this.ny
    const hp = this.hp, cb = this.cellb
    const kinds = this.kinds!, inner = this.innerMat
    const KW = Synty.K_WALL, KR = Synty.K_ROOF
    let innerSlot = 0, innerDef: any = null
    if (inner) {
      const kb = keyBytes(inner)
      innerSlot = (kb.len * 1000 + kb.first + kb.last * 7) * 100
      innerDef = CONFIG.Materials[inner]
    }
    for (let z = ch.z0; z <= ch.z1; z++) {
      for (let y = ch.y0; y <= ch.y1; y++) {
        for (let x = ch.x0; x <= ch.x1; x++) {
          const i = x + nx * (y + ny * z)
          const h = hp[i]
          if (!(h > 0)) continue
          const ki = kinds[i]
          const shell = !!inner && (ki === KW || ki === KR)
          const b = cb[i], k = b >> 2
          for (let fi = 0; fi < 6; fi++) {
            const ax = x + FN[fi * 3], ay = y + FN[fi * 3 + 1], az = z + FN[fi * 3 + 2]
            if (!this.crossVisible(ax, ay, az)) continue
            // 朝房间（从来没实心过的格子）的面：平整不打乱；外墙 / 屋顶这一面用屋里的粉刷色
            const roomSide = cb[ax + nx * (ay + ny * az)] < 4
            const useInner = shell && roomSide
            let m: string, def: any, base: number
            if (useInner) { m = inner!; def = innerDef; base = innerSlot } else { m = this.pal[k]!; def = CONFIG.Materials[m]; base = this.palSlotSkin[k] }
            const cracked = h < def.hp * this.hpMul * this.towerHpMul * CONFIG.CRACK_RATIO
            let tone = (b & 3) + 1
            const nt = def.tones.length
            if (tone > nt) tone = (tone - 1) % nt + 1
            let slot = base + tone * 2 + (cracked ? 1 : 0)
            if (!Wall.slotCollide) slot = slot * 64 + (useInner ? 63 : k)
            if (roomSide) slot += 0.5
            let g = groups.get(slot)
            if (!g) {
              g = { slot, mat: m, tone, cracked, smooth: roomSide, spec: slotStyleMaterial(m, tone, cracked), list: [] }
              groups.set(slot, g)
              order.push(g)
            }
            g.list.push(fi, x, y, z)
          }
        }
      }
    }
    // 锚点格还在的碎块，外壳画出来
    const alive: number[] = []
    const pieces = this.chunkPieces && this.chunkPieces[ch.index]
    if (pieces && this.skin) {
      const anchor = this.skin.pieceAnchor
      for (const p of pieces) if (hp[anchor[p]] > 0) alive.push(p)
    }
    return this.finishChunk(ch, order, alive)
  }

  private finishChunk(ch: WallChunk, order: SlotGroup[], alive: number[] | null): ChunkMesh {
    solidBuf_.reset()
    alphaBuf_.reset()
    for (const g of order) {
      const buf = g.spec.kind === 'alpha' ? alphaBuf_ : solidBuf_
      const start = buf.ni
      emitFaces(buf, g.list, 0, 0, 0, g.smooth ? 0 : this.jitter, this.cell, g.spec)
      buf.groups.push({ start, count: buf.ni - start, slot: g.slot, mat: g.mat, tone: g.tone, cracked: g.cracked, smooth: g.smooth, spec: g.spec })
    }
    let skin: MeshData | null = null
    if (alive && alive.length > 0 && this.skin) {
      skinBuf_.reset()
      Synty.emitSkin(skinBuf_, this.skin, alive, 0, 0, 0)
      skin = skinBuf_.finish()
    }
    return { chunk: ch, solid: solidBuf_.finish(), alpha: alphaBuf_.finish(), skin }
  }

  /** ≈ Wall.SlotMaterial（实现在 mat.ts） */
  static slotMaterial = slotMaterial

  /**
   * 分块网格按槽号分组、撞号的材质共用颜色（原版 4b7df89 的做法，233 版照这个）。测试里设 false：每种材质各自一组，
   * 用来和原版 2bf27d7 关掉槽号缓存后的颜色逐面比（原版 2bf27d7 的槽号缓存是整个进程一份，撞号时谁先画出来用谁的颜色，
   * 先后跟着它 14 格分块的遍历顺序走，233 版 8 格分块没法逐面复现，见 PLAN 第 6 节）
   */
  static slotCollide = true
  /** ≈ Wall.EmitFaces */
  static emitFaces: typeof emitFaces
}

/**
 * 把 {面号, x, y, z, …} 列表写进网格缓冲（坐标减去 offset，米）≈ Wall.EmitFaces。
 * 每个面 4 个顶点、2 个三角形（原版 6 个顶点：p0 p1 p2 / p0 p2 p3，这里共用成索引）；
 * jitter > 0 时角点按格点坐标打乱（Synty.jitter，相邻面共用的角点一致，不裂缝）。
 * spec 给了就写顶点色（rgba = 材质色，alpha 材质带透明度）。
 */
export function emitFaces(buf: MeshBuf, list: ArrayLike<number>, offX: number, offY: number, offZ: number, jitter: number, cell?: number, spec?: MatSpec | null): void {
  const CS = cell || C
  const nf = list.length >> 2
  buf.reserve(nf * 4, nf * 6)
  const col = buf.hasColor && spec
  const r = spec ? spec.r : 1, g = spec ? spec.g : 1, b = spec ? spec.b : 1, a = spec ? spec.a : 1
  const J = J_
  for (let k = 0; k < list.length; k += 4) {
    const f = list[k] * 3
    const x = list[k + 1], y = list[k + 2], z = list[k + 3]
    const nx = FN[f], ny = FN[f + 1], nz = FN[f + 2]
    const ux = FU[f], uy = FU[f + 1], uz = FU[f + 2], vx = FV[f], vy = FV[f + 1], vz = FV[f + 2]
    let v0: number
    if (jitter > 0) {
      const bx = x + FB[f], by = y + FB[f + 1], bz = z + FB[f + 2]
      v0 = buf.nv
      for (let ci = 0; ci < 4; ci++) {
        let cx = bx, cy = by, cz = bz
        if (ci === 1 || ci === 2) { cx += ux; cy += uy; cz += uz }
        if (ci === 2 || ci === 3) { cx += vx; cy += vy; cz += vz }
        Synty.jitter(cx, cy, cz, J)
        buf.vertex(cx * CS + J[0] * jitter - offX, cy * CS + J[1] * jitter - offY, cz * CS + J[2] * jitter - offZ, nx, ny, nz)
      }
    } else {
      const px = (x + FB[f]) * CS - offX, py = (y + FB[f + 1]) * CS - offY, pz = (z + FB[f + 2]) * CS - offZ
      const Ux = ux * CS, Uy = uy * CS, Uz = uz * CS, Vx = vx * CS, Vy = vy * CS, Vz = vz * CS
      v0 = buf.vertex(px, py, pz, nx, ny, nz)
      buf.vertex(px + Ux, py + Uy, pz + Uz, nx, ny, nz)
      buf.vertex(px + Ux + Vx, py + Uy + Vy, pz + Uz + Vz, nx, ny, nz)
      buf.vertex(px + Vx, py + Vy, pz + Vz, nx, ny, nz)
    }
    if (col) for (let q = 0; q < 4; q++) buf.color(v0 + q, r, g, b, a)
    buf.tri(v0, v0 + 1, v0 + 2)
    buf.tri(v0, v0 + 2, v0 + 3)
  }
}
Wall.emitFaces = emitFaces
