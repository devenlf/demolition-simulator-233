// 场地地面标记 ≈ 原版 Game/Site.lua 的 buildMarkers：
//   · 黄黑警示条围起本单所有可拆建筑（贴近保留建筑时自动收窄不穿墙），南边留 5.4 米入口
//   · 倒向区域（水塔 / 烟囱倒塌单）：半透明黄底 + 四条黄边 + 6 道斜条纹
//   · 炸药位置红叉（ChargeMark，引爆后整组藏起来）
// 装卸建筑、支撑检查这些在 wall / site 逻辑里，这里只给标记长什么样、摆在哪。坐标沿用原版 UrhoX 左手系。
import { ModelNode, child, node, part } from './meshkit'
import { alpha, color, unlit } from './mat-spec'
import { buildHazardTape } from './hazard-tape'

const { max, min, atan2, PI } = Math

/** 一栋结构的包围盒（≈ Wall:Bounds() 返回的 minx, miny, minz, maxx, maxy, maxz）与是否保留建筑 */
export interface WallBox {
  bounds: [number, number, number, number, number, number]
  protected?: boolean
}

/** 倒向区域（≈ 合同 def.zone） */
export interface Zone { x0: number; z0: number; x1: number; z1: number }
/** 炸药位置（≈ 合同 def.charges[i]：贴点与墙面法线） */
export interface ChargeSpot { x: number; y: number; z: number; nx: number; nz: number }

/** 警示条围的矩形 [x0, z0, x1, z1]（≈ buildMarkers 的前半段；没有可拆建筑时 null） */
export function siteTapeRect(walls: WallBox[]): [number, number, number, number] | null {
  let tx0 = Infinity, tz0 = Infinity, tx1 = -Infinity, tz1 = -Infinity
  for (const w of walls) {
    if (w.protected) continue
    const [a, , c, b, , d] = w.bounds
    if (a < tx0) tx0 = a
    if (c < tz0) tz0 = c
    if (b > tx1) tx1 = b
    if (d > tz1) tz1 = d
  }
  if (!(tx0 < tx1 && tz0 < tz1)) return null
  const pad = 1.1
  let x0 = tx0 - pad, x1 = tx1 + pad
  const z0 = max(0.35, tz0 - pad), z1 = min(16.95, tz1 + pad)
  for (const pw of walls) {
    if (!pw.protected) continue
    const pa = pw.bounds[0], pb = pw.bounds[3]
    if (pb <= tx0 + 0.1) x0 = max(x0, (pb + tx0) * 0.5)
    if (pa >= tx1 - 0.1) x1 = min(x1, (pa + tx1) * 0.5)
  }
  return [x0, z0, x1, z1]
}

/** ≈ buildMarkers(def)：返回名为 SiteMarkers 的节点（子节点顺序同原版：HazardTape、倒向区域方块、ChargeMark…） */
export function buildSiteMarkers(walls: WallBox[], zone?: Zone | null, charges?: ChargeSpot[] | null): ModelNode {
  const markers = node('SiteMarkers')
  const r = siteTapeRect(walls)
  if (r) {
    const [x0, z0, x1, z1] = r
    markers.children.push(buildHazardTape(x0, z0, x1, z1, { gateX: (x0 + x1) * 0.5, gateW: 5.4 }))
  }
  if (zone) {
    const z = zone
    const yellow = color(0.95, 0.75, 0.10, 0.7)
    const fill = alpha(0.95, 0.80, 0.20, 0.22)
    const cx = (z.x0 + z.x1) * 0.5, cz = (z.z0 + z.z1) * 0.5
    const w = z.x1 - z.x0, d = z.z1 - z.z0
    part(markers, 'Box', [cx, 0.01, cz], [w, 0.02, d], fill)
    part(markers, 'Box', [cx, 0.02, z.z0], [w, 0.03, 0.12], yellow)
    part(markers, 'Box', [cx, 0.02, z.z1], [w, 0.03, 0.12], yellow)
    part(markers, 'Box', [z.x0, 0.02, cz], [0.12, 0.03, d], yellow)
    part(markers, 'Box', [z.x1, 0.02, cz], [0.12, 0.03, d], yellow)
    for (let i = 0; i <= 5; i++) { // 斜条纹
      const x = z.x0 + 0.8 + i * (w - 1.6) / 5
      part(markers, 'Box', [x, 0.025, cz], [0.1, 0.03, d * 0.8], yellow, [0, 35, 0])
    }
  }
  if (charges) {
    const red = unlit(0.95, 0.15, 0.1)
    for (const c of charges) {
      const n = child(markers, 'ChargeMark', [c.x, c.y, c.z])
      n.rotation = [0, atan2(c.nx, c.nz) * 180 / PI, 0]
      part(n, 'Box', [0, 0, 0], [0.36, 0.05, 0.02], red, [0, 0, 45])
      part(n, 'Box', [0, 0, 0], [0.36, 0.05, 0.02], red, [0, 0, -45])
    }
  }
  return markers
}

/** ≈ Site.HideChargeMarks：引爆后藏起全部红叉（返回要藏的节点，渲染层把它们关掉） */
export function chargeMarkNodes(markers: ModelNode): ModelNode[] {
  return markers.children.filter(n => n.name === 'ChargeMark')
}

