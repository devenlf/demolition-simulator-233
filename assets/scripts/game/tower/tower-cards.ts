// ≈ 原版 scripts/Game/TowerCards.lua 的逻辑部分：通关卡（含广告条、免费升级、工地三选一入口）、失败卡（续时 / 战前助推）、
// 破城巨锤战前引导卡、工地三选一（3 张卡、槽满替换、看视频换一批、先跳过）。纯逻辑，不 import 'cc'，不建 DOM。
// 做法：原版每个控件（Label / Button / AdButton）在这里是一个普通对象（text / visible / disabled / loading / color / kind / count），
// 打开卡片、点按钮时照原版的顺序改这些字段（隐藏的控件文字不清，同原版）；界面层（ui/，下一阶段）按 TowerCards.view() 画，
// 点击调 TowerCards.act.xxx()。onChange 在每次改完后调一次，界面层据此重画。
// 颜色用原版 Theme.C 的键名（yellow / orange / textDim / good）。
import { formatNum } from '../hooks'
import { TowerTune } from './tower-tune'
import { TowerSave } from './tower-save'
import { TowerBuffs } from './tower-buffs'
import { Tower, TowerBuffOffer } from './tower'

export interface Widget { text: string; visible: boolean; disabled: boolean; loading: boolean; color: string | null; kind: string | null; count: [number, number] | null }
function W(text = '', visible = true, extra: Partial<Widget> = {}): Widget {
  return { text, visible, disabled: false, loading: false, color: null, kind: null, count: null, ...extra }
}

const fmt = formatNum

let winOpen_ = false, failOpen_ = false, starterOpen_ = false, buffOpen_ = false
let lastWinInfo_: any = null
let lastGuide_: { floor: number; curStage: number; nextStage: number } | null = null
let buffDoneCb_: (() => void) | null = null
let pendingReplaceId_: string | null = null

function newWin() {
  return {
    headline: W('', true, { color: 'yellow' }), earned: W('', true, { color: 'text' }), bossFreeBadge: W('Boss 通关赠送：免费升级 +1', false, { color: 'good' }),
    starterBtn: W('保留巨锤(1/3)', false), weaponBtn: W('解锁武器', false), doubleBtn: W('Boss奖励×2', false),
    adStrip: W('', false), freeUpBtn: W('看视频领免费升级 +1'), adHint: W('', false, { color: 'yellow' }),
    note: W('', false, { color: 'textDim' }), buffBtn: W('工地三选一', false, { kind: 'primary' }), nextBtn: W('下一层', true, { kind: 'primary' }),
    prepBtn: W('去整备', true, { kind: 'secondary' }), homeBtn: W('回首页', true, { kind: 'ghost' }),
    layer: W('', false),
  }
}
function newFail() {
  return {
    headline: W('时间到！', true, { color: 'bad' }), info: W('', true, { color: 'text' }), weakenLabel: W('', true, { color: 'good' }), weakenBox: W('', false),
    reviveBtn: W('看视频续 30 秒'), frenzyBtn: W('30秒狂暴'), trialBtn: W('试用超级武器'), adHint: W('', false, { color: 'orange' }), odBox: W('', false),
    retryBtn: W('重来本层', true, { kind: 'primary' }), prepBtn: W('去整备', true, { kind: 'secondary' }), layer: W('', false),
  }
}
function newStarter() {
  return {
    title: W('破城巨锤进阶', true, { color: 'yellow' }), desc: W('', true, { color: 'textDim' }), watchBtn: W('看视频强化破城巨锤'),
    adHint: W('', false, { color: 'orange' }), goBtn: W('直接开打', true, { kind: 'secondary' }), layer: W('', false),
  }
}
function newBuff() {
  const cards: { id: string | null; card: Widget; title: Widget; tag: Widget; desc: Widget; btn: Widget }[] = []
  for (let i = 0; i < 3; i++) {
    cards.push({ id: null, card: W(), title: W('', true, { color: 'yellow' }), tag: W('', true, { color: 'good' }), desc: W('', true, { color: 'text' }), btn: W('选择', true, { kind: 'primary' }) })
  }
  const replaceBtns: Widget[] = []
  for (let r = 1; r <= 4; r++) replaceBtns.push(W('槽位' + r, false, { kind: 'secondary' }))
  return {
    sub: W('', true, { color: 'textDim' }), cards, replaceTitle: W('', true, { color: 'orange' }), replaceBtns, replaceBox: W('', false),
    statusLabel: W('', false, { color: 'yellow' }), rerollBtn: W('看视频换一批'), skipBtn: W('先跳过', true, { kind: 'ghost' }), layer: W('', false),
  }
}

