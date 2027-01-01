// Bundled for the trusted export host only. All motion is a pure function of
// sample time, including turns greater than 360 degrees and nested pivots.
import * as T from 'three'
import { terrain } from './terrain'

type Triple = [number, number, number]
function numbers(value = '') {
  return value.trim().split(/[ ,]+/).map(Number)
}
function triple(value: string | undefined, fallback: Triple): Triple {
  const a = numbers(value)
  return a.length === 3 && a.every((n) => Math.abs(n) <= 10000) ? (a as Triple) : fallback
}
function scalar(value: string | undefined, fallback: number, min = 0, max = 1) {
  const n = Number(value)
  return Number.isFinite(n) ? T.MathUtils.clamp(n, min, max) : fallback
}
function color(value: string | undefined, fallback: string) {
  return new T.Color(value && /^#[a-f0-9]{6}$/i.test(value) ? value : fallback)
}
function geometry(d: DOMStringMap) {
  switch (d.shape) {
    case 'box':
      return new T.BoxGeometry()
    case 'sphere':
      return new T.SphereGeometry(0.5, 48, 32)
    case 'cone':
      return new T.ConeGeometry(0.5, 1, 48)
    case 'cylinder':
      return new T.CylinderGeometry(0.5, 0.5, 1, 48)
    case 'capsule':
      return new T.CapsuleGeometry(0.5, 1, 10, 32).scale(1, 0.5, 1)
    case 'torus':
      return new T.TorusGeometry(0.38, 0.12, 20, 64).scale(1, 1, 1 / 0.24)
    case 'tube': {
      const coords = numbers(d.points)
      if (
        coords.length < 6 ||
        coords.length > 192 ||
        coords.length % 3 ||
        !coords.every((n) => Math.abs(n) <= 10000)
      )
        break
      const points = []
      for (let i = 0; i < coords.length; i += 3) points.push(new T.Vector3().fromArray(coords, i))
      return new T.TubeGeometry(new T.CatmullRomCurve3(points), 96, scalar(d.radius, 0.05, 0.001, 100), 12)
    }
  }
  throw Error('Unsupported 3D geometry')
}

async function setup() {
  const doc = document.querySelector('iframe')!.contentDocument!
  const root = doc.querySelector<HTMLDivElement>('div[data-sorolla-3d]')!
  const d = root.dataset
  const alpine = d.terrain === 'teide'
  const scene = new T.Scene()
  const renderer = new T.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true })
  const w = innerWidth,
    h = innerHeight
  renderer.setSize(w, h)
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = T.PCFSoftShadowMap
  scene.background = color(d.sky, alpine ? '#bed8ec' : '#e8eef5')
  const camera = new T.PerspectiveCamera(scalar(d.fov, alpine ? 41 : 38, 10, 105), w / h, 0.02, 180)
  const target = triple(d.target, alpine ? [0, 3.46, 0] : [0, 0, 0])
  const start = triple(d.camera, alpine ? [2.5, 4.85, -19] : [5, 2, 20])
  const end = triple(d.endCamera, alpine ? [5.6, 4.85, 53] : [start[0], start[1], start[2] + 100])
  const sun = new T.DirectionalLight(0xffebce, 2.7)
  sun.position.set(...triple(d.sun, alpine ? [-8, 4, 3] : [5, 6, 3]))
  sun.castShadow = true
  const span = alpine ? 10 : Math.max(4, start[0], end[0])
  Object.assign(sun.shadow.camera, {
    left: -span,
    right: span,
    top: span,
    bottom: -span,
    near: 0.01,
    far: span * 4 + sun.position.length(),
  })
  sun.shadow.camera.updateProjectionMatrix()
  sun.shadow.mapSize.set(2048, 2048)
  sun.shadow.normalBias = 0.008
  sun.shadow.bias = -0.00012
  scene.add(sun, new T.HemisphereLight(0xd0e5ff, 0xd7bda0, 1.55))
  if (d.floor) {
    const floor = new T.Mesh(
      new T.PlaneGeometry(200, 200),
      new T.MeshStandardMaterial({ color: color(d.floor, '#ced4de') }),
    )
    floor.rotation.x = -Math.PI / 2
    floor.position.y = -1
    floor.receiveShadow = true
    scene.add(floor)
  }
  const updates: ((t: number) => void)[] = []
  if (alpine) updates.push(await terrain(scene))
  const parents = new Map<Element, T.Object3D>([[root, scene]])
  const parts = root.querySelectorAll<HTMLElement>('div[data-shape]')
  if (parts.length > 96 || (!parts.length && !alpine)) throw Error('Invalid 3D scene')
  for (const el of parts) {
    const p = el.dataset
    const node =
      p.shape === 'group'
        ? new T.Group()
        : new T.Mesh(
            geometry(p),
            new T.MeshStandardMaterial({
              color: color(p.color, '#5789b4'),
              metalness: scalar(p.metal, 0),
              roughness: scalar(p.rough, 0.52, 0.04),
            }),
          )
    node.castShadow = node.receiveShadow = true
    node.scale.set(...triple(p.size, [1, 1, 1]))
    const a = triple(p.pos, [0, 0, 0]),
      b = triple(p.endPos, a)
    const r = triple(p.rotate, [0, 0, 0]),
      spin = triple(p.spin, [0, 0, 0])
    updates.push((t) => {
      node.position.set(...a).lerp(new T.Vector3(...b), t)
      const angle = (i: number) => T.MathUtils.degToRad(r[i] + spin[i] * t)
      node.rotation.set(angle(0), angle(1), angle(2))
    })
    ;(parents.get(el.parentElement!) ?? scene).add(node)
    parents.set(el, node)
  }
  root.remove()
  const frame = document.querySelector('iframe')!
  frame.style.position = 'relative'
  renderer.domElement.style.cssText = 'position:fixed;inset:0'
  frame.before(renderer.domElement)
  for (const el of [doc.documentElement, doc.body])
    el.style.setProperty('background', 'transparent', 'important')
  Object.assign(window, {
    drawScene(t: number) {
      const [radius, y, az] = start.map((v, i) => T.MathUtils.lerp(v, end[i], t))
      const theta = T.MathUtils.degToRad(az)
      camera.position.set(target[0] + radius * Math.sin(theta), y, target[2] + radius * Math.cos(theta))
      camera.lookAt(...target)
      updates.forEach((update) => update(t))
      renderer.render(scene, camera)
      if (renderer.getContext().isContextLost()) throw Error('3D context lost')
    },
  })
}
Object.assign(window, { sceneReady: setup() })
