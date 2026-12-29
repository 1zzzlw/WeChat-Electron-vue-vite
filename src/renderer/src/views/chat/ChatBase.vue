<template>
  <div class="chat-count">
    <ChatHeader :conversation="conversation" />
    <div v-if="searchMessageId" class="search-history-banner"><span>正在查看搜索记录</span><el-button link @click="returnToLatest">返回最新消息</el-button></div>
    <div class="chat-content" @load.capture="followMessageMedia" @loadedmetadata.capture="followMessageMedia">
      <el-scrollbar ref="scrollbarRef" @scroll="handleScroll" noresize style="height: 100%; width: 100%">
        <div class="chat-message" :class="{ 'search-match': String(message.id) === searchMessageId }" v-for="(message, index) in messageArr" :key="message.id" :id="`message${message.id}`">
          <!-- 展示时间 -->
          <ChatMessageTime :dataTime="message.sendTime"
            v-if="index > 0 && dayjs(message.sendTime).diff(dayjs(messageArr[index - 1].sendTime)) >= 300000">
          </ChatMessageTime>
          <!-- 展示系统消息 -->
          <ChatMessageSystem v-if="message.msgType === 99" :message="message">
          </ChatMessageSystem>
          <!-- 自己发送的消息 -->
          <div v-if="String(message.senderId) === String(userId) && message.msgType !== 99">
            <div class="chat-list-right">
              <img :src="avatarUrl" class="list-image" />
              <ContextMenu :menu="[
                { label: '复制' },
                { divider: true },
                { label: '收藏' },
                { label: '撤回' },
                { label: '引用' },
                { label: '查看回复' },
                ...(message.msgType === 1 && message.sendStatus === 1 ? [{ label: '整理成动态' }] : []),
                { divider: true },
                { label: '删除' },
              ]"
                @select="(item) => handleChoice(item, message.id, message.content, message.msgType, message.remoteUrl, message.fileName)">
                <div v-if="message.msgType === 1" class="chat-bubble right-bubble">
                  <div v-if="message.quoteMsgId" class="quote-block">
                    <div class="quote-block-text">{{ getQuoteDisplayText(message) }}</div>
                  </div>
                  <div> {{ message.content }} </div>
                </div>
                <MessageContentManage v-else v-bind="message" :isUpload="true" :group-file="conversation.type === 1"
                  @retry-file="retryFile(message)" />
                <div v-if="message.sendStatus === 0 && mediaUploadLabel(message)" class="media-upload-status">
                  {{ mediaUploadLabel(message) }}
                </div>
                <div class="icon send-load" v-if="message.sendStatus === 0 && message.msgType !== 5 && !mediaUploadLabel(message)" title="等待服务器确认消息">
                  <el-icon>
                    <Loading />
                  </el-icon>
                </div>
                <div class="icon send-failed" v-if="message.sendStatus === 2">
                  <el-icon>
                    <WarningFilled />
                  </el-icon>
                </div>
              </ContextMenu>
            </div>
          </div>
          <!-- 对方发送的消息 -->
          <div v-else-if="message.msgType !== 99">
            <div class="chat-list-left">
              <img :src="getAvatarForSender(message.senderId)" class="list-image" />
              <div class="msg">
                <div v-if="getNameForSender(message.senderId)" class="left-name">
                  {{ getNameForSender(message.senderId) }}
                </div>
                <ContextMenu :menu="[
                  { label: '复制' },
                  { divider: true },
                  { label: '收藏' },
                  { label: '引用' },
                  { label: '查看回复' },
                  { divider: true },
                  { label: '删除' },
                ]"
                  @select="(item) => handleChoice(item, message.id, message.content, message.msgType, message.remoteUrl, message.fileName)">
                  <div v-if="message.msgType === 1" class="chat-bubble left-bubble">
                    <div v-if="message.quoteMsgId" class="quote-block">
                      <div class="quote-block-text">{{ getQuoteDisplayText(message) }}</div>
                    </div>
                    <div> {{ message.content }} </div>
                  </div>
                  <MessageContentManage v-else v-bind="message" :isUpload="false" :group-file="conversation.type === 1" />
                </ContextMenu>
              </div>
            </div>
          </div>
        </div>
      </el-scrollbar>
    </div>
    <FilePreviewView v-if="fileInfoList.length > 0" :fileInfoList="fileInfoList" @delete-file="handleDeleteFile" />
    <!-- 引用消息预览 -->
    <div v-if="quoteMessage" class="quote-preview">
      <div class="quote-preview-content">
        <span class="quote-preview-label">引用</span>
        <span class="quote-preview-text">{{ getMessageSnapshot(quoteMessage) }}</span>
      </div>
      <el-icon class="quote-preview-close" @click="quoteMessage = null">
        <Close />
      </el-icon>
    </div>
    <VoiceRecorderPanel v-if="voiceVisible" :key="effectiveConvId" :send-recording="sendVoiceRecording" @close="voiceVisible = false" />
    <div class="chat-tool">
      <el-popover placement="top" trigger="click"
        popper-style="width: 300px; height: 300px; display: flex; flex-wrap: wrap; overflow-y: auto; scrollbar-width: none; padding-left: 6px;">
        <div class="emoji-btn" @click="handlerEmoji(emoji.icon)" v-for="(emoji, index) in emojis.list" :key="index"
          :title="emoji.name">
          {{ emoji.icon }}
        </div>
        <template #reference>
          <el-button :icon="Eleme" size="large" square></el-button>
        </template>
      </el-popover>
      <el-button :icon="Folder" size="large" square aria-label="添加附件" title="添加附件" @click="selectFile"></el-button>
      <el-button :icon="Microphone" size="large" square title="发送语音" :class="{ 'voice-tool-active': voiceVisible }"
        :aria-pressed="voiceVisible" @click="voiceVisible = !voiceVisible"></el-button>
      <el-button :icon="Scissor" size="large" square :disabled="capturing" title="截图" @click="captureBtn"></el-button>
      <el-button :icon="VideoCamera" size="large" square></el-button>
      <el-button :icon="Money" size="large" square class="red-packet-btn" title="发红包"
        @click="showRedPacketDialog = true"></el-button>
    </div>
    <form class="chat-input">
      <el-input v-model="messageText" type="textarea" :rows="4" resize="none" placeholder="请输入消息" spellcheck="false"
        clearable @keydown.enter="handleEnterMessage" />
    </form>
    <div class="sendButton">
      <el-button type="primary" @click="sendMessage">{{ fileInfoList.length ? `发送 (${fileInfoList.length})` : '发送' }}</el-button>
    </div>
  </div>

  <!-- 发红包对话框 -->
  <SendRedPacket v-model:visible="showRedPacketDialog" @send="handleSendRedPacket" />
  <el-dialog v-model="showReplies" title="消息回复" class="message-replies-dialog" width="min(540px, 92vw)" append-to-body>
    <div class="reply-source">
      <span>原消息</span>
      <p class="reply-origin">{{ replyOrigin }}</p>
    </div>
    <div v-loading="repliesLoading" class="thread-reply-list">
      <el-alert v-if="repliesError" :title="repliesError" type="error" :closable="false" />
      <p v-else-if="!repliesLoading && !replies.length" class="thread-empty">还没有人引用这条消息。</p>
      <div v-for="reply in replies" :key="reply.id" class="thread-reply">
        <el-avatar :size="34" :src="String(reply.senderId) === String(userId) ? avatarUrl : getAvatarForSender(reply.senderId)">
          {{ getReplyAuthor(reply.senderId).slice(0, 1) }}
        </el-avatar>
        <div class="thread-reply-body">
          <div class="thread-reply-meta">
            <strong>{{ getReplyAuthor(reply.senderId) }}</strong>
            <time v-if="reply.sendTime">{{ dayjs(reply.sendTime).format('MM-DD HH:mm') }}</time>
          </div>
          <div v-if="reply.msgType === 1" class="reply-origin">{{ reply.content }}</div>
          <MessageContentManage v-else v-bind="reply" :isUpload="String(reply.senderId) === String(userId)" />
        </div>
      </div>
    </div>
    <template v-if="moreReplies || repliesError" #footer>
      <el-button size="small" :loading="repliesLoading" @click="loadReplies">
        {{ repliesError ? '重新加载' : '查看更多回复' }}
      </el-button>
    </template>
  </el-dialog>

