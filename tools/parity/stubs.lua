-- 对拍用的引擎桩：Vector3 / Color / Quaternion / Yield / cache 等最少实现；json(v) 编码结果
local V = {}
V.__index = V
local function vec(x, y, z) return setmetatable({ x = x or 0, y = y or 0, z = z or 0 }, V) end
V.__add = function(a, b) return vec(a.x + b.x, a.y + b.y, a.z + b.z) end
V.__sub = function(a, b) return vec(a.x - b.x, a.y - b.y, a.z - b.z) end
V.__mul = function(a, b)
  if type(a) == "number" then return vec(a * b.x, a * b.y, a * b.z) end
  if type(b) == "number" then return vec(a.x * b, a.y * b, a.z * b) end
  return vec(a.x * b.x, a.y * b.y, a.z * b.z)
end
V.__unm = function(a) return vec(-a.x, -a.y, -a.z) end
function V:Length() return math.sqrt(self.x * self.x + self.y * self.y + self.z * self.z) end
function V:Normalized() local l = self:Length(); if l == 0 then return vec() end return vec(self.x / l, self.y / l, self.z / l) end
function V:DotProduct(b) return self.x * b.x + self.y * b.y + self.z * b.z end
function V:CrossProduct(b) return vec(self.y * b.z - self.z * b.y, self.z * b.x - self.x * b.z, self.x * b.y - self.y * b.x) end
function V:Lerp(b, f) return vec(self.x + (b.x - self.x) * f, self.y + (b.y - self.y) * f, self.z + (b.z - self.z) * f) end
function V:Abs() return vec(math.abs(self.x), math.abs(self.y), math.abs(self.z)) end
function V:Normalize() local l = self:Length(); if l > 0 then self.x, self.y, self.z = self.x / l, self.y / l, self.z / l end end
function V:Equals(b) return self.x == b.x and self.y == b.y and self.z == b.z end
V.__div = function(a, b) return vec(a.x / b, a.y / b, a.z / b) end
V.__eq = function(a, b) return a.x == b.x and a.y == b.y and a.z == b.z end
Vector3 = setmetatable({ ZERO = vec(0, 0, 0), ONE = vec(1, 1, 1), UP = vec(0, 1, 0), DOWN = vec(0, -1, 0), FORWARD = vec(0, 0, 1), BACK = vec(0, 0, -1), RIGHT = vec(1, 0, 0), LEFT = vec(-1, 0, 0) }, { __call = function(_, x, y, z) return vec(x, y, z) end })
Vector2 = function(x, y) return { x = x or 0, y = y or 0 } end
Color = function(r, g, b, a) return { r = r, g = g, b = b, a = a or 1 } end
Quaternion = function(a, b, c, d) return { a = a, b = b, c = c, d = d } end
package.loaded["Game.Yield"] = { tick = function() end, Begin = function() end, End = function() end }

local function isArray(t)
  local n = 0
  for k in pairs(t) do if type(k) ~= "number" or k < 1 or k % 1 ~= 0 then return false end n = n + 1 end
  for i = 1, n do if t[i] == nil then return false end end
  return true
end
function json(v)
  local t = type(v)
  if t == "nil" then return "null" end
  if t == "boolean" then return tostring(v) end
  if t == "number" then
    if v ~= v or v == math.huge or v == -math.huge then return "null" end
    if math.type(v) == "integer" then return tostring(v) end
    return string.format("%.17g", v)
  end
  if t == "string" then return '"' .. v:gsub('[%c"\\]', function(c) return string.format("\\u%04x", c:byte()) end) .. '"' end
  if t ~= "table" then return "null" end
  local parts = {}
  if isArray(v) and next(v) ~= nil then
    for _, x in ipairs(v) do parts[#parts + 1] = json(x) end
    return "[" .. table.concat(parts, ",") .. "]"
  end
  for k, x in pairs(v) do
    if type(x) ~= "function" then parts[#parts + 1] = json(tostring(k)) .. ":" .. json(x) end
  end
  return "{" .. table.concat(parts, ",") .. "}"
end
