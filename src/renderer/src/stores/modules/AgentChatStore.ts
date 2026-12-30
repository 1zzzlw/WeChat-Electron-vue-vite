import { acceptHMRUpdate, defineStore } from 'pinia'
import {
  clearCharacterMemories,
  createConversation,
  deleteArchivedConversation,
  fetchCharacter,
  isAgentNotFound,
  listConversations,
  listMessages,
  resetCharacter,
  saveCharacter,
  sendMessage,
  updateConversation
} from '@/api/AgentChat'
import type {
  AgentCharacter,
  AgentCharacterInput,
  AgentChatMessage,
  AgentChatReply,
  AgentConversation,
  AgentMessage
} from '@/types/agentChat'

const ACTIVE_CONVERSATION_KEY = 'imagent:active-conversation:'
const MESSAGE_PAGE_SIZE = 30

/** 32 位 FNV-1a，用于把任意用户 ID 稳定压缩为短标识。 */
function fnv1a(value: string, seed: number): string {
  let hash = seed >>> 0
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index)
    hash = Math.imul(hash, 0x01000193) >>> 0
  }
  return hash.toString(16).padStart(8, '0')
}

/**
 * 后端角色按 character_id 全局唯一，且当前没有角色列表接口。
 * 前端用用户 ID 的确定性摘要作为角色标识：同一用户每次都落到同一角色，长度固定 18（服务端上限 36）。
 */
export function characterIdForUser(userId: string): string {
  return `c-${fnv1a(userId, 0x811c9dc5)}${fnv1a(userId, 0x9e3779b9)}`
}

function toChatMessage(message: AgentMessage): AgentChatMessage {
  return { ...message, status: 'sent' }
}

