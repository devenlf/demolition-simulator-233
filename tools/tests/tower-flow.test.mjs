// 爬塔状态机整局对拍（原版 2bf27d7 的 Game/Tower.lua + TowerSave + TowerBuffs + TowerWeapons + TowerArsenal + TowerGrowth + TowerCards，
// 界面 / 广告 / 合同 / 文件换成记录器，见 tools/parity/stubs-tower*.lua）：同一串操作在原版和 TS 各跑一遍，每步比
//   · 记录流水：提示条（文字 / 颜色 / 秒数）、音效、金币跳动、飘字、加载遮罩、广告露出 / 播放 / 结果、续时、埋点事件（tower_* 全字段）、
//     页面切换、排行榜（233：本机成绩）、落盘次数、Tower.Init 回调（onLoadFloor / onSwitchFloor / onShowWin … 的参数摘要）；
//   · 状态摘要：阶段、楼层、钱包、连败、巨锤段、各种倍率（HpMul / IncomeMul / ToolBoost / UltBoost / SkillCooldown / 暴击…）、
//     顶栏短标签、三选一、助推、免费升级、解锁、工具栏、合同 State（进塔快照 / 同步 / 退塔恢复）、整份爬塔存档；
//   · 卡片控件：通关卡 / 失败卡 / 巨锤引导卡 / 工地三选一每个控件的文字、显隐、禁用、颜色、角标。
// 剧本覆盖：首次进塔（F1 巨锤试用）、通关 / 失败 / 疲软、续时、助推（狂暴 / 试用）、黄金屋超时算通关、极脆层、精英 / Boss 三选一（含槽满替换、换一批、跳过）、
// Boss 双倍、免费升级每日上限与库存、巨锤引导 4–5 / 8–10 层、买金币工具 / 升级武器技能、整图复用与过图、无限层、读坏存档、重置、退塔恢复。
import assert from 'node:assert/strict'
import { load } from './_bundle.mjs'
import { runTowerLua, norm } from './_tower.mjs'
import { toLua, close } from './_lua.mjs'

const M = await load(['assets/scripts/game/tower/tower', 'assets/scripts/game/tower/tower-save', 'assets/scripts/game/tower/tower-cards',
  'assets/scripts/game/tower/tower-growth', 'assets/scripts/game/tower/tower-tune', 'assets/scripts/game/state', 'assets/scripts/game/run',
  'assets/scripts/game/hooks'])
const { Tower, TowerSave, TowerCards, TowerGrowth, TowerTune, State, Run, setHooks, setSaveSink } = M

