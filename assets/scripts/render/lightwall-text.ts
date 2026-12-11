// 拆除区光墙上「拆除区」字的纯计算（不 import 'cc'，node 里能测；显示在 render/LightWallView.ts）：
//   · 原版字有多大：原版是 Text3D（MiSans-Regular 56 号、节点缩放 1.4）。Urho3D 的 Text3D 把字形像素 × 1/128 当米
//     （Text3D.cpp 的 TEXT_SCALING），FreeType 按 96 DPI 把字号（磅）换成像素（Font.h 的 FONT_DPI）：
//     56 × 96 / 72 = 74.7 像素 → × 1/128 = 0.583 米 → × 1.4 ≈ 0.82 米一个字（汉字基本占满一个字宽）。
//     这是按 Urho3D 原版源码推的；UrhoX（Maker 用的改版引擎）文档里没写这个换算，没法核实，233 版先按它来。
//   · 233 没有 Text3D：字画在画布上做贴图，贴一块面片；面片每帧绕竖轴转向镜头（≈ FC_LOOKAT_Y，两边看都是正的）。
//   · 坐标：面片在 Cocos 本地坐标里正面朝 +z；转角用 Cocos 坐标算（原版坐标 z 取反，见 coords.ts）。
import { LIGHT_WALL, LIGHT_WALL_TEXT } from '../game/light-wall'

/** Urho3D Text3D：字形像素 → 米 */
export const TEXT3D_SCALING = 1 / 128
/** Urho3D FreeType 字体：字号（磅）按 96 DPI 换成像素 */
export const FONT_DPI = 96

/** 原版字号对应的字形像素（56 号 → 74.7 像素） */
export function glyphPx(fontSize: number = LIGHT_WALL_TEXT.fontSize): number {
  return fontSize * FONT_DPI / 72
}

/** 原版一个字（1 em）在世界里多少米（≈ 0.817） */
export function textEmMeters(fontSize: number = LIGHT_WALL_TEXT.fontSize, scale: number = LIGHT_WALL_TEXT.scale): number {
  return glyphPx(fontSize) * TEXT3D_SCALING * scale
}

/**
 * 画布排版：512×128（2 的幂，能生成多级纹理，远处的字不闪），一个字 100 像素高
 * （「拆除区」三个字约 300 像素宽，加描边也放得下）。
 */
export const TEXT_CANVAS = { w: 512, h: 128, fontPx: 100 }

/** 字体：原版 MiSans-Regular；233 不带字体文件，用系统黑体（同界面 ui/style.ts 的字体列表） */
export const TEXT_FONT = `${TEXT_CANVAS.fontPx}px MiSans, "MiSans-Regular", -apple-system, "PingFang SC", "Noto Sans SC", ` +
  `"Noto Sans CJK SC", "Source Han Sans SC", "Microsoft YaHei", "Hiragino Sans GB", sans-serif`

/**
 * 画布上描边的线宽（像素）：原版描边往字外扩 4 个字形像素（TE_STROKE、粗 4），换成画布像素；
 * 画布的 strokeText 线宽有一半在字里面，所以 × 2。
 */
export function strokeLineWidth(): number {
  return 2 * LIGHT_WALL_TEXT.strokePx * TEXT_CANVAS.fontPx / glyphPx()
}

/** 画布颜色 0–1 → CSS rgba；lin = 先按 2.2 解码（材质把贴图当线性值用、出屏再编码，这样屏幕上正好是原版的颜色） */
export function cssColor(c: readonly number[], lin: boolean): string {
  const ch = (v: number) => Math.round(Math.min(1, Math.max(0, lin ? Math.pow(v, 2.2) : v)) * 255)
  return `rgba(${ch(c[0])},${ch(c[1])},${ch(c[2])},${c[3] ?? 1})`
}

export interface TextQuad {
  /** Cocos 本地坐标（米），中心在原点，正面朝 +z */
  positions: number[]
  normals: number[]
  /** v = 0 是画布顶上（Cocos 上传贴图不翻转） */
  uvs: number[]
  indices: number[]
  /** 面片宽高（米） */
  w: number
  h: number
}

/**
 * 字面片：只取画布中间 usedPx 像素宽的一段（字两边的空白不画，省填充），高度取整张画布。
 * 画布 fontPx 像素 = 原版 1 个字宽（textEmMeters 米）。
 */
export function textQuad(usedPx: number): TextQuad {
  const C = TEXT_CANVAS
  const px = Math.min(C.w, Math.max(8, usedPx))
  const m = textEmMeters() / C.fontPx
  const w = px * m, h = C.h * m
  const u0 = (C.w - px) / 2 / C.w, u1 = 1 - u0
  return {
    positions: [-w / 2, -h / 2, 0, w / 2, -h / 2, 0, w / 2, h / 2, 0, -w / 2, h / 2, 0],
    normals: [0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1],
    uvs: [u0, 1, u1, 1, u1, 0, u0, 0],
    // 从 +z 看逆时针（Cocos 正面）
    indices: [0, 1, 2, 0, 2, 3],
    w, h,
  }
}

/**
 * ≈ FC_LOOKAT_Y：字绕竖轴转向镜头。参数是原版坐标（字的位置、镜头位置）；
 * 返回 Cocos 里绕 +y 转的角度（度）：转过以后面片正面（本地 +z）朝着镜头，本地 +x 是镜头看过去的右手边（字不反）。
 */
export function faceCameraYawDeg(tx: number, tz: number, camX: number, camZ: number): number {
  const dx = camX - tx
  const dz = -(camZ - tz)              // Cocos z 取反
  if (dx * dx + dz * dz < 1e-10) return 0
  return Math.atan2(dx, dz) * 180 / Math.PI
}

/** 字中心的高度（原版 LightWall.TEXT_Y，米），方便渲染层引用 */
export const TEXT_Y = LIGHT_WALL.TEXT_Y
