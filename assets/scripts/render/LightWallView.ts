// 拆除区光墙的显示（≈ 原版 Game/LightWall.lua 的 LightWall.Build 建节点那一段；几何在 game/light-wall.ts 算好）：
//   · 墙：w.mesh 的 9 段（8 层下深上浅 + 贴地亮线）。材质照原版是「半透明 + 自发光」（mat-spec.ts emissiveAlpha），
//     走和 addBuiltMesh 一样的路子：底色 / 自发光倍数写进顶点属性，按混合方式合成一份，用共享的半透明材质
//     （受光 + 自发光、不写深度、不投影）。两面的三角形几何里都有，所以用默认的剔背面。
//   · 字「拆除区」：233 没有 Text3D，字画在画布上做贴图（白字、深青描边，见 lightwall-text.ts），每个字一块面片，
//     每帧在 World.sync 里绕竖轴转向镜头（≈ FC_LOOKAT_Y）。所有字共用一张贴图、一块面片网格、一个材质（整局只建一次，不随光墙删）。
//     字的材质：不受光、半透明混合、不写深度（同原版 Text3D：字边是抗锯齿的半透明，用透明度裁切会有锯齿）；
//     不跟夜班变暗（原版 Text3D 不受光，夜里也是亮的），照样有雾；高 / 中画质和别的东西一样过 ACES。
//   · 一圈光墙（墙 + 字）挂在一个节点下，句柄由 World.addLightWall 登记进 SceneView：setVisible / remove /
//     setGroupVisible('lightwall') / removeGroup('lightwall') 都对它有效；remove 时释放墙的网格。
import { Material, Mesh, MeshRenderer, Node, Quat, Texture2D, Vec3, utils } from 'cc'
import type { LightWallGeom } from '../game/light-wall'
import { LIGHT_WALL, LIGHT_WALL_TEXT } from '../game/light-wall'
import { flattenModel } from './model-geo'
import { getMaterial, loadRenderRes, meshFromMerged, RenderRes, setShadowFlags, simpleTexMaterial } from './meshes'
import { cssColor, faceCameraYawDeg, strokeLineWidth, TEXT_CANVAS, TEXT_FONT, textQuad } from './lightwall-text'

const D2R = Math.PI / 180
const q = new Quat()

// ---------------------------------------------------------------- 字的共享资源（贴图、面片、材质）

interface TextRes { tex: Texture2D; mesh: Mesh; mat: Material | null; custom: boolean }
let textRes_: TextRes | null | undefined
let warned_ = false

function makeCanvas(w: number, h: number): HTMLCanvasElement | null {
  const g: any = globalThis
  let c: any = null
  try {
    if (g.document?.createElement) c = g.document.createElement('canvas')
    else if (g.tt?.createCanvas) c = g.tt.createCanvas()
    else if (g.wx?.createCanvas) c = g.wx.createCanvas()
  } catch { c = null }
  if (!c) return null
  c.width = w
  c.height = h
  return c
}

function initTextMat(r: TextRes) {
  // 共享材质表里的「面片」材质（chailou.effect CHAILOU_SIMPLE：mainColor × 贴图、半透明、不受光；跟着画质换 define）
  r.mat = simpleTexMaterial(r.tex)
  r.custom = !!RenderRes.effect
}

