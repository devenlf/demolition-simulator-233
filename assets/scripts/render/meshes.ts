// 渲染层的网格与材质工具（Cocos 部分）：
//   - 材质：全部用自己的 effect（resources/effects/chailou.effect），按（混合方式、有没有贴图、双面）缓存，整个游戏一共几个材质；
//     画质决定 define：三档都是 CHAILOU_LIT=1（逐像素 PBR；低画质只关阴影，同原版）；CHAILOU_LIT=0 是以前低画质的逐顶点简化版，留着不用。
//     换画质 / 换昼夜只改 define 和参数（look.ts），不重建网格。effect 读到之前先用 builtin-unlit 顶着（只有加载页那一下）。
//   - 网格：合批结果（merge.ts 的 MergedGeo：Float32 位置 + RGBA8 底色 / 法线 / 材质 + 可选 uv + 16 位索引）建 Cocos 网格；
//     DynamicMeshSlot 是频繁重建的网格槽（格子墙分块、碎渣、特效），容量不够自动换大的。
// 坐标约定见 coords.ts：传进来的数据已经是 Cocos 坐标（z 已取反、绕序已翻）。
import { Color, EffectAsset, Material, Mesh, MeshRenderer, Node, Texture2D, Vec4, gfx, resources, utils } from 'cc'
import type { BlendMode } from './light'
import type { MergedGeo } from './merge'
import type { GlowChannel } from '../game/art/mat-spec'
import { GLOW, Look, LOOK_DAY, lookUniforms } from './look'

// ---------------------------------------------------------------- 资源（effect、贴图集）

export const RenderRes: { effect: EffectAsset | null; post: EffectAsset | null; atlas: Texture2D | null; ready: Promise<void> | null } =
  { effect: null, post: null, atlas: null, ready: null }

export function loadRes<T>(path: string, type: any): Promise<T | null> {
  return new Promise(res => resources.load(path, type, (err: any, a: any) => {
    if (err) console.warn('[render] 读不到 ' + path, err?.message || err)
    res(err ? null : a)
  }))
}

/** 读 effect 和贴图集（只读一次；World.preload 会等它） */
export function loadRenderRes(): Promise<void> {
  if (!RenderRes.ready) {
    RenderRes.ready = (async () => {
      const [eff, post, atlas] = await Promise.all([
        loadRes<EffectAsset>('effects/chailou', EffectAsset),
        loadRes<EffectAsset>('effects/chailou-post', EffectAsset),
        RenderRes.atlas ? Promise.resolve(RenderRes.atlas) : loadRes<Texture2D>('textures/synty_atlas/texture', Texture2D),
      ])
      RenderRes.effect = eff
      RenderRes.post = post
      if (atlas) RenderRes.atlas = atlas
      // effect 读到之前用 builtin 建过的材质，换成自己的（已经挂上的 MeshRenderer 由 readyHooks 里的 World 刷新）；贴图集晚到的补上
      for (const [, e] of mats_) {
        if (eff && !e.custom) rebuildEntry(e)
        else if (e.tex && RenderRes.atlas) e.mat.setProperty('mainTexture', RenderRes.atlas)
      }
      for (const f of readyHooks_) f()
    })()
  }
  return RenderRes.ready
}

const readyHooks_: (() => void)[] = []
/** effect 读到以后（字的材质、后处理用） */
export function onRenderResReady(f: () => void) { readyHooks_.push(f) }

// ---------------------------------------------------------------- 画质 / 光照状态（所有共享材质一起换）

export interface RenderMode {
  /** 逐像素 PBR（三档都是）；false = 旧的低画质逐顶点简化版（留着不用） */
  lit: boolean
  /** 阴影画多远（米，视深；0 = 不开阴影）：shader 里从 × 0.8 开始淡出（原版 CSM Fade Start 0.8） */
  shadowDistance: number
}

