"""Render og_image.png (1200x630) for social-link previews.

Draws the current trend map from data/neurmoc_meta.json under the site
title, as the viewer and the manuscript draw it: nine flat classes of
0.05 Sv per year, hatching where a trend is not significant, and the dashed
lines of the cell cores. Shared links then show the actual result. Rerun
after regenerating the viewer data:

    py -3 make_og_image.py
"""

from __future__ import annotations

import json
from datetime import datetime
from pathlib import Path

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt  # noqa: E402
import numpy as np  # noqa: E402
from matplotlib.colors import BoundaryNorm, ListedColormap  # noqa: E402
from matplotlib.patches import Rectangle  # noqa: E402

HERE = Path(__file__).parent
OUT = HERE / "og_image.png"

INK = "#1a1a1a"
MUTED = "#64696c"
TEAL = "#316878"
BASIN_BOUNDARY = -34.0
DENSITY_STEP = 0.125
TYPE = 17.3        # type on the map, readable on a link card of half the size

plt.rcParams["font.family"] = ["Arial", "Liberation Sans", "DejaVu Sans"]
plt.rcParams["hatch.linewidth"] = 0.7

#: ColorBrewer RdBu_r anchors and the trend classes, as in app.js
#: (RDBU_R, divergingScale(0.05, 4))
RDBU_R = np.array([
    [5, 48, 97], [33, 102, 172], [67, 147, 195], [146, 197, 222],
    [209, 229, 240], [247, 247, 247], [253, 219, 199], [244, 165, 130],
    [214, 96, 77], [178, 24, 43], [103, 0, 31]], dtype=float) / 255
STEP, N = 0.05, 4
_ramp = np.column_stack([
    np.interp(np.linspace(0, 1, 2 * N + 5), np.linspace(0, 1, len(RDBU_R)), c)
    for c in RDBU_R.T])
COLORS = _ramp[2:-2].copy()
COLORS[N] = 0.975
LEVELS = STEP * (np.arange(2 * N + 2) - N - 0.5)
CMAP = ListedColormap(COLORS).with_extremes(
    under=_ramp[0], over=_ramp[-1], bad="#dbdbdb")
NORM = BoundaryNorm(LEVELS, CMAP.N)


def latitude_label(value: int) -> str:
    return f"{abs(value)}°" + ("N" if value > 0 else "S" if value < 0 else "")


def cell_cores(mean: np.ndarray, lats: np.ndarray):
    """Density rows of the mid-depth and abyssal cores, as app.js cellCores."""
    filled = np.isfinite(mean)
    top = np.argmax(np.where(filled, mean, -np.inf), axis=0).astype(float)
    low = np.argmin(np.where(filled, mean, np.inf), axis=0).astype(float)
    nlev, nlat = mean.shape

    def smooth(raw):
        out = np.empty(nlat)
        for i in range(nlat):
            k = min(i, nlat - 1 - i, 2)
            out[i] = np.floor(raw[i - k:i + k + 1].mean() + 0.5)
        return np.clip(out, 0, nlev - 1)

    mid, abyssal = smooth(top), smooth(low)
    # outside the positive cell: the nearest row inside it, toward the maximum
    # where two rows are equally near
    for j in np.flatnonzero(lats >= -55.5):
        if mean[int(mid[j]), j] <= 0:
            inside = np.flatnonzero(np.nan_to_num(mean[:, j]) > 0)
            if inside.size:
                mid[j] = min(inside, key=lambda m: (abs(m - mid[j]), abs(m - top[j])))
    mid[lats < -55.5] = np.nan
    return mid, abyssal


meta = json.loads((HERE / "data" / "neurmoc_meta.json").read_text("utf-8"))
trend = np.asarray(meta["trend"]["slope_per_year"], dtype=float)
trend[trend <= -900] = np.nan
mean_state = np.asarray(meta["baseline_yz"], dtype=float)
mean_state[mean_state <= -900] = np.nan
significant = np.asarray(meta["trend"]["significant"], dtype=bool)
lats = np.asarray(meta["latitudes"], dtype=float)
dens = np.asarray(meta["densities"], dtype=float)
mid_core, abyssal_core = cell_cores(mean_state, lats)
period = " to ".join(
    datetime.strptime(meta["time_labels"][i], "%Y-%m").strftime("%B %Y")
    for i in (0, -1))
trend_years = f"{meta['time_labels'][0][:4]}–{meta['time_labels'][-1][:4]}"

