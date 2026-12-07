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

The site is static: there is no server-side code. The playground runs the Python model in the browser with [Pyodide](https://pyodide.org) (Python compiled to WebAssembly) in a web worker. It runs the model of the repository root itself: there is no copy of it in `docs`. The page loads it from the address `py/`, which the local server and the published site both provide (see below). three.js, Plotly and Pyodide are loaded from CDNs at pinned versions.

### Rebuilding

The numbers and sketches of the results page (`docs/data.js`, `docs/sketches`) are rebuilt in about a minute with

```
python docs/build.py
```

Run this after every change to the model, or the results page shows the results of the old model. The tests check it: `docs/data.js` names the model it comes from. The playground needs no rebuild, it always runs the current model. The figures of the section "How the model works" on the start page are drawn by `docs/figures.py`, which the build also runs.

### Viewing locally

Browsers do not start a web worker from a `file://` address, so the pages have to be served:

```
python docs/serve.py
```

and open http://localhost:8765. The server hands out the files of `docs`, and under `py/` the model files of the repository root, with the list `py/manifest.json` that the playground reads first. A change to the model shows after reloading the page. A plain `python -m http.server --directory docs` serves no model, so the playground cannot start with it.

### Publishing

The site is published by GitHub Pages with the workflow `.github/workflows/pages.yml` (repository Settings → Pages → Source "GitHub Actions"). Every push to `main` runs the tests and, if they pass, publishes the site within a few minutes. The workflow assembles the site with `python docs/pages.py _site`: the files of `docs` without its build scripts, plus the model files and the manifest in `py/`. Before pushing a change to the model, run `python docs/build.py` and commit `docs/data.js` and `docs/sketches` together with the model, or the tests fail and the site is not updated.

## License

- **Code** (the Python model, the build scripts and the website's HTML, CSS and JavaScript): [MIT License](LICENSE).
- **Texts, figures, sketches and the flight video** (the text of the website and of this README, the figures and sketches in `docs`, `docs/media`): [Creative Commons Attribution 4.0 International (CC BY 4.0)](https://creativecommons.org/licenses/by/4.0/). Please name Rainer Rolffs as the author.
- **The papers** in `papers` are not covered by these licenses. They are subject to the terms of their publication.
- **Third-party parts** keep their own licenses: the fonts in `docs/fonts` are under the SIL Open Font License 1.1 (license texts next to them); Pyodide, three.js and Plotly, which the website loads from CDNs, are under their own licenses.
