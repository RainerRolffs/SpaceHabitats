from helpers import ShapeType, LogRange, CoolantType, PlotHullGroundType


class DefaultInput:

    project = "default"  # a directory of this name is created, containing a copy of this input.py (and figures, if set in output.py)

    # Habitat:
    population = LogRange(numberOfModels=500, minValue=1e3/4e4, maxValue=1e18/4e4)  # [people], can be a number or list of numbers
    # (can be overriden by command-line arguments "--power", "--volume", or "--population")
    volumePerPerson = 1600  # [m³]
    powerPerPerson = 4e4  # [W]
    interiorMassPerPerson = 1e5  # [kg]
    insidePowerFraction = 1  # fraction of the habitat power inside the shielding

    # Geometry
    shapeType = ShapeType.Cylinder
    cylinderLengthToRotRadius = 1.3  # for Cylinder
    tubeRadiusToRotRadius = 0.1  # for Tube, DumbbellTube, and HalfTubeHalfDumbbell
    oblateMinorToRotRadius = 1  # for Oblate
    torusHabToRotRadius = 0.25  # for Torus
    dumbbellMinorToRotRadius = 0.1  # for Dumbbell, DumbbellTube, and HalfTubeHalfDumbbell
    dumbbellMajorToMinorRadius = 1  # for Dumbbell and DumbbellTube
    tubeMinToRotRadius = 0  # for HalfTubeHalfDumbbell, tube instead of major sphere, length from min to max
    tubeMaxToRotRadius = 1  # for HalfTubeHalfDumbbell

    # Gravity Distribution
    constantFloorHeight = 5  # part that is independent of radius [m]
    variableFloorHeight = 5  # part that grows with lower gravity [m]
    plotHullGround = PlotHullGroundType.plotHull  # plot either the hull, flat floors, or spiraling floors

    # Structural Integrity
    stressPerDensity = 1e5  # tensile stress per density of structural material [Nm/kg]
    airPressure = 0.4  # [bar=1e5Pa]
    maxGravity = 9.81  # [m/s²]
    distanceBetweenVerticalCables = 10  # [m]
    bridgeThickness = 1  # [m]

    # Energy Collection:
    solarDistance = 1  # distance to the Sun [AU=1.5e11m]
    shadedFraction = 0  # fraction of shading
    electricFraction = 0.25  # of habitat power
    electricEfficiency = 0.2  # efficiency of converting sunlight to electricity
    electricSurfaceDensity = 5  # [kg/m**2]
    concentrationFactor = 400
    outerReflectivity = 0.5  # of primary mirrors
    windowReflectivity = 0.3
    windowAbsorptivity = 0.05
    maxWindowTemperature = 500
    innerReflectivity = 0.99  # of channel mirrors
    surfaceIntensity = 500  # [W/m**2]
    lightSurfaceDensity = 1  # average surface density in light collectiom [kg/m**2]
    maxLightVolumeFraction = 0.2  # max. fraction of the habitat volume occupied by light channels
    maxCollectionToCoRotRadius = 1   # maximum size of the co-rotating collection system, as ratio of radius to co-rotational radius

    # Hull:
    hullSurfaceDensity = 5000  # [kg/m**2]
    hullDensity = 1000  # [kg/m**3]
    hullConductivity = 1  # [W/Km]
    hullSurfaceAbsorptivity = 0  # absorptivity of the outer hull surface
    gapThickness = 0.1  # [m]
    gapLocation = 0.1  # fraction of hull from the inside
    innerGapEmissivity = 0.9  #
    outerGapEmissivity = 0.9  #
    gapTransferCoeff = 5  # [W/Km**2]
    gapConductivity = 0.01  # [W/Km]

    # Coolant:
    coolantType = CoolantType.Liquid
    liquidDensity = 1000  # [kg/m**3] (only for Liquid)
    liquidHeatCapacity = 4280  # [J/kgK] (only for Liquid)
    vaporLatentHeat = 2.453e6  # [J/kg] (only for Vapor)

    # Habitat Temperature:
    minHabTemp = 273 + 12  # [K]
    maxHabTemp = 273 + 27  # [K]

    # Heat Absorption (Liquid and Vapor):
    tempDiffFlow = 20  # temperature difference between entering and leaving flow [K]
    minTempDiffHabCoolant = 5  # minimum temperature difference between habitat and coolant temperature [K]
    absorptionTransferCoeff = 20  # heat transfer coefficient between habitat air and cooling pipes [W/Km**2]
    absorptionSurfaceDensity = 3  # [kg/m**2]
    maxCoolantVolumeFraction = 0.2  # max. fraction of the habitat volume occupied by coolant

    # Heat Absorption (Air):
    outgoingRelativeHumidity = 0.8  # relative humidity of outgoing air
    innerSurfacePerPower = 0.01  # [m**2/W]
    windyVolumeFraction = 0.25  # fraction of the habitat volume occupied by airflow

    # Heat Emission:
    emissivity = 0.9  # emissivity of the radiator
    skyTemp = 3  # average temperature of counter-radiation [K]
    emissionSurfaceDensity = 5  # [kg/m**2]
    maxRadiatorToRotRadius = 2   # maximum ratio of radiator radius to rotational radius
    maxRadiatorToCorotRadius = 1   # maximum ratio of radiator radius to co-rotational radius

    # Friction:
    pumpEfficiency = 0.8  # efficiency of pump or fan
    minFrictionFactor = 0.005  # assumed minimum friction factor at very high Reynolds
    isFrictionOptimized = False  # if friction fractions are optimized or fixed
    absorptionFrictionFraction = 0.01  # fraction of the habitat power devoted to overcome friction in heat absorption (not for Air)
    connectionFrictionFraction = 0.01  # fraction of the habitat power devoted to overcome friction in heat connection
    emissionFrictionFraction = 0.01  # fraction of the habitat power devoted to overcome friction in heat emission
    maxFrictionFraction = 0.5  # maximum fraction of the habitat power devoted to overcome friction

    # multiple runs:
    numberRuns = 1  # set e.g. to 6 to compute examples with changeParameters
    # the following needs to be declared only if numberRuns > 1
    iRun = 0  # initialized

    def __init__(self):
        self.label = []  # one label per run, filled by changeParameters (per instance, not shared between input classes)

    def changeParameters(self, iRun):
        self.iRun = iRun


