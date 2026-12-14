// 手机横屏操作面板（≈ TouchPad.lua：暖棕圆盘 + 金边 + 图标 + 文字，画在一块全屏 canvas 上，压在界面下面）。
// 左手：摇杆（默认浮动：左下区域按哪儿哪儿就是摇杆中心）
// 右手拇指区：出手（按住连打，按住拖动还能转视角）、连续、跳、引爆（贴了炸药才出现）、技能（拿着带主动技能的武器才出现，
// 原版 2bf27d7：冷却中灰掉 + 金色进度圈 + 秒数）；换工具直接点底部工具栏
// （原版 4b7df89 去掉了右侧「切换」键；老存档里存的「切换」位置读出来直接不用）
// 其余区域拖动 = 转视角。自定义布局：拖动位置、调每个按键的大小和透明度（编辑条是 DOM，挂在界面舞台上）。
// 电脑上「在电脑上试手机按键」（forced）：鼠标左键就是一根手指（指针事件天然统一）。
// 坐标：设计单位，屏幕短边 = 1080（和原版一样，所以 ConsumeLook 的结果乘 Config.Player.touchSens × 灵敏度 就是度数）。
import { resolveUiUrl, uiDocument } from './dom-env'
import { button, div, setText, show, slider, span } from './dom'
import type { PadKey, PadLayout, PadSlot, PadView } from './view'

const S = 1.3
const DESIGN_SHORT = 1080

export const PAD_KEYS: PadKey[] = ['stick', 'hit', 'loop', 'blast', 'jump', 'skill']
export const PAD_NAMES: Record<PadKey, string> = { stick: '移动摇杆', hit: '出手键', loop: '连续', blast: '引爆', jump: '跳', skill: '技能' }
const BASE_R: Record<PadKey, number> = { stick: 150, hit: 132, loop: 66, blast: 80, jump: 78, skill: 76 }
const HIT_RING = 1.18
const SIZE_MIN = 0.6, SIZE_MAX = 1.6
const ALPHA_MIN = 0.3

/** 默认布局（TouchPad.lua DEFAULT） */
export const PAD_DEFAULT: PadLayout = {
  stick: { ax: 'l', ay: 'b', x: 255, y: 250, size: 1.0, alpha: 1.0 },
  hit: { ax: 'r', ay: 'b', x: 225, y: 215, size: 1.0, alpha: 1.0 },
  loop: { ax: 'r', ay: 'b', x: 172, y: 478, size: 1.0, alpha: 1.0 },
  blast: { ax: 'r', ay: 'b', x: 360, y: 505, size: 1.0, alpha: 1.0 },
  // 出手键左边（和出手键外圈不重叠）
  jump: { ax: 'r', ay: 'b', x: 455, y: 120, size: 1.0, alpha: 1.0 },
  // 通用主动技能键（带技能 / 大招的武器才显示；与出手 / 跳 / 连打 / 引爆均错开）
  skill: { ax: 'r', ay: 'b', x: 490, y: 350, size: 1.0, alpha: 1.0 },
}

/** 每种工具在出手键上的字 */
const VERB: Record<string, string> = {
  fist: '出拳', hammer: '砸', crowbar: '撬', sledge: '抡锤', drill: '钻',
  jackhammer: '凿', cutter: '切', excavator: '挖', dynamite: '贴炸药',
  tower_hammer: '巨锤', // 原版 2bf27d7 爬塔破城巨锤
}

type RGBA = [number, number, number, number]

function copySlot(s: PadSlot): PadSlot {
  return { ax: s.ax, ay: s.ay, x: s.x, y: s.y, size: s.size, alpha: s.alpha }
}

export function defaultPadLayout(): PadLayout {
  const t = {} as PadLayout
  for (const k of PAD_KEYS) t[k] = copySlot(PAD_DEFAULT[k])
  return t
}

/** 存档里的布局（缺的项补默认、夹住大小 / 透明度） */
export function sanitizePadLayout(l: Partial<PadLayout> | null | undefined): PadLayout {
  const out = {} as PadLayout
  for (const k of PAD_KEYS) {
    const s = l ? (l as any)[k] : null
    if (!s || (s.ax !== 'l' && s.ax !== 'r') || (s.ay !== 't' && s.ay !== 'b') || typeof s.x !== 'number' || typeof s.y !== 'number') {
      out[k] = copySlot(PAD_DEFAULT[k])
    } else {
      out[k] = {
        ax: s.ax, ay: s.ay, x: s.x, y: s.y,
        size: Math.min(SIZE_MAX, Math.max(SIZE_MIN, Number(s.size) || 1)),
        alpha: Math.min(1, Math.max(ALPHA_MIN, Number(s.alpha) || 1)),
      }
    }
  }
  return out
}

export class TouchPad {
  readonly canvas: HTMLCanvasElement
  private readonly ctx: CanvasRenderingContext2D
  private readonly images = new Map<string, HTMLImageElement>()
  /** 编辑条（DOM，挂在界面舞台上） */
  readonly editLayer: HTMLDivElement
  private readonly selName: HTMLDivElement
  private readonly sizeSlider: ReturnType<typeof slider>
  private readonly alphaSlider: ReturnType<typeof slider>
  private readonly sizeVal: HTMLSpanElement
  private readonly alphaVal: HTMLSpanElement

