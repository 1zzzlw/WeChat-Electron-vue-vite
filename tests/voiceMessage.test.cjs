const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs/promises')
const path = require('node:path')
const os = require('node:os')
const vm = require('node:vm')
const { createHash } = require('node:crypto')
const axios = require('axios')

async function voiceWriter() {
    const source = await fs.readFile(path.join(__dirname, '../src/main/File/voiceRecording.js'), 'utf8')
    return (await import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'))).saveVoiceRecording
}

test('recorded WebM is saved byte-for-byte as audio and uses a generated path', async t => {
    const save = await voiceWriter()
    const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'im-voice-'))
    t.after(() => fs.rm(directory, { recursive: true, force: true }))
    const bytes = new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 1, 2, 3])
    const file = await save({ data: bytes.buffer, mimeType: 'audio/webm;codecs=opus', duration: 8.3 }, directory)
    assert.equal(file.fileType, 4)
    assert.equal(file.content, '[语音] 8.3秒')
    assert.match(file.fileName, /^voice_\d+_[a-f0-9-]+\.webm$/)
    assert.equal(path.dirname(file.localPath), directory)
    assert.deepEqual(await fs.readFile(file.localPath), Buffer.from(bytes))
    assert.equal(file.fileId.length, 32)
})

test('empty, oversize, unsupported and invalid-duration recordings never create files', async t => {
    const save = await voiceWriter()
    const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'im-voice-invalid-'))
    t.after(() => fs.rm(directory, { recursive: true, force: true }))
    const recording = { data: new Uint8Array([1]).buffer, mimeType: 'audio/webm', duration: 2 }
    for (const change of [
        { data: new ArrayBuffer(0) }, { data: new ArrayBuffer(8 * 1024 * 1024 + 1) },
        { mimeType: 'video/webm' }, { data: 'not binary' },
        ...[NaN, Infinity, -1, .5, 100].map(duration => ({ duration }))
    ]) await assert.rejects(save({ ...recording, ...change }, directory))
    assert.deepEqual(await fs.readdir(directory), [])
})

async function transferHarness() {
    const source = (await fs.readFile(path.join(__dirname, '../src/renderer/src/handlers/fileTransferHandlers.js'), 'utf8'))
        .replace(/^import[^\n]*\n/gm, '').replace(/^export /gm, '')
    const messages = new Map()
    const uploads = new Map()
    const callbacks = {}
    const sent = []
    const failures = []
    const statuses = []
    const store = {
        getFileMessage: id => messages.get(id), removeFileMessage: id => messages.delete(id),
        markMessageFailed: (id, error) => failures.push({ id, error }),
        sendFileMessage: (message, conversationId, receivers) => sent.push({ ...message, conversationId, receivers })
    }
    const state = {
        getFileUploadUpdateInfo: id => uploads.get(id),
        updateFileUploadStatus: (id, status) => { uploads.get(id).uploadStatus = status }
    }
    const { registerFileTransferHandlers, sendUploadedFileIfReady } = vm.runInNewContext(source + '\n({ registerFileTransferHandlers, sendUploadedFileIfReady })', {
        toRaw: value => value, messageInfo: () => store, fileStatusListInfo: () => state,
        statusMap: { upload_finish: { value: 'upload_finish' }, fail: { value: 'fail' } },
        updateMessageFileSendStatusApi: async (id, status) => {
            statuses.push({ id, status })
            return { code: 1 }
        },
        updateMessage() {}, console: { log() {}, error() {} },
        window: { uploadFileApi: {
            updateUploadStatus: callback => { callbacks.finish = callback }, updateUploadProgress() {},
            updateDownloadStatus() {}, updateDownloadProgress() {}
        } }
    })
    registerFileTransferHandlers()
    const message = { id: '7520640156303511552', fileId: 'voice', msgType: 4, conversationId: 'g_test', receiverIds: ['200'], remoteUrl: '' }
    messages.set(message.id, message)
    uploads.set(message.id, { uploadStatus: 'uploading' })
    return { message, sent, messages, uploads, failures, statuses, ready: () => sendUploadedFileIfReady(message.id),
        finish: (status, messageId = message.id) => callbacks.finish({}, { fileId: 'voice', messageId, status }) }
}

