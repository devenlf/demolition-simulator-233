// 界面的数据接口：主循环每帧把 UiView 喂给 DomUi.update(view, dt)，界面上的按钮通过 UiCallbacks 回调出去。
// 界面不 import 任何游戏逻辑模块；这里的字段和原版 Lua 界面（Hud / Home / Shop / Board / PauseMenu / Settings /
// CratePanel / ShortPanel / AchievePanel / Training / TouchPad）用到的数据一一对应，注释里写了原版出处。
//
// 约定：
// - 金额、秒数一律给原始数字，界面自己格式化（千分位、「1.3万」、mm:ss），文案照原版拼。
// - 屏幕坐标（飘字、场景标签）= 视口 CSS 像素，左上角为原点（和 Cocos 画布同一套坐标）。
// - 只在数据变化时改 DOM：HUD 每个字段逐个比对；大面板（合同板、工具棚、成绩、成就、合同书、验收单）
//   带 rev（数据变了就 +1）时只在 rev 变化时重排，不带 rev 就按内容签名比对（每帧 JSON 一次，量小无所谓）。
// - 弹窗互斥 / ✕ 返回到来处（原版 Theme.BeginPopup / Theme.Back）由主循环负责：界面只显示 popups 里列出的弹窗。

/** 颜色：原版 Hud.WHITE / GOLD / WARN / GOOD 四个关键字，或任意 CSS 颜色（飘字有自定义色） */
export type UiColor = 'white' | 'gold' | 'warn' | 'good' | 'bad' | 'orange' | (string & {})

/** 弹窗种类（原版 Theme.RegisterPopup 的 name） */
export type UiPopup =
  | 'brief' // 合同书（Hud.ShowBrief）
  | 'result' // 工程验收单（Hud.ShowResult）
  | 'overtime' // 超时救援（Hud.ShowOvertime）
  | 'shop' // 工具棚 / 工具图鉴（Shop.Open / Shop.OpenCatalog）
  | 'board' // 合同板
  | 'pause' // 暂停菜单
  | 'settings' // 设置
  | 'crateOffer' // 金色军火箱领取弹窗（CratePanel.ShowOffer）
  | 'cratePend' // 待领列表弹窗（原版 0d4b045 CratePanel.ShowPendList：金色箱武器 + 没看的开箱加倍，每条单独计时）
  | 'short' // 金币不够（ShortPanel）
  | 'achieve' // 成就
  | 'records' // 成绩 + 称号墙（替代原版排行榜 RankPanel）
  | 'iap' // 永久免广告卡购买（233 版新增）

/** 训练任务卡的箭头 + 黄框要指的界面按钮（原版 Training STEPS[i].ui） */
export type UiTarget =
  | 'upgrade' // 右上「升级」（Hud.UpgradeTile）
  | 'unstuck' // 右上「脱困」（Hud.UnstuckTile）
  | 'pause' // 右上「暂停」
  | 'settle' // 合同条「收工结算」（Hud.SettleButton）
  | 'group' // 右上「编组」
  | { tool: string } // 工具栏上某件工具的格子（Hud.ToolSlotWidget(id)）

export interface UiView {
  /** 页面：loading 加载中；home 首页（局内 HUD 藏起来）；play 局内 */
  page: 'loading' | 'home' | 'play'
  /** 弹窗栈（下 → 上）。原版同一时间只开一个；首页开着时弹窗盖在首页背景上（首页按钮层藏起来） */
  popups: UiPopup[]
  /** 手机按键模式（原版 Hud.SetMobile）：不显示键位提示，显示触控面板 */
  mobile: boolean
  /** 黑场不透明度 0..1（原版 Hud.FadeIn：脱困传送时黑一下）；不给 = 0 */
  fade?: number
  /** 局中提示条（原版 Hud.Toast）：seq 变了就重新显示 dur 秒 */
  toast?: ToastView | null
  /** 醒目提示条（原版 0d4b045 Hud.Notice：toast 下面、橙边框 + ▲，开工「先拆上层」这类）：seq 变了重新显示 dur 秒；text 空 = 收起 */
  notice?: ToastView | null
  /** 称号解锁小横幅（成绩系统；seq 变了弹一条，3.3 秒自己消失，可叠几条） */
  titleToast?: TitleToastView | null
  /** 加载页 */
  loading?: LoadingView | null
  hud: HudView
  home: HomeView
  brief?: BriefView | null
  result?: ResultView | null
  overtime?: OvertimeView | null
  shop?: ShopView | null
  board?: BoardView | null
  pause?: PauseView | null
  settings?: SettingsView | null
  crateOffer?: CrateOfferView | null
  cratePend?: CratePendView | null
  short?: ShortView | null
  achieve?: AchieveView | null
  records?: RecordsView | null
  /** 永久免广告卡购买弹窗（233 版） */
  iap?: IapView | null
  /** 新手训练场任务卡（Training.Build / refreshCard / Update）；null = 不在训练 */
  training?: TrainingView | null
  /** 手机触控面板（TouchPad.SetStatus + 存档里的布局） */
  pad: PadView
  /** 爬塔整备面板（原版 2bf27d7 TowerPanel「爬塔整备」）；null 不开 */
  towerPrep?: TowerPrepView | null
  /** 爬塔通关 / 失败 / 巨锤引导 / 工地三选一卡（TowerCards；控件状态照原版逐个给）；null 都不开 */
  towerCards?: TowerCardsView | null
  /** 爬塔「搬运中…」遮罩（≈ Hud.SetLoading：全屏暗色 + 金边面板，拦点击）；null 收起 */
  towerLoading?: string | null
}

export interface ToastView {
  /** 每次 Hud.Toast 调用 +1 */
  seq: number
  text: string
  color?: UiColor
  /** 显示秒数（原版默认 1.8） */
  dur?: number
}

export interface TitleToastView {
  seq: number
  /** 称号名 */
  name: string
  /** 称号图标：一个字 / emoji，或 ./ui/xxx.png */
  icon?: string
}

export interface LoadingView {
  /** 0..1 */
  progress: number
  text?: string
}

// ============================================================================ 局内 HUD（Hud.lua）

