<template>
    <div class="moment-info-container">
        <!-- 侧边导航栏 -->
        <div class="sidebar" :class="{ 'is-collapsed': isSidebarCollapsed }">
            <div class="sidebar-header">
                <span v-show="!isSidebarCollapsed">目录</span>
                <button class="toggle-btn" @click="isSidebarCollapsed = !isSidebarCollapsed">
                    <el-icon>
                        <Fold v-if="!isSidebarCollapsed" />
                        <Expand v-else />
                    </el-icon>
                </button>
            </div>
            <div class="sidebar-content" v-show="!isSidebarCollapsed">
                <div v-if="headings.length === 0" class="empty-nav">暂无标题</div>
                <div v-for="(heading, index) in headings" :key="index" class="nav-item"
                    :class="[`level-${heading.level}`, { 'is-active': activeHeadingIndex === index }]"
                    @click="scrollToHeading(index)">
                    <span class="nav-dot"></span>
                    <span class="nav-text">{{ heading.text }}</span>
                </div>
            </div>
        </div>

        <!-- 主体内容区 -->
        <div class="main-content">
            <!-- 头部用户信息栏 -->
            <div class="header">
                <div class="header-left">
                    <img :src="momentInfo?.avatar" alt="头像" class="user-avatar" />
                    <div class="user-details">
                        <div class="username">{{ momentInfo?.username }}</div>
                        <div class="publish-time">{{ momentInfo?.publishTime }}</div>
                    </div>
                </div>
                <div class="header-actions">
                    <el-button v-if="momentInfo && authorLabel" class="author-action"
                        :loading="pendingAuthors.has(String(momentInfo.userId))" :disabled="authorLabel === '已申请'"
                        @click="activateAuthor(momentInfo)">
                        {{ authorLabel }}
                    </el-button>
                </div>
            </div>

            <!-- 帖子内容区 -->
            <div class="content-main" ref="contentMainRef" @scroll="handleScroll">
                <div class="post-content-wrapper">
                    <div class="post-text-wrapper" v-html="momentInfo?.content"></div>
                </div>
                <div v-if="momentInfo?.linkedGroup" class="post-content-wrapper">
                    <section class="linked-group-card" aria-label="帖子交流群">
                        <el-avatar class="linked-group-avatar" shape="square" :size="44" :src="momentInfo.linkedGroup.avatar">
                            {{ momentInfo.linkedGroup.name.slice(0, 1) }}
                        </el-avatar>
                        <div class="linked-group-info">
                            <span class="linked-group-label">{{ joinState === 'pending' ? '等待群主审批' : '交流群' }}</span>
                            <strong :title="momentInfo.linkedGroup.name">{{ momentInfo.linkedGroup.name }}</strong>
                        </div>
                        <el-button size="small" type="primary" plain :loading="joinBusy"
                            @click="activateLinkedGroup">{{ joinLabel }}</el-button>
                    </section>
                </div>

                <!-- 互动操作区 -->
                <div class="interaction-area">
                    <div class="likes-section">
                        <div class="likes-header">
                            <span class="likes-label">点赞 ({{ momentInfo?.likeCount }})</span>
                        </div>
                        <div class="likes-avatars">
                            <img v-for="liker in momentInfo?.likers" :key="liker.id" :src="liker.avatar"
                                :title="liker.username" class="liker-avatar" />
                        </div>
                    </div>
                    <div class="actions-bar">
                        <button type="button" class="action-item" :class="{ active: momentInfo?.liked }"
                            :aria-pressed="!!momentInfo?.liked" :disabled="!momentInfo || liking.has(String(momentInfo.id))"
                            @click="momentInfo && toggleLike(momentInfo)">
                            <el-icon><i class="iconfont icon-xihuan"
                                    :class="{ 'is-liked': momentInfo?.liked }" /></el-icon>
                            <span>{{ momentInfo?.liked ? '已点赞' : '点赞' }}</span>
                        </button>
                        <button v-if="canReward" type="button" class="action-item" @click="rewardVisible = true">
                            <el-icon>
                                <Coin />
                            </el-icon>
                            <span>打赏</span>
                        </button>
                    </div>
                </div>

                <!-- 评论输入框 -->
                <div class="comment-input-area">
                    <img :src="userAvatar" alt="我的头像" class="my-avatar" />
                    <div class="input-wrapper">
                        <textarea v-model="commentContent" placeholder="写下你的评论..." class="comment-textarea"
                            @keydown.enter.ctrl="handleSendComment" spellcheck="false"></textarea>
                        <div class="input-actions">
                            <span class="tip-text">Ctrl + Enter 发送</span>
                            <el-button type="primary" class="send-btn" :disabled="!commentContent.trim()"
                                @click="handleSendComment">
                                发送
                            </el-button>
                        </div>
                    </div>
                </div>

                <!-- 评论区 -->
                <div class="comments-section">
                    <section v-if="momentInfo?.acceptedComment" class="accepted-answer" aria-label="已采纳的回答">
                        <div class="accepted-answer-header">
                            <div class="accepted-answer-meta">
                                <strong class="accepted-answer-label">
                                    <el-icon aria-hidden="true"><CircleCheck /></el-icon>
                                    已采纳的回答
                                </strong>
                                <span class="accepted-answer-author">{{ momentInfo.acceptedComment.username }}</span>
                            </div>
                            <el-button v-if="isPostOwner" class="accepted-answer-action" size="small" plain
                                :loading="accepting" @click="changeAcceptedComment()">取消采纳</el-button>
                        </div>
                        <p class="accepted-answer-text">{{ momentInfo.acceptedComment.content }}</p>
                    </section>
                    <div class="comments-header">
                        <span class="comments-title">评论 ({{ momentInfo?.commentCount }})</span>
                    </div>
                    <div class="comments-list">
                        <div v-for="comment in momentInfo?.comments" :key="comment.id" class="comment-item">
                            <img :src="comment.avatar" class="comment-avatar" />
                            <div class="comment-content">
                                <div class="comment-user">{{ comment.username }}</div>
                                <div class="comment-text">{{ comment.content }}</div>
                                <div class="comment-footer">
                                    <span class="comment-time">{{ formatMomentsTime(comment.publishTime) }}</span>
                                    <div class="comment-actions">
                                        <div class="comment-action" :class="{ active: comment.liked }"
                                            @click="handleCommentLike(comment.id)">
                                            <el-icon><i class="iconfont icon-xihuan"
                                                    :class="{ 'is-liked': comment.liked }" /></el-icon>
                                            <span v-if="comment.likeCount > 0">{{ comment.likeCount }}</span>
                                        </div>
                                        <div class="comment-action"
                                            @click="handleCommentReply(comment.id, comment.username)">
                                            <el-icon>
                                                <ChatLineRound />
                                            </el-icon>
                                            <span>回复</span>
                                        </div>
                                        <el-button v-if="isPostOwner && String(comment.id) !== String(momentInfo?.acceptedComment?.id)"
                                            link type="primary" :disabled="accepting"
                                            @click="changeAcceptedComment(String(comment.id))">采纳</el-button>
                                    </div>
                                </div>
                                <!-- 回复列表 -->
                                <div class="reply-list" v-if="comment.replies && comment.replies.length > 0">
                                    <div class="reply-item" v-for="reply in comment.replies" :key="reply.id">
                                        <span class="reply-user">{{ reply.username }}</span>
                                        <span class="reply-to" v-if="reply.replyToUsername"> 回复 {{ reply.replyToUsername
                                        }}</span>
                                        <span class="reply-text">: {{ reply.content }}</span>
                                        <el-button v-if="isPostOwner && String(reply.id) !== String(momentInfo?.acceptedComment?.id)"
                                            link type="primary" :disabled="accepting"
                                            @click="changeAcceptedComment(String(reply.id))">采纳</el-button>
                                    </div>
                                    <div class="load-more-replies" v-if="hasMoreReplies(comment.id)"
                                        @click="handleLoadMoreReplies(comment.id)">
                                        查看更多回复
                                    </div>
                                </div>
                                <!-- 回复输入框 -->
                                <div class="reply-input-area" v-if="replyingToCommentId === comment.id">
                                    <textarea v-model="replyCommentContent"
                                        :placeholder="'回复 ' + replyingToUsername + '...'" class="reply-textarea"
                                        @keydown.enter.ctrl="handleSendReply" spellcheck="false"></textarea>
                                    <div class="reply-input-actions">
                                        <span class="tip-text">Ctrl + Enter 发送</span>
                                        <el-button type="primary" class="reply-send-btn"
                                            :disabled="!replyCommentContent.trim()" @click="handleSendReply">
                                            发送
                                        </el-button>
                                        <div class="reply-cancel-btn" @click="handleCancelReply">取消</div>
                                    </div>
                                </div>
                            </div>
                        </div>
                    </div>
                    <div class="load-more-comments" v-if="hasMoreComments" @click="handleLoadMoreComments">
                        加载更多评论
                    </div>
                </div>
            </div>
        </div>

        <!-- 窗口控制器 -->
        <WindowControls windowType="momentInfoView" />
        <MomentRewardDialog v-if="momentInfo && canReward" :key="momentInfo.id"
            v-model="rewardVisible" :post-id="momentInfo.id" />
    </div>
