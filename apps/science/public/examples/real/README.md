# Bundled real-data examples

## Leica microscopy

[Peter Zentis, University of Cologne, *Leica lif-file which does not open well with bioformats*](https://doi.org/10.5281/zenodo.6606445),
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The derivatives retain the same license.

To reproduce the plane, verify [Project007.lif](https://downloads.openmicroscopy.org/images/Leica-LIF/zenodo-6606445/Project007.lif)
against SHA-256 `a4bc49b2fb9f1adf3a66872d01e1450db1d898fc7f4d2386aefa28836c2ec419`.
Select `MemBlock_2642`, channel 1 and Z index 3, counting from zero. Store the 512 × 512
uint8 values in row order with X varying fastest. The NRRD uses a local XY origin and
converts pixel pitch from metres to nanometres. The PNG preview uses the same bytes
as grayscale samples. Neither file applies contrast adjustment or resampling.
The [independent corpus case](https://github.com/PureJsImage/PureJsImage-corpus/blob/395ce216/catalog/cases/scientific/scientific-lif-project007-lif.json)
gives 85, 57, 98 and 117 from (256, 256) to (259, 256).

## HeLa cell section topography

Florina Marxer, Carlos Sanchez-Cano, Marta Gallego, Tomasz Wrobel, Wolfgang J. Parak,
Rainer Hillenbrand and Martin Schnell, [*Infrared nano-spectroscopy of single cell sections
at the ultrastructural level*](https://doi.org/10.5281/zenodo.15789575), Zenodo, v1 (2025).
The original GSF and Lab's grayscale preview are available under
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).

`hela-z.gsf` is the unmodified Z channel of one neaSNOM scan. Its original name in
[SNOM - HeLa.zip](https://zenodo.org/records/15789575/files/SNOM%20-%20HeLa.zip?download=1) is
`SNOM - HeLa/Hela1/SNOM/1660wavenumber/2021-10-26 153525 PH cellfound/2021-10-26 153525 PH cellfound Z raw.gsf`.
We verified bytes 226757905 through 227004965 inclusive, covering the member's local ZIP header,
name and compressed data. The SHA-256 of that range is
`d90f526342ee15e3b4de6d03d3708558bdc26903fe7d829ca93859ff335c1be1`.
The member inflates to 360,324 bytes with CRC32 `57a14f54` and SHA-256
`78606caae4d42d2d9cdb00ff7f84251f5f6f9b8cabc0851354dcb9028a2968a8`.
The header contains scan settings and offsets. The field shows a cell line section with no
personal identifiers or embedded annotations.

The record describes height in nanometres. The file stores both lateral coordinates and height
in metres (`XYUnits=m`, `ZUnits=m`). Each axis spans 25 µm over 300 pixels. The field starts
at (39.08, 26.87) µm and the first sample centre lies half a pixel inside each edge.
Read 90,000 little-endian float32 values from byte 324 with X varying fastest. With zero-based
coordinates, (144, 81) is 1,366.1323 nm high and (81, 144) is 1,358.3224 nm high.

Choose **Open example**. In **Analysis** (the flask icon on a phone), expand
**AFM/SPM surface workspace**. Keep **Whole active plane** and change **Correction** from
**First-order plane leveling** to **None**. Select **Plan AFM surface**, then **Run AFM surface**.
On a phone, close the inspector to see the results.
NumPy 2.5.5 gives a mean absolute deviation of 4.332 nm, an RMS deviation of 6.230 nm and
a maximum minus minimum of 141.597 nm. Lab reports these values in metres.

The image toolbar says **raw surface** when correction is off.
Saving and reopening the project restores the scan. The saved analysis lacks its
region selection. If Lab reports an invalid replay plan, dismiss the notice and repeat
the whole-plane steps above. The three measurements should match the original run.

The PNG maps the full height range linearly to grayscale. For each height `z`, round
`255 * (z - min) / (max - min)` to the nearest integer. Encode the 300 × 300 `gray8`
array with PureJsImage 0.28.0. The preview preserves the sample order and dimensions.

## Electron micrographs

Each JPEG is the exact public-domain source image used for the gallery preview. E. coli, HeLa, and
HHV-6 also ship a matching GSF grayscale float32 scientific-workspace derivative: E. coli retains
the source dimensions; the larger HeLa and HHV-6 sources are Lanczos-resampled to 1024 pixels wide
to keep offline reads bounded. The E. coli, HeLa, and Staphylococcus aureus JPEGs are independently
openable from the gallery, while the Staphylococcus scenario also includes a segmentation starting
point. Those originals use the scientific codec adapter without a GSF conversion. The GSF files intentionally omit
spatial calibration because the source records do not provide trustworthy machine-readable pixel
spacing. The S. aureus JPEG likewise has no embedded calibration; a 2 µm scale bar is visible only
as source annotation.

Exact byte sizes, SHA-256 digests, source records, attribution, transformation policy, and
analysis presets are declared in `packages/test-corpus/src/manifest.ts` and audited in
`docs/CORPUS_AUDIT.md`.

Do not replace, recompress, resize, or regenerate these files without requalifying the corpus
records, checking the rendered and numeric results, and updating the integrity assertions.
