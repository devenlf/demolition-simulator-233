// 3D 场景（≈ 原版 main.lua CreateScene 的渲染部分）：相机、天色与雾、地面、格子楼、塌落整块、碎渣。
// 逻辑都在 game/ 里（原版坐标）；这里只负责「照逻辑的状态摆东西」，坐标换算统一走 coords.ts（z 取反）。
import { Camera, Color, Node, Scene, director, renderer } from 'cc'
import type { Wall } from '../game/wall'
import type { CollapseSystem } from '../game/collapse'
import type { DebrisSystem } from '../game/debris'
import type { CameraPose } from '../game/player'
import { urhoQuat } from './coords'
import { WallView } from './WallView'
import { CollapseView } from './CollapseView'
import { DebrisView } from './DebrisView'

/** 原版 applyLighting 的白天 / 夜班雾色、雾距 */
const SKY = {
  day: { fog: [0.66, 0.80, 0.95], start: 55, end: 185 },
  night: { fog: [0.09, 0.12, 0.22], start: 36, end: 145 },
}

export class World {
  readonly root: Node
  readonly camNode: Node
  readonly cam: Camera
  readonly walls = new Map<Wall, WallView>()
  collapse: CollapseView | null = null
  debris: DebrisView | null = null
  /** 上一帧墙网格重建花的毫秒 */
  rebuildMs = 0

  constructor(parent: Node) {
    this.root = new Node('World')
    this.root.setParent(parent)
    this.camNode = new Node('Camera')
    this.camNode.setParent(this.root)
    this.cam = this.camNode.addComponent(Camera)
    this.cam.fov = 72
    this.cam.near = 0.02
    this.cam.far = 260
    this.cam.clearFlags = Camera.ClearFlag.SOLID_COLOR
    this.setNight(false)
  }

  /** 天色：清屏色 = 雾色（原版 Zone 雾色就是天色） */
  setNight(night: boolean) {
    const s = night ? SKY.night : SKY.day
    this.cam.clearColor = new Color(s.fog[0] * 255, s.fog[1] * 255, s.fog[2] * 255, 255)
    const scene = director.getScene() as Scene | null
    const fog = scene?.globals?.fog
    if (fog) {
      fog.enabled = true
      fog.type = renderer.scene.FogType.LINEAR
      fog.fogColor = new Color(s.fog[0] * 255, s.fog[1] * 255, s.fog[2] * 255, 255)
      fog.fogStart = s.start
      fog.fogEnd = s.end
    }
  }

  attachSystems(collapse: CollapseSystem, debris: DebrisSystem) {
    this.collapse = new CollapseView(this.root, collapse)
    this.debris = new DebrisView(this.root, debris)
  }

  addWall(w: Wall): WallView {
    let v = this.walls.get(w)
    if (!v) {
      v = new WallView(this.root, w)
      this.walls.set(w, v)
    }
    return v
  }

  removeWall(w: Wall) {
    const v = this.walls.get(w)
    if (v) {
      v.destroy()
      this.walls.delete(w)
    }
  }

  /** 摆相机（原版 ApplyCamera：位置 + Quaternion(pitch, yaw, roll) + fov） */
  setCamera(p: CameraPose) {
    this.camNode.setPosition(p.x, p.y, -p.z)
    this.camNode.setRotation(urhoQuat(p.pitch, p.yaw, p.roll))
    this.cam.fov = p.fov
  }

  /** 每帧：重建脏墙块、摆塌落整块、合并碎渣 */
  sync() {
    const t0 = performance.now()
    for (const [, v] of this.walls) v.sync()
    this.rebuildMs = performance.now() - t0
    this.collapse?.sync()
    this.debris?.sync()
  }
}
