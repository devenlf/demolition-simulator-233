// 各弹窗面板（统一 Theme.Panel 外观）：工具棚 / 工具图鉴（Shop.lua）、合同板（Board.lua）、暂停（PauseMenu.lua）、
// 设置（Settings.lua）、成就（AchievePanel.lua）、金色军火箱（CratePanel.lua）、金币不够（ShortPanel.lua）、
// 超时救援（Hud.lua buildOvertime）。面板只建一次；选中哪件 / 哪一章 / 哪一页这种临时状态由面板自己记，
// 打开（openSeq 变了）时按 view 给的初值复位。
import {
  adButton, bar, button, C, cls, coinChip, confirmBox, css, div, fmt, glyph, hazard, headerRight, iconUrl, img, mss, onTap, panel, pct,
  pt, redDot, ring, setText, shortPrice, shortTime, show, sigOf, span, statBar, tabs, tag, tintIcon, toolIcon,
  slider, toggle, type AdBtn, type Btn, type Panel, type Tabs,
} from './dom'
import { COMPANY } from './home'
import type {
  AchieveView, BoardView, CrateOfferView, CratePendView, IapView, OvertimeView, PauseView, SettingsView, ShopToolView, ShopView, ShortView,
  UiCallbacks,
} from './view'

// ============================================================================ 工具棚 / 工具图鉴
const GRADE_NAME = ['手工', '电动', '机械', '神装']
const UPKEEP_NAME: Record<string, string> = { explosive: '炸药', fuel: '油费', power: '电费' }

interface Card {
  root: HTMLDivElement
  icon: HTMLImageElement
  name: HTMLSpanElement
  sub: HTMLSpanElement
  dot: HTMLSpanElement
  id: string
}

export class ShopPanel {
  readonly p: Panel
  private readonly tabs: Tabs
  private readonly segTabs: Tabs
  private readonly coin: { root: HTMLDivElement; label: HTMLSpanElement }
  private readonly toolBody: HTMLDivElement
  private readonly upBody: HTMLDivElement
  private readonly gridScroll: HTMLDivElement
  private readonly grid: HTMLDivElement
  private readonly note: HTMLDivElement
  private cards: Card[] = []
  private cardSig = ''
  // 详情
  private readonly d: {
    root: HTMLDivElement; scroll: HTMLDivElement; icon: HTMLImageElement; name: HTMLDivElement; tier: HTMLSpanElement; state: HTMLSpanElement
    desc: HTMLDivElement; bars: ReturnType<typeof statBar>[]; lvRow: HTMLDivElement; lvText: HTMLSpanElement; lvBar: ReturnType<typeof bar>
    lvBtn: Btn; lock: HTMLDivElement; freeAd: AdBtn; toolAd: AdBtn; action: Btn
  }
  // 通用升级
  private readonly upRows: Record<string, { root: HTMLDivElement; name: HTMLSpanElement; lv: HTMLSpanElement; bar: ReturnType<typeof bar>; desc: HTMLDivElement; btn: Btn; free: AdBtn }> = {}
  private readonly upGrid: HTMLDivElement
  private readonly freeHint: HTMLDivElement
  private readonly freeHintText: HTMLSpanElement
  private upSig = ''

  private v: ShopView | null = null
  private openSeq = -1
  private tab: 'tools' | 'up' = 'tools'
  private sel: string | null = null
  private seg = 0
  private shownId = ''
  private lastSig = ''

  constructor(parent: HTMLElement, private readonly cb: UiCallbacks) {
    this.p = panel({ name: 'shop', title: '工具棚', icon: 'ui_upgrade', width: '96%', maxWidth: 1060, height: '96%', maxHeight: 600, onClose: () => cb.onPopupClose('shop') }, parent)
    this.tabs = tabs([{ key: 'tools', text: '本段工具' }, { key: 'up', text: '通用升级' }], k => { this.showTab(k as 'tools' | 'up'); if (this.cb.onShopTab) this.cb.onShopTab(k as 'tools' | 'up') }, { fontPt: 14, minWidth: 64 })
    headerRight(this.p, this.tabs.root)
    const segItems = []
    for (let i = 0; i < 7; i++) segItems.push({ key: 'seg' + i, text: '' })
    this.segTabs = tabs(segItems, k => this.showSeg(Number(k.slice(3))), { fontPt: 13, minWidth: 56, gap: 4 })
    headerRight(this.p, this.segTabs.root)
    this.coin = coinChip(15)
    headerRight(this.p, this.coin.root)

    const body = this.p.body
    body.style.padding = '12px'
    this.toolBody = div('row grow', body)
    this.toolBody.style.alignItems = 'stretch'
    this.gridScroll = div('scroll grow', this.toolBody)
    const gcol = div('col gy8', this.gridScroll)
    gcol.style.paddingRight = '6px'
    this.note = div('set-note', gcol)
    this.note.style.fontSize = pt(12)
    this.grid = div('shop-grid', gcol)

    // ---- 详情
    const root = div('shop-detail col', this.toolBody)
    root.style.marginLeft = '12px'
    const scroll = div('scroll grow', root)
    scroll.style.scrollbarWidth = 'none'
    const sc = div('col gy8', scroll)
    sc.style.paddingRight = '4px'
    const head = div('row gx12', sc)
    const ibox = div('center nosh', head)
    ibox.style.cssText += `width:80px;height:80px;background:#14161a;border:1.5px solid ${C.edge};border-radius:3px;`
    const icon = img(toolIcon('hammer'), 68, ibox)
    const hc = div('col gy4 grow', head)
    const name = div('b', hc)
    name.style.fontSize = pt(18)
    const tr = div('row gx6', hc)
    const tier = span('tierpill', tr)
    const state = span('b', tr)
    state.style.fontSize = pt(12)
    const desc = div('set-note', sc)
    const bars = [
      statBar('伤害', '#ee6040', 124, sc),
      statBar('范围', C.yellow, 124, sc),
      statBar('射程', '#60baee', 124, sc),
      statBar('耗材', C.orange, 124, sc),
    ]
    const lvRow = div('row gx10', sc)
    lvRow.style.height = '40px'
    const lvText = span('b nosh', lvRow)
    lvText.style.cssText += `font-size:${pt(13)};color:${C.yellow};`
    const lvBar = bar(110, 8, 'warning', lvRow)
    lvBar.root.style.flexShrink = '1'
    lvBar.root.style.minWidth = '40px'
    div('spacer', lvRow)
    const lvBtn = button('升级', 'primary', 'sm', () => { if (this.sel) this.cb.onShopLevelUp(this.sel) }, lvRow)
    lvBtn.root.id = 'shop_lvup'
    const lock = div('set-note', sc)
    lock.style.color = C.orange
    const freeAd = adButton('看视频免费升一级', 'sm', () => { if (this.sel) this.cb.onShopFreeLevel(this.sel) }, root)
    freeAd.root.id = 'shop_free_lv'
    // 原版 7dfc5a9：本段没拥有的里破坏力最低那件「看视频直接拥有」（固定在主按钮上面）
    const toolAd = adButton('看视频直接拥有', 'md', () => { if (this.sel && this.cb.onShopFreeTool) this.cb.onShopFreeTool(this.sel) }, root)
    toolAd.root.id = 'shop_free_tool'
    toolAd.root.style.width = '100%'
    toolAd.setVisible(false)
    const action = button('购买', 'primary', 'md', () => { if (this.sel) this.cb.onShopTool(this.sel) }, root)
    action.root.id = 'shop_action'
    this.d = { root, scroll, icon, name, tier, state, desc, bars, lvRow, lvText, lvBar, lvBtn, lock, freeAd, toolAd, action }

    // ---- 通用升级页
    this.upBody = div('scroll grow', body)
    this.upBody.id = 'shop_upgrades'
    const ucol = div('col', this.upBody)
    ucol.style.paddingRight = '6px'
    this.freeHint = div('row gx8', ucol)
    this.freeHint.style.paddingBottom = '8px'
    glyph('tv', 22, C.ad, this.freeHint)
    this.freeHintText = span('set-note grow', this.freeHint)
    this.upGrid = div('up-grid', ucol)
    show(this.upBody, false)
  }

