# Builds the data behind the website in docs/index.html.
# Runs the model for the predefined input sets and writes docs/data.js and docs/sketches/*.png.
# Usage (from the repository root):  python docs/build.py
import json
import math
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

import predefinedInputs
from predefinedInputs import DefaultInput, Examples, SmallInput, MediumInput, LargeInput, ProposalInput
from habitat import Habitat
from helpers import ShapeType
from hullTransfer import HullTransfer
from shape import Shape
from sketch import Sketch
import optimizer


# ---------------------------------------------------------------- quantities
# (key, label, group, unit, attribute path or callable)
QUANTITIES = [
    # size
    ("population", "Population", "Size", "people", "population"),
    ("habPower", "Habitat power", "Size", "W", "habPower"),
    ("habVolume", "Interior volume", "Size", "m³", "shape.habVolume"),
    # power
    ("lightPower", "Lighting", "Power", "W", "lightPower"),
    ("electricHabPower", "Electricity for the habitat", "Power", "W", lambda h: h.habPower * h.electricFraction),
    ("electricCoolingPower", "Electricity for cooling pumps", "Power", "W", "electricCoolingPower"),
    ("lightAbsPower", "Light absorption in channels", "Power", "W", "lightCollection.lightAbsPower"),
    ("coolingPower", "Active cooling", "Power", "W", "coolingPower"),
    ("hullPower", "Hull transmission", "Power", "W", "hullPower"),
    ("radiatorPower", "Radiator emission", "Power", "W", "emission.radiatorPower"),
    ("windowCoolingPower", "Window cooling", "Power", "W", "lightCollection.windowCoolingPower"),
    ("windowToHabPower", "Heating of habitat by windows", "Power", "W", "lightCollection.windowToHabPower"),
    ("absorptionFrictionPower", "Absorption friction", "Power", "W", "absorption.absorptionFrictionPower"),
    ("connectionFrictionPower", "Connection friction", "Power", "W", "connection.connectionFrictionPower"),
    ("emissionFrictionPower", "Emission friction", "Power", "W", "emission.emissionFrictionPower"),
    # mass
    ("totalMass", "Total mass", "Mass", "kg", "totalMass"),
    ("hullMass", "Hull", "Mass", "kg", "shape.hullMass"),
    ("interiorMass", "Habitat interior", "Mass", "kg", "shape.interiorMass"),
    ("airMass", "Air", "Mass", "kg", "shape.airMass"),
    ("electricMass", "Electricity generation", "Mass", "kg", "electricMass"),
    ("lightMass", "Light collection", "Mass", "kg", "lightCollection.lightMass"),
    ("totalCoolingMass", "Total cooling", "Mass", "kg", "totalCoolingMass"),
    ("absorptionSurfaceMass", "Absorption surface", "Mass", "kg", "absorption.absorptionSurfaceMass"),
    ("emissionSurfaceMass", "Emission surface", "Mass", "kg", "emission.emissionSurfaceMass"),
    ("connectionSurfaceMass", "Connection surface", "Mass", "kg", "connection.connectionSurfaceMass"),
    ("absorptionCoolantMass", "Absorption coolant", "Mass", "kg", "absorption.absorptionCoolantMass"),
    ("connectionCoolantMass", "Connection coolant", "Mass", "kg", "connection.connectionCoolantMass"),
    ("emissionCoolantMass", "Emission coolant", "Mass", "kg", "emission.emissionCoolantMass"),
    ("electricCoolingMass", "Additional electricity for cooling", "Mass", "kg", "electricCoolingMass"),
    ("totalStructuralMass", "Total structural", "Mass", "kg", "structure.totalStructuralMass"),
    ("pressureStructuralMass", "Pressure containment", "Mass", "kg", "structure.pressureStructuralMass"),
    ("interiorStructuralMass", "Interior support", "Mass", "kg", "structure.interiorStructuralMass"),
    ("hullStructuralMass", "Hull support", "Mass", "kg", "structure.hullStructuralMass"),
    ("radiatorStructuralMass", "Radiator support", "Mass", "kg", "structure.radiatorStructuralMass"),
    ("lightStructuralMass", "Mirror support", "Mass", "kg", "structure.lightStructuralMass"),
    ("electricStructuralMass", "PV support", "Mass", "kg", "structure.electricStructuralMass"),
    ("pressureReferenceMass", "Air & coolant (reference)", "Mass", "kg", "structure.pressureReferenceMass"),
    ("interiorReferenceMass", "Interior & absorption cooling (reference)", "Mass", "kg", "structure.interiorReferenceMass"),
    ("hullReferenceMass", "Hull (reference)", "Mass", "kg", "structure.hullReferenceMass"),
    ("radiatorReferenceMass", "Radiator (reference)", "Mass", "kg", "structure.radiatorReferenceMass"),
    ("lightReferenceMass", "Co-rotating mirrors (reference)", "Mass", "kg", "structure.lightReferenceMass"),
    ("electricReferenceMass", "Co-rotating PV (reference)", "Mass", "kg", "structure.electricReferenceMass"),
    # length
    ("rotationalRadius", "Rotational radius", "Length", "m", "shape.rotationalRadius"),
    ("coRotationalRadius", "Critical co-rotational radius", "Length", "m", "structure.coRotationalRadius"),
    ("effectiveHabRadius", "Effective habitat radius", "Length", "m", "effectiveHabRadius"),
    ("collectionRadius", "Energy collection radius", "Length", "m", "collectionRadius"),
    ("emissionLength", "Emission length", "Length", "m", "connection.emissionLength"),
    ("emissionRadius", "Emission radius", "Length", "m", "emission.emissionRadius"),
    ("totalLength", "Total connection length", "Length", "m", "connection.totalLength"),
    # area
    ("hullSurface", "Hull surface", "Area", "m²", "shape.hullSurface"),
    ("lightCollectionArea", "Light collection", "Area", "m²", "lightCollection.lightCollectionArea"),
    ("windowArea", "Windows", "Area", "m²", "lightCollection.windowArea"),
    ("lightChannelSurface", "Light channels", "Area", "m²", "lightCollection.lightChannelSurface"),
    ("electricArea", "Electricity generation", "Area", "m²", "electricArea"),
    ("absorptionSurface", "Absorption surface", "Area", "m²", "absorption.absorptionSurface"),
    ("emissionSurface", "Emission surface", "Area", "m²", "emission.emissionSurface"),
    ("connectionSurface", "Connection surface", "Area", "m²", "connection.connectionSurface"),
    ("emissionCrossSection", "Emission cross section", "Area", "m²", "emission.emissionCrossSection"),
    ("absorptionCrossSection", "Absorption cross section", "Area", "m²", "absorption.absorptionCrossSection"),
    ("connectionCrossSection", "Connection cross section", "Area", "m²", "connection.connectionCrossSection"),
    # volume
    ("hullVolume", "Hull", "Volume", "m³", "shape.hullVolume"),
    ("lightVolume", "Light channels", "Volume", "m³", "lightCollection.lightVolume"),
    ("absorptionVolume", "Absorption", "Volume", "m³", "absorption.absorptionVolume"),
    ("connectionVolume", "Connection", "Volume", "m³", "connection.connectionVolume"),
    ("emissionVolume", "Emission", "Volume", "m³", "emission.emissionVolume"),
    # rotation & gravity
    ("rotationRate_rpm", "Rotation rate", "Rotation", "rpm", "structure.rotationRate_rpm"),
    ("numberFloors", "Number of floors", "Rotation", "", "gravity.numberFloors"),
    ("averageGroundGravity", "Average ground gravity", "Rotation", "m/s²", "gravity.averageGroundGravity"),
    ("averageVolumetricGravity", "Average volumetric gravity", "Rotation", "m/s²", "gravity.averageVolumetricGravity"),
    # ratios
    ("massPerPerson", "Total mass per person", "Ratios", "kg/person", lambda h: h.totalMass / h.population),
    ("massPerVolume", "Total mass per volume", "Ratios", "kg/m³", lambda h: h.totalMass / h.shape.habVolume),
    ("interiorMassFraction", "Interior share of total mass", "Ratios", "", lambda h: h.shape.interiorMass / h.totalMass),
    ("electricFraction", "Electric fraction of habitat power", "Ratios", "", "electricFraction"),
    ("coolantVolumeFraction", "Coolant share of habitat volume", "Ratios", "", "connection.coolantVolumeFraction"),
    ("lightVolumeFraction", "Light channel share of habitat volume", "Ratios", "", lambda h: h.lightCollection.lightVolume / h.shape.habVolume),
    ("coRotationalLightFraction", "Co-rotating share of mirrors", "Ratios", "", "structure.coRotationalLightFraction"),
    ("coRotationalElectricFraction", "Co-rotating share of PV", "Ratios", "", "structure.coRotationalElectricFraction"),
    ("absFriction", "Absorption friction / cooling power", "Ratios", "", "absFriction"),
    ("conFriction", "Connection friction / cooling power", "Ratios", "", "conFriction"),
    ("emFriction", "Emission friction / cooling power", "Ratios", "", "emFriction"),
]