/** 原版 CSM Fade Start（Urho Light.shadowCascade fadeStart 默认 0.8） */
export const SHADOW_FADE_START = 0.8

let mode_: RenderMode = { lit: false, shadowDistance: 0 }
let look_: Look = LOOK_DAY

export function renderMode(): RenderMode { return mode_ }
export function currentLook(): Look { return look_ }

// ---------------------------------------------------------------- 材质

/**
 * 材质的发光件变体（port/glowbloom，chailou.effect 技术 3 / 4，多一个 chailou-glow 相位的 pass，render/post.ts 只在画面里有发光件的帧画）：
 *   'vm'    手持模型（挂镜头）的不透明零件：发光件 pass 里只占深度、记亮度（GLOW.weaponMetal 打开时金属高光也按阈值进光晕）；
 *   'bloom' 够亮的半透明 Mat.Glow（look.ts matGlowBloom）：发光件 pass 里按透明度盖在估的背景上算亮部。
 * 带自发光通道（glow）的材质自动是发光件（技术 3）。
 */
export type GlowVariant = 'vm' | 'bloom'

interface MatEntry {
  key: string; blend: BlendMode; tex: boolean; twoSided: boolean; simple: boolean; mat: Material; custom: boolean; lit: boolean; texture?: Texture2D
  /** 自发光通道（爬塔武器 glow 槽）：这个材质的 emisColor = 通道 rgb × mult，emis 是上次推进去的值 */
  glow?: GlowChannel; emis?: [number, number, number]
  variant?: GlowVariant
}
const mats_ = new Map<string, MatEntry>()
const glowMats_ = new Map<GlowChannel, MatEntry>()
/** 校色工具（setRenderDebug）：'raw' 叠加材质换成「线性 HDR 直接相加」；'refl' 受光材质输出反射方向（× 0.5 + 0.5） */
let debug_: 'off' | 'raw' | 'refl' = 'off'
/** 重建过的材质：旧 → 新（Material 初始化以后不能再改 define，换画质 / effect 晚到时整个换一个新的；refreshRenderers 把渲染器换过去） */
const replaced_ = new Map<Material, Material>()

function rebuildEntry(e: MatEntry) {
  const old = e.mat
  e.mat = new Material()
  initMaterial(e)
  replaced_.set(old, e.mat)
}

function initMaterial(e: MatEntry) {
  const custom = !!RenderRes.effect
  const m = e.mat
  // 技术：0 不透明、1 半透明、2 叠加、3 不透明 + 发光件 pass、4 半透明 + 发光件 pass
  const glowPass = !!e.glow || !!e.variant
  const technique = e.blend === 'opaque' ? (glowPass ? 3 : 0) : e.blend === 'alpha' ? (glowPass ? 4 : 1) : 2
  let states: any = e.twoSided && e.blend !== 'add' ? { rasterizerState: { cullMode: gfx.CullMode.NONE } } : undefined
  if (custom) {
    const defines: Record<string, boolean> = { CHAILOU_LIT: mode_.lit, USE_TEXTURE: e.tex || e.simple, CHAILOU_SIMPLE: e.simple }
    if (glowPass) defines.CHAILOU_GLOW_SRC = !!e.glow || e.variant === 'bloom' || (e.variant === 'vm' && GLOW.weaponMetal)
    if (debug_ === 'refl' && !e.simple) defines.CHAILOU_DEBUG_REFL = true
    if (e.blend === 'add' && debug_ === 'raw') {
      // 校色工具：叠加按线性 HDR × 0.75 / 8 直接相加（ONE / ONE），算原版公式的逐像素参照（tools/lookcal/addref.mjs）
      defines.CHAILOU_ADD_RAW = true
      const B = gfx.BlendFactor
      states = { blendState: { targets: [{ blend: true, blendSrc: B.ONE, blendDst: B.ONE, blendSrcAlpha: B.ZERO, blendDstAlpha: B.ONE }] } }
    }
    m.initialize({ effectAsset: RenderRes.effect!, technique, defines, states })
  } else {
    // effect 还没读到（只有启动那一下）：先用引擎的不受光材质顶着，网格的顶点格式它不认，画出来是白的
    m.initialize({ effectName: 'builtin-unlit', technique: technique === 3 ? 0 : technique === 4 ? 1 : Math.min(technique, 1), defines: { USE_TEXTURE: e.tex || e.simple }, states })
  }
  e.custom = custom
  e.lit = mode_.lit
  if ((e.tex || e.simple) && RenderRes.atlas && !e.simple) m.setProperty('mainTexture', RenderRes.atlas)
  applyLookTo(e)
}

