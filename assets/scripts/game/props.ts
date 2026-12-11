// ≈ Game/Props.lua：街边可砸道具（路灯、消防栓、长椅、电话亭、垃圾桶、车……）：城市包模型，砸坏后按预切的碎片飞散，
// 落地后变成可收集的碎石，并直接掉金币。楼塌下来压到、爆炸波及也会砸坏。
// 这里是定义、摆放（缩放 / 占地 / 碰撞盒）、射线、伤害 / 砸坏 / 碎片运动和掉落规则；建节点、晃动、碎片模型、碎渣 / 金币 / 音效
// 都通过 PropsHost 交给集成层。随机数可替换（setRandom），默认 Math.random。
import { CONFIG } from './data/config'
import { decorInfo, footprint } from './decor'
import { rad } from './lua-compat'

/** 一种道具：目标尺寸（h 高度 / len 长度，米）、血量、所需威力、砸坏奖励、显示名 */
export interface PropDef {
  h?: number
  len?: number
  hp: number
  power: number
  coins: number
  label: string
  /** 车：挡人缩边大一点、碎片 / 金币多一点、音效不同 */
  car?: boolean
  /** 室内家具（音效用木头的） */
  indoor?: boolean
  /** 硬度不够完全砸不动（箱子），只有 pry 里点名的工具能按倍率慢慢撬 */
  strict?: boolean
  pry?: Record<string, number>
  [k: string]: any
}

export const PROP_TYPES: Record<string, PropDef> = {
  SM_Prop_StreetLight_01: { h: 5.2, hp: 7, power: 2, coins: 40, label: '路灯' },
  SM_Prop_TrafficLight_01: { h: 4.6, hp: 8, power: 2, coins: 50, label: '红绿灯' },
  SM_Prop_FireHydrant_01: { h: 0.85, hp: 6, power: 2, coins: 35, label: '消防栓' },
  SM_Prop_ParkBench_01: { h: 0.95, hp: 4, power: 1, coins: 25, label: '长椅' },
  SM_Prop_RubbishBin_01: { h: 1.0, hp: 3, power: 1, coins: 15, label: '垃圾桶' },
  SM_Prop_MailBox_01: { h: 1.2, hp: 5, power: 2, coins: 30, label: '邮筒' },
  SM_Prop_PhoneBooth_01: { h: 2.4, hp: 9, power: 2, coins: 70, label: '电话亭' },
  SM_Prop_BusStop_01: { h: 2.6, hp: 10, power: 2, coins: 80, label: '公交站' },
  SM_Prop_ParkingMeter_01: { h: 1.35, hp: 3, power: 2, coins: 25, label: '停车计时器' },
  SM_Prop_Dumpster_Closed_01: { h: 1.45, hp: 10, power: 3, coins: 60, label: '垃圾箱' },
  SM_Prop_Roadcone_01: { h: 0.7, hp: 1, power: 1, coins: 5, label: '路锥' },
  SM_Prop_Barrier_01: { h: 1.1, hp: 3, power: 1, coins: 10, label: '路障' },
  SM_Prop_PowerBox_01: { h: 1.4, hp: 8, power: 3, coins: 50, label: '配电箱' },
  SM_Veh_Car_Sedan_01: { len: 4.1, hp: 24, power: 2, coins: 220, label: '轿车', car: true },
  SM_Veh_Car_Taxi_01: { len: 4.1, hp: 24, power: 2, coins: 240, label: '出租车', car: true },
  SM_Veh_Car_Van_01: { len: 4.4, hp: 28, power: 2, coins: 260, label: '面包车', car: true },
  SM_Veh_Car_Small_01: { len: 3.5, hp: 20, power: 2, coins: 180, label: '小汽车', car: true },
  SM_Veh_Pickup_01: { len: 4.6, hp: 30, power: 2, coins: 300, label: '皮卡', car: true },
}

export interface PropInst {
  name: string
  def: PropDef
  /** 渲染层的节点句柄（PropsHost.placeProp 的返回） */
  node: any
  x: number
  z: number
  yaw: number
  scale: number
  hp: number
  alive: boolean
  /** 碰撞盒标签 */
  tag: string
  y: number
  minx: number
  miny: number
  minz: number
  maxx: number
  maxy: number
  maxz: number
  [k: string]: any
}