/** 画一次「拆除区」贴图、建面片和材质（拿不到画布返回 null：只画墙、不画字） */
function textRes(): TextRes | null {
  if (textRes_ !== undefined) return textRes_
  const C = TEXT_CANVAS
  const canvas = makeCanvas(C.w, C.h)
  const ctx: CanvasRenderingContext2D | null = canvas ? (canvas.getContext('2d') as any) : null
  if (!canvas || !ctx) {
    if (!warned_) { console.warn('[LightWall] 没有画布，「拆除区」字不画'); warned_ = true }
    textRes_ = null
    return null
  }
  const T = LIGHT_WALL_TEXT
  const lw = strokeLineWidth()
  ctx.clearRect(0, 0, C.w, C.h)
  ctx.font = TEXT_FONT
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.lineJoin = 'round'
  ctx.lineWidth = lw
  // 材质把贴图当线性值用、出屏时再按 2.2 编码：描边色先解码，屏幕上正好是原版的 (0, 0.30, 0.48)；白色不受影响
  ctx.strokeStyle = cssColor(T.stroke, true)
  ctx.strokeText(LIGHT_WALL.TEXT, C.w / 2, C.h / 2)
  ctx.fillStyle = cssColor(T.color, true)
  ctx.fillText(LIGHT_WALL.TEXT, C.w / 2, C.h / 2)
  const used = Math.ceil(ctx.measureText(LIGHT_WALL.TEXT).width + lw + 8)

  const tex = new Texture2D()
  tex.setFilters(Texture2D.Filter.LINEAR, Texture2D.Filter.LINEAR)
  tex.setMipFilter(Texture2D.Filter.LINEAR)          // 2 的幂：建贴图时自动生成多级纹理
  tex.setWrapMode(Texture2D.WrapMode.CLAMP_TO_EDGE, Texture2D.WrapMode.CLAMP_TO_EDGE)
  tex.reset({ width: C.w, height: C.h, format: Texture2D.PixelFormat.RGBA8888 })
  tex.uploadData(canvas)

  const g = textQuad(used)
  const mesh = utils.MeshUtils.createMesh({
    positions: g.positions, normals: g.normals, uvs: g.uvs, indices: g.indices,
    minPos: new Vec3(-g.w / 2, -g.h / 2, 0), maxPos: new Vec3(g.w / 2, g.h / 2, 0),
  })
  const r: TextRes = { tex, mesh, mat: null, custom: false }
  initTextMat(r)
  // effect 还没读到也没关系：共享材质表读到 effect 后会自己换（meshes.ts loadRenderRes）
  void loadRenderRes()
  textRes_ = r
  return r
}

// ---------------------------------------------------------------- 一圈光墙

interface TextNode { node: Node; x: number; z: number; yaw: number }

export class LightWallView {
  readonly node: Node
  readonly texts: TextNode[] = []
  private owned: Mesh[] = []

  /** g：game/light-wall.ts 算好的一圈（世界坐标、原版左手系） */
  constructor(parent: Node, g: LightWallGeom) {
    const n = new Node('LightWall')
    n.setParent(parent)
    this.node = n
    // 墙：和 addBuiltMesh 一样摊平成世界坐标（z 取反、绕序翻转在 GeoBuilder 里做），按混合方式合成（这里全是半透明，一份）
    for (const bg of flattenModel({ name: 'LightWall', position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1], mesh: g.mesh, children: [] })) {
      const m = meshFromMerged(bg.geo)
      this.owned.push(m)
      const c = new Node('wall_' + bg.blend)
      c.setParent(n)
      const r = c.addComponent(MeshRenderer)
      r.mesh = m
      r.material = getMaterial(bg.blend)
      setShadowFlags(r, false, false)
    }
    // 字：每个一块面片（共用网格 / 材质），位置 = 字中心
    const tr = g.texts.length > 0 ? textRes() : null
    if (tr) {
      for (const p of g.texts) {
        const t = new Node('LightWallText')
        t.setParent(n)
        t.setPosition(p[0], p[1], -p[2])
        const r = t.addComponent(MeshRenderer)
        r.mesh = tr.mesh
        r.material = simpleTexMaterial(tr.tex)   // 换过画质的话是新的那个
        setShadowFlags(r, false, false)
        this.texts.push({ node: t, x: p[0], z: p[2], yaw: NaN })
      }
    }
  }

  /** 每帧：字绕竖轴转向镜头（镜头位置是原版坐标）；藏着的不算 */
  face(camX: number, camZ: number) {
    if (this.texts.length === 0 || !this.node.activeInHierarchy) return
    for (const t of this.texts) {
      const yaw = faceCameraYawDeg(t.x, t.z, camX, camZ)
      if (Math.abs(yaw - t.yaw) < 0.05) continue
      t.yaw = yaw
      Quat.fromAxisAngle(q, Vec3.UNIT_Y, yaw * D2R)
      t.node.setRotation(q)
    }
  }

  /** 删掉节点、释放墙的网格（字的贴图 / 面片 / 材质是共用的，留着给下一圈） */
  destroy() {
    this.node.destroy()
    for (const m of this.owned) m.destroy()
    this.owned = []
    this.texts.length = 0
  }
}