export interface HudView {
  /** 本单资金（左上角金币；界面自己做滚动计数） */
  coins: number
  /** 金币跳一下（原版 Hud.PulseCoins）：每次 +1 */
  coinPulse?: number
  /** 渣土袋 */
  bag: number
  bagCap: number
  /** 左上金币下面一行：手上这把工具花多少耗材（原版 0d4b045 Hud.CostLine）；kind 决定颜色；text 空不显示 */
  cost?: { text: string; kind: 'power' | 'fuel' | 'explosive' | 'free' | 'none' } | null
  /** 准星：none 灰白点 / ok 白点（对准能砸的）/ warn 橙点（砸不动、太远） */
  aim: 'none' | 'ok' | 'warn'
  /** 准星下方的提示（橙字，原版 info.aimText） */
  aimText?: string
  /** 蓄力条（大锤按住）：charging 时显示，charge 0..1 */
  charging: boolean
  charge: number
  /** 连击数（≥3 才显示「连击 ×N」） */
  combo: number
  /** 底部提示条（原版 info.hint，如「渣土袋满了 → 去场地左边的粉碎机（黄线处）倒料」） */
  hint?: string
  /** 底部工具栏，从左到右 ≤ 9 格（原版 Hud.ToolbarIds）；数字键 1–9 对应 */
  tools: ToolSlotView[]
  /** 右上「升级」按钮红点（State.CanAffordSomething） */
  upgradeDot: boolean
  /** 隐藏右上「升级」（原版一直有；预留） */
  hideUpgrade?: boolean
  /** 自由拆（收工后「继续自由拆」）：右上多一个「首页」（原版 bbb1d77 Hud info.freeMode），点了回调 onFreeHome */
  freeHome?: boolean
  /** 右上「脱困」闪烁（Hud.FlashUnstuck 的剩余秒数 > 0 时为 true；界面自己 4Hz 闪） */
  unstuckFlash: boolean
  /** 全屏闪光层（≈ Hud.ScreenFlash：颜色 0–255 + 这一帧不透明度；不吃点击）；null 不显示 */
  screenFlash?: { r: number; g: number; b: number; opacity: number } | null
  /** 右上「编组」（拿炸药时出现）：文字如「编组 1」；null 收起（Hud.SetGroupTile） */
  group?: string | null
  /** 右上「待领」按钮（原版 0d4b045 Hud.SetPending：金色箱武器 + 没看的开箱加倍，「升级」正下方）；null 收起 */
  offer?: PendingOfferView | null
  /** 左侧限时道具竖排（Hud.SetBuffs），≤ 6 个 */
  buffs: BuffView[]
  /** 顶部合同条（Hud.UpdateContract）；null 隐藏（自由拆 / 没接活） */
  contract?: ContractBarView | null
  /** 合同条收起成一行（Prefs.hudMini）；点「收起」/ 点那一行回调 onContractMini */
  contractMini: boolean
  /**
   * 主动技能按钮（拿着带 skill 的武器时给：现在只有「超载蓝焰拆楼炮」的奇点炮）：cd 剩余秒数（0 = 可用）、cdMax 冷却总长、name 技能名。
   * 原版 2bf27d7：只在电脑上出（带冷却圈）；手机 / 「在电脑上试手机按键」时由触控面板右侧的「技能」键负责（PadView.skill），这里不给
   */
  ult?: { cd: number; cdMax?: number; name?: string } | null
  /** 顶部「免耗材 3 分钟」激励补给条（Hud.SetAdBanner）；null 收起 */
  banner?: AdBannerView | null
  /** 开箱加倍卡片（CratePanel.ShowBoost）；null 收起 */
  boost?: BoostCardView | null
  /** 飘字（Hud.Float）：主循环负责每帧把世界坐标投影到屏幕，界面按 t 算淡出和弹跳 */
  floats: FloatView[]
  /** 场景标签（Hud.SetWorldLabel：楼名 · 已拆%、粉碎机、训练目标…）；屏幕坐标 */
  labels: WorldLabelView[]
  /** 性能面板文字（测试期）；null 隐藏 */
  perf?: string | null
  /**
   * 爬塔局内（原版 2bf27d7 Hud info.tower）：合同条换成「第N层 · mm:ss · d%/100%」一行 + 词缀小字；渣土袋、耗材行藏起来；
   * 右上「升级」换成「整备」、多一个「首页」，方块收窄到 50。null = 合同模式
   */
  tower?: TowerHudView | null
}

/** 爬塔局内顶栏（≈ Hud.lua 第 2992–3045 行 UpdateContract 的爬塔分支；拼法在 game/tower/tower-hud.ts） */
export interface TowerHudView {
  /** 顶栏有没有（合同没在干活时没有，同原版 cinfo = nil） */
  bar: {
    /** 「第3层 · 01:15 · 42%/100%」或「第3层·前往目标」 */
    line: string
    /** 进度条 0..1、达标变绿 */
    value: number
    ok: boolean
    /** 验收线刻度 0..1（≥0.955 画在最右 = 100%） */
    marker: number
    /** 剩 ≤30 秒：橙字 + 每秒脉动放大 */
    urgent: boolean
    pulse: number
    /** 下一行词缀 / 特殊层短标签（≤10 字）；空不显示；ok 绿 / 否则橙 */
    special?: string | null
    specialOk?: boolean
  } | null
  /**
   * 右上「超武」方块（原版 2bf27d7 Hud.lua 第 1156 行 hud_tower_super：竖版 Theme.SuperButton 50×54，紫色呼吸光，
   * 在「整备」和「脱困」之间，第 1979 行爬塔时才显示）；点了回调 onTowerSuper
   */
  superTile?: boolean
  /**
   * 右上「直达下一栋」（原版 2bf27d7 Hud.lua 第 1158 行 hud_tower_next：104×38 金色切角、13 号粗体深棕字，在「待领」下面；
   * 整图过图 3 秒还没走到本层地块时出现，Hud.SetTowerNextVisible）；点了回调 onTowerNext
   */
  next?: boolean
}

// ============================================================================ 爬塔（原版 2bf27d7 TowerPanel / TowerCards）

/** 一个按钮的样子（原版 Theme.Button / AdButton 的可变属性） */
export interface TowerBtnView {
  text: string
  visible?: boolean
  disabled?: boolean
  /** primary / secondary / accent / ghost（Theme.SetKind） */
  kind?: string | null
}

/** 整备面板武器页一行（≈ TowerPanel buildWeaponRow + refreshWeaponRow） */
export interface TowerWeaponRowView {
  id: string
  name: string
  /** 名字后面那一小段（「Lv.1/30 · 伤害1.50×」「第3层已解锁」「第8层解锁」…）和颜色（good 绿 / yellow / orange） */
  lv: string
  lvColor: 'good' | 'yellow' | 'orange'
  desc: string
  /** 绿色小字（「下级 1.68× · 范围1.18×」「售价 6,570 金币」…） */
  stat: string
  pin: TowerBtnView
  /** 免费升（有免费次数时） */
  free: TowerBtnView
  up: TowerBtnView
  /** 装备 / 使用中 / 买 X / 需 X / 未解锁 */
  act: TowerBtnView
  /** 看视频解锁（超级武器 / 巨锤；不支持激励视频时不出） */
  watch: TowerBtnView
  /** 正在用：黄边 */
  equipped: boolean
}

/** 整备面板技能页一行（≈ TowerPanel buildSkillsTab + Refresh 技能页） */
export interface TowerSkillRowView {
  id: string
  name: string
  lv: string
  lvColor: 'good' | 'yellow'
  /** 「当前：… → 下级：…」 */
  eff: string
  desc: string
  free: TowerBtnView
  up: TowerBtnView
}