/** 砸坏后飞出去的一块碎片 */
export interface PropFragment {
  node: any
  x: number
  y: number
  z: number
  vx: number
  vy: number
  vz: number
  /** 旋转轴（单位向量）和角速度（度 / 秒）、当前角度 */
  ax: number
  ay: number
  az: number
  spin: number
  angle: number
  t: number
  life: number
  r: number
  matKey: string
  value: number
  floor: number
}

/** 集成层（World / Debris / Sfx / Player）要提供的东西；都可以不给（测试里只算逻辑） */
export interface PropsHost {
  /** 摆一件（StaticModel，贴图集材质，位置 (x, y, z)、偏航 yaw、缩放 scale）；返回节点句柄 */
  placeProp?(p: PropInst): any
  /** 删节点（道具或碎片） */
  removeNode?(node: any): void
  /** 隐藏道具节点（砸坏时） */
  hideNode?(node: any): void
  /** 被砸时晃一下：在原朝向上再绕 x、z 轴各转一点（度） */
  shakeProp?(p: PropInst, pitch: number, roll: number): void
  /** 碎片：第 piece 块（0 基）的模型放在 pos、朝向 yaw、缩放 scale；返回节点句柄 */
  spawnFragment?(p: PropInst, piece: number, x: number, y: number, z: number): any
  /** 碎片每帧：位置 + 绕 (ax, ay, az) 转 angle 度 */
  moveFragment?(node: any, f: PropFragment): void
  /** 碰撞盒（玩家）：加（有高度：楼里的柜子箱子能站上去）/ 按标签删 */
  addBox?(minx: number, minz: number, maxx: number, maxz: number, tag: string, y0: number, y1: number): void
  removeBoxes?(tag: string): void
  /** 碎渣 / 金币 / 碎石（≈ Debris.SpawnDust / SpawnCoin / SpawnPiece） */
  spawnDust?(x: number, y: number, z: number, size: number, matKey: string, vx: number, vy: number, vz: number): void
  spawnCoin?(x: number, y: number, z: number, vx: number, vy: number, vz: number): void
  spawnPiece?(x: number, y: number, z: number, vx: number, vy: number, vz: number, size: number, value: number, matKey: string, tone: number, flags: number): void
  playSfx?(name: string, opts: { gain: number, minGap: number }): void
}

let host_: PropsHost = {}
let random_: () => number = Math.random
let seq_ = 0
let groundFn_: ((x: number, z: number, yTop: number) => number) | null = null
const frags_: PropFragment[] = []

/** 当前摆着的道具 */
export const propsList: PropInst[] = []

/** 砸坏回调：(道具, 奖励金币, 位置) */
export let propsOnBreak: ((p: PropInst, coins: number, pos: { x: number, y: number, z: number }) => void) | null = null
/** 全部清掉之后的回调（楼内开箱跟着丢掉自己的箱子列表） */
export let propsOnClear: (() => void) | null = null
export function setPropsOnBreak(fn: typeof propsOnBreak) { propsOnBreak = fn }
export function setPropsOnClear(fn: typeof propsOnClear) { propsOnClear = fn }

/** ≈ Props.Init：接上集成层 */
export function propsInit(host: PropsHost): void {
  host_ = host || {}
}

/** 换随机数（对拍 / 回放用）；返回 [0, 1) */
export function propsSetRandom(fn: () => number): void {
  random_ = fn
}

/** 碎片落在哪（楼里的楼板）：不给就落到地面 */
export function propsSetGround(fn: ((x: number, z: number, yTop: number) => number) | null): void {
  groundFn_ = fn
}

/** 道具碎石的材质（颜色跟道具主色；和原版一样往 CONFIG.Materials 里登记 "prop:<名>"） */
export function propMatKey(name: string): string {
  const key = 'prop:' + name
  const M = CONFIG.Materials
  if (M[key]) return key
  const d = decorInfo(name)
  const c = d ? d.color : [0.6, 0.6, 0.6]
  const base = M.sheet
  const t: any = {}
  for (const k in base) t[k] = base[k]
  t.tones = [[c[0], c[1], c[2]], [c[0] * 0.9, c[1] * 0.9, c[2] * 0.9], [c[0] * 0.8, c[1] * 0.8, c[2] * 0.8],
    [Math.min(1, c[0] * 1.1), Math.min(1, c[1] * 1.1), Math.min(1, c[2] * 1.1)]]
  t.name = '铁件'
  M[key] = t
  return key
}