// ---------------------------------------------------------------- 剧本
const RAND = [0.013, 0.47, 0.91, 0.08, 0.33, 0.66, 0.002, 0.999, 0.25, 0.5]
const TOOLS = [
  { id: 'sledge', power: 2 }, { id: 'tower_hammer', power: 5 }, { id: 'drill', power: 3 },
  { id: 'ad_plasma', power: 6, skill: { cd: 10 } }, { id: 'chain_hammer', power: 6 }, { id: 'nuke', power: 6, skill: { cd: 30 } },
  { id: 'black_hole', power: 6, skill: { cd: 6 } }, { id: 'airstrike', skill: { cd: 9 } },
]
const S = (...a) => a
const ops = [
  S('digest'),
  // 首次进塔：直接开打第 1 层（巨锤试用），street 单不分帧
  S('enterFromHome'), S('digest'), S('tick', 0.5), S('debris', 3.7), S('debris', 0.4), S('tick', 0.6), S('debris', 12.25), S('digest'),
  S('contract', { working: true, timeLeft: 14 }), S('tick', 0.1), S('tick', 0.1), S('contract', { working: false, timeLeft: 0 }),
  S('reached'), S('cards'), S('click', 'winStarter'), S('cards'), S('click', 'winFreeUp'), S('cards'), S('digest'),
  S('click', 'winNext'), S('digest'),
  // 第 2 层失败两次 → 疲软；失败卡续时、助推
  S('tick', 1.0), S('timeout'), S('cards'), S('digest'),
  S('adResult', false, 'cancel'), S('click', 'failRevive'), S('cards'), S('click', 'failRevive'), S('cards'), S('digest'),
  S('tick', 2), S('timeout'), S('cards'), S('click', 'failRetry'), S('digest'), S('tick', 1), S('timeout'), S('cards'),
  S('click', 'failFrenzy'), S('digest'), S('tick', 0.016), S('tick', 10), S('digest'), S('tick', 25), S('digest'),
  S('reached'), S('cards'), S('click', 'winPrep'), S('digest'), S('closePrep'), S('cards'), S('click', 'winNext'), S('digest'),
  // 第 3 层黄金屋：超时算通关
  S('debris', 40), S('timeout'), S('digest'), S('cards'), S('click', 'winNext'),
  // 第 4 层：巨锤引导（2/3）
  S('digest'), S('cards'), S('adResult', false, 'nofill'), S('click', 'starterWatch'), S('cards'), S('click', 'starterGo'), S('digest'),
  S('protectedHurt', 30, 15), S('protectedHurt', 1, 0), S('addStat', 'stuns', 2), S('maxStat', 'bestCombo', 17), S('maxStat', 'bestCombo', 5),
  S('hammer'), S('hammer'), S('hammer'), S('resetHammer'), S('hammer'),
  S('reached'), S('click', 'winNext'), S('cards'), S('click', 'starterGo'), S('digest'),
  // 第 5 层精英：三选一（换一批、选卡）
  S('setCoins', 200000), S('buyCoinTool', 'drill'), S('buyCoinTool', 'drill'), S('buyCoinTool', 'jackhammer'), S('buyCoinTool', 'cutter'),
  S('upgradeWeapon', 'drill'), S('upgradeWeapon', 'drill', true), S('upgradeSkill', 'crit'), S('upgradeSkill', 'crit'), S('upgradeSkill', 'strength'),
  S('upgradeSkill', 'fortune'), S('upgradeSkill', 'nope'), S('upgradeWeapon', 'chain_hammer'), S('equip', 'drill'), S('togglePin', 'drill', false),
  S('togglePin', 'sledge', false), S('togglePin', 'drill', true), S('digest'),
  S('reached'), S('cards'), S('click', 'winBuff'), S('cards'), S('click', 'buffReroll'), S('cards'), S('click', 'buffReroll'), S('cards'),
  S('click', 'buffCard', 1), S('cards'), S('digest'), S('click', 'winNext'),
  // 第 6 层极脆层
  S('digest'), S('reached'), S('click', 'winNext'),
  // 第 8 层前跳过引导，第 10 层 Boss：双倍、解锁、Boss 送免费升级、三选一跳过
  S('reached'), S('click', 'winNext'), S('cards'), S('click', 'starterClose'), S('digest'), S('reached'), S('click', 'winNext'),
  S('click', 'starterWatch'), S('digest'), S('reached'), S('click', 'winNext'), S('cards'), S('click', 'starterGo'),
  S('digest'), S('contract', { def: { special: 'blast' } }), S('debris', 1000), S('reached'), S('cards'), S('click', 'winDouble'), S('cards'),
  S('click', 'winWeapon'), S('cards'), S('click', 'winFreeUp'), S('cards'), S('click', 'winNext'), S('cards'), S('click', 'buffSkip'), S('digest'),
  // 免费升级每日上限：换一天、库存满
  S('today', 20001), S('digest'), S('contract', { def: 'none' }),
  // 跳到 15 层精英：三选一填满 4 槽 → 替换
  S('selectFloor', 15), S('nextFloor'), S('reached'), S('click', 'winBuff'), S('click', 'buffCard', 0), S('digest'), S('click', 'winNext'),
  S('selectFloor', 20), S('nextFloor'), S('reached'), S('click', 'winBuff'), S('click', 'buffCard', 2), S('click', 'winNext'),
  S('selectFloor', 25), S('nextFloor'), S('reached'), S('click', 'winBuff'), S('click', 'buffCard', 0), S('click', 'winNext'),
  S('selectFloor', 30), S('nextFloor'), S('reached'), S('click', 'winBuff'), S('click', 'buffCard', 1), S('click', 'winNext'),
  S('selectFloor', 30), S('nextFloor'), S('reached'), S('click', 'winBuff'), S('click', 'buffCard', 0), S('click', 'winNext'),
  S('selectFloor', 35), S('nextFloor'), S('reached'), S('click', 'winBuff'), S('cards'), S('click', 'buffCard', 2), S('cards'), S('click', 'winNext'),
  S('selectFloor', 35), S('nextFloor'), S('reached'), S('click', 'winBuff'), S('cards'), S('click', 'buffCard', 0), S('cards'),
  S('click', 'buffReplace', 2), S('cards'), S('digest'), S('click', 'winNext'),
  // 整图（park，41 层起）：分帧加载、复用地块、过图行走、直达下一栋
  S('selectFloor', 41), S('canSwitch', true), S('nextFloor', { deferLoad: true }), S('digest'), S('tick', 0.016), S('tick', 0.016), S('digest'),
  S('reached'), S('click', 'winNext'), S('digest'), S('tick', 1), S('tick', 2.5), S('digest'), S('teleport'), S('digest'),
  S('reached'), S('click', 'winNext'), S('near', true), S('tick', 0.1), S('near', false), S('digest'),
  S('setModal', true), S('tick', 1), S('digest'), S('setModal', false), S('setBusy', true), S('digest'), S('setBusy', false),
  // 定向倒塌 / 分段起爆通关奖 ×1.4 / ×0.7
  S('contract', { def: { special: 'topple' }, toppled: 'zone' }), S('reached'), S('click', 'winNext'),
  S('contract', { def: { special: 'sequence' }, toppled: 'none', seqDone: false }), S('reached'), S('click', 'winNext'),
  S('contract', { def: { special: 'precision' }, seqDone: false }), S('digest'), S('contract', { def: 'none' }),
  // 无限层
  S('selectFloor', 121), S('nextFloor', { deferLoad: true }), S('tick', 0.02), S('tick', 0.02), S('digest'), S('reached'), S('digest'), S('click', 'winHome'),
  S('digest'),
  // 再进塔（整备）→ 开打 → 失败 → 去整备 → 关整备回失败卡 → 退塔
  S('enter'), S('digest'), S('startFloor', 7), S('timeout'), S('click', 'failPrep'), S('closePrep'), S('cards'), S('click', 'failClose'), S('digest'),
  S('openPrep'), S('closePrep'), S('exit'), S('digest'),
  S('enter', 9), S('closePrep'), S('digest'),
  // 坏存档、老武器 id、无尽进度清理
  S('setSave', { version: '2', floor: '205', best: 230.7, coins: -5, starter: 9, consecFails: '3', freeUps: 99,
    weapons: { tower_air: { owned: true, lv: 40 }, airstrike: { owned: false, lv: 3 }, drill: { lv: '7' }, 5: { owned: true } },
    coinTools: { drill: true, cutter: 'yes' }, skills: { crit: '4', fortune: 0, x: -1 }, toolbarPins: { tower_quake: true, sledge: false },
    equipped: 'tower_nuke', dailyFreeUp: { date: 20001, count: '2' }, buffPicks: { segment: 0, list: [{ id: 'wall_dmg', lv: 3 }, { lv: 2 }, { id: 'coin_bonus' }] },
    cleared: { park: { lv41: true, lv42: 'no' }, endless_1_park: { lv41: true }, endless_3_town: { lv61: true }, endless_4_park: { lv41: true } },
    adUsed: { 5: { double: true, x: 1 }, 125: { revive: true }, 170: { freeUp: true }, 205: { overdrive: true } },
    stats: { plays: '12', fails: 3, playSec: 99.5, nope: 1 } }), S('digest'),
  S('setSave', 'garbage'), S('digest'), S('setSave', null), S('digest'),
  S('reset'), S('digest'), S('stop'), S('digest'),
]

