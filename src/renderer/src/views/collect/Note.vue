<template>
    <section class="collection-page">
        <header class="collection-header">
            <div class="collection-heading">
                <h1>笔记</h1>
                <span class="collection-count">{{ favoritesList.length }} 条</span>
            </div>
        </header>
        <div class="collection-body">
            <div v-if="favoritesList.length === 0" class="collection-empty">
                <el-icon><Notebook /></el-icon>
                <strong>暂无笔记</strong>
                <p>点击「新建笔记」记录内容。</p>
            </div>
            <el-scrollbar v-else style="width: 100%">
                <div class="collection-items">
                    <article v-for="note in favoritesList" :key="note.id" class="collection-item"
                        tabindex="0" role="button" @click="openInNote(note.id)"
                        @keydown.enter.self.prevent="openInNote(note.id)" @keydown.space.self.prevent="openInNote(note.id)">
                        <h2 class="collection-item-title">{{ note.title || '未命名笔记' }}</h2>
                        <div class="note-content-html" v-html="note.content"></div>
                        <div class="collection-time">{{ formatMessageTime(note.updatedAt || note.createdAt) }}</div>
                    </article>
                </div>
            </el-scrollbar>
        </div>
    </section>
</template>
<script setup lang="ts">
import { onMounted, onUnmounted, ref } from 'vue';
import { Notebook } from '@element-plus/icons-vue'
import { getFavoritesApi } from '@/api/Favorites';
import { addFavorites, getFavorites } from '@/db/dualDB';
import emitter from '@/utils/mitt';
import { formatMessageTime } from '@/utils/utils';

const favoritesList = ref<any>([])

const openInNote = (id: string | number) => {
    const noteData = favoritesList.value.find((note: any) => {
        return String(note.id) === String(id)
    });

    // 去除相应格式，否则无法在IPC进程间传递
    const data = { ...noteData };

    (window as any).windowToolApi.createNewWindow('createNote', data)

}

const getFavoritesList = async () => {
    // 从本地拉取
    favoritesList.value = await getFavorites()

    console.log(favoritesList)

    if (favoritesList.value.length === 0) {
        // 本地数据库没有，尝试从服务端拉取
        const res = await getFavoritesApi()
        favoritesList.value = res.data || []
        console.log(favoritesList.value)
        // 将从服务端拿到的数据存储到本地
        const favoritesPackList: any = []
        favoritesList.value.forEach((item: any) => {
            favoritesPackList.push({
                id: item.id,
                userId: String(item.userId),
                title: item.title,
                content: item.content,
                sourceUsername: item.sourceUsername,
                type: item.type,
                createdAt: item.createdAt,
                updatedAt: item.updatedAt
            })
        })
        addFavorites(favoritesPackList)
    }
}

onMounted(async () => {
    getFavoritesList()

    // 监听笔记更新事件
    emitter.on('note:updated', getFavoritesList)

})

// 组件卸载时移除监听
onUnmounted(() => {
    emitter.off('note:updated', getFavoritesList)
})
</script>
<style scoped>
@import '@/css/collectionPage.css';

.note-content-html {
    max-height: 160px;
    margin-bottom: 10px;
    overflow: hidden;
    color: var(--color-text-secondary);
    font-size: 14px;
    line-height: 1.6;
    overflow-wrap: anywhere;
}

:deep(.note-content-html img) {
    max-width: min(100%, 180px);
    max-height: 100px;
    border-radius: var(--radius-md);
    object-fit: contain;
}

:deep(.note-content-html strong),
:deep(.note-content-html b) {
    font-weight: 900;
    color: var(--color-accent);
    background: rgba(var(--color-accent-rgb), 0.15);
    padding: 0 3px;
    border-radius: 2px;
}

:deep(.note-content-html em),
:deep(.note-content-html i) {
    font-style: italic;
    color: var(--color-text-secondary);
}

:deep(.note-content-html h1) {
    font-size: 2em;
    font-weight: bold;
    margin: 0.8em 0 0.4em;
    color: var(--color-accent);
    border-bottom: 2px solid rgba(var(--color-accent-rgb), 0.5);
    padding-bottom: 0.3em;
    text-shadow: 0 0 8px rgba(var(--color-accent-rgb), 0.3);
}

:deep(.note-content-html h2) {
    font-size: 1.5em;
    font-weight: bold;
    margin: 0.7em 0 0.3em;
    color: var(--color-accent);
    text-shadow: 0 0 6px rgba(var(--color-accent-rgb), 0.2);
}

:deep(.note-content-html h3) {
    font-size: 1.2em;
    font-weight: bold;
    margin: 0.6em 0 0.3em;
    color: var(--color-text-accent);
}

:deep(.note-content-html p) {
    margin: 0.5em 0;
}

:deep(.note-content-html ul),
:deep(.note-content-html ol) {
    padding-left: 1.5rem;
    margin: 0.8em 0;
}

:deep(.note-content-html li) {
    margin: 0.3em 0;
}

:deep(.note-content-html blockquote) {
    border-left: 4px solid rgba(var(--color-accent-rgb), 0.6);
    padding-left: 1rem;
    margin: 1em 0;
    color: var(--color-text-secondary);
    font-style: italic;
    background: rgba(var(--color-accent-rgb), 0.05);
    padding: 0.5em 1rem;
    border-radius: 0 4px 4px 0;
}

:deep(.note-content-html code) {
    background: rgba(var(--color-accent-rgb), 0.15);
    color: var(--color-accent);
    padding: 2px 6px;
    border-radius: 3px;
    font-family: 'Consolas', 'Monaco', monospace;
    font-size: 0.9em;
}

:deep(.note-content-html pre) {
    background: rgba(var(--color-surface-rgb), 0.8);
    border: 1px solid rgba(var(--color-accent-rgb), 0.3);
    border-radius: 6px;
    padding: 12px;
    margin: 1em 0;
    overflow-x: auto;
}

:deep(.note-content-html pre code) {
    background: none;
    color: var(--color-accent);
    padding: 0;
    font-size: 0.9em;
    line-height: 1.5;
}

:deep(.note-content-html hr) {
    border: none;
    border-top: 2px solid rgba(var(--color-accent-rgb), 0.3);
    margin: 2em 0;
}

:deep(.note-content-html s),
:deep(.note-content-html strike) {
    text-decoration: line-through;
    color: var(--color-text-muted);
}

:deep(.note-content-html a) {
    color: var(--color-accent);
    text-decoration: underline;
    text-underline-offset: 2px;
    transition: all 0.2s ease;
}

:deep(.note-content-html a:hover) {
    color: var(--color-text-accent);
    text-shadow: 0 0 8px rgba(var(--color-accent-rgb), 0.4);
}
</style>