/**
 * 摆一件可砸道具（≈ Props.Spawn）
 * @param y 摆在多高（楼里的楼层），默认地面
 * @param centered x/z 是包围盒中心（室内家具贴墙摆时用）
 * @returns 没有这种道具 / 没有模型数据 = null
 */
export function propsSpawn(name: string, x: number, z: number, yaw: number, y?: number, centered?: boolean): PropInst | null {
  const def = PROP_TYPES[name]
  const d = decorInfo(name)
  if (!def || !d) return null
  y = y ?? 0.0
  const scale = def.len ? (def.len / d.size[2]) : (def.h! / d.size[1])
  if (centered) {
    // 换成模型原点：减去旋转后的包围盒中心偏移
    const ocx = (d.min[0] + d.size[0] * 0.5) * scale, ocz = (d.min[2] + d.size[2] * 0.5) * scale
    const r = rad(yaw)
    x = x - (ocx * Math.cos(r) + ocz * Math.sin(r))
    z = z - (-ocx * Math.sin(r) + ocz * Math.cos(r))
  }
  const [minx, minz, maxx, maxz] = footprint(name, x, z, yaw, scale, 0)
  const p: PropInst = {
    name, def, node: null, x, z, yaw, scale, hp: def.hp, alive: true, y,
    tag: 'prop' + (seq_ + 1), minx, miny: y, minz, maxx, maxy: y + d.size[1] * scale, maxz,
  }
  // 原版建不出节点（没有模型）就不摆；没接渲染层时用个占位（被砸晃动照样消耗随机数，和原版一致）
  if (host_.placeProp) {
    p.node = host_.placeProp(p)
    if (!p.node) return null
  } else {
    p.node = {}
  }
  seq_++
  // 太细的（路灯杆、计时器、路锥）不挡人；其余按占地挡住（有高度：楼里的柜子箱子能站上去）
  const w = Math.min(maxx - minx, maxz - minz)
  if (w > 0.45 && host_.addBox) {
    const shrink = def.car ? 0.15 : 0.08
    host_.addBox(minx + shrink, minz + shrink, maxx - shrink, maxz - shrink, p.tag, y, p.maxy)
  }
  propsList.push(p)
  return p
}

/** 全部清掉（≈ Props.Clear） */
export function propsClear(): void {
  for (const p of propsList) {
    if (p.node && host_.removeNode) host_.removeNode(p.node)
    if (host_.removeBoxes) host_.removeBoxes(p.tag)
  }
  propsList.length = 0
  for (const f of frags_) if (f.node && host_.removeNode) host_.removeNode(f.node)
  frags_.length = 0
  if (propsOnClear) propsOnClear()
}

/** 拿掉一件（不碎、不掉东西；合同结束收走没开的箱子） */
export function propsRemove(p: PropInst): void {
  p.alive = false
  if (p.node && host_.removeNode) host_.removeNode(p.node)
  if (host_.removeBoxes) host_.removeBoxes(p.tag)
  const i = propsList.lastIndexOf(p)
  if (i >= 0) propsList.splice(i, 1)
}

/** 射线与道具包围盒求交，返回最近的道具与距离（≈ Props.Raycast） */
export function propsRaycast(o: { x: number, y: number, z: number }, d: { x: number, y: number, z: number }, maxDist: number): [PropInst | null, number] {
  let best: PropInst | null = null, bt = maxDist
  for (const p of propsList) {
    if (!p.alive) continue
    let tmin = 0.0, tmax = bt
    let ok = true
    for (let axis = 1; axis <= 3; axis++) {
      const oc = axis === 1 ? o.x : (axis === 2 ? o.y : o.z)
      const dc = axis === 1 ? d.x : (axis === 2 ? d.y : d.z)
      const lo = axis === 1 ? p.minx : (axis === 2 ? p.miny : p.minz)
      const hi = axis === 1 ? p.maxx : (axis === 2 ? p.maxy : p.maxz)
      if (Math.abs(dc) < 1e-9) {
        if (oc < lo || oc > hi) { ok = false; break }
      } else {
        let t1 = (lo - oc) / dc, t2 = (hi - oc) / dc
        if (t1 > t2) { const t = t1; t1 = t2; t2 = t }
        if (t1 > tmin) tmin = t1
        if (t2 < tmax) tmax = t2
        if (tmin > tmax) { ok = false; break }
      }
    }
    if (ok && tmin < bt) { best = p; bt = tmin }
  }
  return [best, bt]
}

