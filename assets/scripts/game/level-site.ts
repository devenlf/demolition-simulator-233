// ≈ Game/LevelSite.lua：街区关卡场景（第三至五章 60 单）：按设计总图（pipeline/design/maps.py + Data/Levels.lua）装入对应街区。
//   · 第三章（lot 城区大地块）：独立大地块 + 井字形四面道路网、斑马线、周边城市楼群、行道树、可砸街边道具、警示条
//   · 第四章（park 向阳机械厂老厂区 372×266m）：整张持久厂区总图——5 大功能区分色 20 地块、8m 十字厂区路网、
//     东侧 270m 铁路专用线（合批）、全厂砖灰围墙与南大门、视野内未拆邻地的真实楼群代理 + 已验收地块永久保持拆平空地
//   · 第五章（town 清河镇 536×396m）：整张持久小镇总图——20 片区纵横镇街、南边国道、536m 蜿蜒清河水面与石砌护岸、
//     沿河树列、视野内未拆邻片的真实镇景代理 + 已验收片区永久保持拆平空地
//
// 这里不建节点：levelSiteLoad 返回 { info（楼列表、出生点、活动范围、粉碎机……）, scene（场景清单，见 scene-spec.ts），
// lightWalls（拆除区光墙，原版 bf6a7dc：HazardTape.Build 顺手立的 LightWall，归属 "level"）}，
// 渲染层照 scene 建地面 / 道路 / 合批 / 装饰 / 代理 / 碰撞盒；levelSitePlaceProps 返回要摆的可砸街边道具清单。
// 关卡坐标：x 沿马路，y 朝北（= 世界 z）；世界坐标 = 关卡坐标 + (OX, OZ)。
//
// 爬塔 41–80 整图（原版 2bf27d7 LevelSite.LoadTowerWorld / SwitchTowerPlot / PlotInfo / MarkTowerPlotCleared / SetTowerBeacon，爬塔 M3 移植）：
//   levelSiteLoadTowerWorld 一次装好整张厂区 / 小镇（所有没拆平地块的楼都进 District，不画远处邻地代理），
//   本层的倒塌黄区 + 警示条 + 光墙单独一份清单（overlay），同区段换层只换这一份（levelSiteSwitchTowerPlot），不重载大地形；
//   每块地的底坪单独分组（plot<号>），通关后换成拆平的碎石色（levelSitePlotClearedSlab）。普通合同的 levelSiteLoad 不变。
import { LEVELS } from './data/levels'
import { SYNTY_INDEX } from './data/synty-index'
import { arr, hashInt } from './lua-compat'
import { assignVariants, variantPoint } from './districts'
import { genSetOnPodium } from './gen'
import { decorInfo, footprint } from './decor'
import { hazardTape, tapeBatch } from './hazard-tape'
import { lightWallForTape, LightWallGeom } from './light-wall'
import { BatchSpec, Box6, DecorSpec, emptyScene, matColor, MatSpec, PartSpec, SceneSpec } from './scene-spec'

/** 关卡场景的世界偏移（米） */
export const LEVEL_OX = 2000.0, LEVEL_OZ = 0.0

const C = 0.25

/** 关卡表：list（60 单）+ byNo（合同号 → 关卡）+ maps */
export const LEVEL_LIST: any[] = LEVELS.list
export const LEVEL_BY_NO: Record<number, any> = {}
for (const lv of LEVEL_LIST) LEVEL_BY_NO[lv.no] = lv
export const LEVEL_MAPS: any = LEVELS.maps

// 与 pipeline/design/contracts.py 完全一致的总图网格常量
const PARK_W = 372, PARK_H = 266
const PCOLS = [6, 78, 150, 222, 294]
const PROWS = [10, 74, 138, 202]
const PW = 64, PH = 56

const TOWN_W = 536, TOWN_H = 396
const TCOLS = [8, 114, 220, 326, 432]
const TROWS = [12, 98, 184]
const TNORTH = 312
const TW = 96, TH = 76

let cur_: any = null
let loaded_ = false
let neighborStats_: NeighborStats = { map: null, activeNo: 0, clearedPlots: 0, standingPlots: 0, neighborModels: 0 }
/** 爬塔整图（原版 2bf27d7 wholeWorld_ / worldMap_） */
let wholeWorld_ = false
let worldMap_: string | null = null
/** 整图里每块地底坪拆平后的样子（原版 plotSlabs_：节点 + clearedMat；233 记清单零件，换色时另出一份） */
let plotSlabs_: Record<number, { part: PartSpec, clearedMat: MatSpec }> = {}

export interface NeighborStats { map: string | null, activeNo: number, clearedPlots: number, standingPlots: number, neighborModels: number }

export function levelSiteLoaded(): boolean { return loaded_ }
/** 当前关卡数据 */
export function levelSiteCurrent(): any { return cur_ }
export function levelSiteNeighborStats(): NeighborStats { return neighborStats_ }
/** 装的是不是爬塔整图（41–80） */
export function levelSiteWholeWorld(): boolean { return wholeWorld_ }

export function levelSiteUnload(): void {
  loaded_ = false
  cur_ = null
  wholeWorld_ = false
  worldMap_ = null
  plotSlabs_ = {}
  neighborStats_ = { map: null, activeNo: 0, clearedPlots: 0, standingPlots: 0, neighborModels: 0 }
}

/** 世界坐标的点在不在本单的倒塌落区（黄区）里（≈ LevelSite.InZone） */
export function levelSiteInZone(x: number, z: number): boolean {
  if (!cur_) return false
  const lx = x - LEVEL_OX, lz = z - LEVEL_OZ
  for (const zn of arr<any[]>(cur_.zones)) {
    if (zn[0] === 'rect') {
      if (lx >= zn[1] && lx <= zn[1] + zn[3] && lz >= zn[2] && lz <= zn[2] + zn[4]) return true
    } else {
      const dx = lx - zn[1], dz = lz - zn[2]
      if (dx * dx + dz * dz <= zn[3] * zn[3]) return true
    }
  }
  return false
}

/** District.Load 的列表项：城市包楼（model…）或生成的楼（gen…） */
export interface LevelSlotDef {
  model?: string
  x?: number
  z?: number
  rot?: number
  mirror?: boolean
  pal?: number
  fixRot?: boolean
  /** 生成的楼：关卡里这一块的参数 */
  gen?: any
  seed?: number
  /** 生成的楼的关卡原点（世界米） */
  ox?: number
  oz?: number
  label?: string
  keep?: boolean
  main?: boolean
  contract?: boolean
  /** 属于第几单（关卡号；原版 2bf27d7 加的，爬塔整图按层分楼用） */
  floorNo?: number
}

/** 关卡数据 → District 的楼列表（世界坐标；≈ LevelSite.Slots） */
export function levelSiteSlots(lv: any): LevelSlotDef[] {
  const OX = LEVEL_OX, OZ = LEVEL_OZ
  const syn: LevelSlotDef[] = [], list: LevelSlotDef[] = []
  const pods: Record<string, any> = {}
  for (const p of lv.pieces) if (p.gen === 'podium') pods[p.ref] = p
  lv.pieces.forEach((p: any, idx: number) => {
    const i = idx + 1
    if (p.syn) {
      const b: LevelSlotDef = { model: p.syn, x: OX + p.x, z: OZ + p.y, rot: p.rot ?? 0, label: p.label, keep: p.keep,
        main: p.main, contract: !p.keep, floorNo: lv.no }
      if (p.main) b.fixRot = true
      syn.push(b)
      list.push(b)
    } else {
      if (p.on && pods[p.on]) genSetOnPodium(p, pods[p.on])
      list.push({ gen: p, seed: lv.no * 100 + i, ox: OX, oz: OZ, label: p.label, keep: p.keep, main: p.main, contract: !p.keep, floorNo: lv.no })
    }
  })
  assignVariants(syn as any, lv.no)
  return list
}

