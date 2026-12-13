// 界面小工具：建元素、只在值变了时改 DOM、数字格式化，以及 Theme.lua 的统一组件（按钮、广告按钮、页签、
// 面板、金币牌、数值条、标签、红点、自绘图标、倒计时圈、确认框）的 DOM 版。
// 尺寸单位：「基准像素」（原版 UI 的单位）。整个界面放在一块按视口缩放的舞台上（DomUi.ts），这里的数字照原版 Lua 抄。
// 字号：原版 Label 的 fontSize 是 pt，引擎按 4/3 换成基准像素 —— 这里用 pt() 换。
import { resolveUiUrl, uiDocument } from './dom-env'
import type { UiColor } from './view'

const document = uiDocument

/** 原版字号（pt）→ 基准像素 */
export function pt(n: number): string {
  return `${Math.round(n * 400 / 3) / 100}px`
}

// ---------------------------------------------------------------------------- 色板（Theme.C）
export const C = {
  overlay: 'rgba(8,10,12,0.77)',
  panel: 'rgba(36,40,46,0.99)',
  panelDark: '#181b1f',
  card: '#32373e',
  cardHi: '#424851',
  cardLock: 'rgba(40,43,48,0.94)',
  edge: '#545b64',
  yellow: '#ffc41e',
  yellowHi: '#ffd65c',
  yellowDk: '#ce9200',
  orange: '#ff7a20',
  ink: '#1e1a14',
  text: '#f0ece2',
  textDim: '#b0b2b2',
  textMute: '#7e8286',
  good: '#78d660',
  bad: '#ee5642',
  ad: '#2ea856',
  star: '#ffc41e',
  starOff: '#60666e',
  black: '#121212',
  stroke: 'rgba(14,14,16,0.9)',
  // Hud.lua
  white: '#ffffff',
  gold: '#ffc41e',
  warn: '#ff7846',
  goodHud: '#8ce678',
}

/** UiColor 关键字 → CSS 颜色（Hud.WHITE / GOLD / WARN / GOOD） */
export function color(c: UiColor | undefined, def = C.white): string {
  if (!c) return def
  switch (c) {
    case 'white': return C.white
    case 'gold': return C.gold
    case 'warn': return C.warn
    case 'good': return C.goodHud
    case 'bad': return C.bad
    case 'orange': return C.orange
    default: return c
  }
}

// ---------------------------------------------------------------------------- 格式化
/** 千分位整数（Hud.Format） */
export function fmt(n: number): string {
  const v = Math.floor((n || 0) + 0.5)
  const neg = v < 0
  const s = String(neg ? -v : v).replace(/\B(?=(\d{3})+(?!\d))/g, ',')
  return neg ? '-' + s : s
}

/** 工具栏上的价格：≥1 万「1.3万」、≥1000「8.6千」（Hud.lua shortPrice） */
export function shortPriceBar(price: number): string {
  if (price >= 10000) {
    const w = price / 10000
    if (Math.abs(w - Math.floor(w)) < 0.05) return `${Math.floor(w + 0.5)}万`
    return `${w.toFixed(1)}万`
  } else if (price >= 1000) {
    const k = price / 1000
    if (Math.abs(k - Math.floor(k)) < 0.05) return `${Math.floor(k + 0.5)}千`
    return `${k.toFixed(1)}千`
  }
  return String(Math.floor(price + 0.5))
}

/** 工具棚里的价格：≥1 万「1.3万」，否则千分位（Shop.lua shortPrice） */
export function shortPrice(price: number): string {
  if (price >= 10000) {
    const w = price / 10000
    if (Math.abs(w - Math.floor(w)) < 0.05) return `${Math.floor(w + 0.5)}万`
    return `${w.toFixed(1)}万`
  }
  return fmt(price)
}