</template>

<script setup lang="ts">
import { computed, nextTick, ref, watch, onUnmounted, toRaw } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import emojis from '@/emoji/emoji'
import { sendMessageApi, recallMessageApi, messageRepliesApi } from '@/api/Message'
import { saveFavoriteApi } from '@/api/Favorites'
import { messageInfo } from '@/stores/modules/MessageStore'
import dayjs from 'dayjs'
import { Conversation, initConversation } from '@/types/conversation'
import { FileBaseInfo, FileUploadStatusInfo } from '@/types/fileBaseInfo'
import { statusMap } from '@/utils/constants'
import { conversationInfo } from '@/stores/modules/ConversationStore'
import { friendInfo } from '@/stores/modules/ContactListStore'
import { fileStatusListInfo } from '@/stores/modules/FileStatusInfoStore'
import { Eleme, Folder, Scissor, VideoCamera, Close, Loading, WarningFilled, Money, Microphone } from '@element-plus/icons-vue'
import { ElMessage } from 'element-plus'
import { groupMemberInfo } from '@/stores/modules/GroupMemberStore'
import { getGroupMemberListApi } from '@/api/Conversation'
import MessageContentManage from '@/components/MessageContentManage.vue'
import FilePreviewView from '@/components/FilePreviewView.vue'
import ChatHeader from '@/components/ChatHeader.vue'
import { getMessageList, saveSentMessage, saveLoadMessage, updateConversation, updateMessage, addFavorites, deleteMessage } from '@/db/dualDB'
import { Message } from '@/types/message'
import { Snowflake } from '@theinternetfolks/snowflake'
import ContextMenu from '@/components/ContextMenu.vue'
import ChatMessageTime from '@/components/ChatMessageTime.vue'
import ChatMessageSystem from '@/components/ChatMessageSystem.vue'
import { createSystemMessagePack, createContentJson } from '@/utils/systemMessageUtil'
import { SystemMsgSubType, getSystemMsgText } from '@/utils/constants'
import { useChatScroll } from '@/composables/useChatScroll'
import SendRedPacket from '@/components/SendRedPacket.vue'
import { sendRedPacketApi } from '@/api/RedPacket'
import VoiceRecorderPanel from '@/components/VoiceRecorderPanel.vue'
import type { VoiceRecording } from '@/types/voice'
import { sendUploadedFileIfReady } from '@/handlers/fileTransferHandlers'
import { useConversationRead } from '@/composables/useConversationRead'
import emitter from '@/utils/mitt'

// Props
const props = withDefaults(defineProps<{
  conversation: Conversation
  userId: string | number
  avatarUrl: string
  /** 根据发送者ID获取头像（群聊用） */
  getSenderAvatar?: (senderId: string | number) => string
  /** 根据发送者ID获取名称（群聊用） */
  getSenderName?: (senderId: string | number) => string | undefined
  /** 独立窗口模式下传入的会话ID（可选，优先级高于 route.query） */
  convId?: string
}>(), {
  getSenderAvatar: undefined,
  getSenderName: undefined,
  convId: undefined
})

const emit = defineEmits<{
  (e: 'red-packet'): void
}>()

// Stores
const route = useRoute()
const router = useRouter()
const searchMessageId = computed(() => typeof route.query.messageId === 'string' ? route.query.messageId : '')
const locatingSearch = ref(false)
const returnToLatest = () => router.replace({ path: route.path, query: { ...route.query, messageId: undefined } })
const messageStore = messageInfo()
const conversationStore = conversationInfo()
const groupMemberStore = groupMemberInfo()
const fileStatusListInfoStore = fileStatusListInfo()
const friendInfoStore = friendInfo()

// 媒体上传期间只展示上传进度；完成后才显示 WS 等待确认图标。
const mediaUploadLabel = (message: Message) => {
  if (![2, 3].includes(message.msgType) || !message.fileId) return ''
  const upload = fileStatusListInfoStore.getFileUploadUpdateInfo(String(message.id))
  if (upload?.uploadStatus !== statusMap.uploading.value) return ''
  if (upload.pause) return '上传已暂停'
  const progress = Math.min(100, Math.max(0, Math.round(upload.uploadProgress || 0)))
  return progress === 100 ? '正在合并文件…' : `上传中 ${progress}%`
}

