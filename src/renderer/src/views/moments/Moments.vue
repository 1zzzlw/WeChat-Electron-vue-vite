<template>
  <div class="moments-count">
    <header class="moments-header">
      <h1>世界频道</h1>
    </header>

    <div class="moments-toolbar">
      <form class="search-group" role="search" @submit.prevent="handleSearch">
        <el-input v-model="searchKeyword" placeholder="搜索帖子内容" aria-label="搜索帖子内容"
          spellcheck="false" clearable @clear="handleSearch">
          <template #prefix><el-icon><Search /></el-icon></template>
        </el-input>
        <button class="search-submit" type="submit">搜索</button>
      </form>

      <div class="toolbar-actions">
        <el-select v-model="label" @change="changeSortWay" aria-label="帖子排序"
          class="sort-select" popper-class="moments-select-popper">
          <el-option label="最新" value="1" />
          <el-option label="最热" value="0" />
        </el-select>
        <button class="my-posts-btn" type="button" @click="goMyPosts">我的帖子</button>
      </div>
    </div>

    <!-- 帖子列表 -->
    <div class="moments-content">
      <el-scrollbar ref="scrollbarRef" style="height: 100%; width: 100%">
        <div class="post-list" ref="postListRef" @load.capture="onImageSettled" @error.capture="onImageSettled">
          <div v-if="postList.length === 0" class="empty-state" role="status">
            <p>{{ loading ? '正在加载动态…' : loadError || (activeKeyword ? '没有找到匹配的帖子' : '还没有动态，快来发布第一条吧！') }}</p>
            <el-button v-if="loadError" @click="changeSortWay">重新加载</el-button>
          </div>

          <!-- 单条动态 -->
          <div class="post-item" v-for="(post, index) in postList" :key="post.id" :data-post-id="post.id">
            <div class="post-card" :style="{ '--card-delay': Math.min(index % 20, 6) * 25 + 'ms' }">
            <!-- 用户信息头部 -->
            <div class="post-header">
              <div class="user-info" @click="openUserMoments(post.userId, post)">
                <img v-if="post.avatar" :src="post.avatar" alt="" class="user-avatar" loading="lazy" />
                <span v-else class="user-avatar" aria-hidden="true">
                  {{ (post.username || '用户').slice(0, 1) }}
                </span>
                <div class="user-details">
                  <div class="username">{{ post.username }}</div>
                  <div class="post-time">{{ formatMomentsTime(post.publishTime) }}</div>
                </div>
              </div>
              <el-button v-if="labelFor(post.userId)" class="author-action" size="small"
                :loading="pendingAuthors.has(String(post.userId))" :disabled="labelFor(post.userId) === '已申请'"
                @click="activateAuthor(post)">{{ labelFor(post.userId) }}</el-button>
            </div>

            <!-- 动态内容 -->
            <div class="post-content" @click="openInfo(post.id)">
              <div class="post-text-wrapper" v-html="post.content"></div>
            </div>

            <!-- 互动区域 -->
            <div class="post-actions">
              <button type="button" class="action-item" :class="{ active: post.liked }"
                aria-label="点赞" :aria-pressed="!!post.liked" :disabled="liking.has(String(post.id))"
                @click="toggleLike(post)">
                <el-icon>
                  <i class="iconfont icon-xihuan" :class="{ 'is-liked': post.liked }" />
                </el-icon>
                <span>{{ post.likeCount > 0 ? post.likeCount : '点赞' }}</span>
              </button>
              <div class="action-item" :class="{ active: post.showComments }" @click="openInfo(post.id)">
                <el-icon>
                  <ChatLineRound />
                </el-icon>
                <span>{{ post.commentCount > 0 ? post.commentCount : '评论' }}</span>
              </div>
              <button v-if="ownUserId && String(post.userId) !== ownUserId" type="button" class="action-item"
                @click="rewardPostId = post.id; rewardDialogVisible = true">
                <el-icon>
                  <Coin />
                </el-icon>
                <span>{{ post.rewardAmount > 0 ? '¥' + post.rewardAmount : '打赏' }}</span>
              </button>
            </div>
            </div>
          </div>
        </div>

        <!-- 探测器：只要它出现在屏幕里，就代表到底了 -->
        <div ref="loadMoreRef" class="load-more-trigger">
          <div v-if="loading" class="loading-status">
            <el-icon class="is-loading">
              <Loading />
            </el-icon>
            <span>正在加载更多...</span>
          </div>
          <div v-else-if="loadError" class="loading-status"><el-button @click="loadMore('bottom')">加载失败，点击重试</el-button></div>
          <div v-else-if="noMore" class="no-more-status">
            <span>— 没有更多动态了 —</span>
          </div>
          <div v-else class="ready-status">
            <!-- 初始状态显示一个透明的占位，确保探测器有高度 -->
          </div>
        </div>
      </el-scrollbar>
    </div>

    <MomentRewardDialog v-if="rewardPostId !== null" :key="rewardPostId"
      v-model="rewardDialogVisible" :post-id="rewardPostId" />

    <!-- 右下角悬浮发布按钮 -->
    <div class="fab-button" @click="openPublishWindow">
      <el-icon :size="28">
        <Plus />
      </el-icon>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ChatLineRound, Coin, Plus, Search, Loading } from '@element-plus/icons-vue'
