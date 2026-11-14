# Draws the three figures of the section "How the model works" on the start page docs/index.html:
# the energy flow diagram, the cross-section of a rotating habitat, and the chart of self-weight.
# They are static inline SVG. This script writes them into index.html between the comments
# <!-- figure:NAME --> and <!-- /figure:NAME -->. Their colours come from docs/site.css (.diagram).
# Usage (from the repository root):  python docs/figures.py
# docs/build.py runs it too, so the energy flow diagram follows the model.
import math
import os
import re
import sys

DOCS = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(DOCS))

import helpers
import webapi

FLOW_POPULATION = 100  # the habitat of the energy flow diagram: small enough that the hull still carries a visible share


def f(v):
    return ("%.1f" % v).rstrip("0").rstrip(".")


def band(x0, t0, b0, x1, t1, b1, cls, extra=""):
    xm = (x0 + x1) / 2
    d = "M%s,%s C%s,%s %s,%s %s,%s L%s,%s C%s,%s %s,%s %s,%s Z" % (
        f(x0), f(t0), f(xm), f(t0), f(xm), f(t1), f(x1), f(t1),
        f(x1), f(b1), f(xm), f(b1), f(xm), f(b0), f(x0), f(b0))
    return '<path class="band %s" d="%s"%s/>' % (cls, d, extra)


def rect(x, y, w, h, cls, extra=""):
    return '<rect class="%s" x="%s" y="%s" width="%s" height="%s"%s/>' % (cls, f(x), f(y), f(w), f(h), extra)


def text(x, y, s, cls="", anchor=None, extra=""):
    a = ' text-anchor="%s"' % anchor if anchor else ""
    c = ' class="%s"' % cls if cls else ""
    return '<text x="%s" y="%s"%s%s%s>%s</text>' % (f(x), f(y), c, a, extra, s)


# ------------------------------------------------------------------ energy flow
def flows(population=FLOW_POPULATION):
    """The energy flows of a default habitat, in units of its habitat power.
    The small flows at the windows (heating of the habitat, window cooling) count as light entering the habitat."""
    inp = webapi.make_input({"population": population})
    hab = webapi.computeHabitats(inp, [population])[0]
    P = hab.habPower
    irradiation = helpers.getIrradiation(inp.solarDistance, inp.shadedFraction)
    lc = hab.lightCollection
    onMirrors = lc.lightCollectionArea * irradiation
    onPanels = hab.electricArea * irradiation
    light = hab.lightPower + lc.lightAbsPower + lc.windowToHabPower + lc.windowCoolingPower
    return {"mirrorLoss": (onMirrors - lc.windowPower) / P, "windowLoss": (lc.windowPower - light) / P, "light": light / P,
            "electricity": hab.electricFraction, "pumps": hab.electricCoolingPower / P,
            "panelLoss": (onPanels - hab.electricPower) / P, "hull": hab.hullPower / P}


