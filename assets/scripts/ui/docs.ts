// 合同书 / 工程验收单（≈ Hud.lua buildBrief / buildResult / ShowBrief / ShowResult / animStamp / updateDocs）：
// 纸面 + 红线 + 条款；右栏公章。合同书点「盖章接单」→ 印章落下 → 章印 → 停一下 → 开工（onBriefBegin）；
// 验收单打开后星星逐颗点亮、账目逐行入账，最后落「验收合格」章（没达标盖灰色「不合格」）。动画由界面自己计时。
import { adButton, button, div, durText, fmt, img, pct, pt, setText, SHORT_TOOL, show, span, toolIcon, type AdBtn, type Btn } from './dom'
import { COMPANY } from './home'
import type { BriefView, ResultView, UiCallbacks } from './view'

const INK = '#3a2a1c'
const INK_FAINT = 'rgba(58,42,28,0.27)'
const SEAL = 'rgba(204,40,34,0.92)'
const SEAL_GREY = 'rgba(120,120,120,0.86)'
const STAR_ON = '#e8a014'
const STAR_OFF = '#cdc2ac'
const WOOD = '#926038'
const WOOD_D = '#644024'
const RUBBER = '#b02a22'

/** 公章简称（原版 Hud.COMPANY_SEAL） */
const COMPANY_SEAL = '砸墙拆除'

// 盖章节奏（秒）：落下 → 压住 → 抬起 → 停一会儿看清章
const STAMP_FALL = 0.22, STAMP_HOLD = 0.2, STAMP_LIFT = 0.3, STAMP_DONE = 1.15
const STAMP_RISE = 150

/** 章上单位名的字号（pt）：名字越长字越小（Hud.SealFontSize） */
function sealFontPt(size: number, text: string): number {
  const n = Array.from(text).length
  return Math.max(6, Math.min(Math.floor(size * 0.13), Math.floor(size * 0.6 / Math.max(1, n))))
}

interface Seal {
  root: HTMLDivElement
  top: HTMLSpanElement
  mid: HTMLSpanElement
  bottom: HTMLSpanElement
  size: number
}

/** 圆形公章：红圈 + 上方单位名 + 中间五角星 + 下方章名（Hud.MakeSeal） */
function makeSeal(size: number, col: string, top: string, mid: string, bottom: string, parent: HTMLElement): Seal {
  const root = div('seal', parent)
  root.style.width = size + 'px'
  root.style.height = size + 'px'
  const t = span('seal-top', root, top)
  const m = span('', root, mid)
  const b = span('', root, bottom)
  const s: Seal = { root, top: t, mid: m, bottom: b, size }
  m.style.fontSize = pt(Math.floor(size * 0.26))
  b.style.fontSize = pt(Math.floor(size * 0.105))
  setSealName(s, top)
  tintSeal(s, col)
  return s
}

function setSealName(s: Seal, text: string) {
  setText(s.top, text)
  s.top.style.fontSize = pt(sealFontPt(s.size, text))
}

function tintSeal(s: Seal, col: string) {
  s.root.style.borderColor = col
  s.root.style.color = col
}

interface StampSlot {
  slot: HTMLDivElement
  seal: Seal
  tool: HTMLDivElement
  hint: HTMLSpanElement
  size: number
}

/** 盖章位：淡圈 + 「盖章处」 + 隐藏的章印 + 隐藏的印章（木柄 + 红色印面） */
function makeStampSlot(size: number, top: string, mid: string, bottom: string, parent: HTMLElement): StampSlot {
  const slot = div('stamp-slot', parent)
  slot.style.width = size + 'px'
  slot.style.height = size + 'px'
  const hint = span('stamp-hint', slot, '盖章处')
  const seal = makeSeal(size, SEAL, top, mid, bottom, slot)
  seal.root.classList.add('stamp-seal')
  const toolW = 86, toolH = 84
  const tool = div('stamp-tool', slot)
  tool.style.left = (size - toolW) / 2 + 'px'
  tool.style.top = (size / 2 + 11 - toolH) + 'px'
  const part = (w: number, h: number, bg: string, r = 0) => {
    const p = div('', tool)
    p.style.cssText = `width:${w}px;height:${h}px;background:${bg};border-radius:${r}px;flex-shrink:0;`
  }
  part(34, 28, WOOD, 14)
  part(16, 26, WOOD_D)
  part(60, 8, WOOD_D, 3)
  part(toolW, 22, RUBBER, 4)
  return { slot, seal, tool, hint, size }
}

