import { toRaw } from 'vue'
import { messageInfo } from '@/stores/modules/MessageStore'
import { fileStatusListInfo } from '@/stores/modules/FileStatusInfoStore'
import { statusMap } from '@/utils/constants'
import { updateMessageFileSendStatusApi } from '@/api/Message'
import { updateMessage } from '@/db/dualDB'

let _fileTransferHandlersRegistered = false

// 文件可能先完成上传。等消息预存完毕后，再按消息 ID 更新并投递这一条。
export async function sendUploadedFileIfReady(messageId) {
    const store = messageInfo()
    const pending = store.getFileMessage(messageId)
    const status = fileStatusListInfo().getFileUploadUpdateInfo(messageId)?.uploadStatus
    const failed = status === statusMap.fail.value
    if (!pending?.remoteUrl || (!failed && status !== statusMap.upload_finish.value)) return
    const message = { ...toRaw(pending) }
    store.removeFileMessage(messageId)
    if (failed) store.markMessageFailed(messageId, '文件上传失败')
    try {
        const result = await updateMessageFileSendStatusApi(messageId, failed ? 2 : 1)
        if (result.code !== 1) throw new Error(result.msg || '文件发送状态更新失败')
        if (!failed) store.sendFileMessage(message, message.conversationId, message.receiverIds)
    } catch (error) {
        if (!failed) store.markMessageFailed(messageId, '文件发送状态更新失败')
        console.error('文件发送状态更新失败', error)
    }
}

export function registerFileTransferHandlers() {
    if (_fileTransferHandlersRegistered) return
    _fileTransferHandlersRegistered = true

    window.uploadFileApi.updateUploadProgress((e, uploadStatus) => {
        const { messageId, uploadProgress, uploadSpeed } = uploadStatus
        if (!messageId || !messageInfo().getFileMessage(messageId)) return
        fileStatusListInfo().updateFileUploadProgressStatus(messageId, uploadProgress, uploadSpeed)
    })

    window.uploadFileApi.updateUploadStatus(async (e, uploadStatus) => {
        const { messageId, status } = await uploadStatus
        if (!messageId || !messageInfo().getFileMessage(messageId)) return
        fileStatusListInfo().updateFileUploadStatus(messageId,
            status === 1 ? statusMap.upload_finish.value : statusMap.fail.value, status === 1 ? 100 : 0)
        await sendUploadedFileIfReady(messageId)
    })

    window.uploadFileApi.updateDownloadProgress((e, downloadStatus) => {
        const { fileId, downloadProgress, downloadSpeed } = downloadStatus
        fileStatusListInfo().updateFileDownloadProgressStatus(fileId, downloadProgress, downloadSpeed)
    })

    window.uploadFileApi.updateDownloadStatus((e, downloadStatus) => {
        const { fileId, status } = downloadStatus
        const condition = {
            fileId: fileId
        }
        let data = {};
        if (status === 1) {
            console.log('下载成功')
            fileStatusListInfo().updateFileDownloadStatus(fileId, statusMap.download_finish.value, 100)
            data = {
                downloadStatus: 1
            }
        } else {
            console.log('下载失败')
            fileStatusListInfo().updateFileDownloadStatus(fileId, statusMap.fail.value, 0)
            data = {
                downloadStatus: 2
            }
        }
        updateMessage(condition, data)
    })
}

