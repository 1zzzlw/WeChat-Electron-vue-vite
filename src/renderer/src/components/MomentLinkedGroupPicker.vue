<template>
    <el-select :model-value="modelValue" clearable filterable placeholder="关联交流群（可选）"
        aria-label="关联交流群" style="width: min(210px, 100%)" :loading="loading"
        @visible-change="loadGroups" @update:model-value="emit('update:modelValue', $event || '')">
        <el-option v-for="group in groups" :key="group.id" :label="group.name" :value="group.id">
            <span class="group-option">
                <el-avatar :size="26" shape="square" :src="group.avatar">{{ group.name.slice(0, 1) }}</el-avatar>
                <span>{{ group.name }}</span>
            </span>
        </el-option>
    </el-select>
</template>

<script setup lang="ts">
import { ref, watch } from 'vue'
import { ElMessage } from 'element-plus'
import { linkableGroupsApi } from '@/api/Conversation'

const props = defineProps<{ modelValue: string }>()
const emit = defineEmits<{ 'update:modelValue': [value: string] }>()
const groups = ref<{ id: string; name: string; avatar?: string }[]>([])
const loading = ref(false)

// 重新打开时取最新成员关系，刚接受邀请加入的群也能立即选择。
const loadGroups = async (visible: boolean) => {
    if (!visible || loading.value) return
    loading.value = true
    try {
        const response = await linkableGroupsApi()
        if (response.code !== 1) throw new Error(response.msg || '获取可关联的群聊失败')
        groups.value = response.data
    } catch (error) {
        ElMessage.error(error instanceof Error ? error.message : '获取可关联的群聊失败')
    } finally {
        loading.value = false
    }
}
watch(() => props.modelValue, (value) => {
    if (value && !groups.value.length) void loadGroups(true)
}, { immediate: true })
</script>

<style scoped>
.group-option {
    display: flex;
    align-items: center;
    gap: 8px;
}
</style>
