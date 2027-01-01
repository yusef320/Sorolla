import { build } from 'esbuild'

// A new library is empty. Suites that need work to edit start from the sample
// deck, built in the page by the app's own templates.
export async function fixtures(library = 'forma') {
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
  return (
    'if (window === window.top) { ' +
    outputFiles[0].text +
    '\nwindow.fixtures = { ...fixtures, library: ' +
    (library === 'forma' ? 'fixtures.forma' : 'undefined') +
    ' } }'
  )
}

async function change(page, run, args) {
  await page.evaluate(await fixtures())
  // Let a debounced draft reach the library before replacing it.
  await page.waitForTimeout(400)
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
