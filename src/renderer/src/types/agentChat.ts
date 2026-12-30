/** 对话后端（im-agent /api/v1）返回的数据结构。时间字段均为带时区的 ISO 字符串。 */

export interface AgentCharacter {
  character_id: string
  user_id: string
  display_name: string
  background: Record<string, string>
  personality: Record<string, string>
  values: Record<string, string>
  preferences: Record<string, string>
  expression: Record<string, string>
  version: number
  updated_at: string
}

export interface AgentCharacterInput {
  display_name: string
  background?: Record<string, string>
  personality?: Record<string, string>
  values?: Record<string, string>
  preferences?: Record<string, string>
  expression?: Record<string, string>
}

export interface AgentConversation {
  conversation_id: string
  user_id: string
  character_id: string
  title: string
  is_archived: boolean
  created_at: string
}

export interface AgentMessage {
  message_id: string
  conversation_id: string
  sender_actor_id: string
  role: string
  content: string
  reply_to_message_id: string | null
  created_at: string
}

export interface AgentMessagePage {
  items: AgentMessage[]
  has_more: boolean
}

export interface AgentChatReply {
  user_message: AgentMessage
  reply: AgentMessage
  used_memory_ids: string[]
  memory_mode: string
}

export type AgentChatMessageStatus = 'sending' | 'sent' | 'failed'

/** 页面展示用消息：在服务端消息上叠加本地发送状态与记忆引用信息。 */
export interface AgentChatMessage extends AgentMessage {
  status: AgentChatMessageStatus
  used_memory_ids?: string[]
  memory_mode?: string
}