class Examples(DefaultInput):
    project = "Examples"
    numberRuns = 6

    def changeParameters(self, iRun):
        # only used if numberRuns > 1
        self.iRun = iRun
        self.hullSurfaceDensity = 5000
        if iRun == 0:
            self.hullSurfaceDensity = 500
            self.population = 1
            self.shapeType = ShapeType.Dumbbell
            self.label.append("XS - Dumbbell")
        elif iRun == 1:
            self.population = 100
            self.shapeType = ShapeType.Tube
            self.label.append("S - Tube")
        elif iRun == 2:
            self.population = 1e4
            self.shapeType = ShapeType.Torus
            self.label.append("M - Torus")
        elif iRun == 3:
            self.population = 1e6
            self.shapeType = ShapeType.DumbbellTube
            self.dumbbellMajorToMinorRadius = 2 ** (1/3)
            self.label.append("L - Asymmetric Dumbbell with Tube")
        elif iRun == 4:
            self.population = 1e8
            self.shapeType = ShapeType.Cylinder
            self.label.append("XL - Cylinder")
        elif iRun == 5:
            self.population = 6e6
            self.shapeType = ShapeType.Oblate
            self.label.append("Lowest mass - Sphere")


class ProposalInput(DefaultInput):
    project = "proposal"
    population = 1
    volumePerPerson = 450  # [m³]
    powerPerPerson = 8e4  # [W]
    interiorMassPerPerson = 5e4  # [kg]
    shapeType = ShapeType.HalfTubeHalfDumbbell
    dumbbellMinorToRotRadius = 0.02  # for Dumbbell and DumbbellTube and HalfTubeHalfDumbbell
    tubeMinToRotRadius = 0  # for HalfTubeHalfDumbbell
    tubeMaxToRotRadius = 0.17  # for HalfTubeHalfDumbbell
    constantFloorHeight = 1  # part that is independent of radius [m]
    variableFloorHeight = .33  # part that grows with lower gravity [m]
    plotHullGround = PlotHullGroundType.plotSpiralingGround  # plot either the hull, flat floors, or spiraling floors
    shadedFraction = 0.4  # fraction of shading
    electricFraction = 0.5  # of habitat power
    concentrationFactor = 1
    windowAbsorptivity = 0.1
    maxLightVolumeFraction = 1  # max. fraction of the habitat volume occupied by light channels
    hullSurfaceDensity = 50  # [kg/m**2]
    hullSurfaceAbsorptivity = 0.1  # absorptivity of the outer hull surface
    gapThickness = 0.01  # [m]
    gapLocation = 0.5  # fraction of hull from the inside
    coolantType = CoolantType.Air


class SizeInput(DefaultInput):  # base class for Small, Medium, Large
    numberRuns = 7

    def changeParameters(self, iRun):
        self.iRun = iRun
        self.maxGravity = 9.81
        if iRun == 0:  # Cylinder
            self.label.append("Cylinder")
        if iRun == 1:
            self.shapeType = ShapeType.Tube
            self.label.append("Tube")
        elif iRun == 2:
            self.shapeType = ShapeType.Oblate
            self.label.append("Oblate Spheroid")
        elif iRun == 3:
            self.shapeType = ShapeType.Torus
            self.label.append("Torus")
        elif iRun == 4:
            self.shapeType = ShapeType.Dumbbell
            self.label.append("Dumbbell")
        elif iRun == 5:
            self.shapeType = ShapeType.DumbbellTube
            self.tubeRadiusToRotRadius = 0.1
            self.label.append("Dumbbell with Tube")
        elif iRun == 6:
            self.shapeType = ShapeType.Dumbbell
            self.dumbbellMajorToMinorRadius = 2 ** (1 / 3)
            self.label.append("Asymmetric Dumbbell")


class SmallInput(SizeInput):
    project = "S"  # a directory of this name is created, containing this input.py
    population = 100
    cylinderLengthToRotRadius = 0.5  # for Cylinder
    oblateMinorToRotRadius = .25  # for Oblate
    torusHabToRotRadius = 0.1  # for Torus
    dumbbellMinorToRotRadius = 0.2  # for Dumbbell and DumbbellTube

    def changeParameters(self, iRun):
        SizeInput.changeParameters(self, iRun)
        if iRun in [0, 2]:
            self.maxGravity /= 2


class MediumInput(SizeInput):
    project = "M"  # a directory of this name is created, containing this input.py
    population = 1e4  # [people], can be a number or list of numbers
    tubeRadiusToRotRadius = 0.5  # for Tube and DumbbellTube
    oblateMinorToRotRadius = .5  # for Oblate
    dumbbellMinorToRotRadius = 0.25  # for Dumbbell and DumbbellTube


class LargeInput(SizeInput):
    project = "L"  # a directory of this name is created, containing this input.py
    population = 1e6  # [people], can be a number or list of numbers
    tubeRadiusToRotRadius = 0.5  # for Tube and DumbbellTube
    dumbbellMinorToRotRadius = 0.25  # for Dumbbell and DumbbellTube
