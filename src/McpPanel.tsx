import { useEffect, useRef, useState, type ReactNode } from 'react'
import {
  ArrowLeft,
  CircleAlert,
  Globe,
  LoaderCircle,
  Pencil,
  Plug,
  Plus,
  Search,
  Terminal,
  Trash2,
} from 'lucide-react'
import { Btn } from './ui'
import { cleanError } from './store'
import type { MCPConfig, MCPServer, MCPTool } from './mcp-types'
import './mcp.css'

type ServerKind = MCPConfig['transport']
const choices = {
  http: ['Server URL', 'Connect a remote MCP service for coding agents'],
  stdio: ['Local server', 'Run a trusted MCP program on this Mac for coding agents'],
} as const
const endpoint = (s: MCPServer) =>
  s.transport === 'http' ? s.url : [s.command, ...(s.args || [])].join(' ')

function Badge({ kind }: { kind: ServerKind }) {
  return (
    <span aria-hidden className={'mcp-badge mcp-' + kind}>
      {kind === 'http' ? <Globe size={17} /> : <Terminal size={17} />}
    </span>
  )
}

function Problem({ children }: { children: string }) {
  return children ? (
    <div className="mcp-problem" role="alert">
      <CircleAlert size={15} />
      <span>{children}</span>
    </div>
  ) : null
}

function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return (
    <label className="mcp-field">
      <span>{label}</span>
      {children}
      {hint && <small>{hint}</small>}
    </label>
  )
}

function Section({
  title,
  back,
  busy = false,
  children,
}: {
  title: string
  back: () => void
  busy?: boolean
  children: ReactNode
}) {
  const head = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    head.current?.focus({ preventScroll: true })
    head.current?.closest('.pref-body,.mcp-body')?.scrollTo(0, 0)
  }, [title])
  return (
    <div className="mcp-stage">
      <div className="mcp-nav">
        <Btn title="Back" onClick={back} disabled={busy}>
          <ArrowLeft size={17} />
        </Btn>
        <h3 ref={head} tabIndex={-1}>
          {title}
        </h3>
      </div>
      {children}
    </div>
  )
}

