// 特效实例（吸渣旋风、激励武器光束 / 闪光、火球……；game/art 的 FxInst）的显示。
// 原版每个实例一个节点（旋风高档 36 条风丝 + 32 颗碎石 + 4 道环 + 核心，七八十个节点）；这里每层每帧把可见实例
// 按（不透明 / 半透明 / 叠加）各合成一份动态网格，一层最多三次绘制。半透明的按离相机远近排好再合。
// 叠加（原版 NoTextureAdd）走 chailou.effect 的叠加技术：颜色原样、雾里变暗；特效都不投影（原版 castShadows = false）。
import { Node } from 'cc'
import type { FxInst } from '../game/art/fx-common'
import type { BlendMode } from './light'
import { DynamicMeshSlot, getMaterial } from './meshes'
import { FxMerger } from './model-geo'

interface Layer {
  list: readonly FxInst[]
  dirty: boolean
  merger: FxMerger
  slots: Record<BlendMode, DynamicMeshSlot[]>
}

export class FxView {
  readonly node: Node
  private layers = new Map<string, Layer>()

  constructor(parent: Node) {
    this.node = new Node('fx')
    this.node.setParent(parent)
  }

  /** 这一层这一帧的全部实例（drawFx） */
  set(layer: string, list: readonly FxInst[]) {
    let l = this.layers.get(layer)
    if (!l) {
      l = { list, dirty: true, merger: new FxMerger(), slots: { opaque: [], alpha: [], add: [] } }
      this.layers.set(layer, l)
    }
    l.list = list
    l.dirty = true
  }

  /** 每帧（sync 里）：给过新列表的层重合（实例是逻辑原地改的，所以给过就当变了） */
  sync(camPos: { x: number; y: number; z: number } | null) {
    for (const [name, l] of this.layers) {
      if (!l.dirty) continue
      l.dirty = false
      const out = l.merger.build(name, l.list, camPos)
      for (const blend of ['opaque', 'alpha', 'add'] as BlendMode[]) {
        const geos = out[blend], slots = l.slots[blend]
        for (let i = 0; i < Math.max(geos.length, slots.length); i++) {
          if (i < geos.length) {
            if (!slots[i]) slots[i] = new DynamicMeshSlot(this.node, `${name}_${blend}${i}`, getMaterial(blend), false, blend !== 'add')
            slots[i].set(geos[i])
          } else slots[i].set(null)
        }
      }
    }
  }

  stats(): { verts: number; draws: number } {
    let verts = 0, draws = 0
    for (const [, l] of this.layers) for (const k of ['opaque', 'alpha', 'add'] as BlendMode[]) for (const s of l.slots[k]) {
      if (s.tris > 0) { verts += s.verts; draws++ }
    }
    return { verts, draws }
  }

  clear(layer?: string) {
    for (const [name, l] of this.layers) {
      if (layer && name !== layer) continue
      l.list = []
      l.dirty = true
    }
  }
}
