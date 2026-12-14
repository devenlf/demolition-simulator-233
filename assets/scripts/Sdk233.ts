// 233DS H5 SDK（233 乐园官方 SDK，2026-12-14 接入，按 .233-agent/skills/233-ds/SKILL.md）：
//   必接：233 登录 + 可玩校验（实名、未成年时长 / 时段）。登录成功且 getPlayStatus().allowed 才放进游戏；
//         onPlayStatusChange 变成不可玩时整个游戏停下（Boot 盖一层 ui/LoginGate），恢复可玩再继续。
//   端内（233 App，platform = inside）：不显示登录按钮，直接 login()（客户端完成登录，SDK 自己弹实名 / 健康提醒 / 阻断页）。
//   端外（浏览器）：先 fetchUserInfo('user_info') 恢复登录态；NO_SESSION / SESSION_EXPIRED 才显示「登录 233 账号」按钮，点了 login()。
//   内购：免广告卡改走 233DS 自带的 pay()（不再加载独立内购 SDK mta-h5-api.js：两套 SDK 不能同时加载）；
//         端外 pay 以 PAY_NOT_SUPPORTED 拒绝（SDK 自己提示「请在233乐园app内完成购买」）→ 当成取消，不留待确认订单。
//   排行榜（用户 2026-12-14 定：最高合同榜 + 财富总榜；原版 1.0.30 Ranking.lua 还有爬塔最高层榜，一并接）：
//         榜单在 233 创作者平台排行榜页按名字建（RANK_BOARDS），这里按名字找 leaderboardId，没建的榜不提交；
//         展示用平台榜单页 openLeaderboard()。分数算法照原版 Ranking.TopScore / State.Wealth / TowerBest。
// SDK 只从线上地址加载（tools/build.mjs 往 index.html 注入 <script id="233ds-sdk">），不下载进包。
// 不 import 'cc'：node 测试里注入假的 SDK（Sdk233Session 构造参数 loadSdk）。
import type { RankBoard } from './game/ranking'

/** 线上 SDK 地址（禁止下载到包里） */
export const SDK233_URL = 'https://wstatic-01-ali.233leyuan.com/common/skills/233-ds/sdk.js'
export const SDK233_SCRIPT_ID = '233ds-sdk'

/** 233 作品「拆楼模拟器：从砸墙开始」（233 game/sdk-config，2026-12-14 建作品时取得） */
export const SDK233_CONFIG = {
  gameId: 2748156,
  appKey: '10000086782',
  cpId: '112068707',
  gamePackageName: 'com.wkny.hubi.xzfanb.koay',
} as const

/** 排行榜：233 创作者平台上建榜时用的名字（按名字找榜单 ID）；分数在 game/ranking.ts（照原版 Ranking.lua） */
export const RANK_BOARDS: Record<RankBoard, string> = {
  top: '最高合同榜',
  wealth: '财富总榜',
  tower: '爬塔最高层',
}

export type SdkPlatform = 'inside' | 'outside'

export interface SdkUserInfo {
  uid: string
  sid?: string | null
  userName?: string | null
  userIcon?: string | null
}

export interface SdkLoginResult {
  status: 'success' | 'cancel' | 'failure'
  code?: string
  message?: string
  userInfo?: SdkUserInfo
}

export interface SdkPlayStatus {
  allowed: boolean
  reason?: string
  surplusGameTime?: number
}

export interface SdkPayInfo {
  cpOrderId: string
  productCode: string
  productName: string
  price: number
  cpExtra: string
}

/** 用到的 233DS 接口（window['233DS']） */
export interface Sdk233Api {
  init(options: typeof SDK233_CONFIG): Promise<{ platform?: SdkPlatform } | undefined>
  getPlatform?(): SdkPlatform
  login(): Promise<SdkLoginResult>
  fetchUserInfo(permissions?: string | string[]): Promise<SdkLoginResult>
  getPlayStatus(): SdkPlayStatus
  onPlayStatusChange(listener: (s: SdkPlayStatus) => void): (() => void) | void
  pay(payInfo: SdkPayInfo): Promise<unknown>
  /** 分组数组；没分组的榜也在某一项的 boards 里 */
  listLeaderboards(): Promise<{ groupId?: unknown; boards?: { leaderboardId: string | number; name?: string }[] }[]>
  submitScore(opts: { leaderboardId: string | number; score: number }): Promise<unknown>
  openLeaderboard(leaderboardId?: string | number): Promise<unknown>
}

