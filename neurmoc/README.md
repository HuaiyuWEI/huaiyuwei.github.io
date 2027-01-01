# NeuralMOC Interactive Viewer

Browser-based viewer for the NeuralMOC reconstruction (published at
https://huaiyuwei.github.io/neurmoc/). Vanilla HTML/CSS/JS, no build step.
NeuralMOC was first released as NeurMOC; file names, the repository, the Zenodo
record and the address of the page keep that name.

The data come from the m26r8 reference network (PCAinY64 ResNet 192x96x48
swish). The reconstruction is the overturning **anomaly** relative to its own
April 2003–December 2024 mean at each latitude-density point (as in the
released `NeurMOC_data` files), and the viewer carries **all eight production
input combinations** so visitors can switch inputs. Updated 2027-01-01 to the
current manuscript: the input measurement uncertainty of bottom pressure, sea
surface height and wind in place of the GRACE-only term, RAPID release
v2024-2, the locations and density levels of the manuscript's figures, and
the look of those figures.

## What it shows

- Three headline trends under the introduction (AMOC 40.5°N, mid-depth SMOC
  45.5°S and abyssal SMOC 60.5°S), in Sv per year with ±2σ, as the
  manuscript prints them. `app.js` computes them from the default
  combination's trend when the page loads, with the wording rules of the
  verdict above the line plot; each is a button to its location.
- An input-product selector (GRACE JPL/CSR × DUACS/NASA-SSH ×
  CCMP/ERA5): each of the eight production combinations is a separately
  generated stage-14 reconstruction by the same trained network. ERA5 is a
  reanalysis sensitivity input; reconstructed anomaly and trend panels follow
  the selection, while the mean-state reference and input-relevance maps remain fixed.
  A "difference vs. default" toggle switches the anomaly heatmaps to
  selected − default.
- The RAPID moored-array anomaly (release v2024-2) overlaid on the 26.5°N time
  series (same 2-year filter, following the project's standard RAPID protocol;
  the reconstruction and RAPID are both shown relative to their means over the
  shared months; the band is ±2 times RAPID's annual uncertainty, as in the
  manuscript's Fig. 4), plus a line that reads the local trend against the
  sign of its cell (a positive trend on a negative cell = weakening).
  At that location a note in the plot and a fifth box under it give the
  correlation and root-mean-square error of the two curves as drawn, for the
  selected combination.
- Light/dark theme (button in the header, persisted) and shareable URLs: the
  open tab, selected products, cell, month, color limit, diff mode, and
  significance test live in the URL hash ("Copy link"); `s=f` adds
  the FDR control, and its absence means the pointwise ±2σ default.
- Reference circulation (the 2004–2009 mean of the ACCESS training model),
  split into SMOC and AMOC sectors. This orientation panel is independent
  of the selected input-product reconstruction.
- Local anomaly time series with the total uncertainty envelope and the
  linear trend at the clicked cell, plus shortcuts to series of the manuscript,
  at the same latitudes and density levels: RAPID's (Fig. 4), the four of
  Fig. 5, and three of fig. S5. All but the last, the abyssal AMOC at 36.94,
  lie on the dashed core lines.
  The monthly envelope belongs to the default combination; the displayed trend
  slope and bootstrap serial term follow the selected combination. The envelope
  combines cross-model mapping, satellite-product, input measurement and
  network-ensemble uncertainty. The same four terms enter the trend budget in
  trend space, plus serial-sampling uncertainty; the input measurement term is
  included only for combinations with a Stage-16 estimate.
- 2003–2024 trend map: OLS slope with ±2σ from the moving-block bootstrap
  combined with the four terms above in trend space; thin diagonal hatching
  marks cells not significant under the selected test. A legend under the map
  names the hatching, the dashed cell-core lines and the white dots. The map,
  its hatching and every per-cell trend readout belong to the SELECTED
  input combination (stage 18 in the pipeline repo re-runs the project's
  trend estimator on all eight); the monthly uncertainty band in the time
  series remains the default combination's. A "Significance" control in that
  panel switches between the pointwise ±2σ criterion (default, the
  manuscript's main-map convention) and the pointwise criterion with FDR
  control (the manuscript's SI sensitivity test); the choice drives the
  hatching, the time-series label and trend-line color, the verdict above the
  plot, and the trend tooltip together, so the panels never disagree.
- Latitude–time Hovmöller diagram at a selected density level, with gray
  bars beside the panels at the months between the two satellite missions.
- About tab: a "Data and code" card with the dataset's DOI, license and
  version, the code repository, what the files hold, and the sources of the
  input and comparison data.
- Month-by-month snapshot with animation.

Hovering over any heatmap shows a value readout; clicking selects the cell.

## Files

- `index.html`, `app.js`, `styles.css` — the static viewer.
- `prepare_viewer_data.py` — reads the pipeline's RealWorld folder (the
  `NeurMOC_data.mat` export, the eight `Pred_RealWorld*.mat` combination
  reconstructions, `trend_error_budget.npz`, `input_noise_budget.npz`, and the
  m26r8 `insitu_v6/rapid/Rapid_LPF.npz` record)
  and writes:
  - `data/neurmoc_meta.json` (~160 KB): axes, exact month labels, baseline
    mean state, trend statistics (point + FDR masks), product-axis labels,
    the RAPID 26.5°N anomaly series, and the binary descriptors.
  - `data/neurmoc_core.bin` (~2.6 MB): int16 at 0.005 Sv — the default
    combination's anomaly cube `pred[t,k,j]` followed by its total
    uncertainty; enough to render the page. The 84 points of the densest level
    that the training model's water never reaches hold zeros in the export; here
    they are missing values, as in the manuscript's trend statistics (its trend
    map, Fig. 5C, ends above this level).
  - `data/neurmoc_combos.bin` (~9.2 MB): the seven other combinations
    `pred[c,t,k,j]` (index = obp·4 + ssh·2 + wind), downloaded when a
    non-default product is first selected. NaN cells encode as int16 min.
  - copies of the released `NeurMOC_data.mat` / `.nc` (record mean removed)
    for the download links.
- `data/neurmoc_trends.bin` (~200 KB) — per-combination trend statistics
  from the pipeline's `scripts/18_combination_trends.py`: float32
  `slope[c,k,j]`, float32 half-width of the ±2σ interval, then the
  per-point and FDR masks as uint8. Combination 0 reproduces the pipeline's
  current `NeurMOC_data` export, not the released V2 file beside it, whose
  uncertainty has the GRACE-only term. The slope, bootstrap serial term, and network-member
  trend spread vary by combination; mapping and input-product spreads are
  shared. Input measurement uncertainty is included for JPL + DUACS + CCMP and
  CSR + DUACS + CCMP (the bottom-pressure part of the latter uses JPL's errors
  as a proxy). It is unestimated and omitted for the other six combinations.
  Metadata preserves both coverage and proxy flags; the viewer identifies
  incomplete budgets.
- `prepare_lrp_data.py` and `data/lrp/` — relevance maps averaged over
  April 2003–December 2024, matching the manuscript's 12-month edge trim.
  The signed accounting series use the same 261 months. Their three input
  contributions plus the non-input residual sum to the demeaned prediction.
- `make_og_image.py` — renders `og_image.png` (the social-link preview
  card) from the meta file's trend map; rerun after regenerating data.

## The look of the plots

The plots follow the figures of the manuscript, so that a reader of the paper
finds the same picture here:

- Arial, one black for text and axes; closed frames around the maps, and on the
  curve plots axis lines only where there are ticks; every size in `app.js` is a
  ratio to the size of the type, as measured in the figures (8.25 pt type at
  18.4 cm).
- Flat color classes with a pointed end on the bar where values lie beyond:
  trends in nine classes of 0.05 Sv per year, the reference circulation in
  classes of 2 Sv, anomalies in 17 classes of an eighth of the chosen range,
  relevance in ten classes up to the round number nearest to the 99th
  percentile of the three maps (the rule that gives the limits of Fig. 6 and
  figs. S7 to S9).
- White dots with a gray ring where the reference circulation is negative,
  black dashed core lines with a light edge; on the abyssal line the dashes
  are set to the grid, so that one dot stands free in every gap.
- NeuralMOC in black with a gray ±2σ band, RAPID in orange, the trend line red
  (strengthening), blue (weakening) or gray (not significant); one color and
  one marker per input in the relevance plots.
- The color classes of the maps, the gray of missing values, and the hatching,
  dots and dashed lines on them are the same in the light and in the dark
  theme; text, axes, curves, and the land and ocean of the globes change with it
  (`PLOT_COLORS`, and the variables at the top of `styles.css`, which must be
  kept in step).
- Plots are laid out in the page's own pixels and drawn at the resolution of
  the screen; on phones the type is smaller, the maps are higher in proportion
  and the three globes stand in two rows.

## Updating the data

Regenerate the pipeline products with `scripts/run_stages_12_15_RealWorld.py`
(it runs stage 14 for every required product combination and stage 15 for the
mapping/product budget), run Stage 16 (`scripts/16_input_noise_montecarlo.py`)
for the input measurement uncertainty, then Stage 18 for per-combination trend
statistics.
Refresh the RealWorld folder's `NeurMOC_data.mat`/`.nc`, whose anomalies are
still relative to 2004–2009, with `scripts/fig02_real_world_test.py`.
These are export operations; MATLAB scripts produce the manuscript figures.
The downloads are the released files in the pipeline's `PublicVersion/data`,
which have the record mean removed; update them separately, as the script
stops if their reconstruction differs from the one it shows. The files of
release V2 (September 2026) carry the uncertainty with the GRACE-only term,
which the "Data and code" card says; a new release should drop that sentence.
Use an activated `neurmoc` Python environment so its scientific libraries
and native-library search paths are available. From this directory:

```powershell
python .\prepare_viewer_data.py
python .\prepare_viewer_data.py --realworld <RealWorld folder>
python .\prepare_lrp_data.py
```

The script validates that the default combination reproduces the
`NeurMOC_data` export, that the time-dependent product-spread month axis is an
exact match, that the exported uncertainty reproduces its four source terms,
that the input term perturbs all three inputs together, and that every
combination is tested at the same points and empty at the same others. It
writes its files only after the last check. The LRP exporter requires a matching run, network, and exact map-month
axis, and checks the maps against trimmed Stage-17 products. For an older
full-record Stage-20 sweep, run `scripts/20_lrp_all_cells.py --refresh-map-window`
in the pipeline first: it explains only the excluded edge months and updates
the map reduction without retraining. A normal full Stage-20 run also saves
the trimmed reduction. Bump the `?v=` query
strings in `index.html` (stylesheet + script) when changing
`app.js`/`styles.css`, and the `META_PATH`/`LRP_META_PATH` stamps in `app.js`
after regenerating data (they gate the metadata fetches); the binaries
themselves are cache-busted automatically by content hash.

After a new data release, also revise the "Data and code" card on the About
tab of `index.html` (version, DOI, period) and the RAPID numbers and period
quoted in "How it is evaluated". The headline trends and the RAPID box under the
line plot need no edit: they are computed from the data.

## Launch locally

```powershell
py -3 -m http.server 8000     # from this directory, then open localhost:8000
```

or `powershell -ExecutionPolicy Bypass -File .\start_viewer.ps1`. Add
`-RefreshData` only when you intentionally want to regenerate the viewer files
from the m26r8 pipeline defaults before serving them; it leaves out the
relevance files, which `prepare_lrp_data.py` writes. These servers send
`index.html` as it is, so its front matter and the Liquid of the site menu show
as text at the top of the page, and the picture in About, which lies outside
this folder, is missing; GitHub Pages fills both in, and the viewer itself
works either way.

## Notes

- Array order is `[combo, time, density, latitude]`; density is σ₂ and
  increases downward in the plots.
- Month labels come from the pipeline's explicit `time_month` coordinates
  (the v1 float-derived labels shifted every December into January).
- Trend, its ±2σ CI, and both significance masks are read directly from
  the export (no recomputation in the browser); the trend panel's
  "Significance" control chooses which mask every panel displays (all of
  them read `trendSigAt()` in app.js, so they can never diverge). The default
  is the pointwise ±2σ criterion; with FDR control, cells whose ±2σ CI excludes zero but
  fail the FDR gate are labeled as exactly that. FDR-significant cells are a
  strict subset of per-point ones, so switching to FDR only ever removes
  significant area.
- The monthly mapping-error term removes each branch-window error mean
  separately, then pools the centered errors from 15 MRI scenario-branch
  windows. Its sample SD uses denominator 3915 − 15 at fully supported
  cells (15 windows × 261 months), not a grand-centered SD. The pooled
  samples are serially correlated and the scenario branches share member
  lineages; they are not independent replicates. The monthly
  input-product term is evaluated separately at every month.
- A 500-draw Monte Carlo experiment perturbs all three inputs together: JPL's
  mascon uncertainty for bottom pressure, the DUACS mapping error for sea
  surface height, and 0.3 m s⁻¹ for wind. Its month-specific spread and trend
  spread enter the default budget as the input measurement uncertainty. The
  product combinations measure something else: sensitivity to processing
  choices. The bottom-pressure part excludes GIA, geocenter, and C20–C30
  correction errors and therefore is not a complete estimate of every
  GRACE-related error source.
- The GRACE/GRACE-FO gap window is shaded in the time-series panel.
- In the local time-series panel only the trend line is colored, and only where
  the trend is significant under the selected test: red where it strengthens
  the overturning cell, blue where it weakens it. The sign of the cell is that
  of the 2004–2009 reference circulation, as for the white dots, so a positive
  trend on a negative cell is blue. Everything in the panel is drawn with the
  sign of the cell, so a downward line means weakening everywhere (`cellSign`).
- The dashed core lines follow the manuscript's rule (`cellCores`): the extreme
  of the reference circulation at each latitude, smoothed over five latitudes
  and rounded to a density level. Where the smoothed mid-depth level falls
  outside its cell (at 55.5°S only), the nearest level inside the cell is used.
- The generated metadata records the exact pipeline run, dataset IDs, network,
  trend settings, uncertainty convention, and data hashes. The current release
  is `m26r8` (`access_hist_ssp585_v6`, `satellite_2026m09_v6`,
  `insitu_v6`). This run owns its training, evaluation, and reconstruction.
- The MAT/NetCDF downloads contain the default JPL + DUACS + CCMP product.
  The compact viewer binaries contain all eight production combinations.
- The linked v1 preprint provides the original scientific context; the current
  `m26r8` reconstruction and revised uncertainty/trend workflow postdate it.
- The type of the plots is 11 to 12 px on phones and up to 14 px (15 px in the
  line plot) on wide screens; axis numbers thin out where they would touch.
