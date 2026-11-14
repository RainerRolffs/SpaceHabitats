# Builds the data behind the results page docs/results.html.
# Runs the model for the predefined input sets, writes docs/data.js and docs/sketches/*.png,
# and puts the date of the build and the figures of docs/figures.py into the start page docs/index.html.
# Usage (from the repository root):  python docs/build.py
import enum
import hashlib
import json
import os
import re
import sys
import time

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DOCS = os.path.join(ROOT, "docs")
SKETCH_DIR = os.path.join(DOCS, "sketches")
sys.path.insert(0, ROOT)

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt

from predefinedInputs import DefaultInput, Examples, SmallInput, MediumInput, LargeInput, ProposalInput
from sketch import Sketch
import figures

PY_DIR = os.path.join(DOCS, "py")
# The model as the playground runs it in the browser: copied into docs/py/, because the web server only serves docs/.
MODEL_FILES = ["absorption.py", "connection.py", "emission.py", "gravity.py", "habitat.py", "helpers.py", "hullTransfer.py",
               "light.py", "optimizer.py", "shape.py", "structure.py", "predefinedInputs.py", "input.py", "webapi.py",
               "geometry.py"]
import webapi
from helpers import ShapeType
from webapi import QUANTITIES, computeHabitats, getValue, flags, results, runResult, scanLimits

# The defaults that set the scale of all results. The results page lists them as its key assumptions.
KEY_PARAMETERS = ["volumePerPerson", "powerPerPerson", "interiorMassPerPerson", "hullSurfaceDensity", "maxGravity",
                  "airPressure", "stressPerDensity", "constantFloorHeight", "variableFloorHeight", "solarDistance",
                  "electricFraction", "electricEfficiency", "minHabTemp", "maxHabTemp", "coolantType"]


# ---------------------------------------------------------------- sketches
def renderSketch(hab, inp, title, fileName):
    sketch = Sketch(shape=hab.shape, corot_limit=hab.structure.coRotationalRadius,
                    light_radius=hab.lightRadius, collection_radius=hab.collectionRadius,
                    emission_radius=hab.emission.emissionRadius, emission_length=hab.connection.emissionLength,
                    groundRadii=hab.gravity.groundRadii)
    sketch.title = title
    sketch.show_habitat()
    sketch.fig.savefig(os.path.join(SKETCH_DIR, fileName), dpi=96, bbox_inches="tight", pad_inches=0.1)
    plt.close(sketch.fig)
    return "sketches/" + fileName


# ---------------------------------------------------------------- inputs
# What the model assumes about its inputs but does not state. The form of the playground refuses values outside.
# (min, max); None is no limit; POS is a minimum of zero that is itself not allowed. The only hand-kept parameter metadata.
POS = "positive"
FRACTION, POS_FRACTION = (0, 1), (POS, 1)
CONSTRAINTS = {
    "population": (POS, None), "volumePerPerson": (POS, None), "powerPerPerson": (POS, None), "interiorMassPerPerson": (0, None),
    "insidePowerFraction": FRACTION,
    "cylinderLengthToRotRadius": (POS, None), "tubeRadiusToRotRadius": POS_FRACTION, "oblateMinorToRotRadius": (POS, None),
    "torusHabToRotRadius": (POS, 0.5), "dumbbellMinorToRotRadius": (POS, 0.5), "dumbbellMajorToMinorRadius": (POS, None),
    "tubeMinToRotRadius": (-1, 1), "tubeMaxToRotRadius": POS_FRACTION,
    "constantFloorHeight": (0, None), "variableFloorHeight": (0, None),
    "stressPerDensity": (POS, None), "airPressure": (POS, None), "maxGravity": (POS, None),
    "distanceBetweenVerticalCables": (0, None), "bridgeThickness": (POS, None),
    "solarDistance": (POS, None), "shadedFraction": (0, 0.999), "electricFraction": FRACTION, "electricEfficiency": POS_FRACTION,
    "electricSurfaceDensity": (0, None), "concentrationFactor": (POS, None), "outerReflectivity": POS_FRACTION,
    "windowReflectivity": (0, 0.999), "windowAbsorptivity": (0, 0.999), "maxWindowTemperature": (POS, None),
    "innerReflectivity": FRACTION, "surfaceIntensity": (POS, None), "lightSurfaceDensity": (0, None),
    "maxLightVolumeFraction": POS_FRACTION, "maxCollectionToCoRotRadius": (0, None),
    "hullSurfaceDensity": (0, None), "hullDensity": (POS, None), "hullConductivity": (POS, None), "hullSurfaceAbsorptivity": FRACTION,
    "gapThickness": (0, None), "gapLocation": FRACTION, "innerGapEmissivity": POS_FRACTION, "outerGapEmissivity": POS_FRACTION,
    "gapTransferCoeff": (0, None), "gapConductivity": (0, None),
    "liquidDensity": (POS, None), "liquidHeatCapacity": (POS, None), "vaporLatentHeat": (POS, None),
    "minHabTemp": (POS, None), "maxHabTemp": (POS, None),
    "tempDiffFlow": (POS, None), "minTempDiffHabCoolant": (POS, None), "absorptionTransferCoeff": (POS, None),
    "absorptionSurfaceDensity": (0, None), "maxCoolantVolumeFraction": POS_FRACTION,
    "outgoingRelativeHumidity": POS_FRACTION, "innerSurfacePerPower": (POS, None), "windyVolumeFraction": POS_FRACTION,
    "emissivity": POS_FRACTION, "skyTemp": (0, None), "emissionSurfaceDensity": (0, None),
    "maxRadiatorToRotRadius": (POS, None), "maxRadiatorToCorotRadius": (POS, None),
    "pumpEfficiency": POS_FRACTION, "minFrictionFactor": (POS, None),
    "absorptionFrictionFraction": POS_FRACTION, "connectionFrictionFraction": POS_FRACTION, "emissionFrictionFraction": POS_FRACTION,
    "maxFrictionFraction": POS_FRACTION,
}


