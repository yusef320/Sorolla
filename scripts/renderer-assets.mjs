import { readFile } from 'node:fs/promises'
import { basename } from 'node:path'
import { studioArt } from '../desktop/studio-art.mts'

export const rendererAssets = {
  loader: { '.jpg': 'dataurl', '.woff2': 'dataurl', '.svg': 'dataurl', '.png': 'dataurl' },
  assetNames: '[name]',
  plugins: [
    {
      name: 'studio-art',
      setup(build) {
        build.onLoad({ filter: /\/assets\/Sorolla-.*\.(jpg|png)$/ }, async ({ path }) => {
          if (studioArt.includes(basename(path))) return { contents: await readFile(path), loader: 'file' }
        })
      },
    },
  ],
}
