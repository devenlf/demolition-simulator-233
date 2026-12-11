// 场景清单 / 城市包摆放 / 整栋代理网格的显示：
//   loadScene(spec, tag)：scene-build.ts 合好的静态大网格，挂在 tag 节点下（按清单里的 group 分子节点，能整组藏）；unloadScene 整批删（连网格）。
//   placeSynty：一件城市包模型（装饰、道具、整栋代理、道具碎片）一个节点；同一个模型 + 变体 + 朝向（明暗按朝向烘）共用一份网格。
//   placeMesh：生成楼的整栋外壳（≈ Gen.SkinModel），独占网格，删的时候一起释放。
import { Mesh, MeshRenderer, Node, Quat, Vec3 } from 'cc'
import * as Synty from '../game/synty'
import type { SceneSpec } from '../game/scene-spec'
import type { MeshData } from '../game/geom'
import type { SyntyPlace } from '../world-api'
import { getMaterial, meshFromMerged } from './meshes'
import { buildScene, recenter, SceneBuildStats, weldedDecor } from './scene-build'
import { GeoBuilder, MAX_VERTS, MergedGeo, yawQuat } from './merge'
import { TEX_MAT, ShadeMat } from './light'
import { urhoQuat } from './coords'

/** 摆出来的东西的句柄 */
export interface NodeHandle {
  kind: 'synty' | 'mesh' | 'frozen' | 'builtmesh' | 'lightwall'
  node: Node
  group: string
  /** 独占的网格（删的时候一起释放） */
  owned?: Mesh[]
  /** 自己的释放办法（冻结外观：交回 WallView 销毁；光墙：交回 LightWallView 销毁并从每帧转字的表里拿掉） */
  dispose?: () => void
}

interface Loaded { tag: string; root: Node; groups: Map<string, Node>; meshes: Mesh[]; stats: SceneBuildStats }

const LIT_DEFAULT: ShadeMat = { kind: 'lit', r: 1, g: 1, b: 1, a: 1, spec: 0.3, metal: 0, rough: 0.8 }

const q = new Quat()
const v = new Vec3()

export class SceneView {
  readonly node: Node
  private scenes = new Map<string, Loaded>()
  /** placeSynty / placeMesh 的分组节点 */
  private groups = new Map<string, Node>()
  private syntyMeshes = new Map<string, Mesh | null>()
  readonly handles = new Set<NodeHandle>()
  lastStats: SceneBuildStats | null = null

  constructor(parent: Node) {
    this.node = new Node('scene')
    this.node.setParent(parent)
  }

  // ---------------------------------------------------------------- 场景清单

  loadScene(spec: SceneSpec, tag: string): SceneBuildStats {
    this.unloadScene(tag)
    const root = new Node('scene_' + tag)
    root.setParent(this.node)
    const { batches, stats } = buildScene(spec, tag)
    const L: Loaded = { tag, root, groups: new Map(), meshes: [], stats }
    for (const b of batches) {
      let g = L.groups.get(b.group)
      if (!g) { g = new Node(b.group); g.setParent(root); L.groups.set(b.group, g) }
      const mesh = meshFromMerged(b.geo)
      L.meshes.push(mesh)
      const n = new Node(`${b.blend}${b.tex ? '_tex' : ''}`)
      n.setParent(g)
      n.setPosition(b.center[0], b.center[1], b.center[2])
      const r = n.addComponent(MeshRenderer)
      r.mesh = mesh
      r.material = getMaterial(b.blend, b.tex)
      r.shadowCastingMode = 0
      r.receiveShadow = 0
    }
    this.scenes.set(tag, L)
    this.lastStats = stats
    return stats
  }

  unloadScene(tag: string) {
    const L = this.scenes.get(tag)
    if (!L) return
    L.root.destroy()
    for (const m of L.meshes) m.destroy()
    this.scenes.delete(tag)
  }

  sceneStats(tag: string): SceneBuildStats | null {
    return this.scenes.get(tag)?.stats ?? null
  }

