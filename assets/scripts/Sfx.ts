// 音效（≈ 原版 Game/Sfx.lua + Game/SfxList.lua + urhox-libs/Audio/SoundPlayer 里用到的那部分），Cocos AudioSource 实现。
// 文件：assets/resources/sound/<名字>_<变体>.mp3（原版离线渲染的 WAV 转成 mp3）；清单缺的变体跳过不报错。
//
// 照原版搬过来的规则：
//   - REG：每个名字的总线（Hit 12 声部 / World 12 / Ui 6）、同名上限 max、优先级 priority、音量 gain；
//     没写的取 SoundPlayer 默认（max 4、priority 0、gain 1、gainJitter 0.08）。
//   - 选声部（SoundPlayer PickVoice）：同名已到上限 → 抢同名最老的；否则空闲声部；否则抢优先级 ≤ 新音效里最低、最老的；都不行就不播。
//   - 变体轮换（NextVariant）：依次轮换，3 个以上变体时 30% 概率跳一个。
//   - Sfx.Play 的 minGap：同名 minGap 秒内只播一次（默认 0.03 秒）。
//   - 增益 = opts.gain × REG.gain × (1 − 随机 0..gainJitter) × 总音量。
//   - 循环声（电锤 drill_loop / 风镐 jack_loop / 切割机 cutter_loop / 吸渣机 drill_loop·engine_loop / 引擎 engine_loop /
//     粉碎机 grinder_loop）：从随机位置开始，音量按 6/s 平滑淡入；stop(fade) 线性淡出（默认 0.18 秒）后停。
//   - 音高（SoundPlayer Start 第 472 行）：opts.pitch × (1 ± 随机 pitchJitter)（拾取声 ±12%、其余 ±3.5%），夹在 0.25–4，按播放速率变（同原版改 frequency，
//     时长跟着变）。Cocos AudioSource 没有公开接口：给网页播放器（pal/audio/web AudioPlayerWeb）原型的 _startSourceNode 打补丁，
//     每次新建 AudioBufferSourceNode 后设 playbackRate；声部换了 clip、播放器还在异步加载时，速率按 url 排队，加载好真正开播时取走。
//     循环声不设（恒 1，原版循环声也没传 pitch）。DOM 播放器（不支持 WebAudio 时）直接设 audio.playbackRate。
//
// H5 音频解锁：浏览器在第一次用户手势前不让 AudioContext 出声。Cocos 自己只在 GameCanvas 上等 touchend / mouseup，
// 而本作的按钮都是盖在画布上的 DOM（ui/DomUi），点按钮碰不到画布。这里在 window 上（捕获阶段）听
// touchend / mouseup / pointerup / click / keydown：手势里用一个静音的 playOneShot 让 Cocos 在手势内 resume AudioContext。
// 解锁之前的一次性音效直接丢掉（否则解锁那一刻会一起响）；页面回前台后（iOS 可能挂起 AudioContext）同样等下一次手势再踢一次。
// （大海捞针 233 版靠 Cocos 自带的画布监听 + 点按钮音效碰巧在手势里解锁；这里把它做成显式的。）
//
// 用法（主循环）：
//   const sfx = new Sfx(this.node); await sfx.load()
//   setHooks({ sfx: (name, opts) => sfx.play(name, opts) })
//   const h = sfx.loop('drill_loop', 0.6); … h?.stop(0.12)
//   sfx.setVolume(prefs.sfx); sfx.setMuted(prefs.mute)
//   platform.bindAudio(sfx)            // 看广告 / 切后台时 setPaused(true)
import { AudioClip, AudioSource, Node, resources } from 'cc'