export interface TowerPrepView {
  /** 打开时 +1（界面复位页签、滚动） */
  openSeq: number
  /** 数据变了 +1（只在变了时重排） */
  rev: number
  tab: 'weapons' | 'skills'
  /** 爬塔钱包 */
  coins: number
  /** 「第13层 · 最高12 · 免费升×0（今日剩6/6）」 */
  summary: string
  /** 「本层词缀：… | 本段增益：…」 */
  buffLine: string
  /** 底栏「携带 4/9 把 · 城中村」 */
  pinSummary: string
  /** 「开始第 13 层」 */
  startText: string
  /** 战前助推栏（失败 ≥1 次）：label 那句话、frenzy「30秒狂暴」按钮、trial「试用X」按钮（null 不出）；整栏 null 不出 */
  overdrive: { label: string; frenzy: boolean; trial: string | null } | null
  weapons: TowerWeaponRowView[]
  skills: TowerSkillRowView[]
  /** 底栏「超武」紫色按钮（原版 TowerPanel.lua 第 399 行 tower_prep_super，在「回首页」左边）；点了 onTowerPrepAction('super') */
  superBtn?: boolean
  /**
   * 当前显示哪块面板（≈ TowerPanel view_ + applyView）：prep 整备 / super 超武。两块共用「开着」（TowerPanel.IsOpen），
   * 超武开着时整备那块藏起来；不给 = prep
   */
  panel?: 'prep' | 'super'
  /** 超武面板（panel = 'super' 时给） */
  super?: TowerSuperView | null
}

/** 超武面板（原版 2bf27d7 TowerPanel super 视图：页签 超级武器 / 巨锤进阶，右上金币、✕，底栏说明 + 「返回」） */
export interface TowerSuperView {
  /** 打开超武时 +1（界面复位滚动） */
  openSeq: number
  /** 数据变了 +1 */
  rev: number
  tab: 'supers' | 'hammer'
  coins: number
  /** 超级武器页顶部说明条的字（标签「超级武器」+ 这句）；null 整条不出（不支持激励视频） */
  intro: string | null
  /** 底栏左边的说明；空串不写字（不支持激励视频） */
  note: string
  /** 超级武器页：破城巨锤一行 + 超级武器各行（行的内容同整备武器行，原版 refreshWeaponRow） */
  rows: TowerWeaponRowView[]
  hammer: TowerHammerView
  /** 不支持激励视频（233 版：看视频按钮和「看视频…」的字一律不出，同原版规则不给替代） */
  noAds: boolean
}

/** 巨锤进阶页（原版 TowerPanel.lua 第 245–312 行 buildHammerTab + Refresh 巨锤页） */
export interface TowerHammerView {
  /** 「破城巨锤（2/3）」 */
  title: string
  desc: string
  /** 进度条 0..1（段数 / 3） */
  progress: number
  /** 「看视频保留(1/3)」/「看视频强化(n/3)」（满 3 段或不支持激励视频时不出） */
  watch: TowerBtnView
  /** 满 3 段：「已满阶永久解锁」绿标签 */
  maxTag: boolean
  /** 「阶段进阶（看视频依次激活）」 */
  stageTitle: string
  /** 三段说明，已激活的 on（绿字） */
  stages: { text: string; on: boolean }[]
  /** 「武器升级强化（保留后在超级武器页升级）」 */
  evoTitle: string
  /** Lv10 / 20 / 30 强化，已达到的 on（绿字） */
  evos: { text: string; on: boolean }[]
}

/** TowerCards 的一个控件（game/tower/tower-cards.ts Widget；隐藏的控件文字不清，同原版） */
export interface TowerWidgetView {
  text: string
  visible: boolean
  disabled: boolean
  loading: boolean
  color: string | null
  kind: string | null
  count: [number, number] | null
}

/** 通关 / 失败 / 巨锤引导 / 三选一四张卡（原版 TowerCards.lua；同一时间只开一张） */
export interface TowerCardsView {
  rev: number
  winOpen: boolean
  failOpen: boolean
  starterOpen: boolean
  buffOpen: boolean
  win: Record<'headline' | 'earned' | 'bossFreeBadge' | 'starterBtn' | 'weaponBtn' | 'doubleBtn' | 'adStrip' | 'freeUpBtn' | 'adHint' | 'note' | 'buffBtn' | 'nextBtn' | 'prepBtn' | 'homeBtn', TowerWidgetView>
  fail: Record<'headline' | 'info' | 'weakenLabel' | 'weakenBox' | 'reviveBtn' | 'frenzyBtn' | 'trialBtn' | 'adHint' | 'odBox' | 'retryBtn' | 'prepBtn', TowerWidgetView>
  starter: Record<'title' | 'desc' | 'watchBtn' | 'adHint' | 'goBtn', TowerWidgetView>
  buff: {
    sub: TowerWidgetView
    cards: { id: string | null; card: TowerWidgetView; title: TowerWidgetView; tag: TowerWidgetView; desc: TowerWidgetView; btn: TowerWidgetView }[]
    replaceTitle: TowerWidgetView
    replaceBtns: TowerWidgetView[]
    replaceBox: TowerWidgetView
    statusLabel: TowerWidgetView
    rerollBtn: TowerWidgetView
    skipBtn: TowerWidgetView
  }
  /** 不支持激励视频（233 版：卡上所有看视频按钮不出，同原版规则不给替代） */
  noAds?: boolean
}

export interface ToolSlotView {
  /** 工具 id（图标 ./ui/tool_<id>.png） */
  id: string
  /** 格子上的短名（不给就用界面里原版 SHORT_TOOL 表：fist→手套、sledge→大锤…） */
  name?: string
  /** active 在手 / usable 已有能拿 / locked 没买（显示本单价格） */
  state: 'active' | 'usable' | 'locked'
  /** 没买的：本单价格（Run.ToolPrice）；null 显示「—」 */
  price?: number | null
  /** 没买且本单资金买得起：黄字价格 + 红点 */
  canBuy?: boolean
  /** 金色箱试用的武器：橙边、橙字 */
  trial?: boolean
}

export interface PendingOfferView {
  /** 一共几条：1 条写「领取 <name> / mm:ss 内有效」，多条写「待领 N 个 / 最快 mm:ss」 */
  count: number
  /** 第一条（最快过期）的键（gold / b<seq>）、名字（金色箱是武器名，加倍是「开箱加倍」） */
  key: string
  name?: string
  /** 第一条剩余秒数 */
  remain: number
  /** 第一条的图标：图标名（tool_<id> / icon_coin / ui_xxx，./ui/<名>.png）或一个字符（道具字形） */
  icon: string
}

/** 待领列表弹窗的一行（原版 CratePanel buildPendList：图标、标题、说明、倒计时、「看视频领取」「放弃」） */
export interface CratePendRowView {
  key: string
  title: string
  desc: string
  /** 图标名或一个字符（同 PendingOfferView.icon） */
  icon: string
  remain: number
  /** 233 版：这一条有免广告卡直接领（按钮不画电视、写「直接领取」） */
  free?: boolean
}

export interface CratePendView {
  rows: CratePendRowView[]
}

export interface BuffView {
  id: string
  /** 道具名（黄字），如「加速卡」 */
  name: string
  /** 图标：./ui/xxx.png 路径，或一个字符（⚡ ✊ ×2 …） */
  icon?: string
  /** 剩余秒数 / 总秒数（倒计时圈；≤5 秒变橙） */
  remain: number
  total: number
}

