# 拆楼模拟器：从砸墙开始（233 乐园 H5 版）

TapTap Maker 原版（`../TapTap/maker工程`，UrhoX + Lua，只读）在 Cocos Creator **3.8.8** 里用 TypeScript 整个重写的 233 乐园 H5 版：
3D 用 Cocos，界面是 DOM。横屏，免开发者认证创作者通道（`packageType = 1024`）。玩法、数值、文案以原版为准。
进度、原版问题记录和未验证项见 [`docs/port/PLAN.md`](docs/port/PLAN.md)；迁移规范和验收标准见 `$W/Maker迁移233-完整方案与验收标准.md`。

## 目录

| 位置 | 内容 |
|---|---|
| `assets/scripts/Boot.ts` | Cocos 组件入口：平台层 → 加载页 → 资源 → 3D 场景 → 主循环 → 首页；低内存（渲染 ≤1.5 倍设备像素）与出错兜底 |
| `assets/scripts/game/` | 纯逻辑（不 import `cc`，node 里能测）：格子墙、城市包、生成楼、大地块、合同、每单经济、开箱、训练场、成绩称号、中途存档、激励视频规则（`ads.ts`） |
| `assets/scripts/game/data/` | 从原版 Lua 导出的数据表（`npm run export-lua`），不手抄 |
| `assets/scripts/main/` | 主循环（≈ 原版 `main.lua`）：`game.ts`、弹窗、界面拼装 `ui-glue.ts` / `views.ts`、偏好；爬塔接线 `tower-glue.ts` / `tower-views.ts` |
| `assets/scripts/game/tower/` | 爬塔「拆遍全城」纯逻辑（和原版 1c2e7b6 对拍，基线 `tools/parity/tower-pin.json`）；方案和进度见 `docs/port/TOWER-PLAN.md` |
| `assets/scripts/render/` | 3D 渲染（`World.ts` 实现 `world-api.ts`）：墙体分块网格、碎渣、塌落、模型、灯光雾 |
| `assets/scripts/ui/` | 界面（DOM）：`DomUi.ts` 总入口（含 233 安全区）、HUD、首页、合同书 / 验收单、各面板、触控面板、`FatalScreen.ts` 出错兜底 |
| `assets/scripts/Ads.ts` `Iap.ts` `Analytics.ts` `PlatformGlue.ts` | 233 平台层：激励视频、永久免广告卡、百度统计、存储 / 前后台 / 震动 |
| `assets/resources/` | 城市包模型（`synty/*.bin`）、贴图集（512）、音效、材质效果 |
| `static-ui/` `static-fonts/` | 界面图标；MiSans Regular / Bold + Twemoji 子集字体（`tools/fonts.mjs` 生成），构建时拷进包 |
| `tools/` | 构建、打包、测试、验收脚本（见下） |
| `ref/template/` `tools/parity/` | 从骨架带来的触控面板参考实现；原版 Lua 对拍用的桩 |
| `publish.json` `store-assets/` | 上架资料与素材（主会话维护；`store-assets/` 不进包） |

## 命令

```sh
npm test                                   # 全部纯逻辑测试（tools/tests/*.test.mjs，含原版对拍、整局、激励视频 SDK 回调）
npx tsc --noEmit                           # 类型检查（全部）
npm run check:logic                        # 纯逻辑类型检查（tsconfig.logic.json）
npx tsc --noEmit -p tsconfig.ui.json       # 界面类型检查
npm run export-tower [原版提交号]          # 爬塔数据重导（按 tools/parity/tower-pin.json 解原版快照；方案见 docs/port/TOWER-PLAN.md）
MAKER_REV=<提交> lua tools/export-lua.lua .cache/maker-<提交> assets/scripts/game/data
                                           # 合同数据重导：从快照导（快照由对拍测试 / export-tower 按 pin 解出来）；npm run export-lua 读的是原版工作区，可能带没进 origin/main 的 WIP

sh tools/locked-build.sh                   # Cocos 构建（串行锁 $W/.locks/cocos-build；别直接 npm run build）
node tools/compat-check.mjs                # 产物兼容复查：Chrome/WebView 80、iOS 15 语法 / API / CSS，包结构，TapTap 字样
sh tools/pack.sh                           # 233 check → 构建 → 兼容复查 → bundle-pack → bundle-check，打印包路径 / 字节数 / MD5
SKIP_BUILD=1 sh tools/pack.sh              # 不重新构建，打现有 build/web-mobile
PREVIEW=1 sh tools/pack.sh                 # 打完起 233 横屏预览（端口 18591）
node tools/acceptance/preview233.mjs       # 预览页里跑 10 个参考机型（另开终端；结果 .cache/acceptance/preview233/）
```

