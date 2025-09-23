import os
import unittest
import itertools

from matplotlib import pyplot as plt
from helpers import ShapeType
from sketch import Sketch, PlotHullGroundType


class ShapeMock:
    shapeType = ShapeType.Cylinder
    rotationalRadius = 10
    oppositeRotationalRadius = 5
    cylinderLength = 20
    dumbbellMinorRadius = 2
    dumbbellMajorRadius = dumbbellMinorRadius * 2 ** (1 / 3)
    tubeMaxRadius = rotationalRadius
    tubeMinRadius = -.2*rotationalRadius
    tubeRadius = 5
    oblateRadius = 3
    torusHabRadius = 3
    variableFloorHeight = .2
    constantFloorHeight = 1
    plotHullGround = PlotHullGroundType.plotHull


class TestSketch(unittest.TestCase):
    def test_show_habitat_runs_and_creates_axes3d(self):
        sketch = Sketch(
            shape=ShapeMock,
            light_radius=18,
            collection_radius=20,
            emission_radius=.6,
            emission_length=1.2,
            corot_limit=33,
            groundRadii=[10, 9, 8, 3],
        )
        fig = sketch.show_habitat()
        # Draw once to make sure artists can render
        fig.canvas.draw()
        # Basic structural assertions
        axes = fig.get_axes()
        assert len(axes) >= 1
        # ensure at least one 3D axes exists
        assert any(getattr(ax, 'name', '') == '3d' for ax in axes)
        # Clean up
        plt.close(fig)

    VISUAL = os.getenv("VISUAL_TESTS") == "1"
    #VISUAL = True  # or simply set to True here
    @unittest.skipUnless(VISUAL, "Visual test is not executed automatically")
    def test_show_3dplots(self):
        figs = []
        for shapeType in ShapeType:
            for plotHullGroundType in PlotHullGroundType:
                shape = ShapeMock()
                shape.shapeType = shapeType
                shape.plotHullGround = plotHullGroundType
                if shapeType in [ShapeType.DumbbellTube, ShapeType.HalfTubeHalfDumbbell]:
                    shape.tubeRadius /= 5
                sketch = Sketch(
                    shape=shape,
                    light_radius=18,
                    collection_radius=20,
                    emission_radius=7,
                    emission_length=13,
                    corot_limit=23,
                    groundRadii=[10, 9, 8, 5, 3, 1],
                )
                fig = sketch.show_habitat()
                fig.suptitle(f"{shapeType.name} | ground={plotHullGroundType.name} ")
                figs.append(fig)

        # Show all at once for eyeballing
        plt.show()
        # (no asserts; this is purely visual)


if __name__ == '__main__':
    unittest.main()
