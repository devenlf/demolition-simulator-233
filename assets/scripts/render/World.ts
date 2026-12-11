// 3D 场景（≈ 原版 main.lua CreateScene 的渲染部分）：相机、天色与雾、光照、格子楼、塌落整块、碎渣，
// 以及 world-api.ts 的 GameWorld 其余部分（场景清单、城市包模型、程序模型、特效）。
// 逻辑都在 game/ 里（原版坐标）；这里只负责「照逻辑的状态摆东西」，坐标换算统一走 coords.ts（z 取反）。
// TODO(render)：主循环分支上的最小实现（够在浏览器里试玩 / 截图），合并时以渲染同伴的正式实现为准；临时实现处都标了 TODO(render)。
import { Camera, Color, DirectionalLight, Mesh, MeshRenderer, Node, Quat, Scene, SpotLight, Vec3, director, game, renderer } from 'cc'
import type { GameWorld, Handle, SyntyPlace } from '../world-api'
import type { Wall, ChunkMesh } from '../game/wall'
import type { CollapseSystem } from '../game/collapse'
import type { DebrisSystem } from '../game/debris'
import type { CameraPose } from '../game/player'
import type { SceneSpec } from '../game/scene-spec'
import type { ModelNode, BuiltMesh } from '../game/art/meshkit'
import type { FxInst } from '../game/art/fx-common'
import type { MeshData } from '../game/geom'
import * as Synty from '../game/synty'
import { urhoQuat } from './coords'
import { WallView, wallMaterials } from './WallView'
import { CollapseView } from './CollapseView'
import { DebrisView } from './DebrisView'
import { geoFromMeshData, meshFromGeo, vertexColorMaterial } from './meshes'
import { FxLayer, ModelInst, bakeScene, buildBuiltMesh, setLitTint, trackTint } from './ModelView'

/** 原版 applyLighting 的白天 / 夜班雾色、雾距 */
const SKY = {
  day: { fog: [0.66, 0.80, 0.95], start: 55, end: 185 },
  night: { fog: [0.09, 0.12, 0.22], start: 36, end: 145 },
}

/** 原版 applyLighting 的太阳（亮度、颜色、光线方向：原版左手系）和环境光强度 */
const SUN = {
  day: { brightness: 1.6, color: [1.0, 0.98, 0.94], dir: [-0.55, -0.72, 0.42], ambient: 0.9 },
  night: { brightness: 0.52, color: [0.62, 0.74, 1.0], dir: [-0.35, -0.78, 0.50], ambient: 0.48 },
}
/** 原版 main.lua 第 253–263 行的夜班头灯：相机下 (0, 0.04, 0)、聚光、暖白、亮度 2.4、射程 42、张角 68°、不投影 */
const HEADLAMP = { pos: [0, 0.04, 0], color: [1.0, 0.95, 0.84], brightness: 2.4, range: 42, fov: 68 }
/** TODO(render)：HDR 下原版亮度 1 ≈ 多少 lux / cd·m⁻²（Cocos 默认曝光下 6.5 万 lux ≈ 原版太阳 1.6），粗估 */
const HDR_PER_UNIT = 40000
/** TODO(render)：夜班不受光材质统一乘的夜色（原版靠太阳 0.52 偏蓝 + 环境 0.48 + 头灯压暗；这里粗略一乘） */
const NIGHT_TINT: [number, number, number] = [0.46, 0.5, 0.64]
const DAY_TINT: [number, number, number] = [1, 1, 1]

const tmpQ = new Quat()
const tmpV = new Vec3()
const tmpW = new Vec3()
const tmpS = new Vec3()

/** placeSynty / placeMesh / addBuiltMesh 的句柄：一个节点 + 它独占的网格（remove 时一起销毁；共享缓存的网格不在 owned 里） */
class NodeHandle {
  readonly __handle = true as const
  constructor(readonly node: Node, readonly owned: Mesh[] | null) {}
  destroy() {
    if (this.node.isValid) this.node.destroy()
    if (this.owned) {
      for (const m of this.owned) m.destroy()
      this.owned.length = 0
    }
  }
}

