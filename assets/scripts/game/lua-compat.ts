// 照搬 Lua 语义用的小工具（楼 / 地块这几个模块共用）：取模、整除、导出数据里的空表、UTF-8 字节长度、32 位整数哈希。
// 原版是 Lua 5.4：% 和 // 都是向下取整（结果符号跟除数），和 JS 的 % 不一样；整数乘法按 64 位回绕，JS 要用 Math.imul 取低 32 位。

/** Lua 的 a % b（浮点、整数都一样：结果符号跟除数；和 C 的 fmod 再修正一致） */
export function luaMod(a: number, b: number): number {
  let m = a % b
  if (m !== 0 && (m < 0) !== (b < 0)) m += b
  return m
}

/** Lua 的 a // b（向下取整的除法） */
export function luaIdiv(a: number, b: number): number {
  return Math.floor(a / b)
}

/** Lua 的 math.rad / math.deg（乘的是预先算好的系数，和先乘后除的舍入不一样） */
const RAD = Math.PI / 180.0, DEG = 180.0 / Math.PI
export function rad(d: number): number { return d * RAD }
export function deg(r: number): number { return r * DEG }

/** 导出的关卡表里，Lua 的空表 {} 导成了 JSON 对象 {}：当数组用之前先规整 */
export function arr<T = any>(v: any): T[] {
  return Array.isArray(v) ? v : []
}

/** Lua 的 #s（UTF-8 字节数） */
export function utf8Len(s: string): number {
  let n = 0
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i)
    if (c < 0x80) n += 1
    else if (c < 0x800) n += 2
    else if (c >= 0xd800 && c <= 0xdbff) { n += 4; i++ }   // 代理对 = 一个 4 字节字符
    else n += 3
  }
  return n
}

/**
 * 原版 LevelSite / Wall 的 hashInt：
 *   n = (n * 2654435761) & 0xffffffff; n = n ~ (n >> 15); n = (n * 2246822519) & 0xffffffff; return (n ~ (n >> 13)) & 0x7fffffff
 * Lua 64 位整数乘法只取低 32 位，所以 Math.imul 结果相同
 */
export function hashInt(n: number): number {
  let h = Math.imul(n | 0, 2654435761 | 0) >>> 0
  h = (h ^ (h >>> 15)) >>> 0
  h = Math.imul(h, 2246822519 | 0) >>> 0
  return (h ^ (h >>> 13)) & 0x7fffffff
}

/** Lua 的 tostring(数字)（近似：整数不带小数点；导出数据分不出 8 和 8.0，见 PLAN 第 6 节说明） */
export function luaNumStr(v: any): string {
  if (v === undefined || v === null) return 'nil'
  if (typeof v === 'boolean') return v ? 'true' : 'false'
  if (typeof v !== 'number') return String(v)
  if (Number.isInteger(v)) return String(v)
  // Lua 浮点用 %.14g
  let s = v.toPrecision(14)
  if (s.includes('e')) {
    const [m, e] = s.split('e')
    let mm = m.includes('.') ? m.replace(/0+$/, '').replace(/\.$/, '') : m
    const ev = parseInt(e, 10)
    return mm + 'e' + (ev < 0 ? '-' : '+') + String(Math.abs(ev)).padStart(2, '0')
  }
  if (s.includes('.')) s = s.replace(/0+$/, '').replace(/\.$/, '')
  return s
}

/**
 * Lua 5.4 / 5.5 table.sort 的同款排序（ltablib.c auxsort：三点取中 + 分区，不稳定），原地排 a。
 * 原版用 table.sort 排「同值先后不定」的表时（爬塔 District.WakePlot 主楼按格数），用它才能和原版排出同样的先后。
 * 原版只在分区严重失衡（区间 > 128 且一边不到 1/128）时才随机选轴，这里不做（这种表用不到）。
 * @param lt 严格小于（原版 sort 的比较函数）
 */
export function luaSort<T>(a: T[], lt: (x: T, y: T) => boolean): void {
  const g = (i: number) => a[i - 1]
  const s = (i: number, v: T) => { a[i - 1] = v }
  const swap = (i: number, j: number) => { const t = a[i - 1]; a[i - 1] = a[j - 1]; a[j - 1] = t }
  const aux = (lo: number, up: number): void => {
    while (lo < up) {
      if (lt(g(up), g(lo))) swap(lo, up)
      if (up - lo === 1) break
      let p = Math.floor((lo + up) / 2)
      if (lt(g(p), g(lo))) swap(p, lo)
      else if (lt(g(up), g(p))) swap(p, up)
      if (up - lo === 2) break
      const P = g(p)
      s(p, g(up - 1)); s(up - 1, P)
      let i = lo, j = up - 1
      for (;;) {
        while (lt(g(++i), P)) { if (i === up - 1) throw new Error('invalid order function for sorting') }
        while (lt(P, g(--j))) { if (j < i) throw new Error('invalid order function for sorting') }
        if (j < i) { s(up - 1, g(i)); s(i, P); p = i; break }
        swap(i, j)
      }
      if (p - lo < up - p) { aux(lo, p - 1); lo = p + 1 } else { aux(p + 1, up); up = p - 1 }
    }
  }
  if (a.length > 1) aux(1, a.length)
}