</template>

<script lang="ts" setup>
import { ChatLineRound, CircleCheck, Coin, Expand, Fold } from '@element-plus/icons-vue'
import { computed, onMounted, onUnmounted, ref } from 'vue'
import WindowControls from '@/components/WindowControls.vue'
import MomentRewardDialog from '@/components/MomentRewardDialog.vue'
import { momentDetail, publishComment, comments, commentReplies, publishCommentReply, likeComment, acceptMomentCommentApi } from '@/api/Moments'
import { getConversationListApi, momentJoinStateApi, requestMomentGroupJoinApi } from '@/api/Conversation'
import { addConversation, getConversationInfoById } from '@/db/dualDB'
import { MomentsItem } from '@/types/moments'
import { ElMessage } from 'element-plus'
import { formatMomentsTime } from '@/utils/utils'
import { useContactActions } from '@/composables/useContactActions'
import { useMomentLikes } from '@/composables/useMomentLikes'

const isSidebarCollapsed = ref(false)
const contentMainRef = ref<HTMLElement | null>(null)
const activeHeadingIndex = ref(-1)
const userAvatar = ref()
const momentInfo = ref<MomentsItem>()
const commentContent = ref('')
const rewardVisible = ref(false)
const { ownUserId, labelFor, pending: pendingAuthors, activate: activateAuthor } = useContactActions()
const { liking, toggleLike } = useMomentLikes()
const accepting = ref(false)
const isPostOwner = computed(() => !!momentInfo.value && String(momentInfo.value.userId) === ownUserId.value)
const joinState = ref('')
const joinBusy = ref(false)
const joinLabel = computed(() => {
    if (joinState.value === 'member') return '进入群聊'
    if (joinState.value === 'pending') return '刷新申请状态'
    if (joinState.value === 'rejected') return '重新申请'
    return '申请入群'
})