构建产物 `build/web-mobile`；发布包 `build/233/game-<时间>.zip`（不进仓库）。

### 场景测试（构建产物 + 无头 Chrome，迁移验收第 4 章）

`node tools/browser/run.mjs <脚本> [--gpu] [--size 844x390@3] [--ad complete|cancel|skip|fail|none|slow|late]`，截图和日志在 `.cache/browser/<脚本名>/`；
`sh tools/acceptance/run-all.sh` 一次跑完下表全部（十几分钟，日志在 `.cache/acceptance/logs/`）。
233 激励视频 SDK 在网络层换成本地 Mock（只在这个工具里，不进包），其他外网请求一律拦下并计数，百度统计换成只记不发的队列。

| 脚本 | 验收项 | 内容 |
|---|---|---|
| `scenarios/ads.mjs` | D1 | 看完发奖、连点只拉起一次、播放中静音、关闭 / 跳过 / 失败不发奖不扣次数、1.5 秒宽限、同时只放一个；爬塔 7 个点位零合同也能看、免广告卡不管、失败卡「看视频续 30 秒」、通关卡免费升级 / 整备战前助推看完 · 关闭 · 失败 |
| `scenarios/ads.mjs --ad none` | D1 | 不支持激励视频：16 个点位和「看视频」字样全不出，金色箱直接给替代奖励；爬塔通关 / 失败卡、整备没有看视频字样，巨锤引导卡不弹 |
| `scenarios/persist.mjs` | A3 | 切后台马上存中途存档 → 后台被杀 → 重开「继续施工」进度一致 |
| `scenarios/fatal.mjs` | E4 | 单帧出错只记日志；持续出错 / WebGL 丢失 / 启动内存不够弹「重新加载」、上报、能恢复 |
| `scenarios/analytics.mjs` | D4 D5 A4 | 百度上报齐全且无隐私字段；0 外网请求；界面无 TapTap 专有内容 |
| `scenarios/perf.mjs` | E1 E2 E3 | 启动耗时；首页、第 1 单、#80、#77 的贴图显存、JS 堆、帧率 |
| `../acceptance/masks.mjs` | C1 C3 C4 | 17 个弹窗（含待领列表、「获取工具」）+ 爬塔 7 个弹层（通关 / 整备武器 / 技能 / 失败 / 巨锤引导 / 三选一 / 搬运中）蒙层铺满整屏、按钮不出屏不被裁不进安全区（爬塔 M2 加超武两页）；首页 / 局内 HUD / 带「待领」的 HUD / 自由拆 HUD / 爬塔 HUD（含「超武」方块不被顶栏压住）的按钮也查安全区（跑 844×390 / 568×320 / 1024×768，`--out .cache/acceptance/masks-<尺寸>`） |

其他：`tools/browser/play.mjs`（自动试玩一圈截图）、`tools/browser/sync127-shots.mjs`（同步原版 2bf27d7 合同模式部分的验收截图，run.mjs 外壳）、
`tools/browser/sync129-shots.mjs`（同步原版 1c2e7b6 的界面改动：大招冷却 m:ss、超武面板「X 分 Y 秒 CD」、跨层保留）、
`tools/browser/tower-shots.mjs`（爬塔 M1 / M2 验收截图：首页入口、第 1 层、右上「超武」呼吸、通关 / 失败 / 引导 / 三选一卡、整备、超武两页、第 9 / 20 层、搬运中、成绩页，对照 `资料/超武与首页入口-截图`、`资料/爬塔验收/M1截图`）、
`tools/browser/tower-m2-shots.mjs`（爬塔 M2 手感截图：破城巨锤待机 / 轻点 / 蓄力 / 蓄满砸中 / 冲击波 / Lv30 震裂区、火箭攻击键倒计时、蓝焰大招冷却，对照 `资料/巨锤手感-截图`、`资料/手机实录-原版/adb/08_tower_*`）、`tools/browser/smoke.mjs`（冒烟测速）、`tools/render-preview/`（渲染对照原版截图）、
`tools/ui-preview/`（界面预览自检）、`tools/parity/`（原版 Lua 对拍）。

