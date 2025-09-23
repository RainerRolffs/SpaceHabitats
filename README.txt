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