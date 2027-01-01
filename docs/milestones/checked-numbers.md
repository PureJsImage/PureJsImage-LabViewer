# Milestone: papers, measurements and numbers that others can check

Goal: a person who has never seen Lab opens a file, reads a number with its unit, and sends a small
file with which anybody finds the same place and the same number again.

The example files and their reference values come from the corpus. Its page on
[real papers and real measurements](https://github.com/PureJsImage/PureJsImage-corpus/blob/main/docs/milestones/real-papers.md)
has the other half of this work.

## Checklist

- [x] Use PureJsImage 0.34.0 with all its browser readers. Open older projects after a reader changed,
      and say that their results are calculated again.
- [x] Show the whole image after each measurement, and the same contrast each time a file opens.
- [x] Change no number when a person changes the contrast, the zoom or the window.
- [x] Leave nothing of the file before when another one opens, and keep the image before when a file
      does not open.
- [x] Write a unit at each number, or say that the file has none. Take no pixel size from a resolution
      for printing.
- [x] Show the mean, the range and the size of a region right after drawing it.
- [x] Save a citation of a place and its number, and say yes, no or unclear when somebody opens it with a
      file.
- [x] Open papers: pages, stored pictures, regions, turned views, and a panel beside its original file.
- [x] Add a gold micrograph, a step height grid, a cube of Titan, a confocal stack and a paper from the
      corpus, with small pictures and full credits.
- [x] Give the image most of the window, and lead a new visitor to a first task.
- [x] Show one analysis at a time, with one main button and plain words.
- [x] Make every step from opening to saving possible with the keyboard alone.
- [x] Load the code for papers, results, scripts and the agent only when it is needed.
- [x] Test [three whole journeys](../../README.md#three-things-to-try) from a cold start, by mouse and by
      keyboard, in Chrome, Firefox and WebKit.
- [x] Correct the guides, and test the numbers, links and names of buttons in them.
- [ ] Replace the pictures in the guides that show the interface of before.

## Decisions

- A citation is about bytes. The same number in another file is not a match, and Lab says what is
  different.
- A region of a page is a cut of the page as Lab draws it. It is never called data of an instrument.
- The size of a pixel comes from the file or from a person, and Lab says from which.
- Automatic contrast leaves out one value in a thousand at each end, so that one dead pixel does not
  hide the rest.
- A number is written with four digits that count. The citation and the CSV have all of them.
- Lab opens one file at a time. The project remembers the files before.
- An expected number in a test comes from another reader of the same file, or from the corpus.
- A count of connected regions is not a count of cells or particles until a person has looked at them.
- The standard deviation is divided by the number of samples. Median and quartiles are interpolated.
- A project saved with a file whose rows are turned now gets its regions turned too, but only when this
  is certain for the format. Otherwise Lab says so and leaves them.

## Left out

| What | Why |
| --- | --- |
| Citations of lines, ellipses and polygons | The library cites points and rectangles |
| Citations of web addresses | The bytes behind an address can change |
| Papers inside of saved projects | A paper is kept by its citations |
| Directions on the sky for FITS files | Lab shows the distances from the reference pixel of the file |
| Text of scanned papers | It needs text recognition. Lab reads the text that is stored in the file |
| Exact text of formulas | Raised and lowered characters are written on the line |
| Color pictures in color | The image shows one channel, and the numbers are of that channel |
| The map scale of PDS3 files | The library does not report it yet |
| Results of a run over several files | Lab only checks if the steps fit |
| Tests with users of screen readers | Only automatic checks so far |