  private showTab(k: 'tools' | 'up') {
    this.tab = k
    this.tabs.select(k)
    this.lastSig = ''
  }

  private showSeg(i: number) {
    this.seg = i
    this.segTabs.select('seg' + i)
    this.sel = null
    this.lastSig = ''
    this.gridScroll.scrollTop = 0
  }

  private toolsNow(): ShopToolView[] {
    const v = this.v!
    if (v.mode === 'catalog') return v.segs?.[this.seg]?.tools || []
    return v.tools
  }

  update(v: ShopView) {
    this.v = v
    const catalog = v.mode === 'catalog'
    if (v.openSeq !== this.openSeq) {
      this.openSeq = v.openSeq
      setText(this.p.title, catalog ? '工具图鉴' : '工具棚')
      show(this.tabs.root, !catalog)
      show(this.segTabs.root, catalog)
      show(this.coin.root, !catalog)
      show(this.note, catalog)
      if (catalog) {
        const segs = v.segs || []
        for (let i = 0; i < 7; i++) {
          this.segTabs.setVisible('seg' + i, i < segs.length)
          if (segs[i]) setText(this.segTabs.tabs['seg' + i].label, segs[i].name)
        }
        this.seg = Math.max(0, Math.min(segs.length - 1, v.seg ?? 0))
        this.segTabs.select('seg' + this.seg)
        this.tab = 'tools'
        this.sel = v.select ?? null
      } else {
        this.tab = v.tab === 'up' ? 'up' : 'tools'
        this.tabs.select(this.tab)
        this.sel = v.select ?? null
      }
      this.gridScroll.scrollTop = 0
      this.upBody.scrollTop = 0
      this.lastSig = ''
    }
    const sig = sigOf(v) + '|' + this.tab + '|' + this.seg + '|' + this.sel
    if (sig === this.lastSig) return
    this.lastSig = sig

    setText(this.coin.label, fmt(v.coins))
    const isUp = !catalog && this.tab === 'up'
    show(this.toolBody, !isUp)
    show(this.upBody, isUp)
    if (!catalog) {
      this.tabs.setDot('tools', !!v.dots?.tools)
      this.tabs.setDot('up', !!v.dots?.up)
    }
    if (isUp) {
      this.updateUpgrades(v)
      return
    }
    const list = this.toolsNow()
    if (catalog) {
      const s = v.segs?.[this.seg]
      if (s) setText(this.note, `第 ${this.seg + 1} 段 · ${s.name}（合同 ${s.range}）：开工只带「${s.entryName}」，其余在单内用卖渣挣的钱买；爆破单另有炸药。`)
    }
    if (!this.sel || !list.some(t => t.id === this.sel)) this.sel = list[0]?.id ?? null
    // 卡片（id 列表变了才重建）
    const cardSig = list.map(t => t.id).join(',')
    if (cardSig !== this.cardSig) {
      this.cardSig = cardSig
      this.grid.innerHTML = ''
      this.cards = list.map((t, i) => {
        const root = div('shop-card row bv bvs', this.grid)
        root.id = 'shop_card_' + (i + 1)
        const icon = img(toolIcon(t.id), 52, root)
        const name = span('shop-card-n', root, t.name)
        const sub = span('shop-card-s', root)
        const dot = redDot(root)
        const c: Card = { root, icon, name, sub, dot, id: t.id }
        onTap(root, () => {
          this.sel = c.id
          this.lastSig = ''
        })
        return c
      })
    }
    list.forEach((t, i) => this.styleCard(this.cards[i], t, v))
    this.updateDetail(v, list.find(t => t.id === this.sel) || null)
  }

  private styleCard(c: Card, t: ShopToolView, v: ShopView) {
    let text = '', col = C.textDim, dim = false, canBuy = false
    if (v.mode === 'catalog') {
      if (t.entry) { text = '开工在手'; col = C.good }
      else { text = `约碎渣 ${pct(t.ratio || 0)}%`; col = C.yellow }
    } else if (t.trial) {
      text = '试用中'; col = C.orange
    } else if (t.owned) {
      text = `Lv.${t.level ?? 1}`; col = C.good
    } else {
      canBuy = t.price !== undefined && t.price !== null && t.price > 0 && v.coins >= t.price
      text = t.price !== undefined && t.price !== null ? shortPrice(t.price) : '—'
      col = canBuy ? C.yellow : C.textDim
      dim = true
    }
    setText(c.name, t.name)
    setText(c.sub, text)
    css(c.sub, 'color', col)
    const selected = this.sel === t.id
    cls(c.root, 'on', selected)
    cls(c.root, 'use', !selected && v.mode === 'shop' && !!t.using && !!t.owned)
    cls(c.root, 'dim', dim && !selected)
    show(c.dot, canBuy)
  }