function Setup({
  kind,
  saved,
  done,
  back,
}: {
  kind: ServerKind
  saved?: MCPServer
  done: (s?: MCPServer) => void
  back: () => void
}) {
  const local = kind === 'stdio'
  const [name, setName] = useState(saved?.name ?? '')
  const [url, setUrl] = useState(saved?.url ?? '')
  const [command, setCommand] = useState(saved?.command ?? '')
  const [args, setArgs] = useState(saved?.args?.join('\n') ?? '')
  const [env, setEnv] = useState(saved?.envKey ?? '')
  const [secret, setSecret] = useState('')
  const [approved, allow] = useState(false)
  const [discard, clear] = useState(false)
  const [deleting, confirm] = useState(false)
  const [busy, work] = useState(false)
  const [error, warn] = useState('')
  const launch = args.split('\n').filter((a) => a.trim().length)
  const changed =
    saved &&
    (local
      ? command.trim() !== saved.command ||
        JSON.stringify(launch) !== JSON.stringify(saved.args ?? []) ||
        env.trim() !== (saved.envKey ?? '')
      : saved.url !== url.trim())
  const canReuse = saved?.hasSecret && !changed && !discard
  const invalid = (!local && !url.trim()) || (local && !command.trim()) || (local && !approved)
  function resetApproval() {
    allow(false)
    setSecret('')
  }
  async function save() {
    if (invalid || busy) return
    work(true)
    warn('')
    try {
      let label = name.trim()
      if (!label && kind === 'http') {
        try {
          label = new URL(url.trim()).hostname
        } catch {
          throw Error('Paste a full server URL, including https://.')
        }
      }
      const config: MCPConfig = {
        id: saved?.id,
        name: label || command.trim().split('/').pop() || choices[kind][0],
        transport: kind,
        ...(kind === 'http' ? { url: url.trim() } : { approved }),
        ...(local ? { command: command.trim(), args: launch, envKey: env.trim() || undefined } : {}),
        secret: secret.trim() || (canReuse ? undefined : ''),
      }
      const server = await window.studio.mcp.save(config)
      setSecret('')
      done(server)
    } catch (e) {
      warn(cleanError(e))
    } finally {
      work(false)
    }
  }
  async function remove() {
    if (!saved || busy) return
    work(true)
    try {
      await window.studio.mcp.remove(saved.id)
      done()
    } catch (e) {
      warn(cleanError(e))
    } finally {
      work(false)
    }
  }
  const auth = local ? 'Secret value' : 'Access token'
  const password = (
    <Field
      label={auth + ' (optional)'}
      hint={kind === 'http' ? 'Only bearer tokens are supported for sign-in.' : undefined}
    >
      <input
        type="password"
        maxLength={8192}
        autoComplete="off"
        spellCheck={false}
        aria-label={auth}
        placeholder={canReuse ? 'Leave blank to keep the saved key' : undefined}
        value={secret}
        onChange={(e) => {
          setSecret(e.target.value)
          clear(false)
        }}
      />
      {saved?.hasSecret && !secret && (
        <small>
          {changed ? (
            'Changing the destination clears the saved secret. Enter a new one if needed.'
          ) : (
            <Btn
              title={discard ? 'Keep saved secret' : 'Clear saved secret'}
              onClick={(e) => {
                e.preventDefault()
                clear(!discard)
              }}
            >
              {discard ? 'Keep saved secret' : 'Clear saved secret'}
            </Btn>
          )}
        </small>
      )}
    </Field>
  )
  return (
    <Section title={saved ? 'Edit connection' : choices[kind][0]} back={back} busy={busy}>
      <fieldset className="mcp-form" disabled={busy}>
        {local ? (
          <>
            <Field label="Program" hint="Use an absolute path, uvx or npx.">
              <input
                spellCheck={false}
                placeholder="/path/to/server"
                value={command}
                onChange={(e) => {
                  setCommand(e.target.value)
                  resetApproval()
                }}
              />
            </Field>
            <Field label="Arguments" hint="One per line. Put secrets in the separate field below.">
              <textarea
                aria-label="Arguments"
                spellCheck={false}
                rows={2}
                value={args}
                onChange={(e) => {
                  setArgs(e.target.value)
                  resetApproval()
                }}
              />
            </Field>
          </>
        ) : (
          <Field label="MCP server URL">
            <input
              autoComplete="off"
              aria-label="MCP server URL"
              type="url"
              spellCheck={false}
              placeholder="https://example.com/mcp"
              value={url}
              onChange={(e) => {
                setUrl(e.target.value)
                setSecret('')
              }}
            />
          </Field>
        )}
        <Field label="Name">
          <input
            maxLength={60}
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Optional"
          />
        </Field>
        {local ? (
          <details open={!!saved?.envKey}>
            <summary>Authentication</summary>
            <Field label="Environment variable">
              <input
                spellCheck={false}
                placeholder="SERVICE_API_KEY"
                value={env}
                onChange={(e) => {
                  setEnv(e.target.value)
                  resetApproval()
                }}
              />
            </Field>
            {password}
          </details>
        ) : (
          password
        )}
        {local && (
          <label className="mcp-trust">
            <input type="checkbox" checked={approved} onChange={(e) => allow(e.target.checked)} />
            <span>
              I trust this program to run on my Mac with my file access.
              <small>Coding agents and tool inspection can download code and start the program.</small>
            </span>
          </label>
        )}
        {error && <Problem>{error}</Problem>}
        {deleting ? (
          <div className="mcp-actions">
            <span>Remove this connection and its saved secret?</span>
            <Btn title="Cancel" onClick={() => confirm(false)}>
              Cancel
            </Btn>
            <Btn title="Confirm removal" className="mcp-danger" onClick={remove}>
              Remove
            </Btn>
          </div>
        ) : (
          <div className="mcp-actions">
            {saved && (
              <Btn title="Remove connection" className="mcp-danger" onClick={() => confirm(true)}>
                <Trash2 size={14} />
                Remove
              </Btn>
            )}
            <span className="grow" />
            <Btn title="Cancel" onClick={back}>
              Cancel
            </Btn>
            <Btn title="Save connection" className="primary" onClick={save} disabled={invalid}>
              Save connection
            </Btn>
          </div>
        )}
      </fieldset>
    </Section>
  )
}

const titleOf = (name: string) =>
  name
    .replace(/[_-]/g, ' ')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/^./, (c) => c.toUpperCase())

type Listing = { server: MCPServer; tools?: MCPTool[]; error?: string }

