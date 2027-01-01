# Evidence Worker: papers and citations

Lab opens PDF papers and makes and checks citations in a Worker of its own. Stopping this Worker
never touches the image that is open. The imaging Worker has [its own guide](IMAGING_WORKER.md).

## Parts

| File | Task |
| --- | --- |
| `packages/contracts/src/evidence.ts` | Messages, limits, error codes and the check of every request |
| `packages/imaging/src/evidence-client.ts` | `EvidenceWorkerClient` for the page |
| `packages/imaging/src/evidence-worker.ts` | `EvidenceWorkerHost` and `installEvidenceWorker` |
| `packages/imaging/src/evidence/paper.ts` | `OpenPaper`, the one owner of an open PDF |
| `packages/imaging/src/evidence/citations.ts` | Make, read and check citations |
| `packages/imaging/src/evidence/queue.ts` | Order of the work |
| `apps/science/src/evidence-worker-entry.ts` | Worker entry of Lab |

Import the client and the host from `@pji-workbench/imaging/evidence`. The index of the package
would bring the catalog of all image readers into this Worker.

Live objects of PureJsImage stay in the Worker. Pixels go to the page as transfers, and the Worker
keeps no copy. Files go in as `Blob` handles. Nothing leaves the computer.

## Public PureJsImage imports

| Package path | Symbols | Loaded with |
| --- | --- | --- |
| `purejsimage/pdf-pages` | `openPdfPages`, `readText` | the first paper |
| `purejsimage/readers/pdf` | `openPdf` | the first list of pictures or citation of a page |
| `purejsimage/cite` | `cite`, `openCitation`, `checkCitation` | the first citation |
| `purejsimage/inspect` | `inspect` | the first citation of a data file |

The Worker starts with the first call of the client. A visitor without papers and citations loads
none of this code. The Worker entry has 8.4 KB gzip. Opening a paper and drawing its first page
loaded 167 KB gzip in a test build, and the first citation of a page 176 KB more. The bundle check
limits the entry to 12 KB.

## Calls

| Call | Answer |
| --- | --- |
| `openPaper(file)` | Paper ID, and number, size and rotation of each page |
| `drawPage(request)` | Pixels of a page, or of a part of it |
| `listPictures(paperId)` | Stored pictures with their places, and what each page holds |
| `readPicture(request)` | Pixels of a stored picture, or of a part of it |
| `readText(paperId, page)` | Words with their places |
| `closePaper(paperId)` | Nothing. All calls for this paper stop |
| `readCitation(citation)` | What a citation says, and which file it needs |
| `cite(request)` | A new citation and its second reading |
| `check({ citation, source })` | The verdict about a citation and a file |
| `restart()` | Nothing. Everything that runs stops |

Each call takes an `AbortSignal`, except `closePaper` and `restart`. Each failed call rejects with
an `EvidenceError` that has a `code`.

## Places on a page

Places are in points from the top left corner of the upright page. One point is 1/72 inch. A place
does not change with the zoom. Only the region of a drawing is in pixels, because the view asks for
pixels.

A citation counts in a grid that PureJsImage chooses for each page size. A scanned page counts in
the pixels of the scan. The Worker converts points to this grid and takes every pixel that the
region touches, so a cited region can be up to one grid pixel larger on each side.

## Papers

- A PDF is read as a whole and can have 256 MiB. `onProgress` tells the bytes that are read.
- Two papers can be open: the one on the screen and the next one. Draw the first page of the new
  paper, then close the old one. A file that fails to open leaves the old paper as it was.
- Copies of one picture are one entry in the list. Each place that shows it is listed. A picture
  that the file draws twice and shows once has one place. A picture that no page shows has none.
- `readPicture` with `fit` gives the smallest copy that still has one stored pixel or more for each
  pixel of the view. `reduction` tells how many stored pixels became one.

## Citations

`cite` takes a region of a page, a stored picture, or a point or rectangle of a data file. The
Worker then opens the new citation with the same file, as anyone else would later. For a data file
it compares the number that Lab shows. If the second reading gives another number, the answer has
no citation, and `check` has both numbers.

The JSON is the one of `purejsimage/cite`. PureJsImage opens it without Lab. Lab can add one field,
`lab`. PureJsImage does not check that field and says so in its reason.

`check` gives the verdict of PureJsImage and never a softer one:

| Verdict | Meaning |
| --- | --- |
| `yes` | The file, the place and the number are the same |
| `unclear` | The file is another one, or a part could not be compared. The place still fits |
| `no` | The place says something else, or the file has no such place |

- A small change inside a region can give `unclear`. Read `checks.value` and `checks.pixels` too.
- Some regions of a page give `unclear` also for the same file: when a word in them can be crossed
  out or covered, and when they have more than 16.8 million pixels, as a whole page of a large scan
  can have. The citation is still there, and `reason` tells why.
- A file that cannot be read gives an error and no verdict.

Lab and PureJsImage list datasets and axes in the same order, but some axes have other names. The
Worker finds an axis by its position and compares all lengths. If they differ, it refuses to cite.

Some files store counts with a scale and an offset. If the view shows the counts, the citation names
them as stored counts, and `content.stored` is true.

## Order, cancel and restart

A drawing that a person waits for goes first. Other work starts only when no such drawing runs or
waits: first lists, words, citations and checks, then thumbnails. One drawing can run beside one
other piece of work.

A cancelled call rejects at once with `ABORTED`. The Worker stops the work at its next pause. If it
does not answer within one second, the client stops the Worker and starts a new one. It opens the
papers again when a call needs them, under the same paper ID, and sends the other calls again. A
call starts again only once. After that the client waits for it.

After a crash all calls reject with `WORKER_CRASHED`. The next call starts a new Worker, and papers
stay usable. `onRestart` tells the page about each new start.

## Tests

`pnpm test` runs the unit tests with small files that the tests make. With
`PJI_CORPUS=<checkout of PureJsImage-corpus>` it also reads real papers and data files.

`apps-e2e/science/tests/evidence.spec.ts` runs the built client and Worker in Chromium, Firefox and
WebKit under the security policy of the published app. It also proves that the first load of Lab
asks for none of this code.
