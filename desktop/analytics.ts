import { PostHog } from 'posthog-node'

type Event =
  | 'analytics_enabled'
  | 'app_opened'
  | 'app_active'
  | 'design_added'
  | 'design_exported'
  | 'video_exported'
  | 'provider_connected'
  | 'ai_request_completed'
  | 'implementation_started'

// The renderer can signal a design addition but never supplies event names or properties.
export function analytics(token: string, version: string, channel: string, request = fetch) {
  let client: PostHog | undefined
  let controller: AbortController | undefined
  let distinctId = ''
  let day = ''

  function capture(event: Event, provider?: string) {
    if (!client) return
    void client
      .captureImmediate({
        distinctId,
        event,
        options: { process_person_profile: false },
        properties: { surface: 'desktop', app_version: version, channel, ...(provider && { provider }) },
      })
      .catch(() => {})
  }

  function active() {
    if (!client) return
    const today = new Date().toISOString().slice(0, 10)
    if (day === today) return
    day = today
    capture('app_active')
  }

  function configure(id: string, justEnabled = false) {
    controller?.abort()
    void client?.shutdown().catch(() => {})
    client = undefined
    day = ''
    distinctId = id
    if (!token || !id) return
    controller = new AbortController()
    const { signal } = controller
    try {
      client = new PostHog(token, {
        host: 'https://eu.i.posthog.com',
        disableGeoip: true,
        enableExceptionAutocapture: false,
        fetchRetryCount: 0,
        requestTimeout: 4000,
        fetch: (url, options) =>
          request(url, {
            ...options,
            redirect: 'error',
            signal: options.signal ? AbortSignal.any([signal, options.signal]) : signal,
          }),
      })
      capture(justEnabled ? 'analytics_enabled' : 'app_opened')
      active()
    } catch {
      // Analytics must never prevent an offline launch.
    }
  }

  return { configure, active, capture }
}
