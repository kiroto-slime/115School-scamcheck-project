import type { Accent, Background } from '../prefs'

export type Scene = Exclude<Background, 'static'>
type Point = { x: number; y: number }
export type Pointer = Point & { strength: number }
type Inks = [string, string, string]

// 每個配色各有一組淺底、深底用色，黑白主題只使用灰階。
const inks: Record<Accent, [Inks, Inks]> = {
  teal: [['#129880', '#426ebb', '#a35595'], ['#73eed0', '#73b4ff', '#e399ce']],
  blue: [['#2676ae', '#148783', '#735bb2'], ['#8ebfff', '#58daca', '#bca6ff']],
  violet: [['#8055bb', '#346dac', '#b54b84'], ['#ba9cff', '#86baff', '#fa9bcd']],
  orange: [['#be5c20', '#b48620', '#ba4867'], ['#f6a66b', '#ffdb87', '#ff93a8']],
  pink: [['#b84979', '#9661ba', '#b06737'], ['#ffaac5', '#cda9ff', '#ffbf94']],
  mono: [['#777777', '#888888', '#666666'], ['#aaaaaa', '#bbbbbb', '#999999']],
}

export const sceneTime = (mode: Scene, seconds: number) => seconds * (mode === 'waves' ? .75 : 1)

function push(dx: number, dy: number, radius: number) {
  const squared = dx * dx + dy * dy
  if (squared >= radius * radius) return 0
  const distance = Math.sqrt(squared)
  return .45 * radius * (1 - distance / radius) ** 2 / Math.max(1, distance)
}

// 只改變相對原路徑的偏移量，游標離開後漸漸歸零。
export function offsetPoint(offset: Point, x: number, y: number, pointer: Pointer, radius: number, dt: number) {
  const dx = x - pointer.x, dy = y - pointer.y
  const force = pointer.strength * push(dx, dy, radius)
  const ease = 1 - Math.exp(-dt * (force ? 12 : 5))
  offset.x += (dx * force - offset.x) * ease
  offset.y += (dy * force - offset.y) * ease
}

type Star = {
  u: number; v: number; phase: number; size: number; tint: number
  offset: Point; position: Point; neighbor?: Star
}

// 分區取樣，讓每區有一顆主星，部分區域有一至兩顆相鄰的小星。
// 隨機位置只在建立星圖時決定，不會因為每幀重畫或換色而跳動。
function scatterStars(width: number, height: number) {
  const cols = Math.min(20, Math.max(5, Math.round(width / 70)))
  const rows = Math.min(13, Math.max(5, Math.round(height / 70)))
  const field: Star[] = []
  for (let cell = 0; cell < cols * rows; cell++) {
    const density = Math.random()
    const count = density < .12 ? 3 : density < .48 ? 2 : 1
    const start = field.length
    for (let attempt = 0; attempt < 8 && field.length < start + count; attempt++) {
      const u = (cell % cols + .11 + Math.random() * .78) / cols
      const v = (Math.floor(cell / cols) + .11 + Math.random() * .78) / rows
      let close = false
      for (let i = start; i < field.length; i++) {
        if (Math.hypot((field[i].u - u) * cols, (field[i].v - v) * rows) < .28) close = true
      }
      if (close) continue
      const first = field.length === start
      field.push({
        u, v, phase: Math.random() * Math.PI * 2, tint: Math.random(),
        size: first && Math.random() < .12 ? 2 : .6 + Math.random() * (first ? .94 : .58),
        offset: { x: 0, y: 0 }, position: { x: 0, y: 0 },
        neighbor: !first && density < .33 ? field[start] : undefined,
      })
    }
  }
  return field
}