import { onMounted, ref, onUnmounted, nextTick, watch } from 'vue'
import { listByNewApi, listByHot, searchMomentsApi } from '@/api/Moments'
import { MomentsItem } from '@/types/moments'
import type { ScrollbarDirection } from 'element-plus'
import { ElMessage } from 'element-plus'
import Masonry from 'masonry-layout'
import emitter from '@/utils/mitt';
import { formatMomentsTime } from '@/utils/utils'
import { useMomentsImageLazy } from '@/composables/useMomentsImageLazy'
import { openUserMoments } from '@/utils/momentWindows'
import MomentRewardDialog from '@/components/MomentRewardDialog.vue'
import { useContactActions } from '@/composables/useContactActions'
import { useMomentLikes } from '@/composables/useMomentLikes'

const searchKeyword = ref('')
const activeKeyword = ref('')
const label = ref('0')
const pageDTO = ref({
  page: 0,
  pageSize: 20
})
const postList = ref<MomentsItem[]>([])

// 打赏弹窗状态
const rewardDialogVisible = ref(false)
const rewardPostId = ref<string | number | null>(null)
const { ownUserId, labelFor, pending: pendingAuthors, activate: activateAuthor } = useContactActions()
const { liking, toggleLike } = useMomentLikes()

const loadMoreRef = ref<HTMLElement>()
const postListRef = ref<HTMLElement | null>(null)
const scrollbarRef = ref()
const loading = ref(false)
const noMore = ref(false)
const loadError = ref('')
const MAX_POSTS = 150
const LOAD_MORE_MARGIN = 160
let masonry: Masonry | null = null
let observer: IntersectionObserver | null = null
let resizeObserver: ResizeObserver | null = null
let layoutFrame = 0
let itemsChanged = false
let viewportChanged = false
let disposed = false
let listVersion = 0
let scrollAnchor: { id: string; top: number } | null = null
const motion = matchMedia('(prefers-reduced-motion: reduce)')
const imageLazy = useMomentsImageLazy(postListRef, { preloadMargin: 800 })

// 图片、数据与窗口尺寸的更新在一帧内合并；只有列表成员变化才重新扫描卡片。
function scheduleLayout() {
  if (disposed || layoutFrame) return
  layoutFrame = requestAnimationFrame(() => {
    layoutFrame = 0
    if (!masonry || !postListRef.value) return
    if (viewportChanged) { postListRef.value.style.width = ''; viewportChanged = false }
    const listChanged = itemsChanged
    const instant = listChanged || !!scrollAnchor
    if (listChanged) { masonry.reloadItems?.(); itemsChanged = false }
    // 新卡片直接放到目标列，入场动画由内层负责，防止从原点滑过视口误触发全部图片加载。
    if (instant) masonry.option?.({ transitionDuration: 0 })
    masonry.layout?.()
    if (scrollAnchor) {
      const card = [...postListRef.value.querySelectorAll<HTMLElement>('.post-item')].find(item => item.dataset.postId === scrollAnchor!.id)
      const viewport = postListRef.value.closest('.el-scrollbar__wrap')
      if (card && viewport) viewport.scrollTop += card.getBoundingClientRect().top - scrollAnchor.top
      scrollAnchor = null
    }
    if (listChanged) imageLazy.observeAll()
    if (instant) updateMotion()
    // 布局完成后再观察末尾，避免首次渲染时误判到底，也支持短页面继续翻页。
    if (observer && loadMoreRef.value) { observer.unobserve(loadMoreRef.value); observer.observe(loadMoreRef.value) }
  })
}
function onImageSettled(event: Event) {
  if (event.target instanceof HTMLImageElement && !event.target.classList.contains('user-avatar')) scheduleLayout()
}
watch(() => postList.value.map(post => post.id), () => {
  itemsChanged = true
  scheduleLayout()
}, { flush: 'post' })

