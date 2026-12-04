# Interface between the model and the website.
# Used by docs/build.py, which writes the data of the results page, and by the playground, which runs the model in the browser.
# Only the standard library and the model modules are imported here (no matplotlib, no numpy).
import enum
import hashlib
import math

import optimizer
from habitat import Habitat
from hullTransfer import HullTransfer
from helpers import ShapeType
from predefinedInputs import DefaultInput
from shape import Shape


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


def runResult(hab, inp):
    """What the pages show for one habitat. docs/build.py stores this per run, compute() returns it."""
    f, reports = flags(hab)
    return {"shape": inp.shapeType.name, "results": results(hab), "flags": f, "reports": reports,
            "gravity": gravityDistribution(hab, inp), "maxGravity": inp.maxGravity}


# ---------------------------------------------------------------- limits of the size scan
def scanLimits(habs):
    """Structured version of Output.print_Limits."""
    checks = [
        ("Hull mass exceeds interior mass", "below", lambda h: h.shape.hullMass < h.shape.interiorMass, True),
        ("Rotation rate exceeds 3 rpm", "below", lambda h: h.structure.rotationRate_rpm < 3, True),
        ("Natural cooling through the hull is no longer sufficient", "above", lambda h: h.insidePower > h.hullPower, False),
        ("Complete cooling is no longer possible", "above", lambda h: not h.isCoolingPossible, False),
        ("PV can no longer fully co-rotate", "above", lambda h: h.structure.coRotationalElectricFraction < 1, False),
        ("Mirrors can no longer fully co-rotate", "above", lambda h: getattr(h.structure, "coRotationalLightFraction", 1) < 1, False),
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


# ---------------------------------------------------------------- model runs
def hullPowerPerSurface(inp, pop):
    """The power the hull transmits per surface, which main.computeSizes takes from the first size for all sizes."""
    tempShape = Shape(inp, pop * inp.volumePerPerson)
    return HullTransfer(inp, tempShape.crossSection / tempShape.hullSurface).powerPerSurface


def computeHabitats(inp, pops, skipErrors=False, hullPower=None):
    """The habitats of one input for a list of populations, computed like main.computeSizes.
    With skipErrors, a size the model cannot compute (e.g. "Dumbbell too asymmetric") gives None instead of an exception.
    hullPower: the result of hullPowerPerSurface, if pops is only a part of the sizes of a scan."""
    try:
        hullPowerPerSurface_ = hullPower if hullPower is not None else hullPowerPerSurface(inp, pops[0])
    except Exception:
        if not skipErrors:
            raise
        return [None] * len(pops)
    habs = []
    for pop in pops:
        power = pop * inp.powerPerPerson
        try:
            if inp.isFrictionOptimized:
                habs.append(optimizer.getOptimizedResult(inp, power, hullPowerPerSurface_))
            else:
                habs.append(Habitat(inp, power, inp.absorptionFrictionFraction, inp.connectionFrictionFraction,
                                    inp.emissionFrictionFraction, hullPowerPerSurface_))
        except Exception:
            if not skipErrors:
                raise
            habs.append(None)
    return habs


SCAN_FLAGS = ("coolingPossible", "completeLighting", "naturalCooling")


def scanSeries(habs):
    """What the charts of a size scan need: {"series": {quantity key: [one value per habitat]}, "flags": {flag: [...]}}.
    A size the model could not compute (None) gives None in every list."""
    series = {key: [] for key, *_ in QUANTITIES}
    flagSeries = {key: [] for key in SCAN_FLAGS}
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
    return {"series": series, "flags": flagSeries}


# ---------------------------------------------------------------- parameters
NOT_PARAMETERS = ("project", "numberRuns", "iRun", "label")
PARAMETER_NAMES = [name for name, value in vars(DefaultInput).items()
                   if not name.startswith("_") and not callable(value) and name not in NOT_PARAMETERS]
DEFAULT_POPULATION = 1e4  # DefaultInput holds a list of populations for the size scan; one habitat needs one number


class ParameterError(Exception):
    """An input value that cannot be used. Names the parameter."""

    def __init__(self, parameter, message):
        Exception.__init__(self, message)
        self.parameter = parameter


def convertValue(name, value):
    """Converts a value from the page (number, enum member name, boolean) to what the model expects."""
    if name not in PARAMETER_NAMES:
        raise ParameterError(name, "%s is not an input parameter" % name)
    default = getattr(DefaultInput, name)
    if isinstance(default, enum.Enum):
        if isinstance(value, type(default)):
            return value
        try:
            return type(default)[value]
        except KeyError:
            raise ParameterError(name, "%s must be one of %s" % (name, ", ".join(m.name for m in type(default))))
    if isinstance(default, bool):
        if isinstance(value, bool):
            return value
        if value in ("true", "false"):
            return value == "true"
        raise ParameterError(name, "%s must be true or false" % name)
    if isinstance(value, bool):
        raise ParameterError(name, "%s must be a number" % name)
    try:
        number = float(value)
    except (TypeError, ValueError):
        raise ParameterError(name, "%s must be a number" % name)
    if math.isnan(number) or math.isinf(number):
        raise ParameterError(name, "%s must be a finite number" % name)
    if name == "population" and number <= 0:
        raise ParameterError(name, "population must be positive")
    return number


def make_input(params):
    """A DefaultInput with the given parameters set. Enum values are given by their member names.
    Without a population, the habitat has DEFAULT_POPULATION people."""
    inp = DefaultInput()
    inp.population = DEFAULT_POPULATION
    for name, value in params.items():
        setattr(inp, name, convertValue(name, value))
    return inp


def checkInput(inp):
    """Refuses combinations of inputs that the model cannot handle. The first two would keep it computing forever."""
    if inp.variableFloorHeight < 0:
        raise ParameterError("variableFloorHeight", "variableFloorHeight must not be negative")
    if inp.constantFloorHeight + inp.variableFloorHeight <= 0:
        raise ParameterError("constantFloorHeight", "Floors need a height: constantFloorHeight plus variableFloorHeight must be positive")
    if inp.maxHabTemp <= inp.minHabTemp:
        raise ParameterError("maxHabTemp", "maxHabTemp must be higher than minHabTemp")
    if inp.windowReflectivity + inp.windowAbsorptivity >= 1:
        raise ParameterError("windowAbsorptivity", "windowReflectivity and windowAbsorptivity must add up to less than 1")


def input_params(inp):
    """The inverse of make_input: all parameters of an input object as plain values.
    A list of populations is left out."""
    params = {}
    for name in PARAMETER_NAMES:
        value = getattr(inp, name)
        if isinstance(value, list):
            continue
        params[name] = value.name if isinstance(value, enum.Enum) else value
    return params


# ---------------------------------------------------------------- one habitat for the playground
def hullHalfHeight(shape):
    """Half the extent of the hull along the rotation axis (Sketch.minZ)."""
    t = shape.shapeType
    if t == ShapeType.Cylinder:
        return shape.cylinderLength / 2
    if t == ShapeType.Tube:
        return shape.tubeRadius
    if t == ShapeType.Oblate:
        return shape.oblateRadius
    if t == ShapeType.Torus:
        return shape.torusHabRadius
    if t == ShapeType.Dumbbell:
        return max(shape.dumbbellMinorRadius, shape.dumbbellMajorRadius)
    if t == ShapeType.DumbbellTube:
        return max(shape.dumbbellMinorRadius, shape.dumbbellMajorRadius, shape.tubeRadius)
    return max(shape.dumbbellMinorRadius, shape.tubeRadius)  # HalfTubeHalfDumbbell


# everything geometry.py reads from a Shape, apart from its type and plotHullGround
GEOMETRY_SHAPE_FIELDS = ("rotationalRadius", "oppositeRotationalRadius", "cylinderLength", "tubeRadius", "tubeMinRadius",
                         "tubeMaxRadius", "oblateRadius", "torusHabRadius", "dumbbellMinorRadius", "dumbbellMajorRadius",
                         "constantFloorHeight", "variableFloorHeight")


def geometryKey(hab, inp):
    """A short text that is the same for two habitats exactly when geometry() gives the same parts for them.
    The page asks for new meshes only when it changes: many parameters change results, but not the shapes."""
    shape = hab.shape
    values = [shape.shapeType.name, shape.plotHullGround.name]
    values += [getattr(shape, name, None) for name in GEOMETRY_SHAPE_FIELDS]
    values += [hab.lightRadius, hab.collectionRadius, hab.emission.emissionRadius, hab.connection.emissionLength,
               hab.structure.coRotationalRadius, inp.maxCollectionToCoRotRadius]
    values += list(hab.gravity.groundRadii)
    return hashlib.md5(repr([v if isinstance(v, str) or v is None else float(v) for v in values]).encode()).hexdigest()[:16]


def scene(hab, inp):
    """Sizes the 3D view and the flight mode need, in metres and 1/s, not rounded, and the key of the geometry."""
    halfHeight = hullHalfHeight(hab.shape)
    s = {
        "rotationRate": hab.structure.rotationRate,
        "rotationalRadius": hab.shape.rotationalRadius,
        "coRotationalRadius": hab.structure.coRotationalRadius,
        "lightRadius": hab.lightRadius,
        "collectionRadius": hab.collectionRadius,
        "emissionRadius": hab.emission.emissionRadius,
        "emissionLength": hab.connection.emissionLength,
        "hullHalfHeight": halfHeight,  # the hull ends this far from the centre along the rotation axis
        # a sphere around the centre that holds hull, mirrors (a paraboloid half as deep as its radius), PV ring and radiator
        "boundingRadius": max(math.hypot(hab.shape.rotationalRadius, halfHeight),
                              math.hypot(hab.collectionRadius, hab.lightRadius / 2),
                              math.hypot(hab.emission.emissionRadius, halfHeight + hab.connection.emissionLength)),
    }
    for key, value in s.items():
        value = float(value)
        s[key] = None if math.isnan(value) or math.isinf(value) else value
    s["geometryKey"] = geometryKey(hab, inp)
    return s


PARAMETER_HINTS = {  # known messages of the model, and the input most likely behind them
    "Dumbbell too asymmetric": "dumbbellMajorToMinorRadius",
    "tubeMaxToRotRadius must be larger than tubeMinToRotRadius": "tubeMaxToRotRadius",
}


def errorInfo(e):
    message = str(e)
    hint = getattr(e, "parameter", None) or PARAMETER_HINTS.get(message)
    if hint is None:  # an error from inside the model, e.g. a division by zero
        message = "The model has no solution for these parameters (%s)" % (type(e).__name__ + (": " + message if message else ""))
    return {"type": type(e).__name__, "message": message, "parameterHint": hint}


def makeGeometry(inp, hab, resolution=None, ground=None, split=True):
    """The geometry.Geometry of a computed habitat. numpy is only imported here, so compute() works without it."""
    from geometry import Geometry
    splitRadius = inp.maxCollectionToCoRotRadius * hab.structure.coRotationalRadius if split else None
    return Geometry(shape=hab.shape, light_radius=hab.lightRadius, collection_radius=hab.collectionRadius,
                    emission_radius=hab.emission.emissionRadius, emission_length=hab.connection.emissionLength,
                    corot_limit=hab.structure.coRotationalRadius, groundRadii=hab.gravity.groundRadii,
                    resolution=resolution, ground=ground, split_radius=splitRadius)


def geometry(params, resolution=96, ground=None):
    """The habitat as triangle meshes and lines for a 3D view. Never raises, like compute().
    resolution: segments around a full circle. ground: a member name of PlotHullGroundType, or None for the parameter plotHullGround.
    Returns {"ok": True, "parts": [...], "triangles": total, "key": geometryKey} with one dict per part:
      name, group (hull, floors, mirror, pv, radiator, cable, helper), kind (surface or line),
      positions (flat float32 array: x, y, z per point, in metres), indices (flat uint32 array: three per triangle; None for a line),
      color [r, g, b], opacity, corotating, helper, dashed.
    Mirrors and photovoltaics are split at the largest radius that co-rotates. Parts that are cut away entirely are left out.
    All flat floors come as the one part "floors", because a large habitat has hundreds of them."""
    try:
        resolution = int(resolution)
        if not 8 <= resolution <= 512:
            raise ParameterError("resolution", "The resolution must be between 8 and 512")
        inp = make_input(params)
        checkInput(inp)
        hab = computeHabitats(inp, [inp.population])[0]
        groundType = convertValue("plotHullGround", ground) if ground is not None else None
        parts, triangles = [], 0
        for part in makeGeometry(inp, hab, resolution, groundType).parts():
            positions, indices = part.mesh()
            if part.kind == "surface":
                if len(indices) == 0:
                    continue
                triangles += len(indices)
            parts.append({"name": part.name, "group": part.group, "kind": part.kind,
                          "positions": positions.ravel(), "indices": None if indices is None else indices.ravel(),
                          "color": list(part.color), "opacity": part.opacity, "corotating": part.corotating,
                          "helper": part.helper, "dashed": part.dashed})
        return {"ok": True, "parts": parts, "triangles": triangles, "key": geometryKey(hab, inp)}
    except Exception as e:
        return {"ok": False, "error": errorInfo(e)}


MAX_SCAN_SIZES = 1000


class Scan:
    """A size scan of one input in pieces, so that whoever runs it can do other things in between:
    the playground's worker answers other requests between two pieces and drops a scan that is no longer wanted.
    The pieces together are exactly what computeHabitats gives for all populations at once.

    scan = Scan(params, populations)    raises what make_input and the shape raise; the parameter population is not used
    scan.info()                         {"ok": True, "total", "range": {"population" | "habPower" | "habVolume": [min, max]}}
    scan.step(count)                    computes the next sizes and returns
        {"ok": True, "start": index of the first new size, "computed", "total", "done",
         "series", "flags": of the new sizes, as scanSeries gives them, "limits": scanLimits of all sizes so far}
    """

    def __init__(self, params, populations):
        self.inp = make_input(params)
        checkInput(self.inp)
        try:
            self.populations = sorted(float(p) for p in populations)
        except (TypeError, ValueError):
            raise ParameterError("population", "The sizes of the scan must be numbers")
        if not 1 <= len(self.populations) <= MAX_SCAN_SIZES:
            raise ParameterError("population", "A scan has between 1 and %d sizes" % MAX_SCAN_SIZES)
        if not all(0 < p < float("inf") for p in self.populations):
            raise ParameterError("population", "The sizes of the scan must be positive")
        self.hullPower = hullPowerPerSurface(self.inp, self.populations[0])
        self.habs = []

    def info(self):
        lo, hi = self.populations[0], self.populations[-1]
        return {"ok": True, "total": len(self.populations),
                "range": {"population": [lo, hi], "habPower": [lo * self.inp.powerPerPerson, hi * self.inp.powerPerPerson],
                          "habVolume": [lo * self.inp.volumePerPerson, hi * self.inp.volumePerPerson]}}

    def step(self, count):
        start = len(self.habs)
        new = computeHabitats(self.inp, self.populations[start:start + max(1, int(count))], skipErrors=True, hullPower=self.hullPower)
        self.habs += new
        out = {"ok": True, "start": start, "computed": len(self.habs), "total": len(self.populations),
               "done": len(self.habs) >= len(self.populations)}
        out.update(scanSeries(new))
        out["limits"] = scanLimits(self.habs)
        return out


def scan_chunk(params, populations):
    """A size scan in one piece: Scan(params, populations).step(all). Never raises, like compute()."""
    try:
        return Scan(params, populations).step(len(populations))
    except Exception as e:
        return {"ok": False, "error": errorInfo(e)}


def compute(params):
    """One habitat from a dict of parameters, as plain data for the page. Never raises:
    an input the model cannot handle gives {"ok": False, "error": {"type", "message", "parameterHint"}}."""
    try:
        inp = make_input(params)
        checkInput(inp)
        hab = computeHabitats(inp, [inp.population])[0]
        out = {"ok": True}
        out.update(runResult(hab, inp))
        out["scene"] = scene(hab, inp)
        return out
    except Exception as e:
        return {"ok": False, "error": errorInfo(e)}
