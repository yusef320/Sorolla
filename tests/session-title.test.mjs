import { test } from 'node:test'
import assert from 'node:assert/strict'
import { build } from 'esbuild'

const output = await build({
  stdin: {
    contents: "export * from './src/session-title'",
    resolveDir: process.cwd(),
  },
  bundle: true,
  write: false,
  format: 'esm',
})
const { chatTitle, nameSession, uniqueTitle, needsTitle, suggestedTitle, systemChatTitle } = await import(
  'data:text/javascript;base64,' + Buffer.from(output.outputFiles[0].contents).toString('base64')
)

test('Session names retain the task, language and complete characters', () => {
  for (const [input, expected] of [
    ['Hey, could you please refine the sidebar? Then test it.', 'Refine the sidebar'],
    ['¿Podrías revisar la tipografía? Gracias.', 'Revisar la tipografía'],
    ['I’d like to make an iOS prototype. Keep it compact.', 'Make an iOS prototype'],
    ['**iPhone checkout**', 'iPhone checkout'],
    ['polish settings for v2.1. Use our tokens.', 'Polish settings for v2.1'],
    ['Review the format and explain the sample presentation', 'Review the format and explain the sample'],
    ['Launch\u202edraft with a logo for the conference', 'Launch draft with a logo'],
    ['###', 'New chat'],
  ])
    assert.equal(chatTitle(input), expected)
  const long = chatTitle('a'.repeat(51) + '👩🏽‍💻')
  assert.equal(long, 'A' + 'a'.repeat(50))
})

test('Generated and coding titles disambiguate within a folder and respect manual names', () => {
  const subject = { id: 'target', name: 'New chat' }
  const chats = [{ id: 'first', name: 'Launch page' }, { id: 'next', name: 'Launch Page 2' }, subject]
  nameSession(chats, subject, 'New Chat', 'Launch page')
  assert.equal(subject.name, 'Launch page 3')
  nameSession(chats, subject, 'Launch page')
  assert.equal(subject.name, 'Launch page 3')
  nameSession(chats, subject, 'Untitled design')
  assert.equal(subject.name, 'Launch page 3')
  subject.renamed = true
  nameSession(chats, subject, 'A different idea')
  assert.equal(subject.name, 'Launch page 3')
  assert.equal(
    uniqueTitle([{ id: 'first', name: 'Implement Demo' }], 'other', 'Implement Demo'),
    'Implement Demo 2',
  )
})

test('Only the first successful turn can replace the temporary prompt title', () => {
  const subject = { id: 'target', name: 'New chat', messages: [] }
  const chats = [subject]
  nameSession(chats, subject, '¿Podrías revisar la tipografía de la página de inicio?')
  assert.equal(subject.name, 'Revisar la tipografía de la página')
  subject.messages.push({ role: 'error' }, { role: 'assistant', skipped: true })
  assert.equal(needsTitle(subject), true)
  nameSession(chats, subject, suggestedTitle('Tipografía de portada'))
  assert.equal(subject.name, 'Tipografía de portada')
  subject.messages.push({ role: 'assistant' })
  subject.historyThrough = subject.messages.length
  assert.equal(needsTitle(subject), false)
  assert.equal(needsTitle({ renamed: true, messages: [] }), false)
  assert.equal(suggestedTitle('配色の見直し'), '配色の見直し')
  for (const bad of [
    null,
    42,
    [],
    {},
    'Title',
    '…',
    'a'.repeat(101),
    'Hi\rhey',
    '<b>test',
    'https://test',
    'a@example.com',
    'abc\u202ed',
  ])
    assert.equal(suggestedTitle(bad), undefined)
})

test('System switcher keeps the first successful title, with local fallbacks for older chats', () => {
  const user = { role: 'user', text: 'Can you fix the palette?' }
  const error = { role: 'assistant', problem: true, title: 'Discarded' }
  const assistant = { role: 'assistant', title: 'Palette contrast' }
  assert.equal(systemChatTitle([], 'My draft'), 'My draft')
  assert.equal(systemChatTitle([user, error]), 'Fix the palette')
  assert.equal(
    systemChatTitle([user, error, user, assistant, user, { ...assistant, title: 'Next task' }]),
    'Palette contrast',
  )
  assert.equal(systemChatTitle([user, { role: 'assistant' }, user, assistant]), 'Fix the palette')
})
