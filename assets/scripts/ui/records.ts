// 成绩 + 称号墙（233 版替代原版排行榜 RankPanel；数据由 records.ts 提供，本机保存）。
// 版式照原版排行榜：左边一列（总览两项 + 按章分组的每一单：最快 / 最赚），右边详情（总览：最高合同、累计、最近战绩；
// 某一单：最快完工、最赚、通关次数、最好星级、这单的最近战绩）。页签「称号墙」：图标 + 名字的称号牌，
// 解锁高亮、未解锁灰色，点开看条件和进度，可佩戴。
import {
  button, C, cls, div, esc, fmt, iconUrl, onTap, panel, pt, setHtml, setText, show, sigOf, signed, span, stampText, tabs, timeDs,
  type Panel, type Tabs,
} from './dom'
import type { RecordContractView, RecordRecentView, RecordsView, TitleView, UiCallbacks } from './view'

function iconHtml(icon: string, size: number): string {
  if (/\.png$/.test(icon) || icon.indexOf('/') >= 0) {
    return `<img src="${esc(iconUrl(icon))}" style="width:${size}px;height:${size}px;object-fit:contain;display:block;" alt="">`
  }
  return esc(icon)
}

function starsText(n: number): string {
  return '★'.repeat(Math.max(0, Math.min(3, n))) + '☆'.repeat(Math.max(0, 3 - n))
}

/** 稀有度的奖章描边（records.ts TitleRarity；docs/records-titles.md「界面按稀有度画边框」） */
const RARITY_COLOR: Record<string, string> = { common: C.textDim, rare: '#5aaeff', epic: '#c08cff', legend: C.orange }

/**
 * 爬塔无限模式第几圈（0 = 还在主线 1–120 层）：视图给的 loop（game/records.ts towerLoopOf，M5 起由逻辑层算）；
 * 旧视图没给时按 121 层起每圈 40 层兜底（界面层不 import game）
 */
function towerLoopOf(t: { best: number; loop?: number }): number {
  if (typeof t.loop === 'number') return t.loop
  return t.best > 120 ? Math.floor((t.best - 121) / 40) + 1 : 0
}

/** 最近战绩一条的纪录角标：两样都破了写「新纪录」，否则写破了哪样 */
function pbText(x: RecordRecentView): string | null {
  if (x.pbTime && x.pbNet) return '新纪录'
  if (x.pbTime) return '最快纪录'
  if (x.pbNet) return '最赚纪录'
  return null
}

export class RecordsPanel {
  readonly p: Panel
  private readonly tabs: Tabs
  private readonly equipChip: HTMLDivElement
  private readonly lbBtn: HTMLDivElement
  private readonly recBody: HTMLDivElement
  private readonly titleBody: HTMLDivElement
  // 成绩页
  private readonly listCol: HTMLDivElement
  private readonly listScroll: HTMLDivElement
  private readonly right: HTMLDivElement
  private items = new Map<string, HTMLDivElement>()
  private listSig = ''
  // 称号墙
  private readonly titleSum: HTMLDivElement
  private readonly cats: HTMLDivElement
  private readonly grid: HTMLDivElement
  private readonly gridScroll: HTMLDivElement
  private readonly detail: HTMLDivElement

  private v: RecordsView | null = null
  private openSeq = -1
  private tab: 'records' | 'titles' = 'records'
  private sel = '_top'
  private cat = 'all'
  private titleDetail: string | null = null
  private lastSig = ''

