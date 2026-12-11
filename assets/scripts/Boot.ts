// 拆楼模拟器 233 版入口（Cocos 组件，挂在 Main.scene 的 Game 节点上）：加载资源 → 建 3D 场景（render/World）→ 主循环（Game.ts）。
// 现在是第一个可玩切片：路边小平房、键鼠走动、羊角锤砸墙；左上角是帧率 / 重建耗时。
import { _decorator, BufferAsset, Component, MeshRenderer, Node, ResolutionPolicy, Texture2D, primitives, resources, utils, view } from 'cc'
import { World } from './render/World'
import { previewParams, runPreview } from './render/Preview'
import { RenderAssets } from './render/WallView'
import { flatMaterial } from './render/meshes'
import { Game } from './Game'
import * as Synty from './game/synty'
import { Keys, newInputFrame } from './input/Keys'
import { Debris } from './game/debris'
import { Collapse } from './game/collapse'

const bins = new Map<string, Uint8Array>()

function loadRes<T>(path: string, type: any): Promise<T | null> {
  return new Promise(res => resources.load(path, type, (err: any, a: any) => res(err ? null : a)))
}

/** 预读城市包楼的二进制（之后 Synty.load 同步查表） */
async function preloadSynty(dir: 'bld' | 'decor' | 'proxy', names: string[]) {
  await Promise.all(names.map(async n => {
    const key = dir + '/' + n
    if (bins.has(key)) return
    const a = await loadRes<BufferAsset>('synty/' + key, BufferAsset)
    if (a) bins.set(key, new Uint8Array(a.buffer()))
  }))
}

@_decorator.ccclass('ChailouGame')
export class Boot extends Component {
  private world!: World
  private game: Game | null = null
  private keys!: Keys
  private inp = newInputFrame()
  private fpsEl: HTMLDivElement | null = null
  private frames = 0
  private acc = 0
  private logicMs = 0

  async start() {
    const pv = previewParams()   // 渲染预览（?preview=street / level&no=77 / train / models）：不跑主循环
    if (pv) { runPreview(new World(this.node), pv); return }
    view.setDesignResolutionSize(1280, 590, ResolutionPolicy.SHOW_ALL)
    this.world = new World(this.node)
    const canvas = typeof document !== 'undefined' ? document.querySelector('canvas') : null
    this.keys = new Keys(canvas as HTMLElement | null)
    if (typeof document !== 'undefined') {
      const d = document.createElement('div')
      d.style.cssText = 'position:fixed;left:8px;top:8px;color:#fff;font:14px monospace;text-shadow:0 0 3px #000;z-index:99;pointer-events:none;white-space:pre'
      document.body.appendChild(d)
      this.fpsEl = d
      const cross = document.createElement('div')
      cross.style.cssText = 'position:fixed;left:50%;top:50%;width:6px;height:6px;margin:-3px 0 0 -3px;border-radius:50%;background:#fff;box-shadow:0 0 2px #000;z-index:98;pointer-events:none'
      document.body.appendChild(cross)
    }
    ;(globalThis as any).__chailou = { boot: this, world: this.world, keys: this.keys, debris: Debris, collapse: Collapse }

    Synty.setLoader((dir, name) => bins.get(dir + '/' + name) ?? null)
    const [atlas] = await Promise.all([
      loadRes<Texture2D>('textures/synty_atlas/texture', Texture2D),
      preloadSynty('bld', ['SM_Bld_House_01']),
    ])
    RenderAssets.atlas = atlas
    this.buildGround()
    const game = new Game(this.world, {
      sfx: () => { /* 接 Sfx.ts */ },
      toast: (text: string) => console.log('[toast]', text),
    })
    this.world.attachSystems(Collapse, Debris)
    game.loadShack()
    this.game = game
    ;(globalThis as any).__chailou.game = game
    ;(globalThis as any).__chailou.ready = true
  }

  private buildGround() {
    const g = new Node('Ground')
    g.setParent(this.world.root)
    const r = g.addComponent(MeshRenderer)
    r.mesh = utils.MeshUtils.createMesh(primitives.box({ width: 120, height: 0.1, length: 120 }))
    r.material = flatMaterial(0.40, 0.42, 0.38)
    g.setPosition(0, -0.05, 0)
  }

  update(dt: number) {
    if (!this.game) return
    const t0 = performance.now()
    this.game.update(dt, this.keys.frame(this.inp))
    this.logicMs = performance.now() - t0
    this.frames++
    this.acc += dt
    if (this.acc >= 0.5 && this.fpsEl) {
      const g = this.game
      this.fpsEl.textContent = `FPS ${(this.frames / this.acc).toFixed(0)} · 逻辑 ${this.logicMs.toFixed(1)} ms · 重建 ${this.world.rebuildMs.toFixed(1)} ms\n` +
        `碎渣 ${Debris.pieces.length} · 塌落 ${Collapse.chunks.length} · 拆掉 ${g.stats.cells.toFixed(0)} 格 · ¥${g.stats.money.toFixed(0)}`
      this.frames = 0
      this.acc = 0
    }
  }
}
