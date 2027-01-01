import { build } from 'esbuild'

// A new library is empty. Suites that need work to edit start from the sample
// deck, built in the page by the app's own templates.
let templates
async function compileTemplates() {
  const { outputFiles } = await build({
    stdin: {
      contents: `
        import { initial, workspace, chat, activateDesign, replacePlaceholder } from './src/model'
        import { artifact, demoDeck } from './src/templates'
        import { applyBrand } from './src/brand'
        import { addSamples, clearSamples } from './src/examples'
        export { initial, workspace, artifact, addSamples, clearSamples }
        export function forma() {
          const state = initial()
          state.projects[0].workspaces = [workspace('Studio', demoDeck())]
          state.current = state.projects[0].workspaces[0].id
          return state
        }
        // What "Blank canvas" and the old example picker leave in a folder.
        export function add(state, kind, name, { w, h, device, blank, follow = true } = {}) {
          const space = state.projects.flatMap((p) => p.workspaces).find((x) => x.id === state.current)
          const c = space.chats.find((x) => x.id === space.thread)
          const design = artifact(blank && kind !== 'video' ? 'free' : kind, name, w, h, device)
          design.kind = kind
          design.updatedAt = Date.now()
          if (!follow) design.useSystem = false
          else if (space.data.brand?.follow && kind !== 'video') {
            design.useSystem = true
            applyBrand(design, space.data.brand)
          }
          space.data.designs.push(design)
          const thread = chat(c.provider, c.model)
          thread.designId = design.id
          space.chats.unshift(thread)
          activateDesign(space, design.id)
          replacePlaceholder(space)
        }`,
      resolveDir: process.cwd(),
      loader: 'ts',
    },
    bundle: true,
    write: false,
    globalName: 'fixtures',
    loader: { '.jpg': 'dataurl', '.woff2': 'dataurl', '.png': 'dataurl', '.svg': 'dataurl' },
  })
  return outputFiles[0].text
}

export async function fixtures(library = 'forma') {
  return (
    'if (window === window.top) { ' +
    (await (templates ??= compileTemplates())) +
    '\nwindow.fixtures = { ...fixtures, library: ' +
    (library === 'forma' ? 'fixtures.forma' : 'undefined') +
    ' } }'
  )
}

// Observe real autosaves, including debounced drafts. Forcing a save here
// would hide a broken timer or a write that never reached the bridge.
export async function waitForSaved(page) {
  try {
    await page.waitForFunction(() => window.studio.fixture?.isSaved?.())
  } catch (error) {
    const failure = await page.evaluate(() => window.studio.fixture?.saveError?.()).catch(() => '')
    if (failure) throw Error(failure, { cause: error })
    throw error
  }
}

async function change(page, run, args) {
  // Headless checks already install the templates and store probe on every
  // navigation. Native desktop fixtures use the unmodified production bundle.
  if (await page.evaluate(() => !!window.studio.fixture?.isSaved)) await waitForSaved(page)
  else {
    await page.evaluate(await fixtures())
    await page.waitForTimeout(400)
  }
  await page.evaluate(run, args)
  await page.reload()
  await page.locator('.board iframe, main.mq-video-stage').first().waitFor({ state: 'attached' })
}

/** Open Forma in a fresh desktop profile. Leaves any existing library alone. */
export async function openForma(page) {
  await page.locator('.start, .board iframe, main.mq-video-stage').first().waitFor({ state: 'attached' })
  if (!(await page.locator('.start').count())) return
  await change(page, () => window.studio.save(JSON.stringify(window.fixtures.forma())))
}

/** Put a bundled example, or a blank design, in the open folder. */
export async function addDesign(page, kind, name, options = {}) {
  await change(
    page,
    async ([kind, name, options]) => {
      const state = JSON.parse(await window.studio.load())
      window.fixtures.add(state, kind, name, options)
      await window.studio.save(JSON.stringify(state))
    },
    [kind, name, options],
  )
}