function resetStamp(s: StampSlot) {
  s.tool.style.opacity = '0'
  s.tool.style.transform = `translateY(${-STAMP_RISE}px) rotate(-8deg)`
  s.seal.root.style.opacity = '0'
  s.seal.root.style.transform = 'rotate(-12deg) scale(1)'
  show(s.hint, true)
}

/** 盖章动画的一帧；返回本帧是否刚好落章（Hud.lua animStamp） */
function animStamp(s: StampSlot, t: number, prevT: number, paper: HTMLElement | null): boolean {
  if (t < 0) return false
  const hit = prevT < STAMP_FALL && t >= STAMP_FALL
  const tool = (op: number, ty: number, sc: number) => {
    s.tool.style.opacity = op.toFixed(3)
    s.tool.style.transform = `translateY(${ty.toFixed(1)}px) rotate(-8deg) scale(${sc.toFixed(3)})`
  }
  if (t < STAMP_FALL) {
    const k = t / STAMP_FALL
    const p = k * k
    tool(Math.min(1, k * 3), -STAMP_RISE * (1 - p), 1.35 - 0.35 * p)
  } else if (t < STAMP_FALL + STAMP_HOLD) {
    const k = (t - STAMP_FALL) / STAMP_HOLD
    tool(1, 3 * (1 - k), 0.93 + 0.07 * k)
  } else if (t < STAMP_FALL + STAMP_HOLD + STAMP_LIFT) {
    const k = (t - STAMP_FALL - STAMP_HOLD) / STAMP_LIFT
    const e = 1 - (1 - k) * (1 - k)
    tool(1 - e, -STAMP_RISE * 0.8 * e, 1 + 0.2 * e)
  } else if (prevT < STAMP_FALL + STAMP_HOLD + STAMP_LIFT) {
    s.tool.style.opacity = '0'
  }
  if (t >= STAMP_FALL) {
    const u = t - STAMP_FALL
    if (prevT < STAMP_FALL) show(s.hint, false)
    if (u < 0.14) {
      s.seal.root.style.opacity = '1'
      s.seal.root.style.transform = `rotate(-12deg) scale(${(1.12 - 0.12 * (u / 0.14)).toFixed(3)})`
    } else if (prevT - STAMP_FALL < 0.14) {
      s.seal.root.style.opacity = '1'
      s.seal.root.style.transform = 'rotate(-12deg) scale(1)'
    }
    if (paper) {
      if (u < 0.22) {
        const amp = 5 * (1 - u / 0.22)
        paper.style.transform = `translate(${(amp * Math.sin(u * 80)).toFixed(2)}px,${(amp * 0.6 * Math.cos(u * 61)).toFixed(2)}px)`
      } else if (prevT - STAMP_FALL < 0.22) {
        paper.style.transform = ''
      }
    }
  }
  return hit
}

function rule(parent: HTMLElement) {
  const r = div('p-rule', parent)
  div('', r)
  div('', r)
}

function section(title: string, parent: HTMLElement): HTMLDivElement {
  const c = div('col gy2', parent)
  div('p-sec-t', c, title)
  return c
}

