import contextlib
import os
import io
import json
import re
import sys
import tempfile
import unittest

import main
import webapi
from helpers import CoolantType, ShapeType
from predefinedInputs import DefaultInput, Examples, SmallInput, MediumInput, LargeInput, ProposalInput

ROOT = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(ROOT, "docs"))
import pages  # noqa: E402


def presetRuns():
    """Yields (name, input object) for every predefined model: the default, 6 examples, 7 shapes at 3 sizes, the proposal."""
    for cls in [DefaultInput, Examples, SmallInput, MediumInput, LargeInput, ProposalInput]:
        inp = cls()
        if isinstance(inp.population, list):
            inp.population = webapi.DEFAULT_POPULATION
        for iRun in range(inp.numberRuns):
            if inp.numberRuns > 1:
                inp.changeParameters(iRun)
            yield "%s run %d" % (cls.__name__, iRun), inp


def normalPath(inp):
    """The habitat as main.py computes it."""
    main.inp = inp
    with contextlib.redirect_stdout(io.StringIO()):
        return main.computeSizes()[0]


class TestCompute(unittest.TestCase):

    def test_presets_equal_normal_path(self):
        count = 0
        for name, inp in presetRuns():
            with self.subTest(name):
                expected = webapi.runResult(normalPath(inp), inp)
                actual = webapi.compute(webapi.input_params(inp))
                self.assertTrue(actual["ok"], actual.get("error"))
                for key in ["shape", "results", "flags", "reports", "gravity", "maxGravity"]:
                    self.assertEqual(actual[key], expected[key], key)
                self.assertEqual(len(actual["results"]), len(webapi.QUANTITIES))
                self.assertIsNotNone(actual["results"]["totalMass"])
            count += 1
        self.assertEqual(count, 29)

    def test_result_is_plain_data(self):
        for name, inp in presetRuns():
            with self.subTest(name):
                json.dumps(webapi.compute(webapi.input_params(inp)), allow_nan=False)

    def test_default_population(self):
        res = webapi.compute({})
        self.assertTrue(res["ok"])
        self.assertEqual(res["results"]["population"], 1e4)
        self.assertEqual(res["shape"], "Cylinder")

    def test_scene(self):
        for name, inp in presetRuns():
            with self.subTest(name):
                hab = normalPath(inp)
                scene = webapi.compute(webapi.input_params(inp))["scene"]
                self.assertEqual(scene["rotationalRadius"], hab.shape.rotationalRadius)
                self.assertEqual(scene["rotationRate"], hab.structure.rotationRate)
                self.assertAlmostEqual(scene["rotationRate"] ** 2 * scene["rotationalRadius"], inp.maxGravity)
                for key in ["rotationalRadius", "collectionRadius", "emissionRadius", "emissionLength", "hullHalfHeight"]:
                    self.assertGreaterEqual(scene["boundingRadius"], scene[key], key)
                self.assertEqual(scene["hullHalfHeight"], webapi.hullHalfHeight(hab.shape))
                self.assertGreater(scene["hullHalfHeight"], 0)

    def test_friction_optimization(self):
        res = webapi.compute({"isFrictionOptimized": True, "population": 1e6})
        self.assertTrue(res["ok"], res.get("error"))
        fixed = webapi.compute({"population": 1e6})
        self.assertLess(res["results"]["totalCoolingMass"], fixed["results"]["totalCoolingMass"])


class TestParameters(unittest.TestCase):

    def test_parameter_names(self):
        self.assertEqual(len(webapi.PARAMETER_NAMES), 73)
        for name in ["population", "shapeType", "coolantType", "plotHullGround", "isFrictionOptimized", "maxFrictionFraction"]:
            self.assertIn(name, webapi.PARAMETER_NAMES)
        for name in webapi.NOT_PARAMETERS:
            self.assertNotIn(name, webapi.PARAMETER_NAMES)

    def test_make_input_converts(self):
        inp = webapi.make_input({"shapeType": "Torus", "coolantType": "Air", "isFrictionOptimized": True,
                                 "population": 5, "torusHabToRotRadius": "0.15"})
        self.assertIs(inp.shapeType, ShapeType.Torus)
        self.assertIs(inp.coolantType, CoolantType.Air)
        self.assertIs(inp.isFrictionOptimized, True)
        self.assertEqual(inp.population, 5.0)
        self.assertEqual(inp.torusHabToRotRadius, 0.15)
        self.assertIs(DefaultInput.shapeType, ShapeType.Cylinder)  # the class is not changed

    def test_round_trip(self):
        for name, inp in presetRuns():
            with self.subTest(name):
                params = webapi.input_params(inp)
                self.assertEqual(sorted(params), sorted(webapi.PARAMETER_NAMES))
                json.dumps(params, allow_nan=False)
                copy = webapi.make_input(params)
                for parameter in webapi.PARAMETER_NAMES:
                    self.assertEqual(getattr(copy, parameter), getattr(inp, parameter), parameter)


