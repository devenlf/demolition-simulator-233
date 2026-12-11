// 首页（≈ Home.lua）：背景是进度所在的场地（主循环让镜头慢慢摇），左边压暗放标题和按钮。
//   主按钮：继续施工 / 开始拆楼 / 接下一单；次按钮：合同板、工具图鉴、成就、成绩（原版排行榜的位置）；
//   右上资质 / 总星、设置（233 版在它们左边加「免广告卡」小入口）；主按钮上面「新手教程」（没做完带红点 + 一句话）；右下今日首单补给牌。
import { C, div, glyph, hazard, onTap, redDot, setText, show, span, tintIcon } from './dom'
import type { HomeView, UiCallbacks } from './view'

/** 公司名（原版 Hud.COMPANY） */
export const COMPANY = '砸墙拆除工程队'

export class HomeLayer {
  readonly root: HTMLDivElement
  private readonly rank: HTMLSpanElement
  private readonly company: HTMLDivElement
  private readonly mainTitle: HTMLDivElement
  private readonly mainSub: HTMLDivElement
  private readonly trainDot: HTMLSpanElement
  private readonly trainNote: HTMLSpanElement
  private readonly daily: HTMLDivElement
  private readonly dailyTitle: HTMLSpanElement
  private readonly dailySub: HTMLSpanElement
  private readonly dots: Record<string, HTMLSpanElement> = {}
  private readonly iapBtn: HTMLDivElement
  private readonly iapPrice: HTMLSpanElement
  private mode: HomeView['mainMode'] = 'start'
  private contractId: string | null = null

  constructor(stage: HTMLElement, private readonly cb: UiCallbacks) {
    this.root = div('layer', stage)
    this.root.dataset.layer = 'home'
    div('home-l', this.root)
    div('home-b', this.root)
    const safe = div('safe', this.root)

    // 右上：免广告卡小入口（233 版；view.home.iap 为空时不显示）、资质、设置
    const tr = div('row gx10 abs', safe)
    tr.style.cssText += 'top:12px;right:16px;'
    this.iapBtn = div('home-train row bv bvs', tr)
    this.iapBtn.id = 'home_iap'
    this.iapBtn.style.setProperty('--bd', C.ad)
    glyph('tv', 24, C.ad, this.iapBtn)
    const il = span('b', this.iapBtn, '免广告卡')
    il.style.fontSize = '15px'
    this.iapPrice = span('b', this.iapBtn, '')
    this.iapPrice.style.cssText = `font-size:15px;color:${C.yellow};`
    onTap(this.iapBtn, () => this.cb.onIapOpen?.())
    show(this.iapBtn, false)
    const chip = div('chip-rank', tr)
    const star = span('', chip, '★')
    star.style.cssText = `font-size:20px;color:${C.star};`
    this.rank = span('b', chip, '')
    this.rank.style.fontSize = '17.33px'
    const set = div('home-set row bv bvs', tr)
    tintIcon('ui_menu', 26, C.text, set)
    onTap(set, () => this.cb.onHomeSettings())

    // 标题
    const title = div('col gy4 abs', safe)
    title.style.cssText += 'left:28px;top:40px;'
    hazard(10, 12, title, C.yellow, C.black, '300px')
    div('home-title', title, '拆楼模拟器')
    div('home-sub', title, '从砸墙开始')
    this.company = div('home-co', title, '')

    // 新手教程小入口（主按钮上面）
    const tRow = div('row gx10 abs', safe)
    tRow.style.cssText += 'left:28px;bottom:104px;'
    const tBtn = div('home-train row bv bvs', tRow)
    div('home-q', tBtn, '?')
    const tl = span('b', tBtn, '新手教程')
    tl.style.fontSize = '17.33px'
    this.trainDot = redDot(tBtn)
    onTap(tBtn, () => this.cb.onHomeTraining())
    this.trainNote = span('home-note', tRow, '第一次玩？先来 5 分钟训练')
    ;(this as any).trainBtn = tBtn

    // 主按钮 + 次按钮
    const row = div('row gx10 abs', safe)
    row.style.cssText += 'left:28px;bottom:18px;right:0;'
    const main = div('home-main row bv', row)
    glyph('play', 34, C.ink, main)
    const mc = div('col grow', main)
    this.mainTitle = div('home-main-t', mc, '开始拆楼')
    this.mainSub = div('home-main-s', mc, '')
    onTap(main, () => this.cb.onHomeMain(this.mode, this.contractId))
    div('nosh', row).style.width = '6px'
    const tile = (key: string, text: string, icon: string, fn: () => void) => {
      const t = div('home-tile row bv', row)
      tintIcon(icon, 30, C.yellow, t)
      span('home-tile-t', t, text)
      this.dots[key] = redDot(t)
      onTap(t, fn)
      return t
    }
    tile('board', '合同板', 'ui_board', () => this.cb.onHomeBoard())
    tile('catalog', '工具图鉴', 'ui_upgrade', () => this.cb.onHomeCatalog())
    tile('achieve', '成就', 'ui_achieve', () => this.cb.onHomeAchieve())
    tile('records', '成绩', 'ui_rank', () => this.cb.onHomeRecords())

    // 今日首单补给牌（底部按钮行上面，右对齐）
    this.daily = div('home-daily row bv abs', safe)
    this.dailyTitle = span('b', this.daily, '今日首单补给')
    this.dailyTitle.style.fontSize = '17.33px'
    this.dailySub = span('', this.daily, '开工多带一笔备用金')
    this.dailySub.style.cssText = `font-size:14.67px;color:${C.yellow};`
    redDot(this.daily, true)
    onTap(this.daily, () => this.cb.onHomeDaily())
    show(this.daily, false)
  }

  /** 「新手教程」按钮（训练指引 / 测试用） */
  get trainingButton(): HTMLElement {
    return (this as any).trainBtn
  }

  update(v: HomeView) {
    this.mode = v.mainMode
    this.contractId = v.contractId ?? null
    setText(this.rank, `资质 ${v.rank} · 总星 ${v.totalStars}`)
    setText(this.company, `${COMPANY} · 已验收 ${v.completed} 单`)
    setText(this.mainTitle, v.mainMode === 'continue' ? '继续施工' : v.mainMode === 'start' ? '开始拆楼' : '接下一单')
    setText(this.mainSub, v.mainSub)
    show(this.trainDot, v.trainingFresh)
    show(this.trainNote, v.trainingFresh)
    show(this.daily, !!v.daily)
    if (v.daily) {
      setText(this.dailyTitle, v.daily.title || '今日首单补给')
      setText(this.dailySub, v.daily.sub || '开工多带一笔备用金')
    }
    const d = v.dots || {}
    for (const k of Object.keys(this.dots)) show(this.dots[k], !!(d as any)[k])
    const iap = v.iap
    show(this.iapBtn, !!iap)
    if (iap) setText(this.iapPrice, iap.owned ? '已拥有' : iap.priceText)
  }
}
