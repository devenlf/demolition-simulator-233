// 第一人称角色 ≈ 原版 Game/Player.lua：移动、与墙格 / 静态障碍的碰撞、跳（缓冲 + 土狼时间）、摔落眩晕、
// 镜头晃动（屏震、走路起伏、FOV 冲击、后坐）。
// 坐标沿用原版（UrhoX 左手系：x 右、y 上、z 前；yaw 绕 y 轴、0 朝 +z；pitch 正 = 低头）；转成 Cocos 坐标在渲染层做。
// 原版 ApplyCamera 直接改相机节点，这里改成 cameraPose() 返回位置 + 欧拉角，渲染层去摆相机。
import { CONFIG } from './data/config'

const P = CONFIG.Player
const STEP = 0.55        // 自动迈上去的高度：楼梯 0.25 米一级，人比一级宽，前面两级都得算能迈
const GRAVITY = 22.0
const FALL_HURT = 2.6    // 掉下来超过这个高度要晕一下

/** 碰撞需要的墙接口（wall.ts 的 Wall 实现它） */
export interface CollideWall {
  overlapsAABB(minx: number, miny: number, minz: number, maxx: number, maxy: number, maxz: number): boolean
  /** 矩形区域里不高于 yTop 的最高格子顶；没有返回 null（原版 TopBelow） */
  topBelow(x0: number, z0: number, x1: number, z1: number, yTop: number, best: number): number | null
  bounds(): [number, number, number, number, number, number]
}

interface Box { minx: number; minz: number; maxx: number; maxz: number; tag: string | null; y0: number; y1: number }

export interface CameraPose { x: number; y: number; z: number; pitch: number; yaw: number; roll: number; fov: number }

export class Player {
  x = 0; y = 0; z = 0
  yaw = 0; pitch = 0
  vx = 0; vz = 0
  bobPhase = 0; bobAmount = 0
  trauma = 0; fovKick = 0; t = 0
  kickPitch = 0
  vy = 0                 // 竖直速度
  grounded = true
  fallFrom = 0           // 开始往下掉时的高度
  landed = 0             // 刚摔下来的高度（主循环读完清零，用来提示）
  stun = 0               // 被砸中后的眩晕剩余秒数
  speedMul = 1           // 劳保鞋 × 加速卡
  vehicle = false        // 开着重型机械
  eye: number = P.eyeHeight
  jumpBuf = 0            // 按了跳还没起跳的剩余缓冲时间
  airT = 0               // 离地多久了（土狼时间）
  jumping = false        // 这一段空中是不是自己跳起来的
  jumps = 0
  baseFov = 72

  private walls: CollideWall[] = []
  private boxes: Box[] = []
  private boundsXZ: [number, number, number, number] = [-14, -9, 14, 12]

  constructor(walls: CollideWall[]) { this.walls = walls }

  private radius() { return this.vehicle ? P.vehicleRadius : P.radius }
  setVehicle(on: boolean) { this.vehicle = !!on }

  /** 静态障碍（XZ 矩形，可选高度范围）；给了 y1 的顶面能站上去 */
  addBox(minx: number, minz: number, maxx: number, maxz: number, tag: string | null = null, y0?: number, y1?: number) {
    this.boxes.push({ minx, minz, maxx, maxz, tag, y0: y0 ?? -1e9, y1: y1 ?? 1e9 })
  }
  removeBoxes(tag: string) { this.boxes = this.boxes.filter(b => b.tag !== tag) }
  removeBoxesPrefix(prefix: string) { this.boxes = this.boxes.filter(b => !(b.tag && b.tag.startsWith(prefix))) }

  requestJump() { this.jumpBuf = P.jumpBuffer ?? 0.1 }
  canJump() { return !this.vehicle && this.stun <= 0 }

  teleport(x: number, z: number, y?: number) {
    this.x = x; this.z = z
    this.y = y ?? 0
    this.vy = 0
    this.grounded = true
    this.vx = 0; this.vz = 0
    this.jumping = false
    this.jumpBuf = 0
    this.airT = 0
    this.fallFrom = this.y
  }
  setBounds(minx: number, minz: number, maxx: number, maxz: number) { this.boundsXZ = [minx, minz, maxx, maxz] }
  /** 活动范围 [minx, minz, maxx, maxz]（≈ Player.Bounds()，爬塔出生点夹在里面） */
  getBounds(): [number, number, number, number] { return this.boundsXZ }

  look(dyaw: number, dpitch: number) {
    this.yaw += dyaw
    this.pitch = Math.max(-80, Math.min(80, this.pitch + dpitch))
  }

  /** (x, z) 处、高度 [y0, y1] 这一段身体会不会撞到东西 */
  private hits(x: number, z: number, y0: number, y1: number): boolean {
    const r = this.radius()
    for (const w of this.walls) if (w.overlapsAABB(x - r, y0, z - r, x + r, y1, z + r)) return true
    for (const b of this.boxes) {
      if (x + r > b.minx && x - r < b.maxx && z + r > b.minz && z - r < b.maxz && y1 > b.y0 && y0 < b.y1) return true
    }
    return false
  }

