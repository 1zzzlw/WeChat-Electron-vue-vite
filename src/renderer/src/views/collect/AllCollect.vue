<template>
    <section class="collection-page">
        <header class="collection-header">
            <div class="collection-heading">
                <h1>全部收藏</h1>
                <span class="collection-count">{{ favoritesList.length }} 条</span>
            </div>
        </header>

        <div class="collection-body">
            <div v-if="favoritesList.length === 0" class="collection-empty">
                <el-icon><Star /></el-icon>
                <strong>暂无收藏</strong>
                <p>右键点击聊天消息，选择「收藏」。</p>
            </div>
            <el-scrollbar v-else style="width: 100%">
                <div class="collection-items">
                    <article v-for="item in favoritesList" :key="item.id" class="collection-item"
                        @click="handleItemClick(item)">
                        <div class="item-header">
                            <span class="item-type">{{ getTypeLabel(item.type) }}</span>
                            <button type="button" class="delete-button" aria-label="删除收藏" title="删除收藏"
                                @click.stop="confirmDelete(item.id)">
                                <el-icon><Delete /></el-icon>
                            </button>
                        </div>
                        <h2 v-if="item.type === 0 && item.title" class="collection-item-title">{{ item.title }}</h2>

                        <div class="item-body">
                            <div v-if="item.type === 0" class="note-content-html" v-html="item.content"></div>
                            <div v-else-if="item.type === 1" class="text-content" v-html="item.content"></div>
                            <div v-else-if="item.type === 2" class="image-content">
                                <img :src="item.content" alt="收藏图片" @error="handleImageError">
                            </div>
                            <div v-else-if="item.type === 3" class="file-content">
                                <el-icon><VideoCamera /></el-icon>
                                <span>视频消息</span>
                            </div>
                            <div v-else class="file-content">
                                <el-icon><Document /></el-icon>
                                <span>{{ item.title || '文件消息' }}</span>
                            </div>
                        </div>

                        <div class="item-footer">
                            <span v-if="item.sourceUsername" class="source" :title="item.sourceUsername">
                                来自 {{ item.sourceUsername }}
                            </span>
                            <span class="collection-time">{{ formatMessageTime(item.updatedAt || item.createdAt) }}</span>
                        </div>
                    </article>
                </div>
            </el-scrollbar>
        </div>
    </section>
</template>

<script setup lang="ts">
import { Delete, Star, VideoCamera, Document } from '@element-plus/icons-vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { onMounted, onUnmounted, ref } from 'vue'
import { getFavoritesAll, deleteFavorite } from '@/db/dualDB'
import { getFavoritesAllApi, deleteFavoriteApi } from '@/api/Favorites'
import emitter from '@/utils/mitt'
import { formatMessageTime } from '@/utils/utils'

// 收藏列表数据
const favoritesList = ref<any[]>([])

/**
 * 获取类型标签文字
 */
const getTypeLabel = (type: number) => {
    const map: Record<number, string> = {
        0: '笔记',
        1: '文本',
        2: '图片',
        3: '视频',
        4: '文件'
    }
    return map[type] || '其他'
}


/**
 * 处理点击收藏项
 */
const handleItemClick = (item: any) => {
    if (item.type === 0) {
        // 笔记类型：打开笔记编辑窗口
        const data = { ...item }
        ;(window as any).windowToolApi.createNewWindow('createNote', data)
    } else if (item.type === 2) {
        // 图片类型：打开图片预览（构造与 imagePreview.vue 兼容的数据格式）
        const imageUrl = item.content
        const imageItem = {
            fileId: imageUrl,
            fileName: item.title || '收藏图片',
            fileSize: 0,
            remoteUrl: imageUrl
        }
        ;(window as any).windowToolApi.createNewWindow('imagePreview', {
            remoteUrl: imageUrl,
            currentImageId: imageUrl,
            imageUrlList: [imageItem]
        })
    } else if (item.type === 1) {
        // 文本类型：复制到剪贴板
        navigator.clipboard.writeText(item.content).then(() => {
            ElMessage.success('已复制到剪贴板')
        }).catch(() => {
            ElMessage.warning('复制失败')
        })
    }
}

/**
 * 图片加载错误处理
 */
const handleImageError = (e: Event) => {
    const target = e.target as HTMLImageElement
    target.style.display = 'none'
}

/**
 * 确认删除收藏
 */
const confirmDelete = async (id: string | number) => {
    try {
        await ElMessageBox.confirm('确定要删除这条收藏吗？', '提示', {
            confirmButtonText: '确定',
            cancelButtonText: '取消',
            type: 'warning'
        })

        // 从本地数据库删除
        deleteFavorite(id)

        // 从列表中移除
        favoritesList.value = favoritesList.value.filter(item => String(item.id) !== String(id))

        ElMessage.success('删除成功')

        // 异步同步删除到服务端（不阻塞本地操作，失败静默记录）
        deleteFavoriteApi(id).catch(err => {
            console.warn('收藏删除同步到服务端失败（本地已删除）:', err)
        })
    } catch (error) {
        // 用户取消
    }
}

