// 炸药 ≈ 原版 Game/Blast.lua：贴在墙 / 柱子上 → 引爆倒计时（闪灯 + 滴滴声）→ 依次爆炸（火球 + 烟尘 + 碎屑），伤害交给主循环结算。
// 分段起爆（M4）：每包带编组 1–5（胶带颜色区分），倒计时到点后按编组从小到大一组组起爆，组间隔 0.6 秒。
// 外观（炸药包、指示灯、火球材质）在 game/art/blast-model.ts；这里管规则和节点，节点通过 GameWorld 摆。不 import 'cc'。
import type { GameWorld, Handle } from '../world-api'
import { Debris } from '../game/debris'
import { hooks } from '../game/hooks'
import { FIRE_MATS, FIREBALL, LIGHT_OFF, LIGHT_ON, buildCharge, chargeLight, fireballFrame, fireballPos } from '../game/art/blast-model'
import { newInst, FxInst } from '../game/art/fx-common'
import type { ModelNode } from '../game/art/meshkit'

export interface Charge {
  node: ModelNode
  light: ModelNode | null
  handle: Handle
  x: number; y: number; z: number
  nx: number; ny: number; nz: number
  group: number
}

interface Fireball { inst: FxInst; t: number; life: number; size: number }

export class BlastSystem {
  /** 引爆倒计时（< 0 表示未点火） */
  fuse = -1.0
  /** 现在贴的是第几组 */
  group = 1
  readonly GAP = 0.6
  readonly MAXGROUP = 5
  random: () => number = Math.random

  /** 爆炸回调：(x, y, z, 法线) */
  onExplode: ((x: number, y: number, z: number, nx: number, ny: number, nz: number) => void) | null = null
  /** 这一轮全部炸完 */
  onFinished: ((count: number) => void) | null = null
  /** 一组炸完（分段起爆：主流程在组与组之间结算塌落） */
  onGroup: ((group: number, count: number) => void) | null = null

  private charges_: Charge[] = []
  private fires_: Fireball[] = []
  private pending_: number[] = []
  private gapT_ = 0.0
  private fired_ = 0
  private beepT_ = 0.0
  private seq_ = 0
  private lightOn_ = false

  constructor(private world: GameWorld) {}

  count(): number { return this.charges_.length }
  armed(): boolean { return this.fuse >= 0 || this.pending_.length > 0 }

  /** 换下一组（1 → 5 → 1） */
  cycleGroup(): number {
    this.group = (this.group % this.MAXGROUP) + 1
    return this.group
  }

  setGroup(g: number) { this.group = Math.max(1, Math.min(this.MAXGROUP, Math.floor(g))) }

  charges(): Charge[] { return this.charges_ }

  /** 每组几包 */
  groupCounts(): Record<number, number> {
    const out: Record<number, number> = {}
    for (const c of this.charges_) out[c.group] = (out[c.group] || 0) + 1
    return out
  }

  /** 贴一包炸药 ≈ Blast.Place */
  place(pos: { x: number; y: number; z: number }, normal: { x: number; y: number; z: number }, maxCharges: number, group?: number): boolean {
    if (this.charges_.length >= maxCharges || this.armed()) return false
    const g = group ?? this.group
    const node = buildCharge([pos.x, pos.y, pos.z], [normal.x, normal.y, normal.z], g)
    const light = chargeLight(node)
    const handle = this.world.addModel(node, 'world')
    this.charges_.push({ node, light, handle, x: pos.x, y: pos.y, z: pos.z, nx: normal.x, ny: normal.y, nz: normal.z, group: g })
    hooks.sfx('ui_click', { gain: 0.7 })
    return true
  }

  /** 已贴的炸药（存档用） */
  snapshot(): { x: number; y: number; z: number; nx: number; ny: number; nz: number; group: number }[] {
    return this.charges_.map(c => ({ x: c.x, y: c.y, z: c.z, nx: c.nx, ny: c.ny, nz: c.nz, group: c.group }))
  }

  /** 点火 ≈ Blast.Arm */
  arm(fuse: number): boolean {
    if (this.charges_.length === 0 || this.armed()) return false
    this.fuse = fuse
    this.beepT_ = 0.0
    this.seq_ = 0
    return true
  }