// 消息分页配置
const messagePageInfo = {
  pageTotal: 0,
  pageNO: 0,
  maxMessageId: null as string | null,
  noData: false
}
let messageLoadVersion = 0

// 响应式状态
const messageText = ref('')
const scrollbarRef = ref()
const fileInfoList = ref<FileBaseInfo[]>([])
const quoteMessage = ref<Message | null>(null)
const showRedPacketDialog = ref(false)
const voiceVisible = ref(false)

// 计算属性
const effectiveConvId = computed(() => {
  return props.convId || (route.query.conversationId as string)
})

watch(effectiveConvId, () => { voiceVisible.value = false })

const messageArr = computed(() => {
  const convId = effectiveConvId.value
  return messageStore.messageMap[convId] || []
})

useConversationRead(effectiveConvId, messageArr)

let retainedConversationId: string | undefined
watch(effectiveConvId, (conversationId) => {
  if (retainedConversationId) messageStore.releaseConversation(retainedConversationId)
  retainedConversationId = conversationId || undefined
  if (retainedConversationId) messageStore.retainConversation(retainedConversationId)
}, { immediate: true, flush: 'sync' })

// 头像/名称辅助
function getAvatarForSender(senderId: string | number): string {
  if (props.getSenderAvatar) return props.getSenderAvatar(senderId)
  return props.conversation.avatar || ''
}

function getNameForSender(senderId: string | number): string | undefined {
  if (props.getSenderName) return props.getSenderName(senderId)
  // 单聊显示对方名称；群聊由 getSenderName 提供
  if (props.conversation.type === 0) {
    return props.conversation.remark || props.conversation.name
  }
  // 群聊但未提供 getSenderName 时不显示名称
  return undefined
}

// 红包操作
const handleSendRedPacket = async (data: { amount: number; count: number; blessing: string; type: number }) => {
  const convId = effectiveConvId.value
  const isPrivate = props.conversation.type === 0
  const receiverId = props.conversation.targetId || ''

  // 1. 预先生成消息ID（雪花ID），用于双向关联：
  //    - message.red_packet_id → red_packet.id
  //    - red_packet.message_id → message.id
  const messageId = String(Snowflake.generate())

  // 2. 创建消息包（先准备好，拿到 redPacketId 后再发送）
  const messagePack = createMessagePack(receiverId, convId, 6, '[红包]', null)
  messagePack.id = messageId  // 覆盖 createMessagePack 内部生成的ID

  try {
    // 3. 调后端创建红包，传入 messageId
    const res = await sendRedPacketApi({
      messageId: messageId,
      conversationId: convId,
      receiverId: receiverId,
      totalAmount: (data.amount / 100).toFixed(2),  // 分 -> 元
      totalCount: data.count,
      type: data.type ?? 0,
      greeting: data.blessing
    })
    // axios拦截器已处理ID字符串化，直接使用
    const redPacketId = res.data?.id
    if (!redPacketId) {
      ElMessage.error(res.msg || '红包发送失败')
      return
    }
    messagePack.redPacketId = String(redPacketId)

    if (!isPrivate) {
      messagePack.receiverIds = (
        groupMemberStore.groupMemberMap[convId]
          ?.filter((item) => item.userId !== props.userId)
          .map((item) => item.userId) || []
      ) as string[]
    }

    // 4. 发送消息（content='[红包]', redPacketId=红包ID）
    messageStore.sendMessage(messagePack, convId, messagePack.receiverIds || [])
    updateConversationInfo(messagePack)
    nextTick(() => scrollToBottom())
  } catch (e) {
    ElMessage.error('发红包失败，请检查余额')
  }
}

// 文件操作
const selectFile = async () => {
  const file = await (window as any).uploadFileApi.selectFile('uploadFile')
  if (!file) return
  if (fileInfoList.value.length >= 3) {
    ElMessage.error('最多3个文件')
    return
  }
  fileInfoList.value.push({
    previewPath: file.previewPath,
    previewUrl: file.previewUrl,
    fileId: file.fileId,
    fileName: file.fileName,
    fileSize: file.fileSize,
    fileType: file.fileType,
    content: file.content,
    localPath: file.localPath,
    remotePath: '',
  })
}

const handleDeleteFile = (fileId: string) => {
  fileInfoList.value = fileInfoList.value.filter(file => file.fileId != fileId)
}

// Emoji
const handlerEmoji = (emoji: any) => {
  messageText.value += emoji
}

// 每个聊天组件只注册一次，并在卸载时清理；取消截图不会遗留 once 监听。
const capturing = ref(false)
let captureConversationId: string | null = null
const removeCaptureListener = (window as any).chatToolApi.onCaptureResult((result: any) => {
  capturing.value = false
  const conversationId = captureConversationId
  captureConversationId = null
  if (result.error) { ElMessage.error(result.error); return }
  if (!result.ok || !result.fileInfo) return
  if (conversationId && conversationId !== effectiveConvId.value) {
    ElMessage.info('会话已切换，截图已保存到图片目录')
    return
  }
  if (fileInfoList.value.length >= 3) { ElMessage.error('最多3个文件，截图已保存到图片目录'); return }
  const fileInfo = result.fileInfo
  fileInfoList.value.push({
    previewPath: fileInfo.previewPath, previewUrl: fileInfo.previewUrl, fileId: fileInfo.fileId, fileName: fileInfo.fileName,
    fileSize: fileInfo.fileSize, fileType: 2, content: fileInfo.content || '[照片]',
    localPath: fileInfo.localPath, remotePath: ''
  })
  ElMessage.success('截屏已添加到文件列表')
})

const captureBtn = async () => {
  if (capturing.value) return
  if (fileInfoList.value.length >= 3) { ElMessage.error('最多3个文件'); return }
  capturing.value = true
  captureConversationId = effectiveConvId.value as string
  try {
    const result = await (window as any).chatToolApi.openCapture()
    if (!result.ok) { capturing.value = false; captureConversationId = null }
  } catch (error) {
    capturing.value = false
    captureConversationId = null
    ElMessage.error('无法打开截图，请重试')
  }
}

