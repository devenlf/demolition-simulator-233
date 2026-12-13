// 爬塔「拆遍全城」界面（DOM）≈ 原版 2bf27d7 TowerPanel.lua（整备面板：武器 / 技能两页 + 战前助推 + 「开始第 N 层」）、
// TowerCards.lua（通关 / 失败 / 巨锤引导 / 工地三选一四张卡）、Hud.SetLoading（「搬运中…」遮罩）。
// 只画：数据来自 view.towerPrep / towerCards / towerLoading（main/tower-views.ts 拼好；卡片控件状态是 game/tower/tower-cards.ts 的 Widget 原样），
// 按钮回调 UiCallbacks.onTowerPrepTab / onTowerPrepAction / onTowerCard。尺寸、字号照原版 Lua（Theme.FS：title 20 / h2 16 / body 13 / small 12 / tiny 11）。
// 超武面板（原版整备底栏「超武」、局内右上「超武」）是 M2，这一版不出。
import {
  adButton, button, C, coinChip, css, div, img, panel, pt, setText, show, span, tabs, tag, toolIcon, headerRight,
  type AdBtn, type Btn, type Panel, type Tabs,
} from './dom'
import type { TowerBtnView, TowerCardsView, TowerPrepView, TowerSkillRowView, TowerWeaponRowView, TowerWidgetView, UiCallbacks } from './view'

/** Theme.C 键名 → 颜色 */
function themeColor(k: string | null | undefined, def: string): string {
  switch (k) {
    case 'yellow': return C.yellow
    case 'orange': return C.orange
    case 'good': return C.good
    case 'bad': return C.bad
    case 'text': return C.text
    case 'textDim': return C.textDim
    default: return def
  }
}

function applyBtn(b: Btn, v: TowerBtnView) {
  b.setVisible(v.visible !== false)
  b.setText(v.text)
  b.setDisabled(!!v.disabled)
  if (v.kind) b.setKind(v.kind as any)
}

function applyAdBtn(b: AdBtn, v: TowerBtnView | TowerWidgetView) {
  b.setVisible(v.visible !== false)
  b.setText(v.text)
  b.setDisabled(!!v.disabled)
  const w = v as TowerWidgetView
  if (w.loading === false) b.setLoading(false)
  if (w.count !== undefined) b.setCount(w.count ? w.count[0] : null, w.count ? w.count[1] : null)
}

/** 卡片上的一个标签控件 */
function applyLabel(el: HTMLElement, w: TowerWidgetView, defColor: string) {
  show(el, w.visible)
  setText(el, w.text)
  css(el, 'color', themeColor(w.color, defColor))
}

/** 卡片上的一个普通按钮控件 */
function applyWidgetBtn(b: Btn, w: TowerWidgetView) {
  b.setVisible(w.visible)
  b.setText(w.text)
  b.setDisabled(w.disabled)
  if (w.kind) b.setKind(w.kind as any)
}

interface WeaponRowEl {
  root: HTMLDivElement; icon: HTMLImageElement; name: HTMLSpanElement; lv: HTMLSpanElement; desc: HTMLDivElement; stat: HTMLDivElement
  pin: Btn; free: Btn; up: Btn; act: Btn; watch: AdBtn
}
interface SkillRowEl { root: HTMLDivElement; name: HTMLSpanElement; lv: HTMLSpanElement; eff: HTMLDivElement; desc: HTMLDivElement; free: Btn; up: Btn }

export class TowerLayer {
  readonly root: HTMLDivElement
  // ---- 整备面板
  readonly prep: Panel
  private readonly prepTabs: Tabs
  private readonly prepCoin: HTMLSpanElement
  private readonly summary: HTMLDivElement
  private readonly buffLine: HTMLDivElement
  private readonly odBar: HTMLDivElement
  private readonly odLabel: HTMLSpanElement
  private readonly odFrenzy: AdBtn
  private readonly odTrial: AdBtn
  private readonly weaponsBody: HTMLDivElement
  private readonly skillsBody: HTMLDivElement
  private readonly pinSummary: HTMLSpanElement
  private readonly startBtn: Btn
  private readonly superBtn: Btn
  private readonly wRows = new Map<string, WeaponRowEl>()
  private readonly sRows = new Map<string, SkillRowEl>()
  private prepSeq = -1
  private prepRev = -1
  // ---- 卡片
  readonly win: Panel
  readonly fail: Panel
  readonly starter: Panel
  readonly buff: Panel
  private readonly w: Record<string, any> = {}
  private readonly f: Record<string, any> = {}
  private readonly s: Record<string, any> = {}
  private readonly b: Record<string, any> = {}
  // ---- 搬运中
  readonly loading: HTMLDivElement
  private readonly loadingText: HTMLDivElement