  private active = false
  private hidden = false
  private time = 0
  private W = 1920
  private H = 1080
  private unitPx = 1
  private dpr = 1
  private safe = { l: 0, t: 0, r: 0, b: 0 }

  // 触摸状态
  private move: { id: number; sx: number; sy: number; x: number; y: number; fixed: boolean } | null = null
  private btn: Partial<Record<PadKey, { id: number; x: number; y: number; ox: number; oy: number; dist: number }>> = {}
  private look = new Map<number, { x: number; y: number }>()
  private primaryLook: number | null = null
  private lookDX = 0
  private lookDY = 0
  private hitMinUntil = 0
  private hitOffX = 0
  private hitOffY = 0
  private loop = false
  private presses: Partial<Record<PadKey, boolean>> = {}

  // 游戏状态 / 布局
  private status: PadView = { active: false, tool: 'hammer', charge: 0, charging: false, blast: 0, floating: true }
  private layout: PadLayout = defaultPadLayout()
  private layoutSig = ''
  private editing = false
  private edit: PadLayout | null = null
  private sel: PadKey | null = null
  private drag: { id: number; key: PadKey; lx: number; ly: number } | null = null
  /** 刚点了保存 / 取消，等主循环把 pad.editing 置回 false（期间不重新进编辑） */
  private awaitEditOff = false

  constructor(stage: HTMLElement, private readonly onEditEnd: (saved: boolean, layout: PadLayout | null) => void) {
    this.canvas = uiDocument.createElement('canvas')
    this.canvas.className = 'cl-pad'
    this.ctx = this.canvas.getContext('2d')!
    for (const n of ['ui_loop', 'ui_jump', 'ui_look', 'icon_bomb']) this.image(n)
    const c = this.canvas
    c.addEventListener('pointerdown', e => {
      e.preventDefault()
      e.stopPropagation()
      try { c.setPointerCapture(e.pointerId) } catch {}
      this.pointerDown(e.pointerId, e.clientX, e.clientY)
    })
    c.addEventListener('pointermove', e => {
      e.preventDefault()
      this.pointerMove(e.pointerId, e.clientX, e.clientY)
    })
    const up = (e: PointerEvent) => this.pointerUp(e.pointerId)
    c.addEventListener('pointerup', up)
    c.addEventListener('pointercancel', up)
    c.addEventListener('lostpointercapture', up)
    c.addEventListener('contextmenu', e => e.preventDefault())

    // ---- 编辑条：顶部按钮条 + 选中按键的大小 / 透明度
    this.editLayer = div('layer', stage)
    const safe = div('safe', this.editLayer)
    const wrap = div('pad-edit', safe)
    const barRow = div('pad-bar row', wrap)
    const t = span('b', barRow, '自定义按键')
    t.style.cssText += `font-size:22.67px;color:#ffd678;`
    button('恢复默认', 'secondary', 'sm', () => this.resetEdit(), barRow)
    button('取消', 'secondary', 'sm', () => this.endEdit(false), barRow)
    button('保存', 'primary', 'sm', () => this.endEdit(true), barRow)
    const sel = div('pad-sel col', wrap)
    this.selName = div('', sel)
    this.selName.style.cssText += 'font-size:18.67px;color:#fff6e0;'
    const sr = div('row gx8', sel)
    span('', sr, '大小').style.cssText += 'font-size:17.33px;color:#fff6e0;'
    this.sizeSlider = slider(SIZE_MIN, SIZE_MAX, 0.05, v => {
      if (this.sel && this.edit) {
        this.edit[this.sel].size = v
        setText(this.sizeVal, pct(v))
      }
    }, sr)
    this.sizeSlider.root.style.flex = '0 0 170px'
    this.sizeVal = span('', sr)
    this.sizeVal.style.cssText += 'font-size:17.33px;color:#fff6e0;width:44px;'
    span('', sr, '透明度').style.cssText += 'font-size:17.33px;color:#fff6e0;margin-left:18px;'
    this.alphaSlider = slider(ALPHA_MIN, 1, 0.05, v => {
      if (this.sel && this.edit) {
        this.edit[this.sel].alpha = v
        setText(this.alphaVal, pct(v))
      }
    }, sr)
    this.alphaSlider.root.style.flex = '0 0 170px'
    this.alphaVal = span('', sr)
    this.alphaVal.style.cssText += 'font-size:17.33px;color:#fff6e0;width:44px;'
    show(this.editLayer, false)
  }

