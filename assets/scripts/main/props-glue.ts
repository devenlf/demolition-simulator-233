// 街边 / 室内道具和楼内箱子的「节点那一半」：
//   · PropsHost（game/props.ts 要的引擎操作）≈ 原版 Props.lua 里建节点、晃动、碎片、碎渣 / 金币、碰撞盒、音效；
//   · 箱子的碎片模型注册（≈ Crates.lua registerDecor：FRAG_PARTS 拼成 Crate_<种类> 装饰 + Props.TYPES）、
//     外观（≈ attachVisual：CrateVisual + CrateFx，每帧 poseCrateFx 动画）、气泡模型（≈ SpawnBubble 的节点）。
// 节点都通过 GameWorld 摆。不 import 'cc'。
import type { GameWorld, Handle } from '../world-api'
import { Debris } from '../game/debris'
import { hooks } from '../game/hooks'
import { PROP_TYPES, PropInst, PropFragment, PropsHost } from '../game/props'
import { registerDecor, DecorInfo } from '../game/decor'
import * as Synty from '../game/synty'
import { emitBox, SWC, FurnMesh } from '../game/interior'
import { CRATE_TYPES } from '../game/crates'
import { Buffs } from '../game/buffs'
import { BUBBLE_GOLD, CrateFx, CrateKind, buildBubble, buildCrateFx, buildCrateVisual, cratePhase0, poseBubble, poseCrateFx } from '../game/art/crates-model'
import { angleAxis, euler, ModelNode, node, Vec3 } from '../game/art/meshkit'

/** 箱子碎片零件 { 中心 x, y, z, 宽, 高, 深, 色块 }（原版 Crates.lua 第 231–240 行） */
const FRAG_PARTS: Record<string, [number, number, number, number, number, number, string][]> = {
  wood: [[0, 0.26, 0, 0.62, 0.52, 0.52, 'wood'], [0, 0.50, 0, 0.64, 0.05, 0.54, 'wood_dark'],
    [0, 0.03, 0, 0.64, 0.06, 0.54, 'wood_dark']],
  toolbox: [[0, 0.16, 0, 0.78, 0.32, 0.42, 'fabric_red'], [0, 0.37, 0, 0.80, 0.10, 0.44, 'fabric_red'],
    [0, 0.46, 0, 0.34, 0.05, 0.06, 'black']],
  safe: [[0, 0.43, 0, 0.66, 0.86, 0.62, 'grey_dark'], [0, 0.43, 0.31, 0.54, 0.72, 0.03, 'grey'],
    [0.12, 0.45, 0.33, 0.08, 0.08, 0.03, 'black']],
  gold: [[0, 0.22, 0, 0.95, 0.44, 0.62, 'yellow'], [0, 0.52, 0, 0.97, 0.18, 0.64, 'yellow'],
    [0, 0.30, 0.32, 0.14, 0.16, 0.03, 'black']],
}

let decorBuilt_ = false

/** ≈ Crates.lua registerDecor：每种箱子注册成 Crate_<种类> 装饰（每个零件一块碎片）+ 道具类型（strict：硬度不够砸不动，pry 点名的工具能撬） */
export function registerCrateDecor() {
  for (const t of Object.keys(FRAG_PARTS)) {
    const name = 'Crate_' + t
    if (!decorBuilt_) {
      const m: FurnMesh = { vx: [], vy: [], vz: [], vu: [], vv: [], tri: [], nv: 0 }
      const pieces: DecorInfo['pieces'] = []
      const mn = [1e9, 1e9, 1e9], mx = [-1e9, -1e9, -1e9]
      for (const p of FRAG_PARTS[t]) {
        const t0 = Math.floor(m.tri.length / 3)
        emitBox(m, p[0], p[1], p[2], p[3], p[4], p[5], p[6])
        const col = SWC[p[6]] || [0.8, 0.65, 0.2]
        pieces.push({ triStart: t0, triCount: Math.floor(m.tri.length / 3) - t0, cx: p[0], cy: p[1], cz: p[2], color: col })
        mn[0] = Math.min(mn[0], p[0] - p[3] / 2); mn[1] = Math.min(mn[1], p[1] - p[4] / 2); mn[2] = Math.min(mn[2], p[2] - p[5] / 2)
        mx[0] = Math.max(mx[0], p[0] + p[3] / 2); mx[1] = Math.max(mx[1], p[1] + p[4] / 2); mx[2] = Math.max(mx[2], p[2] + p[5] / 2)
      }
      mn[1] = 0.0
      const d: DecorInfo = {
        name, pieces, min: mn, size: [mx[0] - mn[0], mx[1] - mn[1], mx[2] - mn[2]], color: pieces[0].color,
        vx: m.vx, vy: m.vy, vz: m.vz, vu: m.vu, vv: m.vv, tri: m.tri,
      }
      registerDecor(name, d)
      Synty.registerDecor(name, d as any) // 渲染层用 synty.decorMesh(name, piece) 拿碎片网格
    }
    const def = CRATE_TYPES[t]
    const size = (FRAG_PARTS[t].reduce((a, p) => Math.max(a, p[1] + p[4] / 2), 0))
    PROP_TYPES[name] = { h: size, hp: def.hp, power: def.power, coins: 0, label: def.label, indoor: true, crate: t, strict: true, pry: def.pry }
  }
  decorBuilt_ = true
}

function yawQuat(yaw: number): [number, number, number, number] {
  return euler(0, yaw, 0).toArray()
}