/** 原版 Game/SfxList.lua（pipeline/audio/render_sfx.py 生成）：每个音效的变体数、是否循环 */
export const SFX_LIST: Readonly<Record<string, { variants: number; loop: boolean }>> = {
  alert_chirp_high: { variants: 1, loop: false },
  body_hit: { variants: 1, loop: false },
  coin_ding: { variants: 3, loop: false },
  collapse_big: { variants: 2, loop: false },
  cutter_loop: { variants: 1, loop: true },
  drill_loop: { variants: 1, loop: true },
  engine_loop: { variants: 1, loop: true },
  explosion: { variants: 2, loop: false },
  grinder_loop: { variants: 1, loop: true },
  impact_concrete: { variants: 3, loop: false },
  impact_glass: { variants: 1, loop: false },
  impact_metal: { variants: 3, loop: false },
  impact_wood: { variants: 2, loop: false },
  jack_loop: { variants: 1, loop: true },
  pickup_pop: { variants: 3, loop: false },
  rubble_fall: { variants: 3, loop: false },
  stamp: { variants: 2, loop: false },
  ui_click: { variants: 1, loop: false },
  whoosh: { variants: 3, loop: false },
}

type Bus = 'Hit' | 'World' | 'Ui'

interface Reg {
  bus: Bus
  max: number
  priority: number
  gain: number
  /** 一次性音效的音高抖动（SoundPlayer 默认 0.035） */
  pitchJitter: number
  gainJitter: number
}

/** 原版 Game/Sfx.lua 的 REG（第 28–48 行） */
const REG_RAW: Record<string, Partial<Reg> & { bus: Bus }> = {
  impact_wood: { bus: 'Hit', max: 4, priority: 6, gain: 0.9 },
  impact_concrete: { bus: 'Hit', max: 4, priority: 6, gain: 0.9 },
  impact_metal: { bus: 'Hit', max: 2, priority: 5, gain: 0.5 },
  impact_glass: { bus: 'Hit', max: 3, priority: 5, gain: 0.6 },
  body_hit: { bus: 'Hit', max: 3, priority: 5, gain: 0.6 },
  whoosh: { bus: 'Hit', max: 2, priority: 2, gain: 0.6 },
  explosion: { bus: 'World', max: 4, priority: 10, gain: 1.0 },
  rubble_fall: { bus: 'World', max: 3, priority: 5, gain: 0.8 },
  collapse_big: { bus: 'World', max: 2, priority: 9, gain: 1.0 },
  drill_loop: { bus: 'World' },
  jack_loop: { bus: 'World' },
  cutter_loop: { bus: 'World' },
  engine_loop: { bus: 'World' },
  grinder_loop: { bus: 'World' },
  alert_chirp_high: { bus: 'Ui', max: 2, priority: 6, gain: 0.6 },
  pickup_pop: { bus: 'Ui', max: 3, priority: 2, gain: 0.35, pitchJitter: 0.12 },
  coin_ding: { bus: 'Ui', max: 3, priority: 4, gain: 0.5 },
  ui_click: { bus: 'Ui', max: 2, priority: 3, gain: 0.6 },
  stamp: { bus: 'Ui', max: 2, priority: 6, gain: 0.9 },
}

/** SoundPlayer.Register 的默认值 */
const REG: Record<string, Reg> = {}
for (const k of Object.keys(REG_RAW)) {
  const r = REG_RAW[k]
  REG[k] = { bus: r.bus, max: r.max ?? 4, priority: r.priority ?? 0, gain: r.gain ?? 1, pitchJitter: r.pitchJitter ?? 0.035, gainJitter: r.gainJitter ?? 0.08 }
}

/** 原版 Sfx.Init：SoundPlayer.Init({ voices = { Hit = 12, World = 12, Ui = 6 } }) */
const VOICES: Record<Bus, number> = { Hit: 12, World: 12, Ui: 6 }
/** Sfx.Play 默认的同名最小间隔（秒） */
const DEFAULT_MIN_GAP = 0.03
/** 循环声淡入速率（SoundPlayer Loop smoothing 默认 6/s）、默认淡出秒数 */
const LOOP_SMOOTHING = 6
const DEFAULT_STOP_FADE = 0.18
const TICK_MS = 33
/**
 * Cocos web 同时最多 24 个在播（AudioPlayer.maxAudioChannel），超了就停掉最老的一个——往往是开了很久的循环声。
 * 所以一次性音效的声部总数压在 24 − 循环声数 − 2 以内：满了只能抢本总线里的声部，不再占新的。
 */
const MAX_CHANNELS = 24

