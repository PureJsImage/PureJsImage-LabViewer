import { expect, type Page } from '@playwright/test'
import { chooseImageTool, waitForWorkbenchSettled } from './workbench.js'

/** Opens files as a person does, and waits for the first picture of the first one. */
export async function openFiles(page: Page, ...files: readonly File[]): Promise<void> {
  await chooseFiles(page, ...files)
  await waitForWorkbenchSettled(page)
}

/** Opens files and does not wait until every part of the picture is there. */
export async function chooseFiles(page: Page, ...files: readonly File[]): Promise<void> {
  const [first] = files
  if (first === undefined) throw new Error('No file to open')
  await selectFiles(page, ...files)
  await expect(page.getByRole('img', { name: /Scientific image viewport/u })).toBeVisible()
  await expect(page.getByText(first.name).first()).toBeVisible()
}

/** Chooses any files and waits for nothing. */
export async function selectFiles(page: Page, ...files: readonly File[]): Promise<void> {
  await page.getByLabel('Choose local scientific files').setInputFiles(
    await Promise.all(
      files.map(async (file) => ({
        name: file.name,
        mimeType: 'application/octet-stream',
        buffer: Buffer.from(await file.arrayBuffer()),
      })),
    ),
  )
}

/** Drops any files on the image area and waits for nothing. */
export async function dropFiles(page: Page, ...files: readonly File[]): Promise<void> {
  const parts = await Promise.all(
    files.map(async (file) => ({
      name: file.name,
      base64: Buffer.from(await file.arrayBuffer()).toString('base64'),
    })),
  )
  const dataTransfer = await page.evaluateHandle((dropped) => {
    const transfer = new DataTransfer()
    for (const { base64, name } of dropped)
      transfer.items.add(
        new File([Uint8Array.from(atob(base64), (letter) => letter.charCodeAt(0))], name),
      )
    return transfer
  }, parts)
  await page.getByRole('region', { name: 'Image viewport' }).dispatchEvent('drop', { dataTransfer })
}

/**
 * Where pixels of the image lie in the window. A whole number is the corner of a pixel. A panel that
 * opens moves the image, so this waits until the image has kept its place for some frames.
 */
export async function onScreen(
  page: Page,
  ...points: readonly (readonly [x: number, y: number])[]
): Promise<readonly { x: number; y: number }[]> {
  // A panel that opens changes the size of the image first, and its place one frame later.
  await page.waitForFunction(() => {
    const canvas = document.querySelector('canvas[data-camera-zoom]')
    if (!(canvas instanceof HTMLCanvasElement)) return false
    const width = Math.round(canvas.clientWidth * Math.min(2, devicePixelRatio))
    const height = Math.round(canvas.clientHeight * Math.min(2, devicePixelRatio))
    const isDrawn = canvas.closest('[data-render-settled]')?.getAttribute('data-render-settled')
    return canvas.width === width && canvas.height === height && isDrawn === 'true'
  })
  return page
    .getByRole('img', { name: /Scientific image viewport/u })
    .evaluate(async (element, places) => {
      const canvas = element as HTMLCanvasElement
      const placeNow = (): string => {
        const { left, top, width, height } = canvas.getBoundingClientRect()
        const { cameraCenterX, cameraCenterY, cameraZoom } = canvas.dataset
        return [left, top, width, height, cameraCenterX, cameraCenterY, cameraZoom].join(' ')
      }
      for (let still = 0, before = placeNow(); still < 6; ) {
        await new Promise((resolve) => requestAnimationFrame(resolve))
        const now = placeNow()
        still = now === before ? still + 1 : 0
        before = now
      }
      const { left, top, width, height } = canvas.getBoundingClientRect()
      const { cameraCenterX, cameraCenterY, cameraZoom } = canvas.dataset
      const zoom = Number(cameraZoom)
      return places.map(([x, y]) => ({
        x: left + width / 2 + (x - Number(cameraCenterX)) * zoom,
        y: top + height / 2 + (y - Number(cameraCenterY)) * zoom,
      }))
    }, points)
}

export type Tool = 'Move' | 'Point' | 'Line' | 'Rectangle' | 'Ellipse'

/** Draws from one place to the other, in pixels of the image. */
export async function draw(
  page: Page,
  tool: Tool,
  from: readonly [x: number, y: number],
  to = from,
): Promise<void> {
  await chooseImageTool(page, tool)
  const [start, end] = await onScreen(page, from, to)
  if (start === undefined || end === undefined) throw new Error('The image has no place')
  await page.mouse.move(start.x, start.y)
  await page.mouse.down()
  await page.mouse.move((start.x + end.x) / 2, (start.y + end.y) / 2)
  await page.mouse.move(end.x, end.y)
  await page.mouse.up()
}

export async function openMeasureTab(page: Page): Promise<void> {
  await page.getByRole('tab', { name: 'Measure', exact: true }).click()
}