/** 活动范围（关卡坐标）：第三章是整块地 + 马路；厂区 / 小镇围绕本单地块留宽敞视野与街道范围（含倒塌落区）（≈ LevelSite.Bounds） */
export function levelSiteBounds(lv: any): number[] {
  if (lv.map === 'lot') return lv.bounds
  const r = lv.region
  let x0 = r[0] - 24, z0 = r[1] - 18, x1 = r[0] + r[2] + 24, z1 = r[1] + r[3] + 24
  for (const z of arr<any[]>(lv.zones)) {
    if (z[0] === 'rect') {
      x0 = Math.min(x0, z[1] - 8); z0 = Math.min(z0, z[2] - 8)
      x1 = Math.max(x1, z[1] + z[3] + 8); z1 = Math.max(z1, z[2] + z[4] + 8)
    }
  }
  return [x0, z0, x1, z1]
}

/** 清河中心线在 x 处的 z 坐标和半宽（第五章 town 地图用）；没有河 = null */
export function riverCenterAt(x: number): [number, number] | null {
  const town = LEVEL_MAPS && LEVEL_MAPS.town
  if (!town || !town.river) return null
  const pts: number[][] = town.river
  const hw = (town.riverW ?? 26) * 0.5
  if (x <= pts[0][0]) return [pts[0][1], hw]
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], b = pts[i + 1]
    if (x >= a[0] && x <= b[0]) {
      const t = (x - a[0]) / Math.max(1e-4, b[0] - a[0])
      return [a[1] + (b[1] - a[1]) * t, hw]
    }
  }
  return [pts[pts.length - 1][1], hw]
}

function inRiver(lv: any, lx: number, lz: number, pad: number): boolean {
  if (lv.map !== 'town') return false
  const rc = riverCenterAt(lx)
  if (!rc) return false
  return Math.abs(lz - rc[0]) <= rc[1] + (pad ?? 0)
}

/** 某单（合同号 no）是否已经验收拆平（老厂区 / 清河镇持久空地展示）；clearedSet = 存档里的合同记录（"lv<号>" → { stars } 或 true） */
export function isPlotCleared(no: number, clearedSet?: Record<string, any> | null): boolean {
  const rec = clearedSet ? clearedSet['lv' + no] : undefined
  if (rec && typeof rec === 'object') return (rec.stars ?? 0) > 0
  return rec === true
}

/** 关卡坐标 (lx, lz) 是否避开本单地块、倒塌黄区、出生点、粉碎机和清河河道 */
function isClearForDecor(lv: any, lx: number, lz: number, pad?: number): boolean {
  pad = pad ?? 2.0
  if (wholeWorld_ && worldMap_) {
    // 原版 2bf27d7：整图里所有地块都要避开（不只是本单）
    for (const other of LEVEL_LIST) {
      if (other.map === worldMap_) {
        const cr = other.region
        if (lx >= cr[0] - pad && lx <= cr[0] + cr[2] + pad && lz >= cr[1] - pad && lz <= cr[1] + cr[3] + pad) return false
      }
    }
  } else {
    const r = lv.region
    if (lx >= r[0] - pad && lx <= r[0] + r[2] + pad && lz >= r[1] - pad && lz <= r[1] + r[3] + pad) return false
  }
  for (const zn of arr<any[]>(lv.zones)) {
    if (zn[0] === 'rect') {
      if (lx >= zn[1] - pad - 2 && lx <= zn[1] + zn[3] + pad + 2 && lz >= zn[2] - pad - 2 && lz <= zn[2] + zn[4] + pad + 2) return false
    } else {
      const dx = lx - zn[1], dz = lz - zn[2]
      const rad = zn[3] + pad + 2
      if (dx * dx + dz * dz <= rad * rad) return false
    }
  }
  if (lv.start) {
    const dx = lx - lv.start[0], dz = lz - lv.start[1]
    if (dx * dx + dz * dz < (4.5 + pad) ** 2) return false
  }
  for (const c of arr<number[]>(lv.crushers)) {
    const dx = lx - c[0], dz = lz - c[1]
    if (dx * dx + dz * dz < (5.5 + pad) ** 2) return false
  }
  if (inRiver(lv, lx, lz, pad + 1.5)) return false
  return true
}

//////////////////////////////////////////////////////////////// 场景清单的小工具
/** 材质的缓存键（≈ Mat.Color 的 string.format("o%.3f_%.3f_%.3f_%.2f_%.2f", …)：同参数 = 同一个材质） */
function matKey(m: MatSpec): string {
  if (m.kind === 'color') return `o${m.r.toFixed(3)}_${m.g.toFixed(3)}_${m.b.toFixed(3)}_${m.rough.toFixed(2)}_${m.metal.toFixed(2)}`
  if (m.kind === 'alpha') return `a${m.r.toFixed(3)}_${m.g.toFixed(3)}_${m.b.toFixed(3)}_${m.a.toFixed(3)}`
  return `u${m.r.toFixed(3)}_${m.g.toFixed(3)}_${m.b.toFixed(3)}`
}

class SceneBuilder {
  s: SceneSpec = emptyScene()
  /** 拆除区光墙（警示条顺手立的，原版 LightWall.Build owner = "level"） */
  lightWalls: LightWallGeom[] = []
  /** @param group 没指定分组时用的组（整图的本层叠加层是 'plotfx'） */
  constructor(readonly group = 'site') {}
  /** 薄板（地面、路、标线）：关卡坐标的矩形，顶面在 y，0.1 米厚；不投影。返回零件（没建出来 null） */
  slab(x0: number, z0: number, x1: number, z1: number, y: number, mat: MatSpec, group?: string): PartSpec | null {
    if (x1 <= x0 || z1 <= z0) return null
    const p: PartSpec = { model: 'Box', pos: [LEVEL_OX + (x0 + x1) * 0.5, y - 0.05, LEVEL_OZ + (z0 + z1) * 0.5],
      size: [x1 - x0, 0.1, z1 - z0], mat, castShadows: false, group: group ?? this.group }
    this.s.parts.push(p)
    return p
  }
  part(model: 'Box' | 'Cylinder', pos: number[], size: number[], mat: MatSpec, castShadows: boolean, group?: string) {
    this.s.parts.push({ model, pos, size, mat, castShadows, group: group ?? this.group })
  }
  batch(b: BatchSpec) { this.s.batches.push(b) }
  /**
   * 原版 2bf27d7：地面 / 路 / 标线这些薄板不再一块一个零件，按材质攒进一个合批（ParkRoads / TownRoads / LotRoads，
   * Mat.Color 同参数是同一个材质 → 同一组）；长方体和原来的 slab 一样（顶面在 y、0.1 米厚、不投影）
   */
  private roadGroups: { boxes: Box6[], mat: MatSpec }[] = []
  private roadByKey = new Map<string, Box6[]>()
  road(x0: number, z0: number, x1: number, z1: number, y: number, mat: MatSpec) {
    if (x1 <= x0 || z1 <= z0) return
    const key = matKey(mat)
    let list = this.roadByKey.get(key)
    if (!list) {
      list = []
      this.roadByKey.set(key, list)
      this.roadGroups.push({ boxes: list, mat })
    }
    list.push([LEVEL_OX + x0, y - 0.10, LEVEL_OZ + z0, LEVEL_OX + x1, y, LEVEL_OZ + z1])
  }
  /** 攒好的薄板合成一批（≈ emitBatchedBoxes(root_, name, groups)） */
  flushRoads(name: string) {
    if (this.roadGroups.length > 0) this.batch({ name, groups: this.roadGroups, group: 'site' })
    this.roadGroups = []
    this.roadByKey = new Map()
  }
  /** drawDistance（爬塔整图，原版 2bf27d7 树 125 / 远景 240 米）：0 / 不给 = 不限 */
  decor(model: string, x: number, z: number, yaw: number, scale: number, castShadows: boolean, group?: string, drawDistance?: number) {
    const d: DecorSpec = { model, x, y: 0, z, yaw, scale, castShadows, group: group ?? this.group }
    if (drawDistance && drawDistance > 0) d.drawDistance = drawDistance
    this.s.decor.push(d)
  }
}