/**
 * 共享材质（顶点格式见 light.ts）。
 * blend：opaque / alpha（半透明，不写深度）/ add（叠加，双面）；tex：乘城市包贴图集；twoSided：不剔背面。
 * glow：自发光通道（game/art/mat-spec opaqueGlow 的段）：每路一个自己的材质，emisColor uniform = 通道 rgb × mult（syncGlow 每帧推）；也是发光件。
 * variant：发光件变体（见 GlowVariant；只对不透明 'vm' / 半透明 'bloom' 有意义）。
 */
export function getMaterial(blend: BlendMode, tex = false, twoSided = false, glow?: GlowChannel, variant?: GlowVariant): Material {
  if (variant === 'vm' && (blend !== 'opaque' || glow)) variant = undefined
  if (variant === 'bloom' && blend !== 'alpha') variant = undefined
  const key = `${blend}|${tex ? 't' : ''}|${twoSided ? 'd' : ''}${glow ? '|g:' + glow.key : ''}${variant ? '|' + variant : ''}`
  let e = mats_.get(key)
  if (e) return e.mat
  e = { key, blend, tex, twoSided, simple: false, mat: new Material(), custom: false, lit: false, glow, variant }
  mats_.set(key, e)
  if (glow) glowMats_.set(glow, e)
  initMaterial(e)
  return e.mat
}

/** 自发光通道这一帧的颜色推进它的材质（ModelView.update 每帧调；没变不动，一帧一次 uniform 上传） */
export function syncGlow(ch: GlowChannel) {
  const e = glowMats_.get(ch)
  if (!e || !e.custom) return
  const r = ch.rgb[0] * ch.mult, g = ch.rgb[1] * ch.mult, b = ch.rgb[2] * ch.mult
  const o = e.emis
  if (o && o[0] === r && o[1] === g && o[2] === b) return
  e.mat.setProperty('emisColor', v4.set(r, g, b, 0))
  e.emis = [r, g, b]
}

/**
 * 校色工具（World.fxDebug；游戏里不用）：'raw' 叠加材质换成线性 HDR 直接相加（算原版公式的逐像素参照）、'refl' 受光材质输出世界反射方向
 * （高 / 中画质；拿来按原版环境图推算金属面的颜色）、'off' 复原。换了返回 true，调用方接着 refreshRenderers
 */
export function setRenderDebug(mode: 'off' | 'raw' | 'refl'): boolean {
  if (debug_ === mode) return false
  debug_ = mode
  for (const [, e] of mats_) if (e.custom) rebuildEntry(e)
  return true
}

/** 手持模型的金属高光进不进光晕（GLOW.weaponMetal，校色 / 给用户看对比用）：换了重编 'vm' 材质，返回 true 时调用方接着 refreshRenderers */
export function setGlowWeaponMetal(on: boolean): boolean {
  if (GLOW.weaponMetal === on) return false
  GLOW.weaponMetal = on
  for (const [, e] of mats_) if (e.custom && e.variant === 'vm') rebuildEntry(e)
  return true
}

