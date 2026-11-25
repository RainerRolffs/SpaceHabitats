# Website, playground and flight mode: implementation plan

Status: milestones 0 (2026-11-13), 1, 2, 3, 4 (2026-11-14), 5, 6 and 7 (2026-11-15) are built, on the branch
`playground`. Milestone 8 is open. Written 2026-11-12. Revised the same day: three
separate pages with a start page, a workbench layout for the playground, and flight
as an overlay. Revised 2026-11-13: the results page is shortened.

The website in `docs/` becomes three pages:

- A **start page** with a short overview that opens the papers, the published
  results, the playground, and the code on GitHub.
- The **results page**, a shortened version of today's `docs/index.html`. It presents
  the published results, stays a fixed reference, and points to the playground for
  detail such as the full list of default parameters.
- The **playground**, where a visitor opens a predefined model, changes any input
  parameter, sees results and plots update, looks at the habitat in 3D, and flies
  towards it like an approaching spaceship.

The Python model stays the single source of truth. It runs unchanged in the browser
through Pyodide. The 3D view and the flight mode are drawn with three.js from geometry
that the Python code exports.

## 1. Scope

In scope:

- A new start page `docs/index.html`, specified in 3.2.
- Today's page moves to `docs/results.html` and is shortened as specified in 3.3.
- A new page `docs/playground.html` in the workbench layout of 3.4.
- A site header shared by the three pages.
- A parameter form for all 73 inputs of `DefaultInput`, with the predefined input
  classes as presets.
- Live results for one habitat: result table, status flags, model warnings, gravity
  distribution.
- A size scan for the edited parameters with the six scaling charts of the results page.
- A three.js viewer with orbit navigation.
- A flight mode as a full-window overlay on the playground, specified in 3.5 and
  section 7: initial position and velocity, thrust control, view control, rotating
  habitat, instrument readouts.

Out of scope for this plan:

- Any change to the physics of the model, apart from the bug fixes in milestone 0.
- A server. Everything runs in the visitor's browser.
- Orbital mechanics. The habitat's own gravity is negligible and the Sun's gravity
  acts equally on ship and habitat over these distances.
- Multiplayer, saving flights, or sound.
- Merging results page and playground into one page. This was considered and
  rejected: the published results should stay recognisable as such.

## 2. Decisions

Settled in the earlier discussion:

| Topic | Decision | Reason |
|---|---|---|
| Where the model runs | Pyodide in a web worker | No second copy of 950 lines of physics, no server |
| 3D library | three.js | Free camera, field of view, depth range and frame rate that Plotly's 3D cannot give |
| 2D charts | Plotly, as on the results page | Already used, chart code can be shared |
| Geometry source | Exported from Python as neutral mesh data | Matplotlib sketch, viewer and flight mode all draw the same shapes |
| Site structure | Three separate pages: start page, results, playground | Published results stay a fixed reference, the playground is a tool, the start page routes between them |
| Results page | Shortened to the results and the key assumptions behind them. It points to the playground for the full parameter list and for any single model | Overview and papers are on the start page, and the playground shows parameters better than a static table |
| Playground layout | Workbench: parameter form on the left, 3D view and results pinned on the right | The effect of an edit is visible while editing |
| Predefined models | Opened through a model picker in the playground, and through links from the results page | One way in for all 29 predefined models |
| Flight mode | Full-window overlay opened from the 3D view | It needs the whole screen, the mouse and the keyboard |

Open, with the default this plan assumes. Each can be changed before its milestone starts.

| # | Question | Assumed default |
|---|---|---|
| D1 | Hosting | GitHub Pages serving the `docs/` folder |
| D2 | Libraries from CDN or copied into the repo | CDN with pinned versions first, vendoring as an optional last step |
| D3 | Does thrust follow the view direction | Yes, with a free-look key that turns the head without turning the ship |
| D4 | What happens on contact with the hull | Milestone 6 flies through. Milestone 7 adds a contact stop |
| D5 | Is friction optimisation exposed in the form | Yes, after the optimizer fix in milestone 0 |
| D6 | Can the playground live inside the Claude artifact | No. The artifact stays the read-only results page and links to the hosted site. Its security policy blocks the runtime downloads Pyodide needs |
| D7 | Where the start page opens the papers | Two links per paper: the published version at NSS or ResearchGate, and the PDF in the repository's `papers/` folder on GitHub. No copies in `docs/` |
| D8 | Picture on the start page | One of the existing sketch images at first. After milestone 3 it can become a slowly turning live habitat |
| D9 | Where the two model chains of today's page go, from sunlight to radiator and from radius to structure | To the start page, as the block "How the model works" below the destinations. Built as two figures with explanation instead of chains, see 3.2 |
| D10 | Which parameters count as key assumptions on the results page | The fourteen listed in 3.3. The list is short and easy to change |

Verified library versions on 2026-11-12:

| Library | Version | URL base |
|---|---|---|
| Pyodide | 314.0.7, Python 3.14.2 | `https://cdn.jsdelivr.net/pyodide/v314.0.7/full/` |
| three.js | 0.187.0 | `https://cdn.jsdelivr.net/npm/three@0.187.0/` |
| three-mesh-bvh, milestone 7 only | 0.9.18 | `https://cdn.jsdelivr.net/npm/three-mesh-bvh@0.9.18/` |
| Plotly | 3.1.0 | `https://cdnjs.cloudflare.com/ajax/libs/plotly.js/3.1.0/` |

Pyodide's first load is about 12 MB before compression: 9.6 MB WebAssembly and
2.6 MB standard library. numpy comes on top when the viewer opens. The browser
caches all of it afterwards.

## 3. Architecture

### 3.1 Site structure

```mermaid
flowchart TD
  Start[index.html: start page]
  Results[results.html: published results]
  Play[playground.html: workbench]
  Fly[Flight overlay]
  Papers[Papers: NSS, ResearchGate, PDFs on GitHub]
  Code[Code on GitHub]
  Start --> Papers
  Start --> Results
  Start --> Play
  Start --> Code
  Results -- Open in playground, preset in the URL --> Play
  Play -- Fly --> Fly
  Fly -- Close --> Play
```

All three pages carry the same header: the site name, which leads to the start page,
then Results, Playground, Papers and GitHub. Papers leads to the papers block of the
start page. The header is five links of plain HTML repeated in each page, with the
current page marked. The pages share `site.css`, so they look like one site.

### 3.2 Start page

Purpose: say in a few sentences what the model is, and send the visitor to one of
four places. It is the page GitHub Pages serves first.

Content, top to bottom:

1. **Title and overview.** "Energy flow and rotation in space habitats", the author,
   and three or four sentences: what a rotating habitat must do, what the model
   computes, and over which range of sizes. The text of today's hero can be reused.
2. **One picture.** A habitat sketch with a one-line legend of the colours. See D8.
3. **Four destinations**, as equal entries in one row that wraps on narrow screens.
   Each has a title, one sentence, and its links:

   | Destination | Sentence | Opens |
   |---|---|---|
   | Papers | The model and its results in three publications | For each of the three papers, the published version and the PDF on GitHub |
   | Results | Key assumptions, scaling over 14 orders of magnitude, seven shapes at three sizes | `results.html` |
   | Playground | Change any parameter, see the habitat in 3D, fly to it | `playground.html` |
   | Code | The Python model, with instructions to run it | The GitHub repository |

   The three papers are "A Physical Model of the Energy Flow in Space Habitats",
   "Rotation of Space Habitats" and "Spreading Life to Space Habitats", with the
   addresses already listed in `README.txt`.
4. **How the model works.** Two parts, each a figure with a short explanation and
   no parameter values: an energy flow diagram from sunlight to deep space, and for
   rotation a cross-section with floors, hoops and cables next to a chart of
   self-weight. They replace the two chains of the old page. See D9.
5. **Footer.** Author, date of the last build, a line on how the pages relate.

Rules:

- The page is static. It loads no Plotly, no `data.js`, no Pyodide, so it opens at once.
- The Playground entry is hidden until milestone 1 is finished.
- Links that leave the site say where they go.

### 3.3 Results page

Purpose: present the published results as a fixed reference. The page is today's
`docs/index.html` under the name `results.html`, cut to about half its length.
Everything that explains, lists every input, or invites trying things out moves to
the start page or the playground.

| Today | In the shortened page |
|---|---|
| Hero with overview, paper links and four fact tiles | A title and two sentences. Overview and paper links are on the start page |
| Model: energy chain and rotation chain | Removed. Moves to the start page, see D9 |
| Inputs: table of all 73 parameters, with a selector for the input sets | Replaced by "Key assumptions", described below |
| Size scan: six charts and the list of limits | Kept in full. The charts sit two abreast on wide screens, which halves the height of the section |
| Examples: six cards and the gravity chart | Kept |
| Shapes: sketch gallery, comparison table, two charts | Kept. Gallery and table merge: the sketches become the header row of the table |
| Proposal: own section with one card | Becomes a seventh card after the examples, labelled as the proposal |
| Reproduce: commands to rebuild and run | Removed. The commands move to the README, which the Code entry of the start page opens |
| "All results" dialog per habitat | Kept behind its button |

