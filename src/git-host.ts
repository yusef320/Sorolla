export type Destination = { host: 'GitHub' | 'GitLab'; repo: string }
export type Publication = Destination & { requestNumber?: string }

// Parse the original spelling, before a URL parser can normalize traversal,
// credentials or ambiguous paths. Only GitLab allows nested namespaces.
export function destination(remote: string): Destination | undefined {
  const match =
    /^(?:(?:https:\/\/|ssh:\/\/git@)(github|gitlab)\.com\/|git@(github|gitlab)\.com:)([\w.\/-]+)$/.exec(
      remote,
    )
  if (!match) return
  const host = (match[1] || match[2]) === 'github' ? 'GitHub' : 'GitLab'
  const repo = match[3].replace(/\.git$/, '')
  const parts = repo.split('/')
  if (
    parts.length < 2 ||
    (host === 'GitHub' && parts.length !== 2) ||
    parts.some((p) => !p || p === '.' || p === '..' || p === '-' || p.endsWith('.git'))
  )
    return
  return { host, repo }
}

export function sameDestination(a?: Destination, b?: Destination) {
  return !!a && !!b && a.host === b.host && a.repo === b.repo
}

export const repositoryURL = (dest: Destination) =>
  'https://' + dest.host.toLowerCase() + '.com/' + dest.repo

const requestPrefix = (dest: Destination) =>
  repositoryURL(dest) + (dest.host === 'GitLab' ? '/-/merge_requests/' : '/pull/')

export function requestLink(dest: Destination, candidate: unknown) {
  const prefix = requestPrefix(dest)
  if (
    typeof candidate === 'string' &&
    candidate.startsWith(prefix) &&
    /^[1-9]\d*$/.test(candidate.slice(prefix.length))
  )
    return candidate
}

// A library can be imported or edited outside Sorolla. Reconstruct links from
// whitelisted components on every open, never from a saved or supplied URL.
export function publicationURL(data: Publication, branch?: string) {
  const invalid = 'This coding link is unavailable. Check the project on GitHub or GitLab.'
  if (!(data?.host === 'GitHub' || data?.host === 'GitLab') || typeof data.repo !== 'string')
    throw Error(invalid)
  const root = repositoryURL(data)
  if (!sameDestination(destination(root), data)) throw Error(invalid)
  if (branch !== undefined) {
    if (
      typeof branch !== 'string' ||
      !/^(?:sorolla|codex)\/[a-z0-9][a-z0-9-]{0,39}-[a-f0-9]{8}$/.test(branch)
    )
      throw Error(invalid)
    return root + (data.host === 'GitLab' ? '/-/tree/' : '/tree/') + branch
  }
  if (typeof data.requestNumber !== 'string' || !/^[1-9]\d{0,18}$/.test(data.requestNumber))
    throw Error(invalid)
  return requestPrefix(data) + data.requestNumber
}
