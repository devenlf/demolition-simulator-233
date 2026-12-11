// 拆楼模拟器 233 版入口（Cocos 组件，挂在 Main.scene 的 Game 节点上）。
// 现在是渲染样机：一面 64×40×2 的格子墙，按住鼠标 / 手指连续打洞，测分块网格重建和帧率（PLAN P2 的性能基线）。
// 之后换成正式的主循环（≈ 原版 main.lua）。
import {
  _decorator, Camera, Color, Component, Material, MeshRenderer, Node, ResolutionPolicy, Vec3, director, game, input,
  Input, EventTouch, EventMouse, primitives, screen, utils, view, gfx,
} from 'cc'

const CELL = 0.25
const NX = 64, NY = 40, NZ = 2
const CHUNK = 16

/** 一个分块的动态网格（顶点色、不受光；明暗按面朝向烘进顶点色） */
class ChunkMesh {
  readonly node: Node
  private readonly renderer: MeshRenderer
  private mesh: any = null
  constructor(parent: Node, mat: Material, readonly cx: number, readonly cy: number, readonly cz: number) {
    this.node = new Node(`chunk_${cx}_${cy}_${cz}`)
    this.node.setParent(parent)
    this.renderer = this.node.addComponent(MeshRenderer)
    this.renderer.material = mat
  }
  update(pos: number[], col: number[], idx: number[]) {
    if (!idx.length) { this.renderer.enabled = false; return }
    this.renderer.enabled = true
    const geo = { positions: new Float32Array(pos), colors: new Float32Array(col), indices32: new Uint32Array(idx),
      minPos: { x: 0, y: 0, z: 0 }, maxPos: { x: NX * CELL, y: NY * CELL, z: NZ * CELL } }
    if (!this.mesh) {
      this.mesh = utils.MeshUtils.createDynamicMesh(0, geo as any, undefined, {
        maxSubMeshes: 1, maxSubMeshVertices: CHUNK * CHUNK * CHUNK * 24, maxSubMeshIndices: CHUNK * CHUNK * CHUNK * 36,
      })
      this.renderer.mesh = this.mesh
    } else {
      this.mesh.updateSubMesh(0, geo)
    }
  }
}

@_decorator.ccclass('ChailouGame')
export class Boot extends Component {
  private grid = new Uint8Array(NX * NY * NZ)
  private chunks: ChunkMesh[] = []
  private dirty = new Set<number>()
  private cam!: Camera
  private firing = false
  private fpsEl: HTMLDivElement | null = null
  private frames = 0
  private acc = 0
  private rebuildMs = 0
  private aimX = 0.5
  private aimY = 0.5

  start() {
    view.setDesignResolutionSize(1280, 590, ResolutionPolicy.SHOW_ALL)
    const camNode = new Node('Camera')
    camNode.setParent(this.node)
    this.cam = camNode.addComponent(Camera)
    this.cam.fov = 72
    this.cam.near = 0.05
    this.cam.far = 300
    this.cam.clearFlags = Camera.ClearFlag.SOLID_COLOR
    this.cam.clearColor = new Color(168, 204, 242, 255)
    camNode.setPosition(NX * CELL / 2, 1.6, -7)
    camNode.lookAt(new Vec3(NX * CELL / 2, 4, 0))

    const mat = new Material()
    mat.initialize({ effectName: 'builtin-unlit', defines: { USE_VERTEX_COLOR: true } })
    const ground = new Node('Ground')
    ground.setParent(this.node)
    const gr = ground.addComponent(MeshRenderer)
    gr.mesh = utils.MeshUtils.createMesh(primitives.box({ width: 60, height: 0.1, length: 60 }))
    const gm = new Material()
    gm.initialize({ effectName: 'builtin-unlit' })
    gm.setProperty('mainColor', new Color(118, 128, 96, 255))
    gr.material = gm
    ground.setPosition(NX * CELL / 2, -0.05, 0)

    this.grid.fill(1)
    for (let cz = 0; cz < Math.ceil(NZ / CHUNK); cz++)
      for (let cy = 0; cy < Math.ceil(NY / CHUNK); cy++)
        for (let cx = 0; cx < Math.ceil(NX / CHUNK); cx++) {
          const c = new ChunkMesh(this.node, mat, cx, cy, cz)
          this.chunks.push(c)
          this.dirty.add(this.chunks.length - 1)
        }
    this.rebuild()

    input.on(Input.EventType.MOUSE_DOWN, (e: EventMouse) => { this.firing = true; this.setAim(e.getLocationX(), e.getLocationY()) })
    input.on(Input.EventType.MOUSE_MOVE, (e: EventMouse) => this.setAim(e.getLocationX(), e.getLocationY()))
    input.on(Input.EventType.MOUSE_UP, () => { this.firing = false })
    input.on(Input.EventType.TOUCH_START, (e: EventTouch) => { this.firing = true; this.setAim(e.getLocationX(), e.getLocationY()) })
    input.on(Input.EventType.TOUCH_MOVE, (e: EventTouch) => this.setAim(e.getLocationX(), e.getLocationY()))
    input.on(Input.EventType.TOUCH_END, () => { this.firing = false })

    if (typeof document !== 'undefined') {
      const d = document.createElement('div')
      d.style.cssText = 'position:fixed;left:8px;top:8px;color:#fff;font:14px monospace;text-shadow:0 0 3px #000;z-index:99;pointer-events:none'
      document.body.appendChild(d)
      this.fpsEl = d
    }
    ;(globalThis as any).__chailou = { boot: this }
  }

