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
zoom and pan, hover details, click to edit, world map, places-and-categories chart with category
filtering, YAML/CSV import and export, PNG export, the AI prompt, clear all, import summary.

## What is new
Automatic non-overlapping layout, partial dates and ongoing periods, drag to move and resize, undo/redo,
several timelines saved in the browser, list view, search and filters, foldable lanes and parents,
dark mode, phone layout, age on the axis, SVG and JSON export, review step for every import,
share links, GitHub gists, and smart import.

## Smart import, and its limits
All local, no server and no AI inside the app.
- LinkedIn: the official data export (ZIP of CSVs). LinkedIn has no public API for a person's own
  history, so there is no "log in and fetch"; the export is the reliable route.
- Calendar `.ics`, JSON Resume, any CSV with recognisable columns, pasted lines with a date at the
  start or end.
- AI: a prompt to paste into any chat; the CSV it returns pastes straight into the import.
- From a link: GitHub gist, a file on GitHub, or any address that allows cross-site reads.

## Not done yet
- Google Maps Timeline (location history) import.
- Saving straight to a file on disk (File System Access API) and installing as an offline app.
- Looking up coordinates for cities that are not in the built-in list (needs an online geocoder).