def getValue(hab, path):
    try:
        if callable(path):
            v = path(hab)
        else:
            v = hab
            for part in path.split("."):
                v = getattr(v, part)
    except (AttributeError, ZeroDivisionError):
        return None
    if isinstance(v, bool):
        return v
    if v is None or isinstance(v, str):
        return v
    v = float(v)
    if math.isnan(v) or math.isinf(v) or abs(v) > 1e100:
        return None
    return float("%.5g" % v)


def flags(hab):
    f = {
        "naturalCooling": bool(hab.insidePower == hab.hullPower),
        "coolingPossible": bool(hab.isCoolingPossible),
        "completeLighting": bool(hab.isCompleteLighting),
        "unconcentratedLighting": bool(hab.lightCollection.isUnconcentratedLightingPossible),
        "fullMirrorCoRotation": bool(hab.structure.coRotationalLightFraction >= 1) if hasattr(hab.structure, "coRotationalLightFraction") else True,
        "fullPVCoRotation": bool(hab.structure.coRotationalElectricFraction >= 1),
        "belowCoRotationalRadius": bool(hab.shape.rotationalRadius <= hab.structure.coRotationalRadius),
        "rotationBelow3rpm": bool(hab.structure.rotationRate_rpm <= 3),
    }
    reports = []
    if not hab.isCompleteLighting:
        reports.append(hab.lightingReport)
    if not hab.isCoolingPossible:
        reports.append(hab.coolingReport)
    return f, reports