  constructor(stage: HTMLElement, private readonly cb: UiCallbacks) {
    this.root = div('layer', stage)
    this.root.dataset.layer = 'tower'
    const act = (a: string, id?: string) => () => this.cb.onTowerPrepAction?.(a, id)
    const card = (a: string, arg?: number) => () => this.cb.onTowerCard?.(a, arg)

    // ================================================================ 整备面板（Theme.Panel tower_prep：94% × 92%，最大 940 × 490）
    this.prep = panel({ name: 'towerPrep', title: '爬塔整备', icon: 'ui_upgrade', width: '94%', maxWidth: 940, height: '92%', maxHeight: 490, onClose: act('close') }, this.root)
    this.prep.layer.id = 'tower_prep'
    this.prepTabs = tabs([{ key: 'weapons', text: '武器' }, { key: 'skills', text: '技能' }],
      key => this.cb.onTowerPrepTab?.(key === 'skills' ? 'skills' : 'weapons'), { fontPt: 14, minWidth: 68 })
    headerRight(this.prep, this.prepTabs.root)
    const chip = coinChip(15)
    headerRight(this.prep, chip.root)
    this.prepCoin = chip.label
    const body = div('col', this.prep.body)
    body.style.cssText = 'flex:1 1 0;min-height:0;padding:10px;'
    this.summary = div('b', body)
    this.summary.style.cssText = `font-size:${pt(12)};color:${C.yellow};white-space:nowrap;overflow:hidden;text-overflow:ellipsis;`
    this.buffLine = div('', body)
    this.buffLine.style.cssText = `font-size:${pt(11)};color:${C.textDim};margin-top:6px;`
    // 战前助推栏（失败 ≥1 次）
    this.odBar = div('row', body)
    this.odBar.id = 'tower_prep_od_bar'
    this.odBar.style.cssText = `margin-top:6px;padding:4px 10px;background:${C.panelDark};border:1.5px solid ${C.orange};border-radius:4px;`
    this.odLabel = span('b grow', this.odBar, '战前助推：')
    this.odLabel.style.cssText += `font-size:${pt(12)};color:${C.yellow};`
    this.odFrenzy = adButton('30秒狂暴', 'sm', act('frenzy'), this.odBar)
    this.odFrenzy.root.id = 'tower_prep_frenzy'
    this.odFrenzy.root.style.cssText += 'height:36px;margin-left:8px;'
    this.odTrial = adButton('试用超级武器', 'sm', act('trial'), this.odBar)
    this.odTrial.root.id = 'tower_prep_trial'
    this.odTrial.root.style.cssText += 'height:36px;margin-left:8px;'
    show(this.odBar, false)
    this.weaponsBody = div('col tw-scroll', body)
    this.weaponsBody.id = 'tower_weapons_view'
    this.skillsBody = div('col tw-scroll', body)
    this.skillsBody.id = 'tower_skills_view'
    const skHead = div('b', this.skillsBody, '通用技能 · 全部武器通用加成')
    skHead.style.cssText = `font-size:${pt(13)};color:${C.yellow};`
    show(this.skillsBody, false)
    // 底栏
    const foot = div('row tw-foot', this.prep.card)
    this.pinSummary = span('grow ell', foot, '')
    this.pinSummary.style.cssText += `font-size:${pt(12)};color:${C.textDim};`
    this.superBtn = button('超武', 'secondary', 'md', () => {}, foot)
    this.superBtn.setVisible(false)
    const home = button('回首页', 'ghost', 'md', act('home'), foot)
    home.root.id = 'tower_prep_home'
    home.root.style.marginLeft = '10px'
    this.startBtn = button('开始第 1 层', 'primary', 'md', act('start'), foot)
    this.startBtn.root.id = 'tower_start_btn'
    this.startBtn.root.style.cssText += 'min-width:160px;margin-left:10px;'
    show(this.prep.layer, false)

    // ================================================================ 通关卡（tower_win：620 宽）
    const W = this.w
    this.win = panel({ name: 'towerWin', title: '通关！', width: 620, maxWidth: '92%', onClose: card('winClose') }, this.root)
    this.win.layer.id = 'tower_win'
    const wb = div('col tw-cardbody', this.win.body)
    W.headline = div('b tw-c', wb)
    W.headline.style.fontSize = '26.67px'
    W.earned = div('tw-c', wb)
    W.earned.id = 'tower_win_earned'
    W.earned.style.fontSize = pt(13)
    W.bossFreeBadge = tag('Boss 通关赠送：免费升级 +1', C.good, wb)
    W.adStrip = div('row tw-w100', wb)
    W.starterBtn = adButton('保留巨锤(1/3)', 'sm', card('winStarter'), W.adStrip, 'grow')
    W.starterBtn.root.id = 'tower_win_starter'
    W.weaponBtn = adButton('解锁武器', 'sm', card('winWeapon'), W.adStrip, 'grow')
    W.weaponBtn.root.id = 'tower_win_weapon'
    W.doubleBtn = adButton('Boss奖励×2', 'sm', card('winDouble'), W.adStrip, 'grow')
    W.doubleBtn.root.id = 'tower_win_double'
    W.freeUpBtn = adButton('看视频领免费升级 +1', 'sm', card('winFreeUp'), wb, 'tw-w100')
    W.freeUpBtn.root.id = 'tower_win_freeup'
    W.adHint = div('tw-c tw-w100', wb)
    W.adHint.id = 'tower_win_hint'
    W.adHint.style.fontSize = pt(11)
    W.note = div('tw-c tw-w100', wb)
    W.note.id = 'tower_win_note'
    W.note.style.fontSize = pt(12)
    const wRow = div('row tw-w100 tw-btnrow', wb)
    W.homeBtn = button('回首页', 'ghost', 'sm', card('winHome'), wRow)
    W.homeBtn.root.id = 'tower_win_home'
    W.homeBtn.root.style.width = '92px'
    W.prepBtn = button('去整备', 'secondary', 'sm', card('winPrep'), wRow, 'grow')
    W.prepBtn.root.id = 'tower_win_prep'
    W.buffBtn = button('工地三选一', 'primary', 'sm', card('winBuff'), wRow, 'grow')
    W.buffBtn.root.id = 'tower_win_buff'
    W.nextBtn = button('下一层', 'primary', 'sm', card('winNext'), wRow, 'grow')
    W.nextBtn.root.id = 'tower_win_next'
    show(this.win.layer, false)

    // ================================================================ 失败卡（tower_fail：560 宽）
    const F = this.f
    this.fail = panel({ name: 'towerFail', title: '挑战失败', width: 560, maxWidth: '92%', onClose: card('failClose') }, this.root)
    this.fail.layer.id = 'tower_fail'
    const fb = div('col tw-cardbody', this.fail.body)
    F.headline = div('b tw-c', fb)
    F.headline.style.fontSize = '26.67px'
    F.info = div('tw-c', fb)
    F.info.style.fontSize = pt(13)
    F.weakenBox = div('', fb)
    F.weakenBox.style.cssText = `padding:3px 10px;border:1px solid ${C.good};border-radius:3px;background:rgba(76,178,92,0.14);`
    F.weakenLabel = div('b tw-c', F.weakenBox)
    F.weakenLabel.style.fontSize = pt(11)
    F.reviveBtn = adButton('看视频续 30 秒', 'sm', card('failRevive'), fb, 'tw-w100')
    F.reviveBtn.root.id = 'tower_fail_revive'
    F.odBox = div('col tw-w100', fb)
    F.odBox.id = 'tower_fail_od_box'
    const odl = div('', F.odBox, '看视频助推本层重开（二选一 · 每层限 1 次）：')
    odl.style.cssText = `font-size:${pt(11)};color:${C.yellow};margin-bottom:4px;`
    const odRow = div('row tw-w100 tw-btnrow', F.odBox)
    F.frenzyBtn = adButton('30秒狂暴', 'sm', card('failFrenzy'), odRow, 'grow')
    F.frenzyBtn.root.id = 'tower_fail_frenzy'
    F.trialBtn = adButton('试用超级武器', 'sm', card('failTrial'), odRow, 'grow')
    F.trialBtn.root.id = 'tower_fail_trial'
    F.adHint = div('tw-c tw-w100', fb)
    F.adHint.id = 'tower_fail_hint'
    F.adHint.style.fontSize = pt(11)
    const fRow = div('row tw-w100 tw-btnrow', fb)
    F.prepBtn = button('去整备', 'secondary', 'sm', card('failPrep'), fRow, 'grow')
    F.prepBtn.root.id = 'tower_fail_prep'
    F.retryBtn = button('重来本层', 'primary', 'sm', card('failRetry'), fRow, 'grow')
    F.retryBtn.root.id = 'tower_fail_retry'
    show(this.fail.layer, false)

    // ================================================================ 巨锤引导卡（tower_starter：520 宽）
    const S = this.s
    this.starter = panel({ name: 'towerStarter', title: '开局神器进阶', width: 520, maxWidth: '92%', onClose: card('starterClose') }, this.root)
    this.starter.layer.id = 'tower_starter'
    const sb = div('col tw-cardbody', this.starter.body)
    sb.style.padding = '12px'
    const sRow = div('row tw-w100', sb)
    img(toolIcon('tower_hammer'), 52, sRow).style.flexShrink = '0'
    const sCol = div('col grow', sRow)
    sCol.style.marginLeft = '10px'
    S.title = div('b', sCol)
    S.title.style.fontSize = pt(16)
    S.desc = div('', sCol)
    S.desc.style.cssText = `font-size:${pt(12)};margin-top:3px;`
    S.watchBtn = adButton('看视频强化破城巨锤', 'md', card('starterWatch'), sb, 'tw-w100')
    S.watchBtn.root.id = 'tower_starter_watch'
    S.adHint = div('tw-c tw-w100', sb)
    S.adHint.id = 'tower_starter_hint'
    S.adHint.style.fontSize = pt(11)
    S.goBtn = button('直接开打', 'secondary', 'sm', card('starterGo'), sb, 'tw-w100')
    S.goBtn.root.id = 'tower_starter_go'
    show(this.starter.layer, false)

    // ================================================================ 工地三选一（tower_buffpick：620 宽）
    const B = this.b
    this.buff = panel({ name: 'towerBuff', title: '工地三选一', width: 620, maxWidth: '92%', onClose: card('buffClose') }, this.root)
    this.buff.layer.id = 'tower_buffpick'
    const bb = div('col tw-cardbody', this.buff.body)
    B.sub = div('tw-c tw-w100', bb)
    B.sub.style.fontSize = pt(12)
    const cardsRow = div('row tw-w100 tw-btnrow', bb)
    cardsRow.style.alignItems = 'stretch'
    B.cards = [0, 1, 2].map(i => {
      const c = div('col grow tw-buffcard', cardsRow)
      const title = div('b tw-c', c)
      title.style.fontSize = '15px'
      const tg = div('b tw-c', c)
      tg.style.fontSize = pt(11)
      const desc = div('tw-c', c)
      desc.style.cssText = `font-size:${pt(11)};flex:1 1 auto;`
      const btn = button('选择', 'primary', 'sm', card('buffCard', i), c, 'tw-w100')
      btn.root.id = 'tower_buff_card_' + (i + 1)
      return { card: c, title, tag: tg, desc, btn }
    })
    B.replaceBox = div('col tw-w100', bb)
    B.replaceBox.style.cssText = `padding:6px;background:${C.panelDark};border:1px solid ${C.orange};border-radius:4px;`
    B.replaceTitle = div('tw-c tw-w100', B.replaceBox)
    B.replaceTitle.style.fontSize = pt(11)
    const rRow = div('row tw-w100 tw-btnrow', B.replaceBox)
    rRow.style.marginTop = '4px'
    B.replaceBtns = [1, 2, 3, 4].map(r => {
      const btn = button('槽位' + r, 'secondary', 'sm', card('buffReplace', r), rRow, 'grow')
      btn.root.id = 'tower_buff_replace_' + r
      return btn
    })
    B.statusLabel = div('tw-c tw-w100', bb)
    B.statusLabel.id = 'tower_buff_status'
    B.statusLabel.style.fontSize = pt(11)
    const bRow = div('row tw-w100 tw-btnrow', bb)
    B.skipBtn = button('先跳过', 'ghost', 'sm', card('buffSkip'), bRow)
    B.skipBtn.root.id = 'tower_buff_skip'
    B.skipBtn.root.style.width = '100px'
    B.rerollBtn = adButton('看视频换一批', 'sm', card('buffReroll'), bRow, 'grow')
    B.rerollBtn.root.id = 'tower_buff_reroll'
    show(this.buff.layer, false)

    // ================================================================ 搬运中（Hud.SetLoading：12,16,22,210 底 + 金边面板，拦点击）
    this.loading = div('layer overlay', this.root)
    this.loading.id = 'hud_loading_layer'
    this.loading.style.cssText += 'background:rgba(12,16,22,0.82);pointer-events:auto;display:flex;align-items:center;justify-content:center;'
    const lp = div('bv', this.loading)
    lp.style.cssText += `padding:16px 28px;--bg:${C.panel};--bd:${C.gold};--bw:2px;--cx:10px;--cy:6px;`
    this.loadingText = div('b', lp, '搬运中…')
    this.loadingText.id = 'hud_loading_label'
    this.loadingText.style.cssText = `font-size:${pt(18)};color:${C.gold};text-shadow:0 0 2px #000,1px 1px 2px #000;text-align:center;`
    show(this.loading, false)
  }

