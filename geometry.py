# The shapes of a habitat and its energy system as surfaces and lines in space.
# sketch.py draws them with matplotlib, the website gets them as triangle meshes (webapi.geometry).
# Only numpy is needed here. Coordinates are in metres: the rotation axis is z and points to the Sun.
import numpy as np

from helpers import ShapeType, PlotHullGroundType

# RGB of the colour names the sketch uses
COLORS = {"green": (0.0, 128 / 255, 0.0), "yellow": (1.0, 1.0, 0.0), "blue": (0.0, 0.0, 1.0),
          "darkgrey": (169 / 255, 169 / 255, 169 / 255), "red": (1.0, 0.0, 0.0), "black": (0.0, 0.0, 0.0)}

FLOOR_TRIANGLES = 120000   # budget of all flat floors together, when a resolution is given
MIN_FLOOR_SEGMENTS = 24    # around a full circle, before floors are left out to keep the budget
FLOOR_PROBES = 1440        # points around the circle that look for where a floor is inside the hull
SPIRAL_VERTICES = 120000   # budget of the spiraling floor, when a resolution is given
POINTS_PER_TURN = 24       # of the spiraling floor, before the budget caps it


class Part:
    """One surface or line. A surface is a grid of points x, y, z (2D arrays), with NaN where it is cut away.

    name         unique within a habitat, e.g. hull_top_lit, floor_3, mirror, radiator_upper, axis
    group        hull, floors, mirror, pv, radiator, cable or helper: what a viewer shows or hides together
    kind         surface or line
    colorName    as in the sketch; color is its RGB
    opacity      1 is opaque
    corotating   False for mirrors and photovoltaics beyond the co-rotation limit, and for helper lines
    helper       True for the axis and the circle of the critical co-rotational radius
    style        the keyword arguments with which the sketch draws the part
    quads        optional boolean array, one entry per grid cell: the cells that belong to this part.
                 Without it, a cell belongs to the part if its four corners are not NaN.
    base         the grid before parts of it were set to NaN, if quads refers to it
    """

    def __init__(self, name, group, colorName, x, y, z, style, kind="surface", opacity=1.0, corotating=True, helper=False,
                 quads=None, base=None):
        self.name = name
        self.group = group
        self.kind = kind
        self.colorName = colorName
        self.color = COLORS[colorName]
        self.opacity = opacity
        self.corotating = corotating
        self.helper = helper
        self.dashed = style.get("linestyle") == "--"
        self.style = style
        self.x, self.y, self.z = x, y, z
        self.quads = quads
        self.base = base

    def mesh(self):
        """positions (n by 3, float32) and triangle indices (m by 3, uint32) without any NaN.
        A line has its points as positions and no indices."""
        if self.kind == "line":
            return np.column_stack([np.asarray(a, dtype=np.float32) for a in (self.x, self.y, self.z)]), None
        x, y, z = [np.asarray(a, dtype=float) for a in (self.base if self.base is not None else (self.x, self.y, self.z))]
        quads = self.quads if self.quads is not None else cellsWithAllCorners(x)
        rows, cols = np.nonzero(quads)
        nCols = x.shape[1]
        a = rows * nCols + cols          # the four corners of each cell
        b = a + 1
        c = a + nCols
        d = c + 1
        triangles = np.concatenate([np.column_stack([a, b, c]), np.column_stack([b, d, c])])
        used, indices = np.unique(triangles, return_inverse=True)   # only the points that a triangle uses
        positions = np.column_stack([x.ravel()[used], y.ravel()[used], z.ravel()[used]]).astype(np.float32)
        return positions, indices.reshape(-1, 3).astype(np.uint32)


def cellsWithAllCorners(x):
    """For a grid with NaN where it is cut away: the cells whose four corners all exist."""
    ok = ~np.isnan(x)
    return ok[:-1, :-1] & ok[:-1, 1:] & ok[1:, :-1] & ok[1:, 1:]


def cellCentres(a):
    """The mean of the four corners of every grid cell. NaN if a corner is NaN."""
    return (a[:-1, :-1] + a[:-1, 1:] + a[1:, :-1] + a[1:, 1:]) / 4


