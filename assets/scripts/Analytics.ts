// 百度统计（window._hmt）埋点。站点 ID 构建时注入：BAIDU_TONGJI_ID=<32 位> npm run build → index.html 里的
// <script id="baidu-tongji-sdk">（tools/analytics-bootstrap.mjs：先建 _hmt 队列、记 lifecycle/document_start，再异步拉 hm.js）。
// 没注入（本地预览、还没建站点）时 window._hmt 不存在：这里所有调用静默返回——不建队列、不攒事件、不报错。
//
// 只上报聚合用的固定词：页面路径、合同 / 工具 / 点位 id（[A-Za-z0-9_.:-]，截断 40 字）、整数数值。
// 不上报账号 / uid、订单号、存档内容、错误原文、广告 SDK 的原始回调。
//
// 两种入口：
//   1. logGameEvent(event, params)：给 hooks.logEvent 用。原版 AdService.LogEvent 的事件名（settle、tool_buy、
//      consumable_spend、ad_offer、ad_click、ad_result、crate_open、crate_reward、training_step …）在这里翻译成
//      百度的 _trackEvent(category, action, label, value)；另外接几条 233 版主循环补发的事件（load、contract_start、
//      contract_timeout、contract_abandon、iap_entry_view、iap_open），见 logGameEvent 上面的表。
//   2. 直接调：trackPage、trackEvent、startSession / markBackground / markForeground / markPageHide、trackAdSupport、
//      trackIap（PlatformGlue 用）。

// ============================================================================ 底层
interface HmtQueue {
  push(cmd: unknown[]): unknown
}

function hmt(): HmtQueue | null {
  if (typeof window === 'undefined') return null
  const q = (window as Window & { _hmt?: HmtQueue })._hmt
  return q && typeof q.push === 'function' ? q : null
}

function pushHmt(cmd: unknown[]) {
  try {
    const q = hmt()
    if (q) q.push(cmd)
  } catch {
    // 统计永远不能打断游戏
  }
}

/** 页面里接了百度统计没有（构建时注入了 BAIDU_TONGJI_ID） */
export function analyticsEnabled(): boolean {
  return hmt() !== null
}

/** label 清洗：只留 [A-Za-z0-9_.:-]，截断；空了给 other */
function clean(raw: unknown, max = 40): string {
  const s = String(raw ?? '').replace(/[^A-Za-z0-9_.:-]/g, '').slice(0, max)
  return s || 'other'
}

function int(v: unknown): number | undefined {
  const n = Number(v)
  return Number.isFinite(n) ? Math.round(n) : undefined
}

let lastTrackedPage = ''

/** 虚拟页面：/home、/playing/<合同 id>、/result/<合同 id>、/training …（连续两次同一页只报一次） */
export function trackPage(path: string) {
  const raw = String(path || '').trim()
  if (!raw) return
  const parts = raw.split('/').filter(Boolean).map(p => clean(p, 40))
  if (!parts.length) return
  const normalized = '/' + parts.join('/')
  if (normalized === lastTrackedPage) return
  lastTrackedPage = normalized
  pushHmt(['_trackPageview', normalized])
}

export function trackEvent(category: string, action: string, label?: string, value?: number) {
  if (!category || !action) return
  const cmd: unknown[] = ['_trackEvent', category, action]
  if (label !== undefined && label !== '') {
    cmd.push(String(label))
    if (typeof value === 'number' && Number.isFinite(value)) cmd.push(Math.round(value))
  } else if (typeof value === 'number' && Number.isFinite(value)) {
    cmd.push('', Math.round(value))
  }
  pushHmt(cmd)
}

