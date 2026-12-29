import request from '../Util/request'

export const verifyFileUpload = (fileId, params, options = {}) =>
    request.get(`/message/verifyUploadToken/${fileId}`, { ...options, params })

export const uploadFileChunk = (formData, options = {}) => request.post('/message/uploadChunk', formData, {
    ...options,
    __retryable: true,
    __maxRetries: 4,
    // 网关超时时，远程写入可能已成功。先查分片索引，再决定是否重传。
    __recoverBeforeRetry: async () => {
        try {
            const result = await checkUploaded({
                fileId: formData.get('fileId'),
                verify: formData.get('verify')
            }, { signal: options.signal, timeout: 4000 })
            if (result.code === 1 && Array.isArray(result.data) &&
                result.data.includes(Number(formData.get('chunkIndex')))) return { code: 1 }
        } catch {
            // 查询失败时沿用原上传错误和重试次数。
        }
    }
})

export const checkUploaded = (data, options = {}) => request.get('/message/checkUploaded', { ...options, params: data })

export const mergeFile = (data) => request.post('/message/merge', data)

export const uploadPreview = (data) => request.post('/message/uploadPreview', data)
