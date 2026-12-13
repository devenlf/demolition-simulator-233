"""解析 .glb 并与原版 Data/WeaponMeshes/<id>.lua 对比。

用法: python3 -I verify_glb.py <weapon.glb> [<weapon.lua>] [--quiet]
  - 列出节点 / mesh / primitive / material、每个 primitive 三角形数与顶点数、文件大小、包围盒；
  - 与 Lua 对比：每槽三角形数、包围盒、muzzle，以及逐三角形几何匹配（Lua 坐标做 z 取反 + 绕序反转后应与 glb 一致）；
  - 末行输出一行 JSON 摘要（SUMMARY {...}），批量汇总用。
"""
import json
import math
import os
import re
import struct
import sys

TOL = 1e-4  # Lua 数值保留 5 位小数，glb 为 float32


def load_glb(path):
    data = open(path, "rb").read()
    magic, version, length = struct.unpack_from("<4sII", data, 0)
    assert magic == b"glTF" and version == 2, "不是 glTF 2.0 GLB"
    assert length == len(data), f"GLB 头长度 {length} != 文件长度 {len(data)}"
    off = 12
    js, binc = None, b""
    while off < len(data):
        clen, ctype = struct.unpack_from("<I4s", data, off)
        chunk = data[off + 8: off + 8 + clen]
        if ctype == b"JSON":
            js = json.loads(chunk.decode("utf-8"))
        elif ctype == b"BIN\x00":
            binc = chunk
        off += 8 + clen
    return js, binc


COMP = {5120: ("b", 1), 5121: ("B", 1), 5122: ("h", 2), 5123: ("H", 2), 5125: ("I", 4), 5126: ("f", 4)}
NCOMP = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4, "MAT4": 16}


def read_accessor(js, binc, idx):
    acc = js["accessors"][idx]
    bv = js["bufferViews"][acc["bufferView"]]
    fmt, size = COMP[acc["componentType"]]
    n = NCOMP[acc["type"]]
    stride = bv.get("byteStride", size * n)
    base = bv.get("byteOffset", 0) + acc.get("byteOffset", 0)
    out = []
    for i in range(acc["count"]):
        vals = struct.unpack_from("<" + fmt * n, binc, base + i * stride)
        out.append(vals if n > 1 else vals[0])
    return out


def parse_lua(path):
    txt = open(path, encoding="utf-8").read()
    parts = []
    for m in re.finditer(r'\{\s*mat\s*=\s*"([^"]+)",\s*tris\s*=\s*\{(.*?)\}\s*\}', txt, re.S):
        nums = [float(x) for x in re.findall(r"-?\d+(?:\.\d+)?(?:e-?\d+)?", m.group(2))]
        assert len(nums) % 12 == 0
        tris = [nums[i:i + 12] for i in range(0, len(nums), 12)]
        parts.append((m.group(1), tris))
    mz = re.search(r"muzzle\s*=\s*\{\s*x\s*=\s*(-?[\d.]+),\s*y\s*=\s*(-?[\d.]+),\s*z\s*=\s*(-?[\d.]+)", txt)
    muzzle = tuple(float(v) for v in mz.groups()) if mz else None
    return parts, muzzle


def sub(a, b):
    return (a[0] - b[0], a[1] - b[1], a[2] - b[2])


def cross(a, b):
    return (a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0])


def dot(a, b):
    return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]


def close(a, b):
    return max(abs(a[0] - b[0]), abs(a[1] - b[1]), abs(a[2] - b[2])) < TOL


def tri_match(t, u):
    """t、u 为 3 个顶点；返回 'same'（同绕序）、'flip'（反绕序）或 None。"""
    for r in range(3):
        if all(close(t[i], u[(i + r) % 3]) for i in range(3)):
            return "same"
    rev = (u[0], u[2], u[1])
    for r in range(3):
        if all(close(t[i], rev[(i + r) % 3]) for i in range(3)):
            return "flip"
    return None


