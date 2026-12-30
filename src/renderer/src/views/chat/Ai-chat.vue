<template>
  <div class="agent-workbench">
    <aside class="agent-sidebar" aria-label="AI 伙伴导航">
      <div class="sidebar-brand">
        <span class="brand-mark">
          <el-icon>
            <CompanionIcon />
          </el-icon>
        </span>
        <div>
          <strong>IM Agent</strong>
          <small>把日常留在对话里</small>
        </div>
      </div>

      <div class="companion-card">
        <span class="companion-avatar" aria-hidden="true">{{ avatarLetter }}</span>
        <strong>{{ chat.displayName }}</strong>
        <span>{{ characterSubtitle }}</span>
      </div>

      <div class="sidebar-section-header">
        <span>对话</span>
        <button type="button" class="icon-button" aria-label="新建对话" title="新建对话"
          :disabled="!character || creating || sending || maintenanceBusy" @click="newConversation">
          <el-icon>
            <Plus />
          </el-icon>
        </button>
      </div>

      <nav class="conversation-list" aria-label="会话列表">
        <p v-if="!conversations.length" class="conversation-empty">
          {{ loadingConversations ? '正在加载对话…' : '还没有对话' }}
        </p>
        <div v-for="conversation in conversations" :key="conversation.conversation_id" :class="['conversation-item', {
          'is-active': conversation.conversation_id === activeConversationId && view === 'chat',
          'is-archived': conversation.is_archived
        }]">
          <button type="button" class="conversation-main"
            :aria-current="conversation.conversation_id === activeConversationId && view === 'chat' ? 'page' : undefined"
            @click="openConversation(conversation)">
            <span class="conversation-title">{{ conversation.title || '未命名对话' }}</span>
            <small>{{ conversation.is_archived ? '已归档' : formatDay(conversation.created_at) }}</small>
          </button>
          <div class="conversation-actions">
            <button type="button" class="icon-button" :aria-label="'重命名' + (conversation.title || '未命名对话')"
              title="重命名" :disabled="maintenanceBusy" @click="renameConversation(conversation)">
              <el-icon>
                <EditPen />
              </el-icon>
            </button>
            <button type="button" class="icon-button"
              :aria-label="(conversation.is_archived ? '恢复' : '归档') + (conversation.title || '未命名对话')"
              :title="conversation.is_archived ? '恢复会话' : '归档会话'" :disabled="maintenanceBusy"
              @click="toggleArchive(conversation)">
              <el-icon>
                <component :is="conversation.is_archived ? RefreshLeft : FolderRemove" />
              </el-icon>
            </button>
            <button v-if="conversation.is_archived" type="button" class="icon-button maintenance-delete"
              :aria-label="'删除' + (conversation.title || '未命名对话')" title="永久删除会话"
              :disabled="maintenanceBusy || sending" @click="deleteConversation(conversation)">
              <el-icon>
                <Delete />
              </el-icon>
            </button>
          </div>
        </div>
        <label class="archive-toggle">
          <input v-model="includeArchived" type="checkbox" :disabled="maintenanceBusy" /> 显示已归档
        </label>
      </nav>

      <div class="sidebar-footer">
        <button type="button" class="sidebar-settings" :class="{ 'is-active': view === 'profile' }" aria-label="角色设定"
          @click="openProfile">
          <el-icon>
            <Setting />
          </el-icon>角色设定
        </button>
      </div>
    </aside>

    <section class="companion-main">
      <header class="companion-header">
        <div class="header-title">
          <span class="section-caption">{{ view === 'profile' ? '角色设定' : '日常对话' }}</span>
          <h1>{{ headerTitle }}</h1>
        </div>
        <div v-if="view === 'chat'" class="header-actions">
          <span class="connection-status" role="status">
            <i :class="{ 'is-available': statusOk }"></i>{{ statusLabel }}
          </span>
          <button v-if="character && activeConversationId" type="button" class="icon-button" :aria-pressed="searchOpen"
            aria-label="搜索已加载的消息" title="搜索已加载的消息" @click="toggleSearch">
            <el-icon>
              <Search />
            </el-icon>
          </button>
        </div>
      </header>

      <template v-if="view === 'chat'">
        <div v-if="searchOpen" class="chat-search">
          <el-icon>
            <Search />
          </el-icon>
          <input ref="searchInput" v-model="searchQuery" aria-label="搜索已加载的消息" placeholder="搜索已加载的消息"
            @keydown.esc="closeSearch" />
          <span>{{ visibleMessages.length }} 条</span>
          <button class="icon-button" type="button" aria-label="关闭搜索" @click="closeSearch">
            <el-icon>
              <Close />
            </el-icon>
          </button>
        </div>

        <main ref="thread" class="chat-content" :aria-busy="loadingMessages || sending" aria-label="与 AI 伙伴的聊天记录">
          <div v-if="!ready" class="thread-state">
            <el-icon class="state-icon">
              <CompanionIcon />
            </el-icon>
            <p>正在连接对话服务…</p>
          </div>
          <div v-else-if="initError" class="thread-state">
            <el-icon class="state-icon">
              <InfoFilled />
            </el-icon>
            <p>{{ initError }}</p>
            <button type="button" class="secondary-button" @click="bootstrap">重新连接</button>
          </div>
          <div v-else-if="!character" class="thread-state">
            <span class="section-caption">先认识一下</span>
            <h2>给你的 AI 伙伴一个身份</h2>
            <p>设定名字与背景后，就可以开始对话。角色设定会影响之后的每一次回复。</p>
            <button type="button" class="secondary-button" @click="openProfile">
              <el-icon>
                <EditPen />
              </el-icon>去设定角色
            </button>
          </div>
          <div v-else-if="!activeConversationId" class="thread-state">
            <h2>开始一段新的对话</h2>
            <p>每段对话独立保存消息，长期记忆会在对话之间共享。</p>
            <button type="button" class="secondary-button" :disabled="creating" @click="newConversation">
              <el-icon>
                <Plus />
              </el-icon>新建对话
            </button>
          </div>
          <div v-else-if="loadingMessages && !messages.length" class="thread-state">
            <p>正在加载聊天记录…</p>
          </div>
          <div v-else-if="!messages.length" class="conversation-welcome">
            <div class="welcome-symbol" aria-hidden="true">
              <el-icon>
                <CompanionIcon />
              </el-icon><span></span>
            </div>
            <span class="section-caption">每一次了解，都从一句话开始</span>
            <h2>今天，有什么想聊的吗？</h2>
            <p>聊聊刚发生的小事，分享一个念头，<br />或者，只是来打声招呼。</p>
            <div class="conversation-starters">
              <button v-for="prompt in STARTERS" :key="prompt" type="button" @click="chooseStarter(prompt)">
                {{ prompt }}<el-icon>
                  <ArrowRight />
                </el-icon>
              </button>
            </div>
          </div>
          <div v-else class="message-thread">
            <div v-if="hasMore" class="load-older">
              <button type="button" class="secondary-button" :disabled="loadingMore" @click="loadOlder">
                {{ loadingMore ? '正在加载…' : '加载更早的消息' }}
              </button>
            </div>
            <p v-if="searchOpen && visibleMessages.length === 0" class="empty-search">没有找到匹配的消息</p>
            <template v-for="(message, index) in visibleMessages" :key="message.message_id">
              <div v-if="isNewDay(index)" class="day-divider">{{ formatDay(message.created_at) }}</div>
              <article :class="['chat-message', {
                'is-user': message.role === 'user',
                'is-failed': message.status === 'failed'
              }]">
                <span class="message-avatar" aria-hidden="true">{{ message.role === 'user' ? '我' : avatarLetter }}</span>
                <div class="message-column">
                  <div class="message-bubble">
                    {{ message.content
                    }}<span v-if="message.status === 'sending'" class="streaming-cursor" aria-hidden="true"></span>
                  </div>
                  <span class="message-time">
                    {{ formatTime(message.created_at) }}<template v-if="message.status === 'failed'"><span
                        class="send-failed"> · 未送达或回复失败</span><button type="button" class="text-button"
                        :disabled="sending" @click="retryMessage(message)">重试</button></template><span
                      v-else-if="message.status === 'sending'"> · 发送中</span><span
                      v-else-if="message.role !== 'user' && message.used_memory_ids?.length" class="memory-meta"> ·
                      参考 {{ message.used_memory_ids.length }} 条长期记忆{{ memoryModeText(message.memory_mode) }}</span>
                  </span>
                </div>
              </article>
            </template>
          </div>
        </main>

        <div v-if="character && activeConversationId" class="composer-area">
          <div v-if="activeConversationArchived" class="service-notice" role="status">
            <el-icon>
              <InfoFilled />
            </el-icon><span>该会话已归档，恢复后才能继续聊天。</span>
            <button type="button" @click="restoreActiveConversation">恢复会话</button>
          </div>
          <div v-if="notice" class="service-notice" role="status">
            <el-icon>
              <InfoFilled />
            </el-icon><span>{{ notice }}</span>
            <button v-if="draft.trim() && !activeConversationArchived" type="button" :disabled="sending"
              @click="submitMessage">重试</button>
            <button type="button" aria-label="关闭提示" @click="notice = ''">
              <el-icon>
                <Close />
              </el-icon>
            </button>
          </div>
          <form class="composer-shell" @submit.prevent="submitMessage">
            <label class="sr-only" for="companion-draft">发送给 AI 伙伴的消息</label>
            <textarea id="companion-draft" ref="composerInput" v-model="draft" rows="3" maxlength="8000"
              placeholder="想说的话，慢慢说…" :disabled="activeConversationArchived"
              @keydown="onComposerKeydown"></textarea>
            <div class="composer-footer">
              <span>Enter 发送 <span class="shortcut-divider">/</span> Shift + Enter 换行</span>
              <button class="send-button" type="submit" :disabled="!canSend"
                :title="activeConversationArchived ? '恢复会话后才能发送' : '发送消息'">
                <span>{{ sending ? '等待回复' : '发送' }}</span>
                <el-icon>
                  <ArrowUp />
                </el-icon>
              </button>
            </div>
          </form>
        </div>
      </template>

      <main v-else class="settings-content profile-content">
        <section class="settings-section">
          <div class="settings-heading">
            <div>
              <span class="section-caption">人物设定</span>
              <h2>{{ character ? '调整伙伴的背景与说话方式' : '创建你的 AI 伙伴' }}</h2>
              <p>设定会作为角色背景注入每次对话，不会直接复述给用户。长期记忆由服务端自动整理，无需在此填写。</p>
            </div>
            <span v-if="character" class="profile-version">
              第 {{ character.version }} 版 · 更新于 {{ formatDay(character.updated_at) }}
            </span>
          </div>
          <form class="profile-form" @submit.prevent="saveProfile">
            <label class="profile-field">
              <span class="field-label">名字</span>
              <input v-model="profileName" type="text" maxlength="100" placeholder="例如：林夏" aria-label="伙伴的名字" />
            </label>
            <fieldset v-for="section in PROFILE_SECTIONS" :key="section.field" class="profile-section">
              <legend>
                <strong>{{ section.label }}</strong>
                <small>{{ section.hint }}</small>
              </legend>
              <div v-for="(entry, index) in profileForm[section.field]" :key="index" class="profile-entry">
                <input v-model="entry.key" type="text" maxlength="40" placeholder="方面（可选，如：住所）"
                  :aria-label="`${section.label}第 ${index + 1} 条的方面`" />
                <textarea v-model="entry.value" rows="2" maxlength="600" placeholder="内容"
                  :aria-label="`${section.label}第 ${index + 1} 条的内容`"></textarea>
                <button type="button" class="icon-button" :aria-label="`删除${section.label}第 ${index + 1} 条`" title="删除这一条"
                  @click="removeEntry(section.field, index)">
                  <el-icon>
                    <Delete />
                  </el-icon>
                </button>
              </div>
              <button type="button" class="secondary-button add-entry" @click="addEntry(section.field)">
                <el-icon>
                  <Plus />
                </el-icon>添加一条{{ section.label }}
              </button>
            </fieldset>
            <p v-if="profileError" class="settings-error" role="alert">{{ profileError }}</p>
            <div class="profile-actions">
              <button type="submit" class="primary-button" :disabled="profileBusy || maintenanceBusy || !profileName.trim()">
                {{ profileBusy ? '保存中…' : character ? '保存角色设定' : '创建角色' }}
              </button>
              <button v-if="character" type="button" class="secondary-button" @click="cancelProfile">返回对话</button>
            </div>
          </form>
          <div v-if="character" class="profile-maintenance">
            <button type="button" class="secondary-button" :disabled="maintenanceBusy || profileBusy || sending"
              @click="clearMemories">清理长期记忆</button>
            <button type="button" class="secondary-button maintenance-delete"
              :disabled="maintenanceBusy || profileBusy || sending" @click="rebuildCharacter">重建角色</button>
          </div>
        </section>
      </main>
    </section>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onActivated, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { storeToRefs } from 'pinia'
