const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')

test('Aeon 改名保留旧数据、新安装使用新名称，并尊重自定义数据目录', async () => {
    const { transformWithEsbuild } = await import('vite')
    const code = (await transformWithEsbuild(fs.readFileSync(path.join(__dirname, '../src/main/shared.js'), 'utf8'), 'shared.js', { format: 'cjs' })).code
    const appData = path.join('fixture', 'Roaming')
    for (const [folder, existing, expected] of [
        ['Aeon', ['zzz-im-web', 'Lumina'], 'zzz-im-web'],
        ['Aeon', ['Lumina'], 'Lumina'],
        ['Aeon', ['lumina-agent'], 'lumina-agent'],
        ['Aeon', [], 'Aeon'],
        ['lumina-agent', [], 'Aeon'],
        ['isolated-test', ['zzz-im-web'], 'isolated-test']
    ]) {
        let dataPath = path.join(appData, folder), name, storeOptions
        const app = { getPath: key => key === 'appData' ? appData : dataPath, setPath: (_key, value) => { dataPath = value }, setName: value => { name = value } }
        const module = { exports: {} }
        vm.runInNewContext(code, { module, exports: module.exports, process: { platform: 'win32' }, require: dependency => ({ electron: { app }, path, 'node:fs': { existsSync: candidate => existing.includes(path.basename(candidate)), mkdirSync: () => {} }, 'electron-store': class { constructor(options) { storeOptions = options } } })[dependency] })
        assert.equal(name, 'Aeon')
        assert.equal(dataPath, path.join(appData, expected))
        assert.equal(storeOptions.cwd, path.join(appData, expected, 'store'))
    }
})