// ============================================================================ 会话：启动、加载里程碑、活跃时长、前后台
type VisitKind = 'first' | 'returning' | 'unknown'
type KvStorage = { getItem(key: string): string | null; setItem(key: string, value: string): unknown }
const VISIT_KEY = 'chailou233.v1.analytics.visited'
/** 报过的里程碑（本机标记，≈ GameGrowth SDK 的「每人每节点只记一次」）：JSON 数组 ["new_user:home", "training:s1_move", …] */
const MILESTONE_KEY = 'chailou233.v1.analytics.milestones'
const ACTIVE_MARKS = [30, 60, 180, 300, 600, 1800]
const LOAD_STAGES = ['engine', 'assets', 'sfx', 'scene', 'home']
const seconds = (ms: number) => Math.max(0, Math.round(ms / 1000))
const clock = () => (typeof performance !== 'undefined' && typeof performance.now === 'function' ? performance.now() : Date.now())

const S = {
  started: false,
  visit: 'unknown' as VisitKind,
  startAt: 0,
  lastAt: 0,
  activeMs: 0,
  segmentMs: 0,
  hidden: false,
  hiddenAt: 0,
  /** 本次运行只报一次的（加载里程碑、活跃时长档位、入口露出） */
  marks: new Set<string>(),
  /** 当前合同（contract_start 到 settle / abandon）：id、本单只报一次的（广告露出）、炸药花费累计 */
  contract: null as null | { id: string; once: Set<string>; spend: Record<string, number> },
  /** 最近一次打开购买弹窗的来源（buy 的结果带上它） */
  iapSource: 'other',
  /** 本机存储（startSession 给的；里程碑去重用） */
  storage: null as KvStorage | null,
  /** 报过的里程碑（第一次用时从本机存储读） */
  milestones: null as Set<string> | null,
}

export function resetAnalyticsForTest() {
  lastTrackedPage = ''
  S.started = false
  S.visit = 'unknown'
  S.startAt = S.lastAt = S.activeMs = S.segmentMs = S.hiddenAt = 0
  S.hidden = false
  S.marks.clear()
  S.contract = null
  S.iapSource = 'other'
  S.storage = null
  S.milestones = null
}

/** 启动（PlatformGlue 建好时调一次）：记 flow/app_start（first / returning 是本机标记，不是账号） */
export function startSession(storage?: KvStorage) {
  if (S.started) return
  S.started = true
  S.startAt = S.lastAt = clock()
  S.storage = storage || null
  S.milestones = null // 有了存储：下次报里程碑时重新读
  try {
    if (storage) {
      S.visit = storage.getItem(VISIT_KEY) ? 'returning' : 'first'
      storage.setItem(VISIT_KEY, '1')
    }
  } catch {
    S.visit = 'unknown'
  }
  trackEvent('flow', 'app_start', S.visit)
}

function checkpoint() {
  if (!S.started) return
  const now = clock()
  const dt = Math.max(0, now - S.lastAt)
  S.lastAt = now
  if (S.hidden) return
  S.activeMs += dt
  S.segmentMs += dt
}

/** 定时调（PlatformGlue 每 10 秒）：活跃时长到 30s / 1m / 3m / 5m / 10m / 30m 各报一次 */
export function tickSession() {
  if (!S.started || S.hidden) return
  checkpoint()
  for (const sec of ACTIVE_MARKS) {
    const mark = `active_${sec}s`
    if (S.activeMs >= sec * 1000 && !S.marks.has(mark)) {
      S.marks.add(mark)
      trackEvent('flow', mark, S.visit, sec)
    }
  }
}

function context(): string {
  return `${S.contract ? 'playing' : 'menu'}:${S.visit}`
}

/** 切后台 */
export function markBackground() {
  if (!S.started || S.hidden) return
  checkpoint()
  trackEvent('flow', 'background', context(), seconds(S.segmentMs))
  S.segmentMs = 0
  S.hidden = true
  S.hiddenAt = S.lastAt
}

/** 回前台 */
export function markForeground() {
  if (!S.started || !S.hidden) return
  const now = clock()
  trackEvent('flow', 'foreground', context(), seconds(now - S.hiddenAt))
  S.hidden = false
  S.lastAt = now
}