/**
 * 会话状态：
 *   loading     SDK 加载 / 初始化 / 端内登录中
 *   need_login  端外没有登录态，等玩家点「登录 233 账号」
 *   logging_in  点了登录，登录页开着
 *   ready       登录成功且可玩
 *   blocked     登录了但当前不可玩（未实名 / 时长用完 / 不在可玩时段 / 复核中）
 *   error       SDK 没加载出来、初始化失败、登录失败（给「重试」）
 */
export type SdkState = 'loading' | 'need_login' | 'logging_in' | 'ready' | 'blocked' | 'error'

export interface Sdk233Options {
  /** 取 SDK 实例（默认等 index.html 的 <script id="233ds-sdk"> 挂上 window['233DS']；测试里换成假的） */
  loadSdk?: () => Promise<Sdk233Api | undefined>
  log?: (m: string) => void
}

const LOAD_TIMEOUT_MS = 15000
const BOARDS_TTL_MS = 10 * 60 * 1000

function errCode(e: unknown): string {
  return e && typeof e === 'object' && typeof (e as any).code === 'string' ? (e as any).code : ''
}

/** 等 window['233DS']（页面里没有 SDK 脚本或超时 → undefined） */
export async function waitFor233DS(timeoutMs = LOAD_TIMEOUT_MS): Promise<Sdk233Api | undefined> {
  const g = globalThis as any
  const t0 = Date.now()
  while (Date.now() - t0 < timeoutMs) {
    const sdk = g['233DS']
    if (sdk && typeof sdk.init === 'function') return sdk as Sdk233Api
    if (typeof document === 'undefined' || !document.getElementById(SDK233_SCRIPT_ID)) return undefined // 没有页面 / 页面里没注入 SDK
    await new Promise(r => setTimeout(r, 100))
  }
  return undefined
}

export class Sdk233Session {
  state: SdkState = 'loading'
  /** 给玩家看的一句话（blocked / error / need_login 时） */
  message = ''
  platform: SdkPlatform | null = null
  user: SdkUserInfo | null = null
  private sdk: Sdk233Api | null = null
  private started: Promise<void> | null = null
  private listeners: ((s: SdkState) => void)[] = []
  private boardIds: Map<string, string | number> | null = null
  private boardsAt = 0
  private boardsLoading: Promise<Map<string, string | number>> | null = null
  private readonly loadSdk: () => Promise<Sdk233Api | undefined>
  private readonly log: (m: string) => void
  /** 登录好以后要补交的成绩（Boot 接：当前三个榜的分数） */
  scoresNow: (() => Partial<Record<RankBoard, number>>) | null = null

  constructor(opts: Sdk233Options = {}) {
    this.loadSdk = opts.loadSdk ?? (() => waitFor233DS())
    this.log = opts.log ?? (() => {})
  }

  /** 状态变了（Boot 用来开关遮罩、暂停游戏） */
  onChange(fn: (s: SdkState) => void): void {
    this.listeners.push(fn)
  }

  get ready(): boolean {
    return this.state === 'ready'
  }

  private set(state: SdkState, message = '') {
    const changed = state !== this.state || message !== this.message
    this.state = state
    this.message = message
    if (changed) for (const fn of this.listeners) { try { fn(state) } catch { /* 界面出错不影响会话 */ } }
    if (state === 'ready' && changed) void this.submitAll()
  }

  /** 加载、初始化、（端内）登录；重复调用返回同一个 */
  start(): Promise<void> {
    if (!this.started) this.started = this.run()
    return this.started
  }

