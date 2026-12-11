// ≈ Game/Sequence.lua：分段起爆的规定顺序（M4，special = "sequence"）：
//   #28 五边形：五条边分五段，从朝马路那段起逆时针 1→5
//   #36 双塔连体：连体 → 西塔 → 东塔
//   #78 三栋高层：西 → 中 → 东
//   其他：主楼从西到东
// 每包炸药按贴在哪儿归到一个目标；起爆时一组只能炸一个目标、组号越大目标越靠后，才算顺序对（错了少一星，不判违约）
// 目标序号：原版 1 基（Classify 返回 1..n），这里 0 基（0..n-1）。
import { deg } from './lua-compat'
import type { DistrictSlot } from './district'

export interface SeqTarget {
  label: string
  cx: number
  cz: number
  slot?: DistrictSlot
  /** 扇区起始角（度，五边形用） */
  a0?: number
  a1?: number
}

/** 这一单的目标（按规定顺序；≈ Sequence.Targets） */
export function sequenceTargets(slots: DistrictSlot[]): SeqTarget[] {
  let link: DistrictSlot | null = null, shaped: DistrictSlot | null = null
  const towers: DistrictSlot[] = [], mains: DistrictSlot[] = []
  for (const s of slots) {
    const g = s.gen && s.gen.gen
    if (g === 'link' && s.def.main) link = s
    if (g === 'tower' && s.def.main) towers.push(s)
    if (g === 'shaped' && s.def.main) shaped = s
    if (s.def.main && !s.def.keep) mains.push(s)
  }
  const center = (s: DistrictSlot): [number, number] => [(s.x0 + s.x1) * 0.5, (s.z0 + s.z1) * 0.5]
  const byX = (a: DistrictSlot, b: DistrictSlot) => a.x0 - b.x0
  const out: SeqTarget[] = []
  if (shaped && shaped.gen.form === 'ring' && towers.length === 0) {
    // 五边形：五个扇区，第 1 段朝南（马路），逆时针编号
    const [cx, cz] = center(shaped)
    for (let k = 0; k <= 4; k++) {
      const mid = -90 + k * 72
      out.push({ label: `第 ${k + 1} 段`, cx, cz, a0: mid - 36, a1: mid + 36 })
    }
    return out
  }
  if (towers.length >= 2) {
    towers.sort(byX)
    if (link) {
      const [x, z] = center(link)
      out.push({ label: '连体', cx: x, cz: z, slot: link })
    }
    const names = towers.length === 2 ? ['西塔', '东塔'] : ['西楼', '中楼', '东楼']
    towers.forEach((t, i) => {
      const [x, z] = center(t)
      out.push({ label: names[i] ?? `第 ${i + 1} 栋`, cx: x, cz: z, slot: t })
    })
    return out
  }
  mains.sort(byX)
  mains.forEach((s, i) => {
    const [x, z] = center(s)
    out.push({ label: s.label ?? `第 ${i + 1} 栋`, cx: x, cz: z, slot: s })
  })
  return out
}

/** 一包炸药归哪个目标（贴在哪栋的外接框里；五边形按角度；都不是就取最近的）；返回 0 基目标序号（≈ Sequence.Classify - 1） */
export function sequenceClassify(targets: SeqTarget[], x: number, z: number): number {
  let best = 0, bd = Infinity
  for (let i = 0; i < targets.length; i++) {
    const t = targets[i]
    if (t.a0 !== undefined) {
      let a = deg(Math.atan2(z - t.cz, x - t.cx))
      while (a < t.a0) a += 360
      while (a >= t.a0 + 360) a -= 360
      if (a < t.a1!) return i
    } else if (t.slot) {
      const s = t.slot
      if (x >= s.x0 - 1 && x <= s.x1 + 1 && z >= s.z0 - 1 && z <= s.z1 + 1) return i
    }
    const dx = x - t.cx, dz = z - t.cz
    const d = dx * dx + dz * dz
    if (d < bd) { best = i; bd = d }
  }
  return best
}

/** 检查顺序：每组只炸一个目标，组号从小到大目标序号不倒退（≈ Sequence.Check）；返回 [对不对, 说明] */
export function sequenceCheck(targets: SeqTarget[], charges: { x: number, z: number, group: number }[]): [boolean, string] {
  const byGroup = new Map<number, Set<number>>()
  const groups: number[] = []
  for (const c of charges) {
    const t = sequenceClassify(targets, c.x, c.z)
    let g = byGroup.get(c.group)
    if (!g) { g = new Set(); byGroup.set(c.group, g); groups.push(c.group) }
    g.add(t)
  }
  groups.sort((a, b) => a - b)
  let last = -1        // 原版 last = 0（1 基目标号都 ≥ 1）
  for (const gnum of groups) {
    const ts = Array.from(byGroup.get(gnum)!).sort((a, b) => a - b)
    if (ts.length > 1) {
      return [false, `第 ${gnum} 组同时炸了「${targets[ts[0]].label}」和「${targets[ts[ts.length - 1]].label}」`]
    }
    const first = ts[0]
    if (first < last) {
      return [false, `第 ${gnum} 组的「${targets[first].label}」应该在「${targets[last].label}」之前炸`]
    }
    last = first
  }
  return [true, '顺序对了']
}

/** 合同书 / 状态栏上的顺序说明 */
export function sequenceDescribe(targets: SeqTarget[]): string {
  return targets.map(t => t.label).join(' → ')
}
