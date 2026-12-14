// 超级武器接主循环（爬塔 M4a）≈ 原版 2bf27d7 main.lua 的 ars_ 框架里和场景打交道的那一半：
//   · makeCtx（第 2533–2645 行）：每次出手 / 挥动 / 收回 / 更新 / 准星文字就地改 ctx（等级、Boss、boost 倍率、暴击、站位朝向、枪口）；
//   · onImpact / onSwing / onRelease / fireUltimate 的超武分支（第 2711–2724、3090–3118、2659–2677 行）；
//   · 每帧：ars_.beginFrame（第 5500 行）、持续体 Update + HasActive（第 5670–5701 行）、连续工具攒下的楼和分帧塌落队列（第 5703–5720 行）、
//     syncArsenalTool / CancelAction（第 5597–5604 行）；
//   · 爬塔模式统一进分帧队列的几处：settleStructure 爬塔分支（第 634–709 行）、范围爆破 / 巨锤 / 脉冲 queueTowerSettle、塌落砸击（第 3159–3186 行，
//     带碎块的配额来源、受每帧 3000 格预算约束）、出手砸墙的塌落提示推迟到格子真掉下来（第 3020–3084 行）；
//   · ars_.clear(true)（第 1430–1482 行，换层 / 进出塔）；
//   · 准星文字 AimText（第 5923–5934 行）、第一人称模型（TowerArsenal.BuildMeshView，.glb 懒加载）和 glow 呼吸（Tools.lua arsenalGlows_）、
//     武器自己挂的场景节点（TowerFx.Root → ArsenalFxRoot，世界模型）。
//   · 爬塔 M4b：ctx.PullDebris（第 2494–2514 行 → game/debris.ts pullSphere）、四把双模武器的 _shared.lua 场景接口（arsenal/shared.ts setM4bEnv：
//     特效节点树 Scene_、IsPaused 读的爬塔状态）、它们自己挂的特效节点（arsenal/fx-scene.ts）每帧并进 drawFx('towerfx')、自建调色板的模型（W.BuildView）。
// 纯逻辑部分在 game/tower/arsenal/*（settle / damage / ctx / shared / 各武器）、game/tower/arsenal-frame.ts（预算 / 配额）。
import type { MainGame } from './game'
import type { Handle } from '../world-api'
import type { Wall, WallCellRef } from '../game/wall'
import type { ToolDef } from '../game/config-fn'
import { CFG } from '../game/config-fn'
import { State } from '../game/state'
import { Buffs } from '../game/buffs'
import { Flow } from '../game/flow'
import { Crates } from '../game/crates'
import { Contract } from '../game/contract'
import { Training } from '../game/training'
import { Collapse } from '../game/collapse'
import { AdService } from '../game/ads'
import { propsDamageSphere, propsRaycast } from '../game/props'
import { Tower } from '../game/tower/tower'
import { TowerSave } from '../game/tower/tower-save'
import { TowerTune } from '../game/tower/tower-tune'
import { TowerCards } from '../game/tower/tower-cards'
import { TowerArsenal, ArsenalWeapon } from '../game/tower/tower-arsenal'
import { ArsenalFrame } from '../game/tower/arsenal-frame'
import { ArsenalSettle, SettleHost } from '../game/tower/arsenal/settle'
import { DamageHost, DamageState } from '../game/tower/arsenal/damage'
import { createArsenalCtx } from '../game/tower/arsenal/ctx'
import { ArsenalFxRoot } from '../game/tower/arsenal/fx-root'
import { arsenalPorted } from '../game/tower/arsenal/index'
import { arsenalGlowChannels, buildArsenalFallback, buildArsenalMeshView } from '../game/tower/arsenal/view'
import { setM4bEnv } from '../game/tower/arsenal/shared'
import { FxScene } from '../game/tower/arsenal/fx-scene'
import type { ArsenalCtx, ArsenalFx, V3 } from '../game/tower/arsenal/util'
import type { FxInst } from '../game/art/fx-common'
import { Debris } from '../game/debris'
import { TowerFx } from '../game/art/tower-fx'
import { setGlowPulse, WEAPON_GLB, WeaponMeshData } from '../game/art/tower-weapon-model'
import type { ModelNode } from '../game/art/meshkit'
import type { Palette } from '../game/art/viewmodels'

const max = Math.max, min = Math.min, floor = Math.floor, abs = Math.abs

/** Lua { r, g, b, a }（0–255）→ CSS；Hud 的颜色名照旧 */
function cssColor(c: any): string {
  if (Array.isArray(c)) return `rgb(${c[0] | 0},${c[1] | 0},${c[2] | 0})`
  return typeof c === 'string' ? c : 'gold'
}

/** makeCtx 的调用方附加参数（≈ ars_.extra） */
interface CtxExtra { equipped: boolean; held: boolean; rollCrit: boolean; isSkill: boolean; needMuzzle: boolean; realDt: number | null }

