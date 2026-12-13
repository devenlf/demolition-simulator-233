// 爬塔整图的指路光柱 ≈ 原版 2bf27d7 LevelSite.SetTowerBeacon（第 1070–1084 行）：通关后立在下一栋地块中心，
// 一根 1.5 米粗、36 米高的半透明自发光金色光柱（Mat.Glow(1.0, 0.84, 0.22, 0.36)）+ 贴地 4.2 米金色圆盘（Mat.Color(1.0, 0.86, 0.25, 0.72)），都不投影。
// 原版挂在 LevelSite 的根节点下（换图时一起删），233 由主循环 addStaticModel / addModel 摆、换层 / 走到 / 传送时删。
import { ModelNode, node, part } from './meshkit'
import { color, glow } from './mat-spec'

/** 光柱节点树（世界坐标 x, z；原版 Vector3(pos.x, 18, pos.z) 的柱子 + Vector3(pos.x, 0.04, pos.z) 的圆盘） */
export function buildTowerBeacon(x: number, z: number): ModelNode {
  const root = node('TowerBeacon')
  const beam = part(root, 'Cylinder', [x, 18.0, z], [1.5, 36.0, 1.5], glow(1.0, 0.84, 0.22, 0.36))
  beam.castShadows = false
  const ring = part(root, 'Cylinder', [x, 0.04, z], [4.2, 0.08, 4.2], color(1.0, 0.86, 0.25, 0.72))
  ring.castShadows = false
  return root
}
