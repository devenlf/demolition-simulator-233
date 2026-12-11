// 渲染层的网格与材质工具（Cocos 部分）：
//   - 材质：全部是不受光 + 顶点色（明暗按 light.ts 烘好），按（混合方式、有没有贴图、双面）缓存，整个游戏一共几个材质；
//     用自己的 effect（resources/effects/chailou-unlit：多一个夜班头灯），读不到就退回引擎的 builtin-unlit。
//   - 网格：合批结果（merge.ts 的 MergedGeo：Float32 位置 + RGBA8 顶点色 + 可选 uv + 16 位索引）建 Cocos 网格；
//     DynamicMeshSlot 是频繁重建的网格槽（格子墙分块、碎渣、特效），容量不够自动换大的。
// 坐标约定见 coords.ts：传进来的数据已经是 Cocos 坐标（z 已取反、绕序已翻）。
import { Color, EffectAsset, Material, Mesh, MeshRenderer, Node, Texture2D, Vec4, gfx, resources, utils } from 'cc'
import { BlendMode, LightRig, TEX_SCALE, lightRig, linToSrgb } from './light'
import type { MergedGeo } from './merge'

// ---------------------------------------------------------------- 资源（effect、贴图集）

export const RenderRes: { effect: EffectAsset | null; atlas: Texture2D | null; ready: Promise<void> | null } = { effect: null, atlas: null, ready: null }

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
      const [eff, atlas] = await Promise.all([
        loadRes<EffectAsset>('effects/chailou-unlit', EffectAsset),
        RenderRes.atlas ? Promise.resolve(RenderRes.atlas) : loadRes<Texture2D>('textures/synty_atlas/texture', Texture2D),
      ])
      RenderRes.effect = eff
      if (atlas) RenderRes.atlas = atlas
      // effect 读到之前用 builtin 建过的材质，换成自己的；贴图集晚到的补上
      for (const [, e] of mats_) {
        if (e.fixed) continue
        if (eff && !e.custom) initMaterial(e)
        else if (e.tex && RenderRes.atlas) e.mat.setProperty('mainTexture', RenderRes.atlas)
      }
    })()
  }
  return RenderRes.ready
}

// ---------------------------------------------------------------- 材质

interface MatEntry { key: string; blend: BlendMode; tex: boolean; twoSided: boolean; mat: Material; custom: boolean; fixed?: boolean }
const mats_ = new Map<string, MatEntry>()

function initMaterial(e: MatEntry) {
  const custom = !!RenderRes.effect
  const m = e.mat
  const defines: Record<string, boolean> = { USE_VERTEX_COLOR: true, USE_TEXTURE: e.tex }
  if (custom) defines.USE_LAMP = true
  // 技术：0 不透明、1 半透明、2 叠加（自己的 effect 和 builtin-unlit 顺序一样）
  const technique = e.blend === 'opaque' ? 0 : e.blend === 'alpha' ? 1 : 2
  const states = e.twoSided && e.blend !== 'add' ? { rasterizerState: { cullMode: gfx.CullMode.NONE } } : undefined
  if (custom) m.initialize({ effectAsset: RenderRes.effect!, technique, defines, states })
  else m.initialize({ effectName: 'builtin-unlit', technique, defines, states })
  e.custom = custom
  if (e.tex && RenderRes.atlas) m.setProperty('mainTexture', RenderRes.atlas)
  applyRigTo(e, lightRig())
}

/**
 * 顶点色、不受光、带雾的共享材质。
 * blend：opaque / alpha（半透明，不写深度）/ add（叠加，双面）；tex：乘城市包贴图集；twoSided：不剔背面。
 */
export function getMaterial(blend: BlendMode, tex = false, twoSided = false): Material {
  const key = `${blend}|${tex ? 't' : ''}|${twoSided ? 'd' : ''}`
  let e = mats_.get(key)
  if (e) return e.mat
  e = { key, blend, tex, twoSided, mat: new Material(), custom: false }
  mats_.set(key, e)
  initMaterial(e)
  return e.mat
}

