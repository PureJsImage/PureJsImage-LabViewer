# UX system

This guide describes the Lab as it is today. Plans and older layouts are in
[the decisions](DECISIONS.md) and in the [changelog](../CHANGELOG.md).

## What the interface must do

- Show the image first. Panels start closed or small.
- Show a number right after a person draws, with its unit or the words that the file gives none.
- Say where each scale comes from: from the file, or set by a person.
- Work with the keyboard alone, and at 200 percent zoom.
- Keep the old image open until the new one has its first picture.
- Never delete or change anything without a word about it.

## Three journeys

Everything else supports these three. `journeys.spec.ts` goes through each of them from a cold
start, by mouse in the dark theme and by keyboard alone in the light theme.

1. **A measurement that can be checked.** Open an image, draw a rectangle, read the mean. **Cite**
   saves the place, the number and the SHA-256 of the file. Anyone with the same file can open the
   citation and sees whether the number is still there.
2. **A figure from a paper.** Open a PDF, go to a page, draw a region over one panel of a figure,
   cite it and find the same place again.
3. **An unfamiliar file.** Open a file of an instrument and read what it is, what its axes mean and
   what one can do next. The next file leaves nothing of it behind.

## Layout

```text
┌──────────────────────────────────────────────────────────────────────┐
│ Header: file · Open · Examples · undo, redo · Project · help, theme  │
├────┬─────────┬──────────────────────────────────────┬────────────────┤
│    │         │ View bar: tools · contrast · zoom    │ Info           │
│ R  │ Files   ├──────────────────────────────────────┤ Display        │
│ a  │ or      │                                      │ Measure        │
│ i  │ pages   │              Image                   │ Analysis       │
│ l  │ of a    │                                      │                │
│    │ paper   ├──────────────────────────────────────┤                │
│    │         │ Planes and spectrum                  │                │
│    │         ├──────────────────────────────────────┤                │
│    │         │ Results · Steps                      │                │
├────┴─────────┴──────────────────────────────────────┴────────────────┤
│ Status bar: pixel · value · scale                                    │
└──────────────────────────────────────────────────────────────────────┘
```

| Part | Size | At the start |
| --- | --- | --- |
| Rail | 44 px | open |
| Files | 200 to 360 px | closed, opens by itself for a file with several images |
| Pages of a paper | the room of Files | open for a paper |
| Right panel | 240 to 480 px. 288 px, or 320 px in a window of 1600 px and more | open |
| Results and Steps | 120 px to half of the window. 40 percent of the height at first in a tall window below 1100 px | closed, opens with a result |
| Planes and spectrum | as high as its content | only for files with several planes or spectra |

Below 1100 px the right panel lies over the image and a button opens it. Below 700 px the view bar
keeps Move, Point, Rectangle and **More**. A person can change the size of each panel with the mouse
or the arrow keys.

### Header

Name and kind of the open file, **Open**, **Examples**, undo and redo, **Project**, help, command
search and the theme. **Open** has files, a web address and OME-Zarr as a folder, ZIP file or web
address. **Project** has New, Open project, Save, Save as, Import and Export. "Unsaved changes"
appears only after a change.

### Rail

Files, Results, Examples, Scripts and Agent. Each button opens or closes one panel. Results can be
used from the first file on.

**Files** lists the files of the project, the images in them, regions and results that were kept. It
also has **Supported formats**, a list of all readers with a search.

### View bar

Move, Point, Line, Rectangle and **More** with Ellipse, Polygon and Polyline. Then **Contrast**, the
zoom, **Fit**, 1:1 and a button that saves the view as PNG. For a paper it has Move, Region, the page
number and buttons to turn and to fit.

### Image

- The image stays dark around its edges in both themes.
- A wheel zooms around the pointer. **Space** and drag moves the view.
- The scale bar stands alone at the bottom right, when the pixel size is known.
- Pixel, value and position under the pointer stand in the status bar.
- Each region has a short label with its number or size.
- Contrast and zoom never change a value of the file.

### Right panel

| Tab | Answers |
| --- | --- |
| **Info** | What is this file? One sentence, axes, unit, pixel size, next actions, source and license. Raw header fields are closed at first. |
| **Display** | How does it look? Histogram of the plane, display range, channel and plane. |
| **Measure** | What is the number? Regions, their values, exact position, citation, CSV. |
| **Analysis** | What is in the image? One task at a time, such as counting particles or surface roughness. |

A paper has other tabs: **Place**, **Pictures** and **Info**. The agent takes the same room and is
opened from the rail.

### Results and Steps

**Results** has one headline, charts with units and a table with the unit in each head. Rows and
objects in the image select each other. **Steps** lists what was done to get there, and a log.

## First screen

The first screen says what the Lab opens, and has two buttons: **Open files** and **Open a
citation**. Files can be dropped anywhere in the window. Five cards follow, and a sixth leads to
all examples. Their words come from the `card` of each example in the manifest. Before a click the
page loads only the five small pictures, and their room is fixed, so nothing moves.

A click on a card opens its example. The card shows that it opens, can stop it, and says when it
did not load. The other cards stay usable, and only the last click counts. The example then opens
with its `view`: Titan at plane 10 with the spectrum of pixel 24, 38, the gold particles with the
Rectangle tool, the paper at the page of its figure. One line over the image names the first thing
to do. It goes away when that is done, or with its close button.

![The first screen with its two buttons, five examples with their pictures and credits, and a card that leads to all examples](images/lab-first-screen.webp)

