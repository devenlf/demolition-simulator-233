// 炸药包外观 ≈ 原版 Game/Blast.lua 的 Blast.Place 建模（5 管错落雷管 + 编组色绑带 + 起爆定时盒 + 导爆线 + 指示灯）、
// 指示灯亮 / 灭材质、爆炸火球的缩放与 5 档渐隐材质。贴炸药 / 倒计时 / 分段起爆这些规则在 game/blast.ts。
// 坐标沿用原版 UrhoX 左手系（见 meshkit.ts 文件头）。
import { Builder, ModelNode, V3T, Vec3, fromTo, meshChild, node, part, v3 } from './meshkit'
import { MatSpec, color, glow, unlit } from './mat-spec'

const { min, floor } = Math

/** 各组胶带颜色（1 红 2 黄 3 蓝 4 绿 5 白；原版 GROUP_RGB，Blast.lua:17） */
export const GROUP_RGB: V3T[] = [[0.85, 0.15, 0.1], [0.95, 0.8, 0.1], [0.15, 0.45, 0.95], [0.2, 0.75, 0.25], [0.92, 0.92, 0.92]]

/** 指示灯：亮 / 灭（倒计时时按滴声交替） */
export const LIGHT_ON = unlit(1.0, 0.15, 0.1)
export const LIGHT_OFF = unlit(0.25, 0.05, 0.05)

/** 爆炸火球 5 档材质（越往后越透明：a = 0.85 0.65 0.45 0.25 0.1） */
export const FIRE_MATS: MatSpec[] = [0.85, 0.65, 0.45, 0.25, 0.1].map((a, i0) => glow(1.0, 0.42 + 0.06 * (i0 + 1), 0.08 + 0.05 * (i0 + 1), a))

/** 爆炸火球参数：出现在贴点沿法线 0.3 米、向上 0.2 米处，初始缩放 0.3，0.45 秒内长到 3.4 */
export const FIREBALL = { life: 0.45, size: 3.4, along: 0.3, up: 0.2, start: 0.3 }

/** 一包炸药的建模器（build() 出网格；≈ Blast.Place 里的 mb：本地 +Z 朝墙外，原点贴在墙面外 0.08 米处） */
export function chargeBundle(group: number): Builder {
  const gc = GROUP_RGB[group - 1] ?? GROUP_RGB[0]
  const red = color(0.80, 0.12, 0.09, 0.42, 0.18)
  const cap = color(0.42, 0.25, 0.12, 0.72, 0.0)
  const brass = color(0.82, 0.64, 0.22, 0.28, 0.88)
  const darkSteel = color(0.18, 0.20, 0.22, 0.45, 0.78)
  const tape = color(gc[0], gc[1], gc[2], 0.45, 0.10)
  const screenBg = color(0.06, 0.11, 0.14, 0.25, 0.10)
  const mb = new Builder()
  // 5 管错落捆绑雷管药棒 + 黄铜雷管头
  const offs = [
    [-0.064, 0.0, 0.0], [0.0, 0.008, 0.0], [0.064, 0.0, 0.0],
    [-0.032, 0.004, 0.048], [0.032, 0.004, 0.048],
  ]
  for (const o of offs) {
    mb.prism(red, v3(o[0], o[1], o[2]), 0.030, 0.030, 0.29, 10)
    mb.prism(cap, v3(o[0], o[1] + 0.15, o[2]), 0.028, 0.022, 0.016, 10)
    mb.prism(cap, v3(o[0], o[1] - 0.15, o[2]), 0.022, 0.028, 0.016, 10)
    mb.prism(brass, v3(o[0], o[1] + 0.164, o[2]), 0.010, 0.009, 0.020, 6)
  }
  // 编组辨识色重型绑带 + 起爆定时盒 + 导爆线
  mb.chamferBox(tape, v3(0, 0.072, 0.020), v3(0.205, 0.038, 0.118), 0.007)
  mb.chamferBox(tape, v3(0, -0.072, 0.020), v3(0.205, 0.038, 0.118), 0.007)
  mb.chamferBox(darkSteel, v3(0, 0.0, -0.045), v3(0.115, 0.088, 0.042), 0.008)
  mb.box(screenBg, v3(-0.016, 0.0, -0.068), v3(0.062, 0.040, 0.006))
  mb.tube(tape, v3(0.024, 0.044, -0.042), v3(0.032, 0.172, 0.022), 0.006, 0.006, 6)
  mb.tube(red, v3(-0.024, 0.044, -0.042), v3(-0.032, 0.172, 0.022), 0.006, 0.006, 6)
  return mb
}

/** ≈ Blast.Place 的外观：名为 Charge 的节点（位置 = 贴点 + 法线 × 0.08，旋转 = 把 +Z 转到法线），
 *  子节点 Bundle（网格，投影）+ Sphere（指示灯，初始灭；渲染层倒计时时在 LIGHT_ON / LIGHT_OFF 之间换材质） */
export function buildCharge(pos: V3T, normal: V3T, group: number): ModelNode {
  const n = node('Charge')
  const p = v3(pos[0], pos[1], pos[2]), nr = v3(normal[0], normal[1], normal[2])
  n.position = p.add(nr.mul(0.08)).toArray()
  n.quat = fromTo(new Vec3(0, 0, 1), nr).toArray()
  meshChild(n, 'Bundle', chargeBundle(group), true)
  part(n, 'Sphere', [0.034, 0.004, -0.072], [0.036, 0.036, 0.036], LIGHT_OFF)
  return n
}

/** 指示灯节点（buildCharge 建出来的第二个子节点） */
export function chargeLight(charge: ModelNode): ModelNode {
  return charge.children[1]
}

/** 火球出现的位置（c = 贴点，n = 法线） */
export function fireballPos(c: V3T, n: V3T): V3T {
  return [c[0] + n[0] * FIREBALL.along, c[1] + FIREBALL.up, c[2] + n[2] * FIREBALL.along]
}

/** 火球第 t 秒的样子（≈ Blast.Update 的火球部分）：done 后移除；缩放 (s, 0.85s, s)，材质按进度换 5 档 */
export function fireballFrame(t: number, life = FIREBALL.life, size = FIREBALL.size): { done: boolean; scale: V3T; material: MatSpec } {
  const k = t / life
  if (k >= 1) return { done: true, scale: [0, 0, 0], material: FIRE_MATS[FIRE_MATS.length - 1] }
  const s = size * (0.3 + 0.7 * (1 - (1 - k) ** 3))
  return { done: false, scale: [s, s * 0.85, s], material: FIRE_MATS[min(FIRE_MATS.length, 1 + floor(k * FIRE_MATS.length)) - 1] }
}
