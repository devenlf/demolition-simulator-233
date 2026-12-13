// 测试辅助：读 tools/weapons 导出的武器 .glb（assets/resources/weapons/<名>.glb），按渲染层 render/weapon-mesh.ts 的规则
// 换成 WeaponMeshData（Body / Body_Glow 按 primitive 一槽一段、槽名 = 材质名；Cocos 坐标 → 原版左手系：z 取反、绕序翻转；muzzle 同样换）。
// 浏览器里是读 Cocos 导入后的网格，这里直接解 glb（JSON 块 + BIN 块），几何一样。
import { readFileSync } from 'node:fs'

const COMP = { 5126: Float32Array, 5123: Uint16Array, 5125: Uint32Array, 5121: Uint8Array }
const NCOMP = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }

export function readWeaponGlb(file, id) {
  const b = readFileSync(file)
  const jl = b.readUInt32LE(12)
  const j = JSON.parse(b.subarray(20, 20 + jl).toString('utf8'))
  const binOff = 20 + jl + 8
  const acc = i => {
    const a = j.accessors[i], v = j.bufferViews[a.bufferView]
    const C = COMP[a.componentType], n = NCOMP[a.type] * a.count
    const off = binOff + (v.byteOffset || 0) + (a.byteOffset || 0)
    const ab = b.buffer.slice(b.byteOffset + off, b.byteOffset + off + n * C.BYTES_PER_ELEMENT)
    return new C(ab)
  }
  const slotsOf = name => {
    const node = j.nodes.find(n => n.name === name)
    if (!node || node.mesh == null) return []
    return j.meshes[node.mesh].primitives.map(p => {
      const pos = acc(p.attributes.POSITION), nrm = acc(p.attributes.NORMAL), idx = acc(p.indices)
      const positions = new Float32Array(pos.length), normals = new Float32Array(nrm.length)
      for (let k = 0; k < pos.length; k += 3) {
        positions[k] = pos[k]; positions[k + 1] = pos[k + 1]; positions[k + 2] = -pos[k + 2]
        normals[k] = nrm[k]; normals[k + 1] = nrm[k + 1]; normals[k + 2] = -nrm[k + 2]
      }
      const indices = new (idx instanceof Uint32Array ? Uint32Array : Uint16Array)(idx.length)
      for (let k = 0; k + 2 < idx.length; k += 3) { indices[k] = idx[k]; indices[k + 1] = idx[k + 2]; indices[k + 2] = idx[k + 1] }
      return { name: j.materials[p.material].name, positions, normals, indices }
    })
  }
  const mz = j.nodes.find(n => n.name === 'muzzle')
  const t = mz && mz.translation ? mz.translation : null
  return { id, body: slotsOf('Body'), glow: slotsOf('Body_Glow'), muzzle: t ? [t[0], t[1], -t[2]] : null }
}