export interface ContractBarView {
  /** 合同名（「老平房」「新手训练场」） */
  title: string
  /** 剩余工期（秒）；≤30 秒变橙并跳动 */
  timeLeft: number
  /** 拆除率 0..1 */
  demolish: number
  /** 验收线 0..1（达标线刻度） */
  target: number
  /** 分项验收：主楼拆除率 / 主楼要求（有就显示「拆除 0%·主楼 0/90%」） */
  main?: number | null
  mainTarget?: number | null
  /** 是否已达标（不给就按 demolish ≥ target）：拆除条变绿 */
  met?: boolean
  /** 清运率 0..1 */
  clear: number
  /** 达标了：显示「收工结算」按钮 */
  reached: boolean
  /** 本单已花耗材（金额）；null 不显示 */
  spent?: number | null
  /** 本单耗材分项（电 / 油 / 炸药，四舍五入）和本单进账（原版 0d4b045：合同条写「耗材 X（电 a · 油 b · 炸药 c）· 占进账 y%」，超过一半标红） */
  spentPower?: number
  spentFuel?: number
  spentExplosive?: number
  earned?: number
  /** 特殊验收状态说明（「保留建筑：完好（零损伤才拿满星）」「炸药 16/24 · 点「引爆」」）；空不显示 */
  special?: string
  /** 特殊说明颜色：true 绿 / false 橙 */
  specialOk?: boolean
}

export interface AdBannerView {
  /** 点位（回调时原样带回），如 free_upkeep */
  kind: string
  /** 按钮文字（「免耗材 3 分钟」） */
  text: string
  /** 今天 / 本单还剩几次（角标 remain/total）；不给不显示 */
  remain?: number | null
  total?: number | null
}

export interface BoostCardView {
  /** 卡片标题（「铁皮工具箱：道具时长 ×3」） */
  title: string
  /** 广告按钮文字 */
  button: string
  remain?: number | null
  total?: number | null
  /** 卡片还剩多久自己收起 0..1（CratePanel.SetBoostLeft） */
  left: number
  /** 买了免广告卡：按钮不显示电视图标，直接领 */
  adFree?: boolean
}

export interface FloatView {
  /** 稳定 id（同一条飘字每帧同一个 id） */
  id: number
  text: string
  /**
   * 摆好的框中心（基准像素，已经加上上升量、避开别的飘字和连击字、夹在屏幕里；原版 2bf27d7 Hud.Update 飘字那段）。
   * 界面照原版：字条宽 260、左边 = x − 130、上边 = y − h / 2
   */
  x: number
  y: number
  /** 框高（基准像素，没缩放） */
  h?: number
  /** 出现了多少秒（上浮用；合并后不回退） */
  t: number
  /** 不透明度（前 60% 寿命不透明，之后淡出）、弹一下的缩放（刚出现 / 刚合并时 0.12 秒） */
  alpha?: number
  scale?: number
  color?: UiColor
  /** 字号 pt（原版默认 18） */
  size?: number
  /** 投影失败（在背后）或屏幕上摆不下时给 false 隐藏 */
  visible?: boolean
}

export interface WorldLabelView {
  /** 槽位 1..6（原版 worldLabels_ 下标） */
  id: number
  text: string
  x: number
  y: number
  color?: UiColor
}

// ============================================================================ 首页（Home.lua）

export interface HomeView {
  /** 主按钮：continue 继续施工 / start 开始拆楼（首次）/ next 接下一单 */
  mainMode: 'continue' | 'start' | 'next'
  /** 主按钮小字，主循环照原版拼好：「#15 旧机关大院 · 价款 20,000」「第 1 单 · 路边小平房」「#4 老公寓 · 拆除 37%」 */
  mainSub: string
  /** 主按钮对应的合同 id（回调 onHomeMain 带回） */
  contractId?: string | null
  /** 资质（D/C/B/A/S…）与总星：「资质 S 级 · 总星 35」 */
  rank: string
  totalStars: number
  /** 已验收单数：「砸墙拆除工程队 · 已验收 14 单」 */
  completed: number
  /** 新手训练没做完：「新手教程」红点 + 「第一次玩？先来 5 分钟训练」 */
  trainingFresh: boolean
  /** 右下今日首单补给牌（Home.SetDailyCrate）；null 隐藏 */
  daily?: { title: string; sub: string } | null
  /** 各入口红点（预留：称号墙有新称号时 records 红点） */
  dots?: { board?: boolean; catalog?: boolean; achieve?: boolean; records?: boolean }
  /** 右上「免广告卡」小入口（233 版，PlatformApi.iap）：null / 不给 = 不显示（没配置 appKey、不在 233 里） */
  iap?: { priceText: string; owned: boolean } | null
  /**
   * 盖在首页上问「第一次来工地？要不要先走一遍新手教程？」（原版 bf6a7dc Home.lua ask_：新玩家、没在干活、没问过才问）；
   * 两个按钮回调 onHomeTutorialAnswer(false / true)
   */
  askTutorial?: boolean
  /**
   * 第二按钮「无限爬塔」（原版 2bf27d7 Home.lua home_tower：橙色 236×76，在黄色合同主按钮右边）的小字：
   * 「第 N 层 · 最高 M 层」/「从第 N 层开拆」/「从第 1 层开拆」；不给 = 不出（老界面）
   */
  tower?: { sub: string } | null
}

// ============================================================================ 合同书（Hud.ShowBrief）

export interface BriefToolView {
  id: string
  /** 短名（不给用 SHORT_TOOL） */
  name?: string
  /** 开工在手（入门工具）：绿字「开工在手」 */
  entry?: boolean
  /** 本单价格（炸药是每包价，perPack = true 写「每包 X」） */
  price?: number | null
  perPack?: boolean
}

export interface BriefView {
  /** 换一份合同 / 重新打开时 +1（盖章动画复位） */
  seq: number
  /** 合同在合同板上的序号（第几单）：合同编号 CL-004 */
  index: number
  /** 章名「第一章 · 单栋拆除」 */
  chapterName: string
  name: string
  client: string
  /** 乙方（Hud.COMPANY，默认「砸墙拆除工程队」） */
  company?: string
  address?: string
  /** 片区栋数（>1 写「片区 · N 栋楼」，否则「单栋」） */
  area?: number
  /** 工期（秒） */
  time: number
  pay: number
  /** 验收线 / 清运加星线 / 提前收工加星线（剩余工期比例），0..1 */
  target: number
  clearTarget: number
  timeStar: number
  bonus2: number
  bonus3: number
  /** 工程内容正文（def.desc） */
  desc: string
  /** 推荐工具（Hud.RecommendText 的素材）：入门工具名、本段主力名（可空）、主力是不是这单的硬骨头（def.reqTool）、其余几件名字 */
  entryName: string
  mainName?: string | null
  mainIsReq?: boolean
  otherNames: string[]
  /** 第二条 本单工具（本段 5–8 件 + 炸药） */
  tools: BriefToolView[]
  /** 开工备用金（Run.StartBudget） */
  startBudget: number
  /** 特殊条件：tutorial / training / precision / topple / blast / bridge / sequence / night */
  special?: string | null
  /** 第三章起的大地块合同（def.level 存在） */
  level?: boolean
  /** 分项验收：主楼拆除率要求 */
  mainTarget?: number | null
  /** 保留建筑每格扣款 */
  penalty?: number
  /** 再承包（以前验收过）：价款比例（Config.Econ.replayPay）；null = 第一次 */
  replayPay?: number | null
  /** 资质、总星（右栏「砸墙拆除工程队 / 资质 S 级 · 总星 35」） */
  rank: string
  totalStars: number
  /** 开工补给按钮（广告 start_supply，Hud.SetBriefSupply）；null 不出 */
  supply?: { text: string; remain?: number | null; total?: number | null; done?: boolean; adFree?: boolean } | null
  /** 今日首单补给（不看视频，开工自动到账）金额，>0 时按钮上方写一行 */
  daily?: number
  /** 233 版：当前环境不支持激励视频（合同书上不写「广告免费领」之类的说法） */
  noAds?: boolean
}


