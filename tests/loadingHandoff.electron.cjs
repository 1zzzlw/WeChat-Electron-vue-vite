// 真实 Vue 登录/路由与隐藏窗口合成，接口和数据库使用隔离假数据。
const { app, BrowserWindow, ipcMain } = require('electron')
const assert = require('node:assert/strict')
const fs = require('node:fs/promises')
const os = require('node:os')
const path = require('node:path')
const { pathToFileURL } = require('node:url')
const { loadHandoff } = require('./fixtures/loadingHandoff.cjs')

const root = path.join(__dirname, '..')
const delay = ms => new Promise(resolve => setTimeout(resolve, ms))
const windows = []
const errors = []
let loading
let main
let completed
const order = []
const timeout = setTimeout(() => { console.error('主界面交接验证超时'); app.exit(1) }, 25000)

async function waitFor(window, expression) {
    for (let attempt = 0; attempt < 100; attempt++) {
        if (await window.webContents.executeJavaScript(expression)) return
        await delay(30)
    }
    throw new Error('等待页面状态失败：' + expression)
}

function createWindow(options) {
    const window = new BrowserWindow({ show: false, frame: false, ...options,
        webPreferences: { preload: path.join(root, 'out/preload/index.js'), contextIsolation: true,
            sandbox: false, offscreen: true, backgroundThrottling: true, webSecurity: false,
            partition: 'loading-handoff-test' }
    })
    windows.push(window)
    window.webContents.on('console-message', event => {
        if (/Uncaught|FATAL|Unable to load preload/.test(event.message)) errors.push(event.message)
    })
    return window
}

