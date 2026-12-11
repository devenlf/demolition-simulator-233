// 原版坐标 → Cocos 坐标。
// 原版（UrhoX）是左手系：x 右、y 上、z 前；Cocos 是右手系，相机看 -z。统一做法：世界 z 取反（镜像），
//   位置 (x, y, z) → (x, y, -z)；法线同样 z 取反；镜像会翻转三角形绕序，所以索引要倒过来。
//   旋转：UrhoX 的 Quaternion(pitch, yaw, roll) = Ry(yaw)·Rx(pitch)·Rz(roll)（度），镜像后 = Ry(-yaw)·Rx(-pitch)·Rz(roll)。
//   相机：原版相机朝本地 +z 看，镜像后正好是 Cocos 相机的本地 -z，所以相机节点直接套上面的旋转即可。
import { Quat, Vec3 } from 'cc'

const D2R = Math.PI / 180
const qy = new Quat(), qx = new Quat(), qz = new Quat()

/** 原版 Quaternion(pitch, yaw, roll)（度）→ Cocos 四元数（已镜像） */
export function urhoQuat(pitch: number, yaw: number, roll: number, out: Quat = new Quat()): Quat {
  Quat.fromAxisAngle(qy, Vec3.UNIT_Y, -yaw * D2R)
  Quat.fromAxisAngle(qx, Vec3.UNIT_X, -pitch * D2R)
  Quat.fromAxisAngle(qz, Vec3.UNIT_Z, roll * D2R)
  Quat.multiply(out, qy, qx)
  Quat.multiply(out, out, qz)
  return out
}

/** 原版位置 → Cocos 位置 */
export function urhoPos(x: number, y: number, z: number, out: Vec3 = new Vec3()): Vec3 {
  out.x = x; out.y = y; out.z = -z
  return out
}

/** 原地把一组顶点 / 法线（xyz 交错）的 z 取反 */
export function mirrorZ(arr: Float32Array | number[], stride = 3) {
  for (let i = 2; i < arr.length; i += stride) arr[i] = -arr[i]
}

/** 原地把三角形绕序倒过来（镜像后正面仍朝外） */
export function flipWinding(idx: Uint32Array | Uint16Array | number[]) {
  for (let i = 0; i + 2 < idx.length; i += 3) {
    const t = idx[i + 1]
    idx[i + 1] = idx[i + 2]
    idx[i + 2] = t
  }
}
