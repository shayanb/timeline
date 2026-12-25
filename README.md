# Timeline

A local-first app for drawing a life (or project) timeline: periods, milestones and life events in
category lanes, with a map of where the time went. Version 2 is a full rewrite of the original
plain-JavaScript app.

![The timeline on a desktop screen](docs/preview-desktop.png)

## What it does

- **Timeline view.** Category lanes, range bars, milestones (with an optional emoji), life events as
  lines across every lane, a Today marker, and periods nested inside longer periods. Rows are arranged
  automatically so bars and labels never overlap. Drag to pan, pinch or Ctrl/⌘ + scroll to zoom,
  buttons for zoom, fit and today.
- **Editing.** Tap an event for its details, tap again (or double-click) to edit. Drag the selected bar
  or its ends to change dates. Double-click a lane to add an event on that day. Undo and redo.
- **Dates as you know them.** A date can be a year, a month or a day (`2019`, `2019-06`, `2019-06-15`),
  and a period can be ongoing (`present`).
- **List view.** Everything in date order, grouped by year. The quickest way to find and fix things on
  a phone.
- **Places.** A world map shaded by time per country with city dots, a ranked list, and a table of
  days in each country for each year (with a CSV download), for all time or for the range showing on
  the timeline. Each day is counted once: a trip taken while living somewhere counts for the trip.
- **Saved in the browser, and in a file if you like.** Changes are stored in the browser as you work,
  for several timelines. In Chrome and Edge on a computer a timeline can also be tied to a JSON or YAML
  file on disk: every change is written to it, and a change made to the file elsewhere is noticed
  instead of overwritten. Other browsers get a backup download and a reminder after 20 changes.
  Nothing is sent to a server.
- **Import.** YAML, CSV and JSON (including every file the old app wrote), LinkedIn data export (ZIP or
  single CSVs), Google Maps Timeline (the Maps app export or a Takeout ZIP, turned into stays by
  country), calendar `.ics`, JSON Resume, pasted plain text ("2019 – 2021: Worked at Acme"), a link or
  GitHub gist, and a copy-paste prompt for AI chats. Every import goes through a review step.
- **Export and share.** JSON, YAML, CSV, and a picture (PNG or SVG, wide or tall, with the title and
  the years on it) that can be saved, copied or sent to the phone's share sheet. A link with the whole
  timeline packed inside it (no upload), or a secret GitHub gist with a short link.
- **Light and dark**, phone and desktop.

## Run it

```bash
npm install
npm run dev        # development server
npm test           # unit and click-through tests
npm run build      # static site in dist/, works from any folder or static host
```

`npx tsx scripts/render.tsx out.png sample 1280 light` draws a timeline to a PNG without a browser.

## Hosting

`.github/workflows/pages.yml` runs the checks on every pull request and publishes `main` to GitHub
Pages. For that, set **Settings > Pages > Build and deployment > Source** to **GitHub Actions**. The
build uses relative paths, so it works under any address.

## Not yet tried for real

The Google Maps Timeline reader was written from the published file formats and tested with made-up
files, not a real export. The same goes for LinkedIn. Saving to a file on disk is tested against a
stand-in for the browser's file handle. If one of them misreads your data, the review step shows it
before anything is added.

## File format

The native format is JSON or YAML:

```yaml
format: timeline
version: 2
title: My life
birthDate: 1990-04-12        # optional, shows your age on the axis
categories:
  - { id: career, name: Career, color: "#4c7ef3" }
events:
  - id: job-acme
    title: Engineer at Acme
    type: range              # range | milestone | life
    start: 2019-03           # YYYY, YYYY-MM or YYYY-MM-DD
    end: present             # ranges only; a date or "present"
    categoryId: career
    important: true
    place: { city: Lisbon, country: Portugal }
    notes: First job after the PhD
  - id: promoted
    title: Promoted
    type: milestone
    start: 2021-01-10
    categoryId: career
    parentId: job-acme       # drawn on the rows under its parent
```

Other optional event fields: `color` (overrides the category colour), `emoji` (milestone marker),
`url`, `row` (preferred row), `place.lat` / `place.lng`.

Version 1 files still import: a YAML list or CSV with `title`, `start`, `end`, `type`, `category`,
`color`, `metadata`, `isImportant`, `id`/`eventId`, `parentId`/`parent_id`, `location` or
`location_city`/`location_country`, `row`, `life_event`. CSV export uses those same column names.

## Layout of the code

```
src/model      types, dates (day numbers, no time zones), colours, document repair
src/layout     row packing, time axis, fit-to-width, text measuring
src/timeline   the SVG drawing (pure) and the interactive view around it
src/io         YAML/CSV/JSON, LinkedIn, .ics, JSON Resume, text, share links, gists, pictures
src/insights   place statistics, world map, charts
src/store      app state, undo history, browser storage
src/components top bar, event panel and form, list, dialogs
tests          old-file fixtures, round trips, layout properties, click-through tests
```

## Privacy

Everything runs in the browser. The only network requests are the ones you ask for: importing from a
link or gist, and publishing a gist with your own GitHub token (kept in this browser and sent only to
api.github.com).
