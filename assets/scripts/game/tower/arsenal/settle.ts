// 爬塔分帧塌落队列 ≈ 原版 2bf27d7 main.lua 的 ars_ 队列部分（第 1062–2040 行；预算 / 配额句柄在 ../arsenal-frame.ts 的 ArsenalFrame）：
//   · sliced：按墙排队的塌落任务（同一栋楼 × 同一个配额来源一条），先用 Wall 的只读分析器（beginAnalyzeSupport / stepAnalyzeSupport）
//     按工作量分帧算出失去支撑的格子，再按 8³ 块分批 detachCells + Collapse.spawn（每帧共用 3000 格预算、配额句柄另算上限）；
//   · deferred：超武命中带 deferSettle 的楼先挂着，3 帧后才进队（同一波连打只算一次支撑）；
//   · hitSeq / settledSeq / settledDmgSeq / settledSolid：按「墙 × 配额来源」记打过几次、算到第几次，判断算到一半又被打了要不要重算；
//   · impactFeedback：分帧塌落时「要塌了！×N」飘字 / 头顶快跑提示 / 震屏推迟到格子真掉下来那一帧；
//   · 爬塔模式下 settleStructure（巨锤 / 炸药）、范围爆破、塌落砸击、连续工具攒下的楼都进这一个队列（原版 F8 / P2–P4）。
// 纯逻辑（不 import 'cc'）：场景那一半（倾倒判定、拆平判定、跨楼支撑、Collapse.spawn、统计、飘字）由 SettleHost 注入，主循环接在 main/arsenal-glue.ts。
// 和原版的差别：
//   · 原版这些表是弱键表、用 pairs 遍历（同一帧多栋楼同时到期时谁先进队不定）；这里用 Map（按插入先后），对拍剧本避开了多栋同帧到期的先后。
//   · 时间预算（每次 6 毫秒、整帧 18 毫秒、os.clock）走 host.clock()（秒）；测试里给常数时钟 = 不按时间截断，只按格数 / 工作量预算。
//   · 原版 detachBuf / batchBuf 复用一张表；这里每批新建数组（Collapse.spawn 会留着格子列表）。
import { ArsenalFrame, ArsenalQuota } from '../arsenal-frame'
import type { Wall, WallCellRef, SupportAnalyzer } from '../../wall'

const max = Math.max, min = Math.min, floor = Math.floor

/** 主循环提供的场景接口（≈ main.lua 里被 ars_ 调到的那些局部函数） */
export interface SettleHost {
  /** V2.Tower.Active() */
  towerOn(): boolean
  /** 主循环帧号 frame_ */
  frame(): number
  /** os.clock()（秒） */
  clock(): number
  /** w.node and w.node.parent：墙还在场景里 */
  isLive(w: Wall): boolean
  /** w == Site.main and tryTopple(w)（水塔 / 烟囱倾倒判定；不是主楼返回 false） */
  tryToppleMain(w: Wall): boolean
  /** w == Site.main and not w.cleared and w.solid <= w.total * ClearThreshold → onMainCleared(w) */
  checkMainCleared(w: Wall): void
  /** District.DependentsOf(w) */
  dependentsOf(w: Wall): Wall[]
  /** applyFallenSlice 的前半：Training.Note("fall")、Collapse.Spawn(w, slice, 1.0, quota)、addCellsStat、hurtProtected */
  spawnFallen(w: Wall, slice: WallCellRef[], quota: ArsenalQuota | null): void
  /** emitCollapseFeedback(wall, cells, showCount, doFloatAndTrauma, doOverheadToast) → 触发了头顶快跑提示 */
  collapseFeedback(w: Wall, cells: WallCellRef[], showCount: number, doFloat: boolean, doToast: boolean): boolean
  /** isLastSlice 时：Tower.MaxStat("bigCollapse", n) / 合同 State.stats.bigCollapse */
  noteBigCollapse(n: number): void
  /** finishHit：scatter(w, destroyed, nx, max(0.35, ny), nz, power01, valueMul) */
  scatter(w: Wall, destroyed: WallCellRef[], nx: number, ny: number, nz: number, power01: number, valueMul: number): void
  /** finishHit：lootSafes + addCellsStat(n × vol) + hurtProtected */
  afterHit(w: Wall, destroyed: WallCellRef[]): void
  /** pendingSettle_[w] = nil（无配额来源进队时） */
  clearPendingSettle(w: Wall): void
  /** Config.Collapse.shakeMinCells */
  shakeMinCells: number
  /** Config.Collapse.blockSize */
  blockSize: number
}