def main():
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    quiet = "--quiet" in sys.argv
    glb_path = args[0]
    lua_path = args[1] if len(args) > 1 else None
    js, binc = load_glb(glb_path)
    size = os.path.getsize(glb_path)
    say = (lambda *a: None) if quiet else print

    say(f"文件: {os.path.basename(glb_path)}  大小 {size} B ({size / 1024:.1f} KB)")
    say(f"asset: {js.get('asset')}")
    say(f"extensionsUsed: {js.get('extensionsUsed', [])}  extensionsRequired: {js.get('extensionsRequired', [])}")
    say(f"textures: {len(js.get('textures', []))}  images: {len(js.get('images', []))}  samplers: {len(js.get('samplers', []))}")
    say("节点:")
    for i, nd in enumerate(js.get("nodes", [])):
        say(f"  [{i}] {nd.get('name')!r} mesh={nd.get('mesh')} T={nd.get('translation')} R={nd.get('rotation')} S={nd.get('scale')} children={nd.get('children')}")
    say(f"scene roots: {[js['nodes'][n].get('name') for n in js['scenes'][js.get('scene', 0)]['nodes']]}")

    mats = js.get("materials", [])
    say("材质:")
    for i, m in enumerate(mats):
        pbr = m.get("pbrMetallicRoughness", {})
        say(f"  [{i}] {m.get('name')!r} baseColorFactor={pbr.get('baseColorFactor')} metallic={pbr.get('metallicFactor')} "
            f"roughness={pbr.get('roughnessFactor')} emissiveFactor={m.get('emissiveFactor')} ext={m.get('extensions')} "
            f"alphaMode={m.get('alphaMode', 'OPAQUE')} doubleSided={m.get('doubleSided', False)} "
            f"baseColorTexture={'baseColorTexture' in pbr}")

    # glb 三角形（按材质名归组；节点均无变换时直接用局部坐标，有变换则报错提示）
    glb_tris = {}
    prim_rows = []
    total_tris = 0
    total_verts = 0
    bmin = [1e9] * 3
    bmax = [-1e9] * 3
    wind_bad = 0
    node_of_mesh = {nd["mesh"]: nd for nd in js.get("nodes", []) if "mesh" in nd}
    say("mesh / primitive:")
    for mi, mesh in enumerate(js.get("meshes", [])):
        nd = node_of_mesh.get(mi, {})
        if any(k in nd for k in ("translation", "rotation", "scale", "matrix")):
            print(f"  !! 节点 {nd.get('name')} 带变换，包围盒/匹配按局部坐标算会偏")
        for pi, prim in enumerate(mesh["primitives"]):
            mode = prim.get("mode", 4)
            mat_name = mats[prim["material"]]["name"] if "material" in prim else None
            pos = read_accessor(js, binc, prim["attributes"]["POSITION"])
            nor = read_accessor(js, binc, prim["attributes"]["NORMAL"]) if "NORMAL" in prim["attributes"] else None
            idx = read_accessor(js, binc, prim["indices"]) if "indices" in prim else list(range(len(pos)))
            ntri = len(idx) // 3
            idx_type = js["accessors"][prim["indices"]]["componentType"] if "indices" in prim else None
            pacc = js["accessors"][prim["attributes"]["POSITION"]]
            for k in range(3):
                bmin[k] = min(bmin[k], pacc["min"][k])
                bmax[k] = max(bmax[k], pacc["max"][k])
            lst = glb_tris.setdefault(mat_name, [])
            for t in range(ntri):
                a, b, c = (pos[idx[3 * t]], pos[idx[3 * t + 1]], pos[idx[3 * t + 2]])
                lst.append((a, b, c))
                if nor is not None:
                    fn = cross(sub(b, a), sub(c, a))
                    if dot(fn, nor[idx[3 * t]]) <= 0:
                        wind_bad += 1
            total_tris += ntri
            total_verts += len(pos)
            prim_rows.append((mesh.get("name"), pi, mat_name, ntri, len(pos)))
            say(f"  mesh {mesh.get('name')!r} prim#{pi} material={mat_name!r} mode={mode} tris={ntri} verts={len(pos)} "
                f"attrs={sorted(prim['attributes'].keys())} indexType={idx_type}")
    dims = [bmax[k] - bmin[k] for k in range(3)]
    say(f"合计: 三角形 {total_tris}  顶点 {total_verts}")
    say(f"包围盒(Cocos 坐标): min=({bmin[0]:.4f},{bmin[1]:.4f},{bmin[2]:.4f}) max=({bmax[0]:.4f},{bmax[1]:.4f},{bmax[2]:.4f}) 尺寸=({dims[0]:.4f},{dims[1]:.4f},{dims[2]:.4f}) m")
    say(f"绕序检查（CCW 叉积与 NORMAL 同向）：不一致 {wind_bad} / {total_tris}")
    mz_node = next((nd for nd in js.get("nodes", []) if nd.get("name") == "muzzle"), None)
    mz = tuple(mz_node.get("translation", [0, 0, 0])) if mz_node else None
    say(f"muzzle 节点 translation: {mz}")

    summary = {
        "glb": os.path.basename(glb_path), "size": size, "tris": total_tris, "verts": total_verts,
        "slots": [r[2] for r in prim_rows], "prims": [[r[0], r[2], r[3], r[4]] for r in prim_rows],
        "dims": [round(d, 4) for d in dims], "muzzle": mz, "wind_bad": wind_bad,
        "ext": js.get("extensionsUsed", []),
    }

    if lua_path:
        parts, lmz = parse_lua(lua_path)
        say(f"\n== 对比原版 {os.path.basename(lua_path)}（Lua 坐标 → Cocos：(x,y,z)→(x,y,-z)，绕序 v0,v1,v2 → v0,v2,v1）")
        lmin = [1e9] * 3
        lmax = [-1e9] * 3
        lua_total = 0
        ok = True
        geo_same = geo_flip = geo_miss = 0
        normal_bad = 0
        lua_order = [p[0] for p in parts]
        glb_order = [r[2] for r in prim_rows]
        say(f"槽顺序 Lua={lua_order}  glb={glb_order}  {'一致' if lua_order == glb_order else '不一致'}")
        ok &= lua_order == glb_order
        for mat, tris in parts:
            lua_total += len(tris)
            g = glb_tris.get(mat, [])
            say(f"  槽 {mat:14s} Lua 三角 {len(tris):5d}  glb 三角 {len(g):5d}  {'OK' if len(tris) == len(g) else '不一致'}")
            ok &= len(tris) == len(g)
            # 空间哈希：按质心 1cm 格子
            grid = {}
            for gi, t in enumerate(g):
                c = tuple(math.floor((t[0][k] + t[1][k] + t[2][k]) / 3 / 0.01) for k in range(3))
                grid.setdefault(c, []).append(gi)
            used = set()
            for row in tris:
                v = [(row[0], row[1], row[2]), (row[3], row[4], row[5]), (row[6], row[7], row[8])]
                for p in v:
                    for k in range(3):
                        lmin[k] = min(lmin[k], p[k])
                        lmax[k] = max(lmax[k], p[k])
                m = [(p[0], p[1], -p[2]) for p in v]
                exp = (m[0], m[2], m[1])
                c = [math.floor((exp[0][k] + exp[1][k] + exp[2][k]) / 3 / 0.01) for k in range(3)]
                found = None
                for dx in (-1, 0, 1):
                    for dy in (-1, 0, 1):
                        for dz in (-1, 0, 1):
                            for gi in grid.get((c[0] + dx, c[1] + dy, c[2] + dz), []):
                                if gi in used:
                                    continue
                                r = tri_match(exp, g[gi])
                                if r:
                                    found = (gi, r)
                                    break
                            if found:
                                break
                        if found:
                            break
                    if found:
                        break
                if not found:
                    geo_miss += 1
                    continue
                used.add(found[0])
                if found[1] == "same":
                    geo_same += 1
                else:
                    geo_flip += 1
                # 法线：Lua 法线 z 取反后应与 glb 三角形几何法线同向
                ln = (row[9], row[10], -row[11])
                t = g[found[0]]
                fn = cross(sub(t[1], t[0]), sub(t[2], t[0]))
                fl = math.sqrt(dot(fn, fn))
                if fl > 1e-12 and dot(fn, ln) / fl < 0.99:
                    normal_bad += 1
        cmin = (lmin[0], lmin[1], -lmax[2])
        cmax = (lmax[0], lmax[1], -lmin[2])
        bb_ok = all(abs(cmin[k] - bmin[k]) < 1e-3 and abs(cmax[k] - bmax[k]) < 1e-3 for k in range(3))
        say(f"  三角形总数 Lua {lua_total}  glb {total_tris}  {'OK' if lua_total == total_tris else '不一致'}")
        say(f"  Lua 包围盒(原版坐标) min=({lmin[0]:.4f},{lmin[1]:.4f},{lmin[2]:.4f}) max=({lmax[0]:.4f},{lmax[1]:.4f},{lmax[2]:.4f})")
        say(f"  换算到 Cocos 后       min=({cmin[0]:.4f},{cmin[1]:.4f},{cmin[2]:.4f}) max=({cmax[0]:.4f},{cmax[1]:.4f},{cmax[2]:.4f})  与 glb {'一致' if bb_ok else '不一致'}")
        mz_ok = False
        if lmz and mz:
            exp_mz = (lmz[0], lmz[1], -lmz[2])
            mz_ok = close(exp_mz, mz) or max(abs(exp_mz[k] - mz[k]) for k in range(3)) < 1e-3
            say(f"  muzzle Lua={lmz} → Cocos 期望 {exp_mz}  glb={tuple(round(x, 5) for x in mz)}  {'一致' if mz_ok else '不一致'}")
        say(f"  逐三角形几何匹配: 同绕序 {geo_same}  反绕序 {geo_flip}  未匹配 {geo_miss}  法线不一致 {normal_bad}")
        ok &= lua_total == total_tris and bb_ok and mz_ok and geo_miss == 0 and geo_flip == 0 and normal_bad == 0 and wind_bad == 0
        say(f"  结论: {'完全一致' if ok else '有差异，见上'}")
        summary.update(lua_tris=lua_total, match=ok, geo_same=geo_same, geo_flip=geo_flip, geo_miss=geo_miss,
                       normal_bad=normal_bad, bbox_ok=bb_ok, muzzle_ok=mz_ok, lua_muzzle=lmz)
    print("SUMMARY " + json.dumps(summary, ensure_ascii=False))


if __name__ == "__main__":
    main()
