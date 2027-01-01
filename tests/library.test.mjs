import test from 'node:test'
import assert from 'node:assert/strict'
import { build } from 'esbuild'

// No Electron, DOM, provider credentials or native window.
const result = await build({
  entryPoints: ['src/library.ts'],
  loader: { '.jpg': 'empty', '.png': 'empty' },
  platform: 'node',
  bundle: true,
  write: false,
  format: 'esm',
})
const library = await import(
  'data:text/javascript;base64,' + Buffer.from(result.outputFiles[0].contents).toString('base64')
)
const { canRemoveFolder, folderContents, folderLabel, moveDesign, removeChat, removeDesign, removeFolder } =
  library

const slot = () => ({
  id: 'slot',
  name: 'Untitled',
  kind: 'free',
  frames: [{ id: 'blank', html: '<html><body></body></html>', pins: [] }],
})
const design = (id, html = '') => ({
  id,
  name: id,
  kind: 'poster',
  updatedAt: 1,
  frames: [{ id: id + '-frame', html, pins: [] }],
})
const chat = (id, designId, extra) => ({
  id,
  designId,
  name: id,
  provider: 'Codex',
  model: '',
  messages: [{ role: 'user', text: 'Hi' }],
  draft: '',
  ...extra,
})
function folder(id, designs, chats) {
  return {
    id,
    name: id,
    data: { designs, assets: [], styles: [] },
    active: designs[0].id,
    chats,
    thread: chats[0].id,
  }
}

test('Contents hide untouched placeholders and keep every conversation reachable', () => {
  const space = folder(
    'one',
    [slot(), design('poster')],
    [
      chat('blank', 'slot', { messages: [] }),
      chat('first', 'poster'),
      chat('second', 'poster'),
      chat('orphan', 'gone'),
      chat('unused', 'gone', { messages: [] }),
      chat('draft', 'poster', { creating: 'slides' }),
    ],
  )
  const { designs, drafts, chats, loose } = folderContents(space)
  assert.deepEqual(
    designs.map((d) => d.id),
    ['poster'],
  )
  assert.deepEqual(
    chats.get('poster').map((c) => c.id),
    ['first', 'second'],
  )
  assert.deepEqual(
    [drafts, loose].map((list) => list.map((c) => c.id)),
    [['draft'], ['orphan']],
  )
  // A design someone already talked about is no longer an empty slot.
  space.chats[0].messages.push({ role: 'user', text: 'Make a poster' })
  assert.equal(folderContents(space).designs.length, 2)
})

test('Labels name the repository only where it helps', () => {
  const local = { id: 'a', name: 'Personal', path: '', workspaces: [{ id: 's', name: 'Studio' }] }
  const repo = { id: 'b', name: 'acme', path: '/acme', workspaces: [{ id: 'm', name: 'Main' }] }
  assert.deepEqual(folderLabel(local, local.workspaces[0], [local, repo]), { name: 'Studio' })
  assert.deepEqual(folderLabel(repo, repo.workspaces[0], [local, repo]), { name: 'acme' })
  repo.workspaces.push({ id: 'n', name: 'Site' })
  assert.deepEqual(folderLabel(repo, repo.workspaces[1], [local, repo]), { name: 'Site', parent: 'acme' })
})

test('Removing a design activates an open neighbor and never empties the folder', () => {
  const space = folder('one', [design('a'), design('b'), design('c')], [chat('ca', 'a'), chat('cc', 'c')])
  space.hidden = ['b']
  removeDesign(space, 'a', slot)
  assert.equal(space.active, 'c')
  assert.equal(space.thread, 'cc')
  assert.deepEqual(space.hidden, ['b'])
  assert.ok(space.chats.some((c) => c.id === 'ca'))
  removeDesign(space, 'b', slot)
  removeDesign(space, 'c', slot)
  assert.deepEqual(
    space.data.designs.map((d) => d.id),
    ['slot'],
  )
  assert.equal(space.active, 'slot')
  assert.ok(space.chats.some((c) => c.id === space.thread && c.designId === 'slot'))
})

test('Removing the open chat falls back to another chat, or starts one', () => {
  const space = folder('one', [design('a')], [chat('x', 'a'), chat('y', 'a')])
  space.designThreads = { a: 'x' }
  removeChat(space, 'x')
  assert.equal(space.thread, 'y')
  removeChat(space, 'y')
  assert.equal(space.chats.length, 1)
  assert.equal(space.thread, space.chats[0].id)
  assert.deepEqual(space.chats[0].messages, [])
})

test('Folder removal keeps one folder and the personal project', () => {
  const a = folder('a', [design('a1')], [chat('ca', 'a1')])
  const b = folder('b', [design('b1')], [chat('cb', 'b1')])
  const state = {
    current: 'b',
    projects: [
      { id: 'local', path: '', name: 'Personal', workspaces: [a] },
      { id: 'repo', path: '/repo', name: 'repo', workspaces: [b] },
    ],
  }
  assert.equal(canRemoveFolder(state.projects, 'a'), false)
  assert.equal(removeFolder(state, 'a', state.projects), false)
  assert.equal(removeFolder(state, 'b', state.projects), true)
  assert.equal(state.current, 'a')
  assert.deepEqual(
    state.projects.map((p) => p.id),
    ['local'],
  )
})