**Key assumptions.** One compact table replaces the parameter section:

- About fourteen defaults that set the scale of all results: `volumePerPerson`,
  `powerPerPerson`, `interiorMassPerPerson`, `hullSurfaceDensity`, `maxGravity`,
  `airPressure`, `stressPerDensity`, `constantFloorHeight`, `variableFloorHeight`,
  `solarDistance`, `electricFraction`, `electricEfficiency`, the habitat temperature
  range, and `coolantType`. `build.py` marks them with a `key` flag in `data.js`.
- Below it one line per input set, naming only what that set changes. The proposal
  changes twenty parameters and gets a count with a link instead of a list.
- A link "All 73 parameters with their defaults" opens the playground with the
  default model, where the form is the complete list.

**Links into the playground.** These are what lets the page be short:

| Where | Link | Opens |
|---|---|---|
| Key assumptions | All 73 parameters with their defaults | The playground with the default model |
| Each input set line | Parameters of this set | The playground with that model and the "changed only" switch on |
| Each example, shape and proposal card | Open in playground | The playground with that model |
| Size scan | Try other parameters | The playground on its Size scan tab |

Rules:

- No number on the page changes. What stays is computed and shown as today.
- The page still works alone, without the playground: every figure, table and
  dialog that remains needs only `data.js` and the sketch images.
- Until the playground exists, the full parameter table stays available as a
  collapsed block under the key assumptions. Milestone 1 replaces it with the link.
- The Claude artifact is published from this page. Its playground links point to
  the hosted site.

### 3.4 Playground workbench

One screen without page scrolling on a desktop. The two panes scroll on their own.

```
+----------------------------------------------------------------------------+
| Space Habitats      Results   Playground   Papers   GitHub                  |  site header
+----------------------------------------------------------------------------+
| M, Torus: 3 changes    [Open model] [Reset] [Copy link]        model ready  |  state bar
+-----------------------------+----------------------------------------------+
| [search parameters........] |                                              |
| [ ] changed only            |   3D view                             [Fly]  |
|                             |   orbit, zoom, view options                  |
| v Habitat                   |                                              |
|   population       [10000]  +----------------------------------------------+
|   volumePerPerson  [1600 ]  | Summary | Results | Gravity | Size scan      |
| v Geometry                  |                                              |
|   shapeType       [Torus v] |   key numbers, status flags, warnings        |
| > Structural Integrity      |                                              |
| > Energy Collection   ...   |                                              |
+-----------------------------+----------------------------------------------+
        form pane                          view and result pane
```

**State bar.** Names the model that is open and counts the parameters that differ
from it. "Reset" returns to the opened model. "Copy link" copies the URL of 5.5.
On the right it shows the model status: loading, computing, ready, or an error.

**Form pane**, about 380 px wide:

- The parameters in the groups of the source, each group collapsible. Habitat and
  Geometry start open.
- A search field that filters by name and description, and a "changed only" switch.
- Each changed field is marked, shows the value of the opened model, and can be
  reset on its own.
- Geometry parameters the chosen shape does not use are dimmed.
- Model errors appear at the top of the pane and at the field concerned.

**View and result pane**, the rest of the width:

- Upper part: the 3D view. Until milestone 3 it shows the sketch image of the opened
  model. Controls in its corner: view options, frame habitat, expand, and "Fly".
- Lower part: four tabs.

  | Tab | Content | From milestone |
  |---|---|---|
  | Summary | Eight key numbers, status flags, model warnings | 1 |
  | Results | All 80 quantities by group, with a filter | 1 |
  | Gravity | Ground gravity distribution | 1 |
  | Size scan | Run button, six scaling charts, limits | 4 |

- Either part can be expanded to the whole pane and restored. The divider between
  them can be dragged.

**Model picker.** "Open model" shows a dialog with all predefined models, grouped as
Default, Examples, Small, Medium, Large and Proposal. Each entry shows its sketch
image, label, shape and population, taken from `data.js`. Choosing one replaces the
current parameters. If there were edits, a notice offers to undo the replacement for
a few seconds, so no confirmation question is needed. The same models can be opened
from outside with a preset in the URL, which is how the results page links here.
The playground starts with the medium torus unless the URL says otherwise.

**Narrow screens**, below about 900 px: one column. The 3D view and the Summary stay
on screen, the form opens as a drawer from a "Parameters" button, and the tabs follow
below.

### 3.5 Flight overlay

- "Fly" in the 3D view opens an overlay that covers the whole window. A button in the
  overlay switches to true full screen.
- The overlay shows the same scene with the same renderer. The canvas moves into the
  overlay, so no second graphics context is created and nothing reloads.
- On top of the scene: the HUD of 7.6, a collapsible panel for the initial conditions
  of 7.5, and a key reference that can be hidden.
- The model is frozen during flight. Parameters cannot be changed while the overlay
  is open.
- Flight keys work only while the overlay is open, so they never interfere with
  typing in the form.
- Leaving: the Close button, or Esc twice. The first Esc releases the mouse. The
  workbench returns as it was, with the orbit camera where it was before.
- The initial conditions are part of the URL of 5.5, with a flag that opens the
  overlay directly. A link can therefore start in flight.

### 3.6 Playground runtime

```mermaid
flowchart LR
  subgraph Page[playground.html, main thread]
    Form[Parameter form and presets]
    Results[Result table, flags, charts]
    Viewer[three.js viewer]
    Flight[Flight mode: physics, controls, HUD]
  end
  subgraph Worker[Web worker]
    Py[Pyodide]
    Api[webapi.py]
    Model[Model modules, unchanged]
    Geo[geometry.py]
  end
  Form -- params --> Worker
  Api --> Model
  Api --> Geo
  Worker -- results, scan chunks --> Results
  Worker -- mesh parts as typed arrays --> Viewer
  Viewer --- Flight
```

Principles:

- The main thread never blocks. All Python runs in the worker.
- Requests carry an id. The page ignores every answer except the one to its latest request.
- Geometry travels as transferable `Float32Array` and `Uint32Array` buffers, never as JSON.
- The flight physics is a small pure JavaScript module with no dependency on three.js,
  so it can be tested with `node --test`.

## 4. Files

New and changed files. Generated files are marked.

```
SpaceHabitats/
  geometry.py              new   mesh generation, numpy only, no matplotlib
  webapi.py                new   compute(), scan_chunk(), geometry() for the worker and build.py
  sketch.py                edit  draws from geometry.py instead of building grids itself
  helpers.py               edit  bug fix, milestone 0
  optimizer.py             edit  bug fix, milestone 0
  test_geometry.py         new
  test_webapi.py           new
  docs/
    build.py               edit  imports QUANTITIES etc. from webapi.py, copies model into docs/py/
    index.html             new   start page, static
    results.html           move  today's index.html, shortened as in 3.3, shared header and stylesheet
    playground.html        new   workbench
    site.css               new   design tokens, site header and shared components, moved out of today's index.html
    data.js                gen   gains parameter types, form constraints and the key-assumption flag
    py/*.py                gen   copies of the model modules for the worker
    js/
      worker.js            new   loads Pyodide, answers requests
      model-client.js      new   promise wrapper around the worker, latest-wins logic
      workbench.js         new   panes, divider, tabs, state bar, narrow-screen drawer
      picker.js            new   model picker dialog
      form.js              new   builds the form from data.js, search, change marks, URL state
      results.js           new   result table, flags, warnings
      charts.js            new   Plotly charts, shared with results.html
      scan.js              new   the Size scan tab: sizes, live scan in pieces, comparison
      viewer.js            new   three.js scene, materials, orbit mode, scale bar
      flightcore.js        new   pure physics and frame conversions
      flight.js            new   flight overlay, input handling, camera, time warp
      hud.js               new   instrument readouts
      test/flightcore.test.js  new
      test/hud.test.js         new
      test/jitter-check.js     new   a check of the flight picture, run in the browser console
```

`docs/py/` is needed because GitHub Pages serves only `docs/` and cannot reach the
model files in the repository root. `build.py` copies them, so they are never edited by hand.

## 5. Interfaces

### 5.1 Parameter metadata in `data.js`

`parseParameters()` in `docs/build.py` already yields `name`, `group`, `expr`,
`comment`, `unit`, `value`. It gains:

| Field | Content |
|---|---|
| `type` | `number`, `enum` or `bool` |
| `default` | the raw value: a number, an enum member name, or a boolean |
| `choices` | for enums, the member names of `ShapeType`, `CoolantType`, `PlotHullGroundType` |
| `min`, `max` | from a hand-written constraints table in `build.py`, see below |
| `appliesTo` | for geometry parameters, the shape types that use them, taken from the source comments |