test('upload finishing before REST waits for the saved URL and only sends once', async () => {
    const h = await transferHarness()
    await h.finish(1)
    assert.equal(h.sent.length, 0)
    h.message.remoteUrl = 'http://fixture.invalid/audio.webm'
    await h.ready()
    await h.ready()
    await h.finish(1)
    assert.equal(h.sent.length, 1)
    assert.equal(h.sent[0].id, h.message.id)
    assert.equal(h.sent[0].msgType, 4)
    assert.deepEqual(h.sent[0].receivers, ['200'])
    assert.equal(h.messages.size, 0)
})

test('REST finishing first also waits for upload, and failed upload never sends', async () => {
    const h = await transferHarness()
    h.message.remoteUrl = 'http://fixture.invalid/audio.webm'
    await h.ready()
    assert.equal(h.sent.length, 0)
    await h.finish(2)
    await h.ready()
    assert.equal(h.sent.length, 0)
    assert.ok(h.failures.some((failure) => failure.id === h.message.id && failure.error === '文件上传失败'))
    await h.finish(1)
    assert.equal(h.sent.length, 0)
})

test('the failure of a repeated file only changes its own message', async () => {
    const h = await transferHarness()
    h.message.remoteUrl = 'http://fixture.invalid/audio.webm'
    const second = { ...h.message, id: '7520640156303511553' }
    h.messages.set(second.id, second)
    h.uploads.set(second.id, { uploadStatus: 'uploading' })

    await h.finish(1)
    await h.finish(2, second.id)
    assert.deepEqual(h.sent.map(message => message.id), [h.message.id])
    assert.deepEqual(h.statuses, [
        { id: h.message.id, status: 1 },
        { id: second.id, status: 2 }
    ])
    assert.deepEqual(h.failures.map(failure => failure.id), [second.id])
    assert.equal(h.uploads.get(h.message.id).uploadStatus, 'upload_finish')
})

test('file upload IPC routes progress to the originating chat window', async () => {
    const source = (await fs.readFile(path.join(__dirname, '../src/main/IPC/uploadFileIPC.js'), 'utf8'))
        .replace(/^import[^\n]*\n/gm, '')
    const handlers = new Map()
    const events = new Map()
    const calls = []
    vm.runInNewContext(source, {
        ipcMain: { handle: (name, fn) => handlers.set(name, fn), on: (name, fn) => events.set(name, fn) },
        uploadFile: async (...args) => { calls.push(args); return { chunkCount: 1 } }, console: { log() {} }
    })
    const sender = { id: 42 }
    const file = { fileId: 'voice', fileType: 4 }
    await handlers.get('upload-file')({ sender }, file)
    events.get('update-pauseStatus')({ sender }, file, false)
    assert.equal(calls.length, 2)
    assert.equal(calls[0][1], sender)
    assert.equal(calls[1][1], sender)
})

test('a failed audio chunk reports failure to its source and stops the file worker', async () => {
    const source = (await fs.readFile(path.join(__dirname, '../src/main/File/fileUpload.js'), 'utf8'))
        .replace(/^import[^\n]*\n/gm, '').replace(/export\s*\{[\s\S]*?\}\s*$/, '')
    const events = []
    let stopped = false
    let notified
    const notification = new Promise(resolve => { notified = resolve })
    class Queue {
        size = 0
        running = 0
        enqueue(task) { return task() }
    }
    const { uploadFile } = vm.runInNewContext(source + '\n({ uploadFile })', {
        refs: {}, MessageQueue: Queue, CHUNK_SIZE: 5 * 1024 * 1024, createHash,
        createWorkerProcess: (_path, _size, fileId, _uploaded, onChunk) => {
            setImmediate(() => onChunk({ task: { fileId, currentFileIndex: 0, chunkHash: 'hash', blob: new Blob(['audio']) } }))
            return { stop: () => { stopped = true } }
        },
        verifyFileUpload: async () => ({ code: 1, data: { verify: 'ticket', minioFilePath: 'voice/test' } }),
        checkUploaded: async () => ({ code: 1, data: [] }),
        uploadFileChunk: async () => { throw new Error('offline') },
        AbortController, FormData, Blob, console: { log() {}, error() {} }
    })
    await uploadFile({ fileId: 'voice', fileName: 'voice.webm', fileSize: 5, fileType: 4, localPath: '/fixture/voice.webm' }, {
        isDestroyed: () => false,
        send: (channel, value) => { events.push({ channel, ...value }); notified() }
    })
    await notification
    assert.equal(events.length, 1)
    assert.equal(events[0].channel, 'upload-loadStatus')
    assert.equal(events[0].status, 2)
    assert.equal(stopped, true)
})