function breakProp(p: PropInst, dirX: number, dirZ: number) {
  const random = random_
  p.alive = false
  if (host_.removeBoxes) host_.removeBoxes(p.tag)
  const d = decorInfo(p.name)
  const py = p.y ?? 0
  const floorY = groundFn_ ? groundFn_((p.minx + p.maxx) * 0.5, (p.minz + p.maxz) * 0.5, py + 0.05) : 0.0
  const matKey = propMatKey(p.name)
  if (d) {
    let total = 0
    for (const pc of d.pieces) total += pc.triCount
    const r = rad(p.yaw), cr = Math.cos(r), sr = Math.sin(r)
    d.pieces.forEach((pc, i) => {
      // 碎片中心：道具原点 + 绕 y 轴转过 yaw 的（碎片中心 × 缩放）
      const lx = pc.cx * p.scale, ly = pc.cy * p.scale, lz = pc.cz * p.scale
      const wx = p.x + (lx * cr + lz * sr), wy = py + ly, wz = p.z + (-lx * sr + lz * cr)
      const node = host_.spawnFragment ? host_.spawnFragment(p, i, wx, wy, wz) : null
      const ox = wx - p.x, oz = wz - p.z
      const ol = Math.sqrt(ox * ox + oz * oz) + 1e-3
      const sp = 2.5 + random() * 3.0
      let ax = random() - 0.5, ay = random() - 0.5, az = random() - 0.5
      const al = Math.sqrt(ax * ax + ay * ay + az * az) + 1e-4
      ax /= al; ay /= al; az /= al
      frags_.push({
        node, x: wx, y: wy, z: wz,
        vx: ox / ol * sp + dirX * 2.5, vy: 3.0 + random() * 3.5, vz: oz / ol * sp + dirZ * 2.5,
        ax, ay, az, spin: 200 + random() * 400, angle: 0.0,
        t: 0.0, life: 1.2 + random() * 0.6, r: Math.max(0.15, (p.maxy - p.miny) * 0.12),
        matKey, value: p.def.coins * 0.25 * pc.triCount / Math.max(total, 1), floor: floorY,
      })
    })
  }
  if (p.node && host_.hideNode) host_.hideNode(p.node)
  const cx = (p.minx + p.maxx) * 0.5, cy = (p.miny + p.maxy) * 0.5, cz = (p.minz + p.maxz) * 0.5
  const nd = p.def.car ? 6 : 3
  for (let k = 0; k < nd; k++) {
    const x = cx + (random() - 0.5) * 1.2, y = p.miny + (cy - p.miny) * 0.6, z = cz + (random() - 0.5) * 1.2, s = 0.8 + random() * 0.8
    const vx = (random() - 0.5) * 2, vy = 0.5 + random(), vz = (random() - 0.5) * 2
    if (host_.spawnDust) host_.spawnDust(x, y, z, s, matKey, vx, vy, vz)
  }
  const nc = p.def.car ? 10 : 5
  for (let k = 0; k < nc; k++) {
    const vx = (random() - 0.5) * 4, vy = 2 + random() * 3, vz = (random() - 0.5) * 4
    if (host_.spawnCoin) host_.spawnCoin(cx, cy, cz, vx, vy, vz)
  }
  if (host_.playSfx) {
    host_.playSfx(p.def.car ? 'collapse_big' : (p.def.indoor ? 'impact_wood' : 'impact_metal'), { gain: p.def.car ? 0.6 : 0.8, minGap: 0.05 })
    if (p.def.car) host_.playSfx('impact_glass', { gain: 0.8, minGap: 0.05 })
  }
  if (propsOnBreak) propsOnBreak(p, p.def.coins, { x: cx, y: cy + 0.6, z: cz })
}