  constructor(parent: HTMLElement, private readonly cb: UiCallbacks) {
    this.p = panel({ name: 'records', title: '成绩', icon: 'ui_rank', width: '96%', maxWidth: 1000, height: '96%', maxHeight: 620, onClose: () => cb.onPopupClose('records') }, parent)
    this.equipChip = div('chip-rank ia')
    onTap(this.equipChip, () => this.openTitles())
    this.p.right.insertBefore(this.equipChip, this.p.close)
    // 233 排行榜（233DS 平台榜单页；最高合同 / 财富 / 爬塔最高层，≈ 原版首页「排行榜」）
    this.lbBtn = div('chip-rank ia b')
    this.lbBtn.id = 'records_leaderboard'
    this.lbBtn.textContent = '排行榜'
    onTap(this.lbBtn, () => this.cb.onOpenLeaderboard?.())
    this.p.right.insertBefore(this.lbBtn, this.equipChip)
    show(this.lbBtn, false)
    this.tabs = tabs([{ key: 'records', text: '我的成绩' }, { key: 'titles', text: '称号墙' }], k => {
      if (k === 'titles') this.openTitles()
      else this.showTab('records')
    }, { fontPt: 14, minWidth: 72 })
    this.p.right.insertBefore(this.tabs.root, this.p.close)

    // ---- 我的成绩
    this.recBody = div('row grow', this.p.body)
    this.recBody.style.cssText += 'padding:10px 12px 12px;align-items:stretch;'
    this.listScroll = div('scroll nosh', this.recBody)
    this.listScroll.style.width = '280px'
    this.listCol = div('col', this.listScroll)
    this.listCol.style.paddingRight = '6px'
    this.right = div('col grow', this.recBody)
    this.right.style.cssText += `margin-left:12px;padding:12px 14px;background:${C.panelDark};border:1.5px solid ${C.edge};border-radius:3px;`

    // ---- 称号墙
    this.titleBody = div('col grow', this.p.body)
    this.titleBody.style.cssText += 'padding:10px 12px 12px;'
    this.titleSum = div('row gx8 nosh', this.titleBody)
    this.cats = div('row nosh wrap', this.titleBody)
    this.cats.style.margin = '8px 0 4px'
    this.gridScroll = div('scroll grow', this.titleBody)
    this.gridScroll.style.marginTop = '4px'
    this.grid = div('t-grid', this.gridScroll)
    this.grid.style.paddingRight = '6px'
    this.detail = div('t-detail', this.p.card)
    show(this.detail, false)
    onTap(this.detail, () => {
      this.titleDetail = null
      this.lastSig = ''
    }, false)
    show(this.titleBody, false)
  }

  private showTab(t: 'records' | 'titles') {
    this.tab = t
    this.tabs.select(t)
    this.titleDetail = null
    this.lastSig = ''
  }

  private openTitles() {
    this.showTab('titles')
    if (this.v && this.v.titles.some(t => t.fresh)) this.cb.onTitlesSeen()
  }

  update(v: RecordsView) {
    this.v = v
    show(this.lbBtn, !!v.leaderboard)
    if (v.openSeq !== this.openSeq) {
      this.openSeq = v.openSeq
      this.sel = v.select || '_top'
      this.cat = 'all'
      this.titleDetail = null
      this.listScroll.scrollTop = 0
      this.gridScroll.scrollTop = 0
      if (v.tab === 'titles') this.openTitles()
      else this.showTab('records')
      this.lastSig = ''
    }
    const sig = sigOf(v) + '|' + this.tab + '|' + this.sel + '|' + this.cat + '|' + this.titleDetail
    if (sig === this.lastSig) return
    this.lastSig = sig

    const eq = v.equipped ? v.titles.find(t => t.id === v.equipped) : null
    setHtml(this.equipChip, eq
      ? `<span style="font-size:${pt(13)};color:${C.yellow};font-weight:700;">${iconHtml(eq.icon, 18)}「${esc(eq.name)}」</span>`
      : `<span style="font-size:${pt(12)};color:${C.textDim};">未佩戴称号 ›</span>`)
    this.tabs.setDot('titles', this.tab !== 'titles' && v.titles.some(t => t.fresh))
    show(this.recBody, this.tab === 'records')
    show(this.titleBody, this.tab === 'titles')
    if (this.tab === 'records') this.buildRecords(v)
    else this.buildTitles(v)
    this.buildDetail(v)
  }

