# 拆楼模拟器：从砸墙开始 · 233 乐园 H5 版（TS 重写）

> 路线：像《大海捞针》233 版那样，在 Cocos Creator 3.8.8 里用 TypeScript 整个重写（用户 2026-12-11 定）。
> 原版：`../TapTap/maker工程`（TapTap Maker / UrhoX Lua，测试版 1.0.14，git `5a0aa14` 起）。玩法、数值、文案以原版为准，只读。
> **已同步到原版 `4b7df89`**（2026-12-11 夜；对拍基线 `tools/parity/maker-pin.json`，数据版本 `game/data/source.ts`）。
> **已同步到原版 `2bf27d7`（合同模式部分）**（自测 1.0.27，2026-12-13，port/sync127；对拍基线 / 数据都改到 2bf27d7；无限爬塔另一路在做，见第 4 节）。
> **已同步到原版 `1c2e7b6`（1.0.29）**（origin/main = Maker 上的 1.0.29，2026-12-14，port/sync129；合同模式 + 爬塔都跟了；对拍基线 `maker-pin.json` / `tower-pin.json` 都改到 1c2e7b6，见第 4 节）。
> **已同步到原版 `1a36961`（1.0.30）**（origin/main = Maker 上的 1.0.30，2026-12-14，port/sync130；合同模式 + 爬塔；对拍基线 `maker-pin.json` / `tower-pin.json` 都改到 1a36961，见第 4 节）。
> 范围：**80 单全部做完再上线**（用户 2026-12-11 定）+ 新手训练场。
> 工程骨架抄自 `../../大海捞针/233`（Boot / minidom / Ads / Analytics / build 工具链），游戏代码全部重写。

## 0. 已定（用户 2026-12-11）

| 决定 | 答复 |
|---|---|
| 新建还是更新 | 新建（233 账号下没有拆楼作品，`game/list` 查过） |
| 内容范围 | **80 单全部做完再上** + 新手训练场 |
| 变现 | 激励视频（TapTap 版 7 个点位）+ **¥4.9 永久免广告卡，管局内宝箱**：金色军火箱领武器、开箱加倍（铁皮工具箱时长 ×3 / 保险柜金币 ×2）买卡后不看视频直接领；其余点位（超时救援、免费升级、免耗材、开工补给、补差价）照旧看视频。`revenueTypes [1, 2]`，商品 `ad_free_permanent` |
| 排行榜 | 改成本机「成绩 + 称号墙」（同大海捞针 1.0.8）：最高合同、每单最快 / 最赚、通关次数、最近战绩；称号按成绩解锁 |
| 百度统计 | 接（新建站点 `chailou.233leyuan.com`，验证码交给用户输） |
| 社群 / 外链 / 文字输入 / 多语言 | 原版都没有 / 只有中文 |
| 上架素材 | 用 TapTap 发布素材（`../发布素材/TapTap`） |
| 补齐原版 1.0.27 + 质感（2026-12-13） | 原版全部功能样式迁过来（含爬塔），爆炸特效、质感一致；画面**按画质分档用实时光照**（高 / 中实时，低保留烘焙）；**对色以手机真机为准**（`../资料/手机实录-原版/`） |
| 爬塔变现（2026-12-13） | 免广告卡**不覆盖**爬塔 7 个点位（巨锤 / 超武 / 续时 / 免费升级 / Boss 翻倍 / 助推 / 换一批），仍只管局内宝箱；爬塔里的开箱加倍 crate_boost 照现规则有卡直接领 |
| 爬塔不支持激励视频时（2026-12-13） | 按原版规则：巨锤三段、超级武器的看视频按钮和文案隐藏，不给替代 |
| 爬塔成绩（2026-12-13） | 进本机成绩 + 称号墙：加「爬塔最高层」和 13 个爬塔称号（名单用户已确认，见 TOWER-PLAN §9.1） |
| 街边粉碎机挡人框 bug（2026-12-13） | 两边一起修：233 版修；原版 TapTap 工程开独立分支修，下次出包带上 |
| 光晕 / 泛光（2026-12-14） | **只给发光件加光晕**（巨锤、超级武器这类特别亮的 HDR 自发光件，同原版手机端 08_tower_9 所见；爆炸火球和普通物体不泛光）；高 / 中画质开、低画质不开；不做全屏泛光 |

## 1. 原版盘点（2026-12-11）

- 游戏代码 Lua 约 3.15 万行（不含 Dev 测试 / 截图脚本）；资源 13MB：`assets/Data/Synty/*.json`（城市包建筑外壳 + 格子种类，base64 二进制，12MB）、`Textures/Pad`（图标）、`audio`。
- 横屏。第一人称拆楼：格子墙（0.25 米一格）伤害 / 支撑 / 塌落，城市包建筑外壳按碎块掉落。
- TapTap 专有：`sdk:ShowRewardVideoAd`（AdService，7 个点位）、`sdk:LogEvent`（埋点）、`clientCloud` 排行榜（Ranking / RankPanel）、`sdk:VibrateShort`（Prefs）。没有内购、文字输入、社群、外链。
- 原版自带测试：`scripts/Dev/*_test.lua`（38 套 2300+ 条，Maker 无头运行）。

## 2. 架构（TS）

```
assets/scripts/
  Boot.ts              Cocos 组件入口：主循环、输入、存档、广告 / 埋点接线（≈ main.lua）
  World.ts             3D 场景：灯光雾、街道、格子墙分块网格、城市包外壳、碎渣实例化、塌落块、道具、手持工具、特效
  game/                纯逻辑（不 import 'cc'，node 里能测）
    data/*.json|ts     从原版 Lua 导出的数据（tools/export-lua.lua 用 lua 解释器跑原版表）
    wall.ts            ≈ Wall.lua：格子、伤害、射线、支撑求解、取上方、分块网格生成
    synty.ts           ≈ Synty.lua：城市包外壳数据解码、碎块、变体
    buildings.ts gen/  ≈ Buildings.lua、Gen/*.lua：程序生成的楼
    level-site.ts district.ts  ≈ LevelSite / District / Districts：第三至五章大地块、按栋激活
    player.ts tools.ts debris.ts collapse.ts grinder.ts blast.ts sequence.ts props.ts interior.ts street.ts
    contract.ts state.ts run.ts upkeep.ts crates.ts buffs.ts achieve.ts training.ts resume.ts
  ui/DomUi.ts          界面（minidom）：HUD、首页、合同书 / 验收单、工具棚、合同板、暂停、设置、开箱弹窗、金币不够、成绩、成就、训练任务卡
  ui/TouchPadCanvas.ts 手机按键（≈ TouchPad.lua）
  Ads.ts Analytics.ts platform.ts Sfx.ts   平台层
```

原则：
1. **逻辑与原版对拍**：纯逻辑模块（wall / run / contract / crates 掷骰 / gen）用同一输入在原版 Lua（本机 `lua` 解释器 + 桩）和 TS 里各跑一遍，结果逐项比（`tools/parity/`）。
2. **数据不手抄**：配置表、关卡表、物价、合同、工具、材料一律由 `tools/export-lua.lua` 从原版导出。
3. **界面照原版**：布局、颜色、文案照 Theme.lua / Hud.lua；截图和原版逐屏对照。

## 3. 阶段

| 阶段 | 内容 | 状态 |
|---|---|---|
| P0 | 盘点、决定、本计划 | 进行中 |
| P1 | 工程骨架（抄大海捞针 233，删干草代码）、构建链路、原版数据导出 | 进行中 |
| P2 | 格子墙核心 + 渲染：一栋城市包小平房能砸、能塌、碎渣能吸、粉碎机卖钱（性能基线：手机浏览器帧率） | |
| P3 | 第一章 10 单 + 第二章 10 单全部玩法：工具 / 耗材 / 每单一局经济 / 合同书验收单 / 开箱道具 / 金色箱 / 炸药 / 水塔倒塌 / 精准拆除 / 训练场 | |
| P4 | 第三至五章 60 单：生成器、大地块、按栋激活、连廊 / 分段起爆 / 夜班等特殊单 | |
| P5 | 233 平台：激励视频 7 点位、存档（本机）、成绩（按决定）、百度统计、安全区、低内存 | 代码与本地验收完成（port/plat，见第 7 节）；百度站点 ID、appKey / cpId 待填，真机待验 |
| P6 | 对照验收（截图、对拍、全单通关脚本）、打包、预览、提交预览给用户确认 | 打包 / 233 预览 / 界面验收脚本已有（port/plat）；原版画面对照、提交预览未做 |
| P7 | 爬塔「拆遍全城」（原版 1.0.23 起，基线 2bf27d7 → 1c2e7b6）：方案 `docs/port/TOWER-PLAN.md`，按原版 M1 → M5 分阶段 | M0（数据 + 纯逻辑 + Wall 字段 + 方案）完成（port/tower）；M1 骨架完成（port/tower-m1）：首页进塔、1–20 层、整备 / 四张卡 / 顶栏 / 右上方块 / 搬运中、7 个广告位、塔存档 / 钱包、爬塔最高层成绩；**M2 武器与升级完成（port/tower-m2）**：破城巨锤 .glb 模型 / 三段 / 无冷却 / 点按缓冲 / 冲击波 / 震裂区 / 打击特效、TowerFx、Lv1–30 与 9 技能接进手感、三把档位、技能键 / 攻击键倒计时、超武入口和面板、爬塔称号 13 个；**M3 区段与规则完成（port/tower-m3）**：21–40 层大地块、41–80 层整图（同区段不重载、光柱 / 直达下一栋、过图不计时）、Boss 四规则、词缀、黄金屋 / 极脆层、三选一换一批、结构疲软、夜间层；**M5 前半完成（port/tower-m5）**：81–120 层全城加固 + 4 个 Boss、121 层起无限层（循环 81–120、耐久 ×2.5^圈、存档只留两圈）整局打通，T06–T09 按真实楼层、成绩页写圈数，8 个 tower_* 埋点核对，node 全流程测试 1–240 层 + 真拆压测，整图分画质性能；**M4a 超武框架 + 5 把单发超武完成（port/tower-m4a）**：Wall 只读支撑分析器、分帧塌落队列（每帧 3000 格 / 配额来源 / Boss 60%）、ctx 公共接口、出错停用、爬塔塌落改分帧，链锤 / 集束枪 / 链枷 / 轨道炮 / 打桩机能解锁 / 装备 / 试用；**M4b 双模清屏超武完成（port/tower-m4b），M4 完成、9 把超级武器齐了**：黑洞 / 空袭 / 龙卷风 / 核爆（普攻 + 大招、持续体、Lv10 / 20 / 30、Boss 60%、.glb 模型）、碎渣球形吸附、解锁 / 试用 / Boss 卡 / 超武面板 9 把打通；**同步原版 1c2e7b6（1.0.29，port/sync129）**：M3 词缀互斥 / lot 空壳预算、M4a / M4b 大体素尺度缩放 / 地震桩动态锚点 / ctx.HpScale / TargetCellInfo、大招冷却跨层保留 + m:ss、M5tune 数值全部跟上；M5 后半（原版再改时出包前再同步、真机性能、提交预览）待做 |
## 4. 进度记录

- 2026-12-14（port/sdk233，从 master f199188）：**接 233DS SDK**（作品 ONyqyz06eS2biUF614uS / gameId 2748156 建好后；用户 12-14 定「接入 233 SDK」「加排行榜：最高合同榜 + 财富总榜」）：
  · 登录 + 可玩校验（Sdk233.ts）：端内直接 login，端外先 fetchUserInfo('user_info') 再按需出「登录 233 账号」；getPlayStatus / onPlayStatusChange 不可玩时
    Boot 盖 ui/LoginGate（DOM 遮罩）、存中途存档、停帧、静音，恢复后继续；加载期间就登录，加载页挡着时不重复盖。
  · 内购：免广告卡改走 233DS.pay（H5IapClient 的底层 API 换成 Sdk233Session.iapApi()；端外 PAY_NOT_SUPPORTED 当取消）；不再注入独立内购 SDK mta-h5-api.js
    （两套不能同时加载）；IAP_APP_KEY 10000086782 / IAP_CP_ID 112068707。
  · 排行榜（game/ranking.ts ≈ Ranking.lua 总榜）：合同结算交财富榜、达标再交最高合同榜，爬塔刷新最高层交「爬塔最高层」，登录好补交；按名字在平台找榜，
    没建的不交；成绩页标题栏「排行榜」打开平台榜单页。每单最快 / 最赚 160 个榜不接（本机成绩页照旧）。
  · 浏览器工具（截图 / 场景 / preview233）把 sdk.js 换成替身 tools/browser/fake233ds.mjs（端内、马上登录、可玩），不进包。新测试 sdk233。
  · 平台：权限授权开通（只勾基本信息）；排行榜建了「最高合同榜」「财富总榜」「爬塔最高层」（展示 100、不重置、数值、从高到低、最佳成绩），三个都已上线；
    包 af72156e… 用 game/update 提交后，1.0.0 已在后台点「提交我的作品审核」，状态审核中（2026-12-14 20:18）。审核期间不能再 game/update（会 1001）。

- 2026-12-14（port/quality，从 master 0787c91）：**画质档和阴影对齐原版**（用户 12-14「我需要效果一致」）：
  · 低画质 = 高画质的逐像素 PBR 只关阴影（look.ts QUALITY.low.lit = true；原版低 = 关阴影）；不开发光件光晕照旧。
  · 中画质保持 1 级 30 米（和高差 ΔE 0.36，看不出；2 级三角形翻 3 倍），设置页说明改成「中：阴影精度减半，远处不画阴影」。
  · 玻璃投影：chailou.effect 半透明技术加投影 pass；格子墙玻璃槽、塌落块玻璃都投（WallView / CollapseView）。
  · 塌落块全部投影（CollapseView.maxCast 默认不限，以前 24）。
  · 阴影远处淡出：shadowFade uniform（视深 0.8 × 阴影距离起线性淡出，原版 CSM Fade Start 0.8），meshes.ts setRenderMode(lit, shadowDistance)。
  · 贴图墙偏红：排查结论见第 6 节，没改。
  · 工具：perf.mjs 加 --collapse / --collapse-only / --max-cast（第 10 单整栋塌 4 秒逐帧）；lookcal-shots.mjs 加 --atlas-mip（临时换贴图集 mip 过滤）。
  · 校色（`node tools/browser/lookcal-shots.mjs --quality <low|high>` + compare.mjs，基线 = master 0787c91 的构建同时重跑）：
    | 镜头 | 改前 | 改后 |
    |---|---|---|
    | 低画质对手机低画质同机位（06_quality_cmp_3，13 个区域） | 4.94 | **3.36** |
    | 低画质对手机镜头（01 / 03 / 05 / 07，39 个区域） | 6.41 | **4.24** |
    | 高画质（73 个区域；06 高 / 中两张不变 2.80 / 3.32） | 3.49 | 3.21（全是 06 低那张） |
  · 性能（`node tools/browser/run.mjs tools/browser/scenarios/perf.mjs --gpu --size 844x390@3 --quality <画质> [--collapse-only --max-cast N]`，Mac + ANGLE Metal）：
    | 场景 | 改前 | 改后 |
    |---|---|---|
    | 低：第 1 单 / #80 / #77 绘制 · 每帧 + gl.finish 中位 / 95% | 25 · 0.6/0.8、198 · 1.2/1.5、206 · 1.0/1.1 ms | 27 · 0.6/0.8、198 · 1.0/1.2、203 · 1.0/1.1 ms |
    | 高：同上 | 92 · 0.9/1.1、561 · 1.7/2.0、504 · 1.6/1.8 ms | 98 · 1.0/1.3、600 · 1.9/2.4、511 · 1.6/1.8 ms |
    | 高：第 10 单整栋塌（起爆后 4 秒，塌落块峰值 110） | 前 24 块投影：绘制峰值 1119 · 3.6/4.5 ms | 全投：1311 · 3.6/4.8 ms（前 48 块：1182 · 3.5/4.6） |
    Mac 上逐像素低画质测不出代价；低端安卓的片元开销、整栋塌全投影要真机看，不行再按 maxCast 限。
- 2026-12-14（port/metalenv2，从 master 0787c91）：**高 / 中画质的环境高光改成对原版环境图的拟合**（光滑金属的反光对上原版；低画质逐顶点那条没动，port/quality 在改）。
  · 先把原版运行时 shader 解出来了：`shadercache_metal.pak`（UZSD：索引 + 64 KB zstd 字典 + 6180 块 zstd 帧）里 PBRLitSolid 的 Metal 源码。环境高光是
    R = 2·sat(N·V)·N − V，**选级 mip = 6 r (1.7 − 0.7 r)**（Unity perceptualRoughnessToMipmapLevel；以前估的 6 r / 9 r / 12 r 都不对），RGBM × 6 × 环境强度，
    再 × 1/(a²+1) × Fresnel；包里只有 `DaySpecularHDR_QualityLow`（64²、7 级）。按这个公式拿原版图推算手机 19 个金属区域 ΔE 2.91（再乘 0.8，同 PLAN 第 6 节手机量的那个系数；
    不乘 3.44–3.53；加粗糙度重映射 GlobalRoughnessParam 更差）。立方体相对 SH 另转 Env Cube Follow Angle（63.97°）、z 镜像都试过，都更差（转 0° 最好）。
  · 模型（chailou.effect `envSpec`、look.ts `envSpecEval` / `ENV_SPEC`，tools/lookcal/envspec-model.mjs 同一个公式，测试 render-envspec 对拍）：
    天 / 地按仰角分布，地平线色按方位变（天 2 阶、地 1 阶傅里叶）、地平线过渡宽度 / 位置 / 糊的级趋同色按 mip 查 7 级表，再加 6 个球面高斯亮区（按 mip 卷积展宽）。
    原版图**不进包**，只进 30 个 vec4 里的拟合参数（构建产物里查过没有环境贴图）。
  · 拟合（tools/lookcal/envspec-fit.mjs）：误差算在屏幕色里（× 0.72 × F0 × 曝光 → ACES → sRGB，F0 取 0.8 / 0.15），球面 1200 个方向 × mip 0.5–6，
    再加游戏里金属实际反射到的方向（08 巨锤暗钢 / 金色、03 羊角锤 8 个朝向的反射图，按各自粗糙度选级）权重 ×2；目标始终是原版图，不是手机截图。屏幕色均方根 0.030（改前的 SH + 1 瓣 + 地面项在 mip 1.5 是 0.10）。
  · 对手机（同一台机器、改前 = master 0787c91 的构建、改后 = 本分支构建，高画质，tools/lookcal/compare.mjs）：

    | 区域 | 改前 | 改后 |
    |---|---|---|
    | 03 羊角锤 8 个朝向 镀铬 + 黑钢（16 个区域平均） | 4.10 | 3.82 |
    | 08 巨锤（tower_1 / tower_9 共 12 个区域平均） | 6.31 | 5.18 |
    | 墙 / 路 / 屋顶 / 天 / 粉碎机等 62 个区域平均（01 / 02 / 05 / 06 / 07） | 3.25 | 3.15 |
    | 08_tower_1 暗钢 正面 / 侧面 / 下沿 | 4.47 / 5.24 / 1.29 | 1.49 / 3.92 / 1.77 |
    | 08_tower_1 金色竖条 / 金色下颚 | 5.09 / 8.10 | 7.40 / 5.09 |
    | 08_tower_9 暗钢 正面 / 侧面 / 下沿 | 10.74 / 1.44 / 6.13 | 7.98 / 2.67 / 1.74 |
    | 03 镀铬 000° / 045° / 090° / 135° / 180° / 225° / 270° / 315° | 6.6 / 5.1 / 1.7 / 4.6 / 5.1 / 1.4 / 13.2 / 2.7 | 2.1 / 6.9 / 11.0 / 1.9 / 0.7 / 2.1 / 7.5 / 7.6 |
    | 03 黑钢 000° / 045° / 090° / 135° / 180° / 225° / 270° / 315° | 1.0 / 4.2 / 2.8 / 1.8 / 5.8 / 2.2 / 6.0 / 1.5 | 2.6 / 0.4 / 2.8 / 5.7 / 3.0 / 2.6 / 2.8 / 1.4 |

    变差的几处：镀铬 090°（1.7 → 11.0）是原版图本身推算就 11.1（手机这张最亮 10% 是 240 的白，原版图那个方向只有 ~215，疑似机位 / 框的问题，以前对上是巧合）；
    金色竖条 5.1 → 7.4（原版图推算 6.8，同样以前是巧合）；镀铬 045° / 315°、黑钢 135° 是拟合和原版图还差的地方（原版图推算 5.0 / 1.8 / 3.7）。
    粗糙面：左邻棕墙 2.21 → 2.62、光墙上部 14.0 → 14.5，别的墙 / 屋顶都略好（深色屋顶 1.69 → 1.19、左侧深色楼 3.28 → 2.03）。
  · 08_tower_9 右端白板外那圈光晕、金色竖条亮边外的光晕仍没有（那是金属反光进全屏泛光，第 6 节「金属反射的亮区不进光晕」，233 不做全屏泛光）。
  · 新测试 render-envspec；低画质（逐顶点）仍是 SH + envLobe + envGround，切画质时光滑金属的反光会变（以前高低是同一套近似）。

- 2026-12-14（port/parity，从 master d2c4886）：**逐项对拍原版 1.0.30 的细节差异**（三路只读审计：爬塔、合同 / 界面、画面 / 音效），修了：
  · 爬塔：脉冲双束 / 穿透走 recordCellsUsed + queueTowerSettle、主击中记格数；工具栏槽名用 barLabel（空袭标）；增益卡标题字号、通关卡广告条排版。
  · 合同：contract_timeout 只在超时救援 / 结算超时报；Esc 不关验收单 / 超时救援；补差价「知道了」只在打开时买得起才买；买到提示在换工具之后（Flow.onBarBought / onShopBought）；
    回合同板复位、切商店页清焦点、弹窗时藏技能键、每日箱埋点、账本 10 行、worldToScreen 近平面下限；「连续」按住模式。新测试 game-parity-contract。
  · 音效音高：Sfx 照 SoundPlayer 变速（opts.pitch × (1 ± pitchJitter)，夹 0.25–4，声部时长 ÷ 速率）；Cocos AudioSource 没有速率接口，给网页播放器原型 _startSourceNode 打补丁设
    AudioBufferSourceNode.playbackRate（依赖构建 mangleProperties: false；DOM 播放器设 audio.playbackRate）。
  · 巨锤顿帧夹 0.03–0.06；爬塔跳过倒料 / 粉碎机处理，粉碎机藏起停空转声，旁边黄线单独一组跟着藏（新测试 game-tower-street）。
  · 玻璃格子墙粗糙度 0.1（slotStyleMaterial ≈ Wall.lua slotStyle；碎渣 / 塌落块仍 Mat.Alpha 的 1；新测试 mat-style）。
  · 233 带 ¥4.9 免广告卡（用户 2026-12-14 定）：publish.json revenueTypes [1, 2]；入口仍要作品建好后填 Iap.ts 的 appKey / cpId 才出（port/sdk233 已填、改走 233DS）。
  · game-tower-m2「换层清 TowerFx」改成换层那一刻查（爬塔不跑粉碎机后随机数序列变了，换层后接着落下的那一锤照常拉拖尾，原版换层也不打断挥锤）。
  · 轨道炮落空 / 收尾的 cutter_loop：原版 Sfx.Play 当一次性播一遍（1 秒），233 以前遇到循环声名字直接不播，现在照播。
  没修（有意）：合同道具缺模型时的碎片兜底、设置页版本号（233 自己的版本号）；金属环境高光多瓣拟合待用户定（见第 6 节；port/metalenv2 已做，见本节第一条）。

- 2026-12-14（port/sync130，从 master 0a2cfb6）：**同步到原版 `1a36961`（origin/main = Maker 1.0.30），合同模式 + 爬塔**（原版 1c2e7b6..1a36961：10 个代码文件，其余是 Dev 测试 / 探针 / 设计报告）。
  逐文件处理：
  · Data/TowerTune.lua（9b803ae / 5552bc6）：数值重导——慢楼型限时倍率按 cs^0.5 收回（cooling / highrise / hotel3 → 1.00、supertall 3.30 → 1.15、assembly 2.0 → 1.35、
    assembly_elite 4.1 → 2.2、新增 link2 1.25）、集束枪 dmgMul 0.45 → 0.40；tower-tune 404 层对拍一致（TuneHash 2fe3b19a58a0c550）。合同数据除 source 外没变。
  · Wall.lua（4d66ad1 / 3f29302）：towerMode 标记，**爬塔大格子血量 cs^0.5**（合同仍 cs²）。原版其余改动（LOSS_BY_CS「按需懒查」、fallbackMat）修的是原版自己的
    进程级缓存命中旧材质（hall 屋顶 span = 80 拿到 brick 衰减）——233 本来就没照搬那个缓存（第 6 节），按调色板逐材质现算，结果和原版新行为一致，不用改。
  · District.lua（3f29302 / 5197fbd）：架空 / 悬空 DAG——hostAt 只挂地面或更低的楼；爬塔冻结宿主记 frozenAttachMeta；开局锚点按完好蓝图锁定；
    onActivate 唤醒脱挂 / 带破损的楼自动排进塔塌落队列（main.lua 第 4583 行）。roof-float / level-site-tower 对拍照旧一致。
  · main.lua + Arsenal/cluster_gun.lua + railgun.lua（f04a5db / 6aeb039）：爬塔大体素（0.5 / 1 米格）的半径与贯穿保底——towerVoxelScale / radialVoxelCell 接金币工具、
    火箭（破甲 ×min(2.8, cs)、Lv20 子爆偏移 / 特效半径）、蓝焰（半径 ×、伤害 ×min(2.4, …)）、脉冲（第二束偏移 min(1.2, 0.42cs)、贯穿长度 / 半径）、巨锤冲击波 /
    震裂区特效半径；集束枪装弹 0.90 秒、每帧最多 6 颗、粘弹重力下落重附；轨道炮俯射地坪偏折、空庭院跳过、横切站位预规划；syncTowerFloorEquip
    切层 / 同图换层统一同步装备、复位连发与触摸输入（TouchPad.ResetInput）。
  · Hud.lua + Tower.lua + TowerPanel.lua（ac0ffdf / 1a36961）：**进层提示遇弹窗延后**——main/hud-state.ts 照搬 syncToastForModal / toastPending / toastDeferActive /
    toastFromModal：弹窗开着时，不是弹窗里发的提示条收起；爬塔进层提示（deferOnModal）把剩下的时长挂起、弹窗都关了再补出；爬塔四张卡开着提示条整个压掉
    （≈ RegisterToastBlocker(TowerCards.IsOpen)）；Tower.startFloor / exit / onStop、整备「开始第 N 层」「回首页」先 ClearToast（挂起的一起丢）。
    233 的「搬运中…」遮罩挂着时提示条计时跟界面一起停。新测试 tools/tests/game-tower-toast.test.mjs 照原版 tower_m2_test.lua 第 120–128 秒逐条核。
  · 测试：game-tower-m2 的脉冲强化直调跟上 towerPulseEvo 新参数（原始半径、格子倍数）。
