// ≈ Game/Prefs.lua：玩家偏好（音效音量 / 静音、画质、帧率、震动、合同条收起、拆除区光墙）。单独一个小存档，重置进度不清。
// 233 版改动：
//   · 不自己读写文件：平台层注入 Prefs.storage = { getItem, setItem }（本机存储，键 PREFS_KEY，JSON）；没注入就只在内存里。
//   · 音量 / 画质 / 帧率怎么生效由集成层注入 Prefs.onApply（原版 ApplyAudio → audio:SetMasterGain、ApplyQuality → 阴影、
//     ApplyFps → engine.maxFps）；震动由集成层注入 Prefs.vibrateImpl（原版 sdk:VibrateShort）。
//   · applySetting(key, value)：设置面板（ui/panels.ts SettingsPanel → UiCallbacks.onSetting）每个控件改什么，照 Settings.lua。
// 不 import 'cc'、不碰 DOM。
import type { SettingKey } from '../ui/view'
import { State } from '../game/state'

/** 233 版本机存储键（原版文件名 chailou_prefs.json） */
export const PREFS_KEY = 'chailou233.v1.prefs'

export type Quality = 'low' | 'mid' | 'high'
export type VibrateKind = 'light' | 'medium' | 'heavy'

/** 存档里的偏好（≈ Prefs.Save 写的那几项） */
export interface PrefsData {
  /** 音效音量 0..1 */
  sfx: number
  mute: boolean
  quality: Quality
  /** null = 不改引擎默认；30 / 60 */
  fps: 30 | 60 | null
  vibrate: boolean
  /** 顶部合同条收起成一行（Hud.SetContractMini 记进来） */
  hudMini: boolean
  /** 拆除区光墙（设置 → 画面 可关；原版 bf6a7dc） */
  lightWall: boolean
}

