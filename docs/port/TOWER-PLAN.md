# 爬塔「拆遍全城」移植方案（233 版）

> 原版基线：`../TapTap/maker工程` `2bf27d7`（自测 1.0.27；爬塔规格 `docs/方案-爬塔模式-完整版.md` v3，§12 是实现与方案的差异）→ **`1c2e7b6`（origin/main = Maker 1.0.29，port/sync129 同步，接入点见 §2.7）**。
> 对拍 / 导出基线单独记在 `tools/parity/tower-pin.json`（合同模式的 `maker-pin.json` 由合同补齐那条线改）。
> 本轮（port/tower，2026-12-13）只做**纯逻辑 + 数据 + 本方案**；主循环、界面、渲染等合同补齐（port/sync127）和画面升级（port/render2）合并后再接。
> **M1 骨架已完成（port/tower-m1，2026-12-13）**：接入点对照见 §2.1，验收见 PLAN 第 7 节末「爬塔 M1」。
> **M2 武器与升级已完成（port/tower-m2，2026-12-13）**：破城巨锤（.glb 模型 / 三段 / 无冷却 / 点按缓冲 / 冲击波 / 震裂区 / 打击特效）、TowerFx、武器 Lv1–30 与 9 技能接进手感、
> 三把档位、技能键 / 攻击键倒计时、超武入口和面板、爬塔称号 13 个；接入点见 §2.2，验收见 PLAN 第 7 节末「爬塔 M2」。
> **M3 区段与规则已完成（port/tower-m3，2026-12-13）**：21–40 层大地块（每层一块地、「搬运中…」）、41–80 层整图（LoadTowerWorld 一次装好、同区段换层不重载、
> 指路光柱、过图走路不计时、3 秒后「直达下一栋」）、Boss 四规则、7 种词缀与互斥、黄金屋 / 极脆层、三选一换一批、结构疲软、夜间层、整图层的投影 / 绘制距离；
> 接入点见 §2.3，验收见 PLAN 第 7 节末「爬塔 M3」。
> **M5 前半已完成（port/tower-m5，2026-12-13）**：81–120 层「全城加固」（36 栋 + 第 90 / 100 / 110 / 120 层 Boss）、121 层起无限层（按 81–120 循环、耐久 ×2.5^圈数、
> cleared 键 reinforce_ / endless_<圈>_、存档只留两圈）整局打通；T06–T09 按真实楼层解锁、成绩页写圈数；8 个 tower_* 埋点全流程核对（node + 浏览器 analytics）；
> node 全流程测试 game-tower-fullrun（1–240 层逐层 + 81–120 真拆压测）；81–120 / 无限层整图分画质性能。接入点见 §2.4，验收见 PLAN 第 7 节末「爬塔 M5 前半」。
> 9 把超级武器（M4）、出包前同步原版最新数值（`npm run export-tower`）不在这一轮。

> **M4a 超级武器框架 + 5 把单发超武已完成（port/tower-m4a，2026-12-14）**：Wall 只读支撑分析器、分帧塌落队列（每帧 3000 格、配额来源、Boss 60%）、
> ctx 公共接口（Damage / DamageBox / Settle / Raycast / RaycastAll / FindSolidCells / Fx / Root …）、出错自动停用、爬塔塌落 / 范围伤害 / 塌落砸击改走分帧队列；
> 链锤 / 集束枪 / 链枷 / 轨道炮 / 打桩机（.glb 模型、普攻、Lv10 / 20 / 30、冷却、按住型 / 蓄力型手感）能解锁、装备、试用；接入点见 §2.4，
> M4b（空袭 / 黑洞 / 核爆 / 龙卷风）怎么接见 §11，验收见 PLAN 第 7 节末「爬塔 M4a」。
> **M4b 双模清屏超武已完成（port/tower-m4b，2026-12-14）——M4 完成，9 把超级武器齐了**：黑洞坍缩器 / 空袭信标 / 龙卷风发生器 / 微型核爆弹
> （普攻 + 大招 W.Skill、持续体、Lv10 / 20 / 30、Boss 60%、自建调色板 .glb 模型）、碎渣球形吸附 PullSphere（ctx.PullDebris）、它们自己挂的特效节点并进 TowerFx 合批；
> 解锁 / 试用 / Boss 卡 / 超武面板 9 把全部打通，「暂未实装」兜底去掉。接入点见 §2.6，验收见 PLAN 第 7 节末「爬塔 M4b」。
> 原版爬塔数值还在调（M5tune 第四轮、T6 用实测拆速给 9 把新武器定 `WEAPON_TUNE`，M4b 四把 2bf27d7 还是 1.0）：**出包前 `npm run export-tower <新提交>` 重导一次、跑 `npm test`**。
> **同步原版 1a36961（Maker 1.0.30）已完成（port/sync130，2026-12-14）**：爬塔大格子血量 cs^0.5、架空 / 悬空 DAG 与开局锚点、大体素武器半径 / 贯穿保底、集束枪粘弹下落、轨道炮俯射与站位、同图切层装备同步、进层提示遇弹窗延后、1.0.30 限时倍率收口（TuneHash 2fe3b19a58a0c550）；对拍基线 tower-pin / maker-pin 都是 1a36961，逐文件见 PLAN 第 4 节。
> **同步原版 1c2e7b6（Maker 1.0.29）已完成（port/sync129，2026-12-14）**：M5tune 定稿数值（WEAPON_TUNE 9 把全量标定、ultCdMul、分段拆速、慢楼型限时、升级价锚点）、M3 词缀互斥 / lot 空壳预算、
> M4a 大体素尺度缩放 / 地震桩动态锚点 / ctx.HpScale、M4b TargetCellInfo / GridRadius、大招冷却跨层保留 + m:ss；对拍基线 tower-pin / maker-pin 都是 1c2e7b6。接入点见 §2.7，逐提交处理见 PLAN 第 4 节。
> 原版 feat/tower 上 1c2e7b6 之后还有 WIP（ca7e66b / a69fd74 / 3f29302 …，没进 origin/main）没跟；它们进 origin/main 后再同步。

## 1. 现状：这一轮做完的

| 原版模块（行数） | 233 模块 | 状态 | 对拍 |
|---|---|---|---|
| `Data/TowerTune.lua`（769）数据 | `game/data/tower-tune.ts` | 导出 | `tower-tune.test`：全部非函数字段 = 原版运行时 |
| `Data/TowerTune.lua` 公式 | `game/tower/tower-tune.ts` | 完成 | 第 1–400 层 + 0 / 负数 / 1000 / 4321 层，H(N)、疲软 0–14 连败、预期拆速、收入、通关奖、限时（加时 0/5/10）、词缀（5 种 special）、买价、升级价 Lv0–31、档位、Lv 加成、调参（巨锤 1/2/3 段）、技能价与文案、TuneHash |
| `Data/TowerFloors.lua`（144） | `game/data/tower-floors.ts` | 导出（0 基） | 同上 |
| `Game/TowerSave.lua`（842） | `game/tower/tower-save.ts` | 完成（存储走注入，233 只有本机存储，键 `chailou233.v1.tower`） | `tower-save.test`：600 步随机操作 + 4 份脏存档逐步一致 |
| `Game/TowerBuffs.lua`（232） | `game/tower/tower-buffs.ts` + `data/tower-buffs.ts` | 完成 | 三选一 44 组种子；槽位 / 升阶 / 替换 / 区段末 Boss 计入下一段在 save 测试里 |
| `Game/TowerWeapons.lua`（206） | `game/tower/tower-weapons.ts` + `data/tower-weapons.ts` | 完成（含 `State.ToolDef` 的爬塔那一半 `towerToolDef`） | 巨锤硬度 / 进阶、Lv10/20/30 描述、超级武器排序、大招冷却 |
| `Game/TowerArsenal.lua`（386）注册表 | `game/tower/tower-arsenal.ts` + `data/tower-arsenal.ts` | 完成（模块数据导出 + 规范化照搬；`BuildMeshView` 属渲染） | 9 个模块规范化后的 tool / _meta / skill / _seq 逐项一致 |
| `Game/Tower.lua`（1947） | `game/tower/tower.ts` | 完成（广告 / 合同 / 界面经 `Tower.setEnv` 注入；提示 / 音效走 `hooks`） | `tower-flow.test`：268 步剧本，状态 + 卡片控件 + 732 条流水逐步一致 |
| `Game/TowerGrowth.lua`（248） | `game/tower/tower-growth.ts` | 完成（发 `hooks.logEvent` → 百度） | 埋点全字段在 flow 测试的流水里 |
| `Game/TowerCards.lua`（792）逻辑 | `game/tower/tower-cards.ts` | 完成（控件状态 + 按钮逻辑，不建 DOM） | flow 测试里每个控件的文字 / 显隐 / 禁用 / 颜色 / 角标（原版用界面桩 + `debug.getupvalue` 取控件） |
| `main.lua` ars_ + `Arsenal/_shared.lua` 纯逻辑 | `game/tower/arsenal-frame.ts` | 完成：每帧 3000 格预算、配额句柄、Boss 60%、收尾塌方、ResolveCtx、大招冷却 | `tower-arsenal-frame.test`：原版 main.lua 第 1062–1392、2075–2098 行抠出来跑，85 步一致；冷却抠不出来，逐行搬 + 单测 |
| `Hud.lua` 爬塔顶栏 / `main.lua` crumbleTowerRest | `game/tower/tower-hud.ts` | 完成 | `tower-hud.test`：Hud.lua 那几行原样抠出来跑，318 组一致 |
| `Wall.lua` 2bf27d7 爬塔字段 | `game/wall.ts`（集中一段 + 5 处挂钩） | 完成，默认中性 | `tower-wall.test`：3 栋楼 × 75 步对拍 2bf27d7；`wall.test` 照旧对拍 4b7df89 |
| `Wall.lua` 2bf27d7 BeginAnalyzeSupport / StepAnalyzeSupport / AnalyzeSupport / DetachCells / damageSeq | `game/wall.ts`（只读分析器一段 + damageSeq 两处） | **M4a 完成**（合同模式不调） | `tower-wall-analyze.test`：3 栋楼 × 1545 步（分帧预算 / 分析中途打墙 / 危楼 / 碎块预演 / 按批抠格）对拍 2bf27d7 |
| `assets_src/weapons/*.blend`（10） | `tools/weapons/`（导出 / 校验脚本） | 试导通过（见 §6） | 10 把逐三角形和原版 `Data/WeaponMeshes` 一致 |
| `TowerPanel.lua`（844）整备那块 / `TowerCards.lua` 界面 / main.lua 接入（M1 部分） | `main/tower-glue.ts`、`main/tower-views.ts`、`ui/tower.ts`、`main/game.ts` 爬塔段 | **M1 完成**（port/tower-m1，§2.1） | 整局测试 `game-tower` + 浏览器 `tower-shots` / masks / ads |
| `TowerFx.lua`（643） | `game/art/tower-fx.ts` | **M2 完成** | `tower-fx.test`：本机 lua 跑原版逐帧对拍 300 帧 3490 个实例 + 碎屑 / 闪屏 / 震裂区回调 |
| `Tools.lua` 爬塔部分（冷却按武器、ToolCdMul、点按缓冲、巨锤姿态 / glow）/ `buildTowerHammer` | `game/tools.ts`、`game/art/tower-weapon-model.ts`、`render/weapon-mesh.ts` | **M2 完成** | `tools.test` 爬塔模式 1100 帧对拍原版 Tools.lua；整局 `game-tower-m2` |
| `TowerPanel.lua` 超武那块、Hud 超武方块 / main.lua 武器档位 | `ui/tower.ts`、`main/tower-views.ts`、`main/tower-glue.ts`、`main/game.ts` | **M2 完成**（port/tower-m2，§2.2） | `game-tower-m2`、ui-preview、浏览器 tower-shots / tower-m2-shots / masks |
| `LevelSite.lua` 整图（LoadTowerWorld / SwitchTowerPlot / PlotInfo / MarkTowerPlotCleared / SetTowerBeacon）、`District.lua` 爬塔模式、main.lua 21–80 层接入 | `game/level-site.ts`、`game/district.ts`、`game/art/tower-beacon.ts`、`main/game.ts` / `tower-glue.ts`、`ui/hud.ts`、`render/render-dist.ts` | **M3 完成**（port/tower-m3，§2.3） | `level-site-tower.test`：厂区 + 小镇整图清单 / 换层 / 光柱 / District 爬塔模式 34 步对拍 2bf27d7；整局 `game-tower-m3` |
| 1ffe03b 81–120 / 121+ 无限（逻辑 M0 已带）、`Dev/tower_fullrun_test.lua` / `tower_m5floors_test.lua` | `main/game.ts`、`main/tower-glue.ts`、`game/records.ts towerLoopOf`、`tools/tests/game-tower-fullrun.test.mjs` | **M5 前半完成**（port/tower-m5，§2.4） | 整局 `game-tower-fullrun`：1–240 层逐层 + 81–120 真拆压测；浏览器 tower-m5-shots / perf-tower --set m5 / masks / analytics |
| `Arsenal/*.lua`（5.4k）/ main.lua 其余接入（超武分帧框架） | 见下面三行 | **M4 完成**（M4a + M4b） | 见下面三行 |