// ---------------------------------------------------------------- TS 解释器
function runTs() {
  const LOG = []
  const rec = (...a) => LOG.push(a.map(v => (v === undefined || v === null ? 'nil' : v)))
  // 多返回值：原版 { f() } 尾部的 nil 不进表；中间的 nil 这里没有
  const ret = (arr) => { const a = [...arr]; while (a.length && a[a.length - 1] == null) a.pop(); return a.map(v => v ?? 'nil') }
  const W = { AD_CAN: {}, AD_RESULTS: [], AD_BUSY: false, TODAY: 20000, MODAL: false, CAN_SWITCH: false, NEAR: false }
  const ads = {
    canShow: p => W.AD_CAN[p] !== false,
    isBusy: () => W.AD_BUSY,
    isUserCancel: r => r === 'cancel',
    todayKey: () => W.TODAY,
    trackOffer: (p, c) => rec('offer', p, c),
    resetContract: () => rec('adReset'),
    show: (p, cb, opts) => {
      const r = W.AD_RESULTS.shift() || [true, 'ok']
      rec('ad', p, opts ? opts.contract : undefined, r[0], r[1])
      cb(r[0], r[1])
      return true
    },
  }
  const C = { def: null, toppled: null, seqDone: false, timeLeft: 0, working: false }
  let disk = null
  TowerSave.setStorage({ read: () => disk, write: (_k, t) => { disk = t; rec('save'); return true } })
  TowerSave.setState(State)
  setSaveSink(() => { rec('stateSave'); return true })
  setHooks({
    toast: (t, k, s) => rec('toast', t, k, s), float: (_p, t, k, s) => rec('float', t, k, s), pulseCoins: () => rec('pulse'),
    sfx: n => rec('sfx', n), logEvent: (n, p) => rec('event', n, p),
  })
  TowerGrowth.page = (n, k) => rec('growth', 'Page', n, k)
  Tower.setEnv({
    ads,
    contract: {
      get def() { return C.def }, get toppled() { return C.toppled }, get seqDone() { return C.seqDone }, get timeLeft() { return C.timeLeft },
      working: () => C.working, extendTime: s => rec('extend', s),
    },
    isModalOpen: () => W.MODAL,
    setLoading: (on, text) => rec('loading', on === true, text),
    clearToast: () => rec('clearToast'),
    onTowerFloor: f => rec('rank', f),
  })
  let ri = 0
  Tower.rand = () => RAND[(ri++) % RAND.length]
  const cbRec = (name, ...a) => rec('cb', name, ...a)
  Tower.init({
    onLoadingStart: () => cbRec('onLoadingStart'),
    onBeforeEnter: () => cbRec('onBeforeEnter'),
    onCloseAll: () => cbRec('onCloseAll'),
    onLoadFloor: (def, hp, meta, o) => cbRec('onLoadFloor', defDigest(def), hp, meta.floor, o.wholeWorld, o.clearedKey),
    onSwitchFloor: (def, hp, meta, o) => cbRec('onSwitchFloor', defDigest(def), hp, meta.floor, o.walkTransit),
    CanSwitchPlot: srcNo => { cbRec('CanSwitchPlot', srcNo); return W.CAN_SWITCH },
    onPlotCleared: srcNo => cbRec('onPlotCleared', srcNo),
    onTransitChanged: show => cbRec('onTransitChanged', show),
    onTransitFinished: () => cbRec('onTransitFinished'),
    onTeleportNext: srcNo => cbRec('onTeleportNext', srcNo),
    PlotRegion: srcNo => ({ srcNo }),
    IsInRegion: (reg, pad) => { cbRec('IsInRegion', reg.srcNo, pad); return W.NEAR },
    IsNearTargetPlot: srcNo => W.NEAR,
    onGrantBuff: (id, sec) => cbRec('onGrantBuff', id, sec),
    onBeforeExit: () => cbRec('onBeforeExit'),
    onRestoreMode: () => cbRec('onRestoreMode'),
    onEquipChanged: id => cbRec('onEquipChanged', id),
    onOpenPrep: () => cbRec('onOpenPrep'),
    onClosePrep: () => cbRec('onClosePrep'),
    onShowWin: info => { cbRec('onShowWin', winDigest(info)); TowerCards.showWin(info) },
    onUpdateWinCard: info => { cbRec('onUpdateWinCard', winDigest(info)); TowerCards.updateWinEarned(info) },
    onShowFail: info => { cbRec('onShowFail', failDigest(info)); TowerCards.showFail(info) },
    onStarterGuide: g => { cbRec('onStarterGuide', g); TowerCards.showStarterGuide(g) },
    onHideCards: () => { cbRec('onHideCards'); TowerCards.closeAll() },
  })
  function offerDigest(o) {
    return o ? { floor: o.floor, segment: o.segment, targetSegment: o.targetSegment, rerolled: o.rerolled, rerollCount: o.rerollCount, picked: o.picked ?? 'nil', cards: o.cards.map(c => c.id) } : 'nil'
  }
  function defDigest(d) {
    return { id: d.id, time: d.time, target: d.target, special: d.special ?? 'nil', chapter: d.chapter, building: d.building, level: d.level ?? 'nil',
      penalty: d.penalty, map: d.map, kind: d.towerKind, name: d.name, affixes: (d.affixes || []).map(a => a.id) }
  }
  function winDigest(i) {
    return { floor: i.floor, nextFloor: i.nextFloor, kind: i.kind, earned: i.earned, bonus: i.bonus, totalGain: i.totalGain, atM1Cap: i.atM1Cap,
      firstCampaignClear: i.firstCampaignClear, bossFreeGranted: i.bossFreeGranted, showStarter: i.showStarter, bossWeapon: i.bossWeapon ? i.bossWeapon.id : 'nil',
      canDouble: i.canDouble, canFreeUp: i.canFreeUp, freeUpUsed: i.freeUpUsed, freeUpCap: i.freeUpCap, freeUpStock: i.freeUpStock,
      freeUpMaxStock: i.freeUpMaxStock, buffOffer: offerDigest(i.buffOffer), doubledGain: i.doubledGain ?? 'nil' }
  }
  function failDigest(i) {
    return { floor: i.floor, earned: i.earned, consecFails: i.consecFails, weakenPct: i.weakenPct, canRevive: i.canRevive, canOverdrive: i.canOverdrive,
      nextSuper: i.nextSuper ? i.nextSuper.id : 'nil' }
  }
  function digest() {
    const od = Tower.overdriveState()
    const boost = {}
    for (const t of TOOLS) {
      boost[t.id] = { tb: Tower.toolBoost(t), ub: Tower.ultBoost(t), cd: Tower.toolCdMul(t.id), pow: Tower.effectivePower(t), sk: Tower.skillCooldown(t),
        rt: Tower.toolRadiusTuneMul(t.id), sh: Tower.shockMul(t.id), ud: Tower.ultDmgMul(t.id) }
    }
    const coinIds = TowerTune.COIN_TOOLS.map(w => w.id), superIds = TowerTune.SUPER_WEAPONS.map(w => w.id)
    const g = Tower.getPreFloorStarterGuide()
    const ns = Tower.nextLockedSuperWeapon(), bw = Tower.bossUnlockWeapon(Tower.displayFloor())
    return {
      phase: Tower.phase(), active: Tower.active(), loaded: Tower.hasFloorLoaded(), floor: Tower.floor(), disp: Tower.displayFloor(), best: Tower.best(),
      coins: Tower.coins(), fails: Tower.consecFails(), starter: Tower.starterStage(), eff: Tower.effectiveStarterStage(), f1: Tower.isF1HammerTrial(),
      first: Tower.isFirstEntry(), paused: Tower.isPaused(), cdPaused: Tower.isCooldownPaused(), transit: Tower.inTransit(), tele: Tower.canTeleportNext(),
      hp: Tower.hpMul(), hp7: Tower.hpMul(7), inc: Tower.incomeMul(), toolbar: Tower.toolbarIds(), hud: ((h) => [h[0] ?? 'nil', h[1]])(Tower.hudSpecialText()), offer: offerDigest(Tower.buffOffer()),
      od: od ? { kind: od.kind, toolId: od.toolId ?? 'nil', armed: od.armedForFloor, active: od.active, remain: od.remain } : 'nil',
      trial: Tower.trialWeapon() ?? 'nil', frenzy: Tower.isFrenzyActive(), dmg: Tower.damageMul(), spd: Tower.speedMul(), swing: Tower.swingMul(),
      load: [Tower.applyLoadBuster(0.5), Tower.applyLoadBuster(1.0), Tower.applyLoadBuster(0.1)], radius: Tower.radiusMul(), after: Tower.aftershockInfo(),
      expl: Tower.explosiveMul(), slm: Tower.supportLossMul(), stun: Tower.stunMul(), frag: Tower.isFragile(), imp: Tower.impactScale(),
      aff: Tower.currentAffixes(), daily: Tower.dailyFreeUpInfo(), canFree: Tower.canWatchFreeUp(Tower.floor()), canOd: Tower.canOverdrive(), canRev: Tower.canRevive(),
      guide: g ?? 'nil', next: ns ? ns.id : 'nil', boss: bw ? bw.id : 'nil', crit: [Tower.rollCrit(), Tower.rollCrit()],
      ck: [Tower.clearedKey(), Tower.clearedKey(85, 'park'), Tower.clearedKey(130, 'town'), Tower.clearedKey(50, null)].map(x => x ?? 'nil'), wmk: Tower.worldMapKind() ?? 'nil',
      boost,
      coinUnlock: coinIds.map(id => Tower.isCoinToolUnlocked(id)), superUnlock: superIds.map(id => Tower.isSuperWeaponUnlocked(id)),
      canEquip: [...coinIds, ...superIds].map(id => Tower.canEquip(id)),
      state: { coins: State.coins, tool: State.tool, owned: Object.keys(State.owned).filter(k => State.owned[k]).sort(), toolLv: { ...State.toolLv },
        recent: [...State.recentTools], trial: State.trialTool ?? 'nil', up: { ...State.up }, bag: { ...State.bag, byMat: { ...State.bag.byMat } }, runDef: Run.def ? Run.def.id : 'nil' },
      save: JSON.parse(JSON.stringify(TowerSave.data)), frac: TowerSave.coinFrac, dirty: TowerSave.dirty,
    }
  }
  function cards() {
    const v = TowerCards.view()
    const Wd = w => ({ text: w.text, visible: w.visible, disabled: w.disabled, loading: w.loading, color: w.color ?? 'nil', kind: w.kind ?? 'nil', count: w.count ?? 'nil' })
    const out = { winOpen: v.winOpen, failOpen: v.failOpen, starterOpen: v.starterOpen, buffOpen: v.buffOpen, win: {}, fail: {}, starter: {}, buff: {} }
    for (const k of ['headline', 'earned', 'bossFreeBadge', 'starterBtn', 'weaponBtn', 'doubleBtn', 'adStrip', 'freeUpBtn', 'adHint', 'note', 'buffBtn', 'nextBtn', 'layer']) out.win[k] = Wd(v.win[k])
    for (const k of ['headline', 'info', 'weakenLabel', 'weakenBox', 'reviveBtn', 'frenzyBtn', 'trialBtn', 'adHint', 'odBox', 'layer']) out.fail[k] = Wd(v.fail[k])
    for (const k of ['title', 'desc', 'watchBtn', 'adHint', 'goBtn', 'layer']) out.starter[k] = Wd(v.starter[k])
    for (const k of ['sub', 'replaceTitle', 'replaceBox', 'statusLabel', 'rerollBtn', 'skipBtn', 'layer']) out.buff[k] = Wd(v.buff[k])
    out.buff.cards = v.buff.cards.map(c => ({ id: c.id ?? 'nil', card: Wd(c.card), title: Wd(c.title), tag: Wd(c.tag), desc: Wd(c.desc), btn: Wd(c.btn) }))
    out.buff.replaceBtns = v.buff.replaceBtns.map(Wd)
    return out
  }
  TowerSave.load()
  const steps = []
  for (const [op, a, b] of ops) {
    LOG.length = 0
    let r = 'nil', d = 'nil', cv = 'nil'
    switch (op) {
      case 'digest': d = digest(); break
      case 'cards': cv = cards(); break
      case 'enterFromHome': Tower.enterFromHome(); break
      case 'enter': Tower.enter(a ?? null); break
      case 'startFloor': Tower.startFloor(a, b); break
      case 'tick': Tower.tick(a); break
      case 'debris': Tower.onDebrisSpawn(1, 2, 3, a); break
      case 'contract': for (const k of Object.keys(a)) C[k] = a[k] === 'none' ? null : a[k]; break
      case 'reached': Tower.onReached(); break
      case 'timeout': Tower.onTimeout(); break
      case 'click': TowerCards.act[a](b); break
      case 'adResult': W.AD_RESULTS.push([a, b]); break
      case 'canSwitch': W.CAN_SWITCH = a; break
      case 'near': W.NEAR = a; break
      case 'setModal': W.MODAL = a; break
      case 'setBusy': W.AD_BUSY = a; break
      case 'today': W.TODAY = a; break
      case 'teleport': r = Tower.teleportToNext(); break
      case 'protectedHurt': Tower.onProtectedHurt(a, b); break
      case 'addStat': Tower.addStat(a, b); break
      case 'maxStat': Tower.maxStat(a, b); break
      case 'hammer': { const [t, n, e] = Tower.recordHammerHit(); r = [t, n, e] } break
      case 'resetHammer': Tower.resetHammerHits(); break
      case 'setCoins': TowerSave.data.coins = a; break
      case 'buyCoinTool': r = ret(Tower.buyCoinTool(a)); break
      case 'upgradeWeapon': r = ret(Tower.upgradeWeapon(a, b)); break
      case 'upgradeSkill': r = ret(Tower.upgradeSkill(a, b)); break
      case 'equip': r = ret(Tower.equipWeapon(a)); break
      case 'togglePin': r = ret(Tower.togglePin(a, b)); break
      case 'selectFloor': Tower.selectFloor(a); break
      case 'nextFloor': Tower.nextFloor(a); break
      case 'openPrep': Tower.openPrep(); break
      case 'closePrep': Tower.closePrep(); break
      case 'exit': Tower.exit(); break
      case 'stop': Tower.onStop(); break
      case 'reset': TowerSave.reset(); break
      case 'setSave': disk = a === null ? null : (typeof a === 'string' ? a : JSON.stringify(a)); r = TowerSave.load(); break
      default: throw new Error('未知操作 ' + op)
    }
    steps.push({ r, d, cv, log: JSON.parse(JSON.stringify(LOG)) })
  }
  return steps
}