  // -------------------------------------------------------------------------- 我的成绩
  private buildRecords(v: RecordsView) {
    const listSig = JSON.stringify([v.top, v.totals, v.tower, v.chapters])
    if (listSig !== this.listSig) {
      this.listSig = listSig
      this.listCol.innerHTML = ''
      this.items.clear()
      const board = (key: string, glyph: string, title: string, sub: string) => {
        const p = div('rec-board row', this.listCol)
        div('rec-glyph row', p, glyph)
        const c = div('col gy1 grow', p)
        const t = div('b', c, title)
        t.style.cssText += `font-size:${pt(15)};color:${C.yellow};`
        const s = div('ell', c, sub)
        s.style.fontSize = pt(11)
        onTap(p, () => {
          this.sel = key
          this.lastSig = ''
        })
        this.items.set(key, p)
      }
      board('_top', '高', '最高合同', v.top ? `第 ${v.top.index} 单 · ${v.top.name} · ${v.totalStars}★` : '还没验收合格过任何一单')
      board('_sum', '计', '累计战绩', `通关 ${fmt(v.totals.clears)} 次 · 净赚 ${signed(v.totals.net)}`)
      if (v.tower) {
        const b = v.tower.best, k = towerLoopOf(v.tower)
        board('_tower', '塔', '爬塔最高层', b <= 0 ? '还没打通过一层' : k > 0 ? `无限第 ${k} 圈 · 第 ${b} 层` : `无限爬塔 · 第 ${b} 层`)
      }
      for (const ch of v.chapters) {
        const h = div('rec-ch row', this.listCol)
        const bar = div('nosh', h)
        bar.style.cssText += `width:4px;height:15px;background:${C.yellow};border-radius:2px;`
        const t = span('b', h, ch.name)
        t.style.cssText += `font-size:${pt(13)};color:${C.yellow};`
        for (const c of ch.contracts) {
          const p = div('rec-item row' + (c.unlocked ? '' : ' lock'), this.listCol)
          div('rec-num row bv', p, String(c.index))
          const col = div('col gy1 grow', p)
          const n = div('b ell', col, c.name)
          n.style.fontSize = pt(14)
          const s = div('ell', col, this.subOf(c))
          s.style.cssText += `font-size:${pt(11)};color:${C.textDim};`
          onTap(p, () => {
            this.sel = c.id
            this.lastSig = ''
          })
          this.items.set(c.id, p)
        }
      }
    }
    for (const [k, el] of this.items) cls(el, 'on', k === this.sel)
    this.buildRight(v)
  }

  private subOf(c: RecordContractView): string {
    if (!c.unlocked && !c.clears) return '未解锁'
    if (!c.clears || !c.bestTime) return '还没验收合格过'
    let s = '最快 ' + timeDs(c.bestTime)
    if (c.bestNet !== undefined && c.bestNet !== null) s += ' · 最赚 ' + signed(c.bestNet)
    return s
  }