export class ArsenalGlue {
  /** 武器自己挂的场景节点（粘弹、甩球残影），开机 addModel('world') 一次 */
  readonly fxRoot = new ArsenalFxRoot()
  private fxHandle: Handle | null = null
  private fxShown = false
  readonly ctx: ArsenalCtx
  private readonly st: DamageState = { tool: null, pow: 1, towerOn: false }
  private isBoss = false
  /** ≈ ars_.realDt（这一帧真实时间） */
  realDt = 0.0
  /** ≈ arsenalTime_：武器模块单调仿真时钟（秒） */
  time = 0.0
  private readonly extra: CtxExtra = { equipped: false, held: false, rollCrit: false, isSkill: false, needMuzzle: true, realDt: null }
  private muzzleStep = -1
  private muzzleToolId: string | null = null
  private muzzleValid = false
  private muzzleVec: V3 = { x: 0, y: 0, z: 0 }
  /** 已经开始读的超武 .glb（懒加载：第一次要建模型时才读） */
  private meshReq = new Set<string>()
  /** M4b 四把自己挂的特效节点（≈ 原版 Scene_ 下的 ArsenalM4bFx）：每帧算成世界坐标 FxInst，并进 drawFx('towerfx') */
  readonly m4bScene = new FxScene()
  private m4bShown = false
  private readonly towerFxBuf: FxInst[] = []
  /** M4b 特效节点实例峰值（调试 / 性能统计） */
  m4bPeak = 0

  constructor(private g: MainGame) {
    ArsenalSettle.setHost(this.settleHost())
    setM4bEnv({
      scene: this.m4bScene,
      // ≈ Shared.IsPaused 读的 Tower.Active / IsPaused / InTransit / Phase、TowerCards.IsWinOpen、AdService.IsBusy、PauseMenu.IsOpen
      towerState: () => (Tower.active() ? {
        towerActive: true, towerPaused: Tower.isPaused(), inTransit: Tower.inTransit(), phase: Tower.phase(),
        winCardOpen: TowerCards.view().winOpen, adBusy: AdService.isBusy(), pauseOpen: g.popups.isOpen('pause'),
      } : null),
    })
    this.ctx = createArsenalCtx({
      damage: this.damageHost(),
      state: this.st,
      isBoss: () => this.isBoss,
      rollCrit: () => Tower.rollCrit(),
      mainWall: () => g.site.main,
      hpScale: () => this.hpScale(),
      fx: this.fxApi(),
      sfx: (name, opts) => g.sfx(name, opts),
      shake: t => g.player.addTrauma(t),
      kickFov: d => g.player.kickFov(d),
      kickPitch: d => g.player.kickPitchBy(d),
      hitstop: s => { g.hitstop = max(g.hitstop, s) },
      slowmo: s => { g.slowmo = max(g.slowmo, s) },
      toast: (text, color, dur) => g.hud.showToast(text, cssColor(color ?? 'gold'), dur),
      float: (pos, text, color, size) => g.hud.float(pos, text, cssColor(color ?? 'gold'), size),
      now: () => this.time,
      pullDebris: (center, radius, strength) => this.pullDebris(center, radius, strength),
    })
  }

  /**
   * ≈ ctx.HpScale（原版 1c2e7b6 main.lua 第 2117–2171 行，7956a10）：当前目标楼的综合耐久缩放 hpMul × towerHpMul（flail / quake_piler 截断上限用）。
   * 街边单（1–20 层）= Site.main；大地块 / 整图（21 层起）= 本层（合同 def.level / 爬塔 FloorMeta.srcNo）地块里格数最多的激活主楼（没有主楼取第一栋激活的、
   * 再没有取第一栋非保留楼）；都没有时爬塔按 Tower.IsFragile / HpMul 兜底；否则 1
   */
  private hpScale(): number {
    const g = this.g
    const main = g.site.main
    if (main) return (main.hpMul ?? 1.0) * (main.towerHpMul ?? 1.0)
    const D = g.district
    if (D.loaded()) {
      let srcNo: number | null = null
      const def: any = Contract.def
      if (def && def.level) srcNo = def.level
      else if (Tower.active()) {
        const meta = TowerTune.floorMeta(Tower.displayFloor())
        srcNo = meta ? meta.srcNo : null
      }
      let slots = srcNo ? D.plotSlots(srcNo) : null
      if (!slots || slots.length === 0) slots = D.slots()
      let picked: Wall | null = null, pickedMainCells = -1
      for (const s of slots) {
        const w = s ? (s.wall as unknown as Wall | null | undefined) : null
        if (w && !w.protected && s.state === 'active') {
          const d = s.def
          if (d && d.main && !d.keep) {
            if ((s.cells || 0) > pickedMainCells) { picked = w; pickedMainCells = s.cells || 0 }
          } else if (!picked) {
            picked = w
          }
        }
      }
      if (!picked) {
        for (const s of slots) {
          const w = s ? (s.wall as unknown as Wall | null | undefined) : null
          if (w && !w.protected) { picked = w; break }
        }
      }
      if (picked) return (picked.hpMul ?? 1.0) * (picked.towerHpMul ?? 1.0)
    }
    if (Tower.active()) {
      const def: any = Contract.def
      const f = (def && def.towerFloor) || Tower.displayFloor()
      if (f) return Tower.isFragile(f) ? 1.0 : (Tower.hpMul(f) || 1.0)
    }
    return 1.0
  }

