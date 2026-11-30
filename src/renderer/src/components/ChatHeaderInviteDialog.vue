<template>
    <el-dialog v-model="visible" :title="'邀请成员加入 ' + (conversation.name || '群聊')" width="380px"
        class="invite-dialog">
        <div class="invite-friend-list" v-if="availableFriends.length > 0">
            <div v-for="friend in availableFriends" :key="friend.friendId" class="invite-friend-item"
                :class="{ selected: selectedInviteUserIds.includes(friend.friendId) }"
                @click="toggleInviteFriend(friend.friendId)">
                <img :src="friend.avatar" class="invite-friend-avatar">
                <span class="invite-friend-name">{{ friend.remark || friend.username || '好友' }}</span>
                <el-checkbox :model-value="selectedInviteUserIds.includes(friend.friendId)" @click.stop
                    @change="toggleInviteFriend(friend.friendId)" />
            </div>
        </div>
        <div v-else class="invite-empty">
            <span>暂无可邀请的好友（所有好友已在群中）</span>
        </div>
        <template #footer>
            <el-button @click="visible = false">取消</el-button>
            <el-button type="primary" :disabled="selectedInviteUserIds.length === 0" :loading="inviting" @click="confirmInvite">
                邀请（{{ selectedInviteUserIds.length }}）
            </el-button>
        </template>
    </el-dialog>
</template>

<script lang="ts" setup>
import { ref, computed, watch } from 'vue';
import { ElMessage, ElCheckbox, ElButton, ElDialog } from 'element-plus';
import { friendInfo } from '@/stores/modules/ContactListStore';
import { groupMemberInfo } from '@/stores/modules/GroupMemberStore';
import { batchInviteMembersApi, getGroupMemberListApi, updateInvitedGroupAvatarApi } from '@/api/Conversation';
import { conversationInfo } from '@/stores/modules/ConversationStore';
import { getFriendList, updateConversation } from '@/db/dualDB';

const friendStore = friendInfo()
const groupMemberStore = groupMemberInfo()
const conversationStore = conversationInfo()
const inviting = ref(false)

const selectedInviteUserIds = ref<(number | string)[]>([])

const props = defineProps({
    conversation: { type: Object, default: () => ({}) },
    modelValue: { type: Boolean, default: false }
})

const emit = defineEmits(['update:modelValue'])

const visible = computed({
    get: () => props.modelValue,
    set: (val) => emit('update:modelValue', val)
})

const availableFriends = computed(() => {
    const allFriends = friendStore.friendInfoMap ? Object.values(friendStore.friendInfoMap) : []
    const groupMemberUserIds = new Set(
        (groupMemberStore.getGroupMemberList(props.conversation.id) || []).map((m: any) => String(m.userId))
    )
    return allFriends.filter((f: any) =>
        !groupMemberUserIds.has(String(f.friendId))
    )
})

const toggleInviteFriend = (friendUserId: number | string) => {
    const idx = selectedInviteUserIds.value.indexOf(friendUserId)
    if (idx >= 0) {
        selectedInviteUserIds.value.splice(idx, 1)
    } else {
        selectedInviteUserIds.value.push(friendUserId)
    }
}

watch(() => props.modelValue, async (val) => {
    if (val) {
        selectedInviteUserIds.value = []
        const piniaFriends = friendStore.friendInfoMap ? Object.values(friendStore.friendInfoMap) : []
        if (piniaFriends.length === 0) {
            try {
                const dbFriends = await getFriendList()
                if (dbFriends && dbFriends.length > 0) {
                    dbFriends.forEach((f: any) => friendStore.setFriendMap(f.friendId || f.userId, f))
                }
            } catch (e) {
                console.warn('加载好友列表失败', e)
            }
        }
    }
})

const confirmInvite = async () => {
    if (inviting.value || selectedInviteUserIds.value.length === 0) return
    const conversationId = props.conversation.id
    const userId = props.conversation.userId
    inviting.value = true
    try {
        const result = await batchInviteMembersApi(conversationId, selectedInviteUserIds.value.slice())
        if (result.code !== 1) throw new Error(result.msg || "邀请成员失败")
        const { addedCount, avatarTicket, avatarUrls } = result.data
        if (addedCount > 0) ElMessage.success(`已成功邀请 ${addedCount} 位成员入群`)
        else ElMessage.info("选中的好友已经在群里")
        visible.value = false
        selectedInviteUserIds.value = []

        const refreshMembers = getGroupMemberListApi(conversationId).then(res => {
            if (res.code !== 1 || !Array.isArray(res.data)) return
            groupMemberStore.groupMemberMap[conversationId] = res.data.map((item: any) => ({
                conversationId,
                userId: item.userId,
                username: item.username,
                role: item.role,
                avatar: item.avatar,
                isMute: item.isMute
            }))
        }).catch(error => console.warn("刷新群成员失败", error))

        if (avatarTicket) {
            try {
                const png = await (window as any).mediaHandleApi.updateGroupAvatar(avatarUrls)
                const changed = await updateInvitedGroupAvatarApi(conversationId, avatarTicket, png)
                if (changed.code !== 1) throw new Error(changed.msg || "群头像更新失败")
                if (changed.data) {
                    const avatar = changed.data
                    conversationStore.updateConversationAvatar(conversationId, avatar)
                    const owner = userId || await (window as any).userInfoApi.storeGetUserInfo("userId")
                    if (owner) {
                        await updateConversation({ id: conversationId, userId: owner }, { avatar })
                            .catch(error => console.warn("同步本地群头像失败", error))
                    }
                }
            } catch (error) {
                console.warn("更新群头像失败", error)
                ElMessage.warning("成员已入群，群头像更新失败")
            }
        }
        await refreshMembers
    } catch (error) {
        ElMessage.error(error instanceof Error ? error.message : "邀请成员失败")
    } finally {
        inviting.value = false
    }
}
</script>

