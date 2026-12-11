// 新手训练场任务卡 + 指界面按钮的黄框箭头（≈ Training.lua 的界面部分：Build / refreshCard / pointAt / Update）。
// 卡片默认在左上金币下面；和顶部合同条左右重叠（屏幕窄）就挪到合同条下面；左侧限时道具竖排挪到卡片下面。
import { button, C, cls, css, div, onTap, pt, setText, show, span, type Btn } from './dom'
import type { TrainingView, UiCallbacks } from './view'

export class TrainingLayer {
  readonly root: HTMLDivElement
  private readonly safe: HTMLDivElement
  private readonly card: HTMLDivElement
  private readonly no: HTMLSpanElement
  private readonly bar: HTMLDivElement
  private readonly skip: HTMLDivElement
  private readonly title: HTMLSpanElement
  private readonly done: HTMLSpanElement
  private readonly body: HTMLDivElement
  private readonly progress: HTMLDivElement
  private readonly ok: Btn
  private readonly ring: HTMLDivElement
  private readonly arrow: HTMLDivElement
  private t = 0
  private cardTop = 96

  constructor(stage: HTMLElement, private readonly cb: UiCallbacks) {
    this.root = div('layer', stage)
    this.root.dataset.layer = 'training'
    this.safe = div('safe', this.root)
    this.card = div('train col bv', this.safe)
    this.card.id = 'train_card'
    const head = div('train-head row', this.card)
    this.no = span('b nosh', head, '新手训练 1/15')
    this.no.style.cssText += `font-size:${pt(11)};color:${C.ink};`
    const track = div('grow', head)
    track.style.cssText += 'height:4px;background:rgba(30,26,20,0.2);'
    this.bar = div('', track)
    this.bar.style.cssText = `height:4px;width:0;background:${C.ink};`
    this.skip = div('train-hb bv ia', head, '跳过这步 ›')
    this.skip.id = 'train_skip'
    onTap(this.skip, () => this.cb.onTrainSkip())
    const exit = div('train-hb bv ia', head, '退出')
    exit.id = 'train_exit'
    onTap(exit, () => this.cb.onTrainExit())
    const tr = div('row gx8', this.card)
    this.title = span('b', tr)
    this.title.style.cssText += `font-size:${pt(16)};color:${C.yellow};`
    this.done = span('b', tr, '✓ 完成！')
    this.done.style.cssText += `font-size:${pt(13)};color:${C.good};`
    this.body = div('', this.card)
    this.body.style.cssText += `font-size:${pt(12)};line-height:1.45;white-space:pre-line;`
    this.progress = div('b', this.card)
    this.progress.style.cssText += `font-size:${pt(12)};color:${C.yellowHi};white-space:pre-line;`
    this.ok = button('明白了', 'primary', 'sm', () => this.cb.onTrainConfirm(), this.card)
    this.ok.root.id = 'train_ok'
    this.ok.root.style.alignSelf = 'flex-start'
    this.ring = div('train-ring', this.root)
    this.arrow = div('train-arrow', this.root, '▼')
    show(this.ring, false)
    show(this.arrow, false)
  }

  get cardEl(): HTMLElement {
    return this.card
  }

  /**
   * target：要指的按钮（HudLayer.elFor 找出来的）；contract：顶部合同条（可空）；stageRect：舞台的屏幕矩形；
   * scale：1 基准像素多少 CSS 像素。返回卡片底边（基准像素，给左侧道具竖排让位）。
   */
  update(v: TrainingView, dt: number, target: HTMLElement | null, contract: HTMLElement | null, scale: number): number | null {
    this.t += dt
    setText(this.no, `新手训练 ${v.step}/${v.total}`)
    css(this.bar, 'width', `${Math.floor(((v.step - 1) * 100) / Math.max(1, v.total) + 0.5)}%`)
    setText(this.title, v.title)
    setText(this.body, v.body)
    show(this.done, !!v.done)
    setText(this.progress, v.progress || '')
    show(this.progress, !!v.progress)
    show(this.skip, v.canSkip)
    this.ok.setVisible(!!v.button)
    if (v.button) this.ok.setText(v.button)

    const k = 1 / Math.max(0.01, scale)
    const stage = this.root.getBoundingClientRect()
    // 任务卡和合同条左右重叠就挪到合同条下面
    const cl = this.card.getBoundingClientRect()
    let want = 96
    if (contract && contract.offsetParent !== null) {
      const bl = contract.getBoundingClientRect()
      if (bl.width > 0 && cl.right > bl.left - 6 * scale) {
        const safeTop = (cl.top - stage.top) * k - this.cardTop
        want = Math.max(96, Math.floor((bl.bottom - stage.top) * k + 8 - safeTop))
      }
    }
    if (want !== this.cardTop) {
      this.cardTop = want
      css(this.card, 'top', want + 'px')
    }

    // 界面目标：黄框 + 跳动的箭头
    if (!target || target.offsetParent === null) {
      show(this.ring, false)
      show(this.arrow, false)
    } else {
      const r = target.getBoundingClientRect()
      const x = (r.left - stage.left) * k, y = (r.top - stage.top) * k, w = r.width * k, h = r.height * k
      const pulse = 0.5 + 0.5 * Math.sin(this.t * 6)
      css(this.ring, 'left', (x - 5).toFixed(1) + 'px')
      css(this.ring, 'top', (y - 5).toFixed(1) + 'px')
      css(this.ring, 'width', (w + 10).toFixed(1) + 'px')
      css(this.ring, 'height', (h + 10).toFixed(1) + 'px')
      css(this.ring, 'opacity', (0.55 + 0.45 * pulse).toFixed(2))
      show(this.ring, true)
      // 目标在屏幕上半部（右上按钮、合同条）：箭头放在下面朝上；否则在上面朝下
      const below = y < 160
      const bob = Math.sin(this.t * 5) * 5
      setText(this.arrow, below ? '▲' : '▼')
      css(this.arrow, 'left', (x + w * 0.5 - 20).toFixed(1) + 'px')
      css(this.arrow, 'top', (below ? y + h + 6 + bob : y - 34 - bob).toFixed(1) + 'px')
      show(this.arrow, true)
    }
    const hpx = this.card.offsetHeight
    if (hpx <= 0) return null
    return Math.floor(this.cardTop + hpx + 10)
  }

  setVisible(on: boolean) {
    show(this.root, on)
    cls(this.root, 'hidden', !on)
  }
}