def flow():
    s = 80.0  # pixels per habitat power
    q = flows()
    mLoss, wLoss, light, elec, pvLoss, hull = [q[k] * s for k in ["mirrorLoss", "windowLoss", "light", "electricity", "panelLoss", "hull"]]
    pump = max(2.5, q["pumps"] * s)
    cool = light + elec - hull
    W, H = 960, 432
    o = []
    o.append('<defs>'
             '<linearGradient id="fadeLoss" x1="0" x2="1" y1="0" y2="0"><stop offset="0" class="s-loss" stop-opacity="1"/><stop offset="1" class="s-loss" stop-opacity="0"/></linearGradient>'
             '<linearGradient id="lightToHeat" x1="0" x2="1" y1="0" y2="0"><stop offset="0" class="s-light"/><stop offset="1" class="s-heat"/></linearGradient>'
             '<linearGradient id="elecToHeat" x1="0" x2="1" y1="0" y2="0"><stop offset="0" class="s-elec"/><stop offset="1" class="s-heat"/></linearGradient>'
             '<linearGradient id="lightToElec" x1="0" x2="1" y1="0" y2="0"><stop offset="0" class="s-light"/><stop offset="1" class="s-elec"/></linearGradient>'
             '</defs>')
    # x positions of the node bars (10 wide)
    xSun, xCol, xWin, xHab0, xHab1, xRad, xSpace = 14, 170, 330, 560, 640, 790, 936
    ySun = 58
    mTop = 48                      # mirror node
    mBot = mTop + mLoss + wLoss + light
    lTop = mTop + mLoss + wLoss    # lighting stream, straight into the habitat
    lBot = mBot
    eTopHab, eBotHab = lBot, lBot + elec
    pTop = 292                     # photovoltaics node
    pBot = pTop + elec + pump + pvLoss
    # sunlight to the collectors
    o.append(band(xSun + 10, ySun, ySun + mLoss + wLoss + light, xCol, mTop, mBot, "f-light"))
    o.append(band(xSun + 10, ySun + mLoss + wLoss + light, ySun + mLoss + wLoss + light + elec + pump + pvLoss, xCol, pTop, pBot, "f-light"))
    # losses fade out
    o.append(rect(xCol + 10, mTop, 150, mLoss, "band", ' fill="url(#fadeLoss)"'))
    o.append(rect(xWin + 10, mTop + mLoss, 120, wLoss, "band", ' fill="url(#fadeLoss)"'))
    o.append(rect(xCol + 10, pTop + elec + pump, 150, pvLoss, "band", ' fill="url(#fadeLoss)"'))
    # mirrors to windows, windows to habitat
    o.append(rect(xCol + 10, mTop + mLoss, xWin - xCol - 10, wLoss + light, "band f-light"))
    o.append(rect(xWin + 10, lTop, xHab0 - xWin - 10, light, "band f-light"))
    # electricity to the habitat, and to the pumps underneath it
    o.append(band(xCol + 10, pTop, pTop + elec, xHab0, eTopHab, eBotHab, "f-elec"))
    yPump = 330
    radTop = 204
    radBot = radTop + cool + pump
    o.append(band(xCol + 10, pTop + elec, pTop + elec + pump, 300, yPump, yPump + pump, "f-elec"))
    o.append(rect(300, yPump, 400, pump, "band f-elec"))
    o.append(band(700, yPump, yPump + pump, xRad, radTop + cool, radBot, "f-elec"))
    # inside the habitat everything turns into heat
    o.append(rect(xHab0, lTop, xHab1 - xHab0, light, "band", ' fill="url(#lightToHeat)"'))
    o.append(rect(xHab0, eTopHab, xHab1 - xHab0, elec, "band", ' fill="url(#elecToHeat)"'))
    o.append('<rect class="habitat" x="%s" y="%s" width="%s" height="%s" rx="6"/>' % (f(xHab0), f(lTop - 34), f(xHab1 - xHab0), f(light + elec + 68)))
    # heat out: hull and coolant
    hullY = 122
    o.append(band(xHab1, lTop, lTop + hull, xRad, hullY, hullY + hull, "f-heat"))
    o.append(rect(xRad, hullY, xSpace - xRad, hull, "band f-heat"))
    o.append(band(xHab1, lTop + hull, eBotHab, xRad, radTop, radTop + cool, "f-heat"))
    o.append(rect(xRad + 10, radTop, xSpace - xRad - 10, cool + pump, "band f-heat"))
    # node bars
    o.append(rect(xSun, ySun, 10, mLoss + wLoss + light + elec + pump + pvLoss, "node", ' rx="2"'))
    o.append(rect(xCol, mTop, 10, mBot - mTop, "node", ' rx="2"'))
    o.append(rect(xCol, pTop, 10, pBot - pTop, "node", ' rx="2"'))
    o.append(rect(xWin, mTop + mLoss, 10, wLoss + light, "node", ' rx="2"'))
    o.append(rect(xRad, radTop, 10, radBot - radTop, "node", ' rx="2"'))
    o.append(rect(xSpace, hullY - 8, 10, radBot - hullY + 16, "node", ' rx="2"'))
    # node labels
    o.append(text(xSun, ySun - 12, "Sunlight", "node"))
    o.append(text(xCol, mTop - 12, "Mirrors", "node"))
    o.append(text(xWin + 14, mTop + mLoss - 10, "Windows", "node"))
    o.append(text(xCol, pBot + 20, "Photovoltaics", "node"))
    o.append(text((xHab0 + xHab1) / 2, lTop - 14, "Habitat", "node", "middle"))
    o.append(text(xRad + 14, radTop - 10, "Radiator", "node"))
    o.append(text(xSpace + 10, hullY - 18, "Deep space", "node", "end"))
    # flow labels
    o.append(text(xCol + 24, mTop + mLoss / 2 + 5, "lost at the mirrors", "minor"))
    o.append(text(xWin + 24, mTop + mLoss + wLoss / 2 + 5, "reflected by the windows", "minor"))
    o.append(text(xCol + 24, pTop + elec + pump + pvLoss / 2 + 5, "not converted", "minor"))
    o.append(text(445, lTop + light / 2 + 5, "light", "", "middle"))
    o.append(text(300, 297.7, "electricity", "", "middle"))
    o.append(text(500, yPump + 19, "electricity for the coolant pumps", "minor", "middle"))
    o.append(text((xHab0 + xHab1) / 2, eBotHab + 21, "ends as heat", "minor", "middle"))
    o.append(text(xRad - 12, hullY - 8, "heat through the hull", "minor", "end"))
    o.append(text(715, (lTop + hull + eBotHab + radTop + radTop + cool) / 4 + 5, "heat in the coolant", "", "middle"))
    o.append(text((xRad + 10 + xSpace) / 2, radTop + (cool + pump) / 2 + 5, "radiated", "", "middle"))
    body = "\n      ".join(x for x in o if x)
    return ('<svg viewBox="0 0 %d %d" role="img" aria-label="Energy flow diagram: sunlight is collected by mirrors and photovoltaics, '
            'enters the habitat as light and electricity, turns into heat, and leaves through the hull and through coolant and radiators.">\n      %s\n    </svg>') % (W, H, body)