Of the 73 parameters, 68 are numbers, 3 are enums and 1 is a boolean. The last one,
`population`, is a list in `DefaultInput` and becomes a single number in the
playground, default 10,000.

The constraints table is the only hand-maintained metadata. It holds what the code
assumes but does not state: fractions lie in 0 to 1, densities and conductivities are
positive, `maxHabTemp` exceeds `minHabTemp`, and so on. A parameter missing from the
table gets `min: 0` and a build warning.

### 5.2 Python API, `webapi.py`

```python
make_input(params: dict) -> DefaultInput       # sets attributes, converts enum names
compute(params: dict) -> dict                  # one habitat
scan_chunk(params: dict, populations: list) -> dict   # several sizes, series only
geometry(params: dict, resolution: int, ground: str) -> list   # mesh parts
```

`compute` returns the structure `build.py` writes per run today, so page code is shared:

```
{ ok: true,
  results: {quantityKey: number|null, ...},     # the 80 QUANTITIES
  flags:   {coolingPossible: bool, ...},
  reports: [str, ...],
  gravity: {gravity: [...], groundFraction: [...], floorVolume: [...], hullArea: [...]},
  scene:   {rotationRate, rotationalRadius, coRotationalRadius, lightRadius,
            collectionRadius, emissionRadius, emissionLength, hullHalfHeight, boundingRadius} }
```

On an exception it returns `{ok: false, error: {type, message, parameterHint}}`.
`parameterHint` names the likely input for known cases such as "Dumbbell too asymmetric".

`QUANTITIES`, `getValue`, `flags`, `results`, `gravityDistribution` and `scanLimits`
move from `docs/build.py` into `webapi.py`. `build.py` imports them. This is a move,
not a rewrite.

### 5.3 Mesh part

`geometry()` returns a list of parts. One part:

| Field | Type | Meaning |
|---|---|---|
| `name` | str | `hull`, `hull_lit`, `hull_pv`, `floor_3`, `spiral`, `mirror`, `pv_ring`, `radiator_upper`, `axis`, `corot_limit`, ... |
| `kind` | str | `surface` or `line` |
| `positions` | float32, n by 3 | vertices in metres, habitat frame, z towards the Sun |
| `indices` | uint32, m by 3 | triangles. Absent for lines |
| `color` | [r, g, b] | the colours of the current sketch |
| `opacity` | float | 1, or the alpha the sketch uses |
| `corotating` | bool | false for the part of mirrors and PV beyond the co-rotation limit, and for helper lines |
| `helper` | bool | true for axis and co-rotation circle, which the viewer can hide |

Rules for the generator:

- A `resolution` argument replaces the fixed sample counts. `sketch.py` uses up to
  1000 by 1000 points per surface, which is a million vertices for one tube and more
  than ten million for flat floors. The viewer asks for 96 by default and 192 on demand.
- The current code masks cut-outs with NaN. `geometry.py` builds the triangle index
  itself and drops every triangle that has a masked vertex, so no NaN reaches the browser.
- Mirrors and the PV ring are split at `maxCollectionToCoRotRadius` times the
  co-rotational radius into a co-rotating and a stationary part, matching what
  `structure.py` assumes for their mass.
- Spiral floors need a radial sample count that follows the number of turns, at least
  24 points per turn, capped by a vertex budget.
- Target budget: at most 300,000 triangles for a whole habitat at default resolution.

### 5.4 Worker protocol

Requests: `{id, type, ...}` with `type` one of `init`, `compute`, `scan`, `geometry`.
Answers: `{id, ok, result}` or `{id, ok: false, error}`. Scans also send
`{id, progress, partial}` events.

A running Python call cannot be interrupted on GitHub Pages, because that needs
cross-origin isolation headers the host does not send. So the worker never runs long
calls. A scan of 100 sizes is cut into chunks of 10. Between chunks the worker checks
whether a newer request arrived and drops the old scan if so.

### 5.5 URL state

The page writes the preset name and every parameter that differs from it into the URL
hash, for example `#preset=M.3&population=50000&torusHabToRotRadius=0.15`. Opening
such a link restores the model. Flight initial conditions use the same mechanism:
`fly=1` opens the overlay, `flyStart` names a start of 7.5, and free initial conditions are
`flyStart=custom&flyFrame=inertial&flyPos=x,y,z&flyVel=vx,vy,vz`. With `flyFrame=rotating` the
numbers are cylindrical, see milestone 7. `flyAssist` names an assist that is on at the start.
Two view flags serve the links from the results page: `changed=1` turns on the
"changed only" switch of the form, and `tab=scan` opens the Size scan tab.

## 6. Milestones

Each milestone ends in something usable and has its own acceptance check.
Sizes are relative: S is about one working session, M two to three, L four or more.

### Milestone 0: fixes, shared code, site structure and start page. Size M

1. Fix `CoolingHelper` in `helpers.py`. The branch for `maxHabTemp - minHabTemp >= tempDiffFlow`
   reads `inp.incomingTemp`, which does not exist. Verified: setting `tempDiffFlow = 10`
   raises `AttributeError`. It should read `self.incomingTemp`. A playground user would
   hit this at once.
2. Fix `optimizer.getOptimizedResult`. The zero-cooling path calls `Habitat(power, 0, 0, 0)`
   without `inp`. I could not reach that path with the default inputs, but it fails if reached.
3. Make `label` an instance attribute in `DefaultInput.__init__`. As a class attribute
   it is shared by all input classes, which mixes labels when several run in one process.
4. Add `webapi.py` by moving the export helpers out of `docs/build.py`. Add `make_input`
   and `compute`.
5. Add `test_webapi.py`: for every preset run, `compute` must equal the values of the
   normal path through `main.computeSizes`. Invalid inputs must return an error
   object, never raise.
6. Rename `docs/index.html` to `docs/results.html`. Move its CSS into `docs/site.css`
   and its chart helpers into `docs/js/charts.js`.
7. Shorten the results page as specified in 3.3: short title block, key assumptions
   in place of the parameter section, size scan charts two abreast, shapes gallery
   merged into the table, proposal as a seventh card, model chains and reproduce
   section removed. `build.py` adds the `key` flag. The full parameter table stays
   as a collapsed block for now.
8. Add the shared site header of 3.1 to the results page. Its own section links,
   now Assumptions, Size scan, Examples and Shapes, move into a second row below it.
9. Build the start page `docs/index.html` as specified in 3.2, with the model chains
   taken over from today's page and the Playground entry hidden for now.
10. Move the reproduce commands from the results page into the README, with the new
    file names.

Noticed in passing, not required here: in `main.py` the messages for `--power` and
`--volume` multiply a formatted string by a float and raise `TypeError`.

Acceptance: all existing tests and the two new test files pass. `python docs/build.py`
produces a `data.js` with the same numbers as today. Every number and chart that
remains on the results page equals today's, and the page is about half as long.
The start page opens the three papers, the results page and the repository, and the
results page leads back to it. The site can go live in this state.

### Milestone 1: model in the browser and workbench. Size M to L

1. `build.py` copies the eleven model modules plus `predefinedInputs.py`, `input.py`
   and `webapi.py` into `docs/py/` and writes a manifest with their names.
2. `worker.js`: load Pyodide, fetch the files of the manifest into its file system,
   import `webapi`, answer `compute`. numpy is not loaded yet.
3. `model-client.js`: `compute(params)` returns a promise, with request ids and latest-wins.
4. `playground.html` in the workbench layout of 3.4, built by `workbench.js`: site
   header, state bar, form pane, and the view and result pane. The upper part shows
   the sketch image of the opened model until the viewer exists. While Pyodide
   starts, the results of the opened model from `data.js` are shown, so the page is
   never empty.
5. `form.js`: one control per parameter from the metadata, grouped as in the source.
   Number fields accept `1e6` notation. Geometry parameters that the chosen shape
   does not use are dimmed. Each changed field shows its preset value and a reset button.
6. `picker.js`: the model picker of 3.4 with Default, the six Examples, seven shapes
   each for S, M and L, and Proposal. Opening one applies the overrides `data.js`
   already stores per run. Replacing edits can be undone.
7. `results.js`: the tabs Summary, Results and Gravity of 3.4, with the status pills
   and warnings of the results page. Changed inputs recompute after a 150 ms pause.
8. Errors from the model appear next to the form, name the parameter if known, and
   leave the last valid results on screen, marked as stale.
9. URL state as in 5.5, including the `changed` flag, and the state bar with change
   count, Reset and Copy link.
10. The narrow-screen layout of 3.4.
11. Show the Playground entry on the start page and in the site header.
12. On the results page, replace the collapsed full parameter table by the link
    "All 73 parameters with their defaults", and add the links per input set, as in 3.3.

