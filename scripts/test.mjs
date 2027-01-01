import { readdirSync } from 'node:fs'
import { execFileSync } from 'node:child_process'

// Keep the default path safe on a shared desktop. A new suite is opt-in here
// because opening even a hidden Electron window can activate its Dock app.
const nodeTests = [
  'account-profiles',
  'analytics',
  'chat-edits',
  'claude-export',
  'codex-stream',
  'copilot',
  'device-layout',
  'direct-api',
  'documentation',
  'eleven-media',
  'fig-kiwi',
  'film-plan',
  'film-timing',
  'handoff-prompt',
  'image-generation',
  'implementation',
  'implementation-preview',
  'library',
  'library-save',
  'library-performance',
  'login',
  'mcp',
  'opencode',
  'providers',
  'support',
  'project-files',
  'quota',
  'recommend',
  'session-title',
  'stability',
  'system-assistant',
  'tokens',
  'tools',
  'v1-readiness',
  'vibe',
  'video-output',
  'video-timeline-model',
].map((name) => 'tests/' + name + '.test.mjs')

// These suites use the real renderer through the offline headless Chrome fixture.
const studio = [
  'canvas-editing',
  'canvas-notes',
  'chat-names',
  'chat-performance',
  'coding-queue',
  'coding-setup',
  'composer-flow',
  'design-chat',
  'design-menu',
  'favorites',
  'guides',
  'layer-gestures',
  'library-updates',
  'limits',
  'navigation-performance',
  'queue-order',
  'related-chats',
  'studio-polish',
  'subagents',
  'system-library',
  'system-queue',
  'unslop',
  'worktree-diff',
].map((name) => 'tests/' + name + '.test.mjs')

// Also covered by the import, recovery and offline groups, which mix native
// and browser tests. Only include their browser-only files on a shared desktop.
const browserOnly = [
  'chat-preview',
  'design-files',
  'figma-import',
  'figma-native',
  'project-context',
  'visual-import',
].map((name) => 'tests/' + name + '.test.mjs')

function run(files) {
  execFileSync(process.execPath, ['--test', '--test-concurrency=1', ...files], { stdio: 'inherit' })
}

if (process.argv[2] === '--desktop') {
  // Native fullscreen needs its own macOS Space. Keep all other launches
  // outside that session so its exact window restoration can be checked.
  const presentation = 'tests/present.test.mjs'
  const files = readdirSync('tests')
    .filter((f) => f.endsWith('.test.mjs'))
    .map((f) => 'tests/' + f)
  run([presentation])
  run(files.filter((file) => file !== presentation))
} else if (process.argv[2] === '--studio') {
  run(studio)
} else if (process.argv[2] === '--headless') {
  run([...nodeTests, ...studio, ...browserOnly])
} else {
  console.log('Running the Node-only subset. The full Electron suite requires npm run test:desktop.')
  run(nodeTests)
}