export interface SfxPlayOpts {
  gain?: number
  /** 同名最小间隔（秒），默认 0.03 */
  minGap?: number
  /** 音高倍数（× 随机抖动，按播放速率变） */
  pitch?: number
}

/** SoundPlayer MIN_PITCH / MAX_PITCH */
const MIN_PITCH = 0.25
const MAX_PITCH = 4
/** 声部换 clip 后播放器还在加载：url → 待用的速率（先进先出） */
const pendingRates = new Map<string, number[]>()
let ratePatched = false

/** 给网页播放器原型打补丁（第一次拿到一个真的播放器实例时打一次；引擎没混淆属性名，build.mjs mangleProperties: false） */
function patchRatePlayer(inner: any): void {
  if (ratePatched || !inner) return
  const proto = Object.getPrototypeOf(inner)
  if (!proto || typeof proto._startSourceNode !== 'function') return
  const orig = proto._startSourceNode
  proto._startSourceNode = function (this: any, ...a: unknown[]) {
    const r = orig.apply(this, a)
    let rate: number | undefined = this.__sfxRate
    this.__sfxRate = undefined
    if (rate === undefined && typeof this._src === 'string') {
      const q = pendingRates.get(this._src)
      if (q && q.length) rate = q.shift()
    }
    const node = this._sourceNode
    if (node && node.playbackRate) node.playbackRate.value = rate ?? 1
    return r
  }
  ratePatched = true
}

/** 这一次播放用的速率：播放器已经就绪就挂在它身上，不然按 url 排队 */
function setPlayRate(src: AudioSource, clip: AudioClip, rate: number): void {
  const inner = (src as any)._player?._player
  if (inner) {
    patchRatePlayer(inner)
    if (inner._domAudio) {
      try { inner._domAudio.preservesPitch = false; inner._domAudio.playbackRate = rate } catch { /* 老浏览器不支持就算了 */ }
      return
    }
    if ((src as any)._isLoaded !== false) { inner.__sfxRate = rate; return }
  }
  const url: string | undefined = (clip as any)?._nativeAsset?.url
  if (!url || Math.abs(rate - 1) < 1e-4) return
  let q = pendingRates.get(url)
  if (!q) { q = []; pendingRates.set(url, q) }
  q.push(rate)
  if (q.length > 8) q.shift()
}

export interface SfxLoopHandle {
  /** 线性淡出 fade 秒（默认 0.18，0 = 立即）后停 */
  stop(fade?: number): void
  /** 改目标音量（平滑跟随） */
  setGain(gain: number): void
  readonly alive: boolean
}

interface Voice {
  src: AudioSource
  name: string
  priority: number
  start: number
  end: number
}

interface LoopState {
  name: string
  src: AudioSource
  target: number
  gain: number
  alive: boolean
  fade: number
  fadeFrom: number
  fadeT: number
}

const now = () => (typeof performance !== 'undefined' && typeof performance.now === 'function' ? performance.now() : Date.now()) / 1000
const clamp01 = (v: number) => (v > 1 ? 1 : v > 0 ? v : 0)

export class Sfx {
  private readonly root: Node
  /** 已加载的变体（按变体号排好，缺的不在里面） */
  private readonly clips = new Map<string, AudioClip[]>()
  private readonly voices: Record<Bus, Voice[]> = { Hit: [], World: [], Ui: [] }
  /** 循环声用的 AudioSource（停了还回来复用，clip 不变时不用重新建播放器） */
  private readonly loopSources: AudioSource[] = []
  private readonly loops = new Set<LoopState>()
  private readonly lastPlay = new Map<string, number>()
  private readonly nextVariant = new Map<string, number>()
  /** 解锁用（静音 playOneShot） */
  private readonly kickSrc: AudioSource
  private volume = 1
  private muted = false
  private paused = false
  private ready = false
  /** 有过用户手势（之前的一次性音效丢掉） */
  private unlocked = false
  /** 下一次手势时要不要再踢一次 AudioContext */
  private needKick = true
  private timer: ReturnType<typeof setInterval> | null = null
  private lastTick = 0
  private removeGesture: (() => void) | null = null

