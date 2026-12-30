import request from '@/utils/axios/request'
import type {
  AgentCharacter,
  AgentCharacterInput,
  AgentChatReply,
  AgentConversation,
  AgentMessagePage
} from '@/types/agentChat'

/**
 * im-agent 对话接口（网关路由 /ai-message/** → im-agent）。
 * 路径写法和项目其余 api 模块一致：只写服务路径，由 request 的 baseURL（开发态 /api + Vite 代理剥离，
 * 生产态网关地址）拼接；身份沿用旧 AI 接口约定，通过 userId 查询参数传递。
 */
const scoped = (userId: string) => ({ params: { userId } })

const characterPath = (characterId: string) =>
  `/ai-message/characters/${encodeURIComponent(characterId)}`

const conversationPath = (conversationId: string) =>
  `/ai-message/conversations/${encodeURIComponent(conversationId)}`

export const fetchCharacter = (userId: string, characterId: string) =>
  request.get<unknown, AgentCharacter>(characterPath(characterId), scoped(userId))

export const saveCharacter = (userId: string, characterId: string, input: AgentCharacterInput) =>
  request.put<unknown, AgentCharacter>(characterPath(characterId), input, scoped(userId))

export const resetCharacter = (userId: string, characterId: string) =>
  request.delete<unknown, void>(characterPath(characterId), scoped(userId))

export const clearCharacterMemories = (userId: string, characterId: string) =>
  request.delete<unknown, void>(`${characterPath(characterId)}/memories`, scoped(userId))

export const createConversation = (
  userId: string,
  input: { character_id: string; title: string }
) =>
  request.post<unknown, AgentConversation>('/ai-message/conversations', input, scoped(userId))

export const listConversations = (
  userId: string,
  params: { character_id: string; include_archived?: boolean }
) =>
  request.get<unknown, AgentConversation[]>('/ai-message/conversations', {
    params: { ...params, userId }
  })

export const updateConversation = (
  userId: string,
  conversationId: string,
  input: { title?: string; is_archived?: boolean }
) =>
  request.patch<unknown, AgentConversation>(
    conversationPath(conversationId),
    input,
    scoped(userId)
  )

export const deleteArchivedConversation = (userId: string, conversationId: string) =>
  request.delete<unknown, void>(conversationPath(conversationId), scoped(userId))

export const listMessages = (
  userId: string,
  conversationId: string,
  params: { limit?: number; before_message_id?: string } = {}
) =>
  request.get<unknown, AgentMessagePage>(`${conversationPath(conversationId)}/messages`, {
    params: { ...params, userId }
  })

export const sendMessage = (
  userId: string,
  conversationId: string,
  input: { content: string; client_message_id: string }
) =>
  request.post<unknown, AgentChatReply>(
    `${conversationPath(conversationId)}/messages`,
    input,
    scoped(userId)
  )

/** 服务端错误响应（{ code, message }）在请求层被统一的归一化结果。 */
export interface AgentRequestError {
  code: string
  message: string
  status?: number
}

const ERROR_TEXT: Record<string, string> = {
  model_unavailable: '模型服务暂时不可用，你的消息已保留，稍后重试即可。',
  model_timeout: '模型响应超时，你的消息已保留，稍后重试即可。',
  model_bad_response: '模型返回了无法解析的内容，请重试。',
  service_unavailable: '对话服务尚未就绪，请稍后重试。',
  connection_failed: '对话服务依赖暂时不可用，请稍后重试。',
  unavailable: '对话服务依赖暂时不可用，请稍后重试。',
  not_found: '会话或角色不存在，请刷新后重试。',
  conversation_archived: '该会话已归档，恢复后才能继续聊天。',
  conversation_not_archived: '请先归档这段会话，再删除。',
  message_id_conflict: '消息标识冲突，请重新发送。',
  character_conflict: '角色标识已被占用，请联系管理员。',
  invalid_request: '发送内容不符合要求，请检查后重试。',
  internal_error: '对话服务内部错误，请稍后重试。',
  network_error: '无法连接对话服务，请检查网络后重试。',
  timeout: '请求超时，请稍后重试。'
}

const statusText = (status?: number) => {
  if (status === 401 || status === 403) return '登录状态已失效，请重新登录后再试。'
  if (status === 422) return '请求参数不符合要求，请检查后重试。'
  if (status === 502) return '模型服务暂时不可用，你的消息已保留，稍后重试即可。'
  if (status === 503) return '对话服务暂时不可用，请稍后重试。'
  return status ? `请求失败（HTTP ${status}），请稍后重试。` : ERROR_TEXT.network_error
}

export function describeAgentError(error: unknown): AgentRequestError {
  const candidate = error as {
    response?: { status?: number; data?: { code?: unknown; message?: unknown } }
    code?: unknown
  }
  const status = candidate?.response?.status
  const body = candidate?.response?.data
  const rawCode = typeof body?.code === 'string' ? body.code : ''
  if (!rawCode && !status) {
    const timeout = candidate?.code === 'ECONNABORTED' || candidate?.code === 'ETIMEDOUT'
    return { code: timeout ? 'timeout' : 'network_error', message: statusText(undefined) }
  }
  const code = rawCode || `http_${status}`
  const mapped = ERROR_TEXT[code] || statusText(status)
  return { code, message: mapped, status }
}

/** GET 角色档案时 404 代表尚未创建，而非请求失败。 */
export function isAgentNotFound(error: unknown): boolean {
  const candidate = error as { response?: { status?: number } }
  return candidate?.response?.status === 404
}