def rawValue(v):
    """A parameter value as plain data: a number, a boolean, or the name of an enum member."""
    return v.name if isinstance(v, enum.Enum) else v


def formMetadata(name, group, comment):
    """type, default and limits of a parameter, for the form of the playground."""
    default = getattr(DefaultInput, name)
    if isinstance(default, enum.Enum):
        return {"type": "enum", "default": default.name, "choices": [m.name for m in type(default)]}
    if isinstance(default, bool):
        return {"type": "bool", "default": default}
    meta = {"type": "number", "default": webapi.DEFAULT_POPULATION if isinstance(default, list) else default}
    if name in CONSTRAINTS:
        low, high = CONSTRAINTS[name]
    else:
        low, high = 0, None
        print("warning: %s has no entry in CONSTRAINTS, assuming a minimum of 0" % name)
    meta["min"] = 0 if low == POS else low
    if low == POS:
        meta["exclusiveMin"] = True
    meta["max"] = high
    if group == "Geometry":  # "for Tube, DumbbellTube, and HalfTubeHalfDumbbell": the shapes that use the parameter
        m = re.match(r"for ([A-Za-z, ]+)", comment)
        if m:
            shapes = [w for w in re.findall(r"[A-Za-z]+", m.group(1)) if w in ShapeType.__members__]
            if shapes:
                meta["appliesTo"] = shapes
    return meta


def parseParameters():
    """Reads DefaultInput from predefinedInputs.py: groups, names, source values and comments."""
    src = open(os.path.join(ROOT, "predefinedInputs.py"), encoding="utf-8").read()
    body = src.split("class DefaultInput")[1].split("\nclass ")[0]
    params, group = [], ""
    for line in body.splitlines():
        m = re.match(r"^    # ([A-Za-z ].*?):?\s*$", line)
        if m:
            group = m.group(1).strip()
            continue
        m = re.match(r"^    ([a-zA-Z]\w*) = (.+?)(?:\s+#\s*(.*))?$", line)
        if m and group and m.group(1) not in ("numberRuns", "iRun", "label"):
            name, expr, comment = m.group(1), m.group(2).strip(), (m.group(3) or "").strip()
            unit = ""
            um = re.search(r"\[([^\]]+)\]", comment)
            if um:
                unit = um.group(1)
                comment = (comment[:um.start()] + comment[um.end():]).strip(" ,")
            params.append({"name": name, "group": group, "expr": expr, "comment": comment,
                           "unit": unit.replace("**", "^"), "value": formatValue(getattr(DefaultInput, name))})
            if name in KEY_PARAMETERS:
                params[-1]["key"] = True
            params[-1].update(formMetadata(name, group, (m.group(3) or "").strip()))
    missing = set(KEY_PARAMETERS) - {p["name"] for p in params}
    if missing:
        raise Exception("KEY_PARAMETERS names unknown parameters: " + ", ".join(sorted(missing)))
    return params