// ============================================================================ 验收单（Hud.ShowResult）

export interface ResultView {
  /** 每次新结果 +1（星星、逐行入账、盖章动画从头播） */
  seq: number
  index: number
  name: string
  client: string
  /** 新手训练场的练习单：按钮换成「开始第 1 单 / 回首页 / 再练一遍」，不计星 */
  training?: boolean
  /** 拆除率到线（验收合格） */
  met: boolean
  /** 没达标的原因：timeout 工期到了没拆完 / 其他 = 没达到拆除线 */
  reason?: 'timeout' | 'target' | string
  stars: number
  demolish: number
  target: number
  clear: number
  clearTarget: number
  star2: boolean
  star3: boolean
  /** 剩余工期（秒） */
  timeLeft: number
  timeStar: number
  /** 特殊验收（precision / topple）：达成与否、保留建筑受损格数 */
  special?: string | null
  specialOk?: boolean
  protectedDamage?: number
  /** 合同价款（已扣受损）、受损扣款、星级奖金 */
  pay: number
  deduct: number
  bonus: number
  /** 碎渣收入（粉碎机卖的钱）、总进账（含开箱 / 道具现金） */
  debris: number
  earned: number
  /** 破了这单的纪录 */
  improved?: boolean
  /** 再承包：原价款（价款按 replayPay 结算） */
  replay?: { payFull: number; ratio: number } | null
  /** 本单净赚（记进成绩）；null 不写 */
  net?: number | null
  /** 本单资金余额（收工清零）；null 不写 */
  runLeft?: number | null
  /** 耗材明细 */
  upkeep?: { spent: number; explosive: number; fuel: number; power: number } | null
  /** 追加的账目行（Hud.AddResultLines）：接着逐行入账的节奏亮出来；emph = 红字放大 */
  extraLines?: { text: string; emph?: boolean }[]
}

export interface OvertimeView {
  /** 当前拆除率、验收线 0..1 */
  demolish: number
  target: number
  /** 广告剩余次数角标 */
  remain?: number | null
  total?: number | null
  adFree?: boolean
}

// ============================================================================ 工具棚 / 工具图鉴（Shop.lua）

export interface ToolStatsView {
  /** 伤害每秒（吸渣机是每秒吸几块：suck = true） */
  dps: number
  suck?: boolean
  /** 半径（米）、射程（米） */
  radius: number
  range: number
  /** 耗材：每秒（或炸药每包）金额；kind 为空 = 不花钱 */
  upkeep: number
  upkeepKind?: 'power' | 'fuel' | 'explosive' | null
  /** 四根数值条的长度 0..1（原版 norm：按普通武器最大值开方归一，神装顶满） */
  norm: [number, number, number, number]
}

export interface ShopToolView {
  id: string
  /** 全名（卡片、详情标题） */
  name: string
  /** 档位 1..4（手工 / 电动 / 机械 / 神装）：「机械 · 第 3 档」 */
  tier: number
  desc: string
  stats: ToolStatsView
  // ---- 单内工具棚
  /** 已拥有（含试用） */
  owned?: boolean
  /** 金色箱试用中 */
  trial?: boolean
  /** 正拿在手里 */
  using?: boolean
  /** 本单等级、满级、下一级价格（null = 满级） */
  level?: number
  maxLevel?: number
  levelCost?: number | null
  /** 本单价格（null = 这一段不卖） */
  price?: number | null
  /** 能看视频免费升一级（广告 free_upgrade）：剩余 / 总次数 */
  freeLevel?: { remain?: number | null; total?: number | null } | null
  /** 能「看视频直接拥有」（广告 tool_free，原版 7dfc5a9：本段没拥有的工具里破坏力最低那件）：剩余 / 总次数 */
  freeTool?: { remain?: number | null; total?: number | null } | null
  // ---- 首页工具图鉴
  /** 这段的入门工具（开工在手） */
  entry?: boolean
  /** 价格约为这单全清碎渣收入的比例 0..1 */
  ratio?: number
}

export interface ShopUpgradeView {
  id: string
  name: string
  desc: string
  level: number
  max: number
  /** 下一级价格；null = 已满级 */
  cost: number | null
  /** 能「一键满级」（广告 upgrade_max，原版 7dfc5a9：看视频直接升到最高级，不限次数；原来是 free_upgrade 免费升一级） */
  free?: boolean
}

export interface CatalogSegView {
  /** 段名：新手 / 电动入门 / 钢混 / 挖掘机 / 长臂 / 铁球 / 神装 */
  name: string
  /** 合同范围「#1–3」 */
  range: string
  /** 入门工具名 */
  entryName: string
  tools: ShopToolView[]
}

export interface ShopView {
  /** shop 单内工具棚 / catalog 首页工具图鉴（只读） */
  mode: 'shop' | 'catalog'
  /** 打开时 +1：界面按 tab / select / seg 复位选择 */
  openSeq: number
  rev?: number
  /** 本单资金 */
  coins: number
  /** 打开时停在哪一页（原版 Shop.Open({ tab })）：tools 本段工具 / up 通用升级 */
  tab?: 'tools' | 'up'
  /** 打开时选中哪件（原版：本段还没买的最便宜那件；工具栏点进来的那件） */
  select?: string | null
  /** 本段工具页的卡片（本段窗口 + 本单试用的武器，炸药不在内） */
  tools: ShopToolView[]
  /** 通用升级页（臂力、渣土袋、吸渣范围、粉碎机、劳保鞋、安全帽） */
  upgrades: ShopUpgradeView[]
  /** 免费升级（广告）本单剩余 / 总次数；null = 没有免费升级可用 */
  freeUpgrade?: { remain: number; total: number } | null
  /** 页签红点 */
  dots?: { tools?: boolean; up?: boolean }
  /** 图鉴：7 段 + 打开时停在第几段（0 基） */
  segs?: CatalogSegView[]
  seg?: number
  adFree?: boolean
}

// ============================================================================ 合同板（Board.lua）

export interface BoardChapterView {
  /** 章号 1..5 */
  id: number
  /** 页签短名「一 · 单栋」 */
  short: string
  /** 章名「第三章 · 大楼与连体建筑」（敬请期待时用） */
  name: string
  stars: number
  maxStars: number
}

export interface BoardContractView {
  id: string
  /** 序号（第几单） */
  index: number
  chapter: number
  name: string
  stars: number
  pay: number
  /** 工期（秒） */
  time: number
  unlocked: boolean
  /** 解锁要的总星数 */
  unlockAt: number
  /** 片区栋数（>1 出「N 栋」标签） */
  area?: number
  /** 特殊条件 → 标签：新手 / 精准拆除 / 定向倒塌 / 爆破许可 / 连廊 / 分段起爆 / 夜班 */
  special?: string | null
  /** 分项验收 */
  mainTarget?: number | null
  /** 本段主力（「主力 挖掘机」）：短名 */
  reqTool?: string | null
}

