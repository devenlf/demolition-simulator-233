// M4b 四把超级武器（空袭 / 黑洞 / 核爆 / 龙卷风）自己挂的特效节点 ≈ 原版 Game/Arsenal/_shared.lua 的 EnsureFxNode / RemoveFxNode（第 58–88 行）
// 和各武器模块里的 fxRoot:CreateChild + CreateComponent("StaticModel")：Scene_ 下一个 "ArsenalM4bFx"，再按武器分子节点
// （AirstrikeFx / BlackHoleFx / NukeFx / TornadoFx），每个特效一棵小节点树，零件是 Sphere / Box / Cylinder / Cone / 程序圆环
// （Shared.GetRingModel，第 130–176 行：24 段 × 6 边、R = 1、管径 0.055、躺在 XZ 平面 = game/art/tower-fx.ts towerRingGeometry）。
//
// 233：一棵纯逻辑的节点树 FxNode（字段 / 方法照 Urho Node：position / rotation / scale / SetEnabled / Remove / CreateChild / GetChild，
// 位置 / 缩放是 { x, y, z }、旋转是 meshkit 的 Quat（Urho 四元数语义））。武器模块原地改，主循环每帧 collect() 按父子变换算成世界坐标的
// FxInst（game/art/fx-common），并进 drawFx('towerfx', …) 和 TowerFx 的特效一起画（叠加 / 不透明各合成一次绘制，不是一个零件一个节点）。
// 父子变换：世界位置 = 父位置 + 父旋转 ·（父缩放 × 本地位置）、旋转相乘、缩放逐分量相乘（Urho 是整矩阵；四把武器的父节点缩放恒为 1，没有切变，一样）。
// SetEnabled(false) 同 Urho 只关自己的零件、不关子节点。坐标沿用原版 UrhoX 左手系（渲染层统一换 Cocos）。纯逻辑，不 import 'cc'。
import { Quat } from '../../art/meshkit'
import type { MatSpec } from '../../art/mat-spec'
import { FxInst, newInst } from '../../art/fx-common'
import type { V3 } from './util'

export type FxModel = 'Sphere' | 'Box' | 'Cylinder' | 'Cone' | 'Ring'

const IDQ = (): Quat => new Quat(1, 0, 0, 0)

export class FxNode {
  position: V3 = { x: 0, y: 0, z: 0 }
  rotation: Quat = IDQ()
  scale: V3 = { x: 1, y: 1, z: 1 }
  /** ≈ SetEnabled（只管自己的零件） */
  enabled = true
  parent: FxNode | null = null
  readonly children: FxNode[] = []
  /** ≈ StaticModel：模型 + 材质（没有就是空节点） */
  model: FxModel | null = null
  material: MatSpec | null = null
  /** 节点已经 Remove（武器模块的引用还在时，再 Remove / 改都没事） */
  removed = false

  constructor(readonly name: string) {}

  /** ≈ CreateChild */
  createChild(name: string): FxNode {
    const c = new FxNode(name)
    c.parent = this
    this.children.push(c)
    return c
  }

  /** ≈ GetChild(name, false) */
  getChild(name: string): FxNode | null {
    for (const c of this.children) if (c.name === name) return c
    return null
  }

  /** ≈ CreateComponent("StaticModel") + model / material */
  setModel(model: FxModel, material: MatSpec): this {
    this.model = model
    this.material = material
    return this
  }

  setEnabled(on: boolean): void { this.enabled = on }

  /** ≈ Remove：从父节点摘掉（整棵子树一起不画） */
  remove(): void {
    if (this.parent) {
      const i = this.parent.children.indexOf(this)
      if (i >= 0) this.parent.children.splice(i, 1)
      this.parent = null
    }
    this.removed = true
  }
}

/** 世界变换（父 × 本地） */
interface Xf { px: number; py: number; pz: number; q: Quat; sx: number; sy: number; sz: number }

/** 特效节点的场景根（≈ Scene_；ArsenalM4bFx 挂在它下面）+ 每帧出 FxInst（对象池，不每帧新建） */
export class FxScene {
  readonly root = new FxNode('Scene')
  private pool: FxInst[] = []
  private used = 0
  private readonly out: FxInst[] = []

  /** 有没有要画的零件（没有就不用并进 drawFx） */
  empty(): boolean { return this.root.children.length === 0 }

  /** 这一帧要画的全部零件（同一个数组对象，原地更新） */
  collect(): readonly FxInst[] {
    this.used = 0
    this.out.length = 0
    const id: Xf = { px: 0, py: 0, pz: 0, q: IDQ(), sx: 1, sy: 1, sz: 1 }
    for (const c of this.root.children) this.walk(c, id)
    return this.out
  }

  clear(): void {
    for (const c of this.root.children.slice()) c.remove()
  }

  private walk(n: FxNode, p: Xf) {
    const lx = n.position.x * p.sx, ly = n.position.y * p.sy, lz = n.position.z * p.sz
    const r = p.q.rotate({ x: lx, y: ly, z: lz } as any)
    const w: Xf = {
      px: p.px + r.x, py: p.py + r.y, pz: p.pz + r.z,
      q: p.q.mul(n.rotation),
      sx: p.sx * n.scale.x, sy: p.sy * n.scale.y, sz: p.sz * n.scale.z,
    }
    if (n.enabled && n.model && n.material) {
      let inst = this.pool[this.used]
      if (!inst) { inst = newInst(n.model, n.material); this.pool[this.used] = inst }
      this.used++
      inst.model = n.model
      inst.material = n.material
      inst.visible = true
      inst.px = w.px; inst.py = w.py; inst.pz = w.pz
      inst.qw = w.q.w; inst.qx = w.q.x; inst.qy = w.q.y; inst.qz = w.q.z
      inst.sx = w.sx; inst.sy = w.sy; inst.sz = w.sz
      this.out.push(inst)
    }
    for (const c of n.children) this.walk(c, w)
  }
}

/**
 * 测试 / 截图用：ArsenalM4bFx 下所有带零件的节点（深度优先，同原版建节点的先后）→
 * [名字, 模型, 材质种类, r, g, b, 是否启用, 世界位置 xyz, 世界四元数 wxyz, 世界缩放 xyz]
 */
export function dumpFxScene(scene: FxScene | null): any[] {
  const out: any[] = []
  if (!scene) return out
  const top = scene.root.getChild('ArsenalM4bFx')
  if (!top) return out
  const walk = (n: FxNode, p: Xf) => {
    const lx = n.position.x * p.sx, ly = n.position.y * p.sy, lz = n.position.z * p.sz
    const r = p.q.rotate({ x: lx, y: ly, z: lz } as any)
    const w: Xf = { px: p.px + r.x, py: p.py + r.y, pz: p.pz + r.z, q: p.q.mul(n.rotation), sx: p.sx * n.scale.x, sy: p.sy * n.scale.y, sz: p.sz * n.scale.z }
    if (n.model && n.material) {
      const m = n.material
      out.push([n.name, n.model, m.additive ? 'add' : 'color', m.r, m.g, m.b, n.enabled, w.px, w.py, w.pz, w.q.w, w.q.x, w.q.y, w.q.z, w.sx, w.sy, w.sz])
    }
    for (const c of n.children) walk(c, w)
  }
  walk(top, { px: 0, py: 0, pz: 0, q: IDQ(), sx: 1, sy: 1, sz: 1 })
  return out
}
