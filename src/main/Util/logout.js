import { BrowserWindow, dialog } from 'electron'
import { is } from '@electron-toolkit/utils'
import { join } from 'path'
import { store, refs } from '../shared.js'
import websocket from '../websocket.js'
import { finishLoadingWindow } from '../IPC/initDataIPC.js'
import { accountSession, revokeSession } from '../auth/session.js'

let loggingOut = false
let logoutReason

export async function logout({ keepCredentials = false, revoke = !keepCredentials, reason } = {}) {
    const window = refs.mainWindow
    if (!window || window.isDestroyed()) return
    if (loggingOut) {
        // 401 处理可能先开始退出，仍保留随后收到的顶号提示。
        if (reason) logoutReason = reason
        return
    }
    loggingOut = true
    logoutReason = reason
    try {
        const snapshot = accountSession.snapshot()
        if (revoke && snapshot.userId) {
            await revokeSession(snapshot).catch(error => {
                if (![400, 401].includes(error.response?.status)) {
                    console.warn('服务端会话撤销失败', error.code)
                }
            })
        }
        if (!accountSession.isCurrent(snapshot)) {
            logoutReason = undefined
            return
        }
        accountSession.clearCurrent(keepCredentials)
        const logoutId = String(accountSession.snapshot().revision)
        websocket.disconnect()
        finishLoadingWindow()
        await import('../File/fileUpload.js')
            .then(({ cancelAllUploads }) => cancelAllUploads())
            .catch(error => console.warn('退出登录时取消上传失败', error))
        for (const child of BrowserWindow.getAllWindows()) {
            if (child !== window && !child.isDestroyed()) child.destroy()
        }
        window.hide()
        window.setMinimumSize(0, 0)
        if (window.isMaximized()) window.unmaximize()
        window.setResizable(true)
        window.setSize(400, 580)
        window.center()
        window.setResizable(false)
        // 修改文档查询串，避免只切换 hash 而沿用旧页面的组件和 IPC 监听。
        if (is.dev && process.env.ELECTRON_RENDERER_URL) {
            const loginUrl = new URL(process.env.ELECTRON_RENDERER_URL)
            loginUrl.searchParams.set('logout', logoutId)
            loginUrl.hash = '/login'
            await window.loadURL(loginUrl.href)
        } else {
            await window.loadFile(join(__dirname, '../renderer/index.html'), { hash: '/login', query: { logout: logoutId } })
        }
        // 新页面已经替换旧文档，旧请求无法再覆盖这里清理的本地 token。
        for (const key of ['token', 'accessToken', 'userId', 'username', 'avatar', 'phone', 'account', 'email', 'birthday', 'gender', 'address']) store.delete(key)
        void window.webContents.executeJavaScript("localStorage.removeItem('token')")
            .catch(error => console.warn('退出登录时清理页面凭据失败', error))
    } finally {
        const notice = logoutReason
        logoutReason = undefined
        loggingOut = false
        if (!window.isDestroyed()) {
            window.show()
            window.focus()
            if (notice) {
                void dialog.showMessageBox(window, { type: 'info', title: '登录状态', message: notice })
                    .catch(error => console.warn('显示退出提示失败', error))
            }
        }
    }
}
