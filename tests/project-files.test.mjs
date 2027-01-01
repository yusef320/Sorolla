import test from 'node:test'
import assert from 'node:assert/strict'
import {
  mkdtempSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  readdirSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { projectFiles } from '../desktop/project-files.ts'

function fixture(t) {
  const home = realpathSync(mkdtempSync(join(tmpdir(), 'sorolla-project-')))
  t.after(() => rmSync(home, { recursive: true, force: true }))
  const path = join(home, 'App')
  mkdirSync(path)
  const project = {
    path,
    name: 'App',
    storage: 'file',
    brand: { name: 'App system' },
    workspaces: [
      {
        name: 'Main',
        active: 'a',
        data: { designs: [{ id: 'a', name: 'First' }] },
        chats: [{ draft: 'Private' }],
      },
    ],
  }
  return {
    path,
    home,
    files: projectFiles(home),
    project,
    state: { projects: [project] },
    file: join(path, 'sorolla.json'),
  }
}
test('only approved projects write, and each workspace reopens its own designs without chats', (t) => {
  const { path, home, files, project, state, file } = fixture(t)
  assert.equal(files.approved(path), false)
  assert.match(files.save(state), /Open the project/)
  assert.deepEqual(readdirSync(path), [])
  files.open(path, 'personal', 'file')
  assert.equal(files.approved(path), true)
  assert.equal(files.save(state), '')
  assert.doesNotMatch(readFileSync(file, 'utf8'), /Private|chats/)
  project.workspaces[0].name = 'Updated'
  assert.equal(files.save(state), '')
  const second = projectFiles(home)
  assert.equal(second.approved(path), true)
  assert.equal(second.open(path, 'other', 'file'), undefined)
  project.areaId = 'other'
  project.workspaces[0].name = 'Other'
  assert.equal(second.save(state), '')
  const stored = JSON.parse(second.open(path, 'personal', 'file'))
  assert.equal(stored.workspaces[0].name, 'Updated')
  assert.equal(stored.brand.name, 'App system')
  assert.equal(JSON.parse(second.open(path, 'other', 'file')).workspaces[0].name, 'Other')
})
test('unrecognized edits and symbolic links are left alone', (t) => {
  const { path, home, files, project, state, file } = fixture(t)
  files.open(path, 'personal', 'file')
  files.save(state)
  writeFileSync(file, 'foreign')
  assert.throws(() => files.open(path, 'personal', 'file'), /changed outside/)
  project.name = 'Changed'
  project.workspaces[0].name = 'New'
  assert.match(files.save(state), /Saved in Sorolla only/)
  assert.equal(readFileSync(file, 'utf8'), 'foreign')
  rmSync(file)
  symlinkSync(home, file)
  assert.throws(() => files.open(path, 'personal', 'file'), /left untouched/)
  assert.match(files.save(state), /left untouched/)
})

test('a chat-only save detects a missing or externally changed project copy', (t) => {
  const { path, files, project, state, file } = fixture(t)
  files.open(path, 'personal', 'file')
  assert.equal(files.save(state), '')
  const original = readFileSync(file, 'utf8')
  project.workspaces[0].chats[0].draft = 'Private change'
  const foreign = original.replace('First', 'Other')
  writeFileSync(file, foreign)
  assert.match(files.save(state), /changed outside/)
  assert.equal(readFileSync(file, 'utf8'), foreign)
  rmSync(file)
  assert.equal(files.save(state), '')
  assert.equal(readFileSync(file, 'utf8'), original)
})

test('duplicate links never compete for the same file or block other project copies', (t) => {
  const { path, files, project, state, file } = fixture(t)
  files.open(path, 'personal', 'file')
  assert.equal(files.save(state), '')
  const original = readFileSync(file, 'utf8')
  project.workspaces[0].name = 'Older project'
  const duplicate = structuredClone(project)
  duplicate.workspaces[0].name = 'Reopened project'
  files.open(path, 'other', 'file')
  state.projects.push(duplicate, { ...project, areaId: 'other' })
  assert.match(files.save(state), /same project file/)
  assert.equal(readFileSync(file, 'utf8'), original)
  assert.match(files.open(path, 'other', 'file'), /Older project/)
  project.storage = 'local'
  assert.equal(files.save(state), '')
  assert.match(readFileSync(file, 'utf8'), /Reopened project/)
})

test('Default and legacy projects stay local, and disabling a copy leaves its last version intact', (t) => {
  const { path, files, project, state, file } = fixture(t)
  delete project.storage
  project.onDisk = true
  files.open(path, 'personal')
  assert.equal(files.save(state), '')
  assert.deepEqual(readdirSync(path), [])
  mkdirSync(join(path, '.design'))
  const legacy = join(path, '.design', 'sorolla.json')
  writeFileSync(legacy, 'old snapshot')
  project.storage = 'file'
  project.systemEditor = { brief: 'Private draft' }
  project.workspaces[0].systemEditor = { turns: [{ text: 'Private discussion' }] }
  assert.equal(files.save(state), '')
  const saved = readFileSync(file, 'utf8')
  assert.doesNotMatch(saved, /Private|systemEditor/)
  project.storage = 'local'
  project.workspaces[0].name = 'Local edit'
  assert.equal(files.save(state), '')
  assert.equal(readFileSync(file, 'utf8'), saved)
  assert.equal(readFileSync(legacy, 'utf8'), 'old snapshot')
  assert.equal(files.open(path, 'personal'), undefined)
  assert.equal(files.open(path, 'personal', 'restore'), saved)
  assert.equal(files.open(path, 'personal', 'file'), saved)
})
test('unrelated sorolla.json files never block local linking or get overwritten', (t) => {
  const { path, files, state, file } = fixture(t)
  writeFileSync(file, 'already here')
  assert.equal(files.open(path, 'personal'), undefined)
  assert.match(files.save(state), /left untouched/)
  assert.equal(readFileSync(file, 'utf8'), 'already here')
})
