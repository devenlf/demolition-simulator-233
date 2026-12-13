// 局内 HUD 的运行时状态（≈ 原版 Game/Hud.lua 里不画界面的那一半）：提示条、飘字（14 个槽、1.1 秒上浮淡出）、
// 场景标签（6 个槽：1 粉碎机 2 主楼 3 保留建筑 4 工具棚 5 倒向区域 / 炸药位置 6 训练目标 / 气泡名）、黑场、「脱困」闪烁、
// 金币跳动、性能面板文字。每帧 project() 用 GameWorld.worldToScreen 把世界坐标投到屏幕，拼成 ui/view.ts 的 FloatView / WorldLabelView。
// 不 import 'cc'。
import type { FloatView, UiColor, WorldLabelView, ToastView, TitleToastView } from '../ui/view'
import type { ToastKind, Vec3 } from '../game/hooks'

interface FloatSlot { id: number; active: boolean; t: number; life: number; x: number; y: number; z: number; rise: number; text: string; color: UiColor; size: number }
interface LabelSlot { pos: Vec3 | null; text: string; color: UiColor }

/** 原版 Hud.lua 第 1084 行：14 个飘字槽 */
const FLOAT_SLOTS = 14

export class HudState {
  toast: ToastView | null = null
  /** 醒目提示条（≈ 原版 0d4b045 Hud.Notice：toast 下面带橙边框，开工「先拆上层」这类一定要看到的提醒；和 toast 分开，不会被顶掉） */
  notice: ToastView | null = null
  titleToast: TitleToastView | null = null
  /** 黑场剩余秒数（≈ Hud.FadeIn：0.35 秒从黑到透明） */
  fadeT = 0
  /** 「脱困」闪烁剩余秒数（≈ Hud.FlashUnstuck） */
  flashT = 0
  coinPulse = 0
  perf: string | null = null
  /** 首页开着时场景标签全收起（≈ Hud.SetWorldLabelsHidden） */
  labelsHidden = false
  private toastSeq = 0
  private noticeSeq = 0
  private titleSeq = 0
  private floats: FloatSlot[] = []
  private labels: LabelSlot[] = []
  private floatOut: FloatView[] = []
  private labelOut: WorldLabelView[] = []
  /** 最近的提示（测试 / 调试读） */
  readonly log: { text: string; kind: string; t: number }[] = []
  /** 局内提示最多几个字（原版 bbb1d77 Hud.TIP_MAX）；超了记进 longTips 并回调 onLongTip（主循环打日志 [LongTip]） */
  static TIP_MAX = 10
  readonly longTips: string[] = []
  onLongTip: ((msg: string) => void) | null = null
  private lastTip: Record<string, string> = {}
  clock = 0

  constructor() {
    for (let i = 0; i < FLOAT_SLOTS; i++) {
      this.floats.push({ id: i + 1, active: false, t: 0, life: 1, x: 0, y: 0, z: 0, rise: 0, text: '', color: 'gold', size: 18 })
    }
    for (let i = 0; i < 7; i++) this.labels.push({ pos: null, text: '', color: 'white' })
  }

  /**
   * ≈ Hud.CheckTip(kind, text)：局内提示（提示条 / 醒目提示条 / 准星 / 底部 / 合同条特殊条件）超过 10 个字就记一笔 [LongTip]。
   * changedOnly = 每帧都会给的那几种（准星 / 底部 / 合同条）只在字变了时查（原版在 changed() 里查）
   */
  checkTip(kind: string, text: string | null | undefined, changedOnly = false) {
    if (typeof text !== 'string' || text === '') return
    if (changedOnly) {
      if (this.lastTip[kind] === text) return
      this.lastTip[kind] = text
    }
    const n = Array.from(text).length
    if (n > HudState.TIP_MAX) {
      const msg = `[LongTip] ${kind} ${n}字：${text}`
      this.longTips.push(msg)
      if (this.longTips.length > 100) this.longTips.splice(0, this.longTips.length - 100)
      if (this.onLongTip) this.onLongTip(msg)
    }
  }