// ---------------------------------------------------------------- 原版解释器（Lua）
const luaSteps = runTowerLua(`
require('stubs-tower-ui')
local State = require('Game.State')
State.Save = function() REC('stateSave') end
local Run = require('Game.Run')
local Tower = require('Game.Tower')
local TowerSave = require('Game.TowerSave')
local TowerCards = require('Game.TowerCards')
local TT = require('Data.TowerTune')
local C = require('Game.Contract')
TowerCards.Build({})
local RAND = ${toLua(RAND)}
local ri = 0
Tower.rand = function() local v = RAND[ri % #RAND + 1]; ri = ri + 1; return v end
local TOOLS = ${toLua(TOOLS)}
local CAN_SWITCH, NEAR = false, false
local function cbRec(name, ...) REC('cb', name, ...) end
local function offerDigest(o)
  if not o then return 'nil' end
  local ids = {}
  for i, c in ipairs(o.cards) do ids[i] = c.id end
  return { floor = o.floor, segment = o.segment, targetSegment = o.targetSegment, rerolled = o.rerolled, rerollCount = o.rerollCount, picked = o.picked or 'nil', cards = ids }
end
local function defDigest(d)
  local aff = {}
  for i, a in ipairs(d.affixes or {}) do aff[i] = a.id end
  return { id = d.id, time = d.time, target = d.target, special = d.special or 'nil', chapter = d.chapter, building = d.building, level = d.level or 'nil',
    penalty = d.penalty, map = d.map, kind = d.towerKind, name = d.name, affixes = aff }
end
local function winDigest(i)
  return { floor = i.floor, nextFloor = i.nextFloor, kind = i.kind, earned = i.earned, bonus = i.bonus, totalGain = i.totalGain, atM1Cap = i.atM1Cap,
    firstCampaignClear = i.firstCampaignClear, bossFreeGranted = i.bossFreeGranted, showStarter = i.showStarter, bossWeapon = i.bossWeapon and i.bossWeapon.id or 'nil',
    canDouble = i.canDouble, canFreeUp = i.canFreeUp, freeUpUsed = i.freeUpUsed, freeUpCap = i.freeUpCap, freeUpStock = i.freeUpStock,
    freeUpMaxStock = i.freeUpMaxStock, buffOffer = offerDigest(i.buffOffer), doubledGain = i.doubledGain or 'nil' }
end
local function failDigest(i)
  return { floor = i.floor, earned = i.earned, consecFails = i.consecFails, weakenPct = i.weakenPct, canRevive = i.canRevive, canOverdrive = i.canOverdrive,
    nextSuper = i.nextSuper and i.nextSuper.id or 'nil' }
end
Tower.Init({
  onLoadingStart = function() cbRec('onLoadingStart') end,
  onBeforeEnter = function() cbRec('onBeforeEnter') end,
  onCloseAll = function() cbRec('onCloseAll') end,
  onLoadFloor = function(def, hp, meta, o) cbRec('onLoadFloor', defDigest(def), hp, meta.floor, o.wholeWorld, o.clearedKey) end,
  onSwitchFloor = function(def, hp, meta, o) cbRec('onSwitchFloor', defDigest(def), hp, meta.floor, o.walkTransit) end,
  CanSwitchPlot = function(srcNo) cbRec('CanSwitchPlot', srcNo); return CAN_SWITCH end,
  onPlotCleared = function(srcNo) cbRec('onPlotCleared', srcNo) end,
  onTransitChanged = function(show) cbRec('onTransitChanged', show) end,
  onTransitFinished = function() cbRec('onTransitFinished') end,
  onTeleportNext = function(srcNo) cbRec('onTeleportNext', srcNo) end,
  PlotRegion = function(srcNo) return { srcNo = srcNo } end,
  IsInRegion = function(reg, pad) cbRec('IsInRegion', reg.srcNo, pad); return NEAR end,
  IsNearTargetPlot = function(srcNo) return NEAR end,
  onGrantBuff = function(id, sec) cbRec('onGrantBuff', id, sec) end,
  onBeforeExit = function() cbRec('onBeforeExit') end,
  onRestoreMode = function() cbRec('onRestoreMode') end,
  onEquipChanged = function(id) cbRec('onEquipChanged', id) end,
  onOpenPrep = function() cbRec('onOpenPrep') end,
  onClosePrep = function() cbRec('onClosePrep') end,
  onShowWin = function(info) cbRec('onShowWin', winDigest(info)); TowerCards.ShowWin(info) end,
  onUpdateWinCard = function(info) cbRec('onUpdateWinCard', winDigest(info)); TowerCards.UpdateWinEarned(info) end,
  onShowFail = function(info) cbRec('onShowFail', failDigest(info)); TowerCards.ShowFail(info) end,
  onStarterGuide = function(g) cbRec('onStarterGuide', g); TowerCards.ShowStarterGuide(g) end,
  onHideCards = function() cbRec('onHideCards'); TowerCards.CloseAll() end,
})
local function sortedKeys(t) local o = {} for k, v in pairs(t) do if v then o[#o + 1] = k end end table.sort(o) return o end
local function copy(t) local o = {} for k, v in pairs(t or {}) do o[k] = v end return o end
local function deep(t) if type(t) ~= 'table' then return t end local o = {} for k, v in pairs(t) do o[k] = deep(v) end return o end
local function digest()
  local od = Tower.OverdriveState()
  local boost = {}
  for _, t in ipairs(TOOLS) do
    boost[t.id] = { tb = { Tower.ToolBoost(t) }, ub = { Tower.UltBoost(t) }, cd = Tower.ToolCdMul(t.id), pow = Tower.EffectivePower(t), sk = Tower.SkillCooldown(t),
      rt = Tower.ToolRadiusTuneMul(t.id), sh = Tower.ShockMul(t.id), ud = Tower.UltDmgMul(t.id) }
  end
  local coinUnlock, superUnlock, canEquip = {}, {}, {}
  for _, w in ipairs(TT.COIN_TOOLS) do coinUnlock[#coinUnlock + 1] = { Tower.IsCoinToolUnlocked(w.id) }; canEquip[#canEquip + 1] = Tower.CanEquip(w.id) end
  for _, w in ipairs(TT.SUPER_WEAPONS) do superUnlock[#superUnlock + 1] = { Tower.IsSuperWeaponUnlocked(w.id) } end
  for _, w in ipairs(TT.SUPER_WEAPONS) do canEquip[#canEquip + 1] = Tower.CanEquip(w.id) end
  local g = Tower.GetPreFloorStarterGuide()
  local ns, bw = Tower.NextLockedSuperWeapon(), Tower.BossUnlockWeapon(Tower.DisplayFloor())
  local c1m, c1c = Tower.RollCrit()
  local c2m, c2c = Tower.RollCrit()
  return {
    phase = Tower.Phase(), active = Tower.Active(), loaded = Tower.HasFloorLoaded(), floor = Tower.Floor(), disp = Tower.DisplayFloor(), best = Tower.Best(),
    coins = Tower.Coins(), fails = Tower.ConsecFails(), starter = Tower.StarterStage(), eff = Tower.EffectiveStarterStage(), f1 = Tower.IsF1HammerTrial(),
    first = Tower.IsFirstEntry(), paused = Tower.IsPaused(), cdPaused = Tower.IsCooldownPaused(), transit = Tower.InTransit(), tele = Tower.CanTeleportNext(),
    hp = Tower.HpMul(), hp7 = Tower.HpMul(7), inc = Tower.IncomeMul(), toolbar = Tower.ToolbarIds(), hud = { (Tower.HudSpecialText()) or 'nil', select(2, Tower.HudSpecialText()) },
    offer = offerDigest(Tower.BuffOffer()),
    od = od and { kind = od.kind, toolId = od.toolId or 'nil', armed = od.armedForFloor, active = od.active, remain = od.remain } or 'nil',
    trial = Tower.TrialWeapon() or 'nil', frenzy = Tower.IsFrenzyActive(), dmg = Tower.DamageMul(), spd = Tower.SpeedMul(), swing = Tower.SwingMul(),
    load = { Tower.ApplyLoadBuster(0.5), Tower.ApplyLoadBuster(1.0), Tower.ApplyLoadBuster(0.1) }, radius = Tower.RadiusMul(), after = { Tower.AftershockInfo() },
    expl = Tower.ExplosiveMul(), slm = Tower.SupportLossMul(), stun = Tower.StunMul(), frag = Tower.IsFragile(), imp = Tower.ImpactScale(),
    aff = Tower.CurrentAffixes(), daily = { Tower.DailyFreeUpInfo() }, canFree = Tower.CanWatchFreeUp(Tower.Floor()), canOd = Tower.CanOverdrive(), canRev = Tower.CanRevive(),
    guide = g or 'nil', next = ns and ns.id or 'nil', boss = bw and bw.id or 'nil', crit = { { c1m, c1c }, { c2m, c2c } },
    ck = { Tower.ClearedKey() or 'nil', Tower.ClearedKey(85, 'park') or 'nil', Tower.ClearedKey(130, 'town') or 'nil', Tower.ClearedKey(50, nil) or 'nil' },
    wmk = Tower.WorldMapKind() or 'nil',
    boost = boost, coinUnlock = coinUnlock, superUnlock = superUnlock, canEquip = canEquip,
    state = { coins = State.coins, tool = State.tool, owned = sortedKeys(State.owned), toolLv = copy(State.toolLv), recent = copy(State.recentTools),
      trial = State.trialTool or 'nil', up = copy(State.up), bag = { count = State.bag.count, value = State.bag.value, cells = State.bag.cells, byMat = copy(State.bag.byMat) },
      runDef = Run.def and Run.def.id or 'nil' },
    save = deep(TowerSave.data), frac = TowerSave.coinFrac, dirty = TowerSave.dirty,
  }
end
local ops = ${toLua(ops)}
TowerSave.Load()
local steps = {}
for i, st in ipairs(ops) do
  LOG = {}
  local op, a, b = st[1], st[2], st[3]
  local r, d, cv = 'nil', 'nil', 'nil'
  if op == 'digest' then d = digest()
  elseif op == 'cards' then cv = CARDS_VIEW()
  elseif op == 'enterFromHome' then Tower.EnterFromHome()
  elseif op == 'enter' then Tower.Enter(a)
  elseif op == 'startFloor' then Tower.StartFloor(a, b)
  elseif op == 'tick' then Tower.Tick(a)
  elseif op == 'debris' then Tower.OnDebrisSpawn(1, 2, 3, a)
  elseif op == 'contract' then
    for k, v in pairs(a) do if v == 'none' then C[k] = nil else C[k] = v end end
  elseif op == 'reached' then Tower.OnReached()
  elseif op == 'timeout' then Tower.OnTimeout()
  elseif op == 'click' then CARDS_CLICK(a, b)
  elseif op == 'adResult' then AD_RESULTS[#AD_RESULTS + 1] = { a, b }
  elseif op == 'canSwitch' then CAN_SWITCH = a
  elseif op == 'near' then NEAR = a
  elseif op == 'setModal' then HUD_MODAL = a
  elseif op == 'setBusy' then AD_BUSY = a
  elseif op == 'today' then TODAY = a
  elseif op == 'teleport' then r = Tower.TeleportToNext()
  elseif op == 'protectedHurt' then Tower.OnProtectedHurt(a, b)
  elseif op == 'addStat' then Tower.AddStat(a, b)
  elseif op == 'maxStat' then Tower.MaxStat(a, b)
  elseif op == 'hammer' then r = { Tower.RecordHammerHit() }
  elseif op == 'resetHammer' then Tower.ResetHammerHits()
  elseif op == 'setCoins' then TowerSave.data.coins = a
  elseif op == 'buyCoinTool' then r = { Tower.BuyCoinTool(a) }
  elseif op == 'upgradeWeapon' then r = { Tower.UpgradeWeapon(a, b) }
  elseif op == 'upgradeSkill' then r = { Tower.UpgradeSkill(a, b) }
  elseif op == 'equip' then r = { Tower.EquipWeapon(a) }
  elseif op == 'togglePin' then r = { Tower.TogglePin(a, b) }
  elseif op == 'selectFloor' then Tower.SelectFloor(a)
  elseif op == 'nextFloor' then Tower.NextFloor(a)
  elseif op == 'openPrep' then Tower.OpenPrep()
  elseif op == 'closePrep' then Tower.ClosePrep()
  elseif op == 'exit' then Tower.Exit()
  elseif op == 'stop' then Tower.OnStop()
  elseif op == 'reset' then TowerSave.Reset()
  elseif op == 'setSave' then
    if a == nil then DISK['chailou_tower_save.json'] = nil
    elseif type(a) == 'string' then FILES['BAD'] = nil; DISK['chailou_tower_save.json'] = 'BAD'
    else SET_DISK(a) end
    r = TowerSave.Load()
  else error('未知操作 ' .. tostring(op)) end
  steps[i] = { r = deep(r), d = d, cv = cv, log = deep(LOG) }
end
print(json(steps))`)

