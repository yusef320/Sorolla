import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const { version } = JSON.parse(readFileSync('package.json', 'utf8'))
if (!/^\d+\.\d+\.\d+$/.test(version)) throw Error('Use a numeric release version')
export const bundle = resolve('release', version, 'Sorolla.app')
export const screenshots = resolve('screenshots', version.replaceAll('.', ''))