Acceptance: at a window of 1280 by 720 px the form, the picture and the Summary are
visible together without scrolling the page. At 400 px width the page works in one
column. Every preset reproduces the numbers on the results page to the displayed
precision. A parameter change updates the results in under 100 ms after Pyodide has
loaded. Measure and record the actual Pyodide start time and per-habitat time here,
because the scan design in milestone 4 depends on them. Natively one habitat takes
0.2 to 0.8 ms.

Built on 2026-11-14. Measured in the browser pane of the Claude desktop app (Chromium) on
the development machine, with the files already in the browser cache:

| What | Measured |
|---|---|
| Pyodide and model start, from worker creation to ready | 1.4 to 2.7 s |
| One habitat, the 29 predefined models | median 2.6 ms, slowest 13 ms |
| One habitat of 2.5e13 people, the largest of the default scan | 123 ms |
| Worker round trip on top of the model time | about 0.2 ms |
| Edit to new results on screen | the 150 ms pause plus the model time |

The first start without cache was not measured. A scan of 100 sizes should take well
under 2 s; only the largest sizes are slow, because they have the most floors.

How the build differs from the text above:

- The worker is a module worker and imports `pyodide.mjs`. Loading `pyodide.js` with
  `importScripts` failed in a test.
- The layout of the workbench is in its own stylesheet `docs/playground.css`.
- `data.js` holds the default habitat for 10,000 people as `default`, without a sketch,
  and per run the raw parameter values as `values`, next to the formatted `overrides`.
- `webapi.compute` refuses three combinations of inputs before the model runs: floor
  heights that add up to zero or a negative variable part (the model would never
  finish), `maxHabTemp` not above `minHabTemp`, and window reflectivity plus
  absorptivity of 1 or more. If the model still does not answer within 20 s, the page
  replaces the worker.
- The test that `docs/py/` equals the model (milestone 8, item 3) is already in
  `test_webapi.py`, and "Open in playground" (milestone 8, item 1) is on every card and
  in the shape table of the results page.
- The acceptance asks for results within 100 ms of a change, item 7 for a pause of
  150 ms before computing. The pause is kept.

### Milestone 2: geometry export. Size M

1. `geometry.py`: a `Geometry` class with the constructor arguments of today's `Sketch`.
   One generator per part, ported from the `draw_*` methods: cylinder, tube, oblate,
   torus and dumbbell hulls, the three hull colour regions, flat floors, spiral floors,
   mirror paraboloid, the special mirror of the half tube shape, PV ring, radiator
   planes, axis, co-rotation circle. The mask functions `mask_inside_hull` and
   `mask_outside_cross_section`, `minZ` and `tubeX` move here unchanged.
2. Apply the rules of 5.3: resolution argument, triangle index without NaN, split at
   the co-rotation limit.
3. `sketch.py` keeps its public interface. `show_habitat` asks `geometry.py` for the
   parts at high resolution and draws each with `plot_surface` or `plot`. The saved
   PDF figures must look the same as before.
4. `webapi.geometry()` converts parts to flat typed arrays.
5. `test_geometry.py`: for all seven shapes and all three ground modes, every part has
   finite positions, valid indices, a bounding box that matches the shape's radii, and
   the whole scene stays under the triangle budget. The existing `test_sketch.py` must
   still pass.

Acceptance: `python main.py --input Examples` shows the same sketches as before the
refactor. Compare against the images in `docs/sketches/`.

Built on 2026-11-14. How it was checked:

- Every `plot_surface` and `plot` call of the sketch was recorded before and after the
  refactor, for the 7 shapes in all 3 ground modes with mock sizes and for the 29
  predefined models: 57 cases, 604 calls. Arrays, colours, axis limits and labels are
  identical.
- `docs/build.py` rendered all 28 sketch images again through the new code. The files
  did not change by a single byte.
- At resolution 96 the predefined models need at most 33,000 triangles with the hull,
  131,000 with flat floors and 244,000 with the spiral. The slowest scene tried, 2.5e13
  people with flat floors, takes 0.9 s in native Python.

How the build differs from the text above and from 5.3:

- `webapi.geometry` returns `{ok, parts, triangles}` or an error object, like
  `compute`, instead of a bare list. It never raises.
- A part has two more fields: `group` (hull, floors, mirror, pv, radiator, cable,
  helper), which is what a viewer shows or hides together, and `dashed` for lines.
- Hull pieces have their own names: `hull_rim`, `hull_bottom`, `hull_top`,
  `hull_tube`, `hull_sphere` and so on, each with `_lit` and `_pv` for the two other
  colours. All flat floors come as the one part `floors`, because a large habitat has
  hundreds of them.
- The three hull colours share every surface cell by cell, so no gaps open between
  them. Dropping every triangle with a masked vertex, as 5.3 says, left a gap one cell
  wide at this resolution. That rule still applies where a surface is cut by the hull.
- Flat floors, and the rounded ends of a tube, are not a masked full circle at viewer
  resolution: on thin shapes they vanished. Each floor is sampled only where it lies
  inside the hull, exactly as wide as the hull there, with two triangles per segment.
  If thousands of floors exceed the budget, floors are left out, never the outermost.
- The split of mirrors and photovoltaics at the co-rotation limit puts a grid line at
  that radius, so its edge is exact. For the half tube shape it follows the cells.
- `geometry.py` is not yet copied into `docs/py/`. That is item 1 of milestone 3.

### Milestone 3: three.js viewer. Size M

1. `build.py` also copies `geometry.py` into `docs/py/`. The worker loads numpy and
   answers `geometry`. Buffers are transferred, not copied.
2. `viewer.js`: scene, renderer with logarithmic depth buffer, one `BufferGeometry`
   per part with computed normals. All co-rotating parts sit in one group so they can
   spin together later.
3. Light: one directional light from +z as the Sun, weak ambient light, a small
   headlight on the camera so the night side is not black.
4. Orbit mode with three.js `OrbitControls`. The z axis points up on screen. A "frame
   habitat" button and automatic framing after each recompute, using `scene.boundingRadius`.
5. View options: hull, flat floors or spiral floors, mapped to `plotHullGround`.
   Toggles for mirrors, PV, radiator and helper lines. A scale bar in metres.
6. Geometry is recomputed only when a parameter that affects it changes. The viewer
   keeps the old mesh visible until the new one arrives.
7. The viewer replaces the sketch image in the upper part of the view and result
   pane, with the corner controls of 3.4. It resizes with the divider and the
   expand button.

Acceptance: all 29 predefined models render, and the 28 that have a stored sketch
match it in shape and colour. Orbiting holds 60 frames per second on integrated graphics at
default resolution.

Built on 2026-11-14. How it was checked:

- All 29 predefined models were opened in the playground and their 3D picture was put
  beside the stored sketch, seen from the direction of the sketch. Shapes and colours
  agree. With the hull they need at most 36,500 triangles and at most 66 ms for the
  meshes in the browser.
- Flat floors and spiral floors were looked at for the seven medium shapes, the sphere
  and the large tube: 13,000 to 236,000 triangles, 25 to 165 ms.
- One frame takes 2.5 to 6.6 ms at 1125 by 791 pixels on Intel Iris Xe graphics, also
  for the largest scene. That is well inside the 16.7 ms of 60 frames per second.
- Through the page itself: the view select and the form field `plotHullGround` follow
  each other, the toggles hide their parts, a parameter that changes no shape asks for
  no new meshes, an input without solution keeps the picture with a note, dragging
  turns the view. At 375 px width the view and its tools fit.
- Not checked: Firefox and Safari, a touch screen, a browser without WebGL, and the
  first load with an empty cache. With a warm cache the first picture came 2 s after
  the first results, and those took 4 to 5 s on the day of the test (1.4 to 2.7 s at
  milestone 1, with the same code for that part).

How the build differs from the text above:

- `webapi.compute` returns `scene.geometryKey`, a hash of everything `geometry.py`
  reads. The page asks for new meshes when the key of the latest results differs from
  that of the picture, instead of keeping a list of parameters that affect the
  geometry. A test checks that the key covers every shape attribute the geometry uses.
- The view option is the parameter `plotHullGround` itself: the select in the view sets
  the form field and the other way round. So it is part of the link and counts as a change.
- The camera is not framed anew after every recompute. It keeps its place relative to
  the size of the habitat, so a zoom on a detail survives a parameter change. A model
  opened from the picker or a link starts from the direction of the sketches, and
  "Frame habitat" fits what is visible. Framing uses the bounding spheres of the meshes,
  not `scene.boundingRadius`, so it also fits when mirrors or radiator are hidden.
- The background is dark in both themes, because the yellow mirrors are hard to see on
  white. The cable of a dumbbell, black in the sketch, is drawn light grey for that reason.
- The picture is drawn on demand, not in a loop. `window.SH_VIEWER` gives the viewer to
  the browser console.
- There is a "Fine mesh" switch for resolution 192. View options other than
  `plotHullGround` are kept in the browser, not in the link.
