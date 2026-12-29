<template>
  <div>
    <component :is="currentComponent" v-bind="currentProps" @retry-file="emit('retry-file')" />
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import ChatImageView from '@/components/ChatImageView.vue'
import ChatVideoView from '@/components/ChatVideoView.vue'
import ChatAudioView from '@/components/ChatAudioView.vue'
import ChatFileView from '@/components/ChatFileView.vue'
import ChatRedPacketView from '@/components/ChatRedPacketView.vue'
import type { MessageContentManageProps } from '@/types/message'

const props = defineProps<MessageContentManageProps & { groupFile?: boolean }>()
const emit = defineEmits<{ 'retry-file': [] }>()

const fileProps = computed(() => ({
  sendStatus: props.sendStatus || 0,
  fileId: props.fileId || '',
  fileName: props.fileName || '',
  fileSize: props.fileSize || 0,
  localPath: props.localPath || '',
  remoteUrl: props.remoteUrl || '',
  previewUrl: props.previewUrl || '',
  downloadStatus: props.downloadStatus || 0,
  receiveTime: props.receiveTime || '',
  isUpload: props.isUpload || false
}))

const redPacketProps = computed(() => ({
  redPacketId: props.redPacketId || '',
  id: props.id,
  conversationId: props.conversationId,
  senderId: props.senderId
}))

const currentComponent = computed(() => {
  switch (props.msgType) {
    case 2: return ChatImageView
    case 3: return ChatVideoView
    case 4: return ChatAudioView
    case 5: return ChatFileView
    case 6: return ChatRedPacketView
    default: return null
  }
})

const currentProps = computed(() => {
  switch (props.msgType) {
    case 4:
      return { ...fileProps.value, messageId: String(props.id), content: props.content }
    case 5:
      return { ...fileProps.value, messageId: String(props.id), versionMessageId: props.groupFile && props.id ? String(props.id) : undefined }
    case 2: case 3:
      return fileProps.value
    case 6:
      return redPacketProps.value
    default:
      return {}
  }
})

</script>

<style scoped></style>
