// ≈ 原版 Game/LightWall.lua（maker工程 bf6a7dc）的后半：拆除区光墙的登记表和开关。
//   · build：LightWall.Build 建节点那一段——几何（game/light-wall.ts 算好的）交给渲染层 addLightWall（网格 + 「拆除区」字），
//     按 Prefs.lightWall 决定显示不显示，按归属（"site" 街边单 / "level" 大地块）登记。
//   · forget：LightWall.Forget——场地卸载前调。原版光墙节点挂在场地根节点下，跟着场地一起删，Forget 只清登记表；
//     233 版光墙是单独的渲染句柄，这里顺手 world.remove 掉。
//   · setEnabled：LightWall.SetEnabled——设置 → 画面 →「拆除区光墙」开关：记进 Prefs，立刻全显示 / 全藏。
// 不 import 'cc'。
import type { GameWorld, Handle } from '../world-api'
import type { LightWallGeom } from '../game/light-wall'
import { Prefs } from './prefs'

export interface LightWallEntry {
  owner: string
  handle: Handle
  /** 原版 List() 里的字段：段数、字数、矩形 */
  edges: number
  texts: number
  rect: [number, number, number, number]
  geom: LightWallGeom
}

export class LightWalls {
  /** 现在登记着的光墙（≈ LightWall.List()） */
  readonly list: LightWallEntry[] = []

  constructor(private world: GameWorld) {}

  /** 建一圈光墙的显示并登记（g = null：区域太小 / 一段都不剩，原版不建节点）≈ LightWall.Build 的建节点部分 */
  build(g: LightWallGeom | null): Handle | null {
    if (!g) return null
    const w = this.world
    // 渲染层没实现 addLightWall（可选）时退回一块普通网格：只有墙、没有字
    const h = w.addLightWall ? w.addLightWall(g, 'lightwall') : w.addBuiltMesh(g.mesh, 'lightwall')
    if (!this.enabled()) w.setVisible(h, false)   // ≈ node:SetDeepEnabled(Prefs.lightWall ~= false)
    this.list.push({ owner: g.owner, handle: h, edges: g.edges.length, texts: g.texts.length, rect: g.rect, geom: g })
    return h
  }

  /** 场地卸载前：删掉这块场地的光墙（owner = "site" | "level"）≈ LightWall.Forget */
  forget(owner: string) {
    for (let i = this.list.length - 1; i >= 0; i--) {
      if (this.list[i].owner === owner) {
        this.world.remove(this.list[i].handle)
        this.list.splice(i, 1)
      }
    }
  }

  /** 设置里的开关：立刻全显示 / 全藏（记进 Prefs，存不存由调用方定）≈ LightWall.SetEnabled */
  setEnabled(on: boolean) {
    Prefs.lightWall = on === true
    for (const e of this.list) this.world.setVisible(e.handle, Prefs.lightWall)
  }

  /** ≈ LightWall.Enabled */
  enabled(): boolean {
    return Prefs.lightWall !== false
  }
}