class TestErrors(unittest.TestCase):

    def assertError(self, params, errorType=None, hint=None):
        res = webapi.compute(params)  # must not raise
        self.assertFalse(res["ok"])
        self.assertEqual(sorted(res["error"]), ["message", "parameterHint", "type"])
        self.assertTrue(res["error"]["message"])
        if errorType:
            self.assertEqual(res["error"]["type"], errorType)
        self.assertEqual(res["error"]["parameterHint"], hint)
        json.dumps(res, allow_nan=False)
        return res

    def test_unknown_parameter(self):
        self.assertError({"notAParameter": 1}, "ParameterError", "notAParameter")
        self.assertError({"label": ["x"]}, "ParameterError", "label")

    def test_wrong_types(self):
        self.assertError({"volumePerPerson": "many"}, "ParameterError", "volumePerPerson")
        self.assertError({"volumePerPerson": None}, "ParameterError", "volumePerPerson")
        self.assertError({"volumePerPerson": True}, "ParameterError", "volumePerPerson")
        self.assertError({"volumePerPerson": float("nan")}, "ParameterError", "volumePerPerson")
        self.assertError({"maxGravity": float("inf")}, "ParameterError", "maxGravity")
        self.assertError({"shapeType": "Cube"}, "ParameterError", "shapeType")
        self.assertError({"shapeType": 3}, "ParameterError", "shapeType")
        self.assertError({"isFrictionOptimized": 1}, "ParameterError", "isFrictionOptimized")
        self.assertError({"population": [1, 2]}, "ParameterError", "population")
        self.assertError({"population": 0}, "ParameterError", "population")
        self.assertError({"population": -5}, "ParameterError", "population")

    def test_not_a_dict(self):
        self.assertError(None)
        self.assertError([("population", 1)])

    def test_model_errors(self):
        res = self.assertError({"shapeType": "Dumbbell", "dumbbellMajorToMinorRadius": 10}, "Exception", "dumbbellMajorToMinorRadius")
        self.assertEqual(res["error"]["message"], "Dumbbell too asymmetric")
        self.assertError({"shapeType": "HalfTubeHalfDumbbell", "tubeMinToRotRadius": 0.5, "tubeMaxToRotRadius": 0.2},
                         "Exception", "tubeMaxToRotRadius")
        self.assertError({"shapeType": "HalfTubeHalfDumbbell", "tubeMinToRotRadius": -0.5, "tubeMaxToRotRadius": 0.5},
                         "Exception", "tubeMaxToRotRadius")
        self.assertError({"volumePerPerson": 0}, "ZeroDivisionError")
        self.assertError({"powerPerPerson": 0})
        self.assertError({"maxGravity": 0})
        self.assertError({"stressPerDensity": -1e5})


    def test_combinations_the_model_cannot_handle(self):
        self.assertError({"constantFloorHeight": 0, "variableFloorHeight": 0}, "ParameterError", "constantFloorHeight")
        self.assertError({"constantFloorHeight": 20, "variableFloorHeight": -10}, "ParameterError", "variableFloorHeight")
        self.assertError({"maxHabTemp": 280}, "ParameterError", "maxHabTemp")
        self.assertError({"windowReflectivity": 0.6, "windowAbsorptivity": 0.4}, "ParameterError", "windowAbsorptivity")
        self.assertTrue(webapi.compute({"constantFloorHeight": 0, "variableFloorHeight": 3})["ok"])

    def test_edge_cases_with_a_solution(self):
        # all-electric: no light, no windows
        res = webapi.compute({"electricFraction": 1})
        self.assertTrue(res["ok"], res.get("error"))
        self.assertEqual(res["results"]["windowArea"], 0)
        scan = webapi.scan_chunk({"electricFraction": 1}, [1e3, 1e5, 1e7])
        self.assertTrue(all(v is not None for v in scan["series"]["totalMass"]))
        scene = webapi.geometry({"electricFraction": 1})
        self.assertTrue(scene["ok"], scene.get("error"))
        self.assertFalse(any(part["group"] == "mirror" for part in scene["parts"]))
        # perfectly reflecting gap: no radiation across it
        self.assertTrue(webapi.compute({"innerGapEmissivity": 0, "outerGapEmissivity": 0})["ok"])


