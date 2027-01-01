// A small declarative vocabulary keeps model output editable and script-free.
// Expand only in the rendered copy so revisions don't pay for hundreds of faces.
export const solidRules = `For 3D use assembled solids. An empty <div data-sorolla-solid="box 180 90 40 #3478ed"></div> builds a shaded box (width height depth in px). "cylinder 120 240 #3478ed" makes an upright cylinder (diameter height). Use up to 24 solids. Position and animate each div with CSS inside a perspective scene, preserve-3d on groups. Add art or labels as sibling planes just in front of a face.`

export function expandSolids(doc: Document) {
  const solids = doc.querySelectorAll<HTMLDivElement>('div[data-sorolla-solid]')
  for (const host of Array.from(solids).slice(0, 24)) {
    if (host.children.length || host.textContent.trim()) continue
    const [shape, ...args] = host.dataset.sorollaSolid!.trim().split(/\s+/)
    const color = args.pop() ?? ''
    if (!/^#[a-f\d]{6}$/i.test(color)) continue
    if (shape === 'box' ? args.length !== 3 : shape !== 'cylinder' || args.length !== 2) continue
    const dims = args.map(Number)
    if (!dims.every((x) => Number.isFinite(x) && x >= 1 && x <= 4096)) continue
    const [w, h, d = w] = dims
    host.style.width = w + 'px'
    host.style.height = h + 'px'
    host.style.transformStyle = 'preserve-3d'
    if (!host.style.position) host.style.position = 'absolute'
    const face = (
      width: number,
      height: number,
      axis: 'X' | 'Y',
      angle: number,
      offset: number,
      light: number,
      round = false,
    ) => {
      const el = doc.createElement('span')
      const shade = Math.round(Math.abs(light) * 100)
      const tint = light > 0 ? 'white' : 'black'
      el.style.cssText = `position:absolute;display:block;pointer-events:none;backface-visibility:hidden;
        left:${(w - width) / 2}px;top:${(h - height) / 2}px;width:${width}px;height:${height}px;
        transform:rotate${axis}(${angle}deg) translateZ(${offset}px);
        border-radius:${round ? '50%' : '0'};background:color-mix(in srgb,${color},${tint} ${shade}%)`
      host.append(el)
    }
    const round = shape === 'cylinder'
    if (round) {
      // The tangent of half the sector angle gives half the facet width.
      // Overlap by half a pixel to hide antialiasing gaps during rotation.
      const sides = 32
      const width = w * Math.tan(Math.PI / sides) + 0.5
      for (let i = 0; i < sides; i++) {
        const angle = (360 * i) / sides
        const dot = Math.cos(((angle + 38) * Math.PI) / 180)
        face(width, h, 'Y', angle, w / 2, -0.18 + 0.29 * dot + 0.19 * Math.max(0, dot) ** 18)
      }
    } else {
      face(w, h, 'Y', 0, d / 2, 0)
      face(w, h, 'Y', 180, d / 2, -0.28)
      face(d, h, 'Y', 90, w / 2, -0.34)
      face(d, h, 'Y', -90, w / 2, 0.12)
    }
    face(w, d, 'X', 90, h / 2, 0.25, round)
    face(w, d, 'X', -90, h / 2, -0.48, round)
  }
}

export const sceneRules = `For 3D movies prefer the native WebGL scene below over CSS solids. It renders full frame and animates automatically, so omit CSS keyframes. Return motion.html like:
<html><body><div data-sorolla-3d data-camera="5 2 15" data-end-camera="4 1 100" data-target="0 0 0" data-sky="#dae3ef" data-floor="#b0bed0"><div data-shape="group" data-spin="0 30 0"><div data-shape="sphere" data-size="2 2 2" data-color="#a44c28" data-metal="0.5" data-rough="0.3"></div></div></div></body></html>
Camera triples are horizontal radius, absolute height, azimuth degrees around target. +Y up, camera starts on +Z at 0 degrees. Optional data-fov in degrees and data-sun="5 6 3". Floor sits at y=-1 if specified. Build detailed subjects from up to 96 nested divs with data-shape box, sphere, cylinder, cone, torus, capsule, group or tube. Each has data-pos="x y z", optional data-end-pos, data-size (full XYZ dimensions), data-rotate and additive data-spin in XYZ degrees over the clip. Tube uses data-points="x y z x y z ..." (2–64 points) and data-radius. Use hex colors, metal and roughness 0–1. Compose a deliberate camera path. Avoid text unless requested.
For Mount Teide use <div data-sorolla-3d data-terrain="teide"></div> alone for the built-in Tenerife elevation mesh, clouds and aerial camera. Optional camera overrides use km with summit near y=3.68. Never simulate terrain with stacked discs or floating layers.`
