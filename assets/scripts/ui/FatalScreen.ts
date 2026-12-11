// 出错兜底全屏层（迁移验收 P4 / E4，照农场 233 版 ui/FatalScreen.ts）：游戏起不来、每帧都出错、WebGL 画面被系统收回时，
// 盖一层纯 DOM 的「重新加载」（不依赖 Cocos 和游戏界面，内存吃紧时也能显示），带错误代码（只有类型和阶段，如 gl_lost-play）。
// 停帧、静音、上报由 Boot.ts 做；这里只管显示。单个事件出错不弹这一层（Boot 只记日志）。
//
// 兼容基线 Chrome/WebView 80、iOS Safari 15：不用 flex gap、inset、aspect-ratio。

const STYLE_ID = 'cl-fatal-style'
const STYLE_CSS = `
#cl-fatal{position:fixed;left:0;top:0;right:0;bottom:0;z-index:10001;display:flex;align-items:center;justify-content:center;
  background:rgba(10,12,15,.86);font-family:"MiSans",-apple-system,"PingFang SC","Hiragino Sans GB","Microsoft YaHei",sans-serif;
  color:#e8e8ea;-webkit-tap-highlight-color:transparent;pointer-events:auto;}
#cl-fatal *{box-sizing:border-box;}
#cl-fatal .cl-fatal-card{width:440px;max-width:calc(100% - 120px);padding:20px 24px;border-radius:4px;background:#2a2e34;
  border:2px solid #f2c230;box-shadow:0 8px 28px rgba(0,0,0,.5);text-align:center;}
#cl-fatal .cl-fatal-title{font-size:20px;font-weight:700;color:#f2c230;}
#cl-fatal .cl-fatal-text{margin-top:10px;font-size:14px;line-height:1.6;}
#cl-fatal .cl-fatal-btn{margin-top:16px;min-width:160px;padding:10px 24px;border:2px solid #b08a14;border-radius:3px;background:#f2c230;
  color:#1a1a1c;font-size:17px;font-weight:700;font-family:inherit;}
#cl-fatal .cl-fatal-btn:active{filter:brightness(.85);}
#cl-fatal .cl-fatal-code{margin-top:12px;font-size:11px;opacity:.55;}
`

export interface FatalInfo {
  title: string
  text: string
  /** 错误代码（只含类型和阶段，如 gl_lost-play），玩家反馈时对照百度统计 flow/fatal */
  code: string
  /** 默认 location.reload() */
  onRetry?: () => void
}

let shown = false

export function fatalScreenShown(): boolean {
  return shown
}

export function showFatalScreen(info: FatalInfo): void {
  if (shown || typeof document === 'undefined' || !document.body) return
  shown = true
  try {
    if (!document.getElementById(STYLE_ID)) {
      const style = document.createElement('style')
      style.id = STYLE_ID
      style.textContent = STYLE_CSS
      document.head.appendChild(style)
    }
    const root = document.createElement('div')
    root.id = 'cl-fatal'
    const card = div('cl-fatal-card')
    card.appendChild(div('cl-fatal-title', info.title))
    card.appendChild(div('cl-fatal-text', info.text))
    const btn = document.createElement('button')
    btn.className = 'cl-fatal-btn'
    btn.textContent = '重新加载'
    btn.addEventListener('click', () => {
      btn.disabled = true
      btn.textContent = '正在重新加载…'
      try { (info.onRetry ?? (() => location.reload()))() } catch { location.reload() }
    })
    card.appendChild(btn)
    card.appendChild(div('cl-fatal-code', `错误代码：${info.code}`))
    root.appendChild(card)
    // 触摸 / 按键别落到下面的游戏上
    for (const type of ['pointerdown', 'pointerup', 'touchstart', 'touchend', 'mousedown', 'mouseup', 'keydown', 'keyup', 'wheel']) {
      root.addEventListener(type, e => e.stopPropagation())
    }
    document.body.appendChild(root)
  } catch { /* 连 DOM 都建不了就算了 */ }
}

function div(className: string, text?: string): HTMLDivElement {
  const node = document.createElement('div')
  node.className = className
  if (text) node.textContent = text
  return node
}