/** 页面关掉 / 被回收（pagehide）：报一次本次活跃时长 */
export function markPageHide() {
  if (!S.started || S.marks.has('page_leave')) return
  checkpoint()
  S.marks.add('page_leave')
  trackEvent('flow', 'page_leave', context(), seconds(S.activeMs))
  S.segmentMs = 0
  S.hidden = true
  S.hiddenAt = S.lastAt
}

/** pageshow（bfcache 回来）：允许再报一次 page_leave */
export function markPageShow() {
  S.marks.delete('page_leave')
  markForeground()
}

/** 激励视频能力（启动探测完报一次）：yes = 在 233 乐园里且支持激励视频 */
export function trackAdSupport(supported: boolean) {
  if (S.marks.has('ad_support')) return
  S.marks.add('ad_support')
  trackEvent('ad', 'ad_support', supported ? 'yes' : 'no')
}

/** 出错时在哪一段：首页出来以前算启动（boot），之后算游戏中（play） */
export function fatalStage(): 'boot' | 'play' {
  return S.marks.has('game_ready') ? 'play' : 'boot'
}

/**
 * 游戏没法继续、弹了「重新加载」（迁移验收 P4：上报 flow/fatal/<类型>_<阶段>）：每次运行只报一次。
 * kind：oom 内存不够 / gl_lost WebGL 被收回 / js 脚本出错；value = 打开页面到出错的秒数。不报错误原文。
 */
export function trackFatal(kind: 'oom' | 'gl_lost' | 'js') {
  if (S.marks.has('fatal')) return
  S.marks.add('fatal')
  const sincePage = typeof performance !== 'undefined' && typeof performance.now === 'function' ? performance.now() : clock() - S.startAt
  trackEvent('flow', 'fatal', `${kind}_${fatalStage()}`, seconds(sincePage))
}

/** 加载里程碑：engine / assets / sfx / scene / home（ms = 从启动算起）；home 同时记 game_ready */
function trackLoad(stage: string, ms: number | undefined) {
  const st = LOAD_STAGES.indexOf(stage) >= 0 ? stage : 'other'
  const key = 'load_' + st
  if (S.marks.has(key)) return
  S.marks.add(key)
  // 不给 ms：performance.now() 本身就是从页面开始算的毫秒数
  const sincePage = typeof performance !== 'undefined' && typeof performance.now === 'function' ? performance.now() : clock() - S.startAt
  const v = Math.max(0, Math.round(ms !== undefined ? ms : sincePage))
  trackEvent('lifecycle', key, 'web-mobile', v)
  if (st === 'home' && !S.marks.has('game_ready')) {
    S.marks.add('game_ready')
    trackEvent('lifecycle', 'game_ready', S.visit, v)
  }
}

// ============================================================================ 内购漏斗
export type IapStage =
  | 'entry_view' | 'open' | 'close' | 'buy'
  | 'success' | 'owned' | 'failed' | 'cancelled' | 'unknown' | 'error' | 'storage_error' | 'busy' | 'unavailable'
const IAP_SOURCES = ['home', 'settings', 'crate', 'boost', 'pause', 'other']

/** 内购漏斗：entry_view（入口露出，每个来源每次运行一次）→ open（打开购买弹窗）→ buy（点购买）→ 结果。label = 来源，success 带价格（分） */
export function trackIap(stage: IapStage, source?: string, priceFen?: number) {
  const src = source && IAP_SOURCES.indexOf(source) >= 0 ? source : (stage === 'entry_view' || stage === 'open' ? 'other' : S.iapSource)
  if (stage === 'entry_view') {
    const key = 'iap_view:' + src
    if (S.marks.has(key)) return
    S.marks.add(key)
  }
  if (stage === 'open') S.iapSource = src
  trackEvent('iap', stage, src, stage === 'success' ? priceFen : undefined)
}