//////////////////////////////////////////////////////////////// 远处邻地
/** 渲染整张持久大地图上“视野内邻近未拆地块”的真实建筑静态代理（已拆平地块永久保留平地空地！） */
function buildPersistentNeighbors(sb: SceneBuilder, lv: any, clearedSet: Record<string, any> | null | undefined) {
  const OX = LEVEL_OX, OZ = LEVEL_OZ
  const r = lv.region
  const myCx = r[0] + r[2] * 0.5, myCz = r[1] + r[3] * 0.5
  const maxRange = lv.map === 'town' ? 185 : 165
  let clearedN = 0, standingN = 0, modelsN = 0
  // 定制主楼在远处邻地的轻量几何外观（不跑体素构建，瞬间出轮廓且不拖慢进图）
  const silWall = matColor(0.62, 0.60, 0.56, 0.9)
  const silRoof = matColor(0.45, 0.48, 0.54, 0.85)
  const silBrick = matColor(0.64, 0.44, 0.36, 0.9)
  const silSteel = matColor(0.44, 0.50, 0.56, 0.6, 0.4)
  const silBoxes: Record<string, Box6[]> = { wall: [], roof: [], brick: [], steel: [] }
  const pushSil = (kind: string, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number) => {
    silBoxes[kind].push([OX + x0, y0, OZ + z0, OX + x1, y1, OZ + z1])
  }
  for (const other of LEVEL_LIST) {
    if (other.map === lv.map && other.no !== lv.no) {
      if (isPlotCleared(other.no, clearedSet)) {
        clearedN++
      } else {
        standingN++
        const oreg = other.region
        const ocx = oreg[0] + oreg[2] * 0.5, ocz = oreg[1] + oreg[3] * 0.5
        if (Math.abs(ocx - myCx) <= maxRange && Math.abs(ocz - myCz) <= maxRange) {
          const synSlots: any[] = []
          for (const p of other.pieces) {
            if (p.syn) {
              synSlots.push({ model: p.syn, x: OX + p.x, z: OZ + p.y, rot: p.rot ?? 0, fixRot: p.main === true })
            } else {
              // 邻居地块里的定制主楼 / 大型构筑物（冷却塔、大烟囱、钟楼、大跨车间、12F 住宅、老石桥等）
              const g = p.gen
              if (g === 'cooling') {
                const rad = p.r0 ?? 16
                const h = p.h ?? 45
                sb.part('Cylinder', [OX + p.cx, h * 0.5, OZ + p.cy], [rad * 1.7, h, rad * 1.7], silWall, false, 'neighbors')
                modelsN++
              } else if (g === 'cylinder') {
                const rad = p.r ?? 3
                const h = p.h ?? 20
                sb.part('Cylinder', [OX + p.cx, h * 0.5, OZ + p.cy], [rad * 2, h, rad * 2], h > 25 ? silBrick : silSteel, false, 'neighbors')
                modelsN++
              } else if (g === 'clock' || g === 'tower' || g === 'hall' || g === 'podium' || g === 'stage' || g === 'box' || g === 'deck') {
                const w = p.w ?? 14, d = p.d ?? 14
                const h = p.h ?? ((p.f ?? 4) * 3.3)
                const y0 = p.baseY ?? (g === 'deck' ? 5.0 : 0.0)
                const y1 = g === 'deck' ? (y0 + 1.6) : (y0 + h)
                const col = (g === 'hall' || g === 'deck') ? 'steel' : (g === 'clock' ? 'brick' : 'wall')
                pushSil(col, p.x, y0, p.y, p.x + w, y1, p.y + d)
                pushSil('roof', p.x - 0.3, y1, p.y - 0.3, p.x + w + 0.3, y1 + 0.6, p.y + d + 0.3)
                modelsN++
              }
            }
          }
          assignVariants(synSlots, other.no)
          for (const b of synSlots) {
            const ix = SYNTY_INDEX[b.model]
            if (ix) {
              const [cx, cz] = variantPoint(ix.nx, ix.nz, -ix.ox, -ix.oz, b, C)
              sb.s.proxies.push({ model: b.model, x: b.x + cx, z: b.z + cz, rot: b.rot, mirror: !!b.mirror, pal: b.pal ?? 0,
                castShadows: false, group: 'neighbors' })
              modelsN++
            }
          }
        }
      }
    }
  }
  const groups: { boxes: Box6[], mat: MatSpec }[] = []
  if (silBoxes.wall.length > 0) groups.push({ boxes: silBoxes.wall, mat: silWall })
  if (silBoxes.roof.length > 0) groups.push({ boxes: silBoxes.roof, mat: silRoof })
  if (silBoxes.brick.length > 0) groups.push({ boxes: silBoxes.brick, mat: silBrick })
  if (silBoxes.steel.length > 0) groups.push({ boxes: silBoxes.steel, mat: silSteel })
  if (groups.length > 0) sb.batch({ name: 'NeighborSilhouettes', groups, group: 'neighbors' })
  neighborStats_ = { map: lv.map, activeNo: lv.no, clearedPlots: clearedN, standingPlots: standingN, neighborModels: modelsN }
}

const BLD_POOLS: Record<string, string[]> = {
  lot: [
    'SM_Bld_Apartments_04', 'SM_Bld_Apartments_03', 'SM_Bld_OfficeRound_01',
    'SM_Bld_OfficeOctagon_01', 'SM_Bld_CityHall_01', 'SM_Bld_Shop_02',
    'SM_Bld_Shop_03', 'SM_Bld_OfficeOld_Small_01',
  ],
}
const TREES = ['SM_Env_Generic_Tree_01', 'SM_Env_Generic_Tree_03', 'SM_Env_Generic_Tree_05']

/**
 * 黄色倒塌落区 + 警示条（三张图共用的那一段）。第三章（tapeFirst）：先警示条后落区，方形落区攒进薄板合批、圆形落区不投影
 * （原版 2bf27d7 buildLotWorld）；第四 / 五章是原版 buildPlotOverlay：落区是零件、圆形照旧投影
 */
function zonesAndTape(sb: SceneBuilder, lv: any, yellow: MatSpec, tapeFirst: boolean, skip?: (x: number, z: number) => boolean) {
  const OX = LEVEL_OX, OZ = LEVEL_OZ
  const r = lv.region
  const rx0 = r[0], rz0 = r[1], rx1 = r[0] + r[2], rz1 = r[1] + r[3]
  const zones = () => {
    for (const z of arr<any[]>(lv.zones)) {
      if (z[0] === 'rect') {
        if (tapeFirst) sb.road(z[1], z[2], z[1] + z[3], z[2] + z[4], 0.032, yellow)
        else sb.slab(z[1], z[2], z[1] + z[3], z[2] + z[4], 0.032, yellow)
      } else {
        sb.part('Cylinder', [OX + z[1], 0.0, OZ + z[2]], [z[3] * 2, 0.06, z[3] * 2], yellow, !tapeFirst)
      }
    }
  }
  const tape = () => {
    const tapeOpts = {
      gateX: OX + (lv.start ? lv.start[0] : (rx0 + rx1) * 0.5),
      gateW: 8.0,
      skipFn: skip,
    }
    const t = hazardTape(OX + rx0 - 0.45, OZ + rz0 - 0.45, OX + rx1 + 0.45, OZ + rz1 + 0.45, tapeOpts)
    sb.batch(tapeBatch(t, sb.group))
    // 原版 bf6a7dc：HazardTape.Build 末尾沿同一圈立「拆除区」光墙（owner = "level"）
    const lw = lightWallForTape(t.x0, t.z0, t.x1, t.z1, tapeOpts, 'level')
    if (lw) sb.lightWalls.push(lw)
  }
  if (tapeFirst) { tape(); zones() } else { zones(); tape() }
}

/**
 * 爬塔整图的选项（原版 2bf27d7 buildParkWorld / buildTownWorld 的 opts）：wholeWorld = 整张图都进 District（不画远处邻地代理、树铺满全图、
 * 树 125 / 远景 240 米绘制距离、每块底坪单独一组）；overlay = 本层黄区 + 警示条另装的那份清单（同区段换层只换它）
 */
interface WorldOpts { wholeWorld?: boolean; overlay?: SceneBuilder }

/** 本层倒塌黄区 + 警示条（≈ 原版 2bf27d7 buildPlotOverlay；小镇的警示条跳过河面） */
function plotOverlay(sb: SceneBuilder, lv: any) {
  const OX = LEVEL_OX, OZ = LEVEL_OZ
  const yellow = matColor(0.95, 0.78, 0.15, 0.65)
  zonesAndTape(sb, lv, yellow, false, lv.map === 'town' ? (wx, wz) => inRiver(lv, wx - OX, wz - OZ, 0.5) : undefined)
}

