# Imaging Worker and scientific viewer

## Ownership

`packages/imaging` owns the module Worker and every live PureJsImage object. The Worker creates the
scientific library, documents, datasets, numeric tile sources, tile runtime, and the built-in
analysis controller bundle. The main thread receives only versioned portable descriptors, opaque
IDs, diagnostics, and bounded render tiles.

Science and Atlas each supply their own Worker factory. A shared fallback would
bundle a second copy of the readers. Science alone supplies the linked EDS
provider. The Worker loads it on the first measurement request.

Local inputs use structured-clone `Blob` handles. Display tiles and series previews use
bounded typed arrays. Live reader, source and dataset handles stay in the Worker.

PDF papers and citations have a second Worker with [its own guide](EVIDENCE_WORKER.md).

## Public PureJsImage imports

The integration uses these documented `purejsimage@0.34.0` paths and symbols:

| Package path | Symbols |
| --- | --- |
| `purejsimage/scientific` | `createScientificLibrary`, `hashImageSource`, `normalizeScientificRelativeName`, `resolveNumericTileSource`, `numericTileSampleOffset`, `normalizeScientificPlaneReadRequest`, `normalizeScientificSeriesReadRequest`, `rasterSampleBytes`, `readRasterSample` |
| `purejsimage/scientific/browser` | `scientificBrowserReaderCatalog`, `candidateScientificBrowserReaders`, `loadScientificBrowserReader`, `createScientificFileContext`, `createOmeZarrHttpContext`, `OmeZarrHttpStore`, `normalizeOmeZarrStoreUrl` |
| `purejsimage/scientific/readers/tiff` | `createTiffReader` with the existing input limits |
| `purejsimage/scientific/readers/astro-zarr` | `createAstroZarrReader` with the selected array path |
| `purejsimage/scientific/readers/gsf` | `encodeGsf` for generated samples and `gsfReader` for linked images |
| `purejsimage/analysis/measurements/registered` | [Linked EDS](registered-scientific-measurements.md) alignment, measurements, ZIP export and verification |
| `purejsimage/analysis/runtime` | `createTileRuntime`, `numericTileSourceToTileSource`, `createTileDatasetIdentityForScientificDataset` |
| `purejsimage/analysis` | `createBuiltInAnalysisBundle`, `createAnalysisController` |
| `purejsimage/sources/http-range` | `HttpRangeSource` |
| `purejsimage/geo` | Geo raster document, dataset, descriptor, grid, CRS, band, level, and diagnostic types |
| `purejsimage/geo/browser` | `BlobSource` for the GSF and EDAX inputs and for COG inspection. The package root also exports it, but pulls the photo converter into the Worker. |
| `purejsimage/geo/readers/geotiff` | `createGeoTiffReader`, `GeoTiffDocument.inspectStructure` |
| `purejsimage/geo/readers/geozarr` | `openGeoZarrHttp`, `openGeoZarrObjectStore`, `GeoZarrDocument.inspectStructure` |

## Review a scan inventory in Science

Choose **Open**, then **Files**, and select `inventory.json` from PureJsImage scan or
the website inspector. For a renamed JSON file, use **Supported formats**
then **Review a scan inventory**. Ordinary files still open directly.

1. Choose `missing/square.hdr` to see why that group needs a companion.
2. Choose `apple/square.hdr` and **Choose files and open**. Select the header
   alone to see the missing filename. Try again with both `square.hdr` and
   `square.bin` from `experiment/apple`. The image has 64 × 64 pixels and
   120 bands. Its header supplies no X/Y scale.
3. Move the plane slider to 79 (zero-based channel 78). At (8,12) the
   readout shows 3.974 for 3.9739084243774414. Plane 36 shows 0.9046.
4. Open the inventory again and select `hela-z.gsf`. Choose that file from
   `experiment`. Check for 300 × 300 samples at about 83.33 nm per pixel.

![The list of a scan with hela-z.gsf chosen, and the image before still open behind it](images/scan-inventory.webp)