  // -------------------------------------------------------------------------- 度量
  /** 视口（CSS 像素）与安全区（CSS 像素） */
  setViewport(w: number, h: number, safe: { left: number; top: number; right: number; bottom: number }, dpr: number) {
    this.dpr = Math.max(1, Math.min(3, dpr || 1))
    this.unitPx = Math.max(1, Math.min(w, h)) / DESIGN_SHORT
    this.W = w / this.unitPx
    this.H = h / this.unitPx
    this.safe = { l: safe.left / this.unitPx, t: safe.top / this.unitPx, r: safe.right / this.unitPx, b: safe.bottom / this.unitPx }
    const pw = Math.round(w * this.dpr), ph = Math.round(h * this.dpr)
    if (this.canvas.width !== pw) this.canvas.width = pw
    if (this.canvas.height !== ph) this.canvas.height = ph
  }

  private lay(): PadLayout {
    return this.editing && this.edit ? this.edit : this.layout
  }

  /** 按键中心、半径、透明度（设计单位） */
  geom(key: PadKey): [number, number, number, number] {
    const L = this.lay()[key]
    const r = BASE_R[key] * L.size
    const reach = key === 'hit' ? r * HIT_RING : r
    let x = L.ax === 'l' ? this.safe.l + L.x : this.W - this.safe.r - L.x
    let y = L.ay === 't' ? this.safe.t + L.y : this.H - this.safe.b - L.y
    x = Math.min(this.W - this.safe.r - reach * 0.6, Math.max(this.safe.l + reach * 0.6, x))
    y = Math.min(this.H - this.safe.b - reach * 0.6, Math.max(this.safe.t + reach * 0.6, y))
    return [x, y, r, L.alpha]
  }

  /** 把屏幕上的中心点写回布局（按离哪边近决定贴哪条边） */
  private setCenter(s: PadSlot, cx: number, cy: number) {
    if (cx < this.W * 0.5) { s.ax = 'l'; s.x = cx - this.safe.l } else { s.ax = 'r'; s.x = this.W - this.safe.r - cx }
    if (cy < this.H * 0.5) { s.ay = 't'; s.y = cy - this.safe.t } else { s.ay = 'b'; s.y = this.H - this.safe.b - cy }
  }

  // -------------------------------------------------------------------------- 触摸
  private resetTouches() {
    this.move = null
    this.btn = {}
    this.look.clear()
    this.primaryLook = null
    this.lookDX = this.lookDY = 0
    this.hitOffX = this.hitOffY = 0
    this.hitMinUntil = 0
    this.drag = null
  }

  private liveButtons(): PadKey[] {
    const l: PadKey[] = ['hit', 'loop', 'jump']
    if (this.status.blast > 0) l.push('blast')
    if (this.status.skill) l.push('skill')
    return l
  }

  /** 先算按在哪个按键的圆里；都没按中，再看外圈放宽的触摸区，取离圆边最近的 */
  private pickButton(x: number, y: number): PadKey | null {
    let best: PadKey | null = null, bestNorm = Infinity
    for (const k of this.liveButtons()) {
      if (this.btn[k]) continue
      const [cx, cy, r] = this.geom(k)
      const vr = k === 'hit' ? r * HIT_RING : r
      const d = Math.hypot(x - cx, y - cy)
      if (d <= vr && d / vr < bestNorm) { best = k; bestNorm = d / vr }
    }
    if (best) return best
    let bestEdge = Infinity
    for (const k of this.liveButtons()) {
      if (this.btn[k]) continue
      const [cx, cy, r] = this.geom(k)
      const vr = k === 'hit' ? r * HIT_RING : r
      const d = Math.hypot(x - cx, y - cy)
      if (d <= vr * 1.18 && d - vr < bestEdge) { best = k; bestEdge = d - vr }
    }
    return best
  }

  private editDown(id: number, x: number, y: number) {
    let best: PadKey | null = null, bestD = Infinity
    for (const k of PAD_KEYS) {
      const [cx, cy, r] = this.geom(k)
      const reach = Math.max((k === 'hit' ? r * HIT_RING : r) * 1.15, 70)
      const d = Math.hypot(x - cx, y - cy)
      if (d <= reach && d / reach < bestD) { best = k; bestD = d / reach }
    }
    this.sel = best
    this.refreshEditPanel()
    if (best) this.drag = { id, key: best, lx: x, ly: y }
  }

  /** 指针按下（CSS 像素）；测试也可以直接调 */
  pointerDown(id: number, px: number, py: number) {
    if (!this.active || (this.hidden && !this.editing)) return
    const x = px / this.unitPx, y = py / this.unitPx
    if (this.editing) {
      this.editDown(id, x, y)
      return
    }
    const key = this.pickButton(x, y)
    if (key) {
      this.btn[key] = { id, x, y, ox: 0, oy: 0, dist: 0 }
      this.look.set(id, { x, y })
      if (this.primaryLook === null) this.primaryLook = id
      if (key === 'hit') this.hitMinUntil = this.time + 0.15
      else this.presses[key] = true
      return
    }
    // 摇杆：浮动模式在左下区域任意位置按下；固定模式要按在摇杆附近
    if (!this.move) {
      const [sx, sy, sr] = this.geom('stick')
      const floating = this.status.floating !== false
      if (floating && x < this.W * 0.42 && y > this.H * 0.25) {
        this.move = { id, sx: x, sy: y, x, y, fixed: false }
        return
      } else if (!floating && Math.hypot(x - sx, y - sy) <= sr * 1.35) {
        this.move = { id, sx, sy, x, y, fixed: true }
        return
      }
    }
    this.look.set(id, { x, y })
    if (this.primaryLook === null) this.primaryLook = id
  }

