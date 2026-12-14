// 局内 HUD（≈ Hud.lua 的局内部分 + CratePanel 的开箱加倍卡片）：左上金币 / 渣土袋、准星与蓄力、连击、
// 左侧限时道具、右上「编组 / 升级 / 脱困 / 暂停」+ 待领武器、顶部合同条（可收起成一行）、底部工具栏、
// 底部提示、奇点炮、飘字、场景标签（1 号是粉碎机大字招牌，原版 bf6a7dc）。全部控件建一次，之后每帧只改变了的字段。
import {
  adButton, bar, button, C, cls, color, css, div, fmt, glyph, hazard, iconUrl, img, mmss, onTap, pct, pt, redDot, ring,
  setText, SHORT_TOOL, shortPriceBar, show, span, tintIcon, toolIcon, type AdBtn, type Btn,
} from './dom'
import type { HudView, ToolSlotView, UiCallbacks, UiTarget } from './view'

const MAX_SLOTS = 9
const MAX_BUFFS = 6
/** 左上耗材行的颜色（原版 0d4b045 Hud.lua COST_COLORS） */
const COST_COLORS: Record<string, string> = {
  power: 'rgb(140,200,255)', fuel: C.orange, explosive: C.orange, free: C.goodHud, none: 'rgba(204,206,206,0.94)',
}

interface Slot {
  btn: HTMLDivElement
  icon: HTMLImageElement
  name: HTMLSpanElement
  key: HTMLSpanElement
  dot: HTMLSpanElement
  id: string | null
  sig: string
}

interface Buff {
  root: HTMLDivElement
  ring: ReturnType<typeof ring>
  icon: HTMLImageElement
  glyph: HTMLSpanElement
  name: HTMLSpanElement
  secs: HTMLSpanElement
  id: string | null
  shownSecs: number
}

export class HudLayer {
  /** 飘字 + 场景标签（不受安全区影响，压在 HUD 下面） */
  readonly worldLayer: HTMLDivElement
  /** 局内 HUD（首页开着时整层藏起来） */
  readonly root: HTMLDivElement
  private readonly safe: HTMLDivElement

  // 准星
  private readonly dot: HTMLDivElement
  private readonly combo: HTMLSpanElement
  private readonly aim: HTMLDivElement
  private readonly charge: ReturnType<typeof bar>
  // 左上
  private readonly coinText: HTMLSpanElement
  /** 金币下面：手上工具的耗材速度（原版 0d4b045 Hud.CostLine，id hud_cost） */
  private readonly costText: HTMLSpanElement
  private costKind = ''
  private readonly bagText: HTMLSpanElement
  private readonly bagBar: ReturnType<typeof bar>
  private displayCoins = NaN
  private coinPulse = 0
  private lastPulseSeq: number | undefined
  // 右上
  private readonly groupTile: HTMLDivElement
  private readonly groupLabel: HTMLSpanElement
  readonly upgradeTile: HTMLDivElement
  private readonly upgradeDot: HTMLSpanElement
  /** 爬塔右上「整备」（原版 2bf27d7 hud_tower_prep：和脱困一样的深色方块，ui_upgrade 图标） */
  readonly towerPrepTile: HTMLDivElement
  /** 爬塔右上「超武」（原版 2bf27d7 Hud.lua 第 1156 行 hud_tower_super：竖版 Theme.SuperButton，紫色呼吸光，紧挨「整备」） */
  readonly towerSuperTile: HTMLDivElement
  private readonly trRow: HTMLDivElement
  private readonly bagBox: HTMLDivElement
  // 爬塔顶栏
  private readonly twRow: HTMLDivElement
  private readonly twLine: HTMLSpanElement
  private readonly twBar: ReturnType<typeof bar>
  private readonly twMarker: HTMLDivElement
  private readonly twSpecial: HTMLDivElement
  private towerMode = false
  readonly unstuckTile: HTMLDivElement
  readonly pauseTile: HTMLDivElement
  /** 自由拆（收工后「继续自由拆」）时多一个「首页」（原版 bbb1d77，id hud_home）：一键回首页 */
  readonly homeTile: HTMLDivElement
  private readonly offerBtn: HTMLDivElement
  private readonly offerIcon: HTMLImageElement
  private readonly offerGlyph: HTMLSpanElement
  private readonly offerTitle: HTMLSpanElement
  private readonly offerTime: HTMLSpanElement
  private offerIconSrc = ''
  /** 爬塔整图「直达下一栋」（原版 2bf27d7 hud_tower_next，在「待领」下面） */
  readonly towerNextTile: HTMLDivElement
  private flashT = 0
  // 左侧道具
  private readonly buffCol: HTMLDivElement
  private readonly buffs: Buff[] = []
  // 工具栏
  private readonly slots: Slot[] = []
  private readonly ultBtn: Btn
  private readonly ultWrap: HTMLDivElement
  private readonly ultRing: ReturnType<typeof ring>
  private readonly hint: HTMLDivElement
  private readonly perf: HTMLDivElement
  // 合同条
  private readonly ctWrap: HTMLDivElement
  readonly ct: HTMLDivElement
  private readonly ctTitleRow: HTMLDivElement
  private readonly ctTitle: HTMLSpanElement
  private readonly ctTime: HTMLSpanElement
  private readonly ctDemRow: HTMLDivElement
  private readonly ctDemLab: HTMLSpanElement
  private readonly ctDemBar: ReturnType<typeof bar>
  private readonly ctMarker: HTMLDivElement
  private readonly ctClrRow: HTMLDivElement
  private readonly ctClrLab: HTMLSpanElement
  private readonly ctClrBar: ReturnType<typeof bar>
  private readonly ctMini: HTMLDivElement
  private readonly miniTime: HTMLSpanElement
  private readonly miniDem: HTMLSpanElement
  private readonly miniDemBar: ReturnType<typeof bar>
  private readonly miniClr: HTMLSpanElement
  private readonly miniClrBar: ReturnType<typeof bar>
  private readonly ctFund: HTMLDivElement
  private readonly ctSpecial: HTMLDivElement
  readonly settleBtn: Btn
  private readonly banner: HTMLDivElement
  private readonly bannerAd: AdBtn
  private readonly ctFold: HTMLDivElement
  private bannerKind = ''
  // 开箱加倍卡片
  private readonly boost: HTMLDivElement
  private readonly boostTitle: HTMLDivElement
  private readonly boostBtn: AdBtn
  private readonly boostRing: ReturnType<typeof ring>
  private readonly boostKey: HTMLSpanElement
  // 飘字 / 标签
  private readonly floats = new Map<number, HTMLDivElement>()
  private readonly labels = new Map<number, HTMLDivElement>()
  /** 场景标签 1 号 = 粉碎机招牌（≈ Hud.lua Init 里 worldLabels_[1]：深底黄边牌子、大字 + 一行小字、下面小箭头） */
  readonly sign: { root: HTMLDivElement; title: HTMLSpanElement; sub: HTMLSpanElement; text: string | null }
  private mobile = false
  private time = 0