  // ---------------------------------------------------------------- 分组

  private groupNode(group: string): Node {
    let g = this.groups.get(group)
    if (!g) { g = new Node('g_' + group); g.setParent(this.node); this.groups.set(group, g) }
    return g
  }

  /** 整组显示 / 隐藏（placeSynty / placeMesh 的分组，加上各个清单里的同名分组） */
  setGroupVisible(group: string, on: boolean) {
    const g = this.groups.get(group)
    if (g) g.active = on
    for (const [, L] of this.scenes) {
      const n = L.groups.get(group)
      if (n) n.active = on
    }
  }

  /** 删掉一组 placeSynty / placeMesh 摆的东西 */
  removeGroup(group: string) {
    for (const h of Array.from(this.handles)) if (h.group === group) this.remove(h)
  }

  // ---------------------------------------------------------------- 城市包摆放

  /** 局部网格（缩放 1、不转），明暗按朝向 yaw 烘；按（目录、模型、碎片、镜像、换色、朝向）缓存 */
  private syntyMesh(p: SyntyPlace, yaw: number): Mesh | null {
    const dir = p.kind === 'proxy' ? 'Proxy' : null
    const piece = p.piece ?? null
    const yk = Math.round(((yaw % 360) + 360) % 360)
    const key = `${dir || ''}|${p.model}|${piece ?? ''}|${p.mirror ? 1 : 0}|${p.pal || 0}|${yk}`
    if (this.syntyMeshes.has(key)) return this.syntyMeshes.get(key)!
    const md = Synty.decorMesh(p.model, piece, dir, !!p.mirror, p.pal || 0)
    let mesh: Mesh | null = null
    if (md) {
      // 合并重复顶点后一件城市包模型不会超过 65535 顶点（最大的整栋代理也就一两万）
      const src = weldedDecor(md)
      const b = new GeoBuilder(true, Math.min(MAX_VERTS, src.vertexCount ?? 1024), src.indexCount ?? 1536)
      if (b.add(src, null, TEX_MAT, yawQuat(yk)) > 0) {
        const g = b.finish()
        mesh = g ? meshFromMerged(g) : null
      }
    }
    this.syntyMeshes.set(key, mesh)
    return mesh
  }

  /** 原版网格 → 合批网格（局部坐标；shadeQ 是明暗用的朝向） */
  private bake(md: MeshData, textured: boolean, mat: ShadeMat, shadeQ: number[] | null = null): MergedGeo[] {
    const out: MergedGeo[] = []
    let b = new GeoBuilder(textured, Math.min(MAX_VERTS, md.vertexCount), md.indexCount)
    const src = { positions: md.positions, normals: md.normals, uvs: textured ? md.uvs : null, colors: textured ? null : md.colors, indices: md.indices, vertexCount: md.vertexCount, indexCount: md.indexCount }
    if (md.vertexCount <= MAX_VERTS) {
      b.add(src, null, textured ? TEX_MAT : mat, shadeQ)
      const g = b.finish()
      if (g) out.push(g)
      return out
    }
    // 超大：按三角形拆（生成楼的整栋外壳可能超）
    const I = md.indices
    for (let t = 0; t < md.indexCount;) {
      const remap = new Map<number, number>()
      const idx: number[] = []
      while (t < md.indexCount && remap.size < 60000) {
        for (let k = 0; k < 3; k++) {
          const vv = I[t + k]
          let j = remap.get(vv)
          if (j === undefined) { j = remap.size; remap.set(vv, j) }
          idx.push(j)
        }
        t += 3
      }
      const n = remap.size
      const P = new Float32Array(n * 3), N = new Float32Array(n * 3), U = textured && md.uvs ? new Float32Array(n * 2) : null
      const C = !textured && md.colors ? new Float32Array(n * 4) : null
      for (const [vv, j] of remap) {
        P.set(md.positions.subarray(vv * 3, vv * 3 + 3), j * 3)
        N.set(md.normals.subarray(vv * 3, vv * 3 + 3), j * 3)
        if (U) U.set(md.uvs!.subarray(vv * 2, vv * 2 + 2), j * 2)
        if (C) C.set(md.colors!.subarray(vv * 4, vv * 4 + 4), j * 4)
      }
      b = new GeoBuilder(textured, n, idx.length)
      b.add({ positions: P, normals: N, uvs: U, colors: C, indices: idx }, null, textured ? TEX_MAT : mat, shadeQ)
      const g = b.finish()
      if (g) out.push(g)
    }
    return out
  }