const trackFileUpload = (message: Message, fileId: string) => {
  const messageId = String(message.id)
  // 预存完成前保留独立的待发送项，秒传回调可能比 REST 更早到达。
  messageStore.addFileMessage(messageId, { ...message, remoteUrl: null })
  const fileStatusInfo: FileUploadStatusInfo = {
    fileId, chunkCount: 0, uploadStatus: statusMap.uploading.value,
    uploadProgress: 0, uploadSpeed: 0, pause: false
  }
  fileStatusListInfoStore.addFileUploadUpdateInfo(messageId, fileStatusInfo)
  return fileStatusListInfoStore.getFileUploadUpdateInfo(messageId)
}

// 录音、附件复用同一文件消息流程；先登记消息，防止小文件上传回调先到。
const sendFile = async (file: FileBaseInfo, convId: string, receiverId: string | number, receiverIds: string[]) => {
  const messagePack = createMessagePack(receiverId, convId, file.fileType, file.content, file)
  messagePack.receiverIds = receiverIds
  const messageId = String(messagePack.id)
  const fileStatusInfo = trackFileUpload(messagePack, file.fileId)
  try {
    const { minioFilePath, chunkCount } = await (window as any).uploadFileApi.uploadFile({ ...toRaw(file), messageId })
    messagePack.remotePath = minioFilePath
    fileStatusInfo.chunkCount = chunkCount
    await sendApi(messagePack)
  } catch (error) {
    messageStore.removeFileMessage(messageId)
    fileStatusListInfoStore.updateFileUploadStatus(messageId, statusMap.fail.value, 0)
    throw error
  }
}

const retryFile = async (message: Message) => {
  const messageId = String(message.id)
  const { conversationId, fileId, fileName, fileSize, localPath, remotePath, remoteUrl } = message
  if (message.sendStatus !== 2 || messageStore.getFileMessage(messageId) ||
    !fileId || !localPath || !remotePath || !remoteUrl || !canSendTo(message.receiverId)) return

  const isGroup = props.conversation.type === 1
  const fileStatusInfo = trackFileUpload(message, fileId)
  message.sendStatus = 0
  try {
    await updateMessage({ id: messageId }, { sendStatus: 0 })
    if (isGroup) await getGroupMemberList(conversationId)
    const pending = messageStore.getFileMessage(messageId)
    if (!pending) return
    pending.receiverIds = isGroup ? (groupMemberStore.groupMemberMap[conversationId] ?? [])
      .map(member => String(member.userId)).filter(id => id !== String(props.userId)) : []
    // 同一条消息继续使用原来的文件路径和上传任务 ID。
    const result = await (window as any).uploadFileApi.uploadFile({
      fileId, fileName, fileSize, localPath, fileType: message.msgType, messageId, resume: true
    })
    if (result.minioFilePath !== remotePath) throw new Error('续传文件的地址已变化，请重新发送')
    fileStatusInfo.chunkCount = result.chunkCount
    messageStore.addFileUrl(messageId, remoteUrl, remotePath)
    void sendUploadedFileIfReady(messageId)
  } catch (error) {
    messageStore.removeFileMessage(messageId)
    fileStatusListInfoStore.updateFileUploadStatus(messageId, statusMap.fail.value, 0)
    messageStore.markMessageFailed(messageId, '无法续传文件')
    message.sendStatus = 2
    ElMessage.error(error instanceof Error ? error.message : '无法续传文件')
  }
}

const canSendTo = (receiverId: string | number) => {
  if (props.conversation.type !== 0) return true
  const relation = friendInfoStore.friendInfoMap[receiverId]?.relationStatus
  if (relation === 2 || relation === 3) {
    ElMessage.warning(relation === 2 ? '对方已被你拉黑，无法发送消息' : '消息已发出，但被对方拒收了')
    return false
  }
  return true
}

const sendVoiceRecording = async (recording: VoiceRecording) => {
  const convId = effectiveConvId.value
  const isPrivate = props.conversation.type === 0
  const receiverId = isPrivate ? props.conversation.targetId || '' : convId
  if (!canSendTo(receiverId)) throw new Error('当前好友关系不允许发送语音')
  const receiverIds = isPrivate ? [] : (groupMemberStore.groupMemberMap[convId] || [])
    .filter(item => String(item.userId) !== String(props.userId)).map(item => String(item.userId))
  const file = await (window as any).uploadFileApi.saveVoiceRecording(recording)
  if (convId !== effectiveConvId.value) throw new Error('会话已切换，语音未发送')
  await sendFile(file, convId, receiverId, receiverIds)
}

// 发送消息
const handleEnterMessage = (e: KeyboardEvent) => {
  if (e.shiftKey) return
  e.preventDefault()
  sendMessage()
}

const sendMessage = async () => {
  if (searchMessageId.value) await returnToLatest()
  const convId = effectiveConvId.value
  const content = messageText.value
  const isPrivate = props.conversation.type === 0
  const receiverId = isPrivate ? props.conversation.targetId || '' : convId

  if (!canSendTo(receiverId)) return

  // 获取接收者ID列表
  const receiverIds = isPrivate ? [] : (
    groupMemberStore.groupMemberMap[convId]
      ?.filter((item) => item.userId !== props.userId)
      .map((item) => item.userId) || []
  )

  //  处理文件消息
  if (fileInfoList.value.length > 0) {
    const files = fileInfoList.value.splice(0)
    for (const file of files) {
      try {
        await sendFile(file, convId, receiverId, receiverIds as string[])
      } catch (error) {
        ElMessage.error(error instanceof Error ? error.message : '文件发送失败')
      }
    }
    quoteMessage.value = null
  }

  // 处理文本消息
  if (content !== '') {
    messageText.value = ''
    const messagePack = createMessagePack(receiverId as string, convId, 1, content, null)
    quoteMessage.value = null

    messageStore.sendMessage(messagePack, convId, receiverIds as string[])
    updateConversationInfo(messagePack)

    await nextTick()
    scrollToBottom()
  }
}