  pointerMove(id: number, px: number, py: number) {
    if (!this.active) return
    const x = px / this.unitPx, y = py / this.unitPx
    if (this.editing) {
      const d = this.drag
      if (!d || d.id !== id || !this.edit) return
      const [cx, cy] = this.geom(d.key)
      const nx = cx + (x - d.lx), ny = cy + (y - d.ly)
      d.lx = x
      d.ly = y
      this.setCenter(this.edit[d.key], nx, ny)
      return
    }
    if (this.move && this.move.id === id) {
      this.move.x = x
      this.move.y = y
      return
    }
    const maxTravel = 34 * S
    for (const k of Object.keys(this.btn) as PadKey[]) {
      const bt = this.btn[k]!
      if (bt.id !== id) continue
      const dx = x - bt.x, dy = y - bt.y
      let ox = bt.ox + dx, oy = bt.oy + dy
      const od = Math.hypot(ox, oy)
      if (od > maxTravel) { ox = ox / od * maxTravel; oy = oy / od * maxTravel }
      bt.ox = ox
      bt.oy = oy
      bt.dist += Math.hypot(dx, dy)
      bt.x = x
      bt.y = y
    }
    const lt = this.look.get(id)
    if (lt) {
      const dx = x - lt.x, dy = y - lt.y
      lt.x = x
      lt.y = y
      if (this.primaryLook === null) this.primaryLook = id
      if (this.primaryLook === id) {
        this.lookDX += dx
        this.lookDY += dy
      }
    }
  }

  pointerUp(id: number) {
    if (this.drag && this.drag.id === id) this.drag = null
    if (this.move && this.move.id === id) this.move = null
    for (const k of Object.keys(this.btn) as PadKey[]) {
      const bt = this.btn[k]!
      if (bt.id !== id) continue
      if (k === 'loop' && bt.dist < 14 * S) this.loop = !this.loop
      delete this.btn[k]
    }
    this.look.delete(id)
    if (this.primaryLook === id) {
      const it = this.look.keys().next()
      this.primaryLook = it.done ? null : it.value
    }
  }

  // -------------------------------------------------------------------------- 对外：每帧
  /** 主循环每帧：hidden = 有弹窗 / 首页（隐藏并松开所有手指） */
  update(dt: number, st: PadView, hidden: boolean) {
    this.status = st
    this.time += dt
    const lsig = JSON.stringify(st.layout || null)
    if (lsig !== this.layoutSig) {
      this.layoutSig = lsig
      this.layout = sanitizePadLayout(st.layout)
    }
    const want = !!st.active
    if (want !== this.active) {
      this.active = want
      if (!want) {
        this.resetTouches()
        this.loop = false
      }
    }
    if (!st.editing) this.awaitEditOff = false
    if (st.editing && !this.editing && this.active && !this.awaitEditOff) this.beginEdit()
    else if (!st.editing && this.editing) this.cancelEditSilently()
    if (hidden !== this.hidden) {
      this.hidden = hidden
      if (hidden) {
        this.resetTouches()
        this.loop = false
      }
    }
    const visible = this.active && (!this.hidden || this.editing)
    this.canvas.style.pointerEvents = visible ? 'auto' : 'none'
    show(this.editLayer, this.editing)
    // 出手键松手后回弹
    const hb = this.btn.hit
    if (hb) {
      this.hitOffX = hb.ox
      this.hitOffY = hb.oy
    } else {
      const k = Math.exp(-dt * 18)
      this.hitOffX *= k
      this.hitOffY *= k
    }
    this.render(visible)
  }

  /** 摇杆输出：x 向右、z 向前，长度 ≤ 1 */
  movement(): [number, number] {
    if (!this.move) return [0, 0]
    const R = this.geom('stick')[2]
    const mr = R * 0.64
    let dx = (this.move.x - this.move.sx) / mr, dy = (this.move.y - this.move.sy) / mr
    const m = Math.hypot(dx, dy)
    if (m < 0.12) return [0, 0]
    if (m > 1) { dx /= m; dy /= m }
    return [dx, -dy]
  }

  /** 出手键是否按着（轻点也至少算按住 0.15 秒） */
  hitHeld(): boolean {
    return !!this.btn.hit || this.time < this.hitMinUntil
  }

  get loopOn(): boolean {
    return this.loop
  }

  setLoop(on: boolean) {
    this.loop = on
  }

  /** 清空在按触摸与虚拟按键（≈ TouchPad.ResetInput，原版 1.0.30 同图切层时用） */
  resetInput() {
    this.resetTouches()
  }

  /** 本帧累计的视角转动（设计单位；乘 Config.Player.touchSens × 灵敏度 = 度） */
  consumeLook(): [number, number] {
    const r: [number, number] = [this.lookDX, this.lookDY]
    this.lookDX = this.lookDY = 0
    return r
  }

