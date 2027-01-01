# UX system

## Product posture

The application should feel like a modern engineering instrument, not a generic dashboard and not a web imitation of a 1990s desktop UI.

Attributes:

- dense enough for expert work;
- calm and legible;
- immediate feedback;
- keyboard-friendly;
- explicit units and provenance;
- no hidden destructive behavior;
- progressive disclosure rather than dozens of always-visible controls.

## Main workbench layout

```text
┌─────────────────────────────────────────────────────────────────────────┐
│ App bar: source · dataset · plane · command palette · save · agent      │
├───────────────┬──────────────────────────────────────┬──────────────────┤
│ Sources       │                                      │ Inspector        │
│ Datasets      │                                      │  Display         │
│ Layers        │              Viewport                │  Measure         │
│ ROIs          │                                      │  Analyze         │
│ Results       │                                      │  Agent           │
│               │                                      │  Metadata        │
├───────────────┴──────────────────────────────────────┴──────────────────┤
│ Timeline / pipeline / status / coordinates / scale / memory / progress │
└─────────────────────────────────────────────────────────────────────────┘
```

The V2 shell adds a compact mode rail before the navigator. Browse, ROI, Analyze, Results,
Examples, Scripts, and Agent always have a stable location; modes without an implemented safe
workflow are visibly disabled. Examples opens the library: groups of short cards
with a search. What one learns, the format, the scale, the license and the full credit are behind
**About**. Planned datasets cannot be opened. See [the corpus audit](CORPUS_AUDIT.md).

### App bar

Contains only globally important actions:

- open file;
- open URL;
- active source/dataset selector;
- command palette;
- undo/redo;
- project save/export;
- agent toggle;
- settings/help.

Do not put operation-specific controls in the app bar.

### Left rail

A hierarchical semantic navigator:

```text
Sources
  experiment.mrc
    density volume
  sample.svs
    pyramid
    associated/label

Layers
  source image
  threshold preview
  connected-component labels

ROIs
  precipitate-region
  background

Results
  object table
  size distribution
```

Selection in this rail changes what the right inspector edits. Visibility and selection are separate states.

### Viewport

The viewport is the product center.

Required behaviors:

- smooth wheel/trackpad zoom around cursor;
- space-drag or middle-button pan;
- fit, 1:1, and calibrated scale shortcuts;
- pixel and physical coordinates under cursor;
- current value/component under cursor;
- scale bar when calibrated;
- tile-loading states that do not block interaction;
- no full-screen spinner after the first tile appears;
- ROI creation/editing with handles that remain usable at any zoom;
- label overlays with adjustable opacity and outline mode;
- comparison modes later: blink, split, difference.

Display mapping is non-destructive and clearly distinguished from analysis operations.

### Right inspector

Use a small number of top-level tabs:

1. **Display** — component, range, scale, palette, overlay opacity.
2. **Measure** — active ROI geometry, statistics, line profile, calibration.
3. **Analyze** — operation catalog, parameters, preview, add-to-pipeline.
4. **Agent** — conversation, proposed steps, approvals, tool trace.
5. **Metadata** — searchable typed metadata and source identity.

The inspector edits the selected semantic object. It should never silently apply settings to an unrelated dataset.

### Bottom area

Switchable modes:

- pipeline/history;
- result table;
- histogram/plot;
- diagnostics.

The status strip remains visible and shows:

- X/Y and physical coordinates;
- zoom;
- resolution level;
- source/read activity;
- analysis progress;
- cancellation;
- managed memory/cache metrics in developer mode.

## First-run experience

The first screen says what the Lab opens, and has two buttons: **Open files** and **Open a
citation**. Files can be dropped anywhere in the window. Five cards follow, and a sixth leads to
all examples. Their words come from the `card` of each example in the manifest. Before a click the
page loads only the five small pictures, and their room is fixed, so nothing moves.

A click on a card opens its example. The card shows that it opens, can stop it, and says when it
did not load. The other cards stay usable, and only the last click counts. The example then opens
with its `view`: Titan at plane 10 with the spectrum of pixel 24, 38, the gold particles with the
Rectangle tool, the paper at the page of its figure. One line over the image names the first thing
to do. It goes away when that is done, or with its close button.

Links below the cards lead to saved projects, web addresses, OME-Zarr folders and ZIP files, and
the list of all formats.