class Geometry:
    """The parts of one habitat. The constructor arguments are those of Sketch, in metres.

    resolution   None gives the sample counts of the matplotlib sketch, up to 1000 by 1000 points per surface.
                 A number is the count of segments around a full circle, and other counts follow from it:
                 96 is meant for a 3D view in the browser.
    ground       hull, spiraling floors or flat floors (PlotHullGroundType). None takes shape.plotHullGround.
    split_radius if given, mirrors and photovoltaics are split there into a co-rotating and a stationary part.
    """

    def __init__(self, shape, light_radius, collection_radius, emission_radius, emission_length, corot_limit,
                 groundRadii, resolution=None, ground=None, split_radius=None):
        self.shape = shape
        self.light_radius = light_radius
        self.emission_radius = emission_radius
        self.emission_length = emission_length
        self.collection_radius = collection_radius
        self.corot_limit = corot_limit
        self.groundRadii = groundRadii
        self.resolution = resolution
        self.ground = ground if ground is not None else shape.plotHullGround
        self.split_radius = split_radius
        self.theta_1d = np.linspace(0, 2 * np.pi, self.samples(1000, 1))

    def samples(self, sketch, factor, minimum=2):
        """A sample count: that of the sketch, or factor times the resolution (plus one, for the end point)."""
        if self.resolution is None:
            return sketch
        return max(minimum, int(round(factor * self.resolution)) + 1)

    # ---------------------------------------------------------------- all parts
    def parts(self):
        """All parts, in the order in which the sketch draws them."""
        if self.ground == PlotHullGroundType.plotHull:
            parts = self.hull()
        elif self.ground == PlotHullGroundType.plotSpiralingGround:
            parts = self.spiral()
        else:
            parts = self.floors()
        return parts + self.electric_ring() + self.light_paraboloid() + self.radiator()

    # ---------------------------------------------------------------- hull
    def hull(self):
        t = self.shape.shapeType
        parts = []
        if t == ShapeType.Cylinder:
            parts += self.cylinder_hull()
        elif t in [ShapeType.Tube, ShapeType.DumbbellTube, ShapeType.HalfTubeHalfDumbbell]:
            parts += self.tube_hull()
        elif t == ShapeType.Oblate:
            parts += self.oblate_hull()
        elif t == ShapeType.Torus:
            parts += self.torus_hull()
        if t in [ShapeType.Dumbbell, ShapeType.DumbbellTube, ShapeType.HalfTubeHalfDumbbell]:
            parts += self.dumbbell_hull()
        return parts

    def habitat_hull(self, name, xHab, yHab, zHab):
        """A piece of hull in its three colours: lit by the mirrors, under the photovoltaics, and the rest."""
        with np.errstate(invalid="ignore"):
            r2 = xHab ** 2 + yHab ** 2
            mask_light = ((r2 < self.light_radius ** 2)
                          & (zHab > 0))
            mask_electric = ((self.light_radius ** 2 < r2)
                             & (r2 < self.collection_radius ** 2)
                             & (zHab > 0))
            mask_habitat = ~(mask_light | mask_electric)
            # for the mesh every cell goes to exactly one colour, by its centre, so no gaps open between the colours
            cr2 = cellCentres(xHab) ** 2 + cellCentres(yHab) ** 2
            cz = cellCentres(zHab)
            whole = cellsWithAllCorners(xHab)
            cell_light = whole & (cr2 < self.light_radius ** 2) & (cz > 0)
            cell_electric = whole & ~cell_light & (cr2 < self.collection_radius ** 2) & (cz > 0)
            cell_habitat = whole & ~cell_light & ~cell_electric
        parts = []
        for suffix, color, mask, cells in [("_lit", "yellow", mask_light, cell_light), ("_pv", "blue", mask_electric, cell_electric),
                                           ("", "green", mask_habitat, cell_habitat)]:
            x = np.where(mask, xHab, np.nan)
            y = np.where(mask, yHab, np.nan)
            z = np.where(mask, zHab, np.nan)
            parts.append(Part(name + suffix, "hull", color, x, y, z, {"color": color, "alpha": 1},
                              quads=cells, base=(xHab, yHab, zHab)))
        return parts

    def cylinder_hull(self):
        cylinder_radius = self.shape.rotationalRadius
        # rim:
        z_cylinder_1d = np.linspace(-self.minZ(), self.minZ(), self.samples(100, 0))
        theta_cylinder, z_cylinder = np.meshgrid(self.theta_1d, z_cylinder_1d)
        x_cylinder = cylinder_radius * np.cos(theta_cylinder)
        y_cylinder = cylinder_radius * np.sin(theta_cylinder)
        parts = [Part("hull_rim", "hull", "green", x_cylinder, y_cylinder, z_cylinder, {"alpha": 1, "color": "green"})]

        # endcaps
        theta_cap = np.linspace(0, 2 * np.pi, self.samples(100, 1))
        cap_radius = np.linspace(0, self.shape.rotationalRadius, self.samples(100, .5))
        cap_theta, cap_radius_mesh = np.meshgrid(theta_cap, cap_radius)
        x_cap = cap_radius_mesh * np.cos(cap_theta)
        y_cap = cap_radius_mesh * np.sin(cap_theta)

        z_bottom_endcap = -self.shape.cylinderLength / 2 * np.ones_like(x_cap)
        parts.append(Part("hull_bottom", "hull", "green", x_cap, y_cap, z_bottom_endcap, {"color": "green", "alpha": 1}))

        z_top_endcap = self.shape.cylinderLength / 2 * np.ones_like(x_cap)
        return parts + self.habitat_hull("hull_top", x_cap, y_cap, z_top_endcap)

    def tube_hull(self):
        x_tube_1d = np.linspace(self.tubeX()[0], self.tubeX()[1], self.samples(1000, 1))
        theta_tube, x_tube_2d = np.meshgrid(self.theta_1d, x_tube_1d)

        y_tube = self.shape.tubeRadius * np.cos(theta_tube)
        z_tube = self.shape.tubeRadius * np.sin(theta_tube)

        # The points lie exactly on the tube, so rounding decides whether the mask takes them as inside: the sketch has
        # fine stripes of missing surface there. For the 3D view they are tested a tiny bit inside, which closes the tube.
        inwards = 1 if self.resolution is None else 1 - 1e-9
        mask = self.mask_inside_hull(x_tube_2d, y_tube * inwards, z_tube * inwards)
        x, y, z = np.where(mask, x_tube_2d, np.nan), np.where(mask, y_tube, np.nan), np.where(mask, z_tube, np.nan)

        parts = self.habitat_hull("hull_tube", x, y, z)

        if self.shape.shapeType in [ShapeType.Tube, ShapeType.HalfTubeHalfDumbbell]:  # the rounded ends
            if self.resolution is None:
                for i in [0, 1]:
                    parts.append(self.floor("hull_end_%d" % i, "hull", abs(self.tubeX()[i]), self.theta_1d, 1000))
            else:
                # a tube through the axis has the same radius at both ends: one circle then gives both of them
                for i, radius in enumerate(sorted({abs(x) for x in self.tubeX()})):
                    parts += self.strips("hull_end_%d" % i, "hull", [radius], self.resolution, minimum=self.resolution // 4)
        return parts

    def oblate_hull(self):
        phi = np.linspace(0, 2 * np.pi, self.samples(100, 1))
        theta = np.linspace(0, np.pi, self.samples(100, .5))
        phi, theta = np.meshgrid(phi, theta)
        x = self.shape.rotationalRadius * np.sin(theta) * np.cos(phi)
        y = self.shape.rotationalRadius * np.sin(theta) * np.sin(phi)
        z = self.shape.oblateRadius * np.cos(theta)
        return self.habitat_hull("hull_spheroid", x, y, z)

    def torus_hull(self):
        # Define the angles
        theta = np.linspace(0, 2 * np.pi, self.samples(100, 1))
        phi = np.linspace(0, 2 * np.pi, self.samples(100, .5))
        theta, phi = np.meshgrid(theta, phi)

        R = self.shape.rotationalRadius - self.shape.torusHabRadius  # Distance from the center of the tube to the center of the torus
        # Parametric equations for the torus
        x = (R + self.shape.torusHabRadius * np.cos(phi)) * np.cos(theta)
        y = (R + self.shape.torusHabRadius * np.cos(phi)) * np.sin(theta)
        z = self.shape.torusHabRadius * np.sin(phi)
        return self.habitat_hull("hull_torus", x, y, z)

    def dumbbell_hull(self):
        phi = np.linspace(0, 2 * np.pi, self.samples(100, .5))
        theta = np.linspace(0, np.pi, self.samples(100, .25))
        phi, theta = np.meshgrid(phi, theta)
        x = self.shape.dumbbellMinorRadius * np.sin(theta) * np.cos(phi) + self.shape.rotationalRadius - self.shape.dumbbellMinorRadius
        y = self.shape.dumbbellMinorRadius * np.sin(theta) * np.sin(phi)
        z = self.shape.dumbbellMinorRadius * np.cos(theta)
        parts = self.habitat_hull("hull_sphere", x, y, z)

        if self.shape.shapeType == ShapeType.HalfTubeHalfDumbbell:
            parts.append(self.line("cable", "cable", "black", [self.shape.rotationalRadius - 2 * self.shape.dumbbellMinorRadius, - self.shape.tubeMinRadius], [0, 0], [0, 0],
                                   {"color": "black"}))
        else:
            # opposite sphere
            x = self.shape.dumbbellMajorRadius * np.sin(theta) * np.cos(
                phi) - self.shape.oppositeRotationalRadius + self.shape.dumbbellMajorRadius
            y = self.shape.dumbbellMajorRadius * np.sin(theta) * np.sin(phi)
            z = self.shape.dumbbellMajorRadius * np.cos(theta)
            parts += self.habitat_hull("hull_opposite_sphere", x, y, z)

            # connecting cable
            parts.append(self.line("cable", "cable", "black", [self.shape.rotationalRadius - 2 * self.shape.dumbbellMinorRadius, - self.shape.oppositeRotationalRadius + 2 * self.shape.dumbbellMajorRadius], [0, 0], [0, 0],
                                   {"color": "black"}))
        return parts

    @staticmethod
    def line(name, group, color, xs, ys, zs, style, corotating=True, helper=False):
        return Part(name, group, color, xs, ys, zs, style, kind="line", corotating=corotating, helper=helper)

    # ---------------------------------------------------------------- floors
    def spiral(self):
        isCorkscrew = self.shape.shapeType in [ShapeType.Tube, ShapeType.DumbbellTube, ShapeType.Dumbbell,
                                               ShapeType.HalfTubeHalfDumbbell]
        h_const = self.shape.constantFloorHeight
        h_var = self.shape.variableFloorHeight
        if self.resolution is None:
            radialNumberSamples = 1000
            zNumberSamples = 1000
        else:
            # enough points for every turn of the spiral, which is tightest at the rim, within the budget
            zNumberSamples = self.samples(1000, .25)
            span = self.shape.rotationalRadius * (2 if isCorkscrew else 1)
            wanted = int(np.ceil(POINTS_PER_TURN * span / (h_const + h_var))) + 1
            radialNumberSamples = max(self.samples(1000, 1), min(wanted, SPIRAL_VERTICES // zNumberSamples))
        if isCorkscrew:
            distanceFromAxis = np.linspace(-self.shape.rotationalRadius, self.shape.rotationalRadius, radialNumberSamples)
        else:
            distanceFromAxis = np.linspace(0, self.shape.rotationalRadius, radialNumberSamples)

        # floor height is h(r) = h_const + h_var * self.shape.rotationalRadius / r (with radius r = distance from axis)
        # from dtheta / dr = 2pi / h ->
        if h_const > 0:
            theta_1d = 2 * np.pi / h_const ** 2 * (h_const * np.maximum(1e-3, np.abs(
                distanceFromAxis)) - h_var * self.shape.rotationalRadius * np.log(
                h_const * np.maximum(1e-3, np.abs(distanceFromAxis)) + h_var * self.shape.rotationalRadius))
        else:  # dtheta / dr = 2pi / h_var / rotRadius * r  -> theta = pi / h_var / rotRadius * r**2
            theta_1d = np.pi / h_var / self.shape.rotationalRadius * distanceFromAxis ** 2

        if isCorkscrew:
            # Create a meshgrid in theta (angle) and radius (from r_min to r_max)
            r_max = max(self.shape.tubeRadius, self.shape.dumbbellMajorRadius)
            r_min = 0  # r_max - 1
            r_1d = np.linspace(r_min, r_max, zNumberSamples)

            theta, r_tube = np.meshgrid(theta_1d, r_1d)
            X, _ = np.meshgrid(distanceFromAxis, r_1d)

            # Convert polar coordinates to Cartesian
            Y = r_tube * np.sin(theta)
            Z = r_tube * np.cos(theta)
        else:
            z_1d = np.linspace(-self.minZ(), self.minZ(), zNumberSamples)
            theta, Z = np.meshgrid(theta_1d, z_1d)
            R, _ = np.meshgrid(distanceFromAxis, z_1d)
            # Convert polar coordinates to Cartesian
            X = R * np.sin(theta)
            Y = R * np.cos(theta)

        mask = self.mask_inside_hull(X, Y, Z)
        if mask is not None:
            X = np.where(mask, X, np.nan)
            Y = np.where(mask, Y, np.nan)
            Z = np.where(mask, Z, np.nan)

        return [Part("spiral", "floors", "green", X, Y, Z, {"color": "green"})]

    def floors(self):
        if self.resolution is None:
            return [self.floor("floor_%d" % i, "floors", radius, self.theta_1d, 1000) for i, radius in enumerate(self.groundRadii)]
        # With a resolution, all floors together stay within the budget: first with fewer segments around the circle,
        # then, for habitats with thousands of floors, by leaving floors out. The outermost floor is always there.
        indices = list(range(len(self.groundRadii)))
        around = self.resolution
        if 2 * around * len(indices) > FLOOR_TRIANGLES:
            around = max(MIN_FLOOR_SEGMENTS, FLOOR_TRIANGLES // (2 * len(indices)))
            step = int(np.ceil(2 * around * len(indices) / FLOOR_TRIANGLES))
            indices = indices[::step]
        return self.strips("floors", "floors", [self.groundRadii[i] for i in indices], around)

    def strips(self, name, group, radii, around, minimum=2):
        """The ground at several distances from the axis, as the floor() of the sketch, but with few points: sampled
        only where it lies inside the hull, and exactly as wide there as the hull. One strip for every stretch of a
        circle that is inside, so a floor of a dumbbell has two. All strips together are one part.
        around: the number of segments a full circle would get. minimum: the least number of segments of one stretch.
        Everything is computed for all floors at once, because a large habitat has thousands of them."""
        radii = np.asarray(radii, dtype=float)
        # A floor can lie exactly on the hull, as the outermost floor of a tube does on its rounded end. Rounding would
        # then decide what is inside, so the test is made a tiny bit nearer to the axis.
        inside = lambda r, theta, z: np.asarray(self.mask_inside_hull(r * (1 - 1e-9) * np.cos(theta), r * (1 - 1e-9) * np.sin(theta), z), dtype=bool)
        step = 2 * np.pi / FLOOR_PROBES
        R, T = np.meshgrid(radii, np.arange(FLOOR_PROBES) * step, indexing="ij")
        hit = inside(R, T, np.zeros_like(T))   # one row per floor. The hull is widest in the plane z = 0

        # the stretches: floor, and the angles where the stretch begins and ends
        whole = np.nonzero(hit.all(axis=1))[0]
        floor, begin, finish = whole.tolist(), [0.0] * len(whole), [2 * np.pi] * len(whole)
        after = np.roll(hit, -1, axis=1)
        entering, leaving = {}, {}   # per floor, the probes behind which the hull begins or ends
        for found, edges in [(entering, ~hit & after), (leaving, hit & ~after)]:
            for row, col in zip(*[a.tolist() for a in np.nonzero(edges)]):
                found.setdefault(row, []).append(col)
        edgeFloor, edgeInside, edgeOutside = [], [], []
        for row, starts in entering.items():
            ends = leaving[row]
            if ends[0] < starts[0]:   # the first end belongs to the stretch that begins last and wraps around
                ends = ends[1:] + [ends[0] + FLOOR_PROBES]
            for a, b in zip(starts, ends):
                edgeFloor += [row, row]
                edgeInside += [(a + 1) * step, b * step]
                edgeOutside += [a * step, (b + 1) * step]
        if edgeFloor:
            edgeRadius = radii[edgeFloor]
            border = self.bisect(lambda t: inside(edgeRadius, t, np.zeros_like(t)), edgeInside, edgeOutside)
            floor += edgeFloor[0::2]
            begin += border[0::2].tolist()
            finish += border[1::2].tolist()
        if not floor:
            return []

        # the points of all strips in one row, each strip with its own number of segments
        begin, finish = np.array(begin), np.array(finish)
        segments = np.maximum(minimum, np.ceil(around * (finish - begin) / (2 * np.pi))).astype(int)
        first = np.cumsum(segments + 1) - (segments + 1)
        strip = np.repeat(np.arange(len(floor)), segments + 1)
        theta = begin[strip] + (finish - begin)[strip] * (np.arange(len(strip)) - first[strip]) / segments[strip]
        radius = radii[floor][strip]
        zero = np.zeros_like(theta)
        ok = inside(radius, theta, zero)   # false only at the ends, by rounding
        top = np.where(ok, self.bisect(lambda z: inside(radius, theta, z) & ok, zero, zero + self.minZ()), 0.0)
        x, y = radius * np.cos(theta), radius * np.sin(theta)
        cells = (strip[1:] == strip[:-1])[np.newaxis, :]   # no cell between two strips
        return [Part(name, group, "green", np.array([x, x]), np.array([y, y]), np.array([-top, top]),
                     {"alpha": 1, "color": "green"}, quads=cells)]

    @staticmethod
    def bisect(inside, low, high, steps=32):
        """The border between low, which is inside, and high. Works on arrays. If high is inside too, it is the result."""
        low, high = np.asarray(low, dtype=float), np.asarray(high, dtype=float)
        all_inside = inside(high)
        for _ in range(steps):
            mid = (low + high) / 2
            ok = inside(mid)
            low, high = np.where(ok, mid, low), np.where(ok, high, mid)
        return np.where(all_inside, high, low)

    def floor(self, name, group, radius, theta_1d, zNumberSamples):
        """The ground at one distance from the axis: a cylinder, cut where it leaves the hull."""
        z_cylinder = np.linspace(-self.minZ(), self.minZ(), zNumberSamples)
        theta_cylinder, z_cylinder = np.meshgrid(theta_1d, z_cylinder)
        x_cylinder = radius * np.cos(theta_cylinder)
        y_cylinder = radius * np.sin(theta_cylinder)

        mask = self.mask_inside_hull(x_cylinder, y_cylinder, z_cylinder)
        if mask is not None:
            x_cylinder = np.where(mask, x_cylinder, np.nan)  # Mask out-of-bound values with NaN
            y_cylinder = np.where(mask, y_cylinder, np.nan)
            z_cylinder = np.where(mask, z_cylinder, np.nan)

        return Part(name, group, "green", x_cylinder, y_cylinder, z_cylinder, {"alpha": 1, "color": "green"})

    # ---------------------------------------------------------------- energy system
    def halfTubeLight(self):
        """For the half tube with half dumbbell, the light collection is divided between a mirror beside the tube
        and a half paraboloid at the sphere. Returns the radius of the half paraboloid and the width of the mirror."""
        light_area = np.pi * self.light_radius ** 2
        if self.shape.tubeMaxRadius > -self.shape.tubeMinRadius:
            massratio = (self.shape.rotationalRadius - self.shape.dumbbellMinorRadius) / (self.shape.tubeMaxRadius + self.shape.tubeMinRadius) * 2
        else:
            raise Exception("For a mass ratio between tube and sphere, the tube center of mass must be on the other side")
        light_radius = (light_area / (1 + massratio) * 2 / np.pi) ** .5
        light_width = light_area * massratio / (1 + massratio) / (self.shape.tubeMaxRadius + self.shape.tubeMinRadius)
        return light_radius, light_width

    def light_paraboloid(self):
        if self.light_radius <= 0:  # no mirrors: an all-electric habitat
            return []
        parts = []
        light_radius = self.light_radius
        isHalf = self.shape.shapeType == ShapeType.HalfTubeHalfDumbbell
        if isHalf:
            light_radius, light_width = self.halfTubeLight()
            # mirror next to tube, z = z_min + k * y^2 with z=0 at y=z_min * 2 -> 0 = z_min + k * z_min^2 * 4 -> z_min = -2k
            # r_tube = z_max = z_min + k * y_max^2 = z_min + k * (light_width / 2)^2
            # r_tube = k * (-2 + light_width^2 / 4)
            z_min = self.shape.tubeRadius / 2 - ((self.shape.tubeRadius / 2) ** 2 + light_width ** 2 / 16) ** .5
            k = -1 / 4 / z_min

            x_2d, y_2d = np.meshgrid(np.linspace(self.tubeX()[0], self.tubeX()[1], self.samples(50, .5)),
                                     np.linspace(-light_width / 2, light_width / 2, self.samples(50, .5)))
            z_2d = z_min + k * y_2d ** 2
            mask = self.mask_outside_cross_section(x_2d, y_2d)
            x = np.where(mask, x_2d, np.nan)
            y = np.where(mask, y_2d, np.nan)
            z = np.where(mask, z_2d, np.nan)
            parts += self.split(Part("mirror_tube", "mirror", "yellow", x, y, z, {"color": "yellow", "alpha": .5}, opacity=.5))

        paraboloid_height = light_radius / 2

        # z values span from the bottom to the top of the paraboloid
        z_paraboloid = np.linspace(-paraboloid_height, 0, self.samples(1000, .5))
        # Since z = k * r^2 - paraboloid_height,  solving for r gives r = sqrt((z+paraboloid_height)/k),
        # and k = paraboloid_height / light_radius^2 at z=0
        k = paraboloid_height / (light_radius ** 2)
        if self.split_radius is not None and not isHalf and 0 < self.split_radius < light_radius:
            z_paraboloid = np.sort(np.append(z_paraboloid, k * self.split_radius ** 2 - paraboloid_height))  # a grid line at the split

        # Create a meshgrid for theta and z
        if isHalf:
            theta_paraboloid, z_paraboloid = np.meshgrid(self.theta_1d / 2, z_paraboloid)
        else:
            theta_paraboloid, z_paraboloid = np.meshgrid(self.theta_1d, z_paraboloid)

        # The radius at each height z, following the paraboloid's equation
        r_paraboloid = np.sqrt((z_paraboloid + paraboloid_height) / k)

        # Now, calculate the x and y coordinates
        x_paraboloid = -r_paraboloid * np.sin(theta_paraboloid)
        if isHalf:
            x_paraboloid += self.shape.rotationalRadius - 2 * self.shape.dumbbellMinorRadius
        y_paraboloid = r_paraboloid * np.cos(theta_paraboloid)

        mask = self.mask_outside_cross_section(x_paraboloid, y_paraboloid)
        x = np.where(mask, x_paraboloid, np.nan)
        y = np.where(mask, y_paraboloid, np.nan)
        z = np.where(mask, z_paraboloid, np.nan)
        return parts + self.split(Part("mirror", "mirror", "yellow", x, y, z, {"color": "yellow", "alpha": .5}, opacity=.5))

    def electric_ring(self):
        if self.shape.shapeType == ShapeType.HalfTubeHalfDumbbell:
            elec_area = np.pi * (self.collection_radius ** 2 - self.light_radius ** 2)
            elec_radius = (elec_area / np.pi * 2) ** .5  # half-circle
            ring_radius = np.linspace(0, elec_radius, self.samples(100, .25))
            theta_ring, ring_radius = np.meshgrid(self.theta_1d / 2, ring_radius)
        else:
            ring_radius = np.linspace(self.light_radius, self.collection_radius, self.samples(100, .25))
            if self.split_radius is not None and self.light_radius < self.split_radius < self.collection_radius:
                ring_radius = np.sort(np.append(ring_radius, self.split_radius))  # a grid line at the split
            theta_ring, ring_radius = np.meshgrid(self.theta_1d, ring_radius)

        x_ring = ring_radius * np.sin(theta_ring)
        y_ring = ring_radius * np.cos(theta_ring)
        z_ring = np.zeros_like(x_ring)  # Ensure z_ring has the same shape as x_ring and y_ring

        mask = self.mask_outside_cross_section(x_ring, y_ring)
        x = np.where(mask, x_ring, np.nan)
        y = np.where(mask, y_ring, np.nan)
        z = np.where(mask, z_ring, np.nan)
        return self.split(Part("pv_ring", "pv", "blue", x, y, z, {"color": "blue", "alpha": .8}, opacity=.8))

    def split(self, part):
        """Divides a part of the energy collection at split_radius into what rotates with the habitat and what does not.
        Without a split radius, or if the part lies on one side of it, the part is returned as it is."""
        if self.split_radius is None:
            return [part]
        with np.errstate(invalid="ignore"):
            whole = cellsWithAllCorners(part.x)
            inside = whole & (cellCentres(part.x) ** 2 + cellCentres(part.y) ** 2 < self.split_radius ** 2)
        outside = whole & ~inside
        if not outside.any():
            return [part]
        grid = (part.x, part.y, part.z)
        stationary = Part(part.name + "_stationary", part.group, part.colorName, part.x, part.y, part.z, part.style,
                          opacity=part.opacity, corotating=False, quads=outside, base=grid)
        if not inside.any():
            return [stationary]
        part.quads, part.base = inside, grid
        return [part, stationary]

    def radiator(self):
        # the axis
        parts = [self.line("axis", "helper", "red", [0, 0], [0, 0], [-self.minZ() - self.emission_length-10, self.minZ() + self.emission_length+10],
                           {"color": "red"}, corotating=False, helper=True)]
        # the critical co-rotational radius
        x_ring = self.corot_limit * np.cos(self.theta_1d)
        y_ring = self.corot_limit * np.sin(self.theta_1d)
        z_ring = np.zeros_like(self.theta_1d)  # Ring lies in the XY plane, so z is zero
        parts.append(self.line("corot_limit", "helper", "red", x_ring, y_ring, z_ring, {"linestyle": "--", "color": "red"},
                               corotating=False, helper=True))

        # the planes
        x_plane = np.linspace(-self.emission_radius, self.emission_radius, 2)
        z_plane_lower = np.linspace(-self.minZ(), -self.minZ() - self.emission_length, 2)
        z_plane_upper = np.linspace(self.minZ(), self.minZ() + self.emission_length, 2)

        X_plane, Z_plane_lower = np.meshgrid(x_plane, z_plane_lower)
        X_plane, Z_plane_upper = np.meshgrid(x_plane, z_plane_upper)
        Y_plane_lower = np.full(X_plane.shape, 0)
        Y_plane_upper = np.full(X_plane.shape, 0)

        parts.append(Part("radiator_lower", "radiator", "darkgrey", X_plane, Y_plane_lower, Z_plane_lower, {"alpha": .8, "color": "darkgrey"}, opacity=.8))
        parts.append(Part("radiator_upper", "radiator", "darkgrey", X_plane, Y_plane_upper, Z_plane_upper, {"alpha": .8, "color": "darkgrey"}, opacity=.8))
        return parts

    # ---------------------------------------------------------------- where the habitat is
    def mask_inside_hull(self, x, y, z):
        mask = np.zeros_like(x, dtype=bool)
        if self.shape.shapeType == ShapeType.Cylinder:
            mask = np.ones_like(x, dtype=bool)

        elif self.shape.shapeType in [ShapeType.Tube, ShapeType.DumbbellTube, ShapeType.HalfTubeHalfDumbbell]:
            # inside the tube
            mask = y ** 2 + z ** 2 <= self.shape.tubeRadius ** 2
            # restrict tube length
            [minX, maxX] = self.tubeX()
            if minX < 0:
                mask = mask & ((x ** 2 + y ** 2 <= minX ** 2) | (x > 0))
            else:
                mask = mask & (x ** 2 + y ** 2 >= minX ** 2) & (x > 0)
            if maxX < 0:
                mask = mask & (x ** 2 + y ** 2 >= maxX ** 2) & (x < 0)
            else:
                mask = mask & ((x ** 2 + y ** 2 <= maxX ** 2) | (x < 0))

        elif self.shape.shapeType == ShapeType.Oblate:
            # inside the oblate
            mask = z ** 2 / self.shape.oblateRadius ** 2 + (x ** 2 + y ** 2) / self.shape.rotationalRadius ** 2 <= 1.0

        elif self.shape.shapeType == ShapeType.Torus:
            # inside the torus
            R = self.shape.rotationalRadius - self.shape.torusHabRadius  # centerline radius
            r = self.shape.torusHabRadius  # torus tube radius
            r_xy = np.sqrt(x**2 + y**2)
            mask = (r_xy - R) ** 2 + z ** 2 <= r ** 2  # solid torus

        # expand interior to include the two dumbbell spheres
        if self.shape.shapeType in [ShapeType.Dumbbell, ShapeType.DumbbellTube, ShapeType.HalfTubeHalfDumbbell]:
            # inside the smaller sphere
            x_hab = self.shape.rotationalRadius - self.shape.dumbbellMinorRadius
            mask = mask | (((x - x_hab) ** 2 + y ** 2 + z ** 2) < self.shape.dumbbellMinorRadius ** 2)
        if self.shape.shapeType in [ShapeType.Dumbbell, ShapeType.DumbbellTube]:
            # inside the opposite sphere
            x_opp = -self.shape.oppositeRotationalRadius + self.shape.dumbbellMajorRadius
            mask = mask | (((x - x_opp) ** 2+ y ** 2 + z ** 2) < self.shape.dumbbellMajorRadius ** 2)

        return mask

    def mask_outside_cross_section(self, x, y):
        if self.shape.shapeType in [ShapeType.Cylinder, ShapeType.Oblate]:
            return x ** 2 + y ** 2 > self.shape.rotationalRadius ** 2
        elif self.shape.shapeType == ShapeType.Torus:
            return ((x ** 2 + y ** 2 > self.shape.rotationalRadius ** 2)
                    | (x ** 2 + y ** 2 < (self.shape.rotationalRadius - 2 * self.shape.torusHabRadius) ** 2))
        mask = np.ones_like(x, dtype=bool)
        # outside of tube
        if self.shape.shapeType in [ShapeType.Tube, ShapeType.DumbbellTube, ShapeType.HalfTubeHalfDumbbell]:
            mask = abs(y) > self.shape.tubeRadius
            # restrict tube length
            [minX, maxX] = self.tubeX()
            if minX < 0:
                mask = mask | ((x ** 2 + y ** 2 >= minX ** 2) & (x < 0))
            else:
                mask = mask | (x ** 2 + y ** 2 <= minX ** 2) | (x < 0)
            if maxX < 0:
                mask = mask | (x ** 2 + y ** 2 <= maxX ** 2) | (x > 0)
            else:
                mask = mask | ((x ** 2 + y ** 2 >= maxX ** 2) & (x > 0))
        # and outside of both dumbbell spheres
        if self.shape.shapeType in [ShapeType.Dumbbell, ShapeType.DumbbellTube, ShapeType.HalfTubeHalfDumbbell]:
            # outside of tube and smaller sphere
            x_hab = self.shape.rotationalRadius - self.shape.dumbbellMinorRadius
            mask = mask & (((x - x_hab) ** 2 + y ** 2) > self.shape.dumbbellMinorRadius ** 2)
            if self.shape.shapeType in [ShapeType.Dumbbell, ShapeType.DumbbellTube]:
                # and outside the opposite sphere
                x_opp = -self.shape.oppositeRotationalRadius + self.shape.dumbbellMajorRadius
                mask = mask & ((x - x_opp) ** 2 + y ** 2 > self.shape.dumbbellMajorRadius ** 2)
        return mask

    def minZ(self):
        """Half the extent of the hull along the rotation axis."""
        if self.shape.shapeType == ShapeType.Cylinder:
            return self.shape.cylinderLength / 2
        elif self.shape.shapeType == ShapeType.Tube:
            return self.shape.tubeRadius
        elif self.shape.shapeType == ShapeType.Oblate:
            return self.shape.oblateRadius
        elif self.shape.shapeType == ShapeType.Torus:
            return self.shape.torusHabRadius
        elif self.shape.shapeType == ShapeType.Dumbbell:
            return max(self.shape.dumbbellMinorRadius, self.shape.dumbbellMajorRadius)
        elif self.shape.shapeType == ShapeType.DumbbellTube:
            return max(self.shape.dumbbellMinorRadius, self.shape.dumbbellMajorRadius, self.shape.tubeRadius)
        elif self.shape.shapeType == ShapeType.HalfTubeHalfDumbbell:
            return max(self.shape.dumbbellMinorRadius, self.shape.tubeRadius)

    def tubeX(self):
        """Where the tube begins and ends along x."""
        if self.shape.shapeType == ShapeType.Tube:
            return [-self.shape.rotationalRadius, self.shape.rotationalRadius]
        elif self.shape.shapeType == ShapeType.DumbbellTube:
            return [-self.shape.oppositeRotationalRadius + self.shape.dumbbellMajorRadius, self.shape.rotationalRadius - self.shape.dumbbellMinorRadius]
        elif self.shape.shapeType == ShapeType.HalfTubeHalfDumbbell:
            return [-self.shape.tubeMaxRadius, -self.shape.tubeMinRadius]
