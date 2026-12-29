<template>
    <el-dialog :model-value="!!member" title="群成员资料" width="min(380px, 92vw)" append-to-body
        @update:model-value="(open: boolean) => { if (!open) emit('close') }">
        <div v-if="member" class="member-profile">
            <div class="profile-identity">
                <el-avatar :size="56" :src="member.avatar" shape="square">{{ name.slice(0, 1) }}</el-avatar>
                <div>
                    <h3>{{ name }}</h3>
                    <span>{{ role }}</span>
                </div>
            </div>
            <dl class="profile-details">
                <dt>用户 ID</dt>
                <dd>{{ member.userId }}</dd>
                <template v-if="member.isMute === 1">
                    <dt>群内状态</dt>
                    <dd>已禁言</dd>
                </template>
            </dl>
        </div>
        <template v-if="member && !isSelf" #footer>
            <el-button v-if="label" type="primary" :loading="pending.has(String(member.userId))"
                :disabled="label === '已申请'" @click="act">
                {{ label }}
            </el-button>
            <div v-else-if="loadError" class="profile-status" role="status">
                <span>{{ loadError }}</span>
                <el-button text @click="refreshFriends">重试</el-button>
            </div>
            <span v-else class="profile-status" role="status">正在读取好友关系…</span>
        </template>
    </el-dialog>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { useContactActions } from '@/composables/useContactActions'
import type { GroupMember } from '@/stores/modules/GroupMemberStore'

const props = defineProps<{ member: GroupMember | null }>()
const emit = defineEmits<{ close: [] }>()
const { ownUserId, labelFor, loadError, pending, activate, refreshFriends } = useContactActions({
    applyMsg: '来自群聊',
    chatLabel: '发送消息',
    enabled: () => !!props.member
})

const name = computed(() => props.member?.username || '群成员')
const role = computed(() => {
    if (props.member?.role === 2) return '群主'
    if (props.member?.role === 1) return '管理员'
    return '群成员'
})
const isSelf = computed(() => String(props.member?.userId) === ownUserId.value)
const label = computed(() => labelFor(props.member?.userId))

async function act() {
    const member = props.member
    if (member && await activate(member) === 'chat' && props.member === member) emit('close')
}
</script>

<style scoped>
.profile-identity {
    display: flex;
    align-items: center;
    gap: 14px;
    min-width: 0;
}

.profile-identity .el-avatar {
    flex: none;
    border-radius: var(--radius-md);
    background: var(--color-surface-2);
    color: var(--color-text-secondary);
}

.profile-identity h3 {
    margin: 0 0 4px;
    color: var(--color-text-primary);
    font-size: 18px;
    overflow-wrap: anywhere;
}

.profile-identity span,
.profile-details dt,
.profile-status {
    color: var(--color-text-secondary);
    font-size: 12px;
}

.profile-details {
    display: grid;
    grid-template-columns: auto 1fr;
    gap: 8px 16px;
    margin: 16px 0 0;
    padding: 12px 14px;
    border: 1px solid var(--color-border-subtle);
    border-radius: var(--radius-md);
    background: var(--color-surface-1);
}

.profile-details dd {
    margin: 0;
    color: var(--color-text-primary);
    overflow-wrap: anywhere;
}
</style>
