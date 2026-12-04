from helpers import ShapeType
from input import Input
import math


class Shape:
    def __init__(self, inp: Input, habVolume):
        self.habVolume = habVolume
        self.shapeType = inp.shapeType
        self.oppositeRotationalRadius = 0
        self.constantFloorHeight = inp.constantFloorHeight
        self.variableFloorHeight = inp.variableFloorHeight
        self.plotHullGround = inp.plotHullGround

        if inp.shapeType == ShapeType.Cylinder:
            self.rotationalRadius = (self.habVolume / inp.cylinderLengthToRotRadius / math.pi) ** (1 / 3)
            self.hullSurface = 2 * math.pi * self.rotationalRadius ** 2 * (1 + inp.cylinderLengthToRotRadius)
            self.crossSection = math.pi * self.rotationalRadius ** 2

        elif inp.shapeType == ShapeType.Tube:
            self.rotationalRadius = (self.habVolume / 2 / math.pi / inp.tubeRadiusToRotRadius ** 2) ** (1 / 3)
            self.hullSurface = 2 * math.pi * self.rotationalRadius ** 2 * (inp.tubeRadiusToRotRadius ** 2 + 2 * inp.tubeRadiusToRotRadius)
            self.crossSection = 4 * inp.tubeRadiusToRotRadius * self.rotationalRadius ** 2

        elif inp.shapeType == ShapeType.Oblate:
            self.rotationalRadius = (self.habVolume / inp.oblateMinorToRotRadius * 3 / 4 / math.pi) ** (1 / 3)
            if inp.oblateMinorToRotRadius < 1:
                aspectFactor = (1 - inp.oblateMinorToRotRadius ** 2) ** .5  # eccentricity
                self.hullSurface = math.pi * self.rotationalRadius ** 2 * (2 + inp.oblateMinorToRotRadius ** 2 / aspectFactor * math.log((1 + aspectFactor) / (1 - aspectFactor)))
            else:
                self.hullSurface = 4 * math.pi * self.rotationalRadius ** 2
            self.crossSection = math.pi * self.rotationalRadius ** 2

        elif inp.shapeType == ShapeType.Torus:
            self.rotationalRadius = (self.habVolume / inp.torusHabToRotRadius ** 2 / (1 - inp.torusHabToRotRadius) / 2 / math.pi ** 2) ** (1 / 3)
            self.hullSurface = 4 * math.pi ** 2 * self.rotationalRadius ** 2 * inp.torusHabToRotRadius * (1 - inp.torusHabToRotRadius)
            self.crossSection = math.pi * self.rotationalRadius ** 2 * (1 - (1 - 2 * inp.torusHabToRotRadius) ** 2)

        elif (inp.shapeType == ShapeType.Dumbbell) or (inp.shapeType == ShapeType.DumbbellTube):
            self.rotationalRadius = 1 / inp.dumbbellMinorToRotRadius * (self.habVolume * 3 / 4
                                                    / math.pi / (1 + inp.dumbbellMajorToMinorRadius ** 3)) ** (1 / 3)
            self.massRatio = (inp.hullSurfaceDensity + inp.interiorMassPerPerson / inp.volumePerPerson / 3 * inp.dumbbellMinorToRotRadius * self.rotationalRadius) \
                / (inp.hullSurfaceDensity * inp.dumbbellMajorToMinorRadius ** 2 + inp.interiorMassPerPerson / inp.volumePerPerson / 3
                * inp.dumbbellMajorToMinorRadius ** 3 * inp.dumbbellMinorToRotRadius * self.rotationalRadius)

            if inp.shapeType == ShapeType.Dumbbell:
                self.oppositeRotationalRadius = (inp.dumbbellMajorToMinorRadius * inp.dumbbellMinorToRotRadius + self.massRatio * (
                        1 - inp.dumbbellMinorToRotRadius)) * self.rotationalRadius
                self.hullSurface = 4 * math.pi * self.rotationalRadius ** 2 * inp.dumbbellMinorToRotRadius ** 2 * (1 + inp.dumbbellMajorToMinorRadius ** 2)
                self.crossSection = self.hullSurface / 4

            elif inp.shapeType == ShapeType.DumbbellTube:
                self.tubeLengthToRotRadius = 1 + self.massRatio - inp.dumbbellMinorToRotRadius * (2 + inp.dumbbellMajorToMinorRadius + self.massRatio)
                denominator = 4 * math.pi / 3 * (1 + inp.dumbbellMajorToMinorRadius ** 3) * inp.dumbbellMinorToRotRadius ** 3 \
                    + math.pi * inp.tubeRadiusToRotRadius ** 2 * self.tubeLengthToRotRadius
                self.rotationalRadius = (self.habVolume / denominator) ** (1 / 3)
                self.oppositeRotationalRadius = (inp.dumbbellMajorToMinorRadius * inp.dumbbellMinorToRotRadius + self.massRatio * (
                            1 - inp.dumbbellMinorToRotRadius)) * self.rotationalRadius
                self.hullSurface = 2 * math.pi * self.rotationalRadius ** 2 * ( 2 * inp.dumbbellMinorToRotRadius ** 2 * (1 + inp.dumbbellMajorToMinorRadius ** 2)
                                + inp.tubeRadiusToRotRadius * self.tubeLengthToRotRadius - inp.tubeRadiusToRotRadius ** 2)
                self.crossSection = self.rotationalRadius ** 2 * (math.pi * inp.dumbbellMinorToRotRadius ** 2 * (1 + inp.dumbbellMajorToMinorRadius ** 2)
                    + 2 * inp.tubeRadiusToRotRadius * self.tubeLengthToRotRadius)

        elif inp.shapeType == ShapeType.HalfTubeHalfDumbbell:
            if abs(inp.tubeMaxToRotRadius) <= abs(inp.tubeMinToRotRadius):
                raise Exception("tubeMaxToRotRadius must be larger than tubeMinToRotRadius")
            # massratio = (1 - inp.dumbbellMinorToRotRadius) / (inp.tubeMaxToRotRadius + inp.tubeMinToRotRadius) * 2
            tubeToRotRadius = (8 * (1 - inp.dumbbellMinorToRotRadius) * inp.dumbbellMinorToRotRadius ** 3
                / 3 / (inp.tubeMaxToRotRadius - inp.tubeMinToRotRadius) / (inp.tubeMaxToRotRadius + inp.tubeMinToRotRadius)) ** .5

            self.rotationalRadius = (self.habVolume / (4 / 3 * math.pi * inp.dumbbellMinorToRotRadius ** 3 +
                     math.pi * tubeToRotRadius ** 2 * (inp.tubeMaxToRotRadius - inp.tubeMinToRotRadius))) ** (1 / 3)
            self.tubeRadius = self.rotationalRadius * tubeToRotRadius
            self.tubeMaxRadius = inp.tubeMaxToRotRadius * self.rotationalRadius
            self.tubeMinRadius = inp.tubeMinToRotRadius * self.rotationalRadius
            self.hullSurface = 2 * math.pi * self.rotationalRadius ** 2 * (tubeToRotRadius ** 2
                    + tubeToRotRadius * (inp.tubeMaxToRotRadius - inp.tubeMinToRotRadius) + 2 * inp.dumbbellMinorToRotRadius ** 2)
            self.crossSection = self.rotationalRadius ** 2 * (2 * tubeToRotRadius * (inp.tubeMaxToRotRadius - inp.tubeMinToRotRadius)
                                                              + math.pi * inp.dumbbellMinorToRotRadius ** 2)
        else:
            raise ValueError()
        if (inp.shapeType in [ShapeType.Dumbbell, ShapeType.DumbbellTube]) and self.oppositeRotationalRadius > self.rotationalRadius:
            raise Exception("Dumbbell too asymmetric")
        self.cylinderLength = self.rotationalRadius * inp.cylinderLengthToRotRadius
        if inp.shapeType != ShapeType.HalfTubeHalfDumbbell:
            self.tubeRadius = self.rotationalRadius * inp.tubeRadiusToRotRadius
        self.oblateRadius = self.rotationalRadius * inp.oblateMinorToRotRadius
        self.torusHabRadius = self.rotationalRadius * inp.torusHabToRotRadius
        self.dumbbellMinorRadius = self.rotationalRadius * inp.dumbbellMinorToRotRadius
        self.dumbbellMajorRadius = self.dumbbellMinorRadius * inp.dumbbellMajorToMinorRadius

        self.hullMass = self.hullSurface * inp.hullSurfaceDensity
        self.hullVolume = self.hullSurface * (inp.hullSurfaceDensity / inp.hullDensity + inp.gapThickness)
        self.airMass = self.habVolume * inp.airPressure * 1.2
        self.interiorMass = max(self.airMass, self.habVolume / inp.volumePerPerson * inp.interiorMassPerPerson)