  /** 横着走会不会撞：脚下一个台阶高的东西不算（能迈上去） */
  private blocked(x: number, z: number) {
    const y0 = this.vehicle ? this.y + 0.08 : this.y + STEP + 0.02
    return this.hits(x, z, y0, this.y + P.height)
  }

  /** 脚下能站的最高面（不高于 yTop）：地面 0、楼里的格子顶、柜子箱子顶 */
  groundAt(x: number, z: number, yTop: number): number {
    const r = this.radius() * 0.75
    let best = 0
    for (const w of this.walls) {
      const t = w.topBelow(x - r, z - r, x + r, z + r, yTop, best)
      if (t != null && t > best) best = t
    }
    for (const b of this.boxes) {
      if (b.y1 < 1e8 && b.y1 <= yTop + 1e-3 && b.y1 > best && x + r > b.minx && x - r < b.maxx && z + r > b.minz && z - r < b.maxz) {
        best = b.y1
      }
    }
    return best
  }

  insideWall(w: CollideWall) {
    const r = this.radius()
    return w.overlapsAABB(this.x - r, this.y + 0.08, this.z - r, this.x + r, this.y + P.height, this.z + r)
  }
  /** 身体是不是陷在格子 / 障碍里（膝盖以上被占住） */
  embedded() { return this.hits(this.x, this.z, this.y + STEP + 0.1, this.y + P.height - 0.1) }

  /** 把玩家推出某面墙的包围盒（往离得近的一侧，沿 z） */
  pushOutOf(w: CollideWall) {
    const [x0, , z0, x1, , z1] = w.bounds()
    const r = this.radius() + 0.05
    if (this.x > x0 - r && this.x < x1 + r && this.z > z0 - r && this.z < z1 + r) {
      if (Math.abs(this.z - z0) < Math.abs(z1 - this.z)) this.z = z0 - r
      else this.z = z1 + r
    }
  }

  /** mx 左右、mz 前后（向前为正），-1..1 */
  update(dt: number, mx: number, mz: number) {
    this.t += dt
    if (this.stun > 0) {
      this.stun = Math.max(0, this.stun - dt)
      mx = 0; mz = 0
    }
    let len = Math.sqrt(mx * mx + mz * mz)
    if (len > 1) { mx /= len; mz /= len; len = 1 }
    const yr = this.yaw * Math.PI / 180
    const fx = Math.sin(yr), fz = Math.cos(yr)      // 朝前
    const rx = Math.cos(yr), rz = -Math.sin(yr)     // 朝右
    const speed = (this.vehicle ? P.vehicleSpeed : P.speed) * this.speedMul
    const tvx = (fx * mz + rx * mx) * speed
    const tvz = (fz * mz + rz * mx) * speed
    let k = Math.min(1, P.accel * dt / speed)
    if (!this.grounded) k *= (P.airControl ?? 0.3)
    this.vx += (tvx - this.vx) * k
    this.vz += (tvz - this.vz) * k

    const ox = this.x, oz = this.z
    const nx = this.x + this.vx * dt
    if (!this.blocked(nx, this.z)) this.x = nx; else this.vx = 0
    const nz = this.z + this.vz * dt
    if (!this.blocked(this.x, nz)) this.z = nz; else this.vz = 0
    const b = this.boundsXZ
    this.x = Math.max(b[0], Math.min(b[2], this.x))
    this.z = Math.max(b[1], Math.min(b[3], this.z))

    // 跳：按键缓冲 + 土狼时间
    if (this.grounded) this.airT = 0; else this.airT += dt
    if (this.jumpBuf > 0) {
      this.jumpBuf = Math.max(0, this.jumpBuf - dt)
      const coyote = P.coyoteTime ?? 0.1
      const canAir = !this.jumping && this.airT < coyote && this.vy <= 0
      if (this.canJump() && (this.grounded || canAir) && !this.hits(this.x, this.z, this.y + P.height - 0.02, this.y + P.height + 0.25)) {
        if (this.grounded) this.fallFrom = this.y
        this.vy = P.jumpSpeed ?? 7
        this.grounded = false
        this.jumping = true
        this.jumpBuf = 0
        this.airT = coyote
        this.jumps++
      }
    }

    // 竖直：迈台阶 / 起跳上升 / 往下掉
    const g = this.groundAt(this.x, this.z, this.y + STEP)
    const airborne = this.vy > 0 || g < this.y - 1e-4
    if (!airborne && g > this.y + 1e-4) {
      if (this.hits(this.x, this.z, g + 0.05, g + P.height)) {      // 迈上去头顶要有空
        this.x = ox; this.z = oz
        this.vx = 0; this.vz = 0
      } else {
        this.y = g
      }
      this.vy = 0
      this.grounded = true
      this.jumping = false
    } else if (airborne) {
      if (this.grounded) {
        this.grounded = false
        this.fallFrom = this.y
        this.vy = 0
      }
      const vy0 = this.vy
      this.vy -= GRAVITY * dt
      let ny = this.y + (vy0 + this.vy) * 0.5 * dt
      if (ny > this.y && this.hits(this.x, this.z, this.y + P.height - 0.02, ny + P.height)) {   // 撞天花板
        ny = this.y
        this.vy = Math.min(0, this.vy)
      }
      if (ny > this.fallFrom) this.fallFrom = ny
      if (this.vy <= 0 && ny <= g) {
        this.y = g
        this.vy = 0
        this.grounded = true
        // 自己跳起来的那一段高度不算摔
        let h = this.fallFrom - g
        if (this.jumping) {
          const js = P.jumpSpeed ?? 7
          h -= js * js / (2 * GRAVITY)
        }
        this.jumping = false
        if (h > FALL_HURT) {
          this.stunFor(Math.min(2.2, 0.6 + (h - FALL_HURT) * 0.35))
          this.landed = h
        } else if (h > 0.8) {
          this.addTrauma(Math.min(0.5, h * 0.12))
        }
      } else {
        this.y = ny
      }
    } else {
      this.vy = 0
      this.grounded = true
      this.jumping = false
    }

    const cur = Math.sqrt(this.vx * this.vx + this.vz * this.vz)
    const bobScale = this.vehicle ? 0.25 : 1
    this.bobAmount += (Math.min(cur / speed, 1) * bobScale - this.bobAmount) * Math.min(1, dt * 8)
    const wantEye = this.vehicle ? P.vehicleEye : P.eyeHeight
    this.eye += (wantEye - this.eye) * Math.min(1, dt * 6)
    this.bobPhase += dt * (6 + cur * 1.6)
  }

