import fs from 'fs/promises'
import { pathToFileURL } from 'node:url'
import { store, refs } from '../shared.js'
import { createHash } from 'crypto'
import { FILE_TYPE_MAP, getFileName, getFileType } from './filterFileKind'
import { createWorkerProcess, CHUNK_SIZE } from './createWorkerProcess'
import { verifyFileUpload, uploadFileChunk, checkUploaded, mergeFile, uploadPreview } from '../API/message'
import { generateImagePreview, generateVideoPreview } from '../Util/mediaHandle'
import { MessageQueue } from '../Util/messageQueue'

// 队列积压的最大阈值，防止读文件流太快，导致 worker 产出的 blob 在内存中堆积太多
const MAX_UPLOAD_BACKLOG = 6

// 每个文件都有一个上传队列，避免暂停A文件也把B文件暂停
const fileUploadQueueMap = new Map()
const uploadedBytesMap = new Map()
const uploadedChunkIndexSetMap = new Map()

const getOrCreateUploadQueue = (fileId) => {
    // 先判断当前集合中是否已经有该文件的上传队列
    const existing = fileUploadQueueMap.get(fileId)
    if (existing) return existing

    const queue = new MessageQueue({
        // 不加固定间隔
        intervalMs: 0,
        // 同一文件最多同时上传 2 个分块
        concurrency: 2,
        // 创建后立即可执行
        autoStart: true
    })
    fileUploadQueueMap.set(fileId, queue)
    return queue
}

const getChunkBytes = (fileSize, chunkIndex) => {
    const start = chunkIndex * CHUNK_SIZE
    const remaining = fileSize - start
    if (remaining <= 0) return 0
    return Math.min(CHUNK_SIZE, remaining)
}

// 暂停后继续沿用当前队列和目标路径。
const fileUploadMetaMap = new Map()
const startingUploads = new Set()
// 保存每个 fileId 对应的“读流控制器”，用来暂停/恢复/停止文件读取流
const fileStreamControllerMap = new Map()
// 标记哪些 fileId 处于“用户主动暂停”状态，在 stopUpload(fileId) 与 uploadFile(file) （继续）之间建立状态桥梁
const pausedFileSet = new Set()
// 标记哪些 fileId 因为“队列积压过多”而被自动暂停读流，区分“用户暂停”与“背压暂停”，避免用户暂停后又被自动恢复
const backpressurePausedFileSet = new Set()

// 已完成的上传分块数量，键为文件id，值为已经上传的文件分块数量，便于计算上传进度
const completedChunksMap = new Map()
// 正在上传的文件分块，键为文件id和分块索引，值为该文件分块的控制器，便于暂停处理，方便管理
const uploadControllers = new Map()
// 保存文件上传凭证，键为文件id，值为凭证信息
const fileVerifyMap = new Map()
let uploadEpoch = 0

// 同一份文件的多条消息共享文件标识，分片队列与续传索引按发送任务隔离。
const uploadKey = ({ fileId, messageId }) => messageId
    ? createHash('md5').update(`message:${messageId}:${fileId}`).digest('hex')
    : fileId

/**
 * 根据文件路径获取文件的信息
 * @param path -- 文件路径 
 */
const getFileInfo = async (path) => {
    // 获得文件类型
    const fileType = getFileType(path)
    const fileName = getFileName(path)
    const fileInfo = await fs.stat(path)
    const fileSize = fileInfo.size
    const fileMtimeMs = fileInfo.mtimeMs
    const fileIno = fileInfo.ino
    const content = FILE_TYPE_MAP.get(fileType)

    console.log('文件大小', fileSize)
    // 文件的唯一标识，相当于文件的唯一id
    const fileId = generateFileId(fileName, fileSize, fileMtimeMs, fileIno)

    let previewPath = null

    if (fileType === 2) {
        previewPath = await generateImagePreview(fileSize, fileId, path)
    } else if (fileType === 3) {
        // 视频，使用FFmpeg生成视频的预览图
        previewPath = await generateVideoPreview(fileId, path)
    } else if (fileType === 4) {
        // 音频，对音频的相关操作
    } else {
        // 文件，对文件的相关操作
    }

    // 返回用于展示的文件信息
    return {
        previewPath,
        previewUrl: previewPath ? pathToFileURL(previewPath).href : '',
        fileId: fileId,
        fileName: fileName,
        fileSize: fileSize,
        fileType: fileType,
        content: content,
        localPath: path
    }
}

