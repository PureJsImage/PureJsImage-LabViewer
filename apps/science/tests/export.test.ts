import { expect, it } from 'vitest'
import { exportName } from '../src/features/export.js'

it('names a saved file after the image', () => {
  expect(exportName('gold-hrtem-crop.gsf', 'results.csv')).toBe('gold-hrtem-crop-results.csv')
  expect(exportName('scan.ome.tif', 'view.png')).toBe('scan.ome-view.png')
  expect(exportName('README', 'regions.csv')).toBe('README-regions.csv')
  expect(exportName(undefined, 'regions.csv')).toBe('image-regions.csv')
  expect(exportName('.zgroup', 'view.png')).toBe('image-view.png')
})