  /** 有没有开着的爬塔弹层（DomUi 用：藏触控面板、开箱加倍卡片） */
  isOpen(prep: TowerPrepView | null | undefined, cards: TowerCardsView | null | undefined): boolean {
    return !!prep || !!cards
  }

  update(prep: TowerPrepView | null | undefined, cards: TowerCardsView | null | undefined, loading: string | null | undefined) {
    show(this.prep.layer, !!prep)
    if (prep) this.updatePrep(prep)
    show(this.win.layer, !!cards && cards.winOpen)
    show(this.fail.layer, !!cards && cards.failOpen)
    show(this.starter.layer, !!cards && cards.starterOpen)
    show(this.buff.layer, !!cards && cards.buffOpen)
    if (cards) this.updateCards(cards)
    show(this.loading, !!loading)
    if (loading) setText(this.loadingText, loading)
  }

  // -------------------------------------------------------------------------- 整备
  private weaponRow(r: TowerWeaponRowView): WeaponRowEl {
    let e = this.wRows.get(r.id)
    if (e) return e
    const a = (x: string) => () => this.cb.onTowerPrepAction?.(x, r.id)
    const root = div('row bv bvs tw-wrow', this.weaponsBody)
    root.id = 'tower_w_' + r.id
    const icon = img(toolIcon(r.id), 42, root)
    icon.style.flexShrink = '0'
    const col = div('col grow', root)
    col.style.marginLeft = '8px'
    const nr = div('row', col)
    const name = span('b', nr, r.name)
    name.style.cssText += `font-size:${pt(16)};color:${C.text};`
    const lv = span('b', nr, '')
    lv.style.cssText += `font-size:${pt(12)};margin-left:6px;`
    const desc = div('', col)
    desc.style.cssText = `font-size:${pt(11)};color:${C.textDim};margin-top:2px;`
    const stat = div('', col)
    stat.id = 'tower_wstat_' + r.id
    stat.style.cssText = `font-size:${pt(11)};color:${C.good};margin-top:2px;white-space:nowrap;`
    const btns = div('row tw-rowbtns', root)
    const pin = button('携带', 'secondary', 'sm', a('pin'), btns, 'tw-b36')
    pin.root.id = 'tower_pin_' + r.id
    pin.root.style.minWidth = '76px'
    const free = button('免费升', 'accent', 'sm', a('free'), btns, 'tw-b36')
    free.root.id = 'tower_wfree_' + r.id
    free.root.style.minWidth = '72px'
    const up = button('升级', 'primary', 'sm', a('up'), btns, 'tw-b36')
    up.root.id = 'tower_wup_' + r.id
    up.root.style.minWidth = '84px'
    const actB = button('装备', 'primary', 'sm', a('act'), btns, 'tw-b36')
    actB.root.id = 'tower_act_' + r.id
    actB.root.style.minWidth = '76px'
    const watch = adButton('看视频解锁', 'sm', a('watch'), btns, 'tw-b36')
    watch.root.id = 'tower_watch_' + r.id
    e = { root, icon, name, lv, desc, stat, pin, free, up, act: actB, watch }
    this.wRows.set(r.id, e)
    return e
  }