  private async run(): Promise<void> {
    this.set('loading')
    let sdk: Sdk233Api | undefined
    try { sdk = await this.loadSdk() } catch { sdk = undefined }
    if (!sdk) {
      this.started = null
      this.set('error', '233 服务没有连上，请检查网络后重试。')
      return
    }
    try {
      const r = await sdk.init({ ...SDK233_CONFIG })
      this.sdk = sdk
      this.platform = r?.platform ?? (typeof sdk.getPlatform === 'function' ? sdk.getPlatform() : 'outside')
    } catch (e) {
      this.started = null
      this.log('[233DS] 初始化失败 ' + errCode(e))
      this.set('error', '233 服务初始化失败，请检查网络后重试。')
      return
    }
    try {
      const off = sdk.onPlayStatusChange(s => this.applyPlayStatus(s))
      void off
    } catch { /* 订阅失败也继续，进游戏前还会读一次 */ }
    if (this.platform === 'inside') {
      await this.login()
      return
    }
    // 端外：先看有没有能恢复的登录态
    let r: SdkLoginResult
    try { r = await sdk.fetchUserInfo('user_info') } catch (e) { r = { status: 'failure', code: errCode(e) } }
    if (r.status === 'success' && r.userInfo) { this.enter(r.userInfo); return }
    if (r.code === 'NO_SESSION' || r.code === 'SESSION_EXPIRED' || r.status === 'cancel') {
      this.set('need_login', '登录 233 账号后开始游戏。')
      return
    }
    this.applyLoginFailure(r)
  }

  /** 登录（端内进游戏时自动调；端外是玩家点「登录 233 账号」） */
  async login(): Promise<void> {
    const sdk = this.sdk
    if (!sdk) { await this.retry(); return }
    if (this.state === 'logging_in') return
    this.set(this.platform === 'inside' ? 'loading' : 'logging_in')
    let r: SdkLoginResult
    try { r = await sdk.login() } catch (e) { r = { status: 'failure', code: errCode(e) } }
    if (r.status === 'success' && r.userInfo) { this.enter(r.userInfo); return }
    if (r.status === 'cancel') {
      this.set('need_login', this.platform === 'inside' ? '需要登录 233 账号才能开始游戏。' : '登录 233 账号后开始游戏。')
      return
    }
    this.applyLoginFailure(r)
  }

  /** 遮罩上的按钮：没登录 → 登录；不可玩 / 出错 → 重试（重新登录，SDK 会重新做实名和时长检测） */
  async retryOrLogin(): Promise<void> {
    if (this.state === 'need_login') await this.login()
    else if (this.state === 'blocked' || this.state === 'error') await this.retry()
  }

  /** 出错后「重试」：SDK 没起来就重新加载初始化，起来了就重新登录 */
  async retry(): Promise<void> {
    if (!this.sdk) { this.started = null; await this.start(); return }
    await this.login()
  }

  private applyLoginFailure(r: SdkLoginResult) {
    const code = r.code || ''
    if (code === 'REAL_NAME_REQUIRED' || code === 'PLAY_TIME_LIMIT' || code === 'GAME_EXITED') {
      this.set('blocked', blockText(code))
      return
    }
    if (code === 'LOGIN_IN_PROGRESS') return
    this.set(this.platform === 'inside' ? 'error' : 'need_login', r.message || '登录没有成功，请重试。')
  }

  private enter(user: SdkUserInfo) {
    this.user = user
    let ps: SdkPlayStatus = { allowed: true }
    try { if (this.sdk) ps = this.sdk.getPlayStatus() } catch { /* 读不到按 SDK 刚放行处理 */ }
    this.applyPlayStatus(ps)
  }

  private applyPlayStatus(s: SdkPlayStatus | null | undefined) {
    if (!this.user) return // 还没登录：由登录流程决定
    if (s && s.allowed === true) { this.set('ready'); return }
    const reason = s?.reason || ''
    if (reason === 'SESSION_EXPIRED') {
      this.user = null
      if (this.platform === 'inside') { void this.login(); return }
      this.set('need_login', '登录已过期，请重新登录 233 账号。')
      return
    }
    this.set('blocked', blockText(reason))
  }

