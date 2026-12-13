// 原版 DaySpecularHDR_QualityLow（KTX 1.1，ASTC 6x6，64² 立方体 7 级 mip）在本机 Chrome WebGL2 里解码成原始 RGBA（0–1 浮点，RGBM 还没解）。
// 用法：node tools/lookcal/envmap/decode.mjs --ktx <DaySpecularHDR_QualityLow.dds 的路径>   → .cache/fxcolor/envmap/raw.json（{ size, mips: [{ w, h, faces: [ [r,g,b,a, …] ×6 ] , faces8: 同上（RGBA8 帧缓冲读回 /255） }] }）
// 每面每级单独当 TEXTURE_2D 用 compressedTexImage2D 传，texelFetch 画到同尺寸帧缓冲（一个像素一个纹素），readPixels 读回。
// 读回的第 j 行 = 纹理数据第 j 行（KTX/GL 里内存里的第一行 = t=0）。
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import puppeteer from 'puppeteer-core'

const HERE = path.dirname(fileURLToPath(import.meta.url))
// 输出放 .cache（引擎资源解出来的数据不进仓库、不进包，只拿来拟合 look.ts 的环境反射参数）
const OUT = path.resolve(HERE, '../../../.cache/fxcolor/envmap')
fs.mkdirSync(OUT, { recursive: true })
// 原版环境图：UrhoXRuntime 引擎资源 UrhoXRes/Cube/Day/DaySpecularHDR_QualityLow.dds（文件名是 .dds，实际是 KTX 1.1；安卓工程打包产物 /
// mergeMarketDebugAssets 里有），用 --ktx 或环境变量 CHAILOU_ENV_KTX 给路径
const ai = process.argv.indexOf('--ktx')
const KTX = ai >= 0 ? process.argv[ai + 1] : process.env.CHAILOU_ENV_KTX
if (!KTX) throw new Error('要 --ktx <DaySpecularHDR_QualityLow.dds 路径>')
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'

// ---------------------------------------------------------------- KTX 1.1 解析 + 核对
const buf = fs.readFileSync(KTX)
const ID = [0xAB, 0x4B, 0x54, 0x58, 0x20, 0x31, 0x31, 0xBB, 0x0D, 0x0A, 0x1A, 0x0A]
if (!ID.every((v, i) => buf[i] === v)) throw new Error('不是 KTX 1.1')
const u32 = o => buf.readUInt32LE(o)
const hdr = {
  endianness: u32(12).toString(16), glType: u32(16), glTypeSize: u32(20), glFormat: u32(24),
  glInternalFormat: '0x' + u32(28).toString(16), glBaseInternalFormat: '0x' + u32(32).toString(16),
  pixelWidth: u32(36), pixelHeight: u32(40), pixelDepth: u32(44), numberOfArrayElements: u32(48),
  numberOfFaces: u32(52), numberOfMipmapLevels: u32(56), bytesOfKeyValueData: u32(60),
}
console.log('KTX 头', hdr)
if (u32(12) !== 0x04030201) throw new Error('字节序不对')
if (u32(28) !== 0x93B4) throw new Error('不是 ASTC 6x6')
const N = hdr.pixelWidth, FACES = hdr.numberOfFaces, LEVELS = hdr.numberOfMipmapLevels
let off = 64 + hdr.bytesOfKeyValueData
const levels = []
for (let m = 0; m < LEVELS; m++) {
  const w = Math.max(1, N >> m), h = Math.max(1, hdr.pixelHeight >> m)
  const imageSize = u32(off); off += 4
  const per = Math.ceil(w / 6) * Math.ceil(h / 6) * 16
  // KTX 1.1 规范：非数组立方体的 imageSize 是「单个面」的字节数；这里实际是 6 面总和（Urho 写法），两种都兼容
  let faceBytes
  if (imageSize === per * FACES) faceBytes = per
  else if (imageSize === per) faceBytes = per
  else throw new Error(`mip ${m}: imageSize ${imageSize}，按块算单面 ${per}`)
  const faces = []
  for (let f = 0; f < FACES; f++) {
    faces.push(buf.subarray(off, off + faceBytes).toString('base64'))
    off += faceBytes
    off += (4 - (faceBytes % 4)) % 4 // cubePadding
  }
  off += (4 - (off % 4)) % 4 // mipPadding
  console.log(`mip ${m}: ${w}x${h} imageSize=${imageSize}（= ${imageSize / per} × 单面 ${per}）`)
  levels.push({ w, h, faces })
}
if (off !== buf.length) throw new Error(`读完偏移 ${off} ≠ 文件长度 ${buf.length}`)
console.log(`文件长度 ${buf.length}，正好读完`)