export interface BoardView {
  openSeq: number
  rev?: number
  /** 资质、总星、下一级要的星（null = 满） */
  rank: string
  totalStars: number
  nextAt?: number | null
  /** 打开时停在第几章（原版：进度所在的章） */
  chapter: number
  chapters: BoardChapterView[]
  contracts: BoardContractView[]
  /** 推荐的那一单（已解锁、还没验收的第一单） */
  recommended?: string | null
  /** 测试：全部显示（State.unlockAll） */
  unlockAll?: boolean
  /** 测试入口「测试全开」 */
  dev?: boolean
}

// ============================================================================ 暂停（PauseMenu.lua）

export interface PauseView {
  /** working 合同进行中 / free 自由拆 / none 还没接活 */
  state: 'working' | 'free' | 'none'
  index?: number
  name?: string
  timeLeft?: number
  demolish?: number
  target?: number
  clear?: number
  /** 本单资金 */
  coins: number
  /** 工具棚红点 */
  shopDot: boolean
}

// ============================================================================ 设置（Settings.lua + Prefs.lua）

export type SettingKey = 'sfx' | 'mute' | 'quality' | 'fps' | 'sens' | 'stick' | 'vibrate' | 'lightWall'

export interface SettingsView {
  openSeq: number
  /** 打开时停在哪页（不给停在上次那页） */
  page?: 'sound' | 'graphics' | 'controls' | 'other' | 'dev' | null
  /** 手机：操作页显示摇杆 / 自定义按键 / 震动；电脑：键位说明 / 在电脑上试手机按键 */
  mobile: boolean
  sfx: number
  mute: boolean
  quality: 'low' | 'mid' | 'high'
  fps: 30 | 60
  /** 视角灵敏度 0.4..2.5 */
  sens: number
  /** 画面页「拆除区光墙」开关（Prefs.lightWall；原版 bf6a7dc） */
  lightWall: boolean
  /** 摇杆浮动 / 固定 */
  floating: boolean
  vibrate: boolean
  version: string
  company?: string
  /** 测试页（Config.DevTools）；unlockAll = State.unlockAll */
  dev?: { unlockAll: boolean } | null
}

// ============================================================================ 开箱（CratePanel.lua）与金币不够（ShortPanel.lua）

export interface CrateOfferView {
  /** 武器 id（图标 tool_<id>.png） */
  tool: string
  name: string
  /** 「神装 · 第 4 档」 */
  tierName: string
  desc: string
  /** 剩余领取秒数 / 总秒数（倒计时圈） */
  remain: number
  total?: number
  /** 按钮文字（训练场「免费领取（训练场）」） */
  watchText?: string
  adRemain?: number | null
  adTotal?: number | null
  /** 买了免广告卡：直接领（按钮不画电视） */
  adFree?: boolean
}

export interface ShortView {
  tool: string
  name: string
  price: number
  have: number
  gap: number
  /**
   * 广告按钮：mode = free「看视频直接拥有」（原版 7dfc5a9 tool_free）/ gap「看广告补齐差价，直接拥有」（差额 ≤ 20%）；
   * note 是按钮下面那行说明；null 不出
   */
  ad?: { mode?: 'free' | 'gap'; remain?: number | null; total?: number | null; note?: string } | null
  /** 钱够（只在能看视频直接拥有时会因为钱够还弹）：标题「获取工具」、不显示「还差」、底部按钮「花 X 买下」 */
  affordable?: boolean
}

// ============================================================================ 成就（AchievePanel.lua）

export interface AchieveView {
  rev?: number
  list: { id: string; name: string; desc: string; done: boolean }[]
}

// ============================================================================ 成绩 + 称号墙（替代原版排行榜；数据来自 records.ts）
// 字段对应 records.ts：每一单 = Records.contractBest(id)（ContractBest），最近战绩 = Records.data.recent（RecentRun），
// 称号 = TITLE_DEFS + Records.data.titles；拼法见 main/views.ts recordsView。训练场（练习单）不进成绩。

export interface RecordContractView {
  id: string
  index: number
  name: string
  unlocked: boolean
  /** 最好星级（ContractBest.bestStars 和合同记录里大的那个） */
  stars: number
  /** 验收合格次数（ContractBest.clears） */
  clears: number
  /** 最快完工（秒，开工到收工；只算达标的，ContractBest.bestTime）；null = 没合格过 */
  bestTime?: number | null
  /** 最赚（达标那几次里本单净赚最高，ContractBest.bestNet） */
  bestNet?: number | null
  /** 最近一次结算（毫秒时间戳，ContractBest.lastAt） */
  lastAt?: number | null
}

/** 最近战绩一条（records.ts RecentRun） */
export interface RecordRecentView {
  /** 毫秒时间戳 */
  at: number
  /** 合同 id（点合同时按它筛选）、序号（RecentRun.no）、名字 */
  id: string
  index: number
  name: string
  stars: number
  /** 达标；false = 违约 */
  met: boolean
  /** 用时（秒，RecentRun.timeUsed） */
  time: number
  net: number
  /** 这次刷新了这单的最快 / 最赚（「新纪录」） */
  pbTime?: boolean
  pbNet?: boolean
  /** 再承包（这单以前达标过） */
  replay?: boolean
  /** settle 收工 / timeout 工期到了 */
  reason?: string
}

export interface TitleView {
  id: string
  name: string
  /** 图标：一个字 / emoji，或 ./ui/xxx.png */
  icon: string
  /** 分类 id（对应 titleCats） */
  cat: string
  /** 解锁条件（点开看） */
  desc: string
  /** 稀有度（records.ts TitleRarity：common / rare / epic / legend）与叫法（普通 / 稀有 / 史诗 / 传说）；界面按它给奖章描边 */
  rarity?: 'common' | 'rare' | 'epic' | 'legend'
  rarityName?: string
  unlocked: boolean
  /** 解锁时间（毫秒时间戳） */
  at?: number | null
  /** 隐藏称号：没解锁时显示「？？？」和 hint */
  hidden?: boolean
  hint?: string
  /** 进度 [当前, 目标]（目标 > 1 才画进度条） */
  progress?: [number, number] | null
  /** 新解锁、还没看过（NEW 角标；打开称号墙时回调 onTitlesSeen） */
  fresh?: boolean
}