  constructor(stage: HTMLElement, private readonly cb: UiCallbacks) {
    this.worldLayer = div('layer', stage)
    this.root = div('layer', stage)
    this.root.dataset.layer = 'hud'

    // ---- 准星（屏幕正中）
    const cross = div('hud-cross', this.root)
    this.dot = div('hud-dot', cross)
    this.combo = span('hud-combo', cross)
    this.aim = div('hud-aim', cross)
    const chargeWrap = div('hud-charge', cross)
    this.charge = bar(70, 6, 'error', chargeWrap)
    this.charge.root.style.borderRadius = '3px'
    show(chargeWrap, false)
    ;(this.charge as any).wrap = chargeWrap

    this.safe = div('safe', this.root)

    // ---- 左上：金币 + 渣土袋
    const coins = div('hud-coins col gy4', this.safe)
    const coinRow = div('hud-coinrow row', coins)
    img(iconUrl('icon_coin'), 26, coinRow)
    this.coinText = span('hud-coin-t', coinRow, '0')
    // 固定一行高：金币块不能长过 110（左侧道具栏从那儿开始）
    this.costText = span('hud-cost', coins)
    this.costText.id = 'hud_cost'
    show(this.costText, false)
    const bag = div('hud-bag col gy3', coins)
    this.bagText = span('hud-bag-t', bag, '渣土袋 0/40')
    this.bagBar = bar(170, 8, 'warning', bag)
    this.bagBox = bag

    // ---- 左侧限时道具
    this.buffCol = div('hud-buffs col gy8', this.safe)
    for (let i = 0; i < MAX_BUFFS; i++) {
      const root = div('buff row', this.buffCol)
      const disc = div('buff-disc', root)
      const rg = ring(48, 4, disc)
      const icon = img(iconUrl('ui_upgrade'), 32, disc, 'buff-icon')
      const gl = span('buff-glyph', disc)
      const txt = div('col', root)
      const name = span('buff-n', txt)
      const secs = span('buff-s', txt)
      show(root, false)
      this.buffs.push({ root, ring: rg, icon, glyph: gl, name, secs, id: null, shownSecs: -1 })
    }

    // ---- 右上：编组、升级、脱困、暂停；下面一排待领武器
    const tr = div('hud-tr col gy8', this.safe)
    const trRow = div('row gx6', tr)
    this.trRow = tr
    this.groupTile = div('tile tile-group bv bvs', trRow)
    img(iconUrl('icon_bomb'), 22, this.groupTile)
    this.groupLabel = span('tile-t', this.groupTile, '编组 1')
    onTap(this.groupTile, () => this.cb.onGroup())
    show(this.groupTile, false)

    this.upgradeTile = div('tile tile-up bv', trRow)
    tintIcon('ui_upgrade', 22, C.ink, this.upgradeTile)
    span('', this.upgradeTile, '升级')
    this.upgradeDot = redDot(this.upgradeTile)
    onTap(this.upgradeTile, () => this.cb.onUpgrade())

    this.towerPrepTile = div('tile bv bvs', trRow)
    this.towerPrepTile.id = 'hud_tower_prep'
    tintIcon('ui_upgrade', 22, C.text, this.towerPrepTile)
    span('tile-t', this.towerPrepTile, '整备')
    onTap(this.towerPrepTile, () => { if (this.cb.onTowerPrep) this.cb.onTowerPrep() })
    show(this.towerPrepTile, false)

    // 「超武」（Theme.SuperButton vertical：50×54、图标 24 在上、11 号粗体「超武」在下，切角 BEVEL_SM、2 px 描边；呼吸光是 CSS 动画 .super-btn）
    this.towerSuperTile = div('tile super-btn tile-super bv bvs', trRow)
    this.towerSuperTile.id = 'hud_tower_super'
    img(iconUrl('ui_super_weapons'), 24, this.towerSuperTile)
    span('tile-t', this.towerSuperTile, '超武')
    onTap(this.towerSuperTile, () => { if (this.cb.onTowerSuper) this.cb.onTowerSuper() })
    show(this.towerSuperTile, false)

    this.unstuckTile = div('tile bv bvs', trRow)
    tintIcon('ui_unstuck', 24, C.text, this.unstuckTile)
    span('tile-t', this.unstuckTile, '脱困')
    onTap(this.unstuckTile, () => this.cb.onUnstuck())

    this.homeTile = div('tile bv bvs', trRow)
    this.homeTile.id = 'hud_home'
    glyph('home', 24, C.text, this.homeTile)
    span('tile-t', this.homeTile, '首页')
    onTap(this.homeTile, () => { if (this.cb.onFreeHome) this.cb.onFreeHome() })
    show(this.homeTile, false)

    this.pauseTile = div('tile bv bvs', trRow)
    glyph('pause', 24, C.text, this.pauseTile)
    span('tile-t', this.pauseTile, '暂停')
    onTap(this.pauseTile, () => this.cb.onPause())

    // 「待领」在「升级」正下方（原版 0d4b045：那一排宽 = 升级 + 脱困 + 暂停 + 两个间隔，按钮左边和升级对齐、往右伸，不碰中间的合同条）
    const offerRow = div('offer-row row', tr)
    this.offerBtn = div('offer-btn row bv bvs', offerRow)
    this.offerBtn.id = 'hud_offer'
    const offerBox = div('offer-ic', this.offerBtn)
    this.offerIcon = img(iconUrl('ui_super_weapons'), 34, offerBox)
    this.offerGlyph = span('offer-g', offerBox)
    const offerCol = div('col offer-c', this.offerBtn)
    this.offerTitle = span('offer-t', offerCol, '待领取')
    this.offerTime = span('offer-s', offerCol, '05:00')
    onTap(this.offerBtn, () => this.cb.onOffer())
    show(this.offerBtn, false)
    // 「直达下一栋」（原版 2bf27d7 Hud.lua 第 1158–1167 行：104×38、cornerShape bevel BEVEL_SM、GOLD 底、(215,118,28) 2 px 边、13 号粗体 (46,30,12) 字）
    this.towerNextTile = div('tw-next bv bvs', tr)
    this.towerNextTile.id = 'hud_tower_next'
    span('', this.towerNextTile, '直达下一栋')
    onTap(this.towerNextTile, () => { if (this.cb.onTowerNext) this.cb.onTowerNext() })
    show(this.towerNextTile, false)

    // ---- 开箱加倍卡片（CratePanel buildBoost）
    this.boost = div('boost col', this.safe)
    hazard(5, 8, this.boost, C.orange)
    const bRow = div('row gx8', this.boost)
    bRow.style.padding = '0 10px'
    glyph('crate', 30, C.orange, bRow, 'rgba(36,40,46,1)')
    this.boostTitle = div('grow b', bRow)
    this.boostTitle.style.fontSize = pt(13)
    this.boostTitle.style.whiteSpace = 'pre-line'
    const bBtnWrap = div('col', this.boost)
    bBtnWrap.style.padding = '0 10px'
    this.boostBtn = adButton('', 'sm', () => this.cb.onBoostWatch(), bBtnWrap)
    this.boostBtn.root.style.width = '100%'
    const bFoot = div('row gx6', this.boost)
    bFoot.style.padding = '0 10px'
    this.boostRing = ring(22, 3, bFoot)
    this.boostKey = span('', bFoot, '按 E 看视频')
    this.boostKey.style.fontSize = pt(11)
    this.boostKey.style.color = C.textDim
    div('spacer', bFoot)
    const no = button('不用', 'ghost', 'sm', () => this.cb.onBoostDismiss(), bFoot)
    no.root.style.width = '72px'
    show(this.boost, false)

    // ---- 奇点炮
    // 主动技能按钮（原版 2bf27d7 adUI_.skillWrap：电脑上才出，左边带冷却圈；手机由触控面板的「技能」键负责）
    this.ultWrap = div('hud-skill row', this.safe)
    this.ultWrap.id = 'hud_skill_wrap'
    this.ultRing = ring(36, 3.5, this.ultWrap, C.yellow, 'rgba(24,28,34,0.75)')
    this.ultBtn = button('⚡ 奇点炮 [Q]', 'primary', 'md', () => this.cb.onUltimate(), this.ultWrap, 'hud-ult')
    this.ultBtn.root.id = 'hud_skill_btn'
    show(this.ultWrap, false)

    // ---- 底部工具栏
    const barRow = div('hud-bar row', this.safe)
    for (let i = 0; i < MAX_SLOTS; i++) {
      const btn = div('slot bv bvs', barRow)
      const icon = img(toolIcon('hammer'), 34, btn)
      const name = span('slot-name', btn)
      const key = span('slot-key', btn, String(i + 1))
      const dot = redDot(btn)
      const s: Slot = { btn, icon, name, key, dot, id: null, sig: '' }
      onTap(btn, () => this.clickSlot(s))
      show(btn, false)
      this.slots.push(s)
    }

    // ---- 底部提示
    this.hint = div('hud-hint', this.safe)
    const hintT = div('hud-hint-t', this.hint)
    ;(this.hint as any).t = hintT

    this.perf = div('perf', this.safe)
    show(this.perf, false)

    // ---- 顶部合同条（不在安全区里：整屏居中）
    this.ctWrap = div('ct-wrap', this.root)
    this.ct = div('ct', this.ctWrap)
    hazard(4, 8, this.ct)
    // 爬塔顶栏一行（原版 2bf27d7 hud_tower_bar）：在合同条最上面，合同模式藏起来
    this.twRow = div('row ct-tw', this.ct)
    this.twRow.id = 'hud_tower_bar'
    this.twLine = span('ct-tw-t', this.twRow, '第1层 · 01:15 · 0%/100%')
    this.twLine.id = 'hud_tower_line'
    const twBox = div('', this.twRow)
    twBox.style.cssText = 'position:relative;width:120px;height:8px;'
    this.twBar = bar(120, 8, 'error', twBox)
    this.twBar.root.style.borderRadius = '2px'
    this.twMarker = div('', twBox)
    this.twMarker.style.cssText = 'position:absolute;top:-2px;left:119px;width:2px;height:12px;background:rgba(255,255,255,0.92);'
    show(this.twRow, false)
    this.twSpecial = div('ct-tw-sp', this.ct)
    show(this.twSpecial, false)
    this.ctTitleRow = div('row gx10', this.ct)
    this.ctTitle = span('ct-title', this.ctTitleRow, '')
    this.ctTime = span('ct-time', this.ctTitleRow, '06:00')
    this.ctDemRow = div('row gx6', this.ct)
    this.ctDemLab = span('ct-lab', this.ctDemRow, '拆除 0%')
    const demBox = div('', this.ctDemRow)
    demBox.style.cssText = 'position:relative;width:170px;height:10px;'
    this.ctDemBar = bar(170, 10, 'error', demBox)
    this.ctMarker = div('ct-marker', demBox)
    this.ctClrRow = div('row gx6', this.ct)
    this.ctClrLab = span('ct-lab', this.ctClrRow, '清运 0%')
    this.ctClrBar = bar(170, 10, 'success', this.ctClrRow)
    this.ctMini = div('ct-mini row ia', this.ct)
    this.miniTime = span('ct-time', this.ctMini, '06:00')
    this.miniTime.style.cssText = `font-size:${pt(18)};width:68px;text-align:center;`
    this.miniDem = span('ct-lab', this.ctMini, '拆除 0%')
    this.miniDem.style.cssText = `font-size:${pt(13)};width:84px;text-align:right;`
    this.miniDemBar = bar(36, 6, 'error', this.ctMini)
    this.miniClr = span('ct-lab', this.ctMini, '清运 0%')
    this.miniClr.style.cssText = `font-size:${pt(13)};width:84px;text-align:right;`
    this.miniClrBar = bar(36, 6, 'success', this.ctMini)
    const tri = span('ts', this.ctMini, '▼')
    tri.style.cssText = `font-size:${pt(11)};color:rgba(204,206,206,0.94);width:14px;text-align:center;`
    onTap(this.ctMini, () => this.cb.onContractMini(false))
    show(this.ctMini, false)
    this.ctFund = div('ct-note', this.ct)
    this.ctFund.style.color = C.gold
    show(this.ctFund, false)
    this.ctSpecial = div('ct-note', this.ct)
    show(this.ctSpecial, false)
    this.settleBtn = button('收工结算', 'primary', 'sm', () => this.cb.onSettle(), this.ct)
    this.settleBtn.setVisible(false)
    this.banner = div('ct-banner row', this.ct)
    this.bannerAd = adButton('免耗材 3 分钟', 'sm', () => { if (this.bannerKind) this.cb.onBannerAd(this.bannerKind) }, this.banner)
    button('不用', 'ghost', 'sm', () => { if (this.bannerKind) this.cb.onBannerDismiss(this.bannerKind) }, this.banner)
    show(this.banner, false)
    this.ctFold = div('ct-fold ia', this.ct)
    span('', this.ctFold, '▲').style.fontSize = pt(11)
    span('', this.ctFold, '收起').style.fontSize = pt(10)
    onTap(this.ctFold, () => this.cb.onContractMini(true))
    show(this.ctWrap, false)

    // ---- 粉碎机招牌（场景标签 1 号；原版 bf6a7dc：大字「粉碎机」26 号金色粗体 + 小字 12 号奶白（「处理中…」），
    //      深底（18,20,24,205）黄边 2 像素小切角，下面 14 号金色「▼」指着机器；整块宽 220，不吃点击）
    const sRoot = div('col', this.worldLayer)
    sRoot.id = 'hud_grinder_sign'
    sRoot.style.cssText = 'position:absolute;left:0;top:0;width:220px;align-items:center;pointer-events:none;'
    const sBox = div('col bv bvs', sRoot)
    sBox.style.cssText += `align-items:center;padding:1px 14px 3px;--bg:rgba(18,20,24,0.80);--bd:${C.yellow};--bw:2px;`
    const sTitle = span('b ts', sBox, '粉碎机')
    sTitle.id = 'hud_grinder_title'
    sTitle.style.cssText += `font-size:${pt(26)};color:${C.gold};line-height:1.25;white-space:nowrap;`
    const sSub = span('ts', sBox, '')
    sSub.id = 'hud_grinder_sub'
    sSub.style.cssText += `font-size:${pt(12)};color:${C.text};white-space:nowrap;`
    show(sSub, false)
    const sArrow = span('ts', sRoot, '▼')
    sArrow.style.cssText += `font-size:${pt(14)};color:${C.gold};line-height:1.1;`
    show(sRoot, false)
    this.sign = { root: sRoot, title: sTitle, sub: sSub, text: null }
  }

