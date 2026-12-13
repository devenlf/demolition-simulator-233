-- 楼 / 地块对拍（tools/tests/{gen,level-site,buildings,interior,...}.test.mjs）补的桩：在 stubs.lua 之后 require。
--   · cache:GetFile 读原版 assets/ 下的文件（城市包数据 Data/Synty/*.json）
--   · Sfx / Debris / State 这几个引擎相关模块换成空壳
--   · 场景节点 / 材质 / 自定义几何：只记录调用（FakeNode），对拍时把记录导出来和 TS 产出的数据比
--   · 下面的统计函数（genStats 等）两边算同样的东西
local scriptsDir = package.searchpath("Game.Config", package.path):gsub("/Game/Config%.lua$", "")
MAKER_DIR = scriptsDir:gsub("/scripts$", "")

local File = {}
File.__index = File
function File:ReadString() return self.txt end
cache = {
    GetFile = function(_, path)
        local f = io.open(MAKER_DIR .. "/assets/" .. path, "rb")
        if not f then return nil end
        local txt = f:read("a")
        f:close()
        return setmetatable({ txt = txt }, File)
    end,
    -- 原版 2bf27d7 Synty 分片读取：先问磁盘路径，能直接 io.open 就按块读
    GetResourceFileName = function(_, path)
        local full = MAKER_DIR .. "/assets/" .. path
        local f = io.open(full, "rb")
        if not f then return "" end
        f:close()
        return full
    end,
    GetResource = function() return {} end,
}

package.loaded["Game.Sfx"] = { Play = function() end }
package.loaded["Game.Debris"] = { SpawnDust = function() end, SpawnCoin = function() end, SpawnPiece = function() end }
package.loaded["Game.State"] = { contracts = {} }

---------------------------------------------------------------- 假场景：记录建了什么
LOG = { parts = {}, decor = {}, proxies = {}, batches = {}, tapes = {}, colliders = {}, props = {} }

local Node = {}
Node.__index = Node
local function newNode(name, parent)
    return setmetatable({ name = name, parent = parent, children = {}, comps = {}, position = Vector3(0, 0, 0), enabled = true }, Node)
end
function Node:CreateChild(name)
    local n = newNode(name, self)
    self.children[#self.children + 1] = n
    return n
end
function Node:CreateComponent(t)
    local c = { type = t, node = self, castShadows = true }
    if t == "CustomGeometry" then
        LOG.batches[#LOG.batches + 1] = { name = self.name, comp = c }
        c.geoms = {}
        c.SetNumGeometries = function(self2, n) self2.n = n end
        c.BeginGeometry = function(self2, gi) self2.cur = { gi = gi, verts = {} }; self2.geoms[gi + 1] = self2.cur end
        c.DefineVertex = function(self2, v) local t2 = self2.cur.verts; t2[#t2 + 1] = { v.x, v.y, v.z } end
        c.DefineNormal = function() end
        c.DefineTexCoord = function() end
        c.DefineColor = function() end
        c.SetMaterial = function(self2, gi, m) self2.geoms[gi + 1].mat = m end
        c.Commit = function() end
        c.FillModel = function() end
    elseif t == "Text3D" then
        -- 原版 LightWall.lua 的「拆除区」字：只记文字，别的设置（字体、对齐、描边、朝向）一律空实现
        setmetatable(c, { __index = function(_, k)
            if k == "SetText" then return function(self2, s) self2.text = s end end
            return function() end
        end })
    end
    self.comps[t] = c
    return c
end
function Node:GetComponent(t) return self.comps[t] end
function Node:Remove() self.removed = true end
function Node:SetEnabled(e) self.enabled = e end
function Node:SetDeepEnabled(e) self.enabled = e end
function Node:SetScale(s) self.scale = s end
function Node:GetChildren() return self.children end
FakeNode = newNode
-- 材质桩：原版 2026-12-11 新加的 LightWall.lua（光墙）建材质时调 SetTechnique / SetShaderParameter 等，这里一律空实现
local MatMT = { __index = function() return function() end end }
Material = { new = function() return setmetatable({}, MatMT) end }
Model = { new = function() return {} end }
Variant = function(v) return v end
TRIANGLE_LIST = 0
TU_DIFFUSE = 0
-- 四元数只在被砸晃动 / 碎片朝向里用到，结果不参与对拍：乘法返回左边那个
local QMT = {}
QMT.__mul = function(a) return a end
Quaternion = function(a, b, c, d) return setmetatable({ a = a, b = b, c = c, d = d }, QMT) end

function FakeScene() return newNode("Scene", nil) end

-- 材质：记颜色参数
local Mat = {}
function Mat.Color(r, g, b, rough, metal) return { kind = "color", r = r, g = g, b = b, rough = rough or 0.8, metal = metal or 0.0 } end
function Mat.Alpha(r, g, b, a) return { kind = "alpha", r = r, g = g, b = b, a = a } end
function Mat.Glow(r, g, b, a) return { kind = "glow", r = r, g = g, b = b, a = a } end
function Mat.Unlit(r, g, b) return { kind = "unlit", r = r, g = g, b = b } end
function Mat.Model(name) return { name = name } end
function Mat.Part(parent, model, pos, scale, mat, rot)
    local n = parent:CreateChild(model)
    n.position = pos
    n.scale = scale
    local sm = n:CreateComponent("StaticModel")
    sm.material = mat
    sm.castShadows = true
    LOG.parts[#LOG.parts + 1] = { model = model, pos = { pos.x, pos.y, pos.z }, size = { scale.x, scale.y, scale.z }, mat = mat, sm = sm, rot = rot, parent = parent.name }
    return n
end
package.loaded["Game.Mat"] = Mat

--- 拆除区光墙登记表（LightWall.List()）→ 可比较的表：归属、矩形、段数、字数、显示没有、每段网格的顶点、字的位置 / 缩放 / 文字
function DumpLightWalls()
    local out = {}
    for _, w in ipairs(require("Game.LightWall").List()) do
        local geo = w.node.comps.CustomGeometry
        local geoms = {}
        for gi = 1, geo.n or #geo.geoms do
            local vs = {}
            for _, v in ipairs(geo.geoms[gi].verts) do vs[#vs + 1] = v[1]; vs[#vs + 1] = v[2]; vs[#vs + 1] = v[3] end
            geoms[gi] = vs
        end
        local texts = {}
        for _, c in ipairs(w.node.children) do
            if c.name == "LightWallText" then
                local t3 = c.comps.Text3D
                texts[#texts + 1] = { c.position.x, c.position.y, c.position.z, c.scale and c.scale.x or 1, t3 and t3.text or "" }
            end
        end
        out[#out + 1] = { owner = w.owner, rect = w.rect, edges = w.edges, texts = w.texts, enabled = w.node.enabled,
            shadow = geo.castShadows, geoms = geoms, textNodes = texts }
    end
    return out
end

---------------------------------------------------------------- 统计（两边算同样的东西）
--- 32 位滚动哈希
function hashPush(h, v) return (h * 31 + v) & 0xffffffff end

--- 生成的楼：格子 + 颜色 + 外壳的统计（names = 色块名表，顺序和 TS 的 SW_NAMES 一样）
function genStats(g, d, place, mats, names)
    local pidx = {}
    for i, n in ipairs(names) do pidx[n] = i end
    local N = g.nx * g.ny * g.nz
    local kc, pc = {}, {}
    local h = 0
    for i = 1, N do
        local k = g.k[i] or 0
        local p = g.paint[i] and (pidx[g.paint[i]] or 99) or 0
        h = hashPush(h, k * 128 + p)
        kc[tostring(k)] = (kc[tostring(k)] or 0) + 1
        if k >= 10 then pc[tostring(p)] = (pc[tostring(p)] or 0) + 1 end
    end
    local hg = 0
    local nv = 0
    for i, _ in pairs(d.vx) do if i + 1 > nv then nv = i + 1 end end
    for i = 0, nv - 1 do
        hg = hashPush(hg, math.floor(d.vx[i] * 1000 + 0.5))
        hg = hashPush(hg, math.floor(d.vy[i] * 1000 + 0.5))
        hg = hashPush(hg, math.floor(d.vz[i] * 1000 + 0.5))
        hg = hashPush(hg, math.floor(d.vu[i] * 1048576 + 0.5))
        hg = hashPush(hg, math.floor(d.vv[i] * 1048576 + 0.5))
    end
    local ht = 0
    for i = 1, #d.tri do ht = hashPush(ht, d.tri[i]) end
    local hp = 0
    for p = 1, #d.pieceAnchor do
        hp = hashPush(hp, d.pieceAnchor[p] - 1)
        hp = hashPush(hp, d.pieceTriStart[p])
        hp = hashPush(hp, d.pieceTriCount[p])
    end
    local hpo = 0
    for i = 1, N do hpo = hashPush(hpo, (d.pieceOf[i] or 0)) end   -- 0 基碎块号 + 1（没有 = 0）
    return {
        nx = g.nx, ny = g.ny, nz = g.nz, cell = g.cell, solid = d.solid, np = #d.pieceAnchor, nv = nv, nt = #d.tri // 3,
        kc = kc, pc = pc, hk = h, hg = hg, ht = ht, hp = hp, hpo = hpo,
        place = { place.x, place.y, place.z }, mats = mats, wallColor = d.wallColor, roofColor = d.roofColor,
    }
end

---------------------------------------------------------------- 场景记录 → 可比较的数据
--- 清空记录
function ResetLog()
    LOG = { parts = {}, decor = {}, proxies = {}, batches = {}, tapes = {}, colliders = {}, props = {} }
end

--- 一组顶点（每 36 个是一个长方体）还原成长方体 [x0, y0, z0, x1, y1, z1]
local function vertsToBoxes(verts)
    local out = {}
    for b = 0, #verts // 36 - 1 do
        local x0, y0, z0, x1, y1, z1 = math.huge, math.huge, math.huge, -math.huge, -math.huge, -math.huge
        for k = 1, 36 do
            local v = verts[b * 36 + k]
            if v[1] < x0 then x0 = v[1] end
            if v[2] < y0 then y0 = v[2] end
            if v[3] < z0 then z0 = v[3] end
            if v[1] > x1 then x1 = v[1] end
            if v[2] > y1 then y1 = v[2] end
            if v[3] > z1 then z1 = v[3] end
        end
        out[#out + 1] = { x0, y0, z0, x1, y1, z1 }
    end
    return out
end

--- 场景记录（LOG）→ 和 TS 的 SceneSpec 同形的表（不含 group）
function DumpScene()
    local s = { parts = {}, batches = {}, decor = {}, proxies = {}, colliders = {} }
    for _, p in ipairs(LOG.parts) do
        s.parts[#s.parts + 1] = { model = p.model, pos = p.pos, size = p.size, mat = p.mat, castShadows = p.sm.castShadows, parent = p.parent }
    end
    for _, b in ipairs(LOG.batches) do
        -- 拆除区光墙（原版 bf6a7dc LightWall.lua）不是长方体合批，TS 也不放进场景清单：跳过，对拍时用 LightWall.List() 单独比
        if b.name == "LightWall" then goto continue end
        local groups = {}
        for gi = 1, b.comp.n or #b.comp.geoms do
            local g = b.comp.geoms[gi]
            groups[#groups + 1] = { boxes = g and vertsToBoxes(g.verts) or {}, mat = g and g.mat }
        end
        s.batches[#s.batches + 1] = { name = b.name, groups = groups }
        ::continue::
    end
    for _, d in ipairs(LOG.decor) do
        s.decor[#s.decor + 1] = { model = d.model, x = d.x, y = d.y, z = d.z, yaw = d.yaw, scale = d.scale, castShadows = d.sm.castShadows }
    end
    for _, p in ipairs(LOG.proxies) do
        s.proxies[#s.proxies + 1] = { model = p.model, x = p.x, z = p.z, rot = p.rot, mirror = p.mirror, pal = p.pal, castShadows = p.sm.castShadows }
    end
    for _, c in ipairs(LOG.colliders) do s.colliders[#s.colliders + 1] = c end
    return s
end

--- 摆装饰 / 代理：不建网格，只记录（和原版一样：没有数据文件就不摆、返回 nil）
function StubSyntyPlacement()
    local Synty = require("Game.Synty")
    Synty.AtlasMaterial = function() return {} end
    Synty.PlaceDecor = function(_, parent, name, x, z, yaw, scale, y)
        if not Synty.LoadDecor(name) then return nil end
        local n = parent:CreateChild(name)
        local sm = n:CreateComponent("StaticModel")
        sm.castShadows = true
        LOG.decor[#LOG.decor + 1] = { model = name, x = x, y = y or 0, z = z, yaw = yaw, scale = scale, sm = sm }
        return n
    end
    Synty.PlaceProxy = function(_, parent, name, x, z, v)
        if not cache:GetFile("Data/Synty/Proxy/" .. name .. ".json") then return nil end
        local n = parent:CreateChild("Proxy_" .. name)
        local sm = n:CreateComponent("StaticModel")
        sm.castShadows = true
        LOG.proxies[#LOG.proxies + 1] = { model = name, x = x, z = z, rot = v and v.rot or 0, mirror = v and v.mirror or false,
            pal = v and v.pal or 0, sm = sm }
        return n
    end
    local Gen = require("Game.Gen")
    Gen.SkinModel = function() return {} end
end