const changeAcceptedComment = async (commentId?: string) => {
    const post = momentInfo.value
    if (!post || accepting.value) return
    accepting.value = true
    try {
        const response = await acceptMomentCommentApi(post.id, commentId)
        if (response.code !== 1) throw new Error(response.msg || '更新采纳状态失败')
        const detail = await momentDetail(post.id)
        if (detail.code !== 1) throw new Error(detail.msg || '刷新动态失败')
        if (momentInfo.value === post) post.acceptedComment = detail.data?.acceptedComment
    } catch (error) {
        ElMessage.error(error instanceof Error ? error.message : '更新采纳状态失败')
    } finally {
        accepting.value = false
    }
}

const activateLinkedGroup = async () => {
    const post = momentInfo.value
    const groupId = post?.linkedGroup?.id
    if (!post || !groupId || joinBusy.value) return
    joinBusy.value = true
    try {
        const status = await momentJoinStateApi(post.id)
        if (status.code !== 1 || status.data.groupId !== groupId) {
            throw new Error(status.msg || '关联群聊已变更，请重新打开帖子')
        }
        if (momentInfo.value !== post) return
        joinState.value = status.data.status
        if (joinState.value === 'member') {
            // 申请获批后，客户端可能还没同步群会话，打开之前补写本地记录。
            let conversation = await getConversationInfoById(groupId)
            if (!conversation) {
                const result = await getConversationListApi()
                if (result.code !== 1) throw new Error(result.msg || '同步群聊失败')
                conversation = result.data.find((item: { id: string }) => item.id === groupId)
                if (!conversation || await addConversation(conversation) !== 1) throw new Error('无法同步群聊')
            }
            if (momentInfo.value === post) {
                ;(window as any).windowToolApi.createNewWindow('standaloneChat', { conversation })
            }
        } else if (joinState.value !== 'pending') {
            const result = await requestMomentGroupJoinApi(post.id)
            if (result.code !== 1) throw new Error(result.msg || '发送入群申请失败')
            if (momentInfo.value === post) {
                joinState.value = result.data.status
                if (joinState.value === 'pending') ElMessage.success('入群申请已提交')
            }
        }
    } catch (error) {
        ElMessage.error(error instanceof Error ? error.message : '无法打开关联群聊')
    } finally {
        joinBusy.value = false
    }
}
const authorLabel = computed(() => labelFor(momentInfo.value?.userId))
const canReward = computed(() => !!momentInfo.value && !!ownUserId.value
    && String(momentInfo.value.userId) !== ownUserId.value)

// 一级评论分页状态
const commentPageDTO = ref<{ momentId: string | number; page: number; pageSize: number }>({
    momentId: 0,
    page: 1,
    pageSize: 10
})
const totalCommentCount = ref(0)
const hasMoreComments = computed(() => {
    if (!momentInfo.value?.comments) return false
    return momentInfo.value.comments.length < totalCommentCount.value
})

// 二级评论分页状态：每条一级评论独立维护
const replyPageMap = ref<Map<number, { page: number, pageSize: number, total: number }>>(new Map())
const hasMoreReplies = (commentId: number): boolean => {
    const state = replyPageMap.value.get(commentId)
    if (!state) return false
    const comment = momentInfo.value?.comments?.find(c => c.id === commentId)
    if (!comment?.replies) return false
    return comment.replies.length < state.total
}

// 提取标题列表
const headings = computed(() => {
    const parser = new DOMParser()
    const doc = parser.parseFromString(momentInfo.value?.content as string, 'text/html')
    const headingElements = doc.querySelectorAll('h1, h2, h3, h4, h5, h6')
    const list: { level: number, text: string }[] = []

    headingElements.forEach((el) => {
        const level = parseInt(el.tagName.charAt(1))
        const text = el.textContent || ''
        if (text) {
            list.push({ level, text })
        }
    })
    return list
})

// 处理滚动
const handleScroll = (e: Event) => {
    const target = e.target as HTMLElement
    if (!contentMainRef.value) return

    const headingElements = contentMainRef.value.querySelectorAll('.post-text-wrapper h1, .post-text-wrapper h2, .post-text-wrapper h3, .post-text-wrapper h4, .post-text-wrapper h5, .post-text-wrapper h6')
    let currentActive = -1

    headingElements.forEach((el, index) => {
        const rect = el.getBoundingClientRect()
        const parentRect = contentMainRef.value!.getBoundingClientRect()
        if (rect.top >= parentRect.top && rect.top <= parentRect.top + 100) {
            currentActive = index
        }
    })

    if (currentActive !== -1) {
        activeHeadingIndex.value = currentActive
    }
}

// 平滑滚动到标题
const scrollToHeading = (index: number) => {
    if (!contentMainRef.value) return
    const headingElements = contentMainRef.value.querySelectorAll('.post-text-wrapper h1, .post-text-wrapper h2, .post-text-wrapper h3, .post-text-wrapper h4, .post-text-wrapper h5, .post-text-wrapper h6')
    if (headingElements[index]) {
        activeHeadingIndex.value = index
        headingElements[index].scrollIntoView({ behavior: 'smooth', block: 'start' })
    }
}

const handleCommentLike = async (commentId: number) => {
    const comment = momentInfo.value?.comments?.find(c => c.id === commentId)
    if (!comment) return

    // 乐观更新UI
    const wasLiked = comment.liked
    comment.liked = !comment.liked
    comment.likeCount = (comment.likeCount || 0) + (comment.liked ? 1 : -1)

    try {
        // 发送点赞请求
        await likeComment(commentId)
        console.log('点赞评论:', commentId)
    } catch (error) {
        // 失败时回滚
        comment.liked = wasLiked
        comment.likeCount = (comment.likeCount || 0) + (wasLiked ? 1 : -1)
        ElMessage.error('操作失败，请重试')
    }
}

