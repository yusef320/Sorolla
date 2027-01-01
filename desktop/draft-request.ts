import { execFile } from 'node:child_process'
import { accessSync, constants, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { isAbsolute, join } from 'node:path'
import { promisify } from 'node:util'

import { repositoryURL, requestLink, type Destination } from '../src/git-host'

export type Draft = { title: string; body: string }
export type CLIStatus = 'missing' | 'unverified' | 'ready'
export type Branches = Destination & { branch: string; base: string }
const exec = promisify(execFile)

export function requestForm(dest: Branches, { title, body }: Draft) {
  const root = repositoryURL(dest)
  if (dest.host === 'GitLab')
    return (
      root +
      '/-/merge_requests/new?' +
      new URLSearchParams({
        'merge_request[source_branch]': dest.branch,
        'merge_request[target_branch]': dest.base,
        'merge_request[title]': /^draft:/i.test(title) ? title : 'Draft: ' + title,
        'merge_request[description]': body,
      })
    )
  return (
    root +
    '/compare/' +
    encodeURIComponent(dest.base) +
    '...' +
    dest.branch +
    '?' +
    new URLSearchParams({ expand: '1', title, body })
  )
}

function findCLI(name: string) {
  for (const dir of [
    '/opt/homebrew/bin',
    '/usr/local/bin',
    join(homedir(), '.local/bin'),
    ...(process.env.PATH || '').split(':'),
  ]) {
    if (!isAbsolute(dir)) continue
    const path = join(dir, name)
    try {
      accessSync(path, constants.X_OK)
      if (statSync(path).isFile()) return path
    } catch {}
  }
}

export function requestCLI(dest: Branches, binary?: string | null) {
  const lab = dest.host === 'GitLab'
  const tool = lab ? 'glab' : 'gh'
  const path = binary === undefined ? findCLI(tool) : binary
  const hostname = dest.host.toLowerCase() + '.com'
  const repo = lab ? repositoryURL(dest) : hostname + '/' + dest.repo
  // Keep auth and request commands out of the agent's checkout. Neither CLI
  // needs relative paths, project config, or the user's model credentials.
  const env: NodeJS.ProcessEnv = {
    NO_COLOR: '1',
    GH_PROMPT_DISABLED: '1',
    GLAB_PROMPT_DISABLED: '1',
    GITLAB_HOST: 'gitlab.com',
    GH_HOST: 'github.com',
  }
  for (const name of [
    'PATH',
    'HOME',
    'USER',
    'LANG',
    'TMPDIR',
    'HTTPS_PROXY',
    'NO_PROXY',
    ...(lab
      ? ['GLAB_CONFIG_DIR', 'GITLAB_TOKEN', 'GLAB_TOKEN']
      : ['GH_CONFIG_DIR', 'GH_TOKEN', 'GITHUB_TOKEN']),
  ])
    if (process.env[name]) env[name] = process.env[name]
  const command = async (args: string[], timeout = 45_000) => {
    if (!path) return
    const call = exec(path, args, { cwd: homedir(), env, timeout, maxBuffer: 1024 * 1024 })
    call.child.stdin?.end()
    return call.then(
      ({ stdout }) => stdout.trim(),
      () => undefined,
    )
  }
  async function status(): Promise<CLIStatus> {
    if (!path) return 'missing'
    const result = await command(['auth', 'status', '--hostname', hostname], 10000)
    return result === undefined ? 'unverified' : 'ready'
  }
  async function create({ title, body }: Draft, asDraft = true) {
    const result = await command(
      lab
        ? [
            'mr',
            'create',
            '--draft',
            '--repo',
            repo,
            '--source-branch',
            dest.branch,
            '--target-branch',
            dest.base,
            '--title',
            title,
            '--description',
            body,
            '--push=false',
            '--yes',
          ]
        : [
            'pr',
            'create',
            ...(asDraft ? ['--draft'] : []),
            '--repo',
            repo,
            '--base',
            dest.base,
            '--head',
            dest.branch,
            '--title',
            title,
            '--body',
            body,
          ],
    )
    // glab may print a summary before the URL. Only accept a standalone
    // canonical link in the expected project, never free-form CLI output.
    return requestLink(dest, result?.split(/\r?\n/).at(-1)?.trim())
  }
  async function existing() {
    const result = await command(
      lab
        ? [
            'mr',
            'list',
            '--repo',
            repo,
            '--source-branch',
            dest.branch,
            '--target-branch',
            dest.base,
            '--output',
            'json',
          ]
        : [
            'pr',
            'list',
            '--repo',
            repo,
            '--head',
            dest.branch,
            '--base',
            dest.base,
            '--json',
            'url,isDraft,isCrossRepository',
          ],
    )
    const failure = 'Could not verify existing requests. Check ' + dest.host + ' before retrying.'
    try {
      const rows = JSON.parse(result || '')
      if (!Array.isArray(rows)) throw Error()
      if (!rows.length) return
      const [row] = rows
      const url = requestLink(dest, lab ? row.web_url : row.url)
      if (
        !url ||
        rows.length !== 1 ||
        (lab ? row.source_project_id !== row.target_project_id : row.isCrossRepository)
      )
        throw Error()
      return { url, draft: (lab ? row.draft : row.isDraft) === true }
    } catch {
      throw Error(failure)
    }
  }
  return { status, create, existing }
}