test('an uploaded copy skips the chunk worker and reports success for the new message', async () => {
    const source = (await fs.readFile(path.join(__dirname, '../src/main/File/fileUpload.js'), 'utf8'))
        .replace(/^import[^\n]*\n/gm, '').replace(/export\s*\{[\s\S]*?\}\s*$/, '')
    const events = []
    const uploaded = []
    const { uploadFile } = vm.runInNewContext(source + '\n({ uploadFile })', {
        refs: {}, createHash, CHUNK_SIZE: 5 * 1024 * 1024,
        verifyFileUpload: async (key, options) => {
            uploaded.push([key, options.sourceFileId, options.fileType])
            return { code: 1, data: { alreadyUploaded: true, minioFilePath: 'uploaded/file' } }
        },
        createWorkerProcess() { throw new Error('秒传不需要分片') }
    })
    const target = { isDestroyed: () => false, send: (name, payload) => events.push([name, payload]) }
    for (const messageId of ['1', '2']) {
        const result = await uploadFile({ fileId: 'same-file', messageId, fileSize: 7, fileType: 5 }, target)
        assert.equal(result.minioFilePath, 'uploaded/file')
    }
    assert.notEqual(uploaded[0][0], uploaded[1][0])
    assert.equal(uploaded[1][1], 'same-file')
    assert.deepEqual(events.map(([channel, value]) => [channel, value.messageId, value.status]), [
        ['upload-loadStatus', '1', 1], ['upload-loadStatus', '2', 1]
    ])
})

test('resuming a paused message renews its ticket and keeps the partial worker', async () => {
    const source = (await fs.readFile(path.join(__dirname, '../src/main/File/fileUpload.js'), 'utf8'))
        .replace(/^import[^\n]*\n/gm, '').replace(/export\s*\{[\s\S]*?\}\s*$/, '')
    const tickets = []
    const workerCalls = []
    class Queue {
        pause() {}
        resume() {}
    }
    const { uploadFile, stopUpload } = vm.runInNewContext(source + '\n({ uploadFile, stopUpload })', {
        refs: {}, createHash, MessageQueue: Queue, CHUNK_SIZE: 5,
        verifyFileUpload: async key => {
            tickets.push(key)
            return { code: 1, data: { verify: 'ticket-' + tickets.length, minioFilePath: 'partial/file' } }
        },
        checkUploaded: async () => ({ code: 1, data: [0] }),
        createWorkerProcess: (_path, _size, _key, uploaded) => {
            workerCalls.push(...uploaded)
            return { pause: () => workerCalls.push('pause'), resume: () => workerCalls.push('resume') }
        }
    })
    const file = { fileId: 'same-file', messageId: '10', fileSize: 9, fileType: 5 }
    const first = await uploadFile(file)
    stopUpload(file)
    const resumed = await uploadFile(file)
    assert.equal(first, resumed)
    assert.equal(tickets.length, 2)
    assert.equal(tickets[0], tickets[1])
    assert.deepEqual(workerCalls, [0, 'pause', 'resume'])
})

