import os
import re
import unittest

import numpy as np

import webapi
from geometry import Geometry, Part, cellsWithAllCorners
from helpers import ShapeType, PlotHullGroundType
from predefinedInputs import DefaultInput, Examples, SmallInput, MediumInput, LargeInput, ProposalInput

TRIANGLE_BUDGET = 300000
RESOLUTION = 96


def shapeCases():
    """Parameters for every shape type at three sizes, plus the proposal, which is the half tube with half dumbbell."""
    for shapeType in ShapeType:
        for population in [100, 1e4, 1e6]:
            params = {"shapeType": shapeType.name, "population": population}
            if shapeType == ShapeType.HalfTubeHalfDumbbell:
                params.update({"dumbbellMinorToRotRadius": 0.02, "tubeMaxToRotRadius": 0.17})
            yield "%s %g" % (shapeType.name, population), params
    yield "proposal", webapi.input_params(ProposalInput())


def presetCases():
    for cls in [DefaultInput, Examples, SmallInput, MediumInput, LargeInput, ProposalInput]:
        inp = cls()
        if isinstance(inp.population, list):
            inp.population = webapi.DEFAULT_POPULATION
        for iRun in range(inp.numberRuns):
            if inp.numberRuns > 1:
                inp.changeParameters(iRun)
            yield "%s run %d" % (cls.__name__, iRun), webapi.input_params(inp)


def habitat(params):
    inp = webapi.make_input(params)
    return inp, webapi.computeHabitats(inp, [inp.population])[0]