/** 地块底坪：记下拆平后换成什么色（≈ plotSlabs_[c.no] = { node, clearedMat }）；整图里每块单独一组 plot<号>（换色时整组藏起来） */
function plotSlab(sb: SceneBuilder, c: any, m: MatSpec, clearedMat: MatSpec, whole: boolean) {
  const cr = c.region
  const p = sb.slab(cr[0], cr[1], cr[0] + cr[2], cr[1] + cr[3], 0.008, m, whole ? 'plot' + c.no : undefined)
  if (p) plotSlabs_[c.no] = { part: p, clearedMat }
}

//////////////////////////////////////////////////////////////// 第四章：整张 372×266m 向阳机械厂老厂区（总图 1:1 还原）
function buildParkWorld(sb: SceneBuilder, lv: any, clearedSet: Record<string, any> | null | undefined, opts?: WorldOpts) {
  const whole = !!(opts && opts.wholeWorld)
  const treeDrawDist = whole ? 125.0 : 0.0
  const skyDrawDist = whole ? 240.0 : 0.0
  const OX = LEVEL_OX, OZ = LEVEL_OZ
  const r = lv.region
  const rx0 = r[0], rz0 = r[1], rx1 = r[0] + r[2], rz1 = r[1] + r[3]
  const grass = matColor(0.39, 0.48, 0.30, 0.95)
  const yardBase = matColor(0.62, 0.60, 0.55, 0.95)
  const asphalt = matColor(0.28, 0.29, 0.31, 0.92)
  const walk = matColor(0.71, 0.69, 0.64, 0.9)
  const yellow = matColor(0.95, 0.78, 0.15, 0.65)
  const white = matColor(0.92, 0.92, 0.90, 0.65)
  const clearedMat = matColor(0.47, 0.44, 0.39, 0.95)
  const groupMats: Record<string, MatSpec> = {
    '生活': matColor(0.57, 0.59, 0.50, 0.95),
    '生产': matColor(0.56, 0.51, 0.45, 0.95),
    '仓储': matColor(0.50, 0.53, 0.57, 0.95),
    '办公': matColor(0.55, 0.51, 0.56, 0.95),
    '地标': matColor(0.60, 0.51, 0.47, 0.95),
  }
  const road = sb.road.bind(sb)   // 原版 2bf27d7 addParkSlab：路网薄板攒成一批 ParkRoads
  // 郊外草地 + 整座老厂区底坪 + 南侧厂外公路
  road(-90, -90, PARK_W + 90, PARK_H + 90, -0.04, grass)
  road(0, -4, PARK_W, PARK_H + 4, -0.01, yardBase)
  road(-80, -14, PARK_W + 80, -4, 0.0, asphalt)
  road(-80, -16.4, PARK_W + 80, -14, 0.035, walk)
  road(-80, -9.15, PARK_W + 80, -8.85, 0.014, white)
  // 厂区内部十字主干道（5 列 4 行地块间的 8m 宽通道）
  for (let i = 0; i < PCOLS.length - 1; i++) {
    const gx0 = PCOLS[i] + PW, gx1 = PCOLS[i + 1]
    road(gx0, -4, gx1, PARK_H + 4, 0.002, asphalt)
    const xm = (gx0 + gx1) * 0.5
    road(xm - 0.08, 2, xm + 0.08, PARK_H - 2, 0.014, yellow)
  }
  for (let j = 0; j < PROWS.length - 1; j++) {
    const gz0 = PROWS[j] + PH, gz1 = PROWS[j + 1]
    road(0, gz0, PARK_W - 10, gz1, 0.002, asphalt)
    const zm = (gz0 + gz1) * 0.5
    road(4, zm - 0.08, PARK_W - 12, zm + 0.08, 0.014, yellow)
  }
  // 厂门前东西环道
  road(0, -4, PARK_W - 10, 9.5, 0.001, asphalt)
  sb.flushRoads('ParkRoads')
  // 全部 20 个功能区地块底坪（已拆平地块显示深碎石空地色！）
  for (const c of LEVEL_LIST) {
    if (c.map === 'park') {
      const cleared = (c.no !== lv.no) && isPlotCleared(c.no, clearedSet)
      const m = cleared ? clearedMat : (groupMats[c.group] || yardBase)
      plotSlab(sb, c, m, clearedMat, whole)
    }
  }
  // 东侧 270m 铁路专用线（总图 x = PARK_W-7 ~ PARK_W-4）+ 全厂砖灰围墙与南厂门（一次合批！）
  const wallBoxes: Box6[] = [], capBoxes: Box6[] = [], railBoxes: Box6[] = [], sleeperBoxes: Box6[] = [], ballastBoxes: Box6[] = []
  const wb = (t: Box6[], x0: number, y0: number, z0: number, x1: number, y1: number, z1: number) => { t.push([OX + x0, y0, OZ + z0, OX + x1, y1, OZ + z1]) }
  // 铁路专用线
  wb(ballastBoxes, PARK_W - 8.8, 0.0, -4, PARK_W - 2.2, 0.06, PARK_H)
  wb(railBoxes, PARK_W - 7.1, 0.06, -4, PARK_W - 6.85, 0.22, PARK_H)
  wb(railBoxes, PARK_W - 4.15, 0.06, -4, PARK_W - 3.9, 0.22, PARK_H)
  for (let zz = -2; zz <= PARK_H - 2; zz += 2.8) {
    wb(sleeperBoxes, PARK_W - 8.1, 0.05, zz, PARK_W - 2.9, 0.12, zz + 0.32)
  }
  // 全厂围墙（南门 x ∈ [164, 184] 敞开并立高大厂门柱与红门楣）
  const gx0 = PCOLS[2] + 14, gx1 = PCOLS[2] + 34
  wb(wallBoxes, 0, 0, -4.3, gx0, 2.6, -3.9)
  wb(wallBoxes, gx1, 0, -4.3, PARK_W, 2.6, -3.9)
  wb(wallBoxes, 0, 0, PARK_H + 3.8, PARK_W, 2.6, PARK_H + 4.2)
  wb(wallBoxes, -0.4, 0, -4.3, 0.0, 2.6, PARK_H + 4.2)
  wb(wallBoxes, PARK_W, 0, -4.3, PARK_W + 0.4, 2.6, PARK_H + 4.2)
  // 厂大门双柱与横梁
  wb(wallBoxes, gx0 - 1.2, 0, -4.8, gx0 + 0.4, 5.2, -3.4)
  wb(wallBoxes, gx1 - 0.4, 0, -4.8, gx1 + 1.2, 5.2, -3.4)
  wb(capBoxes, gx0 - 1.4, 4.6, -5.0, gx1 + 1.4, 5.6, -3.2)
  sb.batch({ name: 'ParkInfra', group: 'site', groups: [
    { boxes: wallBoxes, mat: matColor(0.56, 0.52, 0.47, 0.92) },
    { boxes: capBoxes, mat: matColor(0.72, 0.24, 0.18, 0.8) },
    { boxes: ballastBoxes, mat: matColor(0.45, 0.43, 0.40, 0.95) },
    { boxes: sleeperBoxes, mat: matColor(0.36, 0.27, 0.19, 0.95) },
    { boxes: railBoxes, mat: matColor(0.56, 0.60, 0.64, 0.4, 0.7) },
  ] })
  // 本单倒塌落区（黄）+ 本单拆卸区域黄黑工地警示条（原版 2bf27d7 buildPlotOverlay；整图里另装一份，换层只换它）
  if (whole && opts && opts.overlay) plotOverlay(opts.overlay, lv)
  else zonesAndTape(sb, lv, yellow, false)
  // 邻近地块真实厂区楼群（已拆平地块永久保留平地空地）；整图里所有地块都是 District 的楼，不画
  if (!whole) buildPersistentNeighbors(sb, lv, clearedSet)
  // 厂区路侧行道树（避开本单与倒塌区；整图模式沿南路稀疏摆设）
  const seed = lv.no * 97 + 11
  let tIdx = 1
  const tx0 = whole ? 8 : Math.max(8, rx0 - 50)
  const tx1 = whole ? (PARK_W - 14) : Math.min(PARK_W - 14, rx1 + 50)
  const tzs = whole ? [-15.4, PARK_H + 5.8] : [rz0 - 1.2, rz1 + 1.2, -15.4]
  for (let x = tx0; x <= tx1; x += 22) {
    for (const tz of tzs) {
      if (isClearForDecor(lv, x, tz, 1.8)) {
        const name = TREES[hashInt(seed + tIdx * 37) % TREES.length]
        const d = decorInfo(name)
        if (d) {
          const h = 5.2 + (tIdx % 3) * 0.7
          sb.decor(name, OX + x, OZ + tz, (tIdx * 67) % 360, h / d.size[1], false, undefined, treeDrawDist)
        }
        tIdx++
      }
    }
  }
  // 四向远景城市天际线
  const cx = (rx0 + rx1) * 0.5, cz = (rz0 + rz1) * 0.5
  for (const bg of [
    ['SM_Background_City_01', cx - 50, PARK_H + 85, 0], ['SM_Background_City_02', cx + 60, PARK_H + 90, 0],
    ['SM_Background_City_02', cx - 40, -90, 180], ['SM_Background_City_01', cx + 55, -88, 180],
    ['SM_Background_City_01', -88, cz, 90], ['SM_Background_City_02', PARK_W + 88, cz, 270],
  ] as [string, number, number, number][]) {
    if (decorInfo(bg[0])) sb.decor(bg[0], OX + bg[1], OZ + bg[2], bg[3], 5.0, false, undefined, skyDrawDist)
  }
}

