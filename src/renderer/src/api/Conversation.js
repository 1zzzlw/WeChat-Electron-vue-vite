import request from '@/utils/axios/request'

/** @returns {Promise<{code: number, msg?: string, data: import('@/types/conversation').Conversation[]}>} */
export const getConversationListApi = () => request.get('/conversation/list')

/** @returns {Promise<{ code: number, msg?: string, data: any[] }>} */
export const getGroupMemberListApi = (conversationId) =>
  request.get(`/conversation/groupMemberList/${conversationId}`)

export const updateConversationTopStatusApi = (conversationId, status) => request.post('/conversation/updateTopStatus', {}, {
  params: { conversationId, isTop: status }
})

export const updateConversationMuteStatusApi = (conversationId, status) => request.post('/conversation/updateMuteStatus', {}, {
  params: { conversationId, isMute: status }
})

export const deleteConversationApi = (conversationId) => request.delete('/conversation/delete', {
  params: { conversationId }
})

export const GroupNumberExitApi = (conversationId) => request.delete('/conversation/exitGroup', {
  params: { conversationId }
})

export const sendGroupApplyApi = (formData) =>
  request.post(`/conversation/createGroup`, formData)

// 群聊管理 API

/** 获取群详情 */
export const getGroupDetailApi = (conversationId) =>
  request.get(`/conversation/groupDetail/${conversationId}`)

/** 更新群信息（群名、头像、描述） */
export const updateGroupInfoApi = (data) =>
  request.post('/conversation/updateGroupInfo', {}, {
    params: {
      conversationId: data.conversationId,
      groupName: data.groupName,
      groupAvatar: data.groupAvatar,
      groupDesc: data.groupDesc
    }
  })

/** 踢出群成员 */
export const kickMemberApi = (conversationId, targetUserId) =>
  request.delete('/conversation/kickMember', { params: { conversationId, targetUserId } })

/** 解散群聊 */
export const dissolveGroupApi = (conversationId) =>
  request.delete('/conversation/dissolveGroup', { params: { conversationId } })

/** 设置/取消管理员 (role: 1=管理员, 0=普通成员) */
export const setAdminApi = (conversationId, targetUserId, isAdmin) =>
  request.post('/conversation/setAdmin', {}, {
    params: { conversationId, targetUserId, role: isAdmin ? 1 : 0 }
  })

/** 禁言/取消禁言 (isMute: true/false → 1/0) */
export const muteMemberApi = (conversationId, targetUserId, isMute) =>
  request.post('/conversation/muteMember', {}, {
    params: { conversationId, targetUserId, isMute: isMute ? 1 : 0 }
  })

/** 转让群主 */
export const transferOwnerApi = (conversationId, newOwnerId) =>
  request.post('/conversation/transferOwner', {}, { params: { conversationId, newOwnerId } })

/**
 * 批量邀请成员入群。
 * @returns {Promise<{ code: number, msg?: string, data: { addedCount: number, avatarTicket: string | null, avatarUrls: (string | null)[] } }>}
 */
export const batchInviteMembersApi = (conversationId, userIds) =>
  request.post('/conversation/batchInvite', userIds, { params: { conversationId, prepareAvatar: true } })

/** @returns {Promise<{ code: number, msg?: string, data: string | null }>} */
export const updateInvitedGroupAvatarApi = (conversationId, avatarTicket, png) => {
  const form = new FormData()
  form.append('avatarTicket', avatarTicket)
  form.append('avatar', new Blob([png], { type: 'image/png' }), 'group-avatar.png')
  return request.post('/conversation/inviteAvatar', form, { params: { conversationId } })
}

/**
 * 清除已展示的消息；响应拦截器已解包 HTTP response.data。
 * @param {string} conversationId
 * @param {string=} maxMessageId
 * @returns {Promise<{ code: number, msg?: string }>}
 */
export const clearUnreadApi = (conversationId, maxMessageId = undefined) =>
  request.put(`/conversation/isReaded/${conversationId}`, {}, { params: { maxMessageId } })

/**
 * 手动标记至少一条未读，保留原来更大的未读计数。
 * @returns {Promise<{ code: number, msg?: string, data: number }>}
 */
export const markUnreadApi = (conversationId) =>
  request.put(`/conversation/markUnread/${conversationId}`)

/** @returns {Promise<{code: number, msg?: string, data: {id: string, name: string, avatar?: string}[]}>} */
export const linkableGroupsApi = () => request.get('/conversation/linkableGroups')

/** @returns {Promise<{code: number, msg?: string, data: {groupId: string, status: string}}>} */
export const momentJoinStateApi = (momentId) => request.get(`/conversation/moment/${momentId}/join`)

/** @returns {Promise<{code: number, msg?: string, data: {groupId: string, status: string}}>} */
export const requestMomentGroupJoinApi = (momentId) => request.post(`/conversation/moment/${momentId}/join`)

/** @returns {Promise<{code: number, msg?: string, data: {userId: string, username: string, avatar?: string, requestedAt?: string}[]}>} */
export const pendingMomentJoinsApi = (groupId) => request.get(`/conversation/${groupId}/momentJoinRequests`)

/** @returns {Promise<{code: number, msg?: string, data?: {addedCount: number, avatarTicket: string | null, avatarUrls: (string | null)[]}}>} */
export const decideMomentJoinApi = (groupId, applicantId, approved) =>
  request.post(`/conversation/${groupId}/momentJoinRequests/${applicantId}`, {}, { params: { approved } })