// ============================================================================ 原版 LogEvent → 百度
const PLACEMENTS = ['crate_weapon', 'crate_boost', 'overtime', 'free_upgrade', 'upgrade_max', 'tool_free', 'free_upkeep', 'start_supply', 'tool_short',
  'tower_starter', 'tower_weapon', 'tower_revive', 'tower_free_up', 'tower_double', 'tower_overdrive', 'tower_reroll']
const placementOf = (p: unknown) => (typeof p === 'string' && PLACEMENTS.indexOf(p) >= 0 ? p : 'other')

/** 广告失败原因归类（不报原文）：cancel 关闭 / 跳过；timeout；nofill 无填充；unavailable 没通道；busy；error SDK 异常；fail 其他 */
export function adReasonClass(reason: unknown): 'cancel' | 'timeout' | 'nofill' | 'unavailable' | 'busy' | 'error' | 'fail' {
  const r = String(reason ?? '')
  if (r === 'closed' || r === 'dismissed' || r === 'cancel' || r === 'cancelled') return 'cancel'
  if (r === 'timeout') return 'timeout'
  if (r === 'busy') return 'busy'
  if (r === 'unavailable' || r === 'unsupported platform' || r === 'embed fetch failed') return 'unavailable'
  if (r === 'sdk_rejected') return 'error'
  const m = /^code_(-?\d+)$/.exec(r)
  if (m) return Number(m[1]) >= 1000 ? 'nofill' : 'fail'
  return 'fail'
}

/** 合同用时分段（分钟）：0-1m、1-2m … 60m+ */
const TIME_BUCKETS = [1, 2, 3, 5, 8, 12, 20, 30, 45, 60]
export function timeBucket(sec: number): string {
  const min = Math.max(0, Number(sec) || 0) / 60
  for (let i = 0; i < TIME_BUCKETS.length; i++) {
    if (min < TIME_BUCKETS[i]) return `${i ? TIME_BUCKETS[i - 1] : 0}-${TIME_BUCKETS[i]}m`
  }
  return `${TIME_BUCKETS[TIME_BUCKETS.length - 1]}m+`
}

function onceInContract(key: string): boolean {
  const set = S.contract ? S.contract.once : S.marks
  if (set.has(key)) return false
  set.add(key)
  return true
}

/** 本单的炸药 / 耗材花费合计在收工或放弃时报一次（原版每包报一次，太碎） */
function flushSpend() {
  const c = S.contract
  if (!c) return
  for (const kind of Object.keys(c.spend)) {
    if (c.spend[kind] > 0) trackEvent('economy', `${clean(kind, 16)}_spend`, clean(c.id), c.spend[kind])
  }
  c.spend = {}
}

/** 里程碑：每台设备每个节点只报一次（本机存储记着；存储坏了就只在本次运行内去重） */
function trackMilestone(type: string, key: string) {
  if (!S.milestones) {
    S.milestones = new Set()
    try {
      const raw = S.storage ? S.storage.getItem(MILESTONE_KEY) : null
      const arr = raw ? JSON.parse(raw) : []
      if (Array.isArray(arr)) for (const k of arr) if (typeof k === 'string') S.milestones.add(k)
    } catch {
      // 读不出来当没报过
    }
  }
  const id = `${type}:${key}`
  if (S.milestones.has(id)) return
  S.milestones.add(id)
  try {
    if (S.storage) S.storage.setItem(MILESTONE_KEY, JSON.stringify(Array.from(S.milestones)))
  } catch {
    // 写不进去也照报
  }
  trackEvent('funnel', type, key)
}

const TRAIN_RESULTS = ['done', 'skip', 'exit', 'home', 'switch', 'restart', 'quit_app']
const trainResult = (r: unknown) => (TRAIN_RESULTS.indexOf(String(r)) >= 0 ? String(r) : 'other')

function beginContract(id: string) {
  flushSpend()
  S.contract = { id, once: new Set(), spend: {} }
}

