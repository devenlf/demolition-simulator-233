// 主循环（Game.ts，≈ 原版 main.lua，纯逻辑）和渲染层（render/World.ts，Cocos）之间的约定。
// 主循环只通过这个接口摆东西；render/World.ts 实现它；tools/ 里的 NullWorld 实现一份空的，主循环可以在 node 里整局跑。
//
// 坐标一律是原版坐标（UrhoX 左手系：x 右、y 上、z 前，角度用度）；换算到 Cocos 是渲染层的事（render/coords.ts：z 取反）。
// 材质参数：game/mat.ts 的 MatSpec（格子 / 碎渣）、game/art/mat-spec.ts 的 MatSpec（程序模型）、game/scene-spec.ts 的 MatSpec
// （场景清单），三种都按各自的 key / 字段缓存成 Cocos 材质。
//
// 不够用就在这里加方法（写清楚原版出处），两边同步。
import type { Wall, ChunkMesh } from './game/wall'
import type { CameraPose } from './game/player'
import type { SceneSpec } from './game/scene-spec'
import type { ModelNode, BuiltMesh } from './game/art/meshkit'
import type { FxInst } from './game/art/fx-common'
import type { MeshData } from './game/geom'

/** 渲染层对象的句柄（主循环只拿着、传回来，不看里面） */
export type Handle = { readonly __handle: true } | any

/** 城市包模型的摆放（≈ Synty.PlaceDecor / PlaceProxy / Interior 家具 / Props 道具：StaticModel + 贴图集） */
export interface SyntyPlace {
  /** 'decor' 装饰（楼、树、家具、道具）/ 'proxy' 整栋代理（变体） */
  kind: 'decor' | 'proxy'
  model: string
  /** 第几块碎片（道具碎片；不给 = 整个模型） */
  piece?: number | null
  x: number
  y: number
  z: number
  yaw: number
  scale: number
  /** 代理的变体（转向在 yaw 里已算好时只给 mirror / pal） */
  mirror?: boolean
  pal?: number
  castShadows?: boolean
  /** 分组（同组一起删 / 隐藏）：'street' 'site' 'level' 'props' 'interior' …… */
  group?: string
}

export interface GameWorld {
  // ---------------------------------------------------------------- 资源
  /** 预读城市包二进制（建楼 / 摆装饰之前；读好后 synty.load / loadDecor 能同步拿到） */
  preload(req: { bld?: string[]; decor?: string[]; proxy?: string[] }): Promise<void>

  // ---------------------------------------------------------------- 相机、光照
  /** 原版 ApplyCamera：位置 + Quaternion(pitch, yaw, roll) + fov */
  setCamera(p: CameraPose): void
  /** 原版 applyLighting(isNight)：雾色 / 雾距 / 环境光、太阳；夜班开头灯 */
  setNight(night: boolean): void
  /** 世界点 → 屏幕 CSS 像素（左上角原点）；在相机背后返回 null（飘字、场景标签用） */
  worldToScreen(x: number, y: number, z: number): { x: number; y: number } | null

  // ---------------------------------------------------------------- 格子楼（game/wall.ts）
  /** 建一栋的显示（整栋网格）；之后每帧 sync() 里自动重建脏块 */
  addWall(w: Wall): void
  removeWall(w: Wall): void
  setWallVisible(w: Wall, on: boolean): void
  /** 整栋重建（重砌、读档复原之后） */
  rebuildWall(w: Wall): void
  /** 按栋激活冻结：格子数据要扔了，把当前显示留成静态外观；返回外观句柄（之后 setVisible / remove） */
  freezeWall(w: Wall): Handle

  // ---------------------------------------------------------------- 场景清单（街道 / 大地块 / 训练场 / 警示条 / 场地标记）
  /** 按清单建节点（parts / batches / decor / proxies；colliders 主循环自己加给 Player）；tag 用来整批删 */
  loadScene(spec: SceneSpec, tag: string): void
  unloadScene(tag: string): void
  /** 摆一个城市包模型（装饰、代理、家具、街边道具、道具碎片）；返回句柄 */
  placeSynty(p: SyntyPlace): Handle
  /** 生成楼的整栋代理（≈ Gen.SkinModel：外壳网格放在 origin） */
  placeMesh(mesh: MeshData, origin: { x: number; y: number; z: number }, textured: boolean, group?: string): Handle

  // ---------------------------------------------------------------- 程序模型（game/art：工具、粉碎机、箱子、炸药、气泡……）
  /**
   * 按节点树建模型；parent = 'camera' 挂在相机下（第一人称手持工具），否则在世界里。
   * 节点树之后由逻辑原地改（poseViewModel、poseCrateFx、粉碎机动画……），每帧调 updateModel 同步变换。
   */
  addModel(node: ModelNode, parent?: 'world' | 'camera'): Handle
  updateModel(h: Handle, node: ModelNode): void
  /** 摆整个模型的世界位置 / 旋转（四元数 w,x,y,z，原版数值）/ 缩放（不给保持） */
  placeModel(h: Handle, pos: [number, number, number], quat?: [number, number, number, number] | null, scale?: [number, number, number] | null): void
  setVisible(h: Handle, on: boolean): void
  remove(h: Handle): void
  /** 一次性的程序网格（≈ CustomGeometry，比如警示条） */
  addBuiltMesh(mesh: BuiltMesh, group?: string): Handle

  // ---------------------------------------------------------------- 特效实例（吸渣旋风、激励武器、火球……每帧给全量列表）
  /** layer：同一层每帧整体替换（'vacuum' 'adfx' 'blast' 'crates' ……） */
  drawFx(layer: string, list: readonly FxInst[]): void

  // ---------------------------------------------------------------- 每帧
  /** 主循环每帧最后调：重建脏墙块、摆塌落整块、合并碎渣、同步特效 */
  sync(dt: number): void

  // ---------------------------------------------------------------- 渲染层加的（可选；NullWorld 不实现也行，调之前判断一下）
  /**
   * 按栋激活分帧建楼：District 每建好一块（wall.buildChunk 的返回）交过来（≈ 原版 District.lua 的建楼协程里逐块 Wall:BuildChunk）。
   * 还没有这栋的显示会先建一个空的；setWallVisible(w, false) 期间 sync 不替它重建脏块，建好再 setWallVisible(w, true)。
   * 现成的 DistrictHost 见 render/district-host.ts 的 makeDistrictHost(world)。
   */
  applyChunk?(w: Wall, mesh: ChunkMesh): void
  /** 整组显示 / 隐藏：placeSynty / placeMesh / addBuiltMesh 的 group，加上场景清单里同名的 group（≈ 原版对父节点 SetEnabled） */
  setGroupVisible?(group: string, on: boolean): void
  /** 删掉一组 placeSynty / placeMesh 摆的东西（≈ 原版 Props.Clear / Interior.Reset 删掉 root 下的全部子节点） */
  removeGroup?(group: string): void
  /** 不会再动的程序模型整棵摊平成静态网格（场地标记、街道方块：比 addModel 省绘制次数）；返回句柄（setVisible / remove） */
  addStaticModel?(node: ModelNode, group?: string): Handle
}