def formatValue(v):
    if hasattr(v, "name") and hasattr(v, "value"):  # Enum
        return v.name
    if isinstance(v, list):
        return "%d log-spaced values from %s to %s" % (len(v), fmtNum(v[0]), fmtNum(v[-1]))
    if isinstance(v, bool):
        return "true" if v else "false"
    if isinstance(v, (int, float)):
        return fmtNum(v)
    return str(v)


def fmtNum(v):
    if float(v) == int(v) and abs(v) < 1e6:
        return str(int(v))
    return "%g" % v


def overrides(inp, params, raw=False):
    """The parameters of an input that differ from the defaults, formatted for display or (raw) as plain values."""
    base = DefaultInput()
    out = {}
    for p in params:
        a, b = getattr(inp, p["name"]), getattr(base, p["name"])
        if a != b:
            out[p["name"]] = rawValue(a) if raw else formatValue(a)
    return out


# ---------------------------------------------------------------- sets
def buildSet(cls, setId, title, description, params, withSketch=True, population=None):
    inp = cls()
    if population is not None:
        inp.population = population
    runs = []
    n = inp.numberRuns
    for iRun in range(n):
        if n > 1:
            inp.changeParameters(iRun)
            label = inp.label[iRun]
        else:
            label = title
        pop = inp.population if not isinstance(inp.population, list) else inp.population[0]
        hab = computeHabitats(inp, [pop], skipErrors=True)[0]
        if hab is None:
            runs.append({"label": label, "error": "model could not be computed"})
            continue
        run = {"label": label, "overrides": overrides(inp, params), "values": overrides(inp, params, raw=True)}
        run.update(runResult(hab, inp))
        if withSketch:
            fileName = "%s_%d.png" % (setId, iRun)
            print("  sketch", fileName)
            run["sketch"] = renderSketch(hab, inp, label, fileName)
        runs.append(run)
    return {"id": setId, "title": title, "description": description, "className": cls.__name__,
            "project": inp.project, "population": formatValue(inp.population), "runs": runs}


def buildScan(cls, params, numberOfModels=None):
    inp = cls()
    pops = inp.population
    if numberOfModels and numberOfModels < len(pops):
        step = len(pops) / numberOfModels
        pops = [pops[int(i * step)] for i in range(numberOfModels)] + [pops[-1]]
    habs = computeHabitats(inp, pops, skipErrors=True)
    series = {key: [] for key, *_ in QUANTITIES}
    flagSeries = {"coolingPossible": [], "completeLighting": [], "naturalCooling": []}
    for h in habs:
        if h is None:
            for key in series:
                series[key].append(None)
            for key in flagSeries:
                flagSeries[key].append(None)
            continue
        r = results(h)
        for key in series:
            series[key].append(r[key])
        f, _ = flags(h)
        for key in flagSeries:
            flagSeries[key].append(f[key])
    return {"className": cls.__name__, "shape": inp.shapeType.name, "overrides": overrides(inp, params),
            "series": series, "flags": flagSeries, "limits": scanLimits(habs)}


def buildShapeScan(cls, params, numberOfModels):
    """The seven shapes of a SizeInput class over the default size range (hull & structural mass)."""
    inp = cls()
    base = DefaultInput()
    pops = base.population
    step = len(pops) / numberOfModels
    pops = [pops[int(i * step)] for i in range(numberOfModels)] + [pops[-1]]
    runs = []
    for iRun in range(inp.numberRuns):
        inp.changeParameters(iRun)
        habs = computeHabitats(inp, pops, skipErrors=True)
        runs.append({
            "label": inp.label[iRun], "shape": inp.shapeType.name,
            "hullMassPerVolume": [getValue(h, lambda x: x.shape.hullMass / x.shape.habVolume) if h else None for h in habs],
            "structuralMassPerVolume": [getValue(h, lambda x: x.structure.totalStructuralMass / x.shape.habVolume) if h else None for h in habs],
            "totalMassPerVolume": [getValue(h, lambda x: x.totalMass / x.shape.habVolume) if h else None for h in habs],
            "rotationalRadius": [getValue(h, "shape.rotationalRadius") if h else None for h in habs],
        })
    return {"className": cls.__name__, "habVolume": [float("%.5g" % (p * inp.volumePerPerson)) for p in pops],
            "population": [float("%.5g" % p) for p in pops], "runs": runs}