  private setAim(x: number, y: number) {
    const s = view.getVisibleSize()
    this.aimX = x / s.width
    this.aimY = y / s.height
  }

  /** 打一个半径 r 格的洞（测试用） */
  hit(cx: number, cy: number, r: number) {
    for (let z = 0; z < NZ; z++)
      for (let y = Math.max(0, cy - r); y <= Math.min(NY - 1, cy + r); y++)
        for (let x = Math.max(0, cx - r); x <= Math.min(NX - 1, cx + r); x++) {
          if ((x - cx) ** 2 + (y - cy) ** 2 > r * r) continue
          const i = x + NX * (y + NY * z)
          if (!this.grid[i]) continue
          this.grid[i] = 0
          this.markDirty(x, y, z)
        }
  }

  private markDirty(x: number, y: number, z: number) {
    const ncx = Math.ceil(NX / CHUNK), ncy = Math.ceil(NY / CHUNK)
    const add = (xx: number, yy: number, zz: number) => {
      if (xx < 0 || yy < 0 || zz < 0 || xx >= NX || yy >= NY || zz >= NZ) return
      this.dirty.add(((xx / CHUNK) | 0) + ncx * (((yy / CHUNK) | 0) + ncy * ((zz / CHUNK) | 0)))
    }
    add(x, y, z); add(x - 1, y, z); add(x + 1, y, z); add(x, y - 1, z); add(x, y + 1, z); add(x, y, z - 1); add(x, y, z + 1)
  }

  private solid(x: number, y: number, z: number) {
    if (x < 0 || y < 0 || z < 0 || x >= NX || y >= NY || z >= NZ) return false
    return this.grid[x + NX * (y + NY * z)] !== 0
  }

  private rebuild() {
    if (!this.dirty.size) return
    const t0 = performance.now()
    const FACES = [
      [1, 0, 0, 0.78], [-1, 0, 0, 0.78], [0, 1, 0, 1.0], [0, -1, 0, 0.55], [0, 0, 1, 0.86], [0, 0, -1, 0.9],
    ]
    for (const ci of this.dirty) {
      const ch = this.chunks[ci]
      const pos: number[] = [], col: number[] = [], idx: number[] = []
      for (let z = ch.cz * CHUNK; z < Math.min(NZ, ch.cz * CHUNK + CHUNK); z++)
        for (let y = ch.cy * CHUNK; y < Math.min(NY, ch.cy * CHUNK + CHUNK); y++)
          for (let x = ch.cx * CHUNK; x < Math.min(NX, ch.cx * CHUNK + CHUNK); x++) {
            if (!this.solid(x, y, z)) continue
            const tone = ((x * 7 + y * 13) % 4) * 0.04
            for (const [fx, fy, fz, shade] of FACES) {
              if (this.solid(x + fx, y + fy, z + fz)) continue
              const base = pos.length / 3
              // 面的 4 个角
              for (let k = 0; k < 4; k++) {
                const a = k & 1, b = (k >> 1) & 1
                let px: number, py: number, pz: number
                if (fx) { px = x + (fx > 0 ? 1 : 0); py = y + a; pz = z + b }
                else if (fy) { px = x + a; py = y + (fy > 0 ? 1 : 0); pz = z + b }
                else { px = x + a; py = y + b; pz = z + (fz > 0 ? 1 : 0) }
                pos.push(px * CELL, py * CELL, -pz * CELL)
                col.push((0.62 + tone) * shade, 0.22 * shade, 0.13 * shade, 1)
              }
              // 绕序：让朝外的面正对相机（z 取反后翻一下）
              const flip = (fx + fy + fz) > 0 !== (fz !== 0)
              if (flip) idx.push(base, base + 1, base + 3, base, base + 3, base + 2)
              else idx.push(base, base + 3, base + 1, base, base + 2, base + 3)
            }
          }
      ch.update(pos, col, idx)
    }
    this.dirty.clear()
    this.rebuildMs = performance.now() - t0
  }

  update(dt: number) {
    if (this.firing) {
      // 屏幕坐标 → 墙上的格子（样机：直接按比例映射到墙面）
      const cx = Math.floor(this.aimX * NX), cy = Math.floor(this.aimY * NY)
      this.hit(cx, cy, 2)
    }
    this.rebuild()
    this.frames++
    this.acc += dt
    if (this.acc >= 0.5 && this.fpsEl) {
      this.fpsEl.textContent = `FPS ${(this.frames / this.acc).toFixed(0)} · 重建 ${this.rebuildMs.toFixed(1)} ms`
      this.frames = 0
      this.acc = 0
    }
  }
}
