import assert from 'node:assert/strict'
import test from 'node:test'
import { build } from 'esbuild'

const output = await build({ entryPoints: ['src/recommend.ts'], bundle: true, write: false, format: 'esm' })
const { recommend, infer } = await import(
  'data:text/javascript;base64,' + Buffer.from(output.outputFiles[0].contents).toString('base64')
)

test('New design suggests each editor from a natural brief', () => {
  for (const [idea, kind] of [
    ['A pitch deck for a new mobile app', 'slides'],
    ['Build a responsive landing page for a deck-building game', 'website'],
    ['Annual report for our e-commerce site', 'document'],
    ['A one-pager on last quarter’s report', 'brief'],
    ['An interactive prototype with a signup flow', 'prototype'],
    ['A phone mockup of the video library', 'mockup'],
    ['A concert poster with an Instagram handle', 'poster'],
    ['An Instagram post for the next event', 'social'],
    ['An animated brand intro', 'motion'],
    ['A video of waves breaking in Valencia', 'video'],
    ['Create a cinematic trailer for an app', 'video'],
    ['A looping video of a record spinning', 'video'],
    ['A 15-second Instagram reel', 'video'],
    ['Haz un vídeo de la playa', 'video'],
    ['A video game website', 'website'],
    ['Mood board with photos and annotations', 'free'],
    ['Haz una presentación con 7 diapositivas', 'slides'],
    ['Una página web para el congreso', 'website'],
    ['Quiero un prototipo de la aplicación', 'prototype'],
    ['A booking app for iOS', 'mockup'],
    ['Not a website, a handout', 'brief'],
  ])
    assert.equal(recommend(idea), kind, idea)
})

test('Uncertain briefs stay local for clarification', () => {
  for (const idea of [
    '',
    'Help with a launch',
    'a deck or a poster',
    'slides/website',
    'animation or video',
    '¿Una presentación o una animación?',
    'An apple orchard for the community',
  ])
    assert.equal(recommend(idea), undefined, idea)
})

test('A brief always settles on a format, its device and its size', () => {
  for (const [idea, expected] of [
    ['', { kind: 'website' }],
    ['Something for my bakery', { kind: 'website' }],
    ['a deck or a poster', { kind: 'slides' }],
    ['¿Una presentación o una animación?', { kind: 'slides' }],
    ['An analytics dashboard for a gym', { kind: 'mockup', device: 'macbook' }],
    ['Un panel de control para una clínica', { kind: 'mockup', device: 'macbook' }],
    ['A mobile dashboard', { kind: 'mockup' }],
    ['An iPad app for sketching', { kind: 'mockup', device: 'ipad' }],
    ['An Android app for runners', { kind: 'mockup', device: 'none' }],
    ['A clickable prototype of an iPhone app', { kind: 'prototype', device: 'none' }],
    ['A mobile and PC prototype', { kind: 'prototype', device: 'none' }],
    ['A desktop prototype for invoicing', { kind: 'prototype', device: 'none', size: [1440, 900] }],
    ['An app screen at 412 x 915', { kind: 'mockup', device: 'none', size: [412, 915] }],
    ['An Instagram story for the sale', { kind: 'social', size: [1080, 1920] }],
    ['Una historia de Instagram', { kind: 'social', size: [1080, 1920] }],
    ['A LinkedIn post on hiring', { kind: 'social', size: [1200, 628] }],
    ['An Instagram post', { kind: 'social' }],
    ['A social post that tells our story', { kind: 'social' }],
    ['Slides in 4:3 about bees', { kind: 'slides', size: [1024, 768] }],
    ['An A3 poster', { kind: 'poster', size: [1080, 1528] }],
    ['A landscape poster', { kind: 'poster', size: [1520, 1080] }],
    ['A wedding invitation', { kind: 'poster' }],
    ['An A4 one-pager', { kind: 'brief', size: [794, 1123] }],
    ['My resume', { kind: 'brief' }],
    ['Un logotipo para una panadería', { kind: 'free' }],
    ['A banner at 1600x400', { kind: 'social', size: [1600, 400] }],
    ['A 1920x1080 video of the sea', { kind: 'video' }],
    ['A poster 9000 x 12', { kind: 'poster' }],
  ])
    assert.deepEqual(infer(idea), expected, idea)
})