/**
 * hooks.logEvent 的实现（≈ 原版 AdService.LogEvent 的上报端换成百度）。
 *
 * | 事件（params）                                         | 百度 category / action / label / value                        |
 * |--------------------------------------------------------|---------------------------------------------------------------|
 * | settle {contract, stars, timeUsed, replay}             | contract / finish / <id>:met|fail[:replay] / 用时秒            |
 * |                                                        | contract / finish_stars / <id>:s<星> / 星                      |
 * |                                                        | contract / finish_time / <id>:<用时分段>（只记达标的）/ 用时秒   |
 * | contract_start {contract, mode}（233 主循环补发）        | contract / start / <id>:<new|replay|resume|free>              |
 * | contract_timeout {contract}（233 主循环补发）            | contract / timeout / <id>                                     |
 * | contract_abandon {contract, sec, reason}（233 主循环补发）| contract / abandon / <id>:<home|switch|restart|other> / 秒     |
 * | ad_offer {placement, contract, via?}                   | ad / offer / <点位>[:card]（每单每点位一次）                    |
 * | ad_click {placement, contract}（via=ad_free 的不报）     | ad / request / <点位>                                         |
 * | ad_result {placement, success, reason, via?}           | ad / complete | ad_free | cancel | fail / <点位>[:<原因归类>]   |
 * | ad_training_free {placement}                           | ad / training_free / <点位>                                   |
 * | ad_timing {placement, result, load_ms, total_ms, bg_seen}（原版 7dfc5a9 _ad_timing）| ad / timing / <点位>:<结果归类>:<bg|nobg> / 切到视频的毫秒（没切 = 总毫秒）|
 * | crate_open {type, contract}                            | crate / open / <箱型>                                          |
 * | crate_reward {type, reward, via?}                      | crate / reward / <箱型>:<奖励种类>[:<武器>][:card] / 金币数      |
 * | buff_pick {buff} / trial_use {tool, seconds, cells}    | crate / buff_pick / <道具>；crate / trial_use / <武器> / 秒      |
 * | tool_buy {id, price, contract, via?}                   | economy / tool_buy / <工具>:<shop|bar|ad_gap|ad_free> / 价格   |
 * | tool_level / upgrade_level {id, lv, free?}             | economy / tool_level|upgrade_level / <id>:<paid|free> / 等级    |
 * | supply_grant {source, amount, contract}                | economy / supply / <ad|daily> / 金额                           |
 * | consumable_spend {kind, amount, contract}              | 本单累计，收工 / 放弃时 economy / <kind>_spend / <合同> / 合计   |
 * | training_step / skip / exit / done（旧事件，原版保留）   | training / step|skip|exit|done / <站>:<key> …                  |
 * | training_start {entry, run_no, first_run, …}（原版 2bf27d7）| training / start / <ask|home|restart|other>:<first|again> / 第几轮 |
 * | training_step_end {step, step_key, result, dur_s, …}    | training / step_end / <站>:<key>:<结果> / 这一站秒数             |
 * | training_end {result, last_step, last_key, run_s, …}    | training / end / <结果>:<停在第几站> / 这一轮秒数                 |
 * | training_target_restore {step, target, remain_pct, phase}| training / target_restore / <站>:<靶子>:<enter|refill> / 剩余 %  |
 * | milestone {type, key}（原版 GameGrowth 里程碑）          | funnel / <new_user|training> / <节点标签>（每台设备每节点一次）   |
 * | tutorial_ask {answer}                                  | ui / tutorial_ask / <shown|yes|no>                             |
 * | home_click {button}                                    | ui / home_click / <按钮>                                       |
 * | load {stage, ms?}（233 主循环补发；ms 不给 = 从页面打开算）| lifecycle / load_<stage> / web-mobile / 毫秒；home 另记 game_ready |
 * | load_error {stage}（233 主循环补发）                     | lifecycle / load_error / <stage>                               |
 * | iap_entry_view / iap_open / iap_close {source}         | iap / entry_view|open|close / <来源>                           |
 * | tower_floor_start {floor, kind, weapon, attempt_no, …}（原版 TowerGrowth）| tower / floor_start / <层>:<kind>:<武器> / 第几次尝试  |
 * | tower_floor_end {floor, result, revived, time_s, …}     | tower / floor_end / <层>:<win|lose|quit>[:revived] / 用时秒     |
 * | tower_weapon_unlock {weapon, via, price, stage}         | tower / weapon_unlock / <武器>:<coin|ad>[:s<段>] / 价格         |
 * | tower_upgrade {kind, item_id, lv, free}                 | tower / upgrade / <weapon|skill>:<id>:<paid|free> / 等级        |
 * | tower_revive / tower_overdrive / tower_reroll {floor, …} | tower / revive|overdrive|reroll / <层>[:<frenzy|trial|kind>]   |
 * | tower_buff_pick {buff_id, lv, rerolled}                 | tower / buff_pick / <增益>:<lv>[:reroll]                        |
 * | 其他事件名（小写字母数字下划线）                          | game / <事件名>                                                |
 * run_id（训练轮次 ID）、progress（任务卡那行中文进度）、中文节点名不上报。
 */
