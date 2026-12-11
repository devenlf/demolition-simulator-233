-- 从原版 Maker 工程导出数据表给 TS 用（数值、合同、工具、材料、关卡、物价、收入、城市包索引）。
-- 用法（工程根目录）：lua tools/export-lua.lua ../TapTap/maker工程 assets/scripts/game/data   （写成 <名字>.ts）
-- 原版只读；这里只 require 纯数据模块（Config 及其依赖的 Data.*、SyntyIndex、SyntyVariants），函数字段跳过。
local src, out = arg[1], arg[2]
assert(src and out, "用法：lua tools/export-lua.lua <原版工程> <输出目录>")
package.path = src .. "/scripts/?.lua;" .. package.path

-- 引擎类型的桩（数据表里偶尔出现 Vector3 / Color）
local function vec(x, y, z) return { __vec3 = true, x = x or 0, y = y or 0, z = z or 0 } end
Vector3 = setmetatable({}, { __call = function(_, x, y, z) return vec(x, y, z) end })
Vector3.ZERO = vec(0, 0, 0)
Color = function(r, g, b, a) return { r = r, g = g, b = b, a = a or 1 } end
Quaternion = function(a, b, c, d) return { a = a, b = b, c = c, d = d } end

---------------------------------------------------------------- JSON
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
    -- 尽量短：能用 %.15g 还原的就用短的
    local short = string.format("%.15g", v)
    if tonumber(short) == v then s = short end
    return s
end

local encode
encode = function(v, indent, seen)
    local t = type(v)
    if t == "nil" then return "null" end
    if t == "boolean" then return tostring(v) end
    if t == "number" then return num(v) end
    if t == "string" then return esc(v) end
    if t == "function" or t == "userdata" or t == "thread" then return nil end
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
        -- 短的纯数字数组写一行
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
        local e = encode(v[k], nextIndent, seen)
        if e then parts[#parts + 1] = esc(tostring(k)) .. ":" .. (indent and " " or "") .. e end
    end
    seen[v] = nil
    if #parts == 0 then return "{}" end
    return "{" .. pad .. table.concat(parts, "," .. pad) .. pad0 .. "}"
end

--- 写成 TS 模块（Cocos 的脚本系统不直接收 .json import）：export const <常量名> = <JSON>
local CONST = { config = "CONFIG", levels = "LEVELS", runtune = "RUN_TUNE", income = "INCOME_RAW",
    ["synty-index"] = "SYNTY_INDEX", ["synty-variants"] = "SYNTY_VARIANTS", source = "SOURCE" }
local function write(name, value)
    local path = out .. "/" .. name .. ".ts"
    local body = encode(value, 1)
    local f = assert(io.open(path, "w"))
    f:write("// 由 tools/export-lua.lua 从原版 Maker 工程导出，勿手改（改原版后重新导出）\n")
    f:write("/* eslint-disable */\n")
    f:write("export const ", CONST[name] or name:upper(), ": any = ", body, "\n")
    f:close()
    print(string.format("  %-20s %8d 字节", name .. ".ts", #body))
end

---------------------------------------------------------------- 导出
local Config = require("Game.Config")
local cfg = {}
for k, v in pairs(Config) do
    if type(v) ~= "function" then cfg[k] = v end
end
write("config", cfg)

local Levels = require("Data.Levels")
write("levels", { maps = Levels.maps, list = Levels.list })
write("runtune", require("Data.RunTune"))
write("income", require("Data.Income"))

local ok, idx = pcall(require, "Game.SyntyIndex")
if ok then write("synty-index", idx) else print("  跳过 SyntyIndex：" .. tostring(idx)) end
local ok2, var = pcall(require, "Game.SyntyVariants")
if ok2 then write("synty-variants", var) else print("  跳过 SyntyVariants：" .. tostring(var)) end

-- 原版版本号，方便以后对照。从 git archive 解出来的快照目录不是 git 仓库：用环境变量 MAKER_REV 指定
--（例：MAKER_REV=a8418b3 lua tools/export-lua.lua <快照目录> assets/scripts/game/data）
local rev = os.getenv("MAKER_REV")
if not rev or rev == "" then
    local h = io.popen("git -C '" .. src .. "' log -1 --format=%h 2>/dev/null")
    rev = h and h:read("*l") or "?"
    if h then h:close() end
end
write("source", { maker = rev, exportedBy = "tools/export-lua.lua" })
print("原版 " .. rev)
