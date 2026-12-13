// 渲染层坐标换算（纯计算部分）：原版左手系 → Cocos 右手系（z 取反、绕序翻转、四元数换号）、相机投影、内置模型 / 合批长方体的绕序。
// 判定「正面朝外」：Cocos 里正面是逆时针，换算后每个三角形 (b-a)×(c-a) 要和（换算后的）外法线同向。
import assert from 'node:assert/strict'
import { load } from './_bundle.mjs'

const R = await load([
  'assets/scripts/render/merge', 'assets/scripts/render/prims', 'assets/scripts/render/proj', 'assets/scripts/render/light',
  'assets/scripts/game/scene-spec', 'assets/scripts/game/art/meshkit', 'assets/scripts/game/art/mat-spec',
])
const close = (a, b, e = 1e-6, msg = '') => assert.ok(Math.abs(a - b) <= e, `${msg} ${a} ≠ ${b}`)

// ---------------------------------------------------------------- 欧拉角 / 四元数：和 meshkit.euler（原版 Quaternion(pitch, yaw, roll)）一致
for (const [x, y, z] of [[0, 0, 0], [10, 20, 30], [-35, 170, 12], [90, 0, 0], [0, -90, 45]]) {
  const a = R.eulerQuat(x, y, z), b = R.euler(x, y, z)
  close(a[0], b.w, 1e-12); close(a[1], b.x, 1e-12); close(a[2], b.y, 1e-12); close(a[3], b.z, 1e-12)
}
// quatMul 和 meshkit Quat.mul 一致
{
  const a = R.euler(10, 20, 30), b = R.euler(-5, 40, 7)
  const m = R.quatMul(a.toArray(), b.toArray()), r = a.mul(b)
  close(m[0], r.w, 1e-12); close(m[1], r.x, 1e-12); close(m[2], r.y, 1e-12); close(m[3], r.z, 1e-12)
}

// ---------------------------------------------------------------- 绕序：原版网格 (b-a)×(c-a) 朝外
function checkOutwardLH(pos, nrm, idx, label) {
  let bad = 0
  const n = idx ? idx.length : pos.length / 3
  for (let i = 0; i < n; i += 3) {
    const a = idx ? idx[i] : i, b = idx ? idx[i + 1] : i + 1, c = idx ? idx[i + 2] : i + 2
    const e1 = [0, 1, 2].map(k => pos[b * 3 + k] - pos[a * 3 + k]), e2 = [0, 1, 2].map(k => pos[c * 3 + k] - pos[a * 3 + k])
    const cr = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]]
    const nn = [0, 1, 2].map(k => nrm[a * 3 + k] + nrm[b * 3 + k] + nrm[c * 3 + k])
    if (cr[0] * nn[0] + cr[1] * nn[1] + cr[2] * nn[2] <= 0) bad++
  }
  assert.equal(bad, 0, `${label}: ${bad} 个三角形朝里`)
}
for (const name of ['Box', 'Sphere', 'Cylinder', 'Cone', 'Plane']) {
  const g = R.primGeo(name)
  checkOutwardLH(g.positions, g.normals, g.indices, name)
}
{
  const m = R.boxesToMesh([[0, 0, 0, 1, 2, 3], [5, 0, 5, 6, 1, 7]])
  checkOutwardLH(m.positions, m.normals, null, 'boxesToMesh')
  const mb = new R.Builder()
  mb.box(R.color(1, 1, 1), R.v3(0, 0, 0), R.v3(1, 2, 3), R.euler(10, 20, 30))
  mb.prism(R.color(1, 1, 1), R.v3(0, 0, 0), 0.5, 0.2, 1, 7)
  const p = mb.build().parts[0]
  checkOutwardLH(p.positions, p.normals, p.indices, 'MeshKit')
}

// ---------------------------------------------------------------- 换算到 Cocos 以后：(b-a)×(c-a) 和（z 取反的）外法线同向；位置 z 取反
function checkOutwardRH(geo, expectN, label) {
  const P = geo.positions, I = geo.indices
  let bad = 0
  for (let i = 0; i < I.length; i += 3) {
    const a = I[i], b = I[i + 1], c = I[i + 2]
    const e1 = [0, 1, 2].map(k => P[b * 3 + k] - P[a * 3 + k]), e2 = [0, 1, 2].map(k => P[c * 3 + k] - P[a * 3 + k])
    const cr = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]]
    // 三角形中心 → 外法线近似：相对物体中心的方向
    const cx = (P[a * 3] + P[b * 3] + P[c * 3]) / 3 - expectN[0], cy = (P[a * 3 + 1] + P[b * 3 + 1] + P[c * 3 + 1]) / 3 - expectN[1], cz = (P[a * 3 + 2] + P[b * 3 + 2] + P[c * 3 + 2]) / 3 - expectN[2]
    if (cr[0] * cx + cr[1] * cy + cr[2] * cz <= 0) bad++
  }
  assert.equal(bad, 0, `${label}: 换算后 ${bad} 个三角形朝里`)
}
const lit = R.fromSceneMat(R.matColor(0.5, 0.5, 0.5))
for (const [label, xf] of [
  ['不转', R.xform(3, 4, 5)],
  ['转 + 非等比缩放', R.xform(3, 4, 5, R.eulerQuat(20, 35, -10), 2, 0.5, 3)],
  ['负缩放（镜像）', R.xform(-2, 1, 7, R.eulerQuat(0, 90, 0), -1.5, 1, 1)],
]) {
  for (const name of ['Box', 'Sphere', 'Cylinder']) {
    const b = new R.GeoBuilder(false)
    b.add(R.primGeo(name), xf, lit)
    const g = b.finish()
    // 物体中心换到 Cocos：(px, py, -pz)
    checkOutwardRH(g, [xf.px, xf.py, -xf.pz], `${name} ${label}`)
  }
}
{
  // 位置：原版 (1, 2, 3) 平移 (10, 0, 5) → Cocos (11, 2, -8)
  const b = new R.GeoBuilder(false)
  b.add({ positions: [1, 2, 3, 1, 2, 4, 2, 2, 3], normals: [0, 1, 0, 0, 1, 0, 0, 1, 0] }, R.xform(10, 0, 5), lit)
  const g = b.finish()
  assert.deepEqual([...g.positions.slice(0, 3)], [11, 2, -8])
  assert.deepEqual(g.min, [11, 2, -9])
}