The empty histogram starts collapsed without changing the user's saved panel height. Opening
a dataset restores that height. On narrow screens, the mode rail opens the inspector above
the viewport. Close it with its close button or Escape to return focus to the trigger.
The inspector lists sample counts and coordinate units separately. The viewport stays dark
in both themes so its readout needs a contrasting background.

## Analysis interaction model

Operations exist in three states:

1. **Preview** — temporary, cancellable, visually marked, not project history.
2. **Committed** — graph node in project history.
3. **Running/materializing** — committed operation with progress and cancellation.

A slider such as threshold should update a bounded preview without creating dozens of history nodes. Clicking **Apply** creates one normalized graph change.

Expensive global operations display a plan before execution:

```text
Connected components
Plane: x/y, component 0
Estimated peak memory: 312 MB
Estimated tiles: 1,024
Connectivity: 8
Output: labels + object table
```

## Agent UX

The agent shares the inspector and can expand into a larger view. Show the request,
active step, estimated cost when available, and a result summary with units. Keep tool
details and links to relevant regions and results available for review.

When connected, Lab can run bounded local operations and sandboxed scripts automatically.
It can send rendered specimen previews to the model without another prompt. Atlas has
its own approval controls for catalog access, remote work, previews and exports.
See [the current agent policy](AGENT_V2.md#product-policy-profiles).

## Command palette

Search across:

- operations;
- datasets and layers;
- ROIs and results;
- viewport commands;
- project actions;
- agent actions;
- installed recipes/plugins.

Every command has:

- stable ID;
- label;
- optional shortcut;
- availability predicate;
- explanation when unavailable.

## Keyboard defaults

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
Shortcuts must be remappable later.

## Design tokens

Use tokens rather than component-local values. Organize them by neutral and semantic color,
scientific overlays, typography, density, motion, elevation, and scientific labels:

```text
color.background.canvas
color.background.panel
color.border.subtle
color.text.primary
color.text.secondary
color.focus
color.warning
color.error
color.success
space.1 ... space.8
radius.sm / md
font.ui / mono
size.toolbar
size.inspector
overlay.selection / overlay.warning
type.body / type.label / type.readout
density.control / density.toolbar / density.rail
motion.fast / motion.normal
elevation.panel / elevation.dialog
scientific-label.spacing / scientific-label.weight
```

Default to a dark neutral workbench because microscopy images often contain dark backgrounds, but support a light theme from the same tokens.

Essential workbench text is 11–13 px. Numerical readouts use tabular monospace. General-purpose
icons come from the tree-shaken Lucide React package; custom icons are reserved for scientific
semantics that Lucide cannot express. The viewport grid is an empty-state affordance only and is
removed as soon as real specimen data is visible.

The operation-browser shell is catalog-backed and exposes search, category, recent, and favorite
locations. Recent and favorite remain honestly disabled until their persistence contract exists.

`/__ui-lab` is a deterministic development/test route covering wide/narrow and dark/light states,
controls, tooltips, splitters, ROI lists, operation parameters, plots/tables, and loading, empty,
error, and approval states. It does not open sources or write normal user state.

Use color sparingly for state, overlays, and scientific palettes. Never use color alone to encode selection or errors.

## Accessibility

- All controls reachable by keyboard.
- Visible focus rings.
- Panels and splitters use proper roles and keyboard resizing.
- Canvas has an accessible name and a text summary of active dataset/plane/ROI.
- Every icon button has an accessible label and tooltip.
- Contrast meets WCAG AA for UI text.
- Reduced-motion mode disables animated panel transitions and nonessential viewport easing.
- Plots and tables expose textual summaries.
- Agent tool calls and progress use appropriate live regions without flooding screen readers.

## Error design

Errors are classified:

- unsupported format/capability;
- invalid/corrupt input;
- limit exceeded;
- cancelled;
- remote access/CORS;
- analysis validation;
- provider/runtime failure;
- project/source identity mismatch;
- agent/network/model error.

Every error panel should answer:

1. What happened?
2. What was protected or left unchanged?
3. What can the user do next?
4. Which technical details can be copied for a bug report?

Do not expose raw stack traces by default.

## UX tests

Playwright must automate:

- empty-state onboarding;
- keyboard-only open/analyze/export path;
- ROI creation and editing;
- threshold preview and commit;
- global analysis plan and cancel;
- object table sorting/filtering/selection;
- agent proposal/approval/rejection;
- project save/reopen/source rebind;
- narrow desktop layout and large monitor layout;
- screen reader landmark and accessible-name assertions;
- no unexpected layout shifts during tile arrival.