let win_ = newWin()
let fail_ = newFail()
let starter_ = newStarter()
let buffPick_ = newBuff()

function changed() { TowerCards.onChange() }

/** ≈ setAdHint */
function setAdHint(label: Widget, text: string | null | undefined, color?: string | null) {
  if (typeof text === 'string' && text !== '') {
    label.text = text
    if (color) label.color = color
    label.visible = true
  } else {
    label.text = ''
    label.visible = false
  }
}

/** ≈ resolveAdHint：[文字, 颜色] */
function resolveAdHint(ok: boolean, reason: string | null | undefined, okText: string | null, cancelText: string | null): [string | null, string | null] {
  if (ok) return [okText, 'yellow']
  if (Tower.env.ads.isUserCancel(reason)) return [cancelText ?? '没看完，没扣次数', 'orange']
  if (reason === 'stock_full') return ['免费次数已存满', 'textDim']
  if (reason === 'daily_cap') return ['今日次数已用完', 'textDim']
  if (reason === 'maxed' || reason === 'owned' || reason === 'locked' || reason === 'used' || reason === 'stale') return [null, null]
  return ['暂时没有视频', 'textDim']
}

function refreshWinDynamic() {
  if (!lastWinInfo_) return
  const [used, cap, remain, stock, stockCap] = Tower.dailyFreeUpInfo()
  const showStarter = lastWinInfo_.floor === 1 && (TowerSave.data.starter ?? 0) === 0
  win_.starterBtn.visible = showStarter
  if (showStarter) { win_.starterBtn.text = '保留巨锤(1/3)'; win_.starterBtn.loading = false }

  const bw = lastWinInfo_.bossWeapon
  const showBossWep = bw != null && !TowerSave.hasWeapon(bw.id)
  win_.weaponBtn.visible = showBossWep
  if (showBossWep) { win_.weaponBtn.text = '解锁' + TowerTune.weaponShortName(bw.id); win_.weaponBtn.loading = false }

  const canDouble = lastWinInfo_.kind === 'boss' && !TowerSave.adUsed(lastWinInfo_.floor, 'double')
  win_.doubleBtn.visible = canDouble
  if (canDouble) { win_.doubleBtn.text = 'Boss奖励×2'; win_.doubleBtn.loading = false }
  win_.adStrip.visible = showStarter || showBossWep || canDouble

  const floorClaimed = TowerSave.adUsed(lastWinInfo_.floor, 'freeUp')
  const canWatchFree = stock < stockCap && used < cap && !floorClaimed && Tower.canWatchFreeUp(lastWinInfo_.floor)
  win_.freeUpBtn.count = [remain, cap]
  win_.freeUpBtn.loading = false
  if (floorClaimed) {
    win_.freeUpBtn.text = '本层已领免费升级'
    win_.freeUpBtn.disabled = true
  } else if (stock >= stockCap) {
    win_.freeUpBtn.text = `免费次数已存满 (${stock}/${stockCap})`
    win_.freeUpBtn.disabled = true
  } else if (used >= cap) {
    win_.freeUpBtn.text = '今日免费升级次数已用完'
    win_.freeUpBtn.disabled = true
  } else {
    win_.freeUpBtn.text = `看视频领免费升级 +1（库存 ${stock}/${stockCap}）`
    win_.freeUpBtn.disabled = !canWatchFree
  }

  const bo = lastWinInfo_.buffOffer
  if (bo) {
    win_.buffBtn.visible = true
    if (bo.picked) {
      const bd = TowerBuffs.def(bo.picked)
      win_.buffBtn.text = '已选：' + (bd ? bd.name : bo.picked)
      win_.buffBtn.disabled = true
      win_.buffBtn.kind = 'secondary'
    } else {
      win_.buffBtn.text = '工地三选一'
      win_.buffBtn.disabled = false
      win_.buffBtn.kind = 'primary'
    }
  } else {
    win_.buffBtn.disabled = false
    win_.buffBtn.visible = false
  }
}