<style scoped>
:deep(.invite-dialog) {
    --el-dialog-bg-color: rgba(var(--color-surface-rgb), 0.85) !important;
    background-color: var(--el-dialog-bg-color) !important;
    backdrop-filter: blur(20px) !important;
    border: 1px solid rgba(var(--color-accent-rgb), 0.4) !important;
    border-radius: 12px !important;
    box-shadow: 0 8px 32px rgba(var(--color-accent-rgb), 0.2) !important;
    overflow: hidden !important;
}

:deep(.invite-dialog .el-dialog__header) {
    border-bottom: 1px solid rgba(var(--color-accent-rgb), 0.2) !important;
    padding: 16px 20px !important;
    margin: 0 !important;
}

:deep(.invite-dialog .el-dialog__title) {
    color: var(--color-accent) !important;
    font-weight: 600 !important;
    font-size: 16px !important;
    text-shadow: 0 0 8px rgba(var(--color-accent-rgb), 0.3) !important;
}

:deep(.invite-dialog .el-dialog__headerbtn .el-dialog__close) {
    color: var(--color-text-muted) !important;
    transition: color 0.2s ease !important;
}

:deep(.invite-dialog .el-dialog__headerbtn .el-dialog__close:hover) {
    color: var(--color-accent) !important;
}

:deep(.invite-dialog .el-dialog__body) {
    padding: 12px 20px !important;
}

:deep(.invite-dialog .el-dialog__footer) {
    border-top: 1px solid rgba(var(--color-accent-rgb), 0.2) !important;
    padding: 12px 20px !important;
    display: flex !important;
    justify-content: flex-end !important;
    gap: 12px !important;
}

:deep(.invite-dialog .el-dialog__footer .el-button) {
    padding: 8px 20px !important;
    border: 1px solid rgba(var(--color-accent-rgb), 0.3) !important;
    background: rgba(var(--color-surface-rgb), 0.7) !important;
    color: var(--color-text-primary) !important;
    border-radius: 6px !important;
    transition: all 0.2s ease !important;
}

:deep(.invite-dialog .el-dialog__footer .el-button:hover) {
    background: rgba(var(--color-accent-rgb), 0.15) !important;
    border-color: rgba(var(--color-accent-rgb), 0.5) !important;
    color: var(--color-accent) !important;
}

:deep(.invite-dialog .el-dialog__footer .el-button--primary) {
    background: rgba(var(--color-accent-rgb), 0.2) !important;
    border-color: rgba(var(--color-accent-rgb), 0.5) !important;
    color: var(--color-accent) !important;
}

:deep(.invite-dialog .el-dialog__footer .el-button--primary:hover) {
    background: rgba(var(--color-accent-rgb), 0.35) !important;
    border-color: rgba(var(--color-accent-rgb), 0.7) !important;
    box-shadow: 0 0 12px rgba(var(--color-accent-rgb), 0.3) !important;
}

:deep(.invite-dialog .el-dialog__footer .el-button.is-disabled) {
    opacity: 0.4 !important;
    cursor: not-allowed !important;
}

:deep(.invite-dialog .el-checkbox__input .el-checkbox__inner) {
    background: rgba(var(--color-surface-rgb), 0.8) !important;
    border: 1px solid rgba(var(--color-accent-rgb), 0.4) !important;
}

:deep(.invite-dialog .el-checkbox__input.is-checked .el-checkbox__inner) {
    background: rgba(var(--color-accent-rgb), 0.8) !important;
    border-color: var(--color-accent) !important;
}

:deep(.invite-dialog .el-checkbox__input.is-checked .el-checkbox__inner::after) {
    border-color: #000 !important;
}

.invite-friend-list {
    max-height: 360px;
    overflow-y: auto;
    padding: 4px 0;
}

.invite-friend-item {
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 10px 14px;
    border-radius: 8px;
    cursor: pointer;
    transition: all 0.2s ease;
    border: 1px solid transparent;
}

.invite-friend-item:hover {
    background: rgba(var(--color-accent-rgb), 0.08);
    border-color: rgba(var(--color-accent-rgb), 0.15);
}

.invite-friend-item.selected {
    background: rgba(var(--color-accent-rgb), 0.12);
    border-color: rgba(var(--color-accent-rgb), 0.3);
}

.invite-friend-avatar {
    width: 40px;
    height: 40px;
    border-radius: 10px;
    object-fit: cover;
    border: 1px solid rgba(var(--color-accent-rgb), 0.3);
    flex-shrink: 0;
    transition: all 0.2s ease;
}

.invite-friend-item:hover .invite-friend-avatar {
    border-color: rgba(var(--color-accent-rgb), 0.6);
    box-shadow: 0 0 8px rgba(var(--color-accent-rgb), 0.2);
}

.invite-friend-name {
    flex: 1;
    font-size: 14px;
    color: var(--color-text-primary);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.invite-empty {
    display: flex;
    justify-content: center;
    align-items: center;
    height: 120px;
    color: var(--color-text-muted);
    font-size: 14px;
}

.invite-friend-list::-webkit-scrollbar {
    width: 4px;
}

.invite-friend-list::-webkit-scrollbar-track {
    background: transparent;
}

.invite-friend-list::-webkit-scrollbar-thumb {
    background: rgba(var(--color-accent-rgb), 0.3);
    border-radius: 2px;
}
</style>