  private skillRow(r: TowerSkillRowView): SkillRowEl {
    let e = this.sRows.get(r.id)
    if (e) return e
    const a = (x: string) => () => this.cb.onTowerPrepAction?.(x, r.id)
    const root = div('row bv bvs tw-wrow tw-srow', this.skillsBody)
    root.id = 'tower_sk_' + r.id
    const col = div('col grow', root)
    const nr = div('row', col)
    const name = span('b', nr, r.name)
    name.style.cssText += `font-size:${pt(13)};color:${C.text};`
    const lv = span('b', nr, '')
    lv.style.cssText += `font-size:${pt(12)};margin-left:8px;`
    const eff = div('', col)
    eff.style.cssText = `font-size:${pt(11)};color:${C.good};margin-top:2px;`
    const desc = div('', col)
    desc.style.cssText = `font-size:${pt(11)};color:${C.textDim};margin-top:2px;`
    const btns = div('row tw-rowbtns', root)
    const free = button('免费升', 'accent', 'sm', a('skillFree'), btns, 'tw-b36')
    free.root.id = 'tower_sfree_' + r.id
    free.root.style.width = '68px'
    const up = button('升级', 'primary', 'sm', a('skillUp'), btns, 'tw-b36')
    up.root.id = 'tower_sup_' + r.id
    up.root.style.minWidth = '96px'
    e = { root, name, lv, eff, desc, free, up }
    this.sRows.set(r.id, e)
    return e
  }