const sendApi = (messagePack: Message) => {
  // 本地文件预览地址仅供发送者界面使用，不提交到 HTTP 预存接口。
  const metadata = { ...messagePack }
  delete metadata.previewUrl
  return sendMessageApi(metadata).then(async (res) => {
    if (res.data) {
      const message = res.data
      const remoteUrl = message.remoteUrl
      if (typeof remoteUrl !== 'string' || !remoteUrl) throw new Error('文件消息缺少下载地址')

      messagePack.remoteUrl = remoteUrl
      messageStore.addMessageMap(messagePack.conversationId, messagePack)

      // 文件消息立即持久化到本地数据库，防止切换路由后上传组件消失
      await saveSentMessage({ ...messagePack, receiverIds: [] })

      conversationStore.setConversationMap(messagePack.conversationId, {
        latestMsg: messagePack.content,
        latestMsgTime: dayjs(messagePack.sendTime).format('HH:mm:ss')
      })

      const condition = { id: messagePack.conversationId }
      const data = {
        latestMsg: messagePack.content,
        latestMsgTime: messagePack.sendTime
      }
      updateConversation(condition, data)

      await nextTick()
      scrollToBottom()
      messageStore.addFileUrl(String(messagePack.id), remoteUrl, messagePack.remotePath)
      void sendUploadedFileIfReady(String(messagePack.id))
    } else {
      throw new Error('文件消息未保存，请重试')
    }
  })
}

const updateConversationInfo = (messagePack: Message) => {
  const condition = { id: messagePack.conversationId }
  const data = {
    latestMsg: messagePack.content,
    latestMsgTime: messagePack.sendTime
  }
  // 更新本地数据库的会话最新消息展示
  updateConversation(condition, data)
  // 更新缓存中的会话最新消息展示
  conversationStore.setConversationMap(messagePack.conversationId, {
    latestMsg: messagePack.content,
    latestMsgTime: dayjs(messagePack.sendTime).format('HH:mm:ss')
  })
}

// 引用相关
const getMessageSnapshot = (msg: Message): string => {
  if (!msg) return ''
  if (msg.msgType === 1) return msg.content?.substring(0, 60) || ''
  if (msg.msgType === 2) return '[图片]'
  if (msg.msgType === 3) return '[视频]'
  if (msg.msgType === 4) return '[语音]'
  if (msg.msgType === 5) return `[文件] ${msg.fileName || ''}`
  if (msg.msgType === 6) return '[红包]'
  return msg.content?.substring(0, 60) || '[消息]'
}

const getQuoteDisplayText = (message: Message) => {
  const quoteMsgId = message.quoteMsgId
  if (!quoteMsgId) return ''
  if (message.quoteContent) return message.quoteContent
  const convId = props.conversation.id as string
  const messages = messageStore.messageMap[convId] || []
  const quoted = messages.find(m => String(m.id) === String(quoteMsgId))
  if (!quoted) return '[原消息已删除]'
  return getMessageSnapshot(quoted)
}

// 消息包装
function createMessagePack(receiverId: string | number, convId: string, msgType: number, content: string, file: any) {
  let fileId = ''
  let fileName = ''
  let fileSize = 0
  let localPath = ''
  let remotePath = ''
  if (file != null) {
    ({ fileId, fileName, fileSize, localPath, remotePath } = file)
  }
  const sendTimeStamp = dayjs().valueOf()
  const sendTime = dayjs(sendTimeStamp).format('YYYY-MM-DD HH:mm:ss')
  const snowId = Snowflake.generate()

  const messagePack: Message = {
    id: snowId,
    senderId: props.userId,
    conversationId: convId,
    receiverId: receiverId,
    msgType: msgType,
    content: content,
    sendStatus: 0,
    sendTime: sendTime,
    fileId: fileId,
    fileName: fileName,
    fileSize: fileSize,
    localPath: localPath,
    previewUrl: file?.previewUrl || '',
    remotePath: remotePath,
    quoteMsgId: quoteMessage.value ? quoteMessage.value.id as unknown as number : null,
    quoteContent: quoteMessage.value ? getMessageSnapshot(quoteMessage.value) : null,
    quoteMsgType: quoteMessage.value ? quoteMessage.value.msgType : null
  }
  return messagePack
}

// 右键菜单
const showReplies = ref(false)
const getReplyAuthor = (senderId: string | number) =>
  String(senderId) === String(props.userId) ? '我' : getNameForSender(senderId) || '群成员'
const replies = ref<Message[]>([])
const repliesLoading = ref(false)
const repliesError = ref('')
const moreReplies = ref(false)
const replyOrigin = ref('')
let replyRootId = ''
let replyRequestVersion = 0

const loadReplies = async () => {
  const version = ++replyRequestVersion
  repliesLoading.value = true
  repliesError.value = ''
  try {
    // 引用关系由服务器分页查询，能覆盖本机还没加载到的历史消息。
    const cursor = replies.value.at(-1)?.id
    const response = await messageRepliesApi(replyRootId, cursor)
    if (version !== replyRequestVersion) return
    if (response.code !== 1) throw new Error(response.msg || '无法加载回复')
    replies.value.push(...response.data)
    moreReplies.value = response.data.length === 50
  } catch (error) {
    if (version === replyRequestVersion) repliesError.value = error instanceof Error ? error.message : '无法加载回复'
  } finally {
    if (version === replyRequestVersion) repliesLoading.value = false
  }
}

watch(() => props.conversation.id, () => {
  showReplies.value = false
  replyRequestVersion++
})

