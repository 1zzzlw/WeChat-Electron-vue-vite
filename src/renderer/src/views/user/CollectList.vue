<template>
    <div class="collect-list">
        <div class="collect-list-left">
            <div class="collect-top">
                <AutocompleteSearch @select-contact="openContact" @select-conversation="openConversation" @select-message="openMessage" />
            </div>
            <div class="collect-mid">
                <el-button type="primary" class="new-note" :icon="Plus" @click="createNote">新建笔记</el-button>
                <router-link to="/allCollectView" class="collect-link">
                    <el-icon><Star /></el-icon>全部收藏
                </router-link>
                <router-link to="/note" class="collect-link">
                    <el-icon><Notebook /></el-icon>笔记
                </router-link>
            </div>
            <div class="collect-bottom">
                <el-collapse :expand-icon-position="'left'">
                    <el-collapse-item title="标签">
                        <p class="tags-empty">暂无标签</p>
                    </el-collapse-item>
                </el-collapse>
            </div>
        </div>
        <div class="collect-list-right">
            <router-view v-slot="{ Component }">
                <component :is="Component" v-if="Component" />
                <ChatWelcome v-else />
            </router-view>
        </div>
    </div>
</template>
<script setup lang="ts">
import { Notebook, Plus, Star } from '@element-plus/icons-vue'
import ChatWelcome from '@/components/ChatWelcome.vue'
import { useRouter } from 'vue-router'
import { ElMessage } from 'element-plus'
import { conversationInfo } from '@/stores/modules/ConversationStore'
import { getConversationInfoById, updateConversation } from '@/db/dualDB'
import { formatMessageTime } from '@/utils/utils'
import type { Conversation } from '@/types/conversation'
import type { Friend } from '@/types/friend'
import type { LocalMessageMatch } from '@/types/localSearch'
import AutocompleteSearch from '@/components/AutocompleteSearch.vue';

const router = useRouter()
const conversationStore = conversationInfo()
const openContact = (friend: Friend) => router.push({ path: '/friendInfo', query: { friendId: String(friend.friendId) } })
const openConversation = (conversation: Conversation, messageId?: string) => {
    conversationStore.setConversationMap(conversation.id, { ...conversation, status: 1, latestMsgTime: formatMessageTime(conversation.latestMsgTime) })
    updateConversation({ id: conversation.id }, { status: 1 })
    router.push({ path: '/chat', query: { conversationId: conversation.id, ...(messageId ? { messageId } : {}) } })
}
const openMessage = async (message: LocalMessageMatch) => {
    try {
        const conversation = await getConversationInfoById(message.conversationId)
        if (!conversation) throw new Error('会话不存在')
        openConversation(conversation, message.id)
    } catch { ElMessage.error('暂时无法打开此会话，请重试') }
}
const createNote = () => {
    (window as any).windowToolApi.createNewWindow('createNote')
}
</script>
<style scoped>
@import "@/css/layout.css";

.collect-list-left {
    width: clamp(168px, 23vw, 224px);
    box-sizing: border-box;
}

.collect-top {
    height: auto;
    justify-content: stretch;
    padding: 14px 12px 10px;
}

.collect-mid {
    display: grid;
    gap: 4px;
    padding: 0 12px 12px;
}

.new-note {
    height: 36px;
    margin: 0 0 8px;
}

.collect-link {
    display: flex;
    align-items: center;
    gap: 9px;
    padding: 9px 10px;
    border: 1px solid transparent;
    border-radius: var(--radius-md);
    color: var(--color-text-secondary);
    text-decoration: none;
    font-size: 13px;
}

.collect-link:hover {
    background: var(--color-surface-1);
    color: var(--color-text-primary);
}

.collect-link.router-link-exact-active {
    border-color: var(--color-border-subtle);
    background: var(--color-accent-soft);
    color: var(--color-text-accent);
    font-weight: 600;
}

.collect-bottom {
    padding-inline: 12px;
    border-top: 1px solid var(--color-border-subtle);
}

.tags-empty {
    margin: 0;
    padding: 4px 0 12px 10px;
    color: var(--color-text-muted);
    font-size: 12px;
}

:deep(.el-collapse) {
    background-color: transparent;
    border: none;
}

:deep(.el-collapse-item__header),
:deep(.el-collapse-item__wrap),
:deep(.el-collapse-item__content) {
    padding: 0;
    background-color: transparent;
    border: none;
}

:deep(.el-collapse-item__header) {
    color: var(--color-text-primary);
}

.collect-list-right {
    flex: 1;
    min-width: 0;
    height: 100%;
    overflow: hidden;
    display: flex;
    flex-direction: column;
}
</style>