端口段：拆楼 18500–18599（play 18501/18502，场景测试 18520，233 预览 18591，渲染预览 18601+）。

## 233 版改动清单（相对 TapTap 原版）

| 改动 | 原因 | 位置 |
|---|---|---|
| 排行榜：总榜走 233DS（最高合同榜、财富总榜、爬塔最高层，分数照原版 Ranking.lua，平台上按这几个名字建榜，成绩页「排行榜」开平台榜单页）；每单最快 / 最赚榜 → 本机「成绩 + 称号墙」（最高合同、每单最快 / 最赚、通关次数、最近战绩，称号按成绩解锁；首页「成绩」有新称号红点） | 用户 2026-12-11 定本机成绩，2026-12-14 加 233DS 总榜 | `game/ranking.ts`、`Sdk233.ts`、`game/records.ts`、`ui/records.ts` |
| 激励视频 9 个点位（原版 7dfc5a9 加了一键满级、看视频拿工具）走 233 `MetaH5Ad`：只认 `code 0 + adType 1 + status 4`，关闭 / 跳过后 1.5 秒宽限，播放后最长等 10 分钟，同时一个，播放时静音；原版 45 秒超时放宽到 11 分钟 | 233 平台规则（`.233-agent/skills/iaa/SKILL.md`） | `Ads.ts`、`PlatformGlue.ts`、`Boot.ts`（`AdService.timeoutSec`） |
| 不支持激励视频（不在 233 里、旧 App、SDK 没加载上）时，所有看视频按钮和引导文案都隐藏，金色箱直接给替代奖励 | 迁移验收 P3 / D1 | `game/ads.ts`（`adsSupported`、`adWording`）、`game/crates.ts` 等 |
| ¥4.9 永久免广告卡（`ad_free_permanent`），只管金色军火箱和开箱加倍；走 233DS.pay（端外提示去 233 App 买） | 用户 2026-12-11 定 | `Iap.ts`、`Sdk233.ts`、`game/ads.ts`、`ui/panels.ts`（IapPanel） |
| 进游戏要 233 账号登录 + 可玩校验（实名、未成年时长 / 时段）；不可玩时遮罩盖住、游戏停住 | 233DS 必接 | `Sdk233.ts`、`ui/LoginGate.ts`、`Boot.ts`、`PlatformGlue.ts` |
| 埋点上报端从 `sdk:LogEvent` 换成百度统计（时机照原版；另补加载里程碑、接单 / 放弃 / 超时、前后台、出错兜底）；不传账号、订单、存档、报错原文 | 迁移验收 P3 | `Analytics.ts`、`tools/analytics-bootstrap.mjs`、`tools/build.mjs` |
| 原版 2bf27d7 的 GameGrowth（`Game/Growth.lua`）不接 SDK，同名事件只报一次百度：训练场 `training_start / step_end / end / target_restore`、`tutorial_ask`、`ad_timing`、里程碑（新手漏斗 / 训练场逐站，节点用英文标签、每台设备每节点只报一次，本机存储去重）；`level_start / level_end` 由已有的接单 / 收工 / 放弃事件承担，杀进程补的 `level_end quit` 没有对应（训练场靠 `training_end quit_app` 补报）；训练轮次 ID、任务卡进度原文、中文节点名不上报 | 233 只有百度统计 | `game/growth.ts`、`game/training.ts`、`Analytics.ts` |
| 待领列表里的开箱加倍、金色箱：有免广告卡直接领（按钮「直接领取」）；一键满级、看视频拿工具照旧看视频 | 用户 2026-12-11 定（卡只管局内宝箱） | `game/crates.ts`、`ui/panels.ts`（CratePendPanel） |
| 首页按钮埋点 `home_click`：原版 `rank` 按钮在 233 版记 `records` | 排行榜换成绩 | `main/ui-glue.ts` |
| 没有云存档：存档、成绩、中途存档只存本机（中途存档主 / 备两份）；切后台 / 关页面马上存 | 233 没有云存档 | `PlatformGlue.ts`、`game/resume.ts`、`Boot.ts` |
| 偏好每改一项就存（原版关设置时才存） | H5 随时可能被切走 | `main/prefs.ts` |
| 震动 `sdk:VibrateShort` → `navigator.vibrate`（iOS 不支持时静默） | 没有 TapTap SDK | `PlatformGlue.ts` |
| 安全区：横屏左右至少 47、底部至少 21 CSS 像素（和系统 `env(safe-area-inset-*)` 取大）；全屏蒙层铺满整个视口；`viewport-fit=cover` | 233 预览检查基准 | `ui/DomUi.ts`、`ui/dom.ts`（`panel`）、`tools/build.mjs` |
| 字体：官方 MiSans Regular / Bold + Twemoji 子集 | 和原版同一套字体（验收 B5） | `tools/fonts.mjs`、`static-fonts/`、`ui/style.ts` |
| 低内存：手机渲染 ≤1.5 倍设备像素（并每帧校正画布和渲染窗口一致）、城市包贴图集 512、出错兜底「重新加载」 | 迁移验收 P4（包塘曾因低端机进不去被拒） | `Boot.ts`、`ui/FatalScreen.ts`、`assets/resources/textures` |
| 产物转译到 Chrome 80 / Safari 15，CSS 不用 flex gap / inset / aspect-ratio | 233 兼容基线 | `tools/build.mjs`、`ui/style.ts`、`tools/compat-check.mjs` |
| 中途存档里大地块已拆格子编码整体 +1 | TS 下标 0 基（原版 1 基） | `main/game.ts` |
| 爬塔 cl_tower 云排行榜 → 233DS「爬塔最高层」榜（平台建了才交）+ 本机成绩「爬塔最高层」+ 13 个爬塔称号（T01–T13，无限层显示圈数） | 用户 2026-12-13 定本机成绩，2026-12-14 加 233DS 榜 | `game/records.ts`、`ui/records.ts`、`docs/records-titles.md` |
| 爬塔武器模型用 tools/weapons 从原版 .blend 导出的 .glb（`assets/resources/weapons/`，Cocos glTF 导入只取几何，颜色照原版调色板）；巨锤 glow 自发光按顶点材质量化换网格 | 原版运行时用 Lua 三角面表；233 的材质参数在顶点里 | `game/art/tower-weapon-model.ts`、`render/weapon-mesh.ts` |
| 爬塔 7 个激励视频点位并进同一张点位表：豁免新手保护、免广告卡不管；不支持激励视频时爬塔看视频按钮和巨锤引导卡都不出 | 用户 2026-12-13 定 | `game/ads.ts`、`main/tower-views.ts`、`main/tower-glue.ts` |
| 爬塔存档只存本机（键 `chailou233.v1.tower`）；切后台把还在塌的碎块折进钱包再落盘，关页面才 Tower.onStop；楼型数据按需读，读的时候「搬运中…」 | 233 没有云存档；H5 随时可能被切走 | `main/ui-glue.ts`（wireRules）、`main/game.ts` |
| TowerGrowth 埋点上报百度（tower 分类，只报层号 / 结果 / 武器 / 增益 id） | 233 只有百度统计 | `game/tower/tower-growth.ts`、`Analytics.ts` |

