A Physical Model of Energy Flow and Rotation in Space Habitats by Rainer Rolffs

Accompanying papers can be found in the papers directory:
- A Physical Model of the Energy Flow in Space Habitats, peer-reviewed and published in https://space.nss.org/wp-content/uploads/NSS-JOURNAL-Energy-Flow-in-Space-Habitats.pdf 
- Rotation of Space Habitats, peer-reviewed and published in https://space.nss.org/wp-content/uploads/NSS-JOURNAL-Rotation-of-Space-Habitats.pdf
- Spreading Life to Space Habitats, an essay published in https://www.researchgate.net/publication/394523296_Spreading_Life_to_Space_Habitats

Code available in https://github.com/RainerRolffs/SpaceHabitats

Requires python 3.8 or newer, with matplotlib, os, math, enum, argparse

Usage:

- input.py defines the input parameters. Multiple habitat sizes and runs with different parameters can be specified.

- main.py runs the program. 
Instead of the Input class in input.py, a different set of parameters can be chosen by the command-line argument "--input". 
The size can be overriden by command-line arguments
	"--population" for the habitat population
	"--volume" for the habitat volume in m³ and/or 
	"--power" for the habitat power in W

- The type of output depends on the number of runs and sizes, and can be adapted in output.py.

- Examples:
	python main.py --input Examples
	python main.py --input MediumInput
	python main.py --population 5000

- The tests are run with
	python -m unittest

- The flight physics and the instrument numbers of the playground (docs/js/flightcore.js, docs/js/hud.js) have their own tests, which need Node.js:
	node --test "docs/js/test/*.test.js"

Website (directory docs):

- docs/index.html is the start page, with the overview and the papers. docs/results.html shows the results of the predefined input sets.

- docs/playground.html runs the model in the browser: open a predefined habitat, change any parameter, see the results, the habitat in 3D and its scaling over size. "Fly" in the 3D view opens a flight to the habitat, with thrusters, time warp, instruments, assists that brake or ride along with the hull, contact with surfaces, docking at the hub, a cable to the axis, an editable state of the ship, one-key turns along the motion, against it or to the centre, and a view of the floors for a flight inside. It uses the copies of the model in docs/py, which the build writes, and it has to be opened through a web server (see below), not as a file.

- The numbers and sketches of the results page come from the model. They are rebuilt (docs/data.js, docs/sketches and docs/py, about one minute) with
	python docs/build.py
Run this after every change to the model, or the playground computes with the old code. The tests check it.

- The figures in the section "How the model works" of the start page are drawn by docs/figures.py, which the build also runs. To change them, edit that script and run
	python docs/figures.py

- To view the pages locally, run
	python -m http.server 8765 --directory docs
and open http://localhost:8765 in a browser.