const handleChoice = async (item: any, messageId: string, messageContent: string, msgType: number, remoteUrl: any, fileName: any) => {
  switch (item.label) {
    case '查看回复': {
      const root = messageArr.value.find(message => String(message.id) === String(messageId))
      if (!root || root.sendStatus !== 1) {
        ElMessage.info('消息发送成功后可以查看回复')
        break
      }
      replyRootId = String(messageId)
      replyOrigin.value = msgType === 1 ? messageContent : getMessageSnapshot(root)
      replies.value = []
      moreReplies.value = false
      showReplies.value = true
      void loadReplies()
      break
    }
    case '整理成动态': {
      const message = messageArr.value.find(entry => String(entry.id) === String(messageId))
      // 只把本人选中的文字交给编辑器，公开发布仍由用户确认。
      if (message?.msgType === 1 && String(message.senderId) === String(props.userId)) {
        ;(window as any).windowToolApi.createNewWindow('createMomentView', { draftText: message.content })
      }
      break
    }
    case '复制': {
      (window as any).chatToolApi.copyFile(messageContent, remoteUrl, msgType, fileName)
      break
    }
    case '收藏': {
      const convId = props.conversation.id as string
      const messages = messageStore.messageMap[convId] || []
      const msg = messages.find(m => String(m.id) === String(messageId))
      if (!msg) {
        ElMessage.warning('消息不存在')
        break
      }
      try {
        const username = await (window as any).userInfoApi.storeGetUserInfo('username')
        let content = ''
        if (msg.msgType === 1) {
          const text = msg.content || ''
          content = `<p>${text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\n/g, '<br>')}</p>`
        } else {
          content = msg.remoteUrl || msg.localPath || msg.content || ''
        }
        const favoritesPack = {
          userId: String(props.userId),
          title: msg.msgType === 1 ? (msg.content?.substring(0, 20) || '文本消息') : (msg.fileName || '文件消息'),
          content: content,
          sourceUsername: String(msg.senderId) === String(props.userId)
            ? username
            : (props.conversation.type === 0 ? props.conversation.remark || props.conversation.name : '群成员'),
          type: msg.msgType,
        }
        const result = await addFavorites([favoritesPack])
        if (result && result.success === false) {
          ElMessage.error('收藏失败：' + (result.error || '未知错误'))
        } else {
          ElMessage.success('已收藏')
          saveFavoriteApi({
            title: favoritesPack.title,
            content: favoritesPack.content,
            sourceUsername: favoritesPack.sourceUsername,
            type: favoritesPack.type
          }).catch(err => {
            console.warn('收藏同步到服务端失败（本地已保存）:', err)
          })
        }
      } catch (error) {
        console.error('收藏失败:', error)
        ElMessage.error('收藏失败，请重试')
      }
      break
    }
    case '撤回': {
      const convId = props.conversation.id as string
      const isGroup = props.conversation.type === 1

      const res: any = await recallMessageApi({
        conversationId: convId,
        messageId: messageId
      })
      if (res?.code !== 1) {
        ElMessage.error('撤回失败')
        break
      }

      messageStore.deleteMessage(convId, messageId)
      deleteMessage(convId, messageId)

      const receiverIds = isGroup
        ? (groupMemberStore.groupMemberMap[convId]
          ?.filter((m: any) => String(m.userId) !== String(props.userId))
          .map((m: any) => String(m.userId)) || [])
        : [String(props.conversation.targetId)]

      const myName = await (window as any).userInfoApi.storeGetUserInfo('username')
      const tpl = getSystemMsgText(SystemMsgSubType.RECALL, { name: myName })
      const content = createContentJson(tpl, myName, props.userId, props.conversation.name, messageId)
      const receiverId = isGroup ? convId : String(props.conversation.targetId)

      const systemMessagePack = await createSystemMessagePack(
        receiverId, convId, SystemMsgSubType.RECALL, content, receiverIds
      )
      messageStore.sendSystemMessage(systemMessagePack as Message, convId, receiverIds as string[])
      break
    }
    case '引用': {
      const convId = props.conversation.id as string
      const messages = messageStore.messageMap[convId] || []
      const msg = messages.find(m => String(m.id) === String(messageId))
      if (msg) {
        quoteMessage.value = msg
        await nextTick()
        const textarea = document.querySelector('.chat-input textarea') as HTMLTextAreaElement
        textarea?.focus()
      }
      break
    }
    case '删除': {
      const condition = { id: messageId }
      const data = { isDeleted: 1 }
      updateMessage(condition, data)
      messageStore.deleteMessage(props.conversation.id, messageId)
      break
    }
  }
}

// 滚动 
const { scrollToBottom, handleScroll, loading, noMore, isNearBottom } = useChatScroll(
  scrollbarRef,
  {
    canLoadMore: () => !locatingSearch.value && !noMore.value && messagePageInfo.pageNO > 0,
    onLoadMore: async () => { await loadMessage(effectiveConvId.value) },
    getFirstMessageId: () => messageArr.value.at(0)?.id,
    getLastMessageId: () => messageArr.value.at(-1)?.id
  }
)

// 新消息追加后跟到最新一条；向头部加载历史、ACK 更新 ID 不触发滚动。
watch(
  () => [effectiveConvId.value, messageArr.value.length, messageArr.value.at(-1)?.id] as const,
  async ([conversationId, count, lastId], [previousId, previousCount, previousLastId]) => {
    if (searchMessageId.value || conversationId !== previousId || count <= previousCount || !lastId || lastId === previousLastId) return
    await nextTick()
    if (conversationId === effectiveConvId.value) scrollToBottom()
  },
  { flush: 'post' }
)

// 图片和媒体元数据可能晚于消息 DOM 到达，仍在底部时继续跟随高度变化。
function followMessageMedia() {
  if (!searchMessageId.value && isNearBottom.value && !loading.value) scrollToBottom()
}

// 加载数据 
async function loadMessage(newConversationId: any, anchorMessageId?: string) {
  const version = messageLoadVersion
  const pageInfo: typeof messagePageInfo & { anchorMessageId?: string } = { ...messagePageInfo, anchorMessageId }
  const result = await getMessageList(newConversationId, pageInfo)
  // 切换会话或卸载后，旧请求不能回写缓存及当前分页状态。
  if (version !== messageLoadVersion || newConversationId !== effectiveConvId.value) return
  delete pageInfo.anchorMessageId
  Object.assign(messagePageInfo, pageInfo)
  const messageList = result.messageList
  const isFromServer = result.isFromServer
  if (isFromServer && messageList.length === 0) noMore.value = true

  if (messageList.length > 0) {
    messageList.forEach((messagePcak: Message) => {
      messageStore.loadMessageMap(messagePcak.conversationId, messagePcak)
    })
  }

  // 恢复属于当前会话的进行中文件消息，防止上传中切换路由后上传组件消失
  const pendingFileMessages = Object.values(messageStore.fileMessgaeMap)
    .filter(msg => msg.conversationId === newConversationId)
  for (const msg of pendingFileMessages) {
    messageStore.addMessageMap(newConversationId, msg)
  }

  if (isFromServer && messageList.length > 0) {
    saveLoadMessage(messageList)
  }
  return result.anchorFound
}

const getGroupMemberList = async (convId = effectiveConvId.value) => {
  if (!convId) return

  groupMemberStore.initGroupMemberMap(convId)

  const cache = groupMemberStore.groupMemberMap[convId].length > 0
  if (cache) return

  const res = await getGroupMemberListApi(convId)
  res.data.forEach((item: any) => {
    groupMemberStore.addGroupMember(convId, {
      conversationId: convId,
      userId: item.userId,
      username: item.username,
      role: item.role,
      avatar: item.avatar,
      isMute: item.isMute
    })
    groupMemberStore.addGroupMemberAvatar(item.userId, item.avatar)
  })
}

