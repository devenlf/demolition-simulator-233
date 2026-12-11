// 电脑键鼠输入（≈ 原版 main.lua HandleKeys + 鼠标视角）：WASD 走、空格跳、鼠标左键出手、1–9 换工具、鼠标转视角（点画面锁定指针）。
// 手机触控走 ui/touchpad.ts，两边汇总成同一份 InputFrame 交给主循环。
export interface InputFrame {
  /** 左右、前后（前为正），-1..1 */
  mx: number
  mz: number
  /** 视角增量（度）：右转为正、低头为正（原版 pitch 正 = 低头） */
  dyaw: number
  dpitch: number
  /** 出手键按着 */
  fire: boolean
  /** 这一帧按了跳 */
  jump: boolean
  /** 这一帧按了的数字键（1–9），没有为 0 */
  slot: number
  /** 这一帧按下的其他键（小写 key 名） */
  pressed: Set<string>
}

export class Keys {
  private down = new Set<string>()
  private pressedNow = new Set<string>()
  private lookX = 0
  private lookY = 0
  private mouseDown = false
  private locked = false
  sens = 0.11       // 原版 Config.Player.mouseSens（度 / 像素）
  enabled = true

  constructor(private canvas: HTMLElement | null) {
    if (typeof window === 'undefined') return
    window.addEventListener('keydown', e => {
      const k = e.key.toLowerCase()
      if (!this.down.has(k)) this.pressedNow.add(k)
      this.down.add(k)
      if (k === ' ' || k === 'tab' || k.startsWith('arrow')) e.preventDefault()
    })
    window.addEventListener('keyup', e => { this.down.delete(e.key.toLowerCase()) })
    window.addEventListener('blur', () => { this.down.clear(); this.mouseDown = false })
    const el = canvas ?? document.body
    el.addEventListener('mousedown', e => {
      if (!this.enabled) return
      if (e.button === 0) this.mouseDown = true
      if (!this.locked && (el as any).requestPointerLock) {
        try { (el as any).requestPointerLock() } catch { /* 有的浏览器不让 */ }
      }
    })
    window.addEventListener('mouseup', e => { if (e.button === 0) this.mouseDown = false })
    window.addEventListener('mousemove', e => {
      if (!this.enabled) return
      // 锁了指针：随便动；没锁：按住左键拖也能转（无头测试 / 不让锁的浏览器）
      if (this.locked || this.mouseDown) {
        this.lookX += e.movementX || 0
        this.lookY += e.movementY || 0
      }
    })
    document.addEventListener('pointerlockchange', () => { this.locked = document.pointerLockElement === el })
  }

  /** 读这一帧并清掉一次性的状态 */
  frame(out: InputFrame): InputFrame {
    const d = this.down
    const on = this.enabled
    out.mx = on ? (d.has('d') || d.has('arrowright') ? 1 : 0) - (d.has('a') || d.has('arrowleft') ? 1 : 0) : 0
    out.mz = on ? (d.has('w') || d.has('arrowup') ? 1 : 0) - (d.has('s') || d.has('arrowdown') ? 1 : 0) : 0
    out.dyaw = on ? this.lookX * this.sens : 0
    out.dpitch = on ? this.lookY * this.sens : 0
    out.fire = on && this.mouseDown
    out.jump = on && this.pressedNow.has(' ')
    out.slot = 0
    out.pressed.clear()
    for (const k of this.pressedNow) {
      out.pressed.add(k)
      if (k.length === 1 && k >= '1' && k <= '9') out.slot = k.charCodeAt(0) - 48
    }
    this.lookX = this.lookY = 0
    this.pressedNow.clear()
    return out
  }

  /** 测试用：模拟按键 */
  press(k: string, held: boolean) {
    if (held) { if (!this.down.has(k)) this.pressedNow.add(k); this.down.add(k) } else this.down.delete(k)
  }
  setFire(on: boolean) { this.mouseDown = on }
  addLook(dx: number, dy: number) { this.lookX += dx; this.lookY += dy }
}

export function newInputFrame(): InputFrame {
  return { mx: 0, mz: 0, dyaw: 0, dpitch: 0, fire: false, jump: false, slot: 0, pressed: new Set() }
}
