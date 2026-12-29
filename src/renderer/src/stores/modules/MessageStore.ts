import { defineStore } from 'pinia'
import { Message } from '@/types/message'

// 聊天记录存储模块
interface PendingMessageInfo {
  id: string
  sentAt: number
  status: 0
  conversationId: string  // 如 "user_123" 或 "group_456"
  index: number       // 在messageMap数组中的位置
  message: Message   // 切换会话清理界面缓存后，仍能完成 ACK 和持久化。
}

// append 模式：总是追加消息到末尾
// reuse_if_exists 模式：如果消息已存在，则复用已有的消息（不重复添加）
type EnqueueMode = 'append' | 'reuse_if_exists'

// 未打开的会话只保留最新500条；打开的会话保留分页历史，离开后再回收。
const MAX_MESSAGES_PER_CONVERSATION = 500

export const messageInfo = defineStore('messageInfo', {
  state: () => {
    return {
      // 会话id当键，消息当值
      messageMap: {} as Record<string, Message[]>,
      activeConversationViews: {} as Record<string, number>,
      fileMessgaeMap: {} as Record<string, Message>,
      // 发送中的消息：用于超时检测
      pendingMessages: new Map<string, PendingMessageInfo>(),
      // 全局计时器
      timeoutTimer: null as ReturnType<typeof setInterval> | null,
      // 超时时间（毫秒）
      timeoutDuration: 5000,
      // 检查间隔（毫秒）
      checkInterval: 1000
    }
  },
  actions: {
    retainConversation(conversationId: string) {
      this.activeConversationViews[conversationId] = (this.activeConversationViews[conversationId] ?? 0) + 1
    },
    releaseConversation(conversationId: string) {
      const remaining = (this.activeConversationViews[conversationId] ?? 0) - 1
      if (remaining > 0) {
        this.activeConversationViews[conversationId] = remaining
      } else {
        delete this.activeConversationViews[conversationId]
        this._trimMessages(conversationId)
      }
    },
    loadMessageMap(conversationId: string, message: Message) {
      if (!this.messageMap[conversationId]) {
        this.messageMap[conversationId] = []
      }
      // ID 去重：避免 REST 拉取与 WS 推送并发时产生重复消息
      if (message.id && this.messageMap[conversationId].some(m => m.id === message.id)) {
        return
      }
      // 再添加消息，需要在头部拼接消息
      this.messageMap[conversationId].unshift(message)
      this._trimMessages(conversationId)
    },
    // New: batch load for history messages (more efficient than repeated unshift)
    batchLoadMessages(conversationId: string, messages: Message[]) {
      if (!this.messageMap[conversationId]) {
        this.messageMap[conversationId] = []
      }
      // ID 去重：过滤掉已存在的消息（REST 拉取与 WS 推送并发场景）
      const existingIds = new Set(this.messageMap[conversationId].map(m => m.id))
      const newMessages = messages.filter(m => !m.id || !existingIds.has(m.id))
      // Prepend all messages at once instead of repeated unshift
      this.messageMap[conversationId] = [...newMessages, ...this.messageMap[conversationId]]
      this._trimMessages(conversationId)
    },
    addMessageMap(conversationId: string, message: Message) {
      // 如果该会话ID还没有数组，先初始化一个空数组
      if (!this.messageMap[conversationId]) {
        this.messageMap[conversationId] = []
      }
      // 先从历史加载的同一条消息，收到确认后的推送时同步状态。
      const existing = message.id && this.messageMap[conversationId].find(m => m.id === message.id)
      if (existing) {
        if (message.sendStatus === 1) existing.sendStatus = 1
        return
      }
      // 再添加消息，需要在尾部拼接消息
      this.messageMap[conversationId].push(message)
      // 裁剪超量消息：保留最新的 MAX_MESSAGES_PER_CONVERSATION 条
      this._trimMessages(conversationId)
    },

    _trimMessages(conversationId: string) {
      if (this.activeConversationViews[conversationId]) return
      const messages = this.messageMap[conversationId]
      if (messages && messages.length > MAX_MESSAGES_PER_CONVERSATION) {
        this.messageMap[conversationId] = messages.slice(-MAX_MESSAGES_PER_CONVERSATION)
      }
    },

    _ensureMessageInMap(conversationId: string, message: Message, mode: EnqueueMode) {
      // 如果该会话ID还没有数组，先初始化一个空数组
      if (!this.messageMap[conversationId]) this.messageMap[conversationId] = []

      // 获得该会话的消息数组
      const messages = this.messageMap[conversationId]

      // 如果是“reuse_if_exists”模式，先检查是否已存在该消息
      if (mode === 'reuse_if_exists') {
        const existedIndex = messages.findIndex(m => m.id === message.id)
        // 直接返回该消息的索引
        if (existedIndex !== -1) {
          Object.assign(messages[existedIndex], message, { sendStatus: 0 })
          return existedIndex
        }
      }

      // 将新消息添加到数组末尾
      messages.push(message)
      this._trimMessages(conversationId)

      // 返回新消息在数组中的索引
      return this.messageMap[conversationId].length - 1
    },

    // ---- 通用“挂起 + 超时检测” ----
    _trackPending(messageId: string, conversationId: string, index: number) {
      this.pendingMessages.set(messageId, {
        id: messageId,
        sentAt: Date.now(),
        status: 0,
        conversationId,
        index,
        message: this.messageMap[conversationId][index]
      })
      this.startTimeoutChecker()
    },

    // 通用“发 WS（捕获异常）”
    _sendViaWs(wsType: number, payload: any, onError: (err: any) => void) {
      try {
        ; (window as any).wsApi.sendMessage(wsType, 0, payload)
      } catch (err) {
        onError(err)
      }
    },

    // 统一发送内核
    _sendOutgoing(
      message: Message,
      conversationId: string,
      opts: {
        wsType: number
        receiverIds?: string[]
        enqueueMode?: EnqueueMode
      }
    ) {
      // 默认使用 append 模式，只要 opts.enqueueMode 是 undefined 或 null，就使用 append
      const enqueueMode = opts.enqueueMode ?? 'append'

      // 如果是群聊，确保 receiverIds 存在
      const payload =
        opts.receiverIds && opts.receiverIds.length > 0
          ? { ...message, receiverIds: opts.receiverIds }
          : message
      payload.sendStatus = 0

      // 将消息添加到 messageMap 中，并获取其索引
      const index = this._ensureMessageInMap(conversationId, payload, enqueueMode)
      // 将消息添加到 pendingMessages 中，开始超时检测
      this._trackPending(payload.id, conversationId, index)

      // 发送 WS 消息，并在失败时标记消息为失败
      this._sendViaWs(opts.wsType, payload, () => {
        this.markMessageFailed(payload.id, '发送失败')
      })

      return payload.id
    },

    /**
     * 文本消息
     */
    sendMessage(message: Message, conversationId: string, receiverIds: string[] = []) {
      // 判断是群里还是单聊
      const isGroup = receiverIds.length > 0 || conversationId?.startsWith('g_')
      const wsType = isGroup ? 3 : 1
      return this._sendOutgoing(message, conversationId, {
        wsType,
        receiverIds,
        enqueueMode: 'append'
      })
    },

    /**
     * 文件消息
     * 和文本的差异：允许“复用已存在的消息”（HTTP 先插入 or UI 先插入的场景）
     */
    sendFileMessage(message: Message, conversationId: string, receiverIds: string[] = []) {
      const isGroup = receiverIds.length > 0 || conversationId?.startsWith('g_')
      const wsType = isGroup ? 3 : 1
      return this._sendOutgoing(message, conversationId, {
        wsType,
        receiverIds,
        enqueueMode: 'reuse_if_exists'
      })
    },

    /**
     * 系统消息
     *
     */
    sendSystemMessage(message: Message, conversationId: string, receiverIds: string[] = []) {
      const wsType = 12
      return this._sendOutgoing(message, conversationId, {
        wsType,
        receiverIds,
        enqueueMode: 'append'
      })
    },
    // 启动1秒轮询检查
    startTimeoutChecker() {
      if (this.timeoutTimer) return

      this.timeoutTimer = setInterval(() => {
        const now = Date.now()

        // 遍历所有发送中的消息
        for (const [messageId, pendingInfo] of this.pendingMessages) {
          // 检查是否超时
          if (now - pendingInfo.sentAt > this.timeoutDuration) {
            // 超时处理
            this.handleMessageTimeout(messageId, pendingInfo)
          }
        }

      }, this.checkInterval) // 1秒检查一次
    },
    /**
    * 处理消息超时
    */
    handleMessageTimeout(messageId: string, pendingInfo: PendingMessageInfo) {
      // 1. 从pendingMessages中移除
      this.pendingMessages.delete(messageId)

      // 2. 更新messageMap中的消息状态
      const message = this.messageMap[pendingInfo.conversationId]
        ?.find(item => item.id === messageId) || pendingInfo.message

      if (message) {
        message.sendStatus = 2
        ;(window as any).dbApi?.updateMessageInfo?.({ id: messageId }, { sendStatus: 2 })
      }

      // 3. 触发UI更新（显示感叹号）
      console.log(`消息 ${messageId} 发送超时`)

      // 4. 如果所有消息都处理完了，停止计时器
      if (this.pendingMessages.size === 0) {
        this.stopTimeoutChecker()
      }
    },
    /**
    * 停止超时检测器
    */
    stopTimeoutChecker() {
      if (this.timeoutTimer) {
        clearInterval(this.timeoutTimer)
        this.timeoutTimer = null
      }
    },
    /**
     * 收到服务端ACK
    */
    onReceiveAck(messageId: string) {
      const pendingInfo = this.pendingMessages.get(messageId)

      let message: Message | undefined

      if (pendingInfo) {
        // 正常 ACK：通过待确认记录找到会话
        message = this.messageMap[pendingInfo.conversationId]
          ?.find(item => item.id === messageId) || pendingInfo.message
      } else {
        // 迟到 ACK：通过临时 ID 查找缓存中的消息
        for (const messages of Object.values(this.messageMap)) {
          // 通过临时消息id遍历数组来获取该消息，而不是通过索引获取消息避免数组位置变化的影响
          message = messages.find(item => item.id === messageId)
          if (message) break
        }
      }

      // 从pendingMessages中移除
      this.pendingMessages.delete(messageId)

      // 如果所有消息都处理完了，停止计时器
      if (this.pendingMessages.size === 0) {
        this.stopTimeoutChecker()
      }

      // 消息可能已被用户删除
      if (!message) return

      message.sendStatus = 1

      console.log(`消息 ${messageId} 发送成功`)

      return message
    },
    /**
     * 收到服务端错误响应
     */
    onReceiveError(messageId: string, error: string) {
      this.markMessageFailed(messageId, error)
    },
    /**
     * 手动标记消息为失败
     */
    markMessageFailed(messageId: string, error: string) {
      const pending = this.pendingMessages.get(messageId)
      if (pending) pending.message.sendStatus = 2
      // 查找消息（可能在pendingMessages或messageMap中）
      for (const [sessionKey, messages] of Object.entries(this.messageMap)) {
        const index = messages.findIndex(msg => msg.id === messageId)
        if (index !== -1) {
          messages[index].sendStatus = 2
          break
        }
      }

      // 从pendingMessages中移除（如果存在）
      this.pendingMessages.delete(messageId)
      ;(window as any).dbApi?.updateMessageInfo?.({ id: messageId }, { sendStatus: 2 })
      if (this.pendingMessages.size === 0) this.stopTimeoutChecker()
    },
    clearConversationMessages(conversationId: string) {
      if (this.messageMap[conversationId]) {
        delete this.messageMap[conversationId]
        console.info(`已清空会话 ${conversationId} 的消息缓存`)
      }
    },
    // 清空所有消息缓存
    clearAllMessages() {
      this.messageMap = {}
      console.info('已清空所有消息缓存')
    },
    // 删除一条消息
    deleteMessage(conversationId: string, messageId: string) {
      // 显式删除同时释放待确认引用；清理界面缓存则仍保留 ACK 跟踪。
      this.pendingMessages.delete(messageId)
      if (this.pendingMessages.size === 0) this.stopTimeoutChecker()
      if (this.messageMap[conversationId]) {
        this.messageMap[conversationId] = this.messageMap[conversationId].filter(
          (msg) => msg.id !== messageId
        )
      }
    },
    // 添加文件消息（临时存储，用于上传完成后发送 WS）
    addFileMessage(messageId: string, message: Message) {
      this.fileMessgaeMap[messageId] = message
    },
    // 获取文件消息
    getFileMessage(messageId: string) {
      return this.fileMessgaeMap[messageId]
    },
    // 补充文件信息的路径
    addFileUrl(messageId: string, remoteUrl: string, remotePath?: string | null) {
      if (this.fileMessgaeMap[messageId]) {
        this.fileMessgaeMap[messageId].remoteUrl = remoteUrl
        this.fileMessgaeMap[messageId].remotePath = remotePath
      }
    },
    // 移除文件消息缓存（文件发送完成后调用）
    removeFileMessage(messageId: string) {
      delete this.fileMessgaeMap[messageId]
    }
  }
})