// 用户提前跳过加载后，同步落库时补齐当前会话，不清除已经收到或正在发送的消息。
const refreshInitializedMessages = async (payload: unknown) => {
  // 本地事件和跨窗口 IPC 共用入口，先校验数据再读取用户标识。
  if (typeof payload !== 'object' || payload === null || !('userId' in payload)
    || typeof payload.userId !== 'string') return
  const { userId } = payload
  const conversationId = effectiveConvId.value
  if (!conversationId || userId !== String(props.userId)) return
  const version = ++messageLoadVersion
  Object.assign(messagePageInfo, { pageTotal: 0, pageNO: 0, maxMessageId: null, noData: false })
  noMore.value = false
  try {
    await loadMessage(conversationId, searchMessageId.value || undefined)
    if (version !== messageLoadVersion || conversationId !== effectiveConvId.value) return
    if (props.conversation.type === 1) await getGroupMemberList()
    await nextTick()
    if (version === messageLoadVersion && conversationId === effectiveConvId.value) focusLoadedMessages()
  } catch (error) {
    console.error('刷新初始化会话消息失败', error)
  }
}
emitter.on('data:initialized', refreshInitializedMessages)

// 监听会话切换
// 同时监听 route query 和 conversation prop，确保 store 延迟加载时也能正确初始化
watch(
  [() => effectiveConvId.value, () => props.conversation?.id, () => searchMessageId.value],
  async ([newConversationId, , anchorMessageId], [oldConversationId]) => {
    if (!newConversationId) return

    // 如果 conversation prop 还没就绪（store 延迟加载），跳过本次
    // 当 prop 就绪后会再次触发 watch
    if (!props.conversation || props.conversation.id !== newConversationId) return

    const version = ++messageLoadVersion
    locatingSearch.value = true
    try {
      messageStore.clearConversationMessages(newConversationId as string)

      messagePageInfo.pageTotal = 0
      messagePageInfo.pageNO = 0
      messagePageInfo.maxMessageId = null
      messagePageInfo.noData = false
      noMore.value = false

      if (newConversationId !== oldConversationId) {
        fileInfoList.value.length = 0
        quoteMessage.value = null
      }

      const found = await loadMessage(newConversationId, anchorMessageId || undefined)
      if (version !== messageLoadVersion || newConversationId !== effectiveConvId.value) return

      if (anchorMessageId && !found) {
        ElMessage.warning('该消息已删除或不在本地记录中')
        await returnToLatest()
        return
      }

      // 群聊时加载群成员列表
      if (props.conversation.type === 1) {
        await getGroupMemberList()
      }

      await nextTick()
      if (version === messageLoadVersion && newConversationId === effectiveConvId.value) focusLoadedMessages()
    } catch (error) {
      console.error('加载新会话消息失败', error)
    } finally {
      if (version === messageLoadVersion) locatingSearch.value = false
    }
  },
  { immediate: true }
)

function focusLoadedMessages() {
  if (searchMessageId.value) {
    document.getElementById('message' + searchMessageId.value)?.scrollIntoView({ block: 'center' })
    isNearBottom.value = false
  } else scrollToBottom()
}

// 组件卸载
onUnmounted(() => {
  emitter.off('data:initialized', refreshInitializedMessages)
  removeCaptureListener()
  messageLoadVersion++
  if (retainedConversationId) messageStore.releaseConversation(retainedConversationId)
  messagePageInfo.pageTotal = 0
  messagePageInfo.pageNO = 0
  messagePageInfo.maxMessageId = null
  messagePageInfo.noData = false
})

// 暴露给父组件
defineExpose({
  sendMessage,
  scrollToBottom,
  createMessagePack
})
</script>

<style scoped>
.reply-origin {
  margin: 0;
  color: var(--color-text-primary);
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}

.reply-source {
  display: grid;
  gap: 4px;
  max-height: 126px;
  overflow: auto;
  padding: 10px 12px;
  margin-bottom: 14px;
  border-left: 3px solid var(--color-accent);
  border-radius: var(--radius-sm);
  background: var(--color-surface-1);
}

.reply-source > span,
.thread-reply-meta time,
.thread-empty {
  color: var(--color-text-muted);
  font-size: 12px;
}

.thread-reply-list {
  min-height: 64px;
  max-height: min(45vh, 360px);
  overflow: auto;
}

.thread-empty {
  text-align: center;
}

.thread-reply {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr);
  gap: 10px;
  padding: 10px 0;
}

.thread-reply + .thread-reply {
  border-top: 1px solid var(--color-border-subtle);
}

.thread-reply-body {
  display: grid;
  min-width: 0;
  gap: 5px;
  align-content: start;
}

.thread-reply-meta {
  display: flex;
  align-items: baseline;
  flex-wrap: wrap;
  gap: 0 8px;
}

.thread-reply-meta strong {
  color: var(--color-text-primary);
  font-size: 12px;
}
.chat-count {
  width: 100%;
  height: 100%;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  background-color: var(--color-chat-surface);
  backdrop-filter: var(--surface-filter);
  -webkit-backdrop-filter: var(--surface-filter);
  -webkit-app-region: no-drag;
}

.search-history-banner { display: flex; justify-content: space-between; align-items: center; gap: 12px; flex-shrink: 0; padding: 8px 20px; color: var(--color-text-secondary); background: var(--color-surface-1); border-bottom: 1px solid var(--color-border-subtle); font-size: 12px; }
.chat-message.search-match { background: var(--color-accent-soft); box-shadow: inset 3px 0 var(--color-accent); }

.chat-content {
  flex: 1;
  overflow: hidden;
}

.voice-tool-active { color: var(--color-text-accent); background: var(--color-accent-soft); box-shadow: inset 0 0 0 1px var(--color-border-primary); }

img {
  width: 50px;
  height: 50px;
  border-radius: var(--radius-md);
}

.chat-list-left {
  padding: 20px;
  display: flex;
  flex-direction: row;
  gap: 10px;
}

.msg {
  display: flex;
  flex-direction: column;
}

