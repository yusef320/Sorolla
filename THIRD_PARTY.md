# Sources and redistribution

Sorolla code and documentation use the [Apache License 2.0](LICENSE). The [brand policy](BRAND.md) covers the Sorolla marks and original sample media. Your work is yours. Third-party components and media keep their own licenses. See the [app terms](licenses/Sorolla.txt).

## What ships

- The offline Teide mesh uses [Mapzen Terrain Tiles on AWS](https://registry.opendata.aws/terrain-tiles/) accessed 2026-12-22. Terrarium tiles at zoom 12 were cropped and quantized to whole metres, with underwater heights clamped to sea level. [Source credits](https://github.com/tilezen/joerd/blob/master/docs/attribution.md) include NASA SRTM, NOAA ETOPO1 and EU-DEM. Europe terrain data produced using Copernicus data and information funded by the European Union - EU-DEM layers. Snow, vegetation and clouds are simulated.

The build reads the dependency inputs that contributed bytes to the renderer, main process and preload. It writes their names, versions, selected license terms and full notices to `dist/THIRD_PARTY_NOTICES.txt`. The app carries this file in `Contents/Resources` alongside Electron's `LICENSE`, `LICENSES.chromium.html` and Sorolla's own `SOROLLA-LICENSE.txt`. The lockfile records development tools separately from this distribution inventory. See [the generator](scripts/notices.mjs).

- DOMPurify offers a choice of terms. Sorolla uses the Apache 2.0 option. JSZip uses its MIT option. The notices preserve pako's MIT and zlib notices and Lucide's Feather attribution.
- The interface uses [Instrument Sans](https://github.com/Instrument/instrument-sans) under the SIL Open Font License 1.1. The font files travel inside the app's stylesheet and the notices carry the full license. It is not offered in designs or added to exports.
- The [LobeHub collection](https://github.com/lobehub/lobe-icons) supplies provider marks. The npm package declares MIT and omits the license file. The [upstream MIT notice](licenses/lobe-icons.MIT.txt) is stored here. Provider names and marks identify integrations. Review brand policies separately before distribution.
- The Unslop button bundles [Unslop UI 2.0.0 by Felipe Basurto](https://github.com/felipebasurto/unslop-ui/tree/073666a5afcfdf64d9ad890cbc4ed2d7681a3594/skills/unslop-ui). The [skill and its reference files](src/skills/unslop-ui/) are unmodified. The [MIT notice](licenses/unslop-ui.MIT.txt) travels with the app.
- The [source notes for the icon](assets/ICON.md) record the generation process. The full-window New Design background is an original AI-generated Mediterranean landscape. The Forma speaker was rendered for this project. The local verification film and soundtrack are project fixtures.
- The four optional sample photographs come from [Unsplash](https://unsplash.com/license). [Florence](https://unsplash.com/photos/florence-cityscape-with-duomo-cathedral-at-sunrise-zMFxCtkn9vI), [lake](https://unsplash.com/photos/brown-house-near-body-of-water-zAjdgNXsMeg), [ridge](https://images.unsplash.com/photo-1470071459604-3b5ec3a7fe05) and [coast](https://images.unsplash.com/photo-1533105079780-92b9be482077) can also appear in exported designs. Their own terms continue to apply.
- Provider CLIs are separate downloads. Users can request installation in Settings or supply their own copy. Managed Vibe setup also downloads uv, Python and the locked Python packages. Their account terms, model output terms, credits and logos are independent of Sorolla's code license.

## README artwork

The [Alpine guide preview](docs/images/alpine-guide.jpg) features photographs by [Finn Semmer](https://www.pexels.com/photo/hiker-at-tre-cime-di-lavaredo-in-autumn-36806795/), [Oskar Gross](https://www.pexels.com/photo/hiking-trail-in-the-majestic-dolomites-italy-34341420/), [Jędrzej Koralewski](https://www.pexels.com/photo/man-hiking-in-the-mountains-13696891/) and [Artem Yellow](https://www.pexels.com/photo/hiker-in-yellow-coat-exploring-snowy-italian-alps-32279189/) under the [Pexels license](https://www.pexels.com/license/).

## Engineering references

The [reference list](GUIDE.md#references-and-credits) records the T3 Code, Orca and design workflow material consulted for interaction patterns, CLI behavior and import formats. These projects are outside the build inputs. The pinned references have their own [T3 Code license](https://github.com/pingdotgg/t3code/blob/146d4b690b0a8f9b92916c4ae0b991fcd708c31e/LICENSE) and [Orca license](https://github.com/stablyai/orca/blob/f0403374a4652fcd510c4ae5f1c89725b72f52a3/LICENSE). Write Sorolla's integrations against documented protocols. Keep third-party source, visual designs, sample archives and tests out of this repository unless their origin and permissions have been reviewed.