/** 合同书第四条：特别约定（Hud.lua specialClause） */
function specialClause(d: BriefView): string {
  let s: string | null = null
  if (d.level) {
    if (d.special === 'sequence') {
      s = '分段起爆：本单持有爆破许可。按 G（手机点顶栏「编组」）给炸药分组，点火后组号小的先炸、一组炸一段；顺序要和规定一致（错了少一星，不算违约）。'
    } else if (d.special === 'bridge') {
      s = '连廊、桥面靠两头的楼撑着：拆掉一头它会跟着塌，别站在下面。液压剪剪钢梁、连廊最快。'
    } else if (d.special === 'topple') {
      s = `定向倒塌：砍断支撑，让它倒进黄色落区（落进去六成以上才算）；保留建筑零损伤才能拿满三星，碰坏每格扣 ${d.penalty || 0} 金币。`
    } else if (d.special === 'precision') {
      s = `保留建筑（不在拆除范围的楼）必须完好：每碰坏 1 格从价款里扣 ${d.penalty || 0} 金币，零损伤才能拿满三星。`
    } else if (d.special === 'blast') {
      s = '本单持有爆破许可：在承重柱上贴炸药，退到安全距离后一键引爆。'
    } else if (d.special === 'night') {
      s = '夜班拆除：天黑视线暗，注意脚下与头顶落石，必须在工期内完成。'
    }
    if (s && d.mainTarget) {
      s += `\n分项验收：主楼拆除率 ≥ ${pct(d.mainTarget)}%，全场 ≥ ${pct(d.target)}% 才算达标。`
    } else if (d.mainTarget) {
      s = `分项验收：主楼拆除率 ≥ ${pct(d.mainTarget)}%，全场 ≥ ${pct(d.target)}% 才算达标。本单没有爆破许可，不准用炸药。`
    }
    if (s) return s
  }
  switch (d.special) {
    case 'tutorial':
      return '新手第一单：砸墙、收碎渣、去粉碎机卖钱，拆到达标线就能收工。不熟悉操作可以先回首页点「新手教程」练一遍。'
    case 'training':
      // 233 版：不支持激励视频时不提广告（训练场的按钮照样免费领）
      return d.noAds ? '练习单：钱不够训练场补；不计星、不记成绩。' : '练习单：钱不够训练场补，广告免费领；不计星、不记成绩。'
    case 'precision':
      return `两边居民楼必须保留：每碰坏 1 格从合同价款里扣 ${d.penalty || 0} 金币，零损伤才能拿满三星。从顶层往下拆，别让楼整栋塌到邻居身上。`
    case 'topple':
      return `定向倒塌：水塔要倒进马路上的黄色区域，两边保留建筑零损伤才能拿满三星；碰坏保留建筑每格扣 ${d.penalty || 0} 金币。`
    case 'blast':
      return '本单持有爆破许可：可以在红叉处贴炸药，退到安全距离后一键引爆。'
  }
  return '本单没有爆破许可，不准用炸药。楼下几层压着上面，是承重层，越往下越难砸——进楼走楼梯，从上往下拆。'
}

/** 推荐工具（Hud.RecommendText） */
function recommendText(d: BriefView): string {
  let s = `开工带「${d.entryName}」`
  if (d.mainName) {
    s += `；本段主力「${d.mainName}」${d.mainIsReq ? '（这单的硬骨头靠它：不用开工前买，单内卖渣攒钱买）' : '（单内卖渣攒钱买）'}`
  }
  if (d.otherNames.length > 0) s += '；另有 ' + d.otherNames.join('、')
  return s + '。'
}

// ============================================================================ 合同书
export class BriefLayer {
  readonly layer: HTMLDivElement
  private readonly paper: HTMLDivElement
  private readonly chapter: HTMLDivElement
  private readonly no: HTMLDivElement
  private readonly kv: Record<string, HTMLDivElement> = {}
  private readonly desc: HTMLDivElement
  private readonly chips: HTMLDivElement
  private readonly toolNote: HTMLDivElement
  private readonly bonus: HTMLDivElement
  private readonly special: HTMLDivElement
  private readonly breach: HTMLDivElement
  private readonly clientSeal: Seal
  private readonly stamp: StampSlot
  private readonly party: HTMLDivElement
  private readonly summary: HTMLDivElement
  private readonly done: HTMLDivElement
  private readonly supplyNote: HTMLDivElement
  private readonly supply: AdBtn
  private readonly stampBtn: Btn
  private readonly backBtn: Btn
  private readonly scroll: HTMLDivElement
  private seq = -1
  private stampT = -1
  private supplyDone = false
  freeze = false