/**
 * 上传文件。失败重试沿用原消息的上传任务 ID。
 * @param file -- 文件信息
 */
const uploadFile = async (file, source = refs.mainWindow?.webContents) => {
    const fileId = uploadKey(file)
    if (startingUploads.has(fileId)) throw new Error('此文件正在准备上传')
    startingUploads.add(fileId)
    try {
        return await startUpload(file, fileId, source)
    } finally {
        startingUploads.delete(fileId)
    }
}

const startUpload = async (file, fileId, source) => {
    const epoch = uploadEpoch
    const { fileName, fileSize, fileType, localPath, messageId } = file
    const notify = (channel, payload) => {
        if (source && !source.isDestroyed()) {
            source.send(channel, { ...payload, fileId: file.fileId, messageId })
        }
    }
    if (!(fileSize > 0)) throw new Error('请选择非空文件')

    // 如果暂停队列里面包含该文件，说明是执行的继续操作
    if (pausedFileSet.has(fileId)) {
        const queue = fileUploadQueueMap.get(fileId)
        const meta = fileUploadMetaMap.get(fileId)
        // 暂停时间可能超过凭证有效期；更新凭证后只继续剩余分片。
        let ticket
        try {
            ticket = await verifyFileUpload(fileId)
            if (ticket.code !== 1 || !ticket.data?.verify) throw new Error(ticket.msg || '更新上传凭证失败')
        } catch (error) {
            if (!pausedFileSet.has(fileId)) return meta
            cleanupFileUploadState(fileId)
            throw error
        }
        if (epoch !== uploadEpoch || !pausedFileSet.has(fileId)) return meta
        fileVerifyMap.set(fileId, ticket.data.verify)
        pausedFileSet.delete(fileId)
        queue.resume()
        const controller = fileStreamControllerMap.get(fileId)
        controller?.resume()
        return meta
    }

    if (fileUploadMetaMap.has(fileId)) throw new Error('此文件正在上传')
    if (file.resume && messageId) {
        // 原文件已变化时，不能把新内容拼到旧分片上。
        const stat = await fs.stat(localPath).catch(() => null)
        if (!stat || !stat.isFile() || stat.size !== fileSize ||
            generateFileId(getFileName(localPath), stat.size, stat.mtimeMs, stat.ino) !== file.fileId) {
            throw new Error('原文件已移动或修改，请重新选择发送')
        }
    }

    // 先获取上传凭证
    const sourceParams = messageId ? { sourceFileId: file.fileId, fileType } : undefined
    const resumeParams = sourceParams && { ...sourceParams, resumeMessageId: messageId }
    const ticket = await verifyFileUpload(fileId, file.resume ? resumeParams : sourceParams)
    if (epoch !== uploadEpoch) throw new Error('账号已退出，上传已取消')
    if (ticket.code !== 1 || !ticket.data?.minioFilePath) throw new Error(ticket.msg || '获取上传凭证失败')
    const { verify, minioFilePath, alreadyUploaded } = ticket.data
    const chunkCount = Math.ceil(fileSize / CHUNK_SIZE)
    if (alreadyUploaded) {
        notify('upload-loadStatus', { status: 1 })
        return { minioFilePath, chunkCount }
    }

    // 预览先通过 HTTP 上传；失败则不发送会缺失封面的媒体消息。
    if (fileType === 2 || fileType === 3) {
        const previewPath = file.previewPath || (fileType === 2
            ? await generateImagePreview(fileSize, fileId, localPath)
            : await generateVideoPreview(fileId, localPath))
        const preview = await fs.readFile(previewPath)
        const form = new FormData()
        form.append('preview', new Blob([preview], { type: 'image/jpeg' }), 'preview.jpg')
        form.append('fileId', fileId)
        form.append('verify', verify)
        form.append('fileType', String(fileType))
        const result = await uploadPreview(form)
        if (result.code !== 1 || !result.data) throw new Error(result.msg || '预览图上传失败')
    }

    // 获得上传凭证成功，从服务端拉取已经上传过的分块
    const res = await checkUploaded({
        verify: verify,
        fileId: fileId
    })
    if (res.code !== 1 || !Array.isArray(res.data)) throw new Error(res.msg || '查询上传进度失败')
    const chunksList = [...new Set(res.data)].filter(index => Number.isInteger(index) && index >= 0 && index < chunkCount)

    if (epoch !== uploadEpoch) throw new Error('账号已退出，上传已取消')

    // 返回上传进行中的文件信息
    const meta = {
        minioFilePath: minioFilePath,
        chunkCount: chunkCount
    }
    fileUploadMetaMap.set(fileId, meta)
    try {
        fileUpload(localPath, fileSize, fileId, fileName, fileType, verify, minioFilePath, chunksList, notify, file.versionOf, resumeParams)
    } catch (error) {
        cleanupFileUploadState(fileId)
        throw error
    }
    return meta
}