export interface RecordsView {
  openSeq: number
  /** 233 排行榜可以看（233DS 登录好且可玩）：标题栏出「排行榜」按钮，点了开 233 平台榜单页 */
  leaderboard?: boolean
  rev?: number
  /** 打开时停在哪个页签 */
  tab?: 'records' | 'titles'
  /** 打开时选中哪一单（验收单「本单成绩」进来）；不给选「总览」 */
  select?: string | null
  /** 最高合同（验收合格的最高一单，Records.topContract：第几单 + 合同）；null = 还没有。总星看 totalStars */
  top?: { index: number; id: string; name: string } | null
  /** 资质、总星 */
  rank: string
  totalStars: number
  /** 累计：通关次数（Records.totalClears）、净赚（State.wealth）、拆掉格数（State.stats.cells）、来干活天数（Records.data.days） */
  totals: { clears: number; net: number; cells?: number; days?: number }
  /**
   * 爬塔最高层（233 版：原版 cl_tower 云排行榜换成本机成绩，Records.data.tower）；不给 = 不出这一栏。
   * loop = 最高层在无限模式第几圈（0 = 主线 1–120；game/records.ts towerLoopOf）
   */
  tower?: { best: number; at: number | null; loop?: number } | null
  /** 按章分组的每一单 */
  chapters: { name: string; contracts: RecordContractView[] }[]
  /** 最近战绩（新 → 旧，≤ 20 条） */
  recent: RecordRecentView[]
  titles: TitleView[]
  titleCats: { id: string; name: string }[]
  /** 佩戴中的称号 id */
  equipped?: string | null
}

// ============================================================================ 新手训练场（Training.lua）

export interface TrainingView {
  /** 第几站 1..total */
  step: number
  total: number
  title: string
  /** 正文（手机有专门写法的用手机版） */
  body: string
  /** 进度行（黄字）；空不显示 */
  progress?: string
  /** 这一步刚完成：「✓ 完成！」 */
  done?: boolean
  /** 讲解步：「明白了」按钮文字 */
  button?: string | null
  /** 最后一站没有「跳过这步」 */
  canSkip: boolean
  /** 箭头 + 黄框指着的界面按钮；null 不指 */
  pointAt?: UiTarget | null
}

// ============================================================================ 手机触控面板（TouchPad.lua）

/** 一个按键在屏幕上的摆放（设计单位：屏幕短边 = 1080，已扣安全区） */
export interface PadSlot {
  /** 横向贴哪条边 / 纵向贴哪条边 */
  ax: 'l' | 'r'
  ay: 't' | 'b'
  /** 中心离那条边的距离 */
  x: number
  y: number
  /** 大小倍数 0.6..1.6、透明度 0.3..1 */
  size: number
  alpha: number
}

/** 手机按键（原版 4b7df89 去掉了「切换」：换工具直接点底部工具栏） */
export type PadKey = 'stick' | 'hit' | 'loop' | 'blast' | 'jump' | 'skill'
export type PadLayout = Record<PadKey, PadSlot>

export interface PadView {
  /** 启用（手机，或电脑上「在电脑上试手机按键」= forced） */
  active: boolean
  forced?: boolean
  /** 手上的工具（出手键图标 tool_<id> 与动词） */
  tool: string
  /** 出手键上的动词（原版 2bf27d7 TouchPad SetStatus verb = 当前工具的 verb：超级武器「甩链 / 连射 / 甩锤 / 蓄炮 / 砸地」；没有按工具表） */
  verb?: string | null
  /** 蓄力 */
  charge: number
  charging: boolean
  /** 已贴炸药包数（>0 才出「引爆」） */
  blast: number
  /** 正在出手（出手键亮） */
  firing?: boolean
  /** 能不能跳（空中半透明） */
  canJump?: boolean
  /** 手上武器的主动技能（原版 2bf27d7 TouchPad「技能」键：有才出；cd 剩余秒、cdMax 冷却总长、icon 图标名） */
  skill?: { name: string; icon: string; cd: number; cdMax: number } | null
  /** 攻击键冷却倒计时（原版 2bf27d7 TouchPad cdLeft / cdFrac：爬塔里挥完还要等冷却时 > 0；真实秒、剩余比例 0..1） */
  cdLeft?: number
  cdFrac?: number
  /** 存档里的布局（缺的补默认）、摇杆浮动 */
  layout?: Partial<PadLayout> | null
  floating: boolean
  /** 正在编辑布局（设置 → 自定义按键 → 主循环关掉设置后置 true） */
  editing?: boolean
}

// ============================================================================ 永久免广告卡（233 版新增；数据来自 PlatformGlue 的 PlatformApi.iap）

export interface IapView {
  /** 打开时 +1（不给也行） */
  openSeq?: number
  /** 商品名「永久免广告卡」、权益说明、价格「¥4.9」 */
  productName: string
  description: string
  priceText: string
  /** 当前 233 账号已拥有：按钮换成「已拥有」 */
  owned: boolean
  /** 正在登录 / 支付：按钮置灰「处理中…」 */
  busy: boolean
  /** 付款成功但权益没存上（PlatformApi.iap.recovery() = 'saving'）：按钮换成「重试保存权益」 */
  retrySave?: boolean
  /** 结果提示（支付成功 / 已取消 / 失败 / 结果待确认…，PlatformApi.iap.message()）；空不显示 */
  message?: string
}

// ============================================================================ 回调

export interface UiCallbacks {
  /** 任何按钮按下（点击音效） */
  onUiClick?(): void

  // ---- 首页
  /** 主按钮：continue 继续施工 / start 开始拆楼（直接进第 1 单）/ next 接下一单（id） */
  onHomeMain(mode: HomeView['mainMode'], contractId: string | null): void
  onHomeTraining(): void
  onHomeBoard(): void
  /** 「工具图鉴」 */
  onHomeCatalog(): void
  onHomeAchieve(): void
  /** 「成绩」（原版排行榜位置） */
  onHomeRecords(): void
  /** 成绩页标题栏「排行榜」：打开 233 平台榜单页（≈ 原版首页排行榜） */
  onOpenLeaderboard?(): void
  onHomeSettings(): void
  /** 今日首单补给牌 */
  onHomeDaily(): void
  /** 「要不要开始新手教程」：false「先不用，直接开工」/ true「开始新手教程」（都记成问过；要 → 进训练场）≈ Home.AnswerTutorial */
  onHomeTutorialAnswer(yes: boolean): void
  /** 「无限爬塔」：第一次进塔直接开打第 1 层，之后先到整备（≈ Home.PressTower → Tower.EnterFromHome） */
  onHomeTower?(): void
  /** 右上「免广告卡」小入口：打开 'iap' 弹窗（233 版） */
  onIapOpen?(): void
  /** 购买弹窗里的「¥4.9 购买」/「重试保存权益」（233 版；关闭走 onPopupClose('iap')） */
  onIapBuy?(): void

  // ---- 局内 HUD
  /** 工具栏：已有的工具 → 换上（Hud.ClickToolSlot → onToolClick） */
  onToolClick(id: string): void
  /** 工具栏：没买的 → 钱够直接买下换上，钱不够弹「金币不够」（main 的 tryBuyFromBar） */
  onToolBuy(id: string): void
  /** 右上「升级」：打开工具棚本段工具页 */
  onUpgrade(): void
  onUnstuck(): void
  onPause(): void
  /** 右上「编组」 */
  onGroup(): void
  /** 自由拆右上「首页」：直接回首页（自由拆没有中途存档可存） */
  onFreeHome?(): void
  /** 右上「待领」：只有金色箱一条 → 领取弹窗，否则待领列表（Crates.OpenPending） */
  onOffer(): void
  /** 待领列表：看视频领取 / 放弃（key = gold / b<seq>） */
  onPendWatch(key: string): void
  onPendDrop(key: string): void
  /** 奇点炮 */
  onUltimate(): void
  /** 爬塔右上「整备」（≈ Hud cb.onTowerPrep → Tower.OpenPrep） */
  onTowerPrep?(): void
  /** 爬塔右上「超武」（≈ main.lua 第 4468 行 onTowerSuper：同整备一样暂停本层，直接打开超武面板，关掉回到本层） */
  onTowerSuper?(): void
  /** 爬塔右上「直达下一栋」（≈ main.lua 第 4472 行 onTowerNext → Tower.TeleportToNext） */
  onTowerNext?(): void

