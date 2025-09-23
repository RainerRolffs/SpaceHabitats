import enum
import matplotlib
import numpy as np
import matplotlib.pyplot as plt
import matplotlib.colors as colors
from helpers import ShapeType, PlotHullGroundType
from shape import Shape


class Sketch:
    def __init__(self, shape: Shape, light_radius, collection_radius, emission_radius, emission_length, corot_limit,
                 groundRadii: [float]):
        self.shape = shape
        # inputs in [m]
        self.light_radius = light_radius
        self.emission_radius = emission_radius
        self.emission_length = emission_length
        self.collection_radius = collection_radius
        self.corot_limit = corot_limit
        self.groundRadii = groundRadii
        self.theta_1d = np.linspace(0, 2 * np.pi, 1000)
        self.fig = plt.figure()
        self.title = ""

    def show_habitat(self):
        ax = self.fig.add_subplot(111, projection='3d')
        ax.set_title(self.title)
        if self.shape.plotHullGround == PlotHullGroundType.plotHull:
            self.draw_hull(ax)
        elif self.shape.plotHullGround == PlotHullGroundType.plotSpiralingGround:
            self.draw_spiral(ax)
        elif self.shape.plotHullGround == PlotHullGroundType.plotFlatGround:
            self.draw_floors(ax)

        self.draw_electric_ring(ax)

        self.draw_light_paraboloid(ax)

        self.draw_radiator(ax)

        return self.fig

    def draw_hull(self, ax):
        if self.shape.shapeType == ShapeType.Cylinder:
            self.draw_cylinder_hull(ax)
        elif self.shape.shapeType in [ShapeType.Tube, ShapeType.DumbbellTube, ShapeType.HalfTubeHalfDumbbell]:
            self.draw_tube_hull(ax)
        elif self.shape.shapeType == ShapeType.Oblate:
            self.draw_oblate_hull(ax)
        elif self.shape.shapeType == ShapeType.Torus:
            self.draw_torus_hull(ax)
        if self.shape.shapeType in [ShapeType.Dumbbell, ShapeType.DumbbellTube, ShapeType.HalfTubeHalfDumbbell]:
            self.draw_dumbbell_hull(ax)

    def draw_cylinder_hull(self, ax):
        cylinder_radius = self.shape.rotationalRadius
        # rim:
        z_cylinder_1d = np.linspace(-self.minZ(), self.minZ(), 100)
        theta_cylinder, z_cylinder = np.meshgrid(self.theta_1d, z_cylinder_1d)
        x_cylinder = cylinder_radius * np.cos(theta_cylinder)
        y_cylinder = cylinder_radius * np.sin(theta_cylinder)

        ax.plot_surface(x_cylinder, y_cylinder, z_cylinder, alpha=1, color='green')

        # Plotting the cylinder endcaps
        theta_cap = np.linspace(0, 2 * np.pi, 100)
        cap_radius = np.linspace(0, self.shape.rotationalRadius, 100)
        cap_theta, cap_radius_mesh = np.meshgrid(theta_cap, cap_radius)
        x_cap = cap_radius_mesh * np.cos(cap_theta)
        y_cap = cap_radius_mesh * np.sin(cap_theta)

        z_bottom_endcap = -self.shape.cylinderLength / 2 * np.ones_like(x_cap)
        ax.plot_surface(x_cap, y_cap, z_bottom_endcap, color='green', alpha=1)

        z_top_endcap = self.shape.cylinderLength / 2 * np.ones_like(x_cap)
        self.draw_habitat_hull(ax, x_cap, y_cap, z_top_endcap)

    def draw_tube_hull(self, ax):
        x_tube_1d = np.linspace(self.tubeX()[0], self.tubeX()[1], 1000)
        theta_tube, x_tube_2d = np.meshgrid(self.theta_1d, x_tube_1d)

        y_tube = self.shape.tubeRadius * np.cos(theta_tube)
        z_tube = self.shape.tubeRadius * np.sin(theta_tube)

        mask = self.mask_inside_hull(x_tube_2d, y_tube, z_tube)
        x, y, z = np.where(mask, x_tube_2d, np.nan), np.where(mask, y_tube, np.nan), np.where(mask, z_tube, np.nan)

        self.draw_habitat_hull(ax, x, y, z)

        if self.shape.shapeType in [ShapeType.Tube, ShapeType.HalfTubeHalfDumbbell]:
            self.draw_floor(ax, abs(self.tubeX()[0]))
            self.draw_floor(ax, abs(self.tubeX()[1]))

    def draw_oblate_hull(self, ax):
        phi = np.linspace(0, 2 * np.pi, 100)
        theta = np.linspace(0, np.pi, 100)
        phi, theta = np.meshgrid(phi, theta)
        x = self.shape.rotationalRadius * np.sin(theta) * np.cos(phi)
        y = self.shape.rotationalRadius * np.sin(theta) * np.sin(phi)
        z = self.shape.oblateRadius * np.cos(theta)
        self.draw_habitat_hull(ax, x, y, z)

    def draw_torus_hull(self, ax):
        # Define the angles
        theta = np.linspace(0, 2 * np.pi, 100)
        phi = np.linspace(0, 2 * np.pi, 100)
        theta, phi = np.meshgrid(theta, phi)

        R = self.shape.rotationalRadius - self.shape.torusHabRadius  # Distance from the center of the tube to the center of the torus
        # Parametric equations for the torus
        x = (R + self.shape.torusHabRadius * np.cos(phi)) * np.cos(theta)
        y = (R + self.shape.torusHabRadius * np.cos(phi)) * np.sin(theta)
        z = self.shape.torusHabRadius * np.sin(phi)
        self.draw_habitat_hull(ax, x, y, z)

    def draw_dumbbell_hull(self, ax):
        phi = np.linspace(0, 2 * np.pi, 100)
        theta = np.linspace(0, np.pi, 100)
        phi, theta = np.meshgrid(phi, theta)
        x = self.shape.dumbbellMinorRadius * np.sin(theta) * np.cos(phi) + self.shape.rotationalRadius - self.shape.dumbbellMinorRadius
        y = self.shape.dumbbellMinorRadius * np.sin(theta) * np.sin(phi)
        z = self.shape.dumbbellMinorRadius * np.cos(theta)
        self.draw_habitat_hull(ax, x, y, z)

        if self.shape.shapeType == ShapeType.HalfTubeHalfDumbbell:
            ax.plot([self.shape.rotationalRadius - 2 * self.shape.dumbbellMinorRadius,  - self.shape.tubeMinRadius], [0, 0], [0, 0], color='black')
        else:
            # opposite sphere
            x = self.shape.dumbbellMajorRadius * np.sin(theta) * np.cos(
                phi) - self.shape.oppositeRotationalRadius + self.shape.dumbbellMajorRadius
            y = self.shape.dumbbellMajorRadius * np.sin(theta) * np.sin(phi)
            z = self.shape.dumbbellMajorRadius * np.cos(theta)
            self.draw_habitat_hull(ax, x, y, z)

            # connecting cable
            ax.plot([self.shape.rotationalRadius - 2 * self.shape.dumbbellMinorRadius,  - self.shape.oppositeRotationalRadius + 2 * self.shape.dumbbellMajorRadius], [0, 0], [0, 0], color='black')

    def draw_habitat_hull(self, ax, xHab, yHab, zHab):
        mask_light = ((xHab ** 2 + yHab ** 2 < self.light_radius ** 2)
                      & (zHab > 0))
        x = np.where(mask_light, xHab, np.nan)
        y = np.where(mask_light, yHab, np.nan)
        z = np.where(mask_light, zHab, np.nan)
        ax.plot_surface(x, y, z, color='yellow', alpha=1)

        mask_electric = ((self.light_radius ** 2 < xHab ** 2 + yHab ** 2)
                         & (xHab ** 2 + yHab ** 2 < self.collection_radius ** 2)
                         & (zHab > 0))
        x = np.where(mask_electric, xHab, np.nan)
        y = np.where(mask_electric, yHab, np.nan)
        z = np.where(mask_electric, zHab, np.nan)
        ax.plot_surface(x, y, z, color='blue', alpha=1)

        mask_habitat = ~(mask_light | mask_electric)
        x = np.where(mask_habitat, xHab, np.nan)
        y = np.where(mask_habitat, yHab, np.nan)
        z = np.where(mask_habitat, zHab, np.nan)
        ax.plot_surface(x, y, z, color='green', alpha=1)

    def draw_spiral(self, ax):
        radialNumberSamples = 1000
        zNumberSamples = 1000
        isCorkscrew = self.shape.shapeType in [ShapeType.Tube, ShapeType.DumbbellTube, ShapeType.Dumbbell,
                                                 ShapeType.HalfTubeHalfDumbbell]
        if isCorkscrew:
            distanceFromAxis = np.linspace(-self.shape.rotationalRadius, self.shape.rotationalRadius, radialNumberSamples)
        else:
            distanceFromAxis = np.linspace(0, self.shape.rotationalRadius, radialNumberSamples)

        h_const = self.shape.constantFloorHeight
        h_var = self.shape.variableFloorHeight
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
            #            theta, r_rot = np.meshgrid(theta_1d, distanceFromAxis)
            #           Z, _ = np.meshgrid(z_1d, distanceFromAxis)
            R, _ = np.meshgrid(distanceFromAxis, z_1d)
            # Convert polar coordinates to Cartesian
            X = R * np.sin(theta)
            Y = R * np.cos(theta)

        mask = self.mask_inside_hull(X, Y, Z)
        if mask is not None:
            X = np.where(mask, X, np.nan)
            Y = np.where(mask, Y, np.nan)
            Z = np.where(mask, Z, np.nan)

        norm = colors.Normalize(vmin=0, vmax=self.shape.rotationalRadius)
        colormap = matplotlib.colormaps['rainbow']  # Rainbow colormap
        if isCorkscrew:
            face_colors = colormap(norm(np.abs(X)))  # RGBA values
        else:
            face_colors = colormap(norm(np.abs(R)))

        ax.plot_surface(X, Y, Z, color='green')  # facecolors=face_colors, edgecolor='none') #color='green') #
        # ax.plot3D(x_tube_grid[0,:], Y[0,:], Z[0,:], color='green')

    def draw_floors(self, ax):
        for radius in self.groundRadii:
            self.draw_floor(ax, radius)

    def draw_floor(self, ax, radius):
        z_cylinder = np.linspace(-self.minZ(), self.minZ(), 1000)
        theta_cylinder, z_cylinder = np.meshgrid(self.theta_1d, z_cylinder)
        x_cylinder = radius * np.cos(theta_cylinder)
        y_cylinder = radius * np.sin(theta_cylinder)

        mask = self.mask_inside_hull(x_cylinder, y_cylinder, z_cylinder)
        if mask is not None:
            x_cylinder = np.where(mask, x_cylinder, np.nan)  # Mask out-of-bound values with NaN
            y_cylinder = np.where(mask, y_cylinder, np.nan)
            z_cylinder = np.where(mask, z_cylinder, np.nan)

        ax.plot_surface(x_cylinder, y_cylinder, z_cylinder, alpha=1, color='green')

    def draw_light_paraboloid(self, ax):
        if self.shape.shapeType == ShapeType.HalfTubeHalfDumbbell:
            light_area = np.pi * self.light_radius ** 2
            if self.shape.tubeMaxRadius > -self.shape.tubeMinRadius:
                massratio = (self.shape.rotationalRadius - self.shape.dumbbellMinorRadius) / (self.shape.tubeMaxRadius + self.shape.tubeMinRadius) * 2
            else:
                raise Exception("For a mass ratio between tube and sphere, the tube center of mass must be on the other side")

            self.light_radius = (light_area / (1 + massratio) * 2 / np.pi) ** .5

            light_width = light_area * massratio / (1 + massratio) / (self.shape.tubeMaxRadius + self.shape.tubeMinRadius)
            # mirror next to tube, z = z_min + k * y^2 with z=0 at y=z_min * 2 -> 0 = z_min + k * z_min^2 * 4 -> z_min = -2k
            # r_tube = z_max = z_min + k * y_max^2 = z_min + k * (light_width / 2)^2
            # r_tube = k * (-2 + light_width^2 / 4)
            z_min = self.shape.tubeRadius / 2 - ((self.shape.tubeRadius / 2) ** 2 + light_width ** 2 / 16) ** .5
            k = -1 / 4 / z_min

            x_2d, y_2d = np.meshgrid(np.linspace(self.tubeX()[0], self.tubeX()[1]),
                                     np.linspace(-light_width / 2, light_width / 2))
            z_2d = z_min + k * y_2d ** 2
            mask = self.mask_outside_cross_section(x_2d, y_2d)
            x = np.where(mask, x_2d, np.nan)
            y = np.where(mask, y_2d, np.nan)
            z = np.where(mask, z_2d, np.nan)
            ax.plot_surface(x, y, z, color='yellow', alpha=.5)

        paraboloid_height = self.light_radius / 2

        # z values span from the bottom to the top of the paraboloid
        z_paraboloid = np.linspace(-paraboloid_height, 0, 1000)

        # Create a meshgrid for theta and z
        if self.shape.shapeType == ShapeType.HalfTubeHalfDumbbell:
            theta_paraboloid, z_paraboloid = np.meshgrid(self.theta_1d / 2, z_paraboloid)
        else:
            theta_paraboloid, z_paraboloid = np.meshgrid(self.theta_1d, z_paraboloid)

        # The radius at each height z, following the paraboloid's equation
        # Since z = k * r^2 - paraboloid_height,  solving for r gives r = sqrt((z+paraboloid_height)/k),
        # and k = paraboloid_height / light_radius^2 at z=0
        k = paraboloid_height / (self.light_radius ** 2)
        r_paraboloid = np.sqrt((z_paraboloid + paraboloid_height) / k)

        # Now, calculate the x and y coordinates
        x_paraboloid = -r_paraboloid * np.sin(theta_paraboloid)
        if self.shape.shapeType == ShapeType.HalfTubeHalfDumbbell:
            x_paraboloid += self.shape.rotationalRadius - 2 * self.shape.dumbbellMinorRadius
        y_paraboloid = r_paraboloid * np.cos(theta_paraboloid)

        mask = self.mask_outside_cross_section(x_paraboloid, y_paraboloid)
        x = np.where(mask, x_paraboloid, np.nan)
        y = np.where(mask, y_paraboloid, np.nan)
        z = np.where(mask, z_paraboloid, np.nan)
        ax.plot_surface(x, y, z, color='yellow', alpha=.5)

    def draw_electric_ring(self, ax):
        if self.shape.shapeType == ShapeType.HalfTubeHalfDumbbell:
            elec_area = np.pi * (self.collection_radius ** 2 - self.light_radius ** 2)
            elec_radius = (elec_area / np.pi * 2) ** .5  #half-circle
            ring_radius = np.linspace(0, elec_radius, 100)
            theta_ring, ring_radius = np.meshgrid(self.theta_1d / 2, ring_radius)
        else:
            ring_radius = np.linspace(self.light_radius, self.collection_radius, 100)
            theta_ring, ring_radius = np.meshgrid(self.theta_1d, ring_radius)

        x_ring = ring_radius * np.sin(theta_ring)
        y_ring = ring_radius * np.cos(theta_ring)
        z_ring = np.zeros_like(x_ring)  # Ensure z_ring has the same shape as x_ring and y_ring

        mask = self.mask_outside_cross_section(x_ring, y_ring)
        x = np.where(mask, x_ring, np.nan)
        y = np.where(mask, y_ring, np.nan)
        z = np.where(mask, z_ring, np.nan)
        ax.plot_surface(x, y, z, color='blue', alpha=.8)

    def draw_radiator(self, ax):
        # Plotting the axis as a red line
        ax.plot([0, 0], [0, 0], [-self.minZ() - self.emission_length-10, self.minZ() + self.emission_length+10], color='red')
        # Plotting the cricitcal co-rotational radius
        x_ring = self.corot_limit * np.cos(self.theta_1d)
        y_ring = self.corot_limit * np.sin(self.theta_1d)
        z_ring = np.zeros_like(self.theta_1d)  # Ring lies in the XY plane, so z is zero
        ax.plot(x_ring, y_ring, z_ring, linestyle='--', color='red')

        # Plotting the planes
        x_plane = np.linspace(-self.emission_radius, self.emission_radius, 2)
        z_plane_lower = np.linspace(-self.minZ(), -self.minZ() - self.emission_length, 2)
        z_plane_upper = np.linspace(self.minZ(), self.minZ() + self.emission_length, 2)

        # Plane on one side of the cylinder
        X_plane, Z_plane_lower = np.meshgrid(x_plane, z_plane_lower)
        X_plane, Z_plane_upper = np.meshgrid(x_plane, z_plane_upper)
        Y_plane_lower = np.full(X_plane.shape, 0)
        Y_plane_upper = np.full(X_plane.shape, 0)

        ax.plot_surface(X_plane, Y_plane_lower, Z_plane_lower, alpha=.8, color='darkgrey')
        ax.plot_surface(X_plane, Y_plane_upper, Z_plane_upper, alpha=.8, color='darkgrey')

        # Determine the maximum range for the axes
        max_range = max(self.minZ() + self.emission_length, self.collection_radius, self.shape.rotationalRadius)
        x_off = self.shape.rotationalRadius / 3

        # Set the same scale for all axes
        ax.set_xlim(-max_range + x_off, max_range + x_off)
        ax.set_ylim(-max_range, max_range)
        ax.set_zlim(-max_range, max_range)

        # Setting the labels with units [m]
        ax.set_xlabel('X axis [m]')
        ax.set_ylabel('Y axis [m]')
        ax.set_zlabel('Z axis (to Sun) [m]')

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
        if self.shape.shapeType == ShapeType.Tube:
            return [-self.shape.rotationalRadius, self.shape.rotationalRadius]
        elif self.shape.shapeType == ShapeType.DumbbellTube:
            return [-self.shape.oppositeRotationalRadius + self.shape.dumbbellMajorRadius, self.shape.rotationalRadius - self.shape.dumbbellMinorRadius]
        elif self.shape.shapeType == ShapeType.HalfTubeHalfDumbbell:
            return [-self.shape.tubeMaxRadius, -self.shape.tubeMinRadius]

