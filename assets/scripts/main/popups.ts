// 弹窗互斥 + ✕ 返回来处 ≈ 原版 Game/Theme.lua 第 612–700 行（RegisterPopup / BeginPopup / IsSilentClose / Back / ResumePlay / Origin）
// 加上各面板自己的「开着没有」（原版每个面板模块里的 open_）。同一时间只开一个；首页 / 暂停菜单也算弹窗。
// 「模态」（原版 Hud.IsModalOpen：合同书、验收单、超时救援 + RegisterModal 的那些）= 任何一个开着。不 import 'cc'。

/** 弹窗名（原版 Theme.RegisterPopup 的 name；rank → records，crate_offer → crateOffer，crate_pend → cratePend，tool_short → short；iap 是 233 版内购） */
export type PopupName = 'home' | 'pause' | 'brief' | 'result' | 'overtime' | 'shop' | 'settings' | 'achieve' | 'records' | 'board'
  | 'crateOffer' | 'cratePend' | 'short' | 'iap'

/** 原版注册顺序（Hud.Init 先注册 brief / result / overtime，之后 Board、Shop、Settings、RankPanel、AchievePanel、Home、Pause、CratePanel、ShortPanel） */
export const POPUP_ORDER: PopupName[] = ['brief', 'result', 'overtime', 'board', 'shop', 'settings', 'records', 'achieve', 'home', 'pause',
  'crateOffer', 'cratePend', 'short', 'iap']

export class Popups {
  private open_ = new Set<PopupName>()
  private silent_ = false
  private origin_: 'home' | 'pause' | null = null
  /** 各面板「关掉自己」时要做的事（原版各面板的 Close 里调的 cb.onClose，比如合同板关了切自由拆） */
  onClosed: Partial<Record<PopupName, () => void>> = {}
  /** ✕ / 返回：回到来处（首页 / 暂停菜单）≈ Theme.SetReturnHandler */
  onReturn: ((origin: 'home' | 'pause') => void) | null = null
  /** 模态变了（≈ Hud cb.onModalChanged → setModalMouse） */
  onModalChanged: ((modal: boolean) => void) | null = null

  isOpen(name: PopupName): boolean { return this.open_.has(name) }
  anyOpen(): boolean { return this.open_.size > 0 }
  /** 开着的（按注册顺序）≈ Theme.OpenPopups */
  list(): PopupName[] { return POPUP_ORDER.filter(n => this.open_.has(n)) }
  /** 最上面那个（Esc 关它） */
  top(): PopupName | undefined {
    const l = this.list()
    return l[l.length - 1]
  }

  /** ≈ Theme.BeginPopup(name) + 面板 open_ = true：关掉别的弹窗（静默），记下这串弹窗的来处 */
  open(name: PopupName) {
    const was = this.anyOpen()
    let anyOpen = false
    for (const p of POPUP_ORDER) {
      if (p !== name && this.open_.has(p)) {
        anyOpen = true
        if (p === 'home' || p === 'pause') this.origin_ = p
        this.silent_ = true
        try { this.close(p) } finally { this.silent_ = false }
      }
    }
    if (name === 'home' || name === 'pause') this.origin_ = null
    else if (!anyOpen && this.origin_ !== null) this.origin_ = null // 什么都没开着时从局内直接打开：不属于首页 / 暂停菜单那一串
    this.open_.add(name)
    if (!was && this.onModalChanged) this.onModalChanged(true)
  }

  /** 面板关掉自己（不做返回）；会调 onClosed[name] */
  close(name: PopupName) {
    if (!this.open_.has(name)) return
    this.open_.delete(name)
    const f = this.onClosed[name]
    if (f) f()
    if (!this.anyOpen() && this.onModalChanged) this.onModalChanged(false)
  }

  /** 当前是不是在「被别的弹窗顶掉」的静默关闭里 ≈ Theme.IsSilentClose */
  isSilentClose(): boolean { return this.silent_ }

  /** 用户点 ✕ / 返回：回到来处（首页或暂停菜单）；局内直接打开的就回到游戏 ≈ Theme.Back */
  back(_name?: PopupName) {
    const o = this.origin_
    if (o && this.onReturn) this.onReturn(o)
    else this.origin_ = null
  }

  /** 回到游戏（开工、继续）：这一串弹窗结束 ≈ Theme.ResumePlay */
  resumePlay() { this.origin_ = null }

  /** ≈ Theme.Origin */
  origin(): 'home' | 'pause' | null { return this.origin_ }

  /** 全关（测试 / 切场景） */
  closeAll() {
    for (const p of this.list()) this.close(p)
    this.origin_ = null
  }
}