import { ElMessage, ElMessageBox } from 'element-plus'
import {
  ArrowRight,
  ArrowUp,
  Close,
  Delete,
  EditPen,
  FolderRemove,
  InfoFilled,
  Plus,
  RefreshLeft,
  Search,
  Setting
} from '@element-plus/icons-vue'
import CompanionIcon from '@/components/CompanionIcon.vue'
import { useAgentChatStore } from '@/stores/modules/AgentChatStore'
import { describeAgentError } from '@/api/AgentChat'
import type { AgentCharacter, AgentChatMessage, AgentConversation } from '@/types/agentChat'

// 保留路由已有 KeepAlive 名称；页面只维护一个长期聊天入口。
defineOptions({ name: 'AgentWorkspacePage' })

type ViewMode = 'chat' | 'profile'
type ProfileField = 'background' | 'personality' | 'values' | 'preferences' | 'expression'
interface ProfileEntry {
  key: string
  value: string
}
type ProfileForm = Record<ProfileField, ProfileEntry[]>

const PROFILE_SECTIONS: Array<{ field: ProfileField; label: string; hint: string }> = [
  { field: 'background', label: '背景', hint: '成长经历、身份、所在城市' },
  { field: 'personality', label: '性格', hint: '脾气、在意的事、与人相处的样子' },
  { field: 'values', label: '价值观', hint: '看重什么、坚持什么' },
  { field: 'preferences', label: '偏好', hint: '喜欢与讨厌的事物' },
  { field: 'expression', label: '表达习惯', hint: '口头禅、句子长短、称呼方式' }
]
const MEMORY_MODE_LABEL: Record<string, string> = {
  vector: '语义检索',
  keyword: '关键词检索',
  disabled: '记忆未启用',
  unavailable: '检索不可用',
  replayed: '重复请求回放'
}
const STARTERS = ['今天过得怎么样？', '有件小事想和你分享', '想听听你最近的生活']

