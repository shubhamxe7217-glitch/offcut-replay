# Working on Offcut Replay

Offcut Replay is an offline browser app for planning rectangular cuts on a measured sheet. Open `index.html` in a modern desktop browser for local development. The app uses classic scripts so the same files run after extraction from the release ZIP.

## Source map

- `index.html`, `studio.css` and `studio.js` provide the workspace, controls and app state.
- `photo.js` and `photo.css` handle local image decoding, outline review and reference calibration. The import callback returns sheet coordinates in millimetres with the bounding box at the origin.
- `engine.js` fits rectangles within the sheet outline. Keep placement, clearance, utilization and unplaced quantities consistent when changing this module.
- `diagram.js` and `diagram.css` render the sheet, fitted pieces and replay steps. Use the engine's placement coordinates for display.
- `library.js` and `library.css` manage each saved rectangular remnant by its source-plan key in browser storage.
- `assets/` contains bundled media, fonts and their notices.
- `batch.js` compares complete multi-sheet allocations. Keep the input-order comparison at the same kerf and permitted rotation as the optimized plan. `batch-ui.js` and `batch-worker.js` use the same solver in the browser.
- `library.js` tracks saved rectangles and their stock origin. Keep physical sheets distinct when combining the active outline with recovered inventory.

## Test and package

Use Node.js 24 or newer for the repository commands. The browser app can run independently of Node.

1. Run `node --test "tests/*.test.cjs"` from the repository root. Add cases under `tests/` for changes to geometry or photo measurements.
2. Run `npm ci --prefix qa`. From the `qa` directory, run `npx --no-install playwright install chromium` and then `npm test` for the browser smoke test. For calibration changes, also verify a known length in a flat overhead photo.
3. Run `node scripts/release.cjs` to build `dist/offcut-replay-1.0.0.zip`. Extract the archive and open its `index.html`. If a new runtime file is added outside `assets/`, include it in the release script's file list.

Keep the runnable package self-contained. When changing a unit, formula, or supported sheet shape, update the relevant UI labels and README alongside the implementation.