  /**
   * ≈ ctx.PullDebris（原版 main.lua 第 2494–2514 行）：球形吸碎渣（黑洞 / 龙卷风）。没给中心就取准星 16 米内打到的点，
   * 打不到取枪口，再没有取眼睛 → Debris.PullSphere（game/debris.ts pullSphere）→ [本次卷入, 吸附中总数]
   */
  private pullDebris(center: V3 | null, radius: number, strength: number): [number, number] {
    const g = this.g
    let cx: number | undefined, cy: number | undefined, cz: number | undefined
    if (center != null) { cx = center.x; cy = center.y; cz = center.z }
    if (cx == null || cy == null || cz == null) {
      const hit = g.aimRay(16.0)
      const eye = g.eye()
      if (hit.wall && hit.t != null) {
        const d = g.aimDir()
        cx = eye.x + d.x * hit.t; cy = eye.y + d.y * hit.t; cz = eye.z + d.z * hit.t
      } else {
        const wp = g.muzzleWorldPos()
        if (wp) { cx = wp.x; cy = wp.y; cz = wp.z } else { cx = eye.x; cy = eye.y; cz = eye.z }
      }
    }
    return Debris.pullSphere(cx, cy, cz, radius ?? 8.0, strength ?? 24.0)
  }

  // ================================================================== 场景接口
  private settleHost(): SettleHost {
    const g = this.g
    return {
      towerOn: () => Tower.active(),
      frame: () => g.frame,
      clock: () => (typeof performance !== 'undefined' ? performance.now() : Date.now()) / 1000,
      isLive: w => g.walls.indexOf(w) >= 0,
      tryToppleMain: w => w === g.site.main && g.tryTopple(w),
      checkMainCleared: w => { if (w === g.site.main && !w.cleared && w.solid <= w.total * CFG.ClearThreshold) g.onMainCleared(w) },
      dependentsOf: w => g.district.dependentsOf(w as any) as unknown as Wall[],
      spawnFallen: (w, slice, quota) => {
        const n = slice.length
        Training.noteFall(w.name, n)
        Collapse.spawn(w, slice, 1.0, quota)
        Flow.noteCells(n * w.vol)
        g.hurtProtected(w, n)
      },
      collapseFeedback: (w, cells, showCount, doFloat, doToast) => this.collapseFeedback(w, cells, showCount, doFloat, doToast),
      noteBigCollapse: n => Flow.noteCollapse(n),
      scatter: (w, d, nx, ny, nz, p01, vm) => g.scatter(w, d, nx, ny, nz, p01, vm),
      afterHit: (w, d) => {
        g.lootSafes(w, d)
        Flow.noteCells(d.length * w.vol)
        g.hurtProtected(w, d.length)
      },
      clearPendingSettle: w => { g.pendingSettle.delete(w) },
      shakeMinCells: CFG.Collapse.shakeMinCells,
      blockSize: CFG.Collapse.blockSize,
    }
  }

  private damageHost(): DamageHost {
    const g = this.g
    return {
      walls: () => g.walls,
      inTransit: () => Tower.inTransit(),
      isCurrentPlotWall: w => g.isCurrentTowerPlotWall(w),
      wake: (x, z, r) => g.district.wake(x, z, r),
      loadStoreys: (w, ix, iy, iz) => g.loadStoreys(w, ix, iy, iz),
      loadPenalty: (s, tool) => g.loadPenalty(s, tool),
      finishTransit: (w, n, d) => g.finishTransitIfTargetHit(w, n, d),
      propsDamageSphere: (x, y, z, r, dmg, pow) => {
        // ≈ Crates.SetPlayerHit(true) … (false)：超武打开的箱子算玩家亲手砸的
        const gg = g as any
        gg.playerHit = true
        propsDamageSphere(x, y, z, r, dmg, pow)
        gg.playerHit = false
      },
      propsRaycast: (o, d, dist) => {
        const [p, t] = propsRaycast(o as any, d as any, dist)
        return p ? [p, t] : null
      },
      noteTrial: n => {
        if (State.trialTool && State.tool === State.trialTool) {
          Crates.noteTrialCells(n)
          Training.noteTrial(n)
        }
      },
      noteBestHit: n => Flow.noteHit(n),
      bumpCombo: () => {
        g.combo = g.comboTimer > 0 ? g.combo + 1 : 1
        g.comboTimer = CFG.Combo.window
      },
    }
  }