// 回复输入框状态：同一时刻只显示一个
const replyingToCommentId = ref<number | null>(null)
const replyingToUsername = ref('')
const replyCommentContent = ref('')

const handleCommentReply = (commentId: number, username: string) => {
    replyingToCommentId.value = commentId
    replyingToUsername.value = username
    replyCommentContent.value = ''
}

const handleCancelReply = () => {
    replyingToCommentId.value = null
    replyingToUsername.value = ''
    replyCommentContent.value = ''
}

const handleSendReply = async () => {
    if (!replyCommentContent.value.trim()) return
    if (!replyingToCommentId.value || !momentInfo.value?.id) return

    const content = replyCommentContent.value
    const parentId = replyingToCommentId.value
    const replyToUsername = replyingToUsername.value

    try {
        const data = {
            momentId: momentInfo.value.id,
            content: content,
            parentId: parentId,
            replyToUserId: null, // 如果需要可以传递被回复者的userId
            replyToUsername: replyToUsername
        }

        const res = await publishCommentReply(data)

        // 找到对应的评论，添加回复
        const comment = momentInfo.value?.comments?.find(c => c.id === parentId)
        if (comment) {
            if (!comment.replies) {
                comment.replies = []
            }
            // 将新回复添加到列表
            comment.replies.push(res.data)
        }

        // 评论数量 +1
        if (momentInfo.value.commentCount != null) {
            momentInfo.value.commentCount += 1
        }

        // 清空输入框并关闭回复区
        handleCancelReply()

        ElMessage.success('回复成功')
    } catch (error) {
        console.error('发送回复失败:', error)
        ElMessage.error('发送失败，请重试')
    }
}

const handleSendComment = async () => {
    const content = commentContent.value
    commentContent.value = ''
    const data = {
        momentId: momentInfo.value?.id,
        content: content
    }
    const res = await publishComment(data)
    if (momentInfo.value) {
        if (!momentInfo.value.comments) {
            momentInfo.value.comments = []
        }
        // 临时生成一个时间
        const time = new Date().getTime()
        res.data.publishTime = formatMomentsTime(time)
        // 推进去
        momentInfo.value.comments.unshift(res.data)

        // 评论数量 +1
        if (momentInfo.value.commentCount != null) {
            momentInfo.value.commentCount += 1
        }
    }
    ElMessage.success("发布评论成功")
}

// 加载更多一级评论
const handleLoadMoreComments = () => {
    commentPageDTO.value.page += 1
    getComments()
}

// 加载更多二级评论
const handleLoadMoreReplies = (commentId: number) => {
    const state = replyPageMap.value.get(commentId)
    if (!state) {
        replyPageMap.value.set(commentId, { page: 1, pageSize: 5, total: 0 })
    }
    const replyState = replyPageMap.value.get(commentId)!
    replyState.page += 1
    getReplies(commentId)
}

// electron通信
let requestedMomentId = ''
let momentRequestVersion = 0
let removeWindowListener: (() => void) | undefined
let disposed = false
const windowIPC = async () => {
    const handleMomentData = async (data: any) => {
        if (!data || disposed || String(data) === requestedMomentId) return
        requestedMomentId = String(data)
        const version = ++momentRequestVersion
        momentInfo.value = undefined
        rewardVisible.value = false
        joinState.value = ''
        commentPageDTO.value = { momentId: 0, page: 1, pageSize: 10 }
        totalCommentCount.value = 0
        replyPageMap.value.clear()
        commentContent.value = ''
        activeHeadingIndex.value = -1
        try {
            const res = await momentDetail(requestedMomentId)
            if (version !== momentRequestVersion) return
            if (res.code !== 1 || !res.data) throw new Error(res.msg || '动态加载失败')
            momentInfo.value = res.data
            if (res.data.linkedGroup) {
                void momentJoinStateApi(res.data.id).then(result => {
                    if (version === momentRequestVersion && result.code === 1 && !joinBusy.value) {
                        joinState.value = result.data.status
                    }
                }).catch(() => {})
            }
            commentPageDTO.value.momentId = res.data.id
            await getComments()
        } catch (error) {
            if (version === momentRequestVersion) {
                requestedMomentId = ''
                ElMessage.error(error instanceof Error ? error.message : '动态加载失败')
            }
        }
    }

    let receivedPush = false
    const api = (window as any).windowToolApi
    removeWindowListener = api.sendWindowInfo((_e: any, data: any) => {
        receivedPush = true
        void handleMomentData(data)
    })
    const pendingData = await api.getPendingData()
    if (!receivedPush) await handleMomentData(pendingData)

    userAvatar.value = await (window as any).userInfoApi.storeGetUserInfo('avatar')
}