/** 一条塌落任务（≈ ars_.sliced 里的 job） */
export interface SettleJob {
  wall: Wall
  maxPerFrame: number | null
  solved: boolean
  quota: ArsenalQuota | null
  solver?: SupportAnalyzer | null
  startHitSeq?: number
  dirty?: boolean
  requeue?: boolean
  toppleChecked?: boolean
  groups?: WallCellRef[][]
  cursor?: number
  total?: number
  detachedTotal?: number
  stepLimitStep?: number
  stepLimit?: number | null
  stepUsed?: number
}

type QKey = ArsenalQuota | typeof NO_QUOTA
/** 无配额来源的键（≈ ars_.NO_QUOTA） */
const NO_QUOTA = { noQuota: true } as const
const qk = (q: ArsenalQuota | null | undefined): QKey => (q != null ? q : NO_QUOTA)

let host_: SettleHost | null = null
let sliced_: SettleJob[] = []
let deferred_ = new Map<Wall, Map<QKey, { dueStep: number; quota: ArsenalQuota | null }>>()
let hitSeq_ = new Map<Wall, Map<QKey, number>>()
let settledSeq_ = new Map<Wall, Map<QKey, number>>()
let settledDmgSeq_ = new Map<Wall, number | undefined>()
let settledSolid_ = new Map<Wall, number>()
let impactFeedback_ = new Map<Wall, string>()

function H(): SettleHost {
  if (!host_) throw new Error('ArsenalSettle.setHost 还没接')
  return host_
}

function mapGet<K, V>(m: Map<K, Map<QKey, V>>, w: K, q: ArsenalQuota | null | undefined): V | undefined {
  const t = m.get(w)
  return t ? t.get(qk(q)) : undefined
}