def main():
    t0 = time.time()
    os.makedirs(SKETCH_DIR, exist_ok=True)
    params = parseParameters()
    print("%d input parameters" % len(params))

    print("Size scan (DefaultInput)...")
    scan = buildScan(DefaultInput, params)

    sets = []
    print("Examples...")
    sets.append(buildSet(Examples, "examples", "Example habitats",
                         "Six habitats spanning one to a hundred million people, each with a different shape.", params))
    for cls, sid, title, desc in [
        (SmallInput, "S", "Small (100 people)", "Seven shapes at a population of 100. For the cylinder and the oblate spheroid the maximum gravity is halved."),
        (MediumInput, "M", "Medium (10,000 people)", "Seven shapes at a population of ten thousand."),
        (LargeInput, "L", "Large (1,000,000 people)", "Seven shapes at a population of one million."),
    ]:
        print(title + "...")
        sets.append(buildSet(cls, sid, title, desc, params))
    print("Proposal...")
    sets.append(buildSet(ProposalInput, "proposal", "Proposal (1 person)",
                         "A minimal one-person habitat with air cooling, a light hull and spiraling floors.", params))

    print("Shape scan (MediumInput geometry)...")
    shapeScan = buildShapeScan(MediumInput, params, 60)

    print("Default habitat for the playground...")
    default = buildSet(DefaultInput, "default", "Default", "The default parameters, for %s people." % fmtNum(webapi.DEFAULT_POPULATION),
                       params, withSketch=False, population=webapi.DEFAULT_POPULATION)

    quantities = [{"key": k, "label": l, "group": g, "unit": u} for k, l, g, u, _ in QUANTITIES]
    data = {"generated": time.strftime("%Y-%m-%d"), "modelHash": copyModel(), "params": params, "quantities": quantities,
            "scan": scan, "shapeScan": shapeScan, "sets": sets, "default": default}
    with open(os.path.join(DOCS, "data.js"), "w", encoding="utf-8") as f:
        f.write("// generated by docs/build.py on %s - do not edit\n" % data["generated"])
        f.write("window.SH_DATA = ")
        json.dump(data, f, separators=(",", ":"), ensure_ascii=False)
        f.write(";\n")
    stampStartPage(data["generated"])
    figures.update()  # the energy flow diagram of the start page is drawn from the model
    print("wrote docs/data.js in %.0f s" % (time.time() - t0))


def copyModel():
    """Copies the model modules into docs/py/ for the playground and writes a manifest. Returns a hash of their content."""
    os.makedirs(PY_DIR, exist_ok=True)
    digest = hashlib.sha256()
    for name in MODEL_FILES:
        with open(os.path.join(ROOT, name), "rb") as f:
            content = f.read().replace(b"\r\n", b"\n")
        digest.update(name.encode() + b"\0" + content)
        with open(os.path.join(PY_DIR, name), "wb") as f:
            f.write(content)
    for name in os.listdir(PY_DIR):  # no leftovers of modules that are no longer part of the model
        if name.endswith(".py") and name not in MODEL_FILES:
            os.remove(os.path.join(PY_DIR, name))
    modelHash = digest.hexdigest()[:12]
    with open(os.path.join(PY_DIR, "manifest.json"), "w", encoding="utf-8", newline="\n") as f:
        json.dump({"hash": modelHash, "files": MODEL_FILES}, f, indent=1)
        f.write("\n")
    print("copied %d model files to docs/py/ (%s)" % (len(MODEL_FILES), modelHash))
    return modelHash


def stampStartPage(date):
    """Writes the date of this build into the footer of the start page, which loads no data.js."""
    path = os.path.join(DOCS, "index.html")
    if not os.path.exists(path):
        print("warning: no build date written, docs/index.html is missing")
        return
    with open(path, encoding="utf-8", newline="") as f:
        page = f.read()
    stamped, n = re.subn(r'(<time id="buildDate"[^>]*>)[^<]*(</time>)', lambda m: m.group(1) + date + m.group(2), page)
    if n != 1:
        print("warning: no build date written, docs/index.html has no <time id=\"buildDate\">")
    elif stamped != page:
        with open(path, "w", encoding="utf-8", newline="") as f:
            f.write(stamped)


if __name__ == "__main__":
    main()
