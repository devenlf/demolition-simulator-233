-- 爬塔模式数据导出（独立于 tools/export-lua.lua，免得和合同模式同步互相踩）：从原版快照导出爬塔数据表给 TS 用。
-- 用法（工程根目录）：node tools/export-tower.mjs          （推荐：先按 tools/parity/tower-pin.json 解出原版快照再调本脚本）
--                     lua tools/export-tower.lua <原版快照目录> assets/scripts/game/data <原版提交号>
-- 原版只读；这里只 require 数据模块（Data.TowerTune / Data.TowerFloors）和几个爬塔模块里的数据字段（函数字段跳过）：
--   tower-tune.ts     ≈ Data/TowerTune.lua 的全部非函数字段（常数、COIN_TOOLS、SUPER_WEAPONS、SKILLS、WEAPON_TUNE、HAMMER_STAGE_TUNE、AFFIXES…）
--   tower-floors.ts   ≈ Data/TowerFloors.lua（Lua 1 基数组 → TS 0 基：第 N 层在下标 N - 1）
--   tower-buffs.ts    ≈ Game/TowerBuffs.lua 的 MAX_SLOTS / POOL
--   tower-weapons.ts  ≈ Game/TowerWeapons.lua 的 LIST / EVO_DESCS（只导原表，不含 __index 元方法回退）+ AdService.TOWER_PLACEMENTS
--   tower-arsenal.ts  ≈ Game/TowerArsenal.lua 的 MODULES + 各 Game/Arsenal/<id>.lua 的数据字段（id、name、unlockFloor、tool、levels、skill、colors…），
--                       外加 BuildView 闭包里的 VIEW_SPEC（模型调色板 / glow 颜色 / 握把位置，武器模型导出用）
--   tower-source.ts   原版提交号
local src, out, rev = arg[1], arg[2], arg[3]
assert(src and out, "用法：lua tools/export-tower.lua <原版快照目录> <输出目录> [原版提交号]")
package.path = src .. "/scripts/?.lua;" .. package.path

---------------------------------------------------------------- 引擎类型桩
local function vec(x, y, z) return { x = x or 0, y = y or 0, z = z or 0 } end
Vector3 = setmetatable({}, { __call = function(_, x, y, z) return vec(x, y, z) end })
Vector3.ZERO = vec(0, 0, 0)
Vector2 = function(x, y) return { x = x or 0, y = y or 0 } end
Color = function(r, g, b, a) return { r = r, g = g, b = b, a = a or 1 } end
-- Urho3D Quaternion(x, y, z) 三个参数 = 欧拉角（度）；四个参数 = w, x, y, z
Quaternion = function(a, b, c, d)
    if d == nil then return { euler = { a or 0, b or 0, c or 0 } } end
    return { w = a, x = b, y = c, z = d }
end
-- 万能桩：任何字段 / 调用都返回自己（武器模块顶层 require 的 Mat / _shared 只在函数里用）
local anyStub
anyStub = setmetatable({}, { __index = function() return anyStub end, __call = function() return anyStub end })
for _, m in ipairs({ "Game.Mat", "Game.Arsenal._shared", "Game.Debris", "Game.Sfx", "Game.Player", "Game.Hud", "Game.Growth",
    "Game.MeshData", "Game.MeshKit", "Game.Yield", "urhox-libs/UI" }) do
    package.loaded[m] = anyStub
end
-- TowerSave 顶层 require 了 State（只在函数里用）：给空表，免得把整个合同模式拉进来
package.loaded["Game.State"] = {}

---------------------------------------------------------------- JSON（同 tools/export-lua.lua 的编码：键排序、短数字）
local function isArray(t)
    local n = 0
    for k in pairs(t) do
        if type(k) ~= "number" or k < 1 or k % 1 ~= 0 then return false end
        n = n + 1
    end
    for i = 1, n do if t[i] == nil then return false end end
    return true
end

local function esc(s)
    return '"' .. s:gsub('[%c"\\]', function(c)
        local map = { ['"'] = '\\"', ['\\'] = '\\\\', ['\n'] = '\\n', ['\r'] = '\\r', ['\t'] = '\\t' }
        return map[c] or string.format("\\u%04x", c:byte())
    end) .. '"'
end

local function num(v)
    if math.type(v) == "integer" then return tostring(v) end
    if v ~= v or v == math.huge or v == -math.huge then return "null" end
    local s = string.format("%.17g", v)
    local short = string.format("%.15g", v)
    if tonumber(short) == v then s = short end
    -- 浮点整数（如 50.0）照原样写成整数（JS 不分）
    return s
end

-- 这些键在原版里是数组，空的时候 Lua 分不出 {} 是数组还是表：写成 []（TS 那边按数组用）
local EMPTY_AS_ARRAY = { rules = true, grips = true, list = true }