// ---------------------------------------------------------------- 法线跟着变换转：朝上的面转 180° 朝下（a_normal 的 y 字节）
{
  const top = { positions: [0, 0.5, 0, 1, 0.5, 0, 0, 0.5, 1], normals: [0, 1, 0, 0, 1, 0, 0, 1, 0], indices: [0, 2, 1] }
  const b1 = new R.GeoBuilder(false), b2 = new R.GeoBuilder(false)
  b1.add(top, null, lit)
  b2.add(top, R.xform(0, 0, 0, R.eulerQuat(180, 0, 0)), lit)
  assert.equal(b1.finish().normals[1], 255, '朝上：y = +1')
  assert.equal(b2.finish().normals[1], 0, '转过来朝下：y = -1')
  // 原版 z 朝前的法线换到 Cocos 是 -z
  const b3 = new R.GeoBuilder(false)
  b3.add({ positions: [0, 0, 0, 1, 0, 0, 0, 1, 0], normals: [0, 0, 1, 0, 0, 1, 0, 0, 1] }, null, lit)
  assert.equal(b3.finish().normals[2], 0, 'z 取反')
}

// ---------------------------------------------------------------- 四元数换到 Cocos：(w, x, y, z) → (w, -x, -y, z)
// 原版里先转再镜像 = 镜像后的点用换过号的四元数转（ModelView / CollapseView / placeModel 都靠这个）
{
  const rotate = (q, p) => {
    const [w, x, y, z] = q
    const c1 = [y * p[2] - z * p[1], z * p[0] - x * p[2], x * p[1] - y * p[0]]
    const c2 = [y * c1[2] - z * c1[1], z * c1[0] - x * c1[2], x * c1[1] - y * c1[0]]
    return [p[0] + 2 * (c1[0] * w + c2[0]), p[1] + 2 * (c1[1] * w + c2[1]), p[2] + 2 * (c1[2] * w + c2[2])]
  }
  for (const e of [[10, 20, 30], [-60, 135, 5], [90, -45, 170]]) {
    const q = R.eulerQuat(...e)
    const qc = [q[0], -q[1], -q[2], q[3]]
    const p = [0.3, -1.2, 2.5]
    const a = rotate(q, p)
    const b = rotate(qc, [p[0], p[1], -p[2]])
    close(a[0], b[0], 1e-9); close(a[1], b[1], 1e-9); close(-a[2], b[2], 1e-9)
  }
}

// ---------------------------------------------------------------- 相机投影
{
  const cam = { x: 0, y: 1.6, z: 0, pitch: 0, yaw: 0, roll: 0, fov: 60 }
  const c = R.projectToScreen(cam, 16 / 9, 0, 1.6, 10)
  close(c.x, 0.5, 1e-9); close(c.y, 0.5, 1e-9); close(c.depth, 10, 1e-9)
  // 右边（+x）在屏幕右边，上面在屏幕上边
  assert.ok(R.projectToScreen(cam, 16 / 9, 2, 1.6, 10).x > 0.5)
  assert.ok(R.projectToScreen(cam, 16 / 9, 0, 3, 10).y < 0.5)
  // 视角上沿：tan(30°)·10 高处正好在 y = 0
  close(R.projectToScreen(cam, 16 / 9, 0, 1.6 + Math.tan(Math.PI / 6) * 10, 10).y, 0, 1e-9)
  // 背后
  assert.equal(R.projectToScreen(cam, 16 / 9, 0, 1.6, -5), null)
  // 转身 90°（yaw 90 = 看 +x）：+x 方向的点在正中
  const c2 = R.projectToScreen({ ...cam, yaw: 90 }, 1, 10, 1.6, 0)
  close(c2.x, 0.5, 1e-9); close(c2.y, 0.5, 1e-9)
  // 低头（pitch 正 = 往下看）：前下方的点在正中
  const c3 = R.projectToScreen({ ...cam, pitch: 45 }, 1, 0, 1.6 - 5, 5)
  close(c3.x, 0.5, 1e-9); close(c3.y, 0.5, 1e-9)
}
console.log('render-coords：欧拉角 / 四元数、内置模型 / 合批长方体 / MeshKit 绕序、换算后正面朝外（含镜像）、明暗跟着转、相机投影 全部通过')
