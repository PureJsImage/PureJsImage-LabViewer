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