  constructor(parent: HTMLElement, private readonly cb: UiCallbacks) {
    this.layer = div('layer overlay', parent)
    this.layer.style.background = 'rgba(0,0,0,0.59)'
    this.layer.dataset.popup = 'brief'
    const safe = div('safe center', this.layer)
    this.paper = div('paper', safe)
    this.paper.id = 'brief_paper'

    // ---- 左栏
    const left = div('col gy6 grow', this.paper)
    const head = div('row nosh', left)
    head.style.alignItems = 'flex-end'
    const hc = div('col gy1', head)
    div('p-h1', hc, '拆除工程承包合同')
    this.chapter = div('p-dim', hc)
    this.chapter.style.fontSize = pt(12)
    div('spacer', head)
    this.no = div('p-dim', head)
    this.no.style.fontSize = pt(12)
    rule(left)
    this.scroll = div('scroll grow', left)
    const body = div('col gy7', this.scroll)
    body.style.paddingRight = '8px'
    const kvs = div('row wrap', body)
    kvs.style.alignItems = 'flex-start'
    const kv = (key: string, label: string) => {
      const r = div('p-kv row', kvs)
      div('p-k', r, label)
      this.kv[key] = div('p-v', r)
    }
    kv('client', '甲方'); kv('party', '乙方')
    kv('name', '工程名称'); kv('address', '工程地点')
    kv('scale', '工程规模'); kv('time', '工期')
    kv('pay', '合同价款'); kv('target', '验收标准')
    this.desc = div('p-txt', section('第一条　工程内容', body))
    const tools = div('col gy4', section('第二条　本单工具', body))
    this.chips = div('p-chips', tools)
    this.toolNote = div('p-txt p-dim', tools)
    this.toolNote.style.fontSize = pt(12)
    this.bonus = div('p-txt', section('第三条　奖励条款', body))
    this.special = div('p-txt', section('第四条　特别约定', body))
    this.breach = div('p-txt p-dim', section('第五条　违约责任', body))
    this.breach.style.fontSize = pt(12)

    div('p-div', this.paper)

    // ---- 右栏
    const right = div('col gy7 nosh', this.paper)
    right.style.width = '214px'
    const seals = div('row', right)
    seals.style.justifyContent = 'space-between'
    const c1 = div('col gy4', seals)
    c1.style.alignItems = 'center'
    div('p-small', c1, '甲方（盖章）')
    this.clientSeal = makeSeal(80, SEAL, '城东街道办', '★', '合同专用章', c1)
    const c2 = div('col gy4', seals)
    c2.style.alignItems = 'center'
    div('p-small', c2, '乙方（盖章）')
    this.stamp = makeStampSlot(80, COMPANY_SEAL, '★', '合同专用章', c2)
    this.party = div('p-txt', right)
    this.party.style.cssText += `font-size:${pt(12)};text-align:center;`
    this.summary = div('p-sum', right)
    this.done = div('b', right, '合同生效，开工！')
    this.done.style.cssText = `font-size:${pt(15)};color:#b4241e;text-align:center;opacity:0;`
    div('spacer', right)
    this.supplyNote = div('b', right)
    this.supplyNote.style.cssText = `font-size:${pt(11)};color:${INK};text-align:center;white-space:pre-line;`
    show(this.supplyNote, false)
    this.supply = adButton('开工补给', 'sm', () => { if (!this.supplyDone) this.cb.onBriefSupply() }, right)
    this.supply.root.id = 'brief_supply'
    show(this.supply.root, false)
    this.stampBtn = button('盖章接单', 'primary', 'lg', () => this.press(), right)
    this.stampBtn.root.id = 'brief_stamp'
    this.backBtn = button('再想想', 'secondary', 'sm', () => this.back(), right)
    this.backBtn.root.id = 'brief_back'
  }

  /** 点「盖章接单」：印章落下 → 章印 → 停一下 → 开工 */
  press() {
    if (this.stampT >= 0) return
    this.stampT = 0
    this.stampBtn.setDisabled(true)
    this.stampBtn.setText('盖章中…')
    this.backBtn.setDisabled(true)
    animStamp(this.stamp, 0, -1, this.paper)
  }