function processIncomingPosts(moments: MomentsItem[]) {
  return moments.map(post => ({ ...post, content: imageLazy.processContent(post.content || '') }))
}

async function fetchPosts(reset: boolean) {
  if (!reset && (loading.value || noMore.value)) return
  const version = reset ? ++listVersion : listVersion
  const nextPage = reset ? 1 : pageDTO.value.page + 1
  const sort = label.value
  const keyword = activeKeyword.value
  const pageSize = pageDTO.value.pageSize
  loading.value = true
  loadError.value = ''
  if (reset) { scrollAnchor = null; postList.value = []; pageDTO.value.page = 0; noMore.value = false; scrollbarRef.value?.setScrollTop(0) }
  try {
    const response = keyword
      ? await searchMomentsApi(keyword, nextPage, pageSize, sort === '0')
      : sort === '0'
        ? await listByHot(nextPage, pageSize)
        : await listByNewApi(reset ? 0 : postList.value.at(-1)?.id || 0)
    if (disposed || version !== listVersion) return
    const incoming = keyword || sort === '0' ? response.data?.data : response.data
    if (!Array.isArray(incoming)) throw new Error('动态加载失败，请重试')
    const existing = new Set(postList.value.map(post => post.id))
    const additions = processIncomingPosts(incoming).filter(post => {
      if (existing.has(post.id)) return false
      existing.add(post.id)
      return true
    })
    // 页面末尾不再重复请求空结果；分页游标只在请求成功后推进。
    noMore.value = additions.length === 0 || (!!keyword && nextPage * pageSize >= response.data.total)
    pageDTO.value.page = nextPage
    const merged = [...postList.value, ...additions]
    if (merged.length > MAX_POSTS && postListRef.value) {
      const viewport = postListRef.value.closest('.el-scrollbar__wrap')?.getBoundingClientRect()
      const retained = new Set(merged.slice(-MAX_POSTS).map(post => String(post.id)))
      const anchor = [...postListRef.value.querySelectorAll<HTMLElement>('.post-item')].find(card => {
        const rect = card.getBoundingClientRect()
        return viewport && retained.has(card.dataset.postId || '') && rect.bottom > viewport.top && rect.top < viewport.bottom
      })
      if (anchor) scrollAnchor = { id: anchor.dataset.postId!, top: anchor.getBoundingClientRect().top }
    }
    postList.value = merged.slice(-MAX_POSTS)
  } catch {
    if (!disposed && version === listVersion) loadError.value = keyword ? '搜索失败，请重试' : '动态加载失败，请重试'
  } finally { if (!disposed && version === listVersion) loading.value = false }
}
const loadMore = (direction: ScrollbarDirection | string) => { if (direction === 'bottom') return fetchPosts(false) }
const changeSortWay = () => fetchPosts(true)

const handleSearch = () => {
  const keyword = searchKeyword.value.trim()
  if (!keyword && !activeKeyword.value) return
  if (keyword === activeKeyword.value && loading.value) return
  activeKeyword.value = keyword
  return fetchPosts(true)
}

const goMyPosts = () => {
  openUserMoments()
}

const openInfo = (id: string | number) => {
  (window as any).windowToolApi.createNewWindow('momentInfoView', id)
}

const openPublishWindow = () => {
  (window as any).windowToolApi.createNewWindow('createMomentView', null)
}

const handleNewPostPublished = () => { void fetchPosts(true) }
const updateMotion = () => { masonry?.option?.({ transitionDuration: motion.matches ? 0 : '0.22s' }) }

