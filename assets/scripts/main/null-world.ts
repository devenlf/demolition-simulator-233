// 空的渲染层（实现 world-api.ts 的 GameWorld，不 import 'cc'）：主循环在 node 里整局跑（tools/tests/game-*.test.mjs）。
// 每个方法只记一笔（calls 计数、当前挂着的句柄），worldToScreen 用最近一次 setCamera 的位姿做简单透视投影，
// 这样飘字 / 场景标签的投影逻辑在 node 里也能测。opts.buildMeshes = true 时 sync 里像真渲染层一样重建脏块（量逻辑 + 网格耗时）。
import type { GameWorld, Handle, SyntyPlace } from '../world-api'
import type { Wall, ChunkMesh } from '../game/wall'
import type { CameraPose } from '../game/player'
import type { SceneSpec } from '../game/scene-spec'
import type { ModelNode, BuiltMesh } from '../game/art/meshkit'
import type { FxInst } from '../game/art/fx-common'
import type { MeshData } from '../game/geom'
import type { LightWallGeom } from '../game/light-wall'
import type { WeaponMeshData } from '../game/art/tower-weapon-model'

export interface NullHandle {
  readonly __handle: true
  id: number
  kind: string
  visible: boolean
  removed: boolean
  info?: unknown
  pos?: [number, number, number]
  /** （爬塔 M3）setRenderDistance 设的投影 / 绘制距离 */
  render?: { castShadows: boolean; drawDistance: number }
}

export class NullWorld implements GameWorld {
  /** 每个方法调了几次 */
  readonly calls: Record<string, number> = {}
  readonly walls = new Set<Wall>()
  readonly hiddenWalls = new Set<Wall>()
  readonly scenes = new Map<string, SceneSpec>()
  readonly handles = new Map<number, NullHandle>()
  readonly fx = new Map<string, number>()
  camera: CameraPose = { x: 0, y: 1.6, z: 0, pitch: 0, yaw: 0, roll: 0, fov: 72 }
  night = false
  quality: 'low' | 'mid' | 'high' = 'high'
  /** 视口（CSS 像素） */
  width = 1280
  height = 590
  /** 上一次 sync 重建网格花的毫秒（buildMeshes 时） */
  meshMs = 0
  private seq = 0

  /** 每层 drawFx 最近一次的实例峰值（测试看特效上限） */
  readonly fxPeak = new Map<string, number>()

  /**
   * opts.weaponMesh：爬塔武器模型几何（测试里用 tools/tests 解析好的 .glb 塞进来；不给 = 读不到，主循环借大锤的模型）
   */
  constructor(private opts: { buildMeshes?: boolean; weaponMesh?: (id: string) => WeaponMeshData | null } = {}) {}

  /** （爬塔 M2）武器模型：记一笔，按 opts.weaponMesh 给 */
  async loadWeaponMesh(id: string): Promise<WeaponMeshData | null> {
    this.note('loadWeaponMesh')
    return this.opts.weaponMesh ? this.opts.weaponMesh(id) : null
  }

  /**
   * （爬塔 M3）句柄的投影 / 绘制距离：记一笔，存在句柄的 render 上（测试看代理 / 道具 / 冻结外观设对没有）
   */
  setRenderDistance(h: Handle, castShadows: boolean, drawDistance: number): void {
    this.note('setRenderDistance')
    const nh = h as NullHandle
    if (nh) nh.render = { castShadows, drawDistance }
  }
  /** （爬塔 M3）格子楼的投影 / 绘制距离：记一笔，按墙存（测试看本层 / 别的地块；WeakMap：不拖住已经扔掉的墙） */
  readonly wallRender = new WeakMap<Wall, { castShadows: boolean; drawDistance: number }>()
  setWallRender(w: Wall, castShadows: boolean, drawDistance: number): void {
    this.note('setWallRender')
    this.wallRender.set(w, { castShadows, drawDistance })
  }

  private note(name: string) { this.calls[name] = (this.calls[name] || 0) + 1 }
  private handle(kind: string, info?: unknown): NullHandle {
    const h: NullHandle = { __handle: true, id: ++this.seq, kind, visible: true, removed: false, info }
    this.handles.set(h.id, h)
    return h
  }
  /** 还挂着的某类句柄个数（测试用） */
  count(kind: string): number {
    let n = 0
    for (const h of this.handles.values()) if (h.kind === kind && !h.removed) n++
    return n
  }

  async preload(_req: { bld?: string[]; decor?: string[]; proxy?: string[] }): Promise<void> { this.note('preload') }

  setCamera(p: CameraPose): void {
    this.note('setCamera')
    this.camera = { ...p }
  }
  setNight(night: boolean): void { this.note('setNight'); this.night = night }
  setQuality(q: 'low' | 'mid' | 'high'): void { this.note('setQuality'); this.quality = q }