- 2026-12-14（port/sync129，从 master 14a6264）：**同步到原版 `1c2e7b6`（origin/main = Maker 1.0.29），合同模式 + 爬塔**（原版这段 2bf27d7..1c2e7b6 共 16 个代码提交 + 4 个 Maker 同步提交）。
  对拍基线 maker-pin / tower-pin 都改到 1c2e7b6；数据从快照导（`MAKER_REV=1c2e7b6 lua tools/export-lua.lua .cache/maker-1c2e7b6 …`——`npm run export-lua` 读的是原版**工作区**，那边在 feat/tower 上还有没进 origin/main 的 WIP，不能用；
  `npm run export-tower 1c2e7b6` 本来就走快照）：合同数据表除 source 外一个字节没变（这段没改 Config / Levels / RunTune / Income / Synty），爬塔只有 tower-tune 变了（tower-floors / buffs / weapons / arsenal 没变）。
  16 个代码提交逐个处理（「跟了」的都有对拍或整局测试锁住）：

  | 原版提交 | 内容 | 233 |
  |---|---|---|
  | a2db6be | M5tune C13 / 脉冲钻手感（TowerTune 数值、tower_sim） | 跟了：数值重导（二） |
  | 4f66ffd | 修房顶悬空（Wall.lua resolveAnchors、Dev/roof_float_test）——**合同模式也受影响** | 跟了（一）：wall.ts solveSupport / 只读分析器都改；新对拍 roof-float |
  | 5217c69 | 街边粉碎机挡人框（Grinder.Visible、leaveLevel） | 233 已有（port/grinder，两边一起修那次就是这个提交），逐行核对一致 |
  | 61db908 | M5tune 方案 2（TowerTune、链枷 / 打桩机截断修复） | 跟了：数值（二）+ 截断（四） |
  | bb0cc2b | M5tune 核弹普攻间隔 / 基础限时下限（TowerTune） | 跟了：数值重导（二） |
  | 7956a10 | M4a ctx.HpScale（链枷 / 打桩机截断按耐久缩放） | 跟了（四） |
  | f17ae6f | M5tune tower_sim 拆分（只有 pipeline / docs） | 不用跟（原版离线模拟器） |
  | f0f143e | M4b 大招冷却跨层保留、长冷却 m:ss / X 分 Y 秒（main / Hud / TouchPad / TowerPanel）——**合同模式的冷却也不再被清** | 跟了（六） |
  | 05830d0 | M5tune 只回调 ad_plasma 一行（TowerTune） | 跟了：数值重导（二） |
  | 7c2611f | F101–120 实机节奏探针（Dev/tower_pace_probe.lua + 汇报） | 不用跟（原版调试脚本） |
  | e2deba7 | M3 加固 / 限时词缀互斥（TowerTune）、词缀表导出（Dev 脚本）、lot 空壳预算（District） | 跟了：互斥（二）、District（三）；导出脚本不用跟 |
  | be5710d | M5tune tower_sim 接词缀表（只有 pipeline / docs） | 不用跟 |
  | e8fc2ac | M4a 大体素武器尺度缩放、地震桩架空 / 抽底动态锚点（TowerArsenal.TargetCellInfo、5 把模块、damageWallSelective groundBandHeight） | 跟了（四） |
  | 7c765dc | M5tune 慢楼型限时倍率、真词缀限时（TowerTune） | 跟了（二） |
  | ea83b40 | M4b 复用 TargetCellInfo（_shared GridRadius、4 把模块） | 跟了（五） |
  | 0601053 | M5tune 1.0.29 兜底 assembly / supertall / hotel3 限时倍率（TowerTune） | 跟了：数值重导（二） |
  | 3dccb26 / 35c3875 / 60b8cef / 1c2e7b6 | Maker 同步（.project/project.json 版本号 1.0.28 → 1.0.29、两个 Dev 测试的 .meta） | 不用跟 |

  逐项：
  · 数据 / 房顶悬空（一，bfd80af）：wall.ts 加 resolveAnchors（≈ 原版 1c2e7b6 Wall.lua 第 1164–1263 行）：开局钉住的悬空格不在种子里给满值，支撑传播完再补——只保住和真有支撑的格子
    连着的那一片钉子（钉子之间互相挨着不算有支撑），开局就孤立的小块（kind 2）看 2 格内有没有真有支撑的（不是钉子的）格子；真求解顺手删掉已经没了的钉子，只读分析器不删。
    solveSupport 和 beginAnalyzeSupport / stepAnalyzeSupport 都改。**合同模式也变了**：以前一片钉子互相撑着，底下拆空了整片屋顶 / 雨棚挂在半空，现在整片掉下来。
    新对拍 roof-float（≈ 原版 Dev/roof_float_test.lua）：街道 20 单 + 大地块第 21–80 单出现的楼（按原版同一个键去重）共 589 栋，开局稳一下后拆掉底下 1.5 米、反复求支撑，
    逐栋和原版比钉住格数 / 孤立小块 / 开局掉落 / 拆掉 / 掉落 / 轮数 / 剩余 / 剩余钉子 / 剩余高度——589 栋全一致、0 格悬空、完好时 0 格掉落（有钉子的 352 栋共钉住 39798 格；
    改前的 wall.ts 第 2 栋就对不上）。wall.test 那栋 Apartments 变体（钉住 52）塌落 7171 → 7200 格（单次最多 4609 → 4613），是原版改了、跟着变；tower-wall-analyze 加一栋开局有钉子的 syn_bungalow。
  · 爬塔数值（二，0e82874）：tower-tune.ts 跟上 M5tune 的公式——预期拆速按 10 层一段乘 EXP_RATE_SEG_SCALE（没有单独系数的 ≤30 层 MID 0.78、≤90 层 HIGH 1.22、之后 LATE 1.11）、
    限时乘慢楼型倍率 ARCH_TIME_MUL（cooling 1.55 / highrise 1.30 / hotel3 1.10 / assembly 2.0 / assembly_elite 4.1 / supertall 3.3）和超大地块 BIG_SITE_TIME_MUL（主格 ≥18.4 万 ×1.33，仍受 560 秒封顶）、
    升级价按 costAnchorFloor（破城巨锤按第 5 层算）、e2deba7「钢筋加固」与「限时抢工」同层互斥、TuneHash 加 tl 段；tower-tune 对拍 404 层全部公式一致（TuneHash 42f09a775d128010）。
  · lot 空壳预算（三，d57a583）：District 爬塔模式（21 层起，大地块也算，2bf27d7 只在整图）拆空的楼冻结记 emptyDone 不再复建；腾预算 / 超预算 / 每帧先冻结已经拆空的活楼
    （findDeadActiveVictim，0.25 秒没动过）；0.5 秒退避只在预算真不够、又没有空壳可冻时生效。原版冻结前 RebuildDirty，233 的 World.freezeWall 本来就先画脏块。合同模式不进这些分支。
    level-site-tower 加第 22 / 34 层大地块 lot 剧本（预算收紧到 4.5 万、拆空几栋）逐步对拍；改前的 district.ts 连整图那段都对不上（原版每帧冻空壳）。
  · 超武 M4a（四，deb68c9）：ctx.HpScale（Site.main / 大地块本层地块里格数最多的激活主楼 hpMul × towerHpMul，爬塔兜底 Tower.HpMul，arsenal-glue 接）；链枷三个截断上限、
    打桩机 cellCap 按 HpScale 和半径缩放；TowerArsenal.targetCellInfo（实现放 arsenal/util.ts）；链锤 / 集束枪 / 链枷 / 轨道炮按目标楼格径（0.5 / 1 米格）放大半径和步长；
    打桩机 lowestSolidBaseY / findQuakeAnchor（地面、底层抽空后的残留、hotel3 那种 14 米架空塔楼都找得到震波基准高度，余震重新找）+ damage.ts groundBandHeight / clampToGroundBand。
    tower-arsenal-m4a 原剧本照旧逐步一致，新加一组四栋楼（0.5 米格老房子、1 米格小屋、架空 14 米的商店、它底下一栋地面小屋）5 把 58–103 步逐步一致（HpScale 1 / 10.4 / 3.4、
    震波高度 14.9 / 0.9 / 抽空后 5.4–7.9）；main.lua 片段改成按标记定位（tower-arsenal-frame 同）。game-tower-m4a 加大地块 ctx.HpScale 断言。
  · 超武 M4b（五，00501eb）：_shared TargetCellInfo / GridRadius，Shared.Damage 默认按目标格径放宽半径（exactRadius / gridScaled 跳过）；空袭架空楼立面从 oy + 1.4 起分排、
    黑洞 / 核爆 / 龙卷风半径按格径放宽、大体素剥蚀 ≤600 / 龙卷风每批 ≤850 格、核爆切片带这一帧剩余预算 maxCells、龙卷风站地上瞄架空楼从楼底起转。
    tower-arsenal-m4b 原剧本照旧逐步一致，新加四栋楼剧本 4 把 185–233 步逐步一致（空袭在架空楼上的航弹落点 ≥15.4 米、龙卷风从 14 米起）。
  · 大招冷却跨层保留（六，f55c1fa）：ars_.clear(true)（进塔 / 换层 / 同图换层——原版 onSwitchFloor 新加的 / 接单 / 自由拆 / 开合同板 / 退塔）不再清大招冷却：爬塔和合同的冷却
    本次启动里一直保留、按真实时间走，只有爬塔里暂停菜单开着或正在看视频时冻结（整备 / 卡片 / 过图 / 首页照走；2bf27d7 是 Tower.IsCooldownPaused 时全冻）。
    一分钟以上：电脑技能按钮「⚡ 冷却 m:ss」、手机技能键 m:ss（字号 0.44）、再按提示「冷却中 m:ss」（≤10 字）、整备武器行「X 分 Y 秒 CD」并乘三选一「极速装填」、说明里没有「N 秒 CD」时末尾补一句。
    arsenal-frame 那份冷却副本（M0 照抄、游戏里不用）跟着改；game-tower-m2 / m4b 锁住整备照走、暂停冻结、换层 / 退塔保留、m:ss 提示。
  · 没跟：原版调试口 GameDebug.ResetUltCd(clearAll)、TouchPad.Debug.skillText（233 调试口没有对应）；pipeline / docs / Dev 探针脚本。
  · 数字变化（npm test 66/66，见第 7 节「同步 1c2e7b6 复验」）都是原版改了：M5tune 的 COIN_PER_CELL 0.082 → 0.122、CLEAR_BONUS 0.0697 → 0.0427、WEAPON_TUNE、REGION_BUMP / RAMP、限时；
    大招冷却 × ultCdMul（蓝焰 7.6 → 16、黑洞 / 空袭 / 龙卷风 / 核爆 1 → 12.25 / 18.17 / 24 / 32）。
  · 渲染：原版这段没有改渲染（没有 Mat / 着色器 / TowerFx / 灯光改动；超武特效只是半径 / 位置参数跟着格径变，走现有 drawFx）；District.Freeze 的 RebuildDirty 233 本来就在 freezeWall 里做。
    没碰 render/*、chailou*.effect、post.ts、look.ts、game/art/*。

- 2026-12-14（port/glowbloom，从 master 972638c，中途合了 master 14a6264：爬塔 M4b、flex gap 兼容修复、m4a 测试修复）：**只给发光件加光晕**（第 0 节用户 12-14 定：
  巨锤 / 超级武器这类 HDR 自发光件带光晕，爆炸火球和普通物体不泛光；高 / 中开、低不开；不做全屏泛光）。参照 `资料/手机实录-原版/adb/08_tower_1 / 4 / 5 / 9`。
  · 做法（一，bc124a2；二，5e5cf0d）：发光件另画一张亮部图——chailou.effect 技术 3 / 4 多一个 phase `chailou-glow` 的 pass（入口 glow），按原版 BloomHDR Legacy 在 shader 里用真的 HDR 算
    亮部 HDR × max(L-1, 0)/L（以前全屏泛光是从 8 位颜色反推 HDR，发光件几乎不过阈值）；手持模型的别的零件只写深度（挡住锤身后的发光件）、a 记出屏亮度；
    然后原版四级模糊（2× 降采样、±0.643 纹素 4 点相加），最后 screen 混合画回屏幕，系数按底下亮度算到「亮度 d 的地方 = 原版 ACES(场景 + 泛光 × 权重)」（look.ts glowScreen）。
    前向照旧直接上屏（不离屏、画布抗锯齿照旧）。**画面里没有亮着的发光件就整段跳过**（合同模式全程、街边拿羊角锤：不多一个 pass、不多一次绘制）。
    进光晕的：带自发光通道的材质（mat-spec opaqueGlow：破城巨锤 glow_gold、9 把超级武器的 glow 槽、超武挂的不透明 Mat.Glow）、原版合成后够亮的半透明 Mat.Glow（matGlowBloom：
    只有 Lv30 震裂区圆盘）；火球 / 金箱光柱 / 信标 / 气泡 / 光墙不进，M4b 四把的特效全是 NoTextureAdd 叠加、不进。缓冲常驻（PERSISTENT：默认 MANAGED 每帧重建要 0.8 ms）。
  · **上一个 Agent 留下没提交的改动**（缓冲一律 RGBA8、去掉半浮点）**没有采用，已还原**：它注释里说「8 位一级只差 0.001 HDR，远小于屏幕上一级」，算下来在暗钢（40–70 级）上
    一级缓冲 = 0.3 / 255 HDR ≈ 1–1.5 个屏幕色阶，光晕尾巴在暗钢上截成一圈台阶（截图里看得到方块边）。查下来以前的「半浮点优先」其实一直没生效：Cocos 3.8.8 的 WebGL2 设备
    只在有 OES_texture_half_float_linear 时给半浮点标线性过滤，这个扩展 WebGL2 不暴露 → getFormatFeatures 永远说不行、一直退回 RGBA8（上一个 Agent 的标定截图都是 RGBA8）。
    现在 WebGL2 直接看 EXT_color_buffer_float / EXT_color_buffer_half_float，WebGL1 照 Cocos 的标记（post.ts halfFloatTargets），都没有才 RGBA8（GLOW.halfFloat = false 可强制，测降级用）。
  · **扩散改成按屏幕物理像素**（三，本次）：手机截图边缘是 1 像素硬台阶（原版按原生 2400×1080 渲染，没缩放），泛光 1/4 屏起 = 第 0 级一个纹素 4 个物理像素；233 画布最多 1.5 倍设备像素，
    3 倍屏上画布只有屏幕一半，以前按画布 1/4 起 = 1/8 屏，光晕比手机宽一倍、近处弱。现在第 0 级 = 物理宽 / GLOW.levelPx（4），3 倍屏上就是发光件图本身（1/2 画布）：
    不另开一张、直接往它的 rgb 上累加（混合方式保住 a），少一个 pass、少一张缓冲（1 + 3 + 3 + 1 = 8 个 pass）。Cocos 的 screen.windowSize 按封顶 2 的像素比算，用画布 CSS 宽 × devicePixelRatio。
    对照（tools/lookcal/glowcal.mjs 第一部分：08_tower_9 两处亮源外的剖面逐行找亮边往外量，换成 HDR 增量、按离亮边 8 像素归一化，和一维模拟的核比；r = 离亮边像素）：

    | r（像素） | 1 | 4 | 8 | 16 | 24 | 32 | 40 | 48 | 60 | 80 | 对两处手机 RMS |
    |---|---|---|---|---|---|---|---|---|---|---|---|
    | 手机 金色竖条亮边 → 暗钢（屏幕级差） | +93 | +70 | +49 | +29 | +20 | +14 | +9 | +7 | +4 | +1 | |
    | 手机 右端白板 → 天空（屏幕级差） | +9.0 | +6.8 | +4.6 | +3.0 | +1.8 | +1.0 | +0.3 | +0.2 | +0.1 | 0 | |
    | 手机 金色竖条亮边（HDR 增量归一） | 2.44 | 1.59 | 1 | 0.54 | 0.35 | 0.23 | 0.16 | 0.11 | 0.07 | 0.02 | |
    | 手机 右端白板（HDR 增量归一） | 2.17 | 1.55 | 1 | 0.63 | 0.38 | 0.19 | 0.06 | 0.04 | 0.01 | 0 | |
    | 233 现在 = 原版核（第 0 级 1/4 屏，亮线 10 / 40 像素） | 2.68 / 2.11 | 1.45 / 1.46 | 1 | 0.60 / 0.60 | 0.31 / 0.38 | 0.13 / 0.23 | 0.08 / 0.13 | 0.04 / 0.07 | 0.01 / 0.01 | 0 | 0.11–0.18 / 0.09–0.16 |
    | 233 以前（第 0 级 1/4 画布 = 1/8 屏） | 1.50 / 1.70 | 1.21 / 1.13 | 1 | 0.64 / 0.76 | 0.34 / 0.55 | 0.21 / 0.40 | 0.15 / 0.31 | 0.11 / 0.24 | 0.06 / 0.16 | 0.03 / 0.11 | 0.29–0.38 / 0.27–0.34 |

    同一构建 A/B（--levelpx 8 = 以前的核）：开 − 停光晕亮 1 级以上的像素，glow ×4.2 仰视 90558 → 44866、巨锤待机 23162 → 15725，近处最亮 +93 → +98 / +24 → +30。
    ×4.2 时窗口上方暗钢 +10 级、28 像素降到 +1、36 像素归零（以前 +23 → 40 像素还有 +6，外缘是 RGBA8 的台阶）。
    **说明**：手机上最显眼的两圈（右端白板外的天空 +9 → 约 50 像素回到天色、金色竖条亮边外的暗钢 136 → 42 级约 80 像素，还有 08_tower_5 挥下时手柄金环的月牙亮边）
    **亮源是金属反射环境图亮区，不是发光件**：白板是冷白 (241, 244, 245)（发光件是暖黄），月牙只亮一边；titan_hammer.glb 的 Body_Glow（glow_gold）只在锤头 y 0.82–1.06，
    手柄上没有；233 那几个面在这些机位反射不到亮区（环境图近似，port/fxcolor 的事），所以这两圈的**形状**拿来量核，强度没法对。用户定的范围是自发光件，
    手持模型金属高光进光晕的开关 GLOW.weaponMetal 留着、默认关（开了 08_tower_9 亮 1 级以上的像素 11627 → 16030，多出来的是锤头边上零星的高光，
    右端白板 / 金色竖条亮边那两圈仍然没有：233 那几个面在这个机位本来就不过阈值）。
  · 强度（glowcal 第二部分，每张按锤头对齐后取「开 − 同一帧停光晕」，手机取发光件旁 − 同块暗钢远处）：08_tower_1 右侧发光条下 6 / 9 像素、08_tower_9 菱形左下暗钢块，
    手机 +11.8 / +7.9 / +3.4 级；233（pulse 1.1）gain 0.25 → 11.4 / 8.8 / 2.4、**0.3 → 13.2 / 10.1 / 3.0**、0.2 → 9.1 / 6.9 / 2.0。手机呼吸相位不知道（0.85–1.35），
    待机时亮部 (L-1)/L 对它很敏感（同一 gain 下 p0.85 和 1.35 差 5–6 倍）；按 1.1 留 **gain 0.3**（等效权重 0.075，和上一个 Agent 定的一样）。手机那两张要是在 1.35 附近，gain 应在 0.15–0.2。
  · 蓄力 ×4.2（08_tower_4 / 5）：蓄力时锤头在画面外，08_tower_4 看不到发光件、也没有光晕——233 蓄满那张发光件不在视锥里，整段跳过，和手机一致；08_tower_5 手柄金环的光晕是金属反射（见上）。
    ×4.2 的发光件光晕只能在仰视姿态强制看（glow42）：亮部系数 ≈ 0.75，对相位、HDR 小误差都不敏感，光晕从窗口溢到整块面板（见对比图）。
  · ΔE（CIE76，手机 vs 233；`node tools/lookcal/compare.mjs --shots .cache/glowbloom/shots/<列> --only 08`；改前 = 光晕前的构建 972638c，渲染和 master 一样）：

    | 区域 | 手机 | 改前（高） | 233 高 | 233 中 | 233 低 |
    |---|---|---|---|---|---|
    | 08_tower_1 发光条下暗钢（光晕） | 68,69,66 | 60,68,75 · 7.2 | 72,77,78 · **4.5** | 73,78,78 · **4.4** | 50,57,61 · 7.7 |
    | 08_tower_9 菱形左下暗钢块（光晕） | 63,63,59 | 65,75,86 · 11.1 | 64,73,82 · **9.6** | 65,74,83 · **9.8** | 43,43,38 · 9.2 |
    | 08_tower_1 发光菱形 / 08_tower_9 发光菱形 | 234,228,168 / 242,236,186 | 5.9 / 13.2 | 5.7 / 13.2 | 5.7 / 13.4 | 6.6 / 14.3 |
    | 08 暗钢正面 / 侧面 / 下沿、金色竖条 / 下颚（两张共 8 个） | | | 和改前完全一样 | 和改前完全一样 | |
    | lookcal 01–07 + 06 三档共 78 个区域（天、雾楼、马路、墙、屋顶、光墙、粉尘、金属） | | 平均 3.425 | 平均 3.421 | | |
    | 蓄满砸中 / 轻点冲击环（对原版公式逐像素参照，同一冻结帧开 / 停光晕） | | | 5.78 / 3.85（停光晕同样 5.78 / 3.85） | | |

    lookcal 那 78 个区域只有 03 手里羊角锤的 7 个区域差了 ±0.5（待机晃动的相位，两次构建截的不是同一帧），合同模式没有发光件、光晕整段跳过，01 整张只差 53 个像素（界面）。
    冲击环那两帧开 / 停光晕只差锤头那一小圈（轻点那帧界面提示动画一直在变，扣掉以后两者都是 3.85）。11 起爆火球：合同模式没有发光件，光晕不跑；火球的半透明 Mat.Glow 不进（render-merge 测试）。
  · 新武器：9 把超级武器（含 M4b 黑洞 / 空袭 / 龙卷风 / 核爆）的 glow 槽都走 opaqueGlow + glowChannel，合批成自发光通道那份，ModelView 自动登记成发光件（render-merge 新测试逐把建模型验证；
    核爆弹待机那张开 − 停光晕：glow 槽周围亮 1 级以上约 3 万像素、最多 +21 级；链锤 1.7 万像素、+19 级）。
  · WebGL1：`run.mjs --webgl1`（关掉 WebGL2，Cocos 报 16405「不支持 WebGL2」后退回 WebGL1）高画质能跑，带半浮点扩展走 RGBA16F，光晕和 WebGL2 一样（开 − 停光晕亮 1 级以上 45375 / 44866 像素）；
    强制 RGBA8（`--rgba8`）中画质也正常（RGBA8 和半浮点亮 1 级以上的像素 44606 / 44866，第 0 级不再另开一张以后截断不明显）。没有半浮点扩展的老设备走 RGBA8，没有退成不开的情况。
  · 性能见 7.1 节末尾（port/glowbloom）。工具：glowbloom-shots（--levelpx / --rgba8 / --gain、状态行打印格式和各级尺寸）、glowcal（线扩散 + 按锤头对齐的强度）、sheet --set glowbloom（加超武三行）、
    perf-glow、fxcolor-shots（同一帧开 / 停光晕）。对比图 `.cache/glowbloom/cmp_all.png`、逐行 `cmp_*.png`、局部放大 `cmpzoom_*.png`（原版手机 | 233 高 | 233 中 | 233 低 | 改前）。

- 2026-12-14（port/tower-m4b，从 master 56ecd3f）：**爬塔 M4b：4 把双模清屏超级武器（空袭 / 黑洞 / 核爆 / 龙卷风），M4 完成、9 把超级武器齐了**（TOWER-PLAN §8 M4b 行；原版 2bf27d7；
  接入点对照 TOWER-PLAN §2.6）。逐项：
  · 碎渣球形吸附（一，167a62e）：game/debris.ts 加原版 2bf27d7 Debris.PullSphere（第 541–591 行）和 Update 里球形吸附的碎块（飞向漩涡中心、0.65 米算到、爬塔里直接折现）/ 碎屑（0.55 米消失、寿命续 1.2 秒），
    放回池子时清字段（原版 release）。新对拍 debris-pullsphere：合同模式 + 爬塔折现两段 35 步 9 次摘要逐步一致；合同模式不调，collapse / debris 对拍照旧。
  · 四把纯逻辑（二，ed8d901）：game/tower/arsenal/black_hole / airstrike / tornado / nuke.ts 照原版 Arsenal/<id>.lua 逐行移植（普攻 Fire + 大招 Skill、持续体 Update / HasActive、Lv10 / 20 / 30、
    Boss 60% 配额与收尾塌方、W.SkillCooldown、自建调色板 W.BuildView），装进注册表（ARSENAL_IMPLS）；arsenal/shared.ts ≈ _shared.lua（ArsenalShared 从 arsenal-frame 挪过来——武器模块 import arsenal-frame 会绕回注册表；
    新加 ResolveCtx / Damage / Settle / Raycast / PullDebris 适配、受影响墙体、保护楼判定、碎屑粉尘、核爆闪白计时、IsPaused、特效节点、叠加材质，场景 / 平台走 setM4bEnv 注入）；
    arsenal/fx-scene.ts：武器自己挂的特效节点树（照 Urho Node）→ 每帧世界坐标 FxInst。新对拍 tower-arsenal-m4b：原版真墙 + ars_ / ctx + 真 _shared.lua + 真武器模块整条链，
    4 把 181–234 步 + 龙卷风遇保留楼 50 步逐步一致（音效 / 震屏 / 顿帧 / 慢动作 / 闪白 / 每次 Damage / 喷碎渣 / 碎屑粉尘全部参数 / 吸渣 / 分帧塌落批次 + 配额来源 / 剩余格 / 每帧格数 / 队列 /
    武器统计 / 特效节点的名字、模型、颜色、启用、世界位置 / 四元数 / 缩放）。
  · 接主循环（三，9343dbb）：arsenal-glue.ts 接 ctx.PullDebris（原版 main.lua 第 2494–2514 行）、setM4bEnv（特效节点树、IsPaused 读的爬塔状态）、特效节点每帧接在 TowerFx 后面重新交 drawFx('towerfx')
    （不另开层、不动渲染层 / look.ts / chailou.effect / post.ts）、模型走 W.BuildView；WEAPON_GLB 加四行；tower-glue 去掉「暂未实装」兜底（超武面板 / Boss 卡 / 失败卡与整备试用）。game.ts 没加挂钩。
  · 模型（四，964cb8b）：四把 .glb（tools/weapons 从原版 .blend 导出，逐三角形和 Data/WeaponMeshes 完全一致）+ Cocos 构建生成的 .meta（gltf 导入：Body / Body_Glow / 各槽材质 / 预制体）。
  · 整局测试（五，c0078c0）：新 game-tower-m4b（见第 7 节末「爬塔 M4b」）；game-tower-m4a 跟着改（M4b 四把不再拦）；全流程 game-tower-fullrun 照原样跑通（按注册表判断，Boss 解锁 12 把、拦下 0 把）。
  · 验收（六 cb40001、文档七 08fb0c0）：截图脚本 tower-m4b-shots、perf-arsenal --set m4b、masks 加超武面板拉到底 + 手上核爆弹的 HUD、ads（--ad none）加 M4b 视频解锁三分支 / 不支持视频；tower-m5-shots 第 90 层那张改名「解锁后」。验收见第 7 节末「爬塔 M4b」。
  · 没做（留给后面）：同步原版最新 WEAPON_TUNE（原版 M4b 汇报建议下调四把、还没落地，出包前 export-tower）；真机帧率 / 发热（满屏大招）。
- 2026-12-14（port/tower-m4a，从 master 703cb1f）：**爬塔 M4a：超级武器框架 + 5 把单发超武**（TOWER-PLAN §8 M4a 行；原版 2bf27d7；接入点对照 TOWER-PLAN §2.5，M4b 怎么接 §11）。逐项：
  · Wall 支撑分析器（一，1c5b69c）：wall.ts 加原版 BeginAnalyzeSupport / StepAnalyzeSupport / AnalyzeSupport / DetachCells（只读传播 + excluded 表 + 碎块预演最多两轮，工作量记法照抄）和 damageSeq
    （ApplyDamage 打碎了东西 / DestroyBox +1）。新对拍 tower-wall-analyze：oldhouse / factory / 外壳碎块楼各 1545 步（预算 1 / 120 / 800 / 整层 0.6 倍 / 不限，分析做到一半再打墙，危楼 1.8 / 2.6，
    按批 37 / 64 / 200 / 512 抠格）逐步一致；分析结果 = SolveSupport。合同模式不调这些，wall.test 照旧。
  · 框架纯逻辑（二，3a4c0a2）：game/tower/arsenal/settle.ts（≈ main.lua ars_ 队列第 1062–2040 行：sliced / deferred 3 帧 / hitSeq 按「墙 × 配额来源」/ settledDmgSeq / impactFeedback，
    flushSlicedSettle 每帧 3000 格 + 分析工作量 max(调用上限 × 3, 6000) + 6 / 18 毫秒时间预算、8³ 块分批 detachCells + Collapse.spawn 带配额），damage.ts（damageWallSelective / ctx.Damage / DamageBox / Raycast /
    RaycastAll / FindSolidCells，luaSort 复现 table.sort），ctx.ts（ensureCtx 同名同参，Lua 多返回值见第 6 节），5 个武器模块 chain_hammer / cluster_gun / flail / railgun / quake_piler（install 到注册表的模块对象，
    数据照旧从导出数据来），fx-root.ts（≈ TowerFx.Root：武器自己挂的场景节点）。新对拍 tower-arsenal-m4a：原版那边真 Wall.lua + 抠出来的 main.lua ars_ / damageWallSelective / ensureCtx + 真 Arsenal/<id>.lua，
    233 这边 wall.ts + settle / damage / ctx + 注册表里的模块，同剧本（站位 / 朝向 / Lv1–30 / boost / 蓄力 / 收回 / 帧推进）逐步比特效全部参数、音效、震屏 / 顿帧、飘字、每次 Damage 打碎格数、喷碎渣、
    分帧塌落批次（含配额来源）、塌落飘字、剩余实心格、每帧用格数、队列长度：5 把 56–156 步 + 配额剧本 37 步全一致。
  · 接主循环（三，26ff360）：main/arsenal-glue.ts（makeCtx、出手 / 挥动 / 收回 / 大招的超武分支、持续体 Update / HasActive（通关卡背面接着跑）、爬塔 settleStructure / 范围爆破 / 塌落砸击 / 连续工具统一进分帧队列、
    出手塌落提示推迟到真掉下来、ars_.clear、准星 AimText、超武 .glb 懒加载 + 占位模型 + glow 每帧 colors.glow × 呼吸、ArsenalFxRoot 世界模型）；game.ts 只加一行一行的挂钩（构造、onImpact / onSwing / fireUltimate /
    settleStructure / applyRadialDemolish / 出手塌落 / onChunkImpact / 每帧 / clearTowerSkillCds / viewModel / 准星 / 调试口）。tools.ts：超武 W.poses / W.viewFit、按住型 hold → holding → return_strike、CancelAction /
    onRelease（tools 对拍加超武 7 段 1401 帧逐帧一致）。collapse.ts：块带配额来源、onImpact 第 6 个参数（合同模式不给）。界面：towerSuperPorted 读 arsenalPorted，超武面板「视频解锁」/「装备」、Boss 卡「解锁<短名>」、
    失败卡 / 整备「试用」对这 5 把打通（M4b 四把照旧拦下「暂未实装」）。新整局测试 game-tower-m4a；game-tower-m2 / m3 跟着改（见第 6 节）。
  · 构建 / 验收（四 / 五，8f92c49 / 635dd90）：5 个 .glb 进 assets/resources/weapons，Cocos 3.8.8 gltf 导入（Body / Body_Glow 网格、各槽材质、预制体），运行时 render/weapon-mesh.ts 照 M2 读；触控出手键显示武器动词
    （原版 TouchPad status_.verb：甩链 / 连射 / 甩锤 / 蓄炮 / 砸地）；截图脚本 tower-m4a-shots、性能场景 scenarios/perf-arsenal。验收见第 7 节末「爬塔 M4a」。
  · 没做（留给后面）：M4b 四把（双模普攻 + 大招、球形吸碎渣 ctx.PullDebris 要先给 game/debris.ts 加 PullSphere）；settleStructure 的 12 毫秒期限（233 同步算完，第 6 节）；Collapse 爬塔版建块预算（第 6 节）。
- 2026-12-13（port/tower-m5，从 master 5bea07f）：**爬塔 M5 前半：81–120 层（全城加固 + 4 个 Boss）、121 层起无限层、全流程收尾**（TOWER-PLAN §8 M5 行；原版 2bf27d7 / 1ffe03b）。
  原版 1ffe03b 的逻辑（clearedRegionKey / worldSegment_ / FloorMeta 无限元数据 / Hardness ×2.5^圈 / PruneEndless / 「已开启无限加固！」/ 90–120 层 Boss 解锁）是 2bf27d7 的祖先，
  M0 移植 Tower / TowerTune / TowerSave / TowerCards 时已带上、M3 接整图时已按 opts.clearedKey 读拆平记录，所以这一轮主要是在主循环里整局打通、补测试和验收（接入点对照见 TOWER-PLAN §2.4）：
  · 全流程测试（一 476b437、二 bc8224e）：新 game-tower-fullrun（≈ 原版 Dev/tower_fullrun_test + tower_m5floors_test）——新档从首页逐层打到第 240 层（主线 + 无限 3 圈），
    每层走真按钮（通关卡 / 三选一 / 巨锤引导 / 直达下一栋）；金币按原版测试的独立公式逐层核算（含第 2 层真拆碎渣、切层结清在路上的碎块、整备扣款、Boss×2）；整图换图 / 换区段重装、
    同区段同图不重载（共装 64 次）、cleared 键 park / reinforce_ / endless_<圈>_ 各管各；第 81 / 121 / 161 / 201 层实测格子血量 = 独立 H(N)、圈数倍率 2.5 / 6.25 / 15.625；
    第 77 / 166 层连败疲软打 88 折；续时（无填充不扣次数）/ 狂暴助推 / 换一批 / 满 4 槽替换；Boss 解锁（已移植的看视频解锁，M4 的拦下）；5 次退塔 + 杀进程、第 57 层切后台再关页面、
    合同干到一半进塔再关页面，重开逐字段核对；无限存档只留两圈；T06–T09 在第 100 / 120 / 160 / 240 层解锁；8 个 tower_* 埋点的时机和字段；81–120 真拆压测（≈ 原版 F3）。
    测试工具顺带修了「杀进程重开」把默认存档写回盘（第 6 节）。
  · 成绩页「爬塔最高层 · 无限第 k 圈」改由逻辑层给（records.ts towerLoopOf → views.ts → ui/records.ts，界面不再自己照抄圈长）。原版顶栏 / 卡片不写圈数，照搬（第 6 节）。
  · 验收脚本（三 477ac88）：tower-m5-shots、perf-tower --set m5、masks 加第 90 / 120 / 130 层通关卡和无限层 HUD、scenarios/analytics 加爬塔（8 个事件 + /tower/* 页面）。
  · 顺带修（四 83195db、五 63145ff）：「搬运中…」遮罩的金边面板 M1 起一直画成顶上一整条，改回屏幕正中；遮罩挂着时按住开场提示条，收了再显示（对 m5_08 查出来，第 6 节）。
  · 没改：tower.ts / tower-save.ts / tower-tune.ts / tower-cards.ts 逻辑（M0 已对拍，全流程没查出问题）；render/*、chailou.effect、game/art/*、world-api（另一路在改自发光颜色）。
    代码改动只有 records.ts（towerLoopOf）/ views.ts / ui/view.ts / ui/records.ts（成绩页圈数）、ui/tower.ts（遮罩居中）、ui/DomUi.ts（遮罩时按住提示条）和 game.ts / tower-glue.ts 的注释。
  · 没做（留给后面）：9 把超级武器（M4；90–120 层 Boss 卡「解锁」照旧拦下「暂未实装」）、出包前同步原版最新爬塔数值（主会话打包前 `npm run export-tower <最新>`）、真机性能 / 百度后台实看。

- 2026-12-13（port/tower-m3，从 master 570b58a）：**爬塔 M3 区段与规则（21–80 层）**（TOWER-PLAN §8 M3 行；原版 2bf27d7）。逐项（接入点对照见 TOWER-PLAN §2.3）：
  · District / LevelSite（一，ba49a08）：District 爬塔模式（towerMode：0.5 秒腾预算退避、代理不投影 + 170 米、卸载放楼型缓存；towerWholeWorld：拆空的楼 emptyDone、
    腾预算 / 超预算多几档兜底；wakePlot 本层主楼按格数插队、freezeOutside、resetSlotsWhere、plotSlots / measurePlot），普通合同不带开关、行为不变；
    LevelSite 整图 levelSiteLoadTowerWorld（整张厂区 / 小镇没拆平的地块都进 District、树铺满全图、本层叠加单独一份）、levelSiteSwitchTowerPlot、PlotInfo、拆平底坪、
    指路光柱（art/tower-beacon.ts）。新对拍 level-site-tower：厂区（第 47 层）+ 小镇（第 61 层）整图清单 / 换层 / 光柱 / District 爬塔模式 34 步逐步对原版 2bf27d7 一致
    （WakePlot 的 table.sort 用 lua-compat luaSort 复现）。
  · 主循环（二，4086e3a）：onLoadFloor 大地块 / 整图分支、onSwitchFloor 同图换层（只复原本块拆过的楼）、CanSwitchPlot / onPlotCleared / 过图回调接进 Tower.init；
    District.onActivate 爬塔段（本层墙按层系数，整图里别的地块不折现、保留楼只保本层）、过图途中只伤得到本层的楼、打中本层就结束过图、保留楼误伤只算本层；
    爬塔出生点大地块分支（朝本层最大的主楼）；右上「直达下一栋」（Hud hud_tower_next）；浏览器里大地块 / 整图开打前先读整块地 / 整张图的楼型（搬运中…）。
    性能：world-api 只加两个可选方法 setRenderDistance / setWallRender（NullWorld 记一笔），渲染层新文件 render/render-dist.ts 按距离开关渲染器（代理 170、道具 68、冻结外观 165 / 195 米），
    WallView 加投影开关；没动 look.ts / chailou.effect / post.ts。
  · 测试（三，5c93594）：新整局 game-tower-m3——三个区段各 3 层实打（21 / 26 / 30、41 / 42 / 43、61 / 62 / 70）、整图同区段不重载、过图不计时 / 3 秒出直达 / 过图炸不到别的地块、
    Boss 四规则（precision 扣钱不折现、topple 倒进黄区 ×1.4 / 倒偏 ×0.7、sequence seqDone ×1.4 / 没按 ×0.7、blast 炸药免费）、词缀互斥（21–80 全部层）+ 7 种效果逐个装层核对、
    黄金屋 / 极脆层、三选一换一批、连败 2 次结构疲软 + 重开只复原本块、夜间层切换 / 恢复、同时可拆 ≤10 万、合同记录 / 统计 / 成绩 / 地块拆平零污染、提示 ≤10 字。
    顺带修了 M1 移植时的碎渣折现 `incomeMul || 1`（原版 Lua `or` 不把 0 当假：保留楼 / 整图别的地块不折现，见第 6 节）。
  · 验收脚本（四，949428c）：tower-m3-shots（三个区段开局 / 搬运中 / 光柱 / 直达下一栋 / Boss 卡 / 三选一 / 极脆 / 黄金屋 / 夜间层）、scenarios/perf-tower（整图层分画质性能 + 强制 GC 后 JS 堆 + 回街边查泄漏）、
    masks 加整图通关卡 / 三选一 / 直达下一栋；Boss 卡「解锁」、失败卡 / 整备战前助推「试用」指向 M4 未移植的超级武器时拦下提示「暂未实装」。
  · 整图省内存（五，ef312d5）：量出来整图层冻结的楼每栋约 3.5 MB（233 的冻结外观是带余量的动态网格），加 District.leanFreeze（233 版，只在整图开）：没拆过的楼退回代理、
    拆空的不留外观，第 77 层 JS 堆 287 → 205 MB；NullWorld.wallRender 改 WeakMap（测试桩拖住了扔掉的墙）。验收结果见第 7 节末「爬塔 M3」。
  · 没做（留给后面）：81–120 层和无限层（M5；整图换区段的键 reinforce_ / endless_ 已在 Tower 里，主循环这一套直接复用）、9 把超级武器和分帧塌落队列（M4：爬塔里塌落砸击 / 范围伤害
    仍照合同同步结算，原版走 ars_ 每帧 3000 格预算）、爬塔阴影级联 2 级 46 米（渲染线，233 高画质本来 2 级 42 米）、整图树 / 远景的绘制距离（静态合批，见第 6 节）。

- 2026-12-14（port/fxcolor，从 master 570b58a）：**巨锤 / 爬塔特效对色**（M2 汇报里要渲染配合的 4 条；参照 `资料/手机实录-原版/adb/08_tower_*`、录像 `08_tower_第1层_巨锤蓄力两锤.mp4`，电脑预览 `资料/巨锤手感-截图/` 只作次要参照）。
  · 自发光色（一）：shader 加材质级 uniform `emisColor`（chailou.effect，受光 / 发光的顶点都加上，共享材质恒 0）；逻辑层 `opaqueGlow(glowChannel(key, rgb, mult), 底色…)`（game/art/mat-spec.ts，
    ≈ 原版 PBRNoTexture + 每帧改 MatEmissiveColor），渲染层给每路通道单独一个材质（render/meshes.ts getMaterial 第 4 个参数），ModelView.update 每帧把 rgb × mult 推进 uniform。
    破城巨锤 glow_gold 改成 `hammerGlowMat()`：底色 (1.0, 0.84, 0.26)、F0 按原版运行时 shader 取 MatSpecColor 最大分量 0.25、金属 0.05、粗糙 0.32，
    自发光 = (1.0, 0.76, 0.16) × pulse（原版 Tools.lua 第 1670 行，逐通道一致、不量化；原来是「底色 × 倍数」(1.0, 0.84, 0.26) × pulse、8/255 一级换网格，最多缓存几十份 glow 网格）。
    顶点格式不变，绘制次数不变（Body_Glow 本来就单独一个渲染器）。Mat.Glow 的偏暖形状用 `glowWarm(r, g, b)` 给通道的 rgb。
    **M4 超级武器的用法**（原版 TowerArsenal.BuildMeshView / Arsenal/*.lua 的 glow 槽）：
    `const ch = glowChannel('<武器 id>.glow', spec.glowRgb, spec.glowMult)`、`pal[spec.glowSlot] = opaqueGlow(ch, …glowRgb, 0.32, 0.05, max(glowRgb) × 0.25)`（≈ Tools.MakeGlowMat；
    MakeOpaqueGlow 的是粗糙 0.30、MatSpecColor 0.2），每帧 `setGlowPulse(ch, W.colors.glow, pulse)`（≈ arsenalGlows_ 那段：蓄力 1.2 + 3.2·蓄力 / 按住 1.5 + 0.4·sin(10t) / 1.05 + 0.25·sin(6t)），
    节点照常 updateModel；一把武器有几个 glow 材质就建几路通道。cluster_gun / flail 兜底的 `Mat.Glow(r, g, b, 1.55)` 当不透明自发光：`opaqueGlow(glowChannel(k, glowWarm(r, g, b)), r, g, b, 1, 0, 0)`。
    flattenModel / FxMerger 不分通道（摊平的静态模型、特效里目前没有 glow 槽）。
  · 叠加特效（二）：原版 = T(T⁻¹(背景) + Σ颜色)（T = ×0.75 → ACES → sRGB），对背景是凸的；硬件混合对背景只能是线性的。混合因子换成 ONE_MINUS_DST_COLOR / ONE_MINUS_SRC_ALPHA：
    out = src(1 - dst) + dst(1 - a)，src = ACES(颜色)^addPow、a = addDim × max(src)（addDim 0 = 原来的 screen）。新工具在同一冻结帧上截「叠加藏掉 / 叠加按线性 HDR 直接相加」，
    按原版公式出逐像素参照（tools/lookcal/addref.mjs，扣掉界面 / 闪屏层），扫 addPow 0.5–0.9 × addDim 0–0.05 定 **0.6 / 0.03**（look.ts BLEND）：
    蓄满砸中 90 / 150 / 300 / 380 毫秒四帧平均 ΔE 7.4 → 6.8、轻点 40 / 120 毫秒 7.2 → 5.7；亮背景上改善最多（蓄满 150 毫秒 5.2 → 3.5）。只有砸中后 90 毫秒、几十层叠在一起接近纯白那一帧
    原来的 screen 更好（5.6 → 6.0）：a > 0 时叠多少层最亮只到 1/(1 + 0.03) ≈ 97%。
    原来「偏黄偏亮」一大半是 M2 截图时还没合 port/lookcal（曝光 1.0、泛光开、addPow 0.75）；合了以后同一帧对原版公式，原来的近似在中亮背景上一层亮 10–16 级、偏黄，现在冲击环是奶白 / 淡金色。
    光墙、粉尘、火球是半透明不走叠加，逐区域对色没有变（下表）。
  · 泛光（三）：各档仍默认关（look.ts QUALITY.*.bloom，开关和 post.ts 换算都在）。截图确认关了以后 glow ×4.2 的发光菱形边上没有外溢（`.cache/fxcolor/shots/after-high/glow42.png`，
    手动开泛光的对照 `glow42_bloom.png`：菱形和金条边上 24 像素内亮 +10 级）。**但手机上巨锤发光处其实有一圈外溢**：08_tower_9（仰视）右端发光处外的天空从 (216, 221, 223) 往外 50 像素才回到天色 (205, 213, 218)，
    金色发光条旁边的暗钢从 136 级渐变到 42 级、宽约 80 像素（原版泛光阈值 1.0：发光件的 HDR 远超阈值，火球、白车只是刚过阈值，所以 port/lookcal 在那些地方看不出来）；
    08_tower_1 里外溢只有 1–2 级（呼吸相位不同）。233 开了泛光也比手机弱得多（泛光是从 8 位颜色反推 HDR，发光条 233 只到 (225, 220, 133)、手机是 (242, 241, 214)，几乎不过阈值）。
    要不要追这圈外溢请用户定（要的话不是简单打开开关，得让发光件的 HDR 能进泛光：浮点缓冲或单独的发光遮罩）。
  · 暗钢（四）：查过调色板（dark_steel (0.14, 0.16, 0.20) 粗糙 0.36 金属 0.86，照原版）、F0 算法（原版运行时 shader：0.08 × MatSpecColor 最大分量，一致）、粗糙度 / mip 选级，
    原因在**环境反射拟合**：用浏览器 WebGL 解出原版环境图 `DaySpecularHDR_QualityLow`（KTX 1.1 / ASTC 6×6 / RGBM × 6，tools/lookcal/envmap/，数据只放 .cache 不进仓库；
    朝向用 Daytime SH 的余弦卷积验证：恒等变换，均方根误差 0.05），地平线以下是暗的暖褐色（仰角 -30° 一圈平均 ≈ (0.32, 0.26, 0.14)、正下 (0.13, 0.10, 0.04)），
    SH 外推（尤其二阶 ×4）在那里是偏蓝的亮灰（-30° ≈ (0.33, 0.37, 0.37)）。巨锤正面 / 侧面反射的是地平线附近、下沿反射的是地面。
    233 的反射方向截出来（World.fxDebug('refl')）按原版环境图逐像素推算（tools/lookcal/envfit.mjs），推算值和手机对得上（巨锤三块暗钢 ΔE 3.0 / 3.1 / 4.7），233 原来是 4.6 / 6.1 / 7.2。
    修法：环境高光加地面项（chailou.effect groundMix、look.ts envGround）：反射方向从 y = 0.4 × 粗糙度往下 0.8 宽按 smoothstep 混成 (0.25, 0.19, 0.085)，参数对原版环境图 -90°–40° 拟合；
    粗糙 0.45 以上逐渐减弱、0.75 以上不加（原版环境图很糊的那几级地平线以下是中灰；不加这一条时 01 红墙 / 棕墙的 G、B 会低 4–6 级）；低画质顶点里按法线同样处理（light.ts lowLinear 同步）。
  · 工具（tools/browser/fxcolor-shots.mjs、tools/lookcal/addref.mjs / envfit.mjs / envmap/、compare 加 08 巨锤 / 11 火球区域、`sheet.mjs --set fxcolor`、lookcal-shots `--refl`、perf `--tower`）；
    World.fxDebug('raw' | 'old' | 'refl' | 'off') 只给校色工具用（叠加线性相加 / 换回改前近似 / 输出反射方向）。
  · 结果（ΔE CIE76，手机 vs 233；`node tools/lookcal/compare.mjs --shots …`；巨锤镜头 08_tower_9 的手机朝向不知道，233 用 yaw 0 / pitch -55，只作参考）：

    | 区域 | 手机 | 改前（高） | port/fxcolor（高） | 改前（低） | port/fxcolor（低） |
    |---|---|---|---|---|---|
    | 08 巨锤暗钢正面 | 55,58,60 | 55,63,71 · 4.6 | 54,63,70 · 4.5 | 49,56,63 · 3.6 | 46,53,58 · 3.5 |
    | 08 巨锤暗钢侧面 | 42,47,51 | 47,56,66 · 6.1 | 46,54,64 · 5.2 | 45,53,61 · 3.9 | 42,49,55 · 1.9 |
    | 08 巨锤暗钢下沿 | 32,29,21 | 42,43,39 · 7.2 | 29,27,19 · 1.3 | 40,42,40 · 7.6 | 31,29,23 · 1.4 |
    | 08 巨锤金色竖条 | 186,159,59 | 181,164,61 · 5.1 | 181,164,61 · 5.1 | 167,148,49 · 6.0 | 166,145,47 · 6.3 |
    | 08 巨锤金色下颚 | 178,139,36 | 182,162,55 · 11.8 | 172,149,45 · 8.1 | 167,148,48 · 9.9 | 163,140,42 · 8.2 |
    | 08 巨锤发光菱形 | 234,228,168 | 236,232,179 · 3.9 | 236,230,159 · 5.6 | 236,232,179 · 3.9 | 236,230,158 · 6.1 |
    | 08（仰视）暗钢正面 / 侧面 / 下沿 | 44,44,39 / 33,30,21 / 53,61,69 | 9.5 / 4.7 / 1.6 | 7.3 / 1.8 / 5.2 | 3.7 / 4.0 / 8.5 | 5.0 / 1.7 / 18.9 |
    | 03 羊角锤黑钢（8 个朝向平均） | | 4.93 | 3.24 | 7.37 | 6.73 |
    | 03 羊角锤镀铬面（8 个朝向平均，最亮 10%） | | 4.96 | 5.09 | 10.16 | 10.16 |
    | 05 粉碎机黄色正面 | 212,163,61 | 4.6 | 5.2 | 5.4 | 5.5 |
    | 01 拆除区光墙上部 / 下部亮带（01 + 06 共 4 张平均） | | 11.3 / 11.1 | 11.3 / 11.1（不变） | 15.7 / 11.1 | 15.7 / 11.1（不变） |
    | 其余 61 个区域（天、雾楼、马路、人行道、墙、屋顶，含 06 三档画质） | | | 全部不变 | | 全部不变 |
    | 11 起爆火球（框内平均，场景不同只比火球；半透明不走改动） | 227,217,199 | 225,209,128 | 224,208,128 | 221,206,126 | 222,209,136 |
    | 02 粉尘盖在红墙上的变亮（手机 +48/+62/+54；对不上帧，每次挑的帧不同） | | +50/+64/+55 | +46/+62/+56 | +41/+64/+58 | （挑到了背景不同的帧） |
    | lookcal 01–07 共 39 个区域平均（不含 06 三档、11 火球） | | 3.49 | 3.19 | 6.52 | 6.39 |
    | 蓄满砸中冲击环（对原版公式逐像素参照，砸中后 90 / 150 / 300 / 380 毫秒 4 帧） | | 7.35 | 6.77 | | |
    | 轻点砸中（对原版公式逐像素参照，40 / 120 毫秒 2 帧） | | 7.16 | 5.70 | | |

    发光菱形 B 通道从 +11 变成 -9：原来的 +11 是自发光色错成「底色 × 倍数」（蓝多了 0.1 × pulse）凑出来的，现在按原版 (1.0, 0.76, 0.16)；剩下的差别跟呼吸相位（手机不知道）和手机上的泛光外溢有关。
    镀铬锤面 270° 11.5 → 13.3、000° 5.8 → 6.1、090° 2.2 → 2.5（045° 6.3 → 5.1，其余不变）：最亮的那些像素有一部分原来反射的是 SH 外推出来的亮地面（原版环境图里那里是暗的），
    现在地面对了，露出 233 天空那半边本来就偏暗（port/lookcal 记过「180° / 270° 比手机暗 13–35 级」）。羊角锤黑钢 8 个朝向里 5 个变好（090° 8.7 → 2.9、135° 9.6 → 2.1、000° 5.9 → 1.0、315° 3.6 → 1.5、225° 3.7 → 2.3），
    180° 1.4 → 6.0、045° 2.0 → 4.3、270° 4.5 → 6.0 变差（背着光晕那一侧地平线原版偏暖、朝光晕那一侧偏亮，只按高度分不出来）。粉碎机黄漆（中等粗糙）略变暗。
    仰视那张手机朝向推不准（菱形在手机上是朝天的颜色），低画质「下沿」变暗是按法线取环境的老近似（正对天的面在手机上反射天空），只作参考。
  · 对比图：`.cache/fxcolor/cmp_all.png` 和逐行的 `cmp_*.png`（「原版手机 | 233 高 | 233 低 | 改前（高）」：巨锤待机、仰视、蓄满、glow ×4.2、蓄满砸中冲击环、轻点、火球、光墙、粉尘、羊角锤 90° / 135°）、
    `.cache/fxcolor/addref_charged_hit.png` / `addref_tap_hit.png`（原版公式参照 | 现在 | 改前 | 背景；低画质在 `.cache/fxcolor/addref-low/`）。
  · 性能见 7.1 节末尾（port/fxcolor）：绘制次数、三角形、显存不变，每帧 + gl.finish 在误差内。

- 2026-12-13（port/tower-m2，从 master 4da3435）：**爬塔 M2 武器与升级 + 爬塔称号**（TOWER-PLAN §8 M2 行、§9.1；原版 2bf27d7）。逐项（接入点对照见 TOWER-PLAN §2.2）：
  · 爬塔称号（db1f2fd）：T01–T13 进 TITLE_DEFS（分类「爬塔」），数据经 `Tower.setEnv({ onTitleEvent })` 记进成绩存档；F05 / F06 算上；records-titles.md 第 3 / 4 / 5 节同步（共 72 个）。
  · TowerFx（一，72e283a）：TowerFx.lua 整个移植成 game/art/tower-fx.ts（公共 Burst / Ring / Beam / ArcChain / DebrisBurst + 巨锤拖尾 / 命中 / 冲击波 / 震裂区 / 子爆 / 电弧），drawFx('towerfx') 真叠加，逐帧对拍原版。
  · 手持工具与巨锤模型（二，49016d5）：tools.ts 爬塔规则（每把武器单独冷却、ToolCdMul、暂停冻结、0.45 秒点按缓冲、爬塔武器呼吸 / 切枪 / 抖动、巨锤 glow pulse），对拍原版 Tools.lua 1100 帧；
    破城巨锤 titan_hammer.glb 第一次在 Cocos 里导入（resources/weapons），运行时读网格、照原版调色板 + 双手手套建模型，glow 走 HDR 自发光（按 a_mat.z 量化换网格）。
  · 主循环（三，1eb8ba4）：巨锤一锤（打击特效、每 3 锤冲击波、蓄满必出、Lv10 / 20 / 30）、火箭 / 脉冲 / 蓝焰爬塔档位、大招按武器分开冷却（爬塔冻结）、applyRadialDemolish 带 tool（防爆 / 承重）、
    攻击键冷却倒计时（触控出手键）、TowerFx 接线、全屏闪光；同步 2bf27d7 时合同模式漏掉的火箭 / 奇点炮半径 × 范围加成一并补上。
  · 超武入口和面板（四，f23bc89）：右上紫色呼吸光「超武」方块、整备底栏「超武」、超武两页（超级武器 / 巨锤进阶）；不支持视频时看视频按钮和字样隐藏；masks / tower-shots / ui-preview 加上。
  · 测试：新整局测试 game-tower-m2（模型、三段、无冷却、点按缓冲、冲击波 / 震裂区、升级价和 9 技能效果对拍 TowerTune、三把档位、技能键冷却、free_up / overdrive 看完 / 关闭 / 失败）、tower-fx、tower-titles，
    tools 加爬塔模式对拍；npm test 56/56。验收见第 7 节末「爬塔 M2」。
  · 没做（留给后面）：21 层起大地块 / 整图（M3）、9 把超级武器本身（模型 glb、Fire / Skill / 持续体、分帧塌落队列，M4；列表里先显示状态，解锁 / 装备兜底拦下）、
    超级武器的按住型动作（hold / holding / return_strike）和 AnimateView（M4）、巨锤 glow 逐通道自发光色（要校色那一路的 shader 支持，见第 6 节）。

- 2026-12-13（port/tower-m1，从 master 47b5ba9）：**爬塔 M1 骨架**（TOWER-PLAN §8 M1 行；原版 2bf27d7）。逐项：
  · 规则层（一）：game/ads.ts 并进原版 TOWER_PLACEMENTS 7 个点位（tower: true，豁免合同新手保护，免广告卡不管——用户 12-13 定；State.adKeys 带上）；
    Ads.ts / Analytics.ts 点位白名单 + TowerGrowth 8 个事件 → 百度 tower 分类；State.towerProvider（toolBoost / damageMul / speedMul / toolCdMul / ultBoost / toolDef 爬塔那一半）；
    Debris.onTowerSpawn（碎渣即时折现）、Collapse.flushPendingCoins / 爬塔碎屑上限；Crates 爬塔层（不出金色箱、开箱金币按楼层收入、宝箱运气、黄金屋 +5 / 宝箱楼 +3、
    开箱金币和统计进塔存档）；Flow 爬塔免耗材 / 炸药费、统计 / 现金走塔存档和塔钱包、不查合同成就；Records 爬塔最高层（cl_tower 云排行榜 → 本机成绩，称号名单待用户过目、这一版不加）。
  · 主循环（二）：新 main/tower-glue.ts（≈ Start() 读档 / provider + Tower.Init 15 个回调 + 广告 / 搬运中 / 清提示 / 成绩接线）；game.ts loadTowerFloor（≈ onLoadFloor 街边单）、
    restoreFromTower（≈ onRestoreMode）、crumbleTowerRest、每帧 Tower.tick + 爬塔工期、伤害管线里 M1 用得到的（硬度档、暴击、余震、承重克星、重压 +1 层、炸药 / 塌落 × impactScale、防爆、危楼眩晕）、
    保留楼误伤扣塔钱包、爬塔出生点、B / Tab / Esc、切后台折现 + 落盘；views / ui-glue / 新 main/tower-views.ts 拼爬塔界面数据。
  · 界面（三）：首页「无限爬塔」（合同主按钮变窄到 304 + 橙色 236）、局内顶栏 + 右上整备 / 脱困 / 首页 / 暂停（50 宽）、新 ui/tower.ts（整备武器 / 技能 / 战前助推、通关 / 失败 / 巨锤引导 / 三选一卡、搬运中）、成绩页爬塔最高层；10 张爬塔武器图标。
  · 验收脚本（四）：tower-shots（18 张）、masks 加爬塔 2 屏 + 7 个弹层、ads 加爬塔点位（支持 / 不支持）。
  · 测试：新整局测试 game-tower（首页一路打通 1–20 层、失败不清档金币保留、切后台 / 杀进程余额不丢、零合同能看爬塔视频、towerHpMul 比例、合同统计 / 成就 / 成绩零污染、提示 ≤10 字、不支持视频）；
    ads / rewarded-sdk 点位 16 个。验收结果见第 7 节末「爬塔 M1」。
  · 没做（留给后面）：超武面板和右上「超武」方块（M2，这一版不出）、破城巨锤模型 / 三段手感 / 冲击波 / 震裂区（M2，手持先借大锤模型）、武器 Lv 手感（出手冷却 toolCdMul、脉冲 / 火箭 / 蓝焰爬塔档位，M2）、
    21 层起的大地块 / 整图（M3，CanSwitchPlot 不接）、9 把超级武器（M4）、Props / 墙体爬塔阴影与绘制距离（渲染线）、爬塔称号（等用户定名单）。

- 2026-12-13（port/lookcal）：**对着手机真机校色**（用户 12-13 定以手机为准；参照 `资料/手机实录-原版/adb/`，一加 8T、画质高，PNG 无损）。
  · 工具：`node tools/browser/lookcal-shots.mjs [--quality …] [--only …] [--look '{…}']` 出和手机同名、同机位、同 20:9（2400×1080）的截图
    （01 / 06 出生点逐像素对得上；03 原地转一圈按出租车贴脸、面包车居中反推在 (-0.6, -9.6)；07 按长椅 / 垃圾桶 / 树 / 蓝车的方位反解；
    02 砸墙连拍；11 起爆）；`--look` 不用重新构建就能试参数。`node tools/lookcal/compare.mjs --shots .cache/lookcal/shots/<目录>` 纯 JS 解 PNG，
    13 个镜头 78 个区域（天、远景雾、马路、人行道、墙的受光 / 背光、投影、屋顶、拆除区光墙、羊角锤镀铬面 / 黑钢、粉碎机、粉尘）出「手机 / 233 / 差 / ΔE」表；
    `node tools/lookcal/sheet.mjs` 出拼图「手机 | 233 高 | 233 低 | 校色前」→ `.cache/lookcal/cmp_*.png`、`cmp_all.png`。
  · 结论一（最大的偏差，只差一个数）：**天空是纯清屏色**（手机整片 (205, 213, 218)，标准差 0），= ACES(0.75 × 雾色) 到 0–3 级；
    马路、屋顶、投影、远景雾楼等换算回 HDR 都是 233 的 0.72–0.75 倍——原版 Legacy 泛光合成是「场景 × (1 - 权重) + 泛光 × 权重」，
    场景那一半就是 0.75。`exposure` 1.0 → 0.75（post.ts 按它换算泛光阈值 / 权重）。太阳 1.6、环境 0.9、Daytime SH、阴影 0.05、雾 55–185 全是原版值，不用动：
    受光马路差 0 / +1 / +2，投影里 +1 / +4 / +9（手机投影 (130, 145, 157) 浅、带蓝灰——就是 SH 环境光，不是参数问题）。
  · 结论二（金属高光）：浏览器 WebGL 解出原版 `Cube/Day/DaySpecularHDR_QualityLow`（64² ASTC 6×6、RGBM × 6）：投影成 SH 和 Daytime.xml 的 27 个系数对得上
    （量纲、朝向都确认了），是一张真实户外 HDRI，地平线上有一块峰值 5–6 的太阳光晕。SH 截断不出这块亮斑 → 镀铬锤面只有灰。
    改成「0.8 × SH（一阶 ×1.5 / 二阶 ×4，按余弦卷积系数反卷积成辐射度）+ 一个球面高斯亮区（按粗糙度和 GGX 瓣卷积）」，系数是对这张图最小二乘拟合的；
    亮区方向按手机羊角锤反光规律定（朝 90° / 135° 亮白、225°–315° 发暗）。233 不带这张图（引擎资源）。
  · 结论三（半透明 / 叠加）：233 在 ACES + sRGB 之后的 RGBA8 里混合，浅色 / 发光的半透明比原版（线性 HDR 里混合）淡得多：拆除区光墙在手机上是一层
    奶白青、把后面的房子盖得发白，233 原来几乎透明；粉尘也偏暗。半透明改成透明度按出屏亮度换算 α' = 1-(1-α)^m（随机颜色 / 透明度 / 背景 / 1–4 层叠加
    最小二乘，误差 21 → 11 级）；叠加 src 指数 0.75 → 0.65。试过「先压暗再 screen」两遍画法，Cocos 半透明队列按 pass 序号排在深度前面，多层叠加会发白，弃用。
  · 结论四（泛光）：手机上看不出——火球边上没有光晕、起爆前后画面下半部平均色不变（11 号实录），白车 / 天 / 金属高光边上也没有外溢；233 开关泛光只差 ≤3 级。
    **各档默认关**（省离屏 + MSAA：每帧 GPU 约 −2 ms、引擎 JS 约 −1.4 ms、显存 −15 MB，Mac 实测见 7.1），开关和换算留在 look.ts。
  · 结论五（画质档）：手机高→中 ΔE 0.08、高→低 0.24（01 镜头 13 个区域平均）；233 高→中 0.36、高→低 2.1（低画质逐顶点、没有阴影 / GGX / 随视角反射）。
    低画质贴图解码从平方近似换成 sRGB 三次多项式（中间调原来偏亮 10–20%）。中画质（1 级阴影 30 米）和原版中画质（阴影图减半）做法不同，但画面差 0.36，可以接受。
  · 结果（ΔE CIE76，233 − 手机 的 RGB 差，完整表 `node tools/lookcal/compare.mjs`）：78 个区域平均 **8.45 → 3.59**（高）；低画质 39 个区域 6.51。

    | 镜头 · 区域 | 手机 | 校色前 | 校色后（高） | 校色后（低） | ΔE 前 → 后 |
    |---|---|---|---|---|---|
    | 01 天空 | 205,213,218 | +13/+12/+12 | 0/+1/+3 | 0/+1/+3 | 4.4 → 1.1 |
    | 01 远景雾楼 | 138,156,158 | +22/+22/+23 | 0/+3/+3 | −4/−1/−1 | 8.4 → 1.1 |
    | 01 马路（受光） | 156,167,180 | +17/+18/+16 | 0/+1/+2 | 0/+1/+2 | 6.6 → 0.8 |
    | 01 人行道（受光） | 214,217,219 | +11/+12/+12 | +1/+2/+2 | +1/+2/+3 | 4.1 → 0.7 |
    | 01 红墙朝街面 | 95,57,67 | +30/+18/+21 | +8/+1/+2 | +12/−7/−4 | 10.2 → 3.5 |
    | 01 灰屋顶 | 114,119,126 | +23/+25/+25 | +1/+3/+3 | −7/−5/−6 | 9.6 → 1.3 |
    | 01 棕墙（受光） | 144,117,87 | +25/+23/+19 | +4/+2/−1 | +2/−4/−13 | 9.2 → 2.2 |
    | 01 深色屋顶 | 43,48,54 | +15/+18/+20 | +2/+3/+4 | −15/−13/−12 | 8.0 → 1.7 |
    | 01 拆除区光墙上部 | 186,201,210 | +6/−22/−50 | +1/−6/−19 | 0/−22/−44 | 19.4 → 7.7 |
    | 01 拆除区光墙下部亮带 | 183,211,223 | −2/+11/+6 | −34/+2/+2 | −34/+2/+2 | 5.9 → 11.1 |
    | 03·90° 马路（车影里） | 130,145,157 | +22/+25/+28 | +1/+4/+9 | （低画质没阴影） | 9.4 → 3.4 |
    | 03·90° 锤头镀铬面（最亮 10%） | 240,242,244 | −17/−12/−10 | −8/−5/−5 | −86/−67/−51 | 5.1 → 2.2 |
    | 03·90° 锤头黑钢 | 74,84,93 | +33/+40/+44 | +14/+20/+25 | −4/0/+6 | 16.1 → 8.7 |
    | 03·180° 锤头黑钢 | 132,146,154 | +23/+26/+27 | −2/+1/+3 | −11/−7/−4 | 9.6 → 1.4 |
    | 03·270° 锤头镀铬面 | 200,207,209 | +2/+4/+7 | −35/−28/−22 | +5/+8/+10 | 2.2 → 11.5 |
    | 05 粉碎机黄色正面 | 212,163,61 | +11/+24/+10 | −2/+4/−7 | +1/+8/−1 | 11.0 → 4.6 |
    | 07 人行道（受光） | 197,204,209 | +14/+15/+14 | 0/+3/+2 | +18/+15/+13 | 5.3 → 1.5 |
    | 02 粉尘盖在红墙上 | 墙 83,45,57 → 131,107,111 | 墙 116,67,81 → 143,106,115 | 墙 95,51,63 → 130,100,107 | 墙 104,42,56 → 138,98,106 | |

  · 夜班没有手机参照：曝光 0.75、混合方式、环境亮区（× 夜班环境 0.48）都是同一套管线，跟着白天走；夜班自己的参数（太阳 0.52、环境 0.48、雾、头灯）还是原版值。
  · 爆破参照（10–19 号，训练场，第 10 单没解锁）出来以后补了 11 号镜头：233 在小平房红墙贴 5 包、站马路上 12 米起爆。火球是低饱和的奶油 / 淡金色球、
    白色方块烟，没有光晕、没有闪白、不照亮地面，和手机一致；场景不同（训练场是孤立的练习墙，233 后面是房子、还有开箱飘字），只做了定性对比。

- 2026-12-13（port/sync127）：**同步到原版 2bf27d7（合同模式部分）**，分析见 `docs/port/SYNC-1.0.27-分析.md` §2 A 表。逐项：
  · 数据 / 对拍（一）：maker-pin → 2bf27d7、`MAKER_REV=2bf27d7` 重新导出（SyntyIndex.floors、ToolPowerOrder 插爬塔巨锤、蓝焰炮 skill）；Synty 资源没变不跑 sync-assets；
    跟上影响合同画面 / 手感的纯逻辑：片区 floors、大地块路面按材质合批、粉碎机黄线子节点、大锤蓄力抖动、墙体槽号带末字节；对拍桩补齐（原版分片读取、顶点色合批、爬塔字段中性值）。
  · A1（0d4b045，二）：开工「先上顶层，往下拆」提示条（contractFloors / topDownTip，定向倒塌 / 爆破 / 分段起爆 / 训练场不提醒）、承重提示每 60 秒最多一次。
  · A2（二）：金币下面耗材行（Hud.CostLine，按种类上色）、合同条耗材分项 + 占进账 %（>50% 红，收起也显示）。
  · A3（二）：开箱加倍 20 秒卡片 → 右上「待领」（PEND_SEC 300、列表弹窗每条单独计时、金色箱并进来、存档带着）。
  · A4 / A5 / A6（7dfc5a9，三）：一键满级 upgrade_max、看视频直接拥有 tool_free（每单 2 次、「获取工具」）、广告按钮按下反馈 + 「视频加载中」、
    切后台广告超时暂停、看视频时不存档（视频结束补存）、ad_timing；激励视频点位 7 → 9。
  · A7（bbb1d77 / 24ba100，三 / 四）：局内提示全部 ≤10 字（以原版代码为准），超长记 [LongTip]；A8：自由拆右上「首页」；11c7e0b 大地块保留建筑 / 倒向区域标签。
  · 所有模式（935aaf6 / 2c5f424，五）：金币飘字 0.3 秒合并、同屏普通金币最多 4 条 + 汇总、防重叠排布（16 槽）。
  · A10（822cd97，六）：训练场第 7 / 11 / 12 / 13 站靶子复原（进站剩不到 95% 等塌落停下重砌、站内兜底，每站最多 3 次）。
  · A9 埋点（六）：原版 GameGrowth 不接 SDK，训练场 training_start / step_end / end / target_restore、tutorial_ask、里程碑（新手漏斗 / 训练场逐站）上报百度
    （game/growth.ts ≈ Growth.lua 用得到的一块；里程碑本机去重；杀进程补报 quit_app）；level_start / level_end 由已有接单 / 收工 / 放弃事件承担。
  · 其余（七 / 八）：手机「技能」键 + 电脑技能按钮冷却圈（tool.skill）、接单 / 自由拆 / 开合同板清出手冷却（ResetContractCooldown）、
    街边粉碎机挡人框标签 grinder_site（连同原版问题照搬）、Contract.seqDone（中性字段）；首页「要不要新手教程」卡片跑到左上角压进安全区的 bug 修了（masks 查出来的）。
  · c2bc359（合同范围爆破恢复延后结算）：233 的 applyRadialDemolish 本来就是把墙放进 pendingSettle 下一帧结算，和原版最终行为一致，不用改。
  · 没跟（原版这段里和合同模式无关或 Urho 专有）：无限爬塔全套（V2.Tower / Tower* / Arsenal / TowerFx / TowerGrowth，另一路在写 game/tower/*）、
    墙体 VoxelPBR 合批、城市包分片读取、GC 调参、TapTap 胶囊让位（Capsule.lua，A11）、AdService 失败原因细分（Urho 宿主回调专有）、
    TouchPad 强制模式鼠标同步（233 指针事件天然统一）、Interior 分帧预算（只改 Yield.tick 份额，不影响摆法）、首页主按钮变窄（为爬塔按钮让位，归爬塔那路）。
  · 验收：见第 7 节末尾「同步 2bf27d7 复验」。

- 2026-12-13（port/tower）：**爬塔 M0：数据 + 纯逻辑 + 方案**（原版 2bf27d7，对拍基线单独记在 `tools/parity/tower-pin.json`）。
  · 数据：`npm run export-tower`（`tools/export-tower.lua`，不碰 export-lua.lua）导出 `game/data/tower-tune / tower-floors / tower-buffs / tower-weapons / tower-arsenal.ts`。
  · 纯逻辑 `game/tower/`：tower-tune（H(N)、疲软、限时、收入、买价、词缀…）、tower-save（独立存档 / 钱包，本机存储注入）、tower-buffs（三选一）、
    tower-weapons / tower-arsenal（巨锤、超级武器注册表）、tower（状态机全部，广告 / 合同 / 界面经 `Tower.setEnv` 注入）、tower-growth（埋点 → hooks.logEvent）、
    tower-cards（通关 / 失败 / 引导 / 三选一卡的控件状态与按钮）、tower-hud（顶栏、拆平塌光）、arsenal-frame（每帧 3000 格预算、配额、Boss 60%、收尾塌方、大招冷却）。
  · `game/wall.ts` 加爬塔字段（towerHpMul / towerSupportLossMul / towerFragile / applyDamage 的 maxCells / setTowerFragile / Wall.beginFrame），默认中性。
  · 对拍（`tools/tests/tower-*.test.mjs` 7 套）：数据 6 张表 + 9 个武器模块；404 层全部公式；存档 600 步随机操作；状态机 268 步剧本（状态 + 卡片每个控件 + 732 条流水）；
    Wall 3 栋楼 × 75 步对 2bf27d7；ars_ / _shared.lua 85 步；顶栏 318 组。全部一致；合同模式原有测试不变（47/47 → 48/48）。
  · 武器模型：`tools/weapons/`（Blender 5.2 从原版 .blend 导 .glb，Body + Body_Glow + muzzle），10/10 逐三角形和原版 `Data/WeaponMeshes` 一致，还没在 Cocos 里导入。
  · 新 .ts 的 .meta 手工生成（uuid4），合并后统一构建确认。

- 2026-12-13（port/render2）：**画面升级，按画质分档改实时光照**（用户 12-13 定：高 / 中走实时光照对齐原版手机端，低画质保留不受光省法；对色以手机真机为准）。
  · 先核实原版手机端到底怎么算：UrhoXRuntime `Res/shadercache_runtime/shadercache_metal.pak`（zstd 字典压缩，按索引解出 PBRLitSolid / Unlit / BloomHDR 的 Metal 源码）——
    SH L2 环境漫反射（Daytime.xml 系数，Unity 归一化约定）、预滤波环境图高光 × 1/(a²+1) × Fresnel（掠射角封顶 0.02）、太阳 NdotL ×（漫反射 / π + GGX）× 阴影
    （Shadow Intensity 0.05）、聚光平方反比 × (1-(d/r)⁴)² 窗口、按距离的线性雾（混在 HDR 里）、泛光 (L-1)/L 软阈值四级相加 × 0.25、ACES（Narkowicz，不乘曝光）→ pow(1/2.4)；
    Unlit 只是 mix(雾色, c, f)，叠加的雾色换黑是引擎 C++ 那边的 Urho 惯例；城市包贴图 `PBRDiff` 带 `srgbsoftresolve`、贴图 xml 标了 sRGB → **原版是解码的**（233 原来当线性用是错的）。
  · 统一顶点格式（位置 + RGBA8 法线 / 粗糙度、√底色 / 透明度、金属度 / 高光 / 自发光 / 种类，见 render/light.ts），光照全挪进 shader（resources/effects/chailou.effect）：
    高 / 中逐像素 PBR + 太阳 CSM 阴影 + 头灯 + HDR 自发光，片元里 ACES + sRGB；低画质同一张参数表的逐顶点简化版（无阴影 / 无 GGX / 无泛光，前向直接上屏）。
    换画质只换材质 define、重挂到渲染器，不重建网格；会动的东西（手持工具、塌落块、道具碎片、齿辊）明暗实时算；夜班只换光照参数，不受光 / 发光的不再被压暗。
  · 参数总表 render/look.ts（白天 / 夜班 / 画质分档 / 泛光 / 色调映射），以后照手机实录校色只改这里；低画质原来对着电脑截图手调的半球光参数不再用（亮度改成和高画质一致）。
  · 泛光（只在高画质）：render/post.ts 往 Cocos Builtin 管线塞一个自定义 pass（相机 pipelineSettings._passes），离屏 RGBA8 → 1/4 起四级 → 合成上屏，
    HDR 从色调映射后的颜色用 ACES 反函数推回来；WebGL2 再开 2×MSAA（离屏后画布自带抗锯齿没用了）。effects/chailou-post.effect。
  · 叠加特效改回真叠加（原来是透明度 0.7 + 提亮）；粉尘每帧按离镜头远近排序；贴图集开 mipmap（512 + 多级，原版 1024 + 多级）。
  · 校色工具 `node tools/browser/look-shots.mjs`（和让用户手机录的 8 段一一对应，见第 7 节），perf.mjs 加 `--quality`、绘制次数 / 三角形 / 「每帧 + gl.finish」。

- 2026-12-11 夜：233 平台细节（port/plat，按《Maker 迁移 233 完整方案与验收标准》）：233 工具链 0.2.24 + 串行构建锁；MiSans + Twemoji 子集字体；
  低内存与出错兜底（DPR≤1.5、FatalScreen、flow/fatal 上报）；贴图集 512；不支持激励视频时引导文案也隐藏；修 3D 只画在左下角（画布被 Cocos 改回满分辨率）；
  补首页按钮埋点 home_click；Ads.ts 清掉大海捞针残留；场景测试（ads / persist / fatal / analytics / perf）、masks（蒙层 + 按钮）、
  preview233（10 个参考机型）、compat-check（兼容复查）、pack.sh（打包）、run-all.sh。结果见第 7 节。

- 2026-12-11：楼和地块纯逻辑（port/levels）：gen/*、gen、buildings、train-yard、districts、district、level-site、street、props、interior、hazard-tape、sequence、scene-spec、decor；对拍 gen 181 块逐格、60 单场景 / 楼列表 / 街边道具、29 个合同蓝图、13 栋室内摆放、按栋激活状态机、起爆顺序全一致。
- 2026-12-11：主循环（port/main）：main.lua 整个移植到 `assets/scripts/main/game.ts`（+ site / blast / grinder / props-glue / hud-state / popups / ui-glue / views / prefs），
  界面接线、平台层（PlatformGlue：存储、激励视频、免广告卡、百度统计、震动、前后台；Iap 只留 ¥4.9 免广告卡、appKey 空着不开放；Sfx 照原版重写）；
  NullWorld 让主循环在 node 里整局跑，整局测试 game-contract / game-resume-ads / game-levels / game-training（第 1 单走完、训练场 15 站真做完、
  超时救援、中途存档读回、开箱广告成功 / 失败 / 免广告卡、第三四五章、夜班、分段起爆、定向爆破 / 倒塌）。
- 2026-12-11 晚：原版 maker工程 新提交 bf6a7dc（拆除区光墙 LightWall.lua、粉碎机头顶大字招牌、新玩家第一次进首页问要不要新手教程、
  训练场卖钱箭头改指料斗）。主循环只跟了 main.lua 的那一处（粉碎机标签「处理中…」）；光墙 / 招牌 / 首页问教程分别归关卡、渲染、界面，
  还没跟进——level-site、art 两个对拍测试因此对不上（原版场景多了光墙、粉碎机模型变了）。→ 当晚已跟进（见下一条）。
- 2026-12-11 夜（port/sync）：**同步到原版 4b7df89**。
  · bf6a7dc / a8418b3：首页第一次问新手教程（提问卡 + 存档 tutorialAsked）、粉碎机大字招牌（DOM 场景标签，同原版 Hud 屏幕层标签，走近让到合同条下面）、
    训练场卖钱箭头指料斗、拆除区光墙（纯数据 game/light-wall.ts 逐顶点对拍；主循环 main/light-walls.ts；渲染 render/LightWallView.ts：
    8 层半透明 + 贴地亮线，「拆除区」用画布贴图面片绕竖轴朝镜头代替原版 Text3D）、设置·画面「拆除区光墙」开关、合同条收起记进偏好。
  · 0976541 / 5a26112：楼梯 v4 重导的 27 栋城市包楼数据（bld / served / index）；承重加强（Config.Load：每层 ÷(1+0.9×层数)、最多 5 层、
    压 1.5 层降档、机械 / 神装减伤封顶 40%）；工具栏 / 合同书「本单工具」/ 工具棚 / 图鉴按破坏力排（Config.SortByPower）；手机去掉「切换」键；
    Interior.lua 新摆法整份移植（密度翻倍、新 10 种、成套摆、每摆一件复核走得通、0.5 米格子楼、留空保险柜位置）并对拍逐件一致；
    大地块合同主楼激活时摆家具（FurnishSlot，跑在按栋激活的分帧任务里）、开箱一律避开家具。
  · 验收截图：`node tools/browser/sync-shots.mjs`（手机横屏）→ `.cache/sync-shots/mobile/`。原版 docs/screenshots 里没有这几处新功能的截图，没法逐屏对照。
  · 没跟：原版导出器 / 推演脚本（pipeline/synty、reach_test 的走楼判定）只影响原版出数据，233 直接用导出结果；原版工作区里还没提交的改动（Growth.lua 等）不跟。
- 2026-12-11：建工程目录 `拆楼模拟器/233`（从大海捞针 233 拷骨架：minidom、MiniDomLayer、TouchPadCanvas、Ads、Analytics、Iap、Sfx、platform、build 工具、.233-agent），删掉干草专用代码。

## 5. 写代码的约定（并行开发都按这个来）

- 纯逻辑放 `assets/scripts/game/`，**不 import 'cc'**，node 里能跑；渲染放 `World.ts`，界面放 `ui/`。
- 模块和原版一一对应，函数名照原版改成小驼峰（`Wall:ApplyDamage` → `wall.applyDamage`），字段名照原版；
  原版 1 基下标（格子 `1 + x + nx*(y+ny*z)`）在 TS 里改成 0 基（`x + nx*(y+ny*z)`），在文件头注明。
- 数值、文案一律从 `game/data/*`（原版导出）取，不手抄；原版里写死在代码里的常数照抄并注明出处行。
- 热点代码用 TypedArray、不在每帧里新建对象。
- 测试：`tools/tests/<模块>.test.mjs`（`load()` 打包 TS，`runLua()` 跑原版对拍），`npm test` 全跑；类型检查 `npm run check:logic`。
- 原版逻辑有 bug 也先照搬，单独记到第 6 节，不顺手改。

## 6. 原版问题记录（照搬，待用户决定）

- **格子墙网格按材质分组撞号（原版 Wall.lua）**：分组编号只看材质名的长度和首字母（外壳楼再加末字节），名字长度、首字母相同的材质会撞号，同一块里后出现的材质用先出现那种的颜色。实例：factory 的铁皮（sheet）和钢梁（steel）；片区里 House_02 和 House_09 外墙键只差中间一个数字，跨两栋的块会串色。233 版照搬，待用户决定要不要两边一起修。

楼和地块（port/levels）：
- Gen/Core.lua `G:Finish`：断面 / 碎渣颜色用 `pairs` 挑外墙、屋顶里格数最多的颜色，并列时 Lua 遍历顺序不定（同一栋每次运行可能不同）；TS 取先出现的。60 单 181 块实测都没有并列（对拍全一致）。
- Gen/Mains.lua `clock`：尖顶每一层画了两遍（结果一样，无害）。
- Gen.lua `Gen.Key`：`tostring` 分得出整数 8 和浮点 8.0，导出的关卡表分不出，TS 的缓存键个别写法可能和原版不同（只当缓存键 / 材质名前缀，不影响格子）。
- ~~Interior.lua 位置一律按 0.25 米格算、要求头顶 8 格空：对 0.5 米格的生成楼不对~~ → **原版 4b7df89 已修**（按 `wall.cell` 算、头顶按 1.75 米折格数，大地块主楼也摆了），233 跟着改了。
- LevelSite.lua 远处邻地剪影用 `p.baseY`，而 baseY 是 `LevelSite.Slots` 里 `Gen.SetOnPodium` 写进关卡表的（同一局里先装过那一单才有）；目前站在裙楼上的塔楼只在第三章（lot，不画邻地），没有实际影响。
- District.lua `Update` 按距离排队用 `table.sort`（不稳定），同距离的几栋先后原版不定；TS 是稳定排序。

- 【经济与规则】`Resume.ApplyWall`（Resume.lua 第 116 行）：存档位图比楼短时中途 `return gone`，不扣 `w.solid`、不标脏；正常存档不会触发（只有楼的蓝图变了才会）。`game/resume.ts` 照搬。

主循环与界面（port/main）：
- 【移植改动，不是原版问题】大地块存档「已拆格子」TS 是 0 基下标（可能有 0），原版 Resume.EncodeIndices 按差值编码、差值 0 会被当补位丢掉；
  233 版编码时整体 +1、读回 −1（main/game.ts saveResume / resumeContract）。原版 1 基不会遇到。
- 工具图鉴不指定段时停在 Run.WindowIndex()（首页背景那单所在的段），不是注释说的「下一单所在的段」。照搬。
- 超时救援正文写「本单限用 1 次」，角标却是今天剩余次数（AdService.Remaining）。照搬。
- 验收单上碎渣收入后面的「新纪录！」其实是「星级刷新了」（State.RecordContract 的 improved）。照搬。
- 工具棚耗材条显示原始单价，没乘本单的耗材系数（Upkeep.Scale）。照搬。
- 爆破单合同书推荐工具「另有…」里会带上炸药。照搬。
- 首页四个次按钮的红点原版建了但从来不显示；233 版只给新加的「成绩」红点（有没看过的新称号）。
- Props.lua 碎片飞散时 rotation 直接换成 Quaternion(angle, axis)，丢了道具原来的朝向（碎片第一帧会「转」一下）。照搬（main/props-glue.ts moveFragment）。
- Training 的场景目标和开箱气泡名共用场景标签 6 号槽（Hud.SetWorldLabel(6, …)），训练场开箱站两个会互相顶；原版每帧先 Crates 后 Training，训练目标赢。照搬。
- 偏好（音量、画质…）原版只在关设置时存一次；233 版每改一项就存（H5 随时可能被切走）。
- 第 1 单首页主按钮「开始拆楼」直接接第 1 单，不经过合同板（原版如此）。

同步原版 bf6a7dc → 4b7df89（port/sync，2026-12-11 夜）：
- 【移植改动，不是原版问题】「拆除区」字：233 没有 Text3D，用画布贴图面片代替（render/LightWallView.ts）；字大小按 Urho3D 源码推算
  （56 号字 × 96/72 ÷ 128 × 缩放 1.4 ≈ 0.82 米一个字），UrhoX 文档没写这个换算，原版也没有光墙截图，**大小待和原版真机对一眼**。
  墙的半透明 + 自发光烘进顶点色、一圈合成一次绘制：隔着近处的墙看远处的墙，叠加先后可能和原版略有不同。
- 【移植改动】District.onActivate 可以返回生成器（原版回调直接跑在 District 协程里，FurnishSlot 里 Yield.tick 让出；JS 没有协程，改成生成器接着跑）。
- Interior.lua `placeGroup`：先 `keepsPaths` 记下新的「走得到」基准，再 `Props.Spawn`；万一 Spawn 失败（没有模型数据）返回 false，
  但站位表里那几格已经当成被家具占了，后面的家具会更保守一点。正常数据不会发生。照搬。
- Hud.ToolbarIds：先截到 9 格再按破坏力排。超过 9 件时被截掉的是最后加进来的试用武器（排序前就丢了），不是破坏力最低的那件。
  实测 80 单本段工具（含炸药）最多 8 件，加试用武器正好 9 格，目前走不到。照搬。
- 合同书「本单工具」那一排按破坏力排了，上面「推荐工具…另有 …」那句话还按原来的顺序（Hud.RecommendText 没改）。照搬。
- Interior.lua 注释写「头顶要空几格（2 米）」，实际按 1.75 米算（HEADC = ceil(1.75 / C)）。只是注释，照搬代码。
- 大地块的楼冻结后，屋里的家具还留在原地（挡人、能砸），只是不再查脚下悬空（Interior.Update 跳过冻结的楼）；复原后不重摆（slotDone_）。原版如此。

画面（port/render2，2026-12-13；参数都在 `assets/scripts/render/look.ts`）：
- 【有意保留的偏差，port/metalenv2 起】**没有原版的环境图** `Cube/Day/DaySpecularHDR.dds`（引擎资源不能进包）：高 / 中画质的环境高光 = 0.8 ×
  对原版 `DaySpecularHDR_QualityLow` 拟合的参数模型（天 / 地按仰角、地平线色按方位、7 级表、6 个球面高斯亮区；选级按原版 shader 的 6 r (1.7 − 0.7 r)，见第 4 节 port/metalenv2）。
  按原版图逐像素推算手机金属区域 ΔE 2.91（21 个区域含金色 3.08），这套拟合 3.80、改前那套 4.08；实截：03 羊角锤 16 个区域 4.10 → 3.82、08 巨锤 12 个区域 6.31 → 5.18、
  墙 / 路等 62 个区域 3.25 → 3.15。还差的：镀铬 045° / 270° / 315°（6.9 / 7.5 / 7.6，原版图推算 5.0 / 1.4 / 1.8）、黑钢 135°（5.7，原版图 3.7）——原版图里云、亮区边缘这些细节 6 个瓣装不下；
  镀铬 090°（11.0）和金色竖条（7.4）原版图推算本身就 11.1 / 6.8。
  **低画质**（逐顶点，下面这段）仍是老近似：环境高光 = 0.8 × 同一组 SH（光滑面一阶 ×1.5、二阶 ×4，
  按余弦卷积系数反卷积成辐射度）+ 一个球面高斯亮区（地平线上的太阳光晕，锐度 16、峰值 (3.4, 4.0, 3.9)，按粗糙度展宽），系数是 port/lookcal 用浏览器解出
  `DaySpecularHDR_QualityLow` 最小二乘拟合的（只拿系数，图不进包）。亮区方向按手机羊角锤反光定在 yaw 60°（按 GL 立方体约定读出来是 120°，正好镜像，
  疑似引擎采样时 z 轴反着；SH 的 z 分量很小，漫反射上看不出来）。粗糙面几乎一样；镀铬锤面朝 90° 亮白和手机一致，但 180° / 270° 比手机暗 13–35 级、
  黑钢锤身有的朝向亮 14–25 级；没有云、地平线这些细节。
- 【有意保留的偏差】**不开浮点缓冲**：片元里直接 ACES + sRGB 写 RGBA8（WebGL1 也能跑、省显存带宽）。代价：半透明 / 叠加是在屏幕空间混合，原版是线性 HDR 里混合再 ACES。
  port/lookcal 改成近似：半透明透明度按这一层出屏亮度换算 α' = 1-(1-α)^m（m = 0.8 + 1.2 × clamp((L-0.4)/0.5)），叠加 screen 混合 src = ACES(颜色)^0.65
  （随机颜色 / 背景 / 1–4 层叠加和 HDR 混合比，半透明误差 21 → 11 级）。手机上最显眼的拆除区光墙上部从 ΔE 19 → 8，但**光墙下部亮带比手机青**（红通道低 34 级）、
  多层半透明颜色差的情况没法逐像素对。光晕不受这条影响：发光件另画一张亮部图，亮部在 shader 里按真的 HDR 算（port/glowbloom，见下一条）。
  port/fxcolor 起叠加改成 src(1-dst) + dst(1-a)（addPow 0.6、addDim 0.03，对原版公式逐像素参照拟合，见第 4 节）：中亮背景上不再比原版亮 10–16 级；
  代价是叠很多层时最亮只到 ≈97%（蓄满砸中头 0.1 秒中心叠了几十层，原版是纯白，233 差几级、ΔE 5.6 → 6.0），之后各帧都比原来好。
- 【有意保留的偏差，用户 2026-12-14 定】**不做全屏泛光，只给发光件加光晕**（原版各档都是全屏泛光 Legacy，阈值 1.0、权重 0.25）：高 / 中画质开、低画质不开（port/glowbloom，做法见第 4 节）。
  port/lookcal 量过手机上火球、白车、天空边上看不出泛光（它们只是刚过阈值）；全屏离屏 + 泛光 + MSAA 每帧多 1–2 ms GPU、1.4 ms JS、15 MB 显存，代码已删。
  发光件光晕的几处偏差：
  · **金属反射的亮区不进光晕**：手机上最显眼的光晕——08_tower_9 右端白板外的天空（+9 级、约 50 像素回到天色）、金色竖条亮边外的暗钢（136 → 42 级、约 80 像素）、
    08_tower_5 手柄金环的月牙亮边——亮源都是金属反射环境图亮区，不是自发光件（Body_Glow 只在锤头）。用户定的范围是自发光件；而且 233 那几个面在这些机位反射不到亮区
    （环境图是近似，见上面「没有原版的环境图」；port/metalenv2 换成拟合后巨锤暗钢 / 金色对上了，但这两圈是泛光，仍没有），开了 GLOW.weaponMetal（手持模型金属高光也按阈值进光晕，默认关）也出不来这两圈。要追得先把环境反射对上，**待用户定要不要**。
  · **强度是标定的**：gain 0.3（等效权重 0.075，不是原版的 0.25）——同样的核、同样的亮部公式，按原版权重算出来的发光件光晕比手机亮约 3 倍；手机呼吸相位不知道，
    标定误差大（按相位 1.1 取 0.3，相位 1.35 的话该 0.15–0.2）。×4.2 蓄满时亮部系数 ≈ 0.75，相位 / 小误差不敏感，但手机没有锤头在画面里的蓄满实录，没法直接对。
  · **合成按亮度近似**：前向直接上屏、读不回来，用 screen 混合、系数按发光件 pass 记的底下亮度算；手持模型以外的地方按天色亮度算（发光件 pass 里没有楼和地面），
    所以光晕溢到暗的楼 / 墙上会偏弱（天色亮、ACES 肩部斜率小）；逐通道用亮度近似，金色这种蓝通道远低于亮度的地方，亮光晕里蓝通道差 8–17 级。
  · **没有半浮点扩展的设备用 RGBA8**：一级 = 0.3 / 255 HDR，暗钢上 ≈ 1–1.5 个屏幕色阶，光晕尾巴会断成台阶（本机强制 RGBA8 时亮 1 级以上的像素 44606 vs 半浮点 44866，看不太出来）。
  · 从高 / 中切到低画质时，光晕那几张常驻缓冲不释放（3 倍屏 ≈ 2.7 MB），直到刷新页面。
- 【有意保留的偏差，port/fxcolor；port/metalenv2 起只剩低画质用】**环境高光的地面项**（look.ts envGround）：原版环境图地平线以下是暗暖褐色、SH 外推是偏蓝的亮灰，233 按反射方向的 y（起点 0.4 × 粗糙度）混成地面色。
  只看高度、不分方位：地平线附近背着太阳那一侧原版也偏暖（巨锤暗钢正面 / 侧面还偏蓝 +10 / +13），朝太阳那一侧原版是亮的光晕（交给 envLobe）；
  镀铬锤面 270° / 000° 最亮的那些像素有一部分原来反射 SH 外推出来的亮地面，现在地面对了、露出天空那半边偏暗（8 个朝向平均 ΔE 4.96 → 5.09，黑钢 4.93 → 3.24）。
  粗糙 0.45 以上逐渐减弱、0.75 以上不加：墙、路、粉尘、光墙这些不受影响。
  （port/quality 起低画质也走逐像素，按反射向量取，和高画质一样。）
- 【有意保留的偏差】中画质：原版只把阴影图减半（2 级级联）；233 中画质阴影图减半 + **只用 1 级、画 30 米**（2 级时大地块的格子楼在两级阴影图里各画一遍，
  #80 三角形从 33 万涨到 96 万）。手机校色量过：233 高→中画面差 ΔE 0.36（手机 0.08），可以接受。
  设置页说明照实写（port/quality）：「中：阴影精度减半，远处不画阴影」（原版「中：阴影精度减半」）。
  高画质 2 级、42 米（原版合同楼 Wall:SetRenderDistances 阴影 42 米），每级 512（原版 Shadow Resolution 0.6 × 1024 ≈ 614）。
- 【已对齐，port/quality 2026-12-14】阴影远处照原版 CSM Fade Start 0.8 淡出（chailou.effect shadowFade：视深从阴影距离 × 0.8 到阴影距离线性变亮，以前硬切）；
  玻璃（半透明格子墙 / 塌落块里的玻璃）投影（原版 VoxelPBRAlpha 有 shadow pass；chailou.effect 半透明技术加投影 pass，投不投看渲染器开关）；
  塌落块全部投影（原版 Collapse.lua 每块 castShadows = true；以前只投前 24 块）。碎渣、特效、手持模型不投影（同原版）。
  代价（Mac，第 4 节 port/quality 表）：整栋塌绘制峰值 1119 → 1311、每帧 + gl.finish 95% 4.5 → 4.8 ms；#80 高画质绘制 561 → 600、1.7 / 2.0 → 1.9 / 2.4 ms。
- 【已对齐，port/quality 2026-12-14】低画质 = 高画质的逐像素 PBR 只关阴影（同原版 Prefs.ApplyQuality：低 = 关阴影；以前是逐顶点简化版，没有 GGX、
  随视角的反射，头灯乘法近似）。和手机低画质同机位（06_quality_cmp_3）ΔE 4.94 → 3.36（高 2.80、中 3.32）；对手机高画质镜头 39 个区域 6.41 → 4.24
  （剩下的主要是低画质本来就没有的阴影）；Mac 上每帧 + gl.finish 不变（0.6 / 1.0 / 1.0 ms）。低画质仍不开发光件光晕（用户 12-14 定）。
  旧的逐顶点版留在 chailou.effect（CHAILOU_LIT=0）和 light.ts lowLinear（测试对照），不再使用。**低端安卓真机上逐像素的片元开销要真机看**。
- 【校色剩余偏差，port/lookcal】受光的贴图墙偏红（红墙 R +8、棕墙 +4）。port/quality 排查：**不是贴图集**（512 那张就是原版 1024 的 2×2 平均，
  平均差 0.08 级）、**不是 mipmap**（运行时关掉 mip 截图一个像素不变）、不是解码；关掉阴影对比（手机 06 低画质 vs 233 低画质）同一面墙 233 也是 +12/+4/+4 →
  是朝太阳的竖直墙面受光比手机强约 10%、偏红（马路、屋顶这些朝上的面对得上），像是太阳 / SH 在竖直面上的分量；没改（动太阳 / SH 要整套重校）；粉尘盖在红墙上比手机暗一点（变亮 +35/+49/+44，手机 +48/+62/+54，
  对不上帧，粉尘每 0.2 秒换一档透明度）；03 / 05 / 07 机位是反推的，差几度、几十厘米；夜班、大地块远景、核爆 / 超武等没有手机参照。
- 【已对手机校，port/lookcal】第 7.1 节「要等手机录像校的参数」除夜班 / 头灯外都已校（见第 4 节 port/lookcal、7.1 节末尾）。
- 【移植改动】夜班不再整体乘色调：按原版只换太阳（0.52、偏蓝、换方向）、环境强度 0.48、雾、头灯。按原版参数算出来的夜班其实不黑
  （SH 还是白天那组），天是 ACES(0.75 × (0.09, 0.12, 0.22)) ≈ (75, 92, 135) 的蓝（port/lookcal 后乘了曝光 0.75），不是原来 233 的深蓝黑。原版手机上是不是这样要等实录（第 77 单没解锁）。
- 【移植改动】头灯照原版运行时 shader 的聚光公式（平方反比 × 窗口，亮度 2.4 → 3 米外只剩不到 0.1），比原来 233 的线性衰减弱得多；内锥角原版没设，按 50°（全角）估。
- 【移植改动】城市包贴图集仍是 512（原版 1024），开了 mipmap（+0.3 MB），远处楼面不闪了；原版 1024 的细节差别在手机上不明显，显存优先。

同步原版 4b7df89 → 2bf27d7（合同模式部分，port/sync127，2026-12-13）：
- 【移植改动】墙体分块网格颜色槽（原版 2bf27d7 Wall.lua）：原版把槽号颜色缓存改成整个进程一份（styleCache），撞号时用哪种颜色取决于原版 14 格分块的遍历先后；
  233 版不逐面复现这个先后（试过，先后跟 Urho 分块走，复现不了），普通楼的槽号带上材质末字节后铁皮 / 钢梁不再撞号，外壳楼撞号照旧按块内先出现的。
  wall.test 对拍时关掉原版缓存逐面比颜色。上面「格子墙网格按材质分组撞号」那条因此在普通楼上已不出现，外壳楼片区跨两栋的块仍可能串色。
- Config.SortByPower：不在 ToolPowerOrder 里的工具按 15.5 排（原版写死）；ToolPowerOrder 插了爬塔巨锤后，15.5 从「炸药和吸渣机之间」挪到「蓝焰炮和炸药之间」（排到炸药前面）。合同模式所有工具都在表里，走不到。照搬。
- **街边粉碎机挡人框（原版 2bf27d7 main.lua CreateScene）——已修（两边一起修，用户 2026-12-13 定）**：街边粉碎机的挡人框改记成 `grinder_site`（爬塔藏街道时按标签收 / 放），但 leaveLevel（从大地块回到街道）会把所有 `grinder_site` 一起收掉、不再加回来——
  打过第三章以后的单再回街边单 / 首页背景，街边粉碎机就不挡人了（能走进粉碎机里）；爬塔打过大地块层再退塔也一样（setTowerStreetHidden(false) 先加回，紧接着 loadHomeBackdrop → leaveLevel 又收掉）。
  · 原版：分支 `fix/grinder-blocker`（从 feat/tower 2bf27d7 拉出），提交 `5217c69`（12-13 已快进合进原版 feat/tower，下次出包带上）。leaveLevel 收掉 `grinder_site` 后，粉碎机看得见（新加 `Grinder.Visible()`，爬塔藏街道时为 false）就按街边那台的 `Grinder.Footprint()` 加回来；
    爬塔里打街边楼也会走 leaveLevel，这时粉碎机藏着，不加。回归测试 `Dev/grinder_block_test.lua`（大地块 ↔ 街边单 / 首页背景、爬塔进出），已加进 suites.txt。
  · 233（port/grinder）：main/game.ts leaveLevel 照改。合并爬塔 M1 后已照原版补上「粉碎机看得见（grinder.visible）才加」的判断，两边一致。
    game-levels 那条断言改成：大地块回街边单 / 首页背景后只有街边那一个 `grinder_site`、站不进粉碎机。
- toggleBoard（开合同板）也会清本单广告次数（V2.Ads.ResetContract）、2bf27d7 起再加清出手冷却：开合同板不等于换单（再点一次才换），原版如此，照搬。
- Training 埋点 stepEnd 用每帧缓存的进度那行字：刚进下一站的那一帧缓存的还是上一站的字（原版 Update 末尾才刷新），这一帧里退出会带上一站的进度。照搬。
- 【移植改动】训练场 run_id：原版用 GameGrowth 训练场 level_start 的 level_attempt_id；233 没有 GameGrowth，自己生成（只在本地关联，不上报）。
- 【移植改动】里程碑去重：原版靠 GameGrowth SDK（每人每节点一次，跨设备）；233 版百度统计没有去重，按本机存储去重（每台设备每节点一次，清浏览器数据会重报）。

爬塔 M1（port/tower-m1，原版 2bf27d7）：
- 【原版】Esc 碰到「开局神器进阶」引导卡只关卡、不开打（HandleKeys 第 4213 行 CloseStarterGuide）：Tower 停在 prep、画面上什么都没有，按 B / 右上「整备」才回到整备；工地三选一卡 Esc 没有分支（不响应）。照搬。
- 【原版】爆炸震晕用 State.StunMul（main.lua onExplode），没乘爬塔「危楼」词缀的 ×1.5（塌落砸晕才乘）。照搬。
- 【原版】爬塔层的合同定义没有 no，开箱摆放和掷骰的种子都按 1（Crates `def.no or 1`）：每一层同一栋楼的箱子位置一样。照搬。
- 【原版】第 1 层 tower_f1 从小平房合同继承 special = tutorial（只影响新手底部提示，爬塔里那条提示本来就不出）；第 10 / 20 层（定向爆破源合同）照样标「炸药贴在柱子红叉处」。照搬。
- 【原版】暂停菜单在爬塔里照合同的样子写（「#0 第N层 …」、「本单资金」= 塔钱包），「合同板」按钮不响应。照搬。
- 【移植改动】7 个爬塔点位并进同一张 PLACEMENTS（原版两张表 + PlacementDef 合并查）；233 激励视频没有分点位 ID，点位名只进埋点；免广告卡不管它们（用户 12-13 定）。
- 【移植改动】cl_tower 云排行榜（Ranking.OnTowerFloor / MarkTower）→ 本机成绩 Records.data.tower（成绩页「爬塔最高层」）；爬塔称号等用户过目名单再加。
- 【移植改动】浏览器里楼型数据按需读：onLoadFloor 缺数据时先挂「搬运中…」（算 Tower 的暂停）读好再装，装完补上本层该拿的武器（原版同步装，Tower 随后 onEquipChanged）；退塔回合同 / 首页背景同样先读。
- 【移植改动】切后台只把还在塌的碎块折进钱包、落塔存档（原版没有前后台逻辑，Stop() 里 Tower.OnStop）；页面要关了（onDestroy / WebGL 丢了）才 Tower.onStop。
- 【移植改动】不支持激励视频（用户 12-13 定：同原版规则隐藏、不给替代）：通关 / 失败卡、整备里的看视频按钮和说明都不出；巨锤引导卡整张就是看视频的引导，不弹、直接开打（原版没视频时弹卡、点了提示「暂时没有视频」）。
- 【移植改动】进塔时正在新手训练场：233 训练场不存中途存档，先收起训练（Training.stop('home')）；原版 onBeforeEnter 只存合同中途存档。
- 【移植改动】爬塔层开箱 / 捡道具不进 233 自己加的开箱 / 道具成绩（Records.noteCrate / noteBuff，称号用）。
- 【移植改动】TowerCards / TowerPanel 的界面用 DOM 照控件状态画（tower-cards.ts 的 Widget 原样给界面）；整备 / 卡片不进 Popups 的弹窗表，单独算模态（isModal）。
- ~~【M2 前的占位】破城巨锤手持先借大锤的模型 / 姿态 / 视野缩放；右上「超武」方块、整备底栏「超武」不出~~ → M2 已换成 .glb 模型和原版姿态，超武入口和面板已做（浏览器里 .glb 读到之前的头几帧、node 测试没塞模型时仍借大锤）。Props / 墙体爬塔阴影与绘制距离（原版 Props.SetTowerMode、SetRenderDistances）归渲染线。

爬塔 M2（port/tower-m2，原版 2bf27d7）：
- 【原版】TowerFx 的上限不是硬上限：只有 SpawnBurst / Ring / Beam / ArcChain / QuakeZone 查上限，HammerHit、SubExplosion、Shockwave 主环、Arc、拖尾不查；超过以后查上限的函数每次也只淘汰一个，混着刷会一直高于上限（压力场景爆点到 30、电弧到 41）。照搬。
- 【原版】震裂区一帧最多震一次、到寿命那一帧先删再震：3 秒 / 0.5 秒在 60 / 30 / 20 帧都是 5 次，顿帧小步长（dt 0.0025）累加误差会多出第 6 次。照搬。
- 【原版】脉冲钻 Lv10 第二束在主束右边 0.42 米：主束打出的坑半径约 0.7 米，第二束常常穿进坑里打到楼里面（或打空）；Lv10 / 20 / 30 那几下不开保险箱、不算保留楼误伤。照搬。
- 【原版】爬塔蓝焰炮的大招冷却 = skill.cd 10 × 单武器调参 ultCdMul 7.6 = 76 秒（Lv20 −30% 也有 53 秒），比合同模式 10 秒长得多。是原版调参，照搬（出包前重导 TowerTune）。
  → 1c2e7b6（M5tune）ultCdMul 16：160 秒（Lv20 112 秒），而且跨层保留（见下面「同步 1c2e7b6」）。
- 【原版 → 233 改动】右上多了「超武」方块后，16:9 窄屏（568×320、667×375）整屏居中的爬塔顶栏会压住「整备」方块（568×320 约 18 CSS 像素；原版注释也只按 993 宽的安全区设计）。
  方块被压住点不着，233 版在压住时把顶栏往左挪到方块左边 6 像素（不越过左上金币；ui/hud.ts avoidTopRight，只在尺寸 / 缩放变化时量一次）；844×390、1280×590 不叠、不挪。
- 【原版】超武截图（资料/超武与首页入口-截图）里巨锤 1.66×、脉冲钻 0.54× 和 2bf27d7 的 TowerTune 算出来的 1.78× / 4.07× 对不上（截图出自别的数值版本）；233 按 2bf27d7 数据走。
- 【移植改动】破城巨锤模型：原版运行时用 Data/WeaponMeshes 的 Lua 三角面表，233 用 tools/weapons 从同一份 .blend 导出的 .glb（逐三角形一致），Cocos 导入后只取几何、颜色照原版调色板重套。
- ~~【移植改动】巨锤 glow 自发光：233 的材质参数在顶点里，自发光 = 底色 (1.0, 0.84, 0.26) × pulse、8/255 一级量化换网格；MatSpecColor 按 Rec.709 灰度 0.20~~
  → **port/fxcolor 已改成和原版一致**：glow_gold 单独一个材质，自发光色走 uniform = (1.0, 0.76, 0.16) × pulse（不量化、不换网格），F0 按原版运行时 shader 取 MatSpecColor 最大分量 0.25。
  M4 超级武器的 glow 槽照同一个办法（opaqueGlow + glowChannel + setGlowPulse，见第 4 节 port/fxcolor）。
- ~~【移植改动】超武分帧塌落队列（ars_.queueTowerSettle / recordCellsUsed）是 M4：爬塔里范围伤害 / 脉冲强化先照合同走 pendingSettle（下一拍结算）。~~ → M4a 已接（爬塔统一进分帧队列，同原版）。
- 【移植改动】M4 的 9 把超级武器只有数据（注册表照常加载），超武列表照原版显示「第 N 层首领解锁 / 视频解锁」，但点「视频解锁」/「装备」在 glue 里拦下提示「暂未实装」（M1–M2 只开放 1–20 层，正常走不到）。
  → M4a 起链锤 / 集束枪 / 链枷 / 轨道炮 / 打桩机已移植、不再拦；只剩 M4b 四把（空袭 / 黑洞 / 核爆 / 龙卷风）照旧拦。→ **M4b 起 9 把都移植了，兜底去掉**。
- 【移植改动】同步 2bf27d7（合同模式部分）时漏掉的两处，M2 一并补上：火箭弹半径 × 工具范围加成、硬度用 effectivePower；奇点炮伤害 / 半径 × State.UltBoost、硬度用 effectivePower（原版这两处不分模式）。
- 【移植改动】全屏闪光（Hud.ScreenFlash）做成 DOM 层，在提示 / 加载层之上、黑场之下，不吃点击，按真实时间淡出。

爬塔（port/tower，原版 2bf27d7）：
- 【原版】`Tower.lua` 读 `cb_.getAffixes` 回调，但 main.lua 没提供（无影响）。照搬接口。
- 【原版】`TowerTune.Hardness` 用 `pairs(REGION_BUMP)` 连乘，顺序不定（只差浮点末位）；TS 按起始层从小到大乘。
- 【原版】`TowerSave.Equipped(tempSet)` 用 `pairs(tempSet)` 拼临时武器列表，F1 巨锤 + 助推试用同时存在且装备失效时，取哪把顺序不定；TS 按插入顺序（巨锤在前）。
- 【原版】Wall 碎块格子表 `pc[p]` 用 `pairs(d.pieceOf)` 建：`ApplyDamage` 带 maxCells 在碎块中途截断时先掉哪几格不定；TS 按下标从小到大。
- 【原版】集束枪 / 链枷 / `BuildMeshView` 兜底分支把发光倍率当透明度传给 `Mat.Glow(r, g, b, 1.55)`（渲染层，M4 移植时按「不透明自发光」处理，见 TOWER-PLAN §3）。
- 【原版】`Hud.CheckTip`（局内提示 ≤10 字）只打 `[LongTip]` 日志不截断；按钮 / 卡片文案不受这条限制。
- 【原版】main.lua 出生点 `placeAtStart` 用 `Tower.Floor()`，别处用 `Tower.DisplayFloor()`（通关卡没关时两者差 1）。M1 接入时照搬并核对。
- 【原版】写死在 main.lua 的爬塔武器常数（蓝焰 1.65 / 0.72、脉冲 0.65 / 0.85 / 0.45、锤冲击波 1.15、震区 0.45、黄金屋 +5 保险柜、宝箱楼 +3 箱）不在 TowerTune 里，M1 / M2 照抄并注明行号。
- 【移植改动】爬塔存档不写文件：`TowerSave.setStorage` 注入本机存储，键 `chailou233.v1.tower`（不读 TapTap 版 chailou_tower_save.json），JSON 代替 cjson。
- 【移植改动】TowerGrowth 发 `hooks.logEvent`（→ 百度），`Growth.Page` 换成 `TowerGrowth.page` 钩子；`Ranking.OnTowerFloor`（cl_tower 云排行榜）换成 `Tower.setEnv({ onTowerFloor })`（233 本机成绩）。
- 【移植改动】超级武器模块这一轮只有数据（导出）+ 注册表规范化；`SkillCooldown` 是模块函数，阈值照抄在 tower-arsenal.ts（airstrike 103、black_hole 121、nuke 112、tornado 104 行）。没移植 Fire / Skill 的武器 `W.Skill` 用占位函数（保住 `tool.skill`）。
- 【移植改动】TowerCards 用「控件状态对象」代替界面树（文字 / 显隐 / 禁用 / 颜色 / 角标按原版顺序改），界面层照着画；`utf8.len` 不用 `for...of` 遍历字符串（Cocos 宽松编译）。

爬塔 M3（port/tower-m3，原版 2bf27d7）：
- 【原版】爬塔第 21–40 层（大地块）装场地时 `LevelSite.Load(Scene_, def.level, nil, …)` 不传 addCollider：周边装饰楼不挡人（合同模式挡），能走进去。照搬。
- 【原版】第 43 层（食堂与澡堂，源合同 #43）规则是「定向倒塌」，但关卡表这一块没有倒塌落区：塌够 400 格只能判倒偏，通关奖永远是 ×0.7（拿不到 ×1.4）。照搬。
- 【原版】整图里别的地块的楼不在过图时也砸得动：不折现（incomeMul 0）、不算进度、保留楼不保护（protected 只给本层的 keep）；过图途中（walkTransit）只伤得到本层地块的楼，
  走进本层地块外扩 10 米或者打中本层楼（有伤到）就结束过图。isCurrentTowerPlotWall 按 Tower.DisplayFloor() 判，placeAtStart 按 Tower.Floor()（M0 已记）。照搬。
- 【原版 → 233 改动】District.WakePlot / Update 的本层主楼按格数排用 table.sort（不稳定，同格数的先后原版不定）：233 用 lua-compat.ts luaSort 复现 Lua 5.4 ltablib 的 auxsort
  （rnd = 0、区间 < 100 时确定），先后和原版一样（level-site-tower 对拍逐步一致）。合同模式那处按距离排的照旧用稳定排序（第 6 节楼和地块那条）。
- 【移植改动】原版 2bf27d7 District 建网格那一步改成「攒满 2 毫秒再让出」、Yield.deadline：233 照旧每块让出一次（只影响分帧节奏、不影响结果；合同模式分帧步数不变）。
- 【移植改动】整图的树 125 米 / 远景 240 米绘制距离（原版 StaticModel.drawDistance）：233 的静态清单按 64 米格子合成大网格，距离记在 DecorSpec.drawDistance、渲染层不按它剔除
  （树已合批，绘制次数影响小）。代理 170 / 道具 68 / 冻结外观 165–195 米由 render/render-dist.ts 按镜头到包围盒中心的距离每 6 帧开关渲染器（Cocos 没有逐模型绘制距离）；
  活着的格子楼只开关投影、不按距离剔除（都在按栋激活的 25 米附近，原版 165 / 195 米本来在雾外）；原版的逐模型阴影距离 42 米不单独设（高画质全局阴影距离就是 42）。
- 【移植改动】爬塔阴影级联（原版 applyLighting towerMode：2 级、46 米）：233 不改（高画质本来 2 级 42 米、中画质 1 级 30 米；不碰 look.ts）。
- 【移植改动】拆平底坪（原版 MarkTowerPlotCleared 直接换那个节点的材质）：233 底坪合在静态清单里，整图里每块单独一组 plot<号>，通关时把这组藏起来、另装一份拆平色的。
- 【移植改动】指路光柱（原版 Mat.Glow(1.0, 0.84, 0.22, 0.36) 半透明自发光）：233 按 glow 走 addStaticModel，屏幕空间混合后偏淡（奶白带黄），没有原版截图对照；
  光柱在 185 米雾外看不见（原版同一套雾，开局常在 200 米外）。
- 【移植改动】「直达下一栋」：原版 104 宽、左右各 12 内边距，13 号粗体五个字放不下，截图（资料/爬塔验收/M3r3截图/m3_10）里折成「直达下一 / 栋」两行；233 不换行。
- 【M1 移植错误，M3 修】碎渣 / 塌落折现原版是 `wall.incomeMul or 1`（Lua 里 0 不算假，保留楼 / 整图别的地块 incomeMul = 0 → 不折现），233 写成 `|| 1` 把 0 当成 1，
  爬塔保留楼的碎渣照样进钱。debris.ts / collapse.ts 改成 `?? 1`；合同模式 incomeMul 从不为 0，不受影响（合同测试全过）。
- 【移植改动】M3 开放到第 80 层后，第 30 / 50 / 60 / 70 / 80 层 Boss 卡的「解锁<武器>」和失败卡 / 整备战前助推的「试用<武器>」会指向 M4 还没移植的超级武器（雷霆链锤、集束爆破枪 …）：
  tower-glue 拦下提示「暂未实装」、不拉视频（同 M2 超武面板的兜底）；M4 移植完去掉。→ M4a 起这 5 把放行（towerSuperPorted 读注册表的 arsenalPorted），M4b 四把照旧拦。→ **M4b 起全部放行，拦截代码去掉**。
- 【移植改动】浏览器里大地块 / 整图开打前先把这块地（整张图上没拆平的地块）用到的楼型二进制读好（「搬运中…」遮罩挡着，算 Tower 的暂停），原版同步读本地文件。
- 【233 版省内存，原版没有】整图（41–80）冻结楼时：一格没拆的退回代理（样子一样，走近照样重建）、整栋拆空的（emptyDone）不留冻结外观，只有拆了一部分的留冻结外观
  （District.leanFreeze，只在整图模式开）。原因：233 的冻结外观是带 1.5 倍余量的动态网格、JS 里还留一份，实测每栋约 3.5 MB，整图走一个区段冻结上百栋会吃掉几百 MB；
  原版冻结外观只在显存里。对玩法没有影响（状态 frozen / proxy 对激活、量方一样）。对拍测试照原版（默认关）。

爬塔 M5 前半（port/tower-m5，原版 2bf27d7 / 1ffe03b）：
- 【原版】无限层（121 起）顶栏、通关卡、首页小字都只写真实层号（「第121层 · …」「第 130 层 通关！」「第 162 层 · 最高 161 层」），不写第几圈（Hud / TowerCards / Home 里没有圈数，
  M5floors 截图同样）。照搬；圈数只在 233 版自己的成绩页「爬塔最高层」写（「无限第 k 圈 · 第 N 层」，用户 12-13 定）。
- 【原版】第 81–120 层 lot / park / town 交替（81–83 厂区、84 小镇、85 厂区、86–87 小镇、88 厂区、89–91 大地块 …），整图只有「同区段 + 同一张图 + 同一个 cleared 键」三样都一样才同图换层，
  图一换就重装整张图（带「搬运中…」）：主线 + 无限 3 圈一路打到第 240 层整图共装 64 次（node 全流程实测）。照搬。
- 【原版】无限圈每层照抄 81–120 对应那一层的层型：黄金屋 / 极脆层还在原位置（第 124 / 127 / 164 … 层，0 词缀、黄金屋 45 秒），精英 / Boss 固定 3 词缀；
  Boss 解锁只认 unlockFloor 正好相等，无限圈的 Boss（130 / 140 …）卡上没有「解锁」，只有「Boss奖励×2」和免费升级（和 m5_11 一致）。照搬。
- 【原版】「只留当前圈和上一圈」的当前圈按「下一层」算：TowerSave.PruneEndless 在开打、读档和通关推进下一层（OnReached 里 nextFloor）时清，
  所以打完第 160 层（下一层 161 是第 2 圈）还不清；打完第 200 层（下一层 201 第 3 圈）就清掉第 1 圈的 endless_1_* 和第 121–160 层的 adUsed，打完第 240 层再清第 2 圈。照搬。
- 【原版】「爬塔·结算」页面（233 → 百度虚拟页面 /tower/result）只在整备关掉回到通关卡 / 失败卡时报（Tower.ClosePrep 第 1846 / 1855 行）；弹通关卡、失败卡本身不报。照搬。
- 【原版】调试 TowerWin（main.lua 第 5265 行）只调 Tower.OnReached、不塌楼，通关卡「碎渣 +0」；233 调试口 towerWin 会先 crumbleTowerRest 把整栋塌掉折现
  （第 90 层一栋超高层折出 585 万金币，是原版碎渣公式 value × vol × incomeMul 的正常结果）。M5 截图 / 全流程测试照原版直接 Tower.onReached，通关卡金币和原版截图逐个对上
  （第 90 层 +63,235、第 120 层 +74,331、第 130 层 +89,777）。
- 【移植改动】第 90 / 100 / 110 / 120 层 Boss 卡「解锁空袭信标 / 打桩机 / 龙卷风 / 核爆弹」同第 30 / 50–80 层：原版 2bf27d7 九把都已实装，看视频解锁后直接装备；
  233 武器本身 M4 才移植，tower-glue 拦下提示「暂未实装」、不拉视频、不解锁（超武面板对应行同样拦）。M4 移植完去掉。→ **M4b 已去掉**（看完视频直接到手，同原版）。
- 【移植改动】原版 F90 / F110 的模块短名在 2bf27d7 之后的 e62d4ed 改成「空袭标」「风刃枪」（M5floors 截图3 的 m5_03 / m5_06 是新版）；233 按 2bf27d7 导出数据写「解锁空袭信标」「解锁龙卷风」，出包前重导数值时跟着变。
- 【M1 起的界面问题，M5 修】「搬运中…」遮罩的金边面板一直画成屏幕顶上一整条（ui/tower.ts：show() 切显隐时把 display 清成 ''，盖掉了写在遮罩层上的 flex 居中；
  M1 的 16_loading、M3 的 01_f21_loading 截图都是这样，当时没和原版对出来）。原版 Hud.SetLoading 是屏幕正中一个小金边面板（m5_08）。改成遮罩里再套一层绝对定位的 flex，面板居中。
- 【移植改动】浏览器里按需读楼型时「搬运中…」会挂好几秒，Tower 在 onLoadFloor 返回后就发本层的开场提示（词缀 /「第N层·首领」），提示条叠在遮罩面板上、多半等不到遮罩收就过期了
  （原版同步装完才弹，和遮罩不会同时出现）。233 在界面层（ui/DomUi.ts）遮罩挂着时先按住提示条、遮罩收了再照常显示，时长从那时算；只在爬塔遮罩时生效，合同模式不受影响。
- 【测试工具】整局测试的「杀进程重开」（tools/tests/_game.mjs newGame keepStore）原来先 State.reset()（会顺手存一份默认存档）再读档，盘上的合同存档被默认档盖掉，
  连杀两次时第二次读到的是默认档（M5 全流程测试第 57 层查出来的；游戏本身开机不 reset，不受影响）。改成读完把原样放回。

爬塔 M4a（port/tower-m4a，原版 2bf27d7）：
- 【原版】main.lua 第 1340 行 cancelWallSettle：`local targetQ = (onlyQuota == ars_.NO_QUOTA) and nil or onlyQuota`——Lua 的 `a and nil or b` 恒等于 b，传 NO_QUOTA 时 targetQ 还是 NO_QUOTA：
  无配额任务（job.quota 是 nil）删不掉、塌落飘字状态不清、markClean 时不同步 settledDmgSeq / settledSolid（不是 markClean 时还会把 NO_QUOTA 当配额「作废」掉）。NO_QUOTA 只在 markClean 的两处传进来
  （ctx.Settle 显式 0、enqueueSlicedSettle cap ≤ 0），正常流程走不到。照搬（settle.ts 注明）。
- 【原版】5 把 M4a 武器的 ctx.Damage 都传 `hitX = hp.x`（世界坐标），而 Wall:ApplyDamage 的 hitX 要格子下标；它们每次都带 maxCells，走 damageWallSelective（不看 hitX），所以没出事。
  要是哪次不带 maxCells 走到 ApplyDamage，原版会按世界坐标当下标索引越界报错（模块被停用）；233 越界是 undefined、直接跳过直击格。照搬（M4b 四把不传 hitX）。
- 【原版】集束枪粘弹的发光核 `Mat.Glow(1.00, 0.22, 0.01, 1.55)`、链枷甩球发光带 `Mat.Glow(1.00, 0.10, 0.08, 1.7)` 把发光倍率当透明度传了（M0 记过）：Urho 里透明度 > 1 就是不透明，
  233 按「不透明 + 自发光」：opaqueGlow(glowChannel(键, glowWarm(r, g, b)), r, g, b, 粗糙 1, 金属 0, 高光 0)（fx-root.ts opaqueMatGlow）。
- 【原版】链枷 Fire 第 154 行用 `W.colors.iron`（不存在），光束恒用兜底色 (0.45, 0.48, 0.52)。照搬。
- 【原版】打桩机射线第 120 行用 `W.tool.range`（不乘范围加成，别的武器都乘 b.range）。照搬。
- 【原版】集束枪的 W.colors.glow (1.00, 0.22, 0.01) 和模型 VIEW_SPEC.glowRgb (1.00, 0.20, 0.01) 不一样：建材质用后者、每帧呼吸用前者（Tools.lua collectArsenalGlows）。照搬。
- 【原版】碎块格子表 pieceCells 用 pairs(d.pieceOf) 建（Wall.lua 第 317 行，碎块内先后不定）；超武每次 Damage 都带 maxCells，截断常落在碎块中途，先掉哪几格原版自己也不定。233 按下标从小到大，
  对拍时把原版的排成按下标（tower-arsenal-m4a 注明）。
- 【移植改动】settleStructure 爬塔分支原版给 SolveSupport 12 毫秒期限（超时把碎块多算的那一两轮推到下一帧、跨楼支撑的楼进队列）：233 的 solveSupport 一口气算完（只影响一帧里碎块楼的那一两轮，
  外壳楼巨锤一锤塌很大一块时可能多花几毫秒）。
- 【移植改动】原版 ars_ 的表是弱键表、用 pairs 遍历（同一帧多栋楼的 deferSettle 同时到期时谁先进队不定）：233 用 Map（按插入先后）。对拍剧本避开了多栋同帧到期。
- 【移植改动】时间预算（每次 6 毫秒、整帧 18 毫秒）原版用 os.clock（CPU 时间），233 用 performance.now（墙钟）。只影响一帧里分析 / 抠格做到哪儿停（格数预算不变）。
- 【移植改动】Collapse 爬塔版建块预算（原版 Collapse.Update 第 469 行 flushBudget：这一帧 Lua 已经用了 4 毫秒就 0、否则 2 毫秒，连延两帧兜底放行）没跟：233 照旧每帧 5 毫秒。
- 【移植改动】Lua 多返回值：ctx.Damage / DamageBox 返回打碎格数，第二个返回值 { destroyed, damaged, blocked } 放 ctx.lastDamageInfo；ctx.Settle 返回 [掉了几格, 合计]。
- 【移植改动】超武 .glb 第一次装备时才读（懒加载，巨锤照旧开机读）：读到之前手上是原版 buildFallbackModel 那个占位（黑钢长方块 + 手套），读到换掉（浏览器里通常一两帧）。
- 【移植改动】Tools.lua 的 W.AnimateView 钩子没搬（原版 9 把都没用到）。
- 【移植改动】ctx.Toast 的颜色是原版 { r, g, b, a }（0–255）时换成 CSS rgb()；ctx.PullDebris 走 CtxEnv.pullDebris，233 碎渣还没有球形吸附（M4b 黑洞 / 龙卷风要补）。→ M4b 已补（debris.ts pullSphere）。
- 【移植改动】M4a 起爬塔塌落 / 范围伤害 / 塌落砸击都进分帧队列（原版如此），整局测试里的随机数序列跟着变：game-tower-m2 的挑格辅助会挑到朝屋里的面 / 背后太薄的墙，
  改成挑站位在楼外的、脉冲强化每级最多换 20 个格子直到出现该级那一下；game-tower-m3 第 30 层 Boss 卡「解锁链锤」从「暂未实装」改成看完到手。

爬塔 M4b（port/tower-m4b，原版 2bf27d7）：
- 【原版】黑洞 Lv10 的内爆半径 4.5 → 5.5 米（black_hole.lua 第 187 行 `bh.level >= 10 and 5.5`），等级说明只写了「吸附与剥蚀范围扩至 8 米」：说明里没写的加成。照搬。
- 【原版】核爆 drainSliceQueue 的 settledAdded 恒为 0（第 527 行声明后没再加），返回值第二项、软上限里那一项都没用；tool.frameSoftCap = 1850（第 55 行）没被读（软上限写死 1500 / 最后 3 帧 2400）。无影响，照搬。
- 【原版】空袭立面上的 4 个预警圈按第 1 / 3 / 6 / 8 枚航弹的落点放（airstrike.lua 第 545 行 `min(bombTotal, idx)`）：Lv10 起 12 枚时只预警左半边的落点，右边 4 枚没有提前的圈（落弹时照样有各自的落点圈）。照搬。
- 【原版】四把的 W.levels[20 / 10].skillCd 和 W.SkillCooldown 函数各写一份阈值（TowerWeapons.SkillCooldown 有函数就走函数，levels 里那份不起作用；两份现在数值一致）。照搬（M0 已把函数阈值抄在 tower-arsenal.ts，install 再覆盖一次，同值）。
- 【原版】_shared.lua IsPaused 只在 Tower.IsPaused 时才查过图 / 通关卡背面，而 main.lua 本来就只在「正在打」或「通关卡背面」时调持续体 Update，四把模块里的 IsPaused 正常流程下恒为假（双重保险）。照搬（setM4bEnv 的 towerState）。
- 【移植改动】特效节点：原版每个零件一个场景节点（Scene_ / ArsenalM4bFx / <武器>Fx 下 StaticModel，叠加 NoTextureAdd 或 PBR 纯色，不投影），233 是纯逻辑节点树（arsenal/fx-scene.ts，字段 / 方法照 Urho Node），
  主循环每帧按父子变换算成世界坐标的 FxInst，接在 TowerFx 后面同一层合批（叠加一次、不透明一次绘制；圆环 = TowerFx 的躺平圆环，参数同 _shared.lua GetRingModel）。
  父节点缩放四把里恒为 1，分量相乘和 Urho 的整矩阵一样（对拍逐帧比了世界位置 / 四元数 / 缩放）。不透明零件（黑洞暗核、龙卷风石块、航弹 / 手雷 / 核弹弹体、信标罐）走特效合批的受光材质。
  叠加颜色同 TowerFx（port/fxcolor 的叠加近似）。
- 【移植改动】_shared.lua 的 BeginStepTimer / GetStepExtMs / maxStepMs（os.clock 调试统计）不搬，GetStats 里 maxStepMs 恒 0；TriggerFlash 没有 ctx.Fx 时自建 UI 面板的兜底不搬（233 一定走 ctx.Fx.ScreenFlash → 全屏闪光 DOM 层，
  Hud.ScreenFlash 把时长夹到 0.05–0.45、不透明度 ≤0.85，同原版）。闪白计时（HasActive 用）照搬。
- 【移植改动】Shared.SpawnChips / SpawnDust 的随机数走 Math.random（原版和 Debris 共用 math.random，233 的 Debris 有自己的 random）：分布一样、参数逐个照抄（对拍时两边装同一个 LCG 逐个比）。
- 【移植改动】模型：原版运行时三角面表 Data/WeaponMeshes → .glb（tools/weapons 导出，逐三角形一致）；BuildView 照原版自建调色板，glow 槽 P.MakeGlow（Tools.MakeGlowMat）→ opaqueGlow + glowChannel('<id>.glow')，
  每帧 colors.glow × 呼吸（同 M4a）；两只手套（主手 + foreGrip）。.glb 第一次装备时才读（同 M4a）。
- 【移植改动】ArsenalShared 从 arsenal-frame.ts 挪到 game/tower/arsenal/shared.ts（arsenal-frame 照旧导出）：武器模块要用 Boss 配额，直接 import arsenal-frame 会经它绕回注册表（tower-arsenal → arsenal/index → 武器 → arsenal-frame → tower-arsenal）。
- 【移植改动】ctx.scene（makeCtx 第 2601 行 = Scene_）换成 setM4bEnv 注入的 FxScene；Shared.IsPaused 读的爬塔状态同样注入。
- 【移植改动】M1–M4a 时没移植的超级武器在超武面板「视频解锁」/「装备」、Boss 卡「解锁<短名>」、失败卡 / 整备战前助推「试用<武器>」拦「暂未实装」：9 把都移植了，拦截去掉（同原版直接看视频）。

同步原版 2bf27d7 → 1c2e7b6（port/sync129，2026-12-14，合同模式 + 爬塔）：
- 【原版问题，233 没照搬，待用户 / 主会话定】**Wall.lua 的 LOSS_BY_CS 缓存**（15d2c5f 起，2bf27d7 / 1c2e7b6 都有，port/sync127 时漏看了）：按格子尺寸缓存「材质 → 横向支撑衰减」，
  表在这个尺寸**第一次求支撑时**按当时的 Config.Materials 建好；solveSupportCore 查表是 `effLoss[mats[j]] or 砖的衰减`，不补查。城市包楼的材质是建楼时 Synty.RegisterMaterials 按楼注册的
  （roof / slab / col / glass / stair / inner 的跨度和砖不同），所以这次启动里**后建的楼**这些材质一律按砖算，同一栋楼的塌法随前面建过哪栋楼变
  （roof-float 里第 2 栋 syn_bungalow：单独建开局钉住 46 格，先建过任意一栋楼再建是 426 格）；只读分析器（爬塔超武）走 lossOf 会顺手补进表，补过以后又对了。
  原版 feat/tower **3f29302（WIP，还没进 origin/main）已经改成按需补查**（注释「避免后注册材质命中旧 LOSS_BY_CS 缓存误用 brick 跨度」），结果和 233 每栋楼自己的 palLoss 一样。
  233 没复现这个随启动历史变的结果（要照搬得按材质注册先后做一张全局表、再按「第一次求支撑」的时机冻住）；对拍时原版那边每栋楼前清空这张表（roof-float 注明）。要照搬请告诉我。
- 【移植改动】resolveAnchors：原版用 pairs 遍历钉子（顺序不定）；保住哪些格子和顺序无关，233 孤立小块按下标从小到大查。只有「孤立小块被前面的小块顺带保住、不用再查」时，
  只读分析器记的工作量和原版差 8 的倍数（只影响超武分帧塌落在哪一步让出，不影响掉哪些格子）；tower-wall-analyze 对拍时把原版的钉子表也按下标遍历。
- 【原版】4f66ffd 之后开局钉子只剩「连着真支撑的那一片」：屋檐 / 雨棚 / 广告牌底下拆空会整片掉（以前挂在半空）；合同模式手感跟着变（第 2 单小平房外壳楼就有 46 格钉子）。照搬（原版修的就是这个）。
- 【原版】ea83b40 注释说「0.25 米建筑严格不变」，但核爆切片现在一律带 maxCells（这一帧剩下的预算），0.25 米楼上的核爆也从 Wall:ApplyDamage 改走 damageWallSelective，结算路径其实变了。照搬。
- 【原版】链枷截断上限里的半径倍率用没放大的 ballR，打桩机用放大后的 effRadius（两把口径不一样）。照搬。
- 【原版】_shared.lua 的 Shared.TargetCellInfo 先 pcall(require "Game.TowerArsenal")，一定成功，后面那份兜底实现走不到（兜底里「命中保留楼」那一支也和 TowerArsenal 那份略有不同）；233 只留一份（arsenal/util.ts）。
- 【原版】轨道炮末端爆裂注释写 0.22 秒，代码是 0.20 秒。照代码。
- 【原版】f0f143e 后爬塔大招冷却很长（M5tune ultCdMul：蓝焰 160 秒、黑洞 73.5、空袭 163.5、龙卷风 288、核爆 960 秒 = 16 分钟，核爆 Lv10 704 秒），本次启动里跨层 / 退塔 / 回首页 / 打合同都按真实时间接着走
  （关掉游戏就没了，原版也不存盘），整备 / 卡片 / 过图不再冻结，只有暂停菜单开着 / 正在看视频时冻结。照搬。
- 【原版】f0f143e 也碰了合同模式：startContract / 自由拆 / 开合同板的 ars_.clear(true) 以前就不清合同的冷却，现在 ultCd 一律读当前武器那份（以前拿着超级武器或在塔里时置 0）。合同冷却 10 秒、几乎看不出差别。照搬。
- 【原版】整备武器行「X 分 Y 秒」四舍五入，技能按钮 / 技能键 m:ss 向上取整：同一时刻整备写「1 分 14 秒」、技能键可能是「1:14」。照搬。
- 【移植改动】原版 GameDebug.ResetUltCd(clearAll)、TouchPad.Debug.skillText 是调试口，233 没有对应的调试口（截图脚本直接清 skillCds），不搬。
- 【测试】`npm run export-lua` 读的是原版**工作区**（`../TapTap/maker工程`），那边常在别的分支上有没进 origin/main 的 WIP；同步时一律从快照导：
  `MAKER_REV=<提交> lua tools/export-lua.lua .cache/maker-<提交> assets/scripts/game/data`（快照由对拍测试 / export-tower 按 pin 自动 git archive）。

## 7. 233 平台验收（port/plat，2026-12-11 夜）

产物：`build/233/game-20261211-234810.zip`，6,828,227 字节，MD5 `c276d8dfd25610b8129152e82027d07b`，`bundle-check`：`bundle=ok`（327 个文件，无 sourcemap / 源码 / Mock / 中文路径）。
没配百度站点 ID、appKey / cpId 时构建的（统计静默、免广告卡入口不出）。

| 项 | 结果 | 证据 |
|---|---|---|
| D1 激励视频 | 通过（本地 Mock） | `tools/tests/rewarded-sdk.test.mjs` 20 个回调分支；`scenarios/ads.mjs`（支持 / `--ad none`） |
| A3 存档 | 通过 | `scenarios/persist.mjs`：切后台马上写中途存档，渲染进程崩掉后重开「继续施工」，格子 / 金币 / 工期一致 |
| E4 出错兜底 | 通过 | `scenarios/fatal.mjs`：单帧出错不弹；每帧出错 2 秒、WebGL 丢失、启动内存不够弹「重新加载」并上报，能恢复 |
| D4 统计 | 本地通过，真实请求没测 | `scenarios/analytics.mjs`：34 条命令 21 种事件，无隐私字段；站点 ID 没填，hm.js / hm.gif 真实请求待建站后在 233 预览里看 |
| D5 / A4 | 通过 | 0 个外网 / TapTap 请求；7 个界面和包内文案（`compat-check`）没有排行榜 / 兑换码 / 社群 / QQ 群 / TapTap |
| C1 / C3 / C4 | 通过 | `tools/acceptance/masks.mjs` 844×390 / 568×320 / 1024×768：15 个弹窗蒙层铺满（四角四边亮度比 0.27–0.41），0 个按钮出屏 / 被裁 / 进安全区；`preview233.mjs` 10 个参考机型 0 横向溢出、0 控件进安全区 |
| F1 / F2 | 通过（静态） | `tools/compat-check.mjs`：9 个 JS 语法都在 Chrome 80 / Safari 15 以内，无基线以上 API / CSS |
| E1 / E2 / E3 | 本机通过 | `scenarios/perf.mjs`（844×390@3，Mac GPU）：启动 2.5–2.7 秒；贴图显存 1MB；JS 堆最高 127–171MB（#80）；三次实测浏览器 rAF 一直 60 帧，引擎出帧在 45–60 之间跳、哪一单都出现过（每帧 JS 只要 1–3 ms，是 Cocos 节拍器对齐跳帧，不是算不过来） |

有意保留的偏差：
- 合同书 / 验收单正文在矮屏（高 ≤393）上要往下滑才能看完，233 预览把滚动区里看不见的那几行字算成「文字触及底部安全区」（实际被纸面裁掉，按钮都在安全区内）。
- 触控面板按键自己的安全区是左右 18、底 14（同大海捞针，按键离边近好按）：844×390 下按键圆盘离边都 ≥ 47 / 21；568×320 出手键离右边 46 px。

未验证项（真机 / 平台才能验，不能算通过）：
- 真实激励视频：233 App 里的支持性、填充、播放、status 4 到账、播放中静音、切后台回来；慢网络下 10 分钟兜底。
- 永久免广告卡：appKey / cpId 没填，入口不出；真实支付、取消、结果未知、保存失败重试只能在 233 App 里验。
- 百度统计：站点 ID 待主会话建站后填进 `tools/build.mjs` 的 `DEFAULT_BAIDU_TONGJI_ID`，再在 233 预览里确认 hm.js 用本游戏 ID、hm.gif 有 pv 和启动事件。
- 低端安卓（2–3GB 内存、Mali / Adreno 入门 GPU）上的帧率和内存；iOS Safari 15 实机；Android WebView 80 实机（只做了静态兼容复查）。
- 无头 Chrome 里 Cocos 引擎出帧偶尔只有 45–55（rAF 60）：真机上是不是同样跳帧没测。

遗留风险：
- `publish.json` 还是大海捞针的内容（名称、图标、截图、包地址、简介），提交前必须整份换成拆楼的（主会话维护）。
- `.233-agent/skill-offers.json` 里有骨架带来的大海捞针作品记录，建新作品时以 CLI 实际绑定为准。
- 原版 bf6a7dc 的光墙 / 粉碎机招牌 / 首页问新手教程在 port/sync 分支跟进，合并后要重跑上面的验收（`sh tools/acceptance/run-all.sh`）。

同步 2bf27d7 复验（port/sync127，2026-12-13，`sh tools/locked-build.sh` 的 build/web-mobile）：
- `npm test` 46/46、`npx tsc --noEmit`、`-p tsconfig.ui.json`、`npm run check:logic` 全过；新测试 hud-floats / game-training-restore / game-skill / game-sync127，training 加靶子复原 + 埋点 73 条对拍。
- masks（844×390 / 568×320 / 1024×768）：17 个弹窗（新加待领列表 cratePend、「获取工具」）全部铺满、0 个按钮出屏 / 被裁 / 进安全区；
  首页、局内 HUD、带「待领」的 HUD、自由拆 HUD 的按钮都在安全区外。第一次跑查出首页「要不要新手教程」卡片跑到左上角、「先不用」压进左侧安全区 5 px
  （show() 清掉了遮罩的 flex，port/sync 带来的），改成绝对定位居中后通过。触控「技能」键离边 ≥ 95 / 113（只报告）；568×320 出手键离右边 46（老样子）。
- 场景：ads（看完 / 关闭 / 跳过 / 失败 / 宽限 / busy）、ads --ad none（9 个点位全不出）、persist、fatal 全过；analytics 过（42 条命令无隐私字段，新事件 funnel/new_user、ui/tutorial_ask、ad/timing 都在）——
  场景原来断言 0 个外网请求，fa6ed43 把百度站点 ID 写进构建默认值以后页面会去拉 hm.js（run.mjs 拦下不发），这条场景一直挂着；改成只放行本站的 hm.js，别的照样不许。
- 截图：`node tools/browser/run.mjs tools/browser/sync127-shots.mjs`（手机 844×390@2 / 电脑 1280×590）→ `.cache/sync127-shots/<mobile|pc>/`，17 张。
  和 `资料/检查截图-1.0.22`、`资料/合同条收起-截图` 对过：提示条、自由拆「首页」位置、收起的合同条一致；1.0.22 截图里的提示条更宽（约半屏），2bf27d7 代码里文字定宽 230
  （原版注释：1.0.20 真机不给宽度会压成只剩 ▲），233 按代码走，**宽度待和原版真机对一眼**。

爬塔 M1 验收（port/tower-m1，2026-12-13，`sh tools/locked-build.sh` 的 build/web-mobile，337 个文件；新 .ts 的 .meta 都是 Cocos 生成的 `importer: typescript`）：
- `npm test` 53/53（新 game-tower：首页进塔一路打到第 20 层、失败不清档金币保留、切后台 / 杀进程余额不丢、零合同能看爬塔视频、towerHpMul 比例、合同统计 / 成就 / 成绩零污染、提示 ≤10 字、
  不支持视频；ads / rewarded-sdk 改成 16 个点位）；`npx tsc --noEmit`、`-p tsconfig.ui.json`、`npm run check:logic` 全过；M0 的 tower 对拍照样过。
- masks（844×390 / 568×320 / 1024×768）：24 个弹窗（新加通关 / 整备武器 / 整备技能 / 失败 / 巨锤引导 / 三选一 / 搬运中 7 个）全部铺满（四角四边亮度比 0.24–0.41）、0 个按钮出屏 / 被裁 / 进安全区；
  新加「首页（无限爬塔）」8 个按钮、「爬塔 HUD」6 个按钮都在安全区外。
- 场景：ads 过（新加：爬塔 7 个点位零合同也能看、免广告卡不管；失败卡「看视频续 30 秒」看完剩 29.9 秒、占 1 次）；ads --ad none 过（通关卡 / 整备 / 失败卡没有看视频按钮和字样，巨锤引导卡不弹，showAd 0 次）；
  persist 过（新加：爬塔砸出 30 金币切后台马上落 chailou233.v1.tower，渲染进程崩掉重开塔钱包 30 不丢、首页「从第 1 层开拆」、合同照样「继续施工」）；analytics、fatal 照样过。
  run.mjs 的「崩掉重开」改成先崩旧页 → 开新页 → 关旧页（原来先关旧页，第二次崩会 Connection closed）。
- 截图：`node tools/browser/run.mjs tools/browser/tower-shots.mjs`（手机 844×390@2 / 电脑 1280×590）→ `.cache/tower-shots/<mobile|pc>/`，18 张，0 页面报错、0 条超长提示。
  和 `资料/超武与首页入口-截图`、`首页无限爬塔-截图`、`爬塔验收`、`手机实录-原版/adb/08_tower_*` 对过：首页（主按钮变窄 + 橙色「无限爬塔」、「从第 1 层开拆」/「第 N 层 · 最高 M 层」）、
  第 1 层开局机位 / 顶栏 / 工具栏、通关 / 失败 / 整备武器 / 整备技能面板排版一致；差别：手持是大锤模型（巨锤模型 M2）、右上少「超武」方块和整备底栏「超武」（M2）；
  原版 `爬塔验收` 里的 M1 截图是早期 80% 达标版本，现在按 2bf27d7 是 100%（96% 起自动塌完）。
- 没验：真机触控手感、低端机爬塔帧率（街边换楼不重载场景，没单独测）；1–20 层在整局测试里是每层整栋拆光、让主循环自己判达标打通的，
  浏览器截图用调试接口 towerWin 快进、只在第 1 / 2 / 9 / 20 层实际开打，没有人手一层层砸完。

爬塔 M2 验收（port/tower-m2，2026-12-13，`sh tools/locked-build.sh` 的 build/web-mobile，341 个文件；新 .ts / .glb 的 .meta 都是 Cocos 生成的，没有 `importer: "*"`）：
- `npm test` 56/56（新 game-tower-m2、tower-fx、tower-titles；tools 加爬塔模式对拍；game-skill 跟着冷却分开记改读法）；`npx tsc --noEmit`、`-p tsconfig.ui.json`、`npm run check:logic` 全过；合同 / M0 / M1 测试全过。
  · TOWER-PLAN M2 ① 巨锤 1 段（含第 1 层试用）硬度 5、2 / 3 段 6；无冷却（出手冷却恒 0、攻击键无倒计时，3 秒连点 7 锤只受动作长短限制，大锤同样点法 6 下）；0.45 秒点按缓冲（收招期间点一下自动补出、超过不补、弹层打开清掉）；
    每 3 锤冲击波（0,0,1,1,1,2）、蓄满必出并重新数、Lv10 ×1.5、Lv20 每 2 锤、Lv30 震裂区 3 秒跳 5 次；② 大锤 Lv1→30 升级价 / 加成、9 项技能 Lv0→满级价格逐级对拍 TowerTune，
    效果接进出手（伤害、半径、出手节奏 × SwingMul、移速、暴击率、承重克星、限时、招财、宝箱运气）；③ tower_free_up / tower_overdrive 看完发奖、关闭 / 失败不发奖不计次（node 整局 + 浏览器 ads 场景）；
    ④ 技能键放蓝焰炮大招，冷却 = skill.cd × ultCdMul（76 秒）、整备开着冻结、Lv20 −30%、Lv30 三发，和合同那份分开记；火箭攻击键倒计时给触控面板。
- 浏览器：`tower-m2-shots`（手机 844×390@2 / 电脑 1280×590）→ `.cache/tower-m2-shots/<mobile|pc>/`，13 张，0 页面报错；`tower-shots` 25 张（加了超武呼吸两帧、超武两页、从整备进 / 局内进返回）→ `.cache/tower-shots/<mobile|pc>/`，0 页面报错；
  masks（844×390 / 568×320 / 1024×768）26 个弹层（新加超武·超级武器 / 巨锤进阶）全部铺满、0 个按钮出屏 / 被裁 / 进安全区，爬塔 HUD「超武」方块顺序对、不进安全区、不被顶栏压住
  （第一次跑 568×320 顶栏压住「整备」，按第 6 节改成让开后通过）；ads 过（新加 tower_free_up / tower_overdrive 关闭 / 失败 / 看完）；ads --ad none 过。
- 和原版截图对照：
  · 巨锤待机（01）对 手机 08_tower_1 / hammer_tap.png：位置、大小、角度一致；金色偏暖黄、发光菱形淡黄；暗钢比手机略亮略蓝（光照 / 校色那一路）。
  · 轻点（02）对 hammer_tap.png / 08_tower_2：贴墙圆环 + 闪光 + 碎块，一致；蓄力（04 / 05）对 08_tower_4：横握举锤姿态一致，glow 最高 ×4.2。
  · 蓄满砸中（07）对 hammer_charged.png / 08_tower_6：多圈同心环 + 闪屏 + 冲击波，一致；233 的圈更黄更饱和、更亮（叠加特效 screen 近似 + 高画质泛光），原版偏白金——记给校色那一路。
  · 火箭攻击键（11）对 rocket_cooldown.png：暗扇形 + 蓝圈 + 秒数 +「砸」，一致。
  · 超武两页（06a / 06b / 13a）对 super_list / super_hammer / hud_super_open：排版、页签、说明条、行内容、巨锤卡片一致；倍率数字不同是截图出自别的数值版本（第 6 节）。整备武器页（05）对 prep_weapons：底栏紫色「超武」一致。
- 没验：真机触控手感 / 帧率（特效峰值实测 16 个实例，压力场景 150 个）；手机实录里「发光菱形不往外扩散」——233 高画质泛光会让 ×4.2 的 glow 外溢一点，中 / 低画质没有泛光，要真机对一眼。

爬塔 M3 验收（port/tower-m3，2026-12-13，`sh tools/locked-build.sh` 的 build/web-mobile，341 个文件；新 .ts 的 .meta 是 importer typescript，构建后没有 `importer: "*"`）：
- `npm test` 58/58（新 level-site-tower、game-tower-m3）；`npx tsc --noEmit`、`-p tsconfig.ui.json`、`npm run check:logic` 全过；合同第三到五章对拍（level-site 60 单、district 5 单两遍、district-steps）、
  M0–M2 的爬塔对拍和整局测试全过、结果不变。
  · TOWER-PLAN M3 ① 每区段抽 3 层实打：第 21 / 26 / 30 层（大地块）、41 / 42 / 43 层（厂区整图）、61 / 62 / 70 层（小镇整图），主循环自己按 96% 判达标 → 塌光 → 通关卡；
    ② 41–80 同区段换层不重载：整图只装一次（towerWorldLoads 不变）、District 的楼还是那些对象、失败重开只复原本块（resetSlotsWhere），换区段（60 → 61）才重装；
    过图走路工期不动、3 秒出「直达下一栋」、过图途中炸不到别的地块的楼、走进本块外扩 10 米或打中本层楼结束过图；③ 同时可拆 ≤10 万格（整局最多 99726；浏览器峰值 10.0 万 = 预算）；
    ④ 词缀互斥：第 21–80 层全部 86 条抽法核对（倒塌 / 爆破层不抽承重加厚、倒塌 / 分段 / 爆破层不抽防爆墙、黄金屋 / 极脆层没有词缀），7 种效果逐个装层核对
    （钢筋加固 ×1.5 血、承重加厚 +1 层、限时 −25%、防爆 ×0.6、危楼支撑 ×1.8 / 砸晕 ×1.5、金币楼 ×2、宝箱楼 +3 箱、开局加速卡 30 秒）；奖惩：topple 倒进黄区 ×1.4 / 倒偏 ×0.7、
    sequence seqDone ×1.4 / 没按 ×0.7、precision 误伤扣 penalty × 格数、保留楼碎渣不折现、blast 炸药免费；⑤ 合同地块进度零污染：State.contracts / 统计 / 成就 / 成绩不变，
    拆平只记在塔存档 cleared.park / cleared.town，退塔后再接合同大地块是普通模式。另：黄金屋 45 秒不判败 + 5 保险柜、极脆层墙 1 血 + 每帧 Wall.beginFrame、三选一换一批（一张卡一次）、
    连败 2 次结构疲软 ×0.88、夜间层（第 77 层）夜班光照 → 下一层恢复 → 退塔恢复、局内提示全部 ≤10 字。
- masks（844×390 / 568×320 / 1024×768）：28 个弹层（新加整图层的通关卡 / 三选一卡）全部铺满（四角四边亮度比 0.19–0.57，都 < 0.9）、0 个按钮出屏 / 被裁 / 进安全区；
  新加「爬塔整图 HUD（直达下一栋）」7 个按钮都在安全区外；「直达下一栋」在「待领」那一列下面、不压楼层条、尺寸 = 原版 104×38 × HUD 缩放（844×390 是 76×28）。
- 截图：`node tools/browser/run.mjs tools/browser/tower-m3-shots.mjs`（手机 844×390@2 / 电脑 1280×590）→ `.cache/tower-m3-shots/<mobile|pc>/`，31 张，0 页面报错、0 条超长提示。
  和 `资料/爬塔验收/M3r3截图`（m3_01–m3_14）对过：第 21 层（三拼城市包公寓 + 白蓝板楼 + 「拆除区」光墙）、第 41 层（厂门区三拼公寓，词缀「重压·加速」）、第 42 层过图（顶栏「第42层·前往目标」、
  词缀「加固·加速」、右上金色「直达下一栋」）、第 77 层（词缀「防爆·重压」）、通关卡 / 三选一卡排版一致；词缀、楼型逐层一致（同一套种子）。
  差别：原版截图是旧数值的「/80%」，现在按 2bf27d7 是 100%；原版「直达下一栋」折成两行、233 一行（第 6 节）；原版 M3 截图机位贴着主楼，233 截了出生点 + 楼前两张；
  指路光柱没有原版截图（233 的偏淡，第 6 节）；原版第 77 层截图看不出夜色（截图那版夜班可能还没接），233 是校色后的夜班参数（天 (75, 92, 135) 一带的蓝）。
- 性能（`node tools/browser/run.mjs tools/browser/scenarios/perf-tower.mjs --gpu --size 844x390@3 --port 18583 --quality <画质>`，Mac + ANGLE Metal 无头 Chrome，画布 1266×585；
  同一时间另一个会话也在跑浏览器截图，GPU 数可能偏高一点；**不代表手机**）：

  | 层（District 栋数 · 激活 · 可拆格） | 指标 | 低 | 中 | 高 |
  |---|---|---|---|---|
  | 第 21 层 大地块（6 · 6 · 7.9 万） | 绘制 / 三角形 | 163 / 26 万 | 263 / 56 万 | 263 / 56 万 |
  | | 每帧 + gl.finish 中位 / 95%（ms） | 0.9 / 1.7 | 1.4 / 1.7 | 2.2 / 2.8 |
  | 第 41 层 厂区整图开局（267 · 14 · 5.9 万；338 个绘制距离登记、130 个在距离外） | 绘制 / 三角形 | 318 / 38 万 | 457 / 62 万 | 486 / 65 万 |
  | | 每帧 + gl.finish | 1.3 / 2.4 | 2.0 / 2.4 | 1.9 / 2.2 |
  | 第 42 层 同图直达（267 · 9 · 8.8 万，冻结 3） | 绘制 / 三角形 | 177 / 31 万 | 266 / 59 万 | 279 / 67 万 |
  | | 每帧 + gl.finish | 1.1 / 1.3 | 1.8 / 2.1 | 1.7 / 2.1 |
  | 第 61 层 小镇整图开局（502 · 16 · 9.8 万；569 登记、404 在距离外） | 绘制 / 三角形 | 310 / 36 万 | 455 / 67 万 | 521 / 78 万 |
  | | 每帧 + gl.finish | 1.8 / 2.2 | 2.3 / 2.8 | 2.3 / 2.7 |
  | 第 77 层 小镇夜班（502 · 13–15 · 9.6–10 万） | 绘制 / 三角形 | 441 / 26 万 | 637 / 69 万 | 670 / 73 万 |
  | | 每帧 + gl.finish | 2.1 / 6.4 | 3.1 / 6.9 | 3.1 / 3.7 |
  | 帧率（引擎 / rAF） | | 60 / 60 | 60 / 60 | 60 / 60 |
  | 每帧逻辑中位 / 最慢 | | 0.2–0.5 / 11 ms | 0.2–0.5 / 8 ms | 0.2–0.6 / 12 ms |
  | 显存（贴图） | | 1.7 MB | 3.7 MB | 9.7 MB |
  | JS 堆（强制 GC 后）第 21 / 41 / 42 / 61 / 77 层 → 回街边第 1 层 | | 82 / 144 / 174 / 187 / 199 → 108 MB | 83 / 145 / 172 / 188 / 206 → 108 MB | 83 / 145 / 173 / 188 / 205 → 108 MB |

  · 开打耗时：第 21 层 206 ms，整图第一次装 320 ms（厂区 267 栋，含 77 栋生成楼）/ 250 ms（小镇 502 栋），同图换层 10–20 ms（表里第 42 层的 720 ms 含通关卡 → 去下一层 → 直达的等待）。
  · 代理 170 / 道具 68 米绘制距离（render-dist.ts）在整图开局关掉 130 / 404 个代理；代理不投影、别的地块的墙不投影（原版做法）。整图层绘制 300–780 次、三角形 0.3–1.2 百万，
    和合同 #80 钟楼广场（第 7.1 节：低 198 / 中 438 / 高 561 次）一个量级。
  · JS 堆：整图层比合同大地块高（小镇 502 栋的代理、生成楼代理外壳都在）；第一版没有 leanFreeze 时第 77 层 287 MB（冻结 23 栋的动态网格），加上以后 205 MB；回街边回到 108 MB，没有泄漏
    （node 整局里也查过：整图来回装 10 次，JS 堆和 ArrayBuffer 回到原位）。
  · 验收标准「手机预览帧率 ≥30、可拆格 ≤10 万」：可拆格达标；帧率 Mac 上三档都 60，**手机要主会话真机测**。扛不住时的降档（用户 12-13 同意）：代理绘制距离 170 → 120 米、
    中低画质整图层关阴影 / 只留本层地块投影，接口都在（setRenderDistance / setWallRender），不用动 look.ts。
- 没验：真机帧率 / 发热 / 内存（尤其小镇整图 200 MB 级 JS 堆在 2–3 GB 安卓上）；整图层的超级武器（M4）；~~81–120 层和无限层（M5）~~ → 见下面「爬塔 M5 前半」。

爬塔 M5 前半验收（port/tower-m5，2026-12-13，`sh tools/locked-build.sh` 的 build/web-mobile，341 个文件；这一轮没有新 .ts / 资源，构建后没有 `importer: "*"`）：
- `npm test` 59/59（新 game-tower-fullrun，9–10 秒）；`npx tsc --noEmit`（构建生成 temp/ 后）、`-p tsconfig.ui.json`、`npm run check:logic` 全过；合同 / M0–M3 的测试全过、结果不变。
  · TOWER-PLAN M5 ①（对照原版 `Dev/tower_fullrun_test.lua` + `tower_m5floors_test.lua`）：新档从首页逐层打到第 240 层（主线 1–120 + 无限 3 圈），每层走真按钮；
    塔钱包按原版测试的独立公式逐层对上（第 240 层 545 万；第 2 层真拆单帧 ≤11 ms）；整图换图 / 换区段重装、同区段同图不重载（共装 64 次）；第 81 / 82 / 121 层出生离楼 ≥4 米、朝主楼；
    第 81 / 121 / 161 / 201 层实测格子血量 = 材质 × hpMul × 独立 H(N)（加固 ×1.5），去词缀和第 81 层之比 2.5 / 6.25 / 15.625；第 81 层用 reinforce_park（41–80 拆平的第 41 块照样有楼）、
    第 121 层 endless_1_park；第 124 层（无限黄金屋）45 秒 0 词缀、第 127 层（无限极脆）0 词缀、第 125 层（无限精英）3 词缀；第 117 / 157 层夜班、下一层恢复；
    失败卡 4 次（第 6 层续时无填充「暂时没有视频」不扣次数 → 重试成功、第 48 层狂暴助推、第 77 / 166 层连败 2 次实测血量打 88 折）；
    Boss：第 10 / 20 / 40 层看视频解锁脉冲钻 / 火箭筒 / 蓝焰炮（第 10 层先关视频「没看完，没扣次数」）、第 30 / 50–120 层 9 把 M4 武器拦下「暂未实装」不拉视频、
    第 90 / 130 / 170 层 Boss 奖励×2、第 100 层无填充不扣、Boss 送免费升级（库存满不送）、无限圈 Boss 没有解锁按钮；第 120 层「已开启无限加固！」「去第 121 层」；
    三选一：跨段只带区段末 Boss 那一张（Lv.1）、第 65 / 135 层换一批、满 4 槽选新卡先选「槽位 1」替换；第 30 层整备免费升 + 花钱升大锤；
    存档：第 25 / 55 / 95 / 145 / 205 层退塔杀进程、第 57 层切后台再关页面、合同干到一半（资金 77777）进塔再关页面，重开逐字段核对（层 / 最高 / 金币 / 巨锤段 / 免费次数 / 武器等级 /
    三选一 / cleared / adUsed / 爬塔称号），「继续施工」资金 77777；无限存档第 201 层清第 1 圈、第 241 层清第 2 圈；T06 / T07 / T08 / T09 正好在第 100 / 120 / 160 / 240 层解锁；
    合同统计探针 55555、合同进度 / 成就 / 成绩零污染、没有合同中途存档；局内提示全部 ≤10 字。
  · 81–120 真拆压测（≈ 原版 F3：第 116 / 114 / 108 / 90 层大地块 + 第 106 层厂区整图，Lv30 巨锤 / 火箭 / 蓝焰轮换，各 2.15 秒）：打掉 4.3 万格、同时可拆峰值 98427（原版报告同一个数）、
    node 稳态单帧最慢 7 ms。
  · 埋点（TowerGrowth → 百度，原版 2bf27d7 时机）：node 全流程 258 次开打 = 258 次结束（win 246 / lose 5 / quit 7：中途关页面、直接跳层），weapon_unlock / upgrade / revive / overdrive /
    reroll / buff_pick 都在对应按钮之后；字段只有原版白名单里的扁平值、没有 8 位以上数字串。浏览器 `scenarios/analytics.mjs`（加了爬塔一段）：8 个事件都上报到 `_hmt`
    （tower/floor_start「1:normal:tower_hammer」、floor_end「2:lose:revived」→「2:win」、weapon_unlock「tower_hammer:ad:s1」、revive「2」、overdrive「2:frenzy」、reroll「5:elite」、
    buff_pick「…:1:reroll」、upgrade「weapon:sledge:paid」）、页面 /tower/play、/tower/prep、/tower/result，82 条命令标签都是安全字符、没有可疑字段、0 个其他外网请求。
- masks（844×390 / 568×320 / 1024×768）：31 个弹层（新加第 90 层 Boss 卡、第 120 层通关卡、无限圈第 130 层 Boss 卡）全部铺满（四角四边亮度比 0.14–0.57，都 < 0.9）、0 个按钮出屏 / 被裁 / 进安全区；
  「爬塔无限层 HUD（第 121 层）」6 个按钮都在安全区外。
- 截图：`node tools/browser/run.mjs tools/browser/tower-m5-shots.mjs`（手机 844×390@2 / 电脑 1280×590）→ `.cache/tower-m5-shots/<mobile|pc>/`，各 23 张，0 页面报错、0 条超长提示。
  和 `资料/爬塔验收/M5floors截图3`（m5_01–m5_12）对过：通关卡金币逐个对上（第 90 层「+63,235」、第 120 层「+74,331」、第 130 层「+89,777」，碎渣 +0）；第 90 层卡「解锁空袭信标」+「Boss奖励×2」+ 免费升级、
  第 120 层卡多「已开启无限加固！」+「去第 121 层」、第 130 层卡只有「Boss奖励×2」+ 免费升级 + 三选一（m5_11 一致）；顶栏「第121层 / 第161层 · mm:ss · 0%/100%」+ 三条词缀（原版也不写圈数）；
  第 81 / 121 / 161 层开局同一个厂门区机位（三拼城市包公寓 + 远处钟楼）；去第 121 层的「搬运中…」（m5_08，修过以后金边面板在屏幕正中，见第 6 节）；整备（m5_05）「第91层 · 最高90 · 免费升×1（今日剩6/6）」、
  本层词缀「危楼(…) · 金币楼(…) · 限时抢工(…)」逐字一致。
  差别：原版截图是旧数值「/80%、/76%、/85%」，现在 100%；整备里大锤 Lv1「伤害2.80×」对截图「1.50×」（截图出自别的数值版本，同 M2 第 6 节那条）；原版截图（e62d4ed 之后）短名「空袭标」，2bf27d7 是「空袭信标」；m5_04（解锁后）233 是「暂未实装」拦截（M4）；
  233 截图开局机位用出生点（原版几张是贴楼机位）；233 通关卡上会叠「获得称号」横幅（233 版称号）。每层词缀和原版截图逐层一致（第 81 层「加固·防爆·限时」、第 90 层「加固·双金·危楼」、
  第 120 层「双金·限时·加固」、第 121 层「加固·危楼·加速」、第 130 层「危楼·加固·限时」、第 161 层「危楼·限时·加固」）。
- 性能（81–120 / 无限层整图，三档）：见第 7.1 节末「爬塔 M5 前半」。Mac 上三档都 60 帧、和 M3 / 合同 #80 一个量级，没超预算，**没启用降档**。
- 没验：真机帧率 / 发热 / 内存；百度后台实看（站点 ID 已在构建默认值里，`_hmt` 本地核对过）；超级武器（M4）；出包前同步原版最新数值后的复跑（主会话）。

爬塔 M4a 验收（port/tower-m4a，2026-12-14，`sh tools/locked-build.sh` 的 build/web-mobile，357 个文件；新 .ts 的 .meta 是 importer typescript、5 个 .glb 是 gltf，构建后没有 `importer: "*"`）：
- `npm test` 61/61（新 tower-wall-analyze、tower-arsenal-m4a、game-tower-m4a；tools 加超武一段；game-tower-m2 / m3 跟着改见第 6 节）；`npx tsc --noEmit`、`-p tsconfig.ui.json`、`npm run check:logic` 全过；
  合同模式（wall / collapse / game-contract / levels / training …）、M0–M3 爬塔对拍和整局测试全过。
  · 分析器对拍：3 栋楼 × 1545 步逐步一致（分帧 4500 步，其中 743 步是没做完就让出的）；整条链对拍：5 把 × 56–156 步 + 配额剧本 37 步逐步一致（特效 984 次、Damage 582 次、分帧塌落 11161 格）。
  · 每把武器锁住（game-tower-m4a）：链锤 Lv1 最多 4 跳、每跳 × 0.82，Lv10 6 跳，Lv20 每 5 击天雷，Lv30 不衰减；集束枪弹匣 6 → 打空装弹（准星「装弹中」、再按提示「装弹中」）→ 1 秒起爆 + 2 米连爆，
    Lv10 弹匣 10（准星「粘弹 10/10」）、Lv20 引信 0.5、Lv30 连爆 3 米，粘弹模型挂世界、起爆删掉；链枷按住挥出去 4 点、松手收回 4 点，Lv10 球径变大、Lv20 双球（16 点）、Lv30 收回冲击波；
    轨道炮隧道 1.5 米 + 横切、Lv10 2 米、Lv20 蓄力 0.8 秒、Lv30 末端爆裂；打桩机半径 10 / 冷却 4 秒（× ToolCdMul → 攻击键倒计时）、Lv10 14 米、Lv20 冷却 2.5、Lv30 两次余震。
    模型：5 把都是 .glb（Body / Body_Glow / 手套 / muzzle），主色槽 = 原版调色板，glow 槽自发光通道每帧 = colors.glow × 呼吸。
  · 单帧 ≤3000：5 把真打期间每帧峰值 2548 格；第 21 层大地块「d2」轨道炮 Lv30 连轰打掉约 3.4 万格（34165–34181）、130–151 帧有掉落、每帧峰值 2583–2703（塌落有用到真实时间片，几次跑数字略有出入）；
    Boss 层（第 10 层）配额 = 剩余 28762 × 60% = 17257，直伤 / 分帧塌落 / 带配额的碎块落地（112–130 次）合计正好打掉 17257 格就停。出错自动停用：模块抛错 → 停用、主循环照跑；换层清粘弹 / 持续体 / 队列。
  · 解锁和广告：首领层没打不能看；超武面板「视频解锁」看完 → 永久拥有并装上，关闭 / 失败不发奖不计次（node 整局 + 浏览器 ads 场景）；Boss 卡「解锁链锤」看完到手；
    失败卡「试用集束枪 / 链锤」看完重开本层直接拿在手上；M4b 四把照旧「暂未实装」；不支持视频（ads --ad none）超武面板没有「视频解锁」和看视频字样、点了不拉视频。局内提示全部 ≤10 字。
- 浏览器截图：`node tools/browser/run.mjs tools/browser/tower-m4a-shots.mjs --gpu --size 844x390@2 --port 18530 --out .cache/tower-m4a-shots/mobile`（电脑 `--pc --size 1280x590@1 --port 18531 … /pc`），各 26 张，没有脚本报错（唯一一条 `ERR_FAILED` 是 run.mjs 拦掉的外站请求，所有场景都有）：
  超武面板、5 把各 待机 / 普攻命中 / 命中后 / 强化（链锤 Lv30 天雷、集束枪粘弹 + 起爆 + Lv30 连爆、链枷挥出 / 按住 / 收回 / Lv30 冲击波、轨道炮蓄力 / 贯穿 / Lv30 末端爆裂、打桩机砸地 / 塌方 / Lv30 余震）、
  第 30 层 Boss 卡「解锁链锤」、失败卡「试用链锤」。对照图 `.cache/tower-m4a-shots/cmp_models.png`（左原版 资料/爬塔验收/M4全部截图 *_hold、右 233 待机）、`cmp_fire.png`、`sheet_ui.png`。
  · 和原版对照：5 把模型的位置 / 大小 / 角度 / 主色 / 发光色一致（链锤深蓝 + 电青、集束枪军绿 + 橙、链枷铁黑 + 红、轨道炮陶瓷白 + 电蓝、打桩机工程黄 + 土橙）；特效是同一套 TowerFx（叠加光束 / 爆点 / 贴地环 / 折线电弧），
    链枷甩球残影、粘弹模型同原版形状；出手键动词同原版（甩链 / 连射 / 甩锤 / 蓄炮 / 砸地）。原版截图（M4全部截图）是 1.0.2x 的 80% 达标版本、站位不同，只做定性对比；手机实录里没有超武（手机账号没解锁）。
- masks（844×390 / 568×320 / 1024×768）：28 个弹层全部铺满、0 个按钮出屏 / 被裁 / 进安全区（超武面板、爬塔 HUD「超武」方块照旧）；ads、ads --ad none 场景全过（新加超武「视频解锁」三分支 / 不支持视频）。
- 性能（`node tools/browser/run.mjs tools/browser/scenarios/perf-arsenal.mjs --gpu --size 844x390@3 --port 18533 --quality <画质>`，Mac + ANGLE Metal 无头 Chrome，画布 1266×585，负载 4.8–5.4；**不代表手机**）：
  第 21 层大地块站在最大那栋楼（3.4 万格）前，5 把都 Lv30、各按住打 6 秒（集束枪 / 链锤 / 打桩机每 0.25 秒清一次出手冷却；链枷 / 轨道炮按住 / 松手交替），每格「帧率 / 绘制 / 三角形 / 每帧 + gl.finish 中位·95%（ms）/ TowerFx 实例峰值 / 每帧掉落峰值格数」：

  | 武器 | 低 | 中 | 高 |
  |---|---|---|---|
  | 集束枪 | 59.7 / 139 / 11 万 / 3.0·5.8 / 12 / 2597 | 59.7 / 287 / 25 万 / 3.3·4.9 / 12 / 2739 | 59.5 / 233 / 36 万 / 2.9·4.8 / 12 / 2597 |
  | 链锤 | 59.8 / 163 / 9 万 / 2.7·4.8 / 26 / 2561 | 59.5 / 210 / 22 万 / 3.0·4.8 / 26 / 2979 | 59.8 / 271 / 34 万 / 3.1·5.1 / 26 / 2573 |
  | 链枷 | 60.0 / 122 / 9 万 / 3.4·5.6 / 12 / 2559 | 59.8 / 165 / 15 万 / 3.3·5.2 / 12 / 2559 | 59.8 / 219 / 30 万 / 3.2·5.2 / 12 / 2559 |
  | 轨道炮 | 59.8 / 213 / 11 万 / 3.2·5.5 / 26 / 2559 | 59.6 / 268 / 26 万 / 3.0·4.7 / 26 / 2559 | 59.8 / 300 / 36 万 / 3.2·5.1 / 26 / 2559 |
  | 打桩机 | 59.8 / 168 / 7 万 / 2.5·5.0 / 12 / 2597 | 59.6 / 178 / 9 万 / 2.4·4.5 / 12 / 2586 | 59.8 / 220 / 19 万 / 2.2·4.4 / 10 / 2586 |

  · rAF 一直 60；引擎每帧 JS 中位 2.3–3.1 ms、95% 7.0–8.4 ms，每帧逻辑中位 0.7–1.3 ms、6 秒里最慢一帧逻辑 30–34 ms（偶发单帧尖峰，出帧最慢 17–33 ms；原因没细查，疑为大塌方起头建批 / GC）；分帧塌落每帧都压在 3000 格以内，大塌方摊成上百帧；
    JS 堆 92–196 MB（塌落 / 碎渣多时高，GC 前）；贴图显存 低 1.7 / 中 3.7 / 高 9.7 MB。超武自己的特效峰值不大（TowerFx 10–26 个实例、武器自己挂的场景节点 ≤3），主要开销还是塌落块和碎渣。
  · **手机要主会话真机测**（尤其低端机上大塌方期间的 JS 时间、发热）。
- 没验：真机触控手感 / 帧率 / 内存；M4b 四把（双模大招、球形吸碎渣）；泛光开关对超武发光件的观感（泛光仍默认关）。

爬塔 M4b 验收（port/tower-m4b，2026-12-14，`sh tools/locked-build.sh` 的 build/web-mobile，369 个文件；新 .ts 的 .meta 是 importer typescript、4 个 .glb 是 gltf（Body / Body_Glow 网格、各槽材质、预制体），构建后没有 `importer: "*"`）：
- `npm test` 65/65（新 debris-pullsphere、tower-arsenal-m4b、game-tower-m4b；game-tower-m4a 跟着改）；`npx tsc --noEmit`、`-p tsconfig.ui.json`、`npm run check:logic` 全过；
  合同模式（wall / collapse / debris / game-contract / levels / training …）、M0–M4a 爬塔对拍和整局测试、全流程 game-tower-fullrun（1–240 层，Boss 解锁 12 把、拦下 0 把）全过。
  · PullSphere 对拍：合同模式 + 爬塔折现两段 35 步 9 次摘要逐步一致（卷入 231 次、合同收集 124 块、爬塔折现 139 块）。
  · 整条链对拍（tower-arsenal-m4b）：4 把 181–234 步 + 龙卷风遇保留楼 50 步逐步一致——Damage 2325 次、分帧塌落 13299 格、碎屑 1032 块、吸渣 348 次、单帧最多 2551 格，
    特效节点（ArsenalM4bFx 下每个零件的名字 / 模型 / 颜色 / 启用 / 世界位置 / 四元数 / 缩放）逐步比、峰值 58 个；剧本覆盖 Lv1 / 10 / 20 / 30、暴击、Boss 配额、大招和普攻同时在场、顿帧（dt × 0.05、真实时间照走）、
    黑洞 / 龙卷风 Lv30 两个、朝天没打中、中途 Clear。
  · 每把锁住（game-tower-m4b）：普攻伤害 / 半径 = 工具数值 × 爬塔倍率、冷却 × ToolCdMul（按住 3 秒的出手次数）；大招冷却 黑洞 6（Lv20 4）/ 空袭 9（Lv20 6）/ 龙卷风 12 / 核爆 30（Lv10 22）秒，冷却中再按「充能中」；
    黑洞展开后 3 秒内爆（±1 帧）、最后 0.22 秒压缩、Lv1 吸附 5.5 米 / Lv10 8 米、Lv30 两个、吸碎渣（球形吸附中的碎屑）；空袭扔出去 3 秒才投第一枚、每 0.15 秒一枚、8 枚（Lv10 12、Lv30 + 巨弹）；
    龙卷风 3.8 米 / 秒、整柱每秒 420°、风带 11.5 米高、每 0.25 秒一批（8 秒 32 批、Lv10 12 秒 48 批）、Lv20 两个、Lv30 终点爆开、切枪后照跑完；
    核爆闪白 0.34 秒（不透明度 0.78）、0.4 秒内 5 圈（实测 ≤ 0.4 + 1 帧）、蘑菇云 2.1 秒、冲击波到 R 12（Lv20 16）、Lv30 二次冲击波、核爆 + 手雷同时单帧 ≤3000。
    M4b 出手期间每帧峰值 3000 格（= 预算）；Boss 层（第 10 层）四把 Lv30 大招各自 ≤ 剩余目标格 60%（黑洞 17257 / 空袭 17176 / 龙卷风 9530 / 核爆 17257，上限 17257），大招结束配额句柄放掉。
  · 解锁和广告：首领层没打不能看；超武面板「视频解锁」看完 → 永久拥有并装上，关闭 / 失败不发奖不计次；免广告卡不覆盖 tower_weapon；Boss 卡（第 90 层）「解锁空袭信标」看完到手；
    失败卡「试用龙卷风」看完重开本层拿在手上；不支持视频时超武面板没有「视频解锁」和看视频字样、点了不拉视频、拿不到（不给替代）。局内提示全部 ≤10 字，没有「暂未实装」。
- 浏览器截图：`node tools/browser/run.mjs tools/browser/tower-m4b-shots.mjs --gpu --pc --size 1280x590@1 --port 18541 --out .cache/tower-m4b-shots/pc`（手机 `--size 844x390@2 --port 18540 … /mobile`），各 31 张，
  0 页面报错（唯一一条 `ERR_FAILED` 是 run.mjs 拦掉的外站统计请求）、0 条超长提示：超武面板拉到底（M4b 四把「视频解锁」）、4 把各 待机 / 普攻 / 大招三个阶段（照原版 M4b截图2 的 ult1 / 2 / 3，
  按游戏状态截：黑洞刚展开 / 剥蚀中 / 内爆，空袭预警 / 投弹中 / 地毯轰炸，龙卷风放出 / 贯穿 / 走进楼里，核爆弹头飞行 / 闪白引爆 / 蘑菇云升起）、Lv30（两个黑洞、压缩、空袭巨弹 + 落地、龙卷风终点爆开、核爆二次冲击波）、
  第 90 层 Boss 卡「解锁空袭信标」→ 看完到手、失败卡「试用黑洞器」。对照图 `.cache/tower-m4b-shots/cmp_<id>.png`（左原版 资料/爬塔验收/M4b截图2 / M4全部截图，右 233 电脑）。
  · 和原版对照：4 把模型的主色 / 发光色 / 手套一致（黑洞紫黑 + 品红、空袭沙黄 + 红灯、龙卷风银 / 青绿 + 薄荷绿、核爆橄榄 / 黄铜 + 辐射黄），出手键动词 脉冲 / 点射 / 风刃 / 投雷、技能键名 黑洞 / 空袭 / 龙卷风 / 核爆同原版；
    持续体的形状和节奏同原版截图：黑洞品红能量球 + 吸积环 + 绕行碎块、内爆斜环；空袭立面上粉红预警圈 + 红色引导光柱 + 红灯信标，航弹斜向俯冲带白橘烟尾；龙卷风青白螺旋风带 + 白色涡环；核爆闪白、黄色茎 / 帽 + 地面冲击环，
    Boss 层封顶 60%（原版 nk3_big 同样停在 60%）。差别：原版截图是 1.0.2x 的第 20 层（另一栋高楼、目标 85%），233 按 2bf27d7 数据是「钢筋加固」那栋、目标 100%；叠加特效压在亮背景上偏淡（port/fxcolor 的叠加近似，同 TowerFx）；
    手机实录里没有这 4 把（只能和电脑预览截图比）。
- masks（844×390 / 568×320 / 1024×768）：32 个弹层（新加超武面板拉到底的 M4b 四行）全部铺满（四角四边亮度比 0.14–0.57）、0 个按钮出屏 / 被裁 / 进安全区；
  新加「爬塔 HUD（手上核爆弹放完大招：技能键冷却、出手键「投雷」）」7 个按钮都在安全区外。ads 场景（新加核爆「视频解锁」关闭 / 失败 / 看完）、ads --ad none（超武面板拉到底也没有广告字样、点 M4a / M4b 都不拉视频）全过。
- 性能：见第 7.1 节末「爬塔 M4b」。Mac 上满屏大招三档都 60 帧，没超预算。
- 没验：真机触控手感 / 帧率 / 发热（尤其满屏核爆 / 两个黑洞 + 大塌方期间）；泛光开关对超武发光件的观感（泛光仍默认关）；同步原版最新 WEAPON_TUNE 后的复跑（主会话出包前）。

同步 1c2e7b6 复验（port/sync129，2026-12-14，`sh tools/locked-build.sh` 的 build/web-mobile，369 个文件；这一轮没有新资源，构建后 0 个 .meta 改动、没有 `importer: "*"`）：
- `npm test` 66/66（新 roof-float，约 18 秒：原版那边 589 栋要 16 秒）；`npx tsc --noEmit`（构建生成 temp/ 后）、`-p tsconfig.ui.json`、`npm run check:logic` 全过；`node tools/compat-check.mjs` → COMPAT_OK。
  · 对拍：wall（5 栋 114 步）、roof-float（589 栋）、tower-wall-analyze（4 栋 × 1545 步）、tower-wall、tower-tune（404 层）、tower-flow / save / hud / fx、tower-arsenal-frame（85 步）、
    tower-arsenal-m4a（原剧本 + 新四栋楼剧本 5 把 58–103 步）、tower-arsenal-m4b（原剧本 + 新四栋楼剧本 4 把 185–233 步）、level-site-tower（整图 + 第 22 / 34 层 lot）、district / district-steps / level-site 全部和 1c2e7b6 逐步一致。
  · 数字变了的（都是原版改了；左 = master 14a6264，右 = port/sync129）：
    - wall：Apartments_02 变体（钉住 52）塌落 7171 → 7200 格、单次最多 4609 → 4613（4f66ffd 钉子只保连着真支撑的那一片）。
    - game-tower：第 1 层限时 03:57 → 03:47、碎渣折现 97 → 139 金币、杀进程重读余额 52930 → 55658（M5tune：COIN_PER_CELL 0.082 → 0.122、预期拆速 / 限时公式）。
    - game-tower-m2：爬塔蓝焰炮大招冷却 76 → 160 秒（ultCdMul 7.6 → 16）；火箭攻击键倒计时 2.4 → 1.6 秒（ad_rocket cdMul 4.765 → 3.68）；冷却断言改成整备照走 / 暂停冻结 / 换层与退塔保留。
    - game-tower-m3：第 21 层通关金币 +32723 → +41030（COIN_PER_CELL ↑、CLEAR_BONUS 0.0697 → 0.0427）、第 43 层倒偏通关奖 718 → 440（CLEAR_BONUS）、第 44 层疲软后墙耐久 ×21.88 → ×23.31
      （REGION_BUMP 1.20 / 1.41 / 1.20 / 1.16 → 1.12 / 1.61 / 1.12 / 1.18、REGION_RAMP 2 → 3）、第 30 层实打 5.3 → 0.8 秒 / 第 62 层 16.3 → 19.0 秒（WEAPON_TUNE）；
      词缀核对 heavy_load 第一次出现 第 25 → 34 层（第 25 层先抽到「限时抢工」后「钢筋加固」被剔出坏池，补抽变成「防爆墙」：e2deba7 互斥）。
    - game-tower-m4a：第 21 层「d2」轨道炮 Lv30 连轰 34171 → 34170–34283 格、每帧峰值 2583 → 2562–2578、带配额碎块落地 114 → 111–114（railgun dmgMul 0.45 → 0.30、cdMul 2.35 → 4.10；塌落有真实时间片，几次跑略有出入，原来就记过）；新加大地块 ctx.HpScale 断言。
    - game-tower-m4b：大招冷却 黑洞 6 → 73.5（Lv20 4 → 49）、空袭 9 → 163.5（Lv20 109）、龙卷风 12 → 288、核爆 30 → 960（Lv10 704）秒（ultCdMul 1 → 12.25 / 18.17 / 24 / 32），断言改成 W.SkillCooldown × ultCdMul；
      冷却中再按的提示变成「冷却中 1:13」；Boss 层四把 Lv30 大招打掉 黑洞 17257 → 16948、空袭 17176 → 11559、龙卷风 9530 → 9189、核爆 17257 照旧（ultDmgMul 0.65 / 0.55 / 0.65 / 0.5，核爆切片带 maxCells）。
    - game-tower-fullrun：第 240 层塔钱包 5,453,412 → 3,340,778（全流程照原版测试直接 Tower.onReached、不塌楼，钱包主要是通关奖：CLEAR_BONUS 0.0697 → 0.0427、REGION_BUMP 改）；
      81–120 真拆压测打掉 35584 → 41088 格（WEAPON_TUNE 巨锤 / 火箭 / 蓝焰）；整图装 64 次、Boss 解锁 12 把这些照旧。
    - level-site-tower：小镇 District 激活 50 → 51、冻结 46 → 47（e2deba7 每帧冻结拆空的楼）。
- masks（844×390 / 568×320）：32 个弹层全部铺满（四角四边亮度比 0.19–0.57，都 < 0.9）、0 个按钮出屏 / 被裁 / 进安全区；「爬塔 HUD（手上核爆弹放完大招）」技能键现在显示 m:ss（16 分钟冷却），照样在安全区外。
- 截图：`node tools/browser/run.mjs tools/browser/sync129-shots.mjs --gpu --size 844x390@2 --port 18542 --out .cache/sync129-shots/mobile`（电脑 `--pc --size 1280x590@1 --port 18543 … /pc`），各 5 张，0 页面报错
  （唯一一条 ERR_FAILED 是 run.mjs 拦掉的百度统计）：黑洞放完大招手机技能键「1:12」（字号 0.44）、电脑按钮「⚡ 冷却 1:12」、再按提示「冷却中 1:12」、超武面板
  「Lv10 黑洞吸附与剥蚀范围扩至 8 米 · 技能 1 分 14 秒 CD」/ 蓝焰「附带 2 分 40 秒 CD 大招」/ 没拥有的空袭「… · 技能 2 分 44 秒 CD」（说明里没有「N 秒 CD」时补一句）/ 核爆「16 分 0 秒 CD」、
  面板开着冷却照走（71.4 → 69.1 秒）、换到第 21 层冷却还在（67 秒）、核爆「⚡ 冷却 15:58」。
  和原版 `资料/爬塔验收/终验截图_7956a10/skill_new.png` 对照：技能键位置 / 圆环 / 下面的名字一致，原版那张是 f0f143e 之前的「73s / 163s / 288s」，m:ss 是 f0f143e 改的（原版没有之后的截图）。
- 没验：真机；ads / persist / analytics 场景没重跑（这一轮没动广告 / 存档 / 埋点）；渲染没动，画面性能不变（没重跑 perf）。

### 7.1 画面升级分画质实测（port/render2，2026-12-13）

`node tools/browser/run.mjs tools/browser/scenarios/perf.mjs --gpu --size 844x390@3 --port 18534 --quality <high|mid|low>`（画质开机前写进偏好），
基线 = master 667a8d2 的构建（同一个脚本）。Mac + ANGLE Metal 无头 Chrome，画布 1266×585（手机 DPR 封顶 1.5），**不代表低端安卓**；
帧率是引擎出帧（rAF 一直 60，引擎 45–60 跳是 Cocos 节拍器的老问题，各档都有），GPU 差别看「每帧 + gl.finish」（逼 GPU 画完再计时，中位 / 95%）。

| 场景 | 指标 | 基线 | 低 | 中 | 高 |
|---|---|---|---|---|---|
| 第 1 单路边小平房（按住出手） | 绘制 / 三角形 | 23 / 2.8 万 | 27 / 2.4 万 | 63 / 4.9 万 | 96 / 7.6 万 |
| | 每帧 + gl.finish（中位 / 95%） | 1.4 / 2.0 ms | 1.4 / 2.0 ms | 1.9 / 2.5 ms | 3.5 / 4.3 ms |
| #80 钟楼广场（大地块） | 绘制 / 三角形 | 198 / 32.8 万 | 198 / 32.8 万 | 438 / 71.7 万 | 569 / 95.8 万 |
| | 每帧 + gl.finish | 1.9 / 3.1 ms | 2.2 / 3.4 ms | 2.9 / 3.7 ms | 3.3 / 3.8 ms |
| #77 新村夜班 | 绘制 / 三角形 | 204 / 28.0 万 | 207 / 28.0 万 | 411 / 51.2 万 | 513 / 59.3 万 |
| | 每帧 + gl.finish | 1.8 / 2.2 ms | 2.2 / 3.4 ms | 2.5 / 3.0 ms | 3.1 / 4.0 ms |
| 显存（贴图 + 渲染缓冲） | | 1.4 MB | 1.7 MB | 3.7 MB | 12.8 + 11.3 MB |
| JS 堆最高（#80，每次跑 ±10 MB） | | 162–168 MB | 183 MB | 160 MB | 173 MB |
| 启动到首页 | | 2.6 s | 2.5 s | 2.6 s | 2.6 s |

- 低画质：绘制次数 / 三角形和基线一样（光照挪进顶点着色器、不多画），GPU 多一点（逐顶点 SH + 片元 ACES）。
- 中 / 高：多出来的绘制 / 三角形几乎都是阴影图（墙块、城市包摆件、代理楼进阴影图；高画质 2 级各画一遍）。显存：中 = 阴影图 512² R32F + 深度 2 MB；
  高 = 离屏 Radiance 两张 2.8 MB（Builtin 管线乒乓）+ 阴影图 1024² R32F + 深度 8 MB + 泛光 0.6 MB + 2×MSAA 颜色 / 深度 11.3 MB。
- CPU（预览页 #80，Mac，「更新 + 提交」）：低 0.8 ms；开阴影 +0.9 ms（每级要按光照视锥再剔除一遍）；开离屏 + 泛光再 +1.4 ms（Cocos JS 渲染图每个 pass 的开销，
  泛光 1 级和 4 级只差 0.4 ms）→ 中画质不开泛光，高画质 3.1–3.3 ms。手机 CPU 慢 3–5 倍，高画质这部分可能到 10 ms 以上。
- 起爆整栋塌（look-shots 04）：高画质绘制 550 → 950–1070（塌落块本身就几百块，前 24 块投影），4 秒后回到 160。
- 主观：Mac 上各档 rAF 都是 60；中低端手机上高画质的逐像素 PBR + 2 级阴影 + 离屏 / MSAA 是主要风险，**要真机测**，不行就把默认画质降到中（原版默认高）。
  （port/lookcal 后泛光默认关，高画质不再离屏 / MSAA，见本节末尾。）

校色截图（`node tools/browser/look-shots.mjs --quality <画质>`，镜头和让用户手机录的 8 段一一对应）：`.cache/look-shots/<high|mid|low>/`；
和原版电脑截图拼的对照：`.cache/look-shots/high/cmp_01b_street_west.png`、`node tools/render-preview/shots.mjs street level --quality <画质> --out .cache/render-shots-<画质>`
出的 `cmp_street_west / cmp_level60 / cmp_level80`（左原版、右 233）。
原版截图全是电脑预览（SSAO + LUT 色调映射），手机上应更亮、更平、阴影更浅——对照时只看大方向，最终以 `资料/手机实录-原版/` 为准。

要等手机录像校的参数（都在 `assets/scripts/render/look.ts`）——**port/lookcal 已对手机真机校过**（过程和差值表见第 4 节）：
- `exposure` 1.0 → **0.75**（原版泛光合成场景 × (1 - 权重)，天空纯清屏色反推）；`ambientIntensity` 0.9、SH、太阳 1.6、阴影 0.05、雾都是原版值，**不用改**
  （受光马路 156/168/182 对手机 156/167/180，投影 131/148/166 对 130/145/157）；
- 环境高光 `envSpecScale` 1.0 → 0.8、`envL1Gain` 1.5、`envL2Gain` 1.5 → 4，加 `envLobe`（原版环境图拟合，见第 6 节）；
- 阴影深浅、远近：不用改（手机投影本来就浅，是 SH 环境光强；高画质投影和手机差 1–9 级）；PCF 没单独量；
- 泛光：**各档默认关**（真机看不出，见第 6 节；port/fxcolor 发现巨锤发光件在手机上有外溢 → 用户 12-14 定只给发光件加光晕，port/glowbloom，见本节末尾）；叠加 0.75 → 0.65 次方，半透明加透明度换算（`BLEND`）；
  port/fxcolor 叠加改成 src(1-dst) + dst(1-a)（addPow 0.6、addDim 0.03），环境高光加地面项（`envGround`），巨锤 glow 自发光色走材质 uniform（见第 4 节）；
- 太阳色温：按 Urho3D 公式 6590K ≈ (1.04, 0.98, 1.05)，偏品红不偏暖，手机受光面没有这个偏色，不乘；低画质贴图解码改三次多项式；
- **还没校**：夜班整体亮度、头灯（第 77 单没解锁、没有手机参照，按白天同一套管线推）。

手机校色后的性能（port/lookcal，同一台 Mac、同一个脚本，`--port 18564`；「校色前」= master 7c21788 的构建同一时间重跑）：

| 场景 | 指标 | 低 | 中 | 高（校色后，泛光关） | 高（校色前，泛光 + 2×MSAA） |
|---|---|---|---|---|---|
| 第 1 单路边小平房 | 绘制 / 每帧 + gl.finish（中位 / 95%）/ 引擎 JS 中位 | 27 / 1.2 / 1.5 ms / 1.3 ms | 63 / 1.8 / 2.5 ms / 1.8 ms | 92 / 1.0 / 1.2 ms / 1.2 ms | 104 / 3.9 / 5.2 ms / 2.6 ms |
| #80 钟楼广场 | 同上 | 198 / 2.0 / 2.8 ms / 2.1 ms | 438 / 2.6 / 3.4 ms / 2.5 ms | 561 / 1.8 / 2.2 ms / 1.6 ms | 569 / 3.1 / 6.4 ms / 3.4 ms |
| #77 新村夜班 | 同上 | 206 / 1.9 / 2.8 ms / 2.0 ms | 410 / 2.5 / 3.3 ms / 2.4 ms | 504 / 2.4 / 3.0 ms / 1.8 ms | 513 / 3.0 / 4.5 ms / 3.0 ms |
| 显存（贴图 + 渲染缓冲） | | 1.7 MB | 3.7 MB | 9.7 + 0 MB | 12.8 + 11.3 MB |

- 校色本身（曝光、环境亮区的一次 exp、半透明透明度换算的一次 pow、低画质贴图多项式）对绘制次数没有影响，GPU 上测不出差别；
  高画质变快全是泛光默认关的功劳（不离屏、不做 MSAA、少 8 次后处理 pass）。Mac 上高画质和中画质的 gl.finish 已在误差范围内（阴影图第二级的开销被省下的离屏抵掉）。

巨锤 / 爬塔特效对色后的性能（port/fxcolor，`node tools/browser/run.mjs tools/browser/scenarios/perf.mjs --gpu --size 844x390@3 --quality <high|low> --tower`，
新加的 `--tower` = 爬塔第 1 层破城巨锤反复「蓄满 1.25 秒 → 砸」，glow 每帧变亮、冲击环 / 闪爆叠加特效都在；「改前」= master 570b58a 的构建，和改后交替跑）。
这台 Mac 测的时候别的进程把负载顶到 5.6–7.4（每轮绝对值差到 2 倍），下表是最后两轮交替跑的「每帧 + gl.finish 中位 / 95%」：

| 场景 | 绘制 / 三角形（改前 → 改后） | 高：改前（两轮） | 高：改后（两轮） | 低：改前 | 低：改后 |
|---|---|---|---|---|---|
| 第 1 单路边小平房 | 88–92 / 7.6 万（不变） | 2.3 / 3.1、2.1 / 2.6 ms | 2.6 / 3.4、2.2 / 2.8 ms | 0.7 / 0.9 ms | 1.4 / 1.8 ms |
| #80 钟楼广场 | 561 / 95.7 万（不变） | 2.5 / 3.2、2.8 / 3.3 ms | 3.0 / 3.7、3.0 / 3.4 ms | 1.2 / 1.4 ms | 2.4 / 2.8 ms |
| #77 新村夜班 | 504 / 59.3 万（不变） | 2.7 / 3.5、2.6 / 3.3 ms | 2.6 / 3.2、2.7 / 3.1 ms | 1.2 / 1.3 ms | 1.8 / 2.2 ms |
| 爬塔第 1 层破城巨锤 | 92 / 8.5 万（低 24 / 3.0 万，不变） | 2.2 / 2.8、1.9 / 2.8 ms | 2.1 / 2.8、2.3 / 2.9 ms | 0.8 / 1.0 ms | 1.2 / 1.5 ms |
| 显存（贴图 + 渲染缓冲）/ 启动 | | 9.7 + 0 MB / 2.6 s | 9.7 + 0 MB / 2.7 s | 1.7 MB / 2.6 s | 1.7 MB / 2.5 s |

- 绘制次数、三角形、显存都不变（glow 槽本来就单独一个渲染器，只是换成自己的材质；叠加 / 地面项只改 shader 里几条算式）。
- gl.finish 在误差内：前三轮（同样交替跑）改后有时快有时慢（第 1 轮高画质 #80 2.2 → 1.9 ms、巨锤 1.2 → 1.0 ms，第 2 / 3 轮反过来慢 0.3–0.8 ms），
  上表低画质那一对是改后先跑、正赶上负载高（引擎 JS 时间也一起翻倍，而改动不碰合同模式的 JS），不是改动的开销。新增算式：每个片元 groundMix（clamp / smoothstep / mix，十来条）
  + 一次 emisColor 加法，低画质每个顶点同样一份；叠加 pass 多算一个 max。巨锤 glow 不再按 8/255 一级缓存几十份 glow 网格（每份 132 个三角形），改成每帧一次 uniform 上传。
- 要在低端机上确认（同第 7 节未验证项）。

爬塔 M5 前半：81–120 层（全城加固）/ 无限层整图分画质（port/tower-m5）：
`node tools/browser/run.mjs tools/browser/scenarios/perf-tower.mjs --gpu --size 844x390@3 --port 18525 --quality <low|mid|high> --set m5`（同一台 Mac、ANGLE Metal 无头 Chrome，画布 1266×585；
这些层直接跳，塔存档里 reinforce_ / endless_ 没有拆平记录 = 整张图一栋不少，比顺着打上来更重；同一时间别的会话也开着几十个无头 Chrome，GPU 数可能偏高一点；**不代表手机**）：

| 层（District 栋数 · 激活 · 可拆格） | 绘制 / 三角形 / 每帧 + gl.finish 中位 · 95%：低 | 中 | 高 |
|---|---|---|---|
| 第 81 层 全城加固·厂区整图开局（267 · 14 · 5.9 万） | 318 / 38 万 / 2.4 · 3.0 ms | 457 / 62 万 / 2.7 · 3.2 ms | 486 / 65 万 / 2.6 · 3.4 ms |
| 第 82 层 同图直达（267 · 14 · 8.5 万，冻结 3） | 131 / 18 万 / 2.2 · 2.6 ms | 216 / 34 万 / 2.8 · 3.2 ms | 223 / 36 万 / 2.6 · 2.9 ms |
| 第 90 层 Boss·超高层烂尾工地（大地块 11 · 3 · 6.1 万，峰值 10 万） | 152 / 38 万 / 1.9 · 2.3 ms | 221 / 71 万 / 2.5 · 3.2 ms | 233 / 77 万 / 2.2 · 2.8 ms |
| 第 100 层 Boss·钟楼主楼（厂区 253 · 14 · 7.8 万） | 336 / 54 万 / 2.6 · 3.2 ms | 464 / 85 万 / 3.0 · 3.6 ms | 492 / 91 万 / 2.0 · 3.5 ms |
| 第 117 层 新村夜班（小镇 502 · 13–15 · 9.9–10 万） | 474 / 40 万 / 2.9 · 3.5 ms | 666 / 77 万 / 2.5 · 6.5 ms | 663 / 83 万 / 2.7 · 7.1 ms |
| 第 120 层 Boss·钟楼广场（小镇 502 · 6 · 9.7 万） | 396 / 45 万 / 2.7 · 3.2 ms | 515 / 80 万 / 3.1 · 3.8 ms | 537 / 82 万 / 2.4 · 6.0 ms |
| 第 121 层 无限第 1 圈开局（厂区 267 · 14 · 5.9 万） | 318 / 38 万 / 2.4 · 3.0 ms | 457 / 62 万 / 2.9 · 3.4 ms | 486 / 65 万 / 2.6 · 3.2 ms |
| 第 161 层 无限第 2 圈开局（同上，耐久 ×6.25） | 318 / 38 万 / 2.5 · 3.0 ms | 457 / 62 万 / 3.0 · 3.4 ms | 486 / 65 万 / 2.2 · 3.3 ms |
| 帧率（引擎 / rAF） | 60 / 60 | 60 / 60 | 60 / 60 |
| 每帧逻辑中位 / 最慢；引擎每帧 JS 中位 | 0.3–0.6 / 15 ms；2.0–2.9 ms | 0.3–0.5 / 15 ms；2.4–3.0 ms | 0.3–0.4 / 12 ms；1.9–2.6 ms |
| 显存（贴图） | 1.7 MB | 3.7 MB | 9.7 MB |
| JS 堆（强制 GC 后）第 81 / 82 / 90 / 100 / 117 / 120 / 121 / 161 层 → 回街边第 1 层 | 141 / 161 / 134 / 153 / 201 / 210 / 179 / 179 → 107 MB | 142 / 162 / 135 / 154 / 204 / 212 / 180 / 180 → 108 MB | 142 / 162 / 135 / 154 / 202 / 211 / 180 / 180 → 108 MB |

- 和 M3（第 41 / 61 / 77 层，第 7 节末）、合同 #80 钟楼广场一个量级：绘制 130–670 次、三角形 0.2–0.9 百万、gl.finish 中位 ≤3.1 ms，同时可拆封顶 10 万格（District 预算）。
  第 117 层（夜班 + 小镇 502 栋）95% 分位最高（中 6.5 / 高 7.1 ms），和 M3 第 77 层同一栋同一个现象（夜班头灯 + 小镇代理多）。
- 开打：整图第一次装 360–370 ms（厂区）、换图重装 150–270 ms、同图直达约 720 ms（含通关卡 → 去下一层 → 直达的等待）、大地块 70–80 ms。81–120 层图换得勤（第 6 节），每次都有「搬运中…」。
- JS 堆：小镇整图 200–212 MB（M3 第 77 层 205 MB）；厂区在装过小镇之后再装是 179 MB（楼型二进制缓存两张图都在），第 121 层和第 161 层一样、不随圈数涨；回街边回到 107–108 MB，没有泄漏。
- 预算（M3 定的「手机预览帧率 ≥30、可拆格 ≤10 万」，降档方案用户 12-13 同意）：Mac 三档都 60 帧、可拆格达标、各项和 M3 持平，**没超预算，没启用降档**。要降时改两处、都不动 look.ts：
  代理绘制距离 `game/district.ts` 第 265 行 `setProxyRender(…, this.towerMode ? 170.0 : 0.0)` 改 120；中低画质只留本层投影——整图里别的地块的墙、代理、道具本来就不投影（原版做法），
  再要省就在 `main/game.ts applyTowerWallDistances` 里按画质把本层以外的绘制距离一起缩（world-api `setWallRender` / `setRenderDistance` 已有）。**真机帧率 / 发热 / 内存要主会话在手机上测**再定。

未验证项（画面）：Android WebView 80（WebGL1 / WebGL2）、iOS Safari 15 真机上的着色器编译、帧率、发热；iOS WebGL1 片元 uniform 只有 64 个时 Cocos 关 CSM 退回单级阴影（代码按两种都写了，没真机看过）；
低端机 MSAA / 离屏缓冲的显存（泛光已默认关，只在手动开泛光时有）。手机上 ACES 后的整体色调已和原版实录逐镜对过（port/lookcal，见第 4 节）。

爬塔 M4b：4 把双模超武满屏大招（port/tower-m4b）：`node tools/browser/run.mjs tools/browser/scenarios/perf-arsenal.mjs --gpu --size 844x390@3 --port 18544 --quality <low|mid|high> --set m4b`
（同一台 Mac、ANGLE Metal 无头 Chrome，画布 1266×585；量的时候别的会话也在跑，负载 6.7–7.1；**不代表手机**）：第 21 层大地块站在最大那栋楼（d2，3.4 万格）前，四把都 Lv30，各打 6 秒满屏大招——
每 0.6 秒清冷却再放一次大招（黑洞 / 龙卷风场上最多 2 个，空袭信标 / 核爆叠着放）+ 一直按住普攻（每 0.25 秒清出手冷却）。每格「帧率 / 绘制 / 三角形 / 每帧 + gl.finish 中位·95%（ms）/ M4b 特效节点实例峰值 / 每帧掉落峰值格数」：

| 武器 | 低 | 中 | 高 |
|---|---|---|---|
| 黑洞 | 59.8 / 74 / 5 万 / 1.6·3.0 / 40 / 3000 | 59.8 / 203 / 16 万 / 2.3·3.5 / 40 / 3000 | 59.7 / 223 / 22 万 / 1.9·2.5 / 40 / 2903 |
| 空袭 | 59.8 / 137 / 12 万 / 2.4·4.1 / 120 / 2588 | 60.0 / 191 / 26 万 / 2.7·3.8 / 118 / 2570 | 59.8 / 262 / 35 万 / 2.9·4.3 / 116 / 2570 |
| 龙卷风 | 60.0 / 162 / 9 万 / 1.7·3.2 / 62 / 2647 | 59.8 / 211 / 22 万 / 2.2·3.5 / 64 / 2625 | 59.6 / 192 / 30 万 / 2.4·3.9 / 62 / 2559 |
| 核爆 | 59.8 / 37 / 4 万 / 1.7·3.7 / 30 / 2595 | 59.8 / 53 / 7 万 / 2.3·4.2 / 31 / 2595 | 60.0 / 58 / 9 万 / 2.7·5.9 / 30 / 2595 |

- rAF 一直 60；引擎每帧 JS 中位 2.2–3.4 ms、95% 6.3–9.7 ms（核爆最高：分圈切片 + 大塌方建批），每帧逻辑中位 0.6–1.5 ms、6 秒里最慢一帧逻辑 19.5–29.6 ms（同 M4a 的偶发尖峰，出帧最慢 17–33 ms）；
  分帧塌落每帧都压在 3000 格以内（黑洞剥蚀 + 内爆正好吃满预算）；JS 堆 96–201 MB（GC 前）；贴图显存 低 1.7 / 中 3.7 / 高 9.7 MB。
- M4b 自己的特效（全部并进 TowerFx 那一层合批，叠加 / 不透明各一次绘制）实例峰值 30–120 个（空袭叠放十来个信标 + 航弹最多），绘制次数没有因为特效节点上去；绘制 / 三角形主要是塌落块和碎渣。
  核爆那一行绘制少，是因为开头几发就把这块地拆平了（之后都是在空地上炸）。
- **手机要主会话真机测**（满屏核爆 / 两个黑洞 + 大塌方期间的 JS 时间、发热）。


发光件光晕（port/glowbloom）：`node tools/browser/run.mjs tools/browser/scenarios/perf-glow.mjs --gpu --size 844x390@3 --port 18557 --quality <high|mid> [--weapon nuke]`
（同一台 Mac、ANGLE Metal 无头 Chrome，画布 1266×585 → 发光件图 = 第 0 级 633×292（RGBA16F），其下 316×146 / 158×73 / 79×36；量的时候别的会话也在跑，负载 9–10，
同一次测量里「开 → 关 → 开」交替，开取两次平均；**不代表手机**）。每格「绘制 / 每帧 + gl.finish 中位·95%（ms）/ 引擎每帧 JS 中位（ms）」：

| 情况 | 高：光晕开 | 高：光晕关 | 中：光晕开 | 中：光晕关 |
|---|---|---|---|---|
| A 没有发光件（第 1 单，羊角锤按住砸） | 92 / 1.55·2.15 / 1.35（360 帧全跳过） | 92 / 1.8·2.3 / 1.3 | 63 / 1.9·2.65 / 1.9（360 帧全跳过） | 63 / 1.6·2.4 / 1.8 |
| B 巨锤待机（爬塔第 1 层出生点对着楼） | 97 / 2.0·2.75 / 2.2 | 87 / 1.8·2.6 / 1.8 | 80 / 1.95·2.35 / 1.95 | 70 / 1.8·2.1 / 1.8 |
| C 超武满屏（链锤 Lv30 第 21 层按住打） | 227 / 2.05·2.9 / 2.5 | 217 / 2.3·2.6 / 2.1 | 208 / 2.6·2.95 / 2.5 | 198 / 2.2·2.5 / 2.2 |
| C' 超武满屏（核爆弹 Lv30） | 230 / 1.6·2.3 / 2.1 | 220 / 1.4·1.5 / 1.4 | | |

- 没有发光件：光晕整段跳过（configCamera 只把登记的几个渲染器过一遍视锥），绘制次数一样、没有多的 pass，开 / 关的差是测量噪声（这一行「开」比「关」还快）。
- 有发光件：多 10 次绘制（发光件 pass 里重画手持模型 + 3 次降采样 + 3 次累加 + 1 次合成），每帧 + gl.finish 多 0.15–0.4 ms、引擎 JS 多 0–0.4 ms（每个 pass 渲染图的 JS 开销）。
  上一个 Agent 按 1/4 画布起、9 个 pass、RGBA8 的版本量的是 +0.1–0.45 ms，同一个量级。
- 显存：常驻 RGBA16F 发光件图 1.5 MB + 深度 0.7 MB + 三级小图 0.5 MB ≈ 2.7 MB（RGBA8 时 ≈ 1.8 MB）；低画质从开机就不建。
- `--webgl1`（Cocos 退回 WebGL1）高画质照样走 RGBA16F（Mac 的 WebGL1 有 OES_texture_half_float + _linear + EXT_color_buffer_half_float），画面和 WebGL2 一样；强制 RGBA8 也正常。
- 手机上要主会话真机看：带宽小的低端机上 1/2 画布的 RGBA16F 发光件 pass + 全屏合成那一次的开销，Android WebView 80 / iOS 15 有没有半浮点扩展。