onMounted(async () => {
  await nextTick()
  if (!postListRef.value) return
  masonry = new Masonry(postListRef.value, {
    itemSelector: '.post-item', columnWidth: '.post-item', gutter: 16, fitWidth: true,
    horizontalOrder: true, transitionDuration: motion.matches ? 0 : '0.22s', resize: false, initLayout: false
  })
  imageLazy.initObserver()
  const viewport = postListRef.value.closest<HTMLElement>('.el-scrollbar__wrap')
  observer = new IntersectionObserver(entries => {
    const sentinel = loadMoreRef.value
    if (loadError.value || !viewport?.clientHeight || !sentinel || !entries.at(-1)?.isIntersecting) return
    // 瀑布流重排时队列可能还留有旧的探测结果，再用当前滚动位置确认。
    if (sentinel.getBoundingClientRect().top <= viewport.getBoundingClientRect().bottom + LOAD_MORE_MARGIN) {
      void fetchPosts(false)
    }
  }, { root: viewport, rootMargin: `${LOAD_MORE_MARGIN}px 0px` })
  await fetchPosts(true)
  if (disposed) return
  let previousWidth = viewport?.clientWidth
  resizeObserver = new ResizeObserver(() => {
    const width = viewport?.clientWidth
    if (width === previousWidth) return
    previousWidth = width
    viewportChanged = true
    scheduleLayout()
  })
  if (viewport) resizeObserver.observe(viewport)
  motion.addEventListener('change', updateMotion)
  emitter.on('moments:updated', handleNewPostPublished)
})
onUnmounted(() => {
  disposed = true
  listVersion++
  if (layoutFrame) cancelAnimationFrame(layoutFrame)
  observer?.disconnect()
  resizeObserver?.disconnect()
  imageLazy.destroy()
  masonry?.destroy?.()
  motion.removeEventListener('change', updateMotion)
  emitter.off('moments:updated', handleNewPostPublished)
})
</script>

<style scoped>
.moments-header {
  display: flex;
  align-items: center;
  padding: 14px clamp(16px, 3vw, 32px) 4px;
  -webkit-app-region: drag;
}

.moments-header h1 {
  margin: 0;
  color: var(--color-text-primary);
  font-size: 21px;
  font-weight: 650;
}

.moments-toolbar {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  align-items: center;
  gap: 10px 20px;
  padding: 12px clamp(16px, 3vw, 32px) 16px;
  border-bottom: 1px solid var(--color-border-subtle);
  -webkit-app-region: no-drag;
}

.search-group {
  display: flex;
  flex: 1 1 260px;
  align-items: center;
  min-width: 0;
  max-width: 520px;
  gap: 4px;
  padding: 3px;
  border: 1px solid var(--color-border-subtle);
  border-radius: var(--radius-md);
  background: var(--color-surface-1);
}

.search-group:focus-within {
  border-color: var(--color-text-accent);
}

.search-group :deep(.el-input__wrapper) {
  min-height: 32px;
  background: transparent;
  /* 搜索表单已经提供边界和焦点状态，覆盖全局输入框描边。 */
  border: 0 !important;
}

.search-group :deep(.el-input__inner) {
  color: var(--color-text-primary);
}

.search-group :deep(.el-input__prefix),
.search-group :deep(.el-input__inner::placeholder) {
  color: var(--color-text-muted);
}

.search-submit,
.my-posts-btn {
  flex: none;
  height: 32px;
  padding: 0 12px;
  border: 1px solid var(--color-border-subtle);
  border-radius: var(--radius-sm);
  background: var(--color-surface-1);
  color: var(--color-text-primary);
  font: inherit;
  font-size: 13px;
  white-space: nowrap;
  cursor: pointer;
}

.search-submit {
  border-color: transparent;
  background: var(--color-accent-soft);
  color: var(--color-text-accent);
  font-weight: 600;
}

.search-submit:hover,
.my-posts-btn:hover {
  border-color: var(--color-text-accent);
}

.search-submit:focus-visible,
.my-posts-btn:focus-visible {
  outline: 1px solid var(--color-text-accent);
  outline-offset: 2px;
}

.toolbar-actions {
  display: flex;
  align-items: center;
  gap: 8px;
}

.sort-select {
  width: 86px;
}

.moments-count {
  width: 100%;
  height: 100%;
  display: flex;
  flex-direction: column;
  background: var(--color-app-bg);
  backdrop-filter: none;
  -webkit-backdrop-filter: none;
  -webkit-app-region: no-drag;
  position: relative;
}

.moments-content {
  flex: 1;
  min-height: 0;
  overflow: hidden;
  width: 100%;
  height: 100%;
}