# ------------------------------------------------------------------ cross-section with floors and supports
def polar(cx, cy, r, deg):
    a = math.radians(deg)
    return cx + r * math.cos(a), cy + r * math.sin(a)


def arrowhead(x, y, deg, size=7.0, cls="ink"):
    """Triangle with its tip at (x, y), pointing in direction deg (SVG angles, y down)."""
    a = math.radians(deg)
    bx, by = x - size * math.cos(a), y - size * math.sin(a)
    nx, ny = -math.sin(a) * size * 0.42, math.cos(a) * size * 0.42
    return '<polygon class="%s" points="%s,%s %s,%s %s,%s"/>' % (cls, f(x), f(y), f(bx + nx), f(by + ny), f(bx - nx), f(by - ny))


def section():
    W, H = 480, 494
    cx, cy, R = 240, 256, 170
    o = []
    # floors: the ground of each floor, from the rim inward; height = constant part + part that grows as gravity falls
    grounds, r = [], R - 10
    while r > 12:
        grounds.append(r)
        r -= 10 + 10 * (R - 10) / r
    # critical co-rotational radius
    o.append('<circle class="crit" cx="%d" cy="%d" r="210"/>' % (cx, cy))
    # hull
    o.append('<circle class="hull" cx="%d" cy="%d" r="%d"/>' % (cx, cy, R - 5))
    # left half: hoops
    for g in grounds:
        x0, y0 = polar(cx, cy, g, 90)
        x1, y1 = polar(cx, cy, g, 270)
        o.append('<path class="hoop" d="M%s,%s A%s,%s 0 0 1 %s,%s"/>' % (f(x0), f(y0), f(g), f(g), f(x1), f(y1)))
    # hoop tension: a double arrow along the ring, between the two outermost grounds
    rt = (grounds[0] + grounds[1]) / 2
    a0, a1 = 160, 200
    x0, y0 = polar(cx, cy, rt, a0)
    x1, y1 = polar(cx, cy, rt, a1)
    o.append('<path class="hoop thin" d="M%s,%s A%s,%s 0 0 1 %s,%s"/>' % (f(x0), f(y0), f(rt), f(rt), f(x1), f(y1)))
    o.append(arrowhead(x0, y0, a0 - 90, 7, "hoopfill"))
    o.append(arrowhead(x1, y1, a1 + 90, 7, "hoopfill"))
    # right half: cables to the axis, tapered, and bridges between them
    angles = [-75, -50, -25, 0, 25, 50, 75]
    for a in angles:
        t = math.radians(a)
        nx, ny = -math.sin(t), math.cos(t)
        xi, yi = polar(cx, cy, 5, a)
        xo, yo = polar(cx, cy, grounds[0], a)
        wi, wo = 2.6, 0.6
        o.append('<polygon class="cablefill" points="%s,%s %s,%s %s,%s %s,%s"/>' % (
            f(xi + nx * wi), f(yi + ny * wi), f(xo + nx * wo), f(yo + ny * wo), f(xo - nx * wo), f(yo - ny * wo), f(xi - nx * wi), f(yi - ny * wi)))
    for g in grounds:
        pts = [polar(cx, cy, g, a) for a in [-90] + angles + [90]]
        o.append('<polyline class="bridge" points="%s"/>' % " ".join("%s,%s" % (f(x), f(y)) for x, y in pts))
    # gravity arrows down the middle, length in proportion to the radius
    for g in grounds:
        L = 0.12 * g
        o.append('<line class="grav" x1="%d" y1="%s" x2="%d" y2="%s"/>' % (cx, f(cy + g - L - 1), cx, f(cy + g - 5)))
        o.append(arrowhead(cx, cy + g - 1, 90, min(6.5, L * 0.8 + 1.5), "ink"))
    # axis and rotation
    o.append('<circle class="ink" cx="%d" cy="%d" r="3.2"/>' % (cx, cy))
    ra = 17
    x0, y0 = polar(cx, cy, ra, 250)
    x1, y1 = polar(cx, cy, ra, 110)
    o.append('<path class="rot" d="M%s,%s A%d,%d 0 0 0 %s,%s"/>' % (f(x0), f(y0), ra, ra, f(x1), f(y1)))
    o.append(arrowhead(x1, y1, 110 - 90 - 12, 6.5, "ink"))
    # labels
    o.append('<line class="hoop" x1="8" y1="18" x2="30" y2="18"/>')
    o.append(text(36, 23, "Hoops", "node"))
    o.append('<line class="bridge" x1="450" y1="18" x2="472" y2="18"/>')
    o.append(text(444, 23, "Cables and bridges", "node", "end"))
    o.append(text(cx, cy + R + 21, "gravity grows outward", "minor", "middle"))
    o.append(text(472, 486, "critical co-rotational radius", "minor critlabel", "end"))
    body = "\n      ".join(o)
    return ('<svg viewBox="0 0 %d %d" role="img" aria-label="Cross-section of a rotating habitat seen along its axis: floors get taller towards the axis, '
            'gravity grows outward, and the load is held either by hoops in ground and hull or by tapered cables to the axis with bridges between them.">\n      %s\n    </svg>') % (W, H, body)


