<p align="center">
  <img src="apps/science/public/purejsimage.png" width="88" height="88" alt="" />
</p>

<h1 align="center">PureJsImage Lab</h1>

<p align="center">
  Inspect scientific images, measure regions and count particles in your browser.
</p>

<p align="center">
  <a href="https://lab.purejsimage.com/"><strong>Open Lab</strong></a> ·
  <a href="https://geo.purejsimage.com/">Open Atlas</a> ·
  <a href="https://purejsimage.com/">Library docs</a> ·
  <a href="https://github.com/PureJsImage/PureJsImage">Source library</a> ·
  <a href="https://github.com/PureJsImage/PureJsImage-corpus">Test corpus</a> ·
  <a href="CHANGELOG.md">Changes</a>
</p>

[![PureJsImage Lab with an electron micrograph of gold nanoparticles. A rectangle lies on one particle, and the panel shows a mean of 663.2 and a size of 1.944 by 1.944 nm](docs/images/lab-measure-gold.webp)](https://lab.purejsimage.com/)

*Gold nanoparticles, cropped from a [micrograph by Sytwu and others](https://doi.org/10.7941/D1SP93), CC0.*

Lab opens images, stacks, spectra and papers from scientific instruments. It shows what is in a file, measures it, and saves citations: small files that lead others back to the same place and the same number. Your files stay on your device.

## Three things to try

All files below come with Lab. Nothing needs an account or an upload.

### Measure a gold particle, and prove the number

1. Open [Lab](https://lab.purejsimage.com/) and choose **Gold nanoparticles**.
2. Drag a rectangle over one particle. **Measure** shows the mean, the range and the size in nanometers. The file gives no unit for its values, and Lab says so.
3. To get the same number as here, choose **Edit position** and enter x **340**, y **560**, width **96** and height **96**. The mean is **663.2** and the region measures 1.944 × 1.944 nm.
4. Choose **Contrast** and change the display range. The picture changes. The number in **Measure** stays.
5. Choose **Cite**. Lab reads the file a second time and compares. Then choose **Save citation**.
6. Reload the page, choose **Open a citation** and select the saved file. Then choose **Open the example**. Lab says that it is the same file, and that the number is the same.

![The opened citation. The panel says that this file matches the citation, and shows the cited mean and the mean of this file, both 663.2](docs/images/lab-citation-check.webp)

If one value in that region changes, Lab says so and shows both numbers.

### Find a figure in a paper again

1. On the first screen choose **Petal cells in a paper**. It opens [a paper by Takehara and others](https://doi.org/10.1371/journal.pone.0232992) at page 4, with the **Region** tool.
2. Drag a region over panel C of the figure. Lab calls it a **Page region**: a cut of the page, with letters and lines. A figure in a paper is not the file of the instrument.
3. Choose **Show the stored picture** to see the pixels inside the PDF, 2220 × 1521 of them. **Back to page** leads back to the figure.
4. The authors published the original file of panel C. **Open the original** shows it beside the page.
5. Choose **Cite**, then **Save citation**. Later choose **Open**, then **Files**, and select the citation and the PDF together. Lab leads to the same place, also when the view is turned.

![Panel C of the figure on the left, and the original file of the microscope on the right with the part that the paper shows](docs/images/lab-paper-original.webp)

*[Paper](https://doi.org/10.1371/journal.pone.0232992) and [original file](https://doi.org/10.6084/m9.figshare.7477886.v2) by Takehara and others, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).*

### Read a file that you do not know

1. Choose **Titan, seen by ALMA**, or drop a file of your own on the window.
2. **Info** says what the file is: one image at 131 frequencies, 349.45587 to 349.42413 GHz, in Jy/beam. Below that are the axes, what you can do next and the source.
3. Under the image is the spectrum of pixel 24, 38. Its highest value is 0.4571 Jy/beam on plane 10 of 131. Move the slider to another plane, and **Peak** leads back to this one. Click any other pixel to read its spectrum.
4. Open another file. Nothing of the first one is left.

If a file needs a second one, such as `scan.hdr` and `scan.img`, Lab names the missing file. If a file is damaged, Lab says so and keeps the image before.

Lab comes with 20 [examples](docs/CORPUS_AUDIT.md). Besides these there are a step height grid, a stack of microtubules, a HeLa cell section with [a height range of 141.6 nm](apps/science/public/examples/real/README.md#hela-cell-section-topography), micrographs of cells, bacteria and viruses, linked EDS files, and generated images with known answers. **E. coli colony (real SEM)** shows an analysis that is done: 152 connected regions. Parts of cells and the text bar are among them, so this is not a number of bacteria.

## Choose a workspace

| Workspace | Use it for | Run locally |
| --- | --- | --- |
| [Lab](https://lab.purejsimage.com/) | Microscopy, particle analysis, line profiles, FFTs, surface measurements and image stacks | `pnpm dev` |
| [Atlas](https://geo.purejsimage.com/) | [Geospatial raster analysis](docs/GEO_RASTER_ANALYSIS.md), including GeoTIFF, cloud optimized GeoTIFF, GeoZarr, band math and terrain profiles | `pnpm dev:geo` |
| Gallery | A local directory of the two apps and a planned medical workspace | `pnpm dev:gallery` |

Both workspaces use the public exports of [purejsimage 0.34.0](https://www.npmjs.com/package/purejsimage/v/0.34.0). Each app has its own Vite build and Cloudflare configuration.

### Open your own files

Drop files anywhere on the window or choose **Open**, then **Files**. Select files that belong together at the same time. **Web address** opens an HTTPS source that permits browser access and range reads. The same menu opens OME-Zarr as a folder, a ZIP file or a web address.

Lab uses all [140 scientific browser readers](docs/IMAGING_WORKER.md#scientific-reader-coverage) in PureJsImage 0.34.0. Open **Files** in the left rail, expand **Supported formats** and search by name or extension. Choose a reader there if the file has no extension, if several readers share one, or if automatic detection reaches its limit.

- For a Zarr array, N5 dataset or Neuroglancer volume, choose the reader and select the folder that contains its root metadata. For Astronomy Zarr, enter the array path first. It defaults to `SKY`.
- For a file pair such as `.imzML` and `.ibd`, choose both together. Lab accepts up to 256 local files. The dedicated **OME-Zarr** directory picker accepts up to 4,096.
- A file with only spectra or curves shows a graph in place of the image. A long one has **Next samples** and **Previous samples**, which move through 4,096 samples at a time. Closing the spectrum returns to your image.
- A PDF opens as a paper. A saved citation opens alone and then asks for its file, or together with its file. The Lab looks at the content of a file, so a file with another name ending opens too.

Each reader supports specific data types, layouts and compression methods. See the [browser checks and known limits](docs/IMAGING_WORKER.md#browser-checks).

Scroll to zoom, hold **Space** and drag to pan, or search all commands with **Ctrl+K**. **Display** changes how the image looks. **Measure** and **Analysis** work with the values of the file. See [From an image to numbers](docs/MATERIALS_ANALYSIS_WORKFLOW.md). [Script Studio](docs/SCRIPTING_PLUGIN_V2.md) lets you inspect and replay workflows.

### Explore a stack or spectrum

Open **Drifting calibrated stack** in the example library to try playback. Use the controls under the image to step through the planes, drag the slider or choose a playback speed. If the file has several axes, choose which one to move through. The other positions stay fixed. **Display** has the same positions as numbers that count from 0.

- Switch images or channels with the menus under the image. The slider counts from 1 and shows physical coordinates when the file provides them.
- Draw a rectangle with the **Rectangle** tool and read its numbers in **Measure**. To measure the same area on another plane, select the rectangle, move to that plane and choose **Copy region to this plane**. The original stays on its plane.
- The histogram in **Display** covers the whole plane. For a large plane Lab reads a part of it and says how many samples that were.
- In a DM3 or DM4 file with images and spectra, choose one in the menu **Spectrum**. Its graph stays open under the image. Click the curve or use the arrow keys to inspect the original values.
- For a spectral map, choose **Move** and click a pixel, or use **Read a spectrum** for the pixel in the middle. If the spectrum runs along the planes, the line in the curve marks the plane on the screen. Click the curve or use the arrow keys to go to another plane. A separate companion spectrum describes its own dataset.
- Choose **Keep to compare**, then select a second pixel to compare their spectra. With the image focused, Shift with an arrow key moves one pixel at a time. The dashed curve is the kept pixel. The difference is the current value minus the kept value.
- Use **Peak** to go to the highest finite value. For long spectra, **Page peak** searches the current page. **CSV** includes calibrated coordinates and both curves when a pixel is kept. **Cite** marks the pixel with a point, and its value can be cited in **Measure**. For spectra longer than 100,000 samples, **Page CSV** exports the visible page. CSV exports have a 16 MiB limit.
- **Save** in the menu **Project** remembers the image, channel, plane, kept pixel and spectrum selection. After reopening a local project, choose the original files to restore the view. Playback starts paused.

See [spectrum support and limits](docs/IMAGING_WORKER.md#stacks-and-spectra) for details.

### What stays on your device

Opening a local file and running ordinary analysis require no account, upload or API key. Projects live in the current browser profile. Export a project for safekeeping and keep its original files available for rebinding. Remote sources and catalog searches contact the servers you select.

The AI assistant is optional. Connecting OpenRouter and using the assistant sends messages and tool results to the selected model through OpenRouter. Lab can automatically share bounded image previews, run local analyses and execute sandboxed scripts during a task. The model has no direct access to raw files or credentials. Leave the assistant disconnected for sensitive specimens. **Remember on this browser** is on by default. Clear it to keep the key in the current tab only.

Atlas uses separate approvals for remote requests, previews and exports. See [agent permissions](docs/AGENT_V2.md#product-policy-profiles), [Atlas controls](docs/ATLAS_AGENT.md) and [particle analysis](docs/SEGMENTATION_PARTICLE_ANALYSIS.md).

## Develop locally

Use Node.js 24 from [`.nvmrc`](.nvmrc) and the pinned pnpm version through Corepack.

```sh
git clone https://github.com/PureJsImage/PureJsImage-LabViewer.git
cd PureJsImage-LabViewer
corepack enable
pnpm install --frozen-lockfile
pnpm dev
```

Open the URL Vite prints. Keep credentials out of `VITE_` variables, which are visible to the browser. To serve the built Lab instead, run `pnpm build:science` and then `pnpm --filter @pji-workbench/science preview`.

Run `pnpm check` before handing off a change. It checks the code, builds the apps and runs a few browser tests in Google Chrome. The tests need Chrome on your computer, and once `pnpm exec playwright install ffmpeg` for their recordings. `pnpm test:e2e:science` runs all browser tests of Lab in Chrome, Firefox and WebKit. It also needs `pnpm exec playwright install firefox webkit`. See [quality gates](docs/QUALITY_GATES.md).

### Link a microscope region to an EDS map

In Lab, open **Examples**, then **Linked EDS counts**. Choose **Check the files**, then **Count X-rays**. Results should show **704** and **44** counts across four map pixels. Use **Save as ZIP** to keep the counts.

The [measurement guide](docs/registered-scientific-measurements.md) covers supported GSF and EDAX files, drawing a new region, replay and limits.

## Commands

| Command | Purpose |
| --- | --- |
| `pnpm dev` / `pnpm dev:science` | Run the science Vite development server |
| `pnpm dev:workbench` | Compatibility alias for `pnpm dev:science` |
| `pnpm dev:gallery` | Run the gallery linker |
| `pnpm dev:geo` | Run PureJsImage Atlas |
| `pnpm build` | Build every package and app, then enforce bundle budgets |
| `pnpm build:science` / `build:gallery` / `build:geo` | Build one application |
| `pnpm test:reader-corpus` | [Offline numerical checks](docs/IMAGING_WORKER.md#offline-numerical-check) with the external scientific corpus cache |
| `pnpm test:science` / `test:gallery` / `test:geo` | Run that app's Vitest project |
| `pnpm check` | Run code/build gates, the reliable Chromium E2E sample, and deployment dry-runs |
| `pnpm check:full` | Run code/build gates and every Science/Geo browser project before deployment dry-runs |
| `pnpm typecheck` | Type-check every workspace project |
| `pnpm lint` | Run `biome check`, architecture boundaries, and static security checks. |
| `pnpm format` | Format the repository with Biome |
| `pnpm format:check` | Check formatting without writing |
| `pnpm test` | Run all Vitest projects |
| `pnpm test:watch` | Run Vitest in watch mode |
| `pnpm test:e2e` | Run all Playwright science and geo browser projects |
| `pnpm test:e2e:quick` | Run the fixed Science/Geo Chromium sample, serially and without retries |
| `pnpm test:e2e:full` | Explicit alias for the exhaustive Science/Geo browser matrix |
| `pnpm test:e2e:science` | Run the science Playwright suite |
| `pnpm test:e2e:geo` | Run the geo Atlas Playwright suite |
| `pnpm test:a11y` | Run accessibility-tagged Chromium checks |
| `pnpm test:visual` | Run deterministic visual-invariant checks for science and geo |
| `pnpm test:corpus` | Validate the example manifest, pinned assets and generated fixtures |
| `pnpm test:performance` | Check tile budgets and measure the first screen. `PJI_TIMING=1` adds the limit for its time |
| `pnpm deploy:dry-run` | Validate science, geo, and gallery Cloudflare uploads without deploying |
| `pnpm clean` | Remove generated workspace output |

## Repository map

```text
apps/gallery               Lightweight linker (Science, Geo, planned Medical)
apps/science               PureJsImage Lab     → lab.purejsimage.com
apps/geo                   PureJsImage Atlas → geo.purejsimage.com
apps-e2e/science           Playwright product tests for the science app
apps-e2e/geo               Playwright tests for Atlas catalog, remote COG, and X-ray
packages/domain-science    Science catalogs, workflows, actions, and panels
packages/domain-geo        Geo domain model, CRS helpers, STAC client, catalog registry, Atlas copy
packages/workbench-core    Headless shared runtime and profile types
packages/workbench-react   Shared React workbench shell
packages/contracts         JSON-safe cross-runtime contracts
packages/workspace         Immutable semantic workspace foundations
packages/imaging           Imaging Worker, readers and raster integration
packages/viewport          Framework-neutral camera/render contracts
packages/agent             Agent policy and deterministic tool-host foundations
packages/plugin-sdk        Declarative plugin and recipe contracts
packages/ui                Generic accessible React UI primitives
packages/test-corpus       Generated and bundled examples, integrity checks and expected results
packages/materials-analysis  Trusted science/materials algorithm package
tooling/typescript         Shared strict TypeScript configuration
tooling/vitest             Shared unit-test configuration
tooling/playwright         Shared browser-test documentation
tooling/scripts            Boundary, security, and bundle-budget checks
services                   Documented future backend boundary only
```

## What is checked and what is not

### Verified

| Part | How |
| --- | --- |
| Opening files | 525 cases of the [public corpus](https://github.com/PureJsImage/PureJsImage-corpus) in Chrome, Firefox and WebKit. In 493 of them the values are compared with references. [Nine known gaps](docs/IMAGING_WORKER.md#offline-numerical-check) are listed |
| Numbers of regions, roughness, shapes, projections and FFT profiles | Compared with separate calculations on the same values |
| Citations | Lab reads the file a second time before it saves one. Values of the cited places are compared with other readers |
| The three journeys above | Tested as a whole in the three browsers, by mouse and by keyboard alone |
| Saved projects | The steps run again when the original file is chosen, and give the same tables |

The standard deviation is divided by the number of samples. Median and quartiles are interpolated between samples.

### Experimental

| Part | What to look out for |
| --- | --- |
| Particle counts | Compared with published masks of [cell nuclei](docs/PARTICLE_ANALYSIS_BBBC039_EVAL.md). For [lipid particles](docs/PARTICLE_ANALYSIS_NIST_LNP_EVAL.md) only the covered area is compared. Other images are not checked. The result says "objects found". Look at the overlay before you call them cells or particles |
| AI assistant | Tested with prepared answers of a model. Look at **Steps** and **Results** to see what it did |
| Linked EDS files | Two kinds of files, see [the guide](docs/registered-scientific-measurements.md) |
| Regions in older projects of Nanonis SXM and NanoScope files | Newer readers turn some of these scans upside down. Lab says so and does not move the regions. Check where they lie |
| Screen readers | Automatic checks only. Nobody has tested Lab with its users yet |
| Phones, and a page zoom of 200 percent | Lab opens, shows and measures, but the image is small and some tools need a larger window |

### Missing

- Citations of lines, ellipses, polygons and web addresses
- Papers inside saved projects
- Color pictures in color. Lab shows one channel at a time
- Directions on the sky for FITS files. Lab shows distances from the reference pixel
- The map scale of PDS3 files
- Results of a run over several files. Lab says for each file if the steps fit, and keeps no numbers
- Text recognition in scanned papers
- Raised and lowered characters in the text of a paper. They are written on the line, so compare a formula with the picture of the page

The page on [numbers that others can check](docs/milestones/checked-numbers.md) has the decisions and the open points.

## Architecture and deployment

Applications compose packages through public entry points. `packages/imaging` owns the live imaging Worker. `packages/materials-analysis` supplies the trusted materials extension. Contracts, workspace state, agent policy and the plugin SDK stay independent of React and the DOM. Read the [architecture](docs/ARCHITECTURE.md) and [shared workspace decision](docs/adr/0001-shared-showcase-monorepo.md) before changing package boundaries.

The Lab and Atlas Cloudflare Workers are `purejsimage-materials-workbench` and `purejsimage-geo`. Each app has its own `wrangler.jsonc`. Use `pnpm deploy:dry-run` to validate all three builds. For an authorized production release, build first and use `pnpm deploy:science` or `pnpm deploy:geo` for the intended site. The [library repository](https://github.com/PureJsImage/PureJsImage) publishes the main site at [purejsimage.com](https://purejsimage.com/).

The apps run without a project backend. See [services](services/README.md) for the optional service boundary. Normal CI uses local fixtures and fake model responses. Paid evaluations and live catalogs are separate, opt-in checks.