.moments-content :deep(.el-scrollbar__wrap) {
  /* 瀑布流定位前，页尾会短暂出现在顶部。由列表管理滚动位置，避免浏览器跟着页尾跳转。 */
  overflow-anchor: none;
}

.load-more-trigger {
  display: flex;
  justify-content: center;
  align-items: center;
  padding: 30px 0;
  color: var(--color-text-accent);
  font-size: 14px;
  min-height: 20px;
  /* 确保始终有高度 */
  width: 100%;
  clear: both;
}

.loading-status {
  display: flex;
  align-items: center;
  gap: 8px;
}

.no-more-status {
  color: var(--color-text-muted);
  letter-spacing: 1px;
}

.post-list {
  padding: 15px;
  box-sizing: border-box;
  position: relative;
  margin: 0 auto;
  /* 强制容器跟随父级缩小，触发 Masonry 响应 */
  max-width: 100%;
}

.post-item { width: 295px; margin-bottom: 16px; }
.post-card { padding: 20px; background: var(--color-bg-deep); border-radius: var(--radius-lg); border: 1px solid var(--color-border-subtle); box-shadow: var(--shadow-sm); animation: cardEnter .28s ease-out backwards; animation-delay: var(--card-delay, 0ms); transition: transform .18s ease, border-color .18s ease, box-shadow .18s ease; }
@keyframes cardEnter {
  from {
    opacity: 0;
    transform: scale(0.95) translateY(10px);
  }

  to {
    opacity: 1;
    transform: scale(1) translateY(0);
  }
}

.empty-state {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 80px 20px;
  color: var(--color-text-accent);
  gap: 16px;
}

/* 右下角悬浮按钮 */
.fab-button {
  position: fixed;
  right: 30px;
  bottom: 30px;
  width: 56px;
  height: 56px;
  border-radius: 50%;
  background: rgba(var(--color-accent-rgb), 0.85);
  backdrop-filter: none;
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  box-shadow:
    0 4px 16px rgba(var(--color-accent-rgb), 0.4),
    0 0 0 1px rgba(var(--color-accent-rgb), 0.3);
  transition: all 0.3s cubic-bezier(0.175, 0.885, 0.32, 1.275);
  color: var(--color-on-accent);
  z-index: 1000;
}

.fab-button:hover {
  background: rgba(var(--color-accent-rgb), 0.95);
  transform: scale(1.1) translateY(-2px);
  box-shadow:
    0 8px 24px rgba(var(--color-accent-rgb), 0.6),
    0 0 0 2px rgba(var(--color-accent-rgb), 0.5);
}

.fab-button:active {
  transform: scale(1.05);
  box-shadow: 0 4px 12px rgba(var(--color-accent-rgb), 0.5);
}

.post-card:hover {
  background: rgba(var(--color-surface-rgb), 0.4);
  border-color: rgba(var(--color-accent-rgb), 0.4);
  box-shadow:
    0 8px 25px rgba(var(--color-accent-rgb), 0.15),
    inset 0 0 10px rgba(var(--color-accent-rgb), 0.05);
  transform: translateY(-4px);
}

.post-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 15px;
}

.user-info {
  display: flex;
  align-items: center;
  gap: 12px;
}

.user-avatar {
  display: grid;
  width: 42px;
  height: 42px;
  place-items: center;
  border: 1px solid var(--color-border-subtle);
  border-radius: 50%;
  background: var(--color-accent-soft);
  color: var(--color-text-accent);
  flex-shrink: 0;
  object-fit: cover;
}

