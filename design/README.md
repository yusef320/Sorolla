# Sorolla design library

Open [index.html](index.html) in a browser to compare themes, copy colors and search the 51 line icons. Everything works offline. Extract the whole folder first.

See [the visual reference](overview.html) for the full palette, type specimens and 51 downloadable symbols on one page.

## Typography

All fonts resolve locally. The kit includes CSS definitions and uses installed fonts without embedding font files. See [tokens.css](tokens.css) for the full fallback order.

| Role | CSS token | Font stack | Weight | Size / line height | Tracking |
| --- | --- | --- | --- | --- | --- |
| Display | `--type-display` | Iowan Old Style, Palatino, Georgia | 400 | 30–49 px at 4.2% of container width / 1.14× | −0.042 em |
| Sidebar wordmark | `--type-wordmark` | New York, Iowan Old Style, Georgia | 600 | 24 / 24 px | −0.045 em |
| Web wordmark | `--type-webmark` | New York, Iowan Old Style, Georgia | 600 | 29 / 29 px | −0.045 em |
| Heading | `--type-heading` | Iowan Old Style, Palatino, Georgia | 500 | 20 / 26 px | −0.025 em |
| Body | `--type-body` | System sans | 400 | 14 / 21 px | Normal |
| Control | `--type-control` | System sans | 500 | 14 / 14 px | Normal |
| Desktop interface | `--type-ui` | System sans | 400 | 13 px / normal | Normal |
| Caption | `--type-caption` | System sans | 400 | 12 / 16 px | Normal |
| Code and diffs | `--type-code` | System monospace, SF Mono, Menlo | 400 | 12 / 22 px | Normal |

Use the system sans stack for controls and prose. It selects the Mac system font where available, then Helvetica Neue, Arial or the browser sans serif. For responsive display type, set `container-type: inline-size` on its parent.

```css
.title {
  font: var(--type-display);
  letter-spacing: var(--tracking-display);
}
```

## Brand

See the [brand policy](../BRAND.md) before using the marks or distributing a fork.

Use the transparent sailboat with live text in web navigation. The PNG wordmarks keep the exact serif on devices without the font. Use ink on light surfaces and ivory on dark ones. Leave at least half the capital S height clear around the pair. For a favicon use the boat alone. The Mac app uses the same boat on a sky-blue tile that fades from #B6DAF7 to #F5FBFF. The sea S remains available as an alternate monogram.

```html
<link rel="icon" href="/design/brand/favicon.png">
<link rel="stylesheet" href="/design/tokens.css">
<link rel="stylesheet" href="/design/components.css">
<a class="so-brand" href="/">
  <img src="/design/brand/sailboat.webp" width="38" height="38" alt="">Sorolla
</a>
```

## Color and layout

Sorolla Blue is `#0D6AAE`. [The generator](blue.mjs) holds the hue at 248° in OKLCH, reduces chroma at the extremes and writes sRGB hex values. Keep the existing warm canvas and panel behind the blue controls. Reserve warning and error colors for feedback.

Set `data-theme="dark"` on the html element for dark mode. Use the CSS variables in [tokens.css](tokens.css) for both themes.

| Use | Tokens |
| --- | --- |
| Primary action | --ui-action with --ui-on-action |
| Link and focus ring | --ui-blue and --ui-focus |
| Canvas, panel, inset | --ui-bg, --ui-panel, --ui-subtle |
| Main and supporting text | --ui-text and --ui-secondary |
| Selected row | --ui-blue on --ui-selection or --ui-tint |
| Feedback | --ui-good, --ui-warn or --ui-error alongside an icon and text |

Use the serif for editorial headings, system sans for UI and mono for measurements. The spacing scale runs from 4 to 48 px. Use 10 px corners for fields, 15 px for panels with a 5 px inset and 22 px for sheets. Keep standalone buttons round. Give small icons a larger hit area on touch screens.

## Icons

The 44 interface symbols and 7 effort icons share a 24-unit grid and rounded ends. Fine details use 1.65-unit strokes and directional controls use 2 units for optical balance. Display at 16–24 px. Inline the SVG or use the same-origin sprite below to inherit text color. Give icon-only buttons an accessible name.

```html
<button class="so-button primary">
  <svg width="18" height="18" aria-hidden="true">
    <use href="/design/icons.svg#so-share"></use>
  </svg>
  Share
</button>
```

The picker and toolbar use a rising waterline for thinking effort. A sparkle marks the model default. Their masks inherit the selected row color.

Edit ordinary symbols in [icons](icons/) or the effort generator in [dials.mjs](dials.mjs) and run `node design/build.mjs` from the project root to regenerate the sprite and searchable catalog. The site build reads the individual SVGs directly. The desktop app, site and Mac installer all read the shared theme file.