// ---------------------------------------------------------------- 浏览器里解码
const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: 'new',
  args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--no-first-run', '--no-default-browser-check'],
})
try {
  const page = await browser.newPage()
  page.on('console', m => console.log('[page]', m.text()))
  await page.setContent('<!doctype html><canvas id=c width=64 height=64></canvas>')
  const res = await page.evaluate((levels) => {
    const gl = document.getElementById('c').getContext('webgl2', { antialias: false, premultipliedAlpha: false })
    if (!gl) return { error: '没有 WebGL2' }
    const info = {
      renderer: gl.getParameter(gl.RENDERER), vendor: gl.getParameter(gl.VENDOR),
      exts: gl.getSupportedExtensions(),
    }
    const dbg = gl.getExtension('WEBGL_debug_renderer_info')
    if (dbg) info.unmasked = gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL)
    const astc = gl.getExtension('WEBGL_compressed_texture_astc')
    if (!astc) return { error: '没有 WEBGL_compressed_texture_astc', info }
    info.astcProfiles = astc.getSupportedProfiles()
    const cbf = gl.getExtension('EXT_color_buffer_float')
    info.colorBufferFloat = !!cbf
    const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s }
    const prog = gl.createProgram()
    gl.attachShader(prog, sh(gl.VERTEX_SHADER, `#version 300 es
      void main() { vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2)); gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0); }`))
    gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, `#version 300 es
      precision highp float; uniform highp sampler2D t; out highp vec4 o;
      void main() { o = texelFetch(t, ivec2(gl_FragCoord.xy), 0); }`))
    gl.linkProgram(prog)
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return { error: gl.getProgramInfoLog(prog) }
    gl.useProgram(prog)
    gl.uniform1i(gl.getUniformLocation(prog, 't'), 0)
    gl.bindVertexArray(gl.createVertexArray())
    gl.disable(gl.BLEND); gl.disable(gl.DITHER); gl.disable(gl.DEPTH_TEST)
    const b64 = s => { const bin = atob(s); const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return u }
    const target = (w, h, fl) => {
      const tex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, tex)
      if (fl) gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA32F, w, h)
      else gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, w, h)
      const fb = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, fb)
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0)
      const st = gl.checkFramebufferStatus(gl.FRAMEBUFFER)
      return { fb, ok: st === gl.FRAMEBUFFER_COMPLETE, tex }
    }
    const out = []
    for (const L of levels) {
      const lv = { w: L.w, h: L.h, faces: [], faces8: [] }
      for (const fs of L.faces) {
        const src = gl.createTexture()
        gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, src)
        gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1)
        gl.compressedTexImage2D(gl.TEXTURE_2D, 0, astc.COMPRESSED_RGBA_ASTC_6x6_KHR, L.w, L.h, 0, b64(fs))
        let e = gl.getError(); if (e) return { error: 'compressedTexImage2D 出错 ' + e, info }
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST)
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST)
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAX_LEVEL, 0)
        for (const fl of cbf ? [true, false] : [false]) {
          const T = target(L.w, L.h, fl)
          if (!T.ok) { if (fl) { info.floatFbFail = true; continue } return { error: 'FBO 不完整', info } }
          gl.bindTexture(gl.TEXTURE_2D, src)
          gl.viewport(0, 0, L.w, L.h)
          gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT)
          gl.drawArrays(gl.TRIANGLES, 0, 3)
          let arr
          if (fl) { const px = new Float32Array(L.w * L.h * 4); gl.readPixels(0, 0, L.w, L.h, gl.RGBA, gl.FLOAT, px); arr = Array.from(px) }
          else { const px = new Uint8Array(L.w * L.h * 4); gl.readPixels(0, 0, L.w, L.h, gl.RGBA, gl.UNSIGNED_BYTE, px); arr = Array.from(px, v => v / 255) }
          e = gl.getError(); if (e) return { error: 'readPixels 出错 ' + e + (fl ? '（浮点）' : ''), info }
          ;(fl ? lv.faces : lv.faces8).push(arr)
          gl.deleteFramebuffer(T.fb); gl.deleteTexture(T.tex)
        }
        gl.deleteTexture(src)
      }
      if (!lv.faces.length) lv.faces = lv.faces8
      out.push(lv)
    }
    return { info, mips: out }
  }, levels)
  if (res.error) { console.log('失败：', res.error, JSON.stringify(res.info || {}, null, 1)); process.exitCode = 1 }
  else {
    const { info } = res
    console.log('GPU', info.renderer, '|', info.unmasked, '| ASTC', info.astcProfiles, '| 浮点帧缓冲', info.colorBufferFloat, info.floatFbFail ? '（不完整，退回 RGBA8）' : '')
    // 浮点 vs RGBA8 读回差多少
    let maxd = 0
    for (const lv of res.mips) for (let f = 0; f < 6; f++) { const a = lv.faces[f], b = lv.faces8[f]; for (let i = 0; i < a.length; i++) maxd = Math.max(maxd, Math.abs(a[i] - b[i])) }
    console.log('浮点 / RGBA8 读回最大差', maxd.toFixed(5), '（≤ 1/510 ≈ 0.00196 就说明只是 8 位量化）')
    fs.writeFileSync(path.join(OUT, 'raw.json'), JSON.stringify({ src: KTX, header: hdr, gpu: info.unmasked || info.renderer, astcProfiles: info.astcProfiles, size: N, mips: res.mips }))
    console.log('写了', path.join(OUT, 'raw.json'))
  }
} finally {
  await browser.close()
}