  private clickSlot(s: Slot) {
    if (!s.id) return
    const st = (s as any).state as ToolSlotView['state']
    if (st === 'locked') this.cb.onToolBuy(s.id)
    else this.cb.onToolClick(s.id)
  }

  /** 训练任务卡指界面按钮用 */
  elFor(t: UiTarget): HTMLElement | null {
    if (typeof t === 'object') {
      for (const s of this.slots) if (s.id === t.tool && s.btn.style.display !== 'none') return s.btn
      return null
    }
    switch (t) {
      case 'upgrade': return this.upgradeTile
      case 'unstuck': return this.unstuckTile
      case 'pause': return this.pauseTile
      case 'group': return this.groupTile.style.display === 'none' ? null : this.groupTile
      case 'settle': return this.settleBtn.root.style.display === 'none' ? null : this.settleBtn.root
    }
    return null
  }

  /** 左侧道具竖排往下挪（训练任务卡占了左上）；null 还原（Hud.SetBuffTop） */
  setBuffTop(top: number | null) {
    css(this.buffCol, 'top', (top ?? 110) + 'px')
  }

  get contractVisible(): boolean {
    return this.ctWrap.style.display !== 'none'
  }

  /** 每帧：scale = 1 基准像素多少 CSS 像素（飘字 / 标签的屏幕坐标要换算） */
  update(v: HudView, dt: number, mobile: boolean, scale: number) {
    this.time += dt
    if (mobile !== this.mobile) {
      this.mobile = mobile
      for (const s of this.slots) show(s.key, !mobile)
      setText(this.boostKey, '按 E 看视频')
      show(this.boostKey, !mobile)
      this.lastUltKey = ''
    }

    // ---- 金币滚动计数 + 跳一下
    const diff = v.coins - this.displayCoins
    if (!(Math.abs(diff) >= 0.5)) this.displayCoins = v.coins
    else this.displayCoins += diff * Math.min(1, dt * 8)
    setText(this.coinText, fmt(this.displayCoins))
    if (v.coinPulse !== undefined && v.coinPulse !== this.lastPulseSeq) {
      if (this.lastPulseSeq !== undefined) this.coinPulse = 1
      this.lastPulseSeq = v.coinPulse
    }
    if (this.coinPulse > 0) this.coinPulse = Math.max(0, this.coinPulse - dt * 4)
    css(this.coinText, 'transform', `scale(${(1 + this.coinPulse * 0.25).toFixed(3)})`)

    // ---- 手上工具的耗材速度（按种类着色：电蓝、油 / 炸药橙、全免绿、不花灰）
    const cost = v.cost
    const costT = cost ? cost.text : ''
    setText(this.costText, costT)
    show(this.costText, costT !== '')
    const ck = cost ? cost.kind : 'none'
    if (ck !== this.costKind) {
      this.costKind = ck
      css(this.costText, 'color', COST_COLORS[ck] || COST_COLORS.none)
    }

    // 爬塔（原版 2bf27d7）：渣土袋藏起来；右上「升级」换「整备」+「超武」、多「首页」，方块收窄到 50
    const tw = !!v.tower
    if (tw !== this.towerMode) {
      this.towerMode = tw
      cls(this.trRow, 'tw', tw)
    }
    show(this.bagBox, !tw)
    show(this.towerPrepTile, tw)
    show(this.towerSuperTile, tw && !!v.tower!.superTile)
    show(this.towerNextTile, tw && !!v.tower!.next)
    const full = v.bag >= v.bagCap
    setText(this.bagText, full ? `渣土袋 ${v.bag}/${v.bagCap} · 满了！` : `渣土袋 ${v.bag}/${v.bagCap}`)
    css(this.bagText, 'color', full ? C.warn : '#fff')
    this.bagBar.set(v.bagCap > 0 ? v.bag / v.bagCap : 0)

    // ---- 准星与蓄力
    show((this.charge as any).wrap, v.charging)
    if (v.charging) this.charge.set(v.charge)
    css(this.dot, 'background', v.aim === 'warn' ? 'rgba(255,120,70,0.94)' : v.aim === 'ok' ? 'rgba(255,255,255,0.94)' : 'rgba(255,255,255,0.47)')
    setText(this.aim, v.aimText || '')
    const comboText = v.combo >= 3 ? `连击 ×${v.combo}` : ''
    setText(this.combo, comboText)
    if (comboText) css(this.combo, 'font-size', pt(Math.min(26, 16 + v.combo * 0.25)))

    // ---- 右上
    show(this.upgradeTile, !v.hideUpgrade)
    show(this.homeTile, !!v.freeHome)
    show(this.upgradeDot, v.upgradeDot)
    if (v.unstuckFlash) this.flashT += dt
    else this.flashT = 0
    cls(this.unstuckTile, 'flash', v.unstuckFlash && Math.floor(this.flashT * 4) % 2 === 0)
    show(this.groupTile, !!v.group)
    if (v.group) setText(this.groupLabel, v.group)
    // 「待领」（原版 0d4b045 Hud.SetPending）：一条「领取 名字 / mm:ss 内有效」，多条「待领 N 个 / 最快 mm:ss」；
    // 图标是图标名就画图，是一个字符（道具字形）就写字
    const of = v.offer
    show(this.offerBtn, !!of)
    if (of) {
      const n = of.count
      setText(this.offerTitle, n > 1 ? `待领 ${n} 个` : (of.name ? `领取 ${of.name}` : '待领取'))
      const ic = of.icon || 'ui_super_weapons'
      const isImg = ic.indexOf('/') >= 0 || /^[a-z_0-9]+$/.test(ic)
      if (isImg) {
        const src = iconUrl(ic)
        if (src !== this.offerIconSrc) { this.offerIconSrc = src; this.offerIcon.src = src }
        show(this.offerIcon, true)
        setText(this.offerGlyph, '')
      } else {
        show(this.offerIcon, false)
        setText(this.offerGlyph, ic)
      }
      setText(this.offerTime, n > 1 ? `最快 ${mmss(of.remain)}` : `${mmss(of.remain)} 内有效`)
    }

    // ---- 左侧限时道具
    for (let i = 0; i < MAX_BUFFS; i++) {
      const b = this.buffs[i], it = v.buffs[i]
      if (!it) {
        show(b.root, false)
        b.id = null
        continue
      }
      if (b.id !== it.id) {
        b.id = it.id
        setText(b.name, it.name || it.id)
        const ic = it.icon || 'ui_upgrade'
        if (ic.indexOf('/') >= 0 || /^[a-z_]+$/.test(ic)) {
          b.icon.src = iconUrl(ic)
          show(b.icon, true)
          setText(b.glyph, '')
        } else {
          show(b.icon, false)
          setText(b.glyph, ic)
        }
        b.shownSecs = -1
      }
      const remain = Math.max(0, it.remain || 0)
      const total = Math.max(0.001, it.total || remain)
      const secs = Math.ceil(remain)
      if (secs !== b.shownSecs) {
        b.shownSecs = secs
        setText(b.secs, `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`)
      }
      b.ring.set(remain / total, remain <= 5 ? C.orange : C.yellow)
      show(b.root, true)
    }

    // ---- 工具栏
    for (let i = 0; i < MAX_SLOTS; i++) {
      const s = this.slots[i], t = v.tools[i]
      if (!t) {
        show(s.btn, false)
        s.id = null
        continue
      }
      show(s.btn, true)
      const sig = `${t.id}|${t.state}|${t.price}|${t.canBuy ? 1 : 0}|${t.trial ? 1 : 0}|${t.name || ''}`
      if (sig === s.sig) continue
      if (s.id !== t.id) s.icon.src = toolIcon(t.id)
      s.sig = sig
      s.id = t.id
      ;(s as any).state = t.state
      const active = t.state === 'active', usable = t.state === 'usable', locked = t.state === 'locked'
      cls(s.btn, 'on', active)
      cls(s.btn, 'trial', !!t.trial && !active)
      cls(s.btn, 'lock', locked)
      cls(s.btn, 'buy', locked && !!t.canBuy)
      cls(s.btn, 'trialon', active && !!t.trial)
      if (locked) {
        setText(s.name, t.price !== undefined && t.price !== null ? shortPriceBar(t.price) : '—')
        css(s.name, 'color', t.canBuy ? C.gold : 'rgba(150,152,154,0.86)')
      } else {
        setText(s.name, t.name || SHORT_TOOL[t.id] || t.id)
        css(s.name, 'color', active ? C.text : t.trial ? C.orange : usable ? 'rgba(204,206,206,0.94)' : C.text)
      }
      show(s.dot, locked && !!t.canBuy)
    }

    // ---- 主动技能（奇点炮）
    const u = v.ult
    show(this.ultWrap, !!u)
    if (u) {
      const cdRaw = Math.max(0, u.cd || 0)
      const cdMax = Math.max(0.01, u.cdMax || 10)
      const cd = Math.max(0, Math.ceil(cdRaw))
      this.ultRing.set(cdRaw > 0 ? Math.min(1, cdRaw / cdMax) : 0)
      show(this.ultRing.root, cd > 0)
      const name = u.name || '技能'
      const key = `${name}|${cd}|${mobile ? 1 : 0}`
      if (key !== this.lastUltKey) {
        this.lastUltKey = key
        if (cd > 0) {
          // 原版 1c2e7b6（f0f143e）Hud.lua：一分钟以上写 m:ss
          this.ultBtn.setText(`⚡ 冷却 ${cd >= 60 ? `${Math.floor(cd / 60)}:${String(cd % 60).padStart(2, '0')}` : `${cd}s`}`)
          this.ultBtn.setDisabled(true)
        } else {
          this.ultBtn.setText(mobile ? `⚡ ${name}` : `⚡ ${name} [Q]`)
          this.ultBtn.setDisabled(false)
        }
      }
    }

    // ---- 提示条 / 性能面板
    setText((this.hint as any).t, v.hint || '')
    show(this.perf, !!v.perf)
    if (v.perf) setText(this.perf, v.perf)

    // ---- 开箱加倍卡片
    const bo = v.boost
    show(this.boost, !!bo)
    if (bo) {
      setText(this.boostTitle, bo.title)
      this.boostBtn.setText(bo.button)
      this.boostBtn.setCount(bo.remain, bo.total)
      this.boostBtn.setAdFree(!!bo.adFree)
      this.boostRing.set(bo.left)
    }

    this.updateContract(v)
    this.avoidTopRight(scale)
    this.updateWorld(v, scale)
  }

