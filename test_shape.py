import unittest
from shape import Shape
from input import Input
from helpers import ShapeType
import math


class TestShape(unittest.TestCase):
    def setUp(self):
        # Common setup logic
        self.common_habVolume = 100
        self.inp = Input()
        self.inp.powerPerPerson = 1
        self.inp.volumePerPerson = 1
        self.inp.hullSurfaceDensity = 0.1
        self.inp.hullDensity = 1
        self.inp.gapThickness = 0.01
        self.inp.interiorMassPerPerson = 0.2
        self.inp.airPressure = 1

    def test_cylinder_shape(self):
        self.inp.shapeType = ShapeType.Cylinder
        self.inp.cylinderLengthToRotRadius = 0.5
        shape = Shape(self.inp, self.common_habVolume)
        self.assertAlmostEqual(shape.rotationalRadius, 4, 1)
        self.assertAlmostEqual(shape.hullSurface, 150, 0)
        self.assertAlmostEqual(shape.crossSection, 50, 0)

        self.assertAlmostEqual(shape.hullMass, 15, 0)
        self.assertAlmostEqual(shape.hullVolume, 17, 0)
        self.assertAlmostEqual(shape.airMass, 120, 0)
        self.assertAlmostEqual(shape.interiorMass, 120, 0)

    def test_tube_shape(self):
        self.inp.shapeType = ShapeType.Tube
        self.inp.tubeRadiusToRotRadius = 0.2
        shape = Shape(self.inp, self.common_habVolume)
        self.assertAlmostEqual(shape.rotationalRadius, 7.4, 1)
        self.assertAlmostEqual(shape.hullSurface, 150, 0)
        self.assertAlmostEqual(shape.crossSection, 43, 0)

    def test_oblate_shape(self):
        self.inp.shapeType = ShapeType.Oblate
        self.inp.oblateMinorToRotRadius = 0.5
        shape = Shape(self.inp, self.common_habVolume)
        self.assertAlmostEqual(shape.rotationalRadius, 3.6, 1)
        self.assertAlmostEqual(shape.hullSurface, 114, 0)
        self.assertAlmostEqual(shape.crossSection, 41, 0)

        # the surface of an oblate spheroid with semi-axes R, R, c: 2 pi R^2 (1 + (1 - e^2) / e artanh e), e^2 = 1 - c^2 / R^2
        for ratio in (0.1, 0.25, 0.9, 0.999):
            self.inp.oblateMinorToRotRadius = ratio
            shape = Shape(self.inp, self.common_habVolume)
            e = math.sqrt(1 - ratio ** 2)
            exact = 2 * math.pi * shape.rotationalRadius ** 2 * (1 + (1 - e ** 2) / e * math.atanh(e))
            self.assertAlmostEqual(shape.hullSurface / exact, 1, 9)

    def test_torus_shape(self):
        self.inp.shapeType = ShapeType.Torus
        self.inp.torusHabToRotRadius = 0.25
        shape = Shape(self.inp, self.common_habVolume)
        self.assertAlmostEqual(shape.rotationalRadius, 4.8, 1)
        self.assertAlmostEqual(shape.hullSurface, 168, 0)
        self.assertAlmostEqual(shape.crossSection, 53, 0)

    def test_symmetric_dumbbell_shape(self):
        self.inp.shapeType = ShapeType.Dumbbell
        self.inp.dumbbellMinorToRotRadius = 0.25
        self.inp.dumbbellMajorToMinorRadius = 1
        shape = Shape(self.inp, self.common_habVolume)
        self.assertAlmostEqual(shape.rotationalRadius, 9.1, 1)
        self.assertAlmostEqual(shape.hullSurface, 131, 0)
        self.assertAlmostEqual(shape.crossSection, 32.8, 1)

    def test_asymmetric_dumbbell_shape(self):
        self.inp.shapeType = ShapeType.Dumbbell
        self.inp.dumbbellMinorToRotRadius = 0.25
        self.inp.dumbbellMajorToMinorRadius = 2
        shape = Shape(self.inp, self.common_habVolume)
        self.assertAlmostEqual(shape.rotationalRadius, 5.5, 1)
        self.assertAlmostEqual(shape.hullSurface, 120, 0)
        self.assertAlmostEqual(shape.crossSection, 30, 0)

    def test_dumbbell_tube_shape(self):
        self.inp.shapeType = ShapeType.DumbbellTube
        self.inp.dumbbellMinorToRotRadius = 0.25
        self.inp.dumbbellMajorToMinorRadius = 1.2
        self.inp.tubeRadiusToRotRadius = 0.1
        shape = Shape(self.inp, self.common_habVolume)
        self.assertAlmostEqual(shape.rotationalRadius, 7.9, 1)
        self.assertAlmostEqual(shape.tubeLengthToRotRadius, 2/3, 1)
        self.assertAlmostEqual(shape.hullSurface, 143, 0)
        self.assertAlmostEqual(shape.crossSection, 38.6, 1)

    def test_exception_handling(self):
        with self.assertRaises(ValueError):
            self.inp.shapeType = 'unknown'
            habPower = 100
            Shape(self.inp, habPower)


if __name__ == '__main__':
    unittest.main()