| main.lua ars_ 分帧塌落队列（1062–2040）、ctx（2042–2645）、damageWallSelective、onImpact / onSwing / onRelease / 大招超武分支、每帧持续体 / 队列 | `game/tower/arsenal/settle.ts` / `damage.ts` / `ctx.ts` / `fx-root.ts` / `view.ts`、`main/arsenal-glue.ts` | **M4a 完成**（port/tower-m4a，§2.4） | `tower-arsenal-m4a.test`：原版真墙 + 抠出来的 ars_ / ctx + 真武器模块整条链对拍 |
| `Arsenal/chain_hammer / cluster_gun / flail / railgun / quake_piler.lua` | `game/tower/arsenal/<id>.ts`（装进注册表） | **M4a 完成** | 同上（5 把 × 56–156 步逐步一致）+ 整局 `game-tower-m4a` |
| `Arsenal/_shared.lua`（ctx 辅助、Boss 60% 配额、收尾塌方、特效节点、闪白）/ `airstrike / black_hole / nuke / tornado.lua` | `game/tower/arsenal/shared.ts`（ArsenalShared M0 起，M4b 从 arsenal-frame 挪来 + Shared）/ `fx-scene.ts` / `<id>.ts` | **M4b 完成**（port/tower-m4b，§2.6） | `tower-arsenal-m4b.test`：原版真墙 + ars_ / ctx + 真 _shared.lua + 真武器模块整条链 4 把 181–234 步 + 龙卷风遇保留楼 50 步逐步一致（含特效节点世界变换）；`tower-arsenal-frame.test`；整局 `game-tower-m4b` |
| `Debris.lua` 2bf27d7 PullSphere + Update 球形吸附 | `game/debris.ts pullSphere` | **M4b 完成**（合同模式不调） | `debris-pullsphere.test`：35 步 9 次摘要对拍 2bf27d7；`collapse.test` 照旧 |

数据一条命令重导：`npm run export-tower [提交号]`（`tools/export-tower.mjs` → `tools/export-tower.lua`；不碰 `export-lua.lua`）。
新 `.ts` 的 Cocos `.meta` 是手工生成的（uuid4，格式同现有），没走构建；合并后统一构建一次确认导入无误。

### 1.1 模块依赖（纯逻辑层）
```
data/tower-*.ts ─┬─ tower-arsenal.ts（注册表）
                 ├─ tower-tune.ts ── tower-weapons.ts ── tower-save.ts ── tower-buffs.ts
                 └─────────────────────────────────────────────┬─ tower.ts（状态机）── tower-cards.ts / tower-hud.ts
tower-growth.ts（埋点）─────────────────────────────────────────┘
arsenal-frame.ts（预算 / 配额 / 冷却；监听注册表的「模块停用」）
```
`tower.ts` 默认接 game/ 下现成的 `State` / `Run` / `Contract` / `CONTRACTS`；广告默认「不能看」，集成层 `Tower.setEnv({ ads, isModalOpen, setLoading, clearToast, onTowerFloor })`。

## 2. 接进主循环（main/game.ts）的点

原版 main.lua 里 `V2.Tower*` 一共 309 次、267 行（含「tower」字样的行 363 行），另有约 40 处走别的模块的爬塔钩子；和爬塔有关的代码约 3200 行（一半多是超武分帧框架）。
按功能归类（行号是原版 2bf27d7 main.lua）：

