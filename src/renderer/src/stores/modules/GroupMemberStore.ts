import { defineStore } from 'pinia'

export interface GroupMember {
  conversationId: string | number
  userId: string | number
  username: string
  role: number
  avatar: string
  isMute?: number
}

export const groupMemberInfo = defineStore('groupMemberInfo', {
  state: () => {
    return {
      // 键为会话id
      groupMemberMap: {} as Record<string, GroupMember[]>,
      groupMemberAvatarMap: {} as Record<string, string>
    }
  },
  actions: {
    // 会话id为键，传入部分数据进行更新
    initGroupMemberMap(conversationId: string) {
      if (!this.groupMemberMap[conversationId]) {
        this.groupMemberMap[conversationId] = []
      }
    },
    addGroupMember(conversationId: string, groupMember: GroupMember) {
      if (!this.groupMemberMap[conversationId]) {
        this.groupMemberMap[conversationId] = []
      }
      const members = this.groupMemberMap[conversationId]
      const index = members.findIndex(member => String(member.userId) === String(groupMember.userId))
      // 同一位成员可能先通过接口同步，再收到入群推送。
      if (index === -1) members.push(groupMember)
      else members[index] = { ...members[index], ...groupMember }
    },
    addGroupMemberAvatar(userId: string, avatar: string) {
      this.groupMemberAvatarMap[userId] = avatar
    },
    getGroupMemberAvatar(userId: string | number) {
      return this.groupMemberAvatarMap[userId]
    },
    getGroupMemberList(conversationId: string) {
      return this.groupMemberMap[conversationId]
    }
  }
})