  /** ctx.Fx（≈ V2.TowerFx 的 M4 公共接口；Root() = 武器自己挂的场景节点） */
  private fxApi(): ArsenalFx {
    return {
      SpawnBurst: (p, r, c, l) => TowerFx.spawnBurst(p, r, c as any, l),
      SpawnRing: (p, r, c, l, q) => TowerFx.spawnRing(p, r, c as any, l, q),
      SpawnBeam: (a, b, r, c, l) => TowerFx.spawnBeam(a, b, r, c as any, l),
      SpawnArcChain: (a, b, c, s, j, l) => TowerFx.spawnArcChain(a, b, c as any, s, j, l),
      SpawnDebrisBurst: (p, n, m, s, v) => TowerFx.spawnDebrisBurst(p, n, m, s, v),
      ScreenFlash: (c, d, a) => TowerFx.screenFlash(c as any, d, a),
      Root: () => this.fxRoot,
    }
  }

  /** ≈ emitCollapseFeedback（第 603–628 行）：大规模塌落的「要塌了！×N」飘字、头顶快跑提示与震屏；返回触发了头顶提示 */
  collapseFeedback(wall: Wall, cells: WallCellRef[], showCount: number | null, doFloat: boolean, doToast: boolean): boolean {
    const g = this.g
    const n = cells.length
    if (n <= 0) return false
    const count = showCount ?? n
    if (count >= CFG.Collapse.shakeMinCells) {
      if (doFloat !== false) {
        const c = cells[max(1, floor(n / 2)) - 1]
        g.hud.float(wall.cellCenter(c.x, c.y, c.z), '要塌了！×' + count, 'warn', 26)
        g.player.addTrauma(0.15)
      }
      if (doToast !== false) {
        for (const cell of cells) {
          const p = wall.cellCenter(cell.x, cell.y, cell.z)
          if (abs(p.x - g.player.x) < 0.6 && abs(p.z - g.player.z) < 0.6) {
            g.hud.showToast('头顶要塌了！快跑！', 'warn', 1.5)
            return true
          }
        }
      }
      return false
    } else if (doFloat !== false) {
      g.player.addTrauma(0.08)
    }
    return false
  }

  // ================================================================== 模块与 ctx
  /** 这把工具对应的超级武器模块（≈ `(tool.arsenal or Tower.Active()) and TowerArsenal.Get(tool.id)`） */
  weaponOf(tool: ToolDef | null | undefined): ArsenalWeapon | null {
    if (!tool) return null
    if (!((tool as any).arsenal || Tower.active())) return null
    return TowerArsenal.get(tool.id) ?? null
  }