const chat = useAgentChatStore()
const {
  character,
  conversations,
  includeArchived,
  activeConversationId,
  activeConversation,
  messages,
  hasMore,
  draft,
  isSending: sending,
  loadingMessages,
  loadingMore,
  loadingConversations
} = storeToRefs(chat)

const view = ref<ViewMode>('chat')
const ready = ref(false)
const initError = ref('')
const notice = ref('')
const creating = ref(false)
const searchOpen = ref(false)
const searchQuery = ref('')
const searchInput = ref<HTMLInputElement | null>(null)
const composerInput = ref<HTMLTextAreaElement | null>(null)
const thread = ref<HTMLElement | null>(null)

const profileName = ref('')
const profileForm = ref<ProfileForm>(emptyProfileForm())
const profileBusy = ref(false)
const maintenanceBusy = ref(false)
const profileError = ref('')

let disposed = false
let bootstrapping = false

function emptyProfileForm(): ProfileForm {
  return { background: [], personality: [], values: [], preferences: [], expression: [] }
}

function toEntries(record?: Record<string, string>): ProfileEntry[] {
  const entries = Object.entries(record || {}).map(([key, value]) => ({
    key,
    value: String(value ?? '')
  }))
  return entries.length ? entries : [{ key: '', value: '' }]
}

function fromProfile(profile: AgentCharacter | null): void {
  profileName.value = profile?.display_name || ''
  profileForm.value = {
    background: toEntries(profile?.background),
    personality: toEntries(profile?.personality),
    values: toEntries(profile?.values),
    preferences: toEntries(profile?.preferences),
    expression: toEntries(profile?.expression)
  }
}

function toRecord(entries: ProfileEntry[]): Record<string, string> {
  const record: Record<string, string> = {}
  for (const entry of entries) {
    const value = entry.value.trim()
    if (!value) continue
    const key = entry.key.trim()
    // 同一方面填了多条时合并，不静默丢弃输入。
    record[key] = record[key] ? `${record[key]}；${value}` : value
  }
  return record
}

const avatarLetter = computed(() => chat.displayName.trim().slice(0, 1) || 'AI')
const characterSubtitle = computed(() =>
  character.value ? `角色档案 · 第 ${character.value.version} 版` : '等待设定角色'
)
const headerTitle = computed(() => {
  if (view.value === 'profile') return character.value?.display_name || '角色设定'
  return activeConversation.value?.title || chat.displayName
})
const activeConversationArchived = computed(() => Boolean(activeConversation.value?.is_archived))
const statusOk = computed(() => ready.value && !initError.value)
const statusLabel = computed(() => {
  if (!ready.value) return '正在连接'
  if (initError.value) return '无法连接'
  if (sending.value) return '正在回复'
  return '服务已连接'
})
const visibleMessages = computed(() => {
  const query = searchQuery.value.trim().toLowerCase()
  return searchOpen.value && query
    ? messages.value.filter((message) => message.content.toLowerCase().includes(query))
    : messages.value
})
const canSend = computed(
  () =>
    Boolean(draft.value.trim()) &&
    Boolean(activeConversationId.value) &&
    ready.value &&
    !sending.value &&
    !maintenanceBusy.value &&
    !loadingMessages.value &&
    !activeConversationArchived.value
)