  private lastUltKey = ''
  /** 爬塔顶栏让开右上方块的那次布局（窗口尺寸 / 缩放 / 方块个数变了才重量） */
  private twAvoidKey = ''

  /**
   * 【233 版改动】爬塔顶栏整屏居中，右上多了「超武」方块以后，16:9 这类窄屏上顶栏右端会压住「整备」方块（原版也按 993 宽的安全区设计，见 PLAN §6）。
   * 压住时把顶栏往左挪到方块左边 6 像素（不越过左上金币）；不压就不动。只在尺寸 / 缩放 / 方块变化时量一次。
   */
  private avoidTopRight(scale: number) {
    const key = `${window.innerWidth}x${window.innerHeight}|${scale}|${this.towerMode ? 1 : 0}|${this.towerSuperTile.style.display}|${this.twLine.textContent ? this.twLine.textContent.length : 0}`
    if (key === this.twAvoidKey) return
    this.twAvoidKey = key
    css(this.ctWrap, 'transform', '')
    if (!this.towerMode) return
    const ct = this.ct.getBoundingClientRect(), tr = this.trRow.getBoundingClientRect()
    const coins = (this.coinText.parentElement || this.coinText).getBoundingClientRect()
    if (ct.width <= 0 || tr.width <= 0) return
    const over = ct.right - (tr.left - 6 * scale)
    if (over <= 0) return
    const room = Math.max(0, ct.left - (coins.right + 6 * scale))
    const shift = Math.min(over, room)
    if (shift > 0) css(this.ctWrap, 'transform', `translateX(${(-shift / scale).toFixed(1)}px)`)
  }