//////////////////////////////////////////////////////////////// 第五章：整张 536×396m 清河镇（总图 1:1 还原）
function buildTownWorld(sb: SceneBuilder, lv: any, clearedSet: Record<string, any> | null | undefined, opts?: WorldOpts) {
  const whole = !!(opts && opts.wholeWorld)
  const treeDrawDist = whole ? 125.0 : 0.0
  const skyDrawDist = whole ? 240.0 : 0.0
  const OX = LEVEL_OX, OZ = LEVEL_OZ
  const r = lv.region
  const rx0 = r[0], rz0 = r[1], rx1 = r[0] + r[2], rz1 = r[1] + r[3]
  const grass = matColor(0.39, 0.57, 0.31, 0.95)
  const road = matColor(0.28, 0.29, 0.31, 0.92)
  const townRoad = matColor(0.56, 0.54, 0.49, 0.92)
  const walk = matColor(0.74, 0.70, 0.63, 0.9)
  const plotMat = matColor(0.62, 0.58, 0.50, 0.95)
  const clearedMat = matColor(0.49, 0.45, 0.38, 0.95)
  const laneMat = matColor(0.68, 0.64, 0.56, 0.95)
  const yellow = matColor(0.95, 0.78, 0.15, 0.65)
  const white = matColor(0.92, 0.92, 0.90, 0.65)
  const waterMat = matColor(0.18, 0.50, 0.66, 0.25, 0.15)
  const bankMat = matColor(0.60, 0.58, 0.52, 0.9)
  const roadSlab = sb.road.bind(sb)   // 原版 2bf27d7 addTownSlab：路网 / 巷道薄板攒成一批 TownRoads
  // 全镇郊野绿地 + 南侧进镇国道（z ∈ [-14, -4]）
  roadSlab(-90, -90, TOWN_W + 90, TOWN_H + 90, -0.04, grass)
  roadSlab(-80, -14, TOWN_W + 80, -4, 0.0, road)
  roadSlab(-80, -16.4, TOWN_W + 80, -14, 0.035, walk)
  roadSlab(-80, -4, TOWN_W + 80, -1.6, 0.035, walk)
  roadSlab(-80, -9.15, TOWN_W + 80, -8.85, 0.014, white)
  // 镇区纵横干道（与 maps.py town_ground 完全对应）
  const southTop = TROWS[TROWS.length - 1] + TH
  for (let i = 0; i < TCOLS.length - 1; i++) {
    const gx0 = TCOLS[i] + TW, gx1 = TCOLS[i + 1]
    roadSlab(gx0, -4, gx1, southTop + 6, 0.002, townRoad)
    roadSlab(gx0, TNORTH - 2, gx1, TNORTH + TH + 2, 0.002, townRoad)
    const xm = (gx0 + gx1) * 0.5
    roadSlab(xm - 0.08, 4, xm + 0.08, southTop + 2, 0.014, yellow)
  }
  for (let j = 0; j < TROWS.length; j++) {
    const gy0 = TROWS[j] + TH
    const gy1 = TROWS[j + 1] ?? (gy0 + 8)
    roadSlab(0, gy0, TOWN_W, gy1, 0.002, townRoad)
    const zm = (gy0 + gy1) * 0.5
    roadSlab(4, zm - 0.08, TOWN_W - 4, zm + 0.08, 0.014, yellow)
  }
  // 河北岸滨河大道
  roadSlab(0, TNORTH - 10, TOWN_W, TNORTH - 2, 0.002, townRoad)
  roadSlab(4, TNORTH - 6.1, TOWN_W - 4, TNORTH - 5.9, 0.014, yellow)
  // 进镇南北接驳路
  roadSlab(0, -4, TOWN_W, 11.5, 0.001, townRoad)
  // 全部 20 个片区底坪（零件）+ 内部巷道（进合批）（已拆平片区永久呈碎石空地色！）
  for (const c of LEVEL_LIST) {
    if (c.map === 'town' && c.no !== 79) {
      const cleared = (c.no !== lv.no) && isPlotCleared(c.no, clearedSet)
      plotSlab(sb, c, cleared ? clearedMat : plotMat, clearedMat, whole)
      if (c.no === lv.no || !cleared) {
        for (const ln of arr<number[]>(c.lanes)) roadSlab(ln[0], ln[1], ln[0] + ln[2], ln[1] + ln[3], 0.015, laneMat)
      }
    }
  }
  sb.flushRoads('TownRoads')
  // 536m 蜿蜒清河水面 + 石砌两岸护岸（合批）
  const waterBoxes: Box6[] = [], bankBoxes: Box6[] = []
  const step = 22
  for (let x = -22; x <= TOWN_W + 22; x += step) {
    const rc = riverCenterAt(x + step * 0.5)
    if (rc) {
      const cz = rc[0], hw = rc[1]
      waterBoxes.push([OX + x, -0.05, OZ + cz - hw, OX + x + step + 0.6, 0.04, OZ + cz + hw])
      bankBoxes.push([OX + x, -0.05, OZ + cz - hw - 2.4, OX + x + step + 0.6, 0.24, OZ + cz - hw])
      bankBoxes.push([OX + x, -0.05, OZ + cz + hw, OX + x + step + 0.6, 0.24, OZ + cz + hw + 2.4])
    }
  }
  sb.batch({ name: 'QingheRiver', group: 'site', groups: [{ boxes: waterBoxes, mat: waterMat }, { boxes: bankBoxes, mat: bankMat }] })
  // 本单倒塌落区（黄）+ 本单拆卸区域黄黑工地警示条（跨河老石桥自动跳过水面；原版 2bf27d7 buildPlotOverlay，整图里另装一份）
  if (whole && opts && opts.overlay) plotOverlay(opts.overlay, lv)
  else zonesAndTape(sb, lv, yellow, false, (wx, wz) => inRiver(lv, wx - OX, wz - OZ, 0.5))
  // 邻近片区真实清河镇楼群（已拆平片区永久保留平地空地）；整图里不画
  if (!whole) buildPersistentNeighbors(sb, lv, clearedSet)
  // 沿清河两岸垂柳绿化带（对应 maps.py 第 335 行）+ 本单周边行道树
  const seed = lv.no * 101 + 19
  let tIdx = 1
  const addTree = (lx: number, lz: number) => {
    if (!isClearForDecor(lv, lx, lz, 1.5)) return
    const name = TREES[hashInt(seed + tIdx * 43) % TREES.length]
    const d = decorInfo(name)
    if (d) {
      const h = 5.0 + (tIdx % 4) * 0.65
      sb.decor(name, OX + lx, OZ + lz, (tIdx * 71) % 360, h / d.size[1], false, undefined, treeDrawDist)
    }
    tIdx++
  }
  // 清河两岸视野范围内的树列（避开老石桥 x ∈ [246, 290]；整图沿河铺满全镇）
  const tx0 = whole ? 6 : Math.max(6, Math.floor(rx0 - 80))
  const tx1 = whole ? (TOWN_W - 6) : Math.min(TOWN_W - 6, Math.floor(rx1 + 80))
  for (let x = tx0; x <= tx1; x += 20) {   // 原版 2bf27d7 树距 18 → 20 米
    if (x < 246 || x > 290) {
      const rc = riverCenterAt(x)
      if (rc) {
        addTree(x, rc[0] + rc[1] + 3.4)
        addTree(x + 8, rc[0] - rc[1] - 3.4)
      }
    }
  }
  // 本单街道两侧行道树（整图不摆）
  if (!whole) {
    for (let x = Math.max(6, rx0 - 20); x <= Math.min(TOWN_W - 6, rx1 + 20); x += 20) {
      addTree(x, rz0 - 2.2)
      addTree(x + 6, rz1 + 2.2)
    }
  }
  // 四向远景天际线
  const cx = (rx0 + rx1) * 0.5, cz = (rz0 + rz1) * 0.5
  for (const bg of [
    ['SM_Background_City_01', cx - 60, TOWN_H + 90, 0], ['SM_Background_City_02', cx + 65, TOWN_H + 92, 0],
    ['SM_Background_City_02', cx - 50, -90, 180], ['SM_Background_City_01', cx + 60, -88, 180],
    ['SM_Background_City_01', -92, cz, 90], ['SM_Background_City_02', TOWN_W + 92, cz, 270],
  ] as [string, number, number, number][]) {
    if (decorInfo(bg[0])) sb.decor(bg[0], OX + bg[1], OZ + bg[2], bg[3], 5.2, false, undefined, skyDrawDist)
  }
}