  private updateDetail(v: ShopView, t: ShopToolView | null) {
    const d = this.d
    show(d.root, !!t)
    if (!t) return
    if (this.shownId !== t.id) {
      this.shownId = t.id
      d.icon.src = toolIcon(t.id)
      d.scroll.scrollTop = 0
    }
    setText(d.name, t.name)
    setText(d.tier, `${GRADE_NAME[t.tier - 1] || GRADE_NAME[0]} · 第 ${t.tier} 档`)
    setText(d.desc, t.desc || '')
    const s = t.stats, n = s.norm
    if (s.suck) d.bars[0].set(n[0], `吸 ${Math.floor(s.dps + 0.5)} 块/秒`)
    else d.bars[0].set(n[0], `${s.dps.toFixed(1)}/秒`)
    d.bars[1].set(n[1], `${s.radius.toFixed(1)} 米`)
    d.bars[2].set(n[2], `${s.range.toFixed(0)} 米`)
    if (s.upkeepKind) {
      const unit = s.upkeepKind === 'explosive' ? '/包' : '/秒'
      d.bars[3].set(n[3], `${UPKEEP_NAME[s.upkeepKind] || '耗材'} ${fmt(s.upkeep)}${unit}`)
    } else {
      d.bars[3].set(0, '不花钱')
    }

    if (v.mode === 'catalog') {
      const sg = v.segs?.[this.seg]
      const range = sg?.range || ''
      setText(d.state, t.entry ? '开工在手' : '')
      css(d.state, 'color', C.good)
      show(d.lvRow, false)
      d.freeAd.setVisible(false)
      d.toolAd.setVisible(false)
      d.action.setVisible(false)
      show(d.lock, true)
      css(d.lock, 'color', C.textDim)
      setText(d.lock, t.entry
        ? `第 ${this.seg + 1} 段（${range}）的入门工具：开工就在手里，不花钱。`
        : `第 ${this.seg + 1} 段（${range}）单内用卖渣挣的钱买：价格约为这单全清碎渣收入的 ${pct(t.ratio || 0)}%；每升一级另算，收工清零。`)
      return
    }

    d.action.setVisible(true)
    css(d.lock, 'color', C.orange)
    const own = !!t.owned, trial = !!t.trial
    const price = t.price ?? null
    setText(d.state, trial ? '本单试用中' : own ? (t.using ? '使用中' : '已拥有') : '')
    css(d.state, 'color', trial ? C.orange : C.good)
    const ownLv = own && !trial
    const free = ownLv && !!t.freeLevel
    d.freeAd.setVisible(free)
    if (free) {
      d.freeAd.setCount(t.freeLevel!.remain, t.freeLevel!.total)
      d.freeAd.setAdFree(!!v.adFree)
      if (this.cb.onShopAdShown) this.cb.onShopAdShown('free_upgrade')
    }
    const freeTool = !own && !!t.freeTool
    d.toolAd.setVisible(freeTool)
    if (freeTool) {
      d.toolAd.setCount(t.freeTool!.remain, t.freeTool!.total)
      if (this.cb.onShopAdShown) this.cb.onShopAdShown('tool_free')
    }
    show(d.lvRow, ownLv)
    if (ownLv) {
      const lv = t.level ?? 1, max = t.maxLevel ?? 1
      const cost = t.levelCost ?? null
      setText(d.lvText, `Lv.${lv} / ${max}`)
      d.lvBar.set(max > 0 ? lv / max : 0)
      d.lvBtn.setText(cost !== null ? '升级 ' + shortPrice(cost) : '满级')
      d.lvBtn.setDisabled(cost === null || v.coins < cost)
    }
    show(d.lock, trial)
    setText(d.lock, trial ? `金色箱试用：本单有效、免耗材；想升级就花 ${price !== null ? fmt(price) : '—'} 买下来。` : '')
    if (trial) {
      if (price !== null && price > 0 && v.coins >= price) {
        d.action.setText('买下 ' + fmt(price))
        d.action.setDisabled(false)
        d.action.setKind('primary')
      } else {
        d.action.setText('试用中 · 本单有效')
        d.action.setDisabled(true)
        d.action.setKind('secondary')
      }
    } else if (own) {
      d.action.setText(t.using ? '使用中' : '装备')
      d.action.setDisabled(!!t.using)
      d.action.setKind('secondary')
    } else if (price === null) {
      show(d.lock, true)
      setText(d.lock, '这一段合同用不上它')
      d.action.setText('本段不卖')
      d.action.setDisabled(true)
      d.action.setKind('secondary')
    } else if (v.coins >= price) {
      d.action.setText('购买 ' + fmt(price))
      d.action.setDisabled(false)
      d.action.setKind('primary')
    } else {
      d.action.setText('还差 ' + fmt(price - v.coins))
      d.action.setDisabled(true)
      d.action.setKind('primary')
    }
  }

  private updateUpgrades(v: ShopView) {
    const sig = v.upgrades.map(u => u.id).join(',')
    if (sig !== this.upSig) {
      this.upSig = sig
      this.upGrid.innerHTML = ''
      for (const u of v.upgrades) {
        const root = div('up-row row', this.upGrid)
        root.id = 'shop_uprow_' + u.id
        const c = div('col gy3 grow', root)
        const r = div('row gx8', c)
        const name = span('b', r, u.name)
        name.style.fontSize = pt(16)
        const lv = span('b', r)
        lv.style.cssText += `font-size:${pt(12)};color:${C.yellow};`
        const b = bar(120, 6, 'warning', c)
        const desc = div('set-note', c, u.desc)
        const bc = div('col gy4 nosh', root)
        const btn = button('升级', 'primary', 'sm', () => this.cb.onShopUpgrade(u.id), bc)
        btn.root.style.width = '132px'
        btn.root.id = 'shop_up_' + u.id
        // 原版 7dfc5a9：广告 upgrade_max「一键满级」（原来是 free_upgrade「免费升级」）
        const free = adButton('一键满级', 'sm', () => this.cb.onShopFreeUpgrade(u.id), bc)
        free.root.id = 'shop_free_' + u.id
        free.root.style.width = '132px'
        this.upRows[u.id] = { root, name, lv, bar: b, desc, btn, free }
      }
    }
    for (const u of v.upgrades) {
      const r = this.upRows[u.id]
      setText(r.lv, `Lv.${u.level}/${u.max}`)
      r.bar.set(u.max > 0 ? u.level / u.max : 0)
      setText(r.desc, u.desc)
      if (u.cost === null) {
        r.btn.setText('已满级')
        r.btn.setDisabled(true)
      } else {
        r.btn.setText('升级 ' + shortPrice(u.cost))
        r.btn.setDisabled(v.coins < u.cost)
      }
      r.free.setVisible(!!u.free)
    }
    const any = v.upgrades.some(u => u.free)
    show(this.freeHint, any)
    if (any) {
      setText(this.freeHintText, '看视频一键满级：每一项都能看，看完直接升到最高级（本单有效，收工清零），不限次数')
      if (this.cb.onShopAdShown) this.cb.onShopAdShown('upgrade_max')
    }
  }
}

// ============================================================================ 合同板
const TAGS: Record<string, string> = {
  tutorial: '新手', precision: '精准拆除', topple: '定向倒塌', blast: '爆破许可', bridge: '连廊', sequence: '分段起爆', night: '夜班',
}
const PREVIEW_LOCKED = 2 // 每章未解锁合同最多提前预告几单，其余折叠

interface BCard {
  root: HTMLDivElement
  num: HTMLDivElement
  stars: HTMLSpanElement
  info: HTMLDivElement
  tags: HTMLDivElement
  rec: HTMLSpanElement
  lock: HTMLDivElement
  done: HTMLDivElement
  id: string
  chapter: number
}

export class BoardPanel {
  readonly p: Panel
  private readonly rank: HTMLSpanElement
  private readonly dev: Btn
  private readonly chRow: HTMLDivElement
  private chTabs: { root: HTMLDivElement; t: HTMLSpanElement; s: HTMLSpanElement; id: number }[] = []
  private readonly list: HTMLDivElement
  private readonly grid: HTMLDivElement
  private readonly more: HTMLDivElement
  private readonly soon: HTMLDivElement
  private cards: BCard[] = []
  private cardSig = ''
  private openSeq = -1
  private chapter = 1
  private lastSig = ''

