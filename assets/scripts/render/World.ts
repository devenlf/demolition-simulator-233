// 3D 场景（≈ 原版 main.lua CreateScene / applyLighting 的渲染部分）：实现 world-api.ts 的 GameWorld。
// 逻辑都在 game/ 里（原版坐标）；这里只负责「照逻辑的状态摆东西」，坐标换算统一 z 取反（coords.ts）。
//   相机、天色 / 雾 / 光照（参数表 look.ts；材质 chailou.effect：高 / 中逐像素 PBR + 太阳阴影 + 发光件光晕（post.ts，不做全屏泛光），低画质顶点里算烘焙公式）
//   格子楼（WallView：分块转好按 4×4×4 拼组）、塌落整块（CollapseView）、碎渣（DebrisView，每帧合批）
//   场景清单 / 城市包摆放 / 整栋外壳（SceneView：静态的按 64 米格子合成大网格）
//   程序模型（ModelView：节点树 1:1，网格按混合方式合并）、特效实例（FxView：每层每帧合批）
//   拆除区光墙（LightWallView：半透明自发光的墙 + 每帧转向镜头的「拆除区」字）
//
// 主循环怎么用（顺序和原版一样即可）：
//   1. await world.preload({ bld, decor, proxy })：建楼 / 摆装饰之前把要用的城市包二进制读好（scene-build.ts 的 sceneAssetNames(spec)
//      给出一份清单要的 decor / proxy；按栋激活的楼型要 bld + proxy）。World 自己管表并 Synty.setLoader，
//      别处再 setLoader 会把它顶掉（旧 Boot 里那份 bins / setLoader 可以删）；每次 preload 会重新挂上。
//   2. world.loadScene(streetBuild(), 'street') / loadScene(levelSiteLoad(no).scene, 'level')；换单 unloadScene(tag)。
//   3. world.setNight(level.special === 'night')：换光照（太阳、环境、雾、头灯），只改材质参数，先后都行。
//   4. 按栋激活：district.init(makeDistrictHost(world), walls)（render/district-host.ts），代理、分帧建楼、冻结都接好了。
//   5. 街边道具：props.ts 的 placeProp → placeSynty({ kind: 'decor', model, x, y, z, yaw, scale, group: 'props' })，
//      晃动 / 碎片移动 → placeModel(h, pos, quat)，碎片 → placeSynty({ …, piece })；换单 removeGroup('props')。
//   6. 手持工具：addModel(viewModelRoot, 'camera')，每帧 poseViewModel 之后 updateModel(h, root)。
//   7. 特效：每帧 drawFx('vacuum', fx.all()) / drawFx('adfx', [...])；最后 sync(dt)。
import { BufferAsset, Camera, Color, DirectionalLight, Mesh, MeshRenderer, Node, Scene, Vec3, director, game, gfx, renderer, rendering } from 'cc'
import type { Wall, ChunkMesh } from '../game/wall'
import type { CollapseSystem } from '../game/collapse'
import type { DebrisSystem } from '../game/debris'
import type { CameraPose } from '../game/player'
import type { SceneSpec } from '../game/scene-spec'
import type { ModelNode, BuiltMesh } from '../game/art/meshkit'
import type { FxInst } from '../game/art/fx-common'
import type { MeshData } from '../game/geom'
import type { LightWallGeom } from '../game/light-wall'
import type { WeaponMeshData } from '../game/art/tower-weapon-model'
import * as Synty from '../game/synty'
import type { GameWorld, Handle, SyntyPlace } from '../world-api'
import { urhoQuat } from './coords'
import { WallView } from './WallView'
import { CollapseView } from './CollapseView'
import { DebrisView } from './DebrisView'
import { SceneView, NodeHandle } from './SceneView'
import { ModelInst } from './ModelView'
import { FxView } from './FxView'
import { LightWallView } from './LightWallView'
import { applyLook, currentLook, getMaterial, loadRenderRes, loadRes, materialCount, meshFromMerged, onRenderResReady, refreshRenderers, RenderRes, setGlowWeaponMetal, setRenderDebug, setRenderMode, setShadowFlags } from './meshes'
import { BLEND, clearColorOf, cloneLook, GLOW, Look, LOOK_DAY, LOOK_NIGHT, QUALITY, QualityName, sunFromUrhoDir } from './look'
import { glowEmitterCount, PostChain } from './post'
import { fromSceneMat } from './light'
import { BuilderSet, xform } from './merge'
import { primGeo } from './prims'
import { projectToScreen } from './proj'
import { flattenModel } from './model-geo'
import { SceneBuildStats } from './scene-build'
import { loadWeaponMesh } from './weapon-mesh'
import { DrawDistanceCuller } from './render-dist'