//////////////////////////////////////////////////////////////// 第三章：独立城区大地块（lot）
function buildLotWorld(sb: SceneBuilder, lv: any) {
  const OX = LEVEL_OX, OZ = LEVEL_OZ
  const b = levelSiteBounds(lv)
  const r = lv.region
  const rx0 = r[0], rz0 = r[1], rx1 = r[0] + r[2], rz1 = r[1] + r[3]
  const grass = matColor(0.41, 0.54, 0.30, 0.95)
  const dirt = matColor(0.50, 0.45, 0.36, 0.95)
  const asphalt = matColor(0.25, 0.26, 0.29, 0.9)
  const walk = matColor(0.70, 0.68, 0.64, 0.9)
  const curb = matColor(0.55, 0.54, 0.52, 0.85)
  const lane = matColor(0.62, 0.59, 0.52, 0.95)
  const yellow = matColor(0.95, 0.78, 0.15, 0.65)
  const white = matColor(0.92, 0.92, 0.90, 0.65)
  const slab = sb.road.bind(sb)   // 原版 2bf27d7 buildLotWorld：所有薄板（含方形落区）攒成一批 LotRoads
  const m = 65
  slab(b[0] - m, b[1] - m, b[2] + m, b[3] + m, -0.03, grass)
  const sRoad0 = -11, sRoad1 = -3
  const nRoad0 = rz1 + 2.5, nRoad1 = rz1 + 9.5
  const wRoad0 = rx0 - 9.5, wRoad1 = rx0 - 2.5
  const eRoad0 = rx1 + 2.5, eRoad1 = rx1 + 9.5
  slab(b[0] - m, sRoad0, b[2] + m, sRoad1, 0.0, asphalt)
  slab(b[0] - m, sRoad1, b[2] + m, sRoad1 + 2.6, 0.04, walk)
  slab(b[0] - m, sRoad0 - 2.6, b[2] + m, sRoad0, 0.04, walk)
  slab(b[0] - m, sRoad1 - 0.1, b[2] + m, sRoad1 + 0.12, 0.08, curb)
  slab(b[0] - m, sRoad0 - 0.12, b[2] + m, sRoad0 + 0.1, 0.08, curb)
  slab(b[0] - m, sRoad0 + 0.35, b[2] + m, sRoad0 + 0.48, 0.012, white)
  slab(b[0] - m, sRoad1 - 0.48, b[2] + m, sRoad1 - 0.35, 0.012, white)
  const sMid = (sRoad0 + sRoad1) * 0.5
  for (const seg of [[b[0] - m, wRoad0 - 1], [wRoad1 + 1, eRoad0 - 1], [eRoad1 + 1, b[2] + m]]) {
    slab(seg[0], sMid - 0.18, seg[1], sMid - 0.06, 0.014, yellow)
    slab(seg[0], sMid + 0.06, seg[1], sMid + 0.18, 0.014, yellow)
  }
  slab(b[0] - m, nRoad0, b[2] + m, nRoad1, 0.0, asphalt)
  slab(b[0] - m, nRoad0 - 2.2, b[2] + m, nRoad0, 0.04, walk)
  slab(b[0] - m, nRoad1, b[2] + m, nRoad1 + 2.4, 0.04, walk)
  const nMid = (nRoad0 + nRoad1) * 0.5
  slab(wRoad1 + 1, nMid - 0.08, eRoad0 - 1, nMid + 0.08, 0.014, yellow)
  for (const rx of [[wRoad0, wRoad1], [eRoad0, eRoad1]]) {
    const x0 = rx[0], x1 = rx[1]
    const xm = (x0 + x1) * 0.5
    slab(x0, b[1] - m, x1, b[3] + m, 0.002, asphalt)
    slab(x0 - 2.2, b[1] - m, x0, b[3] + m, 0.038, walk)
    slab(x1, b[1] - m, x1 + 2.2, b[3] + m, 0.038, walk)
    slab(xm - 0.08, sRoad1 + 2, xm + 0.08, nRoad0 - 2, 0.015, yellow)
    for (const cx of [x0 - 2.0, x1 + 2.0]) {
      for (let k = 0; k <= 4; k++) {
        const zz = sRoad0 + 0.8 + k * ((sRoad1 - sRoad0 - 1.6) / 4)
        slab(cx - 1.1, zz - 0.25, cx + 1.1, zz + 0.25, 0.016, white)
      }
    }
  }
  slab(rx0, rz0, rx1, rz1, 0.005, dirt)
  for (const ln of arr<number[]>(lv.lanes)) slab(ln[0], ln[1], ln[0] + ln[2], ln[1] + ln[3], 0.015, lane)
  // 第三章先画警示条、后画落区；薄板合批在落区之后才出（原版 emitBatchedBoxes(root_, "LotRoads", …) 的位置）
  zonesAndTape(sb, lv, yellow, true)
  sb.flushRoads('LotRoads')
  const pool = BLD_POOLS.lot
  const seed = lv.no * 97 + 13
  const placeDecorBld = (lx: number, lz: number, yaw: number, idx: number) => {
    if (!isClearForDecor(lv, lx, lz, 4.5)) return
    const name = pool[hashInt(seed + idx * 31) % pool.length]
    if (!decorInfo(name)) return
    sb.decor(name, OX + lx, OZ + lz, yaw, 6.5, false)
    if (lx >= b[0] - 4 && lx <= b[2] + 4 && lz >= b[1] - 4 && lz <= b[3] + 4) {
      const [a, c1, c2, e] = footprint(name, OX + lx, OZ + lz, yaw, 6.5, -0.2)
      sb.s.colliders.push({ minx: a, minz: c1, maxx: c2, maxz: e, tag: 'level_decor' })
    }
  }
  let bIdx = 1
  for (let x = rx0 - 16; x <= rx1 + 16; x += 22) { placeDecorBld(x, sRoad0 - 9.5, 180.0, bIdx); bIdx++ }
  for (let x = rx0 - 12; x <= rx1 + 12; x += 24) { placeDecorBld(x, nRoad1 + 9.5, 0.0, bIdx); bIdx++ }
  for (let z = rz0 + 8; z <= rz1 - 8; z += 22) {
    placeDecorBld(wRoad0 - 9.5, z, 90.0, bIdx); bIdx++
    placeDecorBld(eRoad1 + 9.5, z, 270.0, bIdx); bIdx++
  }
  let pIdx = 1
  const placePlant = (lx: number, lz: number, isBush: boolean) => {
    if (!isClearForDecor(lv, lx, lz, 1.4)) return
    const name = isBush ? 'SM_Env_Generic_Bush_01' : TREES[hashInt(seed + pIdx * 53) % TREES.length]
    const d = decorInfo(name)
    if (!d) return
    const h = isBush ? (0.95 + (pIdx % 3) * 0.15) : (4.8 + (pIdx % 4) * 0.65)
    sb.decor(name, OX + lx, OZ + lz, (pIdx * 73) % 360, h / d.size[1], false)
    pIdx++
  }
  for (let x = rx0 - 14; x <= rx1 + 14; x += 16) {
    placePlant(x, sRoad0 - 1.5, false)
    placePlant(x + 7, sRoad0 - 1.4, true)
    placePlant(x + 4, nRoad1 + 1.4, false)
  }
  for (let z = rz0; z <= rz1; z += 18) {
    placePlant(wRoad0 - 1.4, z, false)
    placePlant(eRoad1 + 1.4, z, false)
  }
  const cx = (rx0 + rx1) * 0.5, cz = (rz0 + rz1) * 0.5
  const skyOff = Math.max(rx1 - rx0, rz1 - rz0) * 0.5 + 78
  for (const bg of [
    ['SM_Background_City_01', cx - 40, cz + skyOff, 0],
    ['SM_Background_City_02', cx + 45, cz + skyOff + 4, 0],
    ['SM_Background_City_02', cx - 35, cz - skyOff, 180],
    ['SM_Background_City_01', cx + 40, cz - skyOff - 4, 180],
    ['SM_Background_City_01', cx - skyOff, cz, 90],
    ['SM_Background_City_02', cx + skyOff, cz, 270],
  ] as [string, number, number, number][]) {
    if (decorInfo(bg[0])) sb.decor(bg[0], OX + bg[1], OZ + bg[2], bg[3], 4.6, false)
  }
}