// 一级评论获取
const getComments = async () => {
    if (!commentPageDTO.value.momentId) return

    const version = momentRequestVersion
    const query = { ...commentPageDTO.value }
    const res = await comments(query)
    if (version !== momentRequestVersion) return

    if (res.data) {
        totalCommentCount.value = res.data.total

        // 确保 comments 数组存在
        if (!momentInfo.value?.comments) {
            if (momentInfo.value) {
                momentInfo.value.comments = []
            }
        }

        // 如果是第一页，直接赋值；如果是加载更多，则追加
        if (query.page === 1) {
            if (momentInfo.value) {
                momentInfo.value.comments = res.data.data || []
            }
            // 初始化每条一级评论的回复分页状态，并自动加载第一页回复
            const loadRepliesPromises: Promise<void>[] = []
            momentInfo.value?.comments?.forEach(comment => {
                if (!replyPageMap.value.has(comment.id)) {
                    replyPageMap.value.set(comment.id, { page: 1, pageSize: 5, total: 0 })
                }
                loadRepliesPromises.push(getReplies(comment.id))
            })
            await Promise.all(loadRepliesPromises)
        } else {
            const loadRepliesPromises: Promise<void>[] = []
            res.data.data?.forEach((comment: any) => {
                momentInfo.value?.comments?.push(comment)
                if (!replyPageMap.value.has(comment.id)) {
                    replyPageMap.value.set(comment.id, { page: 1, pageSize: 5, total: 0 })
                }
                loadRepliesPromises.push(getReplies(comment.id))
            })
            await Promise.all(loadRepliesPromises)
        }
    }
}

// 二级评论获取
const getReplies = async (commentId: number) => {
    const state = replyPageMap.value.get(commentId)
    if (!state) return

    const version = momentRequestVersion
    const res = await commentReplies(commentId, state.page, state.pageSize)
    if (version !== momentRequestVersion) return

    if (res.data) {
        state.total = res.data.total

        const comment = momentInfo.value?.comments?.find(c => c.id === commentId)
        if (!comment) return

        if (!comment.replies) {
            comment.replies = []
        }

        if (state.page === 1) {
            comment.replies = res.data.data || []
        } else {
            res.data.data?.forEach((reply: any) => {
                comment.replies.push(reply)
            })
        }
    }
}
onMounted(async () => {
    await windowIPC()
})
onUnmounted(() => {
    disposed = true
    momentRequestVersion++
    removeWindowListener?.()
})
</script>

<style scoped>
.linked-group-card {
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 12px;
    background: var(--color-surface-1);
    border: 1px solid var(--color-border-subtle);
    border-radius: var(--radius-md);
}

.linked-group-avatar {
    flex: none;
    border-radius: var(--radius-sm);
}

.linked-group-info {
    display: grid;
    flex: 1;
    min-width: 0;
    gap: 2px;
}

.linked-group-label {
    color: var(--color-text-muted);
    font-size: 12px;
}

.linked-group-info strong {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--color-text-primary);
}

.linked-group-card :deep(.el-button) {
    flex: none;
}
.accepted-answer {
    /* 底色和文字使用同一套主题色，避免深色主题的浅色文字叠在浅绿底上。 */
    background: color-mix(in srgb, var(--color-surface-1) 94%, var(--color-accent));
    border: 1px solid var(--color-border-subtle);
    border-inline-start: 3px solid var(--color-accent);
    border-radius: var(--radius-lg);
    margin-bottom: 18px;
    padding: 14px 16px;
}

.accepted-answer-header,
.accepted-answer-meta {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 8px 12px;
}

.accepted-answer-header {
    justify-content: space-between;
}

.accepted-answer-meta {
    min-width: 0;
}

.accepted-answer-label {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    padding: 4px 8px;
    border-radius: var(--radius-sm);
    background: var(--color-accent-soft);
    color: var(--color-text-accent);
    font-size: 12px;
}

.accepted-answer-author {
    color: var(--color-text-secondary);
    font-size: 13px;
    overflow-wrap: anywhere;
}

.accepted-answer-text {
    margin: 10px 0 0;
    color: var(--color-text-primary);
    font-size: 14px;
    line-height: 1.6;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
}

.accepted-answer-action {
    --el-button-text-color: var(--color-text-secondary);
    --el-button-bg-color: var(--color-surface-1);
    --el-button-border-color: var(--color-border-subtle);
    --el-button-hover-text-color: var(--color-text-accent);
    --el-button-hover-bg-color: var(--color-accent-soft);
    --el-button-hover-border-color: var(--color-accent);
}

.moment-info-container {
    width: 100%;
    height: 100%;
    display: flex;
    background: rgba(var(--color-surface-rgb), 0.55);
    backdrop-filter: blur(25px);
    -webkit-backdrop-filter: blur(25px);
    color: var(--color-text-primary);
    overflow: hidden;
}

/* 侧边导航栏样式 */
.sidebar {
    width: 220px;
    height: 100%;
    background: rgba(var(--color-surface-rgb), 0.4);
    border-right: 1px solid rgba(var(--color-accent-rgb), 0.15);
    display: flex;
    flex-direction: column;
    transition: width 0.3s cubic-bezier(0.4, 0, 0.2, 1);
    flex-shrink: 0;
    z-index: 10;
    -webkit-app-region: no-drag;
    isolation: isolate;
}

.sidebar.is-collapsed {
    width: 50px;
}

.sidebar-header {
    height: 50px;
    padding: 0 15px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    border-bottom: 1px solid rgba(var(--color-accent-rgb), 0.1);
    color: var(--color-accent);
    font-weight: 600;
    font-size: 14px;
}

.toggle-btn {
    background: transparent;
    border: none;
    color: var(--color-accent);
    cursor: pointer;
    padding: 5px;
    display: flex;
    align-items: center;
    justify-content: center;
    border-radius: 4px;
    transition: background 0.2s;
    -webkit-app-region: no-drag;
    position: relative;
    z-index: 1;
}

.toggle-btn:hover {
    background: rgba(var(--color-accent-rgb), 0.1);
}

.sidebar-content {
    flex: 1;
    overflow-y: auto;
    padding: 15px 0;
}

.nav-item {
    padding: 10px 15px;
    cursor: pointer;
    display: flex;
    align-items: center;
    gap: 10px;
    transition: all 0.2s;
    position: relative;
    font-size: 13px;
    color: var(--color-text-secondary);
}

