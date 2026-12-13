"""试导：原版武器 .blend -> Cocos Creator 3.8 可用的 .glb（glTF 2.0 二进制）。

用法（--factory-startup 避免加载本机用户插件）：
  /Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup "<weapon>.blend" \
      --python export_weapon_glb.py -- "<out>.glb"

取网格规则与原版 pipeline/blender/export_weapon_mesh.py 完全一致：
  - 只取 MESH；名称以 _ 开头、hide_viewport、hide_render 的跳过；按对象名排序遍历。
  - 用 evaluated mesh（修改器已应用）+ matrix_world 烘到世界坐标，逐面三角化。
  - 面材质取材质槽的材质名，槽为空时回退 "steel"；负缩放对象翻转绕序；三角形绕序与面法线同向。
  - 空物体 muzzle（精确名优先，否则名字含 muzzle 的第一个；都没有则原点）。
  - 槽排序：非 glow_ 按名排序在前，glow_* 排最后。

与原版的差异（为 Cocos 做的换算）：
  - .blend 里的数字本来就是原版游戏坐标（UrhoX 左手系：+X 右、+Y 上、+Z 前），并不是 Blender 习惯的 Z-up。
    这里沿用移植工程 assets/scripts/render/coords.ts 的统一做法：(x, y, z) -> (x, y, -z)，并把三角形绕序倒过来，
    得到右手系 Y-up、武器朝 -Z（Cocos 节点 forward）的数据；glTF 导出时关掉 export_yup（否则会再转一次把武器放倒）。
  - 输出节点：Body（不透明槽，每槽一个 primitive）、Body_Glow（glow_* 槽）、muzzle（空节点），对应原版 MeshData.BuildNode
    的 Body / Body_Glow / muzzle 三个子节点。全部平直着色（与原版逐面法线一致）。
"""

import os
import sys

import bpy
import bmesh
from mathutils import Vector

MAX_TRIS = 3000
MAX_SLOTS = 4


def parse_out_path():
    if "--" not in sys.argv:
        raise RuntimeError("请通过 -- <output.glb> 指定输出路径")
    args = sys.argv[sys.argv.index("--") + 1:]
    if not args:
        raise RuntimeError("缺少输出路径参数")
    return os.path.abspath(args[0])


def find_muzzle(scene):
    exact = None
    fallback = None
    for obj in scene.objects:
        low = obj.name.lower()
        if low == "muzzle":
            exact = obj
            break
        if "muzzle" in low and fallback is None:
            fallback = obj
    target = exact or fallback
    if target is None:
        return Vector((0.0, 0.0, 0.0)), None
    return target.matrix_world.translation.copy(), target


def collect_tris(depsgraph, scene):
    """返回 {mat_name: [(v0, v1, v2), ...]}，坐标为原版游戏坐标，绕序与原版导出完全一致。"""
    parts = {}
    for obj in sorted(scene.objects, key=lambda o: o.name):
        if obj.type != "MESH":
            continue
        if obj.name.startswith("_") or obj.hide_viewport or obj.hide_render:
            continue
        eval_obj = obj.evaluated_get(depsgraph)
        mesh = eval_obj.to_mesh()
        if mesh is None:
            continue
        bm = bmesh.new()
        bm.from_mesh(mesh)
        bmesh.ops.triangulate(bm, faces=bm.faces[:])
        bm.normal_update()

        mat_world = obj.matrix_world
        mat_norm = mat_world.to_3x3().inverted().transposed()
        flip = mat_world.to_3x3().determinant() < 0.0
        slots = eval_obj.material_slots
        for face in bm.faces:
            if len(face.verts) != 3:
                continue
            mat_name = "steel"
            if 0 <= face.material_index < len(slots) and slots[face.material_index].material is not None:
                mat_name = slots[face.material_index].material.name
            v0 = mat_world @ face.verts[0].co
            v1 = mat_world @ face.verts[1].co
            v2 = mat_world @ face.verts[2].co
            if flip:
                v1, v2 = v2, v1
            n = (mat_norm @ face.normal).normalized()
            cross_n = (v1 - v0).cross(v2 - v0)
            if n.length > 1e-6 and cross_n.length > 1e-10 and cross_n.dot(n) < 0.0:
                v1, v2 = v2, v1
            parts.setdefault(mat_name, []).append((v0.copy(), v1.copy(), v2.copy()))
        bm.free()
        eval_obj.to_mesh_clear()
    return parts


def to_cocos(v):
    """原版左手系 (x, y, z) -> Cocos 右手系 (x, y, -z)，与 coords.ts urhoPos 一致。"""
    return (float(v.x), float(v.y), float(-v.z))


def ensure_material(name):
    mat = bpy.data.materials.get(name)
    if mat is not None:
        return mat
    # 槽为空回退的 steel 等：建一个灰色 PBR 占位（原版 MeshData 默认色）
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    if bsdf is not None:
        bsdf.inputs["Base Color"].default_value = (0.55, 0.58, 0.62, 1.0)
        bsdf.inputs["Roughness"].default_value = 0.35
        bsdf.inputs["Metallic"].default_value = 0.8
    return mat


