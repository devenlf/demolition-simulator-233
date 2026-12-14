// 粉碎机 ≈ 原版 Game/Grinder.lua 的规则 + 摆放：走近自动倒料 → 齿辊咬碎 → 出币口喷金币；按批结算，带暴击。
// 大地块每 40 米一台（SetSites），倒料 / 出币 / 头顶标签都跟离玩家最近的那台。外观在 game/art/grinder-model.ts，
// 节点通过 GameWorld 摆（addModel + 每帧 updateModel 同步齿辊转角和机身抖动）。不 import 'cc'。
import type { GameWorld, Handle } from '../world-api'
import { CONFIG } from '../game/data/config'
import { Debris } from '../game/debris'
import { hooks } from '../game/hooks'
import { GrinderAnim, buildGrinder, grinderFootprint, grinderLabelPos, grinderPlace, rollerRotation } from '../game/art/grinder-model'
import { findChild, ModelNode, V3T } from '../game/art/meshkit'

const GC = CONFIG.Grinder

interface Site {
  node: ModelNode
  body: ModelNode | null
  rollers: ModelNode[]
  handle: Handle
  pos: V3T
  yaw: number
  hopper: V3T
  spout: V3T
  spoutDir: V3T
}

export interface LoopHandle { stop(fade?: number): void }

export class GrinderSystem {
  /** 待处理块数 / 价值 */
  queue = 0
  queueValue = 0.0
  batchCount = 0
  batchValue = 0.0
  processAcc = 0.0
  /** 暴击率倍数（限时道具「暴击卡」×2，由主循环每帧设） */
  critScale = 1.0
  random: () => number = Math.random
  readonly anim = new GrinderAnim()

  /** 料块落进料斗（清运率）≈ Grinder.onFeed */
  onFeed: ((cells: number) => void) | null = null
  /** 出钱 ≈ Grinder.onPayout(amount, crit, pos) */
  onPayout: ((amount: number, crit: number, pos: { x: number; y: number; z: number }) => void) | null = null
  /** 循环声（粉碎机运转）：主循环接 Sfx.loop */
  loopSfx: ((name: string, gain: number) => LoopHandle | null) | null = null

  private sites_: Site[] = []
  private cur_: Site | null = null
  private loop_: LoopHandle | null = null
  private idleTimer_ = 0.0

  constructor(private world: GameWorld) {}

  private newSite(i: number, pos: V3T, yaw: number): Site {
    const node = buildGrinder(i === 0 ? 'Grinder' : 'Grinder' + (i + 1))
    const body = findChild(node, 'Body', false)
    const rollers = [findChild(node, 'Roller1', true), findChild(node, 'Roller2', true)].filter(Boolean) as ModelNode[]
    const handle = this.world.addModel(node, 'world')
    const s: Site = { node, body, rollers, handle, pos, yaw, hopper: pos, spout: pos, spoutDir: [0, 0, 1] }
    this.place(s, pos, yaw)
    return s
  }

  private place(s: Site, pos: V3T, yaw: number) {
    const g = grinderPlace(pos, yaw)
    s.pos = [pos[0], pos[1], pos[2]]
    s.yaw = yaw
    s.node.position = g.position
    s.node.rotation = g.rotation
    s.hopper = g.hopper
    s.spout = g.spout
    s.spoutDir = g.spoutDir
    this.world.updateModel(s.handle, s.node)
  }

  /** 第一台 ≈ Grinder.Build */
  build(pos: { x: number; y: number; z: number }, yaw: number) {
    this.setSites([pos], yaw)
  }

  /** 摆好几台（第一台挪过去，其余新建；多出来的拆掉）≈ Grinder.SetSites */
  setSites(list: { x: number; y: number; z: number }[], yaw: number) {
    if (list.length === 0) return
    for (let i = this.sites_.length - 1; i >= list.length; i--) {
      if (i > 0) { this.world.remove(this.sites_[i].handle); this.sites_.splice(i, 1) }
    }
    list.forEach((p, i) => {
      const pos: V3T = [p.x, p.y, p.z]
      const s = this.sites_[i]
      if (!s) this.sites_[i] = this.newSite(i, pos, yaw)
      else this.place(s, pos, yaw)
    })
    this.cur_ = this.sites_[0]
  }

  /** 挪到别处 ≈ Grinder.MoveTo */
  moveTo(pos: { x: number; y: number; z: number }, yaw: number) { this.setSites([pos], yaw) }

  siteCount(): number { return this.sites_.length }

  /** 藏起 / 放出所有粉碎机（爬塔不用清运：原版 2bf27d7 Grinder.SetVisible，黄线是粉碎机模型的子节点，一起藏） */
  visible = true
  setVisible(on: boolean) {
    this.visible = on
    for (const s of this.sites_) this.world.setVisible(s.handle, on)
    // 藏起来时停掉空转音效（Grinder.lua 第 260 行）
    if (!on && this.loop_) {
      try { this.loop_.stop(0.1) } catch { /* 停不了也不影响 */ }
      this.loop_ = null
    }
  }