export class World implements GameWorld {
  readonly root: Node
  readonly camNode: Node
  readonly cam: Camera
  readonly walls = new Map<Wall, WallView>()
  collapse: CollapseView | null = null
  debris: DebrisView | null = null
  /** 上一帧墙网格重建花的毫秒 */
  rebuildMs = 0
  night = false
  quality: 'low' | 'mid' | 'high' = 'high'
  readonly sun: DirectionalLight
  readonly headlamp: SpotLight

  /** 分组父节点（placeSynty / placeMesh / addBuiltMesh 的 group、程序模型、特效） */
  private groups = new Map<string, Node>()
  /** loadScene 的 tag → 父节点 + 烘出来的大网格 */
  private scenes = new Map<string, { node: Node; owned: Mesh[] }>()
  private fxLayers = new Map<string, FxLayer>()
  /** 城市包模型网格缓存（按模型 / 碎片 / 镜像 / 换色） */
  private syntyMeshes = new Map<string, Mesh>()
  /** setCamera 之后相机矩阵还没更新（worldToScreen 前补一次） */
  private camDirty = true
  private rect: DOMRect | null = null
  private rectFrame = -1
  private wallTinted = false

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

    // 太阳（≈ LightGroup/Daytime.xml 的平行光）
    const sunNode = new Node('Sun')
    sunNode.setParent(this.root)
    this.sun = sunNode.addComponent(DirectionalLight)
    this.sun.shadowEnabled = false
    // 夜班头灯：挂在相机下跟着走，平时关着
    const lampNode = new Node('Headlamp')
    lampNode.setParent(this.camNode)
    lampNode.setPosition(HEADLAMP.pos[0], HEADLAMP.pos[1], -HEADLAMP.pos[2])
    this.headlamp = lampNode.addComponent(SpotLight)
    this.headlamp.color = new Color(HEADLAMP.color[0] * 255, HEADLAMP.color[1] * 255, HEADLAMP.color[2] * 255, 255)
    this.headlamp.range = HEADLAMP.range
    this.headlamp.spotAngle = HEADLAMP.fov
    this.headlamp.size = 0.05
    this.headlamp.shadowEnabled = false
    this.headlamp.enabled = false