  /** 引爆 / 跳 / 技能 这类「按一下」的按键 */
  consumePress(key: 'blast' | 'jump' | 'loop' | 'skill'): boolean {
    const p = !!this.presses[key]
    delete this.presses[key]
    return p
  }

  get isEditing(): boolean {
    return this.editing
  }

  // -------------------------------------------------------------------------- 编辑布局
  private beginEdit() {
    this.editing = true
    this.edit = {} as PadLayout
    for (const k of PAD_KEYS) this.edit[k] = copySlot(this.layout[k])
    this.sel = 'hit'
    this.resetTouches()
    this.refreshEditPanel()
  }

  private resetEdit() {
    if (!this.editing) return
    this.edit = defaultPadLayout()
    this.refreshEditPanel()
  }

  private endEdit(save: boolean) {
    if (!this.editing) return
    const l = save && this.edit ? this.edit : null
    if (l) {
      this.layout = l
      this.layoutSig = JSON.stringify(l)
    }
    this.editing = false
    this.edit = null
    this.sel = null
    this.awaitEditOff = true
    this.resetTouches()
    show(this.editLayer, false)
    this.onEditEnd(save, l)
  }

  private cancelEditSilently() {
    this.editing = false
    this.edit = null
    this.sel = null
    this.resetTouches()
  }

  /** 编辑中选中某个按键（测试 / 截图用） */
  select(key: PadKey | null) {
    this.sel = key
    this.refreshEditPanel()
  }

  private refreshEditPanel() {
    if (!this.sel || !this.edit) {
      setText(this.selName, '点一个按键，拖动摆到顺手的位置')
      this.sizeSlider.setDisabled(true)
      this.alphaSlider.setDisabled(true)
      setText(this.sizeVal, '')
      setText(this.alphaVal, '')
      return
    }
    const s = this.edit[this.sel]
    setText(this.selName, '已选中：' + PAD_NAMES[this.sel])
    this.sizeSlider.setDisabled(false)
    this.alphaSlider.setDisabled(false)
    this.sizeSlider.set(s.size)
    this.alphaSlider.set(s.alpha)
    setText(this.sizeVal, pct(s.size))
    setText(this.alphaVal, pct(s.alpha))
  }

  // -------------------------------------------------------------------------- 绘制
  private image(name: string): HTMLImageElement | null {
    let im = this.images.get(name)
    if (!im) {
      im = new Image()
      im.src = resolveUiUrl(`./ui/${name}.png`)
      this.images.set(name, im)
    }
    return im.complete && im.naturalWidth > 0 ? im : null
  }

