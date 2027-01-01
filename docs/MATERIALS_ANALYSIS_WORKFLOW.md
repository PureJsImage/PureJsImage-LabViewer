# From an image to numbers

This page follows one image through the Lab: measure a region, find the areas past a threshold, count
particles, read the results and go back to the settings that made them. Files stay on the device.
Every number comes from the values in the file. The contrast of the picture never changes it.

## Draw and measure a region

1. Open an image and choose a tool above it: **Point**, **Line** or **Rectangle**. The other shapes
   are in **More**. Drag in the image. For a polygon or a polyline, click each corner and press
   **Enter**. A double click, or a click on the first corner of a polygon, also finishes it.
   Rectangles have their edges on whole pixels.
2. Use **Move** to drag a handle. The opposite corner or side stays in place. Each finished change is
   one step to undo. Press **Escape** to end a shape that is not finished. Press **Delete** to remove
   the selected region when the image or the row of the region has the focus.
3. The **Measure** tab shows the numbers of the region. Results disappear when their region changes,
   because they describe the old one. The standard deviation is divided by the number of samples,
   and not by one less. An outline that crosses itself is measured from its counted pixels.
4. The **Files** panel lists the regions of this plane. Hidden regions stay in the project.

Without a pixel size in the file, lengths stay in pixels. The Lab never invents a unit.

## Choose an analysis

The **Analysis** tab lists the tasks. One is open at a time. Each has one main button. Settings that
most people leave alone are under **More settings**, which says how many of them were changed.

| Task | What it gives |
| --- | --- |
| Values of a region | A histogram or a line profile |
| Count particles | Number, size and shape of separate things |
| Find areas past a threshold | Connected pixels above or below a value |
| Surface roughness | Ra, Rq and Rz of a height map |
| Spatial frequencies (FFT) | Distances that repeat, such as lattice planes |
| Combine planes | Mean, maximum, side by side, or aligned, for a stack |

Before a run, the panel says how much memory it needs, and how long it takes if that is more than a
second. If the image is too large for the chosen settings, it says so and does not start.
**Cancel** or **Escape** ends a run. The result before it stays.

## Find areas past a threshold

1. Choose a comparison and a value. **Preview threshold** shows the areas in the image while you
   change the value. A preview is no step of the project.
2. Under **More settings**, choose if pixels belong together at their corners too, or only at their
   sides.
3. **Find connected regions** measures each area. **Apply threshold** only makes the image of the
   areas, as a step for other operations.

The result counts connected regions. That is no count of cells or particles: two that touch are one
region, and a bit of dirt is one too. Compare the colored areas with the image first.

## Read the results

The **Results** panel opens under the image. It gives the number that was asked for, a few facts, the
charts and a table.

- The head of each column names the unit. A click on it sorts all rows, and another click turns the
  order around. **Area at least** leaves out small ones. The count above the table is still the count
  of the whole result, and the number of rows that fit stands beside the filter.
- A click on a row marks the object in the image. A click on an object in the image shows its row,
  also on another page of the table.
- In a chart, move the pointer or use the arrow keys to read a value.
- **Export CSV** saves all rows, with the unit in each head, such as `perimeter (nm)`. **More** has the
  page on the screen, JSON and the clipboard.
- **Settings** leads back to the task with the settings of this result.
- **Keep in project** keeps the numbers with the project. The **Files** panel lists them with their
  region, their settings and their date.

The **Steps** tab lists what was done to the image, in order, with the settings of each step.

## How it works

Sorting and filtering run in the imaging Worker. The page gets 50 rows at a time, and an export asks
for 200 rows per message, so a complete table never crosses to the page at once. Settings are checked
and planned before the project changes, and a run that fails leaves the project as it was. Results
and the images of steps are handles. Closing a dataset or replacing a result releases the result,
then its plan, then its tiles.