- If three.js cannot load or the browser has no WebGL, the sketch of the opened model
  stays, with a note. numpy is loaded after the model is ready, so the first results do
  not wait for it. The watchdog of milestone 1 does not cover that download.
- `geometry.py` changed where the 3D view showed faults. None of this touches the
  sketch, whose images are still the same byte for byte:
  - The surface of a tube lies exactly on the hull, where rounding decides whether the
    mask calls a point inside. The sketch therefore has fine stripes of missing surface
    along every tube. With a resolution the points are tested a tiny bit inside, which
    closes the tube and its rounded ends. The stripes of the sketch are left as they are.
  - All flat floors are computed in one pass and come as one part from `geometry.py`
    itself (`Geometry.strips`). Floor by floor took up to 2.6 s in the browser, now 36
    to 81 ms. The floors are the same as before, except the outermost floor of a tube,
    which lies on the rounded end and had the same rounding fault.
  - The rounded ends of a tube have at least a quarter of the resolution as segments.
- Known limits: where a surface is cut by a mask (the hole of the mirrors under the
  hull, the colour borders on a sphere), the edge follows the grid cells and looks
  stepped. "Fine mesh" halves the steps. See-through parts are not sorted by depth
  among each other.

### Milestone 4: live size scan. Size S to M

1. `webapi.scan_chunk` and the chunked `scan` request of 5.4.
2. The "Size scan" tab of the workbench, with a run button, range and number of sizes, default 100 sizes over
   the default range. Charts fill in as chunks arrive.
3. The six charts of the results page, drawn by the shared `charts.js`, with the same
   series groups and size-axis switch. In the tab they stack in one column. With the
   tab expanded they sit two abreast.
4. A marker on every chart at the size of the current single habitat.
5. The list of limits from `scanLimits`, as on the results page.
6. Optional comparison: keep the previous scan as faint lines to see what a
   parameter change did.
7. The `tab=scan` flag of 5.5, and the link "Try other parameters" in the size scan
   section of the results page.

Acceptance: with default parameters the scan charts match the results page. Changing a
parameter during a scan restarts it within one chunk.

Built on 2026-11-14. How it was checked:

- The scan was run in the browser for the 500 sizes of the results page. All 40,000
  values agree with the stored ones within 0.08 %, which is the rounding of the stored
  populations to five digits, and the eleven limits are the same.
- A test computes scans in pieces of different lengths and at once: series, flags and
  limits are identical. `docs/build.py` now takes its series from the same function, and
  `data.js` did not change apart from the model hash.
- A newer scan ended the running one after 32 ms, a cancel after 12 ms, and a single
  habitat asked for during a scan was answered after 28 ms.
- The default scan of 100 sizes takes 0.5 to 1.9 s in the browser, 500 sizes about 11 s.
- Through the page: the scan starts with the tab, also from the link of the results
  page. `population` only moves the marker, any other parameter starts the scan again,
  leaving the tab cancels it. Comparison lines, range form, size axis and both layouts
  (one column, two abreast when expanded) work.
- At 375 px width the tab fits without sideways scrolling.
- Not checked: Firefox and Safari.

How the build differs from the text above and from 5.2 and 5.4:

- The scan is live, as the milestone is named: it runs when the tab is opened and again
  whenever a parameter changes while the tab is shown. "Run scan" applies other sizes.
- `webapi.Scan` holds a scan between its pieces: `Scan(params, populations)`, `info()`,
  `step(count)`. Each piece carries the limits of all sizes so far, so `scanLimits` is
  used unchanged. `scan_chunk(params, populations)` is the whole scan in one piece.
  All pieces use the hull power of the first size, as `main.computeSizes` does, so the
  pieces are exactly the scan computed at once.
- Pieces are sized by time, not by a count of 10: the first has 10 sizes, later ones as
  many as take about 150 ms, at most 50. The largest habitats take a hundred times
  longer than the smallest, and ten of them took 1.2 s.
- The page draws the pieces that arrive while it is drawing together, because drawing
  six charts takes longer than computing a piece.
- The comparison of item 6 is a button, "Keep for comparison", not the previous scan:
  with a live scan the previous one would be that of the last keystroke.
- The sizes of the scan are not part of the link.
- `charts.js` gained what the tab needs, with no change for the results page: a marker
  line, faint reference curves, a fixed size axis, and the list of limits
  (`SH.limitItems`), which the results page now uses too.
- Found on the way, a fault of milestone 1: "Expand" on the result part left it 32 px
  high. Fixed in `playground.css`.

### Milestone 5: flight core. Size S

`flightcore.js`, pure functions, tested with `node --test`. Specification in section 7.

1. State, integrator, thrust in the ship frame.
2. Conversions between the inertial and the co-rotating frame.
3. Derived readouts: range, range rate, speed, closest approach if coasting, time to
   closest approach.
4. Default initial conditions from scene size.

Acceptance: tests for coasting in a straight line, constant-thrust motion against the
closed-form solution, frame conversion round trips, and energy consistency at time
warp 1 and 1000.

Built on 2026-11-15. How it was checked:

- `node --test "docs/js/test/*.test.js"` runs 20 tests, all pass, with Node 24. They cover
  the four cases of the acceptance and also: thrust and turning in the ship frame, a
  point of the hull at rest in the co-rotating frame, the readouts, the named starts,
  the default throttle stopping the default approach in 20 s, scenes from 15 m to
  40,000 km, and the automatic drop of the warp.
- Energy: a ship thrusts for 600 s and turns every 100 s, once at warp 1 and once at
  warp 1000. In both flights the gain of kinetic energy equals the work of the thrust,
  and position and velocity at the end agree, each to nine digits. Coasting keeps the
  kinetic energy exactly.
- Not checked: the module in a browser. No page loads it before milestone 6.

How the build differs from the text above and from section 7:

- The test command needs a file pattern. Node 24 no longer takes a directory after `--test`.
- "Parked at the hub" needs to know where the hull ends on the axis. `webapi.scene`
  gained `hullHalfHeight` for it, so the model hash changed. The start lies a tenth of
  the rotational radius beyond the hull, on the side of the Sun. For a torus the axis
  does not cross the hull, and the ship is then just above the plane of the ring's top.
- Vectors are arrays `[x, y, z]`, quaternions `[x, y, z, w]` as in three.js. The body
  frame of the ship is that of a three.js camera: -z forward, +x right, +y up. Every
  function returns new values and changes none of its arguments.
- The velocity in the co-rotating frame is given in the axes of that frame, so it is
  rotated by the hull angle after omega cross r is taken off.
- The nine throttle levels are the default times 0.01, 0.03, 0.1, 0.3, 1, 3, 10, 30 and
  100. The default is key 5 and exactly the approach speed divided by 20 s, not rounded.
- Warp drop, where 7.4 leaves room: "within one bounding radius" is taken as closer to
  the centre than the bounding radius. The closest approach counts only while the ship
  comes nearer, and however far the pass is. `warpAllowed` answers for any warp, so the
  overlay can also refuse to raise it.
- While coasting, the step is cut exactly where the warp has to drop, and the rest of
  the picture runs at warp 1. With thrust the warp is checked after every sub-step of
  0.1 s. Without such a check the sub-steps would be idle, because constant thrust is
  exact over any step.
- `closestApproach` in the readouts is empty while a thruster fires. For a ship that
  flies away or stands still it is the present range, at time zero.
- Pause is left to the overlay: it does not call `advance`.

### Milestone 6: flight overlay. Size L

1. The overlay of 3.5: "Fly" in the viewer opens it, the canvas moves into it, the
   camera is placed at the initial state, and closing restores the workbench.
2. An initial-conditions panel inside the overlay: position and velocity as three
   numbers each, a choice of inertial or co-rotating frame, and the named starts of
   section 7.5. Changing them restarts the flight.
3. `flight.js`: keyboard and mouse input, pointer lock for looking around, throttle,
   time warp, pause, reset to initial state.
4. Camera from ship position and orientation. Floating origin: the ship stays at the
   render origin and the scene moves, so large coordinates do not jitter.
5. The co-rotating group spins at the model's `rotationRate`. A toggle freezes it.
6. Make rotation visible. Axisymmetric shapes look the same at every angle, so the
   hull gets a coarse panel-line overlay and the mirror radial seams.
7. Star background from a fixed random seed and a Sun disc of the right angular size
   for `solarDistance`.
8. `hud.js`: readouts and markers of section 7.6.
9. An on-screen key reference, and on-screen controls for touch devices.
10. Flight keys are bound only while the overlay is open. Initial conditions and the
    open-in-flight flag are added to the URL state.

Acceptance: opening and closing the overlay leaves parameters, results and orbit
camera unchanged. Starting from the default approach, one can fly to the habitat, stop
relative to its centre, match the rotation of the rim, and read off range and speeds
throughout. No visible jitter or depth flicker from 10 bounding radii down to 1 m
from the hull, for the 1-person proposal and for the XL cylinder.