// 'contract' 操作里清字段用 'none'（Lua 表里写 nil 等于没给这个键），两边都按 'none' → 清空处理
const tsSteps = runTs()
assert.equal(tsSteps.length, luaSteps.length)
let n = 0
for (let i = 0; i < ops.length; i++) {
  const t = tsSteps[i], l = luaSteps[i]
  const where = `#${i} ${JSON.stringify(ops[i]).slice(0, 80)}`
  close(norm(t.r), norm(l.r), where + ' 返回')
  close(norm(t.d), norm(l.d), where + ' 状态')
  close(norm(t.cv), norm(l.cv), where + ' 卡片')
  close(norm(t.log), norm(l.log), where + ' 流水')
  n += (Array.isArray(t.log) ? t.log.length : 0)
}
// 剧本确实走到了这些分支（防止对拍空转）
const allD = tsSteps.map(t => t.d).filter(d => d !== 'nil')
const allC = tsSteps.map(t => t.cv).filter(c => c !== 'nil')
const allLog = tsSteps.flatMap(t => t.log)
assert.ok(allD.some(d => d.f1 && d.phase === 'play'), 'F1 巨锤试用')
assert.ok(allD.some(d => d.frenzy), '狂暴生效')
assert.ok(allD.some(d => d.transit && d.tele), '过图行走 + 直达下一栋')
assert.ok(allD.some(d => d.floor >= 121 && d.hp > 1000), '无限层耐久 ×2.5')
assert.ok(allD.some(d => d.fails >= 2 && d.hp < TowerTune.hardness(d.floor)), '结构疲软')
assert.ok(allC.some(c => c.buff.replaceBox.visible), '三选一槽满替换')
assert.ok(allC.some(c => c.buff.rerollBtn.text === '本轮已换一批'), '换一批')
assert.ok(allC.some(c => c.win.weaponBtn.visible && c.win.weaponBtn.text === '解锁脉冲钻'), 'Boss 解锁武器按钮')
assert.ok(allC.some(c => c.starterOpen), '巨锤引导卡')
assert.ok(allC.some(c => c.fail.weakenBox.visible), '失败卡疲软提示')
assert.ok(allLog.some(e => e[0] === 'event' && e[1] === 'tower_buff_pick'), '三选一埋点')
assert.ok(allLog.some(e => e[0] === 'cb' && e[1] === 'onSwitchFloor'), '整图复用')
assert.ok(allLog.some(e => e[0] === 'loading' && e[1] === true), '搬运中遮罩')
console.log(`tower-flow ok：${ops.length} 步剧本，状态 / 卡片控件 / ${n} 条流水（提示、音效、广告、埋点、回调、落盘）逐步一致`)
