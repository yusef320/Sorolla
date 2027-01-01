import type { Target } from './worktree'

export type PreviewDevice = { id: string; name: string }

export function runningDevices(target: Target, output: string): PreviewDevice[] {
  const available: PreviewDevice[] = []
  if (target === 'iOS') {
    const devices = JSON.parse(output)?.devices
    if (!devices || typeof devices !== 'object') throw Error('Could not read the Simulator device list.')
    for (const [key, list] of Object.entries(devices)) {
      const version = /^com\.apple\.CoreSimulator\.SimRuntime\.iOS-([\d-]+)$/.exec(key)?.[1]
      if (!version || !Array.isArray(list)) continue
      for (const item of list) {
        if (
          item?.state !== 'Booted' ||
          item.isAvailable === false ||
          typeof item.name !== 'string' ||
          !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(item.udid)
        )
          continue
        available.push({ id: item.udid, name: item.name + ' · iOS ' + version.replaceAll('-', '.') })
      }
    }
  } else if (target === 'Android') {
    // Limit captures to local emulators. Never select a connected handset.
    for (const row of output.split(/\r?\n/)) {
      const id = /^(emulator-\d+)\s+device(?:\s|$)/.exec(row)?.[1]
      if (!id) continue
      const model = /\smodel:([\w.-]+)/.exec(row)?.[1]?.replaceAll('_', ' ')
      available.push({ id, name: (model || 'Android') + ' · ' + id })
    }
  }
  return available
}

export function webViewport(address: string) {
  const invalid = 'Enter a local HTTP or HTTPS address such as http://localhost:5173.'
  let url: URL
  let width = 1440,
    height = 960
  try {
    const input = address.startsWith('{') ? JSON.parse(address) : { url: address, width, height }
    if (
      typeof input.url !== 'string' ||
      !/^https?:\/\/(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?(?:[/?#]|$)/i.test(input.url)
    )
      throw Error(invalid)
    url = new URL(input.url)
    width = input.width
    height = input.height
  } catch {
    throw Error(invalid)
  }
  if (
    !['http:', 'https:'].includes(url.protocol) ||
    !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) ||
    url.username ||
    url.password
  )
    throw Error(invalid)
  if (
    ![width, height].every((n) => Number.isInteger(n) && n >= 100 && n <= 2560) ||
    width * height > 4_000_000
  )
    throw Error('Choose a smaller preview size.')
  return { url: url.href, width, height }
}
