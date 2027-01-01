import { existsSync, readFileSync } from 'node:fs'
import { parseEnv } from 'node:util'

// Only the public ingestion token can enter either bundle. CLI credentials stay in Keychain.
const token =
  process.env.SOROLLA_POSTHOG_TOKEN ??
  (existsSync('.env.local') ? parseEnv(readFileSync('.env.local', 'utf8')).SOROLLA_POSTHOG_TOKEN : '')
export const posthogToken = token && /^phc_[a-zA-Z0-9_]+$/.test(token) ? token : ''
if (!posthogToken && process.env.NODE_ENV !== 'production')
  console.warn('Usage analytics disabled. Set SOROLLA_POSTHOG_TOKEN to enable the app analytics setting.')