local encode
encode = function(v, indent, seen, key)
    local t = type(v)
    if t == "nil" then return "null" end
    if t == "boolean" then return tostring(v) end
    if t == "number" then return num(v) end
    if t == "string" then return esc(v) end
    if t == "function" or t == "userdata" or t == "thread" then return nil end
    if next(v) == nil and key and EMPTY_AS_ARRAY[key] then return "[]" end
    seen = seen or {}
    assert(not seen[v], "循环引用")
    seen[v] = true
    local pad = indent and ("\n" .. string.rep("  ", indent)) or ""
    local pad0 = indent and ("\n" .. string.rep("  ", indent - 1)) or ""
    local nextIndent = indent and indent + 1 or nil
    local parts = {}
    if isArray(v) and next(v) ~= nil then
        for _, x in ipairs(v) do
            local e = encode(x, nextIndent, seen)
            parts[#parts + 1] = e or "null"
        end
        seen[v] = nil
        local flat = true
        for _, x in ipairs(v) do if type(x) == "table" then flat = false break end end
        if flat then return "[" .. table.concat(parts, ",") .. "]" end
        return "[" .. pad .. table.concat(parts, "," .. pad) .. pad0 .. "]"
    end
    local keys = {}
    for k, x in pairs(v) do
        if type(x) ~= "function" then keys[#keys + 1] = k end
    end
    table.sort(keys, function(a, b) return tostring(a) < tostring(b) end)
    for _, k in ipairs(keys) do
        local e = encode(v[k], nextIndent, seen, k)
        if e then parts[#parts + 1] = esc(tostring(k)) .. ":" .. (indent and " " or "") .. e end
    end
    seen[v] = nil
    if #parts == 0 then return "{}" end
    return "{" .. pad .. table.concat(parts, "," .. pad) .. pad0 .. "}"
end

local function write(name, const, value, note)
    local path = out .. "/" .. name .. ".ts"
    local body = encode(value, 1)
    local f = assert(io.open(path, "w"))
    f:write("// 由 tools/export-tower.lua 从原版 Maker 工程导出，勿手改（原版改了以后 node tools/export-tower.mjs 重新导出）\n")
    if note then f:write("// ", note, "\n") end
    f:write("/* eslint-disable */\n")
    f:write("export const ", const, ": any = ", body, "\n")
    f:close()
    print(string.format("  %-20s %8d 字节", name .. ".ts", #body))
end

--- 只留非函数字段（浅拷贝；子表原样）
local function dataFields(t)
    local o = {}
    for k, v in pairs(t) do
        if type(v) ~= "function" then o[k] = v end
    end
    return o
end

---------------------------------------------------------------- 导出
local TowerTune = require("Data.TowerTune")
write("tower-tune", "TOWER_TUNE", dataFields(TowerTune), "≈ Data/TowerTune.lua 的全部非函数字段；公式在 game/tower/tower-tune.ts")

local TowerFloors = require("Data.TowerFloors")
write("tower-floors", "TOWER_FLOORS", TowerFloors, "≈ Data/TowerFloors.lua；Lua 1 基 → TS 0 基：第 N 层 = TOWER_FLOORS[N - 1]")

local TowerBuffs = require("Game.TowerBuffs")
write("tower-buffs", "TOWER_BUFFS", { MAX_SLOTS = TowerBuffs.MAX_SLOTS, POOL = TowerBuffs.POOL }, "≈ Game/TowerBuffs.lua 的 MAX_SLOTS / POOL")

local TowerWeapons = require("Game.TowerWeapons")
local evo = {}
for k, v in pairs(TowerWeapons.EVO_DESCS) do evo[k] = v end -- pairs 只走原表，不触发 __index 回退
local okAd, AdService = pcall(require, "Game.AdService")
assert(okAd, "AdService 加载失败：" .. tostring(AdService))
write("tower-weapons", "TOWER_WEAPONS", {
    LIST = TowerWeapons.LIST,
    EVO_DESCS = evo,
    TOWER_PLACEMENTS = AdService.TOWER_PLACEMENTS,
}, "≈ Game/TowerWeapons.lua 的 LIST / EVO_DESCS（只导原表）+ Game/AdService.lua 的 TOWER_PLACEMENTS")

-- 超级武器模块：直接 require 每个模块（不走 TowerArsenal.Register 的规范化，规范化在 TS 里照搬并对拍）
local TowerArsenal = require("Game.TowerArsenal")
local weapons = {}
for i, path in ipairs(TowerArsenal.MODULES) do
    local W = require(path)
    local d = dataFields(W)
    -- VIEW_SPEC 是模块里的局部表：从 BuildView 闭包的上值里取（没有就算了，核爆这类自己拼模型）
    if type(W.BuildView) == "function" then
        local k = 1
        while true do
            local name, val = debug.getupvalue(W.BuildView, k)
            if not name then break end
            if name == "VIEW_SPEC" and type(val) == "table" then d.viewSpec = val end
            k = k + 1
        end
    end
    d.module = path
    d.hasSkillFn = type(W.Skill) == "function"
    d.hasSkillCooldownFn = type(W.SkillCooldown) == "function"
    weapons[i] = d
end
write("tower-arsenal", "TOWER_ARSENAL", { MODULES = TowerArsenal.MODULES, weapons = weapons },
    "≈ Game/TowerArsenal.lua 的 MODULES + Game/Arsenal/<id>.lua 的数据字段（按 MODULES 顺序；viewSpec = BuildView 用的 VIEW_SPEC）")

if not rev or rev == "" then
    local h = io.popen("git -C '" .. src .. "' log -1 --format=%h 2>/dev/null")
    rev = h and h:read("*l") or "?"
    if h then h:close() end
end
write("tower-source", "TOWER_SOURCE", { maker = rev, exportedBy = "tools/export-tower.lua" })
print("原版 " .. rev)