Built on 2026-11-15. How it was checked, in the browser pane of the Claude desktop app
(Chromium) on the development machine:

- Opening and closing: the orbit picture after closing is the same as before, pixel
  for pixel, and so are the results and the parameters. The link gains `fly=1` while
  the overlay is open and keeps the initial conditions afterwards.
- A link with `fly=1` opens the page in flight, also with a named start and with free
  initial conditions.
- Flying: the default throttle, held against the default approach, took the speed from
  70.8 to 3.5 m/s in 19 s, as computed. "Riding the rim" starts at 60.4 m/s and at zero
  against the hull. Time warp ran at 1000 until 10 real seconds before the closest
  approach and then fell to 1.
- Keys through real key presses: digits, Space, Backspace, Esc. Through events made in
  the page: thrust keys, arrow keys, roll, Alt, comma and period, the wheel, dragging,
  the touch buttons. Typing in the fields of the initial conditions fires no thruster.
- Jitter, with `docs/js/test/jitter-check.js`: one metre from the hull the ship moves
  sideways in steps of a millimetre, and the place of a panel line is found in every
  picture. It stays within 0.09 pixels of an even motion for the proposal (hull 102 m
  from the axis), 0.07 pixels for the XL cylinder (3.4 km) and 0.40 pixels for the XL
  cylinder with 2.5e13 people (hull 214 km from the axis, mirrors out to 8 million km).
  Single precision alone would give steps of 11 pixels there.
- Speed: a picture every 16.7 ms, which is the 60 per second of the screen, for the
  medium torus at 551 by 787 pixels.
- Layout at 1280 by 720, at 570 px width and on the phone size of 375 by 812 with the
  touch controls.
- `node --test "docs/js/test/*.test.js"` runs 25 tests, 5 of them for the numbers and
  markers of the HUD.
- Not checked: steering with a locked mouse and the Esc that releases it, because the
  test tool cannot lock the pointer. Full screen. Firefox, Safari and a real touch
  screen. Depth flicker was looked for in pictures from 6 and 30 bounding radii, not
  measured. The flight of the acceptance, to the rim and matching its rotation, was not
  flown by hand.

How the build differs from the text above, from 3.5 and from section 7:

- Floating origin: the camera stays at the origin and every material subtracts the place
  of the eye from the vertices in its shader, in two steps, the eye rounded to single
  precision and the rest. The scene itself is not moved, as item 4 says, because the
  graphics card would then still add large numbers of opposite sign. Vertices are single
  precision anyway, so this is exact near the ship.
- Panel lines are drawn in the shader from the place on the part, not as meshes: 24 lines
  around the hull with rings of the same spacing, 12 radial seams on mirrors and on the
  ring of photovoltaics. They show only in flight, so the orbit view still matches the
  sketches.
- The mouse turns the ship while it is locked. Without a lock, dragging turns it, and
  then the picture follows the pointer. This is also how a touch screen looks around.
  The arrow keys turn the ship as well.
- Free look ends when Alt is released: the view returns to the direction of the ship.
- "Rotation" off freezes the hull where it is. The speed in the hull frame is then not shown.
- Comma, period and Space are found by their character, the other keys by their place
  on the keyboard, so W, A, S, D stay together on every layout.
- Changing the frame of the initial conditions rewrites position and velocity in the
  other frame. The start stays the same and the flight restarts.
- The HUD writes times as seconds, minutes, hours and days, not with unit prefixes.
  Lengths below a micrometre and speeds below a micrometre per second are written as zero.
- The near clip distance is a hundredth of the distance to the bounding sphere. Inside
  the sphere it is 10 cm, or a thousandth of the rotational radius if that is less. The
  far one is four times the sum of range and bounding radius. Stars and Sun lie on a
  sphere at half the far distance around the ship.
- The Sun has a faint glow five times its width, because its disc is only a few pixels
  wide at 1 AU.
- While the overlay is open the rest of the page is inert and does not scroll, and new
  meshes are not taken over. `window.SH_FLIGHT` gives the flight to the browser console.
- The initial-conditions panel has "Copy link" for the link that opens in flight.
- Found on the way: the "Parked at the hub" and "Riding the rim" starts of milestone 5
  work as specified, but a ship that rides the rim leaves it at once, because nothing
  holds it on the circle. Holding position is an assist of milestone 7.
- Known limits: the ship flies through everything (D4). On a hull whose facets are tens
  of kilometres wide, the hull is flat between two mesh lines, so the drawn hull lies
  up to a hundred metres inside the true one there.

### Milestone 7: flight polish. Size M, optional parts

1. Distance to the nearest surface with three-mesh-bvh, shown in the HUD.
2. Contact: within a small margin of a surface the ship takes on the local surface
   velocity and the HUD reports contact. No damage model.
3. Assist functions, each a toggle: cancel velocity relative to the centre, cancel
   rotation-frame velocity, hold position in the co-rotating frame.
4. Interior flight: with floors shown and the hull hidden or transparent, fly inside.
   The HUD shows the local centrifugal gravity at the ship's radius.
5. Shadows of the habitat on mirrors and radiator. Dropped on 2026-11-15, not built.
6. A short guided approach as an optional overlay: three steps with target values.

Asked for with this milestone, on 2026-11-15:

- The speed next to the markers of the heading and of its opposite.
- The position of the ship in the HUD.
- "Riding the rim" has to ride along. Before, the ship flew off along the tangent.
- The rotating frame in cylindrical coordinates.

Built on 2026-11-15, items 1 to 4 and 6 and the four points above. What there is:

- Nearest surface: the viewer builds a search tree over the triangles of every surface
  with three-mesh-bvh, which is loaded when the first flight starts. The HUD shows the
  distance and what the surface is. Hidden parts do not count.
- Contact: within the margin of a surface (a thousandth of the rotational radius,
  between 0.2 and 1 m) the ship holds on. It takes on the velocity of the surface and
  is turned with the hull, attitude included, until the pilot thrusts away from it. A
  ship that would fly through a surface within one picture is stopped half a margin
  before it. This is the contact stop of D4.
- Assists, one at a time, on X, C and V and as buttons:
  - Brake (X) thrusts against the velocity relative to the centre.
  - Match (C) thrusts against the velocity relative to the hull, and then rides along.
  - Hold (V) does the same, and while the pilot thrusts it cancels centrifugal and
    Coriolis force, so the ship flies in the hull frame as if the habitat stood still.
- Inside: the overlay has the choice of hull, flat floors or spiral floors, which is
  the parameter `plotHullGround`. The start "Inside, standing on a floor" puts the ship
  1.7 m above a floor, riding along, looking along the rotation with the axis overhead.
  The floors carry a grid of about 10 m. The HUD shows the spin gravity at the ship's
  distance from the axis.
- Guide: a panel with three steps, each with targets and the present values: stop near
  the habitat, go to the rim, ride along with the rim.
- HUD: the speed stands at both heading markers. A block "Position" gives radius from
  the axis, height, and the angle in the hull frame. "Thrust" gives what the thrusters
  deliver in g, by hand or for an assist.
- Rotating frame: initial conditions are radius, angle in degrees and height, and the
  velocity against the hull as radial, tangential and axial part. "Riding the rim" has
  the assist Hold switched on, and every start can name an assist.

How it was checked, in the browser pane of the Claude desktop app:

- `node --test "docs/js/test/*.test.js"` runs 35 tests. New ones cover the assists,
  contact, cylindrical coordinates, the starts in both frames and the guide. Ten minutes
  of riding the rim at 60 pictures per second keep radius, angle and height to ten
  digits, and so does a hold far out at time warp 1000.
- Riding the rim, medium torus: radius 310.3113 m, angle 0 and height 0 stayed as they
  were, with 1.2 g of thrust. Thrust towards the hull flew straight in the hull frame
  into contact, thrust away released it, and Hold stopped the ship 3.6 m off the hull.
- Brake stopped the default approach exactly, after 20 s.
- Match, from rest 330 m from the axis: the radius stayed 330 m while the ship was spun
  up, and the thrust ended at 1.29 g.
- The guide went through its three steps: the first two with the ship put in place by
  hand of the test, the third with Match.
- Hull to flat floors and to spiral floors inside a flight: the picture changed, the
  flight went on, and the workbench showed the choice after closing.
- The start inside, medium torus and XL cylinder with flat floors: 1.70 m above a
  floor. Thrust down gave contact with the floor, thrust along it did not release the
  ship, thrust up did.
- Initial conditions: the fields of the rotating frame, the change of frame, an assist
  at the start, and all of it in the link.
- Opening and closing still leave the orbit picture the same pixel for pixel. The
  jitter check gives 0.06 pixels for the medium torus.
- Speed: 16.7 ms per picture in the median inside the XL cylinder with flat floors
  (54,000 triangles), 33 ms for the slowest twentieth.