  /** ≈ ars_.makeCtx(tool, extra)：就地改 ctx（零每帧对象分配那部分不追求，向量直接换新对象） */
  makeCtx(tool: any, extra: CtxExtra): ArsenalCtx {
    const g = this.g
    const ctx = this.ctx
    const towerOn = Tower.active()
    const lv = towerOn
      ? ((tool.id === Tower.trialWeapon() && !TowerSave.hasWeapon(tool.id)) ? 1 : TowerSave.weaponLevel(tool.id))
      : State.toolLevelEff(tool.id)
    const level = max(1, floor(lv || 1))
    const isBoss = towerOn && TowerTune.kind(Tower.displayFloor()) === 'boss'
    let [boostDmg, boostRadius, boostRange] = State.toolBoost(tool)
    const [ultDmg, ultRadius] = State.ultBoost(tool)
    if (extra.isSkill) { boostDmg = ultDmg; boostRadius = ultRadius }
    const tune: any = towerOn ? TowerTune.tune(tool.id) : null
    const dmgMul = State.damageMul() * Buffs.damageMul()
    // K5：只在出手 / 主动 / 挥击请求时掷暴击，Update / AimText 不每帧随机
    let critMul = 1.0, isCrit = false
    if (towerOn && extra.rollCrit) [critMul, isCrit] = Tower.rollCrit()
    const eye = g.eye(), dir = g.aimDir()
    const cur = g.tools.current()
    const isEquipped = extra.equipped != null ? extra.equipped === true : (!!cur && cur.id === tool.id)
    let muz: V3 = { x: eye.x, y: eye.y, z: eye.z }
    if (isEquipped) {
      const sameStep = extra.needMuzzle === false && this.muzzleStep === ArsenalFrame.simStep && this.muzzleToolId === tool.id
      if (sameStep) {
        muz = this.muzzleValid ? this.muzzleVec : { x: eye.x + dir.x * 0.5, y: eye.y + dir.y * 0.5, z: eye.z + dir.z * 0.5 }
      } else {
        const wp = g.muzzleWorldPos()
        this.muzzleStep = ArsenalFrame.simStep
        this.muzzleToolId = tool.id
        if (wp) {
          this.muzzleValid = true
          this.muzzleVec = { x: wp.x, y: wp.y, z: wp.z }
          muz = this.muzzleVec
        } else {
          this.muzzleValid = false
          muz = { x: eye.x + dir.x * 0.5, y: eye.y + dir.y * 0.5, z: eye.z + dir.z * 0.5 }
        }
      }
    }
    const pow = g.effectivePower(tool)
    const rdt = extra.realDt != null ? extra.realDt : this.realDt
    this.st.tool = tool
    this.st.pow = pow
    this.st.towerOn = towerOn
    this.isBoss = isBoss
    ctx.origin = { x: eye.x, y: eye.y, z: eye.z }
    ctx.dir = { x: dir.x, y: dir.y, z: dir.z }
    ctx.muzzle = muz
    ctx.equipped = isEquipped
    ctx.held = isEquipped ? extra.held === true : false
    ctx.realDt = rdt
    ctx.lv = level
    ctx.level = level
    ctx.isBoss = isBoss
    const ow = ctx.owner
    ow.x = g.player.x; ow.y = g.player.y; ow.z = g.player.z
    ow.yaw = g.player.yaw; ow.pitch = g.player.pitch
    ow.lv = level; ow.level = level
    ow.isTower = towerOn; ow.isBoss = isBoss; ow.tool = tool
    const bs = ctx.boost
    bs.dmg = boostDmg * dmgMul
    bs.toolDmg = boostDmg
    bs.dmgMul = dmgMul
    bs.radius = boostRadius
    bs.ultDmg = ultDmg * dmgMul
    bs.ultRadius = ultRadius
    bs.shockMul = (tune && tune.shockMul) || (towerOn ? Tower.shockMul(tool.id) : 0) || 1.0
    bs.range = (tool.range && tool.range > 0) ? (1.0 + boostRange / tool.range) : 1.0
    bs.rangeAdd = boostRange
    bs.lv = level; bs.level = level
    bs.critMul = critMul; bs.isCrit = isCrit
    bs.critRolled = extra.rollCrit === true
    bs.power = pow
    bs.swingMul = Buffs.swingMul() * (towerOn ? Tower.swingMul() : 1.0)
    return ctx
  }

  private setExtra(equipped: boolean, held: boolean, rollCrit: boolean, needMuzzle: boolean, realDt: number | null, isSkill = false) {
    const e = this.extra
    e.equipped = equipped; e.held = held; e.rollCrit = rollCrit; e.needMuzzle = needMuzzle; e.realDt = realDt; e.isSkill = isSkill
  }

  // ================================================================== 出手
  /** onImpact 的超武分支（第 2711–2724 行）：是超级武器（含没移植的）就接管、返回 true */
  onImpact(tool: ToolDef, charge: number): boolean {
    const W = this.weaponOf(tool)
    if (!W && !(tool as any).arsenal) return false
    if (!W || typeof W.Fire !== 'function' || TowerArsenal.isDisabled(tool.id)) return true
    this.setExtra(true, false, true, true, null)
    const ctx = this.makeCtx(tool, this.extra)
    this.extra.rollCrit = false
    if (!this.g.payUpkeep(tool, ctx.muzzle as any)) return true
    TowerArsenal.safeCall(W, 'Fire', ctx, charge ?? 0)
    return true
  }

  /** onSwing 的超武分支（第 3090–3099 行） */
  onSwing(tool: ToolDef, charge?: number): boolean {
    const W = this.weaponOf(tool)
    if (!W || typeof W.Swing !== 'function' || TowerArsenal.isDisabled(tool.id)) return false
    this.setExtra(true, false, false, true, null)
    TowerArsenal.safeCall(W, 'Swing', this.makeCtx(tool, this.extra), charge ?? 0)
    return true
  }

  /** ≈ ars_.onRelease（第 3107–3118 行）：按住型切枪 / 打断时轻量收回（没有 Release 的调 Clear） */
  onRelease(tool: ToolDef) {
    const W = this.weaponOf(tool)
    if (!W || TowerArsenal.isDisabled(tool.id)) return
    if (typeof W.Release === 'function') {
      this.setExtra(true, false, false, this.extra.needMuzzle, null)
      TowerArsenal.safeCall(W, 'Release', this.makeCtx(tool, this.extra))
    } else if (typeof W.Clear === 'function') {
      TowerArsenal.safeCall(W, 'Clear')
    }
  }