class TestMeshes(unittest.TestCase):

    def checkScene(self, params, ground):
        scene = webapi.geometry(params, RESOLUTION, ground.name)
        self.assertTrue(scene["ok"], scene.get("error"))
        inp, hab = habitat(params)
        geo = webapi.makeGeometry(inp, hab)
        R, halfHeight = hab.shape.rotationalRadius, geo.minZ()
        names = [p["name"] for p in scene["parts"]]
        self.assertEqual(len(names), len(set(names)), "part names are unique")
        triangles = 0
        for p in scene["parts"]:
            positions = p["positions"]
            self.assertEqual(positions.dtype, np.float32)
            self.assertEqual(len(positions) % 3, 0)
            self.assertTrue(np.all(np.isfinite(positions)), p["name"])
            self.assertEqual(len(p["color"]), 3)
            xyz = positions.reshape(-1, 3)
            if p["kind"] == "line":
                self.assertIsNone(p["indices"])
                self.assertGreaterEqual(len(xyz), 2)
                continue
            indices = p["indices"]
            self.assertEqual(indices.dtype, np.uint32)
            self.assertEqual(len(indices) % 3, 0)
            self.assertGreater(len(indices), 0, p["name"])
            self.assertLess(int(indices.max()), len(xyz), p["name"])
            self.assertEqual(len(np.unique(indices)), len(xyz), "%s has no unused points" % p["name"])
            triangles += len(indices) // 3
            # the bounding box follows from the radii of the model
            radius = np.hypot(xyz[:, 0], xyz[:, 1]).max()
            height = np.abs(xyz[:, 2]).max()
            tolerance = 1e-4 * max(R, hab.collectionRadius)
            if p["group"] in ["hull", "floors"]:
                self.assertLessEqual(radius, R + tolerance, p["name"])
                self.assertLessEqual(height, halfHeight + tolerance, p["name"])
            elif p["group"] in ["mirror", "pv"]:
                self.assertLessEqual(radius, max(hab.collectionRadius, R) * 1.5 + tolerance, p["name"])
            elif p["group"] == "radiator":
                self.assertLessEqual(radius, hab.emission.emissionRadius + tolerance, p["name"])
                self.assertLessEqual(height, halfHeight + hab.connection.emissionLength + tolerance, p["name"])
        self.assertEqual(triangles, scene["triangles"])
        self.assertLessEqual(triangles, TRIANGLE_BUDGET)
        self.assertIn("axis", names)
        self.assertIn("corot_limit", names)
        return scene, hab, geo

    def test_all_shapes_and_grounds(self):
        for name, params in shapeCases():
            for ground in PlotHullGroundType:
                with self.subTest(name + " " + ground.name):
                    scene, hab, geo = self.checkScene(params, ground)
                    groups = {p["group"] for p in scene["parts"]}
                    self.assertIn("hull" if ground == PlotHullGroundType.plotHull else "floors", groups)
                    self.assertIn("radiator", groups)
                    if ground == PlotHullGroundType.plotHull:   # the hull reaches the rotational radius
                        hull = np.concatenate([p["positions"].reshape(-1, 3) for p in scene["parts"] if p["group"] == "hull"])
                        self.assertAlmostEqual(np.hypot(hull[:, 0], hull[:, 1]).max() / hab.shape.rotationalRadius, 1, 2)

    def test_predefined_models_within_budget(self):
        for name, params in presetCases():
            for ground in PlotHullGroundType:
                with self.subTest(name + " " + ground.name):
                    self.checkScene(params, ground)

    def test_ground_follows_parameter(self):
        params = {"plotHullGround": "plotFlatGround"}
        self.assertIn("floors", {p["group"] for p in webapi.geometry(params)["parts"]})
        self.assertIn("hull", {p["group"] for p in webapi.geometry(params, ground="plotHull")["parts"]})

    def test_flat_floors_are_one_part(self):
        # a large habitat has hundreds of floors, and each may have several stretches inside the hull
        for name, params in shapeCases():
            with self.subTest(name):
                parts = webapi.geometry(params, RESOLUTION, "plotFlatGround")["parts"]
                self.assertEqual([p["name"] for p in parts if p["group"] == "floors"], ["floors"])

    def test_tube_is_closed(self):
        # The points of the tube lie exactly on the hull, where rounding decides what the mask calls inside.
        # With a resolution, neither the tube nor its rounded ends may have gaps from that.
        scene = webapi.geometry({"shapeType": "Tube", "population": 1e4}, RESOLUTION, "plotHull")
        count = lambda prefix: sum(len(p["indices"]) // 3 for p in scene["parts"] if p["name"].startswith(prefix))
        # all cells along the tube but the two rows at its ends, which the rounded ends cut
        self.assertEqual(count("hull_tube"), 2 * RESOLUTION * (RESOLUTION - 2))
        ends = [p for p in scene["parts"] if p["name"].startswith("hull_end")]
        self.assertEqual([p["name"] for p in ends], ["hull_end_0"])   # both ends have the same radius: one part
        self.assertEqual(count("hull_end"), 2 * 2 * (RESOLUTION // 4))   # two stretches without gaps
        # the outermost floor lies on the rounded end: two stretches as well
        inp, hab = habitat({"shapeType": "Tube", "population": 1e4})
        geo = webapi.makeGeometry(inp, hab, RESOLUTION)
        outermost = geo.strips("floor", "floors", [hab.shape.rotationalRadius], RESOLUTION)
        self.assertEqual(len(outermost), 1)
        self.assertEqual(int((~outermost[0].quads).sum()), 1)   # one border between two strips

    def test_key_follows_the_shapes(self):
        key = lambda params: webapi.compute(params)["scene"]["geometryKey"]
        base = key({})
        self.assertEqual(base, webapi.geometry({})["key"])
        self.assertEqual(base, key({"interiorMassPerPerson": 120000}), "the interior mass does not change any shape")
        for change in [{"population": 2e4}, {"plotHullGround": "plotFlatGround"}, {"shapeType": "Torus"},
                       {"emissivity": 0.5}, {"maxCollectionToCoRotRadius": 0.3}, {"constantFloorHeight": 3}]:
            self.assertNotEqual(base, key(change), change)

    def test_key_covers_what_geometry_reads(self):
        # a new attribute of the shape in geometry.py must become part of the key, or the 3D view would miss changes
        path = os.path.join(os.path.dirname(os.path.abspath(__file__)), "geometry.py")
        with open(path, encoding="utf-8") as f:
            read = set(re.findall(r"self\.shape\.(\w+)", f.read()))
        self.assertEqual(read - set(webapi.GEOMETRY_SHAPE_FIELDS), {"shapeType"})

    def test_errors_are_returned(self):
        for result in [webapi.geometry({"shapeType": "Dumbbell", "dumbbellMajorToMinorRadius": 10}),
                       webapi.geometry({}, resolution=4), webapi.geometry({}, ground="plotNothing"), webapi.geometry(None)]:
            self.assertFalse(result["ok"])
            self.assertTrue(result["error"]["message"])
        self.assertEqual(webapi.geometry({"shapeType": "Dumbbell", "dumbbellMajorToMinorRadius": 10})["error"]["parameterHint"],
                         "dumbbellMajorToMinorRadius")


class TestParts(unittest.TestCase):

    def test_mesh_drops_cut_cells(self):
        x, y = np.meshgrid(np.arange(4.0), np.arange(3.0))
        z = np.zeros_like(x)
        x[0, 0] = np.nan   # cuts away the one cell at this corner
        positions, indices = Part("p", "hull", "green", x, y, z, {}).mesh()
        self.assertEqual(len(indices), 2 * (6 - 1))
        self.assertEqual(len(positions), 11)
        self.assertTrue(np.all(np.isfinite(positions)))

    def test_hull_colours_share_the_surface_without_gaps(self):
        # a cylinder whose top is partly lit and partly under the photovoltaics
        inp, hab = habitat({"population": 1e6})
        geo = Geometry(hab.shape, 0.4 * hab.shape.rotationalRadius, 0.7 * hab.shape.rotationalRadius, 1, 1, 1, [], resolution=RESOLUTION)
        top = {p.name: len(p.mesh()[1]) for p in geo.hull() if p.name.startswith("hull_top")}
        self.assertEqual(sorted(top), ["hull_top", "hull_top_lit", "hull_top_pv"])
        self.assertTrue(all(n > 0 for n in top.values()))
        cells = RESOLUTION * (RESOLUTION // 2)
        self.assertEqual(sum(top.values()), 2 * cells)

    def test_split_at_the_corotation_limit(self):
        inp = LargeInput()
        inp.changeParameters(0)   # the large cylinder: its mirrors reach beyond the critical co-rotational radius
        params = webapi.input_params(inp)
        _, hab = habitat(params)
        limit = hab.structure.coRotationalRadius * inp.maxCollectionToCoRotRadius
        self.assertGreater(hab.lightRadius, limit)
        parts = {p["name"]: p for p in webapi.geometry(params)["parts"]}
        self.assertTrue(parts["mirror"]["corotating"])
        self.assertFalse(parts["mirror_stationary"]["corotating"])
        self.assertFalse(parts["pv_ring_stationary"]["corotating"])
        self.assertNotIn("pv_ring", parts)
        radius = lambda p: np.hypot(p["positions"][0::3], p["positions"][1::3])
        self.assertLessEqual(radius(parts["mirror"]).max(), limit * (1 + 1e-5))
        self.assertGreaterEqual(radius(parts["mirror_stationary"]).min(), limit * (1 - 1e-5))
        # a small habitat co-rotates as a whole
        small = {p["name"]: p for p in webapi.geometry({"population": 100})["parts"]}
        self.assertTrue(small["mirror"]["corotating"])
        self.assertNotIn("mirror_stationary", small)
        self.assertFalse(small["axis"]["corotating"])
        self.assertTrue(small["axis"]["helper"])
        self.assertTrue(small["corot_limit"]["dashed"])

    def test_sketch_resolution(self):
        # without a resolution, the sample counts are those of the matplotlib sketch, and nothing is split
        inp, hab = habitat({"population": 1e6})
        parts = webapi.makeGeometry(inp, hab, split=False).parts()
        byName = {p.name: p for p in parts}
        self.assertEqual(byName["hull_rim"].x.shape, (100, 1000))
        self.assertEqual(byName["hull_top_lit"].x.shape, (100, 100))
        self.assertEqual(byName["mirror"].x.shape, (1000, 1000))
        self.assertEqual(byName["pv_ring"].x.shape, (100, 1000))
        self.assertEqual([p.name for p in parts][-4:], ["axis", "corot_limit", "radiator_lower", "radiator_upper"])
        self.assertEqual(byName["mirror"].style, {"color": "yellow", "alpha": .5})

    def test_spiral_follows_the_turns(self):
        # more turns need more points along the spiral, up to the budget
        few = webapi.geometry({"population": 100}, ground="plotSpiralingGround")
        many = webapi.geometry({"population": 1e6}, ground="plotSpiralingGround")
        count = lambda scene: next(len(p["indices"]) // 3 for p in scene["parts"] if p["name"] == "spiral")
        self.assertGreater(count(many), 3 * count(few))
        self.assertLessEqual(count(many), TRIANGLE_BUDGET)


if __name__ == '__main__':
    unittest.main()
