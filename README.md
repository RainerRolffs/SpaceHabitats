# A Physical Model of Energy Flow and Rotation in Space Habitats

by Rainer Rolffs

**Website:** https://rainerrolffs.github.io/SpaceHabitats/ – overview, results of the predefined habitats, and a playground that runs the model in the browser, with a flight to the habitat.

## Papers

The accompanying papers are in the [papers](papers) directory:

- *A Physical Model of the Energy Flow in Space Habitats*, peer-reviewed and published in the [NSS Journal](https://space.nss.org/wp-content/uploads/NSS-JOURNAL-Energy-Flow-in-Space-Habitats.pdf)
- *Rotation of Space Habitats*, peer-reviewed and published in the [NSS Journal](https://space.nss.org/wp-content/uploads/NSS-JOURNAL-Rotation-of-Space-Habitats.pdf)
- *Spreading Life to Space Habitats*, an essay published on [ResearchGate](https://www.researchgate.net/publication/394523296_Spreading_Life_to_Space_Habitats)

## Running the model

Requires Python 3.8 or newer with matplotlib.

- `input.py` defines the input parameters. Multiple habitat sizes and runs with different parameters can be specified. The predefined sets are in `predefinedInputs.py`.
- `main.py` runs the program. It creates a directory named after the `project` of the input, with a copy of `input.py` and the figures. These directories are not part of the repository.
- Instead of the `Input` class in `input.py`, a different set of parameters can be chosen with `--input`. The size can be overridden with
  - `--population` for the habitat population,
  - `--volume` for the habitat volume in m³, and/or
  - `--power` for the habitat power in W.
- The type of output depends on the number of runs and sizes, and can be adapted in `output.py`.

Examples:

```
python main.py --input Examples
python main.py --input MediumInput
python main.py --population 5000
```

## Tests

```
python -m unittest
```

The flight physics and the instrument numbers of the playground (`docs/js/flightcore.js`, `docs/js/hud.js`) have their own tests, which need Node.js:

```
node --test "docs/js/test/*.test.js"
```

## Website (directory `docs`)

- `docs/index.html` is the start page, with the overview and the papers.
- `docs/results.html` shows the results of the predefined input sets.
- `docs/playground.html` runs the model in the browser: open a predefined habitat, change any parameter, see the results, the habitat in 3D and its scaling over size. "Fly" in the 3D view opens a flight to the habitat, with thrusters, time warp, instruments, assists that brake or ride along with the hull, contact with surfaces, docking at the hub, a cable to the axis, and a view of the floors for a flight inside.

The site is static: there is no server-side code. The playground runs the Python model in the browser with [Pyodide](https://pyodide.org) (Python compiled to WebAssembly) in a web worker, using the copies of the model in `docs/py`. three.js, Plotly and Pyodide are loaded from CDNs at pinned versions.

### Rebuilding

The numbers and sketches of the results page and the model copies of the playground (`docs/data.js`, `docs/sketches`, `docs/py`) are rebuilt in about a minute with

```
python docs/build.py
```

Run this after every change to the model, or the playground computes with the old code. The tests check it. The figures of the section "How the model works" on the start page are drawn by `docs/figures.py`, which the build also runs.

### Viewing locally

Browsers do not start a web worker from a `file://` address, so the pages have to be served:

```
python -m http.server 8765 --directory docs
```

and open http://localhost:8765.

### Publishing

The site is published by GitHub Pages from the directory `docs` of the branch `main` (repository Settings → Pages → "Deploy from a branch", branch `main`, folder `/docs`). Every push to `main` that changes `docs` updates the site within a few minutes. Before pushing a change to the model, run `python docs/build.py` and the tests, and commit `docs/data.js`, `docs/sketches` and `docs/py` together with the model.
