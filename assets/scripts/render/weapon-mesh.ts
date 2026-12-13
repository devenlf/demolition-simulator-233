// 爬塔武器模型（tools/weapons 从原版 .blend 导出的 .glb，放在 assets/resources/weapons/，Cocos 按 glTF 导入）→ 按槽给几何。
// glb 的结构（TOWER-PLAN §6）：Body（不透明，一槽一个 primitive）/ Body_Glow（glow_* 槽）/ muzzle 空节点；坐标已经是 Cocos 的
// （Y 上、武器朝 −Z）。这里读 Cocos 导入后的预制体（不放进场景、不用它的材质），从 MeshRenderer 的网格取位置 / 法线 / 索引，
// 槽名取子材质名（读不到按导出顺序兜底），再换回原版左手系（z 取反、绕序翻转）交给逻辑层（game/art/tower-weapon-model.ts）套调色板。
import { Mesh, MeshRenderer, Node, Prefab, gfx, instantiate, resources } from 'cc'
import type { WeaponMeshData, WeaponMeshSlot } from '../game/art/tower-weapon-model'
import { WEAPON_GLB } from '../game/art/tower-weapon-model'

/** 导出时的槽顺序（tools/weapons 导出日志 summary.jsonl；子材质名读不到时兜底） */
const SLOT_ORDER: Record<string, { body: string[]; glow: string[] }> = {
  titan_hammer: { body: ['dark_steel', 'gold', 'steel'], glow: ['glow_gold'] },
}

const cache = new Map<string, Promise<WeaponMeshData | null>>()

function loadPrefab(path: string): Promise<Prefab | null> {
  return new Promise(res => resources.load(path, Prefab, (err: any, a: Prefab) => res(err ? null : a)))
}

/**
 * glb 的主预制体（Cocos glTF 导入器的子资源 <名>.prefab，路径 weapons/<名>/<名>）：先按路径读，
 * 不行再把 weapons 目录下的预制体都列出来按名字找
 */
async function findPrefab(file: string): Promise<Prefab | null> {
  const direct = await loadPrefab('weapons/' + file + '/' + file)
  if (direct) return direct
  const infos = resources.getDirWithPath('weapons', Prefab) as { path: string }[]
  for (const info of infos) {
    if (info.path.indexOf(file) >= 0) {
      const p = await loadPrefab(info.path)
      if (p) return p
    }
  }
  return null
}

function find(n: Node, name: string): Node | null {
  if (n.name === name) return n
  for (const c of n.children) {
    const r = find(c, name)
    if (r) return r
  }
  return null
}

function slotsOf(n: Node | null, fallback: string[]): WeaponMeshSlot[] {
  const out: WeaponMeshSlot[] = []
  const r = n ? n.getComponent(MeshRenderer) : null
  const mesh: Mesh | null = r ? r.mesh : null
  if (!r || !mesh) return out
  const count = mesh.struct.primitives.length
  for (let i = 0; i < count; i++) {
    const pos = mesh.readAttribute(i, gfx.AttributeName.ATTR_POSITION) as Float32Array | null
    const nrm = mesh.readAttribute(i, gfx.AttributeName.ATTR_NORMAL) as Float32Array | null
    const idx = mesh.readIndices(i) as Uint16Array | Uint32Array | null
    if (!pos || !nrm || !idx) continue
    // Cocos（右手系，z 朝外）→ 原版左手系：z 取反、三角形绕序翻转
    const positions = new Float32Array(pos.length), normals = new Float32Array(nrm.length)
    for (let k = 0; k < pos.length; k += 3) {
      positions[k] = pos[k]; positions[k + 1] = pos[k + 1]; positions[k + 2] = -pos[k + 2]
      normals[k] = nrm[k]; normals[k + 1] = nrm[k + 1]; normals[k + 2] = -nrm[k + 2]
    }
    const indices = pos.length / 3 > 65535 ? new Uint32Array(idx.length) : new Uint16Array(idx.length)
    for (let k = 0; k + 2 < idx.length; k += 3) {
      indices[k] = idx[k]; indices[k + 1] = idx[k + 2]; indices[k + 2] = idx[k + 1]
    }
    const matName = r.sharedMaterials[i] ? String((r.sharedMaterials[i] as any).name || '') : ''
    const name = fallback.indexOf(matName) >= 0 ? matName : (fallback[i] ?? matName)
    out.push({ name, positions, normals, indices })
  }
  return out
}

/** 读一把武器的几何（按 id 缓存；读不到 / 不是有 glb 的武器返回 null） */
export function loadWeaponMesh(id: string): Promise<WeaponMeshData | null> {
  let p = cache.get(id)
  if (p) return p
  p = (async () => {
    const file = WEAPON_GLB[id]
    if (!file) return null
    const prefab = await findPrefab(file)
    if (!prefab) { console.warn('[render] 读不到武器模型 weapons/' + file); return null }
    const root = instantiate(prefab) as Node
    try {
      const order = SLOT_ORDER[file] || { body: [], glow: [] }
      const body = slotsOf(find(root, 'Body'), order.body)
      const glow = slotsOf(find(root, 'Body_Glow'), order.glow)
      const mz = find(root, 'muzzle')
      const muzzle: [number, number, number] | null = mz ? [mz.position.x, mz.position.y, -mz.position.z] : null
      if (body.length === 0) { console.warn('[render] 武器模型没有几何 ' + file); return null }
      return { id, body, glow, muzzle }
    } finally {
      root.destroy()
    }
  })()
  cache.set(id, p)
  return p
}