  addTrauma(a: number) { this.trauma = Math.min(1, this.trauma + a) }
  /** 被砸中：眩晕若干秒（原版 Player.Stun） */
  stunFor(seconds: number) {
    this.stun = Math.max(this.stun, seconds)
    this.addTrauma(0.8)
  }
  stunned() { return this.stun > 0 }
  kickFov(deg: number) { this.fovKick = Math.max(this.fovKick, deg) }
  kickPitchBy(deg: number) { this.kickPitch += deg }

  /** 真实时间推进镜头（顿帧时也继续震），返回相机位姿（原版 ApplyCamera；elapsed = 游戏累计时间） */
  cameraPose(realDt: number, elapsed: number, out?: CameraPose): CameraPose {
    this.trauma = Math.max(0, this.trauma - realDt * 1.5)
    this.fovKick *= Math.max(0, 1 - realDt * 9)
    this.kickPitch *= Math.max(0, 1 - realDt * 10)
    const s = this.trauma * this.trauma
    const t = this.t + elapsed
    const sin = Math.sin
    const ox = (sin(t * 37.1) + sin(t * 23.7 + 1.3)) * 0.5 * s * 0.09
    const oy = (sin(t * 41.3 + 2.1) + sin(t * 19.9)) * 0.5 * s * 0.07
    const roll = sin(t * 29.3 + 0.7) * s * 3.5
    const shakeYaw = sin(t * 33.7 + 4.0) * s * 1.6
    const shakePitch = sin(t * 27.1 + 2.6) * s * 1.6
    const bob = this.bobAmount
    const bobY = Math.abs(sin(this.bobPhase)) * 0.045 * bob
    const bobX = sin(this.bobPhase) * 0.025 * bob
    const yr = this.yaw * Math.PI / 180
    const rx = Math.cos(yr), rz = -Math.sin(yr)
    const daze = Math.min(1, this.stun)
    const o = out ?? { x: 0, y: 0, z: 0, pitch: 0, yaw: 0, roll: 0, fov: 72 }
    o.x = this.x + rx * (ox + bobX)
    o.y = this.y + this.eye + oy + bobY - daze * 0.35
    o.z = this.z + rz * (ox + bobX)
    o.pitch = this.pitch + shakePitch - this.kickPitch + daze * 14
    o.yaw = this.yaw + shakeYaw
    o.roll = roll + daze * (12 + sin(t * 2.3) * 5)
    o.fov = this.baseFov + this.fovKick
    return o
  }

  eyePos(): [number, number, number] { return [this.x, this.y + this.eye, this.z] }

  /** 准星方向（不含屏震）：UrhoX Quaternion(pitch, yaw, 0) * FORWARD */
  aimDir(): [number, number, number] {
    const p = this.pitch * Math.PI / 180, y = this.yaw * Math.PI / 180
    return [Math.sin(y) * Math.cos(p), -Math.sin(p), Math.cos(y) * Math.cos(p)]
  }
  speed() { return Math.sqrt(this.vx * this.vx + this.vz * this.vz) }
}
