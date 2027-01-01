import test from 'node:test'
import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { execFileSync } from 'node:child_process'
import { join, dirname } from 'node:path'
import { tmpdir } from 'node:os'
import {
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
  readFileSync,
  readdirSync,
  existsSync,
} from 'node:fs'

test('Archived links are rebuilt only from a supported host, repository and resource', async () => {
  const { outputFiles } = await build({
    entryPoints: ['src/git-host.ts'],
    platform: 'node',
    bundle: true,
    format: 'esm',
    write: false,
  })
  const { publicationURL } = await import(
    'data:text/javascript;base64,' + Buffer.from(outputFiles[0].contents).toString('base64')
  )
  const gh = { host: 'GitHub', repo: 'example/demo', requestNumber: '42' }
  const gl = { host: 'GitLab', repo: 'example/group/demo', requestNumber: '17' }
  const branch = 'sorolla/gallery-1234abcd'
  assert.equal(publicationURL(gh), 'https://github.com/example/demo/pull/42')
  assert.equal(publicationURL(gl), 'https://gitlab.com/example/group/demo/-/merge_requests/17')
  assert.equal(publicationURL(gh, branch), 'https://github.com/example/demo/tree/' + branch)
  assert.equal(publicationURL(gl, branch), 'https://gitlab.com/example/group/demo/-/tree/' + branch)
  for (const entry of [
    { ...gh, host: 'github.com@bad.example' },
    { ...gh, repo: '../demo' },
    { ...gh, requestNumber: '1?redirect=x' },
    { ...gl, repo: 'example/-/settings' },
    { ...gl, repo: 'example/path%2Fsecret' },
  ])
    assert.throws(() => publicationURL(entry))
  for (const invalid of ['../other', 'sorolla/../../branch', 'main?redirect=x', 'https://bad.example/'])
    assert.throws(() => publicationURL(gl, invalid))
})

const codexAuth = `[ "$1" != --version ] || { echo codex-cli 1.0.0; exit 0; }
[ "$1 $2" != "login status" ] || { echo "Logged in using ChatGPT"; exit 0; }`

test('Terminal starts one interactive agent with literal instructions and portable HTML', async (t) => {
  const folder = mkdtempSync(join(tmpdir(), "Sorolla's project "))
  const binary = join(folder, 'fake codex')
  const original = process.env.SOROLLA_CODEX
  t.after(() => {
    rmSync(folder, { recursive: true, force: true })
    if (original === undefined) delete process.env.SOROLLA_CODEX
    else process.env.SOROLLA_CODEX = original
  })
  process.env.SOROLLA_CODEX = binary
  writeFileSync(
    binary,
    '#!/bin/sh\n' +
      codexAuth +
      '\n[ -z "$OPENAI_API_KEY" ] || exit 1\n[ "$#" = 7 ] || exit 1\nprintf "%s\\n" "$1" "$2" "$3" "$4" "$5" "$6" > options\nprintf "%s" "$7" > received',
    { mode: 0o700 },
  )
  const outfile = join(folder, 'main.mjs')
  await build({
    entryPoints: ['desktop/implementation.ts'],
    outfile,
    bundle: true,
    platform: 'node',
    format: 'esm',
  })
  const { implement } = await import(outfile)
  const job = {
    folder,
    agent: 'Codex',
    model: 'gpt-6-astra',
    options: { effort: 'high', fast: true },
    prompt: 'Build "it"\n$(touch injected) `touch injected`',
    frames: ['<p>A</p>', '<p>B</p>'],
  }
  await assert.rejects(
    implement({ ...job, model: '--help' }, () => assert.fail()),
    /model/,
  )
  await assert.rejects(
    implement({ ...job, options: { effort: '--invalid' } }, () => assert.fail()),
    /effort/,
  )
  await assert.rejects(
    implement({ ...job, model: 'gpt-test', options: { fast: true } }, () => assert.fail()),
    /Fast/,
  )
  let launches = 0
  await assert.rejects(
    implement({ ...job, profile: 'old-profile' }, () => assert.fail()),
    /profile changed/,
  )
  await implement(job, (file) => {
    launches++
    t.after(() => rmSync(dirname(file), { recursive: true, force: true }))
    execFileSync(file)
    assert.ok(!existsSync(file))
  })
  assert.equal(launches, 1)
  assert.deepEqual(readFileSync(join(folder, 'options'), 'utf8').trim().split('\n'), [
    '--model',
    job.model,
    '-c',
    'model_reasoning_effort="high"',
    '-c',
    'service_tier="fast"',
  ])
  const refs = () => readdirSync(folder).filter((n) => n.startsWith('sorolla-design-'))
  const [ref] = refs()
  assert.equal(readFileSync(join(folder, ref, 'index.html'), 'utf8'), job.frames[0])
  assert.equal(readFileSync(join(folder, ref, 'screen-2.html'), 'utf8'), job.frames[1])
  const message = readFileSync(join(folder, 'received'), 'utf8')
  assert.ok(message.includes(ref + '/index.html'))
  assert.ok(message.endsWith(job.prompt))
  assert.ok(!existsSync(join(folder, 'injected')))
  await assert.rejects(
    implement({ ...job, agent: 'sh' }, () => assert.fail()),
    /agent/,
  )
  await assert.rejects(
    implement(job, () => {
      throw Error('launch failure')
    }),
    /launch failure/,
  )
  assert.deepEqual(refs(), [ref])
})

