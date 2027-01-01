import { BrowserWindow, session } from 'electron'
import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { promisify } from 'node:util'
import { randomUUID } from 'node:crypto'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { trackTempDir, untrackTempDir } from './process'
import type { Target } from './worktree'
import { runningDevices, webViewport } from './preview-targets'

const exec = promisify(execFile)

function resolveAdb() {
  const candidates = [
    process.env.ANDROID_HOME && join(process.env.ANDROID_HOME, 'platform-tools/adb'),
    process.env.ANDROID_SDK_ROOT && join(process.env.ANDROID_SDK_ROOT, 'platform-tools/adb'),
    join(homedir(), 'Library/Android/sdk/platform-tools/adb'),
    '/opt/homebrew/bin/adb',
    '/usr/local/bin/adb',
  ].filter((p): p is string => !!p)
  const binary = candidates.find((p) => existsSync(p))
  if (!binary) throw Error('Install Android SDK Platform-Tools, then refresh emulators.')
  return binary
}

export async function previewDevices(target: Target) {
  if (target === 'Web') return []
  const ios = target === 'iOS'
  const binary = ios ? '/usr/bin/xcrun' : resolveAdb()
  try {
    const { stdout } = await exec(
      binary,
      ios ? ['simctl', 'list', 'devices', 'booted', '--json'] : ['devices', '-l'],
      { timeout: 8000 },
    )
    return runningDevices(target, stdout)
  } catch {
    throw Error(
      ios
        ? 'Could not list simulators. Check your Xcode installation and refresh.'
        : 'Could not list emulators. Check Android Studio and refresh.',
    )
  }
}

export async function openSimulator() {
  await exec('/usr/bin/open', ['-b', 'com.apple.iphonesimulator'], { timeout: 10000 }).catch(() => {
    throw Error('Could not open Simulator. Install Xcode and open Simulator from its Developer Tools menu.')
  })
}

async function deviceCapture(target: Target, id: string) {
  const devices = await previewDevices(target)
  if (!devices.some((item) => item.id === id))
    throw Error('This device is no longer running. Refresh the list and choose a device.')
  if (target === 'Android')
    return (
      await exec(resolveAdb(), ['-s', id, 'exec-out', 'screencap', '-p'], {
        encoding: 'buffer',
        timeout: 15000,
        maxBuffer: 16000000,
      }).catch(() => {
        throw Error('Could not capture this emulator. Unlock it and try again.')
      })
    ).stdout
  // Some Xcode versions treat "-" as a literal filename.
  const dir = await mkdtemp(join(tmpdir(), 'sorolla-ios-'))
  trackTempDir(dir)
  try {
    const file = join(dir, 'screen.png')
    await exec('/usr/bin/xcrun', ['simctl', 'io', id, 'screenshot', '--type=png', file], { timeout: 15000 })
    return await readFile(file)
  } catch {
    throw Error('Could not capture this simulator. Wait for it to finish starting and try again.')
  } finally {
    untrackTempDir(dir)
    await rm(dir, { recursive: true, force: true })
  }
}

export async function capture(target: Target, address: string) {
  if (target !== 'Web') {
    const data = await deviceCapture(target, address)
    if (
      data.length < 24 ||
      data.length > 16_000_000 ||
      data.readUInt32BE(0) !== 0x89504e47 ||
      data.readUInt32BE(4) !== 0x0d0a1a0a
    )
      throw Error('The device did not return a usable screenshot. Try capturing again.')
    return 'data:image/png;base64,' + data.toString('base64')
  }
  const { url, width, height } = webViewport(address)
  const origin = new URL(url).origin
  const isolated = session.fromPartition('preview-' + randomUUID())
  isolated.setPermissionRequestHandler((_w, _p, reply) => reply(false))
  isolated.setPermissionCheckHandler(() => false)
  isolated.on('will-download', (event) => event.preventDefault())
  isolated.webRequest.onBeforeRequest((request, reply) => {
    let targetOrigin = ''
    try {
      targetOrigin = new URL(request.url).origin
    } catch {}
    reply({ cancel: request.resourceType === 'mainFrame' && targetOrigin !== origin })
  })
  const win = new BrowserWindow({
    show: false,
    width,
    height,
    useContentSize: true,
    enableLargerThanScreen: true,
    webPreferences: {
      session: isolated,
      sandbox: true,
      nodeIntegration: false,
      contextIsolation: true,
      backgroundThrottling: false,
    },
  })
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  let timedOut = false
  const timer = setTimeout(() => {
    timedOut = true
    if (!win.isDestroyed()) win.destroy()
  }, 20000)
  try {
    await win.loadURL(url)
    await new Promise((resolve) => setTimeout(resolve, 1000))
    if (timedOut || win.isDestroyed())
      throw Error('Preview capture timed out. Check that the local server is responding.')
    const image = (await win.webContents.capturePage()).resize({ width })
    if (image.isEmpty()) throw Error()
    return image.toDataURL()
  } catch {
    if (timedOut) throw Error('Preview capture timed out. Check that the local server is responding.')
    throw Error(
      'Could not capture this page. Start the worktree’s development server and check its address.',
    )
  } finally {
    clearTimeout(timer)
    if (!win.isDestroyed()) win.destroy()
    void isolated.clearStorageData().catch(() => {})
  }
}