  /**
   * fireUltimate 的超武分支（第 2659–2677 行）：超级武器的大招（M4b 双模武器 W.Skill）——放成功才上冷却。
   * 是超级武器就接管、返回 true（冷却检查 / nextCd 由调用方先做）
   */
  fireSkill(tool: ToolDef, cdKey: string | null, nextCd: number): boolean {
    const W = this.weaponOf(tool)
    if (!W && !(tool as any).arsenal) return false
    if (!W || typeof W.Skill !== 'function' || TowerArsenal.isDisabled(tool.id)) return true
    this.setExtra(true, false, true, true, null, true)
    const [ok, res] = TowerArsenal.safeCall(W, 'Skill', this.makeCtx(tool, this.extra))
    this.extra.rollCrit = false
    this.extra.isSkill = false
    if (!ok || res === false) return true
    if (cdKey) this.g.skillCds.set(cdKey, nextCd)
    this.g.ultCd = nextCd
    return true
  }

  // ================================================================== 每帧
  /** ≈ ars_.beginFrame(luaT0)（每帧开头，合同模式也调；队列空着时什么也不做） */
  beginFrame() {
    ArsenalSettle.beginFrame()
  }

  /** Tools.update 之前（第 5597–5604 行）：手上超武按等级同步数值（弹匣 / 冷却 / 蓄力时间），弹窗 / 加载时打断蓄力 / 按住 */
  beforeTools(actionBlocked: boolean) {
    const cur = this.g.tools.current() as any
    if (!cur || !cur.arsenal) return
    this.syncTool(cur.id)
    if (actionBlocked) this.g.tools.cancelAction()
  }

  /** ≈ syncArsenalTool（第 3256–3266 行） */
  syncTool(id: string) {
    const towerOn = Tower.active()
    const td = State.toolDef(id) as any
    if (!((td && td.arsenal) || towerOn)) return
    const W = TowerArsenal.get(id)
    if (W && typeof W.SyncStats === 'function') {
      const lv = towerOn
        ? ((id === Tower.trialWeapon() && !TowerSave.hasWeapon(id)) ? 1 : TowerSave.weaponLevel(id))
        : State.toolLevelEff(id)
      W.SyncStats(max(1, floor(lv || 1)))
    }
  }

  /**
   * 爬塔每帧（第 5670–5720 行，接在 Collapse.update 之后，代替合同模式的 pendingSettle 同步结算）：
   * 持续体 Update（手上那把，或 HasActive 的别的武器；通关卡背面也接着跑），连续工具攒下的楼每 0.15 秒 / 松手进分帧队列，推进队列
   */
  update(dt: number, realDt: number, modal: boolean, held: boolean) {
    const g = this.g
    this.realDt = realDt
    const towerOn = Tower.active()
    const playingTower = towerOn && !modal && !Tower.isCooldownPaused()
    const winContinuing = towerOn && Tower.phase() === 'win' && TowerCards.view().winOpen && !AdService.isBusy() && !g.popups.isOpen('pause')
    if (playingTower || winContinuing) {
      this.time += dt
      const cur = g.tools.current()
      const curId = cur ? cur.id : null
      for (const aw of TowerArsenal.all()) {
        if (typeof aw.Update !== 'function' || TowerArsenal.isDisabled(aw.id)) continue
        const eq = playingTower && aw.id === curId
        let active = eq
        if (!active && typeof aw.HasActive === 'function') {
          const [ok, res] = TowerArsenal.safeCall(aw, 'HasActive')
          active = ok && res === true
        }
        if (active) {
          this.setExtra(eq, eq && held, false, false, realDt)
          TowerArsenal.safeCall(aw, 'Update', dt, this.makeCtx(aw.tool, this.extra))
        }
      }
      this.extra.needMuzzle = true
      this.extra.realDt = null
    }
    g.settleTimer += realDt
    if (g.pendingSettle.size > 0 && (g.settleTimer >= 0.15 || !g.tools.isFiring())) {
      g.settleTimer = 0.0
      for (const w of Array.from(g.pendingSettle)) {
        g.pendingSettle.delete(w)
        if (g.walls.indexOf(w) >= 0) ArsenalSettle.queueTowerSettle(w)
      }
    }
    ArsenalSettle.flushSlicedSettle()
  }

  /**
   * 武器自己挂的场景节点每帧同步（粘弹 / 甩球残影；没有东西时藏起来）。
   * M4b 四把的特效节点（黑洞 / 龙卷风柱 / 空袭信标与航弹 / 蘑菇云 …，全是叠加 / 不透明的内置模型和圆环）算成世界坐标 FxInst，
   * 接在这一帧 TowerFx 的实例后面重新交一次 drawFx('towerfx')（主循环刚交过 TowerFx.list()；同一层合成一份网格，叠加 / 不透明各一次绘制、
   * 圆环用 TowerFx 的躺平圆环），不另开一层、不动渲染层
   */
  syncFx() {
    const g = this.g
    const root = this.fxRoot
    const has = root.count() > 0
    if (has || this.fxShown) {
      if (!this.fxHandle) this.fxHandle = g.world.addModel(root.node, 'world')
      if (has !== this.fxShown) { g.world.setVisible(this.fxHandle, has); this.fxShown = has }
      if (has || root.dirty) g.world.updateModel(this.fxHandle, root.node)
      root.dirty = false
    }
    const m4b = !this.m4bScene.empty()
    if (m4b || this.m4bShown) {
      const list = this.m4bScene.collect()
      const buf = this.towerFxBuf
      buf.length = 0
      for (const i of TowerFx.list()) buf.push(i)
      for (const i of list) buf.push(i)
      g.world.drawFx('towerfx', buf)
      this.m4bShown = m4b
      if (list.length > this.m4bPeak) this.m4bPeak = list.length
    }
  }