  /** 第 i 台（0 基）的占地 [minx, minz, maxx, maxz] ≈ Grinder.SiteFootprint */
  siteFootprint(i: number): [number, number, number, number] {
    const s = this.sites_[i]
    return grinderFootprint(s.pos, s.yaw)
  }

  /** 当前这台的占地 ≈ Grinder.Footprint */
  footprint(): [number, number, number, number] {
    const s = this.cur_!
    return grinderFootprint(s.pos, s.yaw)
  }

  hopperPos(): { x: number; y: number; z: number } {
    const h = this.cur_!.hopper
    return { x: h[0], y: h[1], z: h[2] }
  }

  /** 料斗上方 1.3 米 ≈ Grinder.LabelPos */
  labelPos(): { x: number; y: number; z: number } {
    const p = grinderLabelPos(this.cur_!.hopper)
    return { x: p[0], y: p[1], z: p[2] }
  }

  /** 玩家在不在倒料范围（好几台时先换成离玩家最近的那台）≈ Grinder.InRange */
  inRange(px: number, pz: number): boolean {
    if (this.sites_.length > 1) {
      let best = this.sites_[0], bd = Infinity
      for (const s of this.sites_) {
        const ex = px - s.hopper[0], ez = pz - s.hopper[2]
        const d = ex * ex + ez * ez
        if (d < bd) { best = s; bd = d }
      }
      this.cur_ = best
    }
    const h = this.cur_!.hopper
    const dx = px - h[0], dz = pz - h[2]
    return dx * dx + dz * dz < GC.depositRadius * GC.depositRadius
  }

  /** 料块落进料斗 ≈ Grinder.Feed */
  feed(value: number, cells?: number) {
    if (this.onFeed) this.onFeed(cells ?? 1)
    this.queue++
    this.queueValue += value
    this.anim.feed()
  }

  /** 一批的暴击倍率 ≈ Grinder.RollCrit */
  rollCrit(roll: number, scale?: number): number {
    const s = scale ?? 1.0
    if (roll < GC.megaChance * s) return GC.megaMul
    if (roll < (GC.megaChance + GC.critChance) * s) return GC.critMul
    return 1
  }

  private payout(priceMul: number) {
    if (this.batchCount <= 0) return
    const R = this.random
    const crit = this.rollCrit(R(), this.critScale)
    const amount = Math.max(1, Math.floor(this.batchValue * priceMul * crit + 0.5))
    this.batchCount = 0
    this.batchValue = 0.0
    const n = Math.min(14, 2 + Math.floor(amount / 6) + (crit > 1 ? 6 : 0))
    const s = this.cur_!
    const d = s.spoutDir
    for (let k = 0; k < n; k++) {
      Debris.spawnCoin(s.spout[0], s.spout[1], s.spout[2],
        d[0] * (2.0 + R() * 2.5) + (R() - 0.5) * 2.2,
        3.0 + R() * 3.0,
        d[2] * (2.0 + R() * 2.5) + (R() - 0.5) * 2.2)
    }
    hooks.sfx('coin_ding', { minGap: 0.06, gain: crit > 1 ? 0.9 : 0.55 })
    if (this.onPayout) this.onPayout(amount, crit, { x: s.spout[0], y: s.spout[1] + 0.6, z: s.spout[2] })
  }

  /** ≈ Grinder.Update(dt, rate 每秒处理块数, priceMul) */
  update(dt: number, rate: number, priceMul: number) {
    if (!this.visible) return // 藏着（爬塔）不处理、不响（Grinder.lua 第 360 行）
    const R = this.random
    const working = this.queue > 0
    if (working) {
      this.processAcc += dt * rate
      while (this.processAcc >= 1.0 && this.queue > 0) {
        this.processAcc -= 1.0
        const v = this.queueValue / this.queue
        this.queue--
        this.queueValue = Math.max(0.0, this.queueValue - v)
        this.batchCount++
        this.batchValue += v
        if (this.batchCount >= GC.batch) this.payout(priceMul)
        if (R() < 0.35) {
          const h = this.cur_!.hopper
          Debris.spawnDust(h[0] + (R() - 0.5) * 1.2, h[1] + 0.2, h[2] + (R() - 0.5) * 1.0, 0.7 + R() * 0.5, 'cement')
        }
      }
      if (this.queue === 0) {
        this.queueValue = 0.0
        this.payout(priceMul)
      }
      this.idleTimer_ = 0.0
    } else {
      this.processAcc = 0.0
      this.idleTimer_ += dt
    }
    // 齿辊转速、机身抖动（当前这台）
    this.anim.step(dt, working)
    const s = this.cur_
    if (s) {
      s.rollers.forEach((r, i) => { r.rotation = rollerRotation(this.anim, i) })
      if (s.body) s.body.position = [this.anim.bodyOffset[0], this.anim.bodyOffset[1], this.anim.bodyOffset[2]]
      this.world.updateModel(s.handle, s.node)
    }
    // 运转声
    if (working && !this.loop_) {
      this.loop_ = this.loopSfx ? this.loopSfx('grinder_loop', 0.5) : null
    } else if (!working && this.loop_ && this.idleTimer_ > 0.4) {
      try { this.loop_.stop(0.3) } catch { /* 停不了也不影响 */ }
      this.loop_ = null
    }
  }
}