  constructor(parent: HTMLElement, private readonly cb: UiCallbacks) {
    this.p = panel({ name: 'board', title: '合同板', icon: 'ui_board', width: '96%', maxWidth: 1000, height: '96%', maxHeight: 620, onClose: () => cb.onPopupClose('board') }, parent)
    const chip = div('chip-rank')
    const st = span('', chip, '★')
    st.style.cssText = `font-size:${pt(14)};color:${C.star};`
    this.rank = span('b', chip)
    this.rank.style.fontSize = pt(12)
    headerRight(this.p, chip)
    this.dev = button('测试全开', 'ghost', 'sm', () => this.cb.onBoardUnlockAll?.())
    this.dev.root.id = 'dev_board_unlock'
    headerRight(this.p, this.dev.root)
    const body = this.p.body
    body.style.padding = '4px 12px 0'
    const sc = div('scrollx nosh', body)
    sc.style.height = '50px'
    this.chRow = div('row gx8', sc)
    this.chRow.style.cssText += 'height:50px;padding-right:12px;'
    this.list = div('scroll grow', body)
    this.list.id = 'board_list'
    this.list.style.marginTop = '6px'
    const lc = div('col', this.list)
    lc.style.paddingRight = '6px'
    this.grid = div('board-grid', lc)
    this.more = div('note-box', lc)
    show(this.more, false)
    this.soon = div('note-box', lc)
    this.soon.style.cssText += `padding:24px;font-size:${pt(16)};color:${C.text};white-space:pre-line;`
    show(this.soon, false)
  }

  private showChapter(ch: number) {
    this.chapter = ch
    this.lastSig = ''
    this.list.scrollTop = 0
  }

  update(v: BoardView) {
    if (v.openSeq !== this.openSeq) {
      this.openSeq = v.openSeq
      this.chapter = v.chapter || 1
      this.list.scrollTop = 0
      this.lastSig = ''
    }
    const sig = sigOf(v) + '|' + this.chapter
    if (sig === this.lastSig) return
    this.lastSig = sig
    setText(this.rank, `${v.rank} · ${v.totalStars}${v.nextAt ? '/' + v.nextAt : ' 满'}`)
    this.dev.setVisible(!!v.dev)

    // 章页签
    if (this.chTabs.length !== v.chapters.length) {
      this.chRow.innerHTML = ''
      this.chTabs = v.chapters.map(ch => {
        const root = div('chtab row bv', this.chRow)
        root.id = 'board_tab_' + ch.id
        const t = span('chtab-t', root, ch.short)
        const s = span('chtab-s', root)
        onTap(root, () => this.showChapter(ch.id))
        return { root, t, s, id: ch.id }
      })
    }
    const has = new Set(v.contracts.map(c => c.chapter))
    v.chapters.forEach((ch, i) => {
      const tb = this.chTabs[i]
      setText(tb.t, ch.short)
      setText(tb.s, has.has(ch.id) ? `★${ch.stars}/${ch.maxStars}` : '敬请期待')
      cls(tb.root, 'on', ch.id === this.chapter)
    })

    // 合同卡（id 列表变了才重建）
    const cardSig = v.contracts.map(c => c.id).join(',')
    if (cardSig !== this.cardSig) {
      this.cardSig = cardSig
      this.grid.innerHTML = ''
      this.cards = v.contracts.map(c => {
        const root = div('bcard row bv bvs', this.grid)
        root.id = 'board_card_' + c.id
        const num = div('bnum row bv', root, String(c.index))
        const col = div('col gy3 grow', root)
        const r1 = div('row gx6', col)
        const name = span('b ell', r1, c.name)
        name.style.fontSize = pt(15)
        div('spacer', r1)
        const stars = span('nosh', r1)
        stars.style.cssText += `font-size:${pt(15)};color:${C.star};`
        const info = div('set-note', col)
        const tg = div('row wrap', col)
        tg.style.cssText += 'margin:0 -4px -3px 0;'
        const rec = tag('推荐', C.yellow, tg)
        const tagKids: HTMLElement[] = [rec]
        if (c.area && c.area > 1) tagKids.push(tag(`${c.area} 栋`, '#78aaec', tg))
        if (c.special && TAGS[c.special]) tagKids.push(tag(TAGS[c.special], C.orange, tg))
        if (c.mainTarget) tagKids.push(tag('分项验收', '#d6ac60', tg))
        if (c.reqTool) tagKids.push(tag('主力 ' + c.reqTool, '#ba8cec', tg))
        for (const k of tagKids) k.style.margin = '0 4px 3px 0'
        const lock = div('set-note', col)
        lock.style.color = C.orange
        const done = div('bdone', root, '已验收')
        const card: BCard = { root, num, stars, info, tags: tg, rec, lock, done, id: c.id, chapter: c.chapter }
        onTap(root, () => {
          const cc = (card as any).unlocked
          if (cc) this.cb.onBoardPick(card.id)
        })
        return card
      })
    }
    let hidden = 0, lockedShown = 0
    v.contracts.forEach((c, i) => {
      const card = this.cards[i]
      ;(card as any).unlocked = c.unlocked
      setText(card.stars, '★'.repeat(c.stars) + '☆'.repeat(Math.max(0, 3 - c.stars)))
      show(card.done, c.stars > 0)
      setText(card.info, `价款 ${fmt(c.pay)} · 工期 ${shortTime(c.time)}`)
      const rec = c.id === v.recommended
      show(card.rec, rec)
      cls(card.root, 'rec', rec && c.unlocked)
      cls(card.root, 'lock', !c.unlocked)
      show(card.lock, !c.unlocked)
      show(card.tags, c.unlocked)
      if (!c.unlocked) setText(card.lock, `总星数到 ${c.unlockAt} 解锁（现在 ${v.totalStars}）`)
      // 渐进显露：已解锁全部展示，未解锁只预告紧接着的 2 单
      let vis = false
      if (c.chapter === this.chapter) {
        if (c.unlocked || v.unlockAll) vis = true
        else if (lockedShown < PREVIEW_LOCKED) { lockedShown++; vis = true }
        else hidden++
      }
      show(card.root, vis)
    })
    show(this.more, hidden > 0)
    if (hidden > 0) setText(this.more, `本章还有 ${hidden} 份后续合同 · 完成前面的合同、攒够总星后逐步开放`)
    const soon = !has.has(this.chapter)
    show(this.soon, soon)
    if (soon) {
      const info = v.chapters.find(c => c.id === this.chapter)
      setText(this.soon, `${info ? info.name : '第 ' + this.chapter + ' 章'}\n地图正在施工，做好就开放。先把前面几章的星攒起来！`)
    }
  }
}

// ============================================================================ 暂停
export class PausePanel {
  readonly p: Panel
  private readonly name: HTMLDivElement
  private readonly info: HTMLDivElement
  private readonly coin: { root: HTMLDivElement; label: HTMLSpanElement }
  private readonly shopDot: HTMLSpanElement

