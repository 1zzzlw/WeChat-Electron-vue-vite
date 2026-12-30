// 隔离的 Electron 页面回归：不连接真实服务，不读写用户数据库。
// 覆盖 /ai-message 契约：角色档案、会话管理、消息分页与幂等重试、角色设定。
const { app, BrowserWindow, ipcMain } = require('electron')
// 离屏渲染回归：禁用硬件加速，避免无显卡环境下的离屏 GPU 进程崩溃。
app.disableHardwareAcceleration()
const assert = require('node:assert/strict')
const fs = require('node:fs/promises')
const os = require('node:os')
const path = require('node:path')

const root = path.join(__dirname, '..')
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const timeout = setTimeout(() => app.exit(1), 60000)
let win
let theme = 'light'
let style = 'ai-native'

const userId = 'fixture-user'
const createdAt = '2026-12-30T10:00:00+08:00'
const errors = []
const checks = []
const requestLog = []
const conversationIds = []

let character = null
let characterVersion = 0
let conversationSeq = 0
let replySeq = 0
let failNextReply = false
const conversations = []
const messages = new Map()

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' }
  })
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

function seedHistory(conversationId, count) {
  const list = []
  for (let index = 1; index <= count; index += 1) {
    list.push({
      message_id: `seed-${index}`,
      conversation_id: conversationId,
      sender_actor_id: index % 2 ? 'character-actor' : 'user-actor',
      role: index % 2 ? 'assistant' : 'user',
      content: `旧消息 ${index}`,
      reply_to_message_id: null,
      created_at: createdAt
    })
  }
  messages.set(conversationId, list)
}

