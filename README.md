# Offcut Replay

Offcut Replay helps a maker choose which leftover sheets to use for a build. Measure the stock, enter one cut list, and compare virtual allocations before marking each physical piece. [Codex Evidence Pack](EVIDENCE.md)

## Run the app

[Open the live planner](https://shubhamxe7217-glitch.github.io/offcut-replay/) and select **Try the 30-second demo**. For offline use, [download v1.1.0](https://github.com/shubhamxe7217-glitch/offcut-replay/releases/download/v1.1.0/offcut-replay-1.1.0.zip), extract the ZIP and open **index.html** in Chrome or Edge. Photos, layout calculations and saved offcuts stay in your browser. [Release notes](https://github.com/shubhamxe7217-glitch/offcut-replay/releases/tag/v1.1.0)

## Try the 30-second demo

**Compare the whole pile.** Select **Try the 30-second demo** to run the synthetic workshop order without changing your inputs. Both plans use the same parts, stock, kerf and rotation permission. Select any extra shelf rail to inspect its exact position or play the short layout comparison. Reduced-motion mode lets you step through the two views. Export either plan as CSV. Open **Virtual batch planner** for your own stock. Each entry represents a separate physical sheet of the same material.

In the example, five plywood offcuts must supply **27 parts**, including four 500 mm rails. Using the stock in its listed order fits **24/27** and leaves three long rails unfilled. Trying **10 stock orders** finds a **27/27** allocation. It opens five sheets, up from two in the input-order plan, and fits an additional **0.135 m²** of parts. At the synthetic demo rate of ₹850/m² this area has an estimated replacement value of **₹114.75**. Cash saved depends on what the workshop would actually buy.

**Inspect one sheet.**

1. Start with the preloaded plywood sheet. The example has a corner missing. The planner fits seven requested pieces and estimates ₹202.09 of material at the example rate of ₹850/m².
2. Select **Play replay** or drag the slider to inspect the pieces in sequence. **Export plan** downloads the drawing as an SVG. **Cut list** downloads coordinates, oriented dimensions, rotation and any unplaced quantities as CSV. Coordinates start at the top left of the sheet's bounding box and increase rightwards and downwards.
3. Select **Show on plan** under **Reusable offcut** to see a recoverable rectangle. **Save offcut** stores its dimensions. Open **Library** to use it for another layout. A saved record represents stock you plan to recover. Remove it from the library when the physical piece has been consumed.
4. To try measurement, select **Import sheet photo**, then **Try sample photo**. The synthetic image contains an L-shaped sheet and two ticks 100 mm apart. The importer premarks that reference for **2-point length (overhead photo)**. Review the six-corner contour and select **Use measured sheet**. Expect approximately **600 × 400 mm** with **0.210 m²** of usable area.
5. Photograph an offcut directly overhead against a plain contrasting background. Include a ruler or another known length on the sheet plane. In **Outline**, drag the vertices or choose **Trace outline**. Review detected holes and use **Add exclusion zone** to trace internal holes or damage. In **Scale**, select an endpoint or reference corner and drag it or focus the photo and use the arrow keys. Hold Shift for larger steps. Use **Zoom detail** to inspect the mark and check the refreshed dimensions and requested-parts fit before importing. Use **Edit** to set the material and **Mark holes or damage** to edit zones in the workspace.
6. Stock can have a polygonal outline with interior no-cut zones. Parts are rectangles with a width, height and quantity. Set the cut width and allowed rotation under **Cut settings**, then select **Optimize layout**. Use **Lock grain** to preserve a part's width and height orientation when rotation is enabled. The lock travels with the part into batch planning. Missing pieces are listed separately. Change the material rate to your supplier's price to update estimated replacement value.

For an oblique photo, put a flat card or an A4 sheet on the same plane as the stock. Select **4-corner perspective**, then choose the matching A4 orientation or enter your dimensions under **Custom card**. Select **Mark corners** and mark top left, top right, bottom right and bottom left. The measured sheet bounds follow the reference axes. Align the reference width with the stock grain when you plan to lock part orientation. Check **Corrected top-down preview** before choosing **Use measured sheet**.

Select **Try tilted phone photo** to see the correction on a real phone image of a printed grid. With a 40 × 35 mm reference, the preview reports **71.1 × 30.4 mm** for a separate nominal 70 × 30 mm rectangle. [Method, landmarks and attribution](EVIDENCE.md#tilted-phone-photo)

Select **Print cut sheet** on the single-sheet plan or **Print selected sheet** in the batch comparison to open the numbered diagram and matching coordinate table. Choose **Download numbered SVG** or **Print / Save as PDF**. The table uses the same top-left origin as the CSV. Transfer the dimensions by measuring on the stock.

**Mixed designs.** Enter every rectangular part and square in the same cut list. For example, a 150 mm square and a 200 mm diameter disc can be planned as 150 × 150 and 200 × 200 mm blanks. Mark the disc with a paper template after checking its location. The planner counts the full 200 × 200 mm blank and cannot nest other parts into its corners.

## How the numbers work

All geometry uses millimetres. Usable sheet area is the outer polygon area less the area of the enclosed no-cut zones. Reused area is the sum of fitted part areas. Utilization is reused area divided by usable sheet area. Estimated replacement value is the reused area in square metres multiplied by the entered replacement rate. The estimate assumes equivalent material would otherwise be purchased by area. A purchase record would be needed to quantify actual cash savings.

For the opening sample the outer rectangle covers 400,000 mm² and its notch removes 23,100 mm². The fitted pieces cover 237,750 mm². That is **63.1% utilization** and **0.23775 × ₹850 = ₹202.09** after rounding. A saved remnant contributes to the reported value when parts are fitted on it in a later plan.

## Project structure

| File or directory | Responsibility |
| --- | --- |
| `index.html`, `studio.js`, `studio.css` | Workspace, forms, state, replay controls, impact and downloads |
| `photo.js`, `photo.css`, `reference.js`, `perspective.js` | Image decoding, outline and scale editing, two-point calibration and four-corner perspective correction |
| `zones.js` | Edit no-cut polygons on the measured stock |
| `engine.js` | Polygon containment, rectangular nesting, cut clearance and reusable rectangle search |
| `batch.js`, `batch-ui.js`, `batch-worker.js`, `batch.css` | Compare complete multi-sheet allocations, display per-sheet results and run search in the background on the hosted app |
| `diagram.js`, `diagram.css` | Scaled SVG drawing, dimensions, keyboard selection and replay trace |
| `cutsheet.js` | Printable numbered layout and coordinate table from the fitted plan |
| `library.js`, `library.css` | Saved offcuts and local inventory controls |
| `assets/` | Calibration examples with attribution, generated workbench photograph, and DM Sans with its license |
| `tests/`, `qa/` | Geometry, calibration, local storage and browser workflow checks |
| `scripts/release.cjs`, `.github/workflows/release.yml` | Reproducible offline archive and automated verification |
| `AGENTS.md`, `EVIDENCE.md` | Contributor guidance and the Codex challenge evidence pack |

## Design and engineering choices

The planner keeps the material and piece list beside the measured diagram. Saving changes to the sheet, pieces or cutting settings recalculates the layout and replacement value. Unplaced quantities remain visible. The replay and CSV use the same placements as the drawing.

The vision step compares colours against a border sample, thresholds the contrast, finds the largest connected foreground component and simplifies its boundary. Review the outline and any detected enclosed regions. A user-reviewed reference converts image pixels to millimetres. Two-point calibration assumes an overhead camera. Four-corner calibration corrects perspective on one flat plane using a rectangle of known dimensions. Lens distortion and imprecise corner marks can affect measurements. Transparent sheets and low contrast can require manual tracing. Curved edges are represented by polygon segments. Check photo measurements against physical stock before cutting. [Pending workshop verification](EVIDENCE.md#pending-workshop-verification)

The optimizer tries multiple placement orders and orientations, intersecting horizontal polygon spans across the full height of each rectangle. This catches a piece that crosses a notch even if all four corners lie inside. Cut width reserves spacing between pieces. Layout generation and leftover recovery are heuristics. A plan can miss a better arrangement. The replay shows the planned part sequence. Tool access, grain direction, clamping, kerf at the stock edge and machine motion require a separate workshop check. The SVG is a dimensioned reference drawing.

The batch planner carries outstanding quantities from one sheet to the next, comparing up to eight sheets and 100 pieces. It ranks complete allocations by fitted area, then fitted count, then fewer opened sheets and smaller opened stock area. A cache reuses measured-sheet fits for repeated demand states. The selected plan is the best of the evaluated alternatives. An active sheet and its saved future remnant share an origin, so importing this inventory into a batch avoids counting the same material twice.

## Verify and package

Use Node.js 24 or newer for the repository commands.

```sh
node --test "tests/*.test.cjs"
node scripts/benchmark.cjs
node scripts/release.cjs
```

The release script writes `dist/offcut-replay-1.1.0.zip`. The runtime has no npm dependencies. Browser QA uses Playwright as a development dependency with setup described in the evidence pack. When a matching version tag is pushed, GitHub Actions publishes the verified ZIP to the release page after the checks pass.

The workspace and inventory use the browser's local storage when available. Reopen the app in the same browser and location to access saved work. Clearing site data clears those records.
