import { nativeImage } from 'electron'
import { Buffer } from 'node:buffer'
import { execFile } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import { isAbsolute } from 'node:path'

const SIZE = 216
const PADDING = 12
const GAP = 6
const MAX_TILES = 9
// 与头像上传接口的文件上限一致。
const MAX_IMAGE_BYTES = 50 * 1024 * 1024
const EXIF = Buffer.from('Exif\0\0')
const PLACEHOLDER = [247, 239, 229]
const SILHOUETTE = [174, 157, 137]

async function readAvatar(source, allowLocal) {
    if (typeof source !== 'string') return null
    try {
        if (/^https?:\/\//i.test(source)) {
            const response = await fetch(source, { signal: AbortSignal.timeout(10000) })
            if (!response.ok || !response.body) {
                await response.body?.cancel()
                return null
            }
            const chunks = []
            let length = 0
            for await (const chunk of response.body) {
                length += chunk.byteLength
                if (length > MAX_IMAGE_BYTES) return null
                chunks.push(chunk)
            }
            return Buffer.concat(chunks, length)
        }
        // 只有创建群聊的入口会读取本机已有头像。
        if (allowLocal && (/^file:/i.test(source) || isAbsolute(source))) {
            const bytes = await readFile(/^file:/i.test(source) ? new URL(source) : source)
            return bytes.length <= MAX_IMAGE_BYTES ? bytes : null
        }
    } catch {
        // 个别成员的头像不可用时，保留位置并使用占位图。
    }
    return null
}

function decodeWithFfmpeg(bytes, ffmpeg) {
    if (!ffmpeg) return Promise.resolve(null)
    return new Promise(resolve => {
        const child = execFile(ffmpeg, [
            '-hide_banner', '-loglevel', 'error',
            '-protocol_whitelist', 'pipe', '-threads', '1', '-i', 'pipe:0', '-frames:v', '1',
            '-vf', 'scale=384:384:force_original_aspect_ratio=decrease',
            '-c:v', 'png', '-threads', '1', '-f', 'image2pipe', 'pipe:1'
        ], { encoding: 'buffer', timeout: 5000, maxBuffer: 2 * 1024 * 1024, windowsHide: true }, (error, output) => {
            resolve(error ? null : nativeImage.createFromBuffer(output))
        })
        child.stdin?.on('error', () => {}) // 解码失败时 FFmpeg 可能先关闭输入管道。
        child.stdin?.end(bytes)
    })
}

async function loadTile(source, size, ffmpeg, allowLocal) {
    const bytes = await readAvatar(source, allowLocal)
    if (!bytes?.length) return null
    // NativeImage 解码常用格式。带 EXIF 的 JPEG 交给 FFmpeg 保留旋转方向。
    const hasExif = bytes[0] === 0xff && bytes[1] === 0xd8 && bytes.includes(EXIF)
    let image = hasExif ? null : nativeImage.createFromBuffer(bytes)
    if (!image || image.isEmpty()) image = await decodeWithFfmpeg(bytes, ffmpeg)
    if (!image || image.isEmpty()) return null

    const { width, height } = image.getSize()
    const side = Math.min(width, height)
    const square = image.crop({
        x: Math.floor((width - side) / 2),
        y: Math.floor((height - side) / 2),
        width: side,
        height: side
    })
    return square.resize({ width: size, height: size, quality: 'best' }).toBitmap()
}

function paintTile(canvas, tile, size, left, top) {
    const radius = Math.round(size * 0.17)
    for (let y = 0; y < size; y++) {
        const dy = Math.max(radius - y - 0.5, y + 0.5 - (size - radius), 0)
        for (let x = 0; x < size; x++) {
            const dx = Math.max(radius - x - 0.5, x + 0.5 - (size - radius), 0)
            const coverage = dx && dy
                ? Math.max(0, Math.min(1, radius + 0.5 - Math.hypot(dx, dy)))
                : 1
            if (!coverage) continue

            const source = (y * size + x) * 4
            const target = ((top + y) * SIZE + left + x) * 4
            if (tile && coverage === 1 && tile[source + 3] === 255) {
                canvas[target] = tile[source]
                canvas[target + 1] = tile[source + 1]
                canvas[target + 2] = tile[source + 2]
                continue
            }
            const cx = (x + 0.5) / size - 0.5
            const cy = (y + 0.5) / size
            const silhouette = !tile && (cx ** 2 + (cy - 0.36) ** 2 < 0.12 ** 2 ||
                (cx / 0.24) ** 2 + ((cy - 0.71) / 0.17) ** 2 < 1)
            const color = silhouette ? SILHOUETTE : PLACEHOLDER
            // NativeImage 位图的颜色分量已经预乘 alpha，叠加后画布保持不透明。
            const opacity = coverage * (tile ? tile[source + 3] / 255 : 1)
            for (let channel = 0; channel < 3; channel++) {
                const pixel = tile ? tile[source + channel] : color[channel]
                canvas[target + channel] = Math.round(pixel * coverage + canvas[target + channel] * (1 - opacity))
            }
        }
    }
}

export async function composeGroupAvatar(sources, ffmpeg, { allowLocal = false } = {}) {
    const avatars = Array.isArray(sources) && sources.length ? sources.slice(0, MAX_TILES) : [null]
    const columns = avatars.length === 1 ? 1 : avatars.length <= 4 ? 2 : 3
    const size = Math.floor((SIZE - 2 * PADDING - (columns - 1) * GAP) / columns)

    // 同一次合成内，同一个 URL 只下载和解码一次。
    const pending = new Map()
    const tiles = await Promise.all(avatars.map(source => {
        if (!pending.has(source)) pending.set(source, loadTile(source, size, ffmpeg, allowLocal))
        return pending.get(source)
    }))

    const canvas = Buffer.alloc(SIZE * SIZE * 4, 255)
    for (let y = 0; y < SIZE; y++) {
        const shade = 247 - Math.round(15 * y / (SIZE - 1))
        for (let x = 0; x < SIZE; x++) {
            const at = (y * SIZE + x) * 4
            canvas[at] = shade + 5
            canvas[at + 1] = shade + 2
            canvas[at + 2] = shade
        }
    }

    const rows = Math.ceil(tiles.length / columns)
    const startY = Math.floor((SIZE - rows * size - (rows - 1) * GAP) / 2)
    for (let row = 0; row < rows; row++) {
        const first = row * columns
        const count = Math.min(columns, tiles.length - first)
        const startX = Math.floor((SIZE - count * size - (count - 1) * GAP) / 2)
        for (let col = 0; col < count; col++) {
            paintTile(canvas, tiles[first + col], size, startX + col * (size + GAP), startY + row * (size + GAP))
        }
    }

    const png = nativeImage.createFromBitmap(canvas, { width: SIZE, height: SIZE }).toPNG()
    return png.buffer.slice(png.byteOffset, png.byteOffset + png.byteLength)
}