.left-name {
  font-size: 14px;
  color: var(--color-text-primary);
}

.chat-list-right {
  padding: 20px;
  display: flex;
  flex-direction: row-reverse;
  gap: 10px;
}

.chat-list-right>div {
  position: relative;
}

.chat-tool {
  background: var(--color-composer-surface);
  min-height: 44px;
  padding: 6px 12px;
  gap: 6px;
  display: flex;
  align-items: center;
  border-top: 1px solid var(--color-border-subtle);
  overflow: hidden;
}

.chat-tool button {
  width: 30px;
  height: 30px;
  margin: 0;
  font-size: 20px;
  background-color: transparent;
  border: none;
  color: var(--color-text-secondary);
  cursor: pointer;
  transition: all 0.2s ease;
}

.chat-tool button:hover {
  color: var(--color-text-accent);
  text-shadow: 0 0 6px rgba(var(--color-accent-rgb), 0.3);
}

.chat-tool .red-packet-btn:hover {
  color: #ff5a5f !important;
  text-shadow: 0 0 8px rgba(255, 90, 95, 0.4);
}

.upload-button {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 30px;
  height: 30px;
}

.chat-input {
  background: var(--color-composer-surface);
  margin: 0 auto;
  height: 120px;
  width: 100%;
  display: flex;
  justify-content: center;
  align-items: center;
  gap: 10px;
  padding: 0 10px;
}

.chat-input :deep(.el-textarea__inner) {
  background-color: var(--color-input-surface);
  backdrop-filter: var(--surface-filter);
  -webkit-backdrop-filter: var(--surface-filter);
  color: var(--color-text-primary);
  box-shadow: none;
  border: 1px solid rgba(var(--color-accent-rgb), 0.2);
  resize: none;

  &::placeholder {
    color: var(--color-text-muted);
  }

  &::-webkit-scrollbar {
    width: 6px;
  }

  &::-webkit-scrollbar-thumb {
    background: rgba(var(--color-accent-rgb), 0.3);
    border-radius: 3px;
  }

  &::-webkit-scrollbar-thumb:hover {
    background: rgba(var(--color-accent-rgb), 0.5);
  }

  &::-webkit-scrollbar-track {
    background: transparent;
  }
}

:deep(.my-custom-popover) {
  width: 300px;
  height: 300px;
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
}

.emoji-btn {
  width: 35px;
  height: 35px;
  display: flex;
  align-items: center;
  justify-content: center;
}

.emoji-btn:hover {
  background-color: rgba(var(--color-surface-rgb), 0.4);
  transform: scale(1.15);
  cursor: pointer;
}

.sendButton {
  background: var(--color-composer-surface);
  padding: 0 10px 8px;
  width: 100%;
  display: flex;
  justify-content: flex-end;
  align-items: center;
}

.el-button {
  width: 100px;
  margin: 0 10px 5px 0;
}

/* 聊天气泡样式 */
.chat-bubble {
  padding: 8px 12px;
  border-radius: var(--radius-md);
  max-width: 400px;
  word-break: break-all;
  position: relative;
  backdrop-filter: var(--surface-filter);
  -webkit-backdrop-filter: var(--surface-filter);
}

.left-bubble {
  background: var(--color-bubble-incoming);
  color: var(--color-text-primary);
  border-bottom-left-radius: 0;
  border: 1px solid rgba(var(--color-accent-rgb), 0.1);
}

.left-bubble::before {
  content: '';
  position: absolute;
  left: -8px;
  top: 10px;
  width: 0;
  height: 0;
  border-top: 8px solid transparent;
  border-right: 8px solid var(--color-bubble-incoming);
  border-bottom: 8px solid transparent;
}

.right-bubble {
  background: var(--color-bubble-outgoing);
  color: var(--color-text-primary);
  border-bottom-right-radius: 0;
  border: 1px solid rgba(var(--color-accent-rgb), 0.2);
}

.right-bubble::after {
  content: '';
  position: absolute;
  right: -8px;
  top: 10px;
  width: 0;
  height: 0;
  border-top: 8px solid transparent;
  border-left: 8px solid var(--color-bubble-outgoing);
  border-bottom: 8px solid transparent;
}

.icon {
  position: absolute;
  left: -28px;
  top: 50%;
  transform: translateY(-50%);
  display: flex;
  align-items: center;
  justify-content: center;
  width: 16px;
  height: 16px;
}

.send-load {
  color: var(--color-text-primary);
  animation: rotateLoading 1s linear infinite;
  transform-origin: center;
  margin-top: -10px;
}

@keyframes rotateLoading {
  from {
    transform: rotate(0deg);
  }

  to {
    transform: rotate(360deg);
  }
}

.send-failed {
  color: #f53f3f;
  cursor: pointer;
  margin-top: -3px;
}

.media-upload-status {
  margin-top: 6px;
  color: var(--color-text-muted);
  font-size: 11px;
  text-align: right;
}

/* 引用预览栏 */
.quote-preview {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 8px 16px;
  margin: 0 10px;
  background: rgba(var(--color-accent-rgb), 0.12);
  border-left: 3px solid rgba(var(--color-accent-rgb), 0.6);
  border-radius: 0 6px 6px 0;
  backdrop-filter: var(--surface-filter);
  -webkit-backdrop-filter: var(--surface-filter);
}

.quote-preview-content {
  display: flex;
  align-items: center;
  gap: 8px;
  flex: 1;
  overflow: hidden;
}

.quote-preview-label {
  font-size: 12px;
  color: var(--color-text-accent);
  font-weight: 500;
  white-space: nowrap;
}

.quote-preview-text {
  font-size: 13px;
  color: var(--color-text-secondary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.quote-preview-close {
  font-size: 14px;
  color: var(--color-text-muted);
  cursor: pointer;
  transition: color 0.2s ease;
  flex-shrink: 0;
  margin-left: 8px;
}

.quote-preview-close:hover {
  color: var(--color-text-primary);
}

.quote-block {
  padding: 4px 8px;
  margin-bottom: 6px;
  background: rgba(var(--color-surface-rgb), 0.4);
  border-left: 2px solid rgba(var(--color-accent-rgb), 0.5);
  border-radius: 0 4px 4px 0;
  font-size: 12px;
}

.quote-block-text {
  color: var(--color-text-muted);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  max-width: 300px;
}
</style>