def build_object(name, slot_names, parts, collection):
    """把若干槽的三角形合成一个网格对象：每个槽 = 一个材质 = glTF 里一个 primitive。"""
    verts = []
    vindex = {}
    faces = []
    face_mats = []
    for si, mat_name in enumerate(slot_names):
        for (v0, v1, v2) in parts[mat_name]:
            # 镜像 z 后绕序取反：(v0, v1, v2) -> (v0, v2, v1)
            tri = []
            for v in (v0, v2, v1):
                p = to_cocos(v)
                key = (round(p[0], 6), round(p[1], 6), round(p[2], 6))
                idx = vindex.get(key)
                if idx is None:
                    idx = len(verts)
                    vindex[key] = idx
                    verts.append(p)
                tri.append(idx)
            if len(set(tri)) < 3:
                # 焊接后退化的三角形 Blender 网格放不下，单独补顶点保留（与原版三角数对齐）
                tri = []
                for v in (v0, v2, v1):
                    tri.append(len(verts))
                    verts.append(to_cocos(v))
            faces.append(tri)
            face_mats.append(si)
    me = bpy.data.meshes.new(name)
    me.from_pydata(verts, [], faces)
    me.validate(clean_customdata=False)
    for mat_name in slot_names:
        mat = ensure_material(mat_name)
        # 封闭硬表面 + 绕序已校正：单面即可（glTF doubleSided=false，Cocos 不会关背面剔除）
        mat.use_backface_culling = True
        me.materials.append(mat)
    if len(me.polygons) != len(faces):
        raise RuntimeError(f"{name}: 网格面数 {len(me.polygons)} != 三角形数 {len(faces)}（有面被 validate 删掉）")
    me.polygons.foreach_set("material_index", face_mats)
    me.polygons.foreach_set("use_smooth", [False] * len(faces))
    me.update()
    obj = bpy.data.objects.new(name, me)
    collection.objects.link(obj)
    return obj


def main():
    out_path = parse_out_path()
    os.makedirs(os.path.dirname(out_path), exist_ok=True)
    scene = bpy.context.scene
    bpy.context.view_layer.update()
    depsgraph = bpy.context.evaluated_depsgraph_get()

    muzzle_pos, muzzle_obj = find_muzzle(scene)
    parts = collect_tris(depsgraph, scene)
    total = sum(len(t) for t in parts.values())
    if total == 0:
        raise RuntimeError("未导出任何三角面")
    opaque = sorted(m for m in parts if not m.startswith("glow_"))
    glow = sorted(m for m in parts if m.startswith("glow_"))
    warn = []
    if total > MAX_TRIS:
        warn.append(f"三角面数超原版上限 {total}>{MAX_TRIS}")
    if len(opaque) + len(glow) > MAX_SLOTS:
        warn.append(f"材质槽数超原版上限 {len(opaque) + len(glow)}>{MAX_SLOTS}")

    # 其他非 _ 开头的空物体（例如以后加的 grip_*）原样带上，同样做 z 镜像
    extra_empties = [
        (o.name, o.matrix_world.translation.copy())
        for o in scene.objects
        if o.type == "EMPTY" and o is not muzzle_obj and not o.name.startswith("_")
    ]
    # 原对象 / 网格改名让出 muzzle、Body 等名字（只在内存里改，不保存 .blend）
    for o in list(scene.objects):
        o.name = "_src_" + o.name
    for me in list(bpy.data.meshes):
        me.name = "_src_" + me.name

    # 新对象放进当前场景，只选中它们导出
    coll = scene.collection
    new_objs = []
    if opaque:
        new_objs.append(build_object("Body", opaque, parts, coll))
    if glow:
        new_objs.append(build_object("Body_Glow", glow, parts, coll))
    mz = bpy.data.objects.new("muzzle", None)
    mz.empty_display_type = "PLAIN_AXES"
    mz.location = to_cocos(muzzle_pos)
    coll.objects.link(mz)
    new_objs.append(mz)
    for ename, epos in extra_empties:
        e = bpy.data.objects.new(ename, None)
        e.location = to_cocos(epos)
        coll.objects.link(e)
        new_objs.append(e)
        warn.append(f"附带空物体 {e.name}")
    for o in new_objs:
        if o.name not in ("Body", "Body_Glow", "muzzle") and not any(o.name == n for n, _ in extra_empties):
            warn.append(f"节点名被 Blender 改成了 {o.name}")

    bpy.context.view_layer.update()
    for o in scene.objects:
        o.select_set(False)
    for o in new_objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = new_objs[0]

    bpy.ops.export_scene.gltf(
        filepath=out_path,
        export_format="GLB",
        use_selection=True,
        export_yup=False,          # 数据已是 Y-up（见文件头），不能再让导出器转轴
        export_apply=True,         # 修改器（上面已用 evaluated mesh，这里双保险）
        export_texcoords=False,    # 原版无 UV、无贴图
        export_normals=True,
        export_tangents=False,
        export_materials="EXPORT",
        export_vertex_color="NONE",
        export_attributes=False,
        export_draco_mesh_compression_enable=False,  # Cocos 不需要 Draco，别开
        export_animations=False,
        export_skins=False,
        export_morph=False,
        export_cameras=False,
        export_lights=False,
        export_extras=False,
        export_image_format="NONE",
    )

    slot_info = ", ".join(f"{m}:{len(parts[m])}" for m in opaque + glow)
    mz_c = to_cocos(muzzle_pos)
    print(
        f"[export_weapon_glb] OK -> {out_path} | tris={total} | slots=[{slot_info}] | "
        f"muzzle_game=({muzzle_pos.x:.4f},{muzzle_pos.y:.4f},{muzzle_pos.z:.4f}) "
        f"muzzle_cocos=({mz_c[0]:.4f},{mz_c[1]:.4f},{mz_c[2]:.4f}) | size={os.path.getsize(out_path)}B"
        + (f" | WARN: {'; '.join(warn)}" if warn else "")
    )


if __name__ == "__main__":
    main()