const simple_ = new WeakMap<Texture2D, MatEntry>()
/** 只有位置 + 贴图坐标的面片材质（拆除区光墙的字）：mainColor × 贴图，不受光；半透明。换画质后返回新的那个 */
export function simpleTexMaterial(tex: Texture2D): Material {
  let e = simple_.get(tex)
  if (e) return e.mat
  e = { key: 'simple|' + mats_.size, blend: 'alpha', tex: false, twoSided: false, simple: true, mat: new Material(), custom: false, lit: false, texture: tex }
  mats_.set(e.key, e)
  simple_.set(tex, e)
  initMaterial(e)
  return e.mat
}

const v4 = new Vec4()

function applyLookTo(e: MatEntry) {
  if (!e.custom) return
  const m = e.mat
  const u = lookUniforms(look_)
  for (const k in u) {
    const a = u[k]
    m.setProperty(k, v4.set(a[0], a[1], a[2], a[3]))
  }
  if (e.simple && e.texture) m.setProperty('mainTexture', e.texture)
  const sd = mode_.shadowDistance
  m.setProperty('shadowFade', sd > 0 ? v4.set(sd * SHADOW_FADE_START, 1 / Math.max(1e-3, sd * (1 - SHADOW_FADE_START)), 0, 0) : v4.set(1e6, 0, 0, 0))
  if (e.glow) {
    const c = e.glow
    e.emis = [c.rgb[0] * c.mult, c.rgb[1] * c.mult, c.rgb[2] * c.mult]
    m.setProperty('emisColor', v4.set(e.emis[0], e.emis[1], e.emis[2], 0))
  }
}

/**
 * 换画质（低 ↔ 高 / 中）：所有共享材质换 define 重编；同一画质只改参数。返回变没变。
 * 重编会换掉材质里的 pass，已经挂着这个材质的 MeshRenderer 不会自己知道：调用方要接着 refreshRenderers(场景根)。
 */
export function setRenderMode(lit: boolean, shadowDistance = 0): boolean {
  const changed = mode_.lit !== lit
  const fadeChanged = mode_.shadowDistance !== shadowDistance
  mode_ = { lit, shadowDistance }
  if (!changed) {
    if (fadeChanged) for (const [, e] of mats_) applyLookTo(e)
    return false
  }
  for (const [, e] of mats_) if (e.custom) rebuildEntry(e)
  return true
}

/** 共享材质换成新的以后，把场景里还挂着旧材质的 MeshRenderer 换过去（之后释放旧材质） */
export function refreshRenderers(root: Node | null) {
  if (!replaced_.size) return
  if (root) {
    for (const r of root.getComponentsInChildren(MeshRenderer)) {
      const n = r.sharedMaterials.length
      for (let i = 0; i < n; i++) {
        const m = r.sharedMaterials[i]
        const nm = m ? replaced_.get(m) : undefined
        if (nm) r.setSharedMaterial(nm, i)
      }
    }
  }
  for (const [old] of replaced_) old.destroy()
  replaced_.clear()
}

/** 换光照（白天 / 夜班 / 预览调参）：所有共享材质的参数一起换 */
export function applyLook(l: Look) {
  look_ = l
  for (const [, e] of mats_) applyLookTo(e)
}

/** 已建的材质数（性能面板） */
export function materialCount(): number { return mats_.size }

/** 旧接口：纯色材质（Boot 的垫底地面以前用）——现在走共享受光材质 + 网格顶点色，见 World.addGround */
export function flatMaterial(_r: number, _g: number, _b: number, a = 1): Material {
  return getMaterial(a < 1 ? 'alpha' : 'opaque')
}

/** 旧接口：顶点色材质 */
export function vertexColorMaterial(opts: { texture?: Texture2D; transparent?: boolean; doubleSided?: boolean } = {}): Material {
  return getMaterial(opts.transparent ? 'alpha' : 'opaque', !!opts.texture, !!opts.doubleSided)
}

void Color

// ---------------------------------------------------------------- 网格