| 类别 | 原版位置 | 要做的事（233） | 用到的 TS |
|---|---|---|---|
| A 启动 / 入口 / 回调表 | 4315–4317 读档、注册 provider；4462–4472 Hud 回调；4538 重置；4570–4577 首页；4646–4661 暂停菜单；4663–5036 `Tower.Init` 25 个回调 | `TowerSave.setStorage(本机存储)`、`setState(State)`、`load()`；`Tower.init({...})` 逐个回调接到 game.ts；State 的 `toolBoost / damageMul / speedMul / toolCdMul / ultBoost` 爬塔时转 `Tower`（≈ 原版 `State.towerProvider`，**要改 game/state.ts 一处**） | tower.ts、tower-save.ts |
| B 楼层加载 | onLoadFloor 4694–4833（街边单 `Site.load` / 大地块 `LevelSite.load + District.load` / 整图 `LevelSite.LoadTowerWorld`）、onSwitchFloor 4837–4942（整图换地块不重载）、4374–4392 按栋激活时设墙系数、过图 390–418 / 3404–3509 出生点 | 墙上 `setTowerHpMul(Tower.hpMul(f))` / `setTowerSupportLossMul(Tower.supportLossMul())` / `setTowerFragile(Tower.isFragile())` 三处；`LevelSite` / `District` 要加爬塔整图模式（原版 `LoadTowerWorld`、`SwitchTowerPlot`、`MarkTowerPlotCleared`、`SetTowerBeacon`、`towerWholeWorld`）；黄金屋 +5 保险柜、宝箱楼 +3 箱、不出金色箱、`luckLv` | wall.ts、tower.ts |
| C 伤害管线 | 766–824 承重（重压词缀 +1 层、`applyLoadBuster`）、796 `effectivePower`、863–894 炸药 ×`impactScale`×`explosiveMul`、998–1060 冲击波、2786–2863 出手（`State.damageMul × 蓄力 × toolBoost × 暴击 × 承重`，余震）、2902–3000 脉冲钻 / 巨锤（每 3 锤冲击波、Lv30 震裂区）、3123–3196 塌落砸击 ×`impactScale`、被砸眩晕 `stunMul` | 照搬进 game.ts 的出手 / 炸药 / 塌落；**原版写死在 main 的武器档位常数**（蓝焰 1.65 / 0.72、脉冲 0.65 / 0.85 / 0.45、锤冲击波 1.15、震区 0.45、火箭角度）照抄并注明行号 | tower.ts（toolBoost / ultBoost / rollCrit / applyLoadBuster / recordHammerHit / aftershockInfo …） |
| D 金币 | 4727 碎渣生成即折现（`Debris.onTowerSpawn`）、4294–4298 切层 / 退塔前 `Collapse.FlushPendingCoins(Tower.settleDeferredCoins)`、423–436 保留楼误伤扣钱、471–481 / 927–932 / 4743 保险箱 / 道具 / 开箱现金进塔钱包、爬塔免炸药费 / 免耗材 / 跳过粉碎机 | game/debris.ts、collapse.ts、crates.ts 加爬塔回调（**都是 game/ 下的现有模块，要动**） | tower.ts（onDebrisSpawn / settleDeferredCoins / onProtectedHurt / addCoins / addStat / maxStat） |
| E 拆平才过关 | `TowerTune.FULL_CLEAR = 0.96`（def.target）、Contract 达标 → 5839–5849 `crumbleTowerRest()` 再 `Tower.onReached()`；超时 `Tower.onTimeout()`；单栋 `onMainCleared`（剩 ≤4% 自动全塌，合同同口径）；Hud 刻度 ≥0.955 显示 100% | game.ts 每帧：`Tower.tick(realDt)`，达标 → 塌光（多栋用 `crumbleRestTargets`）→ `onReached`，超时 → `onTimeout` | tower-hud.ts、tower.ts |
| F Boss / special | 735–747 分段起爆写 `Contract.seqDone`（**2bf27d7 新字段，合同线同步 Contract 时要带上**）、555–589 定向倒塌、766–787 保留楼 / 允许炸药、整图里 keep 地块设 protected | 沿用合同模式实现；`Tower.onReached` 读 `toppled === 'zone' / seqDone` 算 ×1.4 / ×0.7 | tower.ts |
| G 超武框架 | 1062–1951 ars_ 预算 / 配额 / 分帧塌落队列（sliced / deferred / hitSeq）、1496–1594 damageWallSelective、2042–2645 ctx（Damage / DamageBox / Settle / Raycast / FindSolidCells / Fx / PullDebris / BeginQuota …）、2648 fireUltimate、5500 每帧 beginFrame、5663 冷却冻结、5670–5720 持续体 Update 与分帧结算 | **M4a 完成**（§2.4）：分析器在 wall.ts，队列 / ctx / 墙体接口在 game/tower/arsenal/*，主循环接线 main/arsenal-glue.ts；M4a 五把在 game/tower/arsenal/<id>.ts；**M4b 完成**（§2.6）：四把双模 + PullDebris + 特效节点 | arsenal-frame.ts、tower-arsenal.ts、arsenal/* |
| H HUD / 工具栏 / 按键 | 4317 工具栏 `Tower.toolbarIds()`、`canEquip`；5605 出手速度 ×`swingMul`、攻击键冷却倒计时；6011–6047 顶栏 cinfo；B / Tab 开整备、Esc 弹层栈 | ui-glue / views 加爬塔分支 | tower-hud.ts（towerHudInfo / towerHudLine） |
| I 广告 | main.lua 里 0 处直接调用；全部在 Tower.lua，按钮在 TowerPanel / TowerCards | 见 §5 | tower.ts、tower-cards.ts |
| J 存档 / Tick / 退出 | 3786 爬塔中不存合同中途存档；5839 每帧 `Tower.tick`；5425 `Tower.onStop()` 先于合同存档；切后台无专门逻辑 | 233 切后台 / 关页面时调 `Tower.onStop()` 还是只 `TowerSave.save()`：**要看 233 前后台策略**（建议：切后台只存，关页面才 onStop） | tower.ts、tower-save.ts |
| K 夜间 / 性能 | 155–196 爬塔阴影 2 级 46 米、夜间层；4287–4291 当前地块 42 / 195 米绘制距离、其他地块关阴影；GC 模式；Collapse / 重建网格预算 | 交给渲染升级那条线（阴影 / 绘制距离分档）；JS 无 GC 参数 | — |

原版 main 直接改 `TowerSave.data` 只有调试命令；绕过 Tower API 的：`Contract.seqDone / seqWrong / OnToppled`（Tower 结算会读）、直接设 `State.tool`、整图保留楼规则在 main。

### 2.1 M1 接入点对照（port/tower-m1）

| 类别 | 原版（main.lua 2bf27d7） | 233 | 状态 |
|---|---|---|---|
| A 启动 / 回调 | 4315–4317 读档 / provider；4663–5036 Tower.Init；4462–4472 Hud 回调；4538 重置；4570–4577 首页；4646–4661 暂停 | `wireRules` 接塔存档本机存储并读档；`TowerGlue.install`（State.towerProvider、Tower.setEnv、Tower.init 15 个回调、TowerGrowth.page、TowerCards.onChange）；首页 `onHomeTower`；右上整备 / 首页、暂停菜单三个按钮的爬塔分支；设置清档连塔存档 | 完成（CanSwitchPlot / onSwitchFloor / 过图回调 M3 接上，见 §2.3） |
| B 楼层加载（街边单） | onLoadFloor 4689–4833 街边分支、placeTowerFloorStart 3404–3509、setTowerStreetHidden 3771 | `game.loadTowerFloor`（浏览器缺楼型数据先「搬运中…」）、`placeTowerFloorStart`、`setTowerStreetHidden`；墙上 setTowerHpMul / SupportLossMul / Fragile、黄金屋 +5、宝箱楼 +3、不出金色箱、宝箱运气 | 完成（大地块 / 整图 M3） |
| C 伤害（M1 用得到的） | 766–824 承重 / 重压 / 承重克星、796 effectivePower、863–894 炸药、2786–2900 暴击 / 余震、3123–3196 塌落 / 眩晕 | `loadStoreys` / `loadPenalty` / `effectivePower` / `onExplode` / `onImpact` / `onChunkImpact` / `stunMul` 爬塔分支 | 完成；巨锤冲击波 / 震裂区、脉冲 / 火箭 / 蓝焰爬塔档位、出手冷却 toolCdMul 是 M2 |
| D 金币 | 4727 碎渣即时折现、4294 flushTowerPendingCoins、423–481 / 927–932 保留楼 / 保险箱 / 道具、4743 开箱 | `Debris.onTowerSpawn`、`Collapse.flushPendingCoins`、`Flow.onPropBreak / onSafeCells`、`Crates.onTowerCoins / onTowerStat`、`Tower.onProtectedHurt`；爬塔免耗材 / 炸药费 | 完成 |
| E 拆平才过关 | 5839–5849 Tower.Tick / reached → crumbleTowerRest → onReached / timeout | `updateInner` 爬塔工期段、`crumbleTowerRest` | 完成 |
| H HUD / 工具栏 / 按键 | 4317 工具栏、5605 swingMul、6011–6047 cinfo、4180 B / Tab、4211–4214 Esc | `views.toolbarIds / toolbarView` 爬塔分支、`towerHudView`、`ui/hud.ts` 顶栏 + 右上方块、`handleKeys` | 完成（攻击键冷却倒计时、超武方块 M2） |
| I 广告 | Tower.lua 内 7 个点位 | `game/ads.ts` 点位表 + `Tower.setEnv({ ads })` | 完成 |
| J 存档 / Tick / 退出 | 3786 爬塔不存合同中途存档、5425 Stop → OnStop | `saveResume` 跳过爬塔、`onHide` 折现 + 落盘 / 关页面 onStop | 完成 |

### 2.2 M2 接入点对照（port/tower-m2）

| 原版（2bf27d7） | 233 | 状态 |
|---|---|---|
| Tools.lua 第 1324–1378 行冷却（合同一份 / 爬塔每把一份、ToolCdMul、暂停冻结）、1685–1691 / 1783 点按缓冲、1653–1671 爬塔武器呼吸 / glow、1776 animScale | `game/tools.ts`（`tools.tower` 钩子接 Tower / State） | 完成，对拍 |
| Tools.lua 1065–1092 buildTowerHammer（MeshData + 调色板 + 双手手套）、1668 glow pulse | `tower-weapon-model.ts` + `render/weapon-mesh.ts` + world-api `loadWeaponMesh` | 完成（glow 量化见 PLAN §6） |
| main.lua 2961–3000 巨锤命中 / 冲击波 / 震裂区、3102 拖尾 | `game.ts towerHammerImpact / onSwing` | 完成 |
| main.lua 2736–2762 火箭档位、2904–2960 脉冲档位、2648–2705 大招、5728–5740 蓝焰光束 | `game.ts onImpact / towerPulseEvo / fireUltimate / 每帧` | 完成 |
| main.lua 998–1060 applyRadialDemolish（防爆 / 承重 / tool） | `game.ts applyRadialDemolish(…, tool)` | 完成（分帧结算队列 ars_ 是 M4，先走 pendingSettle） |
| main.lua 127 / 1387–1392 / 5663–5669 skillCds（按武器分开、爬塔冻结）、1430–1480 ars_.clear(true) | `game.ts skillCds / clearTowerSkillCds` | 完成 |
| main.lua 5584 ClearTapBuffer、5624–5655 攻击键倒计时 → TouchPad 585–601 | `game.ts atkCd` → `ui/touchpad.ts` | 完成 |
| main.lua 323–330 / 4477 / 5742 TowerFx Init / 闪屏 / Update、Clear 各处 | `game.ts` 构造 / 每帧、`tower-glue closeAll`、`loadTowerFloorNow`、`restoreFromTower` | 完成 |
| TowerPanel super 视图、Hud 1156 / 1348 / 1979 towerSuperTile、Theme 515 SuperButton | `ui/tower.ts`、`ui/hud.ts`、`tower-views.ts towerSuperView`、`tower-glue openSuper / backFromSuper / superAction` | 完成 |
| tower_free_up / tower_overdrive（通关卡 / 整备战前助推） | M1 已接按钮；M2 补整局三分支测试 | 完成 |

### 2.3 M3 接入点对照（port/tower-m3）

| 原版（2bf27d7） | 233 | 状态 |
|---|---|---|
| District.lua towerMode / towerWholeWorld / SetTowerMode、roomFail 0.5 秒退避、emptyDone、makeRoom / enforce 爬塔兜底、WakePlot（主楼按格数排，table.sort）、FreezeOutside、ResetSlotsWhere、HasPlotSlots / PlotSlots / MeasurePlot、Unload 放楼型缓存 | `game/district.ts`（`load(list, name, opts)`、`setTowerMode`、`wakePlot` …；主楼排序用 `lua-compat.ts luaSort` 复现 Lua 的不稳定排序）；代理投影 / 170 米经可选 `DistrictHost.setProxyRender`；233 加 `leanFreeze`（整图冻结时没拆过的退回代理、拆空的不留外观，省内存） | 完成，对拍（level-site-tower）；建网格那步「攒满 2 毫秒再让出」没跟（只影响分帧节奏，PLAN §6） |
| LevelSite.lua LoadTowerWorld / SwitchTowerPlot / buildPlotOverlay / WorldBounds / PlotInfo / MarkTowerPlotCleared / SetTowerBeacon、整图的树 125 / 远景 240 米、isClearForDecor 整图分支、Slots 带 floorNo | `game/level-site.ts levelSiteLoadTowerWorld / levelSiteSwitchTowerPlot / levelSitePlotInfo / levelSiteWorldBounds / levelSitePlotClearedSlab`（本层叠加单独一份清单 `level-plotfx`，底坪按块分组 `plot<号>`）；`game/art/tower-beacon.ts` | 完成，对拍 |
| main.lua 4694–4833 onLoadFloor 大地块 / 整图分支、4834 CanSwitchPlot、4837–4942 onSwitchFloor、4943–4979 onPlotCleared / onTransitChanged / onTransitFinished / onTeleportNext / PlotRegion / IsInRegion / IsNearTargetPlot | `game.ts loadTowerFloor（浏览器先读整块地 / 整张图的楼型）/ loadTowerFloorNow / switchTowerFloor / markTowerPlotCleared / teleportToTowerPlot …`，`tower-glue.ts` 接进 Tower.init | 完成 |
| main.lua 4374–4392 District.onActivate 爬塔段、4287 applyTowerWallDistances、Props.SetTowerMode | `game.ts towerActivate / applyTowerWallDistances`（world-api 可选 `setWallRender`）、`props-glue.ts towerMode`（可选 `setRenderDistance`）；渲染层 `render/render-dist.ts` 按距离开关渲染器 | 完成（树 / 远景的绘制距离只记在清单里，PLAN §6） |
| main.lua 390–409 isCurrentTowerPlotWall / finishTransitIfTargetHit、423–436 hurtProtected 整图分支、528 crumbleTowerRest 用 PlotSlots、866 / 1000 / 2830 / 2917 / 3144 过图只伤本层、3404–3509 placeTowerFloorStart 大地块分支、5985 保留楼标签 | `game.ts` 同名方法 / 同位置 | 完成（ars_ 那两处 2193 / 2266 是 M4） |
| Hud.lua 1158–1167 hud_tower_next、2410 SetTowerNextVisible、4472 onTowerNext | `ui/hud.ts towerNextTile`、`TowerHudView.next`、`UiCallbacks.onTowerNext` | 完成 |
| main.lua 155–196 applyLighting towerMode（阴影 2 级 46 米） | 不改（高画质本来 2 级 42 米，不碰 look.ts） | 有意不跟（PLAN §6） |

### 2.4 M5 前半接入点对照（port/tower-m5）

原版 1ffe03b（开放 81–120 / 121+ / 90–120 层 Boss 解锁）是 2bf27d7 的祖先，M0 移植 Tower / TowerTune / TowerSave / TowerCards 时已经带上，M3 接整图时也已按 `opts.clearedKey` 读拆平记录；
M5 这一轮主要是把它们在主循环里整局打通、补测试和验收，代码改动很少。

| 原版（2bf27d7 / 1ffe03b） | 233 | 状态 |
|---|---|---|
| Tower.lua clearedRegionKey / worldSegment_ / worldClearedKey_；StartFloor / NextFloor 三样一致才 canReuse / walkTransit；M1_MAX_FLOOR 不再截断 | `game/tower/tower.ts`（M0，tower-flow 对拍） | 完成；全流程实测换图 / 换区段重装、同图不重载 |
| main.lua 第 4764–4765 行 onLoadFloor `ClearedMap(loadOpts.clearedKey)` | `main/game.ts loadTowerFloorNow / towerLevelModels`（M3 已接，M5 补注释） | 完成 |
| TowerTune.FloorMeta 无限元数据（region 无限、affixes 0/3、night 继承）/ Kind / Hardness ×2.5^圈 / TimeLimit / ExpectedRate 回绕 | `game/tower/tower-tune.ts`（M0，tower-tune.test 1–400 层对拍） | 完成；全流程实测第 81 / 121 / 161 / 201 层格子血量 |
| TowerSave.PruneEndless（开打 / 读档 / 通关推进下一层） | `game/tower/tower-save.ts`（M0） | 完成；全流程实测第 201 / 241 层 |
| TowerCards ShowWin firstCampaignClear「已开启无限加固！」/「去第 121 层」 | `game/tower/tower-cards.ts`、`ui/tower.ts` | 完成（截图 12 对 m5_07） |
| Tower.BossUnlockWeapon（AllSuperWeaponIds，90–120 层）、WatchWeaponUnlock | `tower.ts` + `main/tower-glue.ts blockUnported` | 拦下「暂未实装」（M4 武器没移植，PLAN §6） |
| TowerPanel 未实装武器行「已解锁（实装后可上栏使用）」 | 233 不会走到（拦下不解锁） | 不适用 |
| Ranking.OnTowerFloor（cl_tower）→ 云榜 | `Records.onTowerFloor` + 成绩页「无限第 k 圈」（`records.ts towerLoopOf` → `views.ts` → `ui/records.ts`） | 完成；T06 / T07 / T08 / T09 在第 100 / 120 / 160 / 240 层解锁 |
| TowerGrowth 8 个 `_tower_*` 事件 / Growth.Page | `tower-growth.ts` → `Analytics.ts` 映射（M1）→ 百度 | 完成；node 全流程 + `scenarios/analytics.mjs` 核时机和字段 |
| Dev/tower_fullrun_test.lua、tower_m5floors_test.lua | `tools/tests/game-tower-fullrun.test.mjs` | 完成（见 PLAN 第 7 节） |
| M5floors F3 帧耗优化（settleStructure 帧预算、Wall 支撑表复用、Collapse / Debris 合批、增量 GC） | 233 是 JS（没有 Lua GC），按栋激活 / 分帧本来就有；node 真拆压测单帧 7 ms、浏览器分画质见 PLAN 7.1 | 不移植（只量） |

### 2.5 M4a 接入点对照（port/tower-m4a）

| 原版（2bf27d7） | 233 | 状态 |
|---|---|---|
| Wall.lua 1412–1695 BeginAnalyzeSupport / StepAnalyzeSupport / AnalyzeSupport / DetachCells、1160 / 1746 damageSeq | `game/wall.ts`（beginAnalyzeSupport / stepAnalyzeSupport / analyzeSupport / detachCells / damageSeq） | 完成，对拍 |
| main.lua 1062–2040 ars_（sliced / deferred / hitSeq / settledSeq / settledDmgSeq / settledSolid / impactFeedback、beginFrame、queueTowerSettle、markWallDirtyInSliced、cancelWallSettle、buildBatches、applyFallenSlice、flushSlicedSettle、enqueueSlicedSettle、finishHit） | `game/tower/arsenal/settle.ts` ArsenalSettle（场景那一半走 SettleHost） | 完成，对拍 |
| main.lua 1394–1427 expandPiecesCapped、1496–1593 damageWallSelective、2184–2490 ctx.Damage / DamageBox / Raycast / RaycastAll / FindSolidCells | `game/tower/arsenal/damage.ts`（DamageHost） | 完成，对拍 |
| main.lua 2042–2527 ensureCtx、2533–2645 makeCtx | `game/tower/arsenal/ctx.ts` createArsenalCtx（CtxEnv）、`main/arsenal-glue.ts` makeCtx | 完成 |
| main.lua 2659–2677 fireUltimate 超武分支、2711–2724 onImpact、3090–3118 onSwing / onRelease、3256–3266 syncArsenalTool | `arsenal-glue.ts` fireSkill / onImpact / onSwing / onRelease / syncTool；`game.ts` 各一行挂钩 | 完成（大招分支给 M4b 用） |
| main.lua 634–709 settleStructure 爬塔分支、1027 / 1036 applyRadialDemolish 进队列 + 记格数、3020–3084 出手塌落（连续工具进队列、被拦下时提示推迟）、3159–3186 onChunkImpact 爬塔分支（3000 格预算 + 碎块配额来源） | `arsenal-glue.ts` settleStructure / queueTowerSettle / recordCellsUsed / meleeSettle / chunkImpact；Collapse 带 quota | 完成（12 毫秒期限没跟，PLAN §6） |
| main.lua 5500 ars_.beginFrame、5597–5604 syncArsenalTool / CancelAction、5670–5720 持续体 Update / HasActive + 连续工具攒下的楼进队列 + flushSlicedSettle | `arsenal-glue.ts` beginFrame / beforeTools / update | 完成 |
| main.lua 1430–1482 ars_.clear(true) | `game.ts clearTowerSkillCds` → `arsenal-glue.ts clear`（TowerArsenal.clearAll + 队列 + 预算 + 超武节点） | 完成 |
| main.lua 5923–5934 AimText、5653 TouchPad verb | `arsenal-glue.ts aimText`、`ui-glue` pad.verb | 完成 |
| Tools.lua 1100–1230 MakeGlowMat / AttachHands / collectArsenalGlows / ensureArsenalModel / buildFallbackModel、1573–1600 resolvePoses / viewFit、1672–1680 glow 呼吸、1820–1878 hold / holding / return_strike、1536–1553 CancelAction | `game/tools.ts`（arsenalOf / onRelease / cancelAction）、`game/tower/arsenal/view.ts`、`arsenal-glue.ts buildView / syncGlow`、`game.ts viewModel / loadWeaponMesh` | 完成，tools 对拍 |
| TowerArsenal.lua 332–384 BuildMeshView、TowerFx.Root | `arsenal/view.ts buildArsenalMeshView`、`arsenal/fx-root.ts ArsenalFxRoot`（世界模型） | 完成 |
| Arsenal/chain_hammer / cluster_gun / flail / railgun / quake_piler.lua | `game/tower/arsenal/<id>.ts`（install 到注册表模块） | 完成，对拍 |
| main.lua 2068 / 2494 PullDebris（Debris.PullSphere） | ctx.PullDebris 走 CtxEnv.pullDebris → `arsenal-glue.ts pullDebris` → `game/debris.ts pullSphere` | M4b 完成（§2.6） |

### 2.6 M4b 接入点对照（port/tower-m4b）

| 原版（2bf27d7） | 233 | 状态 |
|---|---|---|
| Debris.lua 第 541–591 行 PullSphere、Update 球形吸附（碎块 0.65 米到、爬塔 onTowerSpawn 折现；碎屑 0.55 米消失）、release 清字段 | `game/debris.ts pullSphere / update / release` | 完成，对拍（debris-pullsphere） |
| main.lua 第 2494–2514 行 ctx.PullDebris（没给中心取准星 16 米 / 枪口 / 眼睛） | `arsenal-glue.ts pullDebris`（createArsenalCtx 的 CtxEnv.pullDebris） | 完成 |
| Arsenal/_shared.lua：ResolveCtx / Damage / DamageBox / Settle / Raycast / PullDebris / PlaySfx / Shake / Hitstop / Slowmo / SpawnChips / SpawnDust / MergeWalls / AppendAffectedWalls / CollectAffectedWalls / IsProtectedAt / RemainingTargetCells / Boss 配额 / FinishOrQueueBossSettle / TickTailSettles / TriggerFlash / UpdateFlash / ClearFlash / HasFlash / IsPaused / EnsureFxNode / RemoveFxNode / MakeAddMat / GetRingModel | `game/tower/arsenal/shared.ts`（Shared + ArsenalShared，场景 / 平台走 setM4bEnv）、`fx-scene.ts`（FxNode / FxScene，圆环 = TowerFx 躺平圆环） | 完成，对拍（tower-arsenal-m4b） |
| _shared.lua 第 217–230 行 BuildWeaponView + 各模块 BuildView（自建调色板、P.MakeGlow = Tools.MakeGlowMat、两只手套） | `arsenal/view.ts buildM4bWeaponView / m4bGlowMat`、各模块 `W.BuildView(parent, P, glb 几何)`、`arsenal-glue.ts buildView` | 完成；glow 每帧 colors.glow × 呼吸（syncGlow 照旧） |
| Arsenal/black_hole / airstrike / tornado / nuke.lua | `game/tower/arsenal/<id>.ts`（install 到注册表模块，ARSENAL_IMPLS 加四行） | 完成，对拍 + 整局 game-tower-m4b |
| ctx.scene = Scene_（makeCtx 第 2601 行）、ArsenalM4bFx 节点（StaticModel + NoTextureAdd / PBR 纯色） | `setM4bEnv({ scene })` 的 FxScene；`arsenal-glue.ts syncFx` 每帧 collect() → 接在 TowerFx.list() 后面重新交 drawFx('towerfx')（不另开层、不动渲染层） | 完成 |
| Shared.IsPaused 读 Tower.IsPaused / InTransit / Phase、TowerCards.IsWinOpen、AdService.IsBusy、PauseMenu.IsOpen | `setM4bEnv({ towerState })`（arsenal-glue 构造时接） | 完成 |
| main.lua 2659–2677 fireUltimate 超武分支（M4a 已接） | 照旧：技能键 / 电脑按钮 → `arsenal.fireSkill` → W.Skill，冷却 = Tower.skillCooldown → W.SkillCooldown × ultCdMul × 极速装填 | 完成 |
| TowerPanel / TowerCards 对 9 把「视频解锁」/「装备」/「解锁<短名>」/「试用<武器>」（M1–M4a 233 拦「暂未实装」） | `tower-glue.ts`：superAction / cardAction / prepAction trial 的拦截去掉 | 完成 |
| Tools.lua ensureArsenalModel（.glb：black_hole / airstrike / tornado / nuke） | `tower-weapon-model.ts WEAPON_GLB` 加四行，`assets/resources/weapons/<id>.glb`（gltf 导入） | 完成 |

### 2.7 同步原版 1c2e7b6 接入点对照（port/sync129）

| 原版（2bf27d7 → 1c2e7b6） | 233 | 对拍 / 测试 |
|---|---|---|
| Data/TowerTune.lua（a2db6be / 61db908 / bb0cc2b / 05830d0 / 7c765dc / 0601053 数值；ExpectedRate 分段系数、TimeLimit ARCH_TIME_MUL / BIG_SITE、WeaponUpCost costAnchorFloor、TuneHash tl 段；e2deba7 FloorAffixes 加固 / 限时互斥） | `npm run export-tower 1c2e7b6` → `data/tower-tune.ts`；`game/tower/tower-tune.ts` | tower-tune（404 层全部公式，TuneHash 42f09a775d128010） |
| District.lua e2deba7（findDeadActiveVictim、towerMode 拆空 emptyDone、Update 冻结空壳、Request 退避条件、Freeze 前 RebuildDirty） | `game/district.ts`（RebuildDirty 由 World.freezeWall 的 v.sync() 承担） | level-site-tower（整图 + 新加第 22 / 34 层 lot 剧本） |
| main.lua ensureCtx HpScale（7956a10） | `arsenal/ctx.ts` CtxEnv.hpScale → `main/arsenal-glue.ts hpScale()` | tower-arsenal-m4a（HpScale 1 / 10.4 / 3.4）、game-tower-m4a（第 21 层大地块分支） |
| main.lua damageWallSelective groundBandHeight / clampToGroundBand（e8fc2ac） | `arsenal/damage.ts` | tower-arsenal-m4a |
| TowerArsenal.TargetCellInfo（e8fc2ac）、_shared TargetCellInfo / GridRadius / Damage 放宽（ea83b40） | `arsenal/util.ts targetCellInfo`（TowerArsenal.targetCellInfo 再导出）、`arsenal/shared.ts` | tower-arsenal-m4a / m4b（0.5 / 1 米格、架空 14 米的四栋楼剧本） |
| Arsenal/chain_hammer / cluster_gun / flail / railgun / quake_piler（61db908 / 7956a10 / e8fc2ac） | `game/tower/arsenal/<id>.ts` | tower-arsenal-m4a 5 把 58–103 步 + 原剧本 |
| Arsenal/airstrike / black_hole / nuke / tornado（ea83b40） | `game/tower/arsenal/<id>.ts` | tower-arsenal-m4b 4 把 185–233 步 + 原剧本 |
| main.lua ars_.clear(true) 不清大招冷却、onSwitchFloor 加 ars_.clear、冷却只在爬塔暂停菜单 / 看视频时冻结、fireUltimate「冷却中 m:ss」（f0f143e） | `main/game.ts clearTowerSkillCds / switchTowerFloor / 每帧冷却 / fireUltimate`；`game/tower/arsenal-frame.ts` 副本 | game-tower-m2 / m4b、tower-arsenal-frame |
| Hud.lua 技能按钮 m:ss、TouchPad formatSkillCdLabel（m:ss、字号 0.44）、TowerPanel formatSkillCdSec「X 分 Y 秒」× TowerBuffs.CooldownMul、说明补「· 技能 X CD」（f0f143e） | `ui/hud.ts`、`ui/touchpad.ts`、`main/tower-views.ts towerWeaponRow` | 浏览器 `tools/browser/sync129-shots.mjs`、masks |
| Wall.lua resolveAnchors（4f66ffd，合同 + 爬塔） | `game/wall.ts` | roof-float（589 栋）、wall、tower-wall-analyze（syn_bungalow） |

## 3. world-api 要新增的接口（渲染能力）

原版爬塔特效**没有贴图、粒子系统、点光源，也没有泛光**（只有太阳和头灯两盏灯）：全是 Sphere / Cylinder / Box / Cone + 程序圆环（24 段 × 6 边），材质以**叠加 NoTextureAdd**为主，所有特效不投影。
233 现有 `drawFx(layer, FxInst[])`（`game/art/fx-common.ts`：Box / Sphere / Cylinder / Cone / Ring + MatSpec 的 add / glow / alpha / unlit）已经覆盖这些图元，`AdWeaponFx` 就是这么接的。所以：

| 需要 | 原版用途 | 做法 | 需要的渲染能力 |
|---|---|---|---|
| TowerFx burst / ring / beam / arc / swingTrail / hammerImpact / quakeZone / subExplosion | 爆点、冲击波双圈、光柱 / 激光 / 链、折线电弧、挥锤拖尾、震裂区 | 移植成 `game/art/tower-fx.ts`，每帧出 `FxInst` 列表走 `drawFx('towerfx', …)`（上限同原版：爆点 24、冲击环 20、光柱 24、电弧 32 段、震裂区 4，峰值约 150 个） | **真叠加**（ONE, ONE；测深度不写深度，不排序）——画面升级线在做；震裂区圆盘是唯一的半透明 + 自发光，要排序 |
| 核爆蘑菇云（5 节点：茎 2→13.5 米、帽压扁 0.58、帽沿圈、两道冲击环到 R 12 / 16 米，2.1 秒后 45% 淡出）+ 闪白 0.34 秒 + 慢动作 0.2 秒 | nuke | 同上走 FxInst；闪白是 DOM 全屏层（不吃点击、按真实时间） | 叠加 + **HDR 自发光 / 泛光**才「炸」得起来（原版 LDR、无泛光，233 做了泛光会比原版亮，**对色时要以原版截图为准**） |
| 黑洞（20 节点：暗核 + 能量球 + 2 个 980°/s 吸积环 + 14 个绕行块 + 收缩环）、龙卷风（27 节点：14 条螺旋风带 + 4 旋涡环 + 8 石块，只转父节点 420°/s）、空袭（信标、8 / 12 枚航弹 + 预警环，约 70 节点）、集束炸弹（≤20 颗 × 3） | M4 持续体 | FxInst（父子变换在逻辑层算好） | 同屏动态网格峰值约 300–400：要**对象池 + 按「网格 × 混合方式」实例化**（目标 ~10 次绘制） |
| 武器第一人称模型（不透明主体 + glow 子网格 + 握把手套 + muzzle） | 10 把 | **M2 做法**：world-api 可选 `loadWeaponMesh(id)` 只给几何（按槽，原版坐标），逻辑层套调色板建 ModelNode 照常 `addModel(…, 'camera')`；glow 亮度每帧按 a_mat.z 量化换网格（`setWeaponGlow`，0–8 倍，8/255 一级）；muzzle 是模型里的空节点 | 现有 PBR 顶点格式 + 种类 3「底色 × 倍数」HDR 自发光；不投影 |
| 震屏 / 顿帧（时间 ×0.05）/ 慢动作（×0.35） | 全部武器 | 已有（Player trauma、主循环时间缩放） | — |
| 碎块 / 火星 / 粉尘 | 全部武器 | 复用 233 碎渣系统（碎块 160、粉尘 110 上限） | — |

发光强度（原版 Tools.lua:1668–1680，每帧重设 `MatEmissiveColor = glowRgb × pulse`）：蓄力 1.2 + 3.2·charge（巨锤 3.0，最高 ×4.4 / ×4.2）、按住 1.5 + 0.4·sin(10t)、待机 1.05 + 0.25·sin(6t)（巨锤 1.1）。

## 4. 界面清单（DOM，`ui/`）

所有广告按钮用现有「看视频」按钮（按下 / 加载中 / 角标 / 禁用）；局内提示 ≤10 字（原版 `Hud.CheckTip` 只打日志不截断），按钮 / 卡片文案不受限。控件逻辑已在 `tower-cards.ts`，界面只管画。

| # | 界面 | 原版 | 触发 / 主要内容 | 看视频 | 截图（`$R/资料/…`） |
|---|---|---|---|---|---|
| 1 | 首页「无限爬塔」入口 | Home.lua `home_tower` | 橙色第二按钮（236×76，黄色合同主按钮右边）；小字：打过「第 N 层 · 最高 M 层」/ 进过没打「从第 N 层开拆」/ 新「从第 1 层开拆」；点 → `Tower.enterFromHome()`（第一次直接开打 F1 巨锤试用，之后先整备） | — | 超武与首页入口-截图/home_new.png、home_returning.png（首页无限爬塔-截图 是旧布局） |
| 2 | 整备面板 `tower_prep` | TowerPanel.lua | 顶部「第 N 层 · 最高 M · 免费升 ×k（今日剩 a/b）」；词缀 + 增益一行（`previewAffixes` + `TowerBuffs.summaryText`）；页签 武器 / 技能，右上金币；武器行：携带勾选（9 格）、免费升、升级价、装备 / 买；技能 9 项；底栏「携带 N/9」+ 超武 + 回首页 + 开始第 N 层 | 战前助推（失败 ≥1 次）：30 秒狂暴 / 试用下一把 → `tower_overdrive` | 超武与首页入口-截图/prep_weapons.png、prep_back.png；爬塔验收/M1截图 m1_02/03/09 |
| 3 | 超武面板 `tower_super` | TowerPanel.lua | 页签 超级武器 / 巨锤进阶；武器行（等级、携带、升级、装备）；巨锤 0–3 段进度 + Lv10/20/30 | 「保留(1/3)」/「看视频保留/强化(n/3)」→ `tower_starter`；「视频解锁」→ `tower_weapon` | super_list.png、super_hammer.png、hud_super_open.png |
| 4 | 通关卡 `tower_win` | TowerCards.lua | 「第 N 层 通关！」、累计金币（碎渣 + 奖金）、Boss 送免费升级标签、已通关全部 / 已开启无限加固；按钮 工地三选一 / 去第 N 层 / 去整备 / 回首页 | 保留巨锤(1/3) `tower_starter`、解锁<短名> `tower_weapon`、Boss奖励×2 `tower_double`、免费升级 +1（库存 s/3，每日 6）`tower_free_up` | 爬塔验收/M1 m1_07、M2 m2_03、M3 m3_03、M5floors截图2 m5_03/04/07/11 |
| 5 | 失败卡 `tower_fail` | TowerCards.lua | 「第 N 层 · 时间到！」、金币已保留 · 余额、墙体已疲软 −p%；重来本层 / 去整备 | 续 30 秒 `tower_revive`；助推二选一 `tower_overdrive`（看完自动重开本层） | M1 m1_08、M2 m2_07 |
| 6 | 巨锤引导卡 `tower_starter` | TowerCards.lua | 第 4–5 层（升 2 段）/ 8–10 层（升 3 段）开打前，每层一次进程只弹一次；直接开打 | 看视频强化 (n/3) `tower_starter` | 无 |
| 7 | 工地三选一 `tower_buffpick` | TowerCards.lua | 「第 N 层通关奖励 · 已装 a/4 槽」、3 张卡（新增益 / 升阶 Lv.n）、槽满替换「槽位 1–4」、先跳过 | 看视频换一批 `tower_reroll` | M3 m3_04 |
| 8 | 局内顶栏 | Hud.lua `hud_tower_bar` | 「第N层 · mm:ss · d%/100%」/「第N层·前往目标」，120×8 进度条 + 刻度，≤30 秒警告脉动；下一行词缀 / 特殊层（360 宽）；耗材行和渣土袋隐藏 | — | hud_super_closed.png、hud_breath_a/b.png、M3 m3_01 |
| 9 | 右上 5 方块 | Hud.lua | 整备 / 超武（竖版 SuperButton）/ 脱困 / 首页 / 暂停（各 50×54）；合同模式的「升级」方块藏起来 | — | 同上 |
| 10 | 直达下一栋 `hud_tower_next` | Hud.lua | 整图里本栋通关 3 秒后出现（104×38 金色切角）→ `Tower.teleportToNext()` | — | M3 m3_10、m3_11 |
| 11 | 搬运中遮罩 | Hud.SetLoading | 全屏暗色 + 金边面板「搬运中…」，拦点击（分帧加载 2 帧） | — | 无 |
| 12 | 大招按钮 / 攻击键冷却 | Hud / TouchPad | 电脑「⚡ 名 [Q]」+ 冷却圈；手机右下技能键（r=76）；有冷却的武器攻击键显示倒计时 | — | M2 m2_08、巨锤手感-截图 |
| 13 | SuperButton | Theme.lua:515 | 紫色切角 + `ui_super_weapons.png` +「超武」；呼吸光 1.8 秒（底色 (52,20,96)↔(168,84,255)，边框 (118,76,196)↔(246,218,255)），DOM 用 CSS keyframes | — | hud_breath_a/b.png |

新资源：`assets/Textures/Pad/tool_*.png`（10 张工具栏图标，含 `tool_tower_hammer.png`）、`ui_super_weapons.png`；无新音效。

## 5. 广告（7 个爬塔点位 → 233 激励视频）

| 点位 | 名字 | 次数 | 发奖（tower.ts） |
|---|---|---|---|
| tower_starter | 破城巨锤 | 共 3 次永久 | `watchStarter` |
| tower_weapon | 超级武器解锁 | 每把 1 次永久 | `watchWeaponUnlock` |
| tower_revive | 爬塔续时 | 每层 1 次 | `watchRevive`（+30 秒） |
| tower_free_up | 爬塔免费升级 | 每层 1 次、**每日 6 次**、库存上限 3 | `watchFreeUp` |
| tower_double | Boss奖励翻倍 | 每个 Boss 1 次 | `watchDouble` |
| tower_overdrive | 爬塔战前助推 | 失败 ≥1 次后每层 1 次 | `watchOverdrive('frenzy' / 'trial')` |
| tower_reroll | 增益卡换一批 | 每张卡 1 次 | `watchReroll` |

接法（M1 做，**已完成**）：
- `game/ads.ts` 的 `PLACEMENTS` 并进 `TowerWeapons.TOWER_PLACEMENTS`（导出数据）；`canShow` 对 `tower: true` 的点位**豁免新手保护**（原版 `NewbieProtected` 豁免，零合同直接进塔也能看）；`State.adKeys` 带上它们（否则读档把 tower_* 计数丢掉）。
- `Tower.setEnv({ ads })`：`show` 包一层 `AdService.show(...).then(r => cb(r.ok, r.reason))`；`isUserCancel` = 233 的关闭 / 跳过原因；`todayKey` 用 ads.ts 同一个北京时间日序号；`resetContract` = `AdService.resetContract`（每层清每单次数）。
- 不支持激励视频（不在 233 里 / 旧 App）：所有爬塔看视频按钮不出（原版没视频时是提示「暂时没有视频」，233 按 P3 规则直接隐藏），整备 / 卡片文案里的「看视频」同样走 `adWording`。
- 免广告卡：见 §9 待定。

## 6. 武器模型（Blender → glTF）

原版 `assets_src/weapons/*.blend` 10 个（9 把新超级武器 + 破城巨锤）；运行时原版用的是导出的三角面表 `Data/WeaponMeshes/*.lua`（平直着色、每三角 12 个浮点、≤4 槽、带 muzzle），再按槽名套调色板（TowerArsenal.lua:337–382 `BuildMeshView`）。
233 直接从 .blend 导 .glb，不搬 Lua 三角面表：

- 脚本：`tools/weapons/export_weapon_glb.py`（取网格规则同原版 `pipeline/blender/export_weapon_mesh.py`：只取 MESH、跳过 `_` 开头 / 隐藏、应用修改器、逐面三角化、槽为空回退 steel、负缩放翻绕序；坐标 (x,y,z)→(x,y,−z) 并反绕序 = Cocos Y-up、武器朝 −Z，同 `render/coords.ts`）、`tools/weapons/verify_glb.py`（逐三角形对比原版 Lua）、`tools/weapons/export-all.sh`（批量，输出 `.cache/weapons-glb/`）。
- 命令：`zsh tools/weapons/export-all.sh [id …]`（本机 `/Applications/Blender.app`，Blender 5.2；**必须 `--factory-startup`**，本机插件会开端口）。
- 结果：10/10 成功，逐三角形和原版一致（每槽三角形数、槽顺序、包围盒、muzzle、绕序、法线）：

| 武器 | 三角形 | 槽（不透明 … / glow） | .glb |
|---|---|---|---|
| titan_hammer（破城巨锤） | 2544 | dark_steel 376 / gold 1480 / steel 556 / glow_gold 132 | 140 KB |
| airstrike | 1280 | olive_dark / sand / steel / glow_red | 68 KB |
| black_hole | 1412 | gunmetal / purple_dark / silver / glow_magenta | 78 KB |
| chain_hammer | 1132 | dark_steel / navy_blue / steel / glow_cyan | 63 KB |
| cluster_gun | 1296 | army_green / dark_steel / steel / glow_orange | 69 KB |
| flail | 1140 | gunmetal / iron_black / steel / glow_red | 61 KB |
| nuke | 1096 | brass / dark_steel / olive / glow_yellow | 63 KB |
| quake_piler | 760 | dark_steel / eng_yellow / steel / glow_earth | 42 KB |
| railgun | 1196 | ceramic_white / dark_steel / steel / glow_blue | 70 KB |
| tornado | 1256 | silver / teal_metal / titanium / glow_green | 68 KB |

- 每个 .glb：`Body`（不透明，一槽一个 primitive）+ `Body_Glow`（glow_* 槽，单独节点，可单独调亮）+ `muzzle` 空节点；无贴图 / UV / 顶点色，关 Draco（H5 上解码器不划算）；10 把合计约 0.74 MB。
- **颜色不用 .blend 里的**：原版运行时按槽名覆盖（通用槽 `P.darkSteel / steel / gunmetal / iron_black`，每把 `mainSlot / mainRgb / mainRough / mainMetal` + `glowSlot / glowRgb × glowMult`，导出在 `data/tower-arsenal.ts` 的 `viewSpec`；巨锤在 Tools.lua `buildTowerHammer` 单独一套），所以 233 只把 glb 当几何：运行时读位置 / 法线 / 索引，按槽名套调色板（线性值 → sRGB），不透明槽走现有烘焙顶点色材质（或画面升级后的 PBR），glow 槽走不透明自发光，强度按 §3 每帧调。
- Cocos 注意：导入时线性颜色会被转 sRGB 8 位；`KHR_materials_emissive_strength` 不支持（发光强度 ≤1，反正颜色由代码设）；法线选「可选」不要「重新计算」；切线「排除」；不投影；握把手套位置在代码里（`viewSpec.grips`，要 `urhoPos / urhoQuat` 换算）。
- **M2 实际导入（titan_hammer）**：放在 `assets/resources/weapons/titan_hammer.glb`，Cocos 3.8.8 命令行构建时 glTF 导入器（`gltf` 2.3.14，默认设置）生成 `.meta`：
  子资源 `Body.mesh` / `Body_Glow.mesh`、4 个 `*.material`（dark_steel / gold / steel / glow_gold）、`titan_hammer.prefab`；没有 `importer: "*"`。
  运行时 `render/weapon-mesh.ts` 读 `weapons/titan_hammer/titan_hammer`（预制体，不进场景、不用它的材质），从 MeshRenderer 取各 primitive 的位置 / 法线 / 索引（Mesh.readAttribute / readIndices），
  槽名取子材质名（读不到按导出顺序兜底），z 取反、绕序翻转换回原版坐标，逻辑层再按原版调色板建模型。M4 的 9 把照同样放、`WEAPON_GLB` 加一行。
- 核爆 / 黑洞 / 龙卷风 / 空袭四把原版不走 `BuildMeshView`（自建调色板 + `Shared.BuildWeaponView`），`viewSpec` 导出为空，调色板要从各自模块抄（在 M4 移植模块时一起搬）。

## 7. TapTap 专属的替换

| 原版 | 233 |
|---|---|
| `cl_tower` 云排行榜（Ranking.OnTowerFloor / MarkTower / `_tower` 待传） | 本机「成绩 + 称号墙」（`game/records.ts`）加「爬塔最高层」：`Tower.setEnv({ onTowerFloor })` 写 records；成绩页加一行；建议加 3–5 个爬塔称号（如 通关第 10 / 40 / 80 / 120 层、无限第 1 圈）——**称号名单要用户定** |
| TowerGrowth → GameGrowth `_tower_*` 事件 | `tower-growth.ts` 发 `hooks.logEvent('tower_floor_start' …)`，在 `Analytics.ts` 的 `logGameEvent` 表里加映射（分类 tower，标签只放楼层段 / 结果 / 武器 id 这类安全字符）；页面 `TowerGrowth.page` 接 `platform.trackPage('/tower/prep' | '/tower/play/<段>' | '/tower/result')` |
| 7 个 `gap_…` 广告位 ID | 233 激励视频没有分点位 ID：只在埋点里带点位名 |
| 右上胶囊避让（d098fdc）、GameGrowth SDK（fe644c3） | 不需要（233 用自己的安全区） |

## 8. 分阶段（照原版 M1 → M5）

每阶段都：`npm test`（含 tower-* 对拍）、`npm run check:logic`、`npx tsc --noEmit`、合同模式整局测试不变；浏览器场景测试 + masks + preview233；和原版截图逐屏对照。

| 阶段 | 内容 | 验收 |
|---|---|---|
| **M0（本轮，已完成）** | 数据导出、纯逻辑全部、Wall 爬塔字段、超武框架预算 / 配额 / 冷却、方案 | 对拍全过（§1） |
| **M1 骨架（完成，port/tower-m1）** | 主循环接 Tower（§2 A / B 的街边单 / D / E / H / J）、首页入口、整备面板（武器 / 技能）、通关 / 失败 / 引导 / 三选一卡、局内顶栏 + 右上方块、搬运中遮罩、7 个广告位接 233、塔存档本机、塔钱包；1–20 层（街边单）；NullWorld 整局测试 | ① 首页一路打通 1–20 层（node 整局测试 + 浏览器场景）；② 失败不清档、金币保留、切后台 / 杀进程后余额不丢；③ 零合同直接进塔能看爬塔视频；④ 合同模式统计 / 成就 / 成绩 / 地块进度零污染，合同整局测试全过；⑤ `towerHpMul` 生效（同一把武器第 1 层和第 20 层打穿同一面墙的次数比 ≈ H(20)/H(1)）；⑥ 不出金色箱，换层 / 退塔无标签 / 光照 / 碰撞残留；⑦ 卡片 / 面板和原版截图对照；⑧ 局内提示全部 ≤10 字 |
| **M2 武器与升级（完成，port/tower-m2）** | 破城巨锤（模型 glb、F1 试用、三段、冲击波 / 震裂区、蓄力发光）、现成三把（脉冲 / 火箭 / 蓝焰）爬塔档位、金币工具线、Lv1–30、9 技能、超武面板、通用技能键、`tower_free_up` / `tower_overdrive`；另加爬塔称号 13 个（§9.1） | ① 巨锤 1 段 power 5、2/3 段 6，无冷却手感录屏；② 升级价 / 效果对拍 TowerTune；③ 广告成功 / 关闭 / 无填充三分支（场景测试 `--ad complete/cancel/fail`）；④ 技能键驱动蓝焰炮大招、冷却显示 |
| **M3 区段与规则（完成，port/tower-m3）** | 21–80 层：大地块（lot）+ 整图（park / town）`LoadTowerWorld` 无缝换层、过图行走 + 直达下一栋、Boss 规则、词缀生效（危楼支撑、防爆、重压、限时、金币楼、宝箱楼、开局加速）、黄金屋 / 极脆层（`setTowerFragile`、每帧 `Wall.beginFrame()`）、三选一 + 换一批、结构疲软、夜间层 | ① 每区段抽 3 层实打；② 41–80 同区段不重载；③ 手机预览帧率 ≥30、可拆格 ≤10 万；④ 词缀互斥 / 奖惩 / 保留楼不折现测试锁定；⑤ 合同地块进度零污染 |
| **M4a 框架 + 5 把单发（完成，port/tower-m4a）** | Wall 分析器、分帧塌落队列、ctx、出错停用、爬塔塌落改分帧；链锤 / 集束枪 / 链枷 / 轨道炮 / 打桩机（模型 glb、普攻、Lv10 / 20 / 30、冷却）、解锁 / 装备 / 试用 | ① 每把和原版截图对照；② 整条链对拍原版（tower-arsenal-m4a）+ 整局测试锁伤害 / 范围 / 冷却 / 强化；③ 单帧 ≤3000 格、Boss ≤60%；④ 满屏特效帧率（Mac 三档，见 PLAN §7） |
| **M4b 双模清屏武器（完成，port/tower-m4b）** | 空袭 / 黑洞 / 核爆 / 龙卷风（双模普攻 + 大招 W.Skill、持续体、自建调色板 + Shared.BuildWeaponView）、碎渣球形吸附 PullSphere | ① 每把和原版截图 / 录屏对照（§3.3 美术标准）；② 对拍：照 tower-arsenal-m4a 的做法把 Arsenal/<id>.lua + _shared.lua 跑起来；③ 核爆 0.4 秒 5 圈、单帧 ≤3000 格、Boss ≤60%；④ 满屏特效帧率 ≥30（低端机实测：主会话真机） |
| **M5 收尾**（前半完成，port/tower-m5） | 81–120 + 无限、`npm run export-tower <最新>` 同步原版调参、成绩 / 称号墙加爬塔、百度埋点、全流程打磨、低端机性能 | ① 1–120 抽测 + 无限 3 圈（node 全流程测试，对照原版 `tower_fullrun_test`）；② 埋点在百度后台可见；③ 合同 + 爬塔全部回归；④ 提交预览给用户。**前半已做**：①（逐层 1–240 + 真拆压测）、③、埋点本地核对、整图分画质性能（Mac）；**留到后面**：同步原版数值（主会话打包前）、百度后台实看、真机性能、提交预览 |

## 9. 要用户拍板的事

> **2026-12-13 已定**：① 免广告卡不覆盖 7 个爬塔点位（crate_boost 照现规则有卡直接领）；② 爬塔进成绩 / 称号墙（爬塔最高层 + 爬塔称号，名单待用户过目）；③ 数值出包前同步原版最新一次并冻结（默认）；④ 不支持激励视频时按原版规则隐藏巨锤 / 超武看视频按钮，不给替代；⑤ 整图低端机扛不住时允许 233 降档（默认）。下面是当时的问题原文。

1. **免广告卡（¥4.9）管不管爬塔点位？** 12-11 定的是只管局内宝箱（金色箱 / 开箱加倍）；爬塔里不出金色箱（开箱加倍 `crate_boost` 沿用，按现规则卡已覆盖）。7 个爬塔点位（巨锤 / 解锁超武 / 续时 / 免费升级 / Boss 翻倍 / 助推 / 换一批）默认**不管**——要不要管其中某些（比如巨锤三段、超武解锁这类「永久拥有」的）？
2. **爬塔进不进成绩 / 称号墙？** 建议成绩页加「爬塔最高层」，称号加几条（名单待定）。
3. **爬塔数值以哪个原版提交为准出包？** 原版 M5tune / T6 还在调；建议出包前同步一次并冻结。
4. **不支持激励视频时**：爬塔里巨锤只能 F1 试用、超级武器永远解锁不了（原版只能看视频拿）。是否给不支持视频的环境一个替代（比如通关 Boss 直接给超武），还是保持原版规则（按钮隐藏）？
5. **整图（park / town，41–80、81–120 部分层）性能**：原版靠 2 级阴影 + 绘制距离分档撑住，233 低端机没测过；如果 M3 实测扛不住，是否接受 233 版降档（比如关邻地块阴影 / 缩短绘制距离）？

## 9.1 爬塔称号（用户 2026-12-13 定，13 个）

接成绩 / 称号墙时加进 `game/records.ts` 的 `TITLE_DEFS`（分类「爬塔」，编号 T01–T13），同步 `docs/records-titles.md` 第 4 节的表（records.test 会逐条核对）。
**M2 已接**（数据走 `Tower.setEnv({ onTitleEvent })` → `Records.onTowerEvent`，记在成绩存档里；口径见 records-titles.md 第 5 节）。
和现有称号同一规矩：不和付费、看视频挂钩（巨锤进阶、超级武器要看视频，所以不设「集齐超武」类）；F05「称号收藏家」、F06「拆楼模拟器本楼」把爬塔称号一起算。

| 编号 | 图标 | 称号 | 解锁条件 | 稀有度 |
|---|---|---|---|---|
| T01 | 🧗 | 初登塔楼 | 通关爬塔第 1 层 | 普通 |
| T02 | 👊 | 首战告捷 | 通关第 10 层（第一个 Boss） | 普通 |
| T03 | 🏘️ | 街区清场 | 通关第 20 层 | 稀有 |
| T04 | 🏗️ | 地块征服者 | 通关第 40 层 | 稀有 |
| T05 | 🌆 | 拆遍全城 | 通关第 80 层 | 史诗 |
| T06 | 🛡️ | 加固克星 | 通关第 100 层 | 史诗 |
| T07 | 👑 | 塔顶之王 | 通关第 120 层 | 传说 |
| T08 | ♾️ | 无尽拆迁 | 无限模式跑完第 1 圈（第 160 层） | 史诗 |
| T09 | 🌀 | 永不停工 | 无限模式跑完第 3 圈（第 240 层） | 传说 |
| T10 | 🏅 | Boss 连斩 | 连续 5 个 Boss 层都一次打过（中间没失败） | 稀有 |
| T11 | ⏱️ | 塔中快手 | 任意一层剩一半以上限时就通关 | 稀有 |
| T12 | 💪 | 技能全满 | 9 项技能全部升满 | 史诗 |
| T13 | 🪙 | 黄金屋常客 | 黄金屋层、极脆层各通关一次 | 稀有（隐藏，提示「塔里有几层不太一样」） |

成绩页另加「爬塔最高层」（无限层显示圈数）。

## 10. 风险

- **原版数值还在变**：`WEAPON_TUNE`（9 把新武器 M4b 四把待标定）、M5tune 第四轮未落地；对拍基线是 2bf27d7，原版再改要重导、重跑对拍（导出器、对拍都按 pin 走，一条命令）。
  → port/sync129 已同步到 1c2e7b6（1.0.29，9 把全量标定、M5tune 定稿）；feat/tower 上之后的 WIP（3f29302 悬空 / 架空 DAG 修复等）进 origin/main 后再同步。
  注意 1c2e7b6 的大招冷却很长（黑洞 73.5 / 空袭 163.5 / 龙卷风 288 / 核爆 960 秒）、跨层保留，整局测试按「W.SkillCooldown × ultCdMul」写，不再写死秒数。
- **和合同线（port/sync127）的冲突点**：
  - `game/wall.ts`：我加了 3 个字段、`applyDamage` 第 11 个参数、`expandPieces` 第 2 个参数、`setTowerHpMul / setTowerSupportLossMul / setTowerFragile / Wall.beginFrame / fragileChain / towerLossTable`（集中在 `applyDamage` 后一段）和 5 处挂钩（构造、`refreshPalette` 裂纹阈值、`fillSlab`、`supportSpread`、外壳块裂纹）。如果合同线整份同步 2bf27d7 的 Wall.lua（同样带这些字段，外加分块 14、分析器、damageSeq），以合同线为准，再把 `tower-wall.test` 跑一遍。
  - `package.json` 只加了一行 `export-tower`；`PLAN.md` 第 4 / 6 节加了条目。
  - Config 数据版本：233 的 `game/data/config.ts` 还是 4b7df89（蓝焰炮没有 `skill` 字段），合同线重导到 2bf27d7 后爬塔里蓝焰炮的大招冷却才对得上；对拍测试里工具定义是测试自己给的，不受影响。
  - `Contract.seqDone`（2bf27d7 新字段）合同线要带上，否则分段起爆层的 ×1.4 奖励永远拿不到（tower.ts 读 `(Contract as any).seqDone`）。
- ~~**超武分帧塌落**依赖 2bf27d7 的 Wall 分析器~~ → M4a 已搬（wall.ts，对拍 2bf27d7）；合同线以后整份同步 Wall.lua 时以合同线为准，再跑 `tower-wall-analyze.test` / `tower-arsenal-m4a.test`。
- M4a 起爬塔里**所有**塌落 / 范围伤害 / 塌落砸击都走分帧队列（和原版一致）：同一栋楼的塌方会分几帧掉（每帧 ≤3000 格），大楼整栋塌的体感比 M3 慢一点、但不卡帧；合同模式不变。
- 原版碎块格子表用 `pairs` 建：`maxCells` 截断在碎块中途时先掉哪几格不定（原版自己也不定），233 按下标从小到大。
- 低端机：整图几十万三角形 + 300–400 个动态特效网格 + 泛光，没实测过。M3 在 Mac 上量过整图层（PLAN §7 末「爬塔 M3」：三档都 60 帧、绘制 270–750 次、三角形 0.3–1.2 百万、
  可拆 ≤10 万格），**真机帧率 / JS 堆（小镇整图约 250–320 MB，GC 前）要主会话在手机上测**；扛不住就按 §9 ⑤ 降档（关整图邻地块代理投影已是原版做法，再缩代理绘制距离 170 → 120 米）。
- ~~武器 glb 还没在 Cocos 里导入过~~ → M2 已导入 titan_hammer 并在运行时读到（§6）；其余 9 把 M4 照办。
- **M5 前半之后**：
  - 81–120 层 lot / park / town 交替，整图重装频繁（一路打到 240 层共 64 次，每次 150–370 ms + 「搬运中…」），低端机上读楼型 + 建 District 的停顿要真机看；Mac 三档 60 帧、JS 堆小镇整图 ≤212 MB（PLAN 7.1 末）。
  - ~~90–120 层的 Boss 武器还拦着「暂未实装」~~ → M4a / M4b 起 9 把都已移植、能解锁。原版 M4b 汇报（docs/爬塔-M4b-汇报.md）实测四把在 2bf27d7（WEAPON_TUNE 1.0）下拆速远超节奏
    （F70 黑洞 2437、F120 核爆 9021 格/秒，tower_sim C2 / C12 FAIL），原版建议下调 WEAPON_TUNE 还没落地：**出包前同步原版最新数值**（§10 第一条）。
- **M4b 之后**：满屏大招（核爆叠放、两个黑洞）期间分帧塌落每帧压在 3000 格内，但塌落块 / 碎渣多时 JS 和绘制次数上去（PLAN 7.1 末「爬塔 M4b」），**低端机要主会话真机测**。
  - 全流程测试的独立公式常数取导出数据（出包前重导也能跑），但公式本身照抄原版测试；原版要是改了 TowerTune 的公式（不只是常数），tower-tune 对拍会先挂，跟着改这里。
  - 原版 e62d4ed 之后 M4 模块短名变了（「空袭标」「风刃枪」），出包前同步数值时 Boss 卡文案会跟着变；全流程测试只核子串「空袭」「风」，两种都过。


## 11. M4b 怎么接这套框架（空袭 / 黑洞 / 核爆 / 龙卷风）

> **已按这里做完（port/tower-m4b，接入点对照 §2.6）**：第 3 条的 PullDebris 已补（debris.ts pullSphere）；第 6 条模型走模块自己的 `W.BuildView`（arsenal-glue buildView 先看 viewSpec、再看 BuildView）；
> _shared.lua 其余部分（特效节点 / 闪白 / 碎屑 / 受影响墙体 / IsPaused）在 `arsenal/shared.ts`，ArsenalShared 也挪到那里（武器模块 import arsenal-frame 会绕回注册表）。

M4a 已经把框架和 5 把单发武器接通，M4b 四把只需要写模块、加几行登记：

1. **模块**：`game/tower/arsenal/<id>.ts` 写 `export function install<名>(W: ArsenalWeapon)`，把 Fire / Skill / Update / HasActive / Release / Clear / SyncStats / AimText / SkillCooldown
   挂到 W 上（数据字段 name / tool / levels / skill / colors / viewFit / poses 已从导出数据来，`SkillCooldown` 现在是 tower-arsenal.ts SKILL_CD_FN 里照抄的阈值，install 里覆盖也行）。
   模块里不 import tower-arsenal.ts（循环引用），共用的从 `./util`（v3 运算、perpAxes、critFactor、ArsenalCtx 类型）、`../arsenal-frame`（ArsenalShared：Boss 60% 配额 acquire / transfer / release、
   finishOrQueueBossSettle / tickTailSettles、parseSettleRet、isPaused）拿。参照 `chain_hammer.ts`（单发）、`cluster_gun.ts`（持续体 + 自己挂的场景节点）、`quake_piler.ts`（延时余震）。
2. **登记**：`game/tower/arsenal/index.ts` 的 ARSENAL_IMPLS 加一行（界面上的「暂未实装」兜底自动去掉：`towerSuperPorted` 读 arsenalPorted）；
   `game/art/tower-weapon-model.ts` WEAPON_GLB 加一行、把 `.cache/weapons-glb/<id>.glb`（`zsh tools/weapons/export-all.sh <id>`）放进 `assets/resources/weapons/`、构建出 .meta。
3. **ctx**（`ArsenalCtx`，game/tower/arsenal/util.ts 有完整类型）：和原版同名同参——`Damage(x, y, z, r, dmg, power, opts)` 返回打碎格数（第二个返回值在 `ctx.lastDamageInfo`），
   opts 支持 maxCells / quota / deferSettle / noScatter / noFalloff / ignoreLoad / loadBearingMul / minLoadCells / maxGroundHeight / onlyLoadBearing / cellDamageFn / bonus / isExplosion / noProps / nx / ny / nz / power01 / valueMul；
   `DamageBox`、`Settle(wallOrList | null, maxCells | { maxCells, quota })` → `[掉了几格, 合计]`、`SettleAll`、`Raycast` / `RaycastAll` / `FindSolidCells`、`BeginQuota(cap)`（持有模块自动记成正在 SafeCall 的那个，出错停用时一并作废）、
   `IsBoss()` / `isBoss` / `MainWall()` / `Walls()`、`Fx.SpawnBurst / SpawnRing / SpawnBeam / SpawnArcChain / SpawnDebrisBurst / ScreenFlash`、`Fx.Root()`（ArsenalFxRoot：往里 add / remove ModelNode，主循环每帧同步成世界模型；
   带自发光的零件用 `fx-root.ts opaqueMatGlow` 或 `mat-spec opaqueGlow + glowChannel`）、`Sfx.Play`、`Shake / KickFov / KickPitch / Hitstop / Slowmo / Toast / Float / Now / RollCrit`、`realDt / held / equipped / owner / boost`。
   **要补的**：`PullDebris(center, radius, strength)` 现在走 `CtxEnv.pullDebris`、主循环没接（233 Debris 没有 PullSphere），黑洞 / 龙卷风要先在 game/debris.ts 加球形吸附、在 arsenal-glue.ts 的 createArsenalCtx 里接上。
4. **大招**：`game.ts fireUltimate` 已经先走 `arsenal.fireSkill`（放成功才上冷却，冷却 = Tower.skillCooldown → TowerWeapons.skillCooldown → W.SkillCooldown / levels.skillCd）；技能键 / 电脑按钮、冷却圈、爬塔冻结都是现成的。
5. **Boss 60%**：大招里 `ArsenalShared.acquireBossQuota(ctx, '<id>', 持有对象)` 拿句柄，Damage / Settle 都带 `quota`，主体结束 `finishOrQueueBossSettle(tail, ctx, q, token, { walls })`、每帧 `tickTailSettles`；
   分帧塌落的碎块会带着配额来源（Collapse quota），落地砸击也扣同一个配额（game-tower-m4a 第 5 节锁了 ≤60%）。
6. **模型**：四把原版不走 BuildMeshView（自建调色板 + Shared.BuildWeaponView / AddGripHand），`viewSpec` 导出为空：在模块里给 `W.viewSpec`（或改 `arsenal-glue.ts buildView` 走模块自己的 BuildView）、glow 通道键 `<id>.glow`；
   每帧呼吸 `arsenal-glue.ts syncGlow` 照 `colors.glow × pulse` 推所有 Body_Glow 通道。核爆闪白用 `ctx.Fx.ScreenFlash`（≈ Shared.TriggerFlash 走 ctx.Fx.ScreenFlash 那一支）。
7. **测试**：照 `tools/tests/tower-arsenal-m4a.test.mjs`：Lua 那边加 `require('Game.Arsenal._shared')` 依赖的桩（Game.Mat / Debris / Sfx / Player）后跑原版模块，两边同剧本逐步比特效 / 伤害 / 塌落；整局照 `game-tower-m4a.test.mjs` 加大招 / 持续体 / Boss 配额。

