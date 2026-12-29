import { updateInvitedGroupAvatarApi } from '@/api/Conversation'
import { updateConversation } from '@/db/dualDB'
import { conversationInfo } from '@/stores/modules/ConversationStore'

export async function updateGroupAvatarAfterJoin(
  conversationId: string,
  userId: string | number,
  ticket: string,
  sources: (string | null)[]
) {
  // 头像快照由服务端在成员写入后出具，两种入群入口复用同一套合成和校验流程。
  const png = await (window as any).mediaHandleApi.updateGroupAvatar(sources)
  const result = await updateInvitedGroupAvatarApi(conversationId, ticket, png)
  if (result.code !== 1) throw new Error(result.msg || '群头像更新失败')
  if (!result.data) return

  const avatar = result.data
  conversationInfo().updateConversationAvatar(conversationId, avatar)
  const currentUser = userId || await (window as any).userInfoApi.storeGetUserInfo('userId')
  if (currentUser) {
    await updateConversation({ id: conversationId, userId: String(currentUser) }, { avatar })
      .catch(error => console.warn('同步本地群头像失败', error))
  }
}