  constructor(root: Node) {
    this.root = new Node('Sfx')
    this.root.parent = root
    for (const bus of Object.keys(VOICES) as Bus[]) {
      for (let i = 0; i < VOICES[bus]; i++) {
        const src = this.newSource(`${bus}${i}`)
        this.voices[bus].push({ src, name: '', priority: 0, start: 0, end: 0 })
      }
    }
    this.kickSrc = this.newSource('Kick')
    this.armGesture()
  }

  private newSource(name: string): AudioSource {
    const n = new Node(name)
    n.parent = this.root
    const src = n.addComponent(AudioSource)
    src.playOnAwake = false
    src.loop = false
    return src
  }

  /** 按 SfxList 加载全部变体（resources/sound/<名字>_<n>）；缺的跳过，单个失败不影响别的 */
  async load(): Promise<void> {
    const jobs: Promise<void>[] = []
    const slots = new Map<string, (AudioClip | null)[]>()
    for (const name of Object.keys(SFX_LIST)) {
      const n = SFX_LIST[name].variants
      const arr: (AudioClip | null)[] = new Array(n).fill(null)
      slots.set(name, arr)
      for (let v = 1; v <= n; v++) {
        const path = `sound/${name}_${v}`
        let info: unknown = null
        try { info = resources.getInfoWithPath(path, AudioClip) } catch { info = null }
        if (!info) continue
        jobs.push(new Promise<void>(resolve => {
          try {
            resources.load(path, AudioClip, (err, clip) => {
              if (!err && clip) arr[v - 1] = clip
              resolve()
            })
          } catch {
            resolve()
          }
        }))
      }
    }
    await Promise.all(jobs)
    for (const [name, arr] of slots) {
      const got = arr.filter((c): c is AudioClip => !!c)
      if (got.length) this.clips.set(name, got)
    }
    this.ready = true
  }

  /** 加载完了没有（没加载完时 play / loop 静默） */
  get isReady(): boolean {
    return this.ready
  }

  /** 原版注册过的音效名（测试 / 对照用） */
  static names(): string[] {
    return Object.keys(REG).sort()
  }

  // -------------------------------------------------------------------------- 一次性音效
  /** ≈ Sfx.Play(name, { gain, minGap, pitch })；没加载完、名字不认识、在静音 / 暂停都静默 */
  play(name: string, opts?: SfxPlayOpts): void {
    if (!this.ready) return
    const reg = REG[name]
    // 循环声的名字也能当一次性播一遍（原版 SoundPlayer.Play 不分；轨道炮 railgun.lua 第 288 / 431 行 Play("cutter_loop")，片子 1 秒）
    if (!reg) return
    const t = now()
    const gap = typeof opts?.minGap === 'number' && opts.minGap >= 0 ? opts.minGap : DEFAULT_MIN_GAP
    const last = this.lastPlay.get(name)
    if (last !== undefined && t - last < gap) return
    this.lastPlay.set(name, t)
    if (!this.unlocked || this.paused || this.muted || this.volume <= 0.001) return
    const list = this.clips.get(name)
    if (!list || !list.length) return
    const clip = list[this.pickVariant(name, list.length)]
    const g = typeof opts?.gain === 'number' && opts.gain >= 0 ? opts.gain : 1
    const gain = clamp01(this.volume * g * reg.gain * (1 - Math.random() * reg.gainJitter))
    if (gain <= 0.001) return
    let busy = 0
    for (const bus of Object.keys(this.voices) as Bus[]) for (const v of this.voices[bus]) if (v.end > t) busy++
    const allowFree = busy < Math.max(4, MAX_CHANNELS - this.loops.size - 2)
    const voice = this.pickVoice(this.voices[reg.bus], name, reg.max, reg.priority, t, clip, allowFree)
    if (!voice) return
    const p0 = typeof opts?.pitch === 'number' && opts.pitch > 0 ? opts.pitch : 1
    const rate = Math.min(MAX_PITCH, Math.max(MIN_PITCH, p0 * (1 + (Math.random() * 2 - 1) * reg.pitchJitter)))
    let dur = 1
    try { dur = clip.getDuration() || 1 } catch { dur = 1 }
    dur /= rate
    try {
      const src = voice.src
      if (voice.end > t) src.stop() // 抢占：先停掉这个声部上还在响的
      if (src.clip !== clip) src.clip = clip
      src.loop = false
      src.volume = gain
      setPlayRate(src, clip, rate)
      src.play()
    } catch {
      return
    }
    voice.name = name
    voice.priority = reg.priority
    voice.start = t
    voice.end = t + dur
  }