  private updateContract(v: HudView) {
    const tb = v.tower ? v.tower.bar : null
    if (v.tower) {
      // 爬塔顶栏（≈ Hud.UpdateContract 爬塔分支）：合同条只留这一行 + 词缀小字
      show(this.ctWrap, !!tb)
      if (!tb) return
      cls(this.ct, 'tw', true)
      cls(this.ct, 'mini', false)
      show(this.twRow, true)
      show(this.ctTitleRow, false)
      show(this.ctDemRow, false)
      show(this.ctClrRow, false)
      show(this.ctFold, false)
      show(this.ctMini, false)
      show(this.ctFund, false)
      show(this.ctSpecial, false)
      show(this.banner, false)
      this.settleBtn.setVisible(false)
      setText(this.twLine, tb.line)
      this.twBar.set(tb.value)
      this.twBar.variant(tb.ok ? 'success' : 'error')
      css(this.twMarker, 'left', `${(120 * Math.max(0, Math.min(1, tb.marker)) - 1).toFixed(1)}px`)
      css(this.twLine, 'color', tb.urgent ? C.warn : C.gold)
      css(this.twLine, 'transform', `scale(${(tb.urgent ? tb.pulse : 1).toFixed(3)})`)
      const sp = tb.special || ''
      setText(this.twSpecial, sp)
      show(this.twSpecial, sp !== '')
      css(this.twSpecial, 'color', tb.specialOk ? C.goodHud : C.warn)
      return
    }
    cls(this.ct, 'tw', false)
    show(this.twRow, false)
    show(this.twSpecial, false)
    const c = v.contract
    show(this.ctWrap, !!c)
    if (!c) return
    const mini = v.contractMini
    show(this.ctTitleRow, !mini)
    show(this.ctDemRow, !mini)
    show(this.ctClrRow, !mini)
    show(this.ctFold, !mini)
    show(this.ctMini, mini)
    cls(this.ct, 'mini', mini)
    setText(this.ctTitle, c.title)
    const tt = mmss(c.timeLeft)
    setText(this.ctTime, tt)
    setText(this.miniTime, tt)
    const urgent = c.timeLeft <= 30
    const tc = urgent ? C.warn : C.gold
    css(this.ctTime, 'color', tc)
    css(this.miniTime, 'color', tc)
    const pulse = urgent ? 1 + 0.12 * Math.max(0, Math.sin(c.timeLeft * Math.PI * 2)) : 1
    css(this.ctTime, 'transform', `scale(${pulse.toFixed(3)})`)
    css(this.miniTime, 'transform', `scale(${pulse.toFixed(3)})`)
    css(this.ctMarker, 'left', `${(170 * Math.max(0, Math.min(1, c.target)) - 1).toFixed(1)}px`)
    const dp = pct(c.demolish)
    if (c.mainTarget !== undefined && c.mainTarget !== null) {
      setText(this.ctDemLab, `拆除 ${dp}%·主楼 ${pct(c.main ?? 0)}/${pct(c.mainTarget)}%`)
    } else {
      setText(this.ctDemLab, `拆除 ${dp}%`)
    }
    this.ctDemBar.set(c.demolish)
    const ok = c.met ?? c.demolish >= c.target
    this.ctDemBar.variant(ok ? 'success' : 'error')
    setText(this.miniDem, `拆除 ${dp}%`)
    css(this.miniDem, 'color', ok ? C.goodHud : '#fff')
    this.miniDemBar.set(c.demolish)
    this.miniDemBar.variant(ok ? 'success' : 'error')
    const cp = pct(c.clear)
    setText(this.ctClrLab, `清运 ${cp}%`)
    this.ctClrBar.set(c.clear)
    setText(this.miniClr, `清运 ${cp}%`)
    this.miniClrBar.set(c.clear)
    this.settleBtn.setVisible(c.reached)
    // 本单耗材（原版 0d4b045）：展开「耗材 X（电 a · 油 b · 炸药 c）· 占进账 y%」，收起「耗材 X · 占进账 y%」（收起时也显示）；
    // 花掉超过进账一半标红
    let ft = '', warnFund = false
    if (c.spent && c.spent > 0) {
      const ratio = (c.earned || 0) > 0 ? Math.floor((c.spent / c.earned!) * 100 + 0.5) : null
      const tail = ratio !== null ? ` · 占进账 ${ratio}%` : ''
      if (mini) {
        ft = `耗材 ${fmt(c.spent)}${tail}`
      } else {
        const parts: string[] = []
        if ((c.spentPower || 0) >= 1) parts.push('电 ' + fmt(c.spentPower!))
        if ((c.spentFuel || 0) >= 1) parts.push('油 ' + fmt(c.spentFuel!))
        if ((c.spentExplosive || 0) >= 1) parts.push('炸药 ' + fmt(c.spentExplosive!))
        ft = `耗材 ${fmt(c.spent)}${parts.length > 0 ? '（' + parts.join(' · ') + '）' : ''}${tail}`
      }
      warnFund = ratio !== null && ratio > 50
    }
    setText(this.ctFund, ft)
    show(this.ctFund, ft !== '')
    css(this.ctFund, 'color', warnFund ? C.warn : C.gold)
    const sp = c.special || ''
    setText(this.ctSpecial, sp)
    show(this.ctSpecial, sp !== '' && !mini)
    css(this.ctSpecial, 'color', c.specialOk ? C.goodHud : C.warn)
    const bn = v.banner
    show(this.banner, !!bn)
    if (bn) {
      this.bannerKind = bn.kind
      this.bannerAd.setText(bn.text.replace(/^看广告 · /, ''))
      this.bannerAd.setCount(bn.remain, bn.total)
    } else {
      this.bannerKind = ''
    }
  }