fig = plt.figure(figsize=(12, 6.3), dpi=100, facecolor="white")
fig.add_artist(Rectangle((0, 0.983), 1, 0.017, color=TEAL,
                         transform=fig.transFigure, linewidth=0))
fig.text(0.055, 0.868, "NeuralMOC", fontsize=42, fontweight="bold", color=INK)
fig.text(0.055, 0.800,
         "Satellite-based monitoring of the ocean overturning circulation "
         "with deep learning", fontsize=17, color=TEAL)
fig.text(0.055, 0.747,
         f"Interactive viewer: monthly anomalies and trends, {period}",
         fontsize=13.5, color=MUTED)

# the trend map, split into SMOC | AMOC like the viewer
split = int(np.searchsorted(lats, BASIN_BOUNDARY))
x0, x1, gap = 0.100, 0.893, 0.012
per_lat = (x1 - x0 - gap) / lats.size
density_edges = dens[0] + DENSITY_STEP * (np.arange(dens.size + 1) - 0.5)
mesh = None
for sl, label, left in ((slice(0, split), "SMOC", x0),
                        (slice(split, None), "AMOC", x0 + split * per_lat + gap)):
    la = lats[sl]
    edges = np.append(la - 0.5, la[-1] + 0.5)
    ax = fig.add_axes([left, 0.135, la.size * per_lat, 0.50])
    mesh = ax.pcolormesh(edges, density_edges,
                         np.ma.masked_invalid(trend[:, sl]), cmap=CMAP, norm=NORM)
    # a hatched rectangle per run of cells whose trend is not significant
    for k in range(dens.size):
        fails = np.concatenate(
            [[False], ~significant[k, sl] & np.isfinite(trend[k, sl]), [False]])
        change = np.flatnonzero(np.diff(fails.astype(int)))
        for a, b in zip(change[::2], change[1::2]):
            ax.add_patch(Rectangle((edges[a], density_edges[k]),
                                   edges[b] - edges[a], DENSITY_STEP, fill=False,
                                   hatch="//", edgecolor="#9e9e9e", linewidth=0))
    for rows in ((mid_core, abyssal_core) if label == "SMOC" else (mid_core,)):
        core = dens[0] + DENSITY_STEP * rows[sl]
        ax.plot(la, core, "-", color="white", alpha=0.65, linewidth=3.4)
        ax.plot(la, core, "--", color="black", linewidth=1.8)
    ax.set_xlim(edges[0], edges[-1])
    ax.set_ylim(density_edges[-1], density_edges[0])
    ticks = np.arange(-60, 70, 20)
    ticks = ticks[(ticks > edges[0]) & (ticks < edges[-1])]
    ax.set_xticks(ticks, [latitude_label(int(v)) for v in ticks])
    ax.set_yticks(np.arange(35, 37.01, 0.5))
    ax.tick_params(labelsize=TYPE, labelcolor=INK, color=INK, length=5)
    if label == "AMOC":
        ax.tick_params(left=False, labelleft=False)
    else:
        ax.set_ylabel("Density σ$_2$ (kg m$^{-3}$)", fontsize=TYPE, color=INK)
    for spine in ax.spines.values():
        spine.set_color(INK)
        spine.set_linewidth(0.9)
    ax.set_title(label, fontsize=TYPE, color=INK, pad=6)

low = bool(np.nanmin(trend) < LEVELS[0])
high = bool(np.nanmax(trend) > LEVELS[-1])
bar = fig.colorbar(mesh, cax=fig.add_axes([0.910, 0.135, 0.018, 0.50]),
                   extend={(False, False): "neither", (True, False): "min",
                           (False, True): "max", (True, True): "both"}[low, high],
                   extendfrac=0.055, ticks=np.arange(-0.2, 0.21, 0.1))
bar.ax.set_yticklabels([f"{v:.1f}".replace("-", "−") if abs(v) > 1e-9 else "0.0"
                        for v in np.arange(-0.2, 0.21, 0.1)])
bar.ax.tick_params(labelsize=TYPE, labelcolor=INK, color=INK)
bar.ax.minorticks_off()
bar.outline.set_edgecolor(INK)
fig.text(0.988, 0.6492, "Trend (Sv yr$^{-1}$)", fontsize=TYPE, color=INK, ha="right")
fig.text(0.055, 0.036,
         f"Overturning trend, {trend_years}; hatched where not significant  ·  "
         "huaiyuwei.github.io/neurmoc", fontsize=13, color=MUTED)

fig.savefig(OUT, dpi=100, facecolor="white")
print(f"wrote {OUT} ({OUT.stat().st_size / 1e3:.0f} KB)")