def results(hab):
    return {key: getValue(hab, path) for key, _, _, _, path in QUANTITIES}


def gravityDistribution(hab, inp):
    g = hab.gravity
    total = sum(g.groundAreas)
    n = len(g.groundRadii)
    return {
        "gravity": [float("%.4g" % (g.groundRadii[i] / hab.shape.rotationalRadius * inp.maxGravity)) for i in range(n)],
        "groundFraction": [float("%.4g" % (g.groundAreas[i] / total)) if total > 0 else 0 for i in range(n)],
        "floorVolume": [float("%.4g" % v) for v in g.floorVolumes],
        "hullArea": [float("%.4g" % v) for v in g.hullAreas],
    }


# ---------------------------------------------------------------- model runs
def computeHabitats(inp, pops):
    tempShape = Shape(inp, pops[0] * inp.volumePerPerson)
    hullPowerPerSurface = HullTransfer(inp, tempShape.crossSection / tempShape.hullSurface).powerPerSurface
    habs = []
    for pop in pops:
        power = pop * inp.powerPerPerson
        try:
            if inp.isFrictionOptimized:
                habs.append(optimizer.getOptimizedResult(inp, power, hullPowerPerSurface))
            else:
                habs.append(Habitat(inp, power, inp.absorptionFrictionFraction, inp.connectionFrictionFraction,
                                    inp.emissionFrictionFraction, hullPowerPerSurface))
        except Exception as e:  # e.g. "Dumbbell too asymmetric" at some sizes
            habs.append(None)
    return habs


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


def overrides(inp, params):
    base = DefaultInput()
    out = {}
    for p in params:
        a, b = getattr(inp, p["name"]), getattr(base, p["name"])
        if a != b:
            out[p["name"]] = formatValue(a)
    return out