  private back() {
    if (this.stampT >= 0) return
    this.cb.onBriefBack()
  }

  get stamping(): boolean {
    return this.stampT >= 0
  }

  /** 截图用：把盖章动画定格在 t 秒（Hud.DebugStampPose） */
  pose(t: number) {
    this.freeze = true
    this.stampT = t
    animStamp(this.stamp, t, -1, this.paper)
    this.done.style.opacity = t >= STAMP_FALL + STAMP_HOLD ? String(Math.min(1, (t - STAMP_FALL - STAMP_HOLD) / 0.2)) : '0'
  }

  private fill(d: BriefView) {
    setText(this.chapter, `${d.chapterName} · 第 ${d.index} 单`)
    setText(this.no, `合同编号 CL-${String(d.index).padStart(3, '0')}`)
    const company = d.company || COMPANY
    setText(this.kv.client, d.client)
    setText(this.kv.party, company)
    setText(this.kv.name, d.name)
    setText(this.kv.address, d.address || '—')
    setText(this.kv.scale, d.area && d.area > 1 ? `片区 · ${d.area} 栋楼` : '单栋')
    setText(this.kv.time, durText(d.time))
    setText(this.kv.pay, fmt(d.pay) + ' 金币')
    setText(this.kv.target, `工期内拆除率 ≥ ${pct(d.target)}%`)
    setText(this.desc, `${d.desc}\n推荐工具：${recommendText(d)}\n耗材自理：电费、油费、炸药从本单资金扣，付不起这一下就白挥（手工工具不花钱）。`)
    // 本单工具
    this.chips.innerHTML = ''
    for (const t of d.tools) {
      const chip = div('p-chip row', this.chips)
      img(toolIcon(t.id), 26, chip)
      const col = div('col grow', chip)
      div('p-chip-n ell', col, t.name || SHORT_TOOL[t.id] || t.id)
      const p = div('p-chip-p ell', col, t.entry ? '开工在手' : t.perPack ? '每包 ' + fmt(t.price || 0) : fmt(t.price || 0))
      if (t.entry) p.style.color = '#287828'
    }
    setText(this.toolNote, `每单一局：本单 ${d.tools.length} 件，开工只带「${d.entryName}」和备用金 ${fmt(d.startBudget)}；其余在单内卖渣挣钱，去工具棚买、升级。收工后资金、工具、等级全部清零。`)
    let extra = ''
    if (d.special === 'precision') extra = '、保留建筑零损伤'
    else if (d.special === 'topple') extra = '、倒进黄色区域且零损伤'
    let bonus = `★　按期达标即验收合格，付合同价款。\n★★　清运率再做到 ${pct(d.clearTarget)}% 以上，奖金 +${fmt(d.bonus2)}。\n★★★　再提前收工（剩余工期 ≥ ${pct(d.timeStar)}%${extra}），奖金 +${fmt(d.bonus3)}。`
    if (d.replayPay !== undefined && d.replayPay !== null) {
      bonus = `再承包：这单以前验收过，合同价款按 ${pct(d.replayPay)}% 结算（${fmt(Math.floor(d.pay * d.replayPay + 0.5))} 金币），星级奖金只发以前没拿到的星；碎渣照常卖。\n` + bonus
    }
    setText(this.bonus, bonus)
    setText(this.special, specialClause(d))
    setText(this.breach, '工期到了拆除率没达标算违约：合同价款一分不给，碎渣钱照拿。可以随时回合同板改接别的单（本单作废，本单资金和工具清零）。')
    setSealName(this.clientSeal, d.client)
    setText(this.summary, `开工备用金 ${fmt(d.startBudget)}`)
    setText(this.party, `${company}\n资质 ${d.rank} · 总星 ${d.totalStars}`)
  }