/**
 * 加载收藏列表（优先从服务端加载，失败回退本地数据库）
 */
const loadFavorites = async () => {
    try {
        // 优先从服务端获取全量收藏
        const res = await getFavoritesAllApi()
        if (res && res.data) {
            favoritesList.value = res.data
            console.log('收藏列表（服务端）:', favoritesList.value)
            return
        }
    } catch (error) {
        console.warn('从服务端加载收藏失败，回退本地数据库:', error)
    }

    // 回退到本地数据库
    try {
        favoritesList.value = await getFavoritesAll()
        console.log('收藏列表（本地）:', favoritesList.value)
    } catch (error) {
        console.error('加载本地收藏失败:', error)
    }
}

onMounted(() => {
    loadFavorites()

    // 监听笔记更新事件，刷新列表
    emitter.on('note:updated', loadFavorites)
})

onUnmounted(() => {
    emitter.off('note:updated', loadFavorites)
})
</script>

<style scoped>
@import '@/css/collectionPage.css';

.item-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    margin-bottom: 8px;
}

.item-type {
    padding: 2px 7px;
    border-radius: var(--radius-sm);
    background: var(--color-accent-soft);
    color: var(--color-text-accent);
    font-size: 11px;
}

.item-body {
    margin-bottom: 10px;
}

.text-content {
    font-size: 14px;
    color: var(--color-text-primary);
    line-height: 1.6;
    max-height: 80px;
    overflow: hidden;
    word-break: break-all;
    white-space: normal;
}

:deep(.text-content p) {
    margin: 0;
    padding: 0;
}

.image-content {
    width: fit-content;
    max-width: 100%;
    border-radius: var(--radius-md);
    overflow: hidden;
    background: var(--color-surface-2);
}

.image-content img {
    max-width: 100%;
    max-height: 240px;
    object-fit: contain;
    display: block;
}

.file-content {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 10px 14px;
    background: var(--color-surface-2);
    border-radius: var(--radius-md);
}

.file-content .el-icon {
    font-size: 20px;
    color: var(--color-text-accent);
}

.file-content span {
    font-size: 14px;
    color: var(--color-text-secondary);
    overflow-wrap: anywhere;
}

/* tiptap HTML渲染样式 */
.note-content-html {
    font-size: 14px;
    color: var(--color-text-primary);
    line-height: 1.6;
    max-height: 100px;
    overflow: hidden;
}

:deep(.note-content-html img) {
    max-width: 30%;
    border-radius: 8px;
    margin: 8px auto;
    border: 2px solid rgba(var(--color-accent-rgb), 0.2);
    box-shadow: 0 2px 8px rgba(var(--color-accent-rgb), 0.15);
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
    font-size: 1.5em;
    font-weight: bold;
    margin: 0.5em 0 0.3em;
    color: var(--color-accent);
}

:deep(.note-content-html h2) {
    font-size: 1.3em;
    font-weight: bold;
    margin: 0.4em 0 0.2em;
    color: var(--color-accent);
}

:deep(.note-content-html h3) {
    font-size: 1.1em;
    font-weight: bold;
    margin: 0.3em 0 0.2em;
    color: var(--color-text-accent);
}

:deep(.note-content-html p) {
    margin: 0.3em 0;
}

:deep(.note-content-html ul),
:deep(.note-content-html ol) {
    padding-left: 1.5rem;
    margin: 0.5em 0;
}

:deep(.note-content-html blockquote) {
    border-left: 3px solid rgba(var(--color-accent-rgb), 0.6);
    padding-left: 0.8rem;
    margin: 0.5em 0;
    color: var(--color-text-secondary);
    font-style: italic;
    background: rgba(var(--color-accent-rgb), 0.05);
    padding: 0.3em 0.8rem;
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
    padding: 8px;
    margin: 0.5em 0;
    overflow-x: auto;
}

:deep(.note-content-html pre code) {
    background: none;
    color: var(--color-accent);
    padding: 0;
    font-size: 0.9em;
    line-height: 1.5;
}

:deep(.note-content-html a) {
    color: var(--color-accent);
    text-decoration: underline;
    text-underline-offset: 2px;
}

:deep(.note-content-html hr) {
    border: none;
    border-top: 1px solid rgba(var(--color-accent-rgb), 0.3);
    margin: 1em 0;
}

.item-footer {
    display: flex;
    align-items: center;
    gap: 12px;
    padding-top: 8px;
    border-top: 1px solid var(--color-border-subtle);
}

.source {
    min-width: 0;
    overflow: hidden;
    color: var(--color-text-secondary);
    font-size: 12px;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.item-footer .collection-time {
    margin-left: auto;
}

.delete-button {
    display: grid;
    place-items: center;
    width: 28px;
    height: 28px;
    border: 0;
    border-radius: var(--radius-sm);
    background: transparent;
    color: var(--color-text-secondary);
    font-size: 14px;
    cursor: pointer;
}

.delete-button:hover,
.delete-button:focus-visible {
    background: var(--color-surface-2);
    color: var(--color-danger);
}
</style>
