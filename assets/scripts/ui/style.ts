// 界面样式（工地主题，照 Theme.lua）：警示黄主按钮、深钢灰面板、黄黑警示条标题栏、切角（bevel）按钮、红点。
// 兼容 233 的 Android WebView 80 / iOS Safari 15：不用 flex gap（用 .gxN / .gyN 的相邻外边距）、不用 inset 简写、
// 不用 aspect-ratio / :is()；网格用 grid-gap。
import { C, pt } from './dom'

/** 切角：左上、右下切（Theme.BEVEL = {10,6}，BEVEL_SM = {7,4}）。::before 是填充（外轮廓），::after 是描边环
 *  （同一外轮廓 + 往里缩 --bw 的内轮廓，evenodd 挖空）。填充半透明时也不会透出描边色。 */
const OUTER = 'var(--cx) 0, 100% 0, 100% calc(100% - var(--cy)), calc(100% - var(--cx)) 100%, 0 100%, 0 var(--cy), var(--cx) 0'
const INNER = 'calc(var(--cx) + var(--bw) * 0.4) var(--bw), calc(100% - var(--bw)) var(--bw), calc(100% - var(--bw)) calc(100% - var(--cy) - var(--bw) * 0.4), ' +
  'calc(100% - var(--cx) - var(--bw) * 0.4) calc(100% - var(--bw)), var(--bw) calc(100% - var(--bw)), var(--bw) calc(var(--cy) + var(--bw) * 0.4), ' +
  'calc(var(--cx) + var(--bw) * 0.4) var(--bw)'
const BEVEL_POLY = `polygon(${OUTER})`
const BEVEL_RING = `polygon(evenodd, ${OUTER}, ${INNER}, var(--cx) 0)`

const STROKE = 'rgba(14,14,16,0.9)'
/** 原版 textStroke = { width = 2, color = stroke } */
const TS = `-1.4px -1.4px 0 ${STROKE}, 1.4px -1.4px 0 ${STROKE}, -1.4px 1.4px 0 ${STROKE}, 1.4px 1.4px 0 ${STROKE}, 0 -1.6px 0 ${STROKE}, 0 1.6px 0 ${STROKE}, -1.6px 0 0 ${STROKE}, 1.6px 0 0 ${STROKE}`

function gaps(): string {
  let s = ''
  for (const g of [1, 2, 3, 4, 5, 6, 7, 8, 10, 12, 14, 16]) {
    s += `.gx${g}>*+*{margin-left:${g}px}.gy${g}>*+*{margin-top:${g}px}`
  }
  return s
}

/**
 * 界面字体（迁移验收 B5）：官方 MiSans Regular / Bold（和原版 Maker 引擎同一套字体）+ Twemoji 兜底 emoji（▶ ⭐ 🏆 …，原版也走它）。
 * 文件是 tools/fonts.mjs 按游戏里实际出现的字子集化的 woff2，构建时拷到 build/web-mobile/fonts/（相对 index.html）。
 * 粗体（font-weight 600 以上，界面里的 .b / 按钮 / 标题都是 700）用真 MiSans-Bold，不靠浏览器合成加粗。
 * 子集里没有的字（玩家看不到的极少数）和字体没加载出来时，退回系统字体。
 */
export const UI_FONT_FAMILY = '"MiSans","Twemoji",-apple-system,"PingFang SC","Noto Sans SC","Noto Sans CJK SC","Source Han Sans SC","Microsoft YaHei","Hiragino Sans GB",sans-serif'
const FONT_FACES =
  '@font-face{font-family:"MiSans";src:url("fonts/MiSans-Regular.woff2") format("woff2");font-weight:100 500;font-style:normal;font-display:swap;}' +
  '@font-face{font-family:"MiSans";src:url("fonts/MiSans-Bold.woff2") format("woff2");font-weight:600 900;font-style:normal;font-display:swap;}' +
  '@font-face{font-family:"Twemoji";src:url("fonts/Twemoji.woff2") format("woff2");font-display:swap;}'