  /** 飘字（位置、不透明度、弹一下的缩放都由主循环摆好，见 main/hud-state.ts）、场景标签 */
  private updateWorld(v: HudView, scale: number) {
    const k = 1 / Math.max(0.01, scale)
    const seen = new Set<number>()
    for (const f of v.floats) {
      seen.add(f.id)
      let e = this.floats.get(f.id)
      if (!e) {
        e = div('float', this.worldLayer)
        this.floats.set(f.id, e)
      }
      const a = f.alpha ?? 1
      const pop = f.scale ?? 1
      const h = f.h ?? 28
      show(e, f.visible !== false && a > 0)
      setText(e, f.text)
      css(e, 'color', color(f.color, C.gold))
      css(e, 'font-size', pt(f.size || 18))
      css(e, 'line-height', `${h}px`)
      css(e, 'opacity', a.toFixed(3))
      css(e, 'transform', `translate(${(f.x - 130).toFixed(1)}px,${(f.y - h * 0.5).toFixed(1)}px) scale(${pop.toFixed(3)})`)
    }
    for (const [id, e] of this.floats) {
      if (!seen.has(id)) {
        e.remove()
        this.floats.delete(id)
      }
    }
    const seenL = new Set<number>()
    let signOn = false
    for (const l of v.labels) {
      if (l.id === 1) {
        signOn = true
        this.placeSign(l.text, l.color, l.x * k, l.y * k, k)
        continue
      }
      seenL.add(l.id)
      let e = this.labels.get(l.id)
      if (!e) {
        e = div('wlabel', this.worldLayer)
        this.labels.set(l.id, e)
      }
      show(e, true)
      setText(e, l.text)
      css(e, 'color', color(l.color, '#fff'))
      css(e, 'transform', `translate(${(l.x * k - 110).toFixed(1)}px,${(l.y * k - 10).toFixed(1)}px)`)
    }
    for (const [id, e] of this.labels) if (!seenL.has(id)) show(e, false)
    if (!signOn) show(this.sign.root, false)
  }

