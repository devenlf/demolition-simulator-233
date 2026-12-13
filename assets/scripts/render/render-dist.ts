// 绘制距离 + 投影开关（爬塔 M3，≈ 原版 Urho StaticModel.drawDistance / castShadows）：
//   原版 2bf27d7 爬塔整图里 District 的代理 170 米外不画、不投影（District.Load / SetTowerMode），街边道具 68 米（Props.SetTowerMode），
//   冻结外观跟着那栋墙（SetRenderDistances：本层 195 米投影、别的地块 165 米不投影）。Cocos 的 MeshRenderer 没有绘制距离，
//   这里记下句柄节点下的渲染器，每隔几帧按镜头到包围盒中心的距离开关 renderer.enabled（不碰 node.active：District 显示 / 隐藏代理照旧用它，
//   两个条件同时满足才画）。只登记的时候还在画的渲染器（冻结外观里空的分块槽本来就关着，不去打开）。
// World.setRenderDistance 用它；合同模式不调，什么都不变。
import { MeshRenderer, Node, Vec3 } from 'cc'
import { setShadowFlags } from './meshes'

interface Entry {
  node: Node
  renderers: MeshRenderer[]
  dist2: number
  center: Vec3
  inRange: boolean
}

const tmpA = new Vec3()
const tmpB = new Vec3()

/** 包围盒中心（世界，Cocos 坐标）：渲染器网格的本地包围盒中心变到世界再取平均；拿不到就用节点位置 */
function centerOf(node: Node, rs: MeshRenderer[], out: Vec3): Vec3 {
  let n = 0
  out.set(0, 0, 0)
  for (const r of rs) {
    const st: any = r.mesh ? (r.mesh as any).struct : null
    const mn = st && st.minPosition, mx = st && st.maxPosition
    if (!mn || !mx) continue
    tmpA.set((mn.x + mx.x) * 0.5, (mn.y + mx.y) * 0.5, (mn.z + mx.z) * 0.5)
    Vec3.transformMat4(tmpB, tmpA, r.node.worldMatrix)
    out.add(tmpB)
    n++
  }
  if (n > 0) return out.multiplyScalar(1 / n)
  return out.set(node.worldPosition)
}

export class DrawDistanceCuller {
  private entries = new Map<Node, Entry>()
  private frame = 0

  /** 登记 / 改一个节点：投影开关立刻生效；drawDistance ≤ 0 = 不限（已经关掉的渲染器打开、不再管） */
  set(node: Node, castShadows: boolean, drawDistance: number) {
    const old = this.entries.get(node)
    const rs = old ? old.renderers : node.getComponentsInChildren(MeshRenderer).filter(r => r.enabled)
    for (const r of rs) setShadowFlags(r, castShadows, true)
    if (!(drawDistance > 0)) {
      if (old) {
        for (const r of old.renderers) if (r.isValid) r.enabled = true
        this.entries.delete(node)
      }
      return
    }
    const e: Entry = old || { node, renderers: rs, dist2: 0, center: new Vec3(), inRange: true }
    e.dist2 = drawDistance * drawDistance
    centerOf(node, rs, e.center)
    this.entries.set(node, e)
    this.frame = 0 // 下一帧就判一次
  }

  /** 每帧（World.sync）：每 6 帧按镜头位置开关一次；节点删掉了的扔掉 */
  sync(cam: Vec3) {
    if (this.entries.size === 0) return
    if ((this.frame++ % 6) !== 0) return
    for (const [node, e] of this.entries) {
      if (!node.isValid) { this.entries.delete(node); continue }
      const dx = e.center.x - cam.x, dy = e.center.y - cam.y, dz = e.center.z - cam.z
      const inRange = dx * dx + dy * dy + dz * dz <= e.dist2
      if (inRange === e.inRange) continue
      e.inRange = inRange
      for (const r of e.renderers) if (r.isValid) r.enabled = inRange
    }
  }

  /** 登记了几个、现在有几个在绘制距离外（性能面板 / 汇报用） */
  stats(): { entries: number; culled: number } {
    let culled = 0
    for (const [, e] of this.entries) if (!e.inRange) culled++
    return { entries: this.entries.size, culled }
  }
}