- Layout by the places of the panels at 1100 by 620 and at 375 by 812 with touch
  controls. At 1000 by 380, too low for both panels on the left, they stand one below
  the other and scroll.
- Not checked: a locked mouse, full screen, Firefox, Safari, a real touch screen, as
  for milestone 6. Contact on mirrors, photovoltaics and radiator. The assists and the
  guide were driven by key events and by setting the state, not flown by hand.

How the build differs from the text above and from section 7:

- Assists use the throttle of the pilot for braking. What it takes to ride along,
  the centripetal acceleration, is delivered in full on top of it, however large. The
  HUD marks it above 3 g.
- Match and Hold brake in cylindrical coordinates: the speed around the axis is taken
  away while the distance from the axis stays. A straight brake in the hull frame, the
  first version, carried a ship from 330 m to 670 m from the axis.
- Match and Hold differ only while the pilot thrusts: with Match the ship then flies
  freely, with Hold in the hull frame. Neither returns to a fixed point. "Hold position"
  of item 3 is therefore the place where the ship comes to rest, not the place where
  the assist was switched on.
- A ship that rides along is integrated in the turning frame, exactly, so it does not
  drift. Its attitude turns with it.
- With an assist on, time warp is limited only by the bounding radius. The rule of the
  closest approach assumes a ship that coasts.
- Contact holds the ship on both sides of a surface and on every kind of surface. It
  does not let go by itself, so a ship on the outside of the rim stays there.
- The hull cannot be shown transparent over the floors, because the model draws one or
  the other. Inside, the hull is hidden.
- The choice of hull or floors is the one parameter that can change during a flight.
- On a torus or tube the outermost floor is a line. The start inside therefore begins
  0.3 half heights of the hull inside the rim, at most a twentieth of the rotational
  radius, and is let down to the first surface outward from there.
- The guide checks its targets at the moment. A step is done when all are met at once.
- The near clip distance is 0.3 times the distance to the nearest surface.
- Without three-mesh-bvh, for example offline, the flight works as in milestone 6:
  no distance to a surface and no contact.

Revised on 2026-11-15, after the milestone, as asked:

- State panel: position and velocity of the ship are always shown in the column on the
  left, in place of the block "Position", and can be edited. A toggle switches between
  Cartesian (x, y, z, not rotating) and cylindrical coordinates in the hull frame
  (radius, angle, height, velocity against the hull). The initial conditions use the
  same toggle instead of the drop-down. An edited field puts the ship there; the other
  fields are taken as they are at that moment.
- The guide is gone. In its place the assist Dock (V): it flies up or down to a height
  above the habitat, over to the axis and down the axis to where the hull meets it, and
  stops half a contact margin before it, so that contact holds the ship there. Without a
  hull on the axis (a torus) it flies to the centre. The hub is found by a ray along the
  axis against hull and floors.
  Revised 2026-11-22: the radiator is a plate that holds the axis from the hull out to
  its end on both sides, so the hub cannot be reached along the axis. With a radiator the
  ship docks at its end on the axis, and goes over to the axis above it.
- Match and Hold were one assist apart from manual thrust, so they are one now: Ride
  along (C), which is the former Hold. Links with flyAssist=match open with it.
  Added 2026-11-25: when the throttle cannot hold the ship where it is, the question of
  Ride along also offers the largest radius the throttle holds (with a tenth to spare)
  and flies there first: straight in, or along the axis to the nearest height from
  which the way in is clear, then in. A way is clear when the whole circle around the
  axis is free at every point of it, since the ship does not turn with the hull on the
  way, and when the way flown ahead with the flight's own physics, including the wide
  swing while the speed of the rim is braked, meets no surface. Then Ride along spins
  the ship up there. Without a clear way the choice is not offered.
- Cable to the axis: a checkbox and a length in the state panel. The cable runs to a
  ring that slides freely along the axis, so it only limits the distance from the axis.
  A ship that reaches the length is caught (the outward speed is taken away); while
  taut it goes around the axis at that length. The HUD shows the pull as an
  acceleration, the view draws the cable.
- Contact can be switched off in the bar: the ship then flies through every surface.
- Face: Forward (N), Backward (B) and Centre (M) turn the ship once, so that its nose
  points along its motion relative to the habitat, against it, or at the centre. Then
  it is steered as before; the view is always the nose, except while Alt is held. The
  state panel gives the nose as a unit vector (no unit: the cosines of its angles to
  the axes, in cylindrical coordinates radial, tangential and axial at the ship's
  place) and the angle between the nose and the motion relative to the habitat. The
  green heading marker becomes an arrow on the border when the motion is off the
  picture. While free look turns the eye, a marker shows the nose.
- The range rate says "closing" only while the number shown is below zero, so a ship at
  rest no longer flickers between closing and not.

Revised on 2026-11-21:

- Ride along and Dock thrust within the throttle; there is no switch at some radius and
  no unlimited mode in the flight (flightcore keeps limit 'free' for tests). When Ride
  along is picked (C or the button) and the throttle cannot give the centripetal
  acceleration of the hull frame at the ship (omega squared times the distance from the
  axis), the flight pauses and asks: set the throttle to that and 10 % more, attach a
  cable to the axis as long as the ship is far from it, try anyway (the ship drifts
  outward), or cancel. The start "Riding the rim" asks the same at the default throttle;
  the start on a floor does not, as the floor holds the ship. A taut cable takes the
  pull towards the axis that Ride along and Dock need, so only the rest counts as
  thrust and against the throttle; the cable pull shows it. The panel shows the thrust
  as a vector, and "above throttle" in the thrust row if a set thrust exceeds it.
