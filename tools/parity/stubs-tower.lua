-- 爬塔对拍的桩（在 stubs.lua 之后装）：把 Tower.lua 依赖的界面 / 广告 / 埋点 / 排行榜 / 音效 / 合同 / 文件换成可控的记录器，
-- 让 Game.Tower / TowerSave / TowerBuffs / TowerWeapons / TowerArsenal / TowerCards 能在本机 lua 里跑。
-- 记录统一进全局 LOG（{ kind, ... } 列表），测试脚本最后 json 出来和 TS 那边的记录逐条比。
LOG = {}
--- 记一条（nil 参数写成 "nil"，免得 json 出来的数组有洞；TS 那边同样处理）
local function rec(...)
    local n = select("#", ...)
    local t = {}
    for i = 1, n do
        local v = select(i, ...)
        if v == nil then v = "nil" end
        t[i] = v
    end
    LOG[#LOG + 1] = t
end
REC = rec

-- 万能桩：任何字段 / 调用都返回自己（武器模块顶层 require 的 Mat / _shared 等只在函数里用）
local anyStub
anyStub = setmetatable({}, { __index = function() return anyStub end, __call = function() return anyStub end })
for _, m in ipairs({ "Game.Mat", "Game.Debris", "Game.Player", "Game.MeshData", "Game.MeshKit", "Game.Theme" }) do
    package.loaded[m] = anyStub
end
package.loaded["Game.Arsenal._shared"] = anyStub

-- 音效
package.loaded["Game.Sfx"] = { Play = function(name) rec("sfx", name) end, Loop = function() end }

-- 界面：只记提示条 / 金币跳动 / 飘字 / 加载遮罩
HUD_MODAL = false
package.loaded["Game.Hud"] = {
    GOLD = "gold", GOOD = "good", WARN = "warn", WHITE = "white",
    Toast = function(text, color, sec) rec("toast", text, color, sec) end,
    ClearToast = function() rec("clearToast") end,
    PulseCoins = function() rec("pulse") end,
    Float = function(pos, text, color, size) rec("float", text, color, size) end,
    Format = function(n)
        local v = math.floor(n + 0.5)
        local s = tostring(math.abs(v))
        local out = s:reverse():gsub("(%d%d%d)", "%1,"):reverse()
        if out:sub(1, 1) == "," then out = out:sub(2) end
        return (v < 0 and "-" or "") .. out
    end,
    SetLoading = function(on, text) rec("loading", on == true, text) end,
    IsModalOpen = function() return HUD_MODAL end,
    RegisterModal = function() end, AddLayer = function() end, NotifyModal = function() end, RegisterToastBlocker = function() end,
}

-- 埋点：Growth.Page 记下来；TowerGrowth 用原版真模块（它的 HasRun 影响失败卡），事件经 AdService.LogEvent 记
package.loaded["Game.Growth"] = setmetatable({ ready = false }, { __index = function(_, k) return function(...) rec("growth", k, ...) end end })
package.loaded["Game.Ranking"] = { OnTowerFloor = function(f) rec("rank", f) end, MarkTower = function() end }

-- 广告：AD_CAN[placement] = false 时不能看；AD_RESULT = { ok, reason } 队列，Show 时依次取（空了按成功）
AD_CAN = {}
AD_RESULTS = {}
AD_BUSY = false
TODAY = 20000
package.loaded["Game.AdService"] = {
    CanShow = function(p) return AD_CAN[p] ~= false end,
    IsBusy = function() return AD_BUSY end,
    IsUserCancel = function(reason) return reason == "cancel" end,
    TodayKey = function() return TODAY end,
    TrackOffer = function(p, c) rec("offer", p, c) end,
    ResetContract = function() rec("adReset") end,
    LogEvent = function(name, p) rec("event", name, p) end,
    Show = function(p, cb, opts)
        local r = table.remove(AD_RESULTS, 1) or { true, "ok" }
        rec("ad", p, opts and opts.contract or nil, r[1], r[2])
        cb(r[1], r[2])
        return true
    end,
}

-- 合同：只给 Tower 读写的那几个字段
package.loaded["Game.Contract"] = {
    def = nil, toppled = nil, seqDone = false, timeLeft = 0, working = false,
    Working = function() return package.loaded["Game.Contract"].working end,
    ExtendTime = function(s) rec("extend", s) end,
}

-- 存档文件：cjson.encode 把表深拷贝进 FILES 并返回令牌；decode 按令牌取回深拷贝（≈ JSON 往返，不比文本格式）
local function deep(t)
    if type(t) ~= "table" then return t end
    local o = {}
    for k, v in pairs(t) do o[k] = deep(v) end
    return o
end
FILES = {}
local tokenN = 0
cjson = {
    encode = function(t) tokenN = tokenN + 1; local k = "TOKEN#" .. tokenN; FILES[k] = deep(t); return k end,
    decode = function(s) if FILES[s] == nil then error("bad json") end return deep(FILES[s]) end,
}
FILE_WRITE, FILE_READ = 1, 0
DISK = {}
function File(name, mode)
    local f = { name = name, mode = mode }
    function f:IsOpen() return true end
    function f:WriteString(s) DISK[self.name] = s; rec("save") end
    function f:ReadString() return DISK[self.name] end
    function f:Close() end
    return f
end
fileSystem = { FileExists = function(_, name) return DISK[name] ~= nil end }
utf8 = utf8 or {}

--- 取当前存档内容（最后一次 Save 写的表）
function SAVED()
    local tok = DISK["chailou_tower_save.json"]
    return tok and FILES[tok] or nil
end
--- 用一个原始表当存档内容（下一次 Load 读它）
function SET_DISK(raw)
    DISK["chailou_tower_save.json"] = cjson.encode(raw)
end
