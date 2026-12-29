import { contextBridge, ipcRenderer } from 'electron'
import { electronAPI } from '@electron-toolkit/preload'
import { installUiSounds } from './uiSounds'

window.addEventListener('DOMContentLoaded', installUiSounds, { once: true })

// 首屏绘制前恢复主题；后续广播直接同步所有 Vue 和独立 HTML 窗口。
let currentTheme = ipcRenderer.sendSync('theme:initial')
let currentStyle = ipcRenderer.sendSync('style:initial')
const applyStyle = value => {
  currentStyle = value === 'swiss' ? 'swiss' : 'ai-native'
  if (document.documentElement) document.documentElement.dataset.uiStyle = currentStyle
}
const applyTheme = theme => {
  currentTheme = theme
  const root = document.documentElement
  if (!root) return
  root.dataset.theme = theme
  const stylesheet = document.querySelector('link[rel="stylesheet"][href$="theme.css"]')
  if (!stylesheet) return
  // 相对 url 变量在组件 assets/ 样式中使用时会指向错误目录，统一相对于主题文件解析。
  const cursorNames = [
    'default', 'pointer', 'text', 'not-allowed', 'crosshair', 'help', 'move',
    'ew-resize', 'ns-resize', 'nwse-resize', 'nesw-resize', 'wait', 'progress'
  ].map(role => `--cursor-${role}`)
  for (const name of cursorNames) root.style.removeProperty(name)
  const style = getComputedStyle(root)
  for (const name of cursorNames) {
    const value = style.getPropertyValue(name)
    if (value.includes('url(')) root.style.setProperty(name, value.replace(/url\(\s*(['"]?)(.*?)\1\s*\)/g,
      (_match, _quote, url) => `url(${JSON.stringify(new URL(url, stylesheet.href).href)})`))
  }
}
window.addEventListener('DOMContentLoaded', () => {
  applyStyle(currentStyle)
  applyTheme(currentTheme)
}, { once: true })
ipcRenderer.on('theme:changed', (_event, theme) => applyTheme(theme))
ipcRenderer.on('style:changed', (_event, value) => applyStyle(value))
const themeApi = {
  applyInitialAppearance: () => {
    applyStyle(currentStyle)
    applyTheme(currentTheme)
  },
  getStyle: () => ipcRenderer.invoke('style:get'),
  setStyle: value => ipcRenderer.invoke('style:set', value),
  onStyleChanged: callback => {
    const handler = (_event, value) => callback(value)
    ipcRenderer.on('style:changed', handler)
    return () => ipcRenderer.removeListener('style:changed', handler)
  },
  getTheme: () => ipcRenderer.invoke('theme:get'),
  setTheme: theme => ipcRenderer.invoke('theme:set', theme),
  onThemeChanged: callback => {
    const handler = (_event, theme) => callback(theme)
    ipcRenderer.on('theme:changed', handler)
    return () => ipcRenderer.removeListener('theme:changed', handler)
  }
}

const userInfoApi = {
  onProfileChanged: callback => {
    const handler = (_event, change) => callback(change)
    ipcRenderer.on('user:profile-changed', handler)
    return () => ipcRenderer.removeListener('user:profile-changed', handler)
  },
  storeSetUserInfo: (userInfoType, userInfo) => {
    return ipcRenderer.invoke('window:setUserInfo', userInfoType, userInfo)
  },
  storeGetUserInfo: (userInfoType, userInfo) => {
    return ipcRenderer.invoke('window:getUserInfo', userInfoType, userInfo)
  }
}

const accountApi = {
  listAccounts: () => ipcRenderer.invoke('account:list'),
  capabilities: () => ipcRenderer.invoke('account:capabilities'),
  getSession: () => ipcRenderer.invoke('account:session'),
  activateSession: (snapshot, profile, tokens) => ipcRenderer.invoke('account:activate', snapshot, profile, tokens),
  login: data => ipcRenderer.invoke('account:login', data),
  quickLogin: userId => ipcRenderer.invoke('account:quick-login', userId),
  refreshSession: snapshot => ipcRenderer.invoke('account:refresh', snapshot),
  updateTokens: (snapshot, tokens) => ipcRenderer.invoke('account:update-tokens', snapshot, tokens),
  expireSession: snapshot => ipcRenderer.invoke('account:expire', snapshot),
  switchAccount: () => ipcRenderer.invoke('account:switch'),
  removeAccount: userId => ipcRenderer.invoke('account:remove', userId)
}

const loadApi = {
  // 判断是否需要进行初始化
  isNeedInitData: () => {
    return ipcRenderer.invoke('loading-isNeedInit')
  },
  // 跳过加载等待，数据同步继续在主进程进行。
  loadFinish: () => {
    ipcRenderer.send('close-loading-window')
  },
  // 发送数据初始化完成
  dataInitializationComplete: (data) => {
    ipcRenderer.send('data-initialization-complete', data)
  },
  dataInitSuccessAndSkip: (callback) => {
    const handler = (_event, result) => callback(result)
    ipcRenderer.on('skip', handler)
    return () => ipcRenderer.removeListener('skip', handler)
  },
  // 向渲染进程发送消息，在跳转路由，防止第一次进入消息加载不出来
  onDataInitComplete: (callback) => {
    ipcRenderer.once('data-init-complete', callback)
    return () => ipcRenderer.removeListener('data-init-complete', callback)
  },
  onDataInitSynced: (callback) => {
    const handler = (_event, result) => callback(result)
    ipcRenderer.on('data-init-synced', handler)
    return () => ipcRenderer.removeListener('data-init-synced', handler)
  }
}

const dbApi = {
  searchLocal: request => ipcRenderer.invoke('search:local', request),
  // 查询会话列表
  queryConversationList: () => {
    return ipcRenderer.invoke('query:conversation')
  },
  // 查询好友列表
  queryFriendList: () => {
    return ipcRenderer.invoke('query:friend')
  },
  // 分页加载消息
  loadMessage: (conversationId, messagePageInfo) => {
    return ipcRenderer.invoke('load:message', conversationId, messagePageInfo)
  },
  // 登录时更新离线消息，会话状态，好友状态
  updateDBData: () => {
    ipcRenderer.send('update:db')
  },
  // 保存用户发送成功消息
  saveSentMessage: (message) => {
    ipcRenderer.send('save:message', message)
  },
  saveLoadMessage: (messageList) => {
    ipcRenderer.send('save:loadMessage', messageList)
  },
  updateConversation: (condition, data) => {
    ipcRenderer.send('update:conversation', condition, data)
  },
  setActiveConversation: (conversationId) => ipcRenderer.send('conversation:set-active', conversationId),
  onConversationUpdated: (callback) => {
    const listener = (_event, conversationId, changes) => callback(conversationId, changes)
    ipcRenderer.on('conversation:updated', listener)
    return () => ipcRenderer.removeListener('conversation:updated', listener)
  },
  addConversation: (conversationPack) => {
    return ipcRenderer.invoke('add:conversation', conversationPack)
  },
  addFriendRelation: (friendPack) => {
    ipcRenderer.send('add:friendRelation', friendPack)
  },
  updateMessageInfo: (condition, data) => {
    ipcRenderer.send('update:message', condition, data)
  },
  getFriendInfoById: (friendId) => {
    return ipcRenderer.invoke('query:friendInfo', friendId)
  },
  getConversationInfoById: (conversationId) => {
    return ipcRenderer.invoke('query:conversationInfo', conversationId)
  },
  getImageUrlList: () => {
    return ipcRenderer.invoke('query:imageUrlList')
  },
  getVideoUrlList: () => {
    return ipcRenderer.invoke('query:videoUrlList')
  },
  uploadNoteContent: (data) => {
    ipcRenderer.send('save:note', data)
  },
  getFavorites: () => {
    return ipcRenderer.invoke('query:favoritesList')
  },
  updateOldNoteContent: (condition, data) => {
    ipcRenderer.send('update:note', condition, data)
  },
  addFavorites: (favoritesPackList) => {
    return ipcRenderer.invoke('add:note', favoritesPackList)
  },
  clearHistoryMessage: (conversationId) => {
    ipcRenderer.send('clear:historyMessage', conversationId)
  },
  deleteMessage: (conversationId, messageId) => {
    ipcRenderer.send('delete:message', conversationId, messageId)
  },
  deleteFriend: (friendId) => {
    ipcRenderer.send('delete:friend', friendId)
  },
  deleteConversation: (conversationId) => {
    ipcRenderer.send('delete:conversation', conversationId)
  },
  getNodeCount: () => {
    return ipcRenderer.invoke('query:nodeCount')
  },
  queryFavoritesList: () => {
    return ipcRenderer.invoke('query:favoritesAll')
  },
  deleteFavorite: (favoriteId) => {
    ipcRenderer.send('delete:favorite', favoriteId)
  },
  updateFriendRelation: (condition, data) => {
    ipcRenderer.send('update:friendRelation', condition, data)
  }
}

const uploadFileApi = {
  saveVoiceRecording: (recording) => ipcRenderer.invoke('voice:save-recording', recording),
  selectFile: (file) => {
    return ipcRenderer.invoke('select-file', file)
  },
  uploadFile: (file) => {
    return ipcRenderer.invoke('upload-file', file)
  },
  updateUploadProgress: (callback) => {
    ipcRenderer.on('upload-progress', callback)
  },
  updateUploadStatus: (callback) => {
    ipcRenderer.on('upload-loadStatus', callback)
    return () => ipcRenderer.removeListener('upload-loadStatus', callback)
  },
  updateFileUploadPauseStatus: (file, isPause) => {
    ipcRenderer.send('update-pauseStatus', file, isPause)
  },
  startDownloadFile: (fileId, fileName, remoteUrl) => {
    ipcRenderer.send('start-download', fileId, fileName, remoteUrl)
  },
  updateDownloadProgress: (callback) => {
    ipcRenderer.on('download-progress', callback)
  },
  updateDownloadStatus: (callback) => {
    ipcRenderer.on('download-loadStatus', callback)
  },
  updateFileDownloadPauseStatus: (fileId, isPause, fileName, remoteUrl) => {
    if (isPause) {
      ipcRenderer.send('pause-download', fileId)
    } else {
      ipcRenderer.send('resume-download', fileId, fileName, remoteUrl)
    }
  },
  saveAsMedia: (fileInfo) => {
    ipcRenderer.send('saveAs-media', fileInfo)
  }
}

const windowToolApi = {
  resizeWindow: (windowType) => {
    ipcRenderer.send('window:type', windowType)
  },
  windowControls: (windowType, controlType, value) => {
    ipcRenderer.send('window:controls', windowType, controlType, value)
  },
  createNewWindow: (windowType, data) => {
    // 设置等待光标，给用户反馈窗口正在创建
    document.body.style.cursor = 'var(--cursor-wait, wait)'
    ipcRenderer.send('create-new-window', windowType, data)
    // 1.5秒后恢复光标
    setTimeout(() => {
      document.body.style.cursor = ''
    }, 1500)
  },
  destroyNewWindow: (windowType) => {
    ipcRenderer.send('destroy-window', windowType)
  },
  // 向新建窗口发送窗口信息
  sendWindowInfo: (windowInfo) => {
    ipcRenderer.on('newWindowInfo', windowInfo)
    return () => ipcRenderer.removeListener('newWindowInfo', windowInfo)
  },
  // 懒加载组件挂载后主动拉取待发送数据（解决路由懒加载时序问题）
  getPendingData: () => {
    return ipcRenderer.invoke('window:getPendingData')
  },
  // 注册快捷键通知
  registerGlobalShortcut: () => {
    ipcRenderer.send('register-shortcuts')
  },
  getWindowInfo: () => {
    return ipcRenderer.invoke('window:info')
  }
}

const chatToolApi = {
  openCapture: () => {
    return ipcRenderer.invoke('window:capture-open')
  },
  getCapturePngBuffer: (channel, func) => {
    ipcRenderer.on('window:get-capture-pngBuffer', (event, ...args) => {
      func(...args)
    })
  },
  saveCapture: (data) => {
    return ipcRenderer.invoke('window:save-capture', data)
  },
  captureReady: () => ipcRenderer.send('window:capture-ready'),
  captureError: () => ipcRenderer.send('window:capture-error'),
  closeCapture: () => {
    ipcRenderer.send('window:close-capture')
  },
  onCaptureResult: (callback) => {
    const handler = (_event, result) => callback(result)
    ipcRenderer.on('capture:result', handler)
    return () => ipcRenderer.removeListener('capture:result', handler)
  },
  copyFile: (content, remoteUrl, msgType, fileName) => {
    ipcRenderer.send('copy:file', content, remoteUrl, msgType, fileName)
  }
}

const wsApi = {
  getConnectionStatus: () => ipcRenderer.invoke('ws:status:get'),
  onConnectionStatus: callback => {
    const handler = (_event, status) => callback(status)
    ipcRenderer.on('ws:status', handler)
    return () => ipcRenderer.removeListener('ws:status', handler)
  },
  getMobileOnline: () => ipcRenderer.invoke('ws:mobile-online:get'),
  onMobileOnline: callback => {
    const handler = (_event, online) => callback(online)
    ipcRenderer.on('ws:mobile-online', handler)
    return () => ipcRenderer.removeListener('ws:mobile-online', handler)
  },
  // 发送消息
  sendMessage: (messageType, sequenceId, data) => {
    ipcRenderer.send('ws:send', {
      messageType,
      sequenceId,
      data
    })
  },
  // 接收消息
  onMessage: (callback) => {
    ipcRenderer.on('ws:receive', (event, messageType, data) => callback(messageType, data))
  }
}

const mediaHandleApi = {
  // 生成群聊头像
  generateGroupAvatar: () => {
    return ipcRenderer.invoke('generate-groupAvatar')
  },
  // 更新群聊头像
  updateGroupAvatar: (avatarUrlList) => {
    return ipcRenderer.invoke('update-groupAvatar', avatarUrlList)
  }
}

const piniaShareApi = {
  sendStoreInfo: (targetStoreName, data) => {
    ipcRenderer.send('store:change', targetStoreName, data)
  },
  // 将store信息发送给其他窗口
  setStoreInfo: (callback) => {
    ipcRenderer.on('store:set', (event, targetStoreName, data) => {
      callback(event, targetStoreName, data)
    })
  }
}

const soundApi = {
  // 主进程通知播放消息提示音
  onPlayMessageSound: (callback) => {
    const handler = () => callback()
    ipcRenderer.on('play:messageSound', handler)
    // 返回移除监听器的函数
    return () => ipcRenderer.removeListener('play:messageSound', handler)
  }
}

// 只有在启用上下文隔离的情况下，才使用contextBridge API 向渲染器暴露 Electron API；否则，只需将其添加到 DOM 全局变量中。
if (process.contextIsolated) {
  try {
    contextBridge.exposeInMainWorld('electron', electronAPI)
    contextBridge.exposeInMainWorld('userInfoApi', userInfoApi)
    contextBridge.exposeInMainWorld('accountApi', accountApi)
    contextBridge.exposeInMainWorld('loadApi', loadApi)
    contextBridge.exposeInMainWorld('dbApi', dbApi)
    contextBridge.exposeInMainWorld('uploadFileApi', uploadFileApi)
    contextBridge.exposeInMainWorld('windowToolApi', windowToolApi)
    contextBridge.exposeInMainWorld('wsApi', wsApi)
    contextBridge.exposeInMainWorld('mediaHandleApi', mediaHandleApi)
    contextBridge.exposeInMainWorld('chatToolApi', chatToolApi)
    contextBridge.exposeInMainWorld('piniaShareApi', piniaShareApi)
    contextBridge.exposeInMainWorld('soundApi', soundApi)
    contextBridge.exposeInMainWorld('themeApi', themeApi)
  } catch (error) {
    console.error(error)
  }
} else {
  window.electron = electronAPI
  window.userInfoApi = userInfoApi
  window.accountApi = accountApi
  window.loadApi = loadApi
  window.dbApi = dbApi
  window.uploadFileApi = uploadFileApi
  window.windowToolApi = windowToolApi
  window.wsApi = wsApi
  window.mediaHandleApi = mediaHandleApi
  window.chatToolApi = chatToolApi
  window.piniaShareApi = piniaShareApi
  window.soundApi = soundApi
  window.themeApi = themeApi
}