const v4 = new Vec4()
const col = new Color()

function applyRigTo(e: MatEntry, rig: LightRig) {
  if (e.fixed) return
  const m = e.mat
  // mainColor 是 sRGB 颜色（属性标了 linear，shader 里是线性值）：夜班整体压暗用
  col.set(Math.round(linToSrgb(rig.tint[0]) * 255), Math.round(linToSrgb(rig.tint[1]) * 255), Math.round(linToSrgb(rig.tint[2]) * 255), 255)
  m.setProperty('mainColor', col)
  if (e.tex) m.setProperty('colorScale', new Vec4(TEX_SCALE, TEX_SCALE, TEX_SCALE, 0) as any)
  if (e.custom) {
    const L = rig.lamp
    const cosO = Math.cos(L.outer * Math.PI / 360), cosI = Math.cos(L.inner * Math.PI / 360)
    m.setProperty('lampParams', v4.set(L.on ? L.intensity : 0, 1 / Math.max(1, L.range), cosO, cosI))
    m.setProperty('lampColor', v4.set(L.color[0], L.color[1], L.color[2], 1))
  }
}

/** 换光照（setNight）：所有共享材质的色调 / 头灯一起换 */
export function applyRig(rig: LightRig) {
  for (const [, e] of mats_) applyRigTo(e, rig)
}

/** 已建的材质数（性能面板） */
export function materialCount(): number { return mats_.size }

/** 纯色、不受光的材质（旧接口：Boot 的地面用；颜色按 sRGB 原样显示，不跟光照变） */
export function flatMaterial(r: number, g: number, b: number, a = 1): Material {
  const key = `flat|${r.toFixed(3)}|${g.toFixed(3)}|${b.toFixed(3)}|${a.toFixed(3)}`
  let e = mats_.get(key)
  if (e) return e.mat
  const m = new Material()
  m.initialize({ effectName: 'builtin-unlit', technique: a < 1 ? 1 : 0 })
  m.setProperty('mainColor', new Color(r * 255, g * 255, b * 255, a * 255))
  e = { key, blend: a < 1 ? 'alpha' : 'opaque', tex: false, twoSided: false, mat: m, custom: true, fixed: true }
  mats_.set(key, e)
  return m
}

/** 旧接口：顶点色材质 */
export function vertexColorMaterial(opts: { texture?: Texture2D; transparent?: boolean; doubleSided?: boolean } = {}): Material {
  return getMaterial(opts.transparent ? 'alpha' : 'opaque', !!opts.texture, !!opts.doubleSided)
}

// ---------------------------------------------------------------- 网格

const COLOR_ATTR = new gfx.Attribute(gfx.AttributeName.ATTR_COLOR, gfx.Format.RGBA8, true)

function dynGeo(g: MergedGeo): any {
  const geo: any = {
    positions: g.positions,
    indices16: g.indices,
    minPos: { x: g.min[0], y: g.min[1], z: g.min[2] },
    maxPos: { x: g.max[0], y: g.max[1], z: g.max[2] },
    customAttributes: [{ attr: COLOR_ATTR, values: g.colors }],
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

/** 建一个挂着网格的节点 */
export function meshNode(parent: Node, name: string, mesh: Mesh, mat: Material, cast = false): MeshRenderer {
  const n = new Node(name)
  n.setParent(parent)
  const r = n.addComponent(MeshRenderer)
  r.mesh = mesh
  r.material = mat
  r.shadowCastingMode = cast ? 1 : 0
  r.receiveShadow = 0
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

  constructor(parent: Node, name: string, mat: Material) {
    this.node = new Node(name)
    this.node.setParent(parent)
    this.renderer = this.node.addComponent(MeshRenderer)
    this.renderer.material = mat
    this.renderer.shadowCastingMode = 0
    this.renderer.receiveShadow = 0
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
