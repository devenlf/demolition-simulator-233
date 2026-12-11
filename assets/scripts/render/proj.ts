// 世界点 → 屏幕（纯计算，不 import 'cc'）：照原版相机（位置、Quaternion(pitch, yaw, roll)、竖直视角 fov）投影。
// 原版左手系里相机看本地 +z；换到 Cocos 后相机看本地 -z，两边投影结果一样，这里直接在原版坐标里算。
import { eulerQuat, quatMat } from './merge'

export interface CamLike { x: number; y: number; z: number; pitch: number; yaw: number; roll: number; fov: number }

const M = new Array(9)

/**
 * 投影到归一化屏幕坐标：x 0..1 从左到右，y 0..1 从上到下；在相机背后（或贴着近平面）返回 null。
 * aspect = 宽 / 高；fov 是竖直视角（度，原版和 Cocos 默认都是竖直）。
 */
export function projectToScreen(cam: CamLike, aspect: number, px: number, py: number, pz: number, near = 0.02): { x: number; y: number; depth: number } | null {
  const q = eulerQuat(cam.pitch, cam.yaw, cam.roll)
  quatMat(q[0], q[1], q[2], q[3], M)
  const dx = px - cam.x, dy = py - cam.y, dz = pz - cam.z
  // 相机本地坐标 = Rᵀ·d（列 0 = 右、列 1 = 上、列 2 = 前）
  const lx = M[0] * dx + M[3] * dy + M[6] * dz
  const ly = M[1] * dx + M[4] * dy + M[7] * dz
  const lz = M[2] * dx + M[5] * dy + M[8] * dz
  if (lz <= near) return null
  const t = Math.tan(cam.fov * Math.PI / 360)
  const ndcX = lx / (lz * t * aspect)
  const ndcY = ly / (lz * t)
  return { x: (ndcX + 1) * 0.5, y: (1 - ndcY) * 0.5, depth: lz }
}
