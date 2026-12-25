# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Commands
- Install: `npm install`
- Dev server: `npm run dev`
- Tests: `npm test` (vitest, jsdom)
- Type check: `npm run typecheck`
- Build: `npm run build` (static site in `dist/`)
- Render the timeline to a PNG without a browser: `npx tsx scripts/render.tsx out.png sample 1280 light`

## Layout of the code
- `src/model`: data types, partial dates (`YYYY`, `YYYY-MM`, `YYYY-MM-DD`, `present`), colours, document repair
- `src/layout`: row packing, axis ticks and fit; pure functions, no DOM
- `src/timeline`: the SVG renderer (shared by screen, export and tests) and the interactive view
- `src/io`: import and export (YAML, CSV, JSON, LinkedIn, Google Maps Timeline, ics, JSON Resume, text, share links, gists, images), and saving to a file on disk (`fileLink.ts`)
- `src/insights`: places statistics, map and charts
- `src/store`: zustand store, undo history, saving in localStorage
- `src/components`: top bar, toolbar, event panel, dialogs
- `data/`: sample files written by version 1; they must keep importing (see `tests/io.test.ts`)

## Code Style
- Format: 2-space indentation, semicolons, single quotes
- TypeScript, strict; React functional components with hooks
- Dates are strings with the precision the user gave; do date maths on UTC day numbers (`src/model/dates.ts`), never on local `Date`
- Colours in the SVG renderer are attributes taken from the `Theme` object, so exports match the screen
- Every import source returns an `ImportResult` and goes through the review dialog; nothing writes straight into the document
- Add a test with each fix; `npm test` and `npm run typecheck` must pass