//////////////////////////////////////////////////////////////// 街边可砸道具
/** 一件要摆的可砸道具（世界坐标；交给 props.ts 的 propsSpawn） */
export interface PropPlace { name: string, x: number, z: number, yaw: number }

/** 在大地块 / 厂区 / 小镇的道路与人行道摆可砸街边道具（路灯、车、长椅、公交站、路障、消防栓等）（≈ LevelSite.PlaceProps） */
export function levelSitePlaceProps(info: LevelInfo | null): PropPlace[] {
  const out: PropPlace[] = []
  if (!info || !info.level) return out
  const lv = info.level
  const OX = LEVEL_OX, OZ = LEVEL_OZ
  const r = lv.region
  const rx0 = r[0], rz0 = r[1], rx1 = r[0] + r[2], rz1 = r[1] + r[3]
  const b = levelSiteBounds(lv)
  const isPark = lv.map === 'park'
  const isTown = lv.map === 'town'
  const sRoad0 = (lv.map === 'lot') ? -11 : (rz0 - 9.5)
  const sRoad1 = (lv.map === 'lot') ? -3 : (rz0 - 2.0)
  const wRoad1 = rx0 - 2.5
  const wRoad0 = rx0 - 9.5
  const eRoad0 = rx1 + 2.5, eRoad1 = rx1 + 9.5
  const seed = lv.no * 131 + 7
  // 避免把街边道具插进厂区/小镇相邻未拆地块的区域里
  const inOtherStandingPlot = (lx: number, lz: number) => {
    if (lv.map === 'lot') return false
    for (const other of LEVEL_LIST) {
      if (other.map === lv.map && other.no !== lv.no) {
        const oreg = other.region
        if (lx >= oreg[0] - 0.5 && lx <= oreg[0] + oreg[2] + 0.5 && lz >= oreg[1] - 0.5 && lz <= oreg[1] + oreg[3] + 0.5) return true
      }
    }
    return false
  }
  const spawn = (name: string, lx: number, lz: number, yaw: number, pad?: number) => {
    if (lx < b[0] + 1.5 || lx > b[2] - 1.5 || lz < b[1] + 1.5 || lz > b[3] - 1.5) return
    if (!isClearForDecor(lv, lx, lz, pad ?? 1.2)) return
    if (inOtherStandingPlot(lx, lz)) return
    out.push({ name, x: OX + lx, z: OZ + lz, yaw })
  }
  const step = Math.max(14, Math.floor((rx1 - rx0) / 5))
  for (let x = rx0 - 6; x <= rx1 + 6; x += step) {
    spawn('SM_Prop_StreetLight_01', x, sRoad1 + 0.4, 270, 0.8)
    spawn('SM_Prop_StreetLight_01', x + step * 0.5, sRoad0 + 0.2, 90, 0.8)
  }
  spawn('SM_Prop_TrafficLight_01', wRoad1 + 0.8, sRoad1 + 0.7, 90, 1.0)
  spawn('SM_Prop_TrafficLight_01', eRoad0 - 0.8, sRoad0 + 0.6, 270, 1.0)
  const cars = isPark
    ? ['SM_Veh_Pickup_01', 'SM_Veh_Car_Van_01', 'SM_Veh_Car_Small_01']
    : (isTown ? ['SM_Veh_Car_Small_01', 'SM_Veh_Pickup_01', 'SM_Veh_Car_Sedan_01', 'SM_Veh_Car_Van_01']
      : ['SM_Veh_Car_Sedan_01', 'SM_Veh_Car_Taxi_01', 'SM_Veh_Car_Van_01', 'SM_Veh_Pickup_01'])
  let cIdx = 1
  for (let x = rx0 + 6; x <= rx1 - 6; x += Math.max(20, Math.floor((rx1 - rx0) / 3))) {
    const car = cars[hashInt(seed + cIdx * 17) % cars.length]
    spawn(car, x, sRoad0 + 2.2, 90, 2.2)
    cIdx++
  }
  spawn(cars[0], wRoad0 + 2.2, (rz0 + rz1) * 0.5, 0, 2.2)
  spawn(cars[1] || cars[0], eRoad1 - 2.2, (rz0 + rz1) * 0.5, 180, 2.2)
  const southProps = isPark
    ? ['SM_Prop_PowerBox_01', 'SM_Prop_Dumpster_Closed_01', 'SM_Prop_FireHydrant_01', 'SM_Prop_Barrier_01', 'SM_Prop_RubbishBin_01']
    : ['SM_Prop_BusStop_01', 'SM_Prop_ParkBench_01', 'SM_Prop_PhoneBooth_01', 'SM_Prop_MailBox_01', 'SM_Prop_FireHydrant_01', 'SM_Prop_RubbishBin_01']
  let spIdx = 1
  for (let x = rx0; x <= rx1; x += Math.max(12, Math.floor((rx1 - rx0) / 5))) {
    const pname = southProps[(spIdx - 1) % southProps.length]
    spawn(pname, x + 3, sRoad1 + 0.9, 0, 1.0)
    spIdx++
  }
  spawn('SM_Prop_PowerBox_01', rx0 + 5, sRoad1 + 1.2, 0, 1.0)
  spawn('SM_Prop_Dumpster_Closed_01', rx1 - 6, sRoad1 + 1.2, 0, 1.2)
  for (const x of [rx0 - 1.2, rx1 + 1.2]) {
    spawn('SM_Prop_Barrier_01', x, sRoad1 + 1.0, 0, 0.8)
    spawn('SM_Prop_Roadcone_01', x + 1.6, sRoad1 + 0.9, 0, 0.6)
  }
  return out
}

/** 展示用空地（世界坐标范围；≈ LevelSite.Plain） */
export function levelSitePlain(x0: number, z0: number, x1: number, z1: number): SceneSpec {
  levelSiteUnload()
  loaded_ = true
  const s = emptyScene()
  s.parts.push({ model: 'Box', pos: [(x0 + x1) * 0.5, -0.07, (z0 + z1) * 0.5], size: [x1 - x0, 0.1, z1 - z0],
    mat: matColor(0.42, 0.55, 0.30, 0.95), castShadows: true, group: 'site' })
  return s
}

/** levelSiteLoad 的返回（≈ LevelSite.Load 的 info） */
export interface LevelInfo {
  level: any
  /** District 的楼列表（世界坐标） */
  list: LevelSlotDef[]
  /** 出生点（世界） */
  start: { x: number, y: number, z: number }
  /** 玩家活动范围（世界）[minx, minz, maxx, maxz] */
  bounds: number[]
  /** 本单地块（世界）[minx, minz, maxx, maxz] */
  region: number[]
  /** 粉碎机位置（世界） */
  crushers: { x: number, y: number, z: number }[]
  /** （爬塔整图）本层地块中心（世界）：指路光柱立在这 */
  center?: { x: number, y: number, z: number }
  /** （爬塔整图）'park' / 'town' */
  map?: string
  /** （爬塔整图）装的是整张图 */
  wholeWorld?: boolean
}