  private buildRight(v: RecordsView) {
    const r = this.right
    r.innerHTML = ''
    const head = div('row nosh', r)
    head.style.alignItems = 'baseline'
    const title = span('b', head)
    title.style.fontSize = pt(18)
    const sub = span('', head)
    sub.style.cssText += `margin-left:8px;font-size:${pt(12)};color:${C.textDim};`
    const desc = div('set-note nosh', r)
    desc.style.marginTop = '4px'
    const hz = div('nosh', r)
    hz.style.cssText += `height:4px;margin:6px 0 8px;background:repeating-linear-gradient(-45deg,${C.yellow} 0,${C.yellow} 5.6px,${C.black} 5.6px,${C.black} 11.3px);`
    const stats = div('row nosh', r)
    const stat = (label: string, value: string, col = C.yellow) => {
      const s = div('rec-stat col', stats)
      const l = div('', s, label)
      l.style.cssText += `font-size:${pt(11)};color:${C.textDim};`
      const vv = div('b ell', s, value)
      vv.style.cssText += `font-size:${pt(16)};color:${col};`
    }
    let recent: RecordRecentView[] = v.recent
    if (this.sel === '_tower' && v.tower) {
      // 233 版：爬塔最高层（原版 cl_tower 云排行榜换成本机成绩）
      setText(title, '爬塔最高层')
      setText(sub, '本机')
      setText(desc, '无限爬塔「拆遍全城」通关过的最高一层。爬塔金币、武器另算，不进合同成绩。')
      stat('最高层', v.tower.best > 0 ? `第 ${v.tower.best} 层` : '—')
      if (towerLoopOf(v.tower) > 0) stat('无限模式', `第 ${towerLoopOf(v.tower)} 圈`)
      stat('刷新时间', v.tower.at ? stampText(v.tower.at) : '—', C.text)
    } else if (this.sel === '_top' || this.sel === '_sum') {
      if (this.sel === '_top') {
        setText(title, '最高合同')
        setText(sub, '本机')
        setText(desc, '比谁拆得最远：验收合格的最高一单；资质看总星数。')
        stat('最高合同', v.top ? `第 ${v.top.index} 单` : '—')
        stat('合同名', v.top ? v.top.name : '—', C.text)
        stat('资质 · 总星', `${v.rank} · ${v.totalStars}★`)
      } else {
        setText(title, '累计战绩')
        setText(sub, '本机')
        setText(desc, '各单净赚累加：碎渣、开箱现金、价款、奖金，扣掉耗材（单内买工具、升级不扣）。')
        stat('验收合格', `${fmt(v.totals.clears)} 次`)
        stat('累计净赚', signed(v.totals.net))
        if (v.totals.cells !== undefined) stat('累计拆掉', `${fmt(v.totals.cells)} 格`, C.text)
        if (v.totals.days !== undefined) stat('来干活', `${fmt(v.totals.days)} 天`, C.text)
      }
    } else {
      let c: RecordContractView | undefined
      for (const ch of v.chapters) for (const x of ch.contracts) if (x.id === this.sel) c = x
      if (!c) {
        this.sel = '_top'
        this.buildRight(v)
        return
      }
      setText(title, `#${c.index} ${c.name}`)
      setText(sub, c.unlocked ? '' : '未解锁')
      setText(desc, '最快：开工到收工的用时（只算验收合格）；最赚：本单净赚最高的一次。')
      stat('最快完工', c.bestTime ? timeDs(c.bestTime) : '—')
      stat('最赚', c.bestNet !== undefined && c.bestNet !== null ? signed(c.bestNet) : '—')
      stat('通关次数', `${c.clears} 次`, C.text)
      stat('最好星级', starsText(c.stars), C.star)
      recent = v.recent.filter(x => x.id === c!.id)
    }
    if (this.sel === '_tower') {
      // 爬塔没有逐单战绩：不画「最近战绩」表
      div('grow', r)
      const tn = div('', r, '成绩和称号只保存在本机，清除游戏数据或更换设备后不会保留。')
      tn.style.cssText += `flex-shrink:0;text-align:center;color:${C.textMute};font-size:${pt(11)};padding-top:6px;`
      return
    }
    const rh = div('row nosh', r)
    rh.style.cssText += `margin:12px 0 6px;font-size:${pt(12)};color:${C.textDim};`
    span('nosh', rh, '最近战绩').style.cssText += `width:96px;color:${C.yellow};font-weight:700;font-size:${pt(13)};`
    span('grow', rh, '合同')
    span('nosh', rh, '星级').style.cssText += 'width:56px;text-align:center;'
    span('nosh', rh, '用时').style.cssText += 'width:64px;text-align:right;'
    span('nosh', rh, '净赚').style.cssText += 'width:84px;text-align:right;'
    const list = div('scroll grow col', r)
    if (!recent.length) {
      const e = div('', list, this.sel === '_top' || this.sel === '_sum' ? '还没有战绩，去合同板接第一单吧！' : '这单还没有战绩。')
      e.style.cssText += `text-align:center;color:${C.textDim};font-size:${pt(13)};padding:14px;`
    }
    for (const x of recent) {
      const pbt = pbText(x)
      const row = div('rec-row row' + (pbt ? ' pb' : ''), list)
      const at = span('nosh', row, stampText(x.at))
      at.style.cssText += `width:88px;font-size:${pt(11)};color:${C.textDim};`
      const n = span('grow ell', row, `#${x.index} ${x.name}`)
      n.style.fontSize = pt(13)
      if (x.replay) {
        const rp = span('tag', row, '再承包')
        rp.style.cssText += `color:${C.textDim};border-color:${C.edge};`
      }
      if (pbt) {
        const pb = span('tag', row, pbt)
        pb.style.cssText += `color:${C.yellow};border-color:${C.yellow};`
      }
      const st = span('nosh', row, x.met ? starsText(x.stars) : '违约')
      st.style.cssText += `width:56px;text-align:center;font-size:${pt(12)};color:${x.met ? C.star : C.bad};`
      const tm = span('nosh', row, timeDs(x.time))
      tm.style.cssText += `width:64px;text-align:right;font-size:${pt(13)};`
      const nt = span('b nosh', row, signed(x.net))
      nt.style.cssText += `width:84px;text-align:right;font-size:${pt(13)};color:${x.net >= 0 ? C.yellow : C.bad};`
    }
    const note = div('', r, '成绩和称号只保存在本机，清除游戏数据或更换设备后不会保留。')
    note.style.cssText += `flex-shrink:0;text-align:center;color:${C.textMute};font-size:${pt(11)};padding-top:6px;`
  }