function parseTime(value: string): number {
  const parsed = Date.parse(value)
  return Number.isNaN(parsed) ? 0 : parsed
}

function formatTime(value: string): string {
  const time = parseTime(value)
  return time ? new Date(time).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' }) : ''
}

function formatDay(value: string): string {
  const time = parseTime(value)
  return time
    ? new Date(time).toLocaleDateString('zh-CN', { month: 'long', day: 'numeric' })
    : ''
}

function isNewDay(index: number): boolean {
  if (index === 0) return true
  const current = visibleMessages.value[index]
  const previous = visibleMessages.value[index - 1]
  return (
    new Date(parseTime(current.created_at)).toDateString() !==
    new Date(parseTime(previous.created_at)).toDateString()
  )
}

function memoryModeText(mode?: string): string {
  return mode ? `（${MEMORY_MODE_LABEL[mode] || mode}）` : ''
}

async function scrollToBottom(): Promise<void> {
  await nextTick()
  if (thread.value) thread.value.scrollTop = thread.value.scrollHeight
}

async function currentUserId(): Promise<string> {
  try {
    const value = await (window as any).userInfoApi.storeGetUserInfo('userId')
    return value ? String(value) : ''
  } catch {
    return ''
  }
}

async function openInitialConversation(): Promise<void> {
  await chat.loadConversations()
  if (!chat.character) return
  const target = chat.preferredConversationId()
  if (target) {
    await chat.openConversation(target)
  } else {
    await chat.createConversation()
  }
}

async function bootstrap(): Promise<void> {
  if (bootstrapping || maintenanceBusy.value) return
  bootstrapping = true
  try {
    const userId = await currentUserId()
    if (disposed) return
    if (!userId) {
      chat.bindUser('')
      initError.value = '请先登录后再使用 AI 伙伴。'
      ready.value = true
      return
    }
    const changed = chat.bindUser(userId)
    if (changed) {
      notice.value = ''
      searchOpen.value = false
      searchQuery.value = ''
      view.value = 'chat'
    }
    initError.value = ''
    try {
      await chat.loadCharacter()
      if (disposed) return
      if (changed || view.value !== 'profile') fromProfile(chat.character)
      if (!chat.character) {
        view.value = 'profile'
        ready.value = true
        return
      }
      await openInitialConversation()
      if (disposed) return
      ready.value = true
      await scrollToBottom()
    } catch (error) {
      initError.value = describeAgentError(error).message
      ready.value = true
    }
  } finally {
    bootstrapping = false
  }
}

async function newConversation(): Promise<void> {
  if (creating.value || sending.value || maintenanceBusy.value || !chat.character) return
  creating.value = true
  notice.value = ''
  try {
    await chat.createConversation()
    view.value = 'chat'
    await scrollToBottom()
  } catch (error) {
    notice.value = describeAgentError(error).message
  } finally {
    creating.value = false
  }
}

async function openConversation(conversation: AgentConversation): Promise<void> {
  if (maintenanceBusy.value) return
  if (view.value === 'profile') view.value = 'chat'
  if (conversation.conversation_id === chat.activeConversationId || sending.value) return
  notice.value = ''
  try {
    await chat.openConversation(conversation.conversation_id)
    await scrollToBottom()
  } catch (error) {
    notice.value = describeAgentError(error).message
  }
}

async function renameConversation(conversation: AgentConversation): Promise<void> {
  if (maintenanceBusy.value) return
  try {
    const { value } = await ElMessageBox.prompt('会话标题', '重命名会话', {
      confirmButtonText: '保存',
      cancelButtonText: '取消',
      inputValue: conversation.title,
      inputPlaceholder: '给这段对话起个名字',
      inputValidator: (input: string) => {
        const text = (input || '').trim()
        if (!text) return '标题不能为空'
        if (text.length > 200) return '标题不能超过 200 个字'
        return true
      }
    })
    await chat.renameConversation(conversation.conversation_id, String(value).trim())
    ElMessage.success('会话已重命名')
  } catch (error) {
    if (error === 'cancel' || error === 'close') return
    ElMessage.error(describeAgentError(error).message)
  }
}

async function toggleArchive(conversation: AgentConversation): Promise<void> {
  if (maintenanceBusy.value) return
  const restoring = conversation.is_archived
  if (!restoring) {
    try {
      await ElMessageBox.confirm(
        `归档后“${conversation.title || '未命名对话'}”会从默认列表隐藏，可随时恢复。`,
        '归档会话',
        { confirmButtonText: '归档', cancelButtonText: '取消', type: 'warning' }
      )
    } catch {
      return
    }
  }
  try {
    await chat.setConversationArchived(conversation.conversation_id, !restoring)
    if (restoring) await chat.loadConversations()
    if (!restoring && !chat.activeConversationId && chat.character) {
      const next = chat.preferredConversationId()
      if (next) await chat.openConversation(next)
      else await chat.createConversation()
      await scrollToBottom()
    }
    ElMessage.success(restoring ? '会话已恢复' : '会话已归档')
  } catch (error) {
    ElMessage.error(describeAgentError(error).message)
  }
}

async function restoreActiveConversation(): Promise<void> {
  const conversation = activeConversation.value
  if (conversation) await toggleArchive(conversation)
}

async function confirmMaintenance(
  title: string,
  description: string,
  action: () => Promise<void>
): Promise<void> {
  if (maintenanceBusy.value || sending.value || creating.value || profileBusy.value) return
  maintenanceBusy.value = true
  try {
    await ElMessageBox.confirm(description, title, {
      type: 'warning',
      confirmButtonText: title,
      confirmButtonClass: 'el-button--danger',
      cancelButtonText: '取消'
    })
    await action()
  } catch (error) {
    if (error !== 'cancel' && error !== 'close') ElMessage.error(describeAgentError(error).message)
  } finally {
    maintenanceBusy.value = false
  }
}

async function deleteConversation(conversation: AgentConversation): Promise<void> {
  if (!conversation.is_archived) return
  await confirmMaintenance(
    '删除会话',
    `将永久删除「${conversation.title || '未命名对话'}」及其中的消息。角色的长期记忆会保留。`,
    async () => {
      await chat.removeArchivedConversation(conversation.conversation_id)
      ElMessage.success('会话已删除')
      const next = chat.preferredConversationId()
      if (!chat.activeConversationId && next) {
        await chat.openConversation(next)
        await scrollToBottom()
      }
    }
  )
}