  // ---------------------------------------------------------------- 内购（给 Iap.ts 的 H5IapClient 当底层 API）

  /** H5IapClient 用的 API：init 等会话起来、login 要求已登录可玩（返回 uid）、pay 走 233DS */
  iapApi() {
    return {
      init: async () => { await this.start() },
      login: async (): Promise<{ uid: string }> => {
        if (this.state !== 'ready' || !this.user) throw Error('Not logged in')
        return { uid: this.user.uid }
      },
      pay: async (payInfo: SdkPayInfo): Promise<unknown> => {
        if (!this.sdk) throw Error('SDK unavailable')
        try {
          return await this.sdk.pay(payInfo)
        } catch (e) {
          // 端外：SDK 已经提示过「请在233乐园app内完成购买」，没拉起支付 → 当取消（不留待确认订单）
          if (errCode(e) === 'PAY_NOT_SUPPORTED') return 10
          throw e
        }
      },
    }
  }

  // ---------------------------------------------------------------- 排行榜

  /** 榜单名 → ID（缓存 10 分钟：平台上后建的榜过一会儿也能找到） */
  private async boards(): Promise<Map<string, string | number>> {
    if (this.boardIds && Date.now() - this.boardsAt < BOARDS_TTL_MS) return this.boardIds
    if (!this.boardsLoading) {
      this.boardsLoading = (async () => {
        const map = new Map<string, string | number>()
        const groups = await this.sdk!.listLeaderboards()
        for (const grp of groups || []) for (const b of grp.boards || []) if (b && b.name) map.set(b.name, b.leaderboardId)
        this.boardIds = map
        this.boardsAt = Date.now()
        return map
      })().finally(() => { this.boardsLoading = null })
    }
    return this.boardsLoading
  }

  /** 提交一个榜的成绩（没登录 / 不可玩 / 平台没建这个榜 / 分数 ≤ 0 都不交；失败只记日志，下次结算或登录再交） */
  async submit(board: RankBoard, score: number): Promise<boolean> {
    if (!this.ready || !this.sdk) return false
    const s = Math.floor(Number(score) || 0)
    if (!(s > 0) || !Number.isSafeInteger(s)) return false
    try {
      const id = (await this.boards()).get(RANK_BOARDS[board])
      if (id === undefined) return false
      await this.sdk.submitScore({ leaderboardId: id, score: s })
      return true
    } catch (e) {
      this.log(`[233DS] 提交${RANK_BOARDS[board]}失败 ${errCode(e)}`)
      if (errCode(e) === 'SESSION_EXPIRED') this.applyPlayStatus({ allowed: false, reason: 'SESSION_EXPIRED' })
      return false
    }
  }

  /** 登录好以后把当前成绩都交一遍（≈ 原版 MarkTop / MarkTower 补传） */
  async submitAll(): Promise<void> {
    const now = this.scoresNow ? this.scoresNow() : {}
    for (const k of Object.keys(now) as RankBoard[]) {
      const v = now[k]
      if (typeof v === 'number' && v > 0) await this.submit(k, v)
    }
  }

  /** 打开 233 平台榜单页（可玩时才能看） */
  async openLeaderboard(): Promise<boolean> {
    if (!this.ready || !this.sdk) return false
    try { await this.sdk.openLeaderboard(); return true } catch (e) {
      this.log('[233DS] 打开排行榜失败 ' + errCode(e))
      return false
    }
  }
}

function blockText(reason: string): string {
  switch (reason) {
    case 'REAL_NAME_REQUIRED': return '完成实名认证后才能开始游戏。'
    case 'PLAY_TIME_LIMIT': return '当前不在可游戏时段，或今天的游戏时长已经用完。'
    case 'PLAY_TIME_CHECK_PENDING': return '正在确认剩余游戏时长，请稍候…'
    case 'PLAY_TIME_CHECK_FAILED': return '游戏时长确认失败，请检查网络后重试。'
    case 'GAME_EXITED': return '已退出游戏。'
    default: return '当前暂时不能游戏。'
  }
}