  // ---- 爬塔整备面板（≈ TowerPanel 各按钮）
  /** 页签 weapons / skills */
  onTowerPrepTab?(tab: 'weapons' | 'skills'): void
  /**
   * 武器行 / 技能行 / 底栏的按钮：pin 携带、free 免费升、up 升级、act 装备 / 买、watch 看视频解锁（武器行）；
   * skillFree / skillUp（技能行）；frenzy / trial 战前助推；start 开始第 N 层；home 回首页；super 底栏「超武」（关掉回整备）；close ✕
   */
  onTowerPrepAction?(action: string, id?: string): void
  // ---- 爬塔超武面板（≈ TowerPanel super 视图）
  /** 页签 supers 超级武器 / hammer 巨锤进阶 */
  onTowerSuperTab?(tab: 'supers' | 'hammer'): void
  /**
   * 超级武器行的按钮（pin / free / up / act / watch，同整备武器行）；hammerWatch 巨锤进阶页「看视频保留 / 强化」；
   * back「返回」/ ✕（从整备进的回整备，局内直接打开的关掉回本层）
   */
  onTowerSuperAction?(action: string, id?: string): void
  /** 通关 / 失败 / 引导 / 三选一卡上的按钮（action = TowerCards.act 的名字：winNext、failRetry、buffCard …；arg = 卡 / 槽位下标） */
  onTowerCard?(action: string, arg?: number): void
  /** 合同条「收工结算」 */
  onSettle(): void
  /** 合同条收起 / 展开（记进 Prefs.hudMini） */
  onContractMini(mini: boolean): void
  /** 免耗材补给条：看广告 / 不用 */
  onBannerAd(kind: string): void
  onBannerDismiss(kind: string): void
  /** 开箱加倍卡片：看视频 / 不用 */
  onBoostWatch(): void
  onBoostDismiss(): void

  // ---- 弹窗通用
  /** 弹窗右上 ✕（原版各面板 onClose：工具棚 / 合同板 / 设置 / 成就 / 成绩 → Theme.Back；暂停 → 继续；
   *  金色箱 → 稍后再领；超时救援 → 直接违约结算；金币不够 → 知道了） */
  onPopupClose(popup: UiPopup): void

  // ---- 合同书
  /** 盖章落下那一刻（原版 cb.onStamp：盖章音效）；met = 验收单上是不是「合格」章 */
  onStamp?(met: boolean): void
  /** 合同书盖章动画放完（原版 cb.onBegin：开工） */
  onBriefBegin(): void
  /** 「再想想」：回合同板 */
  onBriefBack(): void
  /** 开工补给（广告 start_supply） */
  onBriefSupply(): void

  // ---- 验收单
  /** 「回合同板」（训练场是「开始第 1 单」→ onTrainingNext） */
  onResultBoard(): void
  onTrainingNext(): void
  /** 「再承包一次」（训练场「再练一遍」） */
  onResultRestart(): void
  onResultHome(): void
  /** 「本单成绩」 */
  onResultRecords(): void
  /** 「继续自由拆」 */
  onResultFree(): void
  /** 星星点亮 / 逐行入账（音效） */
  onStar?(i: number): void
  onLedger?(i: number): void

  // ---- 超时救援
  onOvertimeAd(): void
  onOvertimeSkip(): void

  // ---- 工具棚
  /** 详情主按钮：购买 / 装备 / 买下试用的（原版 cb.onShopTool）。从工具栏点没买的工具进来（打开时 select = 它）
   *  买到就关工具棚回去干活（原版 Shop.Action 的 focus_）：这个判断在主循环 */
  onShopTool(id: string): void
  /** 玩家点了工具棚页签（原版 Shop.ShowTab 清掉「从工具栏点进来」的 focus_：之后买到不再自动关工具棚） */
  onShopTab?(tab: 'tools' | 'up'): void
  /** 详情里的升级（本单工具等级） */
  onShopLevelUp(id: string): void
  /** 详情里「看视频免费升一级」 */
  onShopFreeLevel(id: string): void
  /** 通用升级「升级 X」 */
  onShopUpgrade(id: string): void
  /** 通用升级「一键满级」（广告 upgrade_max，原版 7dfc5a9；原来是「免费升级」free_upgrade） */
  onShopFreeUpgrade(id: string): void
  /** 详情里「看视频直接拥有」（广告 tool_free，原版 7dfc5a9） */
  onShopFreeTool?(id: string): void
  /** 工具棚里某个广告按钮露出来了（free_upgrade / upgrade_max / tool_free；主循环每次打开工具棚每种记一次 ad_offer） */
  onShopAdShown?(placement: string): void

  // ---- 合同板
  /** 点卡片（只有解锁的才回调）：打开合同书 */
  onBoardPick(id: string): void
  /** 测试「测试全开」 */
  onBoardUnlockAll?(): void

  // ---- 暂停
  onResume(): void
  onPauseShop(): void
  onPauseBoard(): void
  onPauseSettings(): void
  onPauseHome(): void

  // ---- 设置
  onSetting(key: SettingKey, value: number | boolean | string): void
  /** 「自定义（拖位置 · 调大小）」：主循环关设置、把 pad.editing 置 true */
  onPadEditStart(): void
  /** 「在电脑上试手机按键」 */
  onTryPad(): void
  /** 「清空存档重来」二次确认后 */
  onReset(): void
  onDevUnlockAll?(): void
  onDevPerf?(): void
  onDevPerfDistrict?(): void
  onDevNextLevel?(): void

  // ---- 金色军火箱
  onCrateWatch(): void
  onCrateLater(): void
  onCrateDecline(): void

  // ---- 金币不够 / 获取工具
  onShortAd(): void
  /** 底部按钮：钱够 →「花 X 买下」（和工具栏点一下一样），不够 →「知道了」关掉（原版 7dfc5a9 ShortPanel.Ok） */
  onShortOk?(): void
  /** 广告按钮（加载中）再点：提示「视频正在加载…」（原版 7dfc5a9 Theme.OnAdBusyTap） */
  onAdBusyTap?(): void
  /** 有没有激励视频请求在进行（原版 Theme.AdBusy = AdService.IsBusy；广告按钮点完马上问，变「视频加载中…」） */
  onAdBusyQuery?(): boolean

  // ---- 成绩 + 称号墙
  /** 佩戴 / 取消佩戴（null） */
  onEquipTitle(id: string | null): void
  /** 打开称号墙：把新称号标成看过 */
  onTitlesSeen(): void

  // ---- 新手训练场
  onTrainSkip(): void
  onTrainExit(): void
  /** 讲解步「明白了」 */
  onTrainConfirm(): void

  // ---- 触控面板布局编辑
  /** 保存（saved = true，带新布局）/ 取消 */
  onPadEditEnd(saved: boolean, layout: PadLayout | null): void
}
