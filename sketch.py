# A 3D sketch of a habitat with matplotlib. The shapes themselves come from geometry.py.
import numpy as np
import matplotlib.pyplot as plt
from geometry import Geometry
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

        # the hull (or the floors, see shape.plotHullGround), photovoltaics, mirrors, axis, co-rotation limit and radiator,
        # with the fine sampling of geometry.py that the resolution None stands for
        geometry = Geometry(self.shape, self.light_radius, self.collection_radius, self.emission_radius, self.emission_length,
                            self.corot_limit, self.groundRadii, resolution=None)
        for part in geometry.parts():
            if part.kind == "line":
                ax.plot(part.x, part.y, part.z, **part.style)
            else:
                ax.plot_surface(part.x, part.y, part.z, **part.style)

        # Determine the maximum range for the axes
        max_range = max(geometry.minZ() + self.emission_length, self.collection_radius, self.shape.rotationalRadius)
        x_off = self.shape.rotationalRadius / 3

        # Set the same scale for all axes
        ax.set_xlim(-max_range + x_off, max_range + x_off)
        ax.set_ylim(-max_range, max_range)
        ax.set_zlim(-max_range, max_range)

        # Setting the labels with units [m]
        ax.set_xlabel('X axis [m]')
        ax.set_ylabel('Y axis [m]')
        ax.set_zlabel('Z axis (to Sun) [m]')

        return self.fig
