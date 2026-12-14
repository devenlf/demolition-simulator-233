-- 格子墙对拍（synty / wall / collapse / debris）用的补充桩：在 stubs.lua 之后 require。
-- 调用前先设全局 MAKER = 原版工程目录（run-lua.mjs 导出的 MAKER）。
--   cache:GetFile 读 MAKER/assets/<路径>；Material / Model / Variant 最少实现；
--   假场景节点 FakeNode（CreateChild / CreateComponent / SetEnabled / Remove…）；
--   假 CustomGeometry：把 DefineVertex / DefineNormal / DefineTexCoord 记下来，测试里可以逐个子几何比；
--   真正能算的 Quaternion（角度 + 轴、两个方向之间、q * v），Vector3 补上 CrossProduct；
--   lcg()：确定性的 math.random 替身（和 TS 测试里同一个公式），要在 require Debris / Collapse 之前装上。

cache = {
    GetFile = function(_, p)
        local f = io.open(MAKER .. "/assets/" .. p, "rb")
        if not f then return nil end
        local s = f:read("a")
        f:close()
        return { ReadString = function() return s end }
    end,
    -- 原版 2bf27d7 Synty 分片读取：先问磁盘路径，能直接 io.open 就按块读（读出来和 ReadString 一样）
    GetResourceFileName = function(_, p)
        local path = MAKER .. "/assets/" .. p
        local f = io.open(path, "rb")
        if not f then return "" end
        f:close()
        return path
    end,
    GetResource = function() return nil end,
}

local MatMT = { __index = {
    SetTechnique = function() end,
    SetTexture = function() end,
    SetShaderParameter = function(self, k, v) self.params[k] = v end,
    -- 原版 2bf27d7 墙体合批材质 Mat.VoxelVertexPBR / VoxelVertexAlpha（assert 要返回真）
    SetSurfaceShader = function(self, path) self.surface = path; return true end,
} }
Material = { new = function() return setmetatable({ params = {} }, MatMT) end }
Variant = function(v) return v end
Model = { new = function() return {} end }
TRIANGLE_LIST = 0
TU_DIFFUSE = 0

local V = getmetatable(Vector3(0, 0, 0))
function V:CrossProduct(b)
    return Vector3(self.y * b.z - self.z * b.y, self.z * b.x - self.x * b.z, self.x * b.y - self.y * b.x)
end
function V:LengthSquared()
    return self.x * self.x + self.y * self.y + self.z * self.z
end