async function handleApi(request) {
  const url = new URL(request.url)
  const method = request.method
  let body = null
  if (method === 'POST' || method === 'PUT' || method === 'PATCH') {
    body = await request.json().catch(() => null)
  }
  const entry = {
    method,
    path: url.pathname,
    search: url.search,
    userId: url.searchParams.get('userId'),
    body
  }
  requestLog.push(entry)
  if (!url.pathname.startsWith('/ai-message/')) return json({ code: 'not_found', message: '未知接口' }, 404)
  if (entry.userId !== userId) return json({ code: 'unauthorized', message: '缺少 userId' }, 422)
  const route = url.pathname.slice('/ai-message'.length)

  if (method === 'DELETE' && route === `/characters/${character?.character_id}/memories`) {
    return new Response(null, { status: 204 })
  }

  const characterMatch = route.match(/^\/characters\/([^/]+)$/)
  if (characterMatch) {
    const characterId = decodeURIComponent(characterMatch[1])
    if (method === 'GET') {
      if (!character) return json({ code: 'not_found', message: '角色不存在' }, 404)
      return json(character)
    }
    if (method === 'DELETE' && character?.character_id === characterId) {
      character = null
      characterVersion = 0
      conversations.splice(0)
      messages.clear()
      return new Response(null, { status: 204 })
    }
    if (method === 'PUT') {
      characterVersion += 1
      character = {
        character_id: characterId,
        user_id: userId,
        display_name: body.display_name,
        background: body.background || {},
        personality: body.personality || {},
        values: body.values || {},
        preferences: body.preferences || {},
        expression: body.expression || {},
        version: characterVersion,
        updated_at: createdAt
      }
      return json(character)
    }
  }

  if (route === '/conversations') {
    if (method === 'GET') {
      const characterId = url.searchParams.get('character_id')
      const includeArchived = url.searchParams.get('include_archived') === 'true'
      return json(
        conversations.filter(
          (item) =>
            item.character_id === characterId && (includeArchived || !item.is_archived)
        )
      )
    }
    if (method === 'POST') {
      if (!character) return json({ code: 'not_found', message: '角色不存在' }, 404)
      conversationSeq += 1
      const conversation = {
        conversation_id: `conv-${conversationSeq}`,
        user_id: userId,
        character_id: body.character_id,
        title: body.title,
        is_archived: false,
        created_at: createdAt
      }
      conversations.unshift(conversation)
      conversationIds.push(conversation.conversation_id)
      messages.set(conversation.conversation_id, [])
      return json(conversation, 201)
    }
  }

  const conversationMatch = route.match(/^\/conversations\/([^/]+)$/)
  if (conversationMatch && method === 'DELETE') {
    const index = conversations.findIndex((item) => item.conversation_id === conversationMatch[1])
    if (index < 0) return json({ code: 'not_found', message: '会话不存在' }, 404)
    if (!conversations[index].is_archived) return json({ code: 'conversation_not_archived' }, 409)
    conversations.splice(index, 1)
    messages.delete(conversationMatch[1])
    return new Response(null, { status: 204 })
  }
  if (conversationMatch && method === 'PATCH') {
    const conversation = conversations.find(
      (item) => item.conversation_id === conversationMatch[1]
    )
    if (!conversation) return json({ code: 'not_found', message: '会话不存在' }, 404)
    if (body.title !== undefined) conversation.title = body.title
    if (body.is_archived !== undefined) conversation.is_archived = body.is_archived
    return json(conversation)
  }

  const messageListMatch = route.match(/^\/conversations\/([^/]+)\/messages$/)
  if (messageListMatch) {
    const conversationId = messageListMatch[1]
    if (!conversations.some((item) => item.conversation_id === conversationId)) {
      return json({ code: 'not_found', message: '会话不存在' }, 404)
    }
    if (method === 'GET') {
      const limit = Number(url.searchParams.get('limit') || 30)
      const before = url.searchParams.get('before_message_id')
      const list = messages.get(conversationId) || []
      let end = list.length
      if (before) {
        const index = list.findIndex((item) => item.message_id === before)
        end = index < 0 ? 0 : index
      }
      const start = Math.max(0, end - limit)
      return json({ items: list.slice(start, end), has_more: start > 0 })
    }
    if (method === 'POST') {
      if (failNextReply) {
        failNextReply = false
        return json({ code: 'model_unavailable', message: '模型服务暂不可用' }, 502)
      }
      const list = messages.get(conversationId) || []
      let userMessage = list.find(
        (item) => item.role === 'user' && item.message_id === body.client_message_id
      )
      if (!userMessage) {
        userMessage = {
          message_id: body.client_message_id,
          conversation_id: conversationId,
          sender_actor_id: 'user-actor',
          role: 'user',
          content: body.content,
          reply_to_message_id: null,
          created_at: createdAt
        }
        list.push(userMessage)
      }
      replySeq += 1
      const reply = {
        message_id: `reply-${replySeq}`,
        conversation_id: conversationId,
        sender_actor_id: 'character-actor',
        role: 'assistant',
        content: `收到：${body.content}`,
        reply_to_message_id: userMessage.message_id,
        created_at: createdAt
      }
      list.push(reply)
      messages.set(conversationId, list)
      return json({
        user_message: userMessage,
        reply,
        used_memory_ids: ['mem-1'],
        memory_mode: 'vector'
      })
    }
  }

  return json({ code: 'not_found', message: '未知接口' }, 404)
}

async function until(code) {
  for (let count = 0; count < 140; count++) {
    if (await win.webContents.executeJavaScript(code)) return
    await wait(30)
  }
  throw new Error('等待页面状态超时：' + code)
}
async function evaluate(code) {
  return win.webContents.executeJavaScript(code)
}
async function setValue(selector, value) {
  await evaluate(`(() => {
    const input = document.querySelector(${JSON.stringify(selector)})
    if (!input) throw new Error('找不到输入框：' + ${JSON.stringify(selector)})
    const prototype = input.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype
    Object.getOwnPropertyDescriptor(prototype, 'value').set.call(input, ${JSON.stringify(value)})
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })()`)
}
async function typeMessage(text) {
  await setValue('#companion-draft', text)
}
async function click(selector) {
  await evaluate(`(() => {
    const element = document.querySelector(${JSON.stringify(selector)})
    if (!element) throw new Error('找不到元素：' + ${JSON.stringify(selector)})
    element.click()
  })()`)
}