/** 城市包二进制（synty/{bld,decor,proxy}/<名>.bin），Synty.load / loadDecor 同步查这张表 */
const bins = new Map<string, Uint8Array>()
const syntyLoader = (dir: string, name: string) => bins.get(dir + '/' + name) ?? null

export interface RenderStats {
  /** 上一帧引擎的绘制次数 / 三角形数 */
  drawCalls: number
  tris: number
  /** 各部分 */
  walls: number
  wallDraws: number
  wallVerts: number
  sceneDraws: number
  sceneVerts: number
  synty: number
  models: number
  fxDraws: number
  debrisDraws: number
  collapse: number
  materials: number
  rebuildMs: number
}

export class World implements GameWorld {
  readonly root: Node
  readonly camNode: Node
  readonly cam: Camera
  readonly walls = new Map<Wall, WallView>()
  readonly scene: SceneView
  readonly fx: FxView
  readonly models = new Set<ModelInst>()
  /** 拆除区光墙（每帧把「拆除区」字转向镜头） */
  readonly lightWalls = new Set<LightWallView>()
  collapse: CollapseView | null = null
  debris: DebrisView | null = null
  night = false
  /** 太阳（只用来出阴影图：方向跟着 look.ts，光照本身在 chailou.effect 里按表算） */
  readonly sunNode: Node
  readonly sun: DirectionalLight
  /** 发光件光晕（Builtin 管线里的自定义 pass，post.ts） */
  readonly post = new PostChain()
  /** 城市包取数据的函数由 World 自己挂（预览模式）；主循环接管后设 false，preload 不再覆盖它的 loader */
  ownLoader = true
  /** 上一帧墙网格重建花的毫秒 */
  rebuildMs = 0
  /** （爬塔 M3）句柄的绘制距离 / 投影（render-dist.ts） */
  readonly culler = new DrawDistanceCuller()
  private pose: CameraPose = { x: 0, y: 1.6, z: 0, pitch: 0, yaw: 0, roll: 0, fov: 72 }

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
    this.scene = new SceneView(this.root)
    this.fx = new FxView(this.root)
    this.sunNode = new Node('Sun')
    this.sunNode.setParent(this.root)
    this.sun = this.sunNode.addComponent(DirectionalLight)
    this.sun.shadowEnabled = false
    Synty.setLoader(syntyLoader)
    // 引擎的 HDR / 雾都关掉：色调映射、雾在 chailou.effect 里按原版算（雾色是线性 HDR 值、混在 ACES 之前）
    const sc = director.getScene() as Scene | null
    const sky = sc?.globals?.skybox
    if (sky) sky.useHDR = false
    const fog = sc?.globals?.fog
    if (fog) fog.enabled = false
    this.post.bind(this.cam.camera)
    onRenderResReady(() => { this.post.init(RenderRes.post); this.applyQuality(); refreshRenderers(this.root) })
    this.setQuality('high')
    this.setNight(false)
    void loadRenderRes()
  }

  // ---------------------------------------------------------------- 资源

  /** 预读城市包二进制（读好后 synty.load / loadDecor 能同步拿到）；顺便等 effect 和贴图集 */
  async preload(req: { bld?: string[]; decor?: string[]; proxy?: string[] }): Promise<void> {
    // 预览模式下 World 自己管城市包数据；主循环接管后（ownLoader = false）不再覆盖它的 loader
    if (this.ownLoader) Synty.setLoader(syntyLoader)
    const jobs: Promise<any>[] = [loadRenderRes()]
    for (const dir of ['bld', 'decor', 'proxy'] as const) {
      for (const n of new Set(req[dir] || [])) {
        const key = dir + '/' + n
        if (bins.has(key)) continue
        jobs.push(loadRes<BufferAsset>('synty/' + key, BufferAsset).then(a => { if (a) bins.set(key, new Uint8Array(a.buffer())) }))
      }
    }
    await Promise.all(jobs)
  }

  /** 这份二进制读过没有 */
  hasBin(dir: 'bld' | 'decor' | 'proxy', name: string): boolean {
    return bins.has(dir + '/' + name)
  }

  // ---------------------------------------------------------------- 相机、光照

  /** 摆相机（原版 ApplyCamera：位置 + Quaternion(pitch, yaw, roll) + fov） */
  setCamera(p: CameraPose) {
    const o = this.pose
    o.x = p.x; o.y = p.y; o.z = p.z; o.pitch = p.pitch; o.yaw = p.yaw; o.roll = p.roll; o.fov = p.fov
    this.camNode.setPosition(p.x, p.y, -p.z)
    this.camNode.setRotation(urhoQuat(p.pitch, p.yaw, p.roll))
    this.cam.fov = p.fov
  }

  /**
   * 原版 applyLighting(isNight)：白天 / 夜班换太阳、环境光、雾、头灯（look.ts 的 LOOK_DAY / LOOK_NIGHT）。
   * 只改材质参数，不重建网格；不受光 / 发光的东西不受影响（原来整体乘色调会把火球、闪灯也压暗）。
   */
  setNight(night: boolean) {
    this.night = night
    this.applyLook(night ? LOOK_NIGHT : LOOK_DAY)
  }

  /** 换一套光照参数（预览调参、手机校色用；立刻生效） */
  applyLook(look: Look) {
    applyLook(look)
    this.applyClear()
    // 阴影图方向 = 太阳光线前进方向（DirectionalLight 照向节点的 -Z）
    const s = sunFromUrhoDir(look.sunDirUrho)
    this.sunNode.forward = new Vec3(-s[0], -s[1], -s[2])
  }

  get look(): Look { return currentLook() }

  private applyClear() {
    const c = clearColorOf(currentLook())
    this.cam.clearColor = new Color(Math.round(c[0] * 255), Math.round(c[1] * 255), Math.round(c[2] * 255), 255)
    // 光晕合成时手持模型以外的地方按天色亮度算（post.ts）
    this.post.pass.skyLum = 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]
  }

  /**
   * 画质 ≈ Prefs.ApplyQuality（look.ts QUALITY）：高 = 逐像素 PBR + 2 级级联阴影（每级 512）；
   * 中 = 逐像素 PBR + 阴影图减半（1 级 30 米）；低 = 逐顶点光照、无阴影。三档都前向直接上屏（不离屏、画布自带抗锯齿）；
   * 高 / 中开发光件光晕（QUALITY.glow，画面里有亮着的发光件才多那几个 pass，post.ts）。
   * 只换材质 define、阴影和光晕开关，不重建网格。
   */
  quality: QualityName = 'high'
  private appliedKey = ''
  setQuality(q: QualityName) {
    this.quality = q
    this.applyQuality()
  }

  /** 生效（同一档、后处理材质也没变就不重来：偏好每改一项都会走 Prefs.onApply，调音量不该让管线重建缓冲） */
  private applyQuality() {
    const key = this.quality + '|' + (this.post.pass.material ? 1 : 0)
    if (key === this.appliedKey) return
    this.appliedKey = key
    const t = QUALITY[this.quality] || QUALITY.high
    if (setRenderMode(t.lit, t.shadows ? Math.max(1, t.shadowDistance) : 0)) refreshRenderers(this.root)
    const scene = director.getScene() as Scene | null
    const sh = scene?.globals?.shadows
    if (sh) {
      sh.enabled = t.shadows
      sh.type = renderer.scene.ShadowType.ShadowMap
      sh.shadowMapSize = t.shadowMapSize
    }
    const L = this.sun as any
    L.shadowEnabled = t.shadows
    L.shadowPcf = t.pcf
    L.shadowDistance = Math.max(1, t.shadowDistance)
    L.shadowInvisibleOcclusionRange = Math.max(1, t.shadowOccluderRange)
    L.shadowFixedArea = false
    L.csmLevel = t.cascades
    L.csmLayerLambda = t.cascadeLambda
    L.shadowSaturation = 1
    L.shadowBias = 0.0005
    L.shadowNormalBias = 0.02
    this.post.configure(t.glow && !!this.post.pass.material)
    this.applyClear()
    // Builtin 管线只在窗口尺寸变化时读阴影开关 / 阴影图大小、建离屏缓冲：换画质后让它重读
    try { rendering?.forceResizeAllWindows() } catch { /* 管线还没起来：第一帧会自己读 */ }
  }

  /** 世界点 → 屏幕 CSS 像素（左上角原点）；在相机背后返回 null */

  worldToScreen(x: number, y: number, z: number): { x: number; y: number } | null {
    const canvas = game.canvas as HTMLCanvasElement | null
    if (!canvas) return null
    const rect = canvas.getBoundingClientRect()
    const aspect = canvas.width / Math.max(1, canvas.height)
    // 原版 Hud.Project：相机前方不到 0.2 米的不画（贴着镜头的飘字 / 标签会被放得很大）
    const s = projectToScreen(this.pose, aspect, x, y, z, Math.max(0.2, this.cam.near))
    if (!s) return null
    return { x: rect.left + s.x * rect.width, y: rect.top + s.y * rect.height }
  }

  // ---------------------------------------------------------------- 格子楼

  attachSystems(collapse: CollapseSystem, debris: DebrisSystem) {
    this.collapse = new CollapseView(this.root, collapse)
    this.debris = new DebrisView(this.root, debris)
  }

  /** opts.deferMesh：先不建网格（按栋激活分帧建楼，网格由 applyChunk 一块块送来） */
  addWall(w: Wall, opts?: { deferMesh?: boolean }): WallView {
    let v = this.walls.get(w)
    if (!v) {
      v = new WallView(this.root, w, !opts?.deferMesh)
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

  /** 显示 / 隐藏（District 分帧建楼时先藏着建，建好再显示；藏着的楼 sync 不重建，留给 District 一块一块交） */
  setWallVisible(w: Wall, on: boolean) {
    let v = this.walls.get(w)
    if (!v) {
      if (on) { this.addWall(w); return }
      v = new WallView(this.root, w, false)
      this.walls.set(w, v)
    }
    v.setVisible(on)
  }

  rebuildWall(w: Wall) {
    const v = this.walls.get(w)
    if (v) v.rebuildAll()
    else this.addWall(w)
  }

  /** （加的）District 的 applyChunk：外面已经建好的一块网格直接换上（还没有这栋的显示就先建个空的） */
  applyChunk(w: Wall, mesh: ChunkMesh) {
    let v = this.walls.get(w)
    if (!v) {
      v = new WallView(this.root, w, false)
      this.walls.set(w, v)
    }
    v.applyChunks([mesh])
  }

  /** 按栋激活冻结：把这栋当前的显示留成静态外观（之后 setVisible / remove），格子墙本身从表里拿掉 */
  freezeWall(w: Wall): Handle {
    let v = this.walls.get(w)
    if (!v) v = this.addWall(w)
    // 冻结前把还没画的脏块画上
    v.sync()
    this.walls.delete(w)
    const view = v
    const h: NodeHandle = { kind: 'frozen', node: v.node, group: 'frozen', dispose: () => view.destroy() }
    this.scene.adopt(h)
    return h
  }

  // ---------------------------------------------------------------- 场景清单、城市包

  loadScene(spec: SceneSpec, tag: string): SceneBuildStats {
    return this.scene.loadScene(spec, tag)
  }

  unloadScene(tag: string) {
    this.scene.unloadScene(tag)
  }

  placeSynty(p: SyntyPlace): Handle {
    return this.scene.placeSynty(p)
  }

  placeMesh(mesh: MeshData, origin: { x: number; y: number; z: number }, textured: boolean, group?: string): Handle {
    return this.scene.placeMesh(mesh, origin, textured, group)
  }

  /** （加的）整组显示 / 隐藏：placeSynty / placeMesh 的 group，和清单里同名的 group */
  setGroupVisible(group: string, on: boolean) {
    this.scene.setGroupVisible(group, on)
  }

  /** （加的）删掉一组 placeSynty / placeMesh 摆的东西（换单时清街边道具、室内家具） */
  removeGroup(group: string) {
    this.scene.removeGroup(group)
  }

  // ---------------------------------------------------------------- 程序模型

  addModel(node: ModelNode, parent: 'world' | 'camera' = 'world'): Handle {
    // 第一人称手持模型（挂镜头）不投影（原版同）
    const m = new ModelInst(parent === 'camera' ? this.camNode : this.root, node, parent !== 'camera', parent === 'camera')
    this.models.add(m)
    return m
  }

  updateModel(h: Handle, node: ModelNode) {
    if (h instanceof ModelInst) h.update(node)
  }

  placeModel(h: Handle, pos: [number, number, number], quat?: [number, number, number, number] | null, scale?: [number, number, number] | null) {
    if (h instanceof ModelInst) { h.placeAt(pos, quat, scale); return }
    const nh = h as NodeHandle
    if (!nh || !nh.node) return
    nh.node.setPosition(pos[0], pos[1], -pos[2])
    if (quat) nh.node.setRotation(quat[1] * -1, quat[2] * -1, quat[3], quat[0])
    if (scale) nh.node.setScale(scale[0], scale[1], scale[2])
  }

  setVisible(h: Handle, on: boolean) {
    if (!h) return
    if (h instanceof ModelInst) { h.setVisible(on); return }
    if (h.node) h.node.active = on
  }

  remove(h: Handle) {
    if (!h) return
    if (h instanceof ModelInst) { h.destroy(); this.models.delete(h); return }
    this.scene.remove(h as NodeHandle)
  }

  /** 一次性的程序网格（≈ CustomGeometry，比如警示条）：世界坐标，按混合方式合成几份 */
  addBuiltMesh(mesh: BuiltMesh, group = 'builtmesh'): Handle {
    const n = new Node('built')
    const owned: Mesh[] = []
    for (const g of flattenModel({ name: 'built', position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1], mesh, children: [] })) {
      const m = meshFromMerged(g.geo)
      owned.push(m)
      const c = new Node(g.blend)
      c.setParent(n)
      const r = c.addComponent(MeshRenderer)
      r.mesh = m
      r.material = getMaterial(g.blend)
      setShadowFlags(r, false, g.blend !== 'add')
    }
    const h: NodeHandle = { kind: 'builtmesh', node: n, group, owned }
    this.scene.adopt(h)
    return h
  }

  /** （加的）垫底的大地面（Boot 用；原来是引擎的纯色不受光材质，现在和别的东西一样受光、收影）：size 米见方、顶面在 y */
  addGround(r: number, g: number, b: number, size: number, y: number): Handle {
    const set = new BuilderSet()
    set.add('g', false, primGeo('Box'), xform(0, y - 0.05, 0, null, size, 0.1, size), fromSceneMat({ kind: 'color', r, g, b, rough: 1, metal: 0 }))
    const n = new Node('Ground')
    const owned: Mesh[] = []
    for (const { geo } of set.finish()) {
      const m = meshFromMerged(geo)
      owned.push(m)
      const c = new Node('m')
      c.setParent(n)
      const mr = c.addComponent(MeshRenderer)
      mr.mesh = m
      mr.material = getMaterial('opaque')
      setShadowFlags(mr, false, true)
    }
    const h: NodeHandle = { kind: 'builtmesh', node: n, group: 'ground', owned }
    this.scene.adopt(h)
    return h
  }

  /**
   * （加的，同步原版 bf6a7dc LightWall.Build 建节点）拆除区光墙：墙（9 段半透明自发光网格）+「拆除区」字（画布贴图面片，
   * 每帧在 sync 里绕竖轴转向镜头），见 LightWallView.ts。返回一个句柄管整圈：setVisible / remove /
   * setGroupVisible(group) / removeGroup(group) 都有效；remove 时释放墙的网格。
   */
  addLightWall(w: LightWallGeom, group = 'lightwall'): Handle {
    const v = new LightWallView(this.root, w)
    this.lightWalls.add(v)
    const h: NodeHandle = {
      kind: 'lightwall', node: v.node, group,
      dispose: () => { this.lightWalls.delete(v); v.destroy() },
    }
    this.scene.adopt(h)
    v.face(this.pose.x, this.pose.z)
    return h
  }

  /** （加的）不动的程序模型整棵摊平成静态网格（场地标记、街道方块这类，比 addModel 省绘制次数） */
  addStaticModel(node: ModelNode, group = 'static'): Handle {
    const n = new Node('static_' + node.name)
    const owned: Mesh[] = []
    for (const g of flattenModel(node)) {
      const m = meshFromMerged(g.geo)
      owned.push(m)
      const c = new Node(g.blend)
      c.setParent(n)
      const r = c.addComponent(MeshRenderer)
      r.mesh = m
      r.material = getMaterial(g.blend)
      // 不动的程序模型（场地标记、街道方块）：不透明的投影（原版 Mat.Part 默认 castShadows = true）
      setShadowFlags(r, g.blend === 'opaque', g.blend !== 'add')
    }
    const h: NodeHandle = { kind: 'builtmesh', node: n, group, owned }
    this.scene.adopt(h)
    return h
  }

  /** （爬塔 M2 加）爬塔武器模型的几何：读 Cocos 导入的 .glb（assets/resources/weapons），按槽给、已换回原版坐标（weapon-mesh.ts） */
  loadWeaponMesh(id: string): Promise<WeaponMeshData | null> {
    return loadWeaponMesh(id)
  }

  /**
   * （爬塔 M3 加，原版 StaticModel.castShadows / drawDistance）placeSynty / placeMesh / freezeWall 的句柄：投不投影、离镜头多远不画（0 = 不限）。
   * 开关的是句柄节点下的渲染器（不碰 node.active，setVisible 照旧），见 render-dist.ts
   */
  setRenderDistance(h: Handle, castShadows: boolean, drawDistance: number) {
    const nh = h as NodeHandle
    if (!nh || !nh.node || !nh.node.isValid) return
    this.culler.set(nh.node, castShadows, drawDistance)
  }

  /**
   * （爬塔 M3 加，原版 Wall:SetRenderDistances）格子楼投不投影（之后新建的分块也按这个）。绘制距离不管：
   * 活着的格子楼都在按栋激活的 25 米半径附近（原版 165 / 195 米远在雾外），冻结后的外观由 setRenderDistance 管
   */
  setWallRender(w: Wall, castShadows: boolean, _drawDistance: number) {
    const v = this.walls.get(w)
    if (v) v.setCastShadows(castShadows)
  }

  // ---------------------------------------------------------------- 特效

  drawFx(layer: string, list: readonly FxInst[]) {
    this.fx.set(layer, list)
  }

  private fxDebugSaved: { look: Look; addPow: number; addDim: number } | null = null
  /**
   * （校色工具用，tools/browser/fxcolor-shots.mjs；游戏里不调）：
   *   'raw' 叠加按「线性 HDR × 0.75 / 8」直接相加、别的东西（曝光 0）和天都画黑 → 截下来算原版公式的逐像素参照（tools/lookcal/addref.mjs）；
   *   'old' 叠加换回 port/fxcolor 前的 screen 近似（addPow 0.65、addDim 0），同一帧前后对比；
   *   'refl' 受光材质输出世界反射方向（高 / 中画质，按原版环境图推算金属面颜色用）；'off' 复原。
   */
  fxDebug(mode: 'off' | 'raw' | 'old' | 'refl') {
    if (!this.fxDebugSaved) this.fxDebugSaved = { look: cloneLook(currentLook()), addPow: BLEND.addPow, addDim: BLEND.addDim }
    const s = this.fxDebugSaved
    BLEND.addPow = mode === 'old' ? 0.65 : s.addPow
    BLEND.addDim = mode === 'old' ? 0 : s.addDim
    if (setRenderDebug(mode === 'raw' || mode === 'refl' ? mode : 'off')) refreshRenderers(this.root)
    this.applyLook(mode === 'raw' || mode === 'refl' ? { ...cloneLook(s.look), exposure: 0 } : s.look)
    // 叠加原始值 / 反射方向截图不能带光晕
    this.post.pass.suspended = mode === 'raw' || mode === 'refl'
    if (mode === 'off') this.fxDebugSaved = null
  }

  /** （校色 / 对比用）手持模型的金属高光也进光晕（look.ts GLOW.weaponMetal，默认关） */
  glowWeaponMetal(on: boolean) {
    if (setGlowWeaponMetal(on)) refreshRenderers(this.root)
  }

  /** 光晕统计（性能面板 / 测试）：开没开、缓冲格式（RGBA16F / RGBA8）、发光件图和各级尺寸、画过 / 跳过的帧、上一帧亮着的发光件、登记了几个 */
  glowStats() {
    const p = this.post.pass
    const format = p.format === gfx.Format.RGBA16F ? 'RGBA16F' : p.format === gfx.Format.RGBA8 ? 'RGBA8' : String(p.format)
    return { enabled: p.enabled && !!p.material, format, ...p.sizes(), frames: p.frames, skipped: p.skipped, visible: p.visible, emitters: glowEmitterCount() }
  }

  /** （校色 / 对比用）改了 GLOW.levelPx 以后重建光晕缓冲 */
  glowResize() {
    try { rendering?.forceResizeAllWindows() } catch { /* 管线还没起来 */ }
  }

  /** 叠加 / 半透明近似的系数（look.ts BLEND；校色工具临时改了以后 applyLook(look) 生效） */
  get blend() { return BLEND }

  /** 发光件光晕参数（look.ts GLOW；校色工具临时改 gain / levels 下一帧就生效，threshold / store / bgRef 要 applyLook(look) 推进材质） */
  get glow() { return GLOW }

  // ---------------------------------------------------------------- 每帧

  /** 每帧：重建脏墙块、摆塌落整块、合并碎渣、合并特效、光墙的字转向镜头 */
  sync(_dt?: number) {
    const t0 = performance.now()
    for (const [, v] of this.walls) if (v.node.active) v.sync()
    this.rebuildMs = performance.now() - t0
    this.collapse?.sync()
    this.debris?.sync(this.pose)
    this.fx.sync(this.pose)
    for (const v of this.lightWalls) v.face(this.pose.x, this.pose.z)
    this.culler.sync(this.camNode.worldPosition)
  }

  /** 性能统计（预览面板 / 汇报用） */
  stats(): RenderStats {
    const dev: any = director.root?.device
    let wallDraws = 0, wallVerts = 0
    for (const [, v] of this.walls) { const s = v.stats(); wallDraws += s.draws; wallVerts += s.verts }
    const sc = this.scene.stats()
    const fx = this.fx.stats()
    const db = this.debris?.stats()
    return {
      drawCalls: dev?.numDrawCalls ?? 0, tris: dev?.numTris ?? 0,
      walls: this.walls.size, wallDraws, wallVerts,
      sceneDraws: sc.draws, sceneVerts: sc.verts, synty: sc.synty,
      models: this.models.size, fxDraws: fx.draws, debrisDraws: db?.draws ?? 0,
      collapse: this.collapse?.count ?? 0, materials: materialCount(), rebuildMs: this.rebuildMs,
    }
  }
}