function Browse({ server, tools, error, back, edit }: Listing & { back: () => void; edit: () => void }) {
  const [query, filter] = useState('')
  const filtered = tools?.filter((t) =>
    (t.name + ' ' + titleOf(t.name) + ' ' + t.description)
      .toLowerCase()
      .includes(query.trim().toLowerCase()),
  )
  return (
    <Section title={server.name} back={back}>
      {error ? (
        <>
          <Problem>{error}</Problem>
          <Btn title="Edit connection" onClick={edit}>
            Edit connection
          </Btn>
        </>
      ) : tools ? (
        <>
          {tools.length ? (
            <div className="mcp-count" role="status">
              {tools.length === 1 ? '1 tool' : tools.length + ' tools'} available to coding agents
            </div>
          ) : (
            <p>No tools found. Check the permissions for this connection.</p>
          )}
          {tools.length > 4 && (
            <div className="mcp-search">
              <Search size={16} />
              <input
                type="search"
                aria-label="Search tools"
                placeholder="Search tools"
                value={query}
                onChange={(e) => filter(e.target.value)}
              />
            </div>
          )}
          {filtered?.length === 0 && !!tools.length && <p>No matching tools</p>}
          {filtered?.map((t) => (
            <div title={t.name} key={t.name} className="mcp-row">
              <span className="mcp-tool">
                <b>{titleOf(t.name)}</b>
                {t.description && <small>{t.description}</small>}
              </span>
            </div>
          ))}
        </>
      ) : (
        <p role="status" className="mcp-wait">
          <LoaderCircle className="mcp-spin" />
          Connecting…
        </p>
      )}
    </Section>
  )
}

function Connections({ children }: { children?: ReactNode }) {
  const [servers, replace] = useState<MCPServer[]>()
  const [error, warn] = useState('')
  const [setup, configure] = useState<{ kind: ServerKind; saved?: MCPServer }>()
  const [browse, open] = useState<Listing>()
  // A local server can start a program. Only a deliberate Browse action may
  // launch it. Ignore a late reply if the user left or picked another server.
  async function load(server: MCPServer) {
    const request = { server }
    open(request)
    try {
      const tools = await window.studio.mcp.tools(server.id)
      open((active) => (active === request ? { server, tools } : active))
    } catch (e) {
      open((active) => (active === request ? { server, error: cleanError(e) } : active))
    }
  }
  const [message, tell] = useState('')
  const [adding, add] = useState(false)
  const home = () => {
    configure(undefined)
    open(undefined)
    tell('')
    add(false)
  }
  useEffect(() => {
    let active = true
    window.studio.mcp
      .list()
      .then((items) => {
        if (active) replace(items)
      })
      .catch((e) => {
        if (active) warn(cleanError(e))
      })
    return () => {
      active = false
    }
  }, [])
  const edit = (s: MCPServer) => {
    configure({ kind: s.transport, saved: s })
    open(undefined)
  }
  if (setup)
    return (
      <Setup
        kind={setup.kind}
        saved={setup.saved}
        back={home}
        done={(saved) => {
          replace([...(saved ? [saved] : []), ...(servers || []).filter((s) => s.id !== setup.saved?.id)])
          home()
          tell(saved ? 'Connection saved.' : 'Connection removed.')
        }}
      />
    )
  if (browse) return <Browse {...browse} back={home} edit={() => edit(browse.server)} />
  if (error)
    return (
      <>
        {children}
        <Problem>{error}</Problem>
      </>
    )
  if (!servers) return <>{children}</>
  const options = (
    <div className="mcp-group">
      {(Object.keys(choices) as ServerKind[]).map((kind) => (
        <Btn
          key={kind}
          title={'Add ' + choices[kind][0]}
          className="mcp-row"
          onClick={() => configure({ kind })}
        >
          <Badge kind={kind} />
          <span>
            <b>{choices[kind][0]}</b>
            <small>{choices[kind][1]}</small>
          </span>
          <Plus size={16} />
        </Btn>
      ))}
    </div>
  )
  if (adding)
    return (
      <Section title="Add connection" back={home}>
        {options}
      </Section>
    )
  return (
    <div className="mcp-index">
      {children}
      <div className="mcp-heading">
        <h3>
          <Plug size={16} aria-hidden="true" />
          MCP servers
        </h3>
        <Btn title="Add connection" onClick={() => add(true)}>
          <Plus size={15} />
          Add connection
        </Btn>
      </div>
      {servers.length ? (
        <div className="mcp-group">
          {servers.map((server) => (
            <div key={server.id} className="mcp-row">
              <Badge kind={server.transport} />
              <span>
                <b>{server.name}</b>
                <small title={endpoint(server)}>{endpoint(server)}</small>
              </span>
              <Btn
                title={'Browse ' + server.name + ' tools'}
                className="mcp-browse"
                onClick={() => void load(server)}
              >
                Browse tools
              </Btn>
              <Btn title={'Edit ' + server.name} onClick={() => edit(server)}>
                <Pencil size={14} />
              </Btn>
            </div>
          ))}
        </div>
      ) : (
        <p className="mcp-empty">Connect a server to give coding agents access to additional tools.</p>
      )}
      {message && <small role="status">{message}</small>}
    </div>
  )
}
export function McpSettings({ children }: { children?: ReactNode }) {
  return (
    <div className="mcp">
      <Connections>{children}</Connections>
    </div>
  )
}