/** 「06:00」 */
export function mmss(secs: number): string {
  const s = Math.max(0, Math.ceil(secs))
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`
}

/** 「6:00」（CratePanel.FormatTime、道具倒计时） */
export function mss(secs: number): string {
  const s = Math.max(0, Math.ceil(secs))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

/** 「8 分 40 秒」「3 分钟」（Hud.FormatDuration） */
export function durText(secs: number): string {
  const m = Math.floor(secs / 60), s = Math.floor(secs % 60)
  return s === 0 ? `${m} 分钟` : `${m} 分 ${s} 秒`
}

/** 合同板的工期：「3 分钟」「8:40」（Board.lua shortTime） */
export function shortTime(secs: number): string {
  const m = Math.floor(secs / 60), s = Math.floor(secs % 60)
  return s === 0 ? `${m} 分钟` : `${m}:${String(s).padStart(2, '0')}`
}

/** 0..1 → 整数百分比 */
export function pct(v: number): number {
  return Math.floor((v || 0) * 100 + 0.5)
}

/** 「1:28.2」（排行榜 / 成绩的用时，0.1 秒） */
export function timeDs(secs: number): string {
  const ds = Math.floor(secs * 10 + 0.5)
  const m = Math.floor(ds / 600)
  const rest = (ds - m * 600) / 10
  return `${m}:${rest.toFixed(1).padStart(4, '0')}`
}

export function signed(n: number): string {
  return (n >= 0 ? '+' : '') + fmt(n)
}

/** 「12-11 17:30」 */
export function stampText(ms: number): string {
  const d = new Date(ms)
  const p = (x: number) => String(x).padStart(2, '0')
  return `${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`
}

/** 原版 SHORT_TOOL（工具栏、合同书上的短名） */
export const SHORT_TOOL: Record<string, string> = {
  fist: '手套', hammer: '羊角锤', crowbar: '撬棍', sledge: '大锤',
  drill: '电锤', jackhammer: '风镐', cutter: '切割机', excavator: '挖掘机',
  dynamite: '炸药', shears: '液压剪', longarm: '长臂机', ball: '铁球车',
  vac_basic: '吸渣机', vac_mid: '旋风炮', vac_pro: '黑洞炮',
  ad_pulse: '脉冲钻', ad_rocket: '火箭筒', ad_plasma: '蓝焰炮',
}

export function iconUrl(name: string): string {
  if (name.indexOf('/') >= 0) return resolveUiUrl(name)
  return resolveUiUrl(`./ui/${name}.png`)
}

export function toolIcon(id: string): string {
  return iconUrl(`tool_${id}`)
}

// ---------------------------------------------------------------------------- 建元素 + 缓存写入
type El = HTMLElement & { __t?: string; __v?: boolean; __s?: Record<string, string>; __c?: Record<string, boolean>; __h?: string }

export function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, parent?: HTMLElement | null, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag)
  if (cls) e.className = cls
  if (text !== undefined) e.textContent = text
  if (parent) parent.appendChild(e)
  return e
}

export function div(cls?: string, parent?: HTMLElement | null, text?: string): HTMLDivElement {
  return el('div', cls, parent, text)
}

export function span(cls?: string, parent?: HTMLElement | null, text?: string): HTMLSpanElement {
  return el('span', cls, parent, text)
}

/** 只在文字变了时改 */
export function setText(e: HTMLElement, s: string) {
  const x = e as El
  if (x.__t === s) return
  x.__t = s
  e.textContent = s
}

/** 只在 HTML 变了时改（只用于界面自己拼的、已转义的片段） */
export function setHtml(e: HTMLElement, s: string) {
  const x = e as El
  if (x.__h === s) return
  x.__h = s
  e.innerHTML = s
}

/** 显示 / 隐藏（display:none），只在变了时改 */
export function show(e: HTMLElement, on: boolean) {
  const x = e as El
  if (x.__v === on) return
  x.__v = on
  e.style.display = on ? '' : 'none'
}

export function isShown(e: HTMLElement): boolean {
  return (e as El).__v !== false && e.style.display !== 'none'
}

/** 改一项内联样式，只在变了时改 */
export function css(e: HTMLElement, prop: string, val: string) {
  const x = e as El
  const s = x.__s || (x.__s = {})
  if (s[prop] === val) return
  s[prop] = val
  e.style.setProperty(prop, val)
}

/** 开关一个 class，只在变了时改 */
export function cls(e: HTMLElement, name: string, on: boolean) {
  const x = e as El
  const c = x.__c || (x.__c = {})
  if (c[name] === on) return
  c[name] = on
  if (on) e.classList.add(name)
  else e.classList.remove(name)
}

export function esc(s: string): string {
  return String(s).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch] as string))
}

// ---------------------------------------------------------------------------- 点击
let clickSfx: (() => void) | null = null
export function setClickSfx(fn: (() => void) | null) {
  clickSfx = fn
}

/** 点一下：带点击音效；disabled（.dis）不响应 */
export function onTap(e: HTMLElement, fn: () => void, sfx = true) {
  e.classList.add('ia')
  e.addEventListener('click', ev => {
    ev.stopPropagation()
    if (e.classList.contains('dis')) return
    if (sfx && clickSfx) clickSfx()
    fn()
  })
}

// ---------------------------------------------------------------------------- 图标
/** 彩色贴图（工具图标、金币） */
export function img(src: string, size: number, parent?: HTMLElement | null, extra = ''): HTMLImageElement {
  const i = el('img', 'img ' + extra, parent)
  i.draggable = false
  i.alt = ''
  i.src = src
  i.style.width = size + 'px'
  i.style.height = size + 'px'
  return i
}

/** 单色图标（ui_*.png 是米色线稿，原版用 imageTint 上色）：CSS mask + 底色 */
export function tintIcon(name: string, size: number, col: string, parent?: HTMLElement | null): HTMLSpanElement {
  const s = span('tint', parent)
  const url = `url("${iconUrl(name)}")`
  s.style.width = size + 'px'
  s.style.height = size + 'px'
  s.style.setProperty('-webkit-mask-image', url)
  s.style.setProperty('mask-image', url)
  s.style.backgroundColor = col
  return s
}

const SVG_NS = 'http://www.w3.org/2000/svg'

/** 原版 Theme.Glyph：close / pause / tv / play / crate / lock（自绘 SVG） */
export function glyph(kind: 'close' | 'pause' | 'tv' | 'play' | 'crate' | 'lock' | 'home', size: number, col: string, parent?: HTMLElement | null, bg = C.panelDark): HTMLSpanElement {
  const s = span('glyph', parent)
  s.style.width = size + 'px'
  s.style.height = size + 'px'
  const scale = kind === 'tv' || kind === 'crate' ? 0.9 : 0.62
  const r = 50 * scale
  const c = 50
  let body = ''
  if (kind === 'close') {
    const w = Math.max(2.5 * 100 / size, r * 0.32)
    body = `<path d="M${c - r} ${c - r}L${c + r} ${c + r}M${c + r} ${c - r}L${c - r} ${c + r}" stroke="${col}" stroke-width="${w}" stroke-linecap="round"/>`
  } else if (kind === 'pause') {
    const w = r * 0.62
    body = `<rect x="${c - r * 0.85}" y="${c - r}" width="${w}" height="${r * 2}" rx="3" fill="${col}"/><rect x="${c + r * 0.85 - w}" y="${c - r}" width="${w}" height="${r * 2}" rx="3" fill="${col}"/>`
  } else if (kind === 'play') {
    body = `<path d="M${c - r * 0.7} ${c - r}L${c + r} ${c}L${c - r * 0.7} ${c + r}Z" fill="${col}"/>`
  } else if (kind === 'tv') {
    const w = r * 2.0, h = r * 1.5
    const x0 = c - w * 0.5, y0 = c - h * 0.5 + r * 0.18
    const t = r * 0.42
    body = `<path d="M${c - r * 0.45} ${y0 - r * 0.42}L${c} ${y0}L${c + r * 0.45} ${y0 - r * 0.42}" fill="none" stroke="${col}" stroke-width="${Math.max(3, r * 0.16)}" stroke-linecap="round"/>` +
      `<rect x="${x0}" y="${y0}" width="${w}" height="${h}" rx="${r * 0.25}" fill="none" stroke="${col}" stroke-width="${Math.max(3, r * 0.18)}"/>` +
      `<path d="M${c - t * 0.7} ${y0 + h * 0.5 - t}L${c + t * 0.95} ${y0 + h * 0.5}L${c - t * 0.7} ${y0 + h * 0.5 + t}Z" fill="${col}"/>`
  } else if (kind === 'crate') {
    const w = r * 2.0, h = r * 1.3
    const x0 = c - w * 0.5, y0 = c - h * 0.5 + r * 0.25
    body = `<path d="M${c - r * 0.45} ${y0}L${c - r * 0.45} ${y0 - r * 0.42}L${c + r * 0.45} ${y0 - r * 0.42}L${c + r * 0.45} ${y0}" fill="none" stroke="${col}" stroke-width="${Math.max(3, r * 0.16)}"/>` +
      `<rect x="${x0}" y="${y0}" width="${w}" height="${h}" rx="${r * 0.12}" fill="${col}"/>` +
      `<rect x="${x0}" y="${y0 + h * 0.34}" width="${w}" height="${Math.max(3, r * 0.1)}" fill="${bg}"/>` +
      `<rect x="${c - r * 0.16}" y="${y0 + h * 0.26}" width="${r * 0.32}" height="${r * 0.3}" fill="${bg}"/>`
  } else if (kind === 'home') {
    // 小房子（原版 bbb1d77 Theme GlyphIcon "home"）：屋顶三角 + 方形墙身 + 门洞
    const wb = r * 1.35
    body = `<path d="M${c - r * 1.05} ${c - r * 0.05}L${c} ${c - r}L${c + r * 1.05} ${c - r * 0.05}" fill="none" stroke="${col}" stroke-width="${Math.max(2 * 100 / size, r * 0.26)}" stroke-linecap="round" stroke-linejoin="round"/>` +
      `<rect x="${c - wb * 0.5}" y="${c - r * 0.15}" width="${wb}" height="${r * 1.1}" rx="1.5" fill="none" stroke="${col}" stroke-width="${Math.max(1.6 * 100 / size, r * 0.2)}"/>` +
      `<rect x="${c - r * 0.22}" y="${c + r * 0.38}" width="${r * 0.44}" height="${r * 0.57}" rx="1" fill="${col}"/>`
  } else if (kind === 'lock') {
    const w = r * 1.5, h = r * 1.1
    body = `<path d="M${c - r * 0.48} ${c - h * 0.15}A${r * 0.48} ${r * 0.48} 0 0 1 ${c + r * 0.48} ${c - h * 0.15}" fill="none" stroke="${col}" stroke-width="${Math.max(3, r * 0.2)}"/>` +
      `<rect x="${c - w * 0.5}" y="${c - h * 0.15}" width="${w}" height="${h}" rx="${r * 0.15}" fill="${col}"/>`
  }
  s.innerHTML = `<svg viewBox="0 0 100 100" width="100%" height="100%" xmlns="${SVG_NS}">${body}</svg>`
  return s
}

// ---------------------------------------------------------------------------- 小件
/** 黄黑警示条（Theme.HazardStripe）：stripe = 条宽，a / b 两色 */
export function hazard(h: number, stripe = 12, parent?: HTMLElement | null, a = C.yellow, b = C.black, width = '100%'): HTMLDivElement {
  const d = div('hazard', parent)
  const p = stripe * Math.SQRT1_2
  d.style.height = h + 'px'
  d.style.width = width
  d.style.background = `repeating-linear-gradient(-45deg, ${a} 0, ${a} ${p}px, ${b} ${p}px, ${b} ${2 * p}px)`
  return d
}

/** 红点（Theme.RedDot） */
export function redDot(parent: HTMLElement, visible = false): HTMLSpanElement {
  const d = span('reddot', parent)
  show(d, visible)
  return d
}

/** 描边小框标签（Theme.Tag） */
export function tag(text: string, col = C.orange, parent?: HTMLElement | null): HTMLSpanElement {
  const t = span('tag', parent, text)
  t.style.color = col
  t.style.borderColor = col
  t.style.backgroundColor = rgbaOf(col, 36 / 255)
  return t
}

export function rgbaOf(hex: string, a: number): string {
  const m = /^#([0-9a-f]{6})$/i.exec(hex)
  if (!m) return hex
  const n = parseInt(m[1], 16)
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`
}

/** 金币牌（Theme.CoinChip）：图标 + 黄字数字 */
export function coinChip(fontPt = 15, parent?: HTMLElement | null): { root: HTMLDivElement; label: HTMLSpanElement } {
  const root = div('coinchip', parent)
  img(iconUrl('icon_coin'), 24, root)
  const label = span('coinchip-t', root, '0')
  label.style.fontSize = pt(fontPt)
  return { root, label }
}

/** 进度条（UI.ProgressBar）：variant error 红 / success 绿 / warning 橙 / info 蓝 */
export function bar(w: number | string, h: number, variant: 'error' | 'success' | 'warning' | 'info' | 'yellow', parent?: HTMLElement | null) {
  const root = div('pbar', parent)
  root.style.width = typeof w === 'number' ? w + 'px' : w
  root.style.height = h + 'px'
  const fill = div('pbar-f pb-' + variant, root)
  return {
    root, fill,
    set(v: number) { css(fill, 'width', `${(Math.max(0, Math.min(1, v || 0)) * 100).toFixed(1)}%`) },
    variant(vv: string) {
      for (const k of ['error', 'success', 'warning', 'info', 'yellow']) cls(fill, 'pb-' + k, k === vv)
    },
  }
}

/** 数值条（Theme.StatBar）：名字 + 条 + 数字 */
export function statBar(name: string, col: string, w: number, parent: HTMLElement) {
  const root = div('statbar row', parent)
  span('sb-n', root, name)
  const track = div('sb-track', root)
  track.style.width = w + 'px'
  const fill = div('sb-fill', track)
  fill.style.background = col
  const val = span('sb-v', root)
  return {
    root,
    set(v: number, text: string) {
      css(fill, 'width', `${Math.round(w * Math.max(0, Math.min(1, v || 0)))}px`)
      setText(val, text)
    },
  }
}

/** 倒计时圈（Theme.RingTimer）：SVG，value 0..1（剩余比例），从 12 点顺时针 */
export function ring(size: number, thick: number, parent?: HTMLElement | null, fillCol = C.yellow, track = 'rgba(0,0,0,0.59)') {
  const s = span('ring', parent)
  s.style.width = size + 'px'
  s.style.height = size + 'px'
  const r = size / 2 - thick / 2
  const circ = 2 * Math.PI * r
  s.innerHTML = `<svg viewBox="0 0 ${size} ${size}" width="${size}" height="${size}" xmlns="${SVG_NS}">` +
    `<circle cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke="${track}" stroke-width="${thick}"/>` +
    `<circle class="ring-f" cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke="${fillCol}" stroke-width="${thick}" stroke-linecap="round" ` +
    `stroke-dasharray="${circ.toFixed(2)}" stroke-dashoffset="0" transform="rotate(-90 ${size / 2} ${size / 2})"/></svg>`
  const f = s.querySelector('.ring-f') as SVGCircleElement
  let lastV = -1, lastC = fillCol
  return {
    root: s,
    set(v: number, col?: string) {
      const q = Math.round(Math.max(0, Math.min(1, v)) * 200) / 200
      if (q !== lastV) {
        lastV = q
        f.setAttribute('stroke-dashoffset', (circ * (1 - q)).toFixed(2))
        f.setAttribute('opacity', q > 0.001 ? '1' : '0')
      }
      if (col && col !== lastC) {
        lastC = col
        f.setAttribute('stroke', col)
      }
    },
  }
}

// ---------------------------------------------------------------------------- 按钮（Theme.Button / Theme.AdButton）
export type BtnKind = 'primary' | 'secondary' | 'danger' | 'ad' | 'accent' | 'ghost'
export type BtnSize = 'lg' | 'md' | 'sm'

export interface Btn {
  root: HTMLDivElement
  label: HTMLSpanElement
  setText(t: string): void
  setKind(k: BtnKind): void
  setDisabled(b: boolean): void
  setVisible(b: boolean): void
}

/** 切角按钮：主 / 次 / 危险 / 广告 / 强调 / 幽灵；lg 56 / md 48 / sm 40 高 */
export function button(text: string, kind: BtnKind, size: BtnSize, onClick: () => void, parent?: HTMLElement | null, extra = ''): Btn {
  const root = div(`btn bv k-${kind} s-${size} ${extra}`, parent)
  const label = span('btn-t', root, text)
  onTap(root, onClick)
  let curKind = kind
  return {
    root, label,
    setText(t: string) { setText(label, t) },
    setKind(k: BtnKind) {
      if (k === curKind) return
      root.classList.remove('k-' + curKind)
      root.classList.add('k-' + k)
      curKind = k
    },
    setDisabled(b: boolean) { cls(root, 'dis', b) },
    setVisible(b: boolean) { show(root, b) },
  }
}

export interface AdBtn extends Btn {
  count: HTMLSpanElement
  tv: HTMLSpanElement
  setCount(remain?: number | null, total?: number | null): void
  /** 买了免广告卡：不画电视 */
  setAdFree(b: boolean): void
  /** 「视频加载中…」状态（原版 7dfc5a9 Theme.AdButton SetLoading：字换掉、底色更暗，请求结束自动恢复） */
  setLoading(on: boolean): void
}

/**
 * 广告按钮共用（原版 7dfc5a9 Theme.AdBusy / OnAdBusyTap / TickAdButtons）：busy() = 有激励视频请求在进行（DomUi 接到主循环的
 * AdService.isBusy，经 UiCallbacks.onAdBusyQuery）；busyTap() = 加载中再点时的提示
 */
const adShared = {
  busy: (): boolean => false,
  busyTap: null as null | (() => void),
  loading: new Set<AdBtn>(),
}
export function setAdBusyHooks(busy: () => boolean, busyTap: (() => void) | null) {
  adShared.busy = busy
  adShared.busyTap = busyTap
}
/** 每帧：请求结束了（看完 / 失败 / 超时 / 免广告卡），「视频加载中…」的按钮恢复原样 */
export function tickAdButtons() {
  if (adShared.loading.size === 0) return
  if (adShared.busy()) return
  for (const b of Array.from(adShared.loading)) b.setLoading(false)
}

/** 广告按钮：电视图标 + 文案 + 剩余次数角标；按下有反馈（变暗、缩一点），点了以后请求还在进行就变「视频加载中…」 */
export function adButton(text: string, size: BtnSize, onClick: () => void, parent?: HTMLElement | null, extra = ''): AdBtn {
  const root = div(`btn bv k-ad s-${size} adbtn ${extra}`, parent)
  const h = size === 'lg' ? 56 : size === 'sm' ? 40 : 48
  const tv = glyph('tv', h * 0.5, '#fff', root)
  const label = span('btn-t', root, text)
  const count = span('adcount', root)
  show(count, false)
  let curText = text, loading = false
  const api: AdBtn = {
    root, label, count, tv,
    setText(t: string) { curText = t; if (!loading) setText(label, t) },
    setKind() {},
    setDisabled(b: boolean) { cls(root, 'dis', b) },
    setVisible(b: boolean) { show(root, b) },
    setCount(remain?: number | null, total?: number | null) {
      if (remain === undefined || remain === null) { show(count, false); return }
      setText(count, total ? `${remain}/${total}` : String(remain))
      show(count, true)
    },
    setAdFree(b: boolean) { show(tv, !b) },
    setLoading(on: boolean) {
      if (loading === on) return
      loading = on
      setText(label, on ? '视频加载中…' : curText)
      cls(root, 'loading', on)
      if (on) adShared.loading.add(api)
      else adShared.loading.delete(api)
    },
  }
  onTap(root, () => {
    if (loading || adShared.busy()) {
      // 视频正在加载：再点给一句话，不再没反应
      if (adShared.busyTap) adShared.busyTap()
      return
    }
    onClick()
    // 宿主受理了、视频还没出来：按钮变「视频加载中…」，请求结束自动恢复（tickAdButtons）
    if (adShared.busy()) api.setLoading(true)
  })
  return api
}

// ---------------------------------------------------------------------------- 页签（Theme.Tabs）
export interface Tabs {
  root: HTMLDivElement
  tabs: Record<string, { box: HTMLDivElement; label: HTMLSpanElement; dot: HTMLSpanElement }>
  current: string | null
  select(key: string): void
  setDot(key: string, b: boolean): void
  setVisible(key: string, b: boolean): void
}

export function tabs(items: { key: string; text: string }[], onChange: (key: string) => void, o: { vertical?: boolean; width?: number; height?: number; fontPt?: number; minWidth?: number; gap?: number } = {}, parent?: HTMLElement | null): Tabs {
  const root = div(o.vertical ? 'tabs col' : 'tabs row', parent)
  const gap = o.gap ?? 6
  const api: Tabs = {
    root, tabs: {}, current: null,
    select(key: string) {
      api.current = key
      for (const k of Object.keys(api.tabs)) cls(api.tabs[k].box, 'on', k === key)
    },
    setDot(key: string, b: boolean) { if (api.tabs[key]) show(api.tabs[key].dot, b) },
    setVisible(key: string, b: boolean) { if (api.tabs[key]) show(api.tabs[key].box, b) },
  }
  items.forEach((it, i) => {
    const box = div('tab bv bvs', root)
    if (i > 0) box.style[o.vertical ? 'marginTop' : 'marginLeft'] = gap + 'px'
    box.style.height = (o.height ?? 44) + 'px'
    if (o.width) box.style.width = o.width + 'px'
    box.style.minWidth = (o.minWidth ?? 72) + 'px'
    if (o.vertical) box.style.justifyContent = 'flex-start'
    const label = span('tab-t', box, it.text)
    label.style.fontSize = pt(o.fontPt ?? 16)
    const dot = redDot(box)
    onTap(box, () => {
      api.select(it.key)
      onChange(it.key)
    })
    api.tabs[it.key] = { box, label, dot }
  })
  return api
}

// ---------------------------------------------------------------------------- 面板（Theme.Panel）
export interface Panel {
  layer: HTMLDivElement
  card: HTMLDivElement
  header: HTMLDivElement
  title: HTMLSpanElement
  right: HTMLDivElement
  body: HTMLDivElement
  close: HTMLDivElement
}

/**
 * 标准面板：全屏压暗层 + 安全区 + 深钢灰卡片（黄黑警示条标题栏 + 黄底切角标题牌 + 右侧附加件 + ✕）。
 * width / height：数字 = 基准像素，字符串 = CSS（「94%」）。
 */
export function panel(o: { name: string; title: string; icon?: string; width?: number | string; maxWidth?: number | string; height?: number | string; maxHeight?: number | string; onClose: () => void }, parent: HTMLElement): Panel {
  const layer = div('layer overlay', parent)
  layer.dataset.popup = o.name
  const safe = div('safe center', layer)
  safe.style.paddingTop = '8px'
  safe.style.paddingBottom = '8px'
  const card = div('pcard', safe)
  const len = (v: number | string | undefined) => (v === undefined ? '' : typeof v === 'number' ? v + 'px' : v)
  card.style.width = len(o.width ?? '94%')
  card.style.maxWidth = len(o.maxWidth ?? 1000)
  if (o.height !== undefined) card.style.height = len(o.height)
  if (o.maxHeight !== undefined) card.style.maxHeight = len(o.maxHeight)
  const header = div('phead', card)
  hazard(6, 10, header)
  const bar = div('phead-row row', header)
  const plate = div('pplate row', bar)
  if (o.icon) tintIcon(o.icon, 26, C.ink, plate).style.marginRight = '8px'
  const title = span('pplate-t', plate, o.title)
  const right = div('phead-right row', bar)
  const close = div('pclose bv bvs', right)
  glyph('close', 30, C.text, close)
  onTap(close, o.onClose)
  const body = div('pbody', card)
  return { layer, card, header, title, right, body, close }
}

/** 把附加件插在 ✕ 前面 */
export function headerRight(p: Panel, w: HTMLElement) {
  p.right.insertBefore(w, p.close)
}

/** 危险操作二次确认（Theme.Confirm），挂在面板卡片里 */
export function confirmBox(yesText: string, parent: HTMLElement) {
  const root = div('confirm', parent)
  show(root, false)
  const box = div('confirm-box', root)
  hazard(8, 10, box, C.orange)
  const msg = div('confirm-msg', box)
  const row = div('row center gx12', box)
  let onYes: (() => void) | null = null
  const api = {
    root,
    show(text: string, yes: () => void) {
      msg.textContent = text
      onYes = yes
      show(root, true)
    },
    hide() { show(root, false) },
    isOpen() { return isShown(root) },
  }
  button('取消', 'secondary', 'md', () => api.hide(), row)
  button(yesText, 'danger', 'md', () => {
    const f = onYes
    api.hide()
    if (f) f()
  }, row)
  return api
}

/** 签名：带 rev 用 rev，否则 JSON（只在面板开着时调用） */
export function sigOf(o: any): string {
  if (!o) return ''
  if (typeof o.rev === 'number') return 'r' + o.rev + '|' + (o.openSeq ?? '')
  try {
    return JSON.stringify(o)
  } catch {
    return String(Math.random())
  }
}

// ---------------------------------------------------------------------------- 滑条 / 开关
/** 滑条（UI.Slider）：拖动改值，按 step 取整 */
export function slider(min: number, max: number, step: number, onChange: (v: number) => void, parent: HTMLElement) {
  const root = div('slider', parent)
  const track = div('slider-track', root)
  void track
  const fill = div('slider-fill', root)
  const thumb = div('slider-thumb', root)
  let value = min, dragging = false
  const set = (v: number) => {
    value = Math.max(min, Math.min(max, v))
    const k = (value - min) / (max - min)
    css(fill, 'width', `${(k * 100).toFixed(2)}%`)
    css(thumb, 'left', `${(k * 100).toFixed(2)}%`)
  }
  const fromEvent = (e: PointerEvent) => {
    const r = root.getBoundingClientRect()
    const k = Math.max(0, Math.min(1, (e.clientX - r.left) / Math.max(1, r.width)))
    const v = Math.round((min + k * (max - min)) / step) * step
    const fixed = Math.round(v * 1000) / 1000
    if (fixed !== value) {
      set(fixed)
      onChange(fixed)
    }
  }
  root.addEventListener('pointerdown', e => {
    e.stopPropagation()
    if (root.classList.contains('dis')) return
    dragging = true
    try { root.setPointerCapture(e.pointerId) } catch {}
    fromEvent(e)
  })
  root.addEventListener('pointermove', e => { if (dragging) fromEvent(e) })
  const end = () => { dragging = false }
  root.addEventListener('pointerup', end)
  root.addEventListener('pointercancel', end)
  set(min)
  return {
    root,
    set(v: number) { if (!dragging) set(v) },
    get value() { return value },
    setDisabled(b: boolean) { cls(root, 'dis', b) },
  }
}

/** 开关（UI.Toggle） */
export function toggle(onChange: (v: boolean) => void, parent: HTMLElement) {
  const root = div('toggle', parent)
  let on = false
  onTap(root, () => {
    on = !on
    cls(root, 'on', on)
    onChange(on)
  })
  return {
    root,
    set(v: boolean) {
      on = v
      cls(root, 'on', v)
    },
  }
}