- The left column: a strip with the start (named or Custom, Restart, Set start, Copy
  link) and the frame of the panels, Cartesian or cylindrical and inertial or
  co-rotating; then three panels, each with a globe beside four fields in that frame:
  the three numbers of its vector and its length, all editable. The unit stands in the
  title of the panel. The points on the globes are coloured and labelled.
  Place: position and distance to the centre (a new distance keeps the direction); the
  globe shows the ship and where the eye looks (view), with the angle from the view to
  the centre on a line of its own; nearest surface, spin gravity (no closest approach). Motion: velocity (against
  the hull when co-rotating) and speed (a new speed keeps the direction, or takes the
  nose's at rest); the globe shows motion and nose with the angle between them; the
  speed in the other frame, range rate, time and warp. Acceleration: the thrust and the
  nose; the throttle, with its level and a value that can be written in m/s2 (used
  until a level is picked again); who thrusts (keys, assist or set) in g, cable pull,
  and the cable to the axis.
- A set thrust: writing a component or the total of the acceleration sets a thrust that
  stays, in the axes of the panels at the time (Cartesian turning with the hull if
  co-rotating, or radial, tangential and axial at the ship). It is what the crew feels,
  with no frame force added, and may exceed the throttle (the thrust row says so).
  It switches an assist off; an assist, "Set thrust off", Restart or a total of 0 end
  it; the thrust keys override it while held. The panels "Relative to the habitat" and
  "Ship" are gone. The heading markers and Face follow the frame of the panels:
  co-rotating, they show the motion against the hull.
- The panel Controls on the right (button "Controls" in the bar) shows buttons or the
  list of keys; touch screens start with the buttons, the choice is kept. Buttons, each
  with its key: thrust and roll laid out as Q W E R over A S D F, held; turning as the
  arrow keys, held; the throttle as a slider over the levels; the field of view; warp,
  pause and restart. Assists and Face stay at the bottom. A tap on the centre or a
  heading marker in the picture turns the nose to it. The old touch pad is gone.
- The field of view: the bar shows height × width of the picture in degrees (the width
  follows from the shape of the window); a click opens the controls at it. Either angle
  can be written, as can the zoom against 60°; presets Tele 20°, Eye 60°, Wide 90°.
  Ctrl + wheel anywhere in the flight (also the pinch of a touchpad, never the zoom of
  the page) and two fingers on the view zoom, from 1° to 150° of height. Zoomed in, the
  mouse, the arrow keys and the turn buttons turn the ship more finely.
- While the mouse steers the ship (pointer lock), a large notice in the middle says that
  Esc gives the pointer back; after 4 s it shrinks to a small one above the assists,
  which stays as long as the mouse steers.
- The markers of centre, forward and backward motion and nose stand in front of all
  panels and buttons. Off the picture, forward and backward both become arrows on the
  border; labels stand on the side towards the middle, so that none is cut.
- Contact is a toggle Contact / Fly through in the bar, and the key T. While the ship
  holds on to a surface, a box at the top says so and offers Fly through. Let go, the
  ship flies on with the velocity it had when it touched, turned with the hull as far
  as the hull has turned since.

### Milestone 8: integration and release. Size S

1. "Open in playground" on every example, shape and proposal card of the results
   page, if not already added with milestone 1. The start page's Playground entry
   mentions the flight mode once milestone 6 is done.
2. README section: how to run the site locally, how to rebuild, how to publish.
3. A check that `docs/py/` equals the model files, run in the tests, so a forgotten
   rebuild is caught.
4. Browser check on current Chrome, Firefox and Safari, and on one phone.
5. Optional: copy the pinned libraries into `docs/vendor/` so the site works offline.
6. Republish the read-only artifact from `results.html`, with links to the hosted
   start page and playground.

## 7. Flight mode specification

### 7.1 Frames and units

- All quantities in SI units: metres, seconds, metres per second.
- Inertial frame I: origin on the rotation axis at the habitat's centre, z towards the
  Sun, not rotating. The ship's state is stored in this frame. It is the frame of the
  sketch coordinates at time zero.
- Co-rotating frame R: rotates with the hull about z at angular rate
  omega = sqrt(maxGravity / rotationalRadius), which `structure.py` provides as
  `rotationRate`. At time t the hull angle is omega times t.
- Conversions: position is rotated by the hull angle. Velocity in R equals velocity
  in I minus omega cross r.

### 7.2 State

```
position      r   [m]      float64, frame I
velocity      v   [m/s]    float64, frame I
orientation   q            unit quaternion, ship body to frame I
throttle      a   [m/s2]   magnitude of commanded acceleration
thrust        u            unit vector or zero, ship body frame
time          t   [s]
warp          w            simulated seconds per real second
```

### 7.3 Integration

Thrust is constant in the inertial frame during one step, so position and velocity
are advanced exactly:

```
v_new = v + a_I * dt
r_new = r + v * dt + 0.5 * a_I * dt^2
```

The step is the frame time multiplied by the warp factor. Orientation changes only
between steps. While the pilot is turning or thrusting, a step is capped at 1/60 s of
simulated time times the warp, split into sub-steps of at most 0.1 s. While coasting
there is no cap, since the result is exact.

### 7.4 Controls

| Input | Action |
|---|---|
| Mouse, after clicking into the view | Turn the ship: yaw and pitch |
| Q, E | Roll |
| W, S | Thrust forward, backward |
| A, D | Thrust left, right |
| R, F | Thrust up, down |
| Mouse wheel, or 1 to 9 | Throttle level, in steps of a factor of about 3 |
| Hold Alt | Free look: turn the view without turning the ship |
| X | Assist: brake relative to the habitat centre, milestone 7 |
| T | Contact or fly through |
| C | Assist: ride along with the hull, milestone 7 |
| V | Assist: dock at the hub, or at the centre if no hull is on the axis |
| N, B, M | Turn the nose along the motion, against it, to the centre |
| Comma, period | Time warp down, up: 1, 3, 10, 30, 100, 300, 1000 |
| Space | Pause |
| Backspace | Return to the initial state |
| Esc | Release the mouse. Pressed again: close the flight overlay |

Warp drops to 1 automatically when the ship comes within one bounding radius, or
when the time to closest approach falls under 10 real seconds.

Throttle levels scale with the scene. The default level stops the speed of the
approaches from 6 D in about 20 seconds. The HUD shows the level in m/s2 and in g, and marks
values above 3 g as beyond crew comfort.

### 7.5 Initial conditions

Free input: position x, y, z and velocity vx, vy, vz, in the chosen frame.

Named starts, with D as the bounding radius of the whole scene including mirrors and
radiator:

| Name | Position | Velocity |
|---|---|---|
| Approach from above, default | 3 D out, 25 degrees around from x and 38 degrees above the plane, so that mirrors, habitat and radiator all show. No assist (added 2026-11-22) | towards the centre, arriving in 60 s |
| Fly-by | 6 D out along x, passing 1.3 D from the centre at 35 degrees above the plane, on the sunward side | along -x at the approach speed, closest after 60 s; it misses everything |
| Sunward approach | on the axis, 6 D towards the Sun | towards the centre, arriving in 60 s |
| Shadow-side approach | on the axis, 6 D away from the Sun | towards the centre, arriving in 60 s |
| In the rotation plane | 6 D out along x | towards the centre, arriving in 60 s |
| Parked at the hub | on the axis, just outside the hull | zero |
| Riding the rim | 1.2 rotational radii out along x | co-rotating with the hull. Ride along is on, with the throttle it needs |
| Far view | 30 D out, 30 degrees above the plane | zero |

### 7.6 HUD

Readouts, in metres, m/s and seconds with automatic unit prefixes:

- Range to the centre and range rate.
- Speed in the inertial frame and in the co-rotating frame.
- Commanded acceleration in m/s2 and g, and which thrusters are firing.
- Mission time and warp factor.
- If coasting: distance and time of closest approach to the centre.
- Habitat data from the model: rotation rate in rpm, rim speed, rotational radius.
- From milestone 7: distance to the nearest surface, local centrifugal gravity inside.

Markers drawn in the view:

- A velocity marker where the ship is heading relative to the habitat, and its opposite.
- A marker on the habitat centre with range, also when it is off screen.
- The rotation axis and the co-rotation circle, as optional helper lines.

### 7.7 Scale

The models span rotational radii from about ten metres to several thousand
kilometres, and mirrors can be much larger than the hull. Four measures cover this:

1. Logarithmic depth buffer in the renderer.
2. Floating origin, as in milestone 6.
3. Near and far clip distances set each frame from the range to the scene.
4. All defaults, throttle levels and warp limits derived from the bounding radius,
   never fixed numbers.

## 8. Testing

| Layer | How |
|---|---|
| Model fixes | Extended unit tests in the existing `test_*.py` style |
| `webapi.py` | `test_webapi.py`: presets equal the normal path, errors are returned, not raised |
| `geometry.py` | `test_geometry.py`: seven shapes times three ground modes, finite and within budget |
| Sketch refactor | Existing `test_sketch.py`, plus a visual comparison with `docs/sketches/` |
| Flight physics, assists, contact and HUD numbers | `node --test "docs/js/test/*.test.js"` on `flightcore.js` and `hud.js`, no dependencies |
| Flight picture | `docs/js/test/jitter-check.js` in the browser console, see its head |
| Pages | Manual checklist per milestone: every link of the start page and header works, every preset opens from the picker and from the results page, an invalid input shows a message, URL links restore state, the flight overlay opens and closes cleanly |
| Layout | The workbench at 1920, 1280 and 400 px width, in light and dark theme |
| Performance | Record Pyodide start time, compute time, scan time and frame rate at the end of milestones 1, 3, 4 and 6 |

Local preview uses the existing `.claude/launch.json` entry, or:

```bash
python -m http.server 8765 --directory docs
```

Opening `playground.html` directly from disk does not work, because browsers refuse
to start a worker from a `file://` address.

## 9. Risks

| Risk | Effect | Mitigation |
|---|---|---|
| Pyodide is slower than expected | Scan takes too long | Measured in milestone 1. Fewer sizes, smaller chunks, cached results per parameter set |
| First load of 12 MB | Slow start on mobile connections | Show results-page data at once, load Pyodide in the background, load numpy only when the viewer opens |
| Low-resolution masks give ragged cut edges | Visible steps where mirrors meet the hull | Higher resolution for masked parts only. If still poor, clip those parts in the shader with the same analytic test |
| Parameter combinations the model never saw | Exceptions or nonsense values | Constraints table, error objects from `compute`, values above 1e100 already filtered to null |
| Sketch refactor changes the paper figures | Figures differ from the published ones | Milestone 2 acceptance compares against the stored sketches before anything else builds on it |
| Pointer lock unavailable | No mouse look in some embedded contexts | Arrow keys turn the ship as a fallback |
| The workbench does not fit small screens | Form and view cannot be seen together | One-column layout with the form in a drawer, as in 3.4. Flight on phones is best effort |
| The shortened results page drops something a reader of the papers looks for | A figure or value from the papers is no longer on the site | 3.3 keeps every chart, card and table of results. Only explanation, the full input list and the commands move, each to a named place |
| Six charts in a narrow tab | Charts too small to read | The tab expands to the whole pane |
| Copies in `docs/py/` go stale | Playground computes with old code | Sync test in milestone 8, and the build writes a hash that the page shows in its footer |

## 10. Order and dependencies

```mermaid
flowchart LR
  M0[0 Fixes, site structure, start page] --> M1[1 Model in browser, workbench]
  M0 --> M2[2 Geometry export]
  M1 --> M3[3 Viewer]
  M2 --> M3
  M1 --> M4[4 Live scan]
  M5[5 Flight core] --> M6[6 Flight overlay]
  M3 --> M6
  M6 --> M7[7 Flight polish]
  M4 --> M8[8 Release]
  M6 --> M8
```

Milestones 1 and 2 are independent of each other, as are 4 and 5.

Three releases follow from this order:

1. After milestone 0: start page and results page.
2. After milestone 4: the playground with workbench, model picker, results, size scan
   and orbit view.
3. After milestone 6: the flight overlay.
