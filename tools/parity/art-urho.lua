-- 美术对拍用的引擎桩（在 stubs.lua 之后 require('art-urho')）：
--   · 真四元数（Urho3D 语义：Quaternion(x,y,z) 欧拉 / (angle, axis) / (from, to) / (w,x,y,z)，q*q、q*v）
--   · 记录用的 Node / CustomGeometry / StaticModel / Material / cache，跑原版 MeshKit / Mat / Tools / Grinder… 不用改原版
--   · dumpNode(n) 把节点树序列化成可 json() 的表（位置、四元数、缩放、组件：几何顶点 / 法线 / 材质参数）
local Q = {}
Q.__index = Q
local function quat(w, x, y, z) return setmetatable({ w = w, x = x, y = y, z = z }, Q) end
local D2R2 = math.pi / 360
local sin, cos, sqrt = math.sin, math.cos, math.sqrt

local function fromEuler(x, y, z)
  x, y, z = x * D2R2, y * D2R2, z * D2R2
  local sx, cx, sy, cy, sz, cz = sin(x), cos(x), sin(y), cos(y), sin(z), cos(z)
  return quat(cy * cx * cz + sy * sx * sz, cy * sx * cz + sy * cx * sz, sy * cx * cz - cy * sx * sz, cy * cx * sz - sy * sx * cz)
end
local function fromAngleAxis(angle, axis)
  local n = axis:Normalized()
  local a = angle * D2R2
  local s = sin(a)
  return quat(cos(a), n.x * s, n.y * s, n.z * s)
end
local function fromRotationTo(a, b)
  a, b = a:Normalized(), b:Normalized()
  local d = a:DotProduct(b)
  if d > -1 + 1e-6 then
    local c = a:CrossProduct(b)
    local s = sqrt((1 + d) * 2)
    local inv = 1 / s
    return quat(0.5 * s, c.x * inv, c.y * inv, c.z * inv)
  end
  local axis = Vector3(1, 0, 0):CrossProduct(a)
  if axis:Length() < 1e-6 then axis = Vector3(0, 1, 0):CrossProduct(a) end
  return fromAngleAxis(180, axis)
end

Q.__mul = function(a, b)
  if getmetatable(b) == Q then
    return quat(a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z,
      a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y,
      a.w * b.y + a.y * b.w + a.z * b.x - a.x * b.z,
      a.w * b.z + a.z * b.w + a.x * b.y - a.y * b.x)
  end
  local c1x, c1y, c1z = a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x
  local c2x, c2y, c2z = a.y * c1z - a.z * c1y, a.z * c1x - a.x * c1z, a.x * c1y - a.y * c1x
  return Vector3(b.x + 2 * (c1x * a.w + c2x), b.y + 2 * (c1y * a.w + c2y), b.z + 2 * (c1z * a.w + c2z))
end

Quaternion = setmetatable({}, { __call = function(_, a, b, c, d)
  if a == nil then return quat(1, 0, 0, 0) end
  if type(a) == 'table' and type(b) == 'table' then return fromRotationTo(a, b) end
  if type(a) == 'number' and type(b) == 'table' then return fromAngleAxis(a, b) end
  if d ~= nil then return quat(a, b, c, d) end
  if c ~= nil then return fromEuler(a, b, c) end
  return fromAngleAxis(a, Vector3(0, 0, 1))
end })
Quaternion.IDENTITY = quat(1, 0, 0, 0)

TRIANGLE_LIST, TS_LOCAL, TS_PARENT, TS_WORLD = 0, 0, 1, 2
Variant = function(v) return v end
cache = { GetResource = function(_, t, name) return { resType = t, name = name } end }
Model = { new = function() return { isModel = true } end }

---------------------------------------------------------------- 材质
local M = {}
M.__index = M
Material = { new = function() return setmetatable({ params = {} }, M) end }
function M:SetTechnique(_, t) self.technique = t.name end
function M:SetShaderParameter(k, v) self.params[k] = v end