.nav-item:hover {
    background: rgba(var(--color-accent-rgb), 0.08);
    color: var(--color-accent);
}

.nav-item.is-active {
    background: rgba(var(--color-accent-rgb), 0.12);
    color: var(--color-accent);
    font-weight: 600;
}

.nav-item.is-active::before {
    content: '';
    position: absolute;
    left: 0;
    top: 0;
    bottom: 0;
    width: 3px;
    background: var(--color-accent);
    box-shadow: 0 0 8px var(--color-accent);
}

.nav-dot {
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: rgba(var(--color-accent-rgb), 0.3);
    flex-shrink: 0;
}

.nav-item.level-1 {
    padding-left: 20px;
    font-weight: 500;
}

.nav-item.level-2 {
    padding-left: 35px;
    font-size: 12px;
}

.nav-item.level-3 {
    padding-left: 45px;
    font-size: 11px;
    opacity: 0.8;
}

.nav-item.level-4,
.nav-item.level-5,
.nav-item.level-6 {
    padding-left: 55px;
    font-size: 11px;
    opacity: 0.6;
}

.nav-item.level-2 .nav-dot {
    width: 4px;
    height: 4px;
}

.nav-item.level-3 .nav-dot {
    width: 3px;
    height: 3px;
}

.empty-nav {
    text-align: center;
    color: var(--color-text-accent);
    font-size: 12px;
    margin-top: 20px;
}

/* 主内容区 */
.main-content {
    flex: 1;
    display: flex;
    flex-direction: column;
    min-width: 0;
    position: relative;
}

.header {
    height: 70px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 0 20px;
    background: rgba(var(--color-surface-rgb), 0.4);
    border-bottom: 1px solid rgba(var(--color-accent-rgb), 0.2);
    -webkit-app-region: drag;
    flex-shrink: 0;
}

.header-left {
    display: flex;
    align-items: center;
    gap: 12px;
}

.user-avatar {
    width: 48px;
    height: 48px;
    border-radius: 50%;
    border: 2px solid rgba(var(--color-accent-rgb), 0.3);
    flex-shrink: 0;
}

.user-details {
    display: flex;
    flex-direction: column;
    gap: 4px;
}

.username {
    font-size: 15px;
    font-weight: 600;
    color: var(--color-accent);
}

.publish-time {
    font-size: 12px;
    color: var(--color-text-muted);
}

.header-actions {
    -webkit-app-region: no-drag;
    margin-right: 110px;
}

.author-action {
    min-width: 76px;
}

/* 内容滚动区 */
.content-main {
    flex: 1;
    overflow-y: auto;
    background: rgba(var(--color-surface-rgb), 0.4);
}

.post-content-wrapper {
    padding: 30px 40px;
    min-height: 200px;
}

.post-text-wrapper {
    font-size: 15px;
    line-height: 1.8;
    color: var(--color-text-primary);
    word-break: break-word;
}

.post-text-wrapper :deep(h1) {
    font-size: 28px;
    font-weight: 700;
    color: var(--color-text-primary);
    margin: 1.5em 0 0.8em;
    padding-bottom: 0.3em;
    border-bottom: 2px solid rgba(var(--color-accent-rgb), 0.3);
    letter-spacing: -0.02em;
    line-height: 1.2;
}

.post-text-wrapper :deep(h2) {
    font-size: 22px;
    font-weight: 600;
    color: var(--color-text-primary);
    margin: 1.4em 0 0.6em;
    display: flex;
    align-items: center;
    line-height: 1.3;
}

.post-text-wrapper :deep(h2::before) {
    content: '';
    width: 4px;
    height: 18px;
    background: var(--color-accent);
    margin-right: 12px;
    border-radius: 2px;
    box-shadow: 0 0 8px rgba(var(--color-accent-rgb), 0.5);
}

.post-text-wrapper :deep(h3) {
    font-size: 18px;
    font-weight: 600;
    color: var(--color-text-primary);
    margin: 1.2em 0 0.5em;
    line-height: 1.4;
}

.post-text-wrapper :deep(p) {
    margin: 0.5em 0;
    font-size: 15px;
    color: var(--color-text-primary);
    line-height: 1.8;
}

.post-text-wrapper :deep(blockquote) {
    border-left: 4px solid rgba(var(--color-accent-rgb), 0.5);
    background: rgba(var(--color-accent-rgb), 0.05);
    padding: 12px 20px;
    margin: 20px 0;
    border-radius: 0 8px 8px 0;
    color: var(--color-text-secondary);
    font-style: italic;
}

.post-text-wrapper :deep(img) {
    max-width: 100%;
    height: auto;
    border-radius: 12px;
    margin: 20px auto;
    display: block;
    border: 1px solid rgba(var(--color-accent-rgb), 0.2);
    box-shadow: 0 8px 30px rgba(0, 0, 0, 0.4);
}

.post-text-wrapper :deep(ul),
.post-text-wrapper :deep(ol) {
    margin: 1em 0;
    padding-left: 2em;
}

.post-text-wrapper :deep(li) {
    margin: 0.5em 0;
}

/* 互动操作区 */
.interaction-area {
    padding: 20px 40px;
    border-top: 1px solid rgba(var(--color-accent-rgb), 0.15);
    background: rgba(var(--color-accent-rgb), 0.02);
}

.likes-section {
    margin-bottom: 15px;
}

.likes-header {
    margin-bottom: 10px;
}

.likes-label {
    font-size: 13px;
    color: var(--color-text-accent);
    font-weight: 500;
}

