// 测试辅助：把 JS 值写成 Lua 字面量（对拍时把同一组输入喂给原版）
/** @param {any} v */
export function toLua(v) {
  if (v === null || v === undefined) return 'nil'
  if (typeof v === 'boolean') return String(v)
  if (typeof v === 'number') {
    if (!isFinite(v)) return '0'
    return Number.isInteger(v) ? String(v) : v.toPrecision(17)
  }
  if (typeof v === 'string') return JSON.stringify(v).replace(/\\u([0-9a-f]{4})/gi, (_, h) => `\\u{${h}}`)
  if (Array.isArray(v)) return '{' + v.map(toLua).join(',') + '}'
  return '{' + Object.entries(v).filter(([, x]) => x !== undefined).map(([k, x]) => `[${JSON.stringify(k)}]=${toLua(x)}`).join(',') + '}'
}

/** 把对象里的数字按 1e-9 相对误差比（浮点在两边算法一样时通常逐位相等，这里只防 pow 末位差） */
export function close(a, b, path = '') {
  if (typeof a === 'number' && typeof b === 'number') {
    if (a === b) return
    const d = Math.abs(a - b) / Math.max(1, Math.abs(a), Math.abs(b))
    if (d > 1e-9) throw new Error(`${path}: ${a} != ${b}`)
    return
  }
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) throw new Error(`${path}: 长度 ${a.length} != ${b.length}`)
    a.forEach((x, i) => close(x, b[i], `${path}[${i}]`))
    return
  }
  if (a && b && typeof a === 'object' && typeof b === 'object') {
    const ka = Object.keys(a).filter(k => a[k] !== undefined && a[k] !== null).sort()
    const kb = Object.keys(b).filter(k => b[k] !== undefined && b[k] !== null).sort()
    if (ka.join() !== kb.join()) throw new Error(`${path}: 键 ${ka} != ${kb}`)
    for (const k of ka) close(a[k], b[k], `${path}.${k}`)
    return
  }
  if (a !== b) throw new Error(`${path}: ${JSON.stringify(a)} != ${JSON.stringify(b)}`)
}