# ------------------------------------------------------------------ structural mass per supported mass
def selfweight():
    W, H = 480, 486
    x0, x1, yT, yB = 62, 456, 52, 412
    xmax, ymax = 1.5, 2.0
    px = lambda r: x0 + r / xmax * (x1 - x0)
    py = lambda v: yB - v / ymax * (yB - yT)
    noSelf = lambda r: r * r
    cable = lambda r: r * math.sqrt(math.pi / 2) * math.exp(r * r / 2) * math.erf(r / math.sqrt(2))
    hoop = lambda r: 1 / (r ** -2 - 1) if 0 < r < 1 else (0 if r == 0 else 1e9)

    def curve(fn):
        pts, r, prev = [], 0.0, None
        while r <= xmax + 1e-9:
            v = fn(r)
            if v > ymax:
                lo, hi = prev[0], r     # find where the curve leaves the plot
                for _ in range(40):
                    mid = (lo + hi) / 2
                    lo, hi = (mid, hi) if fn(mid) < ymax else (lo, mid)
                pts.append((lo, ymax))
                break
            pts.append((r, v))
            prev = (r, v)
            r += 0.02
        return pts

    def path(pts, cls):
        return '<path class="%s" d="M%s"/>' % (cls, " L".join("%s,%s" % (f(px(r)), f(py(v))) for r, v in pts))

    o = []
    for v in [0, 1, 2]:
        o.append('<line class="grid" x1="%d" y1="%s" x2="%d" y2="%s"/>' % (x0, f(py(v)), x1, f(py(v))))
        o.append(text(x0 - 9, py(v) + 4.5, str(v), "minor", "end"))
    for r in [0, 0.5, 1, 1.5]:
        o.append('<line class="grid" x1="%s" y1="%d" x2="%s" y2="%d"/>' % (f(px(r)), yT, f(px(r)), yB))
        o.append(text(px(r), yB + 19, ("%g" % r), "minor", "middle"))
    o.append('<line class="critline" x1="%s" y1="%d" x2="%s" y2="%d"/>' % (f(px(1)), yT, f(px(1)), yB))
    cn, cc, ch = curve(noSelf), curve(cable), curve(hoop)
    o.append(path(cn, "noself"))
    o.append(path(cc, "cable"))
    o.append(path(ch, "hoop"))
    o.append(text(px(ch[-1][0]), yT - 10, "hoop", "node hooplabel", "middle"))
    o.append(text(px(cc[-1][0]), yT - 10, "cable", "node cablelabel", "middle"))
    o.append(text(W - 6, yT - 10, "load alone", "node", "end"))
    o.append(text(px(1) + 8, yB - 10, "critical co-rotational radius", "minor critlabel"))
    o.append(text((x0 + x1) / 2, H - 22, "distance from the axis, in critical co-rotational radii", "minor", "middle"))
    o.append(text(20, (yT + yB) / 2, "structural mass per mass held", "minor", "middle", ' transform="rotate(-90 20 %s)"' % f((yT + yB) / 2)))
    body = "\n      ".join(o)
    return ('<svg viewBox="0 0 %d %d" role="img" aria-label="Chart of the structural mass needed per mass held, against the distance from the axis. '
            'A hoop needs ever more mass and cannot reach the critical co-rotational radius. A tapered cable can, at steeply growing mass. '
            'Both lie above the mass that the load alone would need.">\n      %s\n    </svg>') % (W, H, body)


FIGURES = {"flow": flow, "section": section, "selfweight": selfweight}


def update(path=os.path.join(DOCS, "index.html")):
    """Replaces the figures in the start page. Returns True if the page changed."""
    with open(path, encoding="utf-8", newline="") as fh:
        page = fh.read()
    new = page.replace("\r\n", "\n")
    for name, draw in FIGURES.items():
        pattern = r"(<!-- figure:%s -->)[\s\S]*?(<!-- /figure:%s -->)" % (name, name)
        new, n = re.subn(pattern, lambda m: m.group(1) + "\n    " + draw() + "\n    " + m.group(2), new)
        if n != 1:
            raise Exception("docs/index.html has no place for the figure '%s'" % name)
    if "\r\n" in page:
        new = new.replace("\n", "\r\n")
    if new != page:
        with open(path, "w", encoding="utf-8", newline="") as fh:
            fh.write(new)
    return new != page


if __name__ == "__main__":
    print("figures of docs/index.html " + ("updated" if update() else "unchanged"))