  /** SoundPlayer NextVariant：依次轮换，3 个以上时 30% 跳一个（返回 0 基下标） */
  private pickVariant(name: string, count: number): number {
    if (count <= 1) return 0
    const skip = count > 2 && Math.random() < 0.3 ? 1 : 0
    const index = ((this.nextVariant.get(name) ?? 0) + 1 + skip) % count
    this.nextVariant.set(name, index)
    return index
  }

  /**
   * SoundPlayer PickVoice（空闲声部里优先挑上次就是这个 clip 的，省掉换 clip 重建播放器）；
   * allowFree = false（全局在播数到顶）时空闲声部不能用，只能抢。
   */
  private pickVoice(pool: Voice[], name: string, max: number, priority: number, t: number, clip: AudioClip, allowFree: boolean): Voice | null {
    let free: Voice | null = null
    let freeSame: Voice | null = null
    let oldestSame: Voice | null = null
    let weakest: Voice | null = null
    let same = 0
    for (const v of pool) {
      if (v.end <= t) {
        if (!free) free = v
        if (!freeSame && v.src.clip === clip) freeSame = v
        continue
      }
      if (v.name === name) {
        same++
        if (!oldestSame || v.start < oldestSame.start) oldestSame = v
      }
      if (!weakest || v.priority < weakest.priority || (v.priority === weakest.priority && v.start < weakest.start)) weakest = v
    }
    if (same >= max) return oldestSame
    if (allowFree && freeSame) return freeSame
    if (allowFree && free) return free
    if (weakest && weakest.priority <= priority) return weakest
    return null
  }

  // -------------------------------------------------------------------------- 循环声
  /** ≈ Sfx.Loop(name, gain)：返回句柄（stop(fade)）；没加载 / 不认识返回 null */
  loop(name: string, gain = 1): SfxLoopHandle | null {
    if (!this.ready || !REG[name]) return null
    const list = this.clips.get(name)
    if (!list || !list.length) return null
    const clip = list[0]
    let src = this.loopSources.find(s => s.clip === clip)
    if (src) this.loopSources.splice(this.loopSources.indexOf(src), 1)
    else src = this.loopSources.pop() || this.newSource('Loop')
    const st: LoopState = {
      name, src, target: Math.max(0, Number(gain) || 0) * REG[name].gain, gain: 0, alive: true, fade: 0, fadeFrom: 0, fadeT: 0,
    }
    try {
      if (src.clip !== clip) src.clip = clip
      src.loop = true
      src.volume = 0
      let dur = 0
      try { dur = clip.getDuration() } catch { dur = 0 }
      if (dur > 0.2) src.currentTime = Math.random() * dur * 0.95 // 原版：从随机位置开始
      src.play()
    } catch {
      this.loopSources.push(src)
      return null
    }
    this.loops.add(st)
    this.ensureTimer()
    const self = this
    return {
      stop(fade?: number) { self.stopLoop(st, fade) },
      setGain(g: number) { if (st.alive) st.target = Math.max(0, Number(g) || 0) * REG[name].gain },
      get alive() { return st.alive },
    }
  }

  private stopLoop(st: LoopState, fade?: number) {
    if (!st.alive) return
    st.alive = false
    const f = typeof fade === 'number' && fade >= 0 ? fade : DEFAULT_STOP_FADE
    if (f <= 0 || st.gain <= 0.001) {
      this.releaseLoop(st)
      return
    }
    st.fade = f
    st.fadeFrom = st.gain
    st.fadeT = 0
    this.ensureTimer()
  }

  private releaseLoop(st: LoopState) {
    st.alive = false
    if (!this.loops.delete(st)) return
    try { st.src.stop() } catch { /* 已经停了 */ }
    this.loopSources.push(st.src)
  }