  // -------------------------------------------------------------------------- 称号墙
  private buildTitles(v: RecordsView) {
    const got = v.titles.filter(t => t.unlocked).length
    setHtml(this.titleSum, `<span style="font-size:${pt(15)};font-weight:700;color:${C.text};">已解锁 ${got}/${v.titles.length}</span>` +
      `<span style="font-size:${pt(12)};color:${C.textDim};margin-left:10px;">点称号牌看解锁条件；解锁后可以佩戴，首页和成绩页会显示。</span>`)
    this.cats.innerHTML = ''
    const catBtn = (id: string, name: string) => {
      const all = id === 'all' ? v.titles : v.titles.filter(t => t.cat === id)
      const n = all.filter(t => t.unlocked).length
      const b = div('tab bv bvs' + (this.cat === id ? ' on' : ''), this.cats)
      b.style.cssText += `height:34px;min-width:56px;margin:0 6px 4px 0;font-size:${pt(12)};`
      span('tab-t', b, `${name} ${n}/${all.length}`)
      onTap(b, () => {
        this.cat = id
        this.lastSig = ''
        this.gridScroll.scrollTop = 0
      })
    }
    catBtn('all', '全部')
    for (const c of v.titleCats) catBtn(c.id, c.name)
    this.grid.innerHTML = ''
    for (const t of v.titles) {
      if (this.cat !== 'all' && t.cat !== this.cat) continue
      const secret = !!t.hidden && !t.unlocked
      const el = div('plaque row bv ' + (t.unlocked ? 'on' : 'off'), this.grid)
      el.id = 'title_' + t.id
      const medal = div('pq-medal', el)
      setHtml(medal, secret ? '？' : iconHtml(t.icon, 28))
      if (t.unlocked && t.rarity && RARITY_COLOR[t.rarity]) medal.style.borderColor = RARITY_COLOR[t.rarity]
      div('pq-name', el, secret ? '？？？' : t.name)
      if (v.equipped === t.id) span('pq-eq', el, '佩戴中')
      if (t.fresh) span('pq-new', el, 'NEW')
      onTap(el, () => {
        this.titleDetail = t.id
        this.lastSig = ''
      })
    }
  }