test('a timed-out chunk is checked before resending and is skipped when already recorded', async () => {
    const requester = (await fs.readFile(path.join(__dirname, '../src/main/Util/request.js'), 'utf8'))
        .replace(/^import[^\n]*\n/gm, '').replace(/^export default server\s*$/m, '')
    const apiSource = (await fs.readFile(path.join(__dirname, '../src/main/API/message.js'), 'utf8'))
        .replace(/^import[^\n]*\n/gm, '').replace(/^export /gm, '')
    for (const alreadySaved of [true, false]) {
        const calls = []
        let attempts = 0
        const axiosFactory = { create: options => axios.create({ ...options, adapter: async config => {
            calls.push(config.url)
            if (config.url === '/message/checkUploaded') {
                assert.deepEqual(Object.entries(config.params), [['fileId', 'transfer'], ['verify', 'ticket']])
                return { config, data: { code: 1, data: alreadySaved ? [4] : [] }, status: 200, headers: {} }
            }
            if (++attempts === 1) throw Object.assign(new Error('timeout'), { config, response: { status: 504 } })
            return { config, data: { code: 1 }, status: 200, headers: {} }
        } }) }
        const request = vm.runInNewContext(requester + '\n;server', {
            axios: axiosFactory, is: {}, getBackendUrl: () => 'http://fixture.invalid',
            accountSession: { getRefreshToken: () => '' }, setTimeout: run => setImmediate(run)
        })
        const { uploadFileChunk } = vm.runInNewContext(apiSource + '\n;({ uploadFileChunk })', { request })
        const form = new FormData()
        form.set('fileId', 'transfer')
        form.set('verify', 'ticket')
        form.set('chunkIndex', '4')
        assert.equal((await uploadFileChunk(form)).code, 1)
        assert.deepEqual(calls, [
            '/message/uploadChunk', '/message/checkUploaded',
            ...(alreadySaved ? [] : ['/message/uploadChunk'])
        ])
    }
})

test('retrying a failed file keeps the upload ID and skips confirmed chunks', async () => {
    const source = (await fs.readFile(path.join(__dirname, '../src/main/File/fileUpload.js'), 'utf8'))
        .replace(/^import[^\n]*\n/gm, '').replace(/export\s*\{[\s\S]*?\}\s*$/, '')
    const fileName = 'large.bin'
    const stat = { isFile: () => true, size: 9, mtimeMs: 25, ino: 1 }
    const fileId = createHash('md5').update('100_large.bin_9_25_1').digest('hex')
    const tickets = []
    const chunks = []
    const sends = []
    class Queue {
        size = 0
        running = 0
        enqueue(run) { return run() }
    }
    const { uploadFile } = vm.runInNewContext(source + '\n;({ uploadFile })', {
        refs: {}, createHash, CHUNK_SIZE: 5, Blob, AbortController, FormData, MessageQueue: Queue,
        getFileName: () => fileName, fs: { stat: async () => stat }, store: { get: () => '100' },
        verifyFileUpload: async (key, params) => {
            tickets.push([key, params?.resumeMessageId])
            return { code: 1, data: { verify: 'ticket', minioFilePath: 'partial/file' } }
        },
        checkUploaded: async () => ({ code: 1, data: tickets.length === 1 ? [] : [0] }),
        createWorkerProcess: (_path, _size, key, uploaded, onChunk, onComplete) => {
            chunks.push([...uploaded])
            setImmediate(() => onChunk({
                task: { fileId: key, currentFileIndex: 1, chunkHash: 'hash', blob: new Blob(['file']) },
                updateStatus: () => onComplete(2)
            }))
            return { stop() {} }
        },
        uploadFileChunk: async form => {
            if (tickets.length === 1) throw new Error('timeout')
            sends.push(form.get('chunkIndex'))
            return { code: 1 }
        },
        mergeFile: async () => ({ code: 1 }),
        console: { log() {}, error() {} }
    })
    const file = { fileId, fileName, messageId: '42', fileSize: stat.size, fileType: 5, localPath: '/test/large.bin' }
    const attempt = async file => {
        let done
        const complete = new Promise(resolve => { done = resolve })
        await uploadFile(file, { isDestroyed: () => false, send: (name, data) => {
            if (name === 'upload-loadStatus') done(data.status)
        } })
        return complete
    }
    assert.equal(await attempt(file), 2)
    assert.equal(await attempt({ ...file, resume: true }), 1)
    assert.equal(tickets[0][0], tickets[1][0])
    assert.equal(tickets[1][1], file.messageId)
    assert.deepEqual(chunks, [[], [0]])
    assert.deepEqual(sends, ['1'])
    stat.mtimeMs++
    await assert.rejects(uploadFile({ ...file, resume: true }), /原文件已移动或修改/)
})