test('Git run stages only the implementation, keeps the source dirty and checks review before publishing', async (t) => {
  const home = mkdtempSync(join(tmpdir(), 'git-implementation-'))
  const folder = join(home, 'project')
  const git = (cwd, ...args) => execFileSync('/usr/bin/git', args, { cwd, encoding: 'utf8' }).trim()
  const original = process.env.SOROLLA_CODEX
  t.after(() => {
    rmSync(home, { recursive: true, force: true })
    if (original === undefined) delete process.env.SOROLLA_CODEX
    else process.env.SOROLLA_CODEX = original
  })
  git(home, 'init', '-q', '-b', 'main', folder)
  git(folder, 'config', 'user.name', 'Test')
  git(folder, 'config', 'user.email', 'test@example.invalid')
  git(folder, 'config', 'commit.gpgsign', 'false')
  git(folder, 'config', 'core.hooksPath', '/dev/null')
  git(folder, 'remote', 'add', 'origin', 'git@github.com:example/demo.git')
  writeFileSync(join(folder, 'app.txt'), 'original')
  git(folder, 'add', '.')
  git(folder, 'commit', '-qm', 'Initial')
  writeFileSync(join(folder, 'app.txt'), 'local')
  const binary = join(home, 'codex')
  process.env.SOROLLA_CODEX = binary
  writeFileSync(
    binary,
    `#!/bin/sh
set -e
${codexAuth}
request=$(cat)
ref=$(echo sorolla-design-*)
echo "$request" | grep -Fq "$ref/review.json"
echo turn >> "${binary}.turns"
if echo "$request" | grep -q 'Open a pull request for these changes in example/demo'; then
  git diff --cached --name-only | grep -q page.txt
  echo '{"title":"Build dashboard","body":"Add responsive layout."}' > "$ref/review.json"
  if [ -f "${binary}.mutate" ]; then echo unexpected > app.txt; fi
  echo '{"type":"item.completed","item":{"type":"agent_message","text":"Checked the staged changes."}}'
  exit 0
fi
if [ -f "${binary}.metadata" ]; then
  case "$(cat "${binary}.metadata")" in
    absent) ;;
    link) ln -s "${binary}.linked" "$ref/review.json" ;;
    *) cp "${binary}.metadata" "$ref/review.json" ;;
  esac
  echo '{"type":"item.completed","item":{"type":"agent_message","text":"Checked the patch."}}'
  exit 0
fi
echo "$request" | grep -q 'Build it'
echo "$request" | grep -q 'Locate the existing website'
echo "$request" | grep -Fq '"file":"index.html","name":"Dashboard desktop"'
echo "$request" | grep -Fq '"earlierRequests":["Make the sidebar smaller"]'
if echo "$request" | grep -q 'Refine it'; then
  grep -q updated app.txt
  echo refined > app.txt
  echo '{"sessionTitle":"Do not rename","title":"Refine the dashboard","body":"Adjust spacing on the dashboard."}' > "$ref/review.json"
  echo '{"type":"item.completed","item":{"type":"agent_message","text":"Refined"}}'
  exit 0
fi
grep -q 'Example' sorolla-design-*/index.html
grep -q original app.txt
echo '{"type":"item.completed","item":{"id":"plan","type":"reasoning","text":"Checking the dashboard layout"}}'
echo updated > app.txt
echo new > page.txt
mkdir .design
echo private > .design/test
echo private > sorolla.json
printf '%s' '{"sessionTitle":"Dashboard layout","title":"Update the dashboard","body":"Add a page.\\n\\nAdjust the dashboard layout.","action":"publish","requestNumber":"99"}' > "$ref/review.json"
echo '{"type":"item.started","item":{"id":"a","type":"command_execution","command":"npm ci --hidden"}}'
echo '{"type":"item.completed","item":{"id":"a","type":"command_execution","aggregated_output":"hidden result"}}'
echo '{"type":"item.completed","item":{"id":"b","type":"agent_message","text":"Updated the dashboard."}}'
`,
    { mode: 0o700 },
  )
  const outfile = join(home, 'worktree.mjs')
  await build({
    stdin: {
      contents: `export * from './desktop/worktree'
      export { codingStream, turnRevision } from './desktop/agent-conversation'
      export { setProfileRoot, accountProfile, setConnected } from './desktop/account-profiles'`,
      resolveDir: process.cwd(),
      loader: 'ts',
    },
    outfile,
    bundle: true,
    platform: 'node',
    format: 'esm',
  })
  const {
    repository,
    startRun,
    runAction,
    review,
    reviewUpdate,
    codingStream,
    turnRevision,
    githubRepo,
    followUp,
    hasActiveRuns,
    stopRuns,
    setProfileRoot,
    accountProfile,
    setConnected,
  } = await import(outfile)
  await t.test('Progress revisions track only visible text and sanitized activity', () => {
    const turn = { prompt: 'Build it', started: Date.now(), messages: [], activity: [] }
    const stream = codingStream('Codex', turn)
    stream.line('irrelevant output')
    stream.line(JSON.stringify({ type: 'thread.started', thread_id: 'private' }))
    assert.equal(turnRevision(turn), 0)
    const update = (text) =>
      stream.line(JSON.stringify({ type: 'item.updated', item: { id: 'm', type: 'agent_message', text } }))
    update('Working')
    update('Working')
    assert.equal(turnRevision(turn), 1)
    update('Working on navigation')
    assert.equal(turnRevision(turn), 2)
    assert.deepEqual(turn.messages, ['Working on navigation'])
    stream.line(
      JSON.stringify({
        type: 'item.started',
        item: { type: 'command_execution', id: 'cmd', command: 'private' },
      }),
    )
    assert.ok(turnRevision(turn) > 2)
    assert.doesNotMatch(JSON.stringify(turn), /private/)
    stream.finish(false, false)
  })
  setProfileRoot(join(home, 'profiles'))
  assert.equal(githubRepo('https://github.com.evil.invalid/org/repo'), undefined)
  const { sha, repo } = await repository(folder)
  assert.equal(repo, 'example/demo')
  assert.equal(githubRepo('https://github.com/../repo'), undefined)
  git(folder, 'remote', 'remove', 'origin')
  const job = {
    key: 'design',
    folder,
    sha,
    title: 'Dashboard',
    target: 'Web',
    agent: 'Codex',
    prompt: 'Build it',
    frames: ['<p>Example</p>'],
    sizes: [{ name: 'Dashboard desktop', w: 1440, h: 960 }],
    designContext: { name: 'Dashboard', kind: 'website', requests: ['Make the sidebar smaller'] },
  }
  await t.test('Stop during launch validation prevents worktree creation', async () => {
    const launch = startRun(home, job)
    assert.ok(hasActiveRuns())
    stopRuns()
    await assert.rejects(launch, /session stopped/)
    assert.equal(hasActiveRuns(), false)
    assert.equal(review(job.key), undefined)
    assert.equal(git(folder, 'branch', '--list', 'sorolla/*'), '')
  })
  const { id, path } = await startRun(home, job)
  const cursor = { id, phase: 'running', turns: 1 }
  const update = reviewUpdate(job.key, cursor)
  assert.equal(update.turn.prompt, job.prompt)
  assert.equal('diff' in update, false)
  assert.equal(reviewUpdate(job.key, { ...cursor, statusOnly: true }).turn, undefined)
  assert.equal(reviewUpdate(job.key, { ...cursor, revision: update.revision }).turn, undefined)
  assert.equal(reviewUpdate(job.key, { ...cursor, turns: 0 }), review(job.key))
  for (let i = 0; i < 100 && review(job.key).phase === 'running'; i++)
    await new Promise((resolve) => setTimeout(resolve, 50))
  const v = review(job.key)
  assert.equal(v.phase, 'ready', v.turns[0].error)
  assert.equal(reviewUpdate(job.key, cursor), v)
  assert.equal(v.sessionTitle, 'Dashboard layout')
  assert.deepEqual(v.requestDraft, {
    title: 'Update the dashboard',
    body: 'Add a page.\n\nAdjust the dashboard layout.',
  })
  assert.equal(v.requestNumber, undefined)
  assert.equal(v.pushed, undefined)
  assert.equal(v.reviewId, undefined)
  assert.equal(readFileSync(binary + '.turns', 'utf8'), 'turn\n')
  assert.equal(v.repo, undefined)
  const connect = (remote) => runAction(job.key, id, 'connect', () => assert.fail(), undefined, remote)
  await assert.rejects(connect('https://evil.invalid/example/demo'), /GitHub or GitLab HTTPS/)
  git(folder, 'remote', 'add', 'origin', 'local')
  await assert.rejects(connect('https://github.com/example/demo'), /already has/)
  assert.equal(git(folder, 'remote', 'get-url', 'origin'), 'local')
  git(folder, 'remote', 'remove', 'origin')
  await connect('git@github.com:example/demo.git')
  assert.equal(v.repo, 'example/demo')
  await runAction(job.key, id, 'repository', async (url) =>
    assert.equal(url, 'https://github.com/example/demo'),
  )
  assert.deepEqual(v.turns[0].messages, ['Updated the dashboard.'])
  assert.equal(v.turns[0].activity.find((e) => e.kind === 'tool').state, 'done')
  assert.equal(v.turns[0].activity.find((e) => e.kind === 'tool').label, 'Install dependencies')
  assert.equal(v.turns[0].activity.find((e) => e.kind === 'thought').label, 'Checking the dashboard layout')
  assert.ok(!JSON.stringify(v.turns).includes('hidden'))
  assert.deepEqual(v.files, ['app.txt', 'page.txt'])
  assert.match(v.diff, /\+updated/)
  assert.equal(readFileSync(join(folder, 'app.txt'), 'utf8'), 'local')
  assert.equal(git(folder, 'branch', '--show-current'), 'main')
  assert.equal(git(folder, 'diff', '--cached'), '')
  assert.ok(!readdirSync(path).some((n) => n.startsWith('sorolla-design-')))
  await t.test('Stop during follow-up validation preserves the reviewed turn', async () => {
    const next = followUp(job.key, id, 'Refine it')
    assert.ok(hasActiveRuns())
    await runAction(job.key, id, 'stop', () => assert.fail())
    await assert.rejects(next, /session stopped/)
    assert.equal(hasActiveRuns(), false)
    assert.equal(v.phase, 'ready')
    assert.equal(v.turns.length, 1)
  })
  await t.test('Follow-ups do not cross account profiles or use disconnected agents', async () => {
    accountProfile('Codex', 'create', 'Another account')
    await assert.rejects(followUp(job.key, id, 'Refine it'), /profile changed/)
    accountProfile('Codex', 'select', '')
    setConnected('Codex', false)
    await assert.rejects(followUp(job.key, id, 'Refine it'), /Disconnected/)
    setConnected('Codex', true)
    assert.equal(v.turns.length, 1)
  })
  await followUp(job.key, id, 'Refine it')
  assert.equal(v.requestDraft, undefined, 'A draft from an earlier patch must not survive a new turn')
  for (let i = 0; i < 100 && v.phase === 'running'; i++)
    await new Promise((resolve) => setTimeout(resolve, 50))
  assert.equal(v.phase, 'ready', v.turns[1].error)
  assert.equal(v.sessionTitle, 'Dashboard layout')
  assert.deepEqual(v.requestDraft, {
    title: 'Refine the dashboard',
    body: 'Adjust spacing on the dashboard.',
  })
  assert.equal(readFileSync(binary + '.turns', 'utf8'), 'turn\nturn\n')
  assert.deepEqual(v.turns[1].messages, ['Refined'])
  assert.match(v.diff, /\+refined/)
  assert.equal(v.path, path)
  await t.test(
    'Missing, malformed and linked suggestions keep a reviewable patch without stale draft copy',
    async () => {
      const data = (body) => JSON.stringify({ title: 'Dashboard', body })
      writeFileSync(binary + '.linked', data('This is outside the reference folder'))
      for (const metadata of [
        'absent',
        'link',
        '{',
        data('a'.repeat(2001)),
        data('Changed.\n/merge'),
        data('bad\0text'),
      ]) {
        writeFileSync(binary + '.metadata', metadata)
        await followUp(job.key, id, 'Check the patch')
        for (let i = 0; i < 100 && v.phase === 'running'; i++)
          await new Promise((resolve) => setTimeout(resolve, 50))
        assert.equal(v.phase, 'ready', v.turns.at(-1).error)
        assert.equal(v.sessionTitle, 'Dashboard layout')
        assert.equal(v.requestDraft, undefined)
        assert.deepEqual(v.files, ['app.txt', 'page.txt'])
      }
      rmSync(binary + '.metadata')
    },
  )
  const noBrowser = () => assert.fail('Only explicit link actions should launch a browser')
  const action = (name, cli, value) => runAction(job.key, id, name, noBrowser, cli, value)
  await assert.rejects(action('publish', null), /Review/)
  // Route the SSH transport to a disposable local remote. Never contact GitHub.
  const bare = join(home, 'offline.git')
  git(home, 'clone', '-q', '--bare', '--single-branch', folder, bare)
  const transport = join(home, 'local-ssh')
  writeFileSync(
    transport,
    `#!/bin/sh
case "$*" in
  *git-upload-pack*) exec git-upload-pack "${bare}";;
  *git-receive-pack*) [ ! -f "${home}/deny" ] || exit 1; exec git-receive-pack "${bare}";;
  *) exit 1;;
esac
`,
    { mode: 0o700 },
  )
  const gh = join(home, 'gh')
  writeFileSync(
    gh,
    `#!/bin/sh
[ "$1 $2 $3 $4" != 'auth status --hostname github.com' ] || exit 0
[ "$1 $2 $3" = 'pr create --draft' ] || exit 1
[ "\${11} \${13}" = "My title My description" ] || exit 1
echo https://github.com/example/demo/pull/42
`,
    { mode: 0o700 },
  )
  const originalSsh = process.env.GIT_SSH_COMMAND
  t.after(() => {
    if (originalSsh === undefined) delete process.env.GIT_SSH_COMMAND
    else process.env.GIT_SSH_COMMAND = originalSsh
  })
  process.env.GIT_SSH_COMMAND = '/usr/bin/false'
  await action('prepare', gh)
  assert.equal(v.cli, 'ready')
  assert.match(v.remoteError, /Could not reach GitHub/)
  assert.equal(v.reviewId, undefined)
  process.env.GIT_SSH_COMMAND = transport
  await action('prepare', null)
  assert.equal(v.cli, 'missing')
  assert.equal(v.remoteError, undefined)
  const payload = JSON.stringify({ reviewId: v.reviewId, title: 'Test', body: '' })
  git(path, 'remote', 'set-url', 'origin', 'git@gitlab.com:example/demo.git')
  await assert.rejects(action('publish', null, payload), /destination changed/)
  git(path, 'remote', 'set-url', 'origin', join(home, 'offline'))
  await assert.rejects(action('publish', null, payload), /destination changed/)
  assert.equal(git(path, 'rev-parse', 'HEAD'), sha)
  git(path, 'remote', 'set-url', 'origin', 'git@github.com:example/demo.git')
  await action('prepare', gh)
  assert.equal(v.cli, 'ready')
  await assert.rejects(action('publish', gh, payload), /Review the latest/)
  const confirmed = JSON.stringify({ reviewId: v.reviewId, title: 'My title', body: 'My description' })
  writeFileSync(join(path, 'app.txt'), 'unexpected')
  await assert.rejects(action('publish', gh, confirmed), /reviewed files changed/)
  git(path, 'restore', 'app.txt')
  await t.test('A rejected push leaves the reviewed checkout intact and retryable', async () => {
    const tree = git(path, 'write-tree')
    writeFileSync(join(home, 'deny'), '')
    await assert.rejects(action('publish', gh, confirmed), /confirm the push/)
    assert.equal(v.phase, 'ready')
    assert.equal(v.url, undefined)
    assert.equal(git(path, 'rev-parse', 'HEAD'), sha)
    assert.equal(git(path, 'write-tree'), tree)
    rmSync(join(home, 'deny'))
  })
  await action('publish', gh, confirmed)
  assert.equal(v.url, 'https://github.com/example/demo/pull/42')
  assert.equal(v.requestNumber, '42')
  assert.equal(v.draft, true)
  await assert.rejects(
    runAction(job.key, id, 'open', async () => {
      throw Error('Browser failure')
    }),
    /browser/,
  )
  assert.equal(v.phase, 'published')
  await runAction(job.key, id, 'open', async (url) => assert.equal(url, v.url))
  assert.equal(git(bare, 'rev-parse', v.branch), git(path, 'rev-parse', 'HEAD'))
  assert.equal(git(bare, 'rev-parse', 'main'), sha)
  assert.equal(git(bare, 'ls-tree', '-r', '--name-only', v.branch), 'app.txt\npage.txt')
  await t.test(
    'Open pull request asks the agent, checks the same tree and opens the confirmed GitHub PR once',
    async (t) => {
      const key = 'open-pr'
      const run = await startRun(home, { ...job, key })
      for (let i = 0; i < 100 && run.phase === 'running'; i++)
        await new Promise((resolve) => setTimeout(resolve, 50))
      assert.equal(run.phase, 'ready', run.turns[0].error)
      const cli = join(home, 'ready-gh')
      writeFileSync(
        cli,
        `#!/bin/sh
[ "$1 $2" != 'auth status' ] || exit 0
[ "$1 $2 $3" = "pr create --repo" ] || exit 1
[ "$4" = "github.com/example/demo" ] || exit 1
[ "\${10} \${12}" = "Build dashboard Add responsive layout." ] || exit 1
echo create >> "${cli}.log"
echo https://github.com/example/demo/pull/81
`,
        { mode: 0o700 },
      )
      const opened = []
      const send = (action, data) =>
        runAction(
          key,
          run.id,
          action,
          async (url) => {
            opened.push(url)
          },
          cli,
          data,
        )
      await assert.rejects(send('open-pr', 'stale'), /latest changes/)
      await t.test('A cancelled repository check cannot issue a publication token', async () => {
        const checking = send('prepare')
        assert.ok(hasActiveRuns())
        stopRuns()
        await assert.rejects(checking, /cancelled/)
        assert.equal(run.reviewId, undefined)
        assert.equal(hasActiveRuns(), false)
      })
      await t.test('Stop before PR agent launch keeps the reviewed patch local', async () => {
        await send('prepare')
        const before = readFileSync(binary + '.turns', 'utf8')
        const pending = send('open-pr', run.reviewId)
        await send('stop')
        await pending
        assert.equal(run.phase, 'ready')
        assert.match(run.turns.at(-1).error, /cancelled/)
        assert.equal(readFileSync(binary + '.turns', 'utf8'), before)
        assert.equal(git(bare, 'branch', '--list', run.branch), '')
        assert.deepEqual(opened, [])
      })
      await send('prepare')
      const reviewed = git(run.path, 'write-tree')
      writeFileSync(binary + '.mutate', '')
      await send('open-pr', run.reviewId)
      assert.match(run.turns.at(-1).error, /reviewed files changed/)
      assert.equal(run.phase, 'ready')
      assert.equal(run.pushed, undefined)
      assert.deepEqual(opened, [])
      rmSync(binary + '.mutate')
      git(run.path, 'restore', 'app.txt')
      await send('prepare')
      const token = run.reviewId
      const publication = send('open-pr', token)
      await assert.rejects(send('open-pr', token), /Review the worktree/)
      await publication
      assert.equal(run.phase, 'published', run.error)
      assert.equal(run.requestNumber, '81', run.error)
      assert.equal(run.draft, false)
      assert.match(run.turns.at(-1).prompt, /Open a pull request/)
      assert.match(run.turns.at(-1).messages.join(' '), /Checked the staged changes.*pull request #81/)
      assert.deepEqual(opened, ['https://github.com/example/demo/pull/81'])
      assert.equal(readFileSync(cli + '.log', 'utf8'), 'create\n')
      assert.equal(git(bare, 'rev-parse', run.branch + '^{tree}'), reviewed)
      assert.equal(git(bare, 'rev-parse', 'main'), sha)
    },
  )
  const project = 'example/subgroup/demo'
  const gitlab = 'https://gitlab.com/' + project
  const glab = join(home, 'glab')
  const mrURL = gitlab + '/-/merge_requests/12'
  const labRun = async (key) => {
    const run = await startRun(home, { ...job, key })
    for (let i = 0; i < 100 && run.phase === 'running'; i++)
      await new Promise((resolve) => setTimeout(resolve, 50))
    assert.equal(run.host, 'GitLab')
    assert.equal(run.phase, 'ready', run.turns[0].error)
    assert.equal(run.requestDraft.title, 'Update the dashboard')
    const send = (action, binary, data) => runAction(key, run.id, action, noBrowser, binary, data)
    const publish = (binary) =>
      send(
        'publish',
        binary,
        JSON.stringify({ title: 'My MR', body: 'Details & QA', reviewId: run.reviewId }),
      )
    return { run, send, publish }
  }
  await t.test('Origins must have a single matching host and project', async () => {
    for (const invalid of [
      'https://gitlab.com.evil.invalid/org/demo',
      'git@gitlab.com:group/../demo.git',
      'https://user:token@gitlab.com/org/demo',
      'https://gitlab.com/org//demo',
      'https://gitlab.com/org/demo?token=x',
      'ssh://git@gitlab.com/../demo',
    ]) {
      git(folder, 'remote', 'set-url', 'origin', invalid)
      assert.equal((await repository(folder)).repo, undefined)
    }
    git(folder, 'remote', 'set-url', 'origin', gitlab + '.git')
    assert.equal((await repository(folder)).repo, project)
    git(folder, 'remote', 'set-url', 'origin', 'ssh://git@gitlab.com/' + project + '.git')
    assert.equal((await repository(folder)).host, 'GitLab')
    git(folder, 'remote', 'set-url', 'origin', 'git@gitlab.com:' + project + '.git')
    git(folder, 'remote', 'set-url', '--push', 'origin', 'git@github.com:example/demo.git')
    assert.equal((await repository(folder)).repo, undefined)
    git(folder, 'config', '--unset', 'remote.origin.pushurl')
  })
  await t.test('GitLab pushes once and offers a prefilled form, then retries just the draft', async () => {
    const { run, send, publish } = await labRun('gitlab')
    await send('prepare', null)
    assert.equal(run.cli, 'missing')
    await publish(null)
    assert.equal(run.phase, 'published')
    const form = new URL(run.url)
    assert.equal(form.origin + form.pathname, gitlab + '/-/merge_requests/new')
    assert.equal(form.searchParams.get('merge_request[source_branch]'), run.branch)
    assert.equal(form.searchParams.get('merge_request[target_branch]'), 'main')
    assert.equal(form.searchParams.get('merge_request[title]'), 'Draft: My MR')
    assert.equal(form.searchParams.get('merge_request[description]'), 'Details & QA')
    const head = git(bare, 'rev-parse', run.branch)
    assert.equal(head, run.pushed)
    writeFileSync(glab, '#!/bin/sh\necho private-auth-details >&2\nexit 1', { mode: 0o700 })
    await send('retry-draft', glab)
    assert.equal(run.cli, 'unverified')
    assert.ok(!JSON.stringify(run).includes('private-auth-details'))
    writeFileSync(
      glab,
      `#!/bin/sh
[ "$1 $2 $3 $4" != "auth status --hostname gitlab.com" ] || exit 0
if [ "$1 $2" = "mr list" ]; then echo "[]"; exit 0; fi
[ "$1 $2 $3" = "mr create --draft" ] || exit 1
[ "$5" = "${gitlab}" ] && [ "$7" = "${run.branch}" ] && [ "$9" = "main" ] || exit 1
[ "\${11}" = "My MR" ] && [ "\${13}" = "Details & QA" ] && [ "\${14}" = "--push=false" ] && [ "\${15}" = "--yes" ] || exit 1
echo "Created a merge request"
echo "${mrURL}"
`,
    )
    await send('retry-draft', glab)
    assert.equal(run.url, mrURL, run.error)
    assert.equal(run.draft, true)
    assert.equal(git(bare, 'rev-parse', run.branch), head)
    assert.equal(git(run.path, 'rev-parse', 'HEAD'), head)
    await assert.rejects(send('retry-draft', glab))
  })
  await t.test(
    'Untrusted CLI links never open, retry finds an existing MR without recreating it',
    async () => {
      const { run, send, publish } = await labRun('gitlab-existing')
      writeFileSync(
        glab,
        `#!/bin/sh
if [ "$1 $2" = "auth status" ]; then exit 0; fi
echo "${mrURL}?redirect=bad"
`,
      )
      await send('prepare', glab)
      await publish(glab)
      assert.equal(run.phase, 'published')
      assert.equal(run.draft, undefined)
      assert.match(run.error, /confirm draft/)
      assert.ok(!run.url.includes('redirect'))
      writeFileSync(
        glab,
        `#!/bin/sh
if [ "$1 $2" = "auth status" ]; then exit 0; fi
[ "$1 $2" = "mr list" ] || exit 1
echo '[{"web_url":"${mrURL}","source_project_id":3,"target_project_id":3,"draft":false}]'
`,
      )
      await send('retry-draft', glab)
      assert.equal(run.url, mrURL)
      assert.equal(run.draft, false)
      assert.equal(run.error, undefined)
    },
  )
})

test('Git run wires ElevenLabs and custom MCP servers into agents without putting secrets in argv or repo', async (t) => {
  const home = mkdtempSync(join(tmpdir(), 'git-mcp-wiring-'))
  const folder = join(home, 'project')
  const git = (cwd, ...args) => execFileSync('/usr/bin/git', args, { cwd, encoding: 'utf8' }).trim()
  const originalCodex = process.env.SOROLLA_CODEX
  const originalGemini = process.env.SOROLLA_GEMINI
  const originalClaude = process.env.SOROLLA_CLAUDE
  t.after(() => {
    rmSync(home, { recursive: true, force: true })
    if (originalCodex === undefined) delete process.env.SOROLLA_CODEX
    else process.env.SOROLLA_CODEX = originalCodex
    if (originalGemini === undefined) delete process.env.SOROLLA_GEMINI
    else process.env.SOROLLA_GEMINI = originalGemini
    if (originalClaude === undefined) delete process.env.SOROLLA_CLAUDE
    else process.env.SOROLLA_CLAUDE = originalClaude
  })
  git(home, 'init', '-q', '-b', 'main', folder)
  git(folder, 'config', 'user.name', 'Test')
  git(folder, 'config', 'user.email', 'test@example.invalid')
  git(folder, 'config', 'commit.gpgsign', 'false')
  git(folder, 'config', 'core.hooksPath', '/dev/null')
  writeFileSync(join(folder, 'app.txt'), 'original')
  git(folder, 'add', '.')
  git(folder, 'commit', '-qm', 'Initial')

  const codexLog = join(home, 'codex-log.json')
  const codexBin = join(home, 'codex')
  process.env.SOROLLA_CODEX = codexBin
  writeFileSync(
    codexBin,
    `#!${process.execPath}
const fs = require('node:fs')
if(process.argv[2]==='--version'){console.log('1.0.0');process.exit()}
if(process.argv[2]==='login'){console.log('Logged in using ChatGPT');process.exit()}
const prompt = fs.readFileSync(0, 'utf8')
fs.writeFileSync(${JSON.stringify(codexLog)}, JSON.stringify({
  argv: process.argv.slice(2),
  key: process.env.ELEVENLABS_API_KEY,
  outDir: process.env.ELEVENLABS_MCP_OUTPUT_DIR,
  prompt,
}))
console.log(JSON.stringify({ type: 'item.completed', item: { type: 'agent_message', text: 'Done' } }))
`,
    { mode: 0o700 },
  )

  const claudeLog = join(home, 'claude-log.json')
  const claudeBin = join(home, 'claude')
  process.env.SOROLLA_CLAUDE = claudeBin
  writeFileSync(
    claudeBin,
    `#!${process.execPath}
const fs = require('node:fs')
if(process.argv[2]==='--version'){console.log('3.0.0');process.exit()}
if(process.argv.includes('auth')){console.log(JSON.stringify({loggedIn:true,authMethod:'claude.ai'}));process.exit()}
const prompt = fs.readFileSync(0, 'utf8')
const idx = process.argv.indexOf('--mcp-config')
const cfgPath = idx >= 0 ? process.argv[idx + 1] : ''
const cfg = cfgPath ? JSON.parse(fs.readFileSync(cfgPath, 'utf8')) : null
fs.writeFileSync(${JSON.stringify(claudeLog)}, JSON.stringify({ cfgPath, cfg, prompt, argv:process.argv.slice(2) }))
console.log(JSON.stringify({ type: 'result', subtype: 'success', result: 'Done' }))
`,
    { mode: 0o700 },
  )

  const outfile = join(home, 'worktree.mjs')
  await build({
    entryPoints: ['desktop/worktree.ts'],
    outfile,
    bundle: true,
    platform: 'node',
    format: 'esm',
  })
  const { repository, startRun, review } = await import(outfile)
  const { sha } = await repository(folder)
  const servers = [
    {
      name: 'elevenlabs',
      transport: 'stdio',
      command: '/usr/bin/env',
      args: ['eleven-mcp.cjs'],
      env: { ELEVENLABS_API_KEY: 'secret_eleven_key' },
    },
  ]

  await startRun(
    home,
    {
      key: 'codex-mcp',
      fullAccess: true,
      folder,
      sha,
      title: 'Codex MCP',
      target: 'Web',
      agent: 'Codex',
      prompt: 'Add sound',
      frames: ['<p>A</p>'],
    },
    servers,
  )
  for (let i = 0; i < 100 && review('codex-mcp').phase === 'running'; i++)
    await new Promise((r) => setTimeout(r, 50))
  assert.equal(review('codex-mcp').phase, 'ready')
  const codexData = JSON.parse(readFileSync(codexLog, 'utf8'))
  assert.match(codexData.argv.join(' '), /--sandbox danger-full-access -c approval_policy="never"/)
  assert.ok(!codexData.argv.join(' ').includes('secret_eleven_key'))
  assert.ok(codexData.argv.some((a) => a.includes('mcp_servers.elevenlabs.command=')))
  assert.ok(codexData.argv.some((a) => a.includes('mcp_servers.elevenlabs.env_vars=')))
  assert.equal(codexData.key, 'secret_eleven_key')
  assert.ok(codexData.outDir.includes('worktrees'))
  assert.match(codexData.prompt, /ElevenLabs MCP tools are connected/)

  await startRun(
    home,
    {
      key: 'claude-mcp',
      fullAccess: true,
      options: { effort: 'medium' },
      folder,
      sha,
      title: 'Claude MCP',
      target: 'Web',
      agent: 'Claude',
      prompt: 'Add video',
      frames: ['<p>A</p>'],
    },
    [...servers, { name: 'sorolla_chats', transport: 'http', url: 'https://other.invalid/mcp' }],
    async () => [],
  )
  for (let i = 0; i < 100 && review('claude-mcp').phase === 'running'; i++)
    await new Promise((r) => setTimeout(r, 50))
  assert.equal(review('claude-mcp').phase, 'ready')
  const claudeData = JSON.parse(readFileSync(claudeLog, 'utf8'))
  assert.match(claudeData.cfg.mcpServers.sorolla_chats.url, /^http:\/\/127\.0\.0\.1:/)
  assert.equal(claudeData.cfg.mcpServers.sorolla_chats_2.url, 'https://other.invalid/mcp')
  assert.deepEqual(
    claudeData.argv.filter((arg) => arg.startsWith('mcp__')),
    ['mcp__sorolla_chats__search_chats'],
  )
  assert.match(claudeData.argv.join(' '), /--effort medium/)
  assert.match(claudeData.argv.join(' '), /--permission-mode bypassPermissions/)
  assert.match(claudeData.prompt, /install project dependencies/)
  assert.equal(claudeData.cfg.mcpServers.elevenlabs.env.ELEVENLABS_API_KEY, 'secret_eleven_key')
  assert.equal(existsSync(claudeData.cfgPath), false)
  assert.match(claudeData.prompt, /ElevenLabs MCP tools are connected/)

  const agy = join(home, 'agy')
  process.env.SOROLLA_GEMINI = agy
  writeFileSync(
    agy,
    `#!${process.execPath}
const fs = require('node:fs')
const argv = process.argv.slice(2)
if (argv.includes('--version')) console.log('1.6.2')
else if (argv.includes('--status')) console.log('Signed in as test@example.invalid (Google OAuth).')
else {
  const request = JSON.parse(fs.readFileSync(0, 'utf8'))
  fs.writeFileSync(__filename + '.json', JSON.stringify({argv, request}))
  console.log(JSON.stringify({event:'result', result:{status:'SUCCESS', response:'Done'}}))
}
`,
    { mode: 0o700 },
  )
  const base = {
    folder,
    sha,
    title: 'Preview',
    target: 'Web',
    prompt: 'Build my page',
    frames: ['<p>A</p>'],
  }
  for (const [agent, fullAccess] of [
    ['Gemini', true],
    ['Gemini', false],
    ['Claude', false],
    ['Codex', false],
  ]) {
    const key = agent + fullAccess
    await startRun(home, { ...base, key, agent, fullAccess })
    for (let i = 0; i < 100 && review(key).phase === 'running'; i++)
      await new Promise((r) => setTimeout(r, 50))
    assert.equal(review(key).phase, 'ready', review(key).error)
    if (agent === 'Gemini') {
      const { argv, request } = JSON.parse(readFileSync(agy + '.json', 'utf8'))
      assert.equal(argv.includes('--dangerously-skip-permissions'), fullAccess)
      assert.equal(argv.includes('--approval-mode'), false)
      assert.match(argv.join(' '), /--input-format stream-json/)
      assert.equal(request.event, 'user')
      assert.match(request.message.content, /Build my page/)
    } else {
      const { argv } = JSON.parse(readFileSync(agent === 'Codex' ? codexLog : claudeLog, 'utf8'))
      assert.match(
        argv.join(' '),
        agent === 'Codex' ? /--sandbox workspace-write/ : /--permission-mode acceptEdits/,
      )
    }
  }
})

test('One agent coordinates sibling worktrees, shared screenshots and independent draft reviews', async (t) => {
  const home = mkdtempSync(join(tmpdir(), 'sorolla-multirepo-'))
  const binary = join(home, 'codex')
  const original = { ...process.env }
  t.after(() => {
    rmSync(home, { recursive: true, force: true })
    for (const key of ['SOROLLA_CODEX', 'GIT_SSH_COMMAND']) {
      if (original[key] === undefined) delete process.env[key]
      else process.env[key] = original[key]
    }
  })
  const git = (cwd, ...args) => execFileSync('/usr/bin/git', args, { cwd, encoding: 'utf8' }).trim()
  const outfile = join(home, 'worktree.mjs')
  await build({
    entryPoints: ['desktop/worktree.ts'],
    outfile,
    bundle: true,
    platform: 'node',
    format: 'esm',
  })
  const { repository, startRun, review, reviewUpdate, reference, followUp, runAction, hasActiveRuns } =
    await import(outfile)
  const project = (name, host) => {
    const folder = join(home, name)
    git(home, 'init', '-q', '-b', 'main', folder)
    git(folder, 'config', 'user.name', 'Test')
    git(folder, 'config', 'user.email', 'test@example.invalid')
    git(folder, 'config', 'commit.gpgsign', 'false')
    git(folder, 'config', 'core.hooksPath', '/dev/null')
    git(folder, 'remote', 'add', 'origin', 'git@' + host + ':acme/' + name + '.git')
    writeFileSync(join(folder, 'file.txt'), name)
    git(folder, 'add', '.')
    git(folder, 'commit', '-qm', 'Initial')
    writeFileSync(join(folder, 'file.txt'), 'Uncommitted ' + name)
    return { folder, sha: git(folder, 'rev-parse', 'HEAD'), base: 'main' }
  }
  const web = project('site', 'github.com')
  const native = project('mobile', 'gitlab.com')
  await t.test('Only a plain folder can fall back to editing in Terminal', async () => {
    const plain = join(home, 'plain')
    mkdirSync(plain)
    assert.equal(await repository(plain), undefined)
    writeFileSync(join(plain, '.git'), 'gitdir: missing\n')
    await assert.rejects(repository(plain), /Could not inspect/)
    const empty = join(home, 'empty')
    git(home, 'init', '-q', '-b', 'main', empty)
    await assert.rejects(repository(empty), /first commit/)
  })
  const site = join(home, 'site.git')
  git(home, 'clone', '-q', '--bare', '--single-branch', web.folder, site)
  const bare = join(home, 'mobile.git')
  git(home, 'clone', '-q', '--bare', '--single-branch', native.folder, bare)
  const transport = join(home, 'ssh')
  writeFileSync(
    transport,
    `#!/bin/sh
case "$*" in
  *git-upload-pack*acme/site.git*) exec git-upload-pack "${site}";;
  *git-upload-pack*acme/mobile.git*) exec git-upload-pack "${bare}";;
  *git-receive-pack*acme/mobile.git*) exec git-receive-pack "${bare}";;
  *) exit 1;;
esac
`,
    { mode: 0o700 },
  )
  process.env.GIT_SSH_COMMAND = transport
  process.env.SOROLLA_CODEX = binary
  const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='
  writeFileSync(
    binary,
    `#!${process.execPath}
const fs = require('node:fs')
if(process.argv[2]==='--version'){console.log('codex-cli 1.0.0');process.exit()}
if(process.argv[2]==='login'){console.log('Logged in using ChatGPT');process.exit()}
const prompt = fs.readFileSync(0,'utf8')
const url=process.argv.find(arg=>arg.startsWith('mcp_servers.sorolla_chats.url='))
if (url) {
  const post=async(method,params)=> {
    const response=await fetch(JSON.parse(url.slice(url.indexOf('=')+1)),{method:'POST',
      headers:{'content-type':'application/json',authorization:'Bearer '+process.env.SOROLLA_MCP_TOKEN_SOROLLA_CHATS},
      body:JSON.stringify({jsonrpc:'2.0',id:1,method,params})})
    return (await response.json()).result
  }
  ;(async()=>{
    const init=await post('initialize',{protocolVersion:'2025-06-18'})
    if(init.protocolVersion!=='2025-06-18'||!init.capabilities.tools)throw Error('Missing chat capability')
    const tools=await post('tools/list',{})
    if(tools.tools[0].name!=='search_chats')throw Error('Missing chat tool')
    if(!tools.tools[0].annotations?.readOnlyHint)throw Error('Unattended Codex needs a read-only tool')
    if(await post('tools/call',{name:'search_chats',arguments:{query:'navigation',folder:'other'}}))throw Error('Accepted scope override')
    const result=await post('tools/call',{name:'search_chats',arguments:{query:'navigation'}})
    if(!result.content[0].text.includes('violet rail'))throw Error('Missing chat result')
  })()
}
const ref = fs.readdirSync('.').find(f=>f.startsWith('sorolla-design-'))
if(!fs.readFileSync(ref+'/index.html','utf8').includes('Design'))throw Error('Missing reference')
fs.appendFileSync(__filename+'.log', JSON.stringify({prompt,argv:process.argv.slice(2),cwd:process.cwd()})+'\\n')
if(prompt.includes('Wait for cancellation')) {
  setTimeout(()=>process.exit(1),20000)
} else if (prompt.includes('Run an Android preview')) {
  fs.writeFileSync(ref+'/review.json',JSON.stringify({targets:['Android'],screenshotTargets:['Android']}))
  fs.writeFileSync(ref+'/preview.png',Buffer.from('${png}','base64'))
  console.log(JSON.stringify({type:'item.completed',item:{type:'agent_message',text:'Captured an emulator.'}}))
} else {
  const repeated = prompt.includes('Run an iOS preview')
  fs.writeFileSync('1-site/file.txt','Navigation')
  fs.writeFileSync('2-mobile/screen.txt',repeated ? 'Expanded menu' : 'Mobile menu')
  fs.writeFileSync(ref+'/review.json',JSON.stringify({
    sessionTitle:repeated ? 'Wrong later title' : 'Navigation redesign',
    targets:['Web','iOS','iOS','Windows'],
    screenshotTargets:['Web','iOS','Android','iOS'],
    previewUrl: repeated ? 'https://localhost.evil.invalid/' : 'https://localhost:5173/start',
    repositories:{
      '1-site':{title:'Update navigation',body:'Change the web menu.'},
      '2-mobile':{title:'Add app menu',body:'Add navigation to the app.'},
      'unused':{title:'Wrong',body:'Do not apply.'},
    },
  }))
  const png = Buffer.from('${png}','base64')
  fs.writeFileSync(ref+'/preview.png',png)
  fs.writeFileSync(ref+'/preview-2.png',png)
  if(prompt.includes('Run the suggested previews for'))fs.writeFileSync(ref+'/preview-3.png',png)
  else fs.symlinkSync('preview.png',ref+'/preview-3.png')
  fs.writeFileSync(ref+'/preview-4.png',png)
  console.log(JSON.stringify({type:'item.completed',item:{type:'agent_message',text:'Checked both menus.'}}))
}
`,
    { mode: 0o700 },
  )
  const calls = () =>
    readFileSync(binary + '.log', 'utf8')
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line))
  const job = {
    ...web,
    key: 'multi',
    fullAccess: true,
    additional: [native],
    title: 'Implement both',
    target: 'Android',
    autoTarget: true,
    agent: 'Codex',
    model: 'gpt-6-astra',
    options: { effort: 'high', fast: true },
    prompt: 'Add shared navigation',
    frames: ['<p>Design</p>'],
  }
  const wait = async (view, expected = 'ready') => {
    for (let i = 0; i < 200 && view.phase === 'running'; i++)
      await new Promise((resolve) => setTimeout(resolve, 30))
    assert.equal(view.phase, expected, view.turns.at(-1)?.error)
  }
  await t.test(
    'Rejects stale and duplicate selections before launch and rolls back partial setup',
    async () => {
      await assert.rejects(startRun(home, { ...job, additional: [web] }), /only once/)
      await assert.rejects(startRun(home, { ...job, additional: [web, native, web, native] }), /up to four/)
      await assert.rejects(
        startRun(home, { ...job, additional: [{ ...native, sha: 'stale' }] }),
        /Project changed/,
      )
      await assert.rejects(
        startRun(home, { ...job, additional: [{ ...native, base: 'stale' }] }),
        /Project changed/,
      )
      const local = join(native.folder, 'untracked')
      mkdirSync(local)
      await assert.rejects(
        startRun(home, { ...job, additional: [{ ...native, folder: local }] }),
        /unavailable in this commit/,
      )
      for (const { folder } of [web, native]) {
        assert.equal(git(folder, 'branch', '--list', 'sorolla/*'), '')
        assert.equal(git(folder, 'worktree', 'list', '--porcelain').split('worktree ').length, 2)
      }
      assert.deepEqual(readdirSync(join(home, 'worktrees')), [])
      assert.equal(review(job.key), undefined)
      assert.equal(existsSync(binary + '.log'), false)
    },
  )
  const lookups = []
  const search = async (query) => {
    lookups.push(query)
    return [{ kind: 'design', request: 'Which nav?', reply: 'Use the violet rail.' }]
  }
  const v = await startRun(home, job, [], search)
  await wait(v)
  const [first, second] = structuredClone(v).repositories
  assert.equal(first.key, job.key)
  assert.equal(first.files, 1)
  assert.equal(second.files, 1)
  assert.equal(first.host, 'GitHub')
  assert.equal(second.host, 'GitLab')
  const child = review(second.key)
  assert.notEqual(v.id, child.id)
  assert.notEqual(v.branch, child.branch)
  assert.equal(dirname(v.path), dirname(child.path))
  assert.equal(v.turns, child.turns)
  assert.equal(reference(job.key, v.id, 0), job.frames[0])
  assert.equal(v.sessionTitle, 'Navigation redesign')
  assert.deepEqual(v.options, { effort: 'high', fast: true })
  assert.deepEqual(v.targets, ['Web', 'iOS'])
  assert.equal(v.target, 'Web')
  assert.equal(v.previewUrl, 'https://localhost:5173/start')
  assert.deepEqual(v.imageSources, ['Web', 'iOS', 'iOS'])
  assert.equal(v.images.length, 3)
  assert.equal(child.images[0], 'data:image/png;base64,' + png)
  assert.deepEqual(v.files, ['file.txt'])
  assert.deepEqual(child.files, ['screen.txt'])
  assert.match(v.diff, /\+Navigation/)
  assert.match(child.diff, /\+Mobile menu/)
  assert.equal(v.requestDraft.title, 'Update navigation')
  assert.equal(child.requestDraft.title, 'Add app menu')
  assert.equal(readFileSync(join(web.folder, 'file.txt'), 'utf8'), 'Uncommitted site')
  assert.equal(readFileSync(join(native.folder, 'file.txt'), 'utf8'), 'Uncommitted mobile')
  assert.equal(existsSync(join(native.folder, 'screen.txt')), false)
  assert.deepEqual(readdirSync(dirname(v.path)).sort(), ['1-site', '2-mobile'])
  assert.equal(calls().length, 1)
  assert.equal(calls()[0].cwd, dirname(v.path))
  assert.match(calls()[0].prompt, /1-site.*2-mobile/)
  assert.deepEqual(lookups, ['navigation'])
  assert.match(calls()[0].prompt, /search_chats/)
  assert.doesNotMatch(calls()[0].prompt, /violet rail/)
  assert.doesNotMatch(JSON.stringify(v.turns), /violet rail/)
  assert.match(calls()[0].prompt, /current session title is "Implement both"/)
  assert.match(calls()[0].prompt, /preview-4.png/)
  assert.match(calls()[0].prompt, /screenshotTargets/)
  const act = (item, view, action, data = '') =>
    runAction(item.key, view.id, action, () => assert.fail(), null, data)
  await assert.rejects(followUp(second.key, child.id, 'Try again'), /session/)
  await assert.rejects(act(second, child, 'stop'), /shared session/)
  await act(first, v, 'prepare')
  await act(second, child, 'prepare')
  assert.ok(child.reviewId && v.reviewId && child.reviewId !== v.reviewId)
  const payload = (reviewId) => JSON.stringify({ reviewId, title: 'Nav', body: 'Add mobile menu' })
  await assert.rejects(act(second, child, 'publish', payload(v.reviewId)), /latest/)
  git(child.path, 'checkout', '--detach', '-q')
  await assert.rejects(followUp(job.key, v.id, 'Try again'), /worktree changed/)
  git(child.path, 'checkout', '-q', child.branch)
  job.options.fast = false
  job.fullAccess = false
  await followUp(job.key, v.id, 'Run an iOS preview', search)
  await wait(v)
  assert.equal(child.reviewId, undefined)
  assert.equal(v.reviewId, undefined)
  assert.equal(v.sessionTitle, 'Navigation redesign')
  assert.equal(v.turns.length, 2)
  assert.equal(calls().length, 2)
  assert.match(calls()[1].prompt, /Checked both menus/)
  assert.deepEqual(lookups, ['navigation', 'navigation'])
  assert.doesNotMatch(calls()[1].prompt, /violet rail/)
  for (const { argv } of calls()) {
    assert.ok(argv.includes('--skip-git-repo-check'))
    assert.ok(argv.includes('danger-full-access'))
    assert.ok(argv.includes('approval_policy="never"'))
    assert.ok(argv.includes('model_reasoning_effort="high"'))
    assert.ok(argv.includes('service_tier="fast"'))
  }
  assert.equal(v.target, 'iOS')
  assert.equal(v.imageSources[0], 'iOS')
  assert.equal(v.previewUrl, undefined)
  assert.match(child.diff, /\+Expanded menu/)
  v.images.unshift('Manual web shot')
  v.imageSources.unshift('Manual · Web')
  v.previewUrl = 'http://localhost:5173/'
  await followUp(job.key, v.id, 'Run an Android preview')
  await wait(v)
  assert.doesNotMatch(calls()[2].prompt, /search_chats|violet rail/)
  assert.equal(lookups.length, 2)
  assert.deepEqual(v.targets, ['Android', 'iOS', 'Web'])
  assert.equal(v.images.length, 4)
  assert.equal(v.images[1], 'Manual web shot')
  assert.equal(v.imageSources[0], 'Android')
  assert.equal(v.imageSources[1], 'Manual · Web')
  assert.equal(v.previewUrl, 'http://localhost:5173/')
  assert.equal(child.requestDraft.title, 'Add app menu')
  await act(second, child, 'prepare')
  await t.test('A shared stop prevents a sibling push during the remote check', async () => {
    const pending = act(second, child, 'publish', payload(child.reviewId))
    await act(first, v, 'stop')
    await assert.rejects(pending, /cancelled/)
    assert.equal(child.phase, 'ready')
    assert.equal(git(bare, 'branch', '--list', child.branch), '')
  })
  const publishing = act(second, child, 'publish', payload(child.reviewId))
  const cursor = { id: v.id, phase: 'publishing', repository: second.key, turns: v.turns.length }
  const delta = reviewUpdate(job.key, cursor)
  assert.equal('diff' in delta, false)
  assert.equal('images' in delta, false)
  assert.equal(reviewUpdate(job.key, { ...cursor, repository: first.key }), v)
  await publishing
  assert.equal(reviewUpdate(job.key, cursor), v)
  assert.equal(child.phase, 'published')
  assert.equal(v.phase, 'ready')
  assert.equal(v.pushed, undefined)
  assert.equal(v.repositories[1].pushed, child.pushed)
  assert.equal(git(bare, 'rev-parse', child.branch), child.pushed)
  await assert.rejects(followUp(job.key, v.id, 'Make more changes'), /published branch/)
  assert.equal(calls().length, 3)
  await t.test(
    'Stopping a shared turn cancels one process, removes references and stops every project',
    async () => {
      const session = await startRun(home, { ...job, key: 'cancel', prompt: 'Wait for cancellation' })
      for (let i = 0; i < 100 && calls().length < 4; i++)
        await new Promise((resolve) => setTimeout(resolve, 30))
      assert.ok(hasActiveRuns())
      await act(session.repositories[0], session, 'stop')
      await wait(session, 'stopped')
      assert.ok(session.repositories.every(({ phase }) => phase === 'stopped'))
      assert.equal(hasActiveRuns(), false)
      assert.deepEqual(readdirSync(dirname(session.path)).sort(), ['1-site', '2-mobile'])
      assert.equal(calls().length, 4)
    },
  )
  await t.test(
    'Four projects can share one multi-platform preview while retaining distinct reviews',
    async () => {
      const api = project('api', 'github.com')
      const duplicateName = project('packages/mobile', 'gitlab.com')
      const session = await startRun(home, {
        ...job,
        key: 'all',
        additional: [native, api, duplicateName],
        prompt: 'Run the suggested previews for iOS and Web and Android of the current implementation.',
      })
      await wait(session)
      assert.equal(calls().length, 5)
      assert.match(calls().at(-1).prompt, /Target: iOS and Web and Android/)
      assert.deepEqual(session.targets, ['iOS', 'Web', 'Android'])
      assert.equal(session.imageSources[0], 'iOS')
      assert.ok(session.imageSources.includes('Android'))
      assert.equal(session.images.length, 4)
      assert.equal(new Set(session.repositories.map(({ name }) => name)).size, 4)
      assert.deepEqual(
        session.repositories.map(({ files }) => files),
        [1, 1, 0, 0],
      )
      for (const repo of session.repositories.slice(2)) {
        const empty = review(repo.key)
        assert.equal(empty.requestDraft, undefined)
        await assert.rejects(act(repo, empty, 'prepare'), /Review the worktree/)
      }
    },
  )
  await t.test(
    'Each selected local branch starts its own worktree without switching the source',
    async () => {
      async function select({ folder }, base) {
        git(folder, 'switch', '-q', '-c', base)
        writeFileSync(join(folder, 'base.txt'), base)
        git(folder, 'add', 'base.txt')
        git(folder, 'commit', '-qm', 'Branch only')
        git(folder, 'switch', '-q', 'main')
        git(folder, 'tag', base)
        const snapshot = await repository(folder)
        const branch = snapshot.branches.find((item) => item.base === base)
        assert.equal(snapshot.base, 'main')
        assert.notEqual(branch.sha, snapshot.sha)
        return { folder, ...branch }
      }
      const site = await select(web, 'release/web')
      const app = await select(native, 'release/ios')
      const selected = { ...job, ...site, key: 'branches', additional: [app] }
      await assert.rejects(startRun(home, { ...selected, base: 'HEAD~1' }), /Project changed/)
      const session = await startRun(home, selected)
      await wait(session)
      for (const [i, { folder, sha, base }] of [site, app].entries()) {
        const view = review(session.repositories[i].key)
        assert.equal(view.base, base)
        assert.match(view.branch, /^sorolla\//)
        assert.equal(git(view.path, 'rev-parse', 'HEAD'), sha)
        assert.equal(readFileSync(join(view.path, 'base.txt'), 'utf8'), base)
        assert.equal(git(folder, 'branch', '--show-current'), 'main')
        assert.equal(existsSync(join(folder, 'base.txt')), false)
        assert.match(readFileSync(join(folder, 'file.txt'), 'utf8'), /^Uncommitted /)
      }
      git(app.folder, 'update-ref', 'refs/heads/' + app.base, native.sha)
      await assert.rejects(startRun(home, { ...selected, key: 'moved' }), /Project changed/)
      git(app.folder, 'update-ref', '-d', 'refs/heads/' + app.base)
      await assert.rejects(startRun(home, { ...selected, key: 'deleted' }), /Project changed/)
    },
  )
})
