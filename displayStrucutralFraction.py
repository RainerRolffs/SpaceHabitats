import math

from input import Input
from structure import Structure
import matplotlib.pyplot as plt
import numpy as np
import matplotlib.cm as cm

class DisplayStructuralFraction:
    def __init__(self):
        self.inp = Input()
        self.inp.maxGravity = 10 #9.81
        self.inp.stressPerDensity = 1e5
        self.inp.distanceBetweenVerticalCables = 50

    def plotStructuralMassFraction(self):
        struc = Structure(self.inp, rotationalRadius=100)

        N = 1000
        xvals = [i/N * 1.5 for i in range(N)]  # fractions of co-rot. radius
        vert = [struc.ComputeVerticalStructuralFraction(radius=xvals[i] * struc.coRotationalRadius,
                                                        withBridges=False) for i in range(N)]
        vertBridges = [struc.ComputeVerticalStructuralFraction(radius=xvals[i] * struc.coRotationalRadius,
                                                        withBridges=True) for i in range(N)]
        hor = [struc.ComputeHorizontalStructuralFraction(radius= xvals[i] * struc.coRotationalRadius) for i in range(N)]
        noself = [struc.ComputeStructuralFractionWithoutSelfWeight(radius= xvals[i] * struc.coRotationalRadius) for i in range(N)]

        fig, ax = plt.subplots()
        ax.set_title("Structural mass fraction")
        ax.set_xlabel("Ratio of radius to critical co-rotational radius")
        ax.set_ylabel("Ratio of structural mass to supported mass")
#        ax.semilogy()

        ax.set_ylim(0, 2)

        ax.plot(xvals, vert, label="Vertical",
                linestyle="-", color="green")
        ax.plot(xvals, vertBridges, label="Vertical with Bridges", linestyle="-",
                color="red")
        ax.plot(xvals, hor, label="Horizontal",
                linestyle="-", color="blue")
        ax.plot(xvals, noself, label="No Self-Weight", linestyle="-", color="black")
        plt.subplots_adjust(right=0.75)

    def plotCrossSection(self):
        M = 1e5
        strucDensity = 8e3  # strong steel with sigma=8e8
        N = 1000
        fig, ax = plt.subplots()
        ax.set_title("Vertical Cable Cross Section")
        ax.set_xlabel("Cross Section [10⁻³ m²]")
        ax.set_ylabel("Radius [km]")
        ax.invert_yaxis()  # Makes lower values appear at bottom (standard for depth)
        scale_area = 1e3  # To convert from m² to 10⁻³ m²
        scale_radius = 1e-3  # m to km

        rotRadii = [4e4, 2e4, 1e4, 5e3, 1e3, 1e2]
        colors = cm.rainbow(np.linspace(0, 1, len(rotRadii)))  # rainbow colors

        print("cross section without self-weight %.1e m²" % (M * self.inp.maxGravity / self.inp.stressPerDensity / strucDensity))
        for idx, rotRadius in enumerate(rotRadii):
            struc = Structure(self.inp, rotationalRadius=rotRadius)

            yvals = np.array([i / N * rotRadius for i in range(N)])
            A = np.array([
                M * self.inp.maxGravity / self.inp.stressPerDensity / strucDensity *
                math.exp((rotRadius ** 2 - y ** 2) / (2 * struc.coRotationalRadius ** 2))
                for y in yvals
            ])
            # Extend for plotting zero at edge
            yvals = np.append(yvals, rotRadius)
            A = np.append(A, 0)

            label = f"{rotRadius * scale_radius:.0f} km"
            if rotRadius < 1e3:
                label = f"{rotRadius * scale_radius:.1f} km"
            ax.fill_betweenx(
                np.array([y * scale_radius for y in yvals]),
                np.zeros(N + 1),
                np.array([a * scale_area for a in A]),
                label=label,
                color=colors[idx]
            )
            ax.axhline(struc.coRotationalRadius * scale_radius, linestyle='--', color=colors[idx])
            print(label + " structural mass: " +f"{M * struc.ComputeVerticalStructuralFraction(rotRadius, False) / 1e3:.1f} t"
            +" cross section at axis %.1e m²" % (M * self.inp.maxGravity / self.inp.stressPerDensity / strucDensity
                                                * math.exp((rotRadius ** 2) / (2 * struc.coRotationalRadius ** 2))))

        ax.axvline(M * self.inp.maxGravity / self.inp.stressPerDensity / strucDensity * scale_area,
                   linestyle=':', color='black')

        # Get handles and labels, then reverse them
        handles, labels = ax.get_legend_handles_labels()
        ax.legend(handles[::-1], labels[::-1], loc='upper left', bbox_to_anchor=(1, 1), title="Rotational Radius")
        plt.tight_layout()
        plt.show()


if __name__ == '__main__':
    display = DisplayStructuralFraction()
    display.plotCrossSection()