async function answerMaintenanceDialog(title, confirm = true) {
  const dialog = `[...document.querySelectorAll('.el-message-box')].find(
    box => box.getClientRects().length && box.querySelector('.el-message-box__title')
      ?.textContent.trim() === ${JSON.stringify(title)}
  )`
  await until(`Boolean(${dialog})`)
  const button = confirm ? 'button.el-button--danger' : 'button:not(.el-button--danger)'
  await evaluate(`(${dialog}).querySelector(${JSON.stringify('.el-message-box__btns ' + button)}).click()`)
  await until(`!(${dialog})`)
}
async function screenshot(output, name) {
  await evaluate(
    'new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))'
  )
  await fs.writeFile(path.join(output, name), (await win.webContents.capturePage()).toPNG())
}

app
  .whenReady()
  .then(async () => {
    const output = await fs.mkdtemp(path.join(os.tmpdir(), 'imagent-companion-'))
    ipcMain.on('fixture:style:initial', (event) => {
      event.returnValue = style
    })
    ipcMain.handle('fixture:style:get', () => style)
    ipcMain.handle('fixture:style:set', (_event, value) => {
      style = value
      win.webContents.send('fixture:style:changed', value)
      return value
    })
    ipcMain.on('fixture:theme:initial', (event) => {
      event.returnValue = theme
    })
    ipcMain.handle('fixture:theme:get', () => theme)
    ipcMain.handle('fixture:theme:set', (_event, value) => {
      theme = value
      win.webContents.send('fixture:theme:changed', value)
      return value
    })
    win = new BrowserWindow({
      width: 1200,
      height: 800,
      show: false,
      frame: false,
      useContentSize: true,
      webPreferences: {
        preload: path.join(__dirname, 'fixtures/desktopPreload.cjs'),
        offscreen: true,
        backgroundThrottling: false,
        partition: 'imagent-companion-test',
        contextIsolation: true,
        webSecurity: false
      }
    })
    win.webContents.on('console-message', (event) => {
      if (event.level === 'error') errors.push(event.message)
    })
    await win.webContents.session.protocol.handle('http', async (request) => {
      const url = new URL(request.url)
      if (url.pathname.startsWith('/ai-message/')) return handleApi(request)
      return json({ code: 1, data: [] })
    })
    await win.loadFile(path.join(root, 'out/renderer/index.html'), { hash: '/aiWorkspace' })

    // 1. 首次使用：没有角色档案时进入角色设定，请求沿用 /ai-message 前缀与 userId 查询参数。
    await until("!!document.querySelector('.profile-form')")
    assert.equal(
      await evaluate('!!document.querySelector(\'a[aria-label="AI 伙伴"] svg path\')'),
      true
    )
    assert.ok(requestLog.length > 0)
    assert.ok(requestLog.every((item) => item.path.startsWith('/ai-message/')))
    assert.equal(requestLog[0].userId, userId)
    await screenshot(output, 'profile-create.png')
    checks.push('无角色档案时进入角色设定；请求沿用 /ai-message 前缀并携带 userId 查询参数')

    await setValue('input[aria-label="伙伴的名字"]', '林夏')
    await setValue('textarea[aria-label="背景第 1 条的内容"]', '海边长大的学生')
    await setValue('input[aria-label="背景第 1 条的方面"]', '住所')
    await click('.profile-form .primary-button')
    await until("!!document.querySelector('.conversation-welcome')")
    const putCharacter = requestLog.find(
      (item) => item.method === 'PUT' && /^\/ai-message\/characters\//.test(item.path)
    )
    assert.equal(putCharacter.body.display_name, '林夏')
    assert.deepEqual(putCharacter.body.background, { 住所: '海边长大的学生' })
    const createConversation = requestLog.find(
      (item) => item.method === 'POST' && item.path === '/ai-message/conversations'
    )
    assert.equal(createConversation.body.character_id, putCharacter.path.split('/').pop())
    assert.equal(conversationIds.length, 1)
    checks.push('创建角色后自动创建首个会话；角色档案按后端字段提交')

    // 2. 发送消息：输入法回车不误发，普通回车发送并展示记忆引用。
    await typeMessage('今天有件小事')
    await evaluate(
      "document.querySelector('#companion-draft').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', isComposing: true, bubbles: true, cancelable: true }))"
    )
    await wait(80)
    assert.equal(
      requestLog.filter((item) => item.method === 'POST' && item.path.endsWith('/messages'))
        .length,
      0
    )
    await evaluate(
      "document.querySelector('#companion-draft').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))"
    )
    await until("document.body.innerText.includes('收到：今天有件小事')")
    await until("!!document.querySelector('.memory-meta')")
    assert.equal(
      await evaluate("document.body.innerText.includes('参考 1 条长期记忆（语义检索）')"),
      true
    )
    const firstSend = requestLog.find(
      (item) => item.method === 'POST' && item.path.endsWith('/messages')
    )
    assert.match(firstSend.body.client_message_id, uuidPattern)
    assert.equal(firstSend.body.content, '今天有件小事')
    assert.equal(await evaluate("document.querySelector('#companion-draft').value"), '')
    await screenshot(output, 'chat-light.png')
    checks.push('中文输入法回车不误发；消息携带 client_message_id；回复展示记忆引用')

    // 3. 发出后续消息后，仍能重试先前失败的气泡。
    failNextReply = true
    await typeMessage('需要重试的消息')
    await click('.send-button')
    await until("!!document.querySelector('.send-failed')")
    assert.equal(
      await evaluate("document.querySelector('#companion-draft').value"),
      '需要重试的消息'
    )
    const failedSend = requestLog.filter(
      (item) => item.method === 'POST' && item.path.endsWith('/messages')
    ).at(-1)
    assert.equal(failedSend.body.content, '需要重试的消息')
    assert.equal(
      await evaluate("document.querySelectorAll('.chat-message.is-user').length"),
      2
    )
    assert.equal(
      await evaluate("document.body.innerText.includes('模型服务暂时不可用')"),
      true
    )
    await typeMessage('另一条新消息')
    await click('.send-button')
    await until("document.body.innerText.includes('收到：另一条新消息')")
    await typeMessage('仍在编辑的草稿')
    await click('.chat-message.is-failed .text-button')
    await until("document.body.innerText.includes('收到：需要重试的消息')")
    const retrySend = requestLog.filter(
      (item) => item.method === 'POST' && item.path.endsWith('/messages')
    ).at(-1)
    assert.equal(retrySend.body.client_message_id, failedSend.body.client_message_id)
    assert.equal(
      await evaluate("document.querySelectorAll('.chat-message.is-user').length"),
      3
    )
    assert.equal(await evaluate("!!document.querySelector('.send-failed')"), false)
    assert.equal(
      await evaluate("document.querySelector('#companion-draft').value"),
      '仍在编辑的草稿'
    )
    checks.push('插入后续消息后仍可按原 ID 重试失败气泡，且保留正在编辑的草稿')

    // 4. 搜索只作用于已加载消息。
    await click('[aria-label="搜索已加载的消息"]')
    await until("!!document.querySelector('.chat-search input')")
    await setValue('.chat-search input', '不匹配')
    await until("!!document.querySelector('.empty-search')")
    await click('[aria-label="关闭搜索"]')
    checks.push('搜索作用于已加载消息并给出空结果')

    // 5. 多会话与历史分页：加载更早消息携带 before_message_id。
    await click('[aria-label="新建对话"]')
    await until("document.querySelectorAll('.conversation-item').length === 2")
    seedHistory(conversationIds[0], 35)
    await evaluate(
      "document.querySelectorAll('.conversation-item .conversation-main')[1].click()"
    )
    await until("!!document.querySelector('.load-older button')")
    assert.equal(await evaluate("document.querySelectorAll('.chat-message').length"), 30)
    const beforeLoad = requestLog.filter(
      (item) => item.method === 'GET' && item.path.endsWith('/messages')
    ).length
    await click('.load-older button')
    await until("document.querySelectorAll('.chat-message').length === 35")
    const olderRequest = requestLog
      .filter((item) => item.method === 'GET' && item.path.endsWith('/messages'))
      .at(-1)
    assert.ok(
      requestLog.filter((item) => item.method === 'GET' && item.path.endsWith('/messages'))
        .length > beforeLoad
    )
    assert.ok(olderRequest.search.includes('before_message_id=seed-6'))
    assert.equal(await evaluate("document.body.innerText.includes('旧消息 1')"), true)
    checks.push('会话切换与历史分页：首屏 30 条，加载更早消息携带 before_message_id')

    // 6. 重命名、归档、显示归档与恢复。
    await click('.conversation-item.is-active button[title="重命名"]')
    await until("(() => { const box = [...document.querySelectorAll('.el-message-box')].find(item => item.innerText.includes('重命名会话')); return !!box && !!box.querySelector('input') })()")
    await setValue('.el-message-box input', '旧日对话')
    await evaluate("(() => { const box = [...document.querySelectorAll('.el-message-box')].find(item => item.innerText.includes('重命名会话')); box.querySelector('.el-button--primary').click() })()")
    await until("document.querySelector('.conversation-item.is-active .conversation-title').textContent.trim() === '旧日对话'")
    const renamePatch = requestLog.find(
      (item) => item.method === 'PATCH' && item.body && item.body.title === '旧日对话'
    )
    assert.ok(renamePatch)
    await click('.conversation-item.is-active button[title="归档会话"]')
    await until("(() => { const box = [...document.querySelectorAll('.el-message-box')].find(item => item.innerText.includes('归档会话')); return !!box && !!box.querySelector('.el-button--primary') })()")
    await evaluate("(() => { const box = [...document.querySelectorAll('.el-message-box')].find(item => item.innerText.includes('归档会话')); box.querySelector('.el-button--primary').click() })()")
    await until("document.querySelectorAll('.conversation-item').length === 1")
    await evaluate("document.querySelector('.archive-toggle input').click()")
    await until("document.querySelectorAll('.conversation-item').length === 2")
    assert.equal(
      await evaluate("document.querySelectorAll('.conversation-item.is-archived').length"),
      1
    )
    await click('.conversation-item.is-archived button[title="恢复会话"]')
    await until("document.querySelectorAll('.conversation-item.is-archived').length === 0")
    checks.push('会话可重命名、归档、显示已归档并恢复')

    // 7. 角色设定：已存在角色时只更新，版本递增，未改字段保留。
    await click('.sidebar-settings')
    await until("!!document.querySelector('.profile-form')")
    await setValue('input[aria-label="伙伴的名字"]', '林夏·改')
    await click('.profile-form .primary-button')
    await until("document.querySelector('.profile-version').textContent.includes('第 2 版')")
    const secondPut = requestLog
      .filter((item) => item.method === 'PUT' && /^\/ai-message\/characters\//.test(item.path))
      .at(-1)
    assert.equal(secondPut.body.display_name, '林夏·改')
    assert.deepEqual(secondPut.body.background, { 住所: '海边长大的学生' })
    await evaluate("window.themeApi.setTheme('dark')")
    await until("document.documentElement.dataset.theme === 'dark'")
    await screenshot(output, 'profile-dark.png')
    await click('.profile-actions .secondary-button')
    await until("!!document.querySelector('#companion-draft')")
    await screenshot(output, 'chat-dark.png')
    checks.push('角色设定更新版本递增并保留其他字段；明暗主题可切换')

    // 删除入口仅对已归档会话显示，取消确认时不发送请求。
    assert.equal(await evaluate(`!!document.querySelector('button[title="永久删除会话"]')`), false)
    await click('.conversation-item.is-active button[title="归档会话"]')
    await until("!!document.querySelector('.el-message-box .el-button--primary')")
    await click('.el-message-box .el-button--primary')
    await until("!!document.querySelector('.conversation-item.is-archived')")
    const deleteButton = '.conversation-item.is-archived button[title="永久删除会话"]'
    await click(deleteButton)
    await until("document.body.innerText.includes('角色的长期记忆会保留')")
    await answerMaintenanceDialog('删除会话', false)
    assert.equal(requestLog.some((item) => item.method === 'DELETE'), false)
    await click(deleteButton)
    await answerMaintenanceDialog('删除会话')
    await until("document.querySelectorAll('.conversation-item').length === 1")
    checks.push('归档会话确认后才删除，并保留其他会话')

    const rolePath = `/ai-message/characters/${character.character_id}`
    await click('.sidebar-settings')
    await until("document.querySelectorAll('.profile-maintenance button').length === 2")
    await click('.profile-maintenance button:first-child')
    await answerMaintenanceDialog('清理长期记忆')
    await until("document.body.innerText.includes('长期记忆已清理')")
    assert.ok(requestLog.some((item) => item.method === 'DELETE' && item.path === rolePath + '/memories'))
    assert.equal(await evaluate(`document.querySelector('input[aria-label="伙伴的名字"]').value`), '林夏·改')
    assert.equal(await evaluate("document.querySelectorAll('.conversation-item').length"), 1)
    checks.push('清理长期记忆保留角色设定和会话')

    await click('.profile-maintenance button:last-child')
    await answerMaintenanceDialog('重建角色')
    await until("document.body.innerText.includes('创建你的 AI 伙伴')")
    assert.ok(requestLog.some((item) => item.method === 'DELETE' && item.path === rolePath))
    assert.equal(await evaluate(`document.querySelector('input[aria-label="伙伴的名字"]').value`), '')
    assert.equal(await evaluate("document.querySelectorAll('.conversation-item').length"), 0)
    await setValue('input[aria-label="伙伴的名字"]', '重新创建的角色')
    await click('.profile-form .primary-button')
    await until("!!document.querySelector('#companion-draft')")
    assert.equal(character.version, 1)
    assert.equal(conversations.length, 1)
    checks.push('重建角色清空旧档案，回到创建页并可创建全新会话')

    // 8. 窄窗口不出现横向溢出。
    for (const [width, height] of [
      [1200, 800],
      [800, 620],
      [460, 760]
    ]) {
      win.setContentSize(width, height)
      await wait(100)
      assert.equal(
        await evaluate(
          "document.documentElement.scrollWidth <= innerWidth && document.querySelector('.companion-main').getBoundingClientRect().right <= innerWidth + 1"
        ),
        true
      )
    }
    checks.push('窄窗口下主区域与文档无横向溢出')

    // 首次读取角色 404、模型失败 502 是预期错误，请求层会输出对应日志；其余错误不应出现。
    const unexpectedErrors = errors.filter((message) => !/HTTP (404|502) 错误/.test(message))
    assert.deepEqual(unexpectedErrors, [])
    console.log(JSON.stringify({ passed: checks, screenshots: output }, null, 2))
  })
  .then(() => {
    clearTimeout(timeout)
    win?.destroy()
    app.quit()
  })
  .catch((error) => {
    console.error(error)
    console.error('页面错误:', errors)
    clearTimeout(timeout)
    win?.destroy()
    app.exit(1)
  })