.likes-avatars {
    display: flex;
    gap: 8px;
    flex-wrap: wrap;
}

.liker-avatar {
    width: 32px;
    height: 32px;
    border-radius: 50%;
    border: 2px solid rgba(var(--color-accent-rgb), 0.2);
    transition: transform 0.2s;
}

.liker-avatar:hover {
    transform: scale(1.1);
    border-color: rgba(var(--color-accent-rgb), 0.5);
}

.actions-bar {
    display: flex;
    gap: 20px;
    padding-top: 15px;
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
    transition: background-color var(--transition-fast), color var(--transition-fast);
    padding: 6px 12px;
    border-radius: var(--radius-sm);
}

.action-item:enabled:hover {
    color: var(--color-accent);
    background: rgba(var(--color-accent-rgb), 0.05);
}

.action-item.active,
.action-item.active .iconfont.icon-xihuan {
    color: var(--color-danger);
}

/* 评论区 */
.comments-section {
    padding: 20px 40px;
    border-top: 1px solid rgba(var(--color-accent-rgb), 0.15);
}

.comments-header {
    margin-bottom: 20px;
}

.comments-title {
    font-size: 14px;
    font-weight: 600;
    color: var(--color-accent);
}

.comments-list {
    display: flex;
    flex-direction: column;
    gap: 15px;
}

.comment-item {
    display: flex;
    gap: 10px;
    padding: 12px;
    border-radius: 8px;
    background: rgba(var(--color-accent-rgb), 0.05);
    transition: all 0.3s ease;
}

.comment-item:hover {
    background: rgba(var(--color-accent-rgb), 0.08);
}

.comment-avatar {
    width: 36px;
    height: 36px;
    border-radius: 50%;
    border: 1px solid rgba(var(--color-accent-rgb), 0.2);
    flex-shrink: 0;
}

.comment-content {
    flex: 1;
}

.comment-user {
    font-size: 13px;
    font-weight: 500;
    color: var(--color-accent);
    margin-bottom: 4px;
}

.comment-text {
    font-size: 13px;
    color: var(--color-text-primary);
    line-height: 1.5;
    margin-bottom: 6px;
}

.comment-footer {
    display: flex;
    justify-content: space-between;
    align-items: center;
    margin-top: 6px;
}

.comment-time {
    font-size: 11px;
    color: var(--color-text-accent);
}

.comment-actions {
    display: flex;
    gap: 12px;
}

.comment-action {
    display: flex;
    align-items: center;
    gap: 4px;
    padding: 4px 8px;
    border-radius: 4px;
    font-size: 12px;
    color: var(--color-text-accent);
    cursor: pointer;
    transition: all 0.3s ease;
    background: rgba(var(--color-accent-rgb), 0.08);
}

.comment-action:hover {
    background: rgba(var(--color-accent-rgb), 0.15);
    color: var(--color-accent);
}

.comment-action.active {
    color: #ff4757;
    background: rgba(255, 71, 87, 0.12);
}

.comment-action.active:hover {
    background: rgba(255, 71, 87, 0.2);
}

.comment-action .el-icon {
    font-size: 13px;
}

.reply-list {
    margin-top: 10px;
    padding-left: 12px;
    border-left: 2px solid rgba(var(--color-accent-rgb), 0.2);
}

.reply-item {
    padding: 6px 0;
    font-size: 12px;
    line-height: 1.5;
    color: var(--color-text-primary);
}

.reply-user {
    color: var(--color-accent);
    font-weight: 500;
}

.reply-to {
    color: var(--color-text-accent);
    margin: 0 4px;
}

.reply-text {
    color: var(--color-text-primary);
}

.load-more-replies {
    margin-top: 8px;
    padding: 6px 12px;
    font-size: 12px;
    color: var(--color-text-accent);
    background: rgba(var(--color-accent-rgb), 0.08);
    border-radius: 4px;
    cursor: pointer;
    transition: all 0.3s ease;
    display: inline-block;
    text-align: center;
}

.load-more-replies:hover {
    background: rgba(var(--color-accent-rgb), 0.15);
    color: var(--color-accent);
}

/* 回复输入框 */
.reply-input-area {
    margin-top: 10px;
    padding: 10px 12px;
    background: rgba(var(--color-accent-rgb), 0.05);
    border: 1px solid rgba(var(--color-accent-rgb), 0.2);
    border-radius: 6px;
    backdrop-filter: blur(10px);
    -webkit-backdrop-filter: blur(10px);
}

.reply-textarea {
    width: 100%;
    min-height: 50px;
    padding: 8px 10px;
    background: rgba(var(--color-surface-rgb), 0.4);
    border: 1px solid rgba(var(--color-accent-rgb), 0.15);
    border-radius: 4px;
    color: var(--color-text-primary);
    font-size: 12px;
    line-height: 1.5;
    resize: none;
    outline: none;
    transition: all 0.3s ease;
    font-family: inherit;
}

.reply-textarea::placeholder {
    color: var(--color-text-muted);
}

.reply-textarea:focus {
    border-color: rgba(var(--color-accent-rgb), 0.4);
    background: rgba(var(--color-surface-rgb), 0.4);
    box-shadow: 0 0 0 2px rgba(var(--color-accent-rgb), 0.1);
}

.reply-textarea::-webkit-scrollbar {
    width: 6px;
}

.reply-textarea::-webkit-scrollbar-thumb {
    background: rgba(var(--color-accent-rgb), 0.2);
    border-radius: 3px;
}

.reply-textarea::-webkit-scrollbar-thumb:hover {
    background: rgba(var(--color-accent-rgb), 0.4);
}

