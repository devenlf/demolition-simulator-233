-- 爬塔卡片对拍的界面桩（在 stubs-tower.lua 之后装）：UI.Label / Theme.Button / Theme.AdButton / Theme.Tag / Theme.Panel 都是记录器，
-- 只存 text / visible / disabled / loading / color（Theme.C 的键名）/ kind / count / onClick。
-- CARDS_VIEW() 从 TowerCards 的局部变量（debug.getupvalue）里取出各卡控件，拼成和 TS 的 TowerCards.view() 一样的结构。
local function widget(props)
    props = props or {}
    local w = {
        text = props.text or "", visible = props.visible ~= false, disabled = props.disabled == true, loading = false,
        color = props.fontColor, kind = props.kind, count = nil, onClick = props.onClick, id = props.id,
    }
    function w:SetText(t) self.text = t end
    function w:SetVisible(v) self.visible = v == true end
    function w:SetStyle(s) if s and s.fontColor then self.color = s.fontColor end end
    function w:SetDisabled(d) self.disabled = d == true end
    return w
end
local keyProxy = setmetatable({}, { __index = function(_, k) return k end })
package.loaded["urhox-libs/UI"] = setmetatable({ Label = widget, Panel = widget, Row = widget, Column = widget, ProgressBar = widget },
    { __index = function() return widget end })
package.loaded["Game.Theme"] = {
    C = keyProxy, FS = keyProxy,
    Button = widget,
    AdButton = function(props)
        local w = widget(props)
        local a = { root = w }
        a.SetText = function(t) w.text = t end
        a.SetVisible = function(v) w.visible = v == true end
        a.SetDisabled = function(d) w.disabled = d == true end
        a.SetLoading = function(l) w.loading = l == true end
        a.SetCount = function(r, c) w.count = { r, c } end
        return a
    end,
    Tag = function(text, color) return widget({ text = text, fontColor = color }) end,
    Panel = function(props) local l = widget({ visible = false }); l.onClick = props and props.onClose; return { layer = l } end,
    RegisterPopup = function() end,
    BeginPopup = function() end,
    SetKind = function(btn, k) btn.kind = k end,
}

local function upv(fn, name)
    local i = 1
    while true do
        local n, v = debug.getupvalue(fn, i)
        if not n then return nil end
        if n == name then return v end
        i = i + 1
    end
end
local function W(w)
    if w and w.root then w = w.root end
    if not w then return "nil" end
    return { text = w.text, visible = w.visible, disabled = w.disabled, loading = w.loading, color = w.color or "nil",
        kind = w.kind or "nil", count = w.count or "nil" }
end

function CARDS_VIEW()
    local TC = require("Game.TowerCards")
    local win, fail, starter, buff = upv(TC.ShowWin, "win_"), upv(TC.ShowFail, "fail_"), upv(TC.ShowStarterGuide, "starter_"), upv(TC.ShowBuffPick, "buffPick_")
    local v = {
        winOpen = upv(TC.IsOpen, "winOpen_") == true, failOpen = upv(TC.IsOpen, "failOpen_") == true,
        starterOpen = upv(TC.IsOpen, "starterOpen_") == true, buffOpen = upv(TC.IsOpen, "buffOpen_") == true,
        win = {}, fail = {}, starter = {}, buff = {},
    }
    for _, k in ipairs({ "headline", "earned", "bossFreeBadge", "starterBtn", "weaponBtn", "doubleBtn", "adStrip", "freeUpBtn", "adHint", "note", "buffBtn", "nextBtn" }) do
        v.win[k] = W(win[k])
    end
    v.win.layer = W(win.panel.layer)
    for _, k in ipairs({ "headline", "info", "weakenLabel", "weakenBox", "reviveBtn", "frenzyBtn", "trialBtn", "adHint", "odBox" }) do
        v.fail[k] = W(fail[k])
    end
    v.fail.layer = W(fail.panel.layer)
    for _, k in ipairs({ "title", "desc", "watchBtn", "adHint", "goBtn" }) do v.starter[k] = W(starter[k]) end
    v.starter.layer = W(starter.panel.layer)
    for _, k in ipairs({ "sub", "replaceTitle", "replaceBox", "statusLabel", "rerollBtn", "skipBtn" }) do v.buff[k] = W(buff[k]) end
    v.buff.layer = W(buff.panel.layer)
    v.buff.cards = {}
    for i = 1, 3 do
        local c = buff.cards[i]
        v.buff.cards[i] = { id = c.id or "nil", card = W(c.card), title = W(c.title), tag = W(c.tag), desc = W(c.desc), btn = W(c.btn) }
    end
    v.buff.replaceBtns = {}
    for i = 1, 4 do v.buff.replaceBtns[i] = W(buff.replaceBtns[i]) end
    return v
end

--- 点卡片上的按钮：按原版控件找 onClick（名字和 TS 的 TowerCards.act.xxx 对应）
function CARDS_CLICK(name, arg)
    local TC = require("Game.TowerCards")
    local win, fail, starter, buff = upv(TC.ShowWin, "win_"), upv(TC.ShowFail, "fail_"), upv(TC.ShowStarterGuide, "starter_"), upv(TC.ShowBuffPick, "buffPick_")
    local map = {
        winStarter = win.starterBtn.root, winWeapon = win.weaponBtn.root, winDouble = win.doubleBtn.root, winFreeUp = win.freeUpBtn.root,
        winBuff = win.buffBtn, winNext = win.nextBtn, winPrep = win.prepBtn, winHome = win.homeBtn, winClose = win.panel.layer,
        failRevive = fail.reviveBtn.root, failFrenzy = fail.frenzyBtn.root, failTrial = fail.trialBtn.root,
        failRetry = fail.retryBtn, failPrep = fail.prepBtn, failClose = fail.panel.layer,
        starterWatch = starter.watchBtn.root, starterGo = starter.goBtn, starterClose = starter.panel.layer,
        buffReroll = buff.rerollBtn.root, buffSkip = buff.skipBtn, buffClose = buff.panel.layer,
    }
    if name == "buffCard" then return buff.cards[arg + 1].btn.onClick() end
    if name == "buffReplace" then return buff.replaceBtns[arg].onClick() end
    local w = map[name]
    if not w or not w.onClick then error("没有按钮 " .. tostring(name)) end
    return w.onClick()
end