# ---------------------------------------------------------------- limits of the size scan
def scanLimits(habs):
    """Structured version of Output.print_Limits."""
    checks = [
        ("Hull mass exceeds interior mass", "below", lambda h: h.shape.hullMass < h.shape.interiorMass, True),
        ("Rotation rate exceeds 3 rpm", "below", lambda h: h.structure.rotationRate_rpm < 3, True),
        ("Natural cooling through the hull is no longer sufficient", "above", lambda h: h.insidePower > h.hullPower, False),
        ("Complete cooling is no longer possible", "above", lambda h: not h.isCoolingPossible, False),
        ("PV can no longer fully co-rotate", "above", lambda h: h.structure.coRotationalElectricFraction < 1, False),
        ("Mirrors can no longer fully co-rotate", "above", lambda h: h.structure.coRotationalLightFraction < 1, False),
        ("Complete lighting is no longer possible", "above", lambda h: not h.isCompleteLighting, False),
        ("Rotational radius surpasses the critical co-rotational radius", "above", lambda h: h.shape.rotationalRadius > h.structure.coRotationalRadius, False),
        ("Cooling mass surpasses the interior mass", "above", lambda h: h.totalCoolingMass > h.shape.interiorMass, False),
        ("Structural mass surpasses the hull mass", "above", lambda h: h.structure.totalStructuralMass > h.shape.hullMass, False),
        ("Structural mass surpasses the interior mass", "above", lambda h: h.structure.totalStructuralMass > h.shape.interiorMass, False),
    ]
    out = []
    for label, kind, pred, _ in checks:
        # like Output.print_Limits: the first (smallest) size at which the condition holds
        hit = next((h for h in habs if h is not None and pred(h)), None)
        if hit is not None:
            out.append({"label": label, "kind": kind, "population": getValue(hit, "population"),
                        "volume": getValue(hit, "shape.habVolume"), "power": getValue(hit, "habPower"),
                        "report": getattr(hit, "coolingReport", "") if "cooling" in label.lower() and not hit.isCoolingPossible
                                  else (getattr(hit, "lightingReport", "") if "lighting" in label.lower() else "")})
    best, bestFrac = None, 0
    for h in habs:
        if h is None:
            continue
        frac = h.shape.interiorMass / h.totalMass
        if frac < bestFrac:
            break
        best, bestFrac = h, frac
    if best is not None:
        out.append({"label": "Maximum interior mass fraction (%.3f), i.e. minimum mass per volume" % bestFrac, "kind": "at",
                    "population": getValue(best, "population"), "volume": getValue(best, "shape.habVolume"),
                    "power": getValue(best, "habPower"), "report": ""})
    return out


# ---------------------------------------------------------------- sets
def buildSet(cls, setId, title, description, params, withSketch=True):
    inp = cls()
    inp.label = []  # the class attribute is shared between input classes
    runs = []
    n = inp.numberRuns
    for iRun in range(n):
        if n > 1:
            inp.changeParameters(iRun)
            label = inp.label[iRun]
        else:
            label = title
        pop = inp.population if not isinstance(inp.population, list) else inp.population[0]
        hab = computeHabitats(inp, [pop])[0]
        if hab is None:
            runs.append({"label": label, "error": "model could not be computed"})
            continue
        f, reports = flags(hab)
        run = {"label": label, "shape": inp.shapeType.name, "overrides": overrides(inp, params),
               "results": results(hab), "flags": f, "reports": reports,
               "gravity": gravityDistribution(hab, inp), "maxGravity": inp.maxGravity}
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
    habs = computeHabitats(inp, pops)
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
    inp.label = []
    base = DefaultInput()
    pops = base.population
    step = len(pops) / numberOfModels
    pops = [pops[int(i * step)] for i in range(numberOfModels)] + [pops[-1]]
    runs = []
    for iRun in range(inp.numberRuns):
        inp.changeParameters(iRun)
        habs = computeHabitats(inp, pops)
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

    quantities = [{"key": k, "label": l, "group": g, "unit": u} for k, l, g, u, _ in QUANTITIES]
    data = {"generated": time.strftime("%Y-%m-%d"), "params": params, "quantities": quantities,
            "scan": scan, "shapeScan": shapeScan, "sets": sets}
    with open(os.path.join(DOCS, "data.js"), "w", encoding="utf-8") as f:
        f.write("// generated by docs/build.py on %s - do not edit\n" % data["generated"])
        f.write("window.SH_DATA = ")
        json.dump(data, f, separators=(",", ":"), ensure_ascii=False)
        f.write(";\n")
    print("wrote docs/data.js in %.0f s" % (time.time() - t0))


if __name__ == "__main__":
    main()