/**
 * 砸一件道具（≈ Props.Damage）；返回 [是否砸坏, 是否太硬]
 * 箱子（def.strict）硬度不够完全砸不动，只有 def.pry 里点名的工具能按倍率慢慢撬（保险柜：撬棍）
 * @param toolId 出手的工具（箱子的撬开规则用）
 */
export function propsDamage(p: PropInst, damage: number, power: number, dirX?: number, dirZ?: number, toolId?: string | null): [boolean, boolean] {
  if (!p.alive) return [false, false]
  const weak = power < p.def.power
  let mul = weak ? CONFIG.WEAK_MUL : 1.0
  if (weak && p.def.strict) {
    mul = (toolId && p.def.pry && p.def.pry[toolId]) || 0.0
  }
  p.hp = p.hp - damage * mul
  // 被砸时晃一下
  if (p.node) {
    const k = 1.5 + random_() * 2
    const pitch = (random_() - 0.5) * k, roll = (random_() - 0.5) * k
    if (host_.shakeProp) host_.shakeProp(p, pitch, roll)
  }
  if (p.hp <= 0) {
    breakProp(p, dirX ?? 0, dirZ ?? 0)
    return [true, weak]
  }
  return [false, weak]
}

/** 范围伤害（楼块砸下来、爆炸）；返回砸坏的数量（≈ Props.DamageSphere） */
export function propsDamageSphere(x: number, y: number, z: number, r: number, damage: number, power: number): number {
  let n = 0
  for (const p of propsList.slice()) {
    if (!p.alive) continue
    const cx = Math.min(Math.max(x, p.minx), p.maxx)
    const cy = Math.min(Math.max(y, p.miny), p.maxy)
    const cz = Math.min(Math.max(z, p.minz), p.maxz)
    const dx = cx - x, dy = cy - y, dz = cz - z
    if (dx * dx + dy * dy + dz * dz <= r * r) {
      const ox = (p.minx + p.maxx) * 0.5 - x, oz = (p.minz + p.maxz) * 0.5 - z
      const l = Math.sqrt(ox * ox + oz * oz) + 1e-3
      if (propsDamage(p, damage, power, ox / l, oz / l)[0]) n++
    }
  }
  return n
}

/** 碎片飞、落地、到时变成可收集的碎石（≈ Props.Update） */
export function propsUpdate(dt: number): void {
  const G = CONFIG.Debris.gravity
  const random = random_
  let i = 0
  while (i < frags_.length) {
    const f = frags_[i]
    f.t += dt
    f.vy -= G * dt
    f.x += f.vx * dt; f.y += f.vy * dt; f.z += f.vz * dt
    const fl = (f.floor ?? 0.0) + f.r
    if (f.y < fl) {
      f.y = fl
      if (f.vy < 0) f.vy = -f.vy * 0.3
      f.vx *= 0.7; f.vz *= 0.7
      f.spin *= 0.6
    }
    f.angle += f.spin * dt
    if (f.node && host_.moveFragment) host_.moveFragment(f.node, f)
    if (f.t >= f.life) {
      // 碎片变成可收集的碎石（不值钱的——箱子的碎木板——直接消失，不占渣土袋）
      const n = f.value > 0 ? 2 : 0
      for (let k = 0; k < n; k++) {
        const x = f.x + (random() - 0.5) * 0.3, z = f.z + (random() - 0.5) * 0.3
        const vx = (random() - 0.5) * 1.5, vy = 1.0 + random(), vz = (random() - 0.5) * 1.5
        const size = 0.18 + random() * 0.08
        const tone = 1 + Math.floor(random() * 4)
        if (host_.spawnPiece) host_.spawnPiece(x, f.y, z, vx, vy, vz, size, f.value / n, f.matKey, tone, 0)
      }
      if (f.node && host_.removeNode) host_.removeNode(f.node)
      frags_.splice(i, 1)
    } else {
      i++
    }
  }
}

/** 还没砸坏的道具数 */
export function propsAliveCount(): number {
  let n = 0
  for (const p of propsList) if (p.alive) n++
  return n
}

/** 正在飞的碎片（调试 / 测试用） */
export function propsFragments(): PropFragment[] {
  return frags_
}
