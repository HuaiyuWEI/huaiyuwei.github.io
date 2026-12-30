# NeurMOC Interactive Viewer

Browser-based viewer for the NeurMOC reconstruction (published at
https://huaiyuwei.github.io/neurmoc/). Vanilla HTML/CSS/JS, no build step.

Updated 2026-09-10 to the m26r8 reference network (PCAinY64 ResNet
192x96x48 swish) and 2026-09-25 to record-mean-removed anomalies: the
reconstruction is the overturning **anomaly** relative to its own April
2003–December 2024 mean at each latitude-density point (as in the released
`NeurMOC_data` files), the trend statistics use the
serial-correlation-aware budget with product-specific GRACE-noise coverage,
the monthly product and GRACE uncertainties are time-dependent, and the viewer
carries **all eight production input combinations** so visitors can switch
inputs.

## What it shows

- Three headline trends under the introduction (AMOC 40°N, Southern Ocean
  mid-depth and abyssal cells), per decade with ±2σ. `app.js` computes them
  from the default combination's trend when the page loads, with the wording
  rules of the interpretation chip; each is a button to its location.
- An input-product selector (GRACE JPL/CSR × DUACS/NASA-SSH ×
  CCMP/ERA5): each of the eight production combinations is a separately
  generated stage-14 reconstruction by the same trained network. ERA5 is a
  reanalysis sensitivity input; reconstructed anomaly and trend panels follow
  the selection, while the mean-state reference and input-relevance maps remain fixed.
  A "difference vs. default" toggle switches the anomaly heatmaps to
  selected − default.
- The RAPID moored-array anomaly overlaid on the 26.5°N time series
  (same 2-year filter, following the project's standard RAPID protocol; the
  reconstruction and RAPID are both shown relative to their means over the
  shared months), plus a chip that reads the local trend against the
  mean-state sign (a positive trend on a negative cell = weakening).
  At that location a fifth box under the plot gives the correlation and
  root-mean-square difference of the two curves as drawn, for the selected
  combination.
- Light/dark theme (floating toggle, persisted) and shareable URLs: the
  selected products, cell, month, color limit, diff mode, and significance
  test live in the URL hash ("Copy link"); `s=f` selects the
  FDR-controlled test, and its absence means the ±2σ-only default.
- Mean overturning state (the 2004–2009 ACCESS training-model baseline),
  split into SMOC and AMOC sectors. This orientation panel is independent
  of the selected input-product reconstruction.
- Local anomaly time series with the total uncertainty envelope and the
  linear trend at the clicked cell, plus location presets (RAPID 26.5°N,
  AMOC 40°N/equator/30°S, and Southern Ocean mid-depth/abyssal cells).
  The monthly envelope belongs to the default combination; the displayed trend
  slope and bootstrap serial term follow the selected combination. The envelope
  combines held-out-model mapping-error spread, network-ensemble spread,
  time-dependent across-product spread, and propagated GRACE measurement
  noise. The corresponding terms enter the trend budget in trend space;
  the GRACE term is included only for combinations with a Stage-16 estimate.
- 2003–2024 trend map: OLS slope with ±2σ from the moving-block bootstrap
  combined with measured ensemble-member trend spread, mapping-error spread
  measured in the cross-model test, input-product trend spread, and propagated
  GRACE measurement-noise trend spread where available; thin diagonal hatching (the manuscript
  style, drawn lighter and wider apart) marks cells not significant under the selected test.
  A legend under the map names the hatching, the dashed cell-core lines and the white dots. The map,
  its hatching and every per-cell trend readout belong to the SELECTED
  input combination (stage 18 in the pipeline repo re-runs the project's
  trend estimator on all eight); the monthly uncertainty band in the time
  series remains the default combination's. A
  "Significance" control in that panel switches between the ±2σ test alone
  (default, the manuscript's main-map convention) and the FDR-controlled
  gate (the manuscript's SI sensitivity test); the choice drives the hatching,
  the time-series label and trend-line color, the interpretation chip, and
  the trend tooltip together, so the panels never disagree.
- Latitude–time Hovmöller diagram at a selected density level, with gray
  bars beside the panels at the months between the two satellite missions.
- About tab: a "Data and code" card with the dataset's DOI, licence and
  version, the code repository, what the files hold, and the sources of the
  input and comparison data.
- Month-by-month snapshot with animation.

Hovering over any heatmap shows a value readout; clicking selects the cell.

## Files

- `index.html`, `app.js`, `styles.css` — the static viewer.
- `prepare_viewer_data.py` — reads the pipeline's RealWorld folder (the
  `NeurMOC_data.mat` export, the eight `Pred_RealWorld*.mat` combination
  reconstructions, `trend_error_budget.npz`, `grace_noise_budget.npz`, and the
  m26r8 `insitu_v6/rapid/Rapid_LPF.npz` record)
  and writes:
  - `data/neurmoc_meta.json` (~140 KB): axes, exact month labels, baseline
    mean state, trend statistics (point + FDR masks), product-axis labels,
    the RAPID 26.5°N anomaly series, and the binary descriptors.
  - `data/neurmoc_core.bin` (~2.6 MB): int16 at 0.005 Sv — the default
    combination's anomaly cube `pred[t,k,j]` followed by its total
    uncertainty; enough to render the page.
  - `data/neurmoc_combos.bin` (~9.2 MB): the seven other combinations
    `pred[c,t,k,j]` (index = obp·4 + ssh·2 + wind), downloaded when a
    non-default product is first selected. NaN cells encode as int16 min.
  - copies of the released `NeurMOC_data.mat` / `.nc` (record mean removed)
    for the download links.
- `data/neurmoc_trends.bin` (~200 KB) — per-combination trend statistics
  from the pipeline's `scripts/18_combination_trends.py`: float32
  `slope[c,k,j]`, float32 half-width of the ±2σ interval, then the
  per-point and FDR masks as uint8. Combination 0 reproduces the
  `NeurMOC_data` export. The slope, bootstrap serial term, and network-member
  trend spread vary by combination; mapping and input-product spreads are
  shared. Propagated GRACE noise is included for JPL + DUACS + CCMP and
  CSR + DUACS + CCMP (the latter uses JPL uncertainty as a proxy). It is
  unestimated and omitted for the other six combinations. Metadata preserves
  both coverage and proxy flags; the viewer identifies incomplete budgets.
- `prepare_lrp_data.py` and `data/lrp/` — relevance maps averaged over
  April 2003–December 2024, matching the manuscript's 12-month edge trim.
  The signed accounting series use the same 261 months. Their three input
  contributions plus the non-input residual sum to the demeaned prediction.
- `make_og_image.py` — renders `og_image.png` (the social-link preview
  card) from the meta file's trend map; rerun after regenerating data.

## Updating the data

Regenerate the pipeline products with `scripts/run_stages_12_15_RealWorld.py`
(it runs stage 14 for every required product combination and stage 15 for the
mapping/product budget), run Stage 16 for the desired product-specific
GRACE-noise estimates, then Stage 18 for per-combination trend statistics.
Refresh the RealWorld folder's `NeurMOC_data.mat`/`.nc`, whose anomalies are
still relative to 2004–2009, with `scripts/fig02_real_world_test.py`.
These are export operations; MATLAB scripts produce the manuscript figures.
The downloads are the released files in the pipeline's `PublicVersion/data`,
which have the record mean removed; update them separately, as the script
stops if they differ from the default reconstruction it shows.
Use an activated `neurmoc` Python environment so its scientific libraries
and native-library search paths are available. From this directory:

```powershell
python .\prepare_viewer_data.py
python .\prepare_viewer_data.py --realworld <RealWorld folder>
python .\prepare_lrp_data.py
```

The script validates that the default combination reproduces the
`NeurMOC_data` export, that the time-dependent product-spread month axis is an
exact match, and that the exported uncertainty reproduces its four source
terms. The LRP exporter requires a matching run, network, and exact map-month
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
tab of `index.html` (version, DOI, period) and the two RAPID numbers quoted
in "How it is evaluated". The headline trends and the RAPID box under the
line plot need no edit: they are computed from the data.

## Launch locally

```powershell
py -3 -m http.server 8000     # from this directory, then open localhost:8000
```

or `powershell -ExecutionPolicy Bypass -File .\start_viewer.ps1`. Add
`-RefreshData` only when you intentionally want to regenerate the viewer files
from the m26r8 pipeline defaults before serving them. These servers send
`index.html` as it is, so its front matter and the Liquid of the site menu show
as text at the top of the page; GitHub Pages fills them in, and the viewer
itself works either way.

## Notes

- Array order is `[combo, time, density, latitude]`; density is σ₂ and
  increases downward in the plots.
- Month labels come from the pipeline's explicit `time_month` coordinates
  (the v1 float-derived labels shifted every December into January).
- Trend, its ±2σ CI, and both significance masks are read directly from
  the export (no recomputation in the browser); the trend panel's
  "Significance" control chooses which mask every panel displays (all of
  them read `sigField()` in app.js, so they can never diverge). The default
  is the ±2σ test alone; under FDR, cells whose ±2σ CI excludes zero but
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
- A 500-draw Monte Carlo experiment propagates JPL mascon measurement
  uncertainty through the reconstruction. Its month-specific spread and
  trend spread enter the default public budget. This is complementary to the JPL/CSR
  product swap, which measures sensitivity to processing choices. The GRACE
  term excludes GIA, geocenter, and C20–C30 correction errors and therefore is
  not a complete estimate of every GRACE-related error source.
- The GRACE/GRACE-FO gap window is shaded in the time-series panel.
- In the local time-series panel, the reconstruction curve and uncertainty
  shading are blue when the selected-product trend weakens the local 2004–2009
  mean overturning and red when it strengthens it. Thus, a positive trend is
  blue on a negative mean-state cell and red on a positive one. Near-zero
  mean-state cells use neutral gray. Nonsignificant dashed trends remain gray.
- The generated metadata records the exact pipeline run, dataset IDs, network,
  trend settings, uncertainty convention, and data hashes. The current release
  is `m26r8` (`access_hist_ssp585_v6`, `satellite_2026m09_v6`,
  `insitu_v6`). This run owns its training, evaluation, and reconstruction.
- The MAT/NetCDF downloads contain the default JPL + DUACS + CCMP product.
  The compact viewer binaries contain all eight production combinations.
- The linked v1 preprint provides the original scientific context; the current
  `m26r8` reconstruction and revised uncertainty/trend workflow postdate it.
- Plot fonts auto-enlarge (and ticks thin out) when panels are displayed
  much narrower than their 1200 px drawing resolution, so phones stay
  readable.
