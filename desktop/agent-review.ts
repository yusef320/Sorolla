import { constants } from 'node:fs'
import { open, realpath } from 'node:fs/promises'
import { join } from 'node:path'
import { suggestedTitle } from '../src/session-title'
import { png } from './image-generation'
import { webViewport } from './preview-targets'
import type { Draft } from './draft-request'
import type { Review, Target } from './worktree'

const capture = {
  Web: 'Start or reuse this checkout’s local server on loopback. Return its verified URL. Use browser automation to capture the requested viewport, or desktop and mobile views when no size was specified.',
  iOS: 'Build and launch this checkout in iOS Simulator. Capture only that app with xcrun simctl io <simulator-UDID> screenshot using the simulator you launched it on.',
  Android:
    'Build and launch this checkout on an Android emulator. Capture only that app with adb -s <emulator-serial> exec-out screencap -p using the emulator you launched it on. Never target a physical device.',
}
const isTarget = (value: unknown): value is Target =>
  typeof value === 'string' && Object.hasOwn(capture, value)
export function requestedPreviews(prompt: string): Target[] {
  const single = /^Run an? (Web|iOS|Android) preview\b/.exec(prompt)
  if (single) return [single[1] as Target]
  const multiple =
    /^Run the suggested previews for ((?:Web|iOS|Android)(?: and (?:Web|iOS|Android)){1,2})\b/.exec(prompt)
  return multiple ? [...new Set(multiple[1].split(' and ') as Target[])] : []
}

export function previewInstructions(dir: string, requested: Target[]) {
  const automatic = !requested.length
  return [
    automatic
      ? 'Inspect the projects, build settings and latest user request to choose every relevant preview target. A web and native app project should include both. Prioritize explicit requests over previous targets. Do not invent a UI for a backend-only project.'
      : 'Target: ' + requested.join(' and ') + '. Prioritize these previews over any earlier request.',
    'Reuse installed dependencies when possible. If needed, install project dependencies in the checkout using its package manager and lockfile, without changing the lockfile. If a command is blocked by policy, report the blocker instead of retrying it or waiting for interactive approval.',
    'For each relevant target, run the actual implementation and capture it. ' +
      (automatic ? Object.keys(capture).filter(isTarget) : requested)
        .map((target) => target + ': ' + capture[target])
        .join(' '),
    'Save up to four real screenshots as ' +
      dir +
      '/preview.png, then preview-2.png, preview-3.png and preview-4.png in the same folder. Capture one per target before extra views. Never screenshot the references as results or target a physical device. If blocked, explain why and how to retry.',
    'Include "targets" in review.json as an ordered array of applicable names ("Web", "iOS", "Android"), and "screenshotTargets" in PNG file order using those same names. Only for a running local Web preview include "previewUrl" with its verified loopback HTTP or HTTPS address and no credentials, query or fragment.',
  ].join('\n')
}

// Reject linked files and bound the read itself, including if a file grows after stat.
async function readOutput(ref: string, name: string, limit: number) {
  try {
    if ((await realpath(ref)) !== ref) return
    const file = await open(
      join(ref, name),
      constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
    )
    try {
      const stat = await file.stat()
      if (!stat.isFile() || stat.nlink !== 1 || !stat.size || stat.size > limit) return
      const data = Buffer.alloc(stat.size + 1)
      const { bytesRead } = await file.read(data)
      if (bytesRead === stat.size) return data.subarray(0, bytesRead)
    } finally {
      await file.close()
    }
  } catch {
    // All sidecar files are optional. A missing preview cannot invalidate a patch.
    return
  }
}

function suggestedText(value: unknown, limit: number, multiline = false) {
  if (typeof value !== 'string' || value.length > limit) return
  const clean = value.replace(/\r\n/g, '\n')
  if (
    /[\p{Cc}\u2028\u2029\u202a-\u202e\u2066-\u2069]/u.test(multiline ? clean.replaceAll('\n', '') : clean)
  )
    return
  // GitLab interprets slash commands in a submitted description as actions.
  if (/^\s*\/[a-z]\w*(?:\s|$)/im.test(clean)) return
  return clean.trim() || undefined
}
function draft(value: unknown): Draft | undefined {
  if (!value || typeof value !== 'object') return
  const title = suggestedText('title' in value && value.title, 80)
  const body = suggestedText('body' in value && value.body, 2000, true)
  if (title && body) return { title, body }
}
function localAddress(value: unknown) {
  const address = suggestedText(value, 1024)
  if (!address || !/^https?:\/\//.test(address) || /[?#]/.test(address)) return
  try {
    return webViewport(address).url
  } catch {
    return
  }
}
async function metadata(ref: string) {
  const data = await readOutput(ref, 'review.json', 65536)
  if (data) {
    try {
      const input = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(data))
      if (input && typeof input === 'object' && !Array.isArray(input)) return input
    } catch {}
  }
  return {}
}

// The requested repository list is authoritative. Agent output cannot select
// destinations, start a command or approve publication.
export async function readReview(
  ref: string,
  directories: string[],
  requested: Target[],
  fallback: Target,
) {
  const data = await metadata(ref)
  const sessionTitle = suggestedTitle(suggestedText(data.sessionTitle, 80))
  const drafts =
    directories.length === 1 ? [draft(data)] : directories.map((dir) => draft(data.repositories?.[dir]))
  const detected: Target[] = Array.isArray(data.targets) ? data.targets.filter(isTarget) : []
  const labels = Array.isArray(data.screenshotTargets) ? data.screenshotTargets : []
  const shots: { image: string; source: Target }[] = []
  for (const [i, name] of ['preview.png', 'preview-2.png', 'preview-3.png', 'preview-4.png'].entries()) {
    const bytes = await readOutput(ref, name, 10_000_000)
    if (!bytes || !png(bytes)) continue
    const source = isTarget(labels[i])
      ? labels[i]
      : (requested[i] ?? detected[i] ?? requested[0] ?? detected[0] ?? fallback)
    shots.push({ image: 'data:image/png;base64,' + bytes.toString('base64'), source })
  }
  const targets = [...new Set([...requested, ...detected, ...shots.map((s) => s.source)])]
  const target = targets[0] ?? fallback
  if (requested.length) shots.sort((a, b) => Number(b.source === target) - Number(a.source === target))
  return {
    sessionTitle,
    drafts,
    target,
    targets: targets.length ? targets : [target],
    images: shots.map((s) => s.image),
    imageSources: shots.map<string>((s) => s.source),
    previewUrl: targets.includes('Web') ? localAddress(data.previewUrl) : undefined,
  }
}

// A preview run can target just one platform in a combined project. Preserve
// other captures only when every checkout still has the same reviewed tree.
export function keepOtherPreviews(
  result: Awaited<ReturnType<typeof readReview>>,
  prior: Pick<Review, 'images' | 'imageSources' | 'previewUrl' | 'targets' | 'target'>,
  requested: Target[],
) {
  result.targets = [...new Set([...result.targets, ...(prior.targets ?? [prior.target])])]
  const replaced = new Set([...requested, ...result.imageSources])
  for (const [i, image] of prior.images.entries()) {
    if (result.images.length === 4) break
    const source = prior.imageSources?.[i] ?? prior.target
    const platform = source.replace(/^Manual · /, '')
    if (replaced.has(platform)) continue
    result.images.push(image)
    result.imageSources.push(source)
    if (platform === 'Web') result.previewUrl ??= prior.previewUrl
  }
}
