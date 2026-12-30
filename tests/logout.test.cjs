const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')

function createLogoutFixture({ storageBlocked = false, rendererUrl } = {}) {
    const events = []
    const saved = { token: 'old-refresh', accessToken: 'old-access', userId: 'old-user', username: 'old-name', appearanceStyle: 'swiss', appearanceTheme: 'dark', modelApiKeys: { 'old-user': 'encrypted' }, storeLocation: 'history' }
    const state = { localToken: 'old-short-token', revision: 1 }
    const child = { isDestroyed: () => false, destroy: () => events.push('destroy-child') }
    const main = { isDestroyed: () => false, hide() {}, show: () => events.push('show'), focus: () => events.push('focus'), setMinimumSize() {}, isMaximized: () => true,
        unmaximize() {}, setResizable() {}, setSize: (width, height) => events.push(['size', width, height]), center() {},
        webContents: { executeJavaScript: async () => {
            if (storageBlocked) throw new Error('旧会话的页面存储不可读')
            state.localToken = null
        } },
        loadURL: async url => events.push(url),
        loadFile: async (_file, options) => {
            events.push(['load-file', options.hash, options.query?.logout])
            saved.token = 'late-refresh-from-old-page'
        } }
    const source = fs.readFileSync(path.join(__dirname, '../src/main/Util/logout.js'), 'utf8')
        .replace(/^import .*\r?\n/gm, '').replace('export async function', 'async function')
        .replace("import('../File/fileUpload.js')", 'Promise.resolve({ cancelAllUploads: cancelUploadsMock })')
    const context = { refs: { mainWindow: main }, store: { delete: key => { delete saved[key] } },
        accountSession: {
            snapshot: () => ({ userId: saved.userId, revision: state.revision }),
            isCurrent: snapshot => snapshot.userId === saved.userId,
            clearCurrent: keep => {
                events.push(['clear-session', keep])
                state.revision++
                delete saved.userId
                delete saved.token
                delete saved.accessToken
            }
        },
        revokeSession: async snapshot => events.push(['revoke-session', snapshot.userId]),
        BrowserWindow: { getAllWindows: () => [main, child] }, websocket: { disconnect: () => events.push('disconnect') },
        finishLoadingWindow: () => events.push('finish-loading'), cancelUploadsMock: () => events.push('cancel-uploads'),
        dialog: { showMessageBox: async (_window, options) => events.push(['dialog', options.message]) },
        is: { dev: Boolean(rendererUrl) }, process: { env: { ELECTRON_RENDERER_URL: rendererUrl } },
        URL, join: path.join, __dirname }
    const logout = vm.runInNewContext(source + '\nlogout', context)
    return { logout, events, saved, state }
}

test('退出登录结束旧页面、清除凭证并保留历史和外观配置，重复点击只执行一次', async () => {
    const { logout, events, saved, state } = createLogoutFixture()
    await Promise.all([logout(), logout()])
    assert.equal(saved.token, undefined)
    assert.equal(saved.accessToken, undefined)
    assert.equal(saved.userId, undefined)
    assert.equal(saved.username, undefined)
    assert.equal(state.localToken, null)
    assert.equal(saved.appearanceStyle, 'swiss')
    assert.equal(saved.appearanceTheme, 'dark')
    assert.equal(saved.storeLocation, 'history')
    assert.ok(saved.modelApiKeys['old-user'])
    assert.equal(events.filter(event => event === 'destroy-child').length, 1)
    assert.equal(events.filter(event => event === 'cancel-uploads').length, 1)
    const navigation = events.find(event => Array.isArray(event) && event[0] === 'load-file')
    assert.deepEqual(navigation, ['load-file', '/login', '2'])
    assert.ok(events.indexOf('disconnect') < events.indexOf(navigation))
    assert.ok(events.indexOf(navigation) < events.indexOf('show'))
    assert.equal(events.includes('about:blank'), false)
    assert.deepEqual(events.find(event => Array.isArray(event) && event[0] === 'size'), ['size', 400, 580])
    assert.deepEqual(events.find(event => Array.isArray(event) && event[0] === 'clear-session'), ['clear-session', false])
    assert.deepEqual(events.find(event => Array.isArray(event) && event[0] === 'revoke-session'), ['revoke-session', 'old-user'])
})

test('顶号和凭据失效同时退出时，直接回到登录页并显示顶号提示', async () => {
    const { logout, events } = createLogoutFixture({ storageBlocked: true, rendererUrl: 'http://localhost:5173/' })
    const reason = '该账号已在同类型的其他设备登录，你已退出登录。'
    await Promise.all([logout({ revoke: false }), logout({ revoke: false, reason })])
    const navigation = events.indexOf('http://localhost:5173/?logout=2#/login')
    const notice = events.findIndex(event => Array.isArray(event) && event[0] === 'dialog')
    assert.ok(navigation >= 0 && navigation < events.indexOf('show'))
    assert.ok(notice > events.indexOf('show'))
    assert.deepEqual(events[notice], ['dialog', reason])
    assert.equal(events.filter(event => Array.isArray(event) && event[0] === 'dialog').length, 1)
    assert.equal(events.some(event => Array.isArray(event) && event[0] === 'revoke-session'), false)
})