/** 平台层注入的本机存储（localStorage 的形状） */
export interface PrefsStorage {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

/** onApply 的第二个参数：这次改的是哪一项（all = 启动时 applyAll） */
export type PrefsApplyWhat = 'audio' | 'quality' | 'fps' | 'all'

/** 视角灵敏度范围（Settings.lua 第 104 行滑条 0.4..2.5） */
const SENS_MIN = 0.4
const SENS_MAX = 2.5

export const Prefs = {
  // ------------------------------------------------------------------ 值（默认值照 Prefs.lua 第 4–12 行）
  sfx: 1.0,
  mute: false,
  quality: 'high' as Quality,
  fps: null as 30 | 60 | null,
  vibrate: true,
  hudMini: false,
  lightWall: true,

  // ------------------------------------------------------------------ 平台层注入
  /** 本机存储；null = 只在内存里 */
  storage: null as PrefsStorage | null,
  /** 真正的震动（原版 sdk:VibrateShort(kind)）；不注入就不震 */
  vibrateImpl: undefined as ((kind: VibrateKind) => void) | undefined,
  /** 应用音量 / 画质 / 帧率（原版 ApplyAudio / ApplyQuality / ApplyFps）；what 说明这次改的是哪一项 */
  onApply: undefined as ((p: PrefsData, what: PrefsApplyWhat) => void) | undefined,
  /** 当前时间（秒）；震动限频用，测试换成假的钟 */
  now: (): number => Date.now() / 1000,

  /** 上次震动的时间（秒；≈ Prefs.lastVibrate_） */
  lastVibrate: null as number | null,

  /** 现在的偏好（可直接 JSON 化） */
  data(): PrefsData {
    return { sfx: Prefs.sfx, mute: Prefs.mute, quality: Prefs.quality, fps: Prefs.fps, vibrate: Prefs.vibrate, hudMini: Prefs.hudMini,
      lightWall: Prefs.lightWall }
  },

  /** 实际音量（≈ Prefs.ApplyAudio 第 48 行：静音 = 0） */
  gain(): number {
    return Prefs.mute ? 0.0 : Prefs.sfx
  },

  /** ≈ Prefs.lua 第 18 行 Prefs.Load：读本机存储，坏的项保留默认；返回读到没有 */
  load(): boolean {
    const st = Prefs.storage
    if (!st) return false
    let text: string | null = null
    try {
      text = st.getItem(PREFS_KEY)
    } catch {
      return false
    }
    if (text == null || text === '') return false
    let d: any
    try {
      d = JSON.parse(text)
    } catch {
      return false
    }
    if (!d || typeof d !== 'object' || Array.isArray(d)) return false
    const sfx = num(d.sfx)
    Prefs.sfx = Math.max(0, Math.min(1, sfx ?? 1.0))
    Prefs.mute = d.mute === true
    if (d.quality === 'low' || d.quality === 'mid' || d.quality === 'high') Prefs.quality = d.quality
    const fps = num(d.fps)
    Prefs.fps = fps === 30 || fps === 60 ? fps : null
    Prefs.vibrate = d.vibrate !== false
    Prefs.hudMini = d.hudMini === true
    Prefs.lightWall = d.lightWall !== false
    return true
  },

  /** ≈ Prefs.lua 第 35 行 Prefs.Save：写本机存储（没注入 / 写失败返回 false） */
  save(): boolean {
    const st = Prefs.storage
    if (!st) return false
    try {
      st.setItem(PREFS_KEY, JSON.stringify(Prefs.data()))
      return true
    } catch {
      return false
    }
  },

  /** 应用一项（交给 onApply） */
  apply(what: PrefsApplyWhat) {
    if (Prefs.onApply) Prefs.onApply(Prefs.data(), what)
  },

  /** ≈ Prefs.lua 第 75 行 Prefs.ApplyAll（Settings.Build 里 Load 之后调一次） */
  applyAll() {
    Prefs.apply('all')
  },

  /**
   * ≈ Prefs.lua 第 93 行 Prefs.Vibrate：开着才震；连环爆破时别一直震，0.3 秒内只震一次。
   * 原版用 os.clock()（进程 CPU 时间）计时，这里换成墙钟（Prefs.now），效果一样是「0.3 秒内一次」。
   */
  vibrateNow(kind?: VibrateKind) {
    if (!Prefs.vibrate) return
    const now = Prefs.now()
    if (Prefs.lastVibrate !== null && now - Prefs.lastVibrate < 0.3) return
    Prefs.lastVibrate = now
    if (Prefs.vibrateImpl) {
      try { Prefs.vibrateImpl(kind || 'medium') } catch { /* 不支持的平台不报错 */ }
    }
  },

  /** ≈ Hud.lua 第 519 行 Hud.SetContractMini：合同条收起 / 展开，变了才存 */
  setHudMini(mini: boolean) {
    mini = mini === true
    if (Prefs.hudMini !== mini) {
      Prefs.hudMini = mini
      Prefs.save()
    }
  },

  /** 测试用：回到默认值（不动注入的出口） */
  _resetForTest() {
    Prefs.sfx = 1.0
    Prefs.mute = false
    Prefs.quality = 'high'
    Prefs.fps = null
    Prefs.vibrate = true
    Prefs.hudMini = false
    Prefs.lightWall = true
    Prefs.lastVibrate = null
  },
}

/**
 * ≈ Prefs.Vibrate(kind)。原版 Prefs.vibrate 是开关字段、Prefs.Vibrate 是函数（大小写不同）；TS 里同名会撞，
 * 所以开关仍叫 Prefs.vibrate（布尔），函数是 Prefs.vibrateNow(kind)，另导出这个 vibrate(kind) 方便调用。
 */
export function vibrate(kind?: VibrateKind) {
  Prefs.vibrateNow(kind)
}

function num(v: unknown): number | undefined {
  if (typeof v === 'number') return isFinite(v) ? v : undefined
  if (typeof v === 'string' && v.trim() !== '') {
    const n = Number(v)
    return isFinite(n) ? n : undefined
  }
  return undefined
}

/**
 * 设置面板里一个控件改了（UiCallbacks.onSetting 直接转到这里）≈ Settings.lua 各页控件的 onChange：
 *   sfx（第 75 行）音量 0..1 → Prefs.sfx，应用音量；mute（第 81 行）→ Prefs.mute，应用音量；
 *   quality（第 93 行）low / mid / high → 应用画质；fps（第 98 行）30 / 60 → 应用帧率；
 *   vibrate（第 125 行）→ Prefs.vibrate，打开时轻震一下；
 *   sens（第 105 行）视角灵敏度 → State.pad.sens、State.dirty；stick（第 120 行）float / fixed → State.pad.floating、State.dirty；
 *   lightWall（原版 bf6a7dc 第 111 行）拆除区光墙 → Prefs.lightWall（场景里立刻全显示 / 全藏由 ui-glue 转给 LightWalls.setEnabled）。
 * 原版 Prefs 只在关设置时（Settings.Close 第 292 行）存一次；233 H5 随时可能被切走，这里每改一项就存（存档内容一样）。
 */
export function applySetting(key: SettingKey, value: number | boolean | string): void {
  switch (key) {
    case 'sfx': {
      const v = num(value)
      if (v === undefined) return
      Prefs.sfx = Math.max(0, Math.min(1, v))
      Prefs.apply('audio')
      Prefs.save()
      return
    }
    case 'mute':
      Prefs.mute = value === true
      Prefs.apply('audio')
      Prefs.save()
      return
    case 'quality':
      if (value !== 'low' && value !== 'mid' && value !== 'high') return
      Prefs.quality = value
      Prefs.apply('quality')
      Prefs.save()
      return
    case 'fps': {
      const v = num(value)
      if (v !== 30 && v !== 60) return
      Prefs.fps = v
      Prefs.apply('fps')
      Prefs.save()
      return
    }
    case 'vibrate':
      Prefs.vibrate = value === true
      if (Prefs.vibrate) Prefs.vibrateNow('light')
      Prefs.save()
      return
    case 'sens': {
      const v = num(value)
      if (v === undefined) return
      State.pad.sens = Math.max(SENS_MIN, Math.min(SENS_MAX, v))
      State.dirty = true
      return
    }
    case 'stick':
      // 界面给 'float' | 'fixed'（Theme.Tabs 的 key）；也认布尔（true = 浮动）
      State.pad.floating = value === true || value === 'float'
      State.dirty = true
      return
    case 'lightWall':
      Prefs.lightWall = value === true
      Prefs.save()
      return
  }
}
