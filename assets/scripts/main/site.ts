// 场地 ≈ 原版 Game/Site.lua：按合同装卸建筑（主楼 + 保留建筑 / 附属构筑物），以及地面标记（警示条、倒向区域、炸药红叉）、装饰邻楼，
// 还有警示条那一圈的拆除区光墙（原版 bf6a7dc：HazardTape.Build 顺手立的 LightWall，归属 "site"，卸载时 Forget）。
// 楼是 game/wall.ts 的 Wall（和别的模块共用 walls 数组，原地增删），显示交给 GameWorld（addWall / addModel / loadScene）。不 import 'cc'。
import type { GameWorld, Handle } from '../world-api'
import { Wall } from '../game/wall'
import { getBuilding, Blueprint } from '../game/buildings'
import { placeBuilding } from '../game/street'
import { emptyScene } from '../game/scene-spec'
import { buildSiteMarkers, chargeMarkNodes, siteTapeRect } from '../game/art/site-marks'
import { node } from '../game/art/meshkit'
import { lightWallForTape } from '../game/light-wall'
import type { LightWalls } from './light-walls'

export interface SiteHost {
  addBox(minx: number, minz: number, maxx: number, maxz: number, tag: string): void
  removeBoxes(tag: string): void
  log?(msg: string): void
}

export class SiteSystem {
  id: string | null = null
  main: Wall | null = null
  protected: Wall[] = []
  def: Blueprint | null = null
  private markers_: Handle | null = null
  private charges_: Handle | null = null
  private decor_ = false

  constructor(private world: GameWorld, private walls: Wall[], private host: SiteHost, private lightWalls?: LightWalls) {}

  /** ≈ Site.Unload：卸掉这块场地的全部楼、标记、装饰邻楼、光墙 */
  unload() {
    this.lightWalls?.forget('site')
    for (let i = this.walls.length - 1; i >= 0; i--) {
      const w = this.walls[i]
      if (w.district) continue // 片区的楼归 District 管（原版 Site.Unload 在片区卸掉之后才调，这里防一手）
      this.world.removeWall(w)
      this.walls.splice(i, 1)
    }
    if (this.markers_) { this.world.remove(this.markers_); this.markers_ = null }
    if (this.charges_) { this.world.remove(this.charges_); this.charges_ = null }
    if (this.decor_) { this.world.unloadScene('site_decor'); this.decor_ = false }
    this.host.removeBoxes('site')
    this.main = null
    this.protected = []
    this.def = null
    this.id = null
  }

  /** 开局稳一下 ≈ Site.lua stabilize：外壳楼钉住悬空装饰；格子楼先做一遍支撑检查，掉了的再补回去 */
  private stabilize(w: Wall) {
    if (w.skin) {
      const n = w.anchorLoose()
      this.host.log?.(`[Site] ${w.label} 共 ${w.total} 格（城市包外壳），开局钉住悬空装饰 ${n} 格`)
      return
    }
    const loose = w.solveSupport()
    this.host.log?.(`[Site] ${w.label} 共 ${w.total} 格，开局支撑检查掉落 ${loose.length} 格`)
    if (loose.length > 0) w.fill(w.ny)
  }

  private buildMarkers(def: Blueprint) {
    const boxes = this.walls.filter(w => !w.district).map(w => ({ bounds: w.bounds(), protected: w.protected }))
    const markers = buildSiteMarkers(boxes, def.zone ?? null, def.charges ?? null)
    // 拆除区光墙：和警示条同一个矩形、同一个门口（原版 HazardTape.Build 末尾 LightWall.Build，owner 缺省 = "site"）
    const r = siteTapeRect(boxes)
    if (r && this.lightWalls) this.lightWalls.build(lightWallForTape(r[0], r[1], r[2], r[3], { gateX: (r[0] + r[2]) * 0.5, gateW: 5.4 }, 'site'))
    // 炸药红叉单独成一个模型，引爆后整组藏起来（≈ Site.HideChargeMarks）
    const marks = chargeMarkNodes(markers)
    markers.children = markers.children.filter(n => n.name !== 'ChargeMark')
    this.markers_ = this.world.addModel(markers, 'world')
    if (marks.length > 0) {
      const root = node('ChargeMarks')
      root.children = marks
      this.charges_ = this.world.addModel(root, 'world')
    }
  }

  /** 装载某栋建筑（会先卸掉当前场地）≈ Site.Load */
  load(buildingId: string): Wall {
    this.unload()
    const def = getBuilding(buildingId)
    this.def = def
    this.id = buildingId
    const main = new Wall(def)
    this.stabilize(main)
    this.walls.push(main)
    this.world.addWall(main)
    this.main = main
    for (const ex of def.extras || []) {
      const w = new Wall(ex)
      this.stabilize(w)
      this.walls.push(w)
      this.world.addWall(w)
      if (w.protected) this.protected.push(w)
    }
    this.buildMarkers(def)
    if (def.decor && def.decor.length > 0) {
      const s = emptyScene()
      for (const dc of def.decor) {
        const r = placeBuilding(dc.model, dc.x, dc.front, false, true, 'site', 'site')
        if (!r) continue
        s.decor.push(r.decor)
        if (r.collider) this.host.addBox(r.collider.minx, r.collider.minz, r.collider.maxx, r.collider.maxz, 'site')
      }
      this.world.loadScene(s, 'site_decor')
      this.decor_ = true
    }
    return main
  }

  /** 隐藏炸药标记（引爆后）≈ Site.HideChargeMarks */
  hideChargeMarks() {
    if (this.charges_) this.world.setVisible(this.charges_, false)
  }
}
