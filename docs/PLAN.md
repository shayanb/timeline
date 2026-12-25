# Rework plan (v1.7.3 to v2.0)

## Where v1 stood
About 8,800 lines of plain JavaScript on D3, jQuery, Semantic UI and Tailwind from CDNs. Nothing was
saved between visits. Labels were clipped or drawn over each other, life-event labels were rotated under
the chart, dates could slip a day (parsed as UTC, drawn in local time), and editing meant a long form
above the chart.

## Stack
Vite, React, TypeScript, zustand for state, d3 modules for geography and charts, plain CSS with
variables, vitest. The timeline is one pure SVG renderer shared by the screen, PNG/SVG export and tests.

## Data model
- Dates are strings, never Date objects: `YYYY`, `YYYY-MM` or `YYYY-MM-DD`, and `present` for an
  ongoing end.
- Categories are first-class (`id`, `name`, `color`); an event's own `color` is an override.
- `isParent` is derived from `parentId`; rows are computed, with `row` kept as a hint.
- One document per timeline: `{ format, version, title, birthDate?, categories, events }`.

## What stays from v1
Category lanes, ranges, milestones (emoji), life events, today marker, parent/child, important flag,
zoom and pan, hover details, click to edit, world map, YAML/CSV import and export, PNG export, the AI
prompt, clear all, import summary.

Removed on request after the first review: the places-and-categories sunburst chart. The ranked list
shows the same split more clearly, and a table of days per country per year took its place.

## What is new
Automatic non-overlapping layout, partial dates and ongoing periods, drag to move and resize, undo/redo,
several timelines saved in the browser, list view, search and filters, foldable lanes and parents,
dark mode, phone layout, age on the axis, SVG and JSON export, review step for every import,
share links, GitHub gists, smart import, saving to a file on disk with a backup reminder, days per
country per year, and a picture export made for sharing.

## Smart import, and its limits
All local, no server and no AI inside the app.
- LinkedIn: the official data export (ZIP of CSVs). LinkedIn has no public API for a person's own
  history, so there is no "log in and fetch"; the export is the reliable route.
- Calendar `.ics`, JSON Resume, any CSV with recognisable columns, pasted lines with a date at the
  start or end.
- AI: a prompt to paste into any chat; the CSV it returns pastes straight into the import.
- From a link: GitHub gist, a file on GitHub, or any address that allows cross-site reads.
- Google Maps Timeline: the Maps app export, the bare-array variant, Takeout's Semantic Location
  History (also as a ZIP) and Records.json. Each day goes to the country with most recorded time; runs
  of days become stays. Countries come from the 50m map that ships with the app, so borders and coasts
  are approximate. Not yet tried on a real export.

## Not done yet
- Installing as an offline app.
- Saving to a file in browsers without the File System Access API (Safari, Firefox, phones): there it
  is a backup download with a reminder.
- Rolling day counts (for example 90 days in any 180); the year table counts calendar years only.
- Looking up coordinates for cities that are not in the built-in list (needs an online geocoder).