  update(d: BriefView, dt: number) {
    if (d.seq !== this.seq) {
      this.seq = d.seq
      this.fill(d)
      this.stampT = -1
      this.freeze = false
      resetStamp(this.stamp)
      this.paper.style.transform = ''
      this.done.style.opacity = '0'
      this.stampBtn.setDisabled(false)
      this.stampBtn.setText('盖章接单')
      this.backBtn.setDisabled(false)
      this.scroll.scrollTop = 0
    }
    // 开工补给（广告 start_supply）+ 今日首单补给说明
    const daily = d.daily || 0
    show(this.supplyNote, daily > 0)
    if (daily > 0) setText(this.supplyNote, `今日首单补给 +${fmt(daily)}，开工到账`)
    const sp = d.supply
    show(this.supply.root, !!sp)
    if (sp) {
      this.supply.setText(sp.text || '开工补给')
      this.supply.setCount(sp.remain, sp.total)
      this.supply.setDisabled(!!sp.done)
      this.supply.setAdFree(!!sp.adFree)
      this.supplyDone = !!sp.done
    }
    // 盖章动画
    if (this.freeze || this.stampT < 0) return
    const prev = this.stampT
    this.stampT += dt
    if (animStamp(this.stamp, this.stampT, prev, this.paper)) this.cb.onStamp?.(true)
    if (this.stampT >= STAMP_FALL + STAMP_HOLD) {
      this.done.style.opacity = String(Math.min(1, (this.stampT - STAMP_FALL - STAMP_HOLD) / 0.2))
    }
    if (this.stampT >= STAMP_DONE) {
      this.stampT = -1
      this.cb.onBriefBegin()
    }
  }
}

// ============================================================================ 验收单
export class ResultLayer {
  readonly layer: HTMLDivElement
  private readonly paper: HTMLDivElement
  private readonly title: HTMLDivElement
  private readonly sub: HTMLDivElement
  private readonly stars: HTMLSpanElement[] = []
  private readonly body: HTMLDivElement
  private readonly ledger: HTMLDivElement
  private lines: HTMLDivElement[] = []
  private readonly stamp: StampSlot
  private readonly signer: HTMLDivElement
  private readonly btnBoard: Btn
  private readonly btnRecords: Btn
  private readonly btnRestart: Btn
  private readonly btnFree: Btn
  private readonly scroll: HTMLDivElement
  private seq = -1
  private extraCount = 0
  private t = 0
  private stampAt = 1
  private shown = 0
  private starShown = [false, false, false]
  private training = false
  private r: ResultView | null = null

  constructor(parent: HTMLElement, private readonly cb: UiCallbacks) {
    this.layer = div('layer overlay', parent)
    this.layer.style.background = 'rgba(0,0,0,0.59)'
    this.layer.dataset.popup = 'result'
    const safe = div('safe center', this.layer)
    this.paper = div('paper', safe)
    this.paper.id = 'result_paper'

    const left = div('col gy6 grow', this.paper)
    const hc = div('col gy1 nosh', left)
    this.title = div('p-h1', hc, '工程验收单')
    this.sub = div('p-dim', hc)
    this.sub.style.fontSize = pt(12)
    rule(left)
    this.scroll = div('scroll grow', left)
    const body = div('col gy6', this.scroll)
    body.style.paddingRight = '8px'
    const stars = div('stars row gx4', body)
    for (let i = 0; i < 3; i++) this.stars.push(span('star', stars, '★'))
    this.body = div('p-txt', body)
    const hr = div('', body)
    hr.style.cssText = `height:1px;background:${INK_FAINT};flex-shrink:0;`
    this.ledger = div('col gy3', body)

    div('p-div', this.paper)

    const right = div('col gy6 nosh', this.paper)
    right.style.width = '206px'
    const sc = div('col gy4', right)
    sc.style.alignItems = 'center'
    div('p-small', sc, '验收意见（盖章）')
    this.stamp = makeStampSlot(92, '工程验收', '★', '验收合格', sc)
    this.signer = div('p-txt', right)
    this.signer.style.cssText += `font-size:${pt(12)};text-align:center;`
    div('spacer', right)
    this.btnBoard = button('回合同板', 'primary', 'sm', () => (this.training ? this.cb.onTrainingNext() : this.cb.onResultBoard()), right)
    this.btnBoard.root.id = 'result_onBoard'
    const row = div('row gx6', right)
    this.btnRecords = button('本单成绩', 'secondary', 'sm', () => this.cb.onResultRecords(), row, 'grow')
    this.btnRecords.root.style.padding = '0 4px'
    this.btnRecords.root.id = 'result_onRank'
    const home = button('回首页', 'secondary', 'sm', () => this.cb.onResultHome(), row, 'grow')
    home.root.style.padding = '0 4px'
    home.root.id = 'result_onHome'
    this.btnRestart = button('再承包一次', 'secondary', 'sm', () => this.cb.onResultRestart(), right)
    this.btnRestart.root.id = 'result_onRestart'
    this.btnFree = button('继续自由拆', 'ghost', 'sm', () => this.cb.onResultFree(), right)
    this.btnFree.root.id = 'result_onFree'
  }

