// Source for Sorolla's three illustrated workspace pictures. Paint in a
// 400-unit square. The circle in the UI is applied by CSS, never baked in.
// Run from the repository root with node scripts/workspace-paintings.mjs.
import { chromium } from 'playwright-core'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

const folder = 'assets/workspaces/new'
const names = ['cove', 'grove', 'garden']
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  headless: true,
  chromiumSandbox: true,
  args: ['--disable-background-networking', '--disable-sync', '--mute-audio'],
})
try {
  const page = await browser.newPage({ offline: true })
  await mkdir(folder, { recursive: true })
  for (const name of names) {
    const png = await page.evaluate(paint, name)
    await writeFile(join(folder, name + '.png'), Buffer.from(png, 'base64'))
  }
} finally {
  await browser.close()
}

async function paint(name) {
  function surface(size) {
    const canvas = new OffscreenCanvas(size, size)
    const context = canvas.getContext('2d', { willReadFrequently: true })
    context.scale(size / 400, size / 400)
    return context
  }
  let seed = { cove: 310, grove: 765, garden: 614 }[name]
  function random() {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0
    return seed / 4294967296
  }
  const between = (lo, hi) => lo + random() * (hi - lo)
  const pick = (list) => list[Math.floor(random() * list.length)]
  const { cos, sin, PI } = Math
  const scene = surface(800)
  const angleMap = surface(800)
  const hex = (color) => (typeof color === 'string' ? '#' + color : color)
  const blend = (g, colors) => {
    colors.split(' ').forEach((color, i, all) => g.addColorStop(i / (all.length - 1), hex(color)))
    return g
  }
  const wash = (colors, from = 0, to = 400) => blend(scene.createLinearGradient(0, from, 0, to), colors)
  const glow = (colors, x, y, r) => blend(scene.createRadialGradient(x, y, 0, x, y, r), colors)
  function shape(color, outline, angle = 0) {
    const path = typeof outline === 'string' ? new Path2D(outline) : outline
    scene.fillStyle = hex(color)
    scene.fill(path)
    angleMap.fillStyle = 'rgb(' + Math.round(255 * ((angle / PI + 2) % 1)) + ' 0 0)'
    angleMap.fill(path)
  }
  function mark(color, x, y, w, h, angle = 0) {
    const path = new Path2D()
    path.ellipse(x, y, w, h, angle, 0, PI * 2)
    shape(color, path, angle)
  }
  function dash(color, x, y, u, v, thickness) {
    const a = Math.atan2(v - y, u - x)
    const r = thickness * 0.5
    const px = r * sin(a),
      py = -r * cos(a)
    const d = new Path2D()
    d.moveTo(x + px, y + py)
    d.lineTo(u + px * 0.8, v + py * 0.8)
    d.lineTo(u - px, v - py)
    d.lineTo(x - px, y - py)
    shape(color, d, a)
  }
  function scatter(colors, x, y, w, h, s, count) {
    const palette = colors.split(' ')
    while (count--) {
      const t = between(0, 2 * PI)
      const r = Math.sqrt(random())
      const l = between(0.3, 1.35) * s
      mark(
        pick(palette),
        x + w * r * cos(t),
        y + h * r * sin(t),
        l,
        l * between(0.3, 0.9),
        between(-1.6, 1.6),
      )
    }
  }
  function background(colors, horizon, water) {
    scene.fillStyle = wash(colors, 0, horizon)
    scene.fillRect(0, 0, 400, horizon + 2)
    scene.fillStyle = wash(water, horizon, 400)
    scene.fillRect(0, horizon, 400, 400 - horizon)
  }
  function cove() {
    background('4693c1 85bbd1 e2ddc7', 177, '265684 387e99 1ba4a7 5ac8b5 328f9b 16577b')
    shape('f0ead4', 'M0 72 Q32 51 84 54L109 60 162 65 119 74 34 71 0 81Z')
    shape('8798ad', 'M0 159L21 151 35 154 62 146 78 151 94 148 109 155 139 150 151 176 0 177Z')
    // A cliff seen through the cooler shadows of its arch.
    shape('546a87', 'M26 179 L49 171 78 168 107 151 145 150 179 188 63 185Z')
    shape(
      wash('d49b6a f0bb83 e3ab78 b17960 4a4052', 53, 236),
      'M435 15L376 21 356 44 324 58 287 56 269 70 245 68 239 77 219 71 181 87 166 82 154 98 132 105 130 122 114 137 117 153 96 165 91 182 74 195 80 216 135 228 179 227 187 198 Q206 148 222 155 Q248 160 251 202 L250 224 278 233 352 227 416 264Z',
      1.72,
    )
    shape(
      '67495a',
      'M78 187L109 179 115 189 128 166 148 191 152 213 135 218 168 216 172 177 188 154 217 137 250 144 265 184 285 233 246 230 246 201 Q242 150 216 160 Q199 164 192 208 L194 232 109 225 95 219Z',
      1.2,
    )
    shape('272545', 'M160 223 L171 181 Q186 138 220 140 L237 155 Q201 149 199 207 L191 230 155 229Z', 1.9)
    shape('50445d', 'M218 144 Q268 148 261 209L272 227 246 230 241 217Q251 167 215 160Z', 1.3)
    shape(
      'ffdb9c',
      'M126 136 L146 105 173 87 187 101 179 122 169 143 158 132 148 157 137 143 121 162Z',
      1.94,
    )
    shape('f9c986', 'M174 134L201 85 245 70 221 123 217 113 209 135Z', 1.99)
    shape('a36753', 'M256 123L280 60 304 49 316 98 305 105 295 155 262 169Z', 1.93)
    shape('815353', 'M311 71 L347 59 362 121 343 174 306 212 285 181Z', 1.48)
    shape('fad395', 'M266 189 L298 111 303 134 305 94 315 70 337 61 326 171 315 194 286 225Z', 1.78)
    shape('cd8252', 'M345 213L354 105 377 74 402 40 410 207 378 235Z', 1.47)
    for (let i = 0; i < 148; i++) {
      const x = between(122, 410)
      const y = between(161 - x * 0.31, x > 270 ? 184 : 139)
      const dx = between(-10, 1)
      dash(
        pick(['ffdf9e', 'f4b170', 'ba7955', 'a86048', 'fae3b4', 'c89171']),
        x,
        y,
        x + dx,
        y + between(4, 21),
        between(1, 9),
      )
    }
    const leaves = '63783e 304942 3f5332 777d39 495031'
    for (const [x, y, r] of [
      [185, 85, 11],
      [226, 76, 15],
      [250, 66, 21],
      [280, 52, 15],
      [310, 49, 23],
      [347, 38, 21],
      [386, 25, 40],
    ])
      scatter(leaves, x, y, r, r * 0.44, 7, 50)
    dash('5c4335', 307, 67, 326, 23, 7)
    dash('5c4335', 312, 40, 287, 28, 4)
    scatter(leaves, 320, 16, 45, 19, 10, 120)
    scatter(leaves, 285, 23, 25, 14, 9, 65)
    // Reflections of the honey rock, broken by the breeze.
    for (let i = 0; i < 470; i++) {
      const x = between(55, 435)
      const y = 222 + random() ** 2 * (48 + x * 0.12)
      const lit = y < 249 && (x < 180 || x > 255)
      mark(
        pick(
          lit
            ? ['785053', '323e54', '5c606b', '307680', 'ac8061']
            : ['d49c6a', '75a990', '65ac9f', '478d87', '155062', 'a5c7a6', '4cafaa'],
        ),
        x,
        y,
        between(2, 27),
        between(0.5, 3.8),
        between(-0.12, 0.13),
      )
    }
    for (let i = 0; i < 540; i++) {
      const x = between(0, 400)
      const y = between(x < 80 ? 180 : 279, 413)
      mark(
        pick(
          y < 320
            ? ['13808d', '0f929b', '4ec2b8', '86d2bd', '9ce0d4']
            : ['16628a', '135b70', '204471', '217487', '68c4b8', '359aa8'],
        ),
        x,
        y,
        between(3, 34),
        between(0.6, 4),
        between(-0.28, 0.2),
      )
    }
    shape(
      'ededdc',
      'M-12 312Q45 301 62 318T148 314Q174 310 195 319L243 324 188 324 159 331 74 328 11 316 0 322Z',
      0.06,
    )
    for (const [x, y, w] of [
      [120, 223, 56],
      [280, 233, 38],
      [42, 283, 50],
      [97, 317, 76],
      [336, 360, 68],
      [225, 186, 19],
    ]) {
      for (let i = 0; i < 34; i++)
        mark(
          pick(['fef9dd', 'c3e6dc', '9ac5d1']),
          x + between(-w, w),
          y + between(-9, 9),
          between(3, 12),
          between(0.5, 2.1),
          between(-0.15, 0.12),
        )
    }
    shape('8f6358', 'M318 249L346 225 349 202 394 173 410 174 422 283 357 270Z', -0.3)
    shape('f3b86e', 'M321 245L351 226 355 204 400 180 410 206 379 210 361 242Z', -0.44)
    shape('3b3647', 'M312 256L325 246 351 242 365 227 403 211 411 278 367 264Z')
    shape('4f3d4c', 'M0 381L49 359 74 366 142 395 158 410 -10 409Z', 0.57)
    shape('da9159', 'M-9 365L25 338 57 350 91 372 47 367 38 379 -4 387Z', 0.3)
    scatter('ffdc9a c57b4e 8c5752', 30, 358, 37, 11, 8, 50)
  }
  function leaf(x, y, t, length, width, isLit) {
    const dark = isLit
      ? pick(['526c2b', '345134', '385d45', '635f22'])
      : pick(['183733', '183338', '22362e', '233934'])
    const light = isLit
      ? pick(['9baf43', '8b913e', '6b9660', 'a1a14a', 'bcbb5a'])
      : pick(['354e29', '345332', '366444', '41605b'])
    const u = x + cos(t) * length,
      v = y + sin(t) * length
    const px = -sin(t) * width,
      py = cos(t) * width
    function blade(side) {
      const curve = new Path2D()
      curve.moveTo(x, y)
      curve.bezierCurveTo(
        x + (u - x) * 0.43 + px * side,
        y + (v - y) * 0.43 + py * side,
        x + (u - x) * 0.7 + px * side,
        y + (v - y) * 0.7 + py * side,
        u,
        v,
      )
      return curve
    }
    shape(dark, blade(1), t)
    shape(light, blade(-1), t)
    if (random() < 0.67) dash(isLit ? 'bbc17c' : '758060', x, y, u, v, 1.3)
  }
  function fruit(x, y, r, light) {
    mark(
      glow(
        light ? 'ffe272 ffad18 f48911 d04a12 95391d' : 'ffb424 fe9817 dd5110 97331e 773324',
        x - r * 0.41,
        y - r * 0.46,
        r * 1.52,
      ),
      x,
      y,
      r,
      r * 0.995,
      -0.2,
    )
    for (let i = 0; i < 168; i++) {
      const a = between(-PI, PI)
      const l = random() * 0.91
      const t = cos(a) * l,
        q = sin(a) * l
      const level = t + q
      const hue = pick(
        level < -0.57
          ? ['ffe488', 'fed45a', 'ffbc0a']
          : level < 0.17
            ? ['ffbd15', 'fa940f', 'fb9e0a']
            : ['c94a13', 'e66010', 'f47e16', 'a33d1a'],
      )
      mark(hue, x + t * r, y + q * r, between(1, 7), between(0.5, 3), a + PI * 0.5)
    }
    for (let i = 0; i < 19; i++) {
      const t = between(0.12, 0.99)
      mark(
        pick(['ffeba9', 'fff0b0', 'ffd151']),
        x - cos(t) * r * 0.69,
        y - sin(t) * r * 0.79,
        between(1.2, 5.6),
        between(1.1, 3),
        t + PI * 0.5,
      )
    }
    dash('647729', x + r * 0.08, y - r * 1.15, x + r * 0.05, y - r * 0.94, 4)
    mark('524a19', x + r * 0.05, y - r * 0.93, r * 0.135, r * 0.052, 0.1)
    dash('848330', x - r * 0.13, y - r * 0.85, x + r * 0.08, y - r * 0.93, 4)
    mark('554119', x + r * 0.16, y - r * 0.89, r * 0.15, 2, 0.56)
  }
  function grove() {
    background('257ab6 70b9ce e5dfc2', 183, '1e4a77 147da2 50bab5 8dd2c8 31688e')
    shape('7291a5', 'M311 177L359 146 382 158 400 150 420 184 298 184Z')
    for (let i = 0; i < 270; i++) {
      mark(
        pick(['2d6195', '66a5ae', 'addece', '3e95ab', '688fb1', 'd3e2cc']),
        between(0, 400),
        between(184, 350),
        between(4, 22),
        between(0.4, 2.4),
        between(-0.06, 0.06),
      )
    }
    shape('fff6de', 'M369 177L372 219 342 215Z')
    shape('975745', 'M336 217L380 220 372 226 342 224Z')
    shape('283b31', 'M-10 89L156 114 242 126 287 84 350 13 330 -15 -10 -10Z')
    shape('153a33', 'M-10 299L171 246 304 291 428 327 418 421 -20 418Z')
    for (let i = 0; i < 128; i++) {
      const x = between(-30, 432)
      const top = random() < 0.67
      const y = top ? between(-8, 110) : between(325, 412)
      leaf(x, y, between(-3.1, 3.1), between(44, 122), between(8, 26), random() < 0.4)
    }
    shape('5b3928', 'M-20 1Q120 44 175 85T300 121L414 86 443 104 318 139Q213 143 149 102T-33 42Z', 0.43)
    dash('c0883b', 33, 39, 165, 83, 4.2)
    dash('7c7836', 166, 93, 145, 185, 7)
    dash('604920', 250, 114, 264, 162, 9)
    leaf(132, 103, 2.78, 143, 33, true)
    leaf(80, 109, 1.92, 133, 33, false)
    leaf(227, 122, -0.3, 136, 35, true)
    leaf(228, 119, -1.92, 104, 24, false)
    leaf(230, 110, -1, 142, 31, true)
    leaf(274, 134, 0.42, 98, 22, false)
    fruit(263, 221, 69, false)
    leaf(245, 136, 0.95, 67, 13, true)
    leaf(245, 136, 1.96, 92, 15, false)
    fruit(139, 214, 78, true)
    shape('c15812', 'M157 144L185 153Q215 162 215 210Q177 208 157 144Z', 0.86)
    leaf(143, 128, -2.14, 104, 30, true)
    leaf(151, 119, 0.84, 91, 14, false)
    leaf(156, 115, 2.46, 136, 23, true)
    leaf(143, 117, -0.37, 77, 14, true)
    shape('3b372d', 'M-30 356Q84 369 223 335T426 256L422 267Q226 383 -18 388Z', -0.25)
    for (let i = 0; i < 29; i++) {
      const x = between(0, 413)
      leaf(x, 374 - x * 0.11, between(-3.01, -0.05), between(34, 99), between(13, 23), random() < 0.44)
    }
    leaf(208, 338, -0.64, 138, 26, true)
    leaf(211, 337, -2.56, 116, 29, false)
    leaf(186, 336, -2.93, 112, 23, true)
  }
  function garden() {
    background('f7e4c2 ffe9bb f9c982', 300, 'd8a266 ffdd9f edb66b')
    shape('9c92a9', 'M0 0L212 0 202 209 104 314 0 314Z', 1.45)
    shape('eee3c7', 'M53 300L53 125 173 24 400 12 417 321 242 320Z', 1.51)
    shape('fff5dc', 'M87 176L121 102 232 84 260 107 124 157 121 304 86 296Z', 1.58)
    // Sunlit edge of the stucco, then wood set back in the cool recess.
    shape('c49978', 'M105 295L106 150Q107 47 220 50Q315 56 319 162 L316 314Z', 1.44)
    shape(
      wash('242d3c 3c4867 526581', 80, 304),
      'M109 295L116 153Q124 60 221 59Q312 71 311 156 L307 313Z',
      1.58,
    )
    shape(
      wash('193846 254c65 28778c 205370', 90, 320),
      'M131 294L135 157Q136 81 218 77Q297 80 298 163L295 312Z',
      1.57,
    )
    shape('5293a1', 'M136 155L192 153 300 299 299 316 131 293Z', 1.57)
    shape('488698', 'M132 274L143 168 165 176 174 244 206 277 199 258 238 307 135 296Z', 1.57)
    for (let i = 0; i < 12; i++) {
      const x = 138 + i * 14
      dash('21465c', x, 153, x - 4, 294, 1.8)
      dash('549ca8', x + 2, 155, x - 1, 264, 1.2)
    }
    dash('152732', 218, 151, 213, 303, 7)
    dash('477789', 130, 151, 300, 155, 6)
    dash('172a39', 130, 146, 304, 150, 6)
    for (let i = 0; i < 7; i++) {
      const a = (i * PI) / 6
      dash('938476', 218, 149, 218 + 74 * cos(a), 149 - 64 * sin(a), 2.7)
    }
    mark('31302a', 202, 206, 6, 9)
    mark('e8b764', 201, 203, 5, 4)
    mark('fff0ac', 201, 201, 2, 2)
    for (let i = 0; i < 3; i++) {
      const y = 292 + i * 14
      dash('e9cca0', 107 - 11 * i, y, 311 + 7 * i, y + 14, 11)
      dash('92665a', 107 - 11 * i, y + 8, 311 + 7 * i, y + 22, 6)
      dash('fff2c3', 195 - 11 * i, y + 3, 311 + 7 * i, y + 13, 5)
    }
    shape('877d9b', 'M0 300L120 288 206 326 171 329 332 407 -5 423Z', 0.36)
    shape('6b6c8c', 'M0 296L80 298 171 376 0 361Z', 0.44)
    // Bougainvillea branches and irregular cascades of flower heads.
    shape('304039', 'M-10 288L32 130 40 83 105 0 -12 -3Z', 1.7)
    dash('4f342b', 28, 296, 105, 66, 8)
    dash('432f2d', 51, 233, 54, 130, 12)
    dash('785038', 5, 289, 83, 140, 12)
    const clusters = [
      [5, 37, 62],
      [36, 148, 52],
      [85, 85, 66],
      [118, 25, 82],
      [174, 30, 49],
      [222, 11, 53],
      [282, 19, 51],
      [311, 56, 41],
      [391, 4, 36],
      [97, 115, 62],
      [49, 179, 26],
      [86, 184, 30],
      [132, 88, 26],
      [37, 222, 21],
    ]
    for (const [x, y, r] of clusters) {
      scatter('2e4237 224242 464128 657637 364937', x, y, r * 1.16, r * 1.17, 11, 120)
    }
    for (const [x, y, r] of clusters) {
      scatter('8d1d49 a81d50 761a43 6f2b4d b62668', x, y, r, r * 0.99, 11, 86)
      scatter('f84479 f03b72 de1e59 d92162 f66591', x + r * 0.19, y - r * 0.18, 0.88 * r, 0.8 * r, 9, 65)
      scatter('ff9b9d ff657f ff9299 f97785', x + r * 0.23, y - r * 0.32, 0.75 * r, 0.52 * r, 5, 35)
    }
    for (let i = 0; i < 130; i++)
      mark(
        pick(['ac244e', 'f15b76', 'ff878e', 'f6b695', 'e8d0b2']),
        between(0, 400),
        between(330, 404),
        between(0.7, 4.5),
        between(0.6, 2.8),
        between(-1, 1),
      )
    mark('795358', 343, 328, 52, 10, 0.1)
    shape('c85832', 'M324 265L384 268 375 322 349 329 335 324Z', 1.4)
    shape('86413c', 'M335 324L325 270 348 272 355 328Z', 1.56)
    shape('ff9555', 'M362 268L380 269 371 320 361 322Z', 1.63)
    dash('743e36', 320, 269, 386, 273, 10)
    dash('e19458', 319, 262, 386, 267, 9)
    scatter('344337 4c5924 758333 617d4f', 350, 237, 50, 31, 9, 150)
    for (let i = 0; i < 12; i++)
      scatter('c04232 db242b e95735', between(308, 392), between(189, 241), 9, 7, 5, 11)
  }
  const scenes = { cove, grove, garden }
  scenes[name]()

  // Use the underpainting as a color study and brush-direction field. Near
  // boundaries the stroke bends along the contour to preserve the subject.
  const source = scene.getImageData(0, 0, 800, 800).data
  const directions = angleMap.getImageData(0, 0, 800, 800).data
  const index = (x, y) =>
    4 *
    (Math.max(0, Math.min(799, Math.floor(y * 2))) * 800 + Math.max(0, Math.min(799, Math.floor(x * 2))))
  const value = (x, y) => {
    const n = index(x, y)
    return (source[n] + 2 * source[n + 1] + source[n + 2]) / 4
  }
  const oils = surface(800)
  oils.drawImage(scene.canvas, 0, 0, 400, 400)
  function stroke(scale, opacity) {
    const x = between(-6, 406),
      y = between(-6, 406)
    const n = index(x, y)
    const w = between(0.43, 1.18) * scale
    let l = w * between(1.7, 4.2)
    const dx = value(x + w * 0.6, y) - value(x - w * 0.6, y)
    const dy = value(x, y + w * 0.6) - value(x, y - w * 0.6)
    const gradient = Math.abs(dx) + Math.abs(dy)
    let angle = (directions[n] * PI) / 255
    if (gradient > 42) {
      angle = Math.atan2(dx, -dy)
      l *= 0.79
    }
    angle += between(-0.27, 0.27)
    const mix = between(-18, 17),
      warm = between(-11, 11)
    const red = source[n] + mix + warm
    const green = source[n + 1] + mix
    const blue = source[n + 2] + mix - warm
    const hue = (a, b) => 'rgba(' + (red + a) + ',' + (green + a) + ',' + (blue + a * 0.93) + ',' + b + ')'
    const d = between(-0.51, 0.51) * w
    oils.save()
    oils.translate(x, y)
    oils.rotate(angle)
    oils.fillStyle = hue(0, opacity)
    oils.beginPath()
    oils.moveTo(-l * 0.54, d - w * 0.41)
    oils.quadraticCurveTo(-l * 0.11, -w * 0.67, l * 0.53, d - w * 0.44)
    oils.lineTo(l * 0.48, d + w * 0.31)
    oils.quadraticCurveTo(l * 0.1, w * 0.62, -l * 0.43, d + w * 0.49)
    oils.closePath()
    oils.fill()
    // Broken ribbons of dry paint with one raised edge, picked out by sun.
    for (let i = 0; i < 5; i++) {
      const offset = between(-0.56, 0.54) * w
      const tint = i === 0 ? 37 : i === 1 ? -31 : between(-20, 26)
      oils.lineWidth = between(0.1, 0.73) * w * 0.28
      oils.strokeStyle = hue(tint, opacity * between(0.31, 0.9))
      oils.beginPath()
      oils.moveTo(-between(0.26, 0.65) * l, d + offset)
      oils.quadraticCurveTo(-0.12 * l, offset - d, l * between(0.32, 0.68), d + offset * 0.74)
      oils.stroke()
    }
    oils.restore()
  }
  for (const [w, count, alpha] of [
    [15, 1700, 0.72],
    [8, 3820, 0.71],
    [4, 7800, 0.56],
    [1.7, 5800, 0.48],
  ]) {
    for (let i = 0; i < count; i++) stroke(w, alpha)
  }
  const miniature = surface(256)
  miniature.imageSmoothingQuality = 'high'
  miniature.drawImage(oils.canvas, 0, 0, 400, 400)
  const png = await miniature.canvas.convertToBlob()
  return new Uint8Array(await png.arrayBuffer()).toBase64()
}
