// 首页（≈ Home.lua）：背景是进度所在的场地（主循环让镜头慢慢摇），左边压暗放标题和按钮。
//   主按钮：继续施工 / 开始拆楼 / 接下一单；右边橙色第二按钮「无限爬塔」（原版 2bf27d7 home_tower：合同在主位、黄色主按钮变窄到 304）；
//   次按钮：合同板、工具图鉴、成就、成绩（原版排行榜的位置）；
//   右上资质 / 总星、设置（233 版在它们左边加「免广告卡」小入口）；主按钮上面「新手教程」（没做完带红点 + 一句话）；右下今日首单补给牌；
//   新玩家第一次进首页盖一层问「要不要先走一遍新手教程」（原版 bf6a7dc Home.lua ask_，view.home.askTutorial）。
import { button, C, div, glyph, hazard, onTap, pt, redDot, setText, show, span, tintIcon } from './dom'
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
  /** 「无限爬塔」按钮和它的小字（view.home.tower 为空时藏起来，主按钮恢复原宽） */
  private readonly mainBtn: HTMLDivElement
  private readonly towerBtn: HTMLDivElement
  private readonly towerSub: HTMLDivElement
  /** 「要不要先玩新手教程」（盖在首页上面） */
  readonly tutAsk: HTMLDivElement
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
    main.id = 'home_main'
    glyph('play', 34, C.ink, main)
    const mc = div('col grow', main)
    this.mainTitle = div('home-main-t', mc, '开始拆楼')
    this.mainSub = div('home-main-s', mc, '')
    onTap(main, () => this.cb.onHomeMain(this.mode, this.contractId))
    this.mainBtn = main
    // 第二按钮「无限爬塔」（原版 2bf27d7 Home.lua 第 155–167 行：橙色 236×76，play 字形 24 + 标题 20 号 + 小字 11 号）
    const tw = div('home-tower row bv', row)
    tw.id = 'home_tower'
    glyph('play', 24, C.ink, tw)
    const tc = div('col grow', tw)
    tc.style.minWidth = '0'
    div('home-tower-t', tc, '无限爬塔')
    this.towerSub = div('home-tower-s', tc, '从第 1 层开拆')
    onTap(tw, () => this.cb.onHomeTower?.())
    this.towerBtn = tw
    show(tw, false)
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

    // 第一次进游戏：问要不要先玩新手教程（≈ Home.lua ask_.root：黑 160 底盖满首页、居中卡片 470 宽；两个按钮都算答过）
    // 样式写在这里不进 style.ts（只有这一处用）。卡片用绝对定位居中：show() 显示时会清掉 display，遮罩上的 flex 居中留不住
    // （原来卡片因此跑到左上角、按钮压进 233 左侧安全区，masks 验收查出来的）
    const ask = div('', this.root)
    ask.id = 'home_tut_ask'
    ask.style.cssText = 'position:absolute;left:0;top:0;right:0;bottom:0;background:rgba(0,0,0,0.63);pointer-events:auto;z-index:5;'
    const card = div('col', ask)
    card.id = 'home_tut_card'
    card.style.cssText = 'position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);' +
      `width:470px;max-width:92%;padding:20px;box-sizing:border-box;align-items:center;background:${C.panelDark};` +
      `border:2px solid ${C.yellow};border-radius:4px;`
    hazard(8, 10, card)
    const t1 = div('b', card, '第一次来工地？')
    t1.style.cssText = `font-size:${pt(20)};color:${C.yellow};font-weight:700;`
    const t2 = div('', card, '要不要先走一遍新手教程？\n5 分钟学会砸墙、卖渣、买工具，随时能退出。')
    t2.style.cssText = `font-size:${pt(13)};color:${C.text};white-space:pre-line;text-align:center;width:100%;line-height:1.5;`
    const btns = div('row', card)
    button('先不用，直接开工', 'secondary', 'md', () => this.cb.onHomeTutorialAnswer(false), btns).root.id = 'home_tut_no'
    button('开始新手教程', 'primary', 'md', () => this.cb.onHomeTutorialAnswer(true), btns).root.id = 'home_tut_yes'
    const t3 = div('', card, '以后也能点首页左下的「新手教程」进去')
    t3.style.cssText = `font-size:${pt(12)};color:${C.textDim};`
    // 间距不用 flex gap（Chrome 80 / Android WebView 80 不支持，compat-check 会报）：卡片里每项上边距 14、两个按钮之间 12
    for (let i = 1; i < card.children.length; i++) (card.children[i] as HTMLElement).style.marginTop = '14px'
    for (let i = 1; i < btns.children.length; i++) (btns.children[i] as HTMLElement).style.marginLeft = '12px'
    show(ask, false)
    this.tutAsk = ask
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
    const tw = v.tower
    show(this.towerBtn, !!tw)
    this.mainBtn.classList.toggle('narrow', !!tw)
    if (tw) setText(this.towerSub, tw.sub)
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
    show(this.tutAsk, !!v.askTutorial)
  }
}