/**
 *  文件分片并上传文件块
 *  @param arrayBuffer -- 文件buffer信息，进行分片上传
 *  @param fileSize -- 文件大小
 */
const fileUpload = (localPath, fileSize, fileId, fileName, fileType, verify, minioFilePath, chunksList, notify, versionOf, resumeParams) => {
    const startTime = Date.now()
    const uploadQueue = getOrCreateUploadQueue(fileId)
    const isActive = () => fileUploadQueueMap.get(fileId) === uploadQueue
    const finish = status => {
        if (!isActive()) return
        cleanupFileUploadState(fileId)
        notify('upload-loadStatus', { status })
    }

    // 保存上传凭证
    fileVerifyMap.set(fileId, verify)
    // 初始化完成的分块数量
    completedChunksMap.set(fileId, chunksList.length)
    uploadedChunkIndexSetMap.set(fileId, new Set(chunksList))
    const confirmedBytes = chunksList.reduce((sum, idx) => sum + getChunkBytes(fileSize, idx), 0)
    uploadedBytesMap.set(fileId, confirmedBytes)
    if (confirmedBytes) {
        notify('upload-progress', {
            uploadProgress: Math.floor(confirmedBytes / fileSize * 100), uploadSpeed: 0
        })
    }

    const streamController = createWorkerProcess(localPath, fileSize, fileId, chunksList, (e) => {
        const { fileId, currentFileIndex, chunkHash, blob } = e.task
        const key = `${fileId}-${currentFileIndex}`

        if (!pausedFileSet.has(fileId) && (uploadQueue.size + uploadQueue.running) >= MAX_UPLOAD_BACKLOG) {
            backpressurePausedFileSet.add(fileId)
            streamController.pause()
        }

        const controller = new AbortController()
        uploadControllers.set(key, controller)

        uploadQueue.enqueue(async () => {
            const currentVerify = fileVerifyMap.get(fileId)
            if (!currentVerify) return

            const formData = new FormData()
            formData.append('chunkBlob', blob)
            formData.append('chunkIndex', currentFileIndex)
            formData.append('chunkHash', chunkHash)
            formData.append('fileId', fileId)
            formData.append('fileType', fileType)
            formData.append('verify', currentVerify)

            try {
                const result = await uploadFileChunk(formData, {
                    signal: controller.signal
                })
                if (result.code !== 1) throw new Error(result.msg || '文件分片上传失败')
                if (!isActive()) return

                const uploadedSet = uploadedChunkIndexSetMap.get(fileId)
                const isFirstSuccess = !uploadedSet?.has(currentFileIndex)
                if (isFirstSuccess) {
                    uploadedSet?.add(currentFileIndex)
                    const currentCompleted = completedChunksMap.get(fileId) + 1
                    completedChunksMap.set(fileId, currentCompleted)
                    uploadedBytesMap.set(fileId, (uploadedBytesMap.get(fileId) || 0) + getChunkBytes(fileSize, currentFileIndex))
                }

                const uploadedBytes = uploadedBytesMap.get(fileId) || 0
                const progress = Math.floor((uploadedBytes / fileSize) * 100)

                const currentTime = Date.now()
                const timeElapsed = Math.max((currentTime - startTime) / 1000, 0.1)
                const speed = (uploadedBytes - confirmedBytes) / timeElapsed
                const speedMB = speed / 1024 / 1024

                notify('upload-progress', {
                    fileId: fileId,
                    uploadProgress: progress,
                    uploadSpeed: speedMB
                })

                e.updateStatus(currentFileIndex)
            } finally {
                if (uploadControllers.get(key) === controller) uploadControllers.delete(key)

                if (isActive() && backpressurePausedFileSet.has(fileId)) {
                    if (!pausedFileSet.has(fileId) && (uploadQueue.size + uploadQueue.running) < MAX_UPLOAD_BACKLOG) {
                        backpressurePausedFileSet.delete(fileId)
                        streamController.resume()
                    }
                }
            }
        }, { signal: controller.signal }).catch((err) => {
            if (controller.signal.aborted || !isActive()) return
            console.error('文件分片上传失败', err?.message)
            finish(2)
        })
    },
        (fileIndex) => {
            console.log('合并')
            mergeFile({
                fileHash: fileId,
                fileName: fileName,
                fileType: fileType,
                minioFilePath: minioFilePath,
                chunkCount: fileIndex,
                // 文件新版复用分片上传，合并成功后由服务端登记版本。
                ...(versionOf ? { versionOf, verify: fileVerifyMap.get(fileId) } : {})
            }).then((result) => {
                if (result.code !== 1) throw new Error(result.msg || '文件合并失败')
                console.log('文件上传成功')
                finish(1)
            }).catch(async (error) => {
                // 响应丢失时合并可能已完成，先核对原消息对应的最终对象。
                if (resumeParams && isActive()) {
                    const result = await verifyFileUpload(fileId, resumeParams, { timeout: 6000 }).catch(() => undefined)
                    if (result?.code === 1 && result.data?.alreadyUploaded && result.data.minioFilePath === minioFilePath) {
                        finish(1)
                        return
                    }
                }
                console.error('文件合并失败', error?.message)
                finish(2)
            })
        },
        (error) => {
            console.error('文件读取或分块处理失败', error?.message)
            finish(2)
        }
    )
    fileStreamControllerMap.set(fileId, streamController)
}