This five-group example comes from the website. The CLI folder includes
additional controls. The picture shows a scan of five example files of Lab.
Two of them are marked **Not from this list**, and the panel beside it says how
to open such a file. The image behind it is cropped from a
[gold micrograph by Sytwu and others](https://doi.org/10.7941/D1SP93), CC0.

The [HeLa surface by Marxer et al.](https://doi.org/10.5281/zenodo.15789575)
and the [apple data by Jurewicz et al.](https://doi.org/10.5281/zenodo.20719557)
use [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).

### Try the local build

Check out the library and Lab branches beside each other. Start in
`PureJsImage` with Node 26. The commands use a new temporary directory on
each run. Set `lab` to the Lab checkout if it has a different name.

```sh
lab="$(cd ../PureJsImage-LabViewer && pwd)"
npm ci
npm run build
work=$(mktemp -d)
archive=$(npm pack --offline --ignore-scripts --silent --pack-destination "$work")
npm run demo:inspect -- "$work/experiment"
cd "$work"
npm install --offline --ignore-scripts --no-audit --no-fund "./$archive"
./node_modules/.bin/purejsimage scan experiment --output inventory.json
pwd
```

Keep the shell variables and switch to Node 24.16.0 (`nvm use 24.16.0`).
Use the tracked Lab checkout with its published dependency and Corepack
pnpm 11.21.0 for the normal workflow.

```sh
cd "$lab"
corepack pnpm install --frozen-lockfile
corepack pnpm dev:science --host 127.0.0.1 --port 4413 --strictPort
```

To run the same exercise with the local readers, stop the server. This
override applies to imaging, workspace and materials-analysis inside a
disposable copy. The install uses the pnpm cache from the previous step.

```sh
mkdir "$work/lab"
git -C "$lab" archive HEAD | tar -x -C "$work/lab"
cd "$work/lab"
printf '\noverrides:\n  purejsimage: "file:%s/%s"\n' "$work" "$archive" >> pnpm-workspace.yaml
corepack pnpm install --offline --no-frozen-lockfile
corepack pnpm dev:science --host 127.0.0.1 --port 4413 --strictPort
```

Open [Science](http://127.0.0.1:4413/) and follow the steps above.
The compact Keysight MI profile provides a separate check. The reader opens
`image_7.mi` from
[Zenodo 60434](https://doi.org/10.5281/zenodo.60434) at 256 × 256 with
index coordinates and a height of 808.5 nm at (144,81).

### What Lab verifies

The Worker accepts version 1 inventories up to 1 MiB and 256 files.
The picker offers listed native X/Y datasets from the first eight
descriptions. Each group must fit within 128 MiB, have complete SHA-256
checksums and use files in a single directory. Use **Supported formats**
for a manual reader choice or a folder. Split a larger scan into smaller
directories. Some formats available in the CLI have no Science reader.

The Worker reads only files you select. It checks names, sizes and bytes,
then opens the source and compares the reader version, dataset count,
sample type, components, axes and calibration with the inventory.
It ignores saved values, previews and URLs. A match establishes consistency
with this inventory. It cannot authenticate the acquisition. A mismatch
or cancellation leaves the previous specimen open.

## Scientific reader coverage

The Science profile and file picker use the [browser catalog](../packages/imaging/src/worker-readers.ts).
For a local file or range URL the Worker reads up to 2,048 bytes at offset zero. PureJsImage
uses that header, the filename and any companion names to select candidate modules. Its
registry then probes the input. The [catalog test](../packages/imaging/tests/readers.test.ts)
compares all reader IDs and formats with the published readers and loads each module.
Only the test imports the full reader collection.

When automatic detection finds a generic HDF5 dataset at
`/Experiments/<name>/data`, Lab asks the HyperSpy reader to validate the experiment
and its axes. This preserves calibrated coordinates in charts and CSV files even
when the filename ends in `.hdf5`. A file that fails HyperSpy input validation
keeps its generic HDF5 data. An explicit reader selection skips this step.

Lab and Atlas [install one handler per Worker](../packages/imaging/src/worker-scope.ts).
In WebKit a lazy reader can load shared exports from the entry module and run its
initialization again. A second host would answer the same requests without the
original dataset handles. The browser tests check the value under the cursor
after loading a reader and after closing a spectrum.

Use **Supported formats** to select a specific local reader when a shared container such as
HDF5 reaches the probe limit. The Worker checks the ID against the catalog. It passes the
selection to the public reader API, which still validates the input. Saved projects retain
the reader ID and dataset ID for rebinding. The Astronomy Zarr dataset ID is the array path
relative to the selected group.

Choose the folder containing `attributes.json` for N5, `info` for Neuroglancer,
`manifest.safe` for Sentinel-1 or the `.mrxs` file and its matching subfolder for MIRAX.
For Zarr, choose the folder containing `zarr.json`, `.zgroup` or `.zarray`.
The picker keeps nested paths relative to that folder. Ordinary local inputs have a
256-file limit. The dedicated OME-Zarr directory, ZIP and URL actions keep their own
store identity and limits. Atlas still loads GeoTIFF and GeoZarr directly.

### Stacks and spectra

Lab opens the first dataset that offers a plane, even if a one-dimensional
dataset appears first. The controls use the axis lengths for the selected
resolution. Playback advances one index at a time and wraps at the end.
The frame rate is a target. Lab waits for a visible tile before advancing
and pauses when the browser tab is hidden. A playback run or continuous drag
takes one undo step. The controls use one-based positions. Pixel coordinates,
stored selections and the index fields in **Display** start at zero.

For a companion series, Lab reads the first component of the selected
one-dimensional dataset. A pixel probe uses the current image component,
the clicked pixel on the two display axes and the other fixed indices.
It requires a reader that advertises series reads along a spectral axis at
full resolution. If the image already shows wavelength along one axis, the
curve follows that row or column. Otherwise each sample is a plane, and the
mark in the curve is the plane on the screen. A click in the curve, the arrow
keys and **Peak** change that plane. The plot uses a linear calibration
or lookup coordinates when available, and sample numbers from 1 otherwise.
Samples stay in the order of the planes, also when their coordinates fall. Gaps
mark no-data and non-finite values. The scale covers the current page. Zero is
on it when the values fill at least half of the way from zero.

Each `series.read` request reads at most 4,096 points. The Worker checks the
document generation, selection and block extents, releases the blocks, then
transfers up to 64 KiB in two Float64 arrays. Selecting a new pixel or closing
the chart cancels outstanding reads. Moving within a page uses the same arrays.
The project stores the dataset or probe coordinates and a sample index. Along
the planes that index only names the page. The saved plane gives the mark.
Lab reads the values again after the original source passes its identity check.

If a document has no image plane, Lab shows the first component of its first
readable one-axis series in the image area, and the other series in a list.
Linear and lookup coordinates retain the axis units. Other axes show the sample
number. The Worker keeps a separate handle for the file until its spectrum
closes, or until another file takes its place. The image before stays open and
comes back. Projects omit such a file.

**Page peak** searches the visible page. **CSV** reads all pages in order
for spectra of up to 100,000 samples. Above that limit, **Page CSV** exports
the current page with its original sample indices. The 16 MiB CSV size limit
applies to both modes.

The library reads a narrow region of a raw file row by row, and every read of a local file
is a round trip in a browser. `worker-host/file-source.ts` therefore reads rows that lie at
most 64 KiB apart in windows of 256 KiB. One document keeps at most 16 windows, 4 MiB.
Reads that lie further apart stay as small as the reader asks for.

JPEG, PNG, WebP, BMP and JP2 adapters cache one decoded plane to support interior
tile requests. No `purejsimage/src` path is permitted. The boundary check in
`tooling/scripts/check-boundaries.mjs` covers static and dynamic imports.

### Browser checks

The [per-reader results](reader-smoke.tsv) list one successful input for each of 135 reader
IDs and the observed axes or series. The three count columns are cases of the scientific
corpus that gave a tile, a series, or a known gap in the
[numerical check](#offline-numerical-check) with `purejsimage@0.34.0`. A row with three zeroes
used a supplementary input. The DNG, EDAX map, MINC 1, MLA xPoints and Tofwerk readers are
in the catalog, but have no line because no case of the corpus check covers them yet.

Supply the listed primary file with its companions, including the two EIGER data files or the
MIRAX `scan/` folder. For the `equatorial.zarr` example, enter `flux` as the array path before
opening the folder. The supplementary inputs are two ordinary corpus cases (BMP and JP2), the
generated Aperio pyramid in the catalog test, and
[small library fixtures](https://github.com/PureJsImage/PureJsImage/tree/148a62a643dd96e33b30760cf51495ddbd7343a5/tests/fixtures).

Run `corepack pnpm exec playwright test readers.spec.ts stack.spec.ts` from the
repository root. The tests generate the inputs locally and need no corpus download.
The second EMSA sample should read 12.5 eV and 2 counts. The Raman map should
show 16 counts at 503 cm⁻¹ for pixel (2, 1). The stack tests also cover a
five-dimensional NRRD, switching between FITS images, paging a 4,100-point
spectrum and restoring saved selections after a reload.

### Comparing and exporting spectra

**Keep to compare** keeps a second position on the same dataset. Both traces use
the current component, time and other fixed indices. Moving through a stack
updates both together. For a spectral row or column, both markers follow the
sample cursor. The project saves the two positions and sample index. Reopening
the file reads the data again.

The solid trace shows the current pixel. The dashed trace shows the kept
pixel on the same scale. The viewer requires identical coordinates, units and
lengths. It subtracts the kept value from the current value at the selected
sample. Missing or non-finite values leave gaps. The peak button selects the
first highest finite value with a finite coordinate on the visible page.
It does not fit a model or subtract a baseline.

**CSV** writes zero-based sample indices, coordinates, values and, for
a comparison, the reference values and differences. Headers include units,
dataset ID, fixed axis indices and component where available. Missing values
and undefined differences are empty cells. The export reads one page at a
time and reuses the visible page. Lab applies its existing limits of 100,000
rows and 16 MiB. Above the row limit, or for a truncated standalone preview,
**Page CSV** downloads just the visible samples with their original indices.
Cancelling or moving to another pixel during export discards the partial file.

### Offline numerical check

Run the Science Worker against the pinned corpus with Node 24. Keep the Lab,
and PureJsImage-corpus checkouts side by side. The `pinned` values at the top of
`apps/science/tests/reader-corpus.ts` name the corpus commit, the SHA-256 of its index
and the expected coverage. Run `node apps/science/tests/reader-corpus.ts --list` in Lab to list the case IDs.
In the corpus checkout, `npm run corpus -- sync --case <id>` fills the local cache
for an individual case. The browser check never downloads missing inputs.

From the Lab root, run

```sh
corepack pnpm test:reader-corpus
PJI_BROWSER=firefox corepack pnpm test:reader-corpus
PJI_BROWSER=webkit corepack pnpm test:reader-corpus
```

The default engine uses the installed Google Chrome. Set `PJI_CASE=cbf/run2`
to select by substring, or `PJI_CORPUS` to change the cache checkout.
To test a local library build, run `npm run build` in PureJsImage and set
`PJI_LIBRARY=../PureJsImage`. The candidate build uses public package exports in an
isolated Vite build. It does not change dependencies or the app build. The normal
build and the other tests do not need the corpus.

The suite verifies the catalog digest, privacy status, byte sizes and SHA-256
before giving each case to a fresh Worker. A loopback server serves only the
test page and built JavaScript. Each RPC has a ten-second timeout.
The output includes one JSON record per case and a summary. A missing file,
wrong reader, failed sample or drop in numerical coverage fails the full run.

The check takes scientific cases that need no privacy review, or passed it and hold no
human data, with at most 150 MB and 256 files. On 2027-01-01 it ran 525 cases with
`purejsimage@0.34.0` in Chrome, Firefox and WebKit, with the same result in each.
469 cases gave a tile and 47 a series preview. It compared 10,167,179 samples across
605 regions in 493 cases. The checks use the reference axis lengths, calibration and
sample types where specified, with exact digests or the corpus tolerance for native values.

Nine cases are known gaps of the library, listed with their reason in the test. They must
fail for that reason and never count as a pass. Examples are a stylus profile without
coordinates, deep OpenEXR data and an X3P profile.

Seventeen cases have references in the order and form of other programs, and the library
reads them in a different, documented way. Scans of probe microscopes start with the top
line, DM3 and DM4 color pictures have three components, large values of MAR345 scanner files
lie one pixel later, and a missing GRIB sample is NaN. The test turns these references with a
named rule for each case and then compares exactly.

Four cases have a known difference in pixel size. The test expects the exact size that the
library reports and prints the reason. Two are wrong: the TIFF micrographs `lavender-petal-3`
and `-13` hold 271 dots per inch for printing, and the library reports that as 93.7 µm for
each pixel. The scale bar in the picture gives about 0.093 µm. In the other two, a FITS and
an IMS file, the library reads a size that the reference leaves out.

The spectrum API also checks the central pixel of 30 spectral regions against the same
references. Those probes are counted separately. Twenty-three cases are open checks only,
because they have no reference samples, need a processing option, or use 64-bit integer
digests that the floating-point display cannot represent exactly. Sums, ratios and time
windows that the corpus calculated from samples are not part of this check.

### HDF5 browser check

On 2026-12-17 we opened the 14 Delmic and 11 generic HDF5 cases in
[corpus revision 395ce21](https://github.com/PureJsImage/PureJsImage-corpus/tree/395ce216fbbacb90b7cf8843ce5843229f0ac41d/catalog/cases/scientific)
in Chrome with `purejsimage@0.26.0`. To repeat, use the corpus checkout to materialize the
`scientific/delmic` and `scientific/hdf5` families. Check the byte length and SHA-256 against
each case before opening its original filename in Lab. Check the source reader in Info,
the active filename and the settled viewport. Switch files in one session to catch stale handles.

| Family | Rendered | Limit |
| --- | ---: | --- |
| Delmic Odemis | 12 of 14 | `sparc-hyperspectral-spot.h5` and `sparc-time-correlator-spot.h5` open as series previews. Choose the Delmic reader explicitly for `sparc-angle-resolved-pol-spot.h5` if automatic detection reaches its byte limit. |
| Generic HDF5 | 10 of 11 | The reader reports no supported numeric dataset for `complex.h5`. |

These checks cover file selection, dispatch and rendering. They do not establish numerical
accuracy for every plane. The files remain in the external corpus cache.

## RPC protocol

`packages/contracts` defines schema version 2 and validates unknown input before dispatch. Requests
cover initialization (optional resource limits), local/sample/remote/bundled source opening,
GeoZarr remote store / bounded bundled fixture opening, OME-Zarr remote store / local directory / ZIP opening, source
and dataset close, dataset open, plane selection, series reads, tile requests, request cancellation, diagnostics
(optional `sourceId` filter), and the crash-only test seam. Dataset descriptors may include an
optional JSON-safe `spatialReference` compatibility projection and an additive versioned `geo`
descriptor copied from PureJsImage. GeoZarr also projects bounded logical chunk/shard structural
diagnostics. These fields do not bump the RPC
envelope by itself; the schema version 2 bump covers multi-source diagnostics, initialize limits,
and `sourceId` on opened datasets. Local files and remote range sources produce the same application
descriptor. Science datasets without georeferencing omit the field. UI code reads the typed spatial
reference; it does not scrape generic dataset metadata for CRS, affines, bounds, raster type, or
nodata.

Limits are part of the contract:

- 2 MiB JSON control message;
- 4,096 code units per string;
- 256 collection items;
- metadata depth 8;
- 262,144 pixels per render tile.

Worker resource budgets (overridable at `worker.initialize`) default to:

- 8 open sources;
- 8 datasets per source;
- 32 MiB total HTTP range cache, with a 16 MiB preferred budget per newly opened source
  (512 KiB per source was too small for Cloud Optimized GeoTIFF working sets and caused
  range-cache thrash);
- 192 MiB total tile-runtime memory;
- 32 in-flight budgeted requests.
- 4,096 OME-Zarr directory files.

Reaching a budget returns `LIMIT_EXCEEDED`. The Worker never silently closes a source the UI still
holds. Unknown kinds, malformed payloads, unsupported versions, stale opaque IDs, exceeded limits, and
range/CORS failures return structured errors. A tile request ID maps to an `AbortController`; a
`request.cancel` message aborts that exact operation. Stale work is rejected by source and dataset
handle identity plus that source's revision; a Worker epoch increments only on reset/dispose.

While the Worker reads an example or local files for an open call, it also sends `source.progress`
messages with the generation, the bytes read and the size of the files. They are no answers and have
no request ID. There are at most ten per second, none in the first tenth of a second and none after
the open call. `ImagingWorkerClient.onOpenProgress` passes them on. The page shows numbers only for an
opening that takes longer than half a second.

## Source and dataset lifecycle

One imaging Worker owns a map of source records keyed by a stable source handle. Each source owns
its document, HTTP range sources (with a lifetime `AbortController`), OME-Zarr HTTP stores,
directory-store disposers, datasets, diagnostics, identity evidence, and
tile runtimes. Dataset handles resolve directly to the owning source. Tile and analysis requests
must not consult a global active source.

1. Build and probe a candidate document without inserting it into the source map.
2. On success, commit it as an additional open source. A failed open aborts only that candidate's
   lifetime and must not mutate or close existing sources.
3. Enumerate portable dataset summaries and open the selected dataset lazily against that source.
4. Create one bounded tile runtime and analysis controller for that dataset. Analysis extensions are
   injected by the app: the generic imaging Worker entry used by Atlas installs none; the science
   Worker entry installs the materials-analysis toolbox.
5. On dataset close, abort its pending tiles, dispose the runtime, and remove the opaque handle.
6. On source close, abort that source's lifetime signal (cancelling in-flight range reads and
   object-store requests), close every dataset, close the document, close any OME-Zarr HTTP store,
   run the directory-store disposer, clear diagnostics, and drop companion range sources. Other open
   sources remain unaffected. HttpRangeSource has no
   `close()`; abort `lifetimeSignal` instead. `openSignal` cancels only the open probe.

The science imaging client uses `sourcePolicy: 'replace-one'`: after a successful open it explicitly
closes the previous source. Atlas retains independent sources. Failed source opening leaves the
current UI workspace untouched. A Worker crash is visible and requires the user to restart and rebind
sources; project state is not silently discarded.

## Renderer tile contract

The viewport asks for 256 by 256 regions covering the visible world plus one prefetch tile. Visible
regions are scheduled first. Each request contains the dataset handle of the owning source, display
axes, fixed indices, resolution level, component, non-destructive display mapping, region, priority,
tile identity, and that source's revision. Atlas plans tiles per layer through `planMultiLayerTiles`
so two independent COGs can stay open and render concurrently.

For float64 and 32-bit or wider integer sources, the Worker requests float64 samples and
uses eight bytes per component in the display statistics budget. Integer samples that
cannot convert exactly still fail. Other sources use float32. The Worker copies the
selected component into a bounded typed array, derives a 64-bin histogram and an RGBA display tile, then releases the PureJsImage `NumericTile`. The renderer
owns small canvas uploads and quantitative arrays only. It never stores a complete plane in React
state. Camera and pointer updates remain outside broad React subscriptions. Cursor readout uses the
numeric values, while the canvas uses the mapped RGBA values.

Science finds the automatic display range before it requests the first tile of the view. It reads
the whole plane when the plane has at most 16 tiles of 256 by 256 pixels. For a larger plane it
reads 16 tiles at fixed places, which is 1,048,576 pixels, so it never reads a large plane only for
the contrast. The range goes from the smallest value to the value that one in a thousand exceeds.
It does not depend on the view, the order of tiles, regions or measurements. OME-Zarr channels use
their own ranges.

The histogram panel uses the first tile rendered for the view and says that it shows one part of
the image. Manual display limits stay fixed when the histogram changes. A constant plane gets a
nonzero display range so it can switch to manual mode without changing the source values.

The displayed ROIs must match both display axes and every fixed axis index.
**Copy region to this plane** creates a separate pixel region when the display axes
match. Changing slices or channels clears transient results and cancels pending
analysis. A statistics export contains one row, including the named scalars and
percentiles.

## Debugging remote range reads

Remote URLs must use HTTPS except `http://localhost`, `127.0.0.1`, and `[::1]` development sources.
The server must return `206`, a valid `Content-Range`, identity encoding, and stable validators when
provided. It must also allow the workbench origin through CORS and expose `Content-Range` to the
browser.

Request `diagnostics.get` to inspect per-source range stats (`rangeRequests`, `rangeBytesFetched`,
`rangeCacheBytes`, `rangeCacheHits`, `rangeCacheMisses`, `uniqueBytes`, `openDatasets`) and aggregate
counters (`openSources`, `openDatasets`, `pendingRequests`, `rangeCacheBytes`, `tileRuntimeBytes`),
plus tile runtime memory, time to first completed tile, and release counters. Pass `sourceId` to
filter the `sources` array; aggregate totals remain global. In tests, compare `rangeBytesFetched`
with `source.size`; opening and a small first tile must remain below the complete file size. A `200`
response to a Range request is `RANGE_UNSUPPORTED`. A CORS/`Failed to fetch` probe is `CORS_FAILED`.
TIFF layout and compression failures are classified separately from truncated or malformed GeoTIFF
metadata.

GeoTIFF/COG opens attach a JSON-safe `inspectCog` report under `purejsimage:cog` on source
metadata. Atlas X-ray copy is derived from that report plus the matching per-source range
diagnostics. Atlas retains at least two independent COG sources and requests tiles from each
dataset handle. Duplicate display layers still style one raster; opening another file or URL adds a
second source rather than replacing the first.