test('undo after reopening a project preserves both versions with just one writer', () => {
  const a = folder('a', [design('a1')], [chat('ca', 'a1')])
  const b = folder('b', [design('b1')], [chat('cb', 'b1', { draft: 'Private draft' })])
  const local = { id: 'local', path: '', name: 'Personal', workspaces: [a] }
  const before = { id: 'old', path: '/repo', name: 'Repo', storage: 'file', workspaces: [b] }
  const state = { current: 'b', projects: [local, structuredClone(before)] }
  assert.equal(removeFolder(state, 'b', state.projects), true)
  const reopened = { ...before, id: 'new', workspaces: [folder('c', [design('c1')], [chat('cc', 'c1')])] }
  state.projects.push(reopened)
  state.current = 'c'
  assert.equal(library.restoreFolder(state, before, 'b', 1), 'local')
  assert.deepEqual(
    state.projects.filter((p) => p.path === '/repo'),
    [reopened],
  )
  assert.equal(state.current, 'c')
  const recovered = library.findFolder(state, 'b')
  assert.equal(recovered.project.path, '')
  assert.equal(recovered.project.storage, 'local')
  assert.deepEqual(recovered.space, b)
  assert.equal(canRemoveFolder(state.projects, 'a'), false)
  assert.equal(removeFolder(state, 'b', state.projects), true)
  assert.equal(removeFolder(state, 'c', state.projects), true)
  library.restoreFolder(state, before, 'b', 1)
  assert.deepEqual(state.projects, [local, before])
})

test('A moved design takes its chats, images, media and versions and leaves shared images behind', () => {
  const picture = { id: 'photo', name: 'Photo', data: 'data:image/png;base64,AA' }
  const from = folder(
    'from',
    [design('a', '<img src="@asset(photo)">'), design('b')],
    [
      chat('ca', 'a', {
        referenceDesign: 'b',
        attachments: [
          { kind: 'frame', id: 'a-frame' },
          { kind: 'frame', id: 'b-frame' },
        ],
      }),
      chat('cb', 'b'),
      chat('making', 'a', { creating: 'slides' }),
    ],
  )
  from.data.assets = [picture, { id: 'other', data: '' }]
  from.versions = {
    items: [
      { id: 'v1', design: 'a', time: 5, html: ['<img src="', { media: 'big' }, '">'] },
      { id: 'v2', design: 'b', time: 4, html: '' },
    ],
    media: { big: 'data:image/png;base64,BB' },
  }
  from.media = [
    { id: 'm1', design: 'a' },
    { id: 'm2', design: 'b' },
  ]
  from.activeVideo = { a: 'm1' }
  const brand = { name: 'House', follow: true }
  const to = folder('to', [slot()], [chat('empty', 'slot', { messages: [] })])
  to.data.brand = brand

  const moved = moveDesign(from, to, 'a', slot)
  assert.deepEqual(moved.assets, [picture])
  assert.deepEqual(
    to.data.designs.map((d) => d.id),
    ['a'],
  )
  assert.equal(to.data.designs[0].useSystem, false, 'the look never changes by moving')
  assert.deepEqual([to.active, to.thread], ['a', 'ca'])
  assert.deepEqual(
    to.chats.map((c) => c.id),
    ['ca'],
  )
  assert.equal(to.chats[0].referenceDesign, undefined)
  assert.deepEqual(
    to.chats[0].attachments.map((a) => a.id),
    ['a-frame'],
  )
  assert.deepEqual(
    to.versions.items.map((v) => v.id),
    ['v1'],
  )
  assert.equal(to.versions.media.big, 'data:image/png;base64,BB')
  assert.deepEqual([to.media.map((m) => m.id), to.activeVideo], [['m1'], { a: 'm1' }])

  assert.equal(from.active, 'b')
  assert.equal(from.thread, 'cb')
  assert.deepEqual(
    from.chats.map((c) => c.id),
    ['cb', 'making'],
  )
  assert.equal(from.data.assets.length, 2)
  assert.deepEqual(
    from.versions.items.map((v) => v.id),
    ['v2'],
  )
  assert.equal(moveDesign(from, from, 'b', slot), undefined)
})

test('A moved Claude design brings the images in its project files', () => {
  const from = folder('from', [design('a'), design('b')], [chat('ca', 'a'), chat('cb', 'b')])
  from.data.designs[0].claude = { files: { '_blobs/one': { asset: 'photo' }, 'README.md': { text: '' } } }
  from.data.assets = [
    { id: 'photo', name: 'Photo', data: '' },
    { id: 'other', name: 'Other', data: '' },
  ]
  const to = folder('to', [design('c')], [chat('cc', 'c')])
  moveDesign(from, to, 'a')
  assert.deepEqual(
    to.data.assets.map((a) => a.id),
    ['photo'],
  )
})