原版没有内购、账号登录、文字输入（不需要敏感词）、社群 / QQ 群 / 评论引导、兑换码、外链；多语言只有中文。

## 平台参数（待填）

| 参数 | 现状 | 在哪填 |
|---|---|---|
| 233 作品号 | ONyqyz06eS2biUF614uS（gameId 2748156，2026-12-14 建） | `.233-agent/game.json`（CLI 自己管） |
| 233DS / 内购 appKey / cpId | appKey 10000086782、cpId 112068707、包名 com.wkny.hubi.xzfanb.koay（`233 game/sdk-config`） | `assets/scripts/Sdk233.ts` 的 `SDK233_CONFIG`、`Iap.ts` 的 `IAP_APP_KEY` / `IAP_CP_ID` |
| 百度统计站点 ID | `251b634a334b0ad99651100bac5668ab`（`chailou.233leyuan.com`，siteId 23773073，账号 10000746297） | `tools/build.mjs` 的 `DEFAULT_BAIDU_TONGJI_ID`（或构建时 `BAIDU_TONGJI_ID=`） |
| `publish.json` | 拆楼的名称、简介、TapTap 宣传图 / 视频（CLI 建作品时已换成 OSS 地址） | 主会话维护 |

上传、发布、建作品（`upload-build` / `publish` / `game/*`）都要先给用户看提交预览、用户确认后才能跑。
