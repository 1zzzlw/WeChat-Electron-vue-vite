import request from '@/utils/axios/request'

export const sendMessageApi = (data) => request.post('/message/send', data)

export const pullMessageListApi = (data) => request.get('/message/pull/list', { params: data })

export const updateMessageFileSendStatusApi = (messageId, sendStatus) =>
    request.put('/message/updateFileSendStatus', {}, { params: { messageId, sendStatus } })

export const recallMessageApi = (data) => request.delete('/message/recallMessage', {
    params: data
})

export const clearHistoryMessageApi = (conversationId) => request.delete(`/message/clearHistoryMessage/${conversationId}`)

/** @returns {Promise<{code: number, msg?: string, data: import('@/types/message').Message[]}>} */
export const messageRepliesApi = (id, before) => request.get(`/message/${id}/replies`, { params: { before } })

/** @returns {Promise<{code: number, msg?: string, data: {versionNumber: number, fileName: string, fileSize: number, remoteUrl: string}[]}>} */
export const fileVersionsApi = (id) => request.get(`/message/${id}/fileVersions`)
