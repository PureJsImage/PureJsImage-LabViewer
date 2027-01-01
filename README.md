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

[![PureJsImage Lab displaying a scanning electron micrograph of E. coli with a segmentation overlay, particle controls and measurement distributions](docs/images/lab-ecoli.png)](https://lab.purejsimage.com/)

*E. coli colony, CDC / Janice Haney Carr, PHIL 10071. Lab displays the [public-domain micrograph](https://commons.wikimedia.org/wiki/File:Scanning_electron_micrograph_of_an_E._coli_colony.jpg) as a grayscale image with a colored analysis overlay.*

## Try a measurement

1. Open [Lab](https://lab.purejsimage.com/) and choose **E. coli colony**. Select **Open analyzed example** on the **E. coli colony (real SEM)** card.
2. Compare the colored regions with the cell edges and the instrument labels. The preset finds **152 connected regions** in this image. Several are parts of a single cell or bits of text. Use this result to review the segmentation. It does not measure the number of bacteria.
3. Use **Results** under the image to see the sizes, select an object or export the table. The original image contains a visible scale bar but no machine-readable pixel spacing. Measurements stay in pixels.
4. To try a calibrated measurement, open **Examples** from the left rail and search for **Calibrated particle field**. Draw a line with the **Line** tool and check its length in nanometers in **Measure**. The synthetic image has a known pixel size of **0.42 nm/px**.

The [example library](docs/CORPUS_AUDIT.md) has 19 ready scenarios. The first five on the start page are a gold micrograph, a step height grid, a spectral cube of Titan, a paper with electron micrographs and a stack of microtubules. Search for **topography** to measure height on a 25 × 25 µm HeLa cell section. The [surface walkthrough](apps/science/public/examples/real/README.md#hela-cell-section-topography) shows how to check its 141.6 nm height range. You can also inspect a calibrated Leica slice, open six generated datasets or explore six examples from four public-domain micrographs. The HeLa and E. coli micrographs each have an original JPEG and a grayscale GSF intensity image.

## Choose a workspace

| Workspace | Use it for | Run locally |
| --- | --- | --- |
| [Lab](https://lab.purejsimage.com/) | Microscopy, particle analysis, line profiles, FFTs, surface measurements and image stacks | `pnpm dev` |
| [Atlas](https://geo.purejsimage.com/) | [Geospatial raster analysis](docs/GEO_RASTER_ANALYSIS.md), including GeoTIFF, cloud optimized GeoTIFF, GeoZarr, band math and terrain profiles | `pnpm dev:geo` |
| Gallery | A local directory of the two apps and a planned medical workspace | `pnpm dev:gallery` |

Both workspaces use the public exports of [purejsimage 0.34.0](https://www.npmjs.com/package/purejsimage/v/0.34.0). Each app has its own Vite build and Cloudflare configuration.

### Open your own files

Drop a file onto the viewport or use **Open files**. Select all required companion files together. Choose **Open URL** for an HTTPS source that permits browser access and range reads. The **OME-Zarr** menu accepts a directory, ZIP archive or store URL.

Lab uses all [140 scientific browser readers](docs/IMAGING_WORKER.md#scientific-reader-coverage) in PureJsImage 0.34.0. Expand **Supported formats** in the navigator and search by name or extension. Choose a reader there if the file has no extension, if several readers share one, or if automatic detection reaches its limit.

- For a Zarr array, N5 dataset or Neuroglancer volume, choose the reader and select the folder that contains its root metadata. For Astronomy Zarr, enter the array path first. It defaults to `SKY`.
- For a file pair such as `.imzML` and `.ibd`, choose both together. Lab accepts up to 256 local files. The dedicated **OME-Zarr** directory picker accepts up to 4,096.
- A file with only spectra or curves shows a graph in place of the image. Use **Next samples** and **Previous samples** to move through 4,096 samples at a time. Closing the spectrum returns to your image.
- A PDF opens as a paper. A saved citation opens alone and then asks for its file, or together with its file. The Lab looks at the content of a file, so a file with another name ending opens too.

Each reader supports specific data types, layouts and compression methods. See the [browser checks and known limits](docs/IMAGING_WORKER.md#browser-checks).

Scroll to zoom, hold **Space** and drag to pan, or search all commands with **Ctrl+K**. **Display** changes how the image looks. **Analysis** works with the values of the file. See [From an image to numbers](docs/MATERIALS_ANALYSIS_WORKFLOW.md). [Script Studio](docs/SCRIPTING_PLUGIN_V2.md) lets you inspect and replay workflows.

### Explore a stack or spectrum

Open **Drifting calibrated stack** in the example library to try playback. Use the controls under the image to step through the planes, drag the slider or choose a playback speed. If the file has several axes, choose which one to move through. The other positions stay fixed. **Display** has the exact zero-based indices.

- Switch images or channels with the menus under the viewport. The slider counts from 1 and shows physical coordinates when the file provides them.
- Draw a rectangle with the **Rectangle** tool and read its numbers in **Measure**. To measure the same area on another plane, select the rectangle, move to that plane and choose **Copy region to this plane**. The original stays on its plane.
- The histogram shows all 64 bins of the first tile Lab renders for the view. Changing slices updates the histogram even when you set a manual display range.
- In a mixed DM3 or DM4 document, select a companion spectrum in **Datasets**. Its graph stays open under the image. Click the curve or use the arrow keys to inspect the original values.
- For a spectral map, choose **Move** and click a pixel, or use **Read a spectrum** for the pixel in the middle. If the spectrum runs along the planes, the line in the curve marks the plane on the screen. Click the curve or use the arrow keys to go to another plane. A separate companion spectrum describes its own dataset.
- Choose **Keep to compare**, then select a second pixel to compare their spectra. With the image focused, **Shift + arrow keys** moves one pixel at a time. The dashed curve is the kept pixel. The difference is the current value minus the kept value.
- Use **Peak** to go to the highest finite value. For long spectra, **Page peak** searches the current page. **CSV** includes calibrated coordinates and both curves when a pixel is kept. **Cite** marks the pixel with a point, and its value can be cited in **Measure**. For spectra longer than 100,000 samples, **Page CSV** exports the visible page. CSV exports have a 16 MiB limit.
- **Save** remembers the image, channel, plane, kept pixel and spectrum selection. After reopening a local project, choose the original files to restore the view. Playback starts paused.

See [spectrum support and limits](docs/IMAGING_WORKER.md#stacks-and-spectra) for details.

### What stays on your device

Opening a local file and running ordinary analysis require no account, upload or API key. Projects live in the current browser profile. Export a project for safekeeping and keep its original files available for rebinding. Remote sources and catalog searches contact the servers you select.

**The AI assistant is optional.** Connecting OpenRouter and using the assistant sends messages and tool results to the selected model through OpenRouter. Lab can automatically share bounded image previews, run local analyses and execute sandboxed scripts during a task. The model has no direct access to raw files or credentials. Leave the assistant disconnected for sensitive specimens. **Remember on this browser** is on by default. Clear it to keep the key in the current tab only.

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

Open the URL Vite prints. Keep credentials out of `VITE_` variables, which are visible to the browser. Run `pnpm check` before handing off a change. The browser tests use Google Chrome on Linux. See [quality gates](docs/QUALITY_GATES.md) for the full browser matrix and visual review process.

### Link a microscope region to an EDS map

In Lab, open **Examples**, then **Linked EDS counts**. Choose **Inspect pair**, then **Measure counts**. Results should show **704** and **44** counts across four detector pixels. Use **Save job ZIP** to keep the measurement.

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
| `pnpm test:performance` | Check interactive latency and tile budgets |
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

## Architecture and deployment

Applications compose packages through public entry points. `packages/imaging` owns the live imaging Worker. `packages/materials-analysis` supplies the trusted materials extension. Contracts, workspace state, agent policy and the plugin SDK stay independent of React and the DOM. Read the [architecture](docs/ARCHITECTURE.md) and [shared workspace decision](docs/adr/0001-shared-showcase-monorepo.md) before changing package boundaries.

The Lab and Atlas Cloudflare Workers are `purejsimage-materials-workbench` and `purejsimage-geo`. Each app has its own `wrangler.jsonc`. Use `pnpm deploy:dry-run` to validate all three builds. For an authorized production release, build first and use `pnpm deploy:science` or `pnpm deploy:geo` for the intended site. The [library repository](https://github.com/PureJsImage/PureJsImage) publishes the main site at [purejsimage.com](https://purejsimage.com/).

The apps run without a project backend. See [services](services/README.md) for the optional service boundary. Normal CI uses local fixtures and fake model responses. Paid evaluations and live catalogs are separate, opt-in checks.
