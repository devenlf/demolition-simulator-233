// 规则层对外的「副作用出口」：提示条、飘字、音效、埋点、界面刷新。
// 原版这些散在 Hud / Sfx / AdService.LogEvent 里，规则代码直接调；这里改成一张可替换的表，
// 纯逻辑模块只调 hooks.xxx，集成层（Boot.ts / ui/）启动时把真实现填进来，node 测试里保持空实现或换成记录器。

/** 提示颜色（≈ Hud.GOLD / GOOD / WARN / WHITE） */
export type ToastKind = 'gold' | 'good' | 'warn' | 'white'

/** 世界坐标（米） */
export interface Vec3 { x: number; y: number; z: number }

export interface GameHooks {
  /** 底部提示条（≈ Hud.Toast(text, color, 秒, opts)）；opts.deferOnModal = 弹窗开着先挂起、关了再出（原版 1.0.30 爬塔进层提示） */
  toast(text: string, kind: ToastKind, sec: number, opts?: { deferOnModal?: boolean }): void
  /** 世界里的飘字（≈ Hud.Float(pos, text, color, 字号)）；pos 为空 = 准星前方 2 米（原版 Player.EyePos() + AimDir() * 2） */
  float(pos: Vec3 | null, text: string, kind: ToastKind, size: number): void
  /** 左上金币跳一下（≈ Hud.PulseCoins） */
  pulseCoins(): void
  /** 音效（≈ Sfx.Play(name, opts)） */
  sfx(name: string, opts?: { gain?: number; minGap?: number; pitch?: number }): void
  /** 埋点（≈ AdService.LogEvent(event, params)） */
  logEvent(event: string, params: Record<string, unknown>): void
  /** 震屏（≈ Player.AddTrauma） */
  trauma(amount: number): void
}

const noop = () => {}

/** 集成层启动时覆盖这些字段；默认全是空实现（node 测试里不出声） */
export const hooks: GameHooks = {
  toast: noop,
  float: noop,
  pulseCoins: noop,
  sfx: noop,
  logEvent: noop,
  trauma: noop,
}

/** 换掉一部分出口（测试里装记录器用），返回旧的那些，方便还原 */
export function setHooks(h: Partial<GameHooks>): Partial<GameHooks> {
  const old: Partial<GameHooks> = {}
  for (const k of Object.keys(h) as (keyof GameHooks)[]) {
    ;(old as any)[k] = hooks[k]
    ;(hooks as any)[k] = h[k]
  }
  return old
}

/** 千分位整数（≈ Hud.Format：先四舍五入，再每三位加逗号） */
export function formatNum(n: number): string {
  const v = Math.floor(n + 0.5)
  const neg = v < 0
  const s = String(neg ? -v : v)
  let out = ''
  for (let i = 0; i < s.length; i++) {
    if (i > 0 && (s.length - i) % 3 === 0) out += ','
    out += s[i]
  }
  return neg ? '-' + out : out
}

/** 「03:25」格式（≈ Contract.FormatTime：向上取整到秒） */
export function formatTime(s: number): string {
  const v = Math.max(0, Math.ceil(s))
  const m = Math.floor(v / 60)
  const sec = v % 60
  return (m < 10 ? '0' + m : String(m)) + ':' + (sec < 10 ? '0' + sec : String(sec))
}
