import dayjs from 'dayjs'
import fs from 'fs/promises'
import pathToFfmpegStatic from 'ffmpeg-static'
import { exec } from 'child_process'
import { store } from '../shared.js'
import path from 'path'
import { app } from 'electron'
import { composeGroupAvatar } from './groupAvatar.js'

// 动态获取 ffmpeg 和 ffprobe 路径
const pathToFfmpeg = app.isPackaged
    ? pathToFfmpegStatic.replace('app.asar', 'app.asar.unpacked')
    : pathToFfmpegStatic

// 预览保留为小文件，只返回本地路径；图片字节不再编码为 base64。
const previewPathFor = async (key) => {
    const folder = path.join(app.getPath('userData'), 'media-previews')
    await fs.mkdir(folder, { recursive: true })
    return path.join(folder, `${key}.jpg`)
}

const generateImagePreview = async (_fileSize, key, sourcePath) => {
    const targetPath = await previewPathFor(key)
    const command = `"${pathToFfmpeg}" -y -i "${sourcePath}" -frames:v 1 -vf "scale=320:320:force_original_aspect_ratio=decrease" -q:v 6 "${targetPath}"`
    await execCommand(command)
    return targetPath
}

const generateVideoPreview = async (key, videoPath) => {
    const targetPath = await previewPathFor(key)
    // 取首个可解码画面，避免不足2秒的短视频无法生成封面。
    const command = `"${pathToFfmpeg}" -y -i "${videoPath}" -frames:v 1 -vf "scale=320:320:force_original_aspect_ratio=decrease" -q:v 6 "${targetPath}"`
    await execCommand(command)
    return targetPath
}

/**
 * 根据日期生成存储路径
 * @param fileName -- 文件名称
 */
const generatePath = async (fileName) => {
    // 获得当前时间
    const currentTime = dayjs().format('YYYY-MM-DD')
    // 获得存储文件路径
    const basePath = store.get('storeLocation') || app.getPath('downloads')
    const savePath = path.join(basePath, currentTime)
    // 根据当前日期创建文件夹
    await fs.mkdir(savePath, { recursive: true })
    const filePath = savePath + '\\' + fileName
    return filePath
}

const generateGroupAvatar = () => composeGroupAvatar([store.get('avatar')], pathToFfmpeg, { allowLocal: true })

const updateGroupAvatar = (avatarUrlList) => composeGroupAvatar(avatarUrlList, pathToFfmpeg)

const execCommand = (command) => {
    return new Promise((resolve, reject) => {
        exec(command, (error, stdout, stderr) => {
            if (error) {
                console.error('命令执行失败:', command, error.message)
                reject(error)
                return
            }
            resolve(stdout)
        })
    })
}

export {
    generatePath,
    generateImagePreview,
    generateVideoPreview,
    generateGroupAvatar,
    updateGroupAvatar
}