class TestSite(unittest.TestCase):
    """The playground runs the model of the repository root (docs/pages.py), the results page shows docs/data.js."""

    def test_data_built_with_current_model(self):
        with open(os.path.join(ROOT, "docs", "data.js"), encoding="utf-8") as f:
            match = re.search(r'"modelHash":"([0-9a-f]+)"', f.read())
        self.assertIsNotNone(match)
        self.assertEqual(match.group(1), pages.modelHash(), "docs/data.js comes from another model: run python docs/build.py")

    def test_assembled_site(self):
        with tempfile.TemporaryDirectory() as target:
            with contextlib.redirect_stdout(io.StringIO()):
                pages.assemble(target)
            with open(os.path.join(target, "py", "manifest.json"), encoding="utf-8") as f:
                manifest = json.load(f)
            self.assertEqual(manifest["hash"], pages.modelHash())
            self.assertIn("webapi.py", manifest["files"])
            for name in manifest["files"]:
                with open(os.path.join(target, "py", name), "rb") as f:
                    self.assertEqual(f.read(), pages.modelSource(name))
            for page in ("index.html", "playground.html", "results.html", "legal.html", "data.js", os.path.join("fonts", "fonts.css"), os.path.join("js", "worker.js")):
                self.assertTrue(os.path.exists(os.path.join(target, page)), page)
            for tool in ("build.py", "pages.py", "serve.py", "figures.py"):
                self.assertFalse(os.path.exists(os.path.join(target, tool)), tool)


class TestComputeHabitats(unittest.TestCase):

    def test_skip_errors(self):
        inp = webapi.make_input({"shapeType": "Dumbbell", "dumbbellMajorToMinorRadius": 10})
        self.assertEqual(webapi.computeHabitats(inp, [1, 100], skipErrors=True), [None, None])
        with self.assertRaises(Exception):
            webapi.computeHabitats(inp, [1, 100])


class TestScan(unittest.TestCase):
    """The size scan of the playground comes in pieces. Together they must be the scan computed at once."""

    POPULATIONS = DefaultInput.population[::10] + [DefaultInput.population[-1]]   # 51 sizes over the whole default range

    def whole(self, params):
        inp = webapi.make_input(params)
        habs = webapi.computeHabitats(inp, self.POPULATIONS, skipErrors=True)
        return webapi.scanSeries(habs), webapi.scanLimits(habs)

    def test_pieces_equal_the_whole(self):
        for params in [{}, {"shapeType": "Torus", "powerPerPerson": 2e4}, {"isFrictionOptimized": False}]:
            with self.subTest(params):
                whole, limits = self.whole(params)
                scan = webapi.Scan(params, self.POPULATIONS)
                series = {key: [] for key in whole["series"]}
                flags = {key: [] for key in whole["flags"]}
                count, pieces = 1, 0
                while True:
                    piece = scan.step(count)
                    self.assertEqual(piece["start"], len(series["population"]))
                    for key in series:
                        series[key] += piece["series"][key]
                    for key in flags:
                        flags[key] += piece["flags"][key]
                    self.assertEqual(piece["computed"], len(series["population"]))
                    pieces += 1
                    count += 3   # pieces of different lengths
                    if piece["done"]:
                        break
                self.assertGreater(pieces, 3)
                self.assertEqual(series, whole["series"])
                self.assertEqual(flags, whole["flags"])
                self.assertEqual(piece["limits"], limits)
                self.assertEqual(piece["total"], len(self.POPULATIONS))

    def test_scan_chunk(self):
        whole, limits = self.whole({})
        chunk = webapi.scan_chunk({}, self.POPULATIONS)
        self.assertTrue(chunk["ok"] and chunk["done"])
        self.assertEqual(chunk["series"], whole["series"])
        self.assertEqual(chunk["limits"], limits)
        self.assertGreater(len(limits), 5)
        json.dumps(chunk)   # plain data

    def test_sizes_are_sorted_and_population_is_ignored(self):
        a = webapi.scan_chunk({"population": 5}, [100, 1, 10])
        b = webapi.scan_chunk({"population": 7e6}, [1, 10, 100])
        self.assertEqual(a["series"]["population"], [1, 10, 100])
        self.assertEqual(a["series"], b["series"])

    def test_info(self):
        info = webapi.Scan({"powerPerPerson": 2e4}, [1, 10, 100]).info()
        self.assertEqual(info["total"], 3)
        self.assertEqual(info["range"], {"population": [1, 100], "habPower": [2e4, 2e6], "habVolume": [1600, 160000]})

    def test_a_size_without_solution_gives_none(self):
        # like the scan of the results page: the model fails for a size, the scan goes on
        inp = webapi.make_input({})
        series = webapi.scanSeries([None, webapi.computeHabitats(inp, [100])[0]])
        self.assertIsNone(series["series"]["totalMass"][0])
        self.assertIsNone(series["flags"]["coolingPossible"][0])
        self.assertIsNotNone(series["series"]["totalMass"][1])

    def test_errors_are_returned(self):
        error = webapi.scan_chunk({"shapeType": "Dumbbell", "dumbbellMajorToMinorRadius": 10}, [1, 10])["error"]
        self.assertEqual(error["parameterHint"], "dumbbellMajorToMinorRadius")
        for populations in [[], [1, -1], [0], "ab", None, list(range(1, webapi.MAX_SCAN_SIZES + 2))]:
            result = webapi.scan_chunk({}, populations)
            self.assertFalse(result["ok"], populations)
            self.assertTrue(result["error"]["message"])
        self.assertFalse(webapi.scan_chunk({"hullDensity": "x"}, [1])["ok"])


if __name__ == '__main__':
    unittest.main()
