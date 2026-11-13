import math
import unittest

import optimizer
from habitat import Habitat
from helpers import ShapeType, CoolingHelper
from input import Input
from predefinedInputs import DefaultInput, Examples, SmallInput


class TestHabitat(unittest.TestCase):

    def setUp(self):
        self.inp = DefaultInput()
        self.inp.constantFloorHeight = 1
        self.inp.variableFloorHeight = 0

    def test_habitat(self):
        res = Habitat(self.inp, 1e10, .01, .01, .01)
        self.assertAlmostEqual(math.log10(res.totalCoolingMass), 8.964883982294, 12)

    def test_flow_temperature_difference_below_habitat_range(self):
        self.inp.tempDiffFlow = 10  # less than maxHabTemp - minHabTemp = 15
        cooling = CoolingHelper(self.inp)
        self.assertAlmostEqual(cooling.incomingTemp, self.inp.minHabTemp - self.inp.minTempDiffHabCoolant)
        self.assertAlmostEqual(cooling.outgoingTemp, cooling.incomingTemp + 10)
        res = Habitat(self.inp, 1e10, .01, .01, .01)
        self.assertGreater(res.totalCoolingMass, 0)

    def test_optimizer(self):
        self.inp.isFrictionOptimized = True
        fixed = Habitat(self.inp, 1e10, .01, .01, .01)
        res = optimizer.getOptimizedResult(self.inp, 1e10, fixed.hullPowerPerSurface)
        self.assertLess(res.totalCoolingMass, fixed.totalCoolingMass)

    def test_optimizer_without_cooling(self):
        self.inp.concentrationFactor = 1  # no window cooling, and a habitat this small loses all heat through its hull
        fixed = Habitat(self.inp, 1e3, .01, .01, .01)
        self.assertEqual(fixed.coolingPower, 0)
        res = optimizer.getOptimizedResult(self.inp, 1e3, fixed.hullPowerPerSurface)
        self.assertEqual(res.coolingPower, 0)
        self.assertEqual(res.totalCoolingMass, 0)

    def test_labels_are_not_shared_between_inputs(self):
        examples, small = Examples(), SmallInput()
        examples.changeParameters(0)
        small.changeParameters(0)
        self.assertEqual(examples.label, ["XS - Dumbbell"])
        self.assertEqual(small.label, ["Cylinder"])
        self.assertEqual(DefaultInput().label, [])

    def test_shape_gravity(self):
        self.are_shape_gravity_consistent(ShapeType.Cylinder)
        self.are_shape_gravity_consistent(ShapeType.Tube)
        self.are_shape_gravity_consistent(ShapeType.Oblate)
        self.are_shape_gravity_consistent(ShapeType.Torus)
        self.are_shape_gravity_consistent(ShapeType.Dumbbell)
        self.are_shape_gravity_consistent(ShapeType.DumbbellTube)

    def test_asym(self):
        self.inp.dumbbellMajorToMinorRadius = 3
        self.are_shape_gravity_consistent(ShapeType.Dumbbell)
        self.are_shape_gravity_consistent(ShapeType.DumbbellTube)

    def are_shape_gravity_consistent(self, shape_type: ShapeType):
        self.inp.shapeType = shape_type
        hab = Habitat(self.inp, 1e10, .01, .01, .01)
        volumeGravToShapeRatio = sum(hab.gravity.floorVolumes) / hab.shape.habVolume
        hullGravToShapeRatio = (sum(hab.gravity.hullAreas) + hab.gravity.extraHullArea) / hab.shape.hullSurface
        self.assertLess(abs(1 - volumeGravToShapeRatio), 0.1)
        self.assertLess(abs(1 - hullGravToShapeRatio), 0.1)