  private render(visible: boolean) {
    const ctx = this.ctx
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height)
    if (!visible) return
    const k = this.unitPx * this.dpr
    ctx.setTransform(k, 0, 0, k, 0, 0)
    if (this.editing) {
      ctx.fillStyle = 'rgba(10,6,2,0.35)'
      ctx.fillRect(0, 0, this.W, this.H)
    }
    this.drawStick()
    this.drawSmall('loop', 'ui_loop', '连续', this.loop, 1)
    this.drawSmall('jump', 'ui_jump', '跳', false, this.status.canJump === false ? 0.45 : 1)
    if (this.status.blast > 0 || this.editing) this.drawBlast()
    if (this.status.skill || this.editing) this.drawSkill()
    this.drawHit()
    if (this.editing) this.drawEditMarks()
  }

  private rgba(c: RGBA | [number, number, number], a: number): string {
    return `rgba(${c[0]},${c[1]},${c[2]},${Math.max(0, Math.min(1, ((c as RGBA)[3] ?? 1) * a)).toFixed(3)})`
  }

  private disc(x: number, y: number, r: number, top: RGBA, bot: RGBA, rim: RGBA, rimW: number, a: number) {
    const ctx = this.ctx
    const sh = ctx.createRadialGradient(x, y + 3 * S, Math.max(1, r - 4 * S), x, y + 3 * S, r + 8 * S)
    sh.addColorStop(0, `rgba(0,0,0,${(0.45 * a).toFixed(3)})`)
    sh.addColorStop(1, 'rgba(0,0,0,0)')
    ctx.beginPath()
    ctx.arc(x, y + 3 * S, r + 8 * S, 0, Math.PI * 2)
    ctx.fillStyle = sh
    ctx.fill()
    const g = ctx.createLinearGradient(x, y - r, x, y + r)
    g.addColorStop(0, this.rgba(top, a))
    g.addColorStop(1, this.rgba(bot, a))
    ctx.beginPath()
    ctx.arc(x, y, r, 0, Math.PI * 2)
    ctx.fillStyle = g
    ctx.fill()
    ctx.strokeStyle = this.rgba(rim, a)
    ctx.lineWidth = rimW
    ctx.stroke()
    if (r > rimW + 4 * S) {
      ctx.beginPath()
      ctx.arc(x, y, r - rimW - 2 * S, 0, Math.PI * 2)
      ctx.strokeStyle = `rgba(255,238,200,${(0.16 * a).toFixed(3)})`
      ctx.lineWidth = 1.3 * S
      ctx.stroke()
    }
  }

  private glow(x: number, y: number, r0: number, r1: number, c: [number, number, number], a: number) {
    const ctx = this.ctx
    const p = ctx.createRadialGradient(x, y, r0, x, y, r1)
    p.addColorStop(0, `rgba(${c[0]},${c[1]},${c[2]},${a.toFixed(3)})`)
    p.addColorStop(1, `rgba(${c[0]},${c[1]},${c[2]},0)`)
    ctx.beginPath()
    ctx.arc(x, y, r1, 0, Math.PI * 2)
    ctx.fillStyle = p
    ctx.fill()
  }

  private icon(name: string, x: number, y: number, size: number, a: number) {
    const im = this.image(name)
    if (!im) return
    const ctx = this.ctx
    ctx.globalAlpha = Math.max(0, Math.min(1, a))
    ctx.drawImage(im, x - size * 0.5, y - size * 0.5, size, size)
    ctx.globalAlpha = 1
  }

  private label(text: string, x: number, y: number, size: number, a: number, col: [number, number, number] = [255, 246, 224]) {
    const ctx = this.ctx
    ctx.font = `bold ${Math.max(18, size).toFixed(1)}px -apple-system,"PingFang SC","Noto Sans SC","Microsoft YaHei",sans-serif`
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillStyle = `rgba(0,0,0,${(0.72 * a).toFixed(3)})`
    ctx.fillText(text, x, y + 2.2 * S)
    ctx.fillStyle = `rgba(${col[0]},${col[1]},${col[2]},${a.toFixed(3)})`
    ctx.fillText(text, x, y)
  }

  private drawStick() {
    const ctx = this.ctx
    const [cx, cy, R, a0] = this.geom('stick')
    const mv = this.move
    let bx = cx, by = cy
    if (mv) { bx = mv.sx; by = mv.sy }
    const a = (mv ? 1 : 0.74) * a0
    const g = ctx.createRadialGradient(bx, by, R * 0.2, bx, by, R)
    g.addColorStop(0, `rgba(20,12,6,${(0.28 * a).toFixed(3)})`)
    g.addColorStop(1, `rgba(20,12,6,${(0.6 * a).toFixed(3)})`)
    ctx.beginPath()
    ctx.arc(bx, by, R, 0, Math.PI * 2)
    ctx.fillStyle = g
    ctx.fill()
    ctx.strokeStyle = `rgba(226,192,124,${(0.75 * a).toFixed(3)})`
    ctx.lineWidth = 3.5 * S
    ctx.stroke()
    ctx.beginPath()
    ctx.arc(bx, by, R * 0.62, 0, Math.PI * 2)
    ctx.strokeStyle = `rgba(255,238,200,${(0.18 * a).toFixed(3)})`
    ctx.lineWidth = 1.2 * S
    ctx.stroke()
    ctx.fillStyle = `rgba(244,226,186,${(0.58 * a).toFixed(3)})`
    for (let k = 0; k < 4; k++) {
      const ang = k * Math.PI * 0.5
      const tx = Math.cos(ang), ty = Math.sin(ang)
      const nx = -ty, ny = tx
      const px = bx + tx * R * 0.8, py = by + ty * R * 0.8
      ctx.beginPath()
      ctx.moveTo(px + tx * 8 * S, py + ty * 8 * S)
      ctx.lineTo(px - tx * 5 * S + nx * 8 * S, py - ty * 5 * S + ny * 8 * S)
      ctx.lineTo(px - tx * 5 * S - nx * 8 * S, py - ty * 5 * S - ny * 8 * S)
      ctx.closePath()
      ctx.fill()
    }
    let kx = bx, ky = by
    const mr = R * 0.64
    if (mv) {
      let dx = mv.x - bx, dy = mv.y - by
      const d = Math.hypot(dx, dy)
      if (d > mr) { dx = dx / d * mr; dy = dy / d * mr }
      kx = bx + dx
      ky = by + dy
    }
    const kr = R * 0.4
    this.disc(kx, ky, kr, [252, 240, 210, 0.96], [204, 168, 108, 0.96], [96, 64, 32, 0.92], 2.6 * S, a)
    ctx.beginPath()
    ctx.arc(kx, ky, kr * 0.44, 0, Math.PI * 2)
    ctx.strokeStyle = `rgba(150,110,60,${(0.62 * a).toFixed(3)})`
    ctx.lineWidth = 1.6 * S
    ctx.stroke()
  }

  private drawHit() {
    const ctx = this.ctx
    const [fx, fy, r0, a] = this.geom('hit')
    const held = !!this.btn.hit
    const pressed = held || this.loop || !!this.status.firing
    const r = r0 * (held ? 0.92 : 1)
    const R = r0 * HIT_RING
    if (pressed) this.glow(fx, fy, R * 0.85, R + 18 * S, [255, 140, 50], 0.52 * a)
    const ring = ctx.createRadialGradient(fx, fy, r0 * 0.85, fx, fy, R)
    ring.addColorStop(0, `rgba(20,12,6,${(0.24 * a).toFixed(3)})`)
    ring.addColorStop(1, `rgba(20,12,6,${(0.64 * a).toFixed(3)})`)
    ctx.beginPath()
    ctx.arc(fx, fy, R, 0, Math.PI * 2)
    ctx.fillStyle = ring
    ctx.fill()
    ctx.strokeStyle = held ? `rgba(255,222,150,${(0.96 * a).toFixed(3)})` : `rgba(226,192,124,${(0.78 * a).toFixed(3)})`
    ctx.lineWidth = (held ? 4.5 : 3.5) * S
    ctx.stroke()
    // 蓄力：外圈一圈金色→红色的进度
    if (this.status.charging && this.status.charge > 0) {
      const c = Math.min(1, this.status.charge)
      ctx.beginPath()
      ctx.arc(fx, fy, R + 7 * S, -Math.PI * 0.5, -Math.PI * 0.5 + c * Math.PI * 2)
      ctx.strokeStyle = c >= 1 ? `rgba(255,90,50,${a.toFixed(3)})` : `rgba(255,214,120,${(0.95 * a).toFixed(3)})`
      ctx.lineWidth = 7 * S
      ctx.stroke()
    }
    const kx = fx + this.hitOffX, ky = fy + this.hitOffY
    const top: RGBA = pressed ? [214, 108, 44, 0.95] : [168, 78, 36, 0.9]
    const bot: RGBA = pressed ? [120, 48, 20, 0.95] : [86, 34, 16, 0.9]
    const rim: RGBA = pressed ? [255, 222, 150, 1] : [236, 200, 130, 1]
    this.disc(kx, ky, r, top, bot, rim, 4.5 * S, a)
    this.icon('tool_' + this.status.tool, kx, ky - r * 0.16, r * 1.02, a)
    this.label(this.status.verb || VERB[this.status.tool] || '砸', kx, ky + r * 0.56, r * 0.3, a)
    // 冷却倒计时（原版 2bf27d7 TouchPad.lua 第 585–601 行）：按钮上盖一层随剩余时间收缩的暗扇形，外圈蓝色进度，中间大号剩余秒数
    const cdLeft = this.status.cdLeft || 0, cdFrac = this.status.cdFrac || 0
    if (cdLeft > 0.05 && cdFrac > 0) {
      const a0 = -Math.PI * 0.5, a1 = a0 + Math.min(1, cdFrac) * Math.PI * 2
      ctx.beginPath()
      ctx.moveTo(kx, ky)
      ctx.arc(kx, ky, r, a0, a1)
      ctx.closePath()
      ctx.fillStyle = `rgba(12,8,6,${(0.66 * a).toFixed(3)})`
      ctx.fill()
      ctx.beginPath()
      ctx.arc(fx, fy, R + 7 * S, a0, a1)
      ctx.strokeStyle = `rgba(120,200,255,${(0.95 * a).toFixed(3)})`
      ctx.lineWidth = 7 * S
      ctx.stroke()
      const txt = cdLeft >= 1.0 ? String(Math.ceil(cdLeft)) : cdLeft.toFixed(1)
      this.label(txt, kx, ky - r * 0.08, r * 0.62, a, [190, 230, 255])
    }
    if (this.loop) {
      const a1 = this.time * 2.2
      ctx.strokeStyle = `rgba(255,214,120,${(0.92 * a).toFixed(3)})`
      ctx.lineWidth = 4 * S
      for (let k = 0; k < 6; k++) {
        ctx.beginPath()
        ctx.arc(fx, fy, R + 8 * S, a1 + k * Math.PI / 3, a1 + k * Math.PI / 3 + Math.PI / 6)
        ctx.stroke()
      }
    }
  }

  private drawSmall(key: PadKey, iconName: string, text: string, highlight: boolean, dim: number) {
    const [x, y, r0, a0] = this.geom(key)
    const a = a0 * dim
    const pressed = !!this.btn[key]
    const r = r0 * (pressed ? 0.93 : 1)
    if (highlight) {
      const k = 0.5 + 0.5 * Math.sin(this.time * 5)
      this.glow(x, y, r, r + (14 + 5 * k) * S, [255, 214, 120], (0.38 + 0.22 * k) * a)
      this.disc(x, y, r, [196, 146, 70, 0.94], [128, 88, 40, 0.94], [255, 228, 160, 1], 3.5 * S, a)
    } else if (pressed) {
      this.disc(x, y, r, [120, 84, 46, 0.95], [70, 46, 26, 0.95], [255, 222, 150, 1], 3.5 * S, a)
    } else {
      this.disc(x, y, r, [64, 42, 24, 0.84], [34, 22, 12, 0.84], [214, 180, 116, 0.84], 3.5 * S, a)
    }
    this.icon(iconName, x, y - r * 0.17, r * 0.8, a)
    this.label(text, x, y + r * 0.55, r * 0.36, a)
  }

  private drawBlast() {
    const ctx = this.ctx
    const [x, y, r0, a] = this.geom('blast')
    const pressed = !!this.btn.blast
    const r = r0 * (pressed ? 0.92 : 1)
    const k = 0.5 + 0.5 * Math.sin(this.time * 6)
    this.glow(x, y, r * 0.85, r + (16 + 6 * k) * S, [255, 110, 60], (0.45 + 0.25 * k) * a)
    this.disc(x, y, r, pressed ? [220, 80, 50, 0.96] : [178, 52, 36, 0.94], [100, 24, 16, 0.94], [255, 190, 140, 1], 3.5 * S, a)
    this.icon('icon_bomb', x, y - r * 0.15, r * 0.86, a)
    this.label('引爆', x, y + r * 0.56, r * 0.36, a)
    // 右上角数量角标
    const bx = x + r * 0.72, by = y - r * 0.72, br = r * 0.34
    ctx.beginPath()
    ctx.arc(bx, by, br, 0, Math.PI * 2)
    ctx.fillStyle = `rgba(255,214,120,${a.toFixed(3)})`
    ctx.fill()
    this.label(String(this.status.blast), bx, by, br * 1.15, a, [60, 30, 10])
  }

  /** 技能键（≈ TouchPad.lua drawSkill）：可用时蓝光呼吸；冷却中灰盘 + 半透明图标 + 金色进度圈 + 「Ns」 */
  private drawSkill() {
    const ctx = this.ctx
    const s = this.status.skill || { name: '技能', icon: 'tool_ad_plasma', cd: 0, cdMax: 10 }
    const [x, y, r0, a] = this.geom('skill')
    const cd = Math.max(0, s.cd || 0)
    const cdMax = Math.max(0.01, s.cdMax || 10)
    const ready = cd <= 0.01
    const pressed = !!this.btn.skill && ready
    const r = r0 * (pressed ? 0.92 : 1)
    const icon = s.icon || 'tool_ad_plasma'
    if (ready) {
      const k = 0.5 + 0.5 * Math.sin(this.time * 4.5)
      this.glow(x, y, r * 0.85, r + (14 + 5 * k) * S, [90, 210, 255], (0.36 + 0.2 * k) * a)
      this.disc(x, y, r, pressed ? [60, 145, 200, 0.95] : [40, 100, 150, 0.92], [20, 48, 82, 0.94], [140, 224, 255, 1], 3.5 * S, a)
      this.icon(icon, x, y - r * 0.16, r * 0.86, a)
    } else {
      this.disc(x, y, r, [44, 48, 56, 0.88], [22, 24, 28, 0.9], [128, 140, 156, 0.8], 3.5 * S, a)
      this.icon(icon, x, y - r * 0.16, r * 0.84, a * 0.42)
      const frac = Math.min(1, cd / cdMax)
      ctx.beginPath()
      ctx.arc(x, y, r + 4 * S, -Math.PI * 0.5, -Math.PI * 0.5 + frac * Math.PI * 2)
      ctx.strokeStyle = `rgba(255,214,120,${(0.95 * a).toFixed(3)})`
      ctx.lineWidth = 5 * S
      ctx.stroke()
      // 原版 1c2e7b6（f0f143e）TouchPad formatSkillCdLabel：一分钟以上写 m:ss、字号 0.44（不到一分钟 0.58）
      const sec = Math.max(1, Math.ceil(cd))
      const minFmt = sec >= 60
      this.label(minFmt ? `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}` : `${sec}s`, x, y - r * 0.12, r * (minFmt ? 0.44 : 0.58), a, [255, 224, 130])
    }
    this.label(s.name || '技能', x, y + r * 0.56, r * 0.34, a)
  }

  /** 编辑模式：虚线圈 + 名字，选中的金色实线 */
  private drawEditMarks() {
    const ctx = this.ctx
    for (const k of PAD_KEYS) {
      const [x, y, r] = this.geom(k)
      const R = (k === 'hit' ? r * HIT_RING : r) + 10 * S
      const selected = this.sel === k
      if (selected) {
        this.glow(x, y, R * 0.9, R + 22 * S, [255, 214, 120], 0.45)
        ctx.beginPath()
        ctx.arc(x, y, R, 0, Math.PI * 2)
        ctx.strokeStyle = 'rgba(255,214,120,1)'
        ctx.lineWidth = 4 * S
        ctx.stroke()
      } else {
        const n = 20
        ctx.strokeStyle = 'rgba(255,246,224,0.75)'
        ctx.lineWidth = 2.5 * S
        for (let i = 0; i < n; i++) {
          const a0 = i * 2 * Math.PI / n
          ctx.beginPath()
          ctx.arc(x, y, R, a0, a0 + Math.PI / n)
          ctx.stroke()
        }
      }
      this.label(PAD_NAMES[k], x, y - R - 20 * S, 30, 1, selected ? [255, 214, 120] : [255, 246, 224])
    }
  }
}

function pct(v: number): string {
  return `${Math.floor(v * 100 + 0.5)}%`
}