  private updatePrep(v: TowerPrepView) {
    if (v.openSeq !== this.prepSeq) {
      this.prepSeq = v.openSeq
      this.prepRev = -1
      this.weaponsBody.scrollTop = 0
      this.skillsBody.scrollTop = 0
    }
    if (v.rev === this.prepRev) return
    this.prepRev = v.rev
    this.prepTabs.select(v.tab)
    show(this.weaponsBody, v.tab === 'weapons')
    show(this.skillsBody, v.tab === 'skills')
    setText(this.prepCoin, Math.floor(v.coins).toLocaleString('en-US'))
    setText(this.summary, v.summary)
    setText(this.buffLine, v.buffLine)
    setText(this.pinSummary, v.pinSummary)
    this.startBtn.setText(v.startText)
    this.superBtn.setVisible(!!v.superBtn)
    const od = v.overdrive
    show(this.odBar, !!od)
    if (od) {
      setText(this.odLabel, od.label)
      this.odFrenzy.setVisible(od.frenzy)
      this.odFrenzy.setLoading(false)
      this.odTrial.setVisible(!!od.trial)
      if (od.trial) { this.odTrial.setText(od.trial); this.odTrial.setLoading(false) }
    }
    for (const r of v.weapons) {
      const e = this.weaponRow(r)
      setText(e.lv, r.lv)
      css(e.lv, 'color', themeColor(r.lvColor, C.yellow))
      setText(e.desc, r.desc)
      setText(e.stat, r.stat)
      applyBtn(e.pin, r.pin)
      applyBtn(e.free, r.free)
      applyBtn(e.up, r.up)
      applyBtn(e.act, r.act)
      applyAdBtn(e.watch, r.watch)
      if (r.watch.visible) e.watch.setLoading(false)
      css(e.root, '--bd', r.equipped ? C.yellow : C.edge)
    }
    for (const r of v.skills) {
      const e = this.skillRow(r)
      setText(e.lv, r.lv)
      css(e.lv, 'color', themeColor(r.lvColor, C.yellow))
      setText(e.eff, r.eff)
      setText(e.desc, r.desc)
      applyBtn(e.free, r.free)
      applyBtn(e.up, r.up)
    }
  }

