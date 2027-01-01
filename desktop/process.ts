import type { ChildProcess } from 'node:child_process'
import { rmSync, chmodSync, readdirSync } from 'node:fs'
import { readdir, rm, stat } from 'node:fs/promises'
import * as os from 'node:os'
import { join } from 'node:path'

const tempRoot = () => (typeof os.tmpdir === 'function' ? os.tmpdir() : process.env.TMPDIR || '/tmp')

const activeProcesses = new Set<ChildProcess>()
const activeTempDirs = new Set<string>()

const TEMP_PREFIXES = [
  'sorolla-turn-',
  'sorolla-vibe-',
  'sorolla-opencode-',
  'sorolla-copilot-',
  'sorolla-quota-',
  'sorolla-login-',
  'sorolla-session-',
  'sorolla-mcp-',
  'sorolla-ios-',
  'sorolla-motion-',
  'sorolla-video-',
  'sorolla-import-',
]

export function registerProcess(child: ChildProcess): () => void {
  activeProcesses.add(child)
  const cleanup = () => {
    activeProcesses.delete(child)
  }
  child.once('close', cleanup)
  child.once('exit', cleanup)
  child.once('error', cleanup)
  return cleanup
}

function killGroup(child: ChildProcess, signal: NodeJS.Signals) {
  if (child.exitCode !== null || child.signalCode !== null) return
  if (child.pid) {
    try {
      process.kill(-child.pid, signal)
      return
    } catch {
      // Process may not be a group leader or already exited; fall through to direct kill.
    }
  }
  try {
    child.kill(signal)
  } catch {}
}

/** Gracefully stop a detached process group with SIGTERM, escalating to SIGKILL after graceMs. */
export function terminateProcessGroup(child: ChildProcess, graceMs = 1500): void {
  if (child.exitCode !== null || child.signalCode !== null) return
  try {
    child.stdin?.end()
  } catch {}
  if (graceMs <= 0) {
    killGroup(child, 'SIGKILL')
    return
  }
  killGroup(child, 'SIGTERM')
  const timer = setTimeout(() => killGroup(child, 'SIGKILL'), graceMs)
  timer.unref()
  const clear = () => clearTimeout(timer)
  child.once('exit', clear)
  child.once('close', clear)
}

/** Immediately kill every tracked subprocess group (used during app shutdown). */
export function reapAllProcesses(): void {
  for (const child of activeProcesses) {
    killGroup(child, 'SIGKILL')
  }
  activeProcesses.clear()
}

export function trackTempDir(dir: string): void {
  activeTempDirs.add(dir)
}

export function untrackTempDir(dir: string): void {
  activeTempDirs.delete(dir)
}

/** Synchronously remove all tracked temporary directories on app exit. */
export function cleanupTrackedTempDirs(): void {
  for (const dir of activeTempDirs) {
    try {
      if (dir.includes('/sorolla-vibe-')) prepareVibeCleanup(dir)
      rmSync(dir, { recursive: true, force: true })
    } catch {}
  }
  activeTempDirs.clear()
}

/** Sweep orphaned Sorolla temp directories left behind by prior crashes. */
export async function sweepStaleTempDirs(maxAgeMs = 2 * 60 * 60 * 1000): Promise<void> {
  const root = tempRoot()
  const cutoff = Date.now() - maxAgeMs
  let entries: string[]
  try {
    entries = await readdir(root)
  } catch {
    return
  }
  for (const name of entries) {
    if (!TEMP_PREFIXES.some((prefix) => name.startsWith(prefix))) continue
    const full = join(root, name)
    if (activeTempDirs.has(full)) continue
    try {
      const info = await stat(full)
      if (info.isDirectory() && info.mtimeMs < cutoff) {
        await rm(full, { recursive: true, force: true })
      }
    } catch {}
  }
}

// Vibe unpacks built-in skills into read-only directories, even for
// headless requests. Restore owner access without following symlinks.
export function prepareVibeCleanup(dir: string) {
  for (const entry of readdirSync(dir, { recursive: true, withFileTypes: true }))
    if (entry.isDirectory()) chmodSync(join(entry.parentPath, entry.name), 0o700)
}
