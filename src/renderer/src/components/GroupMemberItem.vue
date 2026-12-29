<template>
    <button class="member-item" type="button" @click="$emit('profile')">
        <el-avatar :src="member.avatar" shape="square" :size="44" class="member-avatar">
            {{ name.slice(0, 1) }}
        </el-avatar>
        <span class="member-name" :title="name">{{ name }}</span>
        <span v-if="member.role > 0 || member.isMute === 1" class="member-tags">
            <span v-if="member.role === 2" class="member-role-tag owner-tag">群主</span>
            <span v-else-if="member.role === 1" class="member-role-tag">管理员</span>
            <span v-if="member.isMute === 1" class="member-role-tag mute-tag">禁言</span>
        </span>
    </button>
</template>

<script lang="ts" setup>
import { computed } from 'vue'
import type { GroupMember } from '@/stores/modules/GroupMemberStore'

const props = defineProps<{ member: GroupMember }>()
defineEmits<{ profile: [] }>()
const name = computed(() => props.member.username || '群成员')
</script>

<style scoped>
.member-item {
    display: flex;
    width: 100%;
    min-width: 0;
    flex-direction: column;
    align-items: center;
    gap: 6px;
    padding: 9px 3px;
    border: 1px solid transparent;
    border-radius: var(--radius-md);
    background: transparent;
    font: inherit;
    cursor: pointer;
}

.member-item:hover,
.member-item:focus-visible {
    background: var(--color-surface-2);
    border-color: var(--color-border-subtle);
}

.member-item:focus-visible {
    outline: 1px solid var(--color-text-accent);
}

.member-avatar {
    border: 1px solid var(--color-border-subtle);
    border-radius: var(--radius-md);
    background: var(--color-surface-2);
    color: var(--color-text-secondary);
}

.member-name {
    max-width: 100%;
    overflow: hidden;
    color: var(--color-text-primary);
    font-size: 12px;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.member-tags {
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    gap: 4px;
}

.member-role-tag {
    padding: 1px 5px;
    border-radius: var(--radius-sm);
    background: var(--color-surface-2);
    color: var(--color-text-secondary);
    font-size: 10px;
    white-space: nowrap;
}

.owner-tag {
    background: var(--color-accent-soft);
    color: var(--color-text-accent);
}

.mute-tag {
    color: var(--color-danger);
}
</style>
