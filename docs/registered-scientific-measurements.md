# Link a microscope region to an EDS map

Choose **Open linked EDS example** in the [local Science app](http://127.0.0.1:5197/).
Select **Inspect pair**, then **Measure counts**. Four detector pixels contribute
704 counts at 1 keV and 44 at 1.5 keV. Each sum uses the original detector samples.
Changing the display contrast cannot change either sum.

![The reflected microscope region and detector pixel 13 in Lab Results](images/linked-eds.png)

## Start from sibling checkouts

Use the library from [PureJsImage #107](https://github.com/PureJsImage/PureJsImage/pull/107).
The [tested implementation](https://github.com/PureJsImage/PureJsImage/commit/87484ecbb94283c62320bfefcd0ae1347201e626)
has the required public exports. Install the usual dependencies in both
repositories first. These commands start in PureJsImage-LabViewer. They use
Node 26.15.0 for PureJsImage, Node 24.16.0 for Lab and Corepack with pnpm 11.21.0.

```sh
(cd ../PureJsImage && nvm use && npm run build)
nvm use
corepack pnpm dev:science:local -- ../PureJsImage
```

The library path defaults to `../PureJsImage`. After the build,
`corepack pnpm dev:science:local` is enough. Without nvm, set
`PJI_LIBRARY_NODE` to the absolute path of the Node executable matching the
library's `.nvmrc`. The server listens on `127.0.0.1:5197`.
Stop it with Ctrl+C. Run it again after editing either checkout, rebuilding
the library first if its source changed.

The launcher creates a fresh temporary workspace with selected local sources,
the small checked-in Science examples and a new `npm pack --ignore-scripts`
archive. It uses the local pnpm store offline. A missing package there calls
for the normal `corepack pnpm install --frozen-lockfile` in this viewer.
The temporary install checks the archive integrity. Each direct consumer
(imaging, materials-analysis and workspace) resolves the public measurement
entry and measures the control. All three must agree before Lab opens.
The launcher changes only the temporary manifests and lockfile. It removes
that directory on normal exit. For diagnosis, `PJI_KEEP_STAGE=1` keeps the
printed path, including any test outputs. Remove that temporary directory
when finished.

## Check the coordinates

The library generates this control from formulas in
`examples/registered-measurements/sample.ts`. No instrument files are included.
The GSF image is 10 × 8. The EDAX grid is 5 × 4. The image-to-detector
transform is `u = 5 - x/2, v = y/2`. Both use continuous pixel boundaries.
A detector center has coordinates `(i + 0.5, j + 0.5)`.

The [GSF header](https://gwyddion.net/documentation/user-guide-en/gsf.html)
stores the field edges and extents in meters. A starts at (0.5, 0.5) µm.
Its first sample center is (1, 1) µm. B shifts the X edge and centers
by 1 µm. The viewport displays micrometers. The saved request keeps meters.

1. Expand **Calibration and transform** in Analysis. Check the axes,
   channel centers, forward matrix and pair identifier. The example has
   four fit points and one withheld point. Both RMS errors are zero.
   A fit measures coordinate agreement. It cannot prove physical alignment.
2. In **Results**, move **Spectrum sample** with the arrow keys. Select
   **Detector pixel** 13 at index (3, 2). Its center maps to (3, 5) in
   the image, or (3.5, 5.5) µm. The other contributing indices are 7, 8 and 12.
   At the center of image A the cursor reads (5.50, 4.50) µm. At the same
   image position in B it reads (6.50, 4.50) µm.
3. The linked mask shows 16 positive image pixels from 12 overlapping
   patches. The threshold is 128 on the original GSF samples. The stitched
   labels and native detector counts are separate quantities.
4. Choose **Draw ROI**, draw a rectangle or polygon, then return to
   **Analysis**. Choose it under **Region to count**, inspect and measure
   again. Undo, redo and selection changes discard outdated results.
   **Region in saved request** restores the original selection.
   **Cancel EDS** stops a pending request. **Hide EDS** restores
   the normal Results panel.

Try a narrower rectangle with top left (1.5, 1.5), width 3.25 and height
4 in image pixels. This spans [2, 5.25) × [2, 6) µm in A. Only detector
indices 8 and 13 remain. The windows give 362 and 23 counts.

## Use your own files or reopen a job

Open the local GSF image first. Keep component zero on the original XY plane
with the file calibration. Under **Analysis → Choose EDAX files**, select
one SPD map, the exact SPC and IPR companions used if applicable, and one
registered request JSON or saved job ZIP. Prepare the alignment in the
library's [registration example](https://github.com/PureJsImage/PureJsImage/blob/87484ecbb94283c62320bfefcd0ae1347201e626/docs/measurement-registered.md)
or CLI. A matching filename, grid size or scale cannot supply it.
Missing alignment and a changed map give separate diagnostics.

**Save job ZIP** includes the new result and selected native samples. Review
the contents before sharing. This export is separate from a Lab project.
Use **Reopen job** with the original files still attached, then **Inspect pair**
and **Verify originals**. Opening another image releases the attachments.
Select them again after reloading. Original replay uses the saved read limits.
A renamed IPR must match its recorded content digest. Drawing a different
ROI keeps this calibration check and starts a new measurement with the
usual read limits.

Original replay checks the saved calibration. If you saved an example with
the earlier GSF reader, the [library verifier](https://github.com/PureJsImage/PureJsImage/blob/codex/registered-scientific-measurements/docs/measurement-registered.md#save-and-replay)
can still check its embedded subset. Inspect the corrected axes and create
a fresh request before measuring the originals again.

This local workflow accepts up to 64 MiB combined, including at most 1 MiB
of request JSON or an 8 MiB ZIP. A job supports up to 256 polygon vertices,
1,024 selected detector pixels, 4,096 channels, eight windows and a 4 MiB
numeric subset. Only threshold masks of at most 400 output cells have a
stitched preview. Without SPC calibration use bin windows. For larger
acquisitions, different microscope formats or Bruker BCF, use the library
CLI or website. Files stay in the local workbench and its imaging Worker.

## Verify the packed browser workflow

```sh
corepack pnpm test:science:local -- ../PureJsImage
corepack pnpm check
```

Run the commands separately with Google Chrome installed and port 4173
free. The first checks the staged package, type-checks the Science projects
and runs the built app in Chrome. It compares the complete browser ZIP to
the one produced through the Node API, reopens it, checks a swapped map and
a changed image, tests renamed and changed IPR files, cancels a run and
draws a region. The second checks the normal workspace with its published
dependency.

The default package still uses PureJsImage 0.26.0. Its GSF formula
`gsf-extent-per-sample-v1` exposes raw edge offsets. Only for that formula
does the display use the offset at the outer boundary. The corrected
`gsf-pixel-center-v2` already places the origin at the first sample center.
This display rule changes neither the file nor the saved measurements.

For a future published upgrade, enable the [imaging provider](../packages/imaging/src/registered-support.ts)
with the same lazy Worker import used by the [local launcher](../tooling/scripts/science-local.ts)
after the ordinary workspace pins support the public exports. No new reader
or numerical implementation lives in Lab.

To check the example outside Lab, unpack the ZIP and follow the
[independent replay steps](https://github.com/PureJsImage/PureJsImage-corpus/blob/202f52153736d66088e4c055d8fce5df7abc45a7/docs/measurement-checks.md#compare-a-cli-job-or-a-browser-export)
from [corpus #4](https://github.com/PureJsImage/PureJsImage-corpus/pull/4).
Use case `A` with the original example region. The verifier checks the
four detector indices, both window totals and the 12 overlapping patches.
A hand-drawn region needs its own reference values.

See [the library checklist](https://github.com/PureJsImage/PureJsImage/blob/codex/registered-scientific-measurements/docs/registered-scientific-measurements.md)
for the test data and limits.
