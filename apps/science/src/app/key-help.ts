/** The help shows these keys. */
export const KEY_HELP: readonly Readonly<{
  title: string
  keys: readonly (readonly [keys: string, does: string])[]
}>[] = [
  {
    title: 'Files and project',
    keys: [
      ['Ctrl O', 'Open files'],
      ['Ctrl S', 'Save the project'],
      ['Ctrl Shift O', 'Open a saved project'],
      ['Ctrl Z', 'Undo'],
      ['Ctrl Shift Z', 'Redo'],
      ['Ctrl K', 'Search commands'],
      ['?', 'Show this help'],
    ],
  },
  {
    title: 'Tools',
    keys: [
      ['V', 'Move'],
      ['P', 'Point'],
      ['L', 'Line'],
      ['R', 'Rectangle'],
      ['E', 'Ellipse'],
      ['G', 'Polygon'],
      ['Enter', 'Put a region in the middle, or close a polygon'],
      ['Esc', 'Cancel drawing, reading, opening or a run'],
      ['Delete', 'Remove the region'],
    ],
  },
  {
    title: 'View',
    keys: [
      ['F', 'Fit the image'],
      ['1', 'One image pixel on one screen pixel'],
      ['W', 'Fit the width of a page'],
      ['+ and −', 'Zoom'],
      ['Arrow keys', 'Move the view'],
      ['Shift and arrow keys', 'Move the point or the region by one pixel'],
    ],
  },
  {
    title: 'Planes and spectrum',
    keys: [
      ['] or Page Down', 'Next plane'],
      ['[ or Page Up', 'Plane before'],
      ['S', 'Close the spectrum'],
    ],
  },
  {
    title: 'Places',
    keys: [
      ['F6', 'Next area'],
      ['Shift F6', 'Area before'],
      ['Arrow keys', 'Next button in a row of tools'],
    ],
  },
]