  private spawnFire(x: number, y: number, z: number, size: number) {
    const inst = newInst('Sphere', FIRE_MATS[0])
    inst.visible = true
    inst.px = x; inst.py = y; inst.pz = z
    inst.sx = inst.sy = inst.sz = FIREBALL.start
    this.fires_.push({ inst, t: 0.0, life: FIREBALL.life, size })
  }

  private explode(c: Charge) {
    const R = this.random
    const fp = fireballPos([c.x, c.y, c.z], [c.nx, c.ny, c.nz])
    this.spawnFire(fp[0], fp[1], fp[2], FIREBALL.size)
    for (let k = 0; k < 6; k++) {
      Debris.spawnDust(c.x + (R() - 0.5) * 1.2, c.y + R() * 1.2, c.z + (R() - 0.5) * 1.2,
        1.4 + R() * 1.0, 'concrete', c.nx * 3 + (R() - 0.5) * 3, 1 + R() * 2, c.nz * 3 + (R() - 0.5) * 3)
    }
    for (let k = 0; k < 10; k++) {
      Debris.spawnChip(c.x, c.y, c.z, c.nx * 8 + (R() - 0.5) * 10, 3 + R() * 6, c.nz * 8 + (R() - 0.5) * 10,
        0.05, 'concrete', 1, R() < 0.5)
    }
    hooks.sfx('explosion', { minGap: 0.05, gain: 1.0 })
    this.world.remove(c.handle)
    if (this.onExplode) this.onExplode(c.x, c.y, c.z, c.nx, c.ny, c.nz)
  }

  /** dt 真实时间 ≈ Blast.Update */
  update(dt: number) {
    // 火球
    let i = 0
    while (i < this.fires_.length) {
      const f = this.fires_[i]
      f.t += dt
      const fr = fireballFrame(f.t, f.life, f.size)
      if (fr.done) {
        this.fires_.splice(i, 1)
      } else {
        f.inst.sx = fr.scale[0]; f.inst.sy = fr.scale[1]; f.inst.sz = fr.scale[2]
        f.inst.material = fr.material
        i++
      }
    }
    this.world.drawFx('blast', this.fires_.map(f => f.inst))
    this.updateSequence(dt)
    if (this.fuse < 0) return
    this.fuse -= dt
    // 越到最后滴得越快
    const interval = this.fuse > 1.5 ? 0.5 : (this.fuse > 0.6 ? 0.25 : 0.12)
    this.beepT_ -= dt
    if (this.beepT_ <= 0) {
      this.beepT_ = interval
      this.seq_++
      hooks.sfx('alert_chirp_high', { gain: 0.7, minGap: 0.05 })
    }
    const on = (this.seq_ % 2) === 1
    if (on !== this.lightOn_) {
      this.lightOn_ = on
      for (const c of this.charges_) {
        if (c.light && c.light.part) {
          c.light.part.material = on ? LIGHT_ON : LIGHT_OFF
          this.world.updateModel(c.handle, c.node)
        }
      }
    }
    if (this.fuse <= 0) {
      this.fuse = -1.0
      // 按编组从小到大排队，第一组马上炸
      const seen: Record<number, boolean> = {}
      this.pending_ = []
      for (const c of this.charges_) {
        if (!seen[c.group]) { seen[c.group] = true; this.pending_.push(c.group) }
      }
      this.pending_.sort((a, b) => a - b)
      this.fired_ = 0
      this.gapT_ = 0.0
    }
  }

  /** 分段起爆：到点了就炸下一组 ≈ Blast.UpdateSequence */
  updateSequence(dt: number) {
    if (this.pending_.length === 0) return
    this.gapT_ -= dt
    if (this.gapT_ > 0) return
    const g = this.pending_.shift()!
    const keep: Charge[] = []
    let n = 0
    for (const c of this.charges_.slice()) {
      if (c.group === g) { this.explode(c); n++ } else keep.push(c)
    }
    this.charges_ = keep
    this.fired_ += n
    if (this.onGroup) this.onGroup(g, n)
    this.gapT_ = this.GAP
    if (this.pending_.length === 0) {
      const total = this.fired_
      this.fired_ = 0
      if (this.onFinished) this.onFinished(total)
    }
  }

  /** ≈ Blast.Clear */
  clear() {
    for (const c of this.charges_) this.world.remove(c.handle)
    this.charges_ = []
    this.fires_ = []
    this.world.drawFx('blast', [])
    this.fuse = -1.0
    this.pending_ = []
    this.group = 1
    this.lightOn_ = false
  }
}