    this.setNight(false)
  }

  // ================================================================ 资源

  /** 城市包二进制主循环自己读好了（Synty.setLoader 也是主循环设的），这里不用做事 */
  preload(_req: { bld?: string[]; decor?: string[]; proxy?: string[] }): Promise<void> {
    return Promise.resolve()
  }

  // ================================================================ 相机、光照

  /** 摆相机（原版 ApplyCamera：位置 + Quaternion(pitch, yaw, roll) + fov） */
  setCamera(p: CameraPose) {
    this.camNode.setPosition(p.x, p.y, -p.z)
    this.camNode.setRotation(urhoQuat(p.pitch, p.yaw, p.roll, tmpQ))
    this.cam.fov = p.fov
    this.camDirty = true
  }

  /** 天色（清屏色 = 雾色，原版 Zone 雾色就是天色）+ 太阳 / 环境光 + 夜班头灯（≈ applyLighting） */
  setNight(night: boolean) {
    this.night = night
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
    // TODO(render)：233 构建只有 builtin-unlit，材质都不受光，下面这几盏灯眼下照不亮任何东西（换成受光材质后才生效）；
    // 夜里的明暗靠 setLitTint 给不受光材质乘夜色。
    const L = night ? SUN.night : SUN.day
    const hdr = this.isHDR()
    this.sun.color = new Color(L.color[0] * 255, L.color[1] * 255, L.color[2] * 255, 255)
    this.sun.illuminance = hdr ? L.brightness * HDR_PER_UNIT : L.brightness
    // 原版方向 = 光线前进方向（左手系）→ Cocos (x, y, -z)；平行光照本地 -z，fromViewUp 让本地 +z 对准 view，所以 view 取反
    const d = L.dir
    const len = Math.hypot(d[0], d[1], d[2]) || 1
    Quat.fromViewUp(tmpQ, tmpV.set(-d[0] / len, -d[1] / len, d[2] / len))
    this.sun.node.setRotation(tmpQ)
    const amb = scene?.globals?.ambient
    if (amb) amb.skyIllum = hdr ? L.ambient * HDR_PER_UNIT : L.ambient
    this.headlamp.luminance = hdr ? HEADLAMP.brightness * HDR_PER_UNIT : HEADLAMP.brightness
    this.headlamp.enabled = night
    setLitTint(night ? NIGHT_TINT : DAY_TINT)
  }

  /**
   * 画质 ≈ Prefs.ApplyQuality（high / mid 开阴影、low 关）。
   * TODO(render)：现在全是 builtin-unlit，没有能投影 / 接收阴影的材质，开阴影贴图只会白耗一趟绘制——先只记下档位。
   */
  setQuality(q: 'low' | 'mid' | 'high') {
    this.quality = q
  }

  /** 世界点（原版坐标）→ 视口 CSS 像素（左上角原点）；在相机背后返回 null */
  worldToScreen(x: number, y: number, z: number): { x: number; y: number } | null {
    const rc = this.cam.camera
    const canvas = game.canvas
    if (!rc || !canvas) return null
    // 背后判定：到相机的向量 · 相机前向（Cocos 节点 forward = 本地 -z）
    const cp = this.camNode.worldPosition
    const f = this.camNode.forward
    if ((x - cp.x) * f.x + (y - cp.y) * f.y + (-z - cp.z) * f.z <= 0.05) return null
    // 相机矩阵平时在渲染时才更新；setCamera 之后这一帧先补一次，免得飘字落后一帧
    if (this.camDirty) {
      rc.update(true)
      this.camDirty = false
    }
    this.cam.worldToScreen(tmpW.set(x, y, -z), tmpS)
    // Camera.worldToScreen 给的是帧缓冲像素、左下角原点 → 按 canvas 在页面上的矩形换成 CSS 像素、y 翻转
    const frame = director.getTotalFrames()
    if (!this.rect || this.rectFrame !== frame) {
      this.rect = canvas.getBoundingClientRect()
      this.rectFrame = frame
    }
    const r = this.rect
    const fw = rc.width || canvas.width || 1, fh = rc.height || canvas.height || 1
    return { x: r.left + tmpS.x * r.width / fw, y: r.top + (fh - tmpS.y) * r.height / fh }
  }

  // ================================================================ 塌落 / 碎渣（Boot 调）

  attachSystems(collapse: CollapseSystem, debris: DebrisSystem) {
    this.collapse = new CollapseView(this.root, collapse)
    this.debris = new DebrisView(this.root, debris)
    // TODO(render)：碎渣也吃夜色（DebrisView 按这两个 key 建的材质，这里按同样参数取同一份缓存）
    trackTint('debris_solid', vertexColorMaterial({ key: 'debris_solid' }))
    trackTint('debris_dust', vertexColorMaterial({ transparent: true, key: 'debris_dust' }))
  }

  // ================================================================ 格子楼

  /** 墙 / 外壳材质（第一次用时登记夜色；不在构造函数里取，免得贴图集还没读好就把外壳材质建成无贴图的） */
  private wallMats() {
    const m = wallMaterials()
    if (!this.wallTinted) {
      this.wallTinted = true
      trackTint('wall_solid', m.solid)
      trackTint('wall_alpha', m.alpha)
      trackTint('wall_skin', m.skin)
    }
    return m
  }

  addWall(w: Wall, opts?: { deferMesh?: boolean }): WallView {
    let v = this.walls.get(w)
    if (v) return v
    this.wallMats()
    if (opts?.deferMesh) {
      // TODO(render)：WallView 的构造函数会整栋 buildAll；分帧建时临时把这一栋的 buildAll 换成空的，建完恢复
      const anyW = w as any
      const own = Object.prototype.hasOwnProperty.call(anyW, 'buildAll')
      const prev = anyW.buildAll
      anyW.buildAll = () => []
      try {
        v = new WallView(this.root, w)
      } finally {
        if (own) anyW.buildAll = prev
        else delete anyW.buildAll
      }
    } else {
      v = new WallView(this.root, w)
    }
    this.walls.set(w, v)
    return v
  }

  /** 按栋激活分帧建好的一块：交给那栋的 WallView 替换这一块（apply 是 private，临时这样调；TODO(render)） */
  applyChunk(w: Wall, mesh: ChunkMesh) {
    const v = this.walls.get(w)
    if (v && mesh) (v as any).apply([mesh])
  }

  removeWall(w: Wall) {
    const v = this.walls.get(w)
    if (v) {
      v.destroy()
      this.walls.delete(w)
    }
  }

  setWallVisible(w: Wall, on: boolean) {
    this.walls.get(w)?.setVisible(on)
  }

  rebuildWall(w: Wall) {
    this.walls.get(w)?.rebuildAll()
  }

  /** 冻结：从 walls 里摘出来（之后不再 sync），当前显示留着；WallView 本身就是句柄 */
  freezeWall(w: Wall): Handle {
    const v = this.walls.get(w)
    if (!v) return null
    this.walls.delete(w)
    return v
  }

  // ================================================================ 场景清单

  loadScene(spec: SceneSpec, tag: string) {
    this.unloadScene(tag)
    const node = new Node('scene_' + tag)
    node.setParent(this.root)
    const owned: Mesh[] = []
    for (const b of bakeScene(spec)) {
      const n = new Node(b.name)
      n.setParent(node)
      const m = meshFromGeo(b.geo)
      owned.push(m)
      const r = n.addComponent(MeshRenderer)
      r.shadowCastingMode = 0
      r.mesh = m
      r.setSharedMaterial(b.mat, 0)
    }
    for (const d of spec.decor || []) {
      this.syntyNode({ kind: 'decor', model: d.model, x: d.x, y: d.y, z: d.z, yaw: d.yaw, scale: d.scale }, node)
    }
    for (const p of spec.proxies || []) {
      const pl = Synty.proxyPlacement(p.model, p.x, p.z, { rot: p.rot, mirror: p.mirror, pal: p.pal })
      this.syntyNode({ kind: 'proxy', model: p.model, x: pl.x, y: pl.y, z: pl.z, yaw: pl.yaw, scale: pl.scale, mirror: pl.mirror, pal: pl.pal }, node)
    }
    this.scenes.set(tag, { node, owned })
  }

  unloadScene(tag: string) {
    const s = this.scenes.get(tag)
    if (!s) return
    if (s.node.isValid) s.node.destroy()
    for (const m of s.owned) m.destroy()
    this.scenes.delete(tag)
  }

  // ================================================================ 城市包模型

  private group(name: string): Node {
    let g = this.groups.get(name)
    if (!g || !g.isValid) {
      g = new Node('group_' + name)
      g.setParent(this.root)
      this.groups.set(name, g)
    }
    return g
  }

  /**
   * 城市包模型网格（Synty.decorMesh → 明暗烘进顶点色，贴图集材质）；没读到二进制时返回 null（不缓存，之后还能再试）。
   * TODO(render)：每个模型一个节点一次绘制、不做实例化合批；缓存整局不释放。
   */
  private syntyMesh(p: SyntyPlace): Mesh | null {
    const mirror = !!p.mirror, pal = p.pal ?? 0, piece = p.piece ?? null
    const key = `${p.kind}|${p.model}|${piece === null ? '*' : piece}|${mirror ? 'm' : ''}|${pal}`
    const hit = this.syntyMeshes.get(key)
    if (hit) return hit
    const md = Synty.decorMesh(p.model, piece, p.kind === 'proxy' ? 'Proxy' : null, mirror, pal)
    if (!md || !md.indexCount) return null
    const m = meshFromGeo(geoFromMeshData(md))
    this.syntyMeshes.set(key, m)
    return m
  }

  /** 摆一个城市包模型节点：位置 (x, y, z)、绕 y 转 yaw（原版 Quaternion(0, yaw, 0)）、等比缩放 */
  private syntyNode(p: SyntyPlace, parent: Node): Node {
    const n = new Node(p.kind + '_' + p.model + (p.piece !== undefined && p.piece !== null ? '#' + p.piece : ''))
    n.setParent(parent)
    n.setPosition(p.x, p.y, -p.z)
    n.setRotation(urhoQuat(0, p.yaw || 0, 0, tmpQ))
    const sc = p.scale || 1
    n.setScale(sc, sc, sc)
    const mesh = this.syntyMesh(p)
    if (mesh) {
      const r = n.addComponent(MeshRenderer)
      r.shadowCastingMode = 0
      r.mesh = mesh
      r.setSharedMaterial(this.wallMats().skin, 0)
    }
    return n
  }

  placeSynty(p: SyntyPlace): Handle {
    return new NodeHandle(this.syntyNode(p, this.group(p.group || 'synty')), null)
  }

  /** 生成楼的整栋代理（≈ Gen.SkinModel）：外壳网格放在 origin */
  placeMesh(mesh: MeshData, origin: { x: number; y: number; z: number }, textured: boolean, group?: string): Handle {
    const n = new Node('genProxy')
    n.setParent(this.group(group || 'mesh'))
    n.setPosition(origin.x, origin.y, -origin.z)
    const owned: Mesh[] = []
    if (mesh && mesh.indexCount) {
      const m = meshFromGeo(geoFromMeshData(mesh))
      owned.push(m)
      const mats = this.wallMats()
      const r = n.addComponent(MeshRenderer)
      r.shadowCastingMode = 0
      r.mesh = m
      r.setSharedMaterial(textured ? mats.skin : mats.solid, 0)
    }
    return new NodeHandle(n, owned)
  }

  // ================================================================ 程序模型

  addModel(node: ModelNode, parent?: 'world' | 'camera'): Handle {
    return new ModelInst(node, parent === 'camera' ? this.camNode : this.group('models'))
  }

  updateModel(h: Handle, node: ModelNode) {
    if (h instanceof ModelInst && h.root.isValid) h.update(node)
  }

  private nodeOf(h: Handle): Node | null {
    if (!h) return null
    if (h instanceof ModelInst) return h.root
    if (h instanceof NodeHandle) return h.node
    if (h instanceof WallView) return h.node
    return null
  }

  /** 摆整个模型（四元数是原版 [w, x, y, z]）；对所有句柄有效。程序模型的根节点之后只在逻辑改了根的数值时才被 updateModel 覆盖 */
  placeModel(h: Handle, pos: [number, number, number], quat?: [number, number, number, number] | null, scale?: [number, number, number] | null) {
    const n = this.nodeOf(h)
    if (!n || !n.isValid) return
    n.setPosition(pos[0], pos[1], -pos[2])
    if (quat) n.setRotation(-quat[1], -quat[2], quat[3], quat[0])
    if (scale) n.setScale(scale[0], scale[1], scale[2])
  }

  setVisible(h: Handle, on: boolean) {
    if (h instanceof WallView) {
      h.setVisible(on)
      return
    }
    const n = this.nodeOf(h)
    if (n && n.isValid && n.active !== on) n.active = on
  }

  remove(h: Handle) {
    if (!h) return
    if (h instanceof ModelInst || h instanceof NodeHandle) {
      h.destroy()
    } else if (h instanceof WallView) {
      for (const [w, v] of this.walls) if (v === h) this.walls.delete(w)
      if (h.node.isValid) h.destroy()
    }
  }

  addBuiltMesh(mesh: BuiltMesh, group?: string): Handle {
    const { node, owned } = buildBuiltMesh(mesh, this.group(group || 'built'), 'builtMesh')
    return new NodeHandle(node, owned)
  }

  // ================================================================ 特效

  drawFx(layer: string, list: readonly FxInst[]) {
    let L = this.fxLayers.get(layer)
    if (!L) {
      if (!list || !list.length) return
      L = new FxLayer(this.group('fx'), layer)
      this.fxLayers.set(layer, L)
    }
    L.draw(list || [])
  }

  // ================================================================ 每帧

  /** 每帧：重建脏墙块（藏着的楼不重建：按栋激活分帧建网格时楼是藏着的，网格由 applyChunk 一块块送）、摆塌落整块、合并碎渣 */
  sync(_dt = 0) {
    const t0 = performance.now()
    for (const [, v] of this.walls) if (v.node.active) v.sync()
    this.rebuildMs = performance.now() - t0
    this.collapse?.sync()
    this.debris?.sync()
  }

  private isHDR(): boolean {
    const s = director.getScene() as Scene | null
    const sky = s?.globals?.skybox
    return sky ? sky.useHDR : true
  }
}