async function clearMemories(): Promise<void> {
  await confirmMaintenance(
    '清理长期记忆',
    '将永久清理当前角色的长期记忆。聊天和角色设定会保留，近期聊天原话仍可用于当前会话。',
    async () => {
      await chat.clearMemories()
      ElMessage.success('长期记忆已清理')
    }
  )
}

async function rebuildCharacter(): Promise<void> {
  await confirmMaintenance(
    '重建角色',
    '将永久删除当前角色的设定、全部会话和长期记忆，然后返回首次创建页面。',
    async () => {
      await chat.rebuildCharacter()
      fromProfile(null)
      profileError.value = ''
      notice.value = ''
      closeSearch()
      view.value = 'profile'
      ElMessage.success('已清空角色，可以重新创建')
    }
  )
}

async function loadOlder(): Promise<void> {
  if (loadingMore.value || !hasMore.value || !thread.value) return
  const element = thread.value
  const previousHeight = element.scrollHeight
  const previousTop = element.scrollTop
  try {
    await chat.loadMessages(chat.activeConversationId, 'before')
    await nextTick()
    element.scrollTop = element.scrollHeight - previousHeight + previousTop
  } catch (error) {
    notice.value = describeAgentError(error).message
  }
}

async function submitMessage(): Promise<void> {
  if (!canSend.value) return
  const content = draft.value.trim()
  draft.value = ''
  notice.value = ''
  try {
    await chat.sendMessage(content)
  } catch (error) {
    notice.value = describeAgentError(error).message
    if (!draft.value) draft.value = content
  }
  await scrollToBottom()
}

async function retryMessage(message: AgentChatMessage): Promise<void> {
  if (
    sending.value ||
    maintenanceBusy.value ||
    loadingMessages.value ||
    activeConversationArchived.value ||
    message.role !== 'user' ||
    message.status !== 'failed'
  ) {
    return
  }
  const draftAtRetry = draft.value
  notice.value = ''
  try {
    await chat.sendMessage(message.content, message.message_id)
    if (draftAtRetry === message.content && draft.value === draftAtRetry) draft.value = ''
  } catch (error) {
    notice.value = describeAgentError(error).message
  }
  await scrollToBottom()
}

function onComposerKeydown(event: KeyboardEvent): void {
  if (event.key !== 'Enter' || event.shiftKey || event.isComposing || event.keyCode === 229) return
  event.preventDefault()
  void submitMessage()
}

async function chooseStarter(text: string): Promise<void> {
  draft.value = text
  await nextTick()
  composerInput.value?.focus()
}

async function toggleSearch(): Promise<void> {
  searchOpen.value = !searchOpen.value
  searchQuery.value = ''
  await nextTick()
  searchInput.value?.focus()
}

function closeSearch(): void {
  searchOpen.value = false
  searchQuery.value = ''
}

function openProfile(): void {
  fromProfile(chat.character)
  profileError.value = ''
  view.value = 'profile'
}

function cancelProfile(): void {
  if (!chat.character) return
  fromProfile(chat.character)
  profileError.value = ''
  view.value = 'chat'
}

function addEntry(field: ProfileField): void {
  profileForm.value[field].push({ key: '', value: '' })
}

function removeEntry(field: ProfileField, index: number): void {
  const entries = profileForm.value[field]
  entries.splice(index, 1)
  if (!entries.length) entries.push({ key: '', value: '' })
}

async function saveProfile(): Promise<void> {
  if (profileBusy.value || maintenanceBusy.value) return
  const displayName = profileName.value.trim()
  if (!displayName) {
    profileError.value = '请填写伙伴的名字'
    return
  }
  const existed = Boolean(chat.character)
  profileBusy.value = true
  profileError.value = ''
  try {
    const profile = await chat.saveProfile({
      display_name: displayName,
      background: toRecord(profileForm.value.background),
      personality: toRecord(profileForm.value.personality),
      values: toRecord(profileForm.value.values),
      preferences: toRecord(profileForm.value.preferences),
      expression: toRecord(profileForm.value.expression)
    })
    fromProfile(profile)
    ElMessage.success(existed ? '角色设定已保存' : '角色已创建，可以开始对话了')
    if (!existed) {
      view.value = 'chat'
      try {
        await openInitialConversation()
        await scrollToBottom()
      } catch (error) {
        initError.value = describeAgentError(error).message
      }
    }
  } catch (error) {
    profileError.value = describeAgentError(error).message
  } finally {
    profileBusy.value = false
  }
}

watch(includeArchived, async () => {
  if (!chat.userId || maintenanceBusy.value) return
  try {
    await chat.loadConversations()
    if (!chat.activeConversationId && chat.character) {
      const next = chat.preferredConversationId()
      if (next) {
        await chat.openConversation(next)
        await scrollToBottom()
      }
    }
  } catch (error) {
    notice.value = describeAgentError(error).message
  }
})

onMounted(() => {
  disposed = false
  void bootstrap()
})

onActivated(() => {
  if (bootstrapping || !ready.value) return
  void (async () => {
    const userId = await currentUserId()
    if (!disposed && userId !== chat.userId) await bootstrap()
  })()
})

onBeforeUnmount(() => {
  disposed = true
})
</script>

<style scoped>
.agent-workbench {
  display: flex;
  width: 100%;
  height: 100%;
  min-width: 0;
  overflow: hidden;
  color: var(--color-text-primary);
  background: var(--color-app-bg);
  -webkit-app-region: no-drag;
}

button,
input,
textarea {
  font: inherit;
}

button {
  color: inherit;
  cursor: pointer;
}

button:disabled {
  cursor: not-allowed;
  opacity: 0.45;
}

button:focus-visible,
input:focus-visible,
textarea:focus-visible {
  outline: 2px solid var(--color-accent);
  outline-offset: 3px;
}