function refreshBuffPick() {
  const offer = Tower.buffOffer()
  if (!offer) return
  const targetSeg = offer.targetSegment ?? TowerBuffs.segment()
  const curCount = TowerBuffs.count(targetSeg)
  if (targetSeg !== offer.segment) buffPick_.sub.text = `第 ${offer.floor} 层通关奖励 · 计入下区段已装 ${curCount}/${TowerBuffs.MAX_SLOTS} 槽`
  else buffPick_.sub.text = `第 ${offer.floor} 层通关奖励 · 当前区段已装 ${curCount}/${TowerBuffs.MAX_SLOTS} 槽（换段清空）`
  const cards = offer.cards || []
  for (let i = 0; i < 3; i++) {
    const slot = buffPick_.cards[i]
    const def = cards[i]
    if (slot && def) {
      slot.id = def.id
      slot.card.visible = true
      const ownedLv = TowerBuffs.level(def.id, targetSeg)
      slot.title.text = def.name
      slot.tag.text = ownedLv > 0 ? `升阶 Lv.${ownedLv + 1}` : '新增益'
      slot.tag.color = ownedLv > 0 ? 'yellow' : 'good'
      slot.desc.text = def.desc
      slot.btn.text = ownedLv > 0 ? '升阶' : '选择'
    } else if (slot) {
      slot.card.visible = false
    }
  }
  const showReplace = pendingReplaceId_ != null && TowerBuffs.isFull(targetSeg) && TowerBuffs.level(pendingReplaceId_, targetSeg) === 0
  buffPick_.replaceBox.visible = showReplace
  if (showReplace) {
    const existing = TowerBuffs.list(targetSeg)
    const pdef = TowerBuffs.def(pendingReplaceId_!)
    buffPick_.replaceTitle.text = `槽位已满（4/4），选择要替换为「${pdef ? pdef.name : pendingReplaceId_}」的旧槽位：`
    for (let idx = 0; idx < 4; idx++) {
      const rb = buffPick_.replaceBtns[idx]
      const ex = existing[idx]
      if (rb && ex) { rb.visible = true; rb.text = `${ex.def.name}×${ex.lv}` }
      else if (rb) rb.visible = false
    }
  }
  buffPick_.rerollBtn.loading = false
  buffPick_.rerollBtn.disabled = offer.rerolled === true
  buffPick_.rerollBtn.text = offer.rerolled ? '本轮已换一批' : '看视频换一批'
}

/** ≈ commitBuffPick（replaceSlot 1..4） */
function commitBuffPick(id: string, replaceSlot: number | null) {
  const [ok] = Tower.pickBuff(id, replaceSlot)
  if (!ok) return
  pendingReplaceId_ = null
  const done = buffDoneCb_
  buffDoneCb_ = null
  TowerCards.closeBuffPick()
  if (done) {
    done()
  } else if (lastWinInfo_) {
    refreshWinDynamic()
    winOpen_ = true
    win_.layer.visible = true
  }
}

