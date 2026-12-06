# Offcut Replay

Offcut Replay helps a maker choose which leftover sheets to use for a build. Map the pile of available offcuts, enter one cut list, and compare virtual allocations before measuring and marking each physical piece. [Open the live planner](https://shubhamxe7217-glitch.github.io/offcut-replay/) · [Codex Evidence Pack](https://github.com/shubhamxe7217-glitch/offcut-replay/blob/main/EVIDENCE.md)

## Run the app

Extract the runnable ZIP and open **index.html** in Chrome or Edge. The same entry point works in a repository checkout. Photos, layout calculations and saved offcuts stay in the browser. The app runs offline, including its bundled font and images.

## Try a two-minute demo

**Compare the whole pile.** Open **Virtual batch planner** and run its built-in order. The input-order and chosen plans use the same requested pieces, available material, kerf and rotation permission. Inspect the drawing for each opened sheet, the quantities that remain unplaced and the number of alternatives actually evaluated. Add measured photos or rectangular stock to compare your own pile. Each stock entry represents a separate physical piece of the same material.

In the example, five plywood offcuts must supply **27 parts**, including four 500 mm rails. Using the stock in its listed order fits **24/27** and leaves three long rails unfilled. Trying **10 stock orders** finds a **27/27** allocation. It uses five of the available sheets, up from two in the input-order plan. Recovered part area increases by **0.135 m²** in this example.

**Inspect one sheet.**

1. Start with the preloaded plywood sheet. The example has a corner missing. The planner fits seven requested pieces and estimates ₹202.09 of material at the example rate of ₹850/m².
2. Select **Play replay** or drag the slider to inspect the pieces in sequence. **Export plan** downloads the drawing as an SVG. **Cut list** downloads coordinates, oriented dimensions, rotation and any unplaced quantities as CSV. Coordinates start at the top left of the sheet's bounding box and increase rightwards and downwards.
3. Select **Show on plan** under **Reusable offcut** to see a recoverable rectangle. **Save offcut** stores its dimensions. Open **Library** to use it for another layout. A saved record represents stock you plan to recover. Remove it from the library when the physical piece has been consumed.
4. To try measurement, select **Import sheet photo** and choose `assets/calibration-sample.png`. The supplied synthetic reference image contains an L-shaped sheet and two ticks 100 mm apart. Review the six-corner contour, select **Mark endpoints**, click the centres of the two end ticks, enter **100**, then select **Use measured sheet**. Expect approximately **600 × 400 mm** with **0.210 m²** of usable area. Click precision affects the result.
5. Try a real offcut photographed directly overhead against a plain contrasting background. Include a ruler or another known length in the plane of the sheet. Drag incorrect corners or trace a continuous usable region by hand. Use **Edit** to set the material.
6. Add rectangular pieces in the quantities you need. Set the cut width and allowed rotation under **Cut settings**, then select **Optimize layout**. Missing pieces are listed separately. Change the material rate to your supplier's price to update the savings estimate.

## How the numbers work

All geometry uses millimetres. Sheet area comes from the outline polygon, including notches. Reused area is the sum of fitted piece areas. Utilization is reused area divided by sheet area. Estimated savings are the reused area in square metres multiplied by the entered replacement rate. The estimate assumes equivalent material would otherwise be purchased by area. It excludes labour, tooling and minimum order sizes.

For the opening sample the outer rectangle covers 400,000 mm² and its notch removes 23,100 mm². The fitted pieces cover 237,750 mm². That is **63.1% utilization** and **0.23775 × ₹850 = ₹202.09** after rounding. A saved remnant contributes to savings when pieces are fitted on it in a later plan.

## Project structure

| File or directory | Responsibility |
| --- | --- |
| `index.html`, `studio.js`, `studio.css` | Workspace, forms, state, replay controls, impact and downloads |
| `photo.js`, `photo.css` | Image decoding, edge detection, contour review and two-point calibration |
| `engine.js` | Polygon containment, rectangular nesting, cut clearance and reusable rectangle search |
| `batch.js`, `batch-ui.js`, `batch-worker.js`, `batch.css` | Compare complete multi-sheet allocations, display per-sheet results and run search in the background on the hosted app |
| `diagram.js`, `diagram.css` | Scaled SVG drawing, dimensions, keyboard selection and replay trace |
| `library.js`, `library.css` | Saved offcuts and local inventory controls |
| `assets/` | Calibration image, generated workbench photograph, DM Sans and its license |
| `tests/`, `qa/` | Geometry, calibration, local storage and browser workflow checks |
| `scripts/release.cjs`, `.github/workflows/release.yml` | Reproducible offline archive and automated verification |
| `AGENTS.md`, `EVIDENCE.md` | Contributor guidance and the Codex challenge evidence pack |

## Design and engineering choices

The planner keeps the material and piece list beside the measured diagram. Edits invalidate the previous plan, its savings, and its exports until the layout is recalculated. Unplaced quantities remain visible. The replay and CSV read the same placements that produce the savings figures.

The vision step compares colours against a border sample, thresholds the contrast, finds the largest connected foreground component and simplifies its boundary. A user-reviewed reference converts image pixels to millimetres. Single-plane calibration assumes an overhead camera. Distorted photos, transparent sheets and low contrast can require manual tracing. For sheets with holes or damage, trace one usable region that excludes them.

The optimizer tries multiple placement orders and orientations, intersecting horizontal polygon spans across the full height of each rectangle. This catches a piece that crosses a notch even if all four corners lie inside. Cut width reserves spacing between pieces. Layout generation and leftover recovery are heuristics. A plan can miss a better arrangement. The replay shows the planned part sequence. Tool access, grain direction, clamping, kerf at the stock edge and machine motion require a separate workshop check. The SVG is a dimensioned reference drawing.

The batch planner carries outstanding quantities from one sheet to the next, comparing up to eight sheets and 100 pieces. It ranks complete allocations by fitted area, then fitted count, then fewer opened sheets and smaller opened stock area. A cache reuses measured-sheet fits for repeated demand states. The selected plan is the best of the evaluated alternatives. An active sheet and its saved future remnant share an origin, so importing this inventory into a batch avoids counting the same material twice.

## Verify and package

Use Node.js 24 or newer for the repository commands.

```sh
node --test
node scripts/benchmark.cjs
node scripts/release.cjs
```

The release script writes `dist/offcut-replay-1.0.0.zip`. The runtime has no npm dependencies. Browser QA uses Playwright as a development dependency with setup described in the evidence pack.

The workspace and inventory use the browser's local storage when available. Reopen the app in the same browser and location to access saved work. Clearing site data clears those records.