  // ================================================================== 爬塔模式统一进分帧队列的几处
  /** ≈ ars_.queueTowerSettle（范围爆破 / 脉冲 / 震裂区 / 连续工具） */
  queueTowerSettle(w: Wall) { ArsenalSettle.queueTowerSettle(w) }

  /** ≈ ars_.recordCellsUsed（范围爆破打碎的格子也算进每帧预算） */
  recordCellsUsed(n: number) { ArsenalFrame.recordCellsUsed(n) }

  /**
   * settleStructure 的爬塔分支（第 634–709 行）：这栋楼在分帧队列里有任务就标脏 / 要求重排（不同步算），否则同步算一遍支撑；
   * 塌下来的格子记进每帧预算；跨楼支撑接着算；算完记为「干净」。
   * 和原版的差别：原版给 12 毫秒期限（超时把碎块多算的那一两轮推到下一帧、别的楼进队列），233 的 solveSupport 一口气算完（PLAN 第 6 节）
   */
  settleStructure(w: Wall): WallCellRef[] {
    const g = this.g
    const S = ArsenalSettle
    if (!w._settling) S.lastSettleIntercepted = false
    const [intercepted, hasOther] = S.markWallDirtyInSliced(w)
    if (intercepted) {
      if (!w._settling) S.lastSettleIntercepted = true
      return []
    }
    if (hasOther) {
      S.clearDeferred(w, null)
      S.enqueueSlicedSettle(w, S.sliceDefault, false, null)
      if (!w._settling) S.lastSettleIntercepted = true
      return []
    }
    S.clearDeferred(w, null)
    if (w === g.site.main && g.tryTopple(w)) {
      if (!w.cleared && w.solid <= w.total * CFG.ClearThreshold) g.onMainCleared(w)
      return []
    }
    const fallen = w.solveSupport()
    S.syncSettleFrame = g.frame
    S.towerSettleFrame = g.frame
    if (fallen.length > 0) {
      Training.noteFall(w.name, fallen.length)
      Collapse.spawn(w, fallen, 1.0)
      Flow.noteCells(fallen.length * w.vol)
      ArsenalFrame.recordCellsUsed(fallen.length)
      Flow.noteCollapse(fallen.length)
      g.hurtProtected(w, fallen.length)
    }
    if (w === g.site.main && !w.cleared && w.solid <= w.total * CFG.ClearThreshold) g.onMainCleared(w)
    if (fallen.length > 0 || w.attachChanged) {
      for (const dep of g.district.dependentsOf(w as any) as unknown as Wall[]) {
        if (dep !== w && !dep._settling) {
          dep._settling = true
          this.settleStructure(dep)
          dep._settling = false
        }
      }
    }
    S.syncWallClean(w, null)
    return fallen
  }

  /**
   * 出手砸墙之后的塌落（第 3020–3035、3078–3084 行，爬塔）：连续工具直接进队列；挥击同步算，被分帧队列拦下就把「要塌了」提示推迟到真掉下来。
   * 返回同步塌下来的格子（调用方照旧出提示）
   */
  meleeSettle(wall: Wall, auto: boolean): WallCellRef[] {
    let fallen: WallCellRef[] = []
    let async = false
    if (auto) {
      ArsenalSettle.queueTowerSettle(wall)
      async = true
    } else {
      fallen = this.settleStructure(wall)
      async = fallen.length === 0 && ArsenalSettle.lastSettleIntercepted
    }
    if (fallen.length === 0 && async) ArsenalSettle.setImpactFeedback(wall, 'pending')
    return fallen
  }

  /** onChunkImpact 的爬塔分支（第 3159–3186 行）：受每帧 3000 格预算和碎块自带的配额来源约束，deferSettle 进分帧队列 */
  chunkImpact(x: number, y: number, z: number, radius: number, damage: number, srcQuota: any) {
    const g = this.g
    const S = ArsenalSettle
    const inTransit = Tower.inTransit()
    let remCap = ArsenalFrame.remainingCellBudget(null, srcQuota)
    for (const w of g.walls.slice()) {
      if (remCap <= 0) break
      if (inTransit && !g.isCurrentTowerPlotWall(w)) continue
      const curCap = min(remCap, ArsenalFrame.quotaRemaining(srcQuota) ?? remCap)
      if (curCap <= 0) continue
      const mask = S.beginNilCleanTrack(w, srcQuota ?? null)
      const r = w.applyDamage(x, y + 0.12, z, radius, damage, 3, null, null, null, null, curCap)
      S.endNilCleanTrack(w, srcQuota ?? null, mask)
      g.finishTransitIfTargetHit(w, r.destroyed.length, r.damaged)
      const n = r.destroyed.length
      if (n > 0) {
        remCap -= n
        ArsenalFrame.recordCellsUsed(n)
        ArsenalFrame.consumeQuota(srcQuota, n)
        S.finishHit(w, r.destroyed, 0, 1, 0, { power01: 0.4, valueMul: 1.0, deferSettle: true, quota: srcQuota ?? null })
      }
    }
  }