  constructor(parent: HTMLElement, cb: UiCallbacks) {
    this.p = panel({ name: 'pause', title: '暂停', width: 640, maxWidth: '94%', onClose: () => cb.onPopupClose('pause') }, parent)
    const body = div('row', this.p.body)
    body.style.cssText += 'padding:16px;align-items:stretch;'
    const left = div('col gy10 nosh', body)
    left.style.width = '250px'
    button('继续', 'primary', 'lg', () => cb.onResume(), left).root.id = 'pause_resume'
    const shop = button('工具棚', 'secondary', 'md', () => cb.onPauseShop(), left)
    shop.root.id = 'pause_shop'
    this.shopDot = redDot(shop.root)
    button('合同板', 'secondary', 'md', () => cb.onPauseBoard(), left).root.id = 'pause_board'
    button('设置', 'secondary', 'md', () => cb.onPauseSettings(), left).root.id = 'pause_settings'
    button('回首页', 'ghost', 'md', () => cb.onPauseHome(), left).root.id = 'pause_home'
    const right = div('col gy10 grow', body)
    right.style.cssText += `margin-left:16px;padding:14px;background:${C.panelDark};border:1.5px solid ${C.edge};border-radius:3px;`
    div('set-note', right, '当前工地')
    this.name = div('b', right)
    this.name.style.cssText += `font-size:${pt(16)};color:${C.yellow};`
    hazard(4, 8, right)
    this.info = div('', right)
    this.info.style.cssText += `font-size:${pt(13)};line-height:2.2;white-space:pre-line;`
    div('spacer', right)
    const cr = div('row gx8', right)
    div('set-note', cr, '本单资金')
    this.coin = coinChip(15, cr)
  }

  update(v: PauseView) {
    setText(this.coin.label, fmt(v.coins))
    if (v.state === 'working') {
      setText(this.name, `#${v.index} ${v.name}`)
      setText(this.info, `剩余工期 ${mmss2(v.timeLeft || 0)}\n拆除 ${pct(v.demolish || 0)}%（达标 ${pct(v.target ?? 0.85)}%）\n清运 ${pct(v.clear || 0)}%`)
    } else if (v.state === 'free') {
      setText(this.name, '自由拆')
      setText(this.info, '没有工期，随便拆。\n想接活就去合同板。')
    } else {
      setText(this.name, '还没接活')
      setText(this.info, '去合同板挑一单。')
    }
    show(this.shopDot, v.shopDot)
  }
}