---------------------------------------------------------------- 假 CustomGeometry
local GeomMT = { __index = {} }
local G = GeomMT.__index
function G:SetNumGeometries(n) self.n = n; for i = 0, n - 1 do self.geoms[i] = self.geoms[i] or { v = {}, nrm = {}, uv = {} } end end
function G:BeginGeometry(gi) self.cur = { v = {}, nrm = {}, uv = {} }; self.geoms[gi] = self.cur end
function G:DefineVertex(p) local v = self.cur.v; v[#v + 1] = p.x; v[#v + 1] = p.y; v[#v + 1] = p.z end
function G:DefineNormal(p) local v = self.cur.nrm; v[#v + 1] = p.x; v[#v + 1] = p.y; v[#v + 1] = p.z end
function G:DefineTexCoord(p) local v = self.cur.uv; v[#v + 1] = p.x; v[#v + 1] = p.y end
-- 原版 2bf27d7 墙体 VoxelPBR 合批：顶点色（底色）记下来，233 版不比（材质颜色走自己的分组）
function G:DefineColor(c) local v = self.cur.col or {}; self.cur.col = v; v[#v + 1] = c end
function G:SetMaterial(gi, m) self.mats[gi] = m end
function G:Commit() end
function G:Clear() self.geoms = {}; self.mats = {}; self.n = 0 end
function G:FillModel() end
function NewGeom() return setmetatable({ geoms = {}, mats = {}, n = 0 }, GeomMT) end

---------------------------------------------------------------- 假场景节点
local NodeMT = { __index = {} }
local N = NodeMT.__index
function N:CreateChild(name)
    local c = NewNode(name)
    c.parent = self
    self.children[#self.children + 1] = c
    return c
end
function N:CreateComponent(t)
    local c
    if t == "CustomGeometry" then c = NewGeom() else c = {} end
    self.components[#self.components + 1] = c
    return c
end
function N:SetEnabled(e) self.enabled = e end
function N:Remove() self.removed = true end
function N:SetScale(s) self.scale = s end
function NewNode(name)
    return setmetatable({ name = name, components = {}, children = {}, enabled = true, position = Vector3(0, 0, 0),
        rotation = Quaternion(0, Vector3(0, 1, 0)), scale = Vector3(1, 1, 1) }, NodeMT)
end

---------------------------------------------------------------- 四元数（w, x, y, z；公式同 Urho3D）
local Q = {}
Q.__index = Q
local function quat(w, x, y, z) return setmetatable({ w = w, x = x, y = y, z = z }, Q) end
Q.__mul = function(q, v)
    if getmetatable(v) == Q then
        return quat(q.w * v.w - q.x * v.x - q.y * v.y - q.z * v.z,
            q.w * v.x + q.x * v.w + q.y * v.z - q.z * v.y,
            q.w * v.y + q.y * v.w + q.z * v.x - q.x * v.z,
            q.w * v.z + q.z * v.w + q.x * v.y - q.y * v.x)
    end
    local qx, qy, qz, w = q.x, q.y, q.z, q.w
    local c1x, c1y, c1z = qy * v.z - qz * v.y, qz * v.x - qx * v.z, qx * v.y - qy * v.x
    local c2x, c2y, c2z = qy * c1z - qz * c1y, qz * c1x - qx * c1z, qx * c1y - qy * c1x
    return Vector3(v.x + 2 * (c1x * w + c2x), v.y + 2 * (c1y * w + c2y), v.z + 2 * (c1z * w + c2z))
end
local function angleAxis(a, ax)
    local l = math.sqrt(ax.x * ax.x + ax.y * ax.y + ax.z * ax.z)
    if l == 0 then l = 1 end
    local h = a * math.pi / 360
    local s = math.sin(h)
    return quat(math.cos(h), ax.x / l * s, ax.y / l * s, ax.z / l * s)
end
Quaternion = function(a, b, c, d)
    if type(a) == "number" and type(b) == "table" then return angleAxis(a, b) end
    if type(a) == "table" and type(b) == "table" then
        local s, e = a:Normalized(), b:Normalized()
        local dd = s.x * e.x + s.y * e.y + s.z * e.z
        if dd > -1 + 1e-6 then
            local cx, cy, cz = s.y * e.z - s.z * e.y, s.z * e.x - s.x * e.z, s.x * e.y - s.y * e.x
            local k = math.sqrt((1 + dd) * 2)
            local inv = 1 / k
            return quat(0.5 * k, cx * inv, cy * inv, cz * inv)
        end
        local ax = Vector3(0, -s.z, s.y)
        if ax:Length() < 1e-6 then ax = Vector3(s.z, 0, -s.x) end
        return angleAxis(180, ax)
    end
    if type(a) == "number" and type(b) == "number" and c ~= nil and d == nil then
        -- 欧拉角（度）：Urho 顺序 Y-X-Z；这里只用到 (0, yaw, 0)
        return angleAxis(b, Vector3(0, 1, 0))
    end
    return quat(1, 0, 0, 0)
end
Vector3.UP = Vector3(0, 1, 0)

---------------------------------------------------------------- 确定性随机数（TS 测试里同一个公式）
--- 装上之后 math.random() 返回 [0,1)，math.random(m, n) 返回 m + floor(r × (n - m + 1))
function lcg(seed)
    local s = seed % 2147483648
    local function nxt()
        s = (s * 1103515245 + 12345) % 2147483648
        return s / 2147483648
    end
    math.random = function(m, n)
        local r = nxt()
        if m == nil then return r end
        if n == nil then m, n = 1, m end
        return m + math.floor(r * (n - m + 1))
    end
end

package.loaded["Game.Sfx"] = package.loaded["Game.Sfx"] or { Play = function() end }
