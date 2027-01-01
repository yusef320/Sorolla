import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, writeFileSync } from 'node:fs'
import { build } from 'esbuild'

// The test bundle replaces all native boundaries, including the process launcher.
const { outputFiles } = await build({
  stdin: {
    contents: `export * from './desktop/preview-targets'
    export * from './desktop/implementation-preview'
    export {fixtures} from 'node:child_process'`,
    resolveDir: process.cwd(),
  },
  platform: 'node',
  bundle: true,
  format: 'esm',
  write: false,
  plugins: [
    {
      name: 'fixture-devices',
      setup(b) {
        const mocks = {
          'node:child_process': `export const fixtures={calls:[]}
        export function execFile(file,args,options,done) {
          fixtures.calls.push([file,...args])
          try {done(null,{stdout:fixtures.read(file,args)})} catch(e){done(e)}
        }`,
          'node:fs': 'export const existsSync=()=>true',
          './process': 'export function trackTempDir(){};export function untrackTempDir(){}',
          electron: `import {fixtures} from 'node:child_process'
            export const session = {fromPartition: () => fixtures.session}
            export function BrowserWindow(options) {fixtures.options=options;return fixtures.window}`,
        }
        b.onResolve({ filter: /.*/ }, ({ path }) =>
          Object.hasOwn(mocks, path) ? { path, namespace: 'mock' } : undefined,
        )
        b.onLoad({ filter: /.*/, namespace: 'mock' }, ({ path }) => ({ contents: mocks[path] }))
      },
    },
  ],
})
const { previewDevices, openSimulator, capture, fixtures, webViewport } = await import(
  'data:text/javascript;base64,' + Buffer.from(outputFiles[0].contents).toString('base64')
)
const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
  'base64',
)
const shot = 'data:image/png;base64,' + png.toString('base64')

test('Only booted iOS devices can be captured and the temporary PNG is removed', async () => {
  const udid = '90B87B3F-BE72-4909-A516-65498575A740'
  const phone = { udid, name: 'iPhone 17', state: 'Booted' }
  const devices = {
    'com.apple.CoreSimulator.SimRuntime.iOS-26-1': [
      phone,
      { ...phone, state: 'Shutdown' },
      { ...phone, isAvailable: false },
      { ...phone, udid: 'bad-id' },
    ],
    'com.apple.CoreSimulator.SimRuntime.watchOS-12-0': [phone],
  }
  let path
  fixtures.read = (_, args) => {
    if (args[1] === 'list') return JSON.stringify({ devices })
    path = args.at(-1)
    writeFileSync(path, png)
  }
  assert.deepEqual(await previewDevices('iOS'), [{ id: udid, name: 'iPhone 17 · iOS 26.1' }])
  await assert.rejects(capture('iOS', 'booted'), /no longer running/)
  assert.equal(await capture('iOS', udid), shot)
  assert.deepEqual(fixtures.calls.at(-1), [
    '/usr/bin/xcrun',
    'simctl',
    'io',
    udid,
    'screenshot',
    '--type=png',
    path,
  ])
  assert.equal(existsSync(path), false)
  phone.state = 'Shutdown'
  await assert.rejects(capture('iOS', udid), /no longer running/)
  assert.equal(fixtures.calls.filter((c) => c[2] === 'io').length, 1)
  fixtures.read = () => {}
  await openSimulator()
  assert.deepEqual(fixtures.calls.at(-1), ['/usr/bin/open', '-b', 'com.apple.iphonesimulator'])
  fixtures.read = () => {
    throw Error('Missing Xcode')
  }
  await assert.rejects(openSimulator(), /Install Xcode/)
  await assert.rejects(previewDevices('iOS'), /Check your Xcode/)
})

test('ADB captures only the selected emulator and rejects invalid screenshots', async () => {
  const devices =
    'List of devices attached\nUSB-DEVICE device model:Pixel\nemulator-5546 offline\nemulator-5544 device model:Pixel_9 transport_id:2\n'
  let bytes = png
  fixtures.read = (_, args) => (args[0] === 'devices' ? devices : bytes)
  assert.deepEqual(await previewDevices('Android'), [
    { id: 'emulator-5544', name: 'Pixel 9 · emulator-5544' },
  ])
  await assert.rejects(capture('Android', 'USB-DEVICE'), /no longer running/)
  assert.equal(await capture('Android', 'emulator-5544'), shot)
  assert.deepEqual(fixtures.calls.at(-1).slice(1), ['-s', 'emulator-5544', 'exec-out', 'screencap', '-p'])
  bytes = Buffer.from('invalid')
  await assert.rejects(capture('Android', 'emulator-5544'), /usable screenshot/)
})

test('Web capture accepts bounded loopback viewports only', () => {
  const url = 'http://[::1]:5173/demo'
  assert.deepEqual(webViewport(JSON.stringify({ url, width: 390, height: 844 })), {
    url,
    width: 390,
    height: 844,
  })
  assert.equal(webViewport('http://127.0.0.1').width, 1440)
  assert.equal(webViewport('http://localhost:3000').height, 960)
  assert.equal(webViewport('https://localhost:8443').url, 'https://localhost:8443/')
  for (const external of [
    'https://localhost:442@external.example/',
    'https://@localhost',
    'https://user:password@127.0.0.1',
    'http://127.1',
    'http://localhost\\@example.org',
    'http://2130706433',
    JSON.stringify({ url: ['http://localhost'], width: 390, height: 844 }),
    'http://name@localhost',
    'http://localhost.example.com',
    'file:///tmp',
    'javascript:print()',
    '{bad',
  ]) {
    assert.throws(() => webViewport(external), /local HTTP/)
  }
  for (const width of ['300', 0, 1.5, 2200, 3200])
    assert.throws(() => webViewport(JSON.stringify({ url, width, height: 2000 })), /size/)
})

test('Web screenshot uses an isolated, hidden viewport and blocks redirects off the selected origin', async () => {
  let checkRequest,
    openWindow,
    loaded,
    cleared = false,
    destroyed = false
  fixtures.session = {
    setPermissionRequestHandler() {},
    setPermissionCheckHandler() {},
    on() {},
    webRequest: {
      onBeforeRequest(handler) {
        checkRequest = handler
      },
    },
    async clearStorageData() {
      cleared = true
    },
  }
  fixtures.window = {
    webContents: {
      setWindowOpenHandler(handler) {
        openWindow = handler
      },
      async capturePage() {
        return { resize: ({ width }) => ({ isEmpty: () => width !== 390, toDataURL: () => shot }) }
      },
    },
    async loadURL(url) {
      loaded = url
    },
    isDestroyed: () => destroyed,
    destroy() {
      destroyed = true
    },
  }
  const url = 'https://localhost:3003/'
  assert.equal(await capture('Web', JSON.stringify({ url, width: 390, height: 844 })), shot)
  assert.equal(loaded, url)
  assert.equal(fixtures.options.show, false)
  assert.equal(fixtures.options.height, 844)
  assert.equal(fixtures.options.webPreferences.sandbox, true)
  assert.equal(fixtures.options.webPreferences.nodeIntegration, false)
  assert.equal(openWindow().action, 'deny')
  for (const [next, cancel] of [
    [url + 'gallery', false],
    ['https://localhost:5000/', true],
    ['https://external.example/', true],
  ]) {
    let result
    checkRequest({ url: next, resourceType: 'mainFrame' }, (decision) => {
      result = decision
    })
    assert.deepEqual(result, { cancel })
  }
  assert.ok(cleared && destroyed)
})