  private loopVolume(st: LoopState): number {
    if (this.muted || this.paused) return 0
    return clamp01(st.gain * this.volume)
  }

  private ensureTimer() {
    if (this.timer !== null || !this.loops.size) return
    this.lastTick = now()
    this.timer = setInterval(() => this.tick(), TICK_MS)
  }

  /** 循环声的淡入 / 淡出（≈ SoundPlayer UpdateLoops）；没有循环声时停表 */
  private tick() {
    const t = now()
    const dt = Math.min(0.25, Math.max(0, t - this.lastTick))
    this.lastTick = t
    const k = 1 - Math.exp(-dt * LOOP_SMOOTHING)
    for (const st of Array.from(this.loops)) {
      if (st.alive) {
        st.gain += (st.target - st.gain) * k
      } else {
        st.fadeT += dt
        st.gain = st.fadeFrom * Math.max(0, 1 - st.fadeT / st.fade)
        if (st.fadeT >= st.fade) {
          this.releaseLoop(st)
          continue
        }
      }
      try { st.src.volume = this.loopVolume(st) } catch { /* 节点没了 */ }
    }
    if (!this.loops.size && this.timer !== null) {
      clearInterval(this.timer)
      this.timer = null
    }
  }

  private applyLoopVolumes() {
    for (const st of this.loops) {
      try { st.src.volume = this.loopVolume(st) } catch { /* 节点没了 */ }
    }
  }

  // -------------------------------------------------------------------------- 总控
  /** 音效总音量 0..1（原版 Prefs.sfx → audio:SetMasterGain） */
  setVolume(v: number) {
    this.volume = clamp01(Number(v))
    this.applyLoopVolumes()
  }

  /** 静音（原版 Prefs.mute）：一次性音效不播，循环声音量归零但保持句柄 */
  setMuted(m: boolean) {
    this.muted = m === true
    this.applyLoopVolumes()
  }

  /**
   * 平台层用：看激励视频 / 切后台时暂停（停掉一次性音效、循环声静音），回来恢复。
   * 和玩家的静音设置互不覆盖（两个都关才出声）。
   */
  setPaused(p: boolean) {
    this.paused = p === true
    if (this.paused) this.stopVoices()
    this.applyLoopVolumes()
  }

  private stopVoices() {
    for (const bus of Object.keys(this.voices) as Bus[]) {
      for (const v of this.voices[bus]) {
        if (v.end > now()) {
          try { v.src.stop() } catch { /* 已经停了 */ }
        }
        v.end = 0
      }
    }
  }

  /** 全停：一次性音效立即停、循环声立即停（句柄作废） */
  stopAll() {
    this.stopVoices()
    for (const st of Array.from(this.loops)) this.releaseLoop(st)
  }

  // -------------------------------------------------------------------------- H5 音频解锁
  private armGesture() {
    if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') {
      this.unlocked = true
      return
    }
    const onGesture = () => {
      if (!this.needKick) return
      const first = this.clips.values().next().value as AudioClip[] | undefined
      const clip = this.clips.get('ui_click')?.[0] || first?.[0]
      if (!clip) return // 还没加载完：下一次手势再踢（在那之前的一次性音效照样丢）
      this.needKick = false
      this.unlocked = true
      try { this.kickSrc.playOneShot(clip, 0) } catch { /* 解锁失败不影响游戏 */ }
    }
    // 回前台：iOS 可能把 AudioContext 挂起（interrupted），下一次手势前不出一次性音效、手势里再踢一次
    const onVisible = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
        this.unlocked = false
        this.needKick = true
      }
    }
    const types = ['touchend', 'mouseup', 'pointerup', 'click', 'keydown']
    for (const t of types) window.addEventListener(t, onGesture, true)
    if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onVisible)
    this.removeGesture = () => {
      for (const t of types) window.removeEventListener(t, onGesture, true)
      if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onVisible)
    }
  }

  /** 拆掉（场景销毁时） */
  destroy() {
    this.stopAll()
    if (this.timer !== null) clearInterval(this.timer)
    this.timer = null
    this.removeGesture?.()
    this.removeGesture = null
    try { this.root.destroy() } catch { /* 已经销毁 */ }
  }
}