*Pictures on the cards: Sytwu and others 2023, CC0. Rankl 2016, Cordiner and Garcia-Berrios 2020,
Takehara and others 2020, and Morone 2025, all [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/),
cut and scaled. The [corpus audit](CORPUS_AUDIT.md#entry-audit) links each source.*

Links below the cards lead to saved projects, web addresses, OME-Zarr folders and ZIP files, and
the list of all formats.

## Numbers

One module writes all numbers: status bar, labels, scale bar, panels, results and copied text.

- Four digits that count: 663.2, 5.487 nm. Exports and citations keep all digits.
- A prefix keeps a number between 1 and 1000: 965.1 nm, 1.360 µm.
- A unit that the Lab does not know stays as the file writes it.
- No unit: "no unit in the file", once.
- Planes count from 1 and show their value: "10 of 131, 349.45368 GHz". Pixels count from 0.
- Copied text names the file, the place, the scale with its origin and the SHA-256.

## Four kinds of things

Each citation and each copied text says which one it is:

| Name | Meaning |
| --- | --- |
| **Data file** | The original file of an instrument |
| **Picture file** | A JPEG, PNG or similar file |
| **Stored picture** | A picture inside a PDF. It can be a smaller or compressed copy |
| **Page region** | A part of a page as the Lab draws it, with letters and lines |

A page region is never shown as if it were measured data.

## Tasks of the Analysis tab

A task has a short form with one main button. Rare settings are under **More settings**. The form
says how much memory a run needs. A run can be stopped with its button or with **Escape**. A
threshold shows a preview in the image before anything is kept. The result leads back to the
settings that made it.

See [From an image to numbers](MATERIALS_ANALYSIS_WORKFLOW.md).

## Agent

The agent is optional and needs a key of the person. Lab shows each step, its cost when the service
gives one, and a result with units. When connected, Lab can run local operations and sandboxed
scripts without another question, and can send pictures of the image to the model. Atlas asks before
catalog access, remote work, previews and exports. See
[the agent policy](AGENT_V2.md#product-policy-profiles).

## Command search

**Ctrl+K** searches commands, operations and open files. Each command has a name that does not
change, a key if there is one, and a reason when it cannot be used now.

## Keyboard

The help in the Lab shows the same list. `?` opens it.

```text
Ctrl/Cmd+O         Open files
Ctrl/Cmd+S         Save the project
Ctrl/Cmd+Shift+O   Open a saved project
Ctrl/Cmd+Z         Undo
Ctrl/Cmd+Shift+Z   Redo
Ctrl/Cmd+K         Search commands
V P L R E G        Move, Point, Line, Rectangle, Ellipse, Polygon
F                  Fit the image
1                  One image pixel on one screen pixel
W                  Fit the width of a page
+ and -            Zoom
Space+drag         Move the view
Arrow keys         Move the view
Shift+arrow keys   Move the point or the selected region by one pixel
[ ] Page Up/Down   Plane before and next plane
S                  Close the spectrum
Enter              Put a region in the middle, or close a polygon
Esc                Cancel drawing, reading or opening
Delete             Remove the region
F6, Shift+F6       Next area and area before
?                  Help with all keys
```

A single letter works while the image, its tools or nothing has the focus. It does nothing in a text
field or in a panel. A row of tools is one stop for the Tab key, and the arrow keys move inside it.
The first stop is a link to the image. When a button goes away after its use, the focus goes to the
image or the page. Keys cannot be changed yet.

## Errors

A failed file shows a card at the bottom left of the image, never over the scale or the tools. It
answers four questions:

1. What happened?
2. What stayed as it was? "The image before is still open."
3. What can a person do next? For example **Choose the file** for a missing companion.
4. What does the library say? In plain words, without a stack trace.

A citation that does not match never changes saved regions. It shows the cited number and the
present number side by side.

## Type, sizes and colors

All values are tokens in `packages/ui/src/styles.css`, with the prefix `--wb-`.

| Token | Value | Use |
| --- | --- | --- |
| `--wb-type-label` | 700 11/16 px | names of groups |
| `--wb-type-small` | 400 11/16 px | status bar, second lines |
| `--wb-type-readout` | 400 11/16 px, fixed width | SHA-256, zoom, numbers in plots |
| `--wb-type-body`, `--wb-type-strong` | 400 and 600 12/18 px | text and controls |
| `--wb-type-title` | 700 13/18 px | names in panels |
| `--wb-type-value` | 700 16/22 px | the one main number |
| `--wb-type-page` | 700 20/28 px | first screen |

- Heights: 24 px for rows, 30 px for buttons, 32 px for main actions. On touch screens all have
  40 px.
- Spaces: 4, 8, 12, 16 and 24 px. Corners: 6 and 10 px.
- The accent color means selected or main action. Regions are blue. A cited place that does not
  match is yellow and dashed. Color never stands alone.
- System fonts only. Icons come from Lucide. Own icons exist only for things that Lucide does not
  have.

`/__ui-lab` shows all controls in both themes for tests. It opens no files and saves nothing.

## Accessibility

- Every control works with the keyboard and has a visible focus ring and a name.
- The image has a name and a text with the open file, plane and region.
- New numbers are read out politely. A refused citation is an alert.
- Text has the contrast of WCAG AA in both themes.
- Nothing moves for a person who asks for less motion.
- Charts have a text, and the arrow keys read their values.

axe checks the first screen, the library, each tab, results, scripts, the agent, a paper, the check
of a citation and a failed opening in the browser tests, in both themes where the colors differ. It
must find no serious or critical problem. axe finds only a part of all problems. Nobody has tested
the Lab with a screen reader and its users yet.

## Not there yet

- Citations of lines, ellipses and polygons, and of OME-Zarr or web addresses.
- Papers in saved projects, search in the text of a PDF, and several papers at once.
- Directions in the sky for FITS files.
- A layout for phones with all tools. Small windows can open, look and measure.
- Keys that a person can change.