app.whenReady().then(async () => {
    const data = new Map()
    const output = await fs.mkdtemp(path.join(os.tmpdir(), 'easychat-handoff-'))
    const renderer = path.join(root, 'out/renderer') + path.sep
    const loadingHtml = await fs.readFile(path.join(renderer, 'loading.html'), 'utf8')
    const loadingPath = path.join(output, 'loading.html')
    // 记录第一笔画布绘制和 DOM 完成前的样式，避免把最终样式当成首帧。
    await fs.writeFile(loadingPath, loadingHtml.replace('<head>', `<head>
        <base href="${pathToFileURL(renderer).href}">
        <script>
            const originalStroke = CanvasRenderingContext2D.prototype.stroke
            CanvasRenderingContext2D.prototype.stroke = function (...args) {
                window.firstLoadingStroke ??= { style: document.documentElement.dataset.uiStyle, cap: this.lineCap }
                return originalStroke.apply(this, args)
            }
            document.addEventListener('readystatechange', () => {
                if (document.readyState === 'interactive') window.initialStyle = document.documentElement.dataset.uiStyle
            })
        </script>`))
    ipcMain.on('theme:initial', event => { event.returnValue = 'light' })
    ipcMain.on('style:initial', event => { event.returnValue = 'swiss' })
    ipcMain.handle('style:get', () => 'swiss')
    ipcMain.handle('theme:get', () => 'light')
    ipcMain.handle('account:list', () => [])
    ipcMain.handle('account:capabilities', () => ({ canRememberLogin: true }))
    ipcMain.handle('account:session', () => ({
        userId: data.get('userId') || '', revision: data.has('userId') ? 1 : 0,
        accessToken: data.get('token') || ''
    }))
    ipcMain.handle('account:login', () => {
        const profile = { id: 'handoff-user', username: '测试用户', account: 'fixture', avatar: pathToFileURL(path.join(root, 'resources/icon.png')).href }
        data.set('userId', profile.id)
        data.set('username', profile.username)
        data.set('avatar', profile.avatar)
        data.set('token', 'fixture-access')
        return { code: 1, data: profile }
    })
    ipcMain.handle('window:getUserInfo', (_event, key) => data.get(key))
    ipcMain.handle('window:setUserInfo', (_event, key, value) => data.set(key, value))
    ipcMain.handle('query:conversation', () => [])
    ipcMain.handle('query:friend', () => [])
    ipcMain.handle('ws:status:get', () => 3)
    ipcMain.handle('ws:mobile-online:get', () => false)
    main = createWindow({ width: 400, height: 580 })
    let visible = true
    let frame = null
    main.show = () => {
        order.push({ event: 'show-main', mainFrame: !!frame, green: frame?.toBitmap()[5 * 4 + 1] })
        visible = true
    }
    const hide = main.hide.bind(main)
    main.hide = () => { visible = false; hide(); order.push({ event: 'hide-main' }) }
    main.isVisible = () => visible
    const capture = main.webContents.capturePage.bind(main.webContents)
    main.webContents.capturePage = async (...args) => {
        assert.equal(visible, false, '完成绘制前主窗口必须保持隐藏')
        frame = await capture(...args)
        assert.equal(frame.isEmpty(), false)
        order.push({ event: 'paint-main', green: frame.toBitmap()[5 * 4 + 1] })
        return frame
    }
    loadHandoff({
        ipcMain, app, refs: { mainWindow: main }, store: { get: key => data.get(key) },
        isExistUserRecord: () => false,
        createExtraWindow: (_type, options) => {
            loading = createWindow(options)
            loading.show = () => order.push({ event: 'show-loading' })
            loading.once('ready-to-show', () => loading.show())
            loading.once('closed', () => {
                order.push({ event: 'closed-loading' })
                completed()
            })
            void loading.loadFile(loadingPath)
            return loading
        },
        multipleInsert() {}, initAndUpdateUserLoginRecord() {},
        initConversationList: async () => ({ data: [] }), initFriendList: async () => ({ data: [] }),
        initMessageList: async () => ({ data: [] }),
        websocket: { connect() {} }, windowPool: new Map(),
        globalShortcut: { register() {} }, createCaptureWindow() {}
    })
    await main.webContents.session.protocol.handle('http', request => {
        if (/verify/i.test(request.url)) return new Response(Buffer.alloc(0), { headers: { 'Content-Type': 'image/png' } })
        return new Response(JSON.stringify({ code: 1, data: [] }), {
            headers: { 'Content-Type': 'application/json' }
        })
    })
    await main.loadFile(path.join(root, 'out/renderer/index.html'), { hash: '/login' })
    await waitFor(main, "!!document.querySelector('.login-form-button button')")
    await main.webContents.executeJavaScript('(' + function () {
        // 第一帧登录页为红色标记，主界面 DOM 挂载后改为绿色，用于检测陈旧合成帧。
        const probe = document.createElement('div')
        probe.style.cssText = 'position:fixed;left:0;top:0;width:20px;height:20px;z-index:2147483647;background:rgb(200,0,0);pointer-events:none'
        document.body.append(probe)
        new MutationObserver(() => {
            if (document.querySelector('.main-count')) probe.style.background = 'rgb(0,200,0)'
        }).observe(document.querySelector('#app'), { childList: true, subtree: true })
        const inputs = document.querySelectorAll('.login-form input')
        for (const [index, value] of ['fixture', 'fixture-password', '1234'].entries()) {
            inputs[index].value = value
            inputs[index].dispatchEvent(new Event('input', { bubbles: true }))
        }
    }.toString() + ')()')
    const finished = new Promise(resolve => { completed = resolve })
    await main.webContents.executeJavaScript("document.querySelector('.login-form-button button').click()")
    for (let attempt = 0; attempt < 100 && !loading; attempt++) await delay(30)
    assert.ok(loading, '登录成功后应出现加载窗口')
    await waitFor(loading, "!document.querySelector('.continue').hidden")
    assert.equal(await loading.webContents.executeJavaScript('window.initialStyle'), 'swiss')
    await waitFor(loading, "!!window.firstLoadingStroke")
    assert.deepEqual(await loading.webContents.executeJavaScript('window.firstLoadingStroke'), { style: 'swiss', cap: 'butt' })
    assert.equal(visible, false)
    await loading.webContents.executeJavaScript("document.querySelector('.continue').click()")
    await finished
    const show = order.filter(item => item.event === 'show-main')
    assert.equal(show.length, 1, JSON.stringify(order))
    assert.equal(show[0].mainFrame, true, JSON.stringify(order))
    assert.equal(show[0].green, 200, '显示前必须已合成主界面标记，不能是旧登录帧')
    assert.ok(order.findIndex(item => item.event === 'paint-main') < order.findIndex(item => item.event === 'show-main'))
    assert.ok(order.findIndex(item => item.event === 'show-main') < order.findIndex(item => item.event === 'closed-loading'))
    assert.equal(await main.webContents.executeJavaScript("!!document.querySelector('.main-count') && !document.querySelector('.login-count')"), true)
    assert.deepEqual(errors, [])
    await fs.writeFile(path.join(output, 'first-main-frame.png'), frame.toPNG())
    console.log(JSON.stringify({ result: '首次加载首笔使用瑞士风格；主界面完成绘制后才显示', order, output }, null, 2))
    clearTimeout(timeout)
    windows.forEach(window => { if (!window.isDestroyed()) window.destroy() })
    app.exit(0)
}).catch(error => {
    console.error(error)
    console.error({ errors, order })
    clearTimeout(timeout)
    windows.forEach(window => { if (!window.isDestroyed()) window.destroy() })
    app.exit(1)
})