.user-details {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.username {
  font-size: 14px;
  font-weight: 600;
  color: var(--color-accent);
}

.post-time {
  font-size: 11px;
  color: var(--color-text-muted);
}

.post-content {
  margin-bottom: 12px;
  max-height: 400px;
  overflow: hidden;
}

/* 富文本排版样式 */
.post-text-wrapper {
  font-size: 14px;
  line-height: 1.6;
  color: var(--color-text-primary);
  margin-bottom: 12px;
  word-break: break-word;
  max-height: 300px;
  overflow: hidden;
}

:deep(.post-text-wrapper img) {
  max-width: 100%;
  /* 修正宽度 */
  min-height: 100px;
  /* 预留最小高度，减少重排剧烈程度 */
  background: rgba(var(--color-surface-rgb), 0.4);
  border-radius: var(--radius-md);
  margin: 8px auto;
  border: 2px solid rgba(var(--color-accent-rgb), 0.2);
  box-shadow: 0 2px 8px rgba(var(--color-accent-rgb), 0.15);
  transition: all 0.3s ease;
  display: block;
}

:deep(.post-text-wrapper img:hover) {
  border-color: rgba(var(--color-accent-rgb), 0.4);
  box-shadow: 0 4px 12px rgba(var(--color-accent-rgb), 0.3);
  transform: scale(1.02);
}

:deep(.post-text-wrapper h1) {
  font-size: 18px;
  font-weight: 700;
  color: var(--color-text-primary);
  margin: 10px 0 6px;
  border-bottom: 1px solid rgba(var(--color-accent-rgb), 0.2);
  padding-bottom: 4px;
}

:deep(.post-text-wrapper h2) {
  font-size: 16px;
  font-weight: 600;
  color: var(--color-text-primary);
  margin: 8px 0 5px;
  display: flex;
  align-items: center;
}

:deep(.post-text-wrapper h2::before) {
  content: '';
  width: 3px;
  height: 14px;
  background: var(--color-accent);
  margin-right: 8px;
  border-radius: 2px;
}

:deep(.post-text-wrapper h3) {
  font-size: 15px;
  font-weight: 600;
  color: var(--color-text-primary);
  margin: 6px 0 4px;
}

:deep(.post-text-wrapper strong) {
  color: var(--color-accent);
  font-weight: 600;
}

:deep(.post-text-wrapper blockquote) {
  border-left: 3px solid rgba(var(--color-accent-rgb), 0.4);
  background: rgba(var(--color-accent-rgb), 0.03);
  padding: 8px 12px;
  margin: 10px 0;
  border-radius: 0 4px 4px 0;
  color: var(--color-text-secondary);
  font-style: italic;
  font-size: 13px;
}

:deep(.post-text-wrapper p) {
  margin: 6px 0;
}

.post-actions {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding-top: 15px;
  margin-top: 10px;
  border-top: 1px solid var(--color-border-subtle);
}

.action-item {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 13px;
  color: var(--color-text-muted);
  background: transparent;
  border: 0;
  cursor: pointer;
  transition: all 0.3s ease;
  padding: 4px 8px;
  border-radius: var(--radius-sm);
}

.action-item:not(:disabled):hover {
  color: var(--color-accent);
  background: rgba(var(--color-accent-rgb), 0.05);
}

.action-item.active,
.action-item.active .iconfont.icon-xihuan {
  color: var(--color-danger);
}

.action-item.active:not(:disabled):hover {
  background: var(--color-surface-2);
}

:deep(.el-scrollbar__thumb) {
  background: rgba(var(--color-accent-rgb), 0.4);
  border-radius: 4px;
}

.action-item:active {
  transform: scale(0.95);
}

@media (prefers-reduced-motion: reduce) { .post-card { animation: none; transition: none; } }
</style>

<style>
/* 全局样式覆盖 el-select 下拉框 popper，因为 popper 默认挂载在 body 上 */
.moments-select-popper.el-popper {
  background: rgba(var(--color-surface-rgb), 0.8) !important;
  backdrop-filter: none !important;
  border: 1px solid rgba(var(--color-accent-rgb), 0.3) !important;
  border-radius: var(--radius-md) !important;
  box-shadow: 0 10px 25px rgba(0, 0, 0, 0.3) !important;
}

.moments-select-popper .el-select-dropdown__item {
  color: var(--color-text-secondary) !important;
  background-color: transparent !important;
  transition: all 0.2s ease !important;
}

.moments-select-popper .el-select-dropdown__item.hover,
.moments-select-popper .el-select-dropdown__item:hover {
  background: rgba(var(--color-accent-rgb), 0.25) !important;
  color: var(--color-accent) !important;
}

.moments-select-popper .el-select-dropdown__item.selected {
  color: var(--color-accent) !important;
  font-weight: 600 !important;
  background: rgba(var(--color-accent-rgb), 0.15) !important;
}

.moments-select-popper .el-select-dropdown__item.selected.hover,
.moments-select-popper .el-select-dropdown__item.selected:hover {
  background: rgba(var(--color-accent-rgb), 0.3) !important;
}

.moments-select-popper .el-popper__arrow::before {
  background: rgba(var(--color-surface-rgb), 0.8) !important;
  border: 1px solid rgba(var(--color-accent-rgb), 0.3) !important;
}
</style>
