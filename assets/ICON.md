# Sorolla app icon

The macOS icon uses the [web sailboat](../design/brand/sailboat.png) on a sky-blue gradient (#B6DAF7 at the top to #F5FBFF at the base). The transparent mark occupies 80% of the tile width and sits slightly above center to balance the red hull. The web mark stays transparent.

Run `swift scripts/app-icon-art.swift` from the project root to regenerate `Sorolla-art.png` and the design kit PNG. Run `npm run build` to refresh the 64 px miniature and 640 px header. Packaging runs `scripts/icon.swift` to apply the macOS inset, mask and shadow at ten sizes, then compiles `Sorolla.icns` for the app and disk image.

## Workspace pictures

The four workspace pictures have a circular crop in the app. Existing workspace records keep their saved picture index. The Sail workspace picture is a separate painting from the app icon.

- **Sail** uses [this oil study](workspaces/art/sail.png), made with built-in image generation. To regenerate the small asset, run `sips -Z 256 assets/workspaces/art/sail.png --out assets/workspaces/new/sail.png`.
- **Grove**, **Cove** and **Garden** are original Canvas illustrations. Run `node scripts/workspace-paintings.mjs` to recreate them in `assets/workspaces/new/`.

### Sailboat prompt

Create ONE square, original plein air oil painting in the style of Joaquín Sorolla y Bastida's small luminous Mediterranean oil studies on board. Close simple composition, bold readable silhouette in the central 65% that will read beautifully within a small circular workspace avatar. Paint the entire square right to all four edges. Confident visible flat bristle strokes, broken pigment, restrained authentic mineral colors, thick buttery white highlights and a few thin rubbed edges showing ochre ground. An unframed real painting. No vignette, writing, lettering, signature, frame, border, rounded corners, watermark, UI, people or logos. No digital outlines, washed-out filter, neon or glossy 3D rendering.  A single small Valencian wooden lateen sailboat, broad triangular creamy-white sail in the center against broken rich cobalt-blue sea. A dash of burnt sienna hull, full soft reflection below. Sea fills the whole background, almost no sky. A few brisk marks of warm rosy light.

### Sailboat edit

Edit the supplied square painting by zooming out, keeping the exact single lateen sailboat, its off-white luminous sail with lilac and warm peach folds, russet hull and reflection on cobalt Mediterranean seawater with Joaquín Sorolla's lively flat oil brushstrokes. Center the entire boat as a small subject. Its sail tip should sit around 27% from the left and 23% from the top of the square, with generous open blue water above, and the bow around 79% from the left. The boat including the sail should occupy about 53% of the square’s width. Hull at about 64% height. Leave the reflection beneath it. Extend the painted water to all edges of the composition seamlessly. This will later be used in a round crop, so keep the entire boat well inside the center of the square, but make the output a square full bleed painting with no crop, no circle, no borders, text, letters or graphics. No new elements, only the one boat with its shimmering reflection on open sea, no horizon.

## Previous workspace pictures

Three earlier shoreline studies were made with built-in image generation and resized to 132 pixels for the workspace switcher. Their colors are unchanged.