  private addLine(text: string, emph: boolean) {
    if (this.lines.length >= 10) return // 原版 Hud.lua 第 1108 行：验收单账目最多 10 行
    const l = div('ledger' + (emph ? ' emph' : ''), this.ledger, text)
    this.lines.push(l)
  }

  private fill(r: ResultView) {
    const mark = (ok: boolean) => (ok ? '【达成】' : '【未达】')
    const training = !!r.training
    this.training = training
    setText(this.sub, training
      ? `${r.name} · 练习单：不计星、不记成绩`
      : `合同编号 CL-${String(r.index).padStart(3, '0')} · ${r.name} · 甲方 ${r.client}`)
    this.btnBoard.setText(training ? '开始第 1 单' : '回合同板')
    this.btnRestart.setText(training ? '再练一遍' : '再承包一次')
    this.btnFree.setVisible(!training)
    this.btnRecords.setVisible(!training)
    if (r.met) {
      setText(this.title, '工程验收单 · 验收合格')
      this.title.style.color = INK
    } else {
      setText(this.title, r.reason === 'timeout' ? '工程验收单 · 工期到了没拆完' : '工程验收单 · 没达到拆除线')
      this.title.style.color = '#b0301e'
    }
    for (const s of this.stars) {
      s.style.color = STAR_OFF
      s.style.transform = ''
    }
    const demolishLine = training
      ? `【练习】 拆除率 ${pct(r.demolish)}%（练习单不设线）`
      : `${mark(r.met)} 拆除率 ${pct(r.demolish)}%（要求 ${pct(r.target)}%）`
    const tl = Math.floor(r.timeLeft)
    let special = ''
    if (r.special === 'precision') {
      special = `\n${r.specialOk ? '【达成】' : '【未达】'} 隔壁居民楼受损 ${r.protectedDamage || 0} 格（满星要求 0）`
    } else if (r.special === 'topple') {
      special = `\n${r.specialOk ? '【达成】' : '【未达】'} 水塔倒进黄色区域、两边保留建筑零损伤（受损 ${r.protectedDamage || 0} 格）`
    }
    setText(this.body, `${demolishLine}\n${mark(r.star2)} 清运率 ${pct(r.clear)}%（加一星要求 ${pct(r.clearTarget)}%）\n` +
      `${mark(r.star3)} 剩余工期 ${String(Math.floor(tl / 60)).padStart(2, '0')}:${String(tl % 60).padStart(2, '0')}（加一星要求 ≥ ${pct(r.timeStar)}%）` + special)
    // 账目：价款 / 奖金 / 碎渣 / 开箱现金 / 再承包；耗材 / 净赚 / 本单资金清零
    let ledger = ''
    const up = r.upkeep
    if (up && up.spent > 0) {
      const parts: string[] = []
      if (up.explosive > 0) parts.push('炸药 ' + fmt(up.explosive))
      if (up.fuel > 0) parts.push('油 ' + fmt(up.fuel))
      if (up.power > 0) parts.push('电 ' + fmt(up.power))
      ledger = `\n耗材 -${fmt(up.spent)}（${parts.join(' · ')}）`
    }
    if (r.net !== undefined && r.net !== null) {
      ledger += training ? `\n本单净赚 ${fmt(r.net)}（练习单不记成绩）` : `\n本单净赚 ${fmt(r.net)}（记进成绩）`
    }
    if (r.runLeft !== undefined && r.runLeft !== null) ledger += `\n本单资金余 ${fmt(r.runLeft)} · 收工清零`
    const debris = r.debris ?? r.earned
    const extraCash = r.earned - debris
    const cashLine = extraCash > 0 ? `\n开箱 / 道具现金 +${fmt(extraCash)}` : ''
    let head: string
    if (r.met) {
      const ded = r.deduct > 0 ? `（保留建筑受损扣 ${fmt(r.deduct)}）` : ''
      const replay = r.replay ? `\n再承包 · 价款 ${pct(r.replay.ratio)}%（原价款 ${fmt(r.replay.payFull)}）· 奖金只发新拿到的星` : ''
      head = `合同价款 +${fmt(r.pay)}${ded}\n星级奖金 +${fmt(r.bonus)}\n本单碎渣收入 ${fmt(debris)}${r.improved ? '　· 新纪录！' : ''}` + cashLine + replay
    } else {
      head = `违约：合同价款 0\n本单碎渣收入 ${fmt(debris)}（照拿）` + cashLine
    }
    this.ledger.innerHTML = ''
    this.lines = []
    for (const line of (head + ledger).split('\n')) {
      if (line) this.addLine(line, line.indexOf('净赚') >= 0)
    }
    this.extraCount = 0
    this.addExtra(r)
    setText(this.stamp.seal.mid, r.met ? '★' : '×')
    setText(this.stamp.seal.bottom, r.met ? '验收合格' : '不合格')
    setSealName(this.stamp.seal, r.client)
    tintSeal(this.stamp.seal, r.met ? SEAL : SEAL_GREY)
    setText(this.signer, '验收单位：' + r.client)
    resetStamp(this.stamp)
    this.paper.style.transform = ''
    this.t = 0
    this.shown = 0
    this.starShown = [false, false, false]
    this.stampAt = 0.45 + 0.42 * r.stars + 0.15
    this.scroll.scrollTop = 0
  }