function mmss2(secs: number): string {
  const s = Math.max(0, Math.ceil(secs))
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`
}

// ============================================================================ 设置
export class SettingsPanel {
  readonly p: Panel
  private readonly tabs: Tabs
  private readonly pages: Record<string, HTMLDivElement> = {}
  private readonly sfx: ReturnType<typeof slider>
  private readonly sfxVal: HTMLSpanElement
  private readonly mute: ReturnType<typeof toggle>
  private readonly quality: Tabs
  private readonly fps: Tabs
  private readonly sens: ReturnType<typeof slider>
  private readonly sensVal: HTMLSpanElement
  private readonly stick: Tabs
  private readonly vibrate: ReturnType<typeof toggle>
  private readonly lightWall: ReturnType<typeof toggle>
  private readonly mobileBox: HTMLDivElement
  private readonly pcBox: HTMLDivElement
  private readonly version: HTMLSpanElement
  private readonly company: HTMLSpanElement
  private readonly unlock: Btn
  private readonly confirm: ReturnType<typeof confirmBox>
  private page = 'sound'
  private openSeq = -1

  constructor(parent: HTMLElement, private readonly cb: UiCallbacks) {
    this.p = panel({ name: 'settings', title: '设置', icon: 'ui_menu', width: 780, maxWidth: '94%', height: '92%', maxHeight: 520, onClose: () => cb.onPopupClose('settings') }, parent)
    const body = div('row grow', this.p.body)
    body.style.cssText += 'padding:14px;align-items:stretch;'
    this.tabs = tabs([
      { key: 'sound', text: '声音' }, { key: 'graphics', text: '画面' }, { key: 'controls', text: '操作' }, { key: 'other', text: '其他' }, { key: 'dev', text: '测试' },
    ], k => this.showPage(k), { vertical: true, width: 128, fontPt: 15, gap: 8 }, body)
    const pagesBox = div('grow', body)
    pagesBox.style.cssText += 'margin-left:14px;position:relative;display:flex;flex-direction:column;'
    const row = (parentEl: HTMLElement, label: string) => {
      const r = div('set-row row', parentEl)
      span('set-lab', r, label)
      return r
    }
    const note = (parentEl: HTMLElement, text: string) => div('set-note', parentEl, text)
    const page = (id: string) => {
      const p = div('scroll grow', pagesBox)
      p.id = 'settings_page_' + id
      const c = div('col gy10', p)
      c.style.paddingRight = '8px'
      this.pages[id] = p
      show(p, false)
      return c
    }
    // 声音
    const ps = page('sound')
    const r1 = row(ps, '音效音量')
    const r1c = div('row gx10 grow', r1)
    this.sfx = slider(0, 1, 0.05, v => {
      setText(this.sfxVal, `${pct(v)}%`)
      this.cb.onSetting('sfx', v)
    }, r1c)
    this.sfx.root.id = 'settings_sfx'
    this.sfxVal = span('b nosh', r1c, '100%')
    this.sfxVal.style.cssText += `font-size:${pt(16)};color:${C.yellow};width:56px;text-align:right;`
    this.mute = toggle(v => this.cb.onSetting('mute', v), row(ps, '静音'))
    this.mute.root.id = 'settings_mute'
    // 画面
    const pg = page('graphics')
    this.quality = tabs([{ key: 'low', text: '低' }, { key: 'mid', text: '中' }, { key: 'high', text: '高' }], k => this.cb.onSetting('quality', k), { fontPt: 14, minWidth: 70, height: 40 }, row(pg, '画质'))
    note(pg, '低：关阴影，最省电；中：阴影精度减半，远处不画阴影；高：默认画面。')
    this.fps = tabs([{ key: '30', text: '30' }, { key: '60', text: '60' }], k => this.cb.onSetting('fps', Number(k)), { fontPt: 14, minWidth: 70, height: 40 }, row(pg, '帧率上限'))
    const r3 = row(pg, '视角灵敏度')
    const r3c = div('row gx10 grow', r3)
    this.sens = slider(0.4, 2.5, 0.1, v => {
      setText(this.sensVal, `${v.toFixed(1)}×`)
      this.cb.onSetting('sens', v)
    }, r3c)
    this.sens.root.id = 'settings_sens'
    this.sensVal = span('b nosh', r3c, '1.0×')
    this.sensVal.style.cssText += `font-size:${pt(16)};color:${C.yellow};width:56px;text-align:right;`
    // 拆除区光墙开关（原版 bf6a7dc Settings.lua graphicsPage）
    this.lightWall = toggle(v => this.cb.onSetting('lightWall', v), row(pg, '拆除区光墙'))
    this.lightWall.root.id = 'settings_lightwall'
    note(pg, '围着拆除区的青色光墙，只标范围、不挡人，嫌挡视线可以关掉。')
    // 操作
    const pc = page('controls')
    this.mobileBox = div('col gy10', pc)
    this.stick = tabs([{ key: 'float', text: '浮动' }, { key: 'fixed', text: '固定' }], k => this.cb.onSetting('stick', k), { fontPt: 14, minWidth: 80, height: 40 }, row(this.mobileBox, '摇杆'))
    note(this.mobileBox, '浮动：左下半屏按哪儿哪儿就是摇杆；固定：只认摇杆那一圈。')
    button('自定义（拖位置 · 调大小）', 'secondary', 'sm', () => this.cb.onPadEditStart(), row(this.mobileBox, '按键布局')).root.id = 'settings_layout'
    this.vibrate = toggle(v => this.cb.onSetting('vibrate', v), row(this.mobileBox, '震动'))
    this.vibrate.root.id = 'settings_vibrate'
    this.pcBox = div('col gy10', pc)
    const kr = row(this.pcBox, '键位')
    span('set-note', kr, 'WASD 走 · 空格跳 · 左键出手 · 数字键换工具')
    note(this.pcBox, 'F 引爆 · G 换炸药编组 · R 脱困 · B 工具棚 · C 合同板 · Esc 暂停')
    button('在电脑上试手机按键', 'secondary', 'sm', () => this.cb.onTryPad(), row(this.pcBox, '手机按键')).root.id = 'settings_trypad'
    // 其他
    const po = page('other')
    this.version = span('', row(po, '版本'), '')
    this.version.style.cssText += `font-size:${pt(16)};color:${C.textDim};`
    this.company = span('', row(po, '公司'), COMPANY)
    this.company.style.cssText += `font-size:${pt(16)};color:${C.textDim};`
    button('清空存档重来', 'danger', 'sm', () => {
      this.confirm.show('重置后金币、工具、升级、合同记录全部清空，不能恢复。\n（操作和声音设置保留）', () => this.cb.onReset())
    }, row(po, '重置进度')).root.id = 'settings_reset'
    // 测试
    const pd = page('dev')
    const dl = div('', pd, '测试用（Config.DevTools，上线前关掉）')
    dl.style.cssText += `font-size:${pt(12)};color:${C.orange};`
    this.unlock = button('全部解锁（合同 + 这一局工具 + 100 万）', 'secondary', 'sm', () => this.cb.onDevUnlockAll?.(), row(pd, '全部解锁'))
    button('开 / 关', 'secondary', 'sm', () => this.cb.onDevPerf?.(), row(pd, '性能面板'))
    button('28 栋片区', 'secondary', 'sm', () => this.cb.onDevPerfDistrict?.(), row(pd, '性能样机'))
    button('下一单（21–80）', 'secondary', 'sm', () => this.cb.onDevNextLevel?.(), row(pd, '关卡样机'))

    this.confirm = confirmBox('确认重置', this.p.card)
  }

  get confirmOpen(): boolean {
    return this.confirm.isOpen()
  }

  /** 截图 / 测试：打开重置确认框 */
  showResetConfirm() {
    this.confirm.show('重置后金币、工具、升级、合同记录全部清空，不能恢复。\n（操作和声音设置保留）', () => this.cb.onReset())
  }

  private showPage(k: string) {
    if (!this.pages[k]) k = 'sound'
    this.page = k
    this.tabs.select(k)
    for (const id of Object.keys(this.pages)) show(this.pages[id], id === k)
  }

  update(v: SettingsView) {
    if (v.openSeq !== this.openSeq) {
      this.openSeq = v.openSeq
      this.confirm.hide()
      let pg = v.page || this.page
      if (pg === 'dev' && !v.dev) pg = 'sound'
      this.showPage(pg)
    }
    this.tabs.setVisible('dev', !!v.dev)
    this.sfx.set(v.sfx)
    setText(this.sfxVal, `${pct(v.sfx)}%`)
    this.mute.set(v.mute)
    if (this.quality.current !== v.quality) this.quality.select(v.quality)
    if (this.fps.current !== String(v.fps)) this.fps.select(String(v.fps))
    this.sens.set(v.sens)
    setText(this.sensVal, `${v.sens.toFixed(1)}×`)
    const sk = v.floating ? 'float' : 'fixed'
    if (this.stick.current !== sk) this.stick.select(sk)
    this.vibrate.set(v.vibrate)
    this.lightWall.set(v.lightWall !== false)
    show(this.mobileBox, v.mobile)
    show(this.pcBox, !v.mobile)
    setText(this.version, 'v' + v.version)
    setText(this.company, v.company || COMPANY)
    if (v.dev) this.unlock.setText(v.dev.unlockAll ? '已全部解锁（再点补满本单资金）' : '全部解锁（合同 + 这一局工具 + 100 万）')
  }
}

// ============================================================================ 成就
export class AchievePanel {
  readonly p: Panel
  private readonly prog: HTMLSpanElement
  private readonly progBar: ReturnType<typeof bar>
  private readonly grid: HTMLDivElement
  private rows: { root: HTMLDivElement; badge: HTMLSpanElement; icon: HTMLSpanElement; name: HTMLSpanElement; desc: HTMLDivElement }[] = []
  private sig = ''
  private lastSig = ''

  constructor(parent: HTMLElement, cb: UiCallbacks) {
    this.p = panel({ name: 'achieve', title: '成就', icon: 'ui_achieve', width: '94%', maxWidth: 940, height: '94%', maxHeight: 600, onClose: () => cb.onPopupClose('achieve') }, parent)
    const pr = div('row gx8')
    this.prog = span('b', pr)
    this.prog.style.fontSize = pt(12)
    this.progBar = bar(110, 8, 'info', pr)
    headerRight(this.p, pr)
    const sc = div('scroll grow', this.p.body)
    sc.id = 'achieve_list'
    sc.style.padding = '12px 14px 6px'
    this.grid = div('ach-grid', sc)
    this.grid.style.paddingRight = '6px'
  }

  update(v: AchieveView) {
    const all = sigOf(v)
    if (all === this.lastSig) return
    this.lastSig = all
    const sig = v.list.map(a => a.id).join(',')
    if (sig !== this.sig) {
      this.sig = sig
      this.grid.innerHTML = ''
      this.rows = v.list.map(a => {
        const root = div('ach row bv bvs', this.grid)
        root.id = 'achieve_' + a.id
        const ic = div('ach-ic row', root)
        const icon = tintIcon('ui_achieve', 26, C.textMute, ic)
        const col = div('col gy3 grow', root)
        const r = div('row gx8', col)
        const name = span('b', r, a.name)
        name.style.fontSize = pt(16)
        div('spacer', r)
        const badge = span('ach-badge', r, '未达成')
        const desc = div('set-note', col, a.desc)
        return { root, badge, icon, name, desc }
      })
    }
    let n = 0
    v.list.forEach((a, i) => {
      const r = this.rows[i]
      if (a.done) n++
      setText(r.badge, a.done ? '已达成' : '未达成')
      setText(r.name, a.name)
      setText(r.desc, a.desc)
      css(r.icon, 'background-color', a.done ? C.yellow : C.textMute)
      cls(r.root, 'done', a.done)
      cls(r.root, 'no', !a.done)
    })
    setText(this.prog, `已达成 ${n}/${v.list.length}`)
    this.progBar.set(v.list.length > 0 ? n / v.list.length : 0)
  }
}

// ============================================================================ 金色军火箱领取弹窗
export class CrateOfferPanel {
  readonly p: Panel
  private readonly icon: HTMLImageElement
  private readonly name: HTMLDivElement
  private readonly tier: HTMLSpanElement
  private readonly desc: HTMLDivElement
  private readonly time: HTMLSpanElement
  private readonly ring: ReturnType<typeof ring>
  private readonly watch: AdBtn
  private iconId = ''

  constructor(parent: HTMLElement, cb: UiCallbacks) {
    this.p = panel({ name: 'crate_offer', title: '金色军火箱', width: 500, maxWidth: '92%', onClose: () => cb.onPopupClose('crateOffer') }, parent)
    const body = div('col gy10', this.p.body)
    body.style.padding = '16px'
    const r = div('row gx14', body)
    const box = div('center nosh', r)
    box.style.cssText += `width:100px;height:100px;background:${C.panelDark};border:2px solid ${C.yellow};border-radius:3px;`
    this.icon = img(toolIcon('ad_rocket'), 84, box)
    const c = div('col gy6 grow', r)
    this.name = div('b', c)
    this.name.style.cssText += `font-size:${pt(22)};color:${C.yellow};`
    const tr = div('row gx6', c)
    this.tier = span('tierpill', tr)
    tag('本单可用', C.good, tr)
    this.desc = div('set-note', c)
    const tm = div('row gx8', body)
    tm.style.justifyContent = 'center'
    this.ring = ring(26, 3, tm, C.orange)
    this.time = span('b', tm)
    this.time.style.cssText += `font-size:${pt(13)};color:${C.orange};`
    this.watch = adButton('看视频领取', 'lg', () => cb.onCrateWatch(), body)
    this.watch.root.id = 'crate_offer_watch'
    const br = div('row gx10', body)
    button('稍后再领', 'secondary', 'md', () => cb.onCrateLater(), br, 'grow').root.id = 'crate_offer_later'
    button('放弃', 'ghost', 'md', () => cb.onCrateDecline(), br, 'grow').root.id = 'crate_offer_decline'
  }

  update(v: CrateOfferView) {
    if (v.tool !== this.iconId) {
      this.iconId = v.tool
      this.icon.src = toolIcon(v.tool)
    }
    setText(this.name, v.name)
    setText(this.tier, v.tierName)
    setText(this.desc, v.desc)
    this.watch.setText(v.watchText || '看视频领取')
    this.watch.setCount(v.adRemain, v.adTotal)
    this.watch.setAdFree(!!v.adFree)
    setText(this.time, '剩余领取时间 ' + mss(v.remain))
    this.ring.set(v.remain / Math.max(1, v.total || 300))
  }
}

// ============================================================================ 待领列表（原版 0d4b045 CratePanel buildPendList / ShowPendList）
const PEND_ROWS = 6

interface PendRow {
  root: HTMLDivElement
  icon: HTMLImageElement
  glyph: HTMLSpanElement
  title: HTMLDivElement
  desc: HTMLDivElement
  time: HTMLSpanElement
  watch: AdBtn
  key: string | null
  iconSig: string
}

export class CratePendPanel {
  readonly p: Panel
  private readonly rows: PendRow[] = []
  private readonly note: HTMLDivElement

  constructor(parent: HTMLElement, cb: UiCallbacks) {
    this.p = panel({ name: 'crate_pend', title: '待领奖励', width: 600, maxWidth: '94%', onClose: () => cb.onPopupClose('cratePend') }, parent)
    const body = div('col gy8', this.p.body)
    body.style.padding = '14px'
    for (let i = 0; i < PEND_ROWS; i++) {
      const root = div('row gx10', body)
      root.id = `crate_pend_row_${i + 1}`
      root.style.cssText += `align-items:center;padding:8px 10px;background:${C.panelDark};border-radius:3px;`
      const box = div('center nosh', root)
      box.style.cssText += `position:relative;width:48px;height:48px;background:rgb(20,22,26);border:1.5px solid ${C.orange};border-radius:3px;`
      const icon = img(iconUrl('icon_coin'), 40, box)
      const gl = span('b', box)
      gl.style.cssText += `position:absolute;left:0;top:0;width:48px;height:48px;display:flex;align-items:center;justify-content:center;font-size:${pt(22)};color:${C.yellow};`
      const col = div('col gy2 grow', root)
      col.style.minWidth = '0'
      const title = div('b', col)
      title.style.cssText += `font-size:${pt(15)};color:${C.text};white-space:normal;`
      const desc = div('', col)
      desc.style.cssText += `font-size:${pt(11)};color:${C.textDim};white-space:normal;`
      const time = span('b nosh', root)
      time.style.cssText += `font-size:${pt(15)};color:${C.orange};width:52px;text-align:center;`
      const row: PendRow = { root, icon, glyph: gl, title, desc, time, watch: null as unknown as AdBtn, key: null, iconSig: '' }
      row.watch = adButton('看视频领取', 'sm', () => { if (row.key) cb.onPendWatch(row.key) }, root)
      row.watch.root.id = `crate_pend_watch_${i + 1}`
      const drop = button('放弃', 'ghost', 'sm', () => { if (row.key) cb.onPendDrop(row.key) }, root)
      drop.root.id = `crate_pend_drop_${i + 1}`
      drop.root.style.width = '64px'
      show(root, false)
      this.rows.push(row)
    }
    this.note = div('', body)
    this.note.style.cssText += `font-size:${pt(11)};color:${C.textDim};white-space:normal;width:100%;`
  }

  update(v: CratePendView) {
    let anyFree = false
    this.rows.forEach((r, i) => {
      const e = v.rows[i]
      if (!e) {
        show(r.root, false)
        r.key = null
        return
      }
      r.key = e.key
      setText(r.title, e.title)
      setText(r.desc, e.desc)
      if (e.icon !== r.iconSig) {
        r.iconSig = e.icon
        const isImg = e.icon.indexOf('/') >= 0 || /^[a-z_0-9]+$/.test(e.icon)
        if (isImg) { r.icon.src = iconUrl(e.icon); show(r.icon, true); setText(r.glyph, '') } else { show(r.icon, false); setText(r.glyph, e.icon) }
      }
      setText(r.time, mss(e.remain))
      // 233 版：免广告卡管的（金色箱 / 开箱加倍）不画电视、写「直接领取」
      r.watch.setText(e.free ? '直接领取' : '看视频领取')
      r.watch.setAdFree(!!e.free)
      if (e.free) anyFree = true
      show(r.root, true)
    })
    setText(this.note, anyFree
      ? '每条单独计时，到点作废；已开通免广告卡，直接领（开箱加倍每单共 3 次）。'
      : '每条单独计时，到点作废；看视频领取不扣别的次数（开箱加倍每单共 3 次）。')
  }
}

// ============================================================================ 金币不够
export class ShortPanel {
  readonly p: Panel
  private readonly icon: HTMLImageElement
  private readonly name: HTMLDivElement
  private readonly price: HTMLSpanElement
  private readonly have: HTMLSpanElement
  private readonly gap: HTMLSpanElement
  private readonly ad: AdBtn
  private readonly adNote: HTMLDivElement
  private readonly ok: Btn
  private readonly gapRow: HTMLElement
  private readonly tip: HTMLDivElement
  private iconId = ''

  constructor(parent: HTMLElement, cb: UiCallbacks) {
    this.p = panel({ name: 'short', title: '金币不够', width: 500, maxWidth: '92%', onClose: () => cb.onPopupClose('short') }, parent)
    const body = div('col gy10', this.p.body)
    body.style.padding = '16px'
    const r = div('row gx14', body)
    const box = div('center nosh', r)
    box.style.cssText += `width:100px;height:100px;background:${C.panelDark};border:2px solid ${C.edge};border-radius:3px;`
    this.icon = img(toolIcon('vac_basic'), 84, box)
    const c = div('col gy4 grow', r)
    this.name = div('b', c)
    this.name.style.cssText += `font-size:${pt(22)};color:${C.yellow};`
    const money = (key: string, col: string, id: string) => {
      const row = div('row gx8', c)
      const k = span('nosh', row, key)
      k.style.cssText += `font-size:${pt(13)};color:${C.textDim};width:76px;`
      const v = span('b', row, '0')
      v.id = id
      v.style.cssText += `font-size:${pt(16)};color:${col};`
      return v
    }
    this.price = money('本单价格', C.text, 'short_price')
    this.have = money('现在有', C.text, 'short_have')
    this.gap = money('还差', C.bad, 'short_gap')
    this.gapRow = this.gap.parentElement as HTMLElement
    this.tip = div('', body, '去粉碎机卖渣再来买')
    this.tip.style.cssText += `font-size:${pt(13)};color:${C.textDim};text-align:center;`
    this.ad = adButton('看广告补齐差价，直接拥有', 'lg', () => cb.onShortAd(), body)
    this.ad.root.id = 'short_ad'
    this.adNote = div('set-note', body)
    this.adNote.id = 'short_ad_note'
    this.adNote.style.textAlign = 'center'
    this.ok = button('知道了', 'primary', 'md', () => (cb.onShortOk ? cb.onShortOk() : cb.onPopupClose('short')), body)
    this.ok.root.id = 'short_ok'
  }

  update(v: ShortView) {
    if (v.tool !== this.iconId) {
      this.iconId = v.tool
      this.icon.src = toolIcon(v.tool)
    }
    setText(this.name, v.name)
    setText(this.price, fmt(v.price))
    setText(this.have, fmt(v.have))
    setText(this.gap, fmt(v.gap))
    // 原版 7dfc5a9：能看视频直接拥有时钱够也弹，标题「获取工具」、不显示「还差」、底部按钮「花 X 买下」
    const aff = !!v.affordable
    setText(this.p.title, aff ? '获取工具' : '金币不够')
    show(this.gapRow, !aff)
    setText(this.tip, aff ? '这件可以看视频直接拥有，也可以花本单资金买下' : '去粉碎机卖渣再来买')
    const ad = !!v.ad
    this.ad.setVisible(ad)
    show(this.adNote, ad)
    if (ad) {
      const free = v.ad!.mode === 'free'
      this.ad.setText(free ? '看视频直接拥有' : '看广告补齐差价，直接拥有')
      this.ad.setCount(v.ad!.remain, v.ad!.total)
      setText(this.adNote, v.ad!.note || '')
    }
    this.ok.setText(aff ? '花 ' + fmt(v.price) + ' 买下' : '知道了')
    this.ok.setKind(ad ? 'secondary' : 'primary')
  }
}

// ============================================================================ 超时救援
export class OvertimePanel {
  readonly p: Panel
  private readonly body: HTMLDivElement
  private readonly ad: AdBtn

  constructor(parent: HTMLElement, cb: UiCallbacks) {
    this.p = panel({ name: 'overtime', title: '工期到了', width: 460, maxWidth: '92%', onClose: () => cb.onPopupClose('overtime') }, parent)
    const col = div('col gy12', this.p.body)
    col.style.padding = '18px'
    const t = div('b', col, '超时救援')
    t.style.cssText += `font-size:${pt(20)};color:${C.orange};text-align:center;`
    this.body = div('', col)
    this.body.style.cssText += `font-size:${pt(14)};text-align:center;white-space:pre-line;`
    this.ad = adButton('工期 +2 分钟', 'md', () => cb.onOvertimeAd(), col)
    this.ad.root.id = 'overtime_ad'
    button('直接违约结算', 'secondary', 'md', () => cb.onOvertimeSkip(), col).root.id = 'overtime_skip'
  }

  update(v: OvertimeView) {
    setText(this.body, `当前拆除率 ${pct(v.demolish)}%（验收线 ${pct(v.target)}%）\n差一点就能完工！看一条广告可延长 2 分钟工期，本单限用 1 次。`)
    this.ad.setCount(v.remain, v.total)
    this.ad.setAdFree(!!v.adFree)
  }
}

// ============================================================================ 永久免广告卡（233 版新增）
// 版式照金色军火箱 / 金币不够弹窗：左边图标框、右边名字 + 标签 + 说明；下面价格行、主按钮、提示。
// 购买在 233 乐园的支付面板里完成，这里只展示和回调（onIapBuy / onPopupClose('iap')）。
export class IapPanel {
  readonly p: Panel
  private readonly name: HTMLDivElement
  private readonly desc: HTMLDivElement
  private readonly price: HTMLSpanElement
  private readonly ownedTag: HTMLSpanElement
  private readonly buy: Btn
  private readonly msg: HTMLDivElement

  constructor(parent: HTMLElement, cb: UiCallbacks) {
    this.p = panel({ name: 'iap', title: '永久免广告卡', width: 520, maxWidth: '92%', onClose: () => cb.onPopupClose('iap') }, parent)
    const body = div('col gy10', this.p.body)
    body.style.padding = '16px'
    const r = div('row gx14', body)
    const box = div('center nosh', r)
    box.style.cssText += `width:100px;height:100px;background:${C.panelDark};border:2px solid ${C.yellow};border-radius:3px;`
    glyph('tv', 64, C.ad, box)
    const c = div('col gy6 grow', r)
    this.name = div('b', c)
    this.name.style.cssText += `font-size:${pt(22)};color:${C.yellow};`
    const tr = div('row gx6', c)
    tag('永久有效', C.good, tr)
    tag('绑定 233 账号', C.textDim, tr)
    this.ownedTag = tag('已拥有', C.yellow, tr)
    this.desc = div('set-note', c)
    this.desc.style.fontSize = pt(13)
    const pr = div('row gx8', body)
    pr.style.justifyContent = 'center'
    const pk = span('', pr, '价格')
    pk.style.cssText += `font-size:${pt(13)};color:${C.textDim};`
    this.price = span('b', pr, '')
    this.price.id = 'iap_price'
    this.price.style.cssText += `font-size:${pt(22)};color:${C.yellow};`
    this.buy = button('购买', 'primary', 'lg', () => { if (cb.onIapBuy) cb.onIapBuy() }, body)
    this.buy.root.id = 'iap_buy'
    this.msg = div('set-note', body)
    this.msg.id = 'iap_msg'
    this.msg.style.cssText += `text-align:center;font-size:${pt(13)};`
    // 本地发货（没有游戏服务端）：权益只存在这台设备上，不能写「换设备也有效」
    const note = div('set-note', body, '在 233 乐园内完成支付；权益绑定当前 233 账号，保存在本机。')
    note.style.textAlign = 'center'
  }

  update(v: IapView) {
    setText(this.name, v.productName)
    setText(this.desc, v.description)
    setText(this.price, v.priceText)
    show(this.ownedTag, v.owned)
    const text = v.owned ? '已拥有' : v.busy ? '处理中…' : v.retrySave ? '重试保存权益' : `${v.priceText} 购买`
    this.buy.setText(text)
    this.buy.setDisabled(v.owned || v.busy)
    const m = v.message || ''
    setText(this.msg, m)
    show(this.msg, !!m)
  }
}

