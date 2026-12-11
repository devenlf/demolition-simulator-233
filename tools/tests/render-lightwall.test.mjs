// 拆除区光墙的渲染层纯计算（render/lightwall-text.ts + 墙走 model-geo 的合批）：
//   字的大小（原版 Text3D 56 号 × 1.4 换成米）、字面片正面朝 +z / 贴图不倒、字绕竖轴转向镜头后不反（用 proj.ts 的投影验）、
//   墙的 9 段合成一份半透明网格。
import assert from 'node:assert/strict'
import { load } from './_bundle.mjs'

const R = await load([
  'assets/scripts/render/lightwall-text', 'assets/scripts/render/model-geo', 'assets/scripts/render/proj',
  'assets/scripts/game/light-wall',
])
const close = (a, b, e = 1e-6, msg = '') => assert.ok(Math.abs(a - b) <= e, `${msg} ${a} ≠ ${b}`)

// ---------------------------------------------------------------- 字的大小
// 56 号 × 96/72 = 74.67 字形像素 × 1/128 × 节点缩放 1.4
close(R.glyphPx(), 56 * 96 / 72, 1e-9)
close(R.textEmMeters(), 56 * 96 / 72 / 128 * 1.4, 1e-9)
assert.ok(R.textEmMeters() > 0.6 && R.textEmMeters() < 0.9, '一个字 0.6–0.9 米')
// 描边：原版 4 字形像素往外扩 → 画布线宽（× 2，一半在字里）
close(R.strokeLineWidth(), 2 * 4 * R.TEXT_CANVAS.fontPx / R.glyphPx(), 1e-9)
// 画布 2 的幂（能生成多级纹理）
for (const v of [R.TEXT_CANVAS.w, R.TEXT_CANVAS.h]) assert.equal(v & (v - 1), 0, `画布边长 ${v} 不是 2 的幂`)
// 描边色先解码：屏幕上（× 1/2.2 编码后）是原版的 (0, 0.30, 0.48)
{
  const m = /rgba\((\d+),(\d+),(\d+),/.exec(R.cssColor([0, 0.30, 0.48, 1], true))
  close(Math.pow(+m[2] / 255, 1 / 2.2), 0.30, 0.01); close(Math.pow(+m[3] / 255, 1 / 2.2), 0.48, 0.01)
  assert.equal(R.cssColor([1, 1, 1, 1], true), 'rgba(255,255,255,1)')
}

// ---------------------------------------------------------------- 字面片
{
  const used = 320
  const g = R.textQuad(used)
  const em = R.textEmMeters()
  close(g.w, used / R.TEXT_CANVAS.fontPx * em, 1e-9, '面片宽')
  close(g.h, R.TEXT_CANVAS.h / R.TEXT_CANVAS.fontPx * em, 1e-9, '面片高')
  // 「拆除区」三个字约 3 个字宽：面片要比字宽
  assert.ok(g.w > 3 * em * 0.95, '面片放得下三个字')
  // 正面朝 +z（Cocos 逆时针为正面）
  const P = g.positions, I = g.indices
  for (let t = 0; t < I.length; t += 3) {
    const a = I[t], b = I[t + 1], c = I[t + 2]
    const e1 = [0, 1, 2].map(k => P[b * 3 + k] - P[a * 3 + k]), e2 = [0, 1, 2].map(k => P[c * 3 + k] - P[a * 3 + k])
    assert.ok(e1[0] * e2[1] - e1[1] * e2[0] > 0, '字面片正面朝 +z')
  }
  // 贴图不倒、不反：上面的顶点 v = 0（画布顶上），右边的顶点 u 大
  for (let i = 0; i < 4; i++) {
    const x = P[i * 3], y = P[i * 3 + 1], u = g.uvs[i * 2], v = g.uvs[i * 2 + 1]
    assert.equal(v, y > 0 ? 0 : 1, '上 v=0 下 v=1')
    assert.ok(x > 0 ? u > 0.5 : u < 0.5, '右边 u 大')
  }
  // 只取画布中间那段：u 关于 0.5 对称
  close(g.uvs[0] + g.uvs[2], 1, 1e-12)
}

// ---------------------------------------------------------------- 转向镜头（≈ FC_LOOKAT_Y）
// 字在 (tx, 1.7, tz)，镜头在各处看着字：转过的面片 +z 指向镜头；面片右端（本地 +x）投到屏幕上在中心右边（字不反）
{
  const tx = 12, ty = 1.7, tz = -30
  let n = 0
  for (const [cx, cz] of [[12, -40], [12, -20], [30, -30], [-5, -31], [20, -10], [3, -45], [12.0001, -30.5]]) {
    const yaw = R.faceCameraYawDeg(tx, tz, cx, cz) * Math.PI / 180
    // Cocos 里绕 +y 转 yaw：本地 +z → (sin, 0, cos)，本地 +x → (cos, 0, -sin)
    const fwd = [Math.sin(yaw), Math.cos(yaw)], right = [Math.cos(yaw), -Math.sin(yaw)]
    // 镜头方向（Cocos：z 取反）
    const dx = cx - tx, dz = -(cz - tz), L = Math.hypot(dx, dz)
    close(fwd[0], dx / L, 1e-9, '面片朝镜头 x'); close(fwd[1], dz / L, 1e-9, '面片朝镜头 z')
    // 原版相机：yaw 0 看 +z、yaw 90 看 +x；看着字
    const cam = { x: cx, y: ty, z: cz, pitch: 0, yaw: Math.atan2(tx - cx, tz - cz) * 180 / Math.PI, roll: 0, fov: 60 }
    const mid = R.projectToScreen(cam, 16 / 9, tx, ty, tz)
    close(mid.x, 0.5, 1e-9, '字在正中')
    // 面片右端：Cocos (tx + right.x, ty, -tz + right.z) → 原版 z 取反
    const rx = tx + right[0] * 1.0, rz = -(-tz + right[1] * 1.0)
    const s = R.projectToScreen(cam, 16 / 9, rx, ty, rz)
    assert.ok(s && s.x > 0.5 + 1e-6, `镜头 (${cx}, ${cz})：面片右端应在屏幕右边（字不反），实际 ${s && s.x}`)
    n++
  }
  // 镜头正好在字上（同一点）：不转
  assert.equal(R.faceCameraYawDeg(1, 2, 1, 2), 0)
  assert.equal(n, 7)
}

// ---------------------------------------------------------------- 墙：9 段合成一份半透明
{
  const g = R.lightWallGeom(0, 0, 30, 20, { gateL: 12, gateR: 18, owner: 'site' })
  const groups = R.flattenModel({ name: 'LightWall', position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1], mesh: g.mesh, children: [] })
  assert.equal(groups.length, 1, '墙合成一份')
  assert.equal(groups[0].blend, 'alpha', '墙是半透明')
  const nv = g.mesh.parts.reduce((s, p) => s + p.positions.length / 3, 0)
  assert.equal(groups[0].geo.positions.length / 3, nv, '顶点一个不少')
  // 顶点色的透明度：最底层最浓（≈ 0.55）、最上层最淡（≈ 0.05）、贴地亮线 0.75
  const A = new Set(Array.from({ length: nv }, (_, i) => groups[0].geo.colors[i * 4 + 3]))
  assert.ok(A.has(Math.round(0.55 * 255)) && A.has(Math.round(0.05 * 255)) && A.has(Math.round(0.75 * 255)), '各层透明度都在')
  // 换到 Cocos 坐标：z 取反（原版 z ∈ [0, 20] → Cocos [-20, 0]）
  close(groups[0].geo.min[2], -20, 1e-5); close(groups[0].geo.max[2], 0, 1e-5)
  // 字：南边门口两侧各 12 米（各 1 个）、北边 30 米（2 个）、东西 20 米（各 1 个）
  assert.equal(g.texts.length, 6)
}
console.log('render-lightwall：字号换算（≈ 0.82 米一个字）、描边、字面片朝向 / 贴图方向、转向镜头不反字、墙合成一份半透明 全部通过')