.agent-sidebar {
  display: flex;
  flex: 0 0 232px;
  min-width: 0;
  flex-direction: column;
  padding: 26px 14px 16px;
  box-sizing: border-box;
  background: var(--color-surface-1);
  border-right: 1px solid var(--color-border-subtle);
  backdrop-filter: var(--surface-filter);
}

.sidebar-brand {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 0 8px;
  -webkit-app-region: drag;
  user-select: none;
}

.brand-mark {
  display: grid;
  place-items: center;
  width: 36px;
  height: 36px;
  color: var(--color-accent);
  background: var(--color-accent-soft);
  border-radius: var(--radius-md);
  font-size: 22px;
}

.sidebar-brand strong {
  display: block;
  font-size: 16px;
  letter-spacing: -0.02em;
}

.sidebar-brand small {
  display: block;
  margin-top: 4px;
  color: var(--color-text-secondary);
  font-size: 11px;
}

.companion-card {
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: 24px 0 20px;
  margin: 18px 0 12px;
  border-top: 1px solid var(--color-border-subtle);
  border-bottom: 1px solid var(--color-border-subtle);
}

.companion-avatar {
  display: grid;
  place-items: center;
  width: 60px;
  height: 60px;
  border-radius: 20px;
  background: var(--color-accent-soft);
  color: var(--color-text-accent);
  font-size: 21px;
  letter-spacing: -0.05em;
  font-weight: 600;
}

.companion-card strong {
  margin-top: 14px;
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 15px;
}

.companion-card>span:last-child {
  margin-top: 6px;
  color: var(--color-text-secondary);
  font-size: 11px;
}

.sidebar-section-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 4px 8px 4px 10px;
  color: var(--color-text-secondary);
  font-size: 11px;
  letter-spacing: 0.04em;
}

.conversation-list {
  display: flex;
  flex-direction: column;
  gap: 4px;
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 2px 0 8px;
}

.conversation-empty {
  margin: 12px 10px;
  color: var(--color-text-secondary);
  font-size: 12px;
  line-height: 1.7;
}

.conversation-item {
  display: flex;
  align-items: center;
  gap: 2px;
  min-width: 0;
  padding: 2px 4px 2px 0;
  border: 1px solid transparent;
  border-radius: var(--radius-md);
}

.conversation-item:hover {
  background: var(--color-surface-2);
}

.conversation-item.is-active {
  background: var(--color-accent-soft);
  border-color: var(--color-border-subtle);
}

.conversation-item.is-archived .conversation-title {
  color: var(--color-text-muted);
}

.conversation-main {
  flex: 1;
  min-width: 0;
  padding: 8px 6px 8px 10px;
  border: 0;
  background: transparent;
  text-align: left;
}

.conversation-title {
  display: block;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 13px;
}

.is-active .conversation-title {
  color: var(--color-text-accent);
  font-weight: 600;
}

.conversation-main small {
  display: block;
  margin-top: 3px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--color-text-secondary);
  font-size: 10px;
}

.conversation-actions {
  display: none;
  flex: 0 0 auto;
  gap: 0;
}

.conversation-item:hover .conversation-actions,
.conversation-item:focus-within .conversation-actions,
.conversation-item.is-active .conversation-actions {
  display: flex;
}

.conversation-actions .icon-button {
  width: 28px;
  height: 28px;
  font-size: 15px;
}

.archive-toggle {
  display: flex;
  align-items: center;
  gap: 8px;
  margin: 8px 10px 0;
  color: var(--color-text-secondary);
  font-size: 11px;
  user-select: none;
  cursor: pointer;
}

.archive-toggle input {
  accent-color: var(--color-accent);
}

.sidebar-footer {
  flex-shrink: 0;
  margin-top: 8px;
  padding-top: 8px;
  border-top: 1px solid var(--color-border-subtle);
}

.sidebar-settings {
  display: flex;
  align-items: center;
  gap: 12px;
  width: 100%;
  min-height: 44px;
  padding: 0 12px;
  border: 0;
  border-radius: var(--radius-md);
  background: transparent;
  color: var(--color-text-secondary);
  font-size: 13px;
  text-align: left;
}

.sidebar-settings .el-icon {
  font-size: 19px;
}

.sidebar-settings:hover {
  background: var(--color-surface-2);
  color: var(--color-text-primary);
}

.sidebar-settings.is-active {
  color: var(--color-text-accent);
  background: var(--color-accent-soft);
  font-weight: 600;
}

.companion-main {
  flex: 1;
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
}

.companion-header {
  display: flex;
  min-height: 92px;
  flex: 0 0 auto;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  padding: 18px 36px;
  border-bottom: 1px solid var(--color-border-subtle);
  box-sizing: border-box;
  -webkit-app-region: drag;
  user-select: none;
}

.header-title {
  min-width: 0;
}

.section-caption {
  display: block;
  color: var(--color-text-secondary);
  font-size: 11px;
  line-height: 1.6;
  letter-spacing: 0.04em;
}

.companion-header h1 {
  margin: 5px 0 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 20px;
  font-weight: 600;
}

.header-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  padding-right: 90px;
  -webkit-app-region: no-drag;
}

.connection-status {
  display: flex;
  align-items: center;
  gap: 7px;
  margin-right: 12px;
  color: var(--color-text-secondary);
  font-size: 11px;
  white-space: nowrap;
}

.connection-status i {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--color-text-muted);
}

.connection-status .is-available {
  background: var(--color-accent);
}

.icon-button {
  display: inline-grid;
  width: 34px;
  height: 34px;
  padding: 0;
  place-items: center;
  border: 0;
  border-radius: var(--radius-md);
  background: transparent;
  color: var(--color-text-secondary);
  font-size: 18px;
}

.icon-button:hover:not(:disabled) {
  background: var(--color-surface-2);
  color: var(--color-text-primary);
}

.chat-content {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 24px 36px;
  scrollbar-gutter: stable;
}

.thread-state {
  display: flex;
  flex-direction: column;
  justify-content: center;
  align-items: center;
  gap: 12px;
  min-height: 100%;
  padding: 28px 0 36px;
  box-sizing: border-box;
  text-align: center;
}

