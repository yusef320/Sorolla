import { linkSync, lstatSync, renameSync } from 'node:fs'
import { join } from 'node:path'
import { homedir } from 'node:os'
import { profileEnv } from './account-profiles'

export const vibeHome = () => profileEnv('Vibe').VIBE_HOME || join(homedir(), '.vibe')

// Vibe 3.2.9 refuses symlinked OIDC credentials and atomically replaces
// oidc_tokens.json on refresh. Give the otherwise empty home a private link
// to this account's store, never an exported token or the Mac's Keychain.
const token = 'oidc_tokens.json'
const staged = new Map<string, { file: string; inode: number }>()

export function hasVibeSession(home: string) {
  const stat = lstatSync(join(home, token), { throwIfNoEntry: false })
  return !!stat?.isFile() && stat.size > 0
}

export function stageVibeSession(dir: string, home: string) {
  if (!hasVibeSession(home)) return
  const file = join(home, token)
  const mechanism = join(home, 'auth_mechanism.json')
  try {
    if (lstatSync(mechanism, { throwIfNoEntry: false })?.isFile())
      linkSync(mechanism, join(dir, 'auth_mechanism.json'))
    linkSync(file, join(dir, token))
    staged.set(dir, { file, inode: lstatSync(join(dir, token)).ino })
  } catch {
    throw Error('Could not open this Vibe account in a private folder. Reconnect in Settings → Models.')
  }
}

export function finishVibeSession(dir: string) {
  const entry = staged.get(dir)
  if (!entry) return
  staged.delete(dir)
  const path = join(dir, token)
  try {
    const next = lstatSync(path, { throwIfNoEntry: false })
    if (!next?.isFile() || next.ino === entry.inode || next.nlink !== 1 || next.mode & 0o077) return
    // A concurrent refresh, new login or sign-out wins over a stale turn.
    if (lstatSync(entry.file, { throwIfNoEntry: false })?.ino === entry.inode) renameSync(path, entry.file)
  } catch {
    // Cleanup must still remove the temporary home if the account disappeared.
  }
}