const ATTR_COLOR = new gfx.Attribute(gfx.AttributeName.ATTR_COLOR, gfx.Format.RGBA8, true)
const ATTR_NORMAL = new gfx.Attribute(gfx.AttributeName.ATTR_NORMAL, gfx.Format.RGBA8, true)
const ATTR_MAT = new gfx.Attribute('a_mat', gfx.Format.RGBA8, true)

function dynGeo(g: MergedGeo): any {
  const geo: any = {
    positions: g.positions,
    indices16: g.indices,
    minPos: { x: g.min[0], y: g.min[1], z: g.min[2] },
    maxPos: { x: g.max[0], y: g.max[1], z: g.max[2] },
    customAttributes: [
      { attr: ATTR_NORMAL, values: g.normals },
      { attr: ATTR_COLOR, values: g.colors },
      { attr: ATTR_MAT, values: g.mats },
    ],
  }
  if (g.uvs) geo.uvs = g.uvs
  return geo
}

/** 合批结果 → 一次建好的 Cocos 网格（容量正好） */
export function meshFromMerged(g: MergedGeo): Mesh {
  const nv = g.positions.length / 3
  return utils.MeshUtils.createDynamicMesh(0, dynGeo(g), undefined, {
    maxSubMeshes: 1, maxSubMeshVertices: Math.max(4, nv), maxSubMeshIndices: Math.max(6, g.indices.length),
  })
}

/** 投影 / 收影（原版：墙块、塌落块、炸药、道具、箱子投影；手持模型、碎渣、特效不投影） */
export function setShadowFlags(r: MeshRenderer, cast: boolean, receive = true) {
  r.shadowCastingMode = cast ? 1 : 0
  r.receiveShadow = receive ? 1 : 0
}

/** 建一个挂着网格的节点 */
export function meshNode(parent: Node, name: string, mesh: Mesh, mat: Material, cast = false, receive = true): MeshRenderer {
  const n = new Node(name)
  n.setParent(parent)
  const r = n.addComponent(MeshRenderer)
  r.mesh = mesh
  r.material = mat
  setShadowFlags(r, cast, receive)
  return r
}

/** 频繁重建的网格槽（格子墙分块、碎渣批次、特效）：容量按 1.5 倍往上留，少换几次 */
export class DynamicMeshSlot {
  readonly node: Node
  readonly renderer: MeshRenderer
  private mesh: Mesh | null = null
  private capV = 0
  private capI = 0
  private hasUv = false
  /** 这一槽现在的顶点数 / 三角形数（统计用） */
  verts = 0
  tris = 0

  constructor(parent: Node, name: string, mat: Material, cast = false, receive = true) {
    this.node = new Node(name)
    this.node.setParent(parent)
    this.renderer = this.node.addComponent(MeshRenderer)
    this.renderer.material = mat
    setShadowFlags(this.renderer, cast, receive)
  }

  set(g: MergedGeo | null) {
    if (!g || g.indices.length === 0) {
      this.renderer.enabled = false
      this.verts = this.tris = 0
      return
    }
    this.renderer.enabled = true
    const nv = g.positions.length / 3
    const uv = !!g.uvs
    this.verts = nv
    this.tris = g.indices.length / 3
    if (!this.mesh || nv > this.capV || g.indices.length > this.capI || uv !== this.hasUv) {
      this.capV = Math.min(65535, Math.max(64, Math.ceil(nv * 1.5)))
      this.capI = Math.max(96, Math.ceil(g.indices.length * 1.5))
      this.hasUv = uv
      const old = this.mesh
      this.mesh = utils.MeshUtils.createDynamicMesh(0, dynGeo(g), undefined, {
        maxSubMeshes: 1, maxSubMeshVertices: this.capV, maxSubMeshIndices: this.capI,
      })
      this.renderer.mesh = this.mesh
      old?.destroy()
    } else {
      this.mesh.updateSubMesh(0, dynGeo(g))
      this.renderer.onGeometryChanged()
    }
  }

  destroy() {
    this.mesh?.destroy()
    this.mesh = null
    this.node.destroy()
  }
}