.thread-state .state-icon {
  color: var(--color-text-secondary);
  font-size: 34px;
}

.thread-state h2 {
  margin: 4px 0;
  font-size: 22px;
  font-weight: 550;
  letter-spacing: -0.03em;
}

.thread-state p {
  max-width: 420px;
  margin: 0;
  color: var(--color-text-secondary);
  font-size: 13px;
  line-height: 1.9;
}

.conversation-welcome {
  display: flex;
  min-height: 100%;
  box-sizing: border-box;
  flex-direction: column;
  justify-content: center;
  align-items: center;
  padding: 28px 0 36px;
  text-align: center;
}

.welcome-symbol {
  display: grid;
  position: relative;
  place-items: center;
  width: 76px;
  height: 76px;
  margin-bottom: 28px;
  border: 1px solid var(--color-border-subtle);
  border-radius: 26px;
  color: var(--color-text-accent);
  background: var(--color-surface-1);
  font-size: 36px;
  box-shadow: var(--shadow-sm);
}

.welcome-symbol>span {
  position: absolute;
  right: -5px;
  top: 9px;
  width: 15px;
  height: 15px;
  border: 4px solid var(--color-app-bg);
  border-radius: 50%;
  background: var(--color-accent);
}

.conversation-welcome h2 {
  margin: 13px 0;
  font-size: clamp(22px, 2.4vw, 30px);
  font-weight: 550;
  letter-spacing: -0.04em;
}

.conversation-welcome p {
  margin: 0;
  color: var(--color-text-secondary);
  font-size: 13px;
  line-height: 1.9;
}

.conversation-starters {
  display: flex;
  justify-content: center;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 28px;
}

.conversation-starters button {
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: 36px;
  padding: 8px 12px;
  border: 1px solid var(--color-border-subtle);
  border-radius: var(--radius-md);
  color: var(--color-text-secondary);
  background: var(--color-surface-1);
  font-size: 11px;
}

.conversation-starters button:hover {
  color: var(--color-text-accent);
  border-color: var(--color-accent);
}

.message-thread {
  max-width: 860px;
  margin: 0 auto;
}

.load-older {
  display: flex;
  justify-content: center;
  margin-bottom: 18px;
}

.day-divider {
  margin: 8px 0 28px;
  text-align: center;
  color: var(--color-text-secondary);
  font-size: 11px;
}

.chat-message {
  display: flex;
  gap: 12px;
  align-items: flex-start;
  margin: 20px 0;
}

.chat-message.is-user {
  flex-direction: row-reverse;
}

.chat-message.is-failed .message-bubble {
  border-color: var(--color-danger);
}

.message-avatar {
  display: grid;
  place-items: center;
  flex: 0 0 32px;
  height: 32px;
  background: var(--color-surface-2);
  border: 1px solid var(--color-border-subtle);
  border-radius: var(--radius-md);
  color: var(--color-text-secondary);
  font-size: 11px;
}

.message-column {
  min-width: 0;
  max-width: 76%;
}

.message-bubble {
  padding: 12px 16px;
  border: 1px solid var(--color-border-subtle);
  border-radius: 0 14px 14px 14px;
  background: var(--color-surface-1);
  color: var(--color-text-primary);
  font-size: 14px;
  line-height: 1.85;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}

.is-user .message-bubble {
  background: var(--color-accent-soft);
  border-color: transparent;
  border-radius: 14px 0 14px 14px;
}

.message-time {
  display: block;
  margin-top: 6px;
  color: var(--color-text-secondary);
  font-size: 10px;
}

.is-user .message-time {
  text-align: right;
}

.send-failed {
  color: var(--color-danger);
}

.memory-meta {
  color: var(--color-text-muted);
}

.text-button {
  margin-left: 6px;
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--color-text-accent);
  font-size: inherit;
  text-decoration: underline;
  text-underline-offset: 2px;
}

.streaming-cursor {
  display: inline-block;
  width: 2px;
  height: 14px;
  margin-left: 5px;
  vertical-align: middle;
  background: var(--color-accent);
  animation: cursor-blink 1s steps(2, start) infinite;
}

.composer-area {
  flex-shrink: 0;
  width: min(940px, 100%);
  align-self: center;
  padding: 0 36px 24px;
  box-sizing: border-box;
}

.service-notice {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  padding: 10px 2px 14px;
  color: var(--color-text-secondary);
  font-size: 11px;
  line-height: 1.7;
}

.service-notice>.el-icon {
  flex-shrink: 0;
  margin-top: 3px;
}

.service-notice>span {
  flex: 1;
}

.service-notice button {
  flex-shrink: 0;
  border: 0;
  padding: 0;
  background: transparent;
  color: var(--color-text-accent);
  font-size: inherit;
}

.composer-shell {
  border: 1px solid var(--color-border-subtle);
  border-radius: 16px;
  background: var(--color-surface-1);
  box-shadow: var(--shadow-sm);
  padding: 9px 14px 12px;
}

.composer-shell:focus-within {
  border-color: var(--color-accent);
}

.composer-shell textarea {
  display: block;
  box-sizing: border-box;
  width: 100%;
  min-height: 76px;
  max-height: 180px;
  resize: vertical;
  padding: 10px 6px;
  border: 0;
  outline: none;
  color: var(--color-text-primary);
  background: transparent;
  font-size: 14px;
  line-height: 1.8;
}

.composer-shell textarea:focus-visible {
  outline: none;
}

.composer-shell textarea::placeholder {
  color: var(--color-text-secondary);
}

.composer-footer {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 12px;
  padding-left: 6px;
}

.composer-footer>span {
  color: var(--color-text-secondary);
  font-size: 10px;
}

.shortcut-divider {
  margin: 0 8px;
  opacity: 0.6;
}

.send-button {
  display: inline-flex;
  align-items: center;
  gap: 12px;
  min-height: 36px;
  padding: 0 14px;
  border: 0;
  border-radius: var(--radius-md);
  background: var(--color-accent);
  color: var(--color-on-accent);
  font-size: 12px;
}

.send-button:hover:not(:disabled) {
  filter: brightness(1.06);
}