  /** ≈ ars_.clear(true)（第 1430–1482 行的队列 / 预算 / 持续体部分；大招 / 出手冷却在 game.clearTowerSkillCds） */
  clear() {
    TowerArsenal.clearAll()
    ArsenalSettle.clear()
    ArsenalFrame.frameCellsUsed = 0
    ArsenalFrame.frameSolveUsed = 0
    ArsenalFrame.maxSlicedCells = 0
    ArsenalFrame.frameCap = ArsenalFrame.frameBudget
    ArsenalFrame.lastBossQuota = null
    this.muzzleStep = -1
    this.muzzleToolId = null
    this.muzzleValid = false
    this.fxRoot.clear()
    this.m4bScene.clear() // 各武器 Clear 已经删了自己的节点（Shared.removeFxNode），这里兜底
    this.syncFx()
  }

  // ================================================================== 准星、模型
  /** 准星文字（第 5923–5934 行）：超武有自己的说法（集束枪「粘弹 n/m」/「装弹中」），不是警告时盖掉 */
  aimText(tool: any, aim: { text?: string; warn: boolean }) {
    if (!tool || !tool.arsenal || aim.warn || TowerArsenal.isDisabled(tool.id)) return
    const W = TowerArsenal.get(tool.id)
    if (!W || typeof W.AimText !== 'function') return
    this.setExtra(true, false, false, false, null)
    const [ok, txt] = TowerArsenal.safeCall(W, 'AimText', this.makeCtx(tool, this.extra))
    this.extra.needMuzzle = true
    if (ok && txt) aim.text = txt
  }

  /** 是不是有 .glb 模型的超级武器 */
  hasMesh(id: string): boolean { return WEAPON_GLB[id] != null && arsenalPorted(id) }

  /**
   * 第一人称模型（≈ Tools.lua ensureArsenalModel → W.BuildView → TowerArsenal.BuildMeshView）：几何读到了建正式模型，
   * 没读到先开始读（懒加载）、给占位模型（≈ buildFallbackModel），读到后主循环把占位换掉
   */
  buildView(id: string, holder: ModelNode, P: Palette, data: WeaponMeshData | undefined): { model: ModelNode; fallback: boolean } | null {
    const W = TowerArsenal.get(id)
    if (!W) return null
    if (data && W.viewSpec) return { model: buildArsenalMeshView(W.viewSpec, holder, P, data), fallback: false }
    // M4b 四把：自建调色板 + Shared.BuildWeaponView（原版 W.BuildView，不走 BuildMeshView）
    if (data && typeof W.BuildView === 'function') return { model: W.BuildView(holder, P, data), fallback: false }
    if (!data && WEAPON_GLB[id] && !this.meshReq.has(id)) {
      this.meshReq.add(id)
      this.g.loadWeaponMesh(id)
    }
    return { model: buildArsenalFallback(id, holder, P), fallback: true }
  }

  /** glow 槽每帧呼吸（≈ Tools.lua 第 1672–1680 行：MatEmissiveColor = colors.glow × pulse） */
  syncGlow(id: string, model: ModelNode, pulse: number) {
    const W = TowerArsenal.peek(id)
    const c = W && W.colors ? W.colors.glow : null
    if (!c) return
    for (const ch of arsenalGlowChannels(model)) setGlowPulse(ch, c, pulse)
  }

  /** 调试 / 测试（≈ GameDebug 的 ars_ 统计） */
  stats() {
    const k = ArsenalSettle.seqKeyCounts()
    return {
      frameCellsUsed: ArsenalFrame.frameCellsUsed, maxSlicedCells: ArsenalFrame.maxSlicedCells, simStep: ArsenalFrame.simStep,
      sliced: ArsenalSettle.jobs().length, deferred: k.deferred, hitSeqKeys: k.hitSeq, settledSeqKeys: k.settledSeq,
      fxNodes: this.fxRoot.count(), m4bPeak: this.m4bPeak, time: this.time,
      bossQuotaUsed: ArsenalFrame.lastBossQuota ? ArsenalFrame.lastBossQuota.used : 0, bossQuotaCap: ArsenalFrame.lastBossQuota ? ArsenalFrame.lastBossQuota.cap : 0,
    }
  }
}