export function logGameEvent(event: string, params: Record<string, unknown> = {}) {
  try {
    const p = params || {}
    switch (event) {
      // ------------------------------------------------------------ 合同
      case 'contract_start': {
        const id = clean(p.contract)
        beginContract(id)
        const mode = ['new', 'replay', 'resume', 'free', 'training'].indexOf(String(p.mode)) >= 0 ? String(p.mode) : 'new'
        trackEvent('contract', 'start', `${id}:${mode}`)
        return
      }
      case 'settle': {
        const id = clean(p.contract)
        const stars = Math.max(0, Math.min(3, int(p.stars) ?? 0))
        const met = stars > 0
        const sec = Math.max(0, int(p.timeUsed) ?? 0)
        trackEvent('contract', 'finish', `${id}:${met ? 'met' : 'fail'}${p.replay === true ? ':replay' : ''}`, sec)
        trackEvent('contract', 'finish_stars', `${id}:s${stars}`, stars)
        if (met) trackEvent('contract', 'finish_time', `${id}:${timeBucket(sec)}`, sec)
        flushSpend()
        S.contract = null
        return
      }
      case 'contract_timeout':
        trackEvent('contract', 'timeout', clean(p.contract))
        return
      case 'contract_abandon': {
        const id = clean(p.contract)
        const reason = ['home', 'switch', 'restart'].indexOf(String(p.reason)) >= 0 ? String(p.reason) : 'other'
        trackEvent('contract', 'abandon', `${id}:${reason}`, int(p.sec))
        flushSpend()
        S.contract = null
        return
      }
      // ------------------------------------------------------------ 激励视频
      case 'ad_offer': {
        const pl = placementOf(p.placement)
        const label = pl + (p.via === 'ad_free' ? ':card' : '')
        if (onceInContract('offer:' + label)) trackEvent('ad', 'offer', label)
        return
      }
      case 'ad_click':
        if (p.via !== 'ad_free') trackEvent('ad', 'request', placementOf(p.placement))
        return
      case 'ad_result': {
        const pl = placementOf(p.placement)
        if (p.success === true) {
          trackEvent('ad', p.via === 'ad_free' ? 'ad_free' : 'complete', pl)
        } else {
          const cls = adReasonClass(p.reason)
          if (cls === 'cancel') trackEvent('ad', 'cancel', pl)
          else trackEvent('ad', 'fail', `${pl}:${cls}`)
        }
        return
      }
      case 'ad_training_free':
        trackEvent('ad', 'training_free', placementOf(p.placement))
        return
      case 'ad_timing': {
        // 原版 7dfc5a9 _ad_timing：点击 → 视频盖住游戏 → 结果（排查真机「点了卡半天」）；结果按原因归类、不报原文
        const pl = placementOf(p.placement)
        const res = String(p.result ?? '')
        const cls = res === 'success' ? 'success' : adReasonClass(res)
        const bg = p.bg_seen === true
        const ms = bg ? int(p.load_ms) : int(p.total_ms)
        trackEvent('ad', 'timing', `${pl}:${cls}:${bg ? 'bg' : 'nobg'}`, ms !== undefined ? Math.max(0, ms) : undefined)
        return
      }
      // ------------------------------------------------------------ 开箱
      case 'crate_open':
        trackEvent('crate', 'open', clean(p.type, 16))
        return
      case 'crate_reward': {
        // reward：coins:120 / buff:speed:30 / coins:50 buff:x2:20 / trial:<武器> / declined:<武器> / expired:<武器> /
        //         fallback:<原因> / boost_time:<道具> / boost_coins:<金币>；原版 0d4b045 待领：late_boost_time:<道具> / late_boost_coins:<金币>
        //         （从待领补领）、boost_declined / boost_expired（待领放弃 / 过期）
        const reward = String(p.reward ?? '').trim()
        const head = reward.split(/\s+/)[0] || ''
        const [kind, arg] = head.split(':')
        let label = `${clean(p.type, 16)}:${clean(kind, 16)}`
        let value: number | undefined
        if (kind === 'trial' || kind === 'declined' || kind === 'expired' || kind === 'boost_time' || kind === 'late_boost_time') label += ':' + clean(arg, 20)
        else if (kind === 'fallback') label += ':' + clean(adReasonClass(arg), 12)
        else if (kind === 'coins' || kind === 'boost_coins' || kind === 'late_boost_coins') value = int(arg)
        else if (kind === 'buff') label += ':' + clean(arg, 20)
        if (/\sbuff:/.test(reward)) label += ':buff'
        if (p.via === 'ad_free') label += ':card'
        trackEvent('crate', 'reward', label, value)
        return
      }
      case 'buff_pick':
        trackEvent('crate', 'buff_pick', clean(p.buff, 20))
        return
      case 'trial_use':
        trackEvent('crate', 'trial_use', clean(p.tool, 20), int(p.seconds))
        return
      // ------------------------------------------------------------ 经济
      case 'tool_buy': {
        const via = p.via === 'bar' || p.via === 'ad_gap' || p.via === 'ad_free' ? p.via : 'shop'
        trackEvent('economy', 'tool_buy', `${clean(p.id, 24)}:${via}`, int(p.price))
        return
      }
      case 'tool_level':
      case 'upgrade_level':
        trackEvent('economy', event, `${clean(p.id, 24)}:${p.free === true ? 'free' : 'paid'}`, int(p.lv))
        return
      case 'supply_grant':
        trackEvent('economy', 'supply', p.source === 'ad' || p.source === 'daily' ? String(p.source) : 'other', int(p.amount))
        return
      case 'consumable_spend': {
        const kind = clean(p.kind, 16)
        const amount = Math.max(0, int(p.amount) ?? 0)
        if (S.contract) S.contract.spend[kind] = (S.contract.spend[kind] || 0) + amount
        else trackEvent('economy', `${kind}_spend`, clean(p.contract), amount)
        return
      }
      // ------------------------------------------------------------ 新手训练场
      case 'training_start': {
        const entry = ['ask', 'home', 'restart'].indexOf(String(p.entry)) >= 0 ? String(p.entry) : 'other'
        trackEvent('training', 'start', `${entry}:${p.first_run === true ? 'first' : 'again'}`, int(p.run_no))
        return
      }
      case 'training_step_end':
        trackEvent('training', 'step_end', `${int(p.step) ?? 0}:${clean(p.step_key, 16)}:${trainResult(p.result)}`, int(p.dur_s))
        return
      case 'training_end':
        trackEvent('training', 'end', `${trainResult(p.result)}:${int(p.last_step) ?? 0}`, int(p.run_s))
        return
      case 'training_target_restore':
        trackEvent('training', 'target_restore', `${int(p.step) ?? 0}:${clean(p.target, 20)}:${p.phase === 'refill' ? 'refill' : 'enter'}`, int(p.remain_pct))
        return
      case 'milestone': {
        const type = p.type === 'training' ? 'training' : 'new_user'
        trackMilestone(type, clean(p.key, 24))
        return
      }
      case 'tutorial_ask':
        trackEvent('ui', 'tutorial_ask', ['shown', 'yes', 'no'].indexOf(String(p.answer)) >= 0 ? String(p.answer) : 'other')
        return
      case 'training_step':
      case 'training_skip':
        trackEvent('training', event === 'training_step' ? 'step' : 'skip', `${int(p.step) ?? 0}:${clean(p.key, 16)}`)
        return
      case 'training_exit':
        trackEvent('training', 'exit', String(int(p.step) ?? 0))
        return
      case 'training_done':
        trackEvent('training', 'done', `skipped_${Math.max(0, int(p.skipped) ?? 0)}`, int(p.subsidy))
        return
      // ------------------------------------------------------------ 爬塔（原版 TowerGrowth；标签只放层号 / 结果 / 武器 / 增益 id）
      case 'tower_floor_start':
        trackEvent('tower', 'floor_start', `${Math.max(1, int(p.floor) ?? 1)}:${clean(p.kind, 12)}:${clean(p.weapon, 20)}`, int(p.attempt_no))
        return
      case 'tower_floor_end': {
        const res = ['win', 'lose', 'quit'].indexOf(String(p.result)) >= 0 ? String(p.result) : 'other'
        trackEvent('tower', 'floor_end', `${Math.max(1, int(p.floor) ?? 1)}:${res}${p.revived === true ? ':revived' : ''}`, int(p.time_s))
        return
      }
      case 'tower_weapon_unlock': {
        const st = int(p.stage) ?? 0
        trackEvent('tower', 'weapon_unlock', `${clean(p.weapon, 20)}:${p.via === 'ad' ? 'ad' : 'coin'}${st > 0 ? ':s' + st : ''}`, int(p.price))
        return
      }
      case 'tower_upgrade':
        trackEvent('tower', 'upgrade', `${p.kind === 'skill' ? 'skill' : 'weapon'}:${clean(p.item_id, 20)}:${p.free === true ? 'free' : 'paid'}`, int(p.lv))
        return
      case 'tower_revive':
        trackEvent('tower', 'revive', String(Math.max(1, int(p.floor) ?? 1)))
        return
      case 'tower_overdrive':
        trackEvent('tower', 'overdrive', `${Math.max(1, int(p.floor) ?? 1)}:${p.choice === 'trial' ? 'trial' : 'frenzy'}`)
        return
      case 'tower_reroll':
        trackEvent('tower', 'reroll', `${Math.max(1, int(p.floor) ?? 1)}:${clean(p.kind, 12)}`)
        return
      case 'tower_buff_pick':
        trackEvent('tower', 'buff_pick', `${clean(p.buff_id, 20)}:${Math.max(1, int(p.lv) ?? 1)}${p.rerolled === true ? ':reroll' : ''}`)
        return
      // ------------------------------------------------------------ 界面 / 加载 / 内购入口
      case 'home_click':
        trackEvent('ui', 'home_click', clean(p.button, 20))
        return
      case 'load':
        trackLoad(String(p.stage), int(p.ms))
        return
      case 'load_error':
        trackEvent('lifecycle', 'load_error', LOAD_STAGES.indexOf(String(p.stage)) >= 0 ? String(p.stage) : 'other')
        return
      case 'iap_entry_view':
      case 'iap_open':
      case 'iap_close':
        trackIap(event.slice(4) as IapStage, typeof p.source === 'string' ? p.source : undefined)
        return
      default:
        if (/^[a-z][a-z0-9_]{0,31}$/.test(event)) trackEvent('game', event)
    }
  } catch {
    // 统计永远不能打断游戏
  }
}