  // -------------------------------------------------------------------------- 卡片
  private cardsSig = ''
  private updateCards(v: TowerCardsView) {
    // 控件状态没变就不碰 DOM（「视频加载中…」由广告按钮自己管，每帧重设会把它冲掉）
    const sig = `${v.rev}|${v.noAds ? 1 : 0}|${v.winOpen ? 1 : 0}${v.failOpen ? 1 : 0}${v.starterOpen ? 1 : 0}${v.buffOpen ? 1 : 0}`
    if (sig === this.cardsSig) return
    this.cardsSig = sig
    const W = this.w, F = this.f, S = this.s, B = this.b
    if (v.winOpen) {
      const x = v.win
      applyLabel(W.headline, x.headline, C.yellow)
      applyLabel(W.earned, x.earned, C.text)
      show(W.bossFreeBadge, x.bossFreeBadge.visible)
      show(W.adStrip, x.adStrip.visible)
      applyAdBtn(W.starterBtn, x.starterBtn)
      applyAdBtn(W.weaponBtn, x.weaponBtn)
      applyAdBtn(W.doubleBtn, x.doubleBtn)
      applyAdBtn(W.freeUpBtn, x.freeUpBtn)
      applyLabel(W.adHint, x.adHint, C.yellow)
      applyLabel(W.note, x.note, C.textDim)
      applyWidgetBtn(W.homeBtn, x.homeBtn)
      applyWidgetBtn(W.prepBtn, x.prepBtn)
      applyWidgetBtn(W.buffBtn, x.buffBtn)
      applyWidgetBtn(W.nextBtn, x.nextBtn)
    }
    if (v.failOpen) {
      const x = v.fail
      applyLabel(F.headline, x.headline, C.bad)
      applyLabel(F.info, x.info, C.text)
      show(F.weakenBox, x.weakenBox.visible)
      applyLabel(F.weakenLabel, x.weakenLabel, C.good)
      applyAdBtn(F.reviveBtn, x.reviveBtn)
      show(F.odBox, x.odBox.visible)
      applyAdBtn(F.frenzyBtn, x.frenzyBtn)
      applyAdBtn(F.trialBtn, x.trialBtn)
      applyLabel(F.adHint, x.adHint, C.orange)
      applyWidgetBtn(F.prepBtn, x.prepBtn)
      applyWidgetBtn(F.retryBtn, x.retryBtn)
    }
    if (v.starterOpen) {
      const x = v.starter
      applyLabel(S.title, x.title, C.yellow)
      applyLabel(S.desc, x.desc, C.textDim)
      applyAdBtn(S.watchBtn, x.watchBtn)
      applyLabel(S.adHint, x.adHint, C.orange)
      applyWidgetBtn(S.goBtn, x.goBtn)
    }
    if (v.buffOpen) {
      const x = v.buff
      applyLabel(B.sub, x.sub, C.textDim)
      x.cards.forEach((c, i) => {
        const e = B.cards[i]
        if (!e) return
        show(e.card, c.card.visible)
        applyLabel(e.title, c.title, C.yellow)
        applyLabel(e.tag, c.tag, C.good)
        applyLabel(e.desc, c.desc, C.text)
        applyWidgetBtn(e.btn, c.btn)
      })
      show(B.replaceBox, x.replaceBox.visible)
      applyLabel(B.replaceTitle, x.replaceTitle, C.orange)
      x.replaceBtns.forEach((rb, i) => { if (B.replaceBtns[i]) applyWidgetBtn(B.replaceBtns[i], rb) })
      applyLabel(B.statusLabel, x.statusLabel, C.yellow)
      applyAdBtn(B.rerollBtn, x.rerollBtn)
      applyWidgetBtn(B.skipBtn, x.skipBtn)
    }
  }
}
