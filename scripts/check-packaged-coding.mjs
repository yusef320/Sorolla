import { execFileSync } from 'node:child_process'
import { once } from 'node:events'
import { createServer } from 'node:http'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'

// The production app, preload and Git operations run normally. Substitute
// only the agent executable and the system folder picker in a disposable HOME.
export function codingFixture(profile) {
  const agent = join(profile, 'fixture-codex')
  writeFileSync(
    agent,
    `#!/bin/sh
set -eu
[ "$1" != --version ] || { echo codex-cli 1.0.0; exit 0; }
[ "$1" != login ] || { echo "Logged in using ChatGPT"; exit 0; }
[ "$1" = exec ] || exit 1
cat >/dev/null
test -f 1-web/site.txt && test -f 2-mobile/site.txt
i=0
while [ ! -f "$0.ready" ]; do
  i=$((i + 1))
  [ "$i" -lt 200 ] || exit 1
  sleep 0.1
done
echo turn >> "$0.runs"
echo changed >> 1-web/site.txt
echo changed >> 2-mobile/site.txt
for ref in sorolla-design-*; do
  test -s "$ref/index.html"
  echo '{"sessionTitle":"Shared marina navigation","targets":["Web","iOS"],"screenshotTargets":["Web"]}' > "$ref/review.json"
  echo iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII= | /usr/bin/base64 -D > "$ref/preview.png"
done
echo '{"type":"item.completed","item":{"type":"agent_message","text":"Updated both projects."}}'
`,
    { mode: 0o700 },
  )
  return agent
}

export async function checkPackagedCoding(app, page, profile) {
  const paths = ['web', 'mobile'].map((name) => {
    const folder = join(profile, name)
    mkdirSync(folder)
    const git = (...args) =>
      execFileSync('/usr/bin/git', args, {
        cwd: folder,
        env: { HOME: profile, PATH: '/usr/bin:/bin', GIT_CONFIG_NOSYSTEM: '1' },
      })
    git('init', '-q', '-b', 'main')
    writeFileSync(join(folder, 'site.txt'), 'Initial\n')
    git('add', 'site.txt')
    git('-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', 'commit', '-qm', 'Initial')
    return folder
  })
  await app.evaluate(({ dialog }, paths) => {
    const original = dialog.showOpenDialog
    dialog.showOpenDialog = async () => {
      const next = paths.shift()
      if (!paths.length) dialog.showOpenDialog = original
      return { canceled: false, filePaths: [next] }
    }
  }, paths)
  const click = (name) => page.getByTitle(name, { exact: true }).first().click()
  await page.getByRole('button', { name: 'Implement in project', exact: true }).click()
  await click('Choose project folder')
  await click('Add repository')
  await page.locator('.coding-project').nth(1).waitFor()
  await click('Only this frame')
  await click('Run agent')
  // Hold the first agent turn until two more instructions are visibly queued.
  const box = page.getByLabel('Follow up with agent', { exact: true })
  const queue = page.getByLabel('Message queue')
  const instructions = ['Adjust the web header', 'Match the mobile header']
  for (const text of instructions) {
    await box.fill(text)
    await box.press('Enter')
    await queue.getByText(text, { exact: true }).waitFor()
  }
  await box.fill('Keep this as a draft')
  writeFileSync(join(profile, 'fixture-codex.ready'), '')
  await page.locator('.cp-user').getByText(instructions[1], { exact: true }).waitFor({ timeout: 20000 })
  await page.getByTitle('Stop agent', { exact: true }).waitFor({ state: 'hidden' })
  assert.deepEqual((await page.locator('.cp-user').allTextContents()).slice(-2), instructions)
  assert.equal(await box.inputValue(), 'Keep this as a draft')
  assert.equal(readFileSync(join(profile, 'fixture-codex.runs'), 'utf8'), 'turn\n'.repeat(3))
  console.log('Verified two ordered follow-ups and a preserved draft in the packaged coding chat.')
  await page.getByTitle('Agent · Web', { exact: true }).waitFor({ timeout: 20000 })
  await page.getByTitle('Review mobile', { exact: true }).click()
  await page.locator('.coding-repos [aria-pressed=true]').getByText('mobile').waitFor()
  // Verify a real hidden Electron capture on loopback, without opening a
  // browser, changing the user's accounts or connecting to a provider.
  const server = createServer((_, response) => {
    response.writeHead(200, { 'Content-Type': 'text/html' })
    response.end('<!doctype html><body style="margin:0;background:#12675d"><h1>Marina</h1></body>')
  })
  server.listen(0, '127.0.0.1')
  try {
    await once(server, 'listening')
    await page.getByLabel('Development URL').fill('http://127.0.0.1:' + server.address().port)
    await page.getByLabel('Capture size').selectOption('Phone')
    await click('Capture screenshot')
    await page.getByTitle('Manual · Web', { exact: true }).getByText('390 × 844').waitFor()
    assert.equal(await page.locator('.impl-thumbnails button').count(), 2)
    const pixel = await page.locator('.impl-shot img').evaluate((image) => {
      const context = document.createElement('canvas').getContext('2d')
      context.drawImage(image, 0, 0)
      return Array.from(context.getImageData(1, 1, 1, 1).data)
    })
    // Display color management can round individual channels on readback.
    assert.equal(pixel[3], 255)
    assert.ok(
      [18, 103, 93].every((channel, i) => Math.abs(pixel[i] - channel) <= 4),
      'Expected the server background, got ' + pixel,
    )
  } finally {
    server.close()
    server.closeAllConnections()
  }
  console.log('Verified two native Git worktrees, agent gallery and a real localhost phone capture.')
}