  private addExtra(r: ResultView) {
    const ex = r.extraLines || []
    while (this.extraCount < ex.length) {
      const ln = ex[this.extraCount++]
      this.addLine(ln.text, !!ln.emph)
    }
  }

  update(r: ResultView, dt: number) {
    if (r.seq !== this.seq) {
      this.seq = r.seq
      this.r = r
      this.fill(r)
    } else {
      this.r = r
      this.addExtra(r)
    }
    const prev = this.t
    this.t += dt
    // 数字逐行入账（0.35 秒起，每 0.22 秒一行）
    const want = Math.min(this.lines.length, Math.max(0, Math.floor((this.t - 0.35) / 0.22) + 1))
    while (this.shown < want) {
      const l = this.lines[this.shown++]
      l.classList.add('in')
      this.cb.onLedger?.(this.shown)
    }
    // 星星逐颗点亮（0.45 秒起，每 0.42 秒一颗，放大 1.6 倍弹回）
    for (let i = 0; i < 3; i++) {
      const at = 0.45 + i * 0.42
      const s = this.stars[i]
      if (!this.starShown[i] && r.stars >= i + 1 && this.t >= at) {
        this.starShown[i] = true
        s.style.color = STAR_ON
        this.cb.onStar?.(i + 1)
      }
      if (this.starShown[i] && this.t - at < 0.4) {
        const k = Math.min(1, (this.t - at) / 0.25)
        s.style.transform = `scale(${(1 + 0.6 * (1 - k) * (1 - k)).toFixed(3)})`
      } else if (this.starShown[i] && prev - at < 0.4) {
        s.style.transform = ''
      }
    }
    // 最后落章
    if (prev - this.stampAt < STAMP_DONE) {
      if (animStamp(this.stamp, this.t - this.stampAt, prev - this.stampAt, this.paper)) this.cb.onStamp?.(r.met)
    }
  }

  /** 截图用：直接跳到 t 秒（全部入账、星星亮完、章落下） */
  skipTo(t: number) {
    if (!this.r) return
    const step = 1 / 60
    while (this.t < t) this.update(this.r, step)
  }
}