  /** ≈ Hud.Toast(text, color, dur)：默认 1.8 秒 */
  showToast(text: string, kind: ToastKind | UiColor = 'white', dur = 1.8) {
    this.checkTip('toast', text)
    this.toastSeq++
    this.toast = { seq: this.toastSeq, text, color: kind, dur }
    this.log.push({ text, kind, t: this.clock })
    if (this.log.length > 200) this.log.splice(0, this.log.length - 200)
  }

  /** ≈ Hud.Notice(text, dur)：默认 5 秒；text 空 = 收起 */
  showNotice(text: string | null, dur = 5.0) {
    this.noticeSeq++
    this.notice = { seq: this.noticeSeq, text: text || '', dur: text ? dur : 0 }
    if (text) {
      this.checkTip('notice', text)
      this.log.push({ text, kind: 'notice', t: this.clock })
      if (this.log.length > 200) this.log.splice(0, this.log.length - 200)
    }
  }

  /** 称号解锁横幅 */
  showTitle(name: string, icon?: string) {
    this.titleSeq++
    this.titleToast = { seq: this.titleSeq, name, icon }
  }

  /** ≈ Hud.Float(pos, text, color, size)：没有空槽就顶掉最老的那个 */
  float(pos: Vec3, text: string, color: UiColor = 'gold', size = 18) {
    let slot = this.floats.find(f => !f.active)
    if (!slot) {
      slot = this.floats[0]
      for (const f of this.floats) if (f.t > slot.t) slot = f
    }
    slot.active = true
    slot.t = 0
    slot.life = 1.1
    slot.x = pos.x; slot.y = pos.y; slot.z = pos.z
    slot.rise = 0.9
    slot.text = text
    slot.color = color
    slot.size = size
  }

  /** ≈ Hud.SetWorldLabel(i, pos, text, color)：pos = null 收起 */
  setLabel(i: number, pos: Vec3 | null, text = '', color: UiColor = 'white') {
    const l = this.labels[i]
    if (!l) return
    l.pos = pos ? { x: pos.x, y: pos.y, z: pos.z } : null
    l.text = text
    l.color = color
  }

  label(i: number): LabelSlot | undefined { return this.labels[i] }

  fadeIn(seconds = 0.35) { this.fadeT = seconds }
  flashUnstuck(seconds: number) { this.flashT = seconds }
  isUnstuckFlashing(): boolean { return this.flashT > 0 }
  pulseCoins() { this.coinPulse++ }

  /** 正在飘的字（测试读） */
  activeFloats(): string[] { return this.floats.filter(f => f.active).map(f => f.text) }

  /** 每帧推进计时（realDt） */
  update(dt: number) {
    this.clock += dt
    if (this.fadeT > 0) this.fadeT = Math.max(0, this.fadeT - dt)
    if (this.flashT > 0) this.flashT = Math.max(0, this.flashT - dt)
    for (const f of this.floats) {
      if (!f.active) continue
      f.t += dt
      if (f.t >= f.life) f.active = false
    }
  }

  /** 黑场不透明度（≈ opacity = fadeT / 0.35） */
  fadeAlpha(): number { return this.fadeT > 0 ? Math.min(1, this.fadeT / 0.35) : 0 }

  /** 投影：飘字（位置 = 起点 + 上升 rise × t）和场景标签 */
  project(toScreen: (x: number, y: number, z: number) => { x: number; y: number } | null): { floats: FloatView[]; labels: WorldLabelView[] } {
    const fo = this.floatOut
    fo.length = 0
    for (const f of this.floats) {
      if (!f.active) continue
      const s = toScreen(f.x, f.y + f.rise * f.t, f.z)
      fo.push({ id: f.id, text: f.text, x: s ? s.x : 0, y: s ? s.y : 0, t: f.t, color: f.color, size: f.size, visible: !!s })
    }
    const lo = this.labelOut
    lo.length = 0
    if (!this.labelsHidden) {
      for (let i = 1; i < this.labels.length; i++) {
        const l = this.labels[i]
        if (!l.pos) continue
        const s = toScreen(l.pos.x, l.pos.y, l.pos.z)
        if (s) lo.push({ id: i, text: l.text, x: s.x, y: s.y, color: l.color })
      }
    }
    return { floats: fo, labels: lo }
  }
}