---------------------------------------------------------------- 组件
local G = {}
G.__index = G
local function newGeometry() return setmetatable({ type = 'CustomGeometry', geoms = {}, mats = {}, castShadows = false }, G) end
function G:SetNumGeometries(n) self.n = n end
function G:BeginGeometry(i, _) self.cur = { v = {}, nrm = {} }; self.geoms[i + 1] = self.cur end
function G:DefineVertex(p) local v = self.cur.v; v[#v + 1] = p.x; v[#v + 1] = p.y; v[#v + 1] = p.z end
function G:DefineNormal(p) local v = self.cur.nrm; v[#v + 1] = p.x; v[#v + 1] = p.y; v[#v + 1] = p.z end
function G:Commit() end
function G:SetMaterial(i, m) self.mats[i + 1] = m end
function G:FillModel(model) model.geoms = self.geoms end
function G:SetEnabled(b) self.enabled = b end

local S = {}
S.__index = S
local function newStatic() return setmetatable({ type = 'StaticModel', castShadows = false, mats = {} }, S) end
function S:SetMaterial(i, m) self.mats[i + 1] = m end
function S:SetEnabled(b) self.enabled = b end

---------------------------------------------------------------- 节点
local N = {}
N.__index = N
function NewNode(name)
  return setmetatable({ name = name or '', position = Vector3(0, 0, 0), rotation = quat(1, 0, 0, 0), scale = Vector3(1, 1, 1),
    children = {}, components = {}, enabled = true }, N)
end
function N:CreateChild(name)
  local c = NewNode(name)
  c.parent = self
  self.children[#self.children + 1] = c
  return c
end
function N:CreateComponent(t)
  local c = t == 'CustomGeometry' and newGeometry() or (t == 'StaticModel' and newStatic() or { type = t })
  self.components[#self.components + 1] = c
  return c
end
function N:GetComponent(t)
  for _, c in ipairs(self.components) do if c.type == t then return c end end
  return nil
end
function N:SetDeepEnabled(b) self.enabled = b end
function N:SetEnabled(b) self.enabled = b end
function N:Remove()
  self.removed = true
  local p = self.parent
  if not p then return end
  for i, c in ipairs(p.children) do if c == self then table.remove(p.children, i) break end end
end
function N:GetChild(name, rec)
  for _, c in ipairs(self.children) do
    if c.name == name then return c end
    if rec then local r = c:GetChild(name, true); if r then return r end end
  end
  return nil
end
function N:GetChildren(rec)
  local out = {}
  local function walk(n)
    for _, c in ipairs(n.children) do out[#out + 1] = c; if rec then walk(c) end end
  end
  walk(self)
  return out
end
function N:Rotate(q, _) self.rotation = self.rotation * q end
function N:SetScale(s) self.scale = Vector3(s, s, s) end

---------------------------------------------------------------- 序列化
function DumpMat(m)
  if not m then return nil end
  local p = m.params
  local function col(c) return c and { c.r, c.g, c.b, c.a } or nil end
  return { tech = m.technique, diff = col(p.MatDiffColor), spec = col(p.MatSpecColor), emis = col(p.MatEmissiveColor),
    metal = p.Metallic, rough = p.Roughness }
end
function DumpQ(q) return { q.w, q.x, q.y, q.z } end
function DumpV(v) return { v.x, v.y, v.z } end
function DumpComp(c)
  if c.type == 'CustomGeometry' then
    local gs = {}
    for i, g in ipairs(c.geoms) do gs[i] = { v = g.v, n = g.nrm, mat = DumpMat(c.mats[i]) } end
    return { type = c.type, geoms = gs, shadow = c.castShadows }
  elseif c.type == 'StaticModel' then
    local mats = {}
    for i, m in ipairs(c.mats) do mats[i] = DumpMat(m) end
    local geoms
    if c.model and c.model.geoms then
      geoms = {}
      for i, g in ipairs(c.model.geoms) do geoms[i] = { v = g.v, n = g.nrm } end
    end
    return { type = c.type, model = c.model and c.model.name or nil, geoms = geoms, mat = DumpMat(c.material), mats = mats,
      shadow = c.castShadows }
  end
  return { type = c.type }
end
function DumpNode(n)
  local comps, kids = {}, {}
  for i, c in ipairs(n.components) do comps[i] = DumpComp(c) end
  for i, c in ipairs(n.children) do kids[i] = DumpNode(c) end
  return { name = n.name, pos = DumpV(n.position), rot = DumpQ(n.rotation), scale = DumpV(n.scale), enabled = n.enabled,
    comps = comps, kids = kids }
end

--- 深度优先在函数的上值里找名为 name 的上值（原版 local function 拿出来用）：返回持有它的函数和上值序号
local function findRef(fn, name, seen)
  if seen[fn] then return nil end
  seen[fn] = true
  local i = 1
  while true do
    local n = debug.getupvalue(fn, i)
    if not n then break end
    if n == name then return fn, i end
    i = i + 1
  end
  i = 1
  while true do
    local n, v = debug.getupvalue(fn, i)
    if not n then break end
    if type(v) == 'function' then
      local f, k = findRef(v, name, seen)
      if f then return f, k end
    end
    i = i + 1
  end
  return nil
end

--- 取上值的值（找不到报错）
function FindUpvalue(fn, name)
  local f, k = findRef(fn, name, {})
  assert(f, '找不到上值 ' .. name)
  local _, v = debug.getupvalue(f, k)
  return v
end

--- 设上值（闭包共享同一个上值）
function SetUpvalue(fn, name, value)
  local f, k = findRef(fn, name, {})
  assert(f, '找不到上值 ' .. name)
  debug.setupvalue(f, k, value)
end

--- 万能桩：任何字段都是返回桩的函数
function AutoStub()
  local s = {}
  return setmetatable(s, { __index = function(_, k)
    if type(k) == 'number' then return nil end
    return function() return AutoStub() end
  end })
end

--- 确定性随机（Park–Miller），TS 侧用同一个
function Lcg(seed)
  local s = seed
  return function()
    s = (s * 16807) % 2147483647
    return s / 2147483647
  end
end

--- 一个特效节点这一帧的记录：{ 可见, x, y, z, qw, qx, qy, qz, sx, sy, sz, 材质? }
function InstRec(n, en, withMat)
  local sm = n:GetComponent('StaticModel')
  local mat = nil
  if withMat and sm then mat = DumpMat(sm.material) end
  return { en and 1 or 0, n.position.x, n.position.y, n.position.z, n.rotation.w, n.rotation.x, n.rotation.y, n.rotation.z,
    n.scale.x, n.scale.y, n.scale.z, mat }
end
