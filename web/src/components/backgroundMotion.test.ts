import { describe, expect, it } from 'vitest'
import { createScene, offsetPoint, sceneTime } from './backgroundMotion'

describe('背景互動', () => {
  it('防偽波紋使用預覽的 0.75 倍速，其他效果維持原速', () => {
    expect(sceneTime('waves', 4)).toBe(3)
    expect(sceneTime('glass', 4)).toBe(4)
    expect(sceneTime('stars', 4)).toBe(4)
  })

  it.each([[375, 812], [1440, 900]])('星點散布整個畫面，重繪時不跳位（%i × %i）', (width, height) => {
    const points: number[][] = []
    const gradient = { addColorStop() {} }
    const ctx = {
      arc(x: number, y: number) { points.push([x, y]) },
      createLinearGradient: () => gradient, createRadialGradient: () => gradient,
      beginPath() {}, moveTo() {}, lineTo() {}, stroke() {}, fill() {}, fillRect() {}, clearRect() {},
    } as unknown as CanvasRenderingContext2D
    const scene = createScene(ctx, 'stars')
    const draw = () => {
      scene.configure(width, height)
      scene.paint(0, { x: 0, y: 0, strength: 0 }, 0)
      return points.splice(0)
    }
    const stars = draw()
    expect(draw()).toEqual(stars)
    // 上緣、中間和下緣都要有星點，避免只聚集在上下兩條曲線。
    for (const start of [0, .4, .8]) {
      const count = stars.filter(([, y]) => y >= height * start && y < height * (start + .2)).length
      expect(count).toBeGreaterThan(stars.length * .06)
    }
  })

  it('物件從原有路徑往滑鼠外側偏移，離開後收斂回原路徑', () => {
    const offset = { x: 0, y: 0 }
    const pointer = { x: 100, y: 100, strength: 1 }
    offsetPoint(offset, 140, 75, pointer, 150, .04)
    expect(offset.x).toBeGreaterThan(0)
    expect(offset.y).toBeLessThan(0)
    const initial = offset.x
    pointer.x = 540
    offsetPoint(offset, 140, 75, pointer, 150, .04)
    expect(offset.x).toBeGreaterThan(0)
    expect(offset.x).toBeLessThan(initial)
    for (let i = 0; i < 50; i++) offsetPoint(offset, 140, 75, pointer, 150, .04)
    expect(offset.x).toBeCloseTo(0)
    expect(offset.y).toBeCloseTo(0)
  })
})