.chat-search {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 10px 36px;
  border-bottom: 1px solid var(--color-border-subtle);
  color: var(--color-text-secondary);
}

.chat-search input {
  flex: 1;
  min-width: 0;
  height: 32px;
  border: 0;
  background: transparent;
  color: var(--color-text-primary);
  font-size: 13px;
}

.chat-search>span {
  font-size: 11px;
}

.empty-search {
  text-align: center;
  padding-top: 60px;
  color: var(--color-text-secondary);
  font-size: 13px;
}

.settings-content {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 36px;
}

.settings-section {
  max-width: 820px;
  margin: 0 auto 32px;
}

.settings-heading {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: 20px;
  margin: 8px 0 24px;
}

.settings-heading h2 {
  margin: 9px 0;
  font-size: 20px;
  font-weight: 550;
}

.settings-heading p {
  max-width: 560px;
  margin: 0;
  color: var(--color-text-secondary);
  font-size: 12px;
  line-height: 1.8;
}

.profile-version {
  flex-shrink: 0;
  margin-top: 6px;
  color: var(--color-text-secondary);
  font-size: 11px;
  white-space: nowrap;
}

.profile-form {
  display: flex;
  flex-direction: column;
  gap: 18px;
}

.profile-field {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.field-label {
  color: var(--color-text-primary);
  font-size: 13px;
  font-weight: 600;
}

.profile-form input,
.profile-form textarea {
  box-sizing: border-box;
  width: 100%;
  padding: 9px 12px;
  border: 1px solid var(--color-border-subtle);
  border-radius: var(--radius-md);
  background: var(--color-input-surface);
  color: var(--color-text-primary);
  font-size: 13px;
  line-height: 1.7;
  outline: none;
}

.profile-form input:focus,
.profile-form textarea:focus {
  border-color: var(--color-border-primary);
}

.profile-form textarea {
  resize: vertical;
  min-height: 58px;
}

.profile-section {
  margin: 0;
  padding: 16px 18px 18px;
  border: 1px solid var(--color-border-subtle);
  border-radius: var(--radius-lg);
  background: var(--color-surface-1);
}

.profile-section legend {
  display: flex;
  align-items: baseline;
  gap: 10px;
  padding: 0 6px;
}

.profile-section legend strong {
  font-size: 13px;
  font-weight: 600;
}

.profile-section legend small {
  color: var(--color-text-secondary);
  font-size: 11px;
}

.profile-entry {
  display: grid;
  grid-template-columns: minmax(0, 170px) minmax(0, 1fr) auto;
  gap: 8px;
  align-items: start;
}

.profile-entry+.profile-entry {
  margin-top: 8px;
}

.add-entry {
  margin-top: 10px;
}

.profile-actions {
  display: flex;
  align-items: center;
  gap: 10px;
  padding-top: 4px;
}

.profile-maintenance {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  padding-top: 16px;
  margin-top: 20px;
  border-top: 1px solid var(--color-border-subtle);
}

.maintenance-delete {
  color: var(--color-danger);
}

.primary-button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-height: 38px;
  padding: 0 18px;
  border: 0;
  border-radius: var(--radius-md);
  background: var(--color-accent);
  color: var(--color-on-accent);
  font-size: 13px;
}

.primary-button:hover:not(:disabled) {
  filter: brightness(1.06);
}

.secondary-button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  min-height: 36px;
  flex-shrink: 0;
  padding: 0 12px;
  border: 1px solid var(--color-border-subtle);
  border-radius: var(--radius-md);
  background: var(--color-surface-1);
  font-size: 12px;
}

.secondary-button:hover:not(:disabled) {
  border-color: var(--color-border-primary);
  color: var(--color-text-accent);
}

.settings-error {
  margin: 0;
  color: var(--color-danger);
  font-size: 12px;
}

.sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  padding: 0;
  overflow: hidden;
  clip: rect(0, 0, 0, 0);
  white-space: nowrap;
}

@keyframes cursor-blink {
  to {
    visibility: hidden;
  }
}

@media (max-width: 1000px) {
  .agent-sidebar {
    flex-basis: 200px;
    padding-inline: 10px;
  }

  .header-actions {
    padding-right: 80px;
  }

  .connection-status {
    display: none;
  }

  .companion-header {
    padding-inline: 24px;
  }

  .chat-content {
    padding-inline: 24px;
  }

  .chat-search {
    padding-inline: 24px;
  }

  .composer-area {
    padding-inline: 24px;
  }

  .conversation-starters {
    max-width: 380px;
  }

  .settings-content {
    padding: 24px;
  }
}

@media (max-width: 700px) {
  .agent-sidebar {
    flex-basis: 156px;
    padding: 18px 8px 12px;
  }

  .sidebar-brand>div,
  .companion-card>span:last-child,
  .sidebar-brand small {
    display: none;
  }

  .companion-card {
    padding: 14px 0;
    margin: 12px 0 8px;
  }

  .companion-avatar {
    width: 44px;
    height: 44px;
    font-size: 17px;
  }

  .companion-card strong {
    max-width: 100%;
    font-size: 13px;
  }

  .conversation-actions .icon-button {
    width: 24px;
    height: 24px;
  }

  .companion-header {
    padding: 16px;
  }

  .companion-header h1 {
    font-size: 17px;
  }

  .header-actions {
    padding-right: 0;
    gap: 2px;
  }

  .chat-content {
    padding: 18px 14px;
  }

  .chat-search {
    padding-inline: 14px;
  }

  .composer-area {
    padding: 0 14px 14px;
  }

  .conversation-welcome h2 {
    font-size: 22px;
  }

  .message-column {
    max-width: 82%;
  }

  .settings-heading {
    flex-direction: column;
    gap: 6px;
  }

  .profile-entry {
    grid-template-columns: minmax(0, 1fr) auto;
  }

  .profile-entry input {
    grid-column: 1 / -1;
  }

  .profile-entry textarea {
    grid-column: 1 / 2;
  }

  .composer-footer>span {
    font-size: 9px;
  }
}

@media (prefers-reduced-motion: reduce) {

  *,
  *::before,
  *::after {
    animation: none !important;
    transition: none !important;
  }
}
</style>