/** 一个箱子的外观（道具节点上挂 CrateVisual + CrateFx） */
interface CrateLook { t: CrateKind; root: ModelNode; fx: CrateFx; handle: Handle; phase: number }

export interface PropsGlueHost {
  addBox(minx: number, minz: number, maxx: number, maxz: number, tag: string, y0?: number, y1?: number): void
  removeBoxes(tag: string): void
}

export class PropsGlue {
  /** 道具 → 箱子外观 */
  private looks_ = new Map<PropInst, CrateLook>()
  private crateCount_ = 0
  /**
   * 爬塔（≈ 原版 2bf27d7 Props.SetTowerMode）：街边道具不投影、68 米外不画（Props.lua 第 155–162 行），碎片也不投影（第 264 行）。
   * 箱子是程序拼的模型（原版也是 StaticModel 子节点，一样关投影 / 68 米），233 的箱子数量少，不改
   */
  towerMode = false

  constructor(private world: GameWorld, private host: PropsGlueHost) {}

  /** game/props.ts 要的引擎操作 */
  propsHost(): PropsHost {
    const w = this.world
    return {
      placeProp: (p: PropInst) => {
        const crate = p.def.crate as CrateKind | undefined
        if (crate) {
          // 箱子：不用装饰网格，换成程序拼的外观 + 头顶标记（≈ attachVisual 把 StaticModel 关掉、挂 CrateVisual / CrateFx）
          const root = node('Crate_' + crate, [p.x, p.y, p.z], [0, p.yaw, 0], [p.scale, p.scale, p.scale])
          root.children.push(buildCrateVisual(crate))
          const fx = buildCrateFx(crate)
          root.children.push(fx.fx)
          const handle = w.addModel(root, 'world')
          this.looks_.set(p, { t: crate, root, fx, handle, phase: cratePhase0(this.crateCount_++) })
          return handle
        }
        const h = w.placeSynty({ kind: 'decor', model: p.name, x: p.x, y: p.y, z: p.z, yaw: p.yaw, scale: p.scale, castShadows: !this.towerMode, group: 'props' })
        if (this.towerMode && h && w.setRenderDistance) w.setRenderDistance(h, false, 68.0)
        return h
      },
      removeNode: (h: any) => {
        for (const [p, l] of this.looks_) if (l.handle === h) this.looks_.delete(p)
        w.remove(h)
      },
      hideNode: (h: any) => w.setVisible(h, false),
      shakeProp: (p: PropInst, pitch: number, roll: number) => {
        if (!p.node) return
        // ≈ p.node.rotation = Quaternion(0, yaw, 0) * Quaternion(pitch, 0, roll)
        const q = euler(0, p.yaw, 0).mul(euler(pitch, 0, roll)).toArray()
        w.placeModel(p.node, [p.x, p.y, p.z], q, null)
      },
      spawnFragment: (p: PropInst, piece: number, x: number, y: number, z: number) =>
        w.placeSynty({ kind: 'decor', model: p.name, piece, x, y, z, yaw: p.yaw, scale: p.scale, castShadows: !this.towerMode, group: 'props' }),
      moveFragment: (h: any, f: PropFragment) => {
        // ≈ f.node.rotation = Quaternion(f.angle, Vector3(f.ax, f.ay, f.az))（原版这里不再乘朝向）
        const q = angleAxis(f.angle, new Vec3(f.ax, f.ay, f.az)).toArray()
        w.placeModel(h, [f.x, f.y, f.z], q, null)
      },
      addBox: (minx, minz, maxx, maxz, tag, y0, y1) => this.host.addBox(minx, minz, maxx, maxz, tag, y0, y1),
      removeBoxes: tag => this.host.removeBoxes(tag),
      spawnDust: (x, y, z, size, matKey, vx, vy, vz) => Debris.spawnDust(x, y, z, size, matKey, vx, vy, vz),
      spawnCoin: (x, y, z, vx, vy, vz) => Debris.spawnCoin(x, y, z, vx, vy, vz),
      spawnPiece: (x, y, z, vx, vy, vz, size, value, matKey, tone, _flags) => Debris.spawnPiece(x, y, z, vx, vy, vz, size, value, matKey, tone),
      playSfx: (name, opts) => hooks.sfx(name, opts),
    }
  }

  /** 箱子开了：收掉标记 / 光晕 / 金星的动画（节点已经随道具隐藏）≈ Crates.ui.dropFx */
  dropFx(p: PropInst | undefined) {
    if (p) this.looks_.delete(p)
  }

  /** 每帧：箱子头顶标记上下浮、光晕呼吸、金星绕圈（≈ Crates.Update 的外观动画） */
  animate(realDt: number) {
    for (const [p, l] of this.looks_) {
      if (!p.alive) continue
      l.phase += realDt
      poseCrateFx(l.t, l.fx, l.phase)
      this.world.updateModel(l.handle, l.root)
    }
  }

  // ---------------------------------------------------------------- 气泡
  /** 气泡模型（武器金色、道具用道具颜色）≈ SpawnBubble 的节点 */
  bubbleModel(kind: 'buff' | 'weapon', buff?: string): ModelNode {
    const d = buff ? Buffs.def(buff) : undefined
    const col = kind === 'weapon' ? BUBBLE_GOLD : ((d ? d.color : BUBBLE_GOLD) as [number, number, number])
    return buildBubble(kind, col)
  }

  poseBubble(n: ModelNode, x: number, y: number, z: number, t: number) {
    poseBubble(n, x, y, z, t)
  }

  /** 一件道具朝向四元数（测试用） */
  static yawQuat = yawQuat
}