  /** 简单透视：相机朝向 = Quaternion(pitch, yaw, roll) * FORWARD（不管 roll） */
  worldToScreen(x: number, y: number, z: number): { x: number; y: number } | null {
    const c = this.camera
    const p = c.pitch * Math.PI / 180, yw = c.yaw * Math.PI / 180
    const fx = Math.sin(yw) * Math.cos(p), fy = -Math.sin(p), fz = Math.cos(yw) * Math.cos(p)
    const rx = Math.cos(yw), rz = -Math.sin(yw)
    // 上 = 前 × 右（左手系；右向量 y 分量为 0）
    const ux = fy * rz, uy = fz * rx - fx * rz, uz = -fy * rx
    const dx = x - c.x, dy = y - c.y, dz = z - c.z
    const depth = dx * fx + dy * fy + dz * fz
    if (depth <= 0.05) return null
    const sx = dx * rx + dz * rz
    const sy = dx * ux + dy * uy + dz * uz
    const f = (this.height * 0.5) / Math.tan((c.fov * Math.PI / 180) * 0.5)
    return { x: this.width * 0.5 + (sx / depth) * f, y: this.height * 0.5 - (sy / depth) * f }
  }

  addWall(w: Wall, opts?: { deferMesh?: boolean }): void {
    this.note('addWall')
    this.walls.add(w)
    if (!opts?.deferMesh && this.opts.buildMeshes) w.buildAll()
  }
  applyChunk(_w: Wall, _mesh: ChunkMesh): void { this.note('applyChunk') }
  removeWall(w: Wall): void { this.note('removeWall'); this.walls.delete(w); this.hiddenWalls.delete(w) }
  setWallVisible(w: Wall, on: boolean): void {
    this.note('setWallVisible')
    if (on) this.hiddenWalls.delete(w); else this.hiddenWalls.add(w)
  }
  rebuildWall(w: Wall): void {
    this.note('rebuildWall')
    if (this.opts.buildMeshes) w.buildAll()
  }
  freezeWall(w: Wall): Handle {
    this.note('freezeWall')
    this.walls.delete(w)
    return this.handle('frozen', w.name)
  }

  loadScene(spec: SceneSpec, tag: string): void {
    this.note('loadScene')
    this.scenes.set(tag, spec)
  }
  unloadScene(tag: string): void { this.note('unloadScene'); this.scenes.delete(tag) }
  placeSynty(p: SyntyPlace): Handle {
    this.note('placeSynty')
    const h = this.handle('synty:' + p.kind, p.model)
    h.pos = [p.x, p.y, p.z]
    return h
  }
  placeMesh(_mesh: MeshData, origin: { x: number; y: number; z: number }, _textured: boolean, _group?: string): Handle {
    this.note('placeMesh')
    const h = this.handle('mesh')
    h.pos = [origin.x, origin.y, origin.z]
    return h
  }

  addModel(node: ModelNode, parent?: 'world' | 'camera'): Handle {
    this.note('addModel')
    return this.handle('model:' + (parent ?? 'world'), node.name)
  }
  updateModel(_h: Handle, _node: ModelNode): void { this.note('updateModel') }
  placeModel(h: Handle, pos: [number, number, number]): void {
    this.note('placeModel')
    const nh = h as NullHandle
    if (nh) nh.pos = [pos[0], pos[1], pos[2]]
  }
  /** setGroupVisible 藏起来的分组（测试看黄线等） */
  readonly hiddenGroups = new Set<string>()
  setGroupVisible(group: string, on: boolean): void {
    this.note('setGroupVisible')
    if (on) this.hiddenGroups.delete(group); else this.hiddenGroups.add(group)
  }

  setVisible(h: Handle, on: boolean): void {
    this.note('setVisible')
    const nh = h as NullHandle
    if (nh) nh.visible = on
  }
  remove(h: Handle): void {
    this.note('remove')
    const nh = h as NullHandle
    if (nh && this.handles.has(nh.id)) {
      nh.removed = true
      this.handles.delete(nh.id)
    }
  }
  addBuiltMesh(_mesh: BuiltMesh, _group?: string): Handle {
    this.note('addBuiltMesh')
    return this.handle('builtMesh')
  }
  /** 拆除区光墙：info 记归属、段数、字数、矩形（测试看） */
  addLightWall(w: LightWallGeom, _group?: string): Handle {
    this.note('addLightWall')
    return this.handle('lightWall', { owner: w.owner, edges: w.edges.length, texts: w.texts.length, rect: w.rect })
  }

  drawFx(layer: string, list: readonly FxInst[]): void {
    this.note('drawFx')
    let n = 0
    for (const i of list) if (i.visible) n++
    this.fx.set(layer, n)
    if (n > (this.fxPeak.get(layer) ?? 0)) this.fxPeak.set(layer, n)
  }

  sync(_dt: number): void {
    this.note('sync')
    if (!this.opts.buildMeshes) return
    const t0 = now()
    for (const w of this.walls) w.rebuildDirty()
    this.meshMs = now() - t0
  }
}

function now(): number {
  return typeof performance !== 'undefined' ? performance.now() : Date.now()
}