  private buildDetail(v: RecordsView) {
    const t: TitleView | undefined = this.titleDetail ? v.titles.find(x => x.id === this.titleDetail) : undefined
    show(this.detail, !!t && this.tab === 'titles')
    if (!t || this.tab !== 'titles') return
    this.detail.innerHTML = ''
    const secret = !!t.hidden && !t.unlocked
    const card = div('t-card' + (t.unlocked ? '' : ' off'), this.detail)
    card.addEventListener('click', e => e.stopPropagation())
    const hz = div('nosh', card)
    hz.style.cssText += `align-self:stretch;margin:0 -18px;height:6px;background:repeating-linear-gradient(-45deg,${C.yellow} 0,${C.yellow} 7px,${C.black} 7px,${C.black} 14px);`
    const medal = div('t-medal', card)
    setHtml(medal, secret ? '？' : iconHtml(t.icon, 46))
    const rc = t.rarity ? RARITY_COLOR[t.rarity] : undefined
    if (t.unlocked && rc) medal.style.borderColor = rc
    const name = div('b', card, `「${secret ? '？？？' : t.name}」`)
    name.style.cssText += `font-size:${pt(20)};color:${t.unlocked ? C.yellow : C.textDim};`
    const catName = v.titleCats.find(c => c.id === t.cat)?.name || ''
    const meta = div('', card)
    // 稀有度（隐藏称号没解锁前不透露）· 分类 · 解锁状态
    if (t.rarityName && !secret) span('b', meta, t.rarityName + ' · ').style.color = rc || C.textDim
    span('', meta, `${catName ? catName + ' · ' : ''}${t.unlocked ? '已解锁' : '未解锁'}`)
    meta.style.cssText += `font-size:${pt(11)};color:${C.textDim};`
    const desc = div('', card, secret ? (t.hint || '达成特殊条件后揭晓') : t.desc)
    desc.style.cssText += `font-size:${pt(14)};color:${C.text};line-height:1.5;white-space:pre-line;`
    if (t.unlocked) {
      if (t.at) {
        const at = div('', card, '解锁于 ' + stampText(t.at))
        at.style.cssText += `font-size:${pt(12)};color:${C.good};`
      }
    } else if (!secret) {
      const pr = t.progress
      if (pr && pr[1] > 1) {
        const track = div('pbar', card)
        track.style.cssText += 'width:70%;height:8px;'
        const f = div('pbar-f pb-yellow', track)
        f.style.width = `${Math.min(100, (pr[0] / pr[1]) * 100).toFixed(1)}%`
        const tx = div('', card, `当前进度 ${fmt(Math.min(pr[0], pr[1]))} / ${fmt(pr[1])}`)
        tx.style.cssText += `font-size:${pt(12)};color:${C.textDim};`
      } else {
        const tx = div('', card, '达成条件后自动解锁')
        tx.style.cssText += `font-size:${pt(12)};color:${C.textDim};`
      }
    }
    const row = div('row gx10', card)
    row.style.marginTop = '12px'
    if (t.unlocked) {
      const eq = v.equipped === t.id
      button(eq ? '取消佩戴' : '佩戴这个称号', eq ? 'secondary' : 'primary', 'sm', () => {
        this.cb.onEquipTitle(eq ? null : t.id)
        this.titleDetail = null
        this.lastSig = ''
      }, row)
    }
    button('关闭', 'ghost', 'sm', () => {
      this.titleDetail = null
      this.lastSig = ''
    }, row)
  }

  /** 截图 / 测试：直接打开某个称号的详情 */
  openTitle(id: string) {
    this.showTab('titles')
    this.titleDetail = id
    this.lastSig = ''
  }
}