/**
 * 装一单（≈ LevelSite.Load）
 * @param no 合同号 21–80
 * @param clearedSet 已拆平的合同记录（存档里的 contracts：键 "lv<号>"）
 * @returns info + scene（场景清单，渲染层照着建；碰撞盒在 scene.colliders，tag "level_decor"）+ lightWalls（拆除区光墙，主循环交给
 *   main/light-walls.ts 建显示）；没有这一单 = null
 */
export function levelSiteLoad(no: number, clearedSet?: Record<string, any> | null): { info: LevelInfo, scene: SceneSpec, lightWalls: LightWallGeom[] } | null {
  levelSiteUnload()
  const lv = LEVEL_BY_NO[no]
  if (!lv) return null
  cur_ = lv
  loaded_ = true
  const sb = new SceneBuilder()
  if (lv.map === 'park') buildParkWorld(sb, lv, clearedSet)
  else if (lv.map === 'town') buildTownWorld(sb, lv, clearedSet)
  else buildLotWorld(sb, lv)
  const OX = LEVEL_OX, OZ = LEVEL_OZ
  const crushers: { x: number, y: number, z: number }[] = []
  const yellow = matColor(0.95, 0.78, 0.15, 0.65)
  for (const c of arr<number[]>(lv.crushers)) {
    crushers.push({ x: OX + c[0], y: 0, z: OZ + c[1] })
    // 每台粉碎机前画醒目黄色倒料区标线
    sb.part('Box', [OX + c[0] + 2.6, 0.015, OZ + c[1]], [0.14, 0.02, 4.0], yellow, false)
  }
  const b = levelSiteBounds(lv)
  const info: LevelInfo = {
    level: lv, list: levelSiteSlots(lv),
    start: { x: OX + lv.start[0], y: 0, z: OZ + lv.start[1] },
    bounds: [OX + b[0], OZ + b[1] - 4, OX + b[2], OZ + b[3] + 4],
    region: [OX + lv.region[0], OZ + lv.region[1], OX + lv.region[0] + lv.region[2], OZ + lv.region[1] + lv.region[3]],
    crushers,
  }
  return { info, scene: sb.s, lightWalls: sb.lightWalls }
}

//////////////////////////////////////////////////////////////// 爬塔 41–80 整图（原版 2bf27d7 LevelSite.lua 第 1032–1174 行）
/** 整图的玩家可走范围（关卡坐标 [minx, minz, maxx, maxz]；厂区 / 小镇全图开放）≈ LevelSite.WorldBounds */
export function levelSiteWorldBounds(mapKind: string): number[] {
  if (mapKind === 'town') return [-22, -22, TOWN_W + 22, TOWN_H + 22]
  return [-16, -20, PARK_W + 16, PARK_H + 20]
}

/** 某块地的出生点 / 中心 / 地块（世界坐标；不改当前关卡）≈ LevelSite.PlotInfo */
export function levelSitePlotInfo(no: number): { level: any, start: { x: number, y: number, z: number }, center: { x: number, y: number, z: number }, region: number[] } | null {
  const lv = LEVEL_BY_NO[no]
  if (!lv) return null
  const OX = LEVEL_OX, OZ = LEVEL_OZ
  const r = lv.region
  return {
    level: lv,
    start: { x: OX + lv.start[0], y: 0, z: OZ + lv.start[1] },
    center: { x: OX + r[0] + r[2] * 0.5, y: 0, z: OZ + r[1] + r[3] * 0.5 },
    region: [OX + r[0], OZ + r[1], OX + r[0] + r[2], OZ + r[1] + r[3]],
  }
}

/**
 * 某块地底坪换成拆平的碎石色（≈ LevelSite.MarkTowerPlotCleared：原版直接换那个节点的材质）。233 的底坪合在静态清单里：
 * 返回一份只有这一块（拆平色）的清单，主循环把原来那组 plot<号> 藏起来、装这一份；不是整图 / 没有这块 = null
 */
export function levelSitePlotClearedSlab(no: number): SceneSpec | null {
  const e = plotSlabs_[no]
  if (!e || !wholeWorld_) return null
  const s = emptyScene()
  s.parts.push({ ...e.part, mat: e.clearedMat, group: 'plot' + no + 'c' })
  return s
}

/** 整图 / 换层的 info（≈ LoadTowerWorld / SwitchTowerPlot 的返回） */
function towerInfo(lv: any, mapKind: string, list: LevelSlotDef[]): LevelInfo {
  const OX = LEVEL_OX, OZ = LEVEL_OZ
  const wb = wholeWorld_ && worldMap_ ? levelSiteWorldBounds(worldMap_) : levelSiteBounds(lv)
  const r = lv.region
  return {
    level: lv, map: mapKind, list,
    start: { x: OX + lv.start[0], y: 0, z: OZ + lv.start[1] },
    center: { x: OX + r[0] + r[2] * 0.5, y: 0, z: OZ + r[1] + r[3] * 0.5 },
    bounds: [OX + wb[0], OZ + wb[1], OX + wb[2], OZ + wb[3]],
    region: [OX + r[0], OZ + r[1], OX + r[0] + r[2], OZ + r[1] + r[3]],
    crushers: [],
    wholeWorld: wholeWorld_,
  }
}

/**
 * 爬塔 41–80 整图入口（≈ LevelSite.LoadTowerWorld）：一次装入厂区 / 小镇所有没拆平的地块（本层那块不管拆没拆都装）进 District，
 * 同区段换层不重载。
 * @param mapKind 'park' | 'town'
 * @param clearedSet 只读爬塔存档的 TowerSave.cleared[区段键]（键 "lv<号>"），不碰合同存档
 * @param firstNo 本层对应的关卡号（不在这张图上时取图上第一块）
 * @returns info（list = 整图的楼）+ scene（大地形，底坪按块分组 plot<号>）+ overlay（本层黄区 + 警示条，组 plotfx）+ lightWalls（本层的光墙）
 */
export function levelSiteLoadTowerWorld(mapKind: string, clearedSet: Record<string, any> | null | undefined, firstNo?: number | null):
  { info: LevelInfo, scene: SceneSpec, overlay: SceneSpec, lightWalls: LightWallGeom[] } | null {
  levelSiteUnload()
  let lv = firstNo != null ? LEVEL_BY_NO[firstNo] : null
  if (!lv || lv.map !== mapKind) {
    lv = null
    for (const c of LEVEL_LIST) if (c.map === mapKind) { lv = c; break }
  }
  if (!lv) return null
  cur_ = lv
  loaded_ = true
  wholeWorld_ = true
  worldMap_ = mapKind
  const cleared = clearedSet || {}
  const sb = new SceneBuilder()
  const overlay = new SceneBuilder('plotfx')
  if (mapKind === 'park') buildParkWorld(sb, lv, cleared, { wholeWorld: true, overlay })
  else if (mapKind === 'town') buildTownWorld(sb, lv, cleared, { wholeWorld: true, overlay })
  else buildLotWorld(sb, lv)
  const allSlots: LevelSlotDef[] = []
  for (const c of LEVEL_LIST) {
    if (c.map === mapKind && (c.no === lv.no || !isPlotCleared(c.no, cleared))) {
      for (const b of levelSiteSlots(c)) allSlots.push(b)
    }
  }
  return { info: towerInfo(lv, mapKind, allSlots), scene: sb.s, overlay: overlay.s, lightWalls: overlay.lightWalls.concat(sb.lightWalls) }
}

/**
 * 同一张图无缝换到第 no 块（≈ LevelSite.SwitchTowerPlot）：不重载 District 和大地形，只换当前关卡和本层黄区 / 警示条 / 光墙
 * @returns info（list 空：楼还是整图那一份）+ overlay + lightWalls；没有这块 = null
 */
export function levelSiteSwitchTowerPlot(no: number): { info: LevelInfo, overlay: SceneSpec, lightWalls: LightWallGeom[] } | null {
  const lv = LEVEL_BY_NO[no]
  if (!lv) return null
  cur_ = lv
  const overlay = new SceneBuilder('plotfx')
  plotOverlay(overlay, lv)
  return { info: towerInfo(lv, lv.map, []), overlay: overlay.s, lightWalls: overlay.lightWalls }
}
