// 特效实例（吸渣旋风、激励武器光束 / 闪光、火球……；game/art 的 FxInst）的显示。
// 原版每个实例一个节点（旋风高档 36 条风丝 + 32 颗碎石 + 4 道环 + 核心，七八十个节点）；这里每层每帧把可见实例
// 按（不透明 / 半透明 / 叠加）各合成一份动态网格，一层最多三次绘制。半透明的按离相机远近排好再合。
// 叠加（原版 NoTextureAdd）走 chailou.effect 的叠加技术：颜色原样、雾里变暗；特效都不投影（原版 castShadows = false）。
// 够亮的半透明 Mat.Glow（light.ts bloomOf：Lv30 震裂区圆盘）另合一份、用发光件变体材质并登记成发光件（port/glowbloom 光晕，render/post.ts）。
import { Node } from 'cc'
import type { FxInst } from '../game/art/fx-common'
import { DynamicMeshSlot, getMaterial } from './meshes'
import { FX_BUCKETS, FxBucket, FxMerger } from './model-geo'
import { addGlowEmitter } from './post'

interface Layer {
  list: readonly FxInst[]
  dirty: boolean
  merger: FxMerger
  slots: Record<FxBucket, DynamicMeshSlot[]>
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
      l = { list, dirty: true, merger: new FxMerger(), slots: { opaque: [], alpha: [], add: [], bloom: [] } }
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
      for (const bucket of FX_BUCKETS) {
        const geos = out[bucket], slots = l.slots[bucket]
        for (let i = 0; i < Math.max(geos.length, slots.length); i++) {
          if (i < geos.length) {
            if (!slots[i]) slots[i] = this.newSlot(name, bucket, i)
            slots[i].set(geos[i])
          } else slots[i].set(null)
        }
      }
    }
  }

  private newSlot(layer: string, bucket: FxBucket, i: number): DynamicMeshSlot {
    if (bucket === 'bloom') {
      const s = new DynamicMeshSlot(this.node, `${layer}_bloom${i}`, getMaterial('alpha', false, false, undefined, 'bloom'), false, true)
      addGlowEmitter(s.renderer, null)
      return s
    }
    return new DynamicMeshSlot(this.node, `${layer}_${bucket}${i}`, getMaterial(bucket), false, bucket !== 'add')
  }

  stats(): { verts: number; draws: number } {
    let verts = 0, draws = 0
    for (const [, l] of this.layers) for (const k of FX_BUCKETS) for (const s of l.slots[k]) {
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