.reply-textarea::-webkit-scrollbar-track {
    background: transparent;
}

.reply-input-actions {
    display: flex;
    justify-content: space-between;
    align-items: center;
    margin-top: 6px;
}

.reply-send-btn {
    background: rgba(var(--color-accent-rgb), 0.2) !important;
    border: 1px solid rgba(var(--color-accent-rgb), 0.4) !important;
    color: var(--color-accent) !important;
    border-radius: 4px;
    padding: 4px 16px;
    font-weight: 600;
    font-size: 12px;
    transition: all 0.3s ease;
}

.reply-send-btn:hover:not(:disabled) {
    background: rgba(var(--color-accent-rgb), 0.35) !important;
}

.reply-send-btn:disabled {
    opacity: 0.4;
    cursor: not-allowed;
}

.reply-cancel-btn {
    font-size: 12px;
    color: var(--color-text-muted);
    cursor: pointer;
    padding: 4px 10px;
    border-radius: 4px;
    transition: all 0.3s ease;
}

.reply-cancel-btn:hover {
    color: var(--color-text-secondary);
    background: rgba(var(--color-surface-rgb), 0.4);
}

/* 评论输入区 */

/* 加载更多一级评论 */
.load-more-comments {
    margin-top: 15px;
    padding: 10px 0;
    text-align: center;
    font-size: 13px;
    color: var(--color-text-accent);
    background: rgba(var(--color-accent-rgb), 0.08);
    border-radius: 6px;
    cursor: pointer;
    transition: all 0.3s ease;
}

.load-more-comments:hover {
    background: rgba(var(--color-accent-rgb), 0.15);
    color: var(--color-accent);
}

.comment-input-area {
    padding: 20px 40px;
    border-top: 1px solid rgba(var(--color-accent-rgb), 0.15);
    background: rgba(var(--color-accent-rgb), 0.02);
    display: flex;
    gap: 12px;
}

.my-avatar {
    width: 40px;
    height: 40px;
    border-radius: 50%;
    border: 2px solid rgba(var(--color-accent-rgb), 0.3);
    flex-shrink: 0;
}

.input-wrapper {
    flex: 1;
    display: flex;
    flex-direction: column;
    gap: 10px;
}

.comment-textarea {
    width: 100%;
    min-height: 80px;
    padding: 12px 15px;
    background: rgba(var(--color-surface-rgb), 0.4);
    border: 1px solid rgba(var(--color-accent-rgb), 0.2);
    border-radius: 8px;
    color: var(--color-text-primary);
    font-size: 14px;
    line-height: 1.6;
    resize: vertical;
    outline: none;
    transition: all 0.3s ease;
    font-family: inherit;
    resize: none;
}

.comment-textarea::placeholder {
    color: var(--color-text-muted);
}

.comment-textarea:focus {
    border-color: rgba(var(--color-accent-rgb), 0.5);
    background: rgba(var(--color-surface-rgb), 0.4);
    box-shadow: 0 0 0 3px rgba(var(--color-accent-rgb), 0.1);
}

.comment-textarea::-webkit-scrollbar {
    width: 6px;
}

.comment-textarea::-webkit-scrollbar-thumb {
    background: rgba(var(--color-accent-rgb), 0.2);
    border-radius: 3px;
}

.comment-textarea::-webkit-scrollbar-thumb:hover {
    background: rgba(var(--color-accent-rgb), 0.4);
}

.comment-textarea::-webkit-scrollbar-track {
    background: transparent;
}

.input-actions {
    display: flex;
    justify-content: space-between;
    align-items: center;
}

.tip-text {
    font-size: 12px;
    color: var(--color-text-accent);
}

.send-btn {
    background: rgba(var(--color-accent-rgb), 0.2) !important;
    border: 1px solid rgba(var(--color-accent-rgb), 0.4) !important;
    color: var(--color-accent) !important;
    border-radius: 6px;
    padding: 8px 24px;
    font-weight: 600;
    font-size: 13px;
    transition: all 0.3s ease;
    box-shadow: 0 4px 12px rgba(0, 0, 0, 0.15), inset 0 1px 0 rgba(255, 255, 255, 0.1) !important;
}

.send-btn:hover:not(:disabled) {
    background: rgba(var(--color-accent-rgb), 0.35) !important;
    transform: translateY(-1px);
    box-shadow: 0 6px 16px rgba(var(--color-accent-rgb), 0.2), inset 0 1px 0 rgba(255, 255, 255, 0.2) !important;
}

.send-btn:disabled {
    opacity: 0.4;
    cursor: not-allowed;
}

/* 滚动条 */
.sidebar-content::-webkit-scrollbar,
.content-main::-webkit-scrollbar {
    width: 4px;
}

.sidebar-content::-webkit-scrollbar-thumb,
.content-main::-webkit-scrollbar-thumb {
    background: rgba(var(--color-accent-rgb), 0.15);
    border-radius: 2px;
}

.sidebar-content::-webkit-scrollbar-thumb:hover,
.content-main::-webkit-scrollbar-thumb:hover {
    background: rgba(var(--color-accent-rgb), 0.3);
}

/* 响应式适配 */
@media (max-width: 768px) {
    .sidebar {
        position: absolute;
        left: 0;
        top: 0;
        bottom: 0;
        background: var(--color-bg-deep);
        box-shadow: 10px 0 30px rgba(0, 0, 0, 0.5);
    }

    .sidebar.is-collapsed {
        width: 0;
        border: none;
        overflow: hidden;
    }

    .post-content-wrapper,
    .interaction-area,
    .comments-section {
        padding-left: 20px;
        padding-right: 20px;
    }
}
</style>