  placeSynty(p: SyntyPlace): NodeHandle | null {
    let x = p.x, z = p.z, yaw = p.yaw, scale = p.scale
    if (p.kind === 'proxy' && !(scale > 0)) scale = 6.5
    const mesh = this.syntyMesh(p, yaw)
    if (!mesh) return null
    const group = p.group || (p.kind === 'proxy' ? 'proxy' : 'decor')
    const n = new Node(p.model)
    n.setParent(this.groupNode(group))
    n.setPosition(v.set(x, p.y || 0, -z))
    n.setRotation(urhoQuat(0, yaw, 0, q))
    n.setScale(scale, scale, scale)
    const r = n.addComponent(MeshRenderer)
    r.mesh = mesh
    r.material = getMaterial('opaque', true)
    r.shadowCastingMode = 0
    r.receiveShadow = 0
    const h: NodeHandle = { kind: 'synty', node: n, group }
    this.handles.add(h)
    return h
  }

  /** 生成楼的整栋外壳（≈ Gen.SkinModel）：原版坐标的网格放在 origin */
  placeMesh(mesh: MeshData, origin: { x: number; y: number; z: number }, textured: boolean, group = 'gen'): NodeHandle {
    const n = new Node('gen')
    n.setParent(this.groupNode(group))
    n.setPosition(v.set(origin.x, origin.y, -origin.z))
    const owned: Mesh[] = []
    for (const g of this.bake(mesh, textured && !!mesh.uvs, LIT_DEFAULT)) {
      const m = meshFromMerged(g)
      owned.push(m)
      const c = new Node('m')
      c.setParent(n)
      const r = c.addComponent(MeshRenderer)
      r.mesh = m
      r.material = getMaterial('opaque', textured && !!mesh.uvs)
      r.shadowCastingMode = 0
      r.receiveShadow = 0
    }
    const h: NodeHandle = { kind: 'mesh', node: n, group, owned }
    this.handles.add(h)
    return h
  }

  /** 登记一个外面建好的节点句柄（冻结外观、一次性程序网格） */
  adopt(h: NodeHandle) {
    this.handles.add(h)
    if (h.node.parent !== this.groupNode(h.group)) h.node.setParent(this.groupNode(h.group), true)
  }

  remove(h: NodeHandle) {
    if (!this.handles.has(h)) return
    this.handles.delete(h)
    if (h.dispose) { h.dispose(); return }
    h.node.destroy()
    if (h.owned) for (const m of h.owned) m.destroy()
  }

  /** 城市包网格缓存放掉（换大地块时省内存；正在用的节点不受影响——Cocos 网格被引用着不会真删） */
  clearSyntyCache() {
    this.syntyMeshes.clear()
  }

  stats(): { scenes: number; draws: number; verts: number; synty: number } {
    let draws = 0, verts = 0
    for (const [, L] of this.scenes) {
      for (const [g, n] of L.groups) {
        if (!n.active) continue
        void g
        for (const r of n.getComponentsInChildren(MeshRenderer)) { draws++; verts += (r.mesh?.struct.vertexBundles[0]?.view.count ?? 0) }
      }
    }
    let synty = 0
    for (const h of this.handles) if (h.node.activeInHierarchy) { synty++; draws++ }
    return { scenes: this.scenes.size, draws, verts, synty }
  }
}

/** 复用：外面也能把一份 MergedGeo 中心化（冻结外观等） */
export { recenter }
