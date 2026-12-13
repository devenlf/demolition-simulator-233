// 超级武器自己挂的场景节点（≈ 原版 TowerFx.Root()：cluster_gun 的粘弹、flail 的甩球残影往特效根节点下 CreateChild，各自 StaticModel + 材质）。
// 233：一棵 ModelNode 树（game/art/meshkit），主循环开机 addModel('world') 一次、每帧 updateModel（ModelView 自己补建 / 删掉增减的子节点；
// 带自发光通道的零件单独一个材质，见 mat-spec opaqueGlow）。纯逻辑，不 import 'cc'。
// 原版粘弹 / 铁球的发光件是 Mat.Glow(r, g, b, 1.55 / 1.7)——把发光倍率当透明度传了（M0 记过的原版问题，PLAN 第 6 节）：Urho 里透明度 > 1 等于不透明，
// 所以 233 按「不透明 + 自发光」做：opaqueGlow(glowChannel(键, glowWarm(r, g, b)), r, g, b, 粗糙 1, 金属 0, 高光 0)（Mat.Glow 的自发光形状 (r×1.1, g×0.75, b×0.3)）。
import { node, ModelNode } from '../../art/meshkit'
import { glowChannel, glowWarm, opaqueGlow, MatSpec } from '../../art/mat-spec'

export class ArsenalFxRoot {
  /** 根节点（世界原点，不动）；子节点就是各武器挂的东西 */
  readonly node: ModelNode = node('ArsenalFx')
  /** 子节点增删 / 变换改过（主循环据此 updateModel） */
  dirty = false

  /** ≈ root:CreateChild(name)：挂一个新节点（位置世界坐标） */
  add(n: ModelNode): ModelNode {
    this.node.children.push(n)
    this.dirty = true
    return n
  }

  /** ≈ node:Remove() */
  remove(n: ModelNode | null | undefined): void {
    if (!n) return
    const i = this.node.children.indexOf(n)
    if (i >= 0) this.node.children.splice(i, 1)
    this.dirty = true
  }

  clear(): void {
    if (this.node.children.length) this.dirty = true
    this.node.children.length = 0
  }

  count(): number {
    return this.node.children.length
  }
}

/** 原版 Mat.Glow(r, g, b, a) 当「不透明自发光」用（a ≥ 1 时 Urho 等于不透明；见文件头）：每个键一路自发光通道、亮度恒定 */
export function opaqueMatGlow(key: string, r: number, g: number, b: number): MatSpec {
  return opaqueGlow(glowChannel(key, glowWarm(r, g, b), 1), r, g, b, 1, 0, 0)
}
