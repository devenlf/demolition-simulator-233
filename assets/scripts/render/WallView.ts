// 一栋格子楼（game/wall.ts 的 Wall）的显示：每个 8³ 分块三份动态网格——实心格子（顶点色）、玻璃（半透明顶点色）、
// 城市包外壳（贴图集）。≈ 原版 Wall.lua 的 BuildChunk / BuildChunkSkin 写 CustomGeometry 的部分。
// 用法：new WallView(parent, wall) 建好整栋；每帧（打完、塌完之后）调 sync() 重建脏块。
import { Material, Node, Texture2D } from 'cc'
import type { Wall, ChunkMesh } from '../game/wall'
import { DynamicMeshSlot, geoFromMeshData, vertexColorMaterial } from './meshes'
import { urhoPos } from './coords'

/** 城市包贴图集（Boot 启动时加载好放进来） */
export const RenderAssets: { atlas: Texture2D | null } = { atlas: null }

export interface WallMats { solid: Material; alpha: Material; skin: Material }

let mats_: WallMats | null = null
export function wallMaterials(): WallMats {
  if (!mats_) {
    mats_ = {
      solid: vertexColorMaterial({ key: 'wall_solid' }),
      alpha: vertexColorMaterial({ transparent: true, key: 'wall_alpha' }),
      skin: RenderAssets.atlas
        ? vertexColorMaterial({ texture: RenderAssets.atlas, key: 'wall_skin' })
        : vertexColorMaterial({ key: 'wall_skin_untextured' }),
    }
  }
  return mats_
}

interface Slots { solid: DynamicMeshSlot | null; alpha: DynamicMeshSlot | null; skin: DynamicMeshSlot | null }

export class WallView {
  readonly node: Node
  private slots = new Map<number, Slots>()
  /** 上次重建花的毫秒（性能面板用） */
  lastMs = 0

  constructor(parent: Node, readonly wall: Wall) {
    this.node = new Node('wall_' + wall.name)
    this.node.setParent(parent)
    this.node.setPosition(urhoPos(wall.ox, wall.oy, wall.oz))
    this.apply(wall.buildAll())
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

  private apply(list: ChunkMesh[]) {
    const m = wallMaterials()
    for (const cm of list) {
      const idx = cm.chunk.index
      let s = this.slots.get(idx)
      if (!s) {
        if (!cm.solid && !cm.alpha && !cm.skin) continue
        s = { solid: null, alpha: null, skin: null }
        this.slots.set(idx, s)
      }
      s.solid = this.put(s.solid, cm.solid, m.solid, `c${idx}_s`)
      s.alpha = this.put(s.alpha, cm.alpha, m.alpha, `c${idx}_a`)
      s.skin = this.put(s.skin, cm.skin, m.skin, `c${idx}_k`)
    }
  }

  private put(slot: DynamicMeshSlot | null, md: ChunkMesh['solid'], mat: Material, name: string): DynamicMeshSlot | null {
    if (!md) {
      if (slot) slot.set(null)
      return slot
    }
    if (!slot) slot = new DynamicMeshSlot(this.node, name, mat)
    slot.set(geoFromMeshData(md))
    return slot
  }

  setVisible(on: boolean) { this.node.active = on }

  destroy() {
    this.node.destroy()
    this.slots.clear()
  }
}