export const TowerCards = {
  /** 界面层挂：每次控件变了调一次 */
  onChange: () => {},

  /** 当前各卡控件状态（界面层照着画；测试拿来和原版比） */
  view() {
    return { winOpen: winOpen_, failOpen: failOpen_, starterOpen: starterOpen_, buffOpen: buffOpen_, win: win_, fail: fail_, starter: starter_, buff: buffPick_ }
  },

  showWin(info: any): void {
    Tower.env.clearToast()
    failOpen_ = false
    starterOpen_ = false
    buffOpen_ = false
    buffPick_.layer.visible = false
    fail_.layer.visible = false
    starter_.layer.visible = false
    lastWinInfo_ = info
    win_.headline.text = `第 ${info.floor ?? 1} 层 通关！`
    win_.earned.text = `累计 +${fmt(info.totalGain ?? 0)} 金币（碎渣 +${fmt(info.earned ?? 0)} · 奖金 +${fmt(info.bonus ?? 0)}）`
    win_.bossFreeBadge.visible = info.bossFreeGranted === true
    setAdHint(win_.adHint, null)
    refreshWinDynamic()
    if (info.atM1Cap) {
      win_.note.visible = true
      win_.note.text = '已通关当前全部楼层'
      win_.nextBtn.text = '重打本层'
    } else if (info.firstCampaignClear) {
      win_.note.visible = true
      win_.note.text = '已开启无限加固！'
      win_.nextBtn.text = `去第 ${info.nextFloor ?? 121} 层`
    } else {
      win_.note.visible = false
      win_.nextBtn.text = `去第 ${info.nextFloor ?? 2} 层`
    }
    winOpen_ = true
    win_.layer.visible = true
    changed()
  },

  showBuffPick(onDone?: (() => void) | null): void {
    const offer = Tower.buffOffer()
    if (!offer || offer.picked != null) {
      if (onDone) onDone()
      return
    }
    Tower.env.clearToast()
    buffDoneCb_ = onDone ?? null
    pendingReplaceId_ = null
    buffPick_.statusLabel.visible = false
    winOpen_ = false
    failOpen_ = false
    starterOpen_ = false
    win_.layer.visible = false
    fail_.layer.visible = false
    starter_.layer.visible = false
    refreshBuffPick()
    buffOpen_ = true
    buffPick_.layer.visible = true
    changed()
  },

  showFail(info: any): void {
    Tower.env.clearToast()
    winOpen_ = false
    starterOpen_ = false
    win_.layer.visible = false
    starter_.layer.visible = false
    buffOpen_ = false
    buffPick_.layer.visible = false
    fail_.headline.text = `第 ${info.floor ?? 1} 层 · 时间到！`
    fail_.info.text = `本次金币已保留（+${fmt(info.earned ?? 0)}）· 余额 ${fmt(Tower.coins())}`
    const wp = info.weakenPct ?? 0
    setAdHint(fail_.adHint, null)
    if (wp > 0) {
      fail_.weakenBox.visible = true
      fail_.weakenLabel.text = `墙体已疲软 -${wp}%（下次进层生效）`
    } else {
      fail_.weakenBox.visible = false
    }
    const canRevive = info.canRevive === true
    fail_.reviveBtn.visible = canRevive
    fail_.reviveBtn.disabled = !canRevive
    fail_.reviveBtn.loading = false
    const showOd = info.canOverdrive === true
    fail_.odBox.visible = showOd
    if (showOd) {
      fail_.frenzyBtn.loading = false
      if (info.nextSuper) {
        fail_.trialBtn.visible = true
        fail_.trialBtn.text = '试用' + TowerTune.weaponShortName(info.nextSuper.id)
        fail_.trialBtn.loading = false
      } else {
        fail_.trialBtn.visible = false
      }
    }
    failOpen_ = true
    fail_.layer.visible = true
    changed()
  },

  showStarterGuide(guide: { floor: number; curStage: number; nextStage: number } | null): void {
    if (!guide) return
    Tower.env.clearToast()
    winOpen_ = false
    failOpen_ = false
    win_.layer.visible = false
    fail_.layer.visible = false
    lastGuide_ = guide
    const nxt = guide.nextStage ?? Math.min(3, (guide.curStage ?? 0) + 1)
    setAdHint(starter_.adHint, null)
    starter_.title.text = `破城巨锤 · ${nxt}/3 段进阶`
    if (nxt === 1) starter_.desc.text = `第 ${guide.floor} 层墙体更厚实，看 1 次视频即可永久保留破城巨锤！`
    else if (nxt === 2) starter_.desc.text = `第 ${guide.floor} 层承重变硬！强化 2 段大幅提升威力，轻松破墙`
    else starter_.desc.text = `第 ${guide.floor} 层迎战高难结构！升满 3 段一锤蓄满震塌半面墙`
    starter_.watchBtn.text = `看视频强化 (${nxt}/3)`
    starter_.watchBtn.loading = false
    starterOpen_ = true
    starter_.layer.visible = true
    changed()
  },

  closeWin(): void { if (!winOpen_) return; winOpen_ = false; win_.layer.visible = false; changed() },
  closeFail(): void { if (!failOpen_) return; failOpen_ = false; fail_.layer.visible = false; changed() },
  closeStarterGuide(): void { if (!starterOpen_) return; starterOpen_ = false; starter_.layer.visible = false; changed() },
  closeBuffPick(): void {
    if (!buffOpen_) return
    buffOpen_ = false
    pendingReplaceId_ = null
    buffPick_.layer.visible = false
    changed()
  },
  closeAll(): void {
    TowerCards.closeWin()
    TowerCards.closeFail()
    TowerCards.closeStarterGuide()
    TowerCards.closeBuffPick()
  },
  isOpen(): boolean { return winOpen_ || failOpen_ || starterOpen_ || buffOpen_ },
  isWinOpen(): boolean { return winOpen_ },

  /** 通关卡开着时后台持续体追加收益：同步「本层累计」 */
  updateWinEarned(info: any): void {
    if (!winOpen_ || !info) return
    lastWinInfo_ = info
    if (info.doubledGain) win_.earned.text = `累计 +${fmt(info.doubledGain)} 金币（Boss 翻倍！）`
    else win_.earned.text = `累计 +${fmt(info.totalGain ?? 0)} 金币（碎渣 +${fmt(info.earned ?? 0)} · 奖金 +${fmt(info.bonus ?? 0)}）`
    changed()
  },

  /** 按钮（≈ 原版各控件的 onClick；名字 = 卡片_控件） */
  act: {
    winStarter(): void {
      Tower.watchStarter((ok, reason) => {
        if (winOpen_) {
          const okTxt = Tower.starterStage() <= 1 ? '巨锤已保留！' : `巨锤升到${Tower.starterStage()}段！`
          const [t, c] = resolveAdHint(ok, reason, okTxt, '没看完，没扣进度')
          setAdHint(win_.adHint, t, c)
          refreshWinDynamic()
          changed()
        }
      })
    },
    winWeapon(): void {
      const bw = lastWinInfo_ && lastWinInfo_.bossWeapon
      if (!bw) return
      Tower.watchWeaponUnlock(bw.id, (ok, reason) => {
        if (winOpen_) {
          const [t, c] = resolveAdHint(ok, reason, '解锁新武器！', '没看完，没扣次数')
          setAdHint(win_.adHint, t, c)
          refreshWinDynamic()
          changed()
        }
      })
    },
    winDouble(): void {
      Tower.watchDouble((ok, reason) => {
        if (winOpen_) {
          if (ok && lastWinInfo_) {
            lastWinInfo_.doubledGain = (lastWinInfo_.totalGain ?? 0) * 2
            win_.earned.text = `累计 +${fmt(lastWinInfo_.doubledGain)} 金币（Boss 翻倍！）`
          }
          const [t, c] = resolveAdHint(ok, reason, '奖励已翻倍！', '没看完，没扣次数')
          setAdHint(win_.adHint, t, c)
          refreshWinDynamic()
          changed()
        }
      })
    },
    winFreeUp(): void {
      Tower.watchFreeUp((ok, reason) => {
        if (winOpen_) {
          const [t, c] = resolveAdHint(ok, reason, '免费升级+1！', '没看完，没扣次数')
          setAdHint(win_.adHint, t, c)
          refreshWinDynamic()
          changed()
        }
      })
    },
    winBuff(): void {
      const bo = Tower.buffOffer()
      if (bo && bo.picked) return
      TowerCards.showBuffPick()
    },
    winNext(): void {
      const bo = lastWinInfo_ && lastWinInfo_.buffOffer
      if (bo && !bo.picked) {
        TowerCards.showBuffPick(() => {
          TowerCards.closeAll()
          Tower.nextFloor({ deferLoad: true })
        })
        return
      }
      TowerCards.closeAll()
      Tower.nextFloor({ deferLoad: true })
    },
    winPrep(): void { TowerCards.closeAll(); Tower.openPrep() },
    winHome(): void { TowerCards.closeAll(); Tower.exit() },
    winClose(): void { TowerCards.closeAll(); Tower.openPrep() },

    failRevive(): void {
      Tower.watchRevive((ok, reason) => {
        if (!ok && failOpen_) {
          fail_.reviveBtn.loading = false
          const [t, c] = resolveAdHint(false, reason, null, '没看完，没扣次数')
          setAdHint(fail_.adHint, t, c)
          changed()
        }
      })
    },
    failFrenzy(): void {
      Tower.watchOverdrive('frenzy', (ok, reason) => {
        if (ok) {
          TowerCards.closeAll()
          Tower.retryFloor({ deferLoad: true })
        } else if (failOpen_) {
          fail_.frenzyBtn.loading = false
          const [t, c] = resolveAdHint(false, reason, null, '没看完，没扣次数')
          setAdHint(fail_.adHint, t, c)
          changed()
        }
      })
    },
    failTrial(): void {
      Tower.watchOverdrive('trial', (ok, reason) => {
        if (ok) {
          TowerCards.closeAll()
          Tower.retryFloor({ deferLoad: true })
        } else if (failOpen_) {
          fail_.trialBtn.loading = false
          const [t, c] = resolveAdHint(false, reason, null, '没看完，没扣次数')
          setAdHint(fail_.adHint, t, c)
          changed()
        }
      })
    },
    failRetry(): void { TowerCards.closeAll(); Tower.retryFloor({ deferLoad: true }) },
    failPrep(): void { TowerCards.closeAll(); Tower.openPrep() },
    failClose(): void { TowerCards.closeAll(); Tower.openPrep() },

    starterWatch(): void {
      Tower.watchStarter((ok, reason) => {
        if (ok) {
          const gf = lastGuide_ ? lastGuide_.floor : null
          TowerCards.closeStarterGuide()
          Tower.startFloor(gf, { deferLoad: true })
        } else if (starterOpen_) {
          starter_.watchBtn.loading = false
          const [t, c] = resolveAdHint(false, reason, null, '没看完，没扣进度')
          setAdHint(starter_.adHint, t, c)
          changed()
        }
      })
    },
    starterGo(): void {
      const gf = lastGuide_ ? lastGuide_.floor : null
      TowerCards.closeStarterGuide()
      Tower.startFloor(gf, { deferLoad: true })
    },
    starterClose(): void { TowerCards.act.starterGo() },

    /** 点第 idx 张卡（0 基；原版 1–3）：槽满且是新卡 → 先选要替换的槽 */
    buffCard(idx: number): void {
      const slot = buffPick_.cards[idx]
      const offer: TowerBuffOffer | null = Tower.buffOffer()
      const targetSeg = offer ? offer.targetSegment : TowerBuffs.segment()
      if (!slot || !slot.id) return
      if (TowerBuffs.isFull(targetSeg) && TowerBuffs.level(slot.id, targetSeg) === 0) {
        pendingReplaceId_ = slot.id
        refreshBuffPick()
        changed()
        return
      }
      commitBuffPick(slot.id, null)
    },
    /** 替换第 slot 个旧槽（1..4，同原版「槽位 1–4」） */
    buffReplace(slot: number): void {
      if (pendingReplaceId_) commitBuffPick(pendingReplaceId_, slot)
    },
    buffReroll(): void {
      Tower.watchReroll((ok, reason) => {
        if (buffOpen_) {
          pendingReplaceId_ = null
          const [t, c] = resolveAdHint(ok, reason, '已换一批增益！', '未看完，没换批')
          setAdHint(buffPick_.statusLabel, t, c)
          refreshBuffPick()
          changed()
        }
      })
    },
    buffSkip(): void {
      const done = buffDoneCb_
      buffDoneCb_ = null
      pendingReplaceId_ = null
      TowerCards.closeBuffPick()
      if (done) {
        done()
      } else if (lastWinInfo_) {
        winOpen_ = true
        win_.layer.visible = true
        changed()
      }
    },
    buffClose(): void {
      const done = buffDoneCb_
      buffDoneCb_ = null
      pendingReplaceId_ = null
      TowerCards.closeBuffPick()
      if (done) done()
    },
  },

  /** 测试用 */
  _resetForTest(): void {
    winOpen_ = failOpen_ = starterOpen_ = buffOpen_ = false
    lastWinInfo_ = null; lastGuide_ = null; buffDoneCb_ = null; pendingReplaceId_ = null
    win_ = newWin(); fail_ = newFail(); starter_ = newStarter(); buffPick_ = newBuff()
  },
}
