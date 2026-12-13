// 一栋格子楼（game/wall.ts 的 Wall）的显示 ≈ 原版 Wall.lua 的 BuildChunk / BuildChunkSkin 写 CustomGeometry 的部分。
// 原版每个 8³ 分块一个节点（实心格子、玻璃、外壳三份子几何）；H5 上一栋楼几十上百块，每块 3 次绘制太多，
// 这里每块转好之后按 4×4×4 块（32³ 格、8 米见方）拼成一组，一组最多三份网格（实心 / 玻璃 / 外壳），脏了哪块只重拼那一组。
// 用法：new WallView(parent, wall) 建好整栋；每帧（打完、塌完之后）调 sync() 重建脏块。
// 投影：实心和外壳投影（原版 Wall.lua chunkCastShadows 默认开）；玻璃是半透明材质，不进阴影图（原版玻璃也投影，233 省掉）。
// 按栋激活分帧建楼时 new WallView(parent, wall, false) 先不建，District 每建好一块用 applyChunks 交过来。
import { Material, Node, Texture2D } from 'cc'
import { CHUNK } from '../game/wall'
import type { Wall, ChunkMesh } from '../game/wall'
import { DynamicMeshSlot, RenderRes, getMaterial, setShadowFlags } from './meshes'
import { chunkGeo, ChunkGeo, concatGeos } from './wallgeo'
import { urhoPos } from './coords'

/** 城市包贴图集（旧接口：Boot 启动时放进来；现在 meshes.RenderRes.atlas 也认） */
export const RenderAssets: { atlas: Texture2D | null } = { atlas: null }

export interface WallMats { solid: Material; alpha: Material; skin: Material }

export function wallMaterials(): WallMats {
  if (!RenderRes.atlas && RenderAssets.atlas) RenderRes.atlas = RenderAssets.atlas
  return { solid: getMaterial('opaque'), alpha: getMaterial('alpha'), skin: getMaterial('opaque', true) }
}

/** 一组拼几块（每个方向） */
export const WALL_GROUP = 4

type Kind = 'solid' | 'alpha' | 'skin'
const KINDS: Kind[] = ['solid', 'alpha', 'skin']

interface ChunkCache { solid: ChunkGeo | null; alpha: ChunkGeo | null; skin: ChunkGeo | null }
interface Group { chunks: number[]; slots: Record<Kind, DynamicMeshSlot[]>; dirty: boolean }

export class WallView {
  readonly node: Node
  private cache = new Map<number, ChunkCache>()
  private groups = new Map<number, Group>()
  private chunkGroup: Int32Array
  private ncx: number
  private ncy: number
  /** 上次重建花的毫秒（性能面板用） */
  lastMs = 0
  /** 投不投影（爬塔 M3：整图里别的地块的楼不投影，World.setWallRender；默认投） */
  private castShadows = true

  constructor(parent: Node, readonly wall: Wall, eager = true) {
    this.node = new Node('wall_' + wall.name)
    this.node.setParent(parent)
    this.node.setPosition(urhoPos(wall.ox, wall.oy, wall.oz))
    const C = CHUNK
    this.ncx = Math.ceil(wall.nx / C)
    this.ncy = Math.ceil(wall.ny / C)
    const ncz = Math.ceil(wall.nz / C)
    this.chunkGroup = new Int32Array(this.ncx * this.ncy * ncz)
    const gx = Math.ceil(this.ncx / WALL_GROUP), gy = Math.ceil(this.ncy / WALL_GROUP)
    for (let cz = 0; cz < ncz; cz++) for (let cy = 0; cy < this.ncy; cy++) for (let cx = 0; cx < this.ncx; cx++) {
      const ci = cx + this.ncx * (cy + this.ncy * cz)
      const gi = Math.floor(cx / WALL_GROUP) + gx * (Math.floor(cy / WALL_GROUP) + gy * Math.floor(cz / WALL_GROUP))
      this.chunkGroup[ci] = gi
    }
    if (eager) this.apply(wall.buildAll())
  }

  /** 重建脏块；返回这次重建了几块 */
  sync(): number {
    const t0 = performance.now()
    const list = this.wall.rebuildDirty()
    if (list.length) this.apply(list)
    this.lastMs = performance.now() - t0
    return list.length
  }

  /** 整栋重建（重砌、换楼之后） */
  rebuildAll() {
    this.apply(this.wall.buildAll())
  }

  /** 外面直接拿到的分块网格（District 的 applyChunk） */
  applyChunks(list: ChunkMesh[]) {
    this.apply(list)
  }

  private apply(list: ChunkMesh[]) {
    for (const cm of list) {
      const idx = cm.chunk.index
      const c: ChunkCache = {
        solid: cm.solid ? chunkGeo(cm.solid as any, false) : null,
        alpha: cm.alpha ? chunkGeo(cm.alpha as any, false) : null,
        skin: cm.skin ? chunkGeo(cm.skin as any, true) : null,
      }
      const had = this.cache.has(idx)
      if (!c.solid && !c.alpha && !c.skin) this.cache.delete(idx)
      else this.cache.set(idx, c)
      if (!had && !this.cache.has(idx)) continue
      const gi = this.chunkGroup[idx] ?? 0
      let g = this.groups.get(gi)
      if (!g) {
        g = { chunks: [], slots: { solid: [], alpha: [], skin: [] }, dirty: true }
        this.groups.set(gi, g)
      }
      if (!g.chunks.includes(idx)) g.chunks.push(idx)
      g.dirty = true
    }
    const m = wallMaterials()
    for (const [gi, g] of this.groups) {
      if (!g.dirty) continue
      g.dirty = false
      for (const k of KINDS) {
        const geos = concatGeos(g.chunks.map(ci => this.cache.get(ci)?.[k]))
        const slots = g.slots[k]
        for (let i = 0; i < geos.length; i++) {
          if (!slots[i]) slots[i] = new DynamicMeshSlot(this.node, `g${gi}_${k}${i}`, m[k], this.castShadows && k !== 'alpha')
          slots[i].set(geos[i])
        }
        for (let i = geos.length; i < slots.length; i++) slots[i].set(null)
      }
    }
  }

  /** 顶点 / 三角形 / 绘制数（性能面板） */
  stats(): { verts: number; tris: number; draws: number } {
    let verts = 0, tris = 0, draws = 0
    for (const [, g] of this.groups) for (const k of KINDS) for (const s of g.slots[k]) {
      if (s.tris > 0) { verts += s.verts; tris += s.tris; draws++ }
    }
    return { verts, tris, draws }
  }

  setVisible(on: boolean) { this.node.active = on }

  /** （爬塔 M3）改投影：已经建好的分块槽和之后新建的都按这个 */
  setCastShadows(on: boolean) {
    if (this.castShadows === on) return
    this.castShadows = on
    for (const [, g] of this.groups) for (const k of KINDS) for (const s of g.slots[k]) setShadowFlags(s.renderer, on && k !== 'alpha', true)
  }

  destroy() {
    for (const [, g] of this.groups) for (const k of KINDS) for (const s of g.slots[k]) s.destroy()
    this.node.destroy()
    this.groups.clear()
    this.cache.clear()
  }
}
