// 只在本机浏览器工具里用的 233DS 替身（换掉线上 sdk.js，不进包）：端内、马上登录成功、可玩，
// 让截图 / 场景 / 验收直接进游戏，不被 233 登录遮罩（ui/LoginGate.ts）挡住。
//   window.__fake233 = { play: {allowed:false, reason:'PLAY_TIME_LIMIT'} } 之类可以在页面里改；
//   window.__fake233Status(s) 模拟 onPlayStatusChange；pay 默认返回 10（取消），window.__fake233.pay = 0 模拟付款成功。
// 用法：page.on('request', r => fake233(r) || …)，在 setRequestInterception(true) 之后。
export const SDK233_URL = 'https://wstatic-01-ali.233leyuan.com/common/skills/233-ds/sdk.js'

export const FAKE_233DS = `(function () {
  var cfg = window.__fake233 = window.__fake233 || {};
  var listeners = [];
  window.__fake233Status = function (s) { cfg.play = s; listeners.forEach(function (fn) { fn(s) }) };
  window['233DS'] = {
    init: function () { return Promise.resolve({ platform: cfg.platform || 'inside' }) },
    getPlatform: function () { return cfg.platform || 'inside' },
    login: function () { return Promise.resolve({ status: 'success', userInfo: { uid: cfg.uid || 'preview-user', sid: null } }) },
    fetchUserInfo: function () { return Promise.resolve({ status: 'success', userInfo: { uid: cfg.uid || 'preview-user', sid: null } }) },
    getPlayStatus: function () { return cfg.play || { allowed: true } },
    onPlayStatusChange: function (fn) { listeners.push(fn); return function () {} },
    pay: function () { return Promise.resolve(typeof cfg.pay === 'number' ? cfg.pay : 10) },
    listLeaderboards: function () { return Promise.resolve([]) },
    submitScore: function () { return Promise.resolve({ status: 1 }) },
    openLeaderboard: function () { cfg.opened = (cfg.opened || 0) + 1; return Promise.resolve() }
  };
})();`

/** 请求拦截里调用：是 233DS 的 sdk.js 就回替身并返回 true */
export function fake233(r) {
  if (!r.url().startsWith(SDK233_URL)) return false
  r.respond({ status: 200, contentType: 'text/javascript', body: FAKE_233DS })
  return true
}