export const ArsenalSettle = {
  NO_QUOTA,
  /** 每次调用的格数默认上限 = 每帧预算（≈ ars_.sliceDefault） */
  get sliceDefault(): number { return ArsenalFrame.sliceDefault },
  frameSolveUsed: 0,
  frameStartClock: 0.0,
  frameLuaT0: 0.0 as number | null,
  frameSettleElapsed: 0.0,
  frameSettleSteps: 0,
  settleStallFrames: 0,
  settleStallLastStep: -1,
  syncSettleFrame: -1,
  towerSettleFrame: -1,
  /** settleStructure 被分帧队列拦下（≈ ars_.lastSettleIntercepted） */
  lastSettleIntercepted: false,

  setHost(h: SettleHost | null): void { host_ = h },

  /** 队列（只读给调试 / 测试） */
  jobs(): readonly SettleJob[] { return sliced_ },
  deferredCount(): number { let n = 0; for (const [, t] of deferred_) n += t.size; return n },
  impactFeedback(w: Wall): string | undefined { return impactFeedback_.get(w) },
  setImpactFeedback(w: Wall, v: string | null): void { if (v == null) impactFeedback_.delete(w); else impactFeedback_.set(w, v) },
  /** 只看计数（调试 / 测试；≈ GameDebug 的 hitSeqKeys / settledSeqKeys / deferredKeys） */
  seqKeyCounts(): { hitSeq: number; settledSeq: number; deferred: number } {
    let hs = 0, ss = 0
    for (const [, t] of hitSeq_) hs += t.size
    for (const [, t] of settledSeq_) ss += t.size
    return { hitSeq: hs, settledSeq: ss, deferred: ArsenalSettle.deferredCount() }
  },

  getHitSeq(w: Wall, q: ArsenalQuota | null): number { return mapGet(hitSeq_, w, q) ?? 0 },
  bumpHitSeq(w: Wall | null, q: ArsenalQuota | null): void {
    if (!w) return
    let t = hitSeq_.get(w)
    if (!t) { t = new Map(); hitSeq_.set(w, t) }
    const sk = qk(q)
    t.set(sk, (t.get(sk) ?? 0) + 1)
  },
  getSettledSeq(w: Wall, q: ArsenalQuota | null): number { return mapGet(settledSeq_, w, q) ?? 0 },
  getDeferred(w: Wall, q: ArsenalQuota | null) { return mapGet(deferred_, w, q) },
  setDeferred(w: Wall | null, q: ArsenalQuota | null, dueStep: number): void {
    if (!w) return
    let t = deferred_.get(w)
    if (!t) { t = new Map(); deferred_.set(w, t) }
    t.set(qk(q), { dueStep, quota: q })
  },
  clearDeferred(w: Wall | null, q: ArsenalQuota | null): void {
    if (!w) return
    const t = deferred_.get(w)
    if (!t) return
    t.delete(qk(q))
    if (t.size === 0) deferred_.delete(w)
  },

  /** ≈ beginNilCleanTrack：有配额来源的伤害开始前，记下这栋楼对「无配额来源」算不算干净（1 = damageSeq、2 = solid） */
  beginNilCleanTrack(w: Wall | null, q: ArsenalQuota | null): number {
    if (q == null || !w) return 0
    const dmgClean = (w.damageSeq === undefined) || (w.damageSeq === settledDmgSeq_.get(w))
    const solidClean = (settledSolid_.get(w) === w.solid) || (!settledSolid_.has(w) && w.damageSeq === undefined)
    return (dmgClean ? 1 : 0) + (solidClean ? 2 : 0)
  },
  /** ≈ endNilCleanTrack：有配额来源的伤害打完，原来干净的那一项跟着更新（不让它误触发无配额 Settle） */
  endNilCleanTrack(w: Wall | null, q: ArsenalQuota | null, mask: number): void {
    if (q == null || !w || mask === 0) return
    if (mask & 1) settledDmgSeq_.set(w, w.damageSeq)
    if (mask & 2) settledSolid_.set(w, w.solid)
  },

  /** 每帧开头（≈ ars_.beginFrame(luaT0)） */
  beginFrame(luaT0?: number | null): void {
    ArsenalFrame.beginFrame()
    ArsenalSettle.frameSolveUsed = 0
    const nowClk = H().clock()
    ArsenalSettle.frameStartClock = nowClk
    ArsenalSettle.frameLuaT0 = luaT0 ?? nowClk
    ArsenalSettle.frameSettleElapsed = 0.0
    ArsenalSettle.frameSettleSteps = 0
    ArsenalSettle.syncSettleFrame = -1
  },

  /** 爬塔模式统一入队（≈ ars_.queueTowerSettle） */
  queueTowerSettle(w: Wall | null): void {
    if (!w || !H().isLive(w)) return
    ArsenalSettle.bumpHitSeq(w, null)
    ArsenalSettle.clearDeferred(w, null)
    ArsenalSettle.enqueueSlicedSettle(w, ArsenalSettle.sliceDefault, false, null)
    for (const job of sliced_) if (job.wall === w && job.quota != null && !job.solved && job.solver) job.dirty = true
  },

  /** settleStructure 进来时：这栋楼已经有分帧任务了就标脏 / 要求重排（≈ ars_.markWallDirtyInSliced）→ [有无配额任务, 有配额任务] */
  markWallDirtyInSliced(w: Wall | null): [boolean, boolean] {
    if (!w) return [false, false]
    let foundNoQuota = false, foundOtherSource = false
    for (const job of sliced_) {
      if (job.wall !== w) continue
      if (job.quota == null) {
        foundNoQuota = true
        if (!job.solved) { if (job.solver) job.dirty = true } else job.requeue = true
      } else {
        foundOtherSource = true
        if (!job.solved && job.solver) job.dirty = true
      }
    }
    ArsenalSettle.bumpHitSeq(w, null)
    return [foundNoQuota, foundOtherSource]
  },

  purgeWallSourceSeq(w: Wall | null, q: ArsenalQuota | null): void {
    if (!w) return
    const sk = qk(q)
    const hs = hitSeq_.get(w)
    if (hs) { hs.delete(sk); if (hs.size === 0) hitSeq_.delete(w) }
    const ss = settledSeq_.get(w)
    if (ss) { ss.delete(sk); if (ss.size === 0) settledSeq_.delete(w) }
  },

  /** 配额作废时清掉它的待塌任务（≈ retireQuota 里清 deferred / sliced / hitSeq / settledSeq 那几段；ArsenalFrame.onRetire 调） */
  onQuotaRetired(q: ArsenalQuota): void {
    for (const [dw, bySrc] of Array.from(deferred_)) {
      bySrc.delete(q)
      if (bySrc.size === 0) deferred_.delete(dw)
    }
    for (let i = sliced_.length - 1; i >= 0; i--) if (sliced_[i].quota === q) sliced_.splice(i, 1)
    for (const [w, t] of Array.from(hitSeq_)) { t.delete(q); if (t.size === 0) hitSeq_.delete(w) }
    for (const [w, t] of Array.from(settledSeq_)) { t.delete(q); if (t.size === 0) settledSeq_.delete(w) }
  },

  /** ≈ ars_.syncWallClean */
  syncWallClean(w: Wall | null, q: ArsenalQuota | null): void {
    if (!w) return
    ArsenalSettle.purgeWallSourceSeq(w, q)
    if (q == null) {
      settledDmgSeq_.set(w, w.damageSeq)
      settledSolid_.set(w, w.solid)
    }
  },

  /**
   * 取消一栋楼的塌落（≈ ars_.cancelWallSettle）：onlyQuota 不给 = 所有来源；给 NO_QUOTA = 只取消无配额来源；给配额 = 只取消那个配额的
   * （那个配额已经用完时直接作废它）。markClean = 当作已经算干净了
   */
  cancelWallSettle(w: Wall | null, markClean: boolean, onlyQuota?: QKey | null): void {
    if (!w) return
    const allSources = onlyQuota == null
    // 原版第 1340 行 `local targetQ = (onlyQuota == ars_.NO_QUOTA) and nil or onlyQuota`：Lua 的 a and nil or b 恒等于 b，
    // 所以传 NO_QUOTA 时 targetQ 还是 NO_QUOTA（不是 nil）——无配额任务（job.quota 是 nil）不会被删、飘字状态不清、
    // markClean 时不同步 settledDmgSeq / settledSolid。照搬（PLAN 第 6 节；正常流程走不到：NO_QUOTA 只在 markClean 的两处传进来）
    const targetQ: any = allSources ? null : onlyQuota
    if (!allSources && targetQ != null && !markClean) {
      const rem = ArsenalFrame.quotaRemaining(targetQ)
      if (rem != null && rem <= 0) { ArsenalFrame.retireQuota(targetQ); return }
    }
    if (deferred_.has(w)) {
      if (allSources) deferred_.delete(w)
      else ArsenalSettle.clearDeferred(w, targetQ)
    }
    for (let i = sliced_.length - 1; i >= 0; i--) {
      const job = sliced_[i]
      if (job.wall === w && (allSources || job.quota === targetQ)) sliced_.splice(i, 1)
    }
    if (allSources || targetQ == null) impactFeedback_.delete(w)
    if (markClean) {
      if (allSources) {
        hitSeq_.delete(w)
        settledSeq_.delete(w)
        settledDmgSeq_.set(w, w.damageSeq)
        settledSolid_.set(w, w.solid)
      } else {
        ArsenalSettle.syncWallClean(w, targetQ)
      }
    } else if (!allSources && targetQ != null) {
      ArsenalSettle.purgeWallSourceSeq(w, targetQ)
    }
  },

  /** 按 8³ 块分组（≈ ars_.buildBatches；同一块的格子一批掉，块按第一次出现的先后） */
  buildBatches(w: Wall, fallen: readonly WallCellRef[]): WallCellRef[][] {
    const B = H().blockSize
    const blocks = new Map<number, WallCellRef[]>()
    const groups: WallCellRef[][] = []
    for (const c of fallen) {
      const k = w.groupKey(c, B)
      let list = blocks.get(k)
      if (!list) { list = []; blocks.set(k, list); groups.push(list) }
      list.push(c)
    }
    return groups
  },

  /** 一批格子真掉下来之后（≈ ars_.applyFallenSlice） */
  applyFallenSlice(w: Wall, slice: WallCellRef[], isLastSlice: boolean, totalFallen: number, quota: ArsenalQuota | null, keepFeedback: boolean): void {
    const h = H()
    if (!h.isLive(w)) return
    const n = slice.length
    if (n > 0) h.spawnFallen(w, slice, quota)
    if (quota == null && impactFeedback_.has(w)) {
      const st = impactFeedback_.get(w)
      if (n > 0 && totalFallen >= h.shakeMinCells) {
        const needFloat = st === 'pending'
        const toasted = h.collapseFeedback(w, slice, totalFallen, needFloat, st !== 'done')
        if (toasted) impactFeedback_.set(w, 'done')
        else if (needFloat) impactFeedback_.set(w, 'floated')
      } else if (isLastSlice && totalFallen > 0 && st === 'pending') {
        h.collapseFeedback(w, slice, totalFallen, true, false)
      }
      if (isLastSlice && !keepFeedback) impactFeedback_.delete(w)
    }
    if (isLastSlice) {
      if (totalFallen > 0) h.noteBigCollapse(totalFallen)
      h.checkMainCleared(w)
    }
  },

  /** ≈ ars_.requeueIfMissed：算的过程中又被打过的，算完再排一次 */
  requeueIfMissed(q: SettleJob[], w: Wall, job: SettleJob): void {
    if (!job.requeue || !w || !H().isLive(w) || (w.solid ?? 0) <= 0) return
    for (const ex of q) if (ex.wall === w && ex.quota === job.quota && !ex.solved) return
    q.push({ wall: w, maxPerFrame: job.maxPerFrame, solved: false, quota: job.quota })
  },

  /** ≈ ars_.markWallSettledClean */
  markWallSettledClean(w: Wall, job: SettleJob): void {
    if (!w || job.requeue) return
    const q = job.quota
    if (ArsenalSettle.getHitSeq(w, q) === (job.startHitSeq ?? 0)) {
      ArsenalSettle.purgeWallSourceSeq(w, q)
      if (q == null) {
        settledDmgSeq_.set(w, w.damageSeq)
        settledSolid_.set(w, w.solid)
      }
    }
  },

  /** 这栋楼要不要（对这个配额来源）重算支撑（≈ ars_.shouldSettleWall） */
  shouldSettleWall(w: Wall, q: ArsenalQuota | null): boolean {
    if (!w || !H().isLive(w) || (w.solid ?? 0) <= 0) return false
    if (ArsenalSettle.getDeferred(w, q) !== undefined) return true
    if (ArsenalSettle.getHitSeq(w, q) !== ArsenalSettle.getSettledSeq(w, q)) return true
    if (q == null) {
      if (w.damageSeq !== undefined && w.damageSeq !== settledDmgSeq_.get(w)) return true
      if (settledSolid_.has(w) && settledSolid_.get(w) !== w.solid) return true
    }
    return false
  },

  /** 推进分帧塌落（≈ ars_.flushSlicedSettle）：budgetOverride = 这次调用最多掉几格（ctx.Settle 传）；返回这次真掉的格数 */
  flushSlicedSettle(budgetOverride?: number | null): number {
    const h = H()
    const AF = ArsenalFrame
    if (deferred_.size > 0) {
      const due: { w: Wall; sk: QKey; quota: ArsenalQuota | null }[] = []
      for (const [dw, bySrc] of deferred_) {
        for (const [sk, info] of bySrc) if (AF.simStep >= info.dueStep) due.push({ w: dw, sk, quota: info.quota })
      }
      for (const it of due) {
        ArsenalSettle.clearDeferred(it.w, it.quota)
        const qRem = AF.quotaRemaining(it.quota)
        if (qRem != null && qRem <= 0) ArsenalSettle.cancelWallSettle(it.w, false, it.sk)
        else ArsenalSettle.enqueueSlicedSettle(it.w, ArsenalSettle.sliceDefault, false, it.quota)
      }
    }
    const q = sliced_
    if (q.length === 0) {
      ArsenalSettle.settleStallFrames = 0
      ArsenalSettle.settleStallLastStep = -1
      return 0
    }
    const callMax = budgetOverride != null ? max(0, floor(budgetOverride)) : null
    if (callMax === 0) return 0
    const towerOn = h.towerOn()
    const stallFrames = ArsenalSettle.settleStallFrames
    const forceProgress = towerOn && stallFrames >= 3
    if (towerOn && ArsenalSettle.syncSettleFrame === h.frame() && !forceProgress) {
      if (ArsenalSettle.settleStallLastStep !== AF.simStep) {
        ArsenalSettle.settleStallLastStep = AF.simStep
        ArsenalSettle.settleStallFrames = stallFrames + 1
      }
      return 0
    }
    const clock0 = h.clock()
    const solveCap = max(((callMax != null && callMax > 0) ? callMax : ArsenalSettle.sliceDefault) * 3, 6000)
    let totalProcessed = 0
    let madeProgress = false
    while (q.length > 0) {
      const nowClk = h.clock()
      const elapsedTotal = ArsenalSettle.frameSettleElapsed + (nowClk - clock0)
      const frameElapsed = ArsenalSettle.frameLuaT0 != null ? (nowClk - ArsenalSettle.frameLuaT0) : elapsedTotal
      const canBypassTime = ArsenalSettle.frameSettleSteps === 0 || (forceProgress && !madeProgress)
      if (towerOn && !canBypassTime && (elapsedTotal >= 0.006 || frameElapsed >= 0.018)) break
      let job: SettleJob | null = q[0]
      const w = job.wall
      const jq = job.quota
      const jqRem = AF.quotaRemaining(jq)
      if (!w || !h.isLive(w) || (!job.solved && (w.solid ?? 0) <= 0)) {
        ArsenalSettle.purgeWallSourceSeq(w, jq)
        ArsenalSettle.clearDeferred(w, jq)
        if (jq == null && w) impactFeedback_.delete(w)
        q.shift()
      } else if (jqRem != null && jqRem <= 0) {
        q.shift()
        ArsenalSettle.cancelWallSettle(w, false, jq)
      } else {
        if (!job.solved) {
          if (!job.toppleChecked) {
            job.toppleChecked = true
            if (h.tryToppleMain(w)) {
              deferred_.delete(w)
              hitSeq_.delete(w)
              settledSeq_.delete(w)
              h.checkMainCleared(w)
              q.shift()
              ArsenalSettle.frameSettleSteps++
              madeProgress = true
              job = null
            }
          }
          if (job) {
            const remWork = solveCap - ArsenalSettle.frameSolveUsed
            if (remWork <= 0) break
            if (!job.solver) {
              job.startHitSeq = ArsenalSettle.getHitSeq(w, jq)
              job.solver = w.beginAnalyzeSupport()
            }
            const [doneSolve, fallenRes, usedWork] = w.stepAnalyzeSupport(job.solver, remWork)
            ArsenalSettle.frameSolveUsed += max(1, usedWork || 1)
            if (towerOn) ArsenalSettle.towerSettleFrame = h.frame()
            ArsenalSettle.frameSettleSteps++
            madeProgress = true
            if (!doneSolve) break
            const fallen = fallenRes || []
            job.solved = true
            job.solver = null
            if (job.dirty || ArsenalSettle.getHitSeq(w, jq) !== (job.startHitSeq ?? 0)) job.requeue = true
            job.dirty = undefined
            ArsenalSettle.clearDeferred(w, jq)
            job.groups = ArsenalSettle.buildBatches(w, fallen)
            job.cursor = 0
            job.total = fallen.length
            job.detachedTotal = 0
            if (job.total === 0) {
              ArsenalSettle.applyFallenSlice(w, [], true, 0, jq, !!job.requeue)
              if (w.attachChanged) {
                for (const dep of h.dependentsOf(w)) {
                  if (dep !== w && !dep._settling) q.push({ wall: dep, maxPerFrame: job.maxPerFrame, solved: false, quota: jq })
                }
              }
              q.shift()
              ArsenalSettle.markWallSettledClean(w, job)
              ArsenalSettle.requeueIfMissed(q, w, job)
              job = null
            }
          }
        }
        if (job && job.solved && job.groups) {
          const remFrame = max(0, (AF.frameCap ?? AF.frameBudget) - AF.frameCellsUsed)
          let stepAvail = remFrame
          if (job.stepLimitStep === AF.simStep && job.stepLimit != null) stepAvail = max(0, job.stepLimit - (job.stepUsed ?? 0))
          const callAvail = callMax != null ? max(0, callMax - totalProcessed) : remFrame
          const jobPerFrame = callMax != null ? (AF.frameCap ?? AF.frameBudget) : (job.maxPerFrame ?? ArsenalSettle.sliceDefault)
          const qAvail = AF.quotaRemaining(jq)
          let avail = min(remFrame, stepAvail, callAvail, jobPerFrame)
          if (qAvail != null) avail = min(avail, qAvail)
          if (avail <= 0) {
            if (qAvail != null && qAvail <= 0) {
              q.shift()
              ArsenalSettle.cancelWallSettle(w, false, jq)
            } else {
              break
            }
          } else {
            const batch: WallCellRef[] = []
            while (job.cursor! < job.groups.length) {
              const grp = job.groups[job.cursor!]
              if (batch.length + grp.length <= avail) {
                for (const c of grp) batch.push(c)
                job.cursor!++
              } else if (batch.length === 0 && totalProcessed === 0 && grp.length > avail
                && (AF.frameCellsUsed === 0 || (callMax != null && callMax <= avail) || (qAvail != null && qAvail <= avail))) {
                // 仅当调用方传入极端小于单块 8³ 上限的配额或剩余配额收尾时按可用配额截断，确保严格不超配额
                for (let i = 0; i < avail; i++) batch.push(grp[i])
                job.groups[job.cursor!] = grp.slice(avail)
                break
              } else {
                break
              }
            }
            if (batch.length === 0) break
            // 与 Collapse.spawn 同帧从网格原子剥离本批格子（空洞与掉落同帧出现，且 8³ 整块不被拆散）
            const nilMask = ArsenalSettle.beginNilCleanTrack(w, jq)
            const detached = w.detachCells(batch)
            ArsenalSettle.endNilCleanTrack(w, jq, nilMask)
            const actualN = detached.length
            AF.recordCellsUsed(actualN)
            AF.consumeQuota(jq, actualN)
            if (towerOn) ArsenalSettle.towerSettleFrame = h.frame()
            ArsenalSettle.frameSettleSteps++
            madeProgress = true
            totalProcessed += actualN
            if (job.stepLimitStep !== AF.simStep) {
              job.stepLimitStep = AF.simStep
              job.stepUsed = 0
              job.stepLimit = null
            }
            job.stepUsed = (job.stepUsed ?? 0) + actualN
            job.detachedTotal = (job.detachedTotal ?? 0) + actualN
            const qExhausted = jq != null && (AF.quotaRemaining(jq) ?? 0) <= 0
            const done = (job.cursor! >= job.groups.length) || qExhausted
            ArsenalSettle.applyFallenSlice(w, detached, done, job.detachedTotal, jq, done && !qExhausted ? !!job.requeue : false)
            if (done) {
              if (!qExhausted && (job.detachedTotal > 0 || w.attachChanged)) {
                for (const dep of h.dependentsOf(w)) {
                  if (dep !== w && !dep._settling) q.push({ wall: dep, maxPerFrame: job.maxPerFrame, solved: false, quota: jq })
                }
              }
              q.shift()
              if (qExhausted) {
                job.requeue = undefined
                ArsenalSettle.cancelWallSettle(w, false, jq)
              } else {
                ArsenalSettle.markWallSettledClean(w, job)
                ArsenalSettle.requeueIfMissed(q, w, job)
              }
            } else {
              break
            }
          }
        }
      }
    }
    ArsenalSettle.frameSettleElapsed += h.clock() - clock0
    if (q.length === 0 || madeProgress || ArsenalSettle.frameSettleSteps > 0) {
      ArsenalSettle.settleStallFrames = 0
      ArsenalSettle.settleStallLastStep = -1
    } else if (ArsenalSettle.settleStallLastStep !== AF.simStep) {
      ArsenalSettle.settleStallLastStep = AF.simStep
      ArsenalSettle.settleStallFrames = stallFrames + 1
    }
    return totalProcessed
  },

  /** 一栋楼（× 配额来源）进队（≈ ars_.enqueueSlicedSettle；已在队里的合并、按 cap 收紧每帧上限、算到一半的标脏）；返回任务或 null */
  enqueueSlicedSettle(w: Wall | null, cap: number | null, front: boolean, quota: ArsenalQuota | null): SettleJob | null {
    const h = H()
    if (!w || !h.isLive(w)) return null
    if (cap != null && cap <= 0) {
      ArsenalSettle.cancelWallSettle(w, true, qk(quota))
      return null
    }
    const qRem = ArsenalFrame.quotaRemaining(quota)
    if (qRem != null && qRem <= 0) {
      ArsenalSettle.cancelWallSettle(w, false, quota)
      return null
    }
    ArsenalSettle.clearDeferred(w, quota)
    if (quota == null) h.clearPendingSettle(w)
    for (let i = 0; i < sliced_.length; i++) {
      const job = sliced_[i]
      if (job.wall === w && job.quota === quota) {
        if (cap != null) job.maxPerFrame = min(job.maxPerFrame ?? cap, cap)
        if (!job.solved) {
          if (job.solver) job.dirty = true
          if (front && i > 0) {
            sliced_.splice(i, 1)
            sliced_.unshift(job)
          }
        } else if (ArsenalSettle.getHitSeq(w, quota) !== (job.startHitSeq ?? 0)
          || (quota == null && w.damageSeq !== undefined && w.damageSeq !== settledDmgSeq_.get(w))) {
          job.requeue = true
        }
        return job
      }
    }
    const entry: SettleJob = { wall: w, maxPerFrame: cap, solved: false, quota }
    if (front) sliced_.unshift(entry)
    else sliced_.push(entry)
    return entry
  },

  /**
   * 超武一次命中打碎了格子之后（≈ ars_.finishHit）：记打击序号、喷碎渣（noScatter 不喷）、开保险箱 / 统计 / 保留楼误伤，
   * 再按 deferSettle 挂 3 帧或直接进队；配额已经用完的直接取消这栋楼这个来源的塌落。返回打碎格数
   */
  finishHit(w: Wall, destroyed: WallCellRef[], nx: number | null | undefined, ny: number | null | undefined, nz: number | null | undefined, opts: any): number {
    const n = destroyed.length
    if (n <= 0) return 0
    const h = H()
    opts = opts || {}
    const q: ArsenalQuota | null = opts.quota ?? null
    ArsenalSettle.bumpHitSeq(w, q)
    if (!opts.noScatter) h.scatter(w, destroyed, nx ?? 0, max(0.35, ny ?? 0.5), nz ?? 0, opts.power01 ?? 1.0, opts.valueMul ?? 1.15)
    h.afterHit(w, destroyed)
    const qRem = ArsenalFrame.quotaRemaining(q)
    if (qRem != null && qRem <= 0) {
      ArsenalSettle.cancelWallSettle(w, false, qk(q))
    } else if (opts.deferSettle) {
      const prev = ArsenalSettle.getDeferred(w, q)
      const prevDue = prev ? prev.dueStep : null
      const dueStep = prevDue != null ? min(prevDue, ArsenalFrame.simStep + 3) : ArsenalFrame.simStep + 3
      ArsenalSettle.setDeferred(w, q, dueStep)
      for (const job of sliced_) {
        if (job.wall !== w) continue
        if (job.quota === q) {
          if (!job.solved) { if (job.solver) job.dirty = true } else job.requeue = true
        } else if (!job.solved && job.solver) {
          job.dirty = true
        }
      }
    } else {
      // F8：爬塔武器统一走分帧结算队列，禁用旧同步整楼 settleStructure 与 pendingSettle_
      ArsenalSettle.clearDeferred(w, q)
      ArsenalSettle.enqueueSlicedSettle(w, ArsenalSettle.sliceDefault, false, q)
      for (const job of sliced_) if (job.wall === w && job.quota !== q && !job.solved && job.solver) job.dirty = true
    }
    return n
  },

  /**
   * ≈ ctx.Settle(wallOrList, maxCellsOrOpts)：wallOrList 给一栋楼（插到队首）/ 一组楼 / null（所有「要重算」的楼）；
   * maxCellsOrOpts = 格数上限，或 { maxCells, quota }。返回 [这次掉了几格, 掉了的 + 还排着的]
   */
  settle(walls: readonly Wall[], wallOrList: Wall | Wall[] | null | undefined, maxCellsOrOpts?: number | { maxCells?: number | null; quota?: ArsenalQuota | null } | null): [number, number] {
    let callMax: number | null = null
    let quota: ArsenalQuota | null = null
    if (typeof maxCellsOrOpts === 'number') callMax = max(0, floor(maxCellsOrOpts))
    else if (maxCellsOrOpts && typeof maxCellsOrOpts === 'object') {
      if (maxCellsOrOpts.maxCells != null) callMax = max(0, floor(maxCellsOrOpts.maxCells))
      quota = maxCellsOrOpts.quota ?? null
    }
    const explicitZero = callMax === 0
    const qRem = ArsenalFrame.quotaRemaining(quota)
    if (qRem != null) callMax = callMax != null ? min(callMax, qRem) : qRem
    const targetWalls: Wall[] = []
    let singleFront = false
    if (wallOrList != null) {
      if (!Array.isArray(wallOrList)) {
        targetWalls.push(wallOrList)
        singleFront = true
      } else {
        for (const w of wallOrList) targetWalls.push(w)
      }
    } else {
      for (const w of walls) if (ArsenalSettle.shouldSettleWall(w, quota)) targetWalls.push(w)
    }
    if (callMax === 0) {
      for (const w of targetWalls) ArsenalSettle.cancelWallSettle(w, explicitZero, explicitZero ? qk(quota) : quota)
      return [0, 0]
    }
    const enqueueCap = callMax ?? ArsenalSettle.sliceDefault
    const targets: SettleJob[] = []
    for (const w of targetWalls) {
      const job = ArsenalSettle.enqueueSlicedSettle(w, enqueueCap, singleFront, quota)
      if (job) targets.push(job)
    }
    const simStep = ArsenalFrame.simStep
    if (callMax != null) {
      for (const job of targets) {
        if (job.stepLimitStep !== simStep) {
          job.stepLimitStep = simStep
          job.stepUsed = 0
          job.stepLimit = callMax
        } else {
          const want = (job.stepUsed ?? 0) + callMax
          job.stepLimit = job.stepLimit != null ? min(job.stepLimit, want) : want
        }
      }
    }
    const processed = ArsenalSettle.flushSlicedSettle(callMax)
    if (callMax != null) {
      const leftForStep = max(0, callMax - processed)
      for (const job of targets) {
        if (job.stepLimitStep === simStep) job.stepLimit = min(job.stepLimit ?? leftForStep, (job.stepUsed ?? 0) + leftForStep)
      }
    }
    let remaining = 0
    for (const job of sliced_) {
      if (job.quota !== quota) continue
      if (job.groups && job.cursor != null) {
        for (let gi = job.cursor; gi < job.groups.length; gi++) remaining += job.groups[gi].length
      } else if (!job.solved && job.wall) {
        remaining += job.wall.solid ?? 0
      }
    }
    return [processed, processed + remaining]
  },

  /** 清空队列（≈ ars_.clear 的队列部分；配额 / 预算在 ArsenalFrame） */
  clear(): void {
    sliced_ = []
    deferred_ = new Map()
    hitSeq_ = new Map()
    settledSeq_ = new Map()
    settledDmgSeq_ = new Map()
    settledSolid_ = new Map()
    impactFeedback_ = new Map()
    ArsenalSettle.lastSettleIntercepted = false
    ArsenalSettle.frameSolveUsed = 0
    const nowClk = host_ ? host_.clock() : 0
    ArsenalSettle.frameStartClock = nowClk
    ArsenalSettle.frameLuaT0 = nowClk
    ArsenalSettle.frameSettleElapsed = 0.0
    ArsenalSettle.frameSettleSteps = 0
    ArsenalSettle.settleStallFrames = 0
    ArsenalSettle.settleStallLastStep = -1
    ArsenalSettle.syncSettleFrame = -1
  },
}

// 配额作废（模块出错停用 / 用完）时清掉它的待塌任务（≈ retireQuota 的后半）
ArsenalFrame.onRetire = (q: ArsenalQuota) => ArsenalSettle.onQuotaRetired(q)