export function styleCss(): string {
  return `${FONT_FACES}
#cl-ui-root{position:fixed;left:0;top:0;width:100%;height:100%;overflow:hidden;pointer-events:none;z-index:20;
  -webkit-user-select:none;user-select:none;-webkit-tap-highlight-color:transparent;-webkit-touch-callout:none;
  font-family:${UI_FONT_FAMILY};}
#cl-ui-root *{box-sizing:border-box;}
.cl-pad{position:absolute;left:0;top:0;width:100%;height:100%;pointer-events:none;touch-action:none;}
.cl-stage{position:absolute;left:0;top:0;transform-origin:0 0;pointer-events:none;color:${C.text};font-size:${pt(13)};line-height:1.3;text-align:left;touch-action:none;}
.cl-stage .ia{pointer-events:auto;cursor:pointer;}
.layer{position:absolute;left:0;top:0;right:0;bottom:0;pointer-events:none;}
.overlay{background:${C.overlay};pointer-events:auto;}
.safe{position:absolute;left:var(--sl);right:var(--sr);top:var(--st);bottom:var(--sb);pointer-events:none;}
.abs{position:absolute;}
.row{display:flex;flex-direction:row;align-items:center;}
.col{display:flex;flex-direction:column;}
.center{display:flex;align-items:center;justify-content:center;}
.grow{flex:1 1 0;min-width:0;min-height:0;}
.nosh{flex-shrink:0;}
.spacer{flex:1 1 auto;}
.wrap{flex-wrap:wrap;}
.b{font-weight:700;}
.ts{text-shadow:${TS};}
.nowrap{white-space:nowrap;}
.ell{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
${gaps()}
.img{display:block;flex-shrink:0;object-fit:contain;pointer-events:none;}
.tint{display:inline-block;flex-shrink:0;-webkit-mask-size:contain;mask-size:contain;-webkit-mask-repeat:no-repeat;mask-repeat:no-repeat;-webkit-mask-position:center;mask-position:center;pointer-events:none;}
.glyph{display:inline-block;flex-shrink:0;pointer-events:none;}
.glyph svg{display:block;}
.ring{display:inline-block;flex-shrink:0;pointer-events:none;}
.ring svg{display:block;}
.hazard{flex-shrink:0;pointer-events:none;}
.scroll{overflow-y:auto;overflow-x:hidden;-webkit-overflow-scrolling:touch;overscroll-behavior:contain;touch-action:pan-y;pointer-events:auto;}
.scrollx{overflow-x:auto;overflow-y:hidden;-webkit-overflow-scrolling:touch;touch-action:pan-x;pointer-events:auto;scrollbar-width:none;}
.scrollx::-webkit-scrollbar{display:none;}
.scroll::-webkit-scrollbar{width:6px;}
.scroll::-webkit-scrollbar-thumb{background:rgba(200,204,210,0.35);border-radius:3px;}
.scroll::-webkit-scrollbar-track{background:transparent;}

/* ---------------- 切角 */
.bv{position:relative;isolation:isolate;--cx:10px;--cy:6px;--bw:1.5px;--bd:${C.edge};--bg:${C.card};}
.bv::before,.bv::after{content:"";position:absolute;left:0;top:0;right:0;bottom:0;z-index:-1;pointer-events:none;}
.bv::before{background:var(--bg);-webkit-clip-path:${BEVEL_POLY};clip-path:${BEVEL_POLY};}
.bv::after{background:var(--bd);-webkit-clip-path:${BEVEL_RING};clip-path:${BEVEL_RING};}
.bvs{--cx:7px;--cy:4px;}
.bv.ia:active::before{filter:brightness(0.82);}

/* ---------------- 按钮（Theme.Button） */
.btn{display:flex;flex-direction:row;align-items:center;justify-content:center;flex-shrink:0;font-weight:700;white-space:nowrap;text-align:center;}
.btn-t{pointer-events:none;}
.s-lg{height:56px;font-size:${pt(17)};padding:0 22px;}
.s-md{height:48px;font-size:${pt(15)};padding:0 16px;}
.s-sm{height:40px;font-size:${pt(13)};padding:0 12px;--cx:7px;--cy:4px;}
.k-primary{--bg:${C.yellow};--bd:${C.yellowDk};color:${C.ink};}
.k-secondary{--bg:#4a515b;--bd:#68707a;color:${C.text};}
.k-danger{--bg:#c43a2c;--bd:#ec604c;color:#fff;}
.k-ad{--bg:${C.ad};--bd:#60d284;color:#fff;}
.k-accent{--bg:${C.orange};--bd:#ffa460;color:#fff;}
.k-ghost{--bg:rgba(30,33,38,0.92);--bd:${C.edge};color:${C.text};}
.btn.dis{--bg:#3e4248;color:#8c8e90;cursor:default;}
.btn.dis:active::before{filter:none;}
.adbtn>*+*{margin-left:8px;}
.adbtn.dis{opacity:0.7;}
.adbtn.ia:active{transform:scale(0.96);}
.adbtn.loading::before{filter:brightness(0.55);}
.adcount{height:20px;padding:0 6px;border-radius:10px;background:${C.yellow};color:${C.ink};font-size:${pt(11)};font-weight:700;display:flex;align-items:center;}

/* ---------------- 小件 */
.reddot{position:absolute;top:3px;right:3px;width:10px;height:10px;border-radius:5px;background:${C.bad};border:1.5px solid rgba(255,255,255,0.9);pointer-events:none;z-index:2;}
.tag{display:inline-flex;align-items:center;flex-shrink:0;border:1px solid;border-radius:3px;padding:1px 6px;font-size:${pt(11)};font-weight:700;line-height:1.25;white-space:nowrap;}
.coinchip{display:flex;align-items:center;height:36px;padding:0 12px 0 6px;border-radius:18px;flex-shrink:0;background:rgba(16,18,21,0.86);border:1.5px solid ${C.edge};}
.coinchip>*+*{margin-left:6px;}
.coinchip-t{color:${C.yellow};font-weight:700;white-space:nowrap;}
.pbar{background:rgba(20,22,26,0.86);border-radius:2px;overflow:hidden;flex-shrink:0;position:relative;}
.pbar-f{height:100%;width:0;transition:width 0.2s ease-out;}
.pb-error{background:#d64030;}
/* 原版 UI.ProgressBar 的 success / warning 在截图里都是浅蓝（合同条收起到线、成就总进度） */
.pb-success{background:#5ab8ee;}
.pb-warning{background:#5ab8ee;}
.pb-info{background:#5ab8ee;}
.pb-yellow{background:${C.yellow};}
.statbar{height:22px;}
.statbar>*+*{margin-left:8px;}
.sb-n{width:40px;flex-shrink:0;font-size:${pt(12)};color:${C.textDim};}
.sb-track{height:10px;flex-shrink:0;background:#101215;border-radius:2px;overflow:hidden;}
.sb-fill{height:100%;width:0;}
.sb-v{width:96px;flex-shrink:0;text-align:right;font-size:${pt(12)};color:${C.text};white-space:nowrap;}
.chip-rank{display:flex;align-items:center;height:36px;padding:0 12px;border-radius:18px;flex-shrink:0;background:rgba(16,18,21,0.86);border:1.5px solid ${C.edge};white-space:nowrap;}
.chip-rank>*+*{margin-left:6px;}

/* ---------------- 页签（Theme.Tabs） */
.tabs{flex-shrink:0;}
.tabs.col{align-items:stretch;}
.tab{display:flex;align-items:center;justify-content:center;padding:0 14px;flex-shrink:0;--bg:#1e2126;--bd:${C.edge};color:${C.text};font-weight:700;white-space:nowrap;}
.tab.on{--bg:${C.yellow};--bd:${C.yellowHi};color:${C.ink};}
.tab-t{pointer-events:none;}

/* ---------------- 面板（Theme.Panel） */
.pcard{display:flex;flex-direction:column;background:${C.panel};border:2px solid ${C.edge};border-radius:4px;overflow:hidden;max-height:100%;position:relative;pointer-events:auto;}
.phead{height:58px;flex-shrink:0;background:${C.panelDark};border-bottom:2px solid ${C.black};}
.phead-row{height:52px;padding-right:4px;}
.pplate{height:40px;padding:0 26px 0 16px;flex-shrink:0;background:${C.yellow};
  -webkit-clip-path:polygon(0 0,calc(100% - 16px) 0,100% 100%,0 100%);clip-path:polygon(0 0,calc(100% - 16px) 0,100% 100%,0 100%);}
.pplate-t{font-size:${pt(20)};color:${C.ink};font-weight:700;white-space:nowrap;}
.phead-right{flex:1 1 0;min-width:0;justify-content:flex-end;margin-left:10px;}
.phead-right>*+*{margin-left:8px;}
.pclose{width:44px;height:44px;flex-shrink:0;display:flex;align-items:center;justify-content:center;--bg:#1e2126;--bd:${C.edge};}
.pbody{flex:1 1 auto;min-height:0;display:flex;flex-direction:column;position:relative;}
.confirm{position:absolute;left:0;top:0;right:0;bottom:0;background:rgba(0,0,0,0.67);display:flex;align-items:center;justify-content:center;z-index:30;pointer-events:auto;}
.confirm-box{width:440px;max-width:92%;padding:18px;display:flex;flex-direction:column;align-items:center;background:${C.panelDark};border:2px solid ${C.orange};border-radius:4px;}
.confirm-box>*+*{margin-top:16px;}
.confirm-msg{font-size:${pt(16)};color:${C.text};text-align:center;white-space:pre-line;width:100%;}

/* ---------------- 局内 HUD（Hud.lua） */
.hud-cross{position:absolute;left:50%;top:50%;width:6px;height:6px;margin:-3px 0 0 -3px;}
.hud-dot{position:absolute;left:0;top:0;width:6px;height:6px;border-radius:3px;background:rgba(255,255,255,0.47);border:1px solid rgba(0,0,0,0.63);}
.hud-combo{position:absolute;left:34px;top:-14px;color:${C.gold};font-weight:700;white-space:nowrap;text-shadow:${TS};}
.hud-aim{position:absolute;left:-150px;top:26px;width:300px;text-align:center;font-size:${pt(13)};color:${C.warn};text-shadow:${TS};}
.hud-charge{position:absolute;left:-35px;top:14px;}
.hud-coins{position:absolute;top:10px;left:14px;}
.hud-coinrow{height:38px;padding:0 14px 0 6px;border-radius:19px;background:rgba(16,18,21,0.67);border:1.5px solid rgba(92,99,108,0.78);}
.hud-coinrow>*+*{margin-left:8px;}
.hud-coin-t{font-size:${pt(22)};color:${C.gold};font-weight:700;line-height:1.15;text-shadow:${TS};display:inline-block;transform-origin:0 50%;}
.hud-cost{padding-left:4px;height:16px;line-height:16px;font-size:${pt(12)};color:rgba(204,206,206,0.94);text-shadow:${TS};white-space:nowrap;}
.hud-bag{padding-left:4px;}
.hud-bag-t{font-size:${pt(12)};color:#fff;text-shadow:${TS};white-space:nowrap;}
.hud-tr{position:absolute;top:8px;right:10px;align-items:flex-end;}
.tile{width:56px;height:54px;display:flex;flex-direction:column;align-items:center;justify-content:center;flex-shrink:0;
  --bg:rgba(26,29,33,0.88);--bd:rgba(92,99,108,0.86);}
.tile>*+*{margin-top:2px;}
.tile-t{font-size:${pt(11)};color:${C.text};white-space:nowrap;}
.tile.flash{--bg:rgba(150,60,20,0.92);--bd:${C.orange};}
.tile-group{--bg:rgba(140,52,16,0.92);--bd:${C.orange};}
.tile-up{width:80px;height:54px;flex-direction:row;--bg:${C.yellow};--bd:${C.yellowHi};--bw:2px;color:${C.ink};font-size:${pt(15)};font-weight:700;}
.tile-up>*+*{margin-left:3px;margin-top:0;}
/* 原版 2bf27d7：爬塔右上整备 / 脱困 / 首页 / 暂停收窄到 50（TOWER_TILE_W） */
.hud-tr.tw .tile{width:50px;}
/* 「超武」入口（原版 2bf27d7 Theme.lua 第 457 行 Theme.SUPER、第 515 行 Theme.SuperButton）：紫色切角，呼吸光 1.8 秒（0.5 − 0.5·cos 一个来回），
   底色 (52,20,96,238)↔(168,84,255,252)、描边 (118,76,196)↔(246,218,255)、字 (250,242,255)。--bg / --bd 是不动时的底色；
   动画直接改 ::before / ::after 的 background-color（自定义属性在 Chrome 80 / Safari 15 的 @keyframes 里不能插值） */
.super-btn{--bg:rgba(52,20,96,0.933);--bd:rgb(118,76,196);--bw:2px;color:rgb(250,242,255);}
.super-btn::before{animation:superBg 1.8s ease-in-out infinite;}
.super-btn::after{animation:superBd 1.8s ease-in-out infinite;}
@keyframes superBg{0%,100%{background-color:rgba(52,20,96,0.933);}50%{background-color:rgba(168,84,255,0.988);}}
@keyframes superBd{0%,100%{background-color:rgb(118,76,196);}50%{background-color:rgb(246,218,255);}}
.tile-super .tile-t{color:rgb(250,242,255);font-weight:700;}
.offer-row{width:204px;justify-content:flex-start;}
/* 爬塔整图「直达下一栋」（原版 2bf27d7 Hud.lua 第 1158 行 hud_tower_next） */
.tw-next{width:104px;height:38px;flex-shrink:0;display:flex;align-items:center;justify-content:center;padding:0 12px;
  --bg:${C.gold};--bd:rgb(215,118,28);--bw:2px;color:rgb(46,30,12);font-size:${pt(13)};font-weight:700;white-space:nowrap;}
.offer-btn{height:50px;max-width:204px;padding:0 12px 0 6px;--bg:${C.yellow};--bd:${C.orange};--bw:2px;color:${C.ink};}
.offer-btn>*+*{margin-left:6px;}
.offer-ic{position:relative;width:34px;height:34px;flex-shrink:0;}
.offer-g{position:absolute;left:0;top:0;width:34px;height:34px;display:flex;align-items:center;justify-content:center;font-size:${pt(18)};font-weight:700;color:${C.ink};}
.offer-c{flex-shrink:1;min-width:0;overflow:hidden;}
.offer-t{font-size:${pt(12)};font-weight:700;white-space:nowrap;}
.offer-s{font-size:${pt(12)};white-space:nowrap;}
.hud-buffs{position:absolute;left:14px;top:110px;}
.buff{height:48px;}
.buff>*+*{margin-left:6px;}
.buff-disc{position:relative;width:48px;height:48px;border-radius:24px;background:rgba(18,20,24,0.78);flex-shrink:0;}
.buff-disc>.ring{position:absolute;left:0;top:0;}
.buff-icon{position:absolute;left:8px;top:8px;}
.buff-glyph{position:absolute;left:0;top:0;width:48px;height:48px;display:flex;align-items:center;justify-content:center;font-size:${pt(18)};color:#fff;font-weight:700;}
.buff-n{font-size:${pt(11)};color:${C.yellow};font-weight:700;text-shadow:${TS};white-space:nowrap;}
.buff-s{font-size:${pt(11)};color:#fff;font-weight:700;text-shadow:${TS};}
.hud-bar{position:absolute;bottom:8px;left:0;right:0;justify-content:center;align-items:center;}
.hud-bar>*+*{margin-left:5px;}
.slot{width:58px;height:60px;display:flex;flex-direction:column;align-items:center;justify-content:center;flex-shrink:0;
  --bg:rgba(26,29,33,0.84);--bd:rgba(92,99,108,0.82);}
.slot>*+*{margin-top:1px;}
.slot.on{--bg:rgba(72,60,18,0.93);--bd:${C.yellow};--bw:2px;}
.slot.trial{--bd:${C.orange};--bw:2px;}
.slot.on.trialon{--bd:${C.orange};}
.slot.lock{--bg:rgba(20,22,25,0.67);--bd:rgba(70,74,80,0.63);--bw:1.2px;}
.slot.lock.buy{--bd:rgba(92,99,108,0.82);}
.slot-name{font-size:${pt(11)};color:${C.text};text-shadow:${TS};white-space:nowrap;max-width:56px;overflow:hidden;text-align:center;line-height:1.2;}
.slot-key{position:absolute;top:2px;left:3px;padding:1px 4px;border-radius:2px;background:rgba(14,16,18,0.86);border:1px solid rgba(120,126,134,0.63);
  font-size:${pt(8)};color:${C.text};font-weight:700;line-height:1.1;pointer-events:none;}
.slot.lock .img{filter:grayscale(1) brightness(0.62);opacity:0.65;}
.hud-hint{position:absolute;bottom:80px;left:0;right:0;display:flex;justify-content:center;}
.hud-hint-t{width:46%;text-align:center;font-size:${pt(14)};color:#fff;text-shadow:${TS};white-space:pre-line;}
.hud-skill{position:absolute;bottom:78px;right:18px;align-items:center;}
.hud-skill>*+*{margin-left:6px;}
.hud-ult{min-width:114px;height:42px;font-size:${pt(13)};padding:0 8px;}
.toastcol{position:absolute;top:236px;left:0;right:0;display:flex;flex-direction:column;align-items:center;pointer-events:none;}
.toastcol>*+*{margin-top:10px;}
.toast{width:100%;display:flex;justify-content:center;pointer-events:none;}
.notice{padding:8px 14px;--bg:rgba(18,20,24,0.88);--bd:${C.orange};--bw:2px;pointer-events:none;}
.notice>*+*{margin-left:8px;}
.notice-a{font-size:${pt(18)};color:${C.orange};font-weight:700;flex-shrink:0;}
.notice-t{width:230px;text-align:center;font-size:${pt(18)};color:${C.yellow};font-weight:700;white-space:normal;flex-shrink:0;}
.toast-t{max-width:720px;width:100%;text-align:center;font-size:${pt(20)};font-weight:700;text-shadow:${TS};white-space:pre-line;transition:opacity 0.2s;}
.float{position:absolute;left:0;top:0;width:260px;text-align:center;font-weight:700;text-shadow:${TS};white-space:nowrap;will-change:transform,opacity;}
.wlabel{position:absolute;left:0;top:0;width:220px;text-align:center;font-size:${pt(13)};text-shadow:${TS};white-space:nowrap;}
.fade{position:absolute;left:0;top:0;right:0;bottom:0;background:#000;pointer-events:none;}
.screen-flash{position:absolute;left:0;top:0;right:0;bottom:0;background:#fff;pointer-events:none;}
.perf{position:absolute;top:132px;left:12px;right:12px;font-size:${pt(13)};color:rgba(255,255,255,0.92);text-shadow:${TS};white-space:pre-line;}

/* 合同条 */
.ct-wrap{position:absolute;top:8px;left:0;right:0;display:flex;justify-content:center;}
.ct{position:relative;display:flex;flex-direction:column;align-items:center;padding:4px 16px 7px;background:rgba(18,20,24,0.66);
  -webkit-clip-path:polygon(0 0,100% 0,100% calc(100% - 10px),calc(100% - 10px) 100%,10px 100%,0 calc(100% - 10px));
  clip-path:polygon(0 0,100% 0,100% calc(100% - 10px),calc(100% - 10px) 100%,10px 100%,0 calc(100% - 10px));}
.ct>*+*{margin-top:3px;}
.ct.mini{padding:4px 10px 2px;}
.ct-title{font-size:${pt(14)};color:#fff;font-weight:700;text-shadow:${TS};white-space:nowrap;}
.ct-time{font-size:${pt(24)};color:${C.gold};font-weight:700;text-shadow:${TS};display:inline-block;white-space:nowrap;}
.ct-lab{font-size:${pt(12)};color:#fff;text-shadow:${TS};width:200px;white-space:nowrap;}
.ct-marker{position:absolute;top:-3px;width:2px;height:16px;background:rgba(255,255,255,0.92);}
.ct-note{font-size:${pt(12)};text-shadow:${TS};width:360px;text-align:center;white-space:pre-line;}
.ct-fold{position:absolute;right:0;top:0;width:40px;height:40px;display:flex;flex-direction:column;align-items:center;justify-content:center;color:rgba(204,206,206,0.94);text-shadow:${TS};line-height:1.1;}
.ct-mini{height:40px;}
.ct-mini>*+*{margin-left:5px;}
.ct-banner{padding:4px 6px;border-radius:3px;background:rgba(20,24,22,0.89);border:1.2px solid ${C.ad};}
.ct-banner>*+*{margin-left:6px;}
/* 爬塔顶栏（原版 2bf27d7 hud_tower_bar：「第N层 · mm:ss · d%/100%」16 号金字 + 120×8 进度条；下一行词缀 13 号粗体、宽 360） */
.ct.tw{padding:4px 14px 5px;}
.ct-tw{padding:2px 0;}
.ct-tw>*+*{margin-left:10px;}
.ct-tw-t{font-size:${pt(16)};color:${C.gold};font-weight:700;text-shadow:${TS};white-space:nowrap;display:inline-block;}
.ct-tw-sp{font-size:${pt(13)};font-weight:700;text-shadow:${TS};width:360px;text-align:center;white-space:nowrap;}

/* ---------------- 爬塔整备 / 四张卡（原版 2bf27d7 TowerPanel / TowerCards） */
.tw-scroll{flex:1 1 0;min-height:0;overflow-y:auto;margin-top:6px;padding-right:6px;-webkit-overflow-scrolling:touch;}
.tw-scroll>*+*{margin-top:6px;}
.tw-wrow{padding:7px 10px;flex-shrink:0;--bg:${C.card};}
.tw-srow{--bg:${C.panelDark};}
.tw-rowbtns{flex-shrink:0;margin-left:8px;}
.tw-rowbtns>*+*{margin-left:5px;}
.tw-b36{height:36px;padding:0 8px;}
.tw-foot{height:56px;flex-shrink:0;padding:0 14px;background:${C.panelDark};border-top:1.5px solid ${C.edge};}
.tw-cardbody{padding:10px;align-items:center;}
.tw-cardbody>*+*{margin-top:5px;}
.tw-c{text-align:center;}
.tw-w100{width:100%;box-sizing:border-box;}
.tw-btnrow>*+*{margin-left:8px;}
.tw-buffcard{min-height:112px;padding:8px;align-items:center;background:${C.panelDark};border:1.5px solid ${C.yellowDk};border-radius:4px;}
.tw-buffcard>*+*{margin-top:4px;}
/* 整备底栏「超武」（TowerPanel.lua 第 399 行：SuperButton 横版，高 48、最小宽 92、左右 14、图标 22 + 15 号字、间距 6） */
.tw-superbtn{min-width:92px;padding:0 14px;}
.tw-superbtn>*+*{margin-left:6px;}
/* 超武面板（TowerPanel.lua 第 361–450 行）：说明条和底栏上边线是 Theme.SUPER.edge 紫；巨锤进阶页卡片 / 小标题 / 列表（第 245–312 行） */
.tw-supintro{flex-shrink:0;padding:5px 10px;background:${C.panelDark};border:1px solid rgb(118,76,196);border-radius:3px;}
.tw-supintro>*+*{margin-left:8px;}
.tw-supfoot{border-top-color:rgb(118,76,196);}
.tw-hcard{flex-shrink:0;padding:10px;background:${C.panelDark};border:1.5px solid ${C.yellowDk};border-radius:4px;}
.tw-hcard>*+*{margin-left:10px;}
.tw-hsec{flex-shrink:0;font-size:${pt(12)};color:${C.yellow};font-weight:700;}
.tw-hrow{flex-shrink:0;padding:6px 10px;background:${C.panelDark};border:1px solid ${C.edge};border-radius:3px;font-size:${pt(12)};}

/* 开箱加倍卡片 */
.boost{position:absolute;top:128px;right:10px;width:264px;padding-bottom:10px;background:rgba(36,40,46,0.94);border:1.5px solid ${C.orange};border-radius:3px;overflow:hidden;pointer-events:auto;}
.boost>*+*{margin-top:7px;}

/* ---------------- 首页（Home.lua） */
.home-l{position:absolute;left:0;top:0;bottom:0;width:70%;background:linear-gradient(to right,rgba(10,12,15,0.93),rgba(10,12,15,0));}
.home-b{position:absolute;left:0;right:0;bottom:0;height:150px;background:linear-gradient(to top,rgba(10,12,15,0.78),rgba(10,12,15,0));}
.home-title{font-size:${pt(44)};color:${C.yellow};font-weight:700;line-height:1.2;
  text-shadow:-2px -2px 0 #0a0a0a,2px -2px 0 #0a0a0a,-2px 2px 0 #0a0a0a,2px 2px 0 #0a0a0a,0 -2.5px 0 #0a0a0a,0 2.5px 0 #0a0a0a,-2.5px 0 0 #0a0a0a,2.5px 0 0 #0a0a0a,0 4px 6px rgba(0,0,0,0.4);}
.home-sub{font-size:${pt(20)};color:${C.text};font-weight:700;text-shadow:${TS};}
.home-co{font-size:${pt(12)};color:${C.textDim};}
.home-main{width:420px;height:76px;padding:0 18px 0 22px;--cx:16px;--cy:10px;--bw:2px;--bg:${C.yellow};--bd:${C.yellowHi};flex-shrink:1;min-width:300px;}
/* 原版 2bf27d7：合同主按钮变窄到 304、右边橙色「无限爬塔」236（窄屏两个都能再缩一点，不出安全区） */
.home-main.narrow{width:304px;min-width:246px;padding:0 14px 0 18px;}
.home-main.narrow>*+*{margin-left:12px;}
.home-tower{width:236px;height:76px;padding:0 14px;--cx:14px;--cy:10px;--bw:2px;--bg:${C.orange};--bd:rgb(255,168,96);flex-shrink:1;min-width:200px;}
.home-tower>*+*{margin-left:8px;}
.home-tower-t{font-size:${pt(20)};color:${C.ink};font-weight:700;line-height:1.2;white-space:nowrap;}
.home-tower-s{font-size:${pt(11)};color:#362210;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;margin-top:1px;}
.home-main>*+*{margin-left:14px;}
.home-main-t{font-size:${pt(24)};color:${C.ink};font-weight:700;line-height:1.2;white-space:nowrap;}
.home-main-s{font-size:${pt(12)};color:#403214;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
.home-tile{width:86px;height:76px;flex-direction:column;justify-content:center;--bg:rgba(34,38,44,0.92);}
.home-tile>*+*{margin-top:4px;}
.home-tile-t{font-size:${pt(12)};color:${C.text};font-weight:700;white-space:nowrap;}
.home-train{height:40px;padding:0 16px 0 8px;--bd:${C.yellowDk};--bg:rgba(34,38,44,0.92);}
.home-train>*+*{margin-left:8px;}
.home-q{width:24px;height:24px;border-radius:12px;background:${C.yellow};color:${C.ink};font-size:${pt(15)};font-weight:700;display:flex;align-items:center;justify-content:center;}
.home-note{font-size:${pt(12)};color:${C.yellow};font-weight:700;text-shadow:${TS};white-space:nowrap;}
.home-set{width:48px;height:48px;justify-content:center;--bg:rgba(34,38,44,0.92);}
.home-daily{position:absolute;right:20px;bottom:106px;width:150px;height:76px;flex-direction:column;justify-content:center;--bw:2px;--bd:${C.orange};--bg:rgba(48,36,22,0.94);}
.home-daily>*+*{margin-top:2px;}

/* ---------------- 合同书 / 验收单（纸面 + 盖章） */
.paper{width:94%;max-width:820px;height:94%;max-height:600px;background:#f6efde;border:2px solid #bea06e;border-radius:6px;padding:12px 16px;
  display:flex;flex-direction:row;color:#3a2a1c;pointer-events:auto;will-change:transform;}
.paper>*+*{margin-left:14px;}
.p-ink{color:#3a2a1c;}
.p-dim{color:#806a52;}
.p-faint{color:rgba(58,42,28,0.27);}
.p-div{width:1px;flex-shrink:0;background:rgba(58,42,28,0.27);}
.p-h1{font-size:${pt(22)};font-weight:700;line-height:1.25;}
.p-rule{flex-shrink:0;}
.p-rule>div:first-child{height:2px;background:rgba(204,40,34,0.67);}
.p-rule>div:last-child{height:1px;background:rgba(204,40,34,0.43);margin-top:2px;}
.p-sec-t{font-size:${pt(13)};font-weight:700;}
.p-txt{font-size:${pt(13)};white-space:pre-line;line-height:1.45;}
.p-kv{width:50%;padding:1px 0;align-items:flex-start;}
.p-kv>*+*{margin-left:6px;}
.p-k{width:64px;flex-shrink:0;font-size:${pt(12)};color:#806a52;line-height:1.5;white-space:nowrap;letter-spacing:-0.5px;}
.p-v{flex:1 1 0;min-width:0;font-size:${pt(13)};line-height:1.4;}
.p-chips{display:flex;flex-wrap:wrap;margin:0 -6px -5px 0;}
.p-chip{width:128px;height:36px;padding:0 5px;margin:0 6px 5px 0;border-radius:3px;background:#ece0c4;border:1px solid #bea06e;flex-shrink:0;}
.p-chip>*+*{margin-left:5px;}
.p-chip-n{font-size:${pt(12)};font-weight:700;white-space:nowrap;line-height:1.2;}
.p-chip-p{font-size:${pt(11)};color:#806a52;white-space:nowrap;line-height:1.2;}
.p-sum{font-size:${pt(13)};text-align:center;background:#ece0c4;border-radius:4px;padding:5px 6px;white-space:pre-line;}
.p-small{font-size:${pt(11)};color:#806a52;}
.seal{position:relative;border-radius:50%;border:3px solid;display:flex;flex-direction:column;align-items:center;justify-content:center;transform:rotate(-12deg);line-height:1;pointer-events:none;text-align:center;}
.seal>*+*{margin-top:1px;}
.seal-top{font-weight:700;white-space:nowrap;}
.stamp-slot{position:relative;border-radius:50%;border:1px solid rgba(58,42,28,0.27);display:flex;align-items:center;justify-content:center;flex-shrink:0;}
.stamp-hint{font-size:${pt(11)};color:rgba(58,42,28,0.27);}
.stamp-seal{position:absolute;left:0;top:0;opacity:0;}
.stamp-tool{position:absolute;width:86px;display:flex;flex-direction:column;align-items:center;opacity:0;pointer-events:none;z-index:3;}
.stars{display:flex;}
.star{width:58px;text-align:center;font-size:${pt(44)};line-height:1.1;color:#cdc2ac;display:inline-block;}
.ledger{font-size:${pt(15)};font-weight:700;color:#965c0a;white-space:pre-line;opacity:0;}
.ledger.emph{font-size:${pt(17)};color:#b0301e;}
.ledger.in{animation:ledgerIn 0.18s ease-out forwards;}
@keyframes ledgerIn{from{opacity:0.2;transform:translateX(-10px);}to{opacity:1;transform:translateX(0);}}

/* ---------------- 工具棚 */
.shop-grid{display:grid;grid-template-columns:repeat(auto-fill,128px);grid-gap:8px;}
.shop-card{width:128px;height:116px;flex-direction:column;justify-content:center;--bw:2px;}
.shop-card>*+*{margin-top:3px;}
.shop-card.on{--bg:${C.cardHi};--bd:${C.yellow};}
.shop-card.use{--bd:${C.good};}
.shop-card.dim{--bg:${C.cardLock};}
.shop-card.dim .img{filter:grayscale(0.6) brightness(0.62);opacity:0.8;}
.shop-card-n{font-size:${pt(11)};font-weight:700;color:${C.text};white-space:nowrap;}
.shop-card-s{font-size:${pt(11)};font-weight:700;white-space:nowrap;}
.shop-detail{width:330px;flex-shrink:0;padding:12px;background:${C.panelDark};border:1.5px solid ${C.edge};border-radius:3px;}
.shop-detail>*+*{margin-top:8px;}
.tierpill{height:20px;padding:0 6px;display:flex;align-items:center;background:${C.yellow};border-radius:2px;font-size:${pt(11)};color:${C.ink};font-weight:700;white-space:nowrap;}
.up-grid{display:flex;flex-wrap:wrap;justify-content:space-between;}
.up-row{width:49%;min-height:74px;padding:8px 12px;margin-bottom:8px;background:${C.card};border:1.5px solid ${C.edge};border-radius:3px;}
.up-row>*+*{margin-left:10px;}

/* ---------------- 合同板 */
.board-grid{display:grid;grid-template-columns:repeat(auto-fill,300px);grid-column-gap:10px;}
.bcard{width:300px;min-height:98px;padding:9px 10px;margin-bottom:10px;align-items:flex-start;}
.bcard>*+*{margin-left:10px;}
.bcard.rec{--bd:${C.yellow};--bw:2.5px;}
.bcard.lock{--bg:${C.cardLock};opacity:0.72;}
.bnum{width:34px;height:34px;flex-shrink:0;justify-content:center;--bg:${C.yellow};--bd:${C.yellow};--cx:7px;--cy:4px;font-size:${pt(13)};font-weight:700;color:${C.ink};}
.bcard.lock .bnum{--bg:#60646a;--bd:#60646a;}
.bdone{position:absolute;right:8px;bottom:6px;border:2px solid rgba(204,40,34,0.92);border-radius:3px;padding:0 5px;transform:rotate(-10deg);opacity:0.9;
  font-size:${pt(11)};color:#ec5446;font-weight:700;white-space:nowrap;}
.chtab{height:42px;padding:0 12px;flex-shrink:0;--bg:#1e2126;--bd:${C.edge};--cx:7px;--cy:4px;}
.chtab>*+*{margin-left:6px;}
.chtab.on{--bg:${C.yellow};--bd:${C.yellowHi};}
.chtab-t{font-size:${pt(13)};font-weight:700;color:${C.text};white-space:nowrap;}
.chtab-s{font-size:${pt(12)};color:${C.yellow};white-space:nowrap;}
.chtab.on .chtab-t{color:${C.ink};}
.chtab.on .chtab-s{color:#5a3c00;}
.note-box{width:100%;padding:10px 14px;margin-bottom:6px;background:${C.panelDark};border-radius:3px;border:1px solid ${C.edge};text-align:center;font-size:${pt(12)};color:${C.textDim};}

/* ---------------- 设置 */
.set-row{height:56px;padding:0 14px;flex-shrink:0;background:${C.card};border:1px solid #464c54;border-radius:3px;}
.set-row>*+*{margin-left:14px;}
.set-lab{width:118px;flex-shrink:0;font-size:${pt(16)};font-weight:700;color:${C.text};}
.set-note{font-size:${pt(12)};color:${C.textDim};white-space:pre-line;}
.slider{position:relative;height:28px;flex:0 1 260px;min-width:80px;pointer-events:auto;touch-action:none;cursor:pointer;}
.slider-track{position:absolute;left:0;right:0;top:12px;height:4px;border-radius:2px;background:#14161a;}
.slider-fill{position:absolute;left:0;top:12px;height:4px;border-radius:2px;background:${C.yellow};}
.slider-thumb{position:absolute;top:5px;width:18px;height:18px;margin-left:-9px;border-radius:9px;background:${C.yellow};border:2px solid #5ab8ee;}
.slider.dis{opacity:0.45;}
.toggle{width:56px;height:32px;border-radius:16px;background:#3e4248;border:1.5px solid #5a6068;position:relative;flex-shrink:0;}
.toggle::after{content:"";position:absolute;left:3px;top:3px;width:23px;height:23px;border-radius:12px;background:#f2f2f4;transition:left 0.15s;}
.toggle.on{background:${C.yellow};border-color:${C.yellowDk};}
.toggle.on::after{left:27px;}

/* ---------------- 成就 */
.ach-grid{display:flex;flex-wrap:wrap;justify-content:space-between;}
.ach{width:49%;height:86px;padding:0 12px;margin-bottom:8px;}
.ach>*+*{margin-left:10px;}
.ach.done{--bg:${C.cardHi};--bd:${C.yellow};}
.ach.no{opacity:0.88;}
.ach-ic{width:44px;height:44px;border-radius:22px;background:${C.panelDark};border:1.5px solid ${C.edge};flex-shrink:0;justify-content:center;}
.ach-badge{height:24px;padding:0 8px;border-radius:2px;background:#464a50;font-size:${pt(11)};font-weight:700;color:${C.text};flex-shrink:0;display:flex;align-items:center;white-space:nowrap;}
.ach.done .ach-badge{background:${C.yellow};color:${C.ink};}

/* ---------------- 成绩 + 称号墙 */
.rec-item{padding:6px 8px;margin-bottom:5px;background:${C.card};border-radius:5px;border:1px solid ${C.edge};}
.rec-item>*+*{margin-left:8px;}
.rec-item.on{background:${C.cardHi};border:2px solid ${C.yellow};padding:5px 7px;}
.rec-item.lock{background:#2c3036;}
.rec-board{padding:8px 10px;margin-bottom:8px;background:${C.panelDark};border-radius:3px;border:1px solid ${C.edge};}
.rec-board>*+*{margin-left:10px;}
.rec-board.on{border:2px solid ${C.yellow};padding:7px 9px;}
.rec-glyph{width:32px;height:32px;border-radius:16px;background:${C.yellow};color:${C.ink};font-size:${pt(16)};font-weight:700;flex-shrink:0;justify-content:center;}
.rec-num{width:28px;height:28px;flex-shrink:0;justify-content:center;--bg:${C.yellow};--bd:${C.yellow};--cx:7px;--cy:4px;font-size:${pt(12)};font-weight:700;color:${C.ink};}
.rec-item.lock .rec-num{--bg:#60646a;--bd:#60646a;}
.rec-ch{padding:6px 0 5px;}
.rec-ch>*+*{margin-left:8px;}
.rec-row{height:34px;padding:0 8px;border-radius:4px;background:${C.card};flex-shrink:0;}
.rec-row:nth-child(even){background:#2c3036;}
.rec-row>*+*{margin-left:8px;}
.rec-row.pb{background:#5c4c18;}
.rec-stat{flex:1 1 0;min-width:0;padding:8px 10px;background:${C.card};border:1px solid ${C.edge};border-radius:3px;}
.rec-stat+.rec-stat{margin-left:8px;}
.t-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(112px,1fr));grid-gap:8px;}
.plaque{height:92px;flex-direction:column;justify-content:center;padding:6px 6px 4px;--cx:7px;--cy:4px;}
.plaque>*+*{margin-top:4px;}
.plaque.on{--bg:${C.cardHi};--bd:${C.yellow};--bw:2px;}
.plaque.off{--bg:#2a2d32;--bd:#464a50;}
.pq-medal{width:44px;height:44px;border-radius:22px;display:flex;align-items:center;justify-content:center;font-size:${pt(18)};background:${C.panelDark};border:2px solid ${C.edge};flex-shrink:0;}
.plaque.on .pq-medal{border-color:${C.yellow};background:#3a3218;}
.plaque.off .pq-medal{filter:grayscale(1);opacity:0.55;}
.pq-name{font-size:${pt(12)};font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:100%;text-align:center;}
.plaque.off .pq-name{color:${C.textMute};}
.pq-eq{position:absolute;left:4px;top:4px;padding:0 4px;border-radius:2px;background:${C.good};color:${C.ink};font-size:${pt(10)};font-weight:700;}
.pq-new{position:absolute;right:4px;top:4px;padding:0 4px;border-radius:2px;background:${C.bad};color:#fff;font-size:${pt(10)};font-weight:700;}
.t-detail{position:absolute;left:0;top:0;right:0;bottom:0;background:rgba(8,10,12,0.8);display:flex;align-items:center;justify-content:center;z-index:20;pointer-events:auto;}
.t-card{width:420px;max-width:92%;max-height:96%;overflow-y:auto;padding:0 18px 16px;background:${C.panelDark};border:2px solid ${C.edge};border-radius:4px;display:flex;flex-direction:column;align-items:center;text-align:center;}
.t-card>*+*{margin-top:8px;}
.t-medal{width:72px;height:72px;border-radius:36px;display:flex;align-items:center;justify-content:center;font-size:${pt(30)};background:#3a3218;border:3px solid ${C.yellow};}
.t-card.off .t-medal{filter:grayscale(1);opacity:0.6;border-color:${C.edge};background:${C.card};}
.ttoast{position:absolute;left:50%;transform:translateX(-50%);padding:6px 14px;border-radius:4px;background:rgba(24,27,31,0.94);border:1.5px solid ${C.yellow};
  font-size:${pt(13)};white-space:nowrap;animation:ttoastIn 3.3s ease-out forwards;pointer-events:none;}
@keyframes ttoastIn{0%{opacity:0;margin-top:8px;}8%{opacity:1;margin-top:0;}85%{opacity:1;}100%{opacity:0;}}

/* ---------------- 新手训练场 */
.train{position:absolute;left:14px;top:96px;width:292px;padding:0 10px 9px;--bd:${C.yellowDk};--bg:rgba(22,25,30,0.89);pointer-events:none;}
.train>*+*{margin-top:5px;}
.train-head{height:32px;margin:0 -10px;padding:0 4px 0 10px;background:${C.yellow};}
.train-head>*+*{margin-left:6px;}
.train-hb{height:26px;padding:0 9px;display:flex;align-items:center;flex-shrink:0;--bg:rgba(30,26,20,0.18);--bd:rgba(30,26,20,0.47);--bw:1px;--cx:7px;--cy:4px;
  font-size:${pt(11)};color:${C.ink};font-weight:700;white-space:nowrap;}
.train-ring{position:absolute;border:3px solid ${C.yellow};border-radius:6px;pointer-events:none;}
.train-arrow{position:absolute;width:40px;text-align:center;font-size:${pt(26)};color:${C.yellow};text-shadow:${TS};pointer-events:none;line-height:1;}

/* ---------------- 加载页 */
.loading{position:absolute;left:0;top:0;right:0;bottom:0;background:#14171b;display:flex;flex-direction:column;align-items:center;justify-content:center;pointer-events:auto;}
.loading>*+*{margin-top:12px;}

/* ---------------- 触控面板编辑条 */
.pad-edit{position:absolute;top:8px;left:0;right:0;display:flex;flex-direction:column;align-items:center;pointer-events:none;}
.pad-edit>*+*{margin-top:8px;}
.pad-bar{background:rgba(54,35,19,0.92);border-radius:12px;border:2px solid rgba(214,180,116,0.86);padding:6px 8px 6px 14px;pointer-events:auto;}
.pad-bar>*+*{margin-left:10px;}
.pad-btn{height:38px;padding:0 14px;border-radius:19px;display:flex;align-items:center;font-size:${pt(14)};font-weight:700;color:#fff6e0;background:#4e6a8a;white-space:nowrap;}
.pad-btn.pri{background:#6ec0f4;color:#132232;}
.pad-sel{background:rgba(54,35,19,0.92);border-radius:12px;border:2px solid rgba(214,180,116,0.86);padding:8px 14px;align-items:center;pointer-events:auto;}
.pad-sel>*+*{margin-top:6px;}
`
}