const stopUpload = (file) => {
    const fileId = uploadKey(file)
    const queue = fileUploadQueueMap.get(fileId)
    if (!queue) return
    pausedFileSet.add(fileId)
    queue.pause()
    const controller = fileStreamControllerMap.get(fileId)
    controller?.pause()
}

const cleanupFileUploadState = (fileId) => {
    const queue = fileUploadQueueMap.get(fileId)
    fileVerifyMap.delete(fileId)
    completedChunksMap.delete(fileId)
    fileUploadMetaMap.delete(fileId)
    pausedFileSet.delete(fileId)
    backpressurePausedFileSet.delete(fileId)
    fileUploadQueueMap.delete(fileId)
    queue?.pause?.()
    queue?.clear?.('上传任务已结束')
    uploadedBytesMap.delete(fileId)
    uploadedChunkIndexSetMap.delete(fileId)
    const controller = fileStreamControllerMap.get(fileId)
    controller?.stop?.()
    fileStreamControllerMap.delete(fileId)

    for (const [key, abortController] of uploadControllers) {
        if (key.startsWith(`${fileId}-`)) {
            abortController.abort()
            uploadControllers.delete(key)
        }
    }
}

/**
 * 
 * @param fileName -- 文件名 
 * @param fileSize -- 文件大小
 * @param fileMtimeMs -- 文件的最后修改时间
 * @param fileIno -- 文件的Inode编号
 * @returns 
 */
const generateFileId = (fileName, fileSize, fileMtimeMs, fileIno) => {
    const userId = store.get('userId')
    const fileIdentifier = `${userId}_${fileName}_${fileSize}_${fileMtimeMs}_${fileIno}`
    return createHash('md5').update(fileIdentifier).digest('hex')
}

const cancelAllUploads = () => {
    uploadEpoch++
    for (const fileId of fileUploadQueueMap.keys()) cleanupFileUploadState(fileId)
}

export {
    cancelAllUploads,
    getFileInfo,
    uploadFile,
    stopUpload
}