  /**
   * 粉碎机招牌 ≈ Hud.SetWorldLabel 的招牌分支（原版 bf6a7dc）：文字按「大字 · 小字」拆开（没有「 · 」就只有大字）；
   * 整块在锚点上方、箭头尖对着锚点（x、y 是锚点的基准像素坐标）；走近了招牌投到屏幕顶上时别钻到顶部合同条底下——
   * 和合同条横向有重叠（招牌中心 ±85）且顶边高过合同条底边 + 4 时，往下让到合同条下面。k = 1 / scale。
   */
  private placeSign(text: string, col: string | undefined, x: number, y: number, k: number) {
    const sg = this.sign
    if (sg.text !== text) {
      sg.text = text
      const i = text.indexOf(' · ')
      const big = i >= 0 ? text.slice(0, i) : text
      const small = i >= 0 ? text.slice(i + 3) : ''
      setText(sg.title, big)
      setText(sg.sub, small)
      show(sg.sub, i >= 0 && small !== '')
    }
    css(sg.title, 'color', color(col, C.gold))
    show(sg.root, true)
    const h0 = sg.root.offsetHeight
    const h = h0 > 0 ? h0 : 74
    let top = y - h
    if (this.contractVisible) {
      const wl = this.worldLayer.getBoundingClientRect()
      const r = this.ct.getBoundingClientRect()
      if (r.height > 0) {
        const bx = (r.left - wl.left) * k, by = (r.top - wl.top) * k, bw = r.width * k, bh = r.height * k
        if (x + 85 > bx && x - 85 < bx + bw && top < by + bh + 4) top = by + bh + 4
      }
    }
    css(sg.root, 'transform', `translate(${(x - 110).toFixed(1)}px,${top.toFixed(1)}px)`)
  }

  /** 首页 / 全屏面板开着时收起全部场景标签和飘字 */
  setWorldVisible(on: boolean) {
    show(this.worldLayer, on)
  }
}

