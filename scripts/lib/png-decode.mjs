/** ChemViz · CDP 验证用的公共图片工具（PNG 编解码 + 像素统计），headless Chrome 截图后自行分析 */
import zlib from 'node:zlib'

/* ---------------- PNG 编解码（只处理 8bit、非隔行） ---------------- */
const crcTable = (() => {
  const t = new Int32Array(256)
  for (let n = 0; n < 256; n += 1) {
    let c = n
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    t[n] = c
  }
  return t
})()
const crc32 = (buf) => {
  let c = -1
  for (let i = 0; i < buf.length; i += 1) c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8)
  return (c ^ -1) >>> 0
}
function chunk(type, data) {
  const len = Buffer.alloc(4)
  len.writeUInt32BE(data.length)
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data])
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(body))
  return Buffer.concat([len, body, crc])
}
export function encodePng(width, height, rgba) {
  const raw = Buffer.alloc(height * (width * 4 + 1))
  for (let y = 0; y < height; y += 1) {
    raw[y * (width * 4 + 1)] = 0
    rgba.copy(raw, y * (width * 4 + 1) + 1, y * width * 4, (y + 1) * width * 4)
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(width, 0)
  ihdr.writeUInt32BE(height, 4)
  ihdr[8] = 8
  ihdr[9] = 6
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw, { level: 6 })),
    chunk('IEND', Buffer.alloc(0)),
  ])
}
export function decodePng(buf) {
  let p = 8
  let width = 0
  let height = 0
  let colorType = 6
  const idat = []
  while (p < buf.length) {
    const len = buf.readUInt32BE(p)
    p += 4
    const type = buf.toString('ascii', p, p + 4)
    p += 4
    const data = buf.subarray(p, p + len)
    p += len + 4
    if (type === 'IHDR') {
      width = data.readUInt32BE(0)
      height = data.readUInt32BE(4)
      colorType = data[9]
    } else if (type === 'IDAT') idat.push(Buffer.from(data))
  }
  const bpp = colorType === 6 ? 4 : 3
  const src = zlib.inflateSync(Buffer.concat(idat))
  const stride = width * bpp
  const out = Buffer.alloc(width * height * 4)
  let prev = Buffer.alloc(stride)
  for (let y = 0; y < height; y += 1) {
    const filter = src[y * (stride + 1)]
    const line = Buffer.from(src.subarray(y * (stride + 1) + 1, y * (stride + 1) + 1 + stride))
    for (let x = 0; x < stride; x += 1) {
      const a = x >= bpp ? line[x - bpp] : 0
      const b = prev[x]
      const c = x >= bpp ? prev[x - bpp] : 0
      let v = line[x]
      if (filter === 1) v = (v + a) & 0xff
      else if (filter === 2) v = (v + b) & 0xff
      else if (filter === 3) v = (v + ((a + b) >> 1)) & 0xff
      else if (filter === 4) {
        const pp = a + b - c
        const pa = Math.abs(pp - a)
        const pb = Math.abs(pp - b)
        const pc = Math.abs(pp - c)
        v = (v + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c)) & 0xff
      }
      line[x] = v
    }
    for (let x = 0; x < width; x += 1) {
      const o = (y * width + x) * 4
      out[o] = line[x * bpp]
      out[o + 1] = line[x * bpp + 1]
      out[o + 2] = line[x * bpp + 2]
      out[o + 3] = 255
    }
    prev = line
  }
  return { width, height, rgba: out }
}

/* ---------------- 画布像素指标 ---------------- */
const FAMILY = ['红', '橙', '黄', '绿', '青', '蓝', '紫', '白', '灰']
export function familyOf(r, g, b) {
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const l = (max + min) / 2
  if (max - min < 28) return l > 190 ? '白' : l > 70 ? '灰' : null
  const d = max - min
  let h
  if (max === r) h = ((g - b) / d) % 6
  else if (max === g) h = (b - r) / d + 2
  else h = (r - g) / d + 4
  h = (h * 60 + 360) % 360
  if (h < 15 || h >= 345) return '红'
  if (h < 45) return '橙'
  if (h < 70) return '黄'
  if (h < 160) return '绿'
  if (h < 200) return '青'
  if (h < 260) return '蓝'
  return '紫'
}
export const familyOfHex = (h) => {
  const [r, g, b] = [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)]
  return familyOf(r, g, b)
}

/**
 * 画布矩形内的亮像素（球与棍会被打亮，背景 #070d18 与地面 #0a1220 排除在外）统计：
 * 占比、包围盒、重心、各色系像素数。包围盒用来核对「靠近 / 飞散 / 分离」的画面张合。
 */
export function canvasStats(img, rect) {
  const x0 = Math.max(0, Math.round(rect.x))
  const y0 = Math.max(0, Math.round(rect.y))
  const x1 = Math.min(img.width, Math.round(rect.x + rect.w))
  const y1 = Math.min(img.height, Math.round(rect.y + rect.h))
  const fam = Object.fromEntries(FAMILY.map((k) => [k, 0]))
  let drawn = 0
  let minX = Infinity
  let maxX = -Infinity
  let minY = Infinity
  let maxY = -Infinity
  let sumX = 0
  let sumY = 0
  for (let y = y0; y < y1; y += 1) {
    for (let x = x0; x < x1; x += 1) {
      const o = (y * img.width + x) * 4
      const r = img.rgba[o]
      const g = img.rgba[o + 1]
      const b = img.rgba[o + 2]
      // 背景与地面都是深蓝黑，亮度阈值以上的才算「画了东西」
      if (r < 30 && g < 36 && b < 56) continue
      drawn += 1
      if (x < minX) minX = x
      if (x > maxX) maxX = x
      if (y < minY) minY = y
      if (y > maxY) maxY = y
      sumX += x
      sumY += y
      const f = familyOf(r, g, b)
      if (f) fam[f] += 1
    }
  }
  const total = (x1 - x0) * (y1 - y0)
  return {
    coverage: drawn / total,
    box: drawn ? { x0: minX, x1: maxX, y0: minY, y1: maxY, w: maxX - minX + 1, h: maxY - minY + 1 } : null,
    centroid: drawn ? { x: sumX / drawn, y: sumY / drawn } : null,
    fam,
  }
}

/** 两帧同区域的平均绝对色差 */
export function frameDiff(a, b, rect) {
  let sum = 0
  let n = 0
  const x0 = Math.max(0, Math.round(rect.x))
  const y0 = Math.max(0, Math.round(rect.y))
  const x1 = Math.min(Math.min(a.width, b.width), Math.round(rect.x + rect.w))
  const y1 = Math.min(Math.min(a.height, b.height), Math.round(rect.y + rect.h))
  for (let y = y0; y < y1; y += 2) {
    for (let x = x0; x < x1; x += 2) {
      const oa = (y * a.width + x) * 4
      const ob = (y * b.width + x) * 4
      sum +=
        Math.abs(a.rgba[oa] - b.rgba[ob]) +
        Math.abs(a.rgba[oa + 1] - b.rgba[ob + 1]) +
        Math.abs(a.rgba[oa + 2] - b.rgba[ob + 2])
      n += 3
    }
  }
  return sum / n
}
