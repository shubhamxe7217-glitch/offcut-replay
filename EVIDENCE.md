# Offcut Replay · Codex Evidence Pack

**Build with Codex, The 1-Month Build Challenge · December 2026**

Offcut Replay answers a workshop question before a cut is made. Given several irregular scraps and a list of parts, which pieces fit on which sheets, and what can be saved for another job?

**Try it in a browser.** Open the planner, select **Virtual batch planner**, and run its example. For measurement, use the included calibration fixture and its 100 mm mark. [Live app](https://shubhamxe7217-glitch.github.io/offcut-replay/) · [Setup and walkthrough](README.md) · [Commit history](https://github.com/shubhamxe7217-glitch/offcut-replay/commits/main/)

## Lifecycle record

| Stage | Decision or observed result | Inspect or reproduce |
| --- | --- | --- |
| Understand | The builder identified cardboard, plywood and plastic offcuts that are difficult to match to a cut list. Feedback during the build identified trying combinations across a pile of scraps as the more time-consuming task. | Compare the single-sheet walkthrough with the multi-sheet planner in the [README](README.md). |
| Plan | Keep pixel measurement, millimetre geometry, rendering and persistence separate. Derive dimensions from an explicit reference. Keep unplaced pieces and unverified changes visible. Compare alternatives using the same demand and material inventory. | [Contributor instructions](AGENTS.md), [workspace](studio.js), [batch engine](batch.js) |
| Build | Codex split work into photo calibration, geometric nesting and diagram rendering. These meet through plain objects with millimetre units. Later commits added offcut recovery, local inventory, coordinates export and multi-sheet comparison. | [Geometry commit](https://github.com/shubhamxe7217-glitch/offcut-replay/commit/b713a00), [photo commit](https://github.com/shubhamxe7217-glitch/offcut-replay/commit/9395062), [diagram commit](https://github.com/shubhamxe7217-glitch/offcut-replay/commit/dccf0b1) |
| Test | Used known geometric answers for polygon containment, scale, cut clearance and saved-stock dimensions. A separate integer-grid oracle checks recovered rectangles across 50 small layouts. Browser tests exercise the public controls and downloaded files. | [Unit tests](tests/), [browser tests](qa/), [calibration fixture](assets/calibration-sample.png) |
| Review | Independent browser QA found a 140 px desktop gap and mobile clipping from conflicting SVG and container heights. Giving the host the intended height and letting the SVG fill it fixed both. Review also found a storage-denied case that could break planning. | [Workspace sizing](studio.css), [mobile size assertion](qa/smoke.cjs), [library failure tests](tests/library.test.cjs) |
| Document | Documented the two-minute demonstration, the formulas, coordinate origin, source structure and physical assumptions. A measured synthetic fixture makes the photo demo repeatable. | [User guide](README.md), [maintainer guide](AGENTS.md), screenshots below |
| Ship | Published the app with its own local CSS, font and image assets. The same runtime opens from an extracted release ZIP in Chrome, including the photo and library workflows. | [GitHub Pages app](https://shubhamxe7217-glitch.github.io/offcut-replay/), [versioned releases](https://github.com/shubhamxe7217-glitch/offcut-replay/releases), [release builder](scripts/release.cjs) |
| Automate | Pushes and pull requests trigger the unit suite, a Chromium workflow, archive generation and integrity checks. A manual workflow run is also available. The ZIP builder uses sorted filenames and fixed timestamps. | [Workflow definition](.github/workflows/release.yml), [GitHub Actions runs](https://github.com/shubhamxe7217-glitch/offcut-replay/actions/workflows/release.yml) |

## Models and capabilities used

| Work | Recorded model or tool | Why it was used |
| --- | --- | --- |
| Design, implementation, integration and review | Codex desktop session, `gpt-6.2-astra`, reasoning effort `ultra`. Delegated agents inherited the session configuration. | Polygon containment and part accounting span several modules. Parallel assignments let implementation and independent browser review proceed separately. The same session setting remained active for documentation and packaging. |
| Visual asset | Built-in ImageGen, via the ImageGen skill | Produced the workbench hero photograph. The image model revision was not exposed in the tool result. The generated image is decorative. The calibration fixture is separate and has known dimensions. |
| Verification and automation | Node's test runner, Playwright, Chrome/Chromium, Git and GitHub Actions | Deterministic checks reproduce results from the raw measurements. Runtime image analysis and packing execute locally and incur no model calls. |

The builder supplied the material-reuse problem, contest brief and feedback on the practical value of manual versus virtual planning. Codex implemented and tested the software. No workshop interviews, field measurements, time-saving study or actual purchase savings are claimed by this pack.

## Checks a judge can repeat

**Worked batch example.** The demo requests four 500 × 90 mm rails plus 23 shorter pieces from five measured plywood rectangles. With 2 mm kerf and rotation permitted in both runs, input order fits 24 parts and leaves three rails unplaced. Of 10 candidate stock orders, the selected one supplies all 27. It uses five sheets, compared with two in the input-order plan. Fitted area rises from 0.18755 to 0.32255 m². At the example rate of ₹850/m², the extra fitted material has an estimated replacement value of ₹114.75.

![Browser evidence of the 27-part workshop order, both allocations and the per-sheet diagram](evidence/batch-comparison.png)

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

The 32 unit tests pass locally. The browser suite runs both the hosted worker and the offline batch path, verifies the 27-part manifest and checks narrow-screen layouts. For an existing Chrome installation, set `BROWSER_PATH` to the browser executable before running the QA command. GitHub Actions installs the browser and its Linux dependencies. To reproduce screenshots, run `node qa/smoke.cjs --evidence` and `node qa/batch.cjs --evidence`.

![Planning workspace showing the shape, pieces, reusable remnant and estimated impact](evidence/planning-workspace.png)

![Measured L-shaped calibration sample with the known reference marked](evidence/calibrated-photo.png)

<details><summary>Visual asset provenance</summary>

Generated for this project with the built-in ImageGen tool and saved as [workbench.webp](assets/workbench.webp). The generation prompt follows.

> Create one wide landscape editorial product photograph for a sustainable materials cutting planner. On a dark desaturated forest green matte workbench, a clean graphic still life of a few thick birch plywood rectangular and L shaped offcuts with elegant thin laminated edges, a small stack of brown corrugated cardboard and a translucent moss green acrylic offcut, casually overlapping at artful angles. One small metal square ruler partly tucked beneath the scraps. Rich natural tan wood grain, paper fibers, hard directional afternoon light, tactile crisp shadows. Close three-quarter overhead shot, objects concentrated middle of frame, striking architectural shapes. Dark green background extends to edges. No people, no lettering, no additional graphic elements. Wide aspect 3:2.

</details>
