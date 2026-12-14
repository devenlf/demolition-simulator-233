// 233 登录 / 可玩校验遮罩（233DS，Sdk233.ts）：没登录、登录中、当前不可玩（未实名 / 时长用完 / 不在可玩时段）、SDK 没连上时
// 盖一层纯 DOM 卡片挡住游戏（Boot 同时停帧、静音）；登录好且可玩就收起。样式照 ui/FatalScreen.ts（层级低一级，出错兜底盖在它上面）。
// 端内登录、实名页、健康游戏提醒、阻断页都是 SDK 自己弹的；这里只是游戏这边「先别玩」的底。
// 兼容基线 Chrome/WebView 80、iOS Safari 15：不用 flex gap、inset、aspect-ratio。
// 状态和 Sdk233.ts 的 SdkState 一样（不 import：ui 层的类型检查不拉进游戏逻辑）
export type GateState = 'loading' | 'need_login' | 'logging_in' | 'ready' | 'blocked' | 'error'

const STYLE_ID = 'cl-gate-style'
const STYLE_CSS = `
#cl-gate{position:fixed;left:0;top:0;right:0;bottom:0;z-index:10000;display:flex;align-items:center;justify-content:center;
  background:rgba(10,12,15,.86);font-family:"MiSans",-apple-system,"PingFang SC","Hiragino Sans GB","Microsoft YaHei",sans-serif;
  color:#e8e8ea;-webkit-tap-highlight-color:transparent;pointer-events:auto;}
#cl-gate *{box-sizing:border-box;}
#cl-gate .cl-gate-card{width:440px;max-width:calc(100% - 120px);padding:20px 24px;border-radius:4px;background:#2a2e34;
  border:2px solid #f2c230;box-shadow:0 8px 28px rgba(0,0,0,.5);text-align:center;}
#cl-gate .cl-gate-title{font-size:20px;font-weight:700;color:#f2c230;}
#cl-gate .cl-gate-text{margin-top:10px;font-size:14px;line-height:1.6;}
#cl-gate .cl-gate-btn{margin-top:16px;min-width:180px;min-height:44px;padding:10px 24px;border:2px solid #b08a14;border-radius:3px;background:#f2c230;
  color:#1a1a1c;font-size:17px;font-weight:700;font-family:inherit;}
#cl-gate .cl-gate-btn:active{filter:brightness(.85);}
#cl-gate .cl-gate-btn[disabled]{opacity:.6;}
`

export interface GateContent {
  title: string
  text: string
  /** null = 不出按钮（加载 / 登录中） */
  button: string | null
}

/** 各状态显示什么（ready = 不显示，返回 null） */
export function gateContent(state: GateState, message: string): GateContent | null {
  switch (state) {
    case 'ready': return null
    case 'loading': return { title: '233 乐园', text: message || '正在登录 233 账号…', button: null }
    case 'need_login': return { title: '登录 233 账号', text: message || '登录 233 账号后开始游戏。', button: '登录 233 账号' }
    case 'logging_in': return { title: '登录 233 账号', text: '请在弹出的页面完成登录。', button: null }
    case 'blocked': return { title: '暂时不能游戏', text: message || '当前暂时不能游戏。', button: '重新检查' }
    case 'error': return { title: '没有连上 233', text: message || '233 服务没有连上，请检查网络后重试。', button: '重试' }
  }
  return null
}

let root: HTMLDivElement | null = null
let titleEl: HTMLDivElement | null = null
let textEl: HTMLDivElement | null = null
let btnEl: HTMLButtonElement | null = null
let onTapFn: (() => void) | null = null

/** 显示 / 更新 / 收起（content = null 收起） */
export function renderGate(content: GateContent | null, onButton: () => void): void {
  if (typeof document === 'undefined' || !document.body) return
  onTapFn = onButton
  if (!content) {
    if (root) root.style.display = 'none'
    return
  }
  if (!root) {
    if (!document.getElementById(STYLE_ID)) {
      const style = document.createElement('style')
      style.id = STYLE_ID
      style.textContent = STYLE_CSS
      document.head.appendChild(style)
    }
    root = document.createElement('div')
    root.id = 'cl-gate'
    const card = document.createElement('div')
    card.className = 'cl-gate-card'
    titleEl = document.createElement('div')
    titleEl.className = 'cl-gate-title'
    textEl = document.createElement('div')
    textEl.className = 'cl-gate-text'
    btnEl = document.createElement('button')
    btnEl.className = 'cl-gate-btn'
    btnEl.id = 'cl-gate-btn'
    btnEl.addEventListener('click', () => {
      if (btnEl && !btnEl.disabled && onTapFn) onTapFn()
    })
    card.appendChild(titleEl)
    card.appendChild(textEl)
    card.appendChild(btnEl)
    root.appendChild(card)
    // 触摸 / 按键别落到下面的游戏上
    for (const type of ['pointerdown', 'pointerup', 'touchstart', 'touchend', 'mousedown', 'mouseup', 'keydown', 'keyup', 'wheel']) {
      root.addEventListener(type, e => e.stopPropagation())
    }
    document.body.appendChild(root)
  }
  root.style.display = ''
  titleEl!.textContent = content.title
  textEl!.textContent = content.text
  btnEl!.style.display = content.button ? '' : 'none'
  btnEl!.textContent = content.button || ''
  btnEl!.disabled = false
}

export function gateShown(): boolean {
  return !!root && root.style.display !== 'none'
}
