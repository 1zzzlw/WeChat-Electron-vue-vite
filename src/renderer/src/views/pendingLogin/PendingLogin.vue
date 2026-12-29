<template>
  <div class="pending-login-count">
    <div class="auth-brand"><b>im</b><span>Aeon</span></div>
    <div class="pending-login-top">
      <h1 class="title">继续你的对话</h1>
      <p class="auth-subtitle">{{ account?.username || account?.account || '检测到已记住的账号' }}</p>
    </div>
    <div class="pending-login-mid">
      <el-avatar class="avatar" :size="104" :src="account?.avatar">
        {{ (account?.username || account?.account || 'Aeon').slice(0, 1) }}
      </el-avatar>
    </div>
    <div class="pending-login-bottom">
      <el-button @click="returnLogin">其他账号</el-button>
      <el-button type="primary" @click="confirmLogin" :disabled="!account" :loading="isLoading">确认登录</el-button>
    </div>
  </div>
</template>

<script setup>
import { ElMessage } from 'element-plus'
import { onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { PendingLoginApi } from '@/api/User'
import { enterAccount } from '@/utils/enterAccount'

const router = useRouter()
const route = useRoute()
const isLoading = ref(false)
const account = ref()

const returnLogin = async () => {
  await window.accountApi.switchAccount()
}

const confirmLogin = async () => {
  if (isLoading.value || !account.value) return
  isLoading.value = true
  try {
    const res = await PendingLoginApi(account.value.userId)
    if (res.code === 1) await enterAccount(router)
    else {
      ElMessage.warning(res.msg || '登录过期，请重新登录')
      if (res.requiresPassword) await returnLogin()
    }
  } catch {
    ElMessage.error('连接服务失败，请稍后重试')
  } finally {
    isLoading.value = false
  }
}

onMounted(async () => {
  try {
    const id = typeof route.query.userId === 'string'
      ? route.query.userId
      : (await window.accountApi.getSession()).userId
    const recent = await window.accountApi.listAccounts()
    account.value = recent.find(item => item.userId === id && item.canQuickLogin)
  } catch {
    account.value = undefined
  }
  if (!account.value) await router.replace('/login')
})
</script>

<style scoped>
@import '@/css/account.css';
.pending-login-mid {
  display: grid;
  place-items: center;
  padding: 24px 0;
}
.avatar {
  width: 104px;
  height: 104px;
  object-fit: cover;
  border-radius: var(--radius-lg);
  border: 1px solid var(--color-border-subtle);
}
</style>