export function createScene(ctx: CanvasRenderingContext2D, mode: Scene) {
  const { sin, cos, PI } = Math
  const offsets = Array.from({ length: 3 }, () => ({ x: 0, y: 0 }))
  let field: Star[] = []
  let fieldWidth = 0, fieldHeight = 0
  let width = 0, height = 0, dark = false
  let a: string, b: string, c: string, lines: CanvasGradient

  function configure(w: number, h: number) {
    // 旋轉螢幕或大幅縮放才重排，手機網址列收放沿用原本的星圖。
    if (mode === 'stars' && (Math.abs(w - fieldWidth) > fieldWidth * .3 || Math.abs(h - fieldHeight) > fieldHeight * .3)) {
      field = scatterStars(w, h)
      fieldWidth = w
      fieldHeight = h
    }
    width = w
    height = h
    const html = document.documentElement
    dark = html.classList.contains('dark')
    const accent = html.dataset.accent as Accent
    const palette = Object.hasOwn(inks, accent) ? inks[accent] : inks.teal
    ;[a, b, c] = palette[dark ? 1 : 0]
    lines = ctx.createLinearGradient(0, 0, w, h * .6)
    ;[b, a, b, c, a].forEach((color, i) => lines.addColorStop(i / 4, color))
  }

  function glow(x: number, y: number, radius: number, color: string, alpha: number) {
    const fill = ctx.createRadialGradient(x, y, 0, x, y, radius)
    fill.addColorStop(0, color)
    fill.addColorStop(1, color + '00')
    ctx.globalAlpha = alpha
    ctx.fillStyle = fill
    ctx.fillRect(x - radius, y - radius, 2 * radius, 2 * radius)
  }

  function waves(t: number, pointer: Pointer) {
    const amplitude = Math.min(width, height) * .21
    const count = width < 490 ? 23 : 36
    const radius = Math.min(width * .4, 185)
    const step = Math.max(4, width / 200)
    glow(width * .85, height * .22, radius * 1.85, b, .14)
    glow(width * .13, height * .88, radius * 1.75, a, .17)
    ctx.strokeStyle = lines
    for (let band = 0; band < 2; band++) {
      const base = height * (band ? .81 : .255)
      for (let i = 0; i < count; i++) {
        const n = i / (count - 1), phase = 2.35 * n + t * .37
        ctx.beginPath()
        for (let x = -step; x <= width + step; x += step) {
          const u = x / width, angle = (u * 2.1 + band * .42) * PI
          const curve = .62 * sin(angle + phase) + .27 * cos(1.7 * angle - phase * .81 + t * .37)
            + (n - .5) * .68 + .14 * sin(u * 11 + t * .5 + n * 4)
          const y = base + (band ? -1 : 1) * curve * amplitude
          const dx = x - pointer.x, dy = y - pointer.y
          const force = pointer.strength * .72 * Math.exp(-(dx * dx + dy * dy) / (radius * radius * .48))
          ctx.lineTo(x + dx * force, y + dy * force)
        }
        ctx.lineWidth = i % 8 === 0 ? 1.12 : .8
        ctx.globalAlpha = (.08 + .38 * sin(PI * n) ** .65) * (dark ? .98 : .85)
        ctx.stroke()
      }
    }
  }

  function glass(t: number, pointer: Pointer, dt: number) {
    const unit = Math.max(365, Math.min(width * .77, height))
    glow(width * (.13 + .13 * sin(.39 * t)), height * (.25 + .18 * cos(.32 * t)), unit * .73, a, .31)
    glow(width * (.74 + .11 * cos(.4 * t)), height * (.24 + .14 * sin(.39 * t)), unit * .74, b, .33)
    glow(width * (.74 + .25 * sin(.27 * t)), height * (.94 + .05 * cos(.33 * t)), unit * .75, c, .27)
    // 沿內容兩側緩慢浮動，讓窄螢幕的卡片之間也能看見折射光。
    const orbs = [
      [width - unit * (.078 + .045 * sin(.53 * t)), height * (.25 + .09 * sin(.81 * t)), .116],
      [(width < 768 ? width * .055 : 265) + unit * .042 * cos(.38 * t), height * (.78 + .085 * cos(.48 * t)), .059],
      [width * (.64 + .16 * cos(.46 * t)), 78 + .022 * unit * sin(.52 * t), .024],
    ]
    orbs.forEach(([x, y, size], i) => {
      const r = unit * size
      const offset = offsets[i]
      offsetPoint(offset, x, y, pointer, 110 + r, dt)
      ctx.save()
      ctx.translate(x + offset.x, y + offset.y)
      ctx.rotate(.25 * sin(t * .4 + i))
      glow(0, 0, r * 1.45, a, .14)
      ctx.beginPath()
      ctx.arc(0, 0, r, 0, 2 * PI)
      const rim = ctx.createRadialGradient(-r * .19, -r * .25, 0, 0, 0, r)
      rim.addColorStop(.60, b + '00')
      rim.addColorStop(.83, b)
      rim.addColorStop(.94, c)
      rim.addColorStop(1, a)
      ctx.fillStyle = rim
      ctx.globalAlpha = .27
      ctx.fill()
      ctx.globalAlpha = .88
      const edge = ctx.createLinearGradient(-r, -r * .4, r, r * .5)
      ;['#ffffff', a, b, c, '#ffffff'].forEach((color, j) => edge.addColorStop(j / 4, color))
      ctx.strokeStyle = edge
      ctx.lineWidth = 1.25
      ctx.stroke()
      ctx.clip()
      glow(-r * .54, -r * .68, r * .45, '#ffffff', .4)
      glow(r * .5, r * .69, r * .73, c, .44)
      ctx.strokeStyle = '#ffffff'
      ctx.lineCap = 'round'
      ctx.globalAlpha = .78
      ctx.beginPath()
      ctx.arc(0, 0, r * .89, 3.48, 4.72)
      ctx.stroke()
      ctx.beginPath()
      ctx.arc(0, 0, r * .91, .67, 1.48)
      ctx.stroke()
      ctx.restore()
    })
  }

  function stars(t: number, pointer: Pointer, dt: number) {
    const unit = Math.min(80, width * .13)
    glow(width * .14, height * .77, unit * 3.8, b, .14)
    glow(width * .81, height * .21, unit * 3.4, a, .17)
    ctx.lineWidth = .8
    for (const star of field) {
      const { u, v, phase, tint, size, neighbor, offset, position } = star
      // 鄰近星點一起緩慢漂移，各自保留一點不同的起伏。
      const x = width * u + unit * .19 * sin(6 * v + t * .28) + 2 * cos(t * .45 + phase)
      const y = height * v + unit * .14 * cos(5 * u - t * .24) + 2 * sin(t * .4 + phase)
      offsetPoint(offset, x, y, pointer, 134, dt)
      position.x = x + offset.x
      position.y = y + offset.y
      const color = tint < .08 ? c : tint < .43 ? b : a
      if (neighbor) {
        const other = neighbor.position
        const distance = Math.hypot(position.x - other.x, position.y - other.y)
        ctx.globalAlpha = .32 * Math.max(0, 1 - distance / 78)
        ctx.strokeStyle = color
        ctx.beginPath()
        ctx.moveTo(position.x, position.y)
        ctx.lineTo(other.x, other.y)
        ctx.stroke()
      }
      const light = sin(phase + t * .84)
      if (size === 2) glow(position.x, position.y, 9, color, .35 + .09 * light)
      ctx.beginPath()
      ctx.arc(position.x, position.y, size, 0, 2 * PI)
      ctx.globalAlpha = .42 + size * .18 + .16 * light
      ctx.fillStyle = color
      ctx.fill()
    }
  }

  const draw = { waves, glass, stars }[mode]
  return {
    configure,
    paint(seconds: number, pointer: Pointer, dt: number) {
      ctx.clearRect(0, 0, width, height)
      draw(sceneTime(mode, seconds), pointer, dt)
    },
  }
}