export const useAgentChatStore = defineStore('agentChat', {
  state: () => ({
    userId: '',
    characterId: '',
    character: null as AgentCharacter | null,
    characterLoaded: false,
    conversations: [] as AgentConversation[],
    includeArchived: false,
    activeConversationId: '',
    messages: [] as AgentChatMessage[],
    hasMore: false,
    draft: '',
    isSending: false,
    loadingMessages: false,
    loadingMore: false,
    loadingConversations: false,
    messageRequestId: 0
  }),
  getters: {
    activeConversation(state): AgentConversation | undefined {
      return state.conversations.find((item) => item.conversation_id === state.activeConversationId)
    },
    displayName(state): string {
      return state.character?.display_name || '你的 AI 伙伴'
    }
  },
  actions: {
    bindUser(userId: string): boolean {
      if (this.userId === userId) return false
      this.$reset()
      this.userId = userId
      this.characterId = characterIdForUser(userId)
      return true
    },
    async loadCharacter(): Promise<void> {
      if (!this.userId) return
      try {
        const profile = await fetchCharacter(this.userId, this.characterId)
        this.character = profile && typeof profile.display_name === 'string' ? profile : null
      } catch (error) {
        if (!isAgentNotFound(error)) throw error
        this.character = null
      } finally {
        this.characterLoaded = true
      }
    },
    async saveProfile(input: AgentCharacterInput): Promise<AgentCharacter> {
      const profile = await saveCharacter(this.userId, this.characterId, input)
      this.character = profile
      this.characterLoaded = true
      return profile
    },
    async loadConversations(): Promise<AgentConversation[]> {
      if (!this.userId) return []
      this.loadingConversations = true
      try {
        const result = await listConversations(this.userId, {
          character_id: this.characterId,
          include_archived: this.includeArchived
        })
        const list = Array.isArray(result) ? result : []
        this.conversations = list
        if (!list.some((item) => item.conversation_id === this.activeConversationId)) {
          this.activeConversationId = ''
        }
        return list
      } finally {
        this.loadingConversations = false
      }
    },
    rememberActiveConversation(conversationId: string): void {
      if (!this.userId || !conversationId) return
      localStorage.setItem(ACTIVE_CONVERSATION_KEY + this.userId, conversationId)
    },
    preferredConversationId(): string {
      if (!this.userId) return ''
      const stored = localStorage.getItem(ACTIVE_CONVERSATION_KEY + this.userId) || ''
      const list = this.conversations
      if (list.some((item) => item.conversation_id === stored)) return stored
      return list.find((item) => !item.is_archived)?.conversation_id || list[0]?.conversation_id || ''
    },
    activateConversation(conversationId: string): void {
      this.activeConversationId = conversationId
      this.messages = []
      this.hasMore = false
      this.rememberActiveConversation(conversationId)
    },
    async openConversation(conversationId: string): Promise<void> {
      if (this.activeConversationId !== conversationId) {
        this.activateConversation(conversationId)
      }
      await this.loadMessages(conversationId)
    },
    async createConversation(title = '新的对话'): Promise<AgentConversation> {
      const conversation = await createConversation(this.userId, {
        character_id: this.characterId,
        title
      })
      this.conversations = [
        conversation,
        ...this.conversations.filter(
          (item) => item.conversation_id !== conversation.conversation_id
        )
      ]
      this.activateConversation(conversation.conversation_id)
      return conversation
    },
    async loadMessages(
      conversationId: string | undefined,
      mode: 'replace' | 'before' = 'replace'
    ): Promise<void> {
      const targetId = conversationId || this.activeConversationId
      if (!this.userId || !targetId) return
      if (mode === 'before' && (!this.hasMore || this.loadingMore || !this.messages.length)) return
      const requestId = ++this.messageRequestId
      if (mode === 'before') this.loadingMore = true
      else this.loadingMessages = true
      try {
        const page = await listMessages(this.userId, targetId, {
          limit: MESSAGE_PAGE_SIZE,
          ...(mode === 'before' ? { before_message_id: this.messages[0]?.message_id } : {})
        })
        if (requestId !== this.messageRequestId || this.activeConversationId !== targetId) return
        const items = Array.isArray(page?.items) ? page.items.map(toChatMessage) : []
        if (mode === 'before') {
          const known = new Set(this.messages.map((message) => message.message_id))
          this.messages = [...items.filter((item) => !known.has(item.message_id)), ...this.messages]
        } else {
          this.messages = items
        }
        this.hasMore = Boolean(page?.has_more)
      } finally {
        if (requestId === this.messageRequestId) {
          if (mode === 'before') this.loadingMore = false
          else this.loadingMessages = false
        }
      }
    },
    async renameConversation(conversationId: string, title: string): Promise<void> {
      const updated = await updateConversation(this.userId, conversationId, { title })
      this.replaceConversation(updated)
    },
    async setConversationArchived(conversationId: string, archived: boolean): Promise<void> {
      const updated = await updateConversation(this.userId, conversationId, {
        is_archived: archived
      })
      if (archived && !this.includeArchived) {
        this.conversations = this.conversations.filter(
          (item) => item.conversation_id !== conversationId
        )
      } else {
        this.replaceConversation(updated)
      }
      if (archived && this.activeConversationId === conversationId) {
        this.clearActiveConversation()
      }
    },
    clearActiveConversation(): void {
      this.messageRequestId += 1
      this.activeConversationId = ''
      this.messages = []
      this.hasMore = false
      this.loadingMessages = false
      this.loadingMore = false
      if (this.userId) localStorage.removeItem(ACTIVE_CONVERSATION_KEY + this.userId)
    },
    async removeArchivedConversation(conversationId: string): Promise<void> {
      const userId = this.userId
      await deleteArchivedConversation(userId, conversationId)
      if (this.userId !== userId) return
      this.conversations = this.conversations.filter((item) => item.conversation_id !== conversationId)
      if (this.activeConversationId === conversationId) this.clearActiveConversation()
    },
    async clearMemories(): Promise<void> {
      const userId = this.userId
      const characterId = this.characterId
      await clearCharacterMemories(userId, characterId)
      if (this.userId !== userId || this.characterId !== characterId) return
      for (const message of this.messages) {
        delete message.used_memory_ids
        delete message.memory_mode
      }
    },
    async rebuildCharacter(): Promise<void> {
      const userId = this.userId
      const characterId = this.characterId
      await resetCharacter(userId, characterId)
      if (this.userId !== userId || this.characterId !== characterId) return
      this.clearActiveConversation()
      this.character = null
      this.conversations = []
      this.includeArchived = false
      this.draft = ''
    },
    replaceConversation(updated: AgentConversation): void {
      const index = this.conversations.findIndex(
        (item) => item.conversation_id === updated.conversation_id
      )
      if (index >= 0) this.conversations.splice(index, 1, updated)
    },
    async sendMessage(content: string, retryMessageId?: string): Promise<AgentChatReply> {
      const text = content.trim()
      if (!text) throw new Error('消息不能为空')
      const conversationId = this.activeConversationId
      if (!conversationId) throw new Error('请先选择会话')
      const previous = retryMessageId
        ? this.messages.find((message) => message.message_id === retryMessageId)
        : this.messages.at(-1)
      let clientMessageId: string
      const canRetry =
        previous &&
        previous.conversation_id === conversationId &&
        previous.role === 'user' &&
        previous.status === 'failed' &&
        previous.content === text
      if (retryMessageId && !canRetry) throw new Error('这条消息已无法重试')
      if (canRetry) {
        // 点击失败气泡时按消息 ID 定位，哪怕后面已经发送了其他消息。
        clientMessageId = previous.message_id
        previous.status = 'sending'
      } else {
        clientMessageId = crypto.randomUUID()
        this.messages.push({
          message_id: clientMessageId,
          conversation_id: conversationId,
          sender_actor_id: '',
          role: 'user',
          content: text,
          reply_to_message_id: null,
          created_at: new Date().toISOString(),
          status: 'sending'
        })
      }
      this.isSending = true
      try {
        const result = await sendMessage(this.userId, conversationId, {
          content: text,
          client_message_id: clientMessageId
        })
        if (this.activeConversationId === conversationId) {
          const index = this.messages.findIndex((item) => item.message_id === clientMessageId)
          if (index >= 0) this.messages.splice(index, 1, toChatMessage(result.user_message))
          if (!this.messages.some((item) => item.message_id === result.reply.message_id)) {
            this.messages.push({
              ...toChatMessage(result.reply),
              used_memory_ids: result.used_memory_ids,
              memory_mode: result.memory_mode
            })
          }
        }
        return result
      } catch (error) {
        const pending = this.messages.find((item) => item.message_id === clientMessageId)
        if (pending) pending.status = 'failed'
        throw error
      } finally {
        this.isSending = false
      }
    }
  }
})

if (import.meta.hot) {
  import.meta.hot.accept(acceptHMRUpdate(useAgentChatStore, import.meta.hot))
}
