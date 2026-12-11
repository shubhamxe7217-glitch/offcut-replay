# Offcut Replay · Codex Evidence Pack

**Build with Codex, The 1-Month Build Challenge · December 2026**

Offcut Replay answers a workshop question before a cut is made. Given several irregular scraps and a list of parts, which pieces fit on which sheets, and what can be saved for another job?

**Try it in a browser.** [Open Offcut Replay](https://shubhamxe7217-glitch.github.io/offcut-replay/) and select **Try the 30-second demo**. The comparison starts immediately. For measurement, use the included calibration fixture and its 100 mm reference. [Setup and walkthrough](README.md) · [Release notes](docs/releases/v1.1.0.md)

## v1.1.0 lifecycle record

| Stage | Work and settings | Artifact |
| --- | --- | --- |
| Understand | The preview focuses on two checks a judge can repeat. One action should show how four shelf rails fit, and a corrected photo measurement should change whether an oversized part fits. Integration used `gpt-6.2-astra`, `xhigh`. | [Demo and measurement walkthrough](README.md#try-the-30-second-demo) |
| Plan | Separate a measured stock outline and its enclosed no-cut zones from the rectangular parts requested for a job. Keep the demo's settings and stock separate from the saved workspace, and compare like-for-like batch inputs. Integration used `gpt-6.2-astra`, `xhigh`. | [Maintainer guidance](AGENTS.md), [demo QA](qa/judge.cjs) |
| Build | Geometry used `gpt-6.2-astra`, `high` for no-cut zones. Photo editor and demo UI used `gpt-6.2-sol`, `medium` for interactive scale and outline review, and a one-action results view. | [Geometry](engine.js), [photo editor](photo.js), [comparison UI](batch-ui.js) |
| Test | Feature QA exercises real PNG uploads, a deliberately shifted reference, irregular stock, blocked placements and matching SVG/CSV coordinates. Demo QA exercises both allocations, rail inspection, keyboard focus, reduced motion and workspace preservation. Feature passes used `gpt-6.2-sol`, `medium`. Integration verification used `gpt-6.2-astra`, `xhigh`. | [Photo browser checks](qa/photo-fit.cjs), [no-cut regression cases](tests/no-cut.test.cjs), [demo browser checks](qa/judge.cjs), [local verification record](evidence/local-verification.txt) |
| Review | Review used `gpt-6.2-astra`, `high`. The cases below let a reviewer compare both displayed plans, examine calibration's fit effect and distinguish computed replacement value from purchase evidence. | [Judge demo evidence](#judge-demo), [calibration adjustment](#calibration-adjustment), [workshop verification](#pending-workshop-verification) |
| Document | `gpt-6.2-sol`, `low` updated the walkthrough, maintainer guidance, evidence and local preview notes. | [User guide](README.md), [maintainer guide](AGENTS.md), [preview notes](docs/releases/v1.1.0.md) |
| Ship | The v1.1.0 ZIP runs offline after extraction. Integration used `gpt-6.2-astra`, `xhigh`. | [Live planner](https://shubhamxe7217-glitch.github.io/offcut-replay/) · [Release](https://github.com/shubhamxe7217-glitch/offcut-replay/releases/tag/v1.1.0) · [Package builder](scripts/release.cjs), [local verification record](evidence/local-verification.txt) |
| Automate | The release workflow defines checks and a tag-triggered archive publication path. Integration used `gpt-6.2-astra`, `xhigh`. | [Browser QA scripts](qa/package.json), [GitHub Actions workflow](.github/workflows/release.yml) |

### Button interaction follow-up

Chromium selected words on a second press over the batch button, sheet label and expandable controls. The UI now suppresses selection on interactive labels while retaining it for editable fields and measurement results. A 390 px check also caught the comparison handler trying to scroll the calculation object. It now scrolls the results panel. This follow-up used `gpt-6.2-astra` at `xhigh` for reproduction, correction and browser verification. [Regression check](qa/smoke.cjs) · [Local verification](evidence/local-verification.txt)

### Judge demo

The workshop demo produces a side-by-side comparison from one action. The input-order plan places 24 of 27 parts and leaves three shelf rails unplaced. The selected plan fits all 27 and opens five sheets, compared with two for the input-order plan. The added fitted part area is 0.135 m², worth ₹114.75 at the demo’s synthetic replacement rate of ₹850/m². Actual cash savings depend on purchase decisions.

| Viewport | Workspace before and after the UI pass | Comparison before and after the UI pass |
| --- | --- | --- |
| 1440 px | [Before](evidence/judge-before-1440.png) · [After](evidence/judge-after-1440.png) | [Before](evidence/judge-comparison-before-1440.png) · [After](evidence/judge-comparison-after-1440.png) |
| 390 px | [Before](evidence/judge-before-390.png) · [After](evidence/judge-after-390.png) | [Before](evidence/judge-comparison-before-390.png) · [After](evidence/judge-comparison-after-390.png) |

### Calibration adjustment

The uploaded fixture contains a 300 × 200 pixel board and a 50 pixel ruler segment representing 100 mm. At 2 mm per pixel, the board measures 600 × 400 mm. With rotation off, a 605 × 100 mm strip cannot fit. Two left-arrow presses on endpoint 2 shorten the reference to 48 pixels, so the preview reports 300 × 100 ÷ 48 = 625 mm and one fit. Two right-arrow presses on that same marker restore 600 mm and zero fits. The final workspace and downloaded CSV both show the unplaced strip. [Fixture PNG](evidence/calibration-board.png) · [Before correction](evidence/calibration-before-correction.png) · [After correction](evidence/calibration-after-correction.png) · [Browser test](qa/photo-fit.cjs)

The upload checks also cover trapezium, rhombus, triangle, U-shape, curved-edge and holed stock. Photo calibration supplies stock geometry to single and batch layouts. Geometry tests cover crossing an interior hole with all four corners on material, sloped and concave exclusions, remnant clearance, invalid zones and equal-area stocks with different zone positions. [Browser fixtures and assertions](qa/photo-fit.cjs) · [Geometry regressions](tests/no-cut.test.cjs)

### Pending workshop verification

- [ ] Photograph a real offcut straight overhead on a contrasting surface. Place a ruler beside the offcut in the same plane. Record the distance between the two chosen ticks in mm. **Pending**
- [ ] Measure the stock width and height independently with a tape along the same axes. Import the photo, check the outline and holes, and calibrate with the ruler. Record both pairs of dimensions and each signed error (app minus tape) in mm. **Pending**
- [ ] Cut a full-size paper template for one fitted rectangular part. Put it at the exported X and Y on the physical stock. Check the edges, holes, grain and clearance and record the fit or mismatch. **Pending**

## v1.0.0 lifecycle record

| Stage | Decision or observed result | Inspect or reproduce |
| --- | --- | --- |
| Understand | The builder identified cardboard, plywood and plastic offcuts that are difficult to match to a cut list. Feedback during the build identified trying combinations across a pile of scraps as the more time-consuming task. | Compare the single-sheet walkthrough with the multi-sheet planner in the [README](README.md). |
| Plan | Keep pixel measurement, millimetre geometry, rendering and persistence separate. Derive dimensions from an explicit reference. Keep unplaced pieces and unverified changes visible. Compare alternatives using the same demand and material inventory. | [Contributor instructions](AGENTS.md), [workspace](studio.js), [batch engine](batch.js) |
| Build | Codex split work into photo calibration, geometric nesting and diagram rendering. These meet through plain objects with millimetre units. Later commits added offcut recovery, local inventory, coordinates export and multi-sheet comparison. | [Geometry commit](https://github.com/shubhamxe7217-glitch/offcut-replay/commit/b713a00), [photo commit](https://github.com/shubhamxe7217-glitch/offcut-replay/commit/9395062), [diagram commit](https://github.com/shubhamxe7217-glitch/offcut-replay/commit/dccf0b1) |
| Test | Used known geometric answers for polygon containment, scale, cut clearance and saved-stock dimensions. A separate integer-grid oracle checks recovered rectangles across 50 small layouts. Browser tests exercise the public controls and downloaded files. | [Unit tests](tests/), [browser tests](qa/), [calibration fixture](assets/calibration-sample.png) |
| Review | Independent browser QA found a 140 px desktop gap and mobile clipping from conflicting SVG and container heights. Giving the host the intended height and letting the SVG fill it fixed both. Review also found a storage-denied case that could break planning. | [Workspace sizing](studio.css), [mobile size assertion](qa/smoke.cjs), [library failure tests](tests/library.test.cjs) |
| Document | Documented the two-minute demonstration, the formulas, coordinate origin, source structure and physical assumptions. A measured synthetic fixture makes the photo demo repeatable. | [User guide](README.md), [maintainer guide](AGENTS.md), screenshots below |
| Ship | Published the app with its own local CSS, font and image assets. The same runtime opens from an extracted release ZIP in Chrome, including the photo and library workflows. | [GitHub Pages app](https://shubhamxe7217-glitch.github.io/offcut-replay/), [v1.0.0 release](https://github.com/shubhamxe7217-glitch/offcut-replay/releases/tag/v1.0.0), [v1.0.0 release builder](https://github.com/shubhamxe7217-glitch/offcut-replay/blob/v1.0.0/scripts/release.cjs) |
| Automate | Pushes and pull requests trigger the unit suite, a Chromium workflow, archive generation and integrity checks. A manual workflow run is also available. The ZIP builder uses sorted filenames and fixed timestamps. | [Workflow definition](.github/workflows/release.yml), [GitHub Actions runs](https://github.com/shubhamxe7217-glitch/offcut-replay/actions/workflows/release.yml) |

## Models and capabilities from earlier passes

| Stage | v1.0.0 model and reasoning effort | Initial v1.1.0 pass | Work in the initial v1.1.0 pass |
| --- | --- | --- | --- |
| Understand and plan | `gpt-6.2-astra`, `ultra` | `gpt-6.2-astra`, `ultra` | Plan perspective correction, part orientation and workshop output. |
| Build geometry | `gpt-6.2-astra`, `ultra` | `gpt-6.2-astra`, `ultra` | Implement and integrate the homography and geometry constraints. |
| Build the UI | `gpt-6.2-astra`, `ultra` | `gpt-6.2-sol`, `medium` | Implement photo controls, grain locking and the cut-sheet interface. |
| Test | `gpt-6.2-astra`, `ultra` | `gpt-6.2-sol`, `medium` for feature QA, `gpt-6.2-astra`, `ultra` for homography and integration | Exercise the new workflows in Chromium and verify geometry against known synthetic dimensions. |
| Review and integrate | `gpt-6.2-astra`, `ultra` | `gpt-6.2-astra`, `ultra` | Review the geometry and its integration with the browser app. |
| Document | `gpt-6.2-astra`, `ultra` | `gpt-6.2-sol`, `low` | Update contributor guidance, the user guide, evidence and release notes. |
| Package and automate | `gpt-6.2-astra`, `ultra` | `gpt-6.2-sol`, `low` | Update the ZIP manifest, version checks and tag-triggered publishing workflow. |

The original session kept `ultra` active for documentation and packaging. The initial v1.1.0 pass used `low` for those edits and `medium` for UI implementation and feature QA. The v1.1.0 lifecycle table records the later passes.

Built-in ImageGen produced the decorative workbench image in v1.0.0. The tool did not expose the image model revision. Node, Playwright, Chromium, Git and GitHub Actions run the project checks and release workflow. Runtime image analysis and packing execute locally and incur no model calls.

## v1.1.0 additions

The photo importer can correct perspective from a rectangular reference on the sheet plane. Synthetic cases with known geometry verify the four-corner transform. The single-sheet and batch planners honor a per-piece grain lock. The print preview pairs a numbered diagram with a coordinate table for the active single-sheet plan or the selected batch sheet. [Perspective tests](tests/perspective.test.cjs) · [Release notes](docs/releases/v1.1.0.md)

See the verification results for v1.1.0. [Local verification record](evidence/local-verification.txt)

### Tilted phone photo

The bundled example is a crop of a Samsung Galaxy A52s 5G photograph of a printed checkerboard with a nominal 5 mm pitch, from panel 4 of Figure 16 in Photis Patonis's 2023 paper. The reference spans eight by seven grid intervals (40 × 35 mm). A separate test rectangle spans fourteen by six intervals (70 × 30 mm). Both methods use the same photo and reference width. Four-corner correction also uses the reference height. [Paper and Figure 16](https://doi.org/10.3390/s23031538) · [CC BY 4.0 attribution](assets/phone-grid-license.txt) · [Photo crop](assets/phone-grid.png) · [Reproduction landmarks](evidence/phone-grid-landmarks.json) · [Regression check](tests/phone-proof.test.cjs)

| Calibration | Test rectangle estimate | Width and height errors |
| --- | ---: | ---: |
| Two-point length | 82.02 × 36.25 mm | +12.02 mm, +6.25 mm |
| Four-corner perspective | 71.13 × 30.36 mm | +1.13 mm (1.61%), +0.36 mm (1.20%) |

These errors compare one published image to nominal printed dimensions. Workshop stock measured with a tape and separate lens correction remain outside this check.

![Photo importer showing the tilted checkerboard and the corrected measurement preview](evidence/phone-grid-calibration.png)

The builder supplied the material-reuse problem, contest brief and feedback on manual and virtual planning. Codex implemented and tested the software. Interviews, physical stock measurements, time trials and purchase verification remain pending.

## Original measurements and checks a judge can repeat

**Worked batch example.** The demo requests four 500 × 90 mm rails plus 23 shorter pieces from five measured plywood rectangles. With 2 mm kerf and rotation permitted in both runs, input order fits 24 parts and leaves three rails unplaced. Of 10 candidate stock orders, the selected one supplies all 27. It uses five sheets, compared with two in the input-order plan. Fitted area rises from 0.18755 to 0.32255 m². At the example rate of ₹850/m², the extra fitted material has an estimated replacement value of ₹114.75.

![Historical v1.0.0 browser evidence of the 27-part workshop order, both allocations and the per-sheet diagram](evidence/batch-comparison.png)

**Fixed-seed benchmark.** The benchmark generates 30 synthetic four-sheet orders before evaluating either strategy. Together they contain 706 requested pieces and 120 sheets, including 23 notched outlines. Each job considers 24 sheet orders. The input-order reference uses the same solver, rotation and kerf. The script independently replays the reference and checks piece conservation and placement geometry. [Run or inspect the benchmark](scripts/benchmark.cjs)

| Across the 30 jobs | Input order | Selected order |
| --- | ---: | ---: |
| Fitted part area | 11.310750 m² | 11.606225 m² |
| Fitted pieces | 467 | 482 |
| Sheets with at least one fitted piece | 118 | 117 |

The measured gain in fitted area was **0.295475 m² (2.61%)**. Fifteen jobs improved and fifteen tied. The baseline is a candidate, so zero area losses follow from the selection rule. In three jobs the chosen layout fit fewer pieces but recovered more area. This illustrates the effect of optimizing area first. The comparison measures algorithmic allocation on synthetic stock. Real-sheet accuracy and time saved by a workshop have yet to be measured.

| Check | Expected observation |
| --- | --- |
| Opening plywood plan | 7/7 fitted, 63.1% utilization, ₹202.09 at the sample rate. The measured reusable rectangle is 635 × 134 mm after a 3 mm cut allowance. |
| Photo reference | In the fixture, the two printed tick intersections are 100 mm apart. The recovered six-vertex shape has an approximately 600 × 400 mm bounding box and 0.210 m² of material. |
| Kerf boundary | On a 100 × 100 mm rectangle, request two 80 × 50 mm pieces with rotation disabled. Both fit with 0 mm kerf. At 1 mm only one fits, so the estimated reused area halves. |
| Accurate exports | The SVG parses as XML and includes every fitted piece even when exported mid-replay. A partial plan's CSV includes a separate unplaced quantity. |
| Inventory | Save the highlighted rectangle, reopen the library, and use its measured dimensions as the next rectangular sheet. Repeat saves of the same calculated remnant are detected. |

### Run the checks

From the repository root with Node.js 24 or newer:

```sh
node --test "tests/*.test.cjs"
node scripts/benchmark.cjs
npm ci --prefix qa
cd qa
npx playwright install chromium
cd ..
npm --prefix qa test
node scripts/release.cjs
```

The v1.0.0 verification recorded 32 passing unit tests. The browser suite covers the hosted worker and offline batch path, the 27-part manifest and narrow-screen layouts. For an existing Chrome installation, set `BROWSER_PATH` to the browser executable before running QA. Use `node qa/photo-fit.cjs --evidence` for the current calibration captures and `node qa/judge.cjs --evidence` for the current demo captures. To reproduce the original screenshots, run `node qa/smoke.cjs --evidence` and `node qa/batch.cjs --evidence` from the v1.0.0 checkout.

![Planning workspace showing the shape, pieces, reusable remnant and estimated impact](evidence/planning-workspace.png)

![Measured L-shaped calibration sample with the known reference marked](evidence/calibrated-photo.png)

<details><summary>Visual asset provenance</summary>

Generated for this project with the built-in ImageGen tool and saved as [workbench.webp](assets/workbench.webp). The generation prompt follows.

> Create one wide landscape editorial product photograph for a sustainable materials cutting planner. On a dark desaturated forest green matte workbench, a clean graphic still life of a few thick birch plywood rectangular and L shaped offcuts with elegant thin laminated edges, a small stack of brown corrugated cardboard and a translucent moss green acrylic offcut, casually overlapping at artful angles. One small metal square ruler partly tucked beneath the scraps. Rich natural tan wood grain, paper fibers, hard directional afternoon light, tactile crisp shadows. Close three-quarter overhead shot, objects concentrated middle of frame, striking architectural shapes. Dark green background extends to edges. No people, no lettering, no additional graphic elements. Wide aspect 3:2.

</details>
