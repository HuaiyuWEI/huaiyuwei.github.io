/* NeuralMOC viewer (v3): themed (light/dark) canvas rendering, progressive
   data loading (default combination first, alternatives on first request),
   product-difference view, RAPID 26.5N overlay, mean-state
   trend interpretation, and shareable URL state. */

const META_PATH = "./data/neurmoc_meta.json?v=2027-01-01a";
const DATA_DIR = "./data/";

// Width of the uncertainty bands, in multiples of the one-sigma values in the
// data. 2 is the manuscript's convention for both bands of Fig. 4 and for the
// bands of Fig. 5, and it matches the trend annotation and the map's
// significance test, which report a 2-sigma interval.
const BAND_N_SIGMA = 2;

const state = {
  data: null,
  combosReady: false,
  comboLoadPromise: null,
  pendingCombo: null,                   // requested combo waiting for its on-demand download
  combo: { obp: 0, ssh: 0, wind: 0 },   // option index per product axis
  diff: false,                          // heatmaps show selected - default
  climAnom: 4,                          // snapshot + Hovmoller (anomalies)
  timeIndex: 0,
  densityIndex: 0,
  latitudeIndex: 0,
  sigBasis: "point",                    // "point" | "fdr" (see trendSigAt)
  tab: "reconstruction",                // which workspace is on screen
  playbackSpeed: "normal",
  playing: false,
  timer: null,
  lrp: {
    meta: null,                         // ./data/neurmoc_lrp.json
    chunks: new Map(),                  // density index -> decoded chunk
    pending: new Map(),                 // density index -> in-flight promise
    landBits: null,                     // packed 0.5-degree land mask
    failed: false,                      // descriptor or land mask: nothing can be shown
    failedLevels: new Set(),            // density levels whose chunk did not arrive
  },
};

let DEFAULT_VIEW = { j: 0, k: 0, t: 0 };

const controls = {
  timeSlider: document.getElementById("time-slider"),
  densitySelect: document.getElementById("density-select"),
  latitudeSelect: document.getElementById("latitude-select"),
  cellDensitySelect: document.getElementById("cell-density-select"),
  cellPicker: document.getElementById("cell-picker"),
  viewerStatus: document.getElementById("viewer-status"),
  climSlider: document.getElementById("clim-slider"),
  timeLabel: document.getElementById("time-label"),
  climLabel: document.getElementById("clim-label"),
  playButton: document.getElementById("play-button"),
  speedControl: document.getElementById("speed-control"),
  productBar: document.getElementById("product-bar"),
  productPanel: document.getElementById("product-panel"),
  productComboLabel: document.getElementById("product-combo-label"),
  productNote: document.getElementById("product-note"),
  diffToggle: document.getElementById("diff-toggle"),
  shareView: document.getElementById("share-view"),
  shareViewLabel: document.getElementById("share-view-label"),
  controlRow: document.getElementById("control-row"),
  productFold: document.getElementById("product-fold"),
  findings: document.getElementById("hero-findings"),
  rapidAgreementCard: document.getElementById("rapid-agreement-card"),
  rapidAgreement: document.getElementById("rapid-agreement"),
  themeToggle: document.getElementById("theme-toggle"),
  presetRow: document.getElementById("preset-row"),
  copyBibtex: document.getElementById("copy-bibtex"),
  trendReading: document.getElementById("trend-reading"),
  sigControl: document.getElementById("sig-control"),
  selectedLatitude: document.getElementById("selected-latitude"),
  selectedDensity: document.getElementById("selected-density"),
  selectedBaseline: document.getElementById("selected-baseline"),
  selectedStd: document.getElementById("selected-std"),
  lrpNote: document.getElementById("lrp-note"),
  lrpSelectedCell: document.getElementById("lrp-selected-cell"),
  lrpStatus: document.getElementById("lrp-status"),
  lrpBody: document.getElementById("lrp-body"),
  loadingOverlay: document.getElementById("loading-overlay"),
  loadingBarFill: document.getElementById("loading-bar-fill"),
  loadingStatus: document.getElementById("loading-status"),
  tooltip: document.getElementById("plot-tooltip"),
  plotHint: document.getElementById("plot-hint"),
  plotHintText: document.getElementById("plot-hint-text"),
};

const PLAYBACK_INTERVALS = {
  slow: 84,
  normal: 42,
  fast: 21,
};

const sectionCanvas = document.getElementById("section-canvas");
const snapshotCanvas = document.getElementById("snapshot-canvas");
const hovmollerCanvas = document.getElementById("hovmoller-canvas");
const trendCanvas = document.getElementById("trend-canvas");
const lrpPanel = document.getElementById("lrp-panel");
const lrpTrendCanvas = document.getElementById("lrp-trend-canvas");
const lrpMeanCanvas = document.getElementById("lrp-mean-canvas");
const lrpMapsCanvas = document.getElementById("lrp-maps-canvas");
const lrpProfileCanvas = document.getElementById("lrp-profile-canvas");
const lrpAccountingCanvas = document.getElementById("lrp-accounting-canvas");
const timeseriesSvg = document.getElementById("timeseries-svg");
const BASIN_BOUNDARY = -34;

/* ---------------- theme ---------------- */

const THEME_KEY = "neurmoc-theme";

// Plot colors per theme; the CSS custom properties style the page chrome,
// these style everything drawn INSIDE the canvases/SVG. The light values are
// those of the manuscript's figures: one black for text, axes and NeuralMOC,
// gray bands, trends in red (strengthening) and blue (weakening), RAPID in
// orange, and one color per input. The color classes of the maps, and what
// lies on them (hatching, dots, dashed lines), are the same in both themes.
const PLOT_COLORS = {
  light: {
    bg: "#ffffff",
    ink: "#1a1a1a",
    quiet: "#4c4c4c",                     // the name of the GRACE gap
    grid: "rgba(38, 38, 38, 0.15)",
    zero: "#9e9e9e",
    series: "#1a1a1a",
    band: "rgba(26, 26, 26, 0.14)",
    gap: "rgba(140, 140, 140, 0.17)",
    weakening: "#0072b2",
    strengthening: "#cc0000",
    trendNot: "#595959",
    defaultLine: "#a0a0a0",
    rapid: "#d55e00",
    rapidBand: "rgba(213, 94, 0, 0.14)",
    cursor: "#7a7a7a",
    // one color and one marker per input, in the relevance profile and in
    // the contributions over time
    lrp: ["#0072b2", "#e07b00", "#009e73"],
    lrpResidual: "#6b6b6b",
    lrpLand: [204, 204, 204],
    lrpOcean: [226, 230, 235],            // ocean outside the input region
    lrpGrid: "#b3b3b3",
  },
  dark: {
    bg: "#131e2e",                        // the card
    ink: "#e6eef7",
    quiet: "#a9b9ca",
    grid: "rgba(230, 238, 247, 0.14)",
    zero: "rgba(230, 238, 247, 0.42)",
    series: "#eef4fa",
    band: "rgba(214, 226, 238, 0.20)",
    gap: "rgba(148, 163, 184, 0.18)",
    weakening: "#6db3e8",
    strengthening: "#ff8274",
    trendNot: "#a3b1c0",
    defaultLine: "#7b8b9c",
    rapid: "#f0813a",
    rapidBand: "rgba(240, 129, 58, 0.22)",
    cursor: "#93a6ba",
    lrp: ["#5cb3ec", "#f0a04b", "#43c79d"],
    lrpResidual: "#9aa9b8",
    lrpLand: [74, 87, 105],
    lrpOcean: [36, 50, 69],
    lrpGrid: "#8593a3",
  },
};

function currentTheme() {
  return document.documentElement.dataset.theme === "dark" ? "dark" : "light";
}

function pc() {
  return PLOT_COLORS[currentTheme()];
}

function applyTheme(theme, persist) {
  document.documentElement.dataset.theme = theme;
  if (controls.themeToggle) {
    controls.themeToggle.setAttribute(
      "aria-label", theme === "dark" ? "Switch to light mode" : "Switch to dark mode");
  }
  if (persist) {
    try {
      localStorage.setItem(THEME_KEY, theme);
    } catch (error) {
      /* private mode - theme just won't persist */
    }
  }
  if (state.data) {
    render();
  }
}

// the inline <head> script sets data-theme before first paint; this is the
// fallback if it did not run
if (!document.documentElement.dataset.theme) {
  applyTheme("light", false);
}

/* ---------------- formatting helpers ---------------- */

function formatLatitude(value) {
  const deg = Math.abs(value).toFixed(1).replace(".0", "");
  if (value < 0) {
    return `${deg}°S`;
  }
  if (value > 0) {
    return `${deg}°N`;
  }
  return "0°";
}

function formatDensity(value) {
  return `${value.toFixed(1)}`;
}

function preferredScrollBehavior() {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches
    ? "auto" : "smooth";
}

function announceViewer(message) {
  if (controls.viewerStatus) {
    controls.viewerStatus.textContent = message;
  }
}

function selectedCellDescription() {
  if (!state.data) {
    return "";
  }
  return `${formatLatitude(state.data.latitudes[state.latitudeIndex])}, `
    + `density σ₂ ${formatDensity(state.data.densities[state.densityIndex])} kilograms per cubic meter`;
}

function announceSelection() {
  const hasData = Number.isFinite(predAtCombo(0, 0, state.densityIndex, state.latitudeIndex));
  announceViewer(`Selected location: ${selectedCellDescription()}. `
    + (hasData ? "The plots are updated." : "No data at this location."));
}

/* The maps and the line plot share the Reconstruction tab, but the plot can be
   below the fold when a visitor picks a point, so the pick could seem to do
   nothing. With the plot out of view, a button says it changed and takes them
   there; with it in view, its card lights up. */
let plotHintTimer = null;

function seriesInView() {
  const box = timeseriesSvg.getBoundingClientRect();
  const top = Math.max(box.top, document.getElementById("tab-bar").getBoundingClientRect().bottom);
  return Math.min(box.bottom, window.innerHeight) - top >= box.height / 2;
}

function flashSeriesPanel() {
  const panel = document.getElementById("timeseries-panel");
  panel.classList.remove("is-updated");
  void panel.offsetWidth;   // restarts the animation
  panel.classList.add("is-updated");
}

function hidePlotHint() {
  window.clearTimeout(plotHintTimer);
  controls.plotHint.hidden = true;
}

function showSeriesUpdate() {
  if (state.tab !== "reconstruction") {
    return;
  }
  if (seriesInView()) {
    hidePlotHint();
    flashSeriesPanel();
    return;
  }
  const latitude = formatLatitude(state.data.latitudes[state.latitudeIndex]);
  const density = formatDensity(state.data.densities[state.densityIndex]);
  controls.plotHintText.textContent = `Plot below updated: ${latitude}, σ₂ = ${density}`;
  controls.plotHint.hidden = false;
  window.clearTimeout(plotHintTimer);
  plotHintTimer = window.setTimeout(hidePlotHint, 6000);
}

function bindPlotHint() {
  controls.plotHint.addEventListener("click", () => {
    hidePlotHint();
    const panel = document.getElementById("timeseries-panel");
    panel.focus({ preventScroll: true });
    panel.scrollIntoView({ behavior: preferredScrollBehavior(), block: "start" });
    flashSeriesPanel();
  });
  // scrolling down to the plot answers the hint
  window.addEventListener("scroll", () => {
    if (!controls.plotHint.hidden && seriesInView()) {
      hidePlotHint();
      flashSeriesPanel();
    }
  }, { passive: true });
}

function syncCellControls() {
  if (controls.latitudeSelect) {
    controls.latitudeSelect.value = String(state.latitudeIndex);
  }
  if (controls.cellDensitySelect) {
    controls.cellDensitySelect.value = String(state.densityIndex);
  }
  if (controls.densitySelect) {
    controls.densitySelect.value = String(state.densityIndex);
  }
}

function hovmollerDensityTitle(value) {
  return `σ₂ = ${formatDensity(value)} kg m⁻³`;
}

// "2024-12" in the data, "December 2024" on the page
const MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July",
                     "August", "September", "October", "November", "December"];

function monthName(label) {
  const [year, month] = label.split("-");
  return `${MONTH_NAMES[Number(month) - 1]} ${year}`;
}

function formatSigned(value, digits = 1) {
  const text = Math.abs(value).toFixed(digits);
  return Number(text) === 0 ? text : `${value < 0 ? "−" : "+"}${text}`;
}

// Trend values run from ~0.001 to ~0.5 Sv/yr, so 2 decimals collapses the
// small ones to "0.00" (and to a "-0.00" that reads as a bug). Match the
// trend tooltip's 3 decimals and normalize negative zero away.
function formatTrend(value, digits = 3) {
  const text = Number(value).toFixed(digits);
  return Number(text) === 0 ? (0).toFixed(digits) : text.replace("-", "−");
}

/* ---------------- data access (flat typed arrays) ---------------- */

function comboIndex() {
  return state.combo.obp * 4 + state.combo.ssh * 2 + state.combo.wind;
}

function comboParts(combo) {
  return {
    obp: Math.floor(combo / 4),
    ssh: (combo >> 1) & 1,
    wind: combo & 1,
  };
}

function requestedComboIndex() {
  return state.pendingCombo !== null ? state.pendingCombo : comboIndex();
}

function comboLabel(combo = comboIndex()) {
  const axes = state.data.products.axes;
  const selected = comboParts(combo);
  return [axes[0].options[selected.obp], axes[1].options[selected.ssh],
          axes[2].options[selected.wind]].join(" + ");
}

function trendBudgetNotice(combo = comboIndex()) {
  const info = state.data.trend_combos;
  const priced = info?.input_priced_per_combo?.[combo];
  const proxy = info?.measurement_noise_is_proxy_per_combo?.[combo];
  if (typeof priced !== "boolean" || typeof proxy !== "boolean") {
    return "We cannot verify whether the measurement uncertainty of these inputs is included.";
  }
  if (!priced) {
    return `Trends for ${comboLabel(combo)}. The uncertainty is incomplete: the measurement uncertainty of these inputs has not been estimated and is not included in the test.`;
  }
  return proxy
    ? `Trends for ${comboLabel(combo)}. The measurement uncertainty of the CSR ocean bottom pressure is approximated with the errors that JPL reports.`
    : "";
}

function updateTrendBudgetNotice() {
  const notice = trendBudgetNotice();
  document.querySelectorAll("[data-trend-budget-notice]").forEach((el) => {
    el.textContent = notice;
    el.hidden = !notice;
  });
}

function predAt(t, k, j) {
  return predAtCombo(comboIndex(), t, k, j);
}

function predAtCombo(c, t, k, j) {
  const { nt, nk, nj } = state.data.dims;
  return state.data.pred[((c * nt + t) * nk + k) * nj + j];
}

function diffActive() {
  return state.diff && state.combosReady && comboIndex() !== 0;
}

function displayValueAt(t, k, j) {
  const v = predAt(t, k, j);
  if (!diffActive()) {
    return v;
  }
  const v0 = predAtCombo(0, t, k, j);
  return Number.isFinite(v) && Number.isFinite(v0) ? v - v0 : NaN;
}

let meanStateMemo = null;

// Below this magnitude the page adds that the mean circulation is weak. The
// reading itself follows the sign alone, like the white dots.
const WEAK_MEAN_SV = 0.5;

// Sign of the overturning cell that a point belongs to. Everything in the
// time-series panel is drawn with it, as in the manuscript, which plots the
// negative-mean abyssal cells as -Psi' (Fig. 5 D and E), so that a downward
// line means weakening at EVERY point. The test is the same strict "< 0" as
// the white dots.
function cellSign(k, j) {
  return meanStateYZ()[k][j] < 0 ? -1 : 1;
}

// A trend with the sign of its cell makes the cell stronger.
function trendDirection(k, j, slope) {
  if (!Number.isFinite(meanStateYZ()[k][j]) || !Number.isFinite(slope) || slope === 0) {
    return "neutral";
  }
  return cellSign(k, j) * slope > 0 ? "increasing" : "declining";
}

let negativeMeanMaskMemo = null;

// Cells whose 2004-2009 reference streamfunction is negative, i.e. the
// counterclockwise (abyssal) overturning. The manuscript's trend map marks
// exactly these with white dots. Strict "< 0"; NaN outside the valid plane
// is false.
function negativeMeanMask() {
  if (!negativeMeanMaskMemo) {
    negativeMeanMaskMemo = meanStateYZ().map(
      (row) => row.map((value) => Number.isFinite(value) && value < 0));
  }
  return negativeMeanMaskMemo;
}

let cellCoresMemo = null;

// Density rows of the mid-depth and abyssal cell cores at every latitude,
// ported from matlab_figures/nm_cell_cores.m so the dashed lines match the
// manuscript's Fig. 5C exactly: argmax (mid) / argmin (abyssal) of the
// 2004-2009 reference state per latitude, a centered 5-point moving average
// of those indices across latitude (window shrinking at the edges, empty
// columns ignored), rounded and clipped. Where the smoothed mid-depth row lies
// outside the positive cell (at 55.5S only), the nearest row inside the cell is
// taken. The mid core is blanked south of 55.5S, where no mid-depth cell is
// resolved; -1 marks "no core here".
function cellCores() {
  if (cellCoresMemo) {
    return cellCoresMemo;
  }
  const ref = meanStateYZ();
  const latitudes = state.data.latitudes;
  const nlev = ref.length;
  const nlat = ref[0].length;
  const empty = [];
  const rawMid = [];
  const rawAby = [];
  for (let j = 0; j < nlat; j += 1) {
    let best = -Infinity;
    let worst = Infinity;
    let iMax = 0;
    let iMin = 0;
    let any = false;
    for (let k = 0; k < nlev; k += 1) {
      const v = ref[k][j];
      if (!Number.isFinite(v)) {
        continue;
      }
      any = true;
      if (v > best) { best = v; iMax = k; }
      if (v < worst) { worst = v; iMin = k; }
    }
    empty.push(!any);
    rawMid.push(any ? iMax : NaN);
    rawAby.push(any ? iMin : NaN);
  }
  const smooth = (raw) => raw.map((_, i) => {
    const k = Math.min(i, nlat - 1 - i, 2);
    let sum = 0;
    let count = 0;
    for (let m = i - k; m <= i + k; m += 1) {
      if (Number.isFinite(raw[m])) { sum += raw[m]; count += 1; }
    }
    // MATLAB round(): half away from zero, identical to Math.round here
    // because every index is non-negative
    const curve = count ? sum / count : 0;
    return Math.min(Math.max(Math.round(curve), 0), nlev - 1);
  });
  // inside_cell of nm_cell_cores.m: of two equally near rows, the one toward
  // the maximum itself; a row without a value, and a latitude without a
  // positive row, keep theirs
  const insideCell = (k, j) => {
    if (!(ref[k][j] <= 0)) {
      return k;
    }
    let nearest = k;
    let distance = [Infinity, Infinity];
    for (let m = 0; m < nlev; m += 1) {
      const d = [Math.abs(m - k), Math.abs(m - rawMid[j])];
      if (ref[m][j] > 0
          && (d[0] < distance[0] || (d[0] === distance[0] && d[1] < distance[1]))) {
        nearest = m;
        distance = d;
      }
    }
    return nearest;
  };
  const mid = smooth(rawMid);
  const aby = smooth(rawAby);
  cellCoresMemo = {
    mid: mid.map((k, j) => (empty[j] || latitudes[j] < -55.5 ? -1 : insideCell(k, j))),
    abyssal: aby.map((k, j) => (empty[j] ? -1 : k)),
  };
  return cellCoresMemo;
}

function meanStateYZ() {
  // the 2004-2009 mean state (training-model baseline) alone - the
  // orientation panel; product-independent by construction
  if (!meanStateMemo) {
    meanStateMemo = state.data.baseline_yz.map((row) => row.map(
      (value) => (value <= -900 ? NaN : value)));
  }
  return meanStateMemo;
}

// Which significance test drives every display (trendSigAt): the map's
// hatching, the time-series label and trend-line color, the verdict above the
// plot, and the trend tooltip. "point" (default) is the pointwise +-2 sigma
// criterion alone - does this cell's own interval exclude zero? - the one the
// manuscript's trend map hatches. "fdr" adds the map-level Benjamini-Hochberg
// gate intersected with that rule, the multiplicity correction for a field
// scanned as a whole; the manuscript reports that as a sensitivity test in a
// supplementary figure rather than as its headline map. FDR is a strict
// subset of pointwise, so it only ever REMOVES significant cells.

/* ------- per-combination trend statistics (stage 18) ------- */

// The trend map, its hatching and every per-cell trend readout follow the
// selected input combination: stage 18 re-runs the project's estimator on
// each combination with the other budget terms held fixed, so only the
// slope and the bootstrap serial term move. Until that binary is requested
// with the combination cubes, the exported default stands in - and
// the default IS combination 0, so the fallback is never wrong, only
// less specific.
let trendFieldMemo = null;

function trendBase(c) {
  const { nk, nj } = state.data.dims;
  return c * nk * nj;
}

function trendSlopeAtCombo(c, k, j) {
  const pack = state.data.trendPack;
  const { nj } = state.data.dims;
  if (pack) {
    return pack.slope[trendBase(c) + k * nj + j];
  }
  // fallback before the per-combination file arrives: the exported
  // default trend stands in for every combination
  const raw = state.data.trend.slope_per_year[k][j];
  return raw > -900 ? raw : NaN;
}

function trendSlopeAt(k, j) {
  return trendSlopeAtCombo(comboIndex(), k, j);
}

function trendHalfAt(k, j) {
  const pack = state.data.trendPack;
  const { nj } = state.data.dims;
  if (pack) {
    return pack.half[trendBase(comboIndex()) + k * nj + j];
  }
  const lo = state.data.trend.ci95[0][k][j];
  const hi = state.data.trend.ci95[1][k][j];
  return lo > -900 && hi > -900 ? Math.abs(hi - lo) / 2 : NaN;
}

function trendSigAt(k, j, basis) {
  const useFdr = (basis || state.sigBasis) === "fdr";
  const pack = state.data.trendPack;
  const { nj } = state.data.dims;
  if (pack) {
    const arr = useFdr ? pack.sigFdr : pack.sig;
    return arr[trendBase(comboIndex()) + k * nj + j] === 1;
  }
  const field = useFdr ? state.data.trend.significant_fdr
    : state.data.trend.significant;
  return Boolean(field[k][j]);
}

// the heatmap and its hatch mask want nested arrays; rebuild them only
// when the combination, the significance basis, or the data source changes
function ensureTrendFields() {
  const key = `${comboIndex()}|${state.sigBasis}|${state.data.trendPack ? 1 : 0}`;
  if (trendFieldMemo && trendFieldMemo.key === key) {
    return trendFieldMemo;
  }
  const { nk, nj } = state.data.dims;
  const slope = [];
  const hatch = [];
  for (let k = 0; k < nk; k += 1) {
    const srow = new Array(nj);
    const hrow = new Array(nj);
    for (let j = 0; j < nj; j += 1) {
      srow[j] = trendSlopeAt(k, j);
      hrow[j] = !trendSigAt(k, j);
    }
    slope.push(srow);
    hatch.push(hrow);
  }
  trendFieldMemo = { key, slope, hatch };
  return trendFieldMemo;
}

function stdAt(t, k, j) {
  const { nk, nj } = state.data.dims;
  return state.data.std[(t * nk + k) * nj + j];
}

/* ---------------- the look of the plots ---------------- */

/* The plots follow the figures of the manuscript: Arial, flat color classes
   with a pointed end on the bar where values lie beyond it, white dots and
   dashed lines on the maps, a closed frame around a map, and only the axes
   with ticks on a plot of curves. Every size below is a ratio to the size of
   the type (`f`), as measured in the figures (8.25 pt type in a figure 18.4 cm
   wide), so a plot keeps its proportions from a phone to a wide screen. */

const PLOT_FONT = 'Arial, "Helvetica Neue", Helvetica, "Liberation Sans", sans-serif';   // also --font-plot in styles.css

// size of the type in a plot of this width, in the page's pixels
function plotType(width) {
  return Math.round(2 * Math.min(14, Math.max(11, 9.6 + width / 200))) / 2;
}

// Straight lines stand on whole pixels of the screen, also where the page is
// scaled to 125 or 150 percent: they are then neither doubled nor pale.
let deviceScale = 1;
const onScreen = (v) => Math.round(v * deviceScale) / deviceScale;
const hairline = () => Math.max(1, Math.round(deviceScale)) / deviceScale;

// Lay a plot out in the page's own pixels and draw it at the resolution of
// the screen: letters and lines are then as sharp as the page's. heightOf
// gives the height for a width and a size of the type.
//
// The drawing has exactly the pixels that its box covers on the screen, so the
// browser shows it as it is. A box can start or end between two pixels; the
// browser then moves each edge to the nearest one, and so does this. The 0.001
// is for the noise in its numbers, which give 181.5 as 181.499996.
function setupPlot(canvas, heightOf) {
  const dpr = window.devicePixelRatio || 1;
  deviceScale = dpr;
  const border = canvas.clientLeft;
  const box = canvas.getBoundingClientRect();
  const edge = (v) => Math.round(v * dpr + 0.001);
  const width = Math.max(240, (edge(box.right - border) - edge(box.left + border)) / dpr);
  // type and height follow the width before rounding: two plots side by side
  // then stay equally high
  const inner = Math.max(240, box.width - 2 * border);
  const f = plotType(inner);
  const height = onScreen(heightOf(inner, f));
  canvas.dataset.logicalWidth = String(width);
  canvas.dataset.logicalHeight = String(height);
  canvas.width = Math.round(width * dpr);
  canvas.height = Math.round(height * dpr);
  // a ratio, not a height: a resized or printed page scales the plot as a whole
  canvas.style.aspectRatio = `${inner + 2 * border} / ${height + 2 * border}`;
  const ctx = canvas.getContext("2d");
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = pc().bg;
  ctx.fillRect(0, 0, width, height);
  return { ctx, width, height, f, dpr };
}

function getCanvasLogicalSize(canvas) {
  return {
    width: Number(canvas.dataset.logicalWidth || canvas.getAttribute("width")),
    height: Number(canvas.dataset.logicalHeight || canvas.getAttribute("height")),
  };
}

function getCanvasPointer(canvas, event) {
  const rect = canvas.getBoundingClientRect();
  const logical = getCanvasLogicalSize(canvas);
  // the drawing starts inside the canvas's border, and the pointer means the
  // middle of its pixel: a cell can be only two or three pixels wide
  const border = canvas.clientLeft;
  return {
    x: ((event.clientX + 0.5 - rect.left - border) / (rect.width - 2 * border)) * logical.width,
    y: ((event.clientY + 0.5 - rect.top - border) / (rect.height - 2 * border)) * logical.height,
  };
}

/* ---- text with raised and lowered parts ----

   The figures write kg m⁻³, σ₂, p_b and u^wind with real sub- and
   superscripts. Canvas has no markup for them, so a label is a list of parts,
   { t, it, sub, sup }; a plain string is a list of one.                  */

const DENSITY_TITLE = [{ t: "Density σ" }, { t: "2", sub: true }, { t: " (kg m" }, { t: "−3", sup: true }, { t: ")" }];
const TREND_BAR_TITLE = [{ t: "Trend (Sv yr" }, { t: "−1", sup: true }, { t: ")" }];
const SCRIPT_SIZE = 0.75;
const SCRIPT_UP = 0.38;
const SCRIPT_DOWN = 0.22;

function densityParts(value) {
  return [{ t: "σ" }, { t: "2", sub: true }, { t: ` = ${formatDensity(value)} kg m` }, { t: "−3", sup: true }];
}

function labelSegments(ctx, label, px, weight) {
  const parts = typeof label === "string" ? [{ t: label }] : label;
  const segments = [];
  let width = 0;
  parts.forEach((part) => {
    const size = part.sub || part.sup ? SCRIPT_SIZE * px : px;
    const font = `${part.it ? "italic " : ""}${weight ? `${weight} ` : ""}${size}px ${PLOT_FONT}`;
    ctx.font = font;
    segments.push({ text: part.t, font, dx: width,
                    dy: part.sub ? SCRIPT_DOWN * px : part.sup ? -SCRIPT_UP * px : 0 });
    width += ctx.measureText(part.t).width;
  });
  return { segments, width };
}

function measureLabel(ctx, label, px, weight = "") {
  return labelSegments(ctx, label, px, weight).width;
}

// the size at which a label fits into the room it has: px, or smaller
const measuring = document.createElement("canvas").getContext("2d");

function fittingSize(label, px, room) {
  return Math.min(px, px * (room / measureLabel(measuring, label, px)));
}

// y is the baseline; returns the width
function drawLabel(ctx, label, x, y, px, align = "left", weight = "") {
  const { segments, width } = labelSegments(ctx, label, px, weight);
  const x0 = align === "center" ? x - width / 2 : align === "right" ? x - width : x;
  ctx.textAlign = "left";
  segments.forEach((segment) => {
    ctx.font = segment.font;
    ctx.fillText(segment.text, x0 + segment.dx, y + segment.dy);
  });
  return width;
}

// a title along a vertical axis, read from the bottom up; smaller if it would
// be longer than the room it has. Several lines are given as an array of labels.
function drawAxisTitle(ctx, lines, x, y, px, room) {
  const longest = Math.max(...lines.map((line) => measureLabel(ctx, line, px)));
  const size = longest > room ? Math.max(8, px * (room / longest)) : px;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(-Math.PI / 2);
  lines.forEach((line, i) => drawLabel(ctx, line, 0, i * 1.22 * size, size, "center"));
  ctx.restore();
}

// numbers on the axes: a real minus sign, and one number of decimals per axis
function axisNumber(value, digits) {
  const text = Math.abs(value).toFixed(digits);
  return Number(text) === 0 ? text : `${value < 0 ? "−" : ""}${text}`;
}

// an upright or level line, as wide as ctx.lineWidth, on whole pixels
function crispLine(ctx, x1, y1, x2, y2) {
  const half = ctx.lineWidth / 2;
  const at = (v) => onScreen(v - half) + half;
  ctx.beginPath();
  ctx.moveTo(x1 === x2 ? at(x1) : x1, y1 === y2 ? at(y1) : y1);
  ctx.lineTo(x1 === x2 ? at(x2) : x2, y1 === y2 ? at(y2) : y2);
  ctx.stroke();
}

/* ---- color classes ---- */

// ColorBrewer RdBu_r anchors - the manuscript's diverging map, low = blue,
// mid = neutral, high = red
const RDBU_R = [
  [5, 48, 97], [33, 102, 172], [67, 147, 195], [146, 197, 222],
  [209, 229, 240], [247, 247, 247], [253, 219, 199], [244, 165, 130],
  [214, 96, 77], [178, 24, 43], [103, 0, 31],
];

// ColorBrewer Reds - the manuscript's map of relevance magnitudes
const REDS = [
  [255, 245, 240], [254, 224, 210], [252, 187, 161], [252, 146, 114],
  [251, 106, 74], [239, 59, 44], [203, 24, 29], [165, 15, 21], [103, 0, 13],
];
const REDS_BEYOND = [64, 0, 13];

function rampColor(anchors, t) {
  const x = Math.min(1, Math.max(0, t)) * (anchors.length - 1);
  const i = Math.min(anchors.length - 2, Math.floor(x));
  return anchors[i].map((v, c) => Math.round(v + (x - i) * (anchors[i + 1][c] - v)));
}

const css = (rgb) => `rgb(${rgb[0]}, ${rgb[1]}, ${rgb[2]})`;

// 2n + 1 classes of equal width centered on zero, so that values near zero
// are neutral; the two colors beyond the ends are kept for larger values
const scaleMemo = new Map();

function divergingScale(step, n) {
  const key = `${step}:${n}`;
  if (!scaleMemo.has(key)) {
    const count = 2 * n + 5;
    const ramp = Array.from({ length: count }, (_, i) => rampColor(RDBU_R, i / (count - 1)));
    const colors = ramp.slice(2, 2 * n + 3);
    colors[n] = [249, 249, 249];
    scaleMemo.set(key, { step, n, low: -(n + 0.5) * step, high: (n + 0.5) * step,
                         colors, under: ramp[0], over: ramp[count - 1] });
  }
  return scaleMemo.get(key);
}

// cells outside the valid latitude-density plane, in both themes
const NO_VALUE = [219, 219, 219];

function classColor(value, scale) {
  if (!Number.isFinite(value)) {
    return NO_VALUE;
  }
  if (value < scale.low && scale.under) {
    return scale.under;
  }
  if (value > scale.high) {
    return scale.over;
  }
  const i = Math.floor((value - scale.low) / scale.step);
  return scale.colors[Math.min(scale.colors.length - 1, Math.max(0, i))];
}

// The trend scale of the manuscript's maps: nine classes of 0.05 Sv per year.
const TREND_SCALE = divergingScale(0.05, 4);
// The reference circulation: classes of 2 Sv, out to ±21 Sv.
const MEAN_SCALE = divergingScale(2, 10);

// Anomaly maps: the chosen range ±a falls on the centers of the outermost
// classes, so the numbers on the bar are the ones on the slider.
const ANOMALY_CLASSES = 8;

function anomalyScale(range) {
  return divergingScale(range / ANOMALY_CLASSES, ANOMALY_CLASSES);
}

// Color bar of flat classes, with a pointed end where values lie beyond.
// ticks: [{ value, label }]. x, y, h: left and top edge and height of the bar.
function drawClassBar(ctx, f, left, y, h, scale, ticks, beyond) {
  const x = onScreen(left) + hairline() / 2;
  const w = onScreen(1.1 * f);
  const tip = 0.82 * f;
  const top = onScreen(y + (beyond.high ? tip : 0)) + hairline() / 2;
  const bottom = onScreen(y + h - (beyond.low ? tip : 0)) - hairline() / 2;
  const count = scale.colors.length;
  const at = (i) => bottom - (i / count) * (bottom - top);
  scale.colors.forEach((rgb, i) => {
    ctx.fillStyle = css(rgb);
    ctx.fillRect(x, at(i + 1), w, at(i) - at(i + 1) + (i ? 0.6 : 0));   // a little under the class below: no seams
  });
  const point = (rgb, base, apex) => {
    ctx.fillStyle = css(rgb);
    ctx.beginPath();
    ctx.moveTo(x, base);
    ctx.lineTo(x + w / 2, apex);
    ctx.lineTo(x + w, base);
    ctx.closePath();
    ctx.fill();
  };
  if (beyond.high) point(scale.over, top, y);
  if (beyond.low) point(scale.under, bottom, y + h);
  ctx.strokeStyle = pc().ink;
  ctx.lineWidth = hairline();
  ctx.lineJoin = "miter";
  ctx.beginPath();
  ctx.moveTo(x, top);
  if (beyond.high) ctx.lineTo(x + w / 2, y);
  ctx.lineTo(x + w, top);
  ctx.lineTo(x + w, bottom);
  if (beyond.low) ctx.lineTo(x + w / 2, y + h);
  ctx.lineTo(x, bottom);
  ctx.closePath();
  ctx.stroke();
  ctx.fillStyle = pc().ink;
  ticks.forEach(({ value, label }) => {
    const ty = bottom - ((value - scale.low) / (scale.high - scale.low)) * (bottom - top);
    crispLine(ctx, x + w, ty, x + w + 0.24 * f, ty);
    drawLabel(ctx, label, x + w + 0.45 * f, ty + 0.36 * f, f);
  });
}

// One pixel per cell, enlarged without smoothing: every cell in its own flat
// color, and no seams between them.
let fieldCanvas = null;

function drawField(ctx, x, y, w, h, columns, rows, colorAt) {
  fieldCanvas = fieldCanvas || document.createElement("canvas");
  fieldCanvas.width = columns;
  fieldCanvas.height = rows;
  const small = fieldCanvas.getContext("2d");
  const image = small.createImageData(columns, rows);
  for (let r = 0, o = 0; r < rows; r += 1) {
    for (let c = 0; c < columns; c += 1, o += 4) {
      const rgb = colorAt(r, c);
      image.data[o] = rgb[0];
      image.data[o + 1] = rgb[1];
      image.data[o + 2] = rgb[2];
      image.data[o + 3] = 255;
    }
  }
  small.putImageData(image, 0, 0);
  ctx.save();
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(fieldCanvas, x, y, w, h);
  ctx.restore();
}

// The finest step of 1, 2, 4 or 5 times a power of ten that divides a range
// into at most this many parts; small ticks at a quarter of it, or a fifth
function axisStep(range, most) {
  const raw = range / most;
  if (!(raw > 0)) {
    return 1;
  }
  const magnitude = Math.pow(10, Math.floor(Math.log10(raw) + 1e-9));
  return magnitude * ([1, 2, 4, 5].find((m) => m * magnitude >= raw * (1 - 1e-9)) || 10);
}

function minorStep(step) {
  const lead = step / Math.pow(10, Math.floor(Math.log10(step) + 1e-9));
  return step / (Math.abs(lead - 5) < 1e-6 ? 5 : 4);
}

// the decimals that the multiples of a step need: 0 for 20, 1 for 1.2
function stepDigits(step) {
  let digits = 0;
  while (digits < 9) {
    const scaled = step * Math.pow(10, digits);
    if (Math.abs(scaled - Math.round(scaled)) <= 1e-6 * scaled) {
      break;
    }
    digits += 1;
  }
  return digits;
}

// Ticks at the multiples of a step within [low, high].
function ticksBetween(low, high, step) {
  const out = [];
  for (let i = Math.ceil(low / step - 1e-9); i * step <= high + 1e-9 * step; i += 1) {
    out.push(i * step);
  }
  return out;
}

// The same ticks with their numbers, written in a unit `times` smaller.
function numberedTicks(low, high, step, times = 1) {
  const digits = stepDigits(step * times);
  return ticksBetween(low, high, step)
    .map((value) => ({ value, label: axisNumber(value * times, digits) }));
}

function restartPlayback() {
  window.clearInterval(state.timer);
  if (!state.playing) {
    state.timer = null;
    controls.playButton.textContent = "Play";
    controls.playButton.setAttribute("aria-pressed", "false");
    scheduleUrlUpdate();
    return;
  }
  controls.playButton.textContent = "Pause";
  controls.playButton.setAttribute("aria-pressed", "true");
  state.timer = window.setInterval(() => {
    state.timeIndex = (state.timeIndex + 1) % state.data.time_labels.length;
    controls.timeSlider.value = String(state.timeIndex);
    render();
  }, PLAYBACK_INTERVALS[state.playbackSpeed]);
}

function buildPath(xs, ys) {
  return xs.map((x, i) => `${i === 0 ? "M" : "L"} ${x.toFixed(2)} ${ys[i].toFixed(2)}`).join(" ");
}

function getBasinSplitInfo(latitudes) {
  const rightStart = latitudes.findIndex((value) => value >= BASIN_BOUNDARY);
  return {
    leftIndices: latitudes.map((_, idx) => idx).filter((idx) => idx < rightStart),
    rightIndices: latitudes.map((_, idx) => idx).filter((idx) => idx >= rightStart),
  };
}

/* ---------------- shareable URL state ---------------- */

function buildHash() {
  const parts = new URLSearchParams();
  const combo = requestedComboIndex();
  if (combo !== 0) {
    parts.set("c", String(combo));
  }
  if (state.latitudeIndex !== DEFAULT_VIEW.j) {
    parts.set("j", String(state.latitudeIndex));
  }
  if (state.densityIndex !== DEFAULT_VIEW.k) {
    parts.set("k", String(state.densityIndex));
  }
  if (state.timeIndex !== DEFAULT_VIEW.t) {
    parts.set("t", String(state.timeIndex));
  }
  if (state.climAnom !== 4) {
    parts.set("a", String(state.climAnom));
  }
  if (state.diff) {
    parts.set("d", "1");
  }
  if (state.sigBasis === "fdr") {
    parts.set("s", "f");
  }
  if (state.tab !== "reconstruction") {
    parts.set("v", state.tab);
  }
  return parts.toString();
}

let urlTimer = null;

function scheduleUrlUpdate() {
  if (!state.data || state.playing) {
    return;
  }
  window.clearTimeout(urlTimer);
  urlTimer = window.setTimeout(() => {
    const hash = buildHash();
    history.replaceState(null, "",
      hash ? `#${hash}` : window.location.pathname + window.location.search);
  }, 250);
}

function applyHashState() {
  const params = new URLSearchParams(window.location.hash.slice(1));
  const { nt, nk, nj } = state.data.dims;
  const intParam = (key, lo, hi) => {
    const raw = params.get(key);
    if (raw === null || !/^\d+$/.test(raw)) {
      return null;
    }
    const value = Number(raw);
    return value >= lo && value <= hi ? value : null;
  };
  const j = intParam("j", 0, nj - 1);
  const k = intParam("k", 0, nk - 1);
  const t = intParam("t", 0, nt - 1);
  const a = intParam("a", 1, 12);
  const c = intParam("c", 0, state.data.dims.nCombos - 1);
  if (j !== null) state.latitudeIndex = j;
  if (k !== null) state.densityIndex = k;
  if (t !== null) state.timeIndex = t;
  if (a !== null) state.climAnom = a;
  // "f" selects the FDR gate; anything else (including the legacy "p"
  // that marked the old FDR-default era's per-point choice) is the
  // +-2 sigma default
  state.sigBasis = params.get("s") === "f" ? "fdr" : "point";
  // diff only means something against a non-default combination
  const nonDefault = c !== null && c !== 0;
  state.diff = params.get("d") === "1" && nonDefault;
  if (nonDefault) {
    // Remember the non-default request until its on-demand download finishes.
    state.pendingCombo = c;
  }
  const tab = params.get("v");
  state.tab = TAB_NAMES.includes(tab) ? tab : "reconstruction";
}

const HASH_STATE_KEYS = ["c", "j", "k", "t", "a", "d", "s", "v"];

// editing the hash by hand, or following a shared link while the page is
// already open, should apply like a fresh load; plain anchors (#cite) are
// left alone
function applyHashToUi() {
  state.latitudeIndex = DEFAULT_VIEW.j;
  state.densityIndex = DEFAULT_VIEW.k;
  state.timeIndex = DEFAULT_VIEW.t;
  state.climAnom = 4;
  state.diff = false;
  state.sigBasis = "point";
  state.pendingCombo = null;
  state.tab = "reconstruction";
  applyHashState();
  controls.timeSlider.value = String(state.timeIndex);
  controls.climSlider.value = String(state.climAnom);
  syncCellControls();
  if (controls.diffToggle) {
    controls.diffToggle.checked = state.diff;
  }
  syncSigControl();
  if (state.combosReady) {
    const requested = state.pendingCombo !== null ? state.pendingCombo : 0;
    applyComboIndex(requested);
    state.pendingCombo = null;
  } else if (state.pendingCombo === null) {
    applyComboIndex(0);
  } else {
    syncProductControls();
  }
  updateDiffAvailability();
  setTab(state.tab);                    // also repaints what it reveals
  if (!state.combosReady && state.pendingCombo !== null) {
    void ensureCombosLoaded();
  }
}

window.addEventListener("hashchange", () => {
  if (!state.data) {
    return;
  }
  const hash = window.location.hash.slice(1);
  const params = new URLSearchParams(hash);
  if (hash && !HASH_STATE_KEYS.some((key) => params.has(key))) {
    return;                             // an in-page anchor, not viewer state
  }
  applyHashToUi();
});

/* ---------------- maps with the two basins side by side ---------------- */

const DENSITY_STEP = 0.125;               // kg m⁻³ between the levels

// The values of the density axis and their places, in rows from the top:
// round numbers, which lie on the edges between levels.
function densityTicks() {
  const top = state.data.densities[0] - DENSITY_STEP / 2;
  const bottom = top + state.data.densities.length * DENSITY_STEP;
  return ticksBetween(top, bottom, 0.5).map((v) => ({
    row: (v - top) / DENSITY_STEP, label: v.toFixed(1),
  }));
}

// Latitude ticks every 10 degrees; numbers every 10, 20 or 30, whichever
// leaves room between them. The cells are centered on half degrees, so the
// round latitudes lie on cell edges.
function drawLatitudeAxis(ctx, latitudes, indices, x0, cellW, axisY, f) {
  const spacing = latitudes[1] - latitudes[0];
  const south = latitudes[indices[0]] - spacing / 2;
  const north = latitudes[indices[indices.length - 1]] + spacing / 2;
  const perDegree = cellW / spacing;
  const step = [10, 20].find((s) => s * perDegree >= 1.25 * measureLabel(ctx, "30°N", f)) || 30;
  ticksBetween(south, north, 10).forEach((lat) => {
    const x = x0 + (lat - south) * perDegree;
    crispLine(ctx, x, axisY, x, axisY + 0.31 * f);
    if (Math.abs(lat % step) < 1e-6) {
      drawLabel(ctx, formatLatitude(lat), x, axisY + 1.35 * f, f, "center");
    }
  });
}

// 45-degree hatching over the cells that fail, one texture across both panels
function drawHatching(ctx, f, x0, y0, columns, rows, cellW, cellH, originX, fails) {
  const cells = new Path2D();
  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < columns; c += 1) {
      if (!fails(r, c)) {
        continue;
      }
      let end = c;                        // runs of cells, not single ones: no seams in the strokes
      while (end + 1 < columns && fails(r, end + 1)) {
        end += 1;
      }
      cells.rect(x0 + c * cellW, y0 + r * cellH, (end - c + 1) * cellW, cellH);
      c = end;
    }
  }
  const w = columns * cellW;
  const h = rows * cellH;
  const spacing = onScreen(0.55 * f * Math.SQRT2);   // along the axis; whole pixels, so that every line looks the same
  ctx.save();
  ctx.clip(cells);
  ctx.strokeStyle = HATCH_COLOR;
  ctx.lineWidth = Math.max(0.5, 0.045 * f);
  ctx.beginPath();
  const first = Math.floor((x0 - originX) / spacing) * spacing + originX;
  for (let x = first; x <= x0 + w + h; x += spacing) {
    ctx.moveTo(x - h, y0 + h);
    ctx.lineTo(x, y0);
  }
  ctx.stroke();
  ctx.restore();
}

// What lies on the maps keeps its color in both themes, as the maps do.
const HATCH_COLOR = "#9e9e9e";
const DOT_EDGE = "#808080";
const CORE_LINE = "#000000";
const CORE_EDGE = "rgba(255, 255, 255, 0.65)";

function strokeRuns(ctx, points) {
  ctx.beginPath();
  let open = false;
  points.forEach((point) => {
    if (!point) {
      open = false;
    } else if (open) {
      ctx.lineTo(point[0], point[1]);
    } else {
      ctx.moveTo(point[0], point[1]);
      open = true;
    }
  });
  ctx.stroke();
}

// Dashes of the abyssal line on a dotted map. Every cell of this line has a
// white dot, which ordinary dashes would cover at random. Here a period is a
// whole number of cells: one dot stands free in every gap, and the others lie
// under a dash.
function lockedDashes(points, cellW, dot, f) {
  const n = Math.max(2, Math.round((0.764 * f) / cellW));
  const gap = dot + 0.1 * f;
  const reach = (n * cellW - gap - (n - 2) * cellW) / 2;   // of a dash beyond the centers of its first and last cell
  const out = [];
  const first = points.findIndex(Boolean);
  for (let i = first; i >= 0 && i < points.length; i += n) {
    const run = points.slice(i, i + n - 1).filter(Boolean);
    if (!run.length) {
      continue;
    }
    out.push([run[0][0] - reach, run[0][1]], ...run, [run[run.length - 1][0] + reach, run[run.length - 1][1]], null);
  }
  points.forEach((p, i) => {              // a stroke joins two pieces where the line changes its level
    const q = points[i + 1];
    if (p && q && p[1] !== q[1]) {
      out.push(p, q, null);
    }
  });
  return out;
}

// Centers of the white dots of one row, in cells. There is one on every cell
// of a run, as in the figures, where a cell is at least three pixels wide;
// on narrower ones single dots would run into a line, so there one dot stands
// for two or three cells, and every run has at least one.
function dotCenters(columns, dotted, per) {
  const out = [];
  for (let c = 0; c < columns; c += 1) {
    if (!dotted(c)) {
      continue;
    }
    const start = c;
    while (c + 1 < columns && dotted(c + 1)) {
      c += 1;
    }
    const length = c - start + 1;
    const count = Math.max(1, Math.floor(length / per));
    for (let i = 0; i < count; i += 1) {
      out.push(start + (length - count * per) / 2 + (i + 0.5) * per);
    }
  }
  return out;
}

// the selected point: a white dot with a black ring, as the points marked on
// the manuscript's maps
function drawSelectedPoint(ctx, x, y, f) {
  const r = Math.max(3, 0.27 * f);
  ctx.beginPath();
  ctx.arc(x, y, r + 0.16 * f, 0, 2 * Math.PI);
  ctx.fillStyle = "rgba(255, 255, 255, 0.85)";
  ctx.fill();
  ctx.beginPath();
  ctx.arc(x, y, r, 0, 2 * Math.PI);
  ctx.fillStyle = "#ffffff";
  ctx.fill();
  ctx.strokeStyle = "#111111";
  ctx.lineWidth = Math.max(1.4, 0.125 * f);
  ctx.stroke();
}

/* One field over latitude, for the Southern Ocean and the Atlantic, with the
   same width per degree in both. Options:
     rows, value(row, column)   the field; row 0 is drawn at the top
     scale, beyond, barTicks, barTitle   color classes and their bar
     title       a line above the panels (optional)
     yTitle, yTicks   [{ row, label }], row in rows from the top; no label = small tick
     heightOf(width, f)   height of the panels
     hatched(row, column), dotted(row, column), cores   marks (optional)
     selected    { column, row }
     gapRows     [first, last] rows without GRACE data: bars beside the panels */
function drawDualBasin(canvas, o) {
  const top = (f) => (o.title ? 3.35 : 1.85) * f;
  let mapHeight = 0;
  const { ctx, width, f, dpr } = setupPlot(canvas, (w, size) => {
    mapHeight = o.heightOf(w, size);      // before rounding: level with the plot beside it
    return top(size) + mapHeight + 2.0 * size;
  });
  const theme = pc();
  const { latitudes } = state.data;
  const split = getBasinSplitInfo(latitudes);
  const nLeft = split.leftIndices.length;
  const nRight = split.rightIndices.length;
  const margins = { left: onScreen(4.5 * f), right: 5.3 * f, top: onScreen(top(f)) };
  const gap = onScreen(0.9 * f);
  const plotHeight = onScreen(mapHeight);
  const cellH = plotHeight / o.rows;
  const cellW = (width - margins.left - margins.right - gap) / (nLeft + nRight);
  const leftX0 = margins.left;
  const leftWidth = onScreen(nLeft * cellW);
  const rightX0 = leftX0 + leftWidth + gap;
  const rightWidth = onScreen(nRight * cellW);
  const axisY = margins.top + plotHeight;

  function drawHalf(indices, x0, w, isSmoc) {
    const first = indices[0];
    const cw = w / indices.length;
    const atX = (c) => x0 + (c + 0.5) * cw;
    const atY = (r) => margins.top + (r + 0.5) * cellH;
    drawField(ctx, x0, margins.top, w, plotHeight, indices.length, o.rows,
      (r, c) => classColor(o.value(r, first + c), o.scale));
    if (o.hatched) {
      drawHatching(ctx, f, x0, margins.top, indices.length, o.rows, cw, cellH, leftX0,
        (r, c) => o.hatched(r, first + c));
    }
    const per = Math.max(1, Math.ceil(3 / cw - 0.05));
    const dot = Math.min(0.2 * f, Math.max(0.52 * cw, Math.min(2, 0.62 * per * cw)));
    const curves = [];
    if (o.cores) {
      const points = (rows) => indices.map((j, c) => (rows[j] < 0 ? null : [atX(c), atY(rows[j])]));
      curves.push({ points: points(o.cores.mid), onDots: false });
      if (isSmoc) {                       // the abyssal core is defined for the Southern Ocean only
        curves.push({ points: points(o.cores.abyssal), onDots: Boolean(o.dotted) && per === 1 });
      }
    }
    ctx.lineJoin = "round";
    curves.filter((curve) => !curve.onDots).forEach((curve) => {   // a light edge, so that the dashes stand out on dark colors
      ctx.strokeStyle = CORE_EDGE;
      ctx.lineWidth = 0.206 * f;
      strokeRuns(ctx, curve.points);
    });
    if (o.dotted) {
      ctx.fillStyle = "#ffffff";
      ctx.strokeStyle = DOT_EDGE;
      ctx.lineWidth = Math.max(0.5, 0.042 * f);
      // on a screen of large pixels a dot of two pixels is white only if it
      // is centered on one
      const snap = (v) => (dpr < 1.5 ? (Math.floor(v * dpr) + 0.5) / dpr : v);
      for (let r = 0; r < o.rows; r += 1) {
        dotCenters(indices.length, (c) => o.dotted(r, first + c), per).forEach((at) => {
          ctx.beginPath();
          ctx.arc(snap(x0 + at * cw), snap(atY(r)), dot / 2, 0, 2 * Math.PI);
          ctx.fill();
          ctx.stroke();
        });
      }
    }
    curves.forEach((curve) => {
      ctx.save();
      ctx.strokeStyle = CORE_LINE;
      ctx.lineWidth = Math.max(1.2, 0.109 * f);
      if (curve.onDots) {
        strokeRuns(ctx, lockedDashes(curve.points, cw, dot, f));
      } else {
        ctx.setLineDash([0.46 * f, 0.42 * f]);
        strokeRuns(ctx, curve.points);
      }
      ctx.restore();
    });
  }

  drawHalf(split.leftIndices, leftX0, leftWidth, true);
  drawHalf(split.rightIndices, rightX0, rightWidth, false);

  ctx.strokeStyle = theme.ink;
  ctx.fillStyle = theme.ink;
  const line = hairline();
  ctx.lineWidth = line;
  ctx.strokeRect(leftX0 - line / 2, margins.top - line / 2, leftWidth + line, plotHeight + line);
  ctx.strokeRect(rightX0 - line / 2, margins.top - line / 2, rightWidth + line, plotHeight + line);

  const headY = margins.top - 0.6 * f;
  drawLabel(ctx, "SMOC", leftX0 + leftWidth / 2, headY, f, "center");
  drawLabel(ctx, "AMOC", rightX0 + rightWidth / 2, headY, f, "center");
  if (o.title) {
    drawLabel(ctx, o.title, leftX0, headY - 1.5 * f, f);
  }

  drawLatitudeAxis(ctx, latitudes, split.leftIndices, leftX0, leftWidth / nLeft, axisY, f);
  drawLatitudeAxis(ctx, latitudes, split.rightIndices, rightX0, rightWidth / nRight, axisY, f);
  o.yTicks.forEach((tick) => {
    const y = margins.top + tick.row * cellH;
    const length = (tick.label ? 0.31 : 0.19) * f;
    crispLine(ctx, leftX0 - line - length, y, leftX0 - line, y);
    if (tick.label) {
      drawLabel(ctx, tick.label, leftX0 - 0.55 * f, y + 0.36 * f, f, "right");
    }
  });
  drawAxisTitle(ctx, [o.yTitle], 1.05 * f, margins.top + plotHeight / 2, f, plotHeight + 2 * f);

  const barX = rightX0 + rightWidth + 1.1 * f;
  drawClassBar(ctx, f, barX, margins.top, plotHeight, o.scale, o.barTicks, o.beyond);
  drawLabel(ctx, o.barTitle, width - 0.35 * f, headY, f, "right");

  // The months between the two satellite missions, which the line plot
  // shades: here gray bars beside the panels, since a band across the map
  // would change its colors. One between the panels, one right of them.
  if (o.gapRows) {
    const barTop = margins.top + o.gapRows[0] * cellH;
    const barHeight = (o.gapRows[1] - o.gapRows[0] + 1) * cellH;
    const barWidth = 0.3 * f;
    ctx.fillStyle = theme.quiet;
    ctx.fillRect(leftX0 + leftWidth + (gap - barWidth) / 2, barTop, barWidth, barHeight);
    ctx.fillRect(rightX0 + rightWidth + 0.38 * f, barTop, barWidth, barHeight);
  }

  const { column, row } = o.selected;
  const local = column < nLeft ? column : column - nLeft;
  drawSelectedPoint(ctx,
    column < nLeft ? leftX0 + (local + 0.5) * (leftWidth / nLeft) : rightX0 + (local + 0.5) * (rightWidth / nRight),
    margins.top + (row + 0.5) * cellH, f);

  return {
    margins, split, plotHeight, cellH, leftX0, leftWidth, leftCellW: leftWidth / nLeft,
    rightX0, rightWidth, rightCellW: rightWidth / nRight, ny: o.rows,
  };
}

function barTicks(values, digits) {
  return values.map((value) => ({ value, label: axisNumber(value, digits) }));
}

// Is there a value beyond the classes? Only then does the bar get a pointed end.
function beyondScale(rows, scale) {
  let low = false;
  let high = false;
  rows.forEach((row) => row.forEach((v) => {
    low = low || v < scale.low;
    high = high || v > scale.high;
  }));
  return { low, high };
}

// The density maps are wide and low, as in the figures, but never so low
// that a level is hard to hit with a finger.
const densityMapHeight = (width) => Math.max(165, 0.36 * width);

/* ---- the four maps ---- */

function drawTrendMap(canvas, title) {
  const d = state.data;
  const fields = ensureTrendFields();
  const dots = negativeMeanMask();
  return drawDualBasin(canvas, {
    rows: d.dims.nk,
    value: (k, j) => fields.slope[k][j],
    scale: TREND_SCALE,
    beyond: beyondScale(fields.slope, TREND_SCALE),
    barTicks: barTicks([0.2, 0.1, 0, -0.1, -0.2], 1),
    barTitle: TREND_BAR_TITLE,
    title,
    yTitle: DENSITY_TITLE,
    yTicks: densityTicks(),
    heightOf: densityMapHeight,
    hatched: (k, j) => Number.isFinite(fields.slope[k][j]) && fields.hatch[k][j],
    dotted: (k, j) => dots[k][j],
    cores: cellCores(),
    selected: { column: state.latitudeIndex, row: state.densityIndex },
  });
}

function drawMeanMap(canvas, title) {
  const d = state.data;
  const mean = meanStateYZ();
  return drawDualBasin(canvas, {
    rows: d.dims.nk,
    value: (k, j) => mean[k][j],
    scale: MEAN_SCALE,
    beyond: beyondScale(mean, MEAN_SCALE),
    barTicks: barTicks([20, 10, 0, -10, -20], 0),
    barTitle: "ψ (Sv)",
    title,
    yTitle: DENSITY_TITLE,
    yTicks: densityTicks(),
    heightOf: densityMapHeight,
    cores: cellCores(),
    selected: { column: state.latitudeIndex, row: state.densityIndex },
  });
}

// The two anomaly maps share the color range that the visitor sets. Values
// beyond it can occur in any month, so their bar always has both ends.
function anomalyOptions(range) {
  return {
    scale: anomalyScale(range),
    beyond: { low: true, high: true },
    barTicks: barTicks([range, range / 2, 0, -range / 2, -range], range % 2 ? 1 : 0),
    barTitle: diffActive() ? "Δψ′ (Sv)" : "ψ′ (Sv)",
  };
}

function drawSnapshotMap(canvas, range, title) {
  const d = state.data;
  return drawDualBasin(canvas, {
    ...anomalyOptions(range),
    rows: d.dims.nk,
    value: (k, j) => displayValueAt(state.timeIndex, k, j),
    title,
    yTitle: DENSITY_TITLE,
    yTicks: densityTicks(),
    heightOf: densityMapHeight,
    selected: { column: state.latitudeIndex, row: state.densityIndex },
  });
}

// first and last month of the gap between the satellite missions, as rows of
// the Evolution map; null if the data name no gap
let satelliteGapRowsMemo;

function satelliteGapRows() {
  if (satelliteGapRowsMemo === undefined) {
    const d = state.data;
    const rows = (d.gap_months || []).map((month) => d.time_labels.indexOf(month));
    satelliteGapRowsMemo = rows.length === 2 && rows.every((row) => row >= 0) ? rows : null;
  }
  return satelliteGapRowsMemo;
}

// January of a year as a place on the month axis, in months from its start:
// a month of the data is drawn from its first day to its last
function yearPosition(year) {
  const [firstYear, firstMonth] = state.data.time_labels[0].split("-").map(Number);
  return (year - firstYear) * 12 - (firstMonth - 1);
}

function drawEvolutionMap(canvas, range, title) {
  const d = state.data;
  const nt = d.dims.nt;
  const gap = satelliteGapRows();
  const lastYear = Number(d.time_labels[nt - 1].slice(0, 4));
  const years = [];
  for (let year = Number(d.time_labels[0].slice(0, 4)) + 1; year <= lastYear; year += 1) {
    years.push({ row: nt - yearPosition(year), label: year % 4 === 0 ? String(year) : "" });
  }
  return drawDualBasin(canvas, {
    ...anomalyOptions(range),
    rows: nt,
    value: (r, j) => displayValueAt(nt - 1 - r, state.densityIndex, j),   // the latest month on top
    title,
    yTitle: "Year",
    yTicks: years,
    heightOf: (width) => Math.min(430, Math.max(250, 0.36 * width)),
    gapRows: gap && [nt - 1 - gap[1], nt - 1 - gap[0]],
    selected: { column: state.latitudeIndex, row: nt - 1 - state.timeIndex },
  });
}

/* ---------------- time series (SVG) ---------------- */

function isRapidCell() {
  if (!state.data || !state.data.rapid) {
    return false;
  }
  const preset = PRESETS.rapid();
  return state.latitudeIndex === preset.latIdx && state.densityIndex === preset.densityIdx;
}

// What the selected point is part of, in the manuscript's words: a point on a
// dashed core line is named after its cell, any other after its basin. The
// abyssal cell of the Atlantic has no core line; the manuscript shows it at
// one fixed level (Fig. 5E).
function locationName(k, j) {
  const cores = cellCores();
  const isSmoc = state.data.latitudes[j] < BASIN_BOUNDARY;
  if (isSmoc) {
    return k === cores.abyssal[j] ? "Abyssal SMOC" : k === cores.mid[j] ? "Mid-depth SMOC" : "SMOC";
  }
  return k === nearestDensityIndex(ABYSSAL_AMOC_DENSITY) && negativeMeanMask()[k][j] ? "Abyssal AMOC" : "AMOC";
}

// The manuscript writes Ψ for the strength of a cell, which is the
// streamfunction ψ at the density of the cell's core, and ψ everywhere else.
function seriesSymbol(k, j) {
  return locationName(k, j).includes(" ") || cellCores().mid[j] === k ? "Ψ" : "ψ";
}

// a label with raised and lowered parts as SVG text
function svgLabel(label, px) {
  let shift = 0;
  return (typeof label === "string" ? [{ t: label }] : label).map((part) => {
    const at = part.sub ? SCRIPT_DOWN * px : part.sup ? -SCRIPT_UP * px : 0;
    const dy = at - shift;
    shift = at;
    return `<tspan${dy ? ` dy="${dy.toFixed(2)}"` : ""}${part.sub || part.sup ? ` font-size="${(SCRIPT_SIZE * px).toFixed(2)}"` : ""}`
      + `${part.it ? ' font-style="italic"' : ""}>${part.t}</tspan>`;
  }).join("");
}

// the area between two curves
function areaPath(xs, upper, lower) {
  return `${buildPath(xs, upper)} ${xs.map((_, i) => {
    const r = xs.length - 1 - i;
    return `L ${xs[r].toFixed(2)} ${lower[r].toFixed(2)}`;
  }).join(" ")} Z`;
}

function drawTimeSeries() {
  const d = state.data;
  const theme = pc();
  const nt = d.dims.nt;
  // laid out in the page's own pixels, like the maps, and with its straight
  // lines on whole pixels of the screen: `thin` is one, `crisp` a place for it
  deviceScale = window.devicePixelRatio || 1;
  const thin = hairline();
  const crisp = (v) => onScreen(v - thin / 2) + thin / 2;
  const border = timeseriesSvg.clientLeft || 0;
  const box = timeseriesSvg.getBoundingClientRect();
  const width = Math.max(260, box.width - 2 * border || 900);
  const height = Math.max(220, box.height - 2 * border || 320);
  const f = Math.round(2 * Math.min(15, Math.max(12, 10 + width / 240))) / 2;
  timeseriesSvg.setAttribute("viewBox", `0 0 ${width} ${height}`);
  const k = state.densityIndex;
  const j = state.latitudeIndex;
  // Orientation for this cell, decided once: every plotted quantity carries
  // it, and the raw arrays are never drawn directly.
  const plotSign = cellSign(k, j);
  const values = [];
  const halfBand = [];
  for (let t = 0; t < nt; t += 1) {
    values.push(plotSign * predAt(t, k, j));
    // a half-width, not a signed quantity - it must not be flipped
    const sigma = stdAt(t, k, j);
    halfBand.push(Number.isFinite(sigma) ? BAND_N_SIGMA * sigma : 0);
  }
  const legendDefault = document.getElementById("legend-default");
  const legendRapid = document.getElementById("legend-rapid");
  const monthlyBandNote = document.getElementById("monthly-band-note");
  if (monthlyBandNote) monthlyBandNote.hidden = true;
  if (!Number.isFinite(values[0])) {
    // masked cell (outside the valid latitude-density plane)
    const message = "No data here. Choose a point inside the colored region.";
    timeseriesSvg.innerHTML = `
      <rect x="0" y="0" width="${width}" height="${height}" fill="${theme.bg}"></rect>
      <text x="${width / 2}" y="${height / 2}" text-anchor="middle" font-size="${fittingSize(message, 1.1 * f, width - 10).toFixed(2)}" fill="${theme.quiet}">${message}</text>`;
    if (legendDefault) legendDefault.hidden = true;
    if (legendRapid) legendRapid.hidden = true;
    updateTrendLegend("none", false, theme);
    updateRapidAgreement(null);
    return;
  }
  const showDefault = state.combosReady && comboIndex() !== 0;
  if (monthlyBandNote) monthlyBandNote.hidden = !showDefault;
  const defaultValues = [];
  if (showDefault) {
    for (let t = 0; t < nt; t += 1) {
      defaultValues.push(plotSign * predAtCombo(0, t, k, j));
    }
  }
  // The plotted series is an anomaly relative to its OWN mean over the window
  // on screen. The window is the RAPID overlap when the observations are drawn -
  // Fig. 4 demeans BOTH series over the exactly matched months, since the
  // offset between RAPID's reference frame and the reconstruction's is
  // undefined - and the whole displayed record otherwise (Fig. 5). The stored
  // series already have their own whole-record means removed, so this step
  // matters only at the RAPID location. One constant, the selected
  // combination's, is removed from BOTH curves.
  const showRapid = isRapidCell();
  const rapidRows = showRapid
    ? d.rapid.time_index.filter((ti) => ti >= 0 && Number.isFinite(values[ti])) : [];
  const zeroWindow = rapidRows.length
    ? rapidRows.map((ti) => values[ti]) : values.filter(Number.isFinite);
  const zeroMean = zeroWindow.length
    ? zeroWindow.reduce((sum, value) => sum + value, 0) / zeroWindow.length : 0;
  for (let t = 0; t < nt; t += 1) {
    values[t] -= zeroMean;
    if (showDefault) {
      defaultValues[t] -= zeroMean;
    }
  }
  // The uncertainty band is an estimate for the default JPL + DUACS + CCMP
  // reconstruction, so it stays centered on that series (the gray curve) when
  // another combination is selected. The TREND is the selected combination's
  // own (stage 18), so it is centered on the selected series - drawing it
  // through the default's mean would combine one combination's slope with
  // another's offset.
  const referenceValues = showDefault ? defaultValues : values;
  const xYears = d.time_years;
  const xFirst = xYears[0];
  const xLast = xYears[nt - 1];
  const xMean = xYears.reduce((sum, value) => sum + value, 0) / nt;
  const rawSlope = trendSlopeAt(k, j);
  const trendDefined = Number.isFinite(rawSlope);
  // the basis the trend panel's control selects; the pointwise-vs-FDR nuance
  // is spelled out by the line above the plot
  const sigShown = trendDefined && trendSigAt(k, j);
  // Direction is judged on the RAW slope: the plotted one has already
  // absorbed the sign of the cell
  const direction = trendDirection(k, j, rawSlope);
  const trendColor = !sigShown || direction === "neutral" ? theme.trendNot
    : direction === "declining" ? theme.weakening : theme.strengthening;
  const plottedSlope = trendDefined ? plotSign * rawSlope : 0;
  const yMean = values.reduce((sum, value) => sum + value, 0) / nt;
  const trendEnds = [xFirst, xLast].map((x) => plottedSlope * (x - xMean) + yMean);
  // The exported interval is symmetric about the slope and its half-width IS
  // 2 sigma_total (|slope| > half-width is exactly the pointwise criterion),
  // so "slope ± half-width" restates it. Always annotated, significant or not.
  const trendLabel = trendDefined
    ? [{ t: `Trend ${formatSigned(plottedSlope, 3)} ± ${formatTrend(trendHalfAt(k, j))} Sv yr` },
       { t: "−1", sup: true }, ...(sigShown ? [] : [{ t: " (not significant)" }])]
    : "No trend estimate at this point";

  let rapidValues = null;
  let rapidHalf = null;
  let rapidAgreement = null;
  if (showRapid) {
    // The reconstruction is already zero-mean over the matched months, so the
    // offset reduces to minus RAPID's own matched mean: Fig. 4's rule, both
    // series demeaned over their overlap. plotSign is +1 at this location, but
    // it is carried along so that the observed curve could never be drawn
    // mirrored against a flipped reconstruction if the location moved.
    const pairs = d.rapid.time_index
      .map((ti, i) => [ti >= 0 ? values[ti] : NaN, plotSign * d.rapid.anomaly_sv[i]])
      .filter(([v]) => Number.isFinite(v));
    const mean = (c) => pairs.reduce((sum, pair) => sum + pair[c], 0) / Math.max(1, pairs.length);
    const offset = mean(0) - mean(1);
    rapidValues = d.rapid.anomaly_sv.map((value) => plotSign * value + offset);
    rapidHalf = d.rapid.uncertainty_sv.map((sigma) => BAND_N_SIGMA * sigma);
    // The agreement of the two curves as drawn: both have zero mean over the
    // matched months, so the sums need no further centering.
    let sumPredObs = 0;
    let sumPredPred = 0;
    let sumObsObs = 0;
    let sumSquaredDiff = 0;
    pairs.forEach(([v, raw]) => {
      const obs = raw + offset;
      sumPredObs += v * obs;
      sumPredPred += v * v;
      sumObsObs += obs * obs;
      sumSquaredDiff += (v - obs) * (v - obs);
    });
    if (pairs.length > 2 && sumPredPred > 0 && sumObsObs > 0) {
      rapidAgreement = {
        r: sumPredObs / Math.sqrt(sumPredPred * sumObsObs),
        rmse: Math.sqrt(sumSquaredDiff / pairs.length),
      };
    }
  }
  if (legendDefault) legendDefault.hidden = !showDefault;
  if (legendRapid) legendRapid.hidden = !showRapid;
  updateTrendLegend(trendDefined ? direction : "none", sigShown, theme);
  updateRapidAgreement(rapidAgreement);

  // One vertical axis for all eight combinations: it spans every series and
  // every trend line as they would be drawn, and the one uncertainty band, so
  // it does not jump when the selection changes.
  let low = Infinity;
  let high = -Infinity;
  const include = (v) => {
    if (Number.isFinite(v)) {
      low = Math.min(low, v);
      high = Math.max(high, v);
    }
  };
  referenceValues.forEach((v, i) => { include(v - halfBand[i]); include(v + halfBand[i]); });
  values.forEach(include);
  for (let c = 0; c < d.dims.nCombos; c += 1) {
    const series = [];
    for (let t = 0; t < nt; t += 1) {
      series.push(plotSign * predAtCombo(c, t, k, j));
    }
    if (!Number.isFinite(series[0])) {
      continue;                          // not downloaded yet
    }
    const window = rapidRows.length ? rapidRows.map((ti) => series[ti]) : series;
    const center = window.reduce((sum, v) => sum + v, 0) / window.length;
    series.forEach((v) => include(v - center));
    const slope = plotSign * trendSlopeAtCombo(c, k, j);
    const mean = series.reduce((sum, v) => sum + v, 0) / nt - center;
    include(mean + slope * (xFirst - xMean));
    include(mean + slope * (xLast - xMean));
  }
  if (showRapid) {
    rapidValues.forEach((v, i) => { include(v - rapidHalf[i]); include(v + rapidHalf[i]); });
  }
  if (!(high > low)) {
    low -= 1;
    high += 1;
  }
  const pad = 0.03 * (high - low);
  low -= pad;
  high += pad;

  const margins = { left: 4.1 * f, right: 0.9 * f, top: (width < 560 ? 3.5 : 2.1) * f, bottom: 2.1 * f };
  const axisX = crisp(margins.left);
  const axisY = crisp(height - margins.bottom);
  const plotRight = width - margins.right;
  const plotWidth = plotRight - axisX;
  const plotHeight = axisY - margins.top;
  const xOf = (year) => axisX + ((year - xFirst) / (xLast - xFirst)) * plotWidth;
  const yOf = (v) => margins.top + ((high - v) / (high - low)) * plotHeight;
  const xs = xYears.map(xOf);

  const yStep = axisStep(high - low, Math.max(3, Math.min(7, plotHeight / (2.4 * f))));
  const yDigits = stepDigits(yStep);
  const yTicks = ticksBetween(low, high, yStep);
  const yMinor = ticksBetween(low, high, minorStep(yStep));
  // a year number as often as the width allows: about two label widths apart
  const yearStep = [1, 2, 4].find((step) => step * (plotWidth / (xLast - xFirst)) >= 4.2 * f) || 8;
  const years = ticksBetween(xFirst, xLast, yearStep);
  const yearMinor = ticksBetween(xFirst, xLast, yearStep / 4);

  const line = (x1, y1, x2, y2, color, extra = "") =>
    `<line x1="${x1.toFixed(3)}" y1="${y1.toFixed(3)}" x2="${x2.toFixed(3)}" y2="${y2.toFixed(3)}" stroke="${color}" stroke-width="${thin}" shape-rendering="crispEdges"${extra}></line>`;
  const text = (x, y, label, { size = f, anchor = "start", color = theme.ink, weight = "", extra = "" } = {}) =>
    `<text x="${x.toFixed(2)}" y="${y.toFixed(2)}" text-anchor="${anchor}" font-size="${size}" fill="${color}"${weight ? ` font-weight="${weight}"` : ""}${extra}>${svgLabel(label, size)}</text>`;
  const curve = (path, color, w, extra = "") =>
    `<path d="${path}" fill="none" stroke="${color}" stroke-width="${w.toFixed(2)}" stroke-linejoin="round"${extra}></path>`;
  const gap = d.gap_time_range ? d.gap_time_range.map(xOf) : null;
  const curveWidth = 0.167 * f;
  const name = [{ t: `${locationName(k, j)}, ${formatLatitude(d.latitudes[j])}, ` }, ...densityParts(d.densities[k])];
  // the two headings share a row; on a phone they stand one above the other,
  // on a very narrow one in smaller type
  const nameY = margins.top - (width < 560 ? 2.15 : 0.75) * f;
  const headSize = width < 560
    ? Math.min(...[name, trendLabel].map((label) => fittingSize(label, f, width - axisX - 2))) : f;
  const note = rapidAgreement && width >= 560
    ? [{ t: "r", it: true }, { t: ` = ${axisNumber(rapidAgreement.r, 2)}, RMSE = ${rapidAgreement.rmse.toFixed(2)} Sv` }] : null;

  // at the top right inside the panel, clear of the faint lines
  let noteY = margins.top + 1.25 * f;
  yTicks.map(yOf).sort((a, b) => a - b).forEach((y) => {
    if (y > noteY - 1.0 * f && y < noteY + 0.5 * f) {
      noteY = y + 1.3 * f;
    }
  });

  timeseriesSvg.innerHTML = `
    <rect x="0" y="0" width="${width}" height="${height}" fill="${theme.bg}"></rect>
    ${gap ? `<rect x="${gap[0].toFixed(2)}" y="${margins.top}" width="${(gap[1] - gap[0]).toFixed(2)}" height="${plotHeight}" fill="${theme.gap}"></rect>` : ""}
    ${yTicks.map((v) => line(axisX, crisp(yOf(v)), plotRight, crisp(yOf(v)), Math.abs(v) < 1e-9 ? theme.zero : theme.grid)).join("")}
    ${showRapid ? `<path d="${areaPath(d.rapid.time_years.map(xOf), rapidValues.map((v, i) => yOf(v + rapidHalf[i])), rapidValues.map((v, i) => yOf(v - rapidHalf[i])))}" fill="${theme.rapidBand}"></path>` : ""}
    <path d="${areaPath(xs, referenceValues.map((v, i) => yOf(v + halfBand[i])), referenceValues.map((v, i) => yOf(v - halfBand[i])))}" fill="${theme.band}"></path>
    ${gap && gap[1] - gap[0] > 1.1 * f ? text((gap[0] + gap[1]) / 2 + 0.3 * f, axisY - 0.5 * f, "GRACE gap", {
      size: 0.8 * f, color: theme.quiet, extra: ` transform="rotate(-90 ${((gap[0] + gap[1]) / 2 + 0.3 * f).toFixed(2)} ${(axisY - 0.5 * f).toFixed(2)})"` }) : ""}
    ${state.timeIndex < nt - 1 ? line(crisp(xs[state.timeIndex]), margins.top, crisp(xs[state.timeIndex]), axisY, theme.cursor, ' stroke-dasharray="5 4"') : ""}
    ${showDefault ? curve(buildPath(xs, defaultValues.map(yOf)), theme.defaultLine, 0.8 * curveWidth) : ""}
    ${showRapid ? curve(buildPath(d.rapid.time_years.map(xOf), rapidValues.map(yOf)), theme.rapid, curveWidth) : ""}
    ${trendDefined ? curve(buildPath([xOf(xFirst), xOf(xLast)], trendEnds.map(yOf)), trendColor, 0.125 * f, ` stroke-dasharray="${(0.52 * f).toFixed(1)} ${(0.47 * f).toFixed(1)}"`) : ""}
    ${curve(buildPath(xs, values.map(yOf)), theme.series, curveWidth)}
    ${line(axisX, margins.top, axisX, axisY + thin / 2, theme.ink)}
    ${line(axisX - thin / 2, axisY, plotRight, axisY, theme.ink)}
    ${yMinor.map((v) => line(axisX - 0.17 * f, crisp(yOf(v)), axisX, crisp(yOf(v)), theme.ink)).join("")}
    ${yTicks.map((v) => line(axisX - 0.31 * f, crisp(yOf(v)), axisX, crisp(yOf(v)), theme.ink)
      + text(axisX - 0.55 * f, yOf(v) + 0.36 * f, axisNumber(v, yDigits), { anchor: "end" })).join("")}
    ${yearMinor.map((year) => line(crisp(xOf(year)), axisY, crisp(xOf(year)), axisY + 0.17 * f, theme.ink)).join("")}
    ${years.map((year) => line(crisp(xOf(year)), axisY, crisp(xOf(year)), axisY + 0.31 * f, theme.ink)
      + text(xOf(year), axisY + 1.42 * f, String(year), { anchor: "middle" })).join("")}
    ${text(1.1 * f, margins.top + plotHeight / 2, `${plotSign < 0 ? "−" : ""}${seriesSymbol(k, j)}′ (Sv)`, {
      anchor: "middle", extra: ` transform="rotate(-90 ${(1.1 * f).toFixed(2)} ${(margins.top + plotHeight / 2).toFixed(2)})"` })}
    ${text(axisX, nameY, name, { size: headSize })}
    ${text(width < 560 ? axisX : plotRight, margins.top - 0.75 * f, trendLabel, { size: headSize, anchor: width < 560 ? "start" : "end", color: trendColor })}
    ${note ? text(plotRight - 0.55 * f, noteY, note, { anchor: "end", weight: "bold",
      extra: ` stroke="${theme.bg}" stroke-width="${0.4 * f}" stroke-linejoin="round" paint-order="stroke"` }) : ""}
  `;
}

// The legend's trend entry says what the color of the dashed line means here.
function updateTrendLegend(direction, significant, theme) {
  const item = document.getElementById("legend-trend");
  const swatch = document.getElementById("legend-trend-swatch");
  const label = document.getElementById("legend-trend-label");
  if (!item || !swatch || !label) {
    return;
  }
  item.hidden = direction === "none";
  const meaning = !significant ? "not significant"
    : direction === "declining" ? "weakening" : direction === "increasing" ? "strengthening" : "";
  label.textContent = meaning ? `Trend, ${meaning}` : "Trend";
  swatch.style.borderTopColor = !significant || direction === "neutral" ? theme.trendNot
    : direction === "declining" ? theme.weakening : theme.strengthening;
}

/* ---------------- mean-state trend interpretation ---------------- */

// The fifth box under the line plot, shown only where RAPID is drawn: how
// well the displayed reconstruction follows the observations.
function updateRapidAgreement(agreement) {
  const card = controls.rapidAgreementCard;
  if (!card || !controls.rapidAgreement) {
    return;
  }
  card.hidden = !agreement;
  card.parentElement.classList.toggle("has-rapid", Boolean(agreement));
  if (agreement) {
    controls.rapidAgreement.innerHTML =
      `<i>r</i> = ${axisNumber(agreement.r, 2)}, RMSE = ${agreement.rmse.toFixed(2)} Sv`;
  }
}

/* ---------------- headline trends under the introduction ---------------- */

// Three of the shortcuts, each with the default reconstruction's trend as the
// manuscript prints it. The words follow the rules of the verdict above the
// line plot: a change is called weakening or strengthening only where the ±2σ
// interval excludes zero. The sign of the number is the line plot's: negative
// means weakening at every cell.
function renderFindings() {
  const box = controls.findings;
  if (!box || !state.data) {
    return;
  }
  const trend = state.data.trend;
  let shown = 0;
  box.querySelectorAll(".finding").forEach((button) => {
    const preset = PRESETS[button.dataset.preset];
    const value = button.querySelector(".finding-value");
    button.hidden = true;
    if (!preset || !value) {
      return;
    }
    const { latIdx: j, densityIdx: k } = preset();
    const slope = trend.slope_per_year[k][j];
    const lo = trend.ci95[0][k][j];
    const hi = trend.ci95[1][k][j];
    const base = meanStateYZ()[k][j];
    if (!(slope > -900 && lo > -900 && hi > -900) || !Number.isFinite(base)) {
      return;
    }
    const significant = Boolean(trend.significant[k][j]);
    const direction = significant ? trendDirection(k, j, slope) : "neutral";
    const word = !significant ? "No significant trend"
      : direction === "increasing" ? "Strengthening"
        : direction === "declining" ? "Weakening" : "Trend";
    const half = Math.abs(hi - lo) / 2;
    value.innerHTML = `${word} <span class="finding-number">${formatSigned(cellSign(k, j) * slope, 3)} ± ${half.toFixed(3)}</span>`;
    button.classList.toggle("is-strengthening", direction === "increasing");
    button.classList.toggle("is-weakening", direction === "declining");
    button.hidden = false;
    shown += 1;
  });
  box.hidden = shown === 0;
}

// Whether a trend strengthens or weakens the local overturning cell
// depends on the SIGN of the cell it acts on: a positive trend on a
// negative (counterclockwise) mean-state cell REDUCES its magnitude.
function updateTrendReading() {
  const el = controls.trendReading;
  if (!el) {
    return;
  }
  const d = state.data;
  const k = state.densityIndex;
  const j = state.latitudeIndex;
  const base = meanStateYZ()[k][j];
  const hasSeries = Number.isFinite(predAtCombo(0, 0, k, j));
  if (!Number.isFinite(base) || !hasSeries) {
    el.hidden = true;
    return;
  }
  const rawSlope = trendSlopeAt(k, j);
  const trendDefined = Number.isFinite(rawSlope);
  // same combination and basis as the map hatching and the plot label
  const sigPoint = trendDefined && trendSigAt(k, j, "point");
  const sigShown = trendDefined && trendSigAt(k, j);
  let verdict;
  let cls = "is-neutral";
  if (!trendDefined) {
    verdict = "No trend estimate here";
  } else if (!sigShown) {
    verdict = (state.sigBasis === "fdr" && sigPoint)
      ? "Passes the pointwise test, but not with FDR control"
      : "Trend not significant under the selected test";
  } else {
    const strengthening = trendDirection(k, j, rawSlope) === "increasing";
    cls = strengthening ? "is-strengthening" : "is-weakening";
    verdict = `<strong>${strengthening ? "Strengthening" : "Weakening"}</strong>, significant under the selected test`;
    if (d.trend_combos?.input_priced_per_combo?.[comboIndex()] !== true) {
      verdict += " (uncertainty incomplete)";
    }
    if (Math.abs(base) < WEAK_MEAN_SV) {
      verdict += `. The climate model's mean circulation is weak here (${formatSigned(base, 2)} Sv).`;
    }
  }
  // the borrowed-band caveat is a per-cell annotation like the verdict,
  // and the SVG's top line has no room for it beside the trend label
  const mappingFilled = d.mapping_filled || d.transfer_filled;
  const borrowed = mappingFilled && mappingFilled[k][j] === 1;
  el.className = `trend-reading ${cls}`;
  el.innerHTML = `<span class="tr-verdict">${verdict}</span>`
    + (borrowed
      ? `<span class="tr-sep" aria-hidden="true">·</span><span>The cross-model mapping uncertainty is taken from a shallower density level here.</span>`
      : "");
  el.hidden = false;
}

/* ---------------- hover tooltips ---------------- */

const hoverRegistry = new Map();

function registerHover(canvas, geom, kind) {
  hoverRegistry.set(canvas, { geom, kind });
}

function locateDualBasin(geom, x, y) {
  const rowIdx = Math.floor((y - geom.margins.top) / geom.cellH);
  if (!(rowIdx >= 0 && rowIdx < geom.ny)) {
    return null;
  }
  if (x >= geom.leftX0 && x <= geom.leftX0 + geom.leftWidth) {
    const localX = Math.floor((x - geom.leftX0) / geom.leftCellW);
    if (localX >= 0 && localX < geom.split.leftIndices.length) {
      return { latIdx: geom.split.leftIndices[localX], rowIdx };
    }
  } else if (x >= geom.rightX0 && x <= geom.rightX0 + geom.rightWidth) {
    const localX = Math.floor((x - geom.rightX0) / geom.rightCellW);
    if (localX >= 0 && localX < geom.split.rightIndices.length) {
      return { latIdx: geom.split.rightIndices[localX], rowIdx };
    }
  }
  return null;
}

function hoverText(kind, latIdx, rowIdx) {
  const d = state.data;
  const latText = formatLatitude(d.latitudes[latIdx]);
  const deltaPrefix = diffActive() ? "Δ " : "";
  if (kind === "hovmoller") {
    const timeIdx = d.dims.nt - 1 - rowIdx;
    const value = displayValueAt(timeIdx, state.densityIndex, latIdx);
    return `${latText} · ${monthName(d.time_labels[timeIdx])}<br><strong>${Number.isFinite(value) ? `${deltaPrefix}${formatTrend(value, 2)} Sv` : "no data"}</strong>`;
  }
  const sigmaText = `σ₂ ${formatDensity(d.densities[rowIdx])}`;
  if (kind === "trend") {
    const slope = trendSlopeAt(rowIdx, latIdx);
    if (!Number.isFinite(slope)) {
      return `${latText} · ${sigmaText}<br><strong>no data</strong>`;
    }
    // the map keeps its own sign; the word says what it means for the cell, as
    // above the line plot
    const meaning = trendSigAt(rowIdx, latIdx)
      ? { declining: " (weakening)", increasing: " (strengthening)" }[trendDirection(rowIdx, latIdx, slope)] || ""
      : " (not significant)";
    return `${latText} · ${sigmaText}<br><strong>${formatSigned(slope, 3)} Sv yr⁻¹</strong>${meaning}`;
  }
  if (kind === "snapshot") {
    const value = displayValueAt(state.timeIndex, rowIdx, latIdx);
    return `${latText} · ${sigmaText} · ${monthName(d.time_labels[state.timeIndex])}<br><strong>${Number.isFinite(value) ? `${deltaPrefix}${formatTrend(value, 2)} Sv` : "no data"}</strong>`;
  }
  const value = meanStateYZ()[rowIdx][latIdx];
  if (!Number.isFinite(value)) {
    return `${latText} · ${sigmaText}<br><strong>no data</strong>`;
  }
  return `${latText} · ${sigmaText}<br><strong>${formatTrend(value, 2)} Sv</strong> (model mean)`;
}

// where the pointer was last seen on a map: { canvas, clientX, clientY }
let hoverPoint = null;

// render() calls this too: while the animation plays, the map under a resting
// pointer changes
function showHoverText() {
  const { canvas, clientX, clientY } = hoverPoint;
  const entry = hoverRegistry.get(canvas);
  if (!entry || !state.data) {
    return;
  }
  const { x, y } = getCanvasPointer(canvas, hoverPoint);
  const hit = locateDualBasin(entry.geom, x, y);
  if (!hit) {
    controls.tooltip.hidden = true;
    return;
  }
  controls.tooltip.innerHTML = hoverText(entry.kind, hit.latIdx, hit.rowIdx);
  controls.tooltip.hidden = false;
  // the stylesheet moves the text 12 px to the right and half its height up
  const pad = 14;
  const tw = controls.tooltip.offsetWidth;
  const th = controls.tooltip.offsetHeight;
  let left = clientX;
  let top = clientY;
  if (left + tw + pad * 2 > window.innerWidth) {
    left = clientX - tw - pad * 2;
  }
  if (left < -8) {
    // room on neither side, as on a phone: above the point
    left = Math.max(-8, Math.min(clientX - tw / 2 - 12, window.innerWidth - tw - 20));
    top -= th / 2 + pad;
  }
  top = Math.max(th / 2 + 4, Math.min(top, window.innerHeight - th / 2 - 4));
  controls.tooltip.style.left = `${left}px`;
  controls.tooltip.style.top = `${top}px`;
}

function bindHover(canvas) {
  canvas.addEventListener("mousemove", (event) => {
    hoverPoint = { canvas, clientX: event.clientX, clientY: event.clientY };
    showHoverText();
  });
  canvas.addEventListener("mouseleave", () => {
    controls.tooltip.hidden = true;
  });
}

/* ---------------- LRP attribution ---------------- */

const LRP_META_PATH = "./data/neurmoc_lrp.json?v=2027-01-01a";

//: the manuscript's symbols; `withSource` appends the product, which
//: panels A-D carry and the legend of the contributions drops for room
function lrpSymbol(index, withSource) {
  const item = state.lrp.meta.covariates[index];
  const source = withSource ? [{ t: ` (${item.product.replace(/^GRACE .*/, "GRACE")})` }] : [];
  if (item.key === "obp") {
    return [{ t: "p", it: true }, { t: "b", it: true, sub: true }, ...source];
  }
  if (item.key === "ssh") {
    return [{ t: "η" }, ...source];
  }
  return [{ t: "u", it: true }, { t: "wind", sup: true }, ...source];
}

// Ten classes from zero to the round number nearest to the 99th percentile of
// this cell's three maps, and one color for the few mascons beyond. The rule
// gives the class limits of the manuscript's Fig. 6 and figs. S7 to S9.
function relevanceScale(clim99) {
  const magnitude = Math.pow(10, Math.floor(Math.log10(clim99 > 0 ? clim99 : 1)));
  const top = magnitude * [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].reduce((best, m) =>
    (Math.abs(m * magnitude - clim99) < Math.abs(best * magnitude - clim99) ? m : best));
  return { step: top / 10, low: 0, high: top, over: REDS_BEYOND, under: null,
           colors: Array.from({ length: 10 }, (_, i) => rampColor(REDS, i / 10)) };
}

// Relevance is counted in 10⁻³ Sv, and in smaller units where it is smaller:
// written out, 0.00000002 would run into the title of the axis.
function relevanceUnit(top) {
  const thirds = Math.min(4, Math.max(1, Math.ceil(-Math.log10(top) / 3 - 1e-9)));
  return { times: Math.pow(1000, thirds), power: String(-3 * thirds).replace("-", "−") };
}

/* ---- azimuthal equal-area, as m_map draws it ----

   A04_Plot_LRP_manuscript.m projects these maps with
   m_proj('Azimuthal Equal-area', ...) and swaps to a circumpolar view for
   targets south of -35. A lat-lon rectangle is curved in that projection,
   so the maps are rasterized: every pixel is inverse-projected once, and
   the result cached, since all three covariates and every cell on the
   same side of the transition share one projection.                     */

const DEG = Math.PI / 180;
//: pixel classes in the projection cache
const PX_OUTSIDE = -3;
const PX_LAND = -1;
const PX_OCEAN = -2;

// m_map's 'rot' turns the map the opposite way round from a plain rotation
// of the projected coordinates. Both the forward transform and the inverse
// in ensureProjectionCache read the angle from here, which is what keeps
// them exact inverses of each other - they agreed before this fix too, and
// were simply rotating the southern view backwards together.
function lrpRotation(preset) {
  return -preset.rotation * DEG;
}

function lrpProjection() {
  const spec = state.lrp.meta.projection;
  const targetLat = state.data.latitudes[state.latitudeIndex];
  return targetLat > spec.transition_latitude ? spec.northern : spec.southern;
}

function projectLaea(latDeg, lonDeg, preset) {
  const lat = latDeg * DEG;
  const lat0 = preset.lat * DEG;
  const dLon = (lonDeg - preset.lon) * DEG;
  const cosC = Math.sin(lat0) * Math.sin(lat)
    + Math.cos(lat0) * Math.cos(lat) * Math.cos(dLon);
  if (cosC < Math.cos(preset.radius * DEG)) {
    return null;                       // beyond the projection's radius
  }
  const k = Math.sqrt(2 / (1 + cosC));
  const x = k * Math.cos(lat) * Math.sin(dLon);
  const y = k * (Math.cos(lat0) * Math.sin(lat)
    - Math.sin(lat0) * Math.cos(lat) * Math.cos(dLon));
  const rhoMax = 2 * Math.sin((preset.radius * DEG) / 2);
  const rot = lrpRotation(preset);
  return {
    x: (x * Math.cos(rot) + y * Math.sin(rot)) / rhoMax,
    y: (-x * Math.sin(rot) + y * Math.cos(rot)) / rhoMax,
  };
}

// 0.5-degree lookup on the land mask's own grid: which mascon covers a cell
let masconIndexGrid = null;
function ensureMasconIndexGrid() {
  if (masconIndexGrid) {
    return masconIndexGrid;
  }
  const land = state.lrp.meta.land;
  const [nLat, nLon] = land.shape;
  const grid = new Int16Array(nLat * nLon).fill(-1);
  const g = state.lrp.meta.geom;
  const n = state.lrp.meta.dimensions.mascons;
  const cell = (value, first, step) => Math.round((value - first) / step);
  for (let m = 0; m < n; m += 1) {
    const j0 = Math.max(0, cell(g.lat1[m], land.lat_first, land.lat_step));
    const j1 = Math.min(nLat - 1, cell(g.lat2[m], land.lat_first, land.lat_step) - 1);
    // a box that wraps the date line covers two longitude runs
    const runs = g.across[m]
      ? [[g.lon1[m], 180], [-180, g.lon2[m]]]
      : [[g.lon1[m], g.lon2[m]]];
    runs.forEach(([west, east]) => {
      const i0 = Math.max(0, cell(west, land.lon_first, land.lon_step));
      const i1 = Math.min(nLon - 1, cell(east, land.lon_first, land.lon_step) - 1);
      for (let j = j0; j <= j1; j += 1) {
        grid.fill(m, j * nLon + i0, j * nLon + i1 + 1);
      }
    });
  }
  masconIndexGrid = grid;
  return grid;
}

// pixel -> mascon index, or one of the PX_* classes; cached per projection
// preset and raster size
let projectionCache = null;
function ensureProjectionCache(preset, size) {
  const key = `${preset.lat}:${preset.lon}:${preset.radius}:${preset.rotation}:${size}`;
  if (projectionCache && projectionCache.key === key) {
    return projectionCache;
  }
  const land = state.lrp.meta.land;
  const [nLat, nLon] = land.shape;
  const mascons = ensureMasconIndexGrid();
  const landBits = state.lrp.landBits;
  const out = new Int16Array(size * size);
  const lat0 = preset.lat * DEG;
  const sinLat0 = Math.sin(lat0);
  const cosLat0 = Math.cos(lat0);
  const rhoMax = 2 * Math.sin((preset.radius * DEG) / 2);
  const rot = lrpRotation(preset);
  const cosRot = Math.cos(rot);
  const sinRot = Math.sin(rot);

  for (let py = 0; py < size; py += 1) {
    // sample pixel centers; +y is north, so the row index is flipped
    const yr = 1 - (2 * (py + 0.5)) / size;
    for (let px = 0; px < size; px += 1) {
      const xr = (2 * (px + 0.5)) / size - 1;
      const slot = py * size + px;
      if (xr * xr + yr * yr > 1) {
        out[slot] = PX_OUTSIDE;
        continue;
      }
      // undo the rotation, then scale back out of the unit disc
      const x = (xr * cosRot - yr * sinRot) * rhoMax;
      const y = (xr * sinRot + yr * cosRot) * rhoMax;
      const rho = Math.hypot(x, y);
      let lat;
      let lon;
      if (rho < 1e-12) {
        lat = preset.lat;
        lon = preset.lon;
      } else {
        const c = 2 * Math.asin(Math.min(1, rho / 2));
        const sinC = Math.sin(c);
        const cosC = Math.cos(c);
        lat = Math.asin(cosC * sinLat0 + (y * sinC * cosLat0) / rho) / DEG;
        lon = preset.lon + Math.atan2(
          x * sinC, rho * cosLat0 * cosC - y * sinLat0 * sinC) / DEG;
      }
      lon = ((lon + 180) % 360 + 360) % 360 - 180;
      const j = Math.min(nLat - 1, Math.max(0,
        Math.round((lat - land.lat_first) / land.lat_step)));
      const i = Math.min(nLon - 1, Math.max(0,
        Math.round((lon - land.lon_first) / land.lon_step)));
      const cellIndex = j * nLon + i;
      if (landBits && (landBits[cellIndex >> 3] >> (7 - (cellIndex & 7))) & 1) {
        out[slot] = PX_LAND;
      } else {
        const mascon = mascons[cellIndex];
        out[slot] = mascon >= 0 ? mascon : PX_OCEAN;
      }
    }
  }
  projectionCache = { key, size, pixels: out };
  return projectionCache;
}

async function loadLrpMeta() {
  const response = await fetch(LRP_META_PATH);
  if (!response.ok) {
    throw new Error(`HTTP ${response.status} while fetching the LRP descriptor`);
  }
  const meta = await response.json();
  const d = meta.dimensions;
  if (d.latitude !== state.data.dims.nj || d.density !== state.data.dims.nk) {
    throw new Error("the LRP descriptor is on a different latitude-density plane");
  }
  if (d.time !== state.data.dims.nt) {
    throw new Error("the LRP accounting has a different month axis");
  }
  // unpack once: the geometry is read on every map redraw
  const g = meta.mascons;
  meta.geom = {
    lon1: Float32Array.from(g.lon_bound1),
    lon2: Float32Array.from(g.lon_bound2),
    lat1: Float32Array.from(g.lat_bound1),
    lat2: Float32Array.from(g.lat_bound2),
    across: g.across_180,
    latMin: Math.min(...g.lat_bound1),
    latMax: Math.max(...g.lat_bound2),
  };
  const bands = meta.latitude_bands;
  meta.bands = {
    latitude: Float64Array.from(bands.latitude),
    index: Int16Array.from(bands.mascon_band_index),
    count: Float64Array.from(bands.mascon_count),
  };
  meta.unlearnable = new Set(meta.unlearnable_cells);
  return meta;
}

// One chunk per density level: a visitor who clicks a cell pays for that
// level once and then moves along the whole latitude row for free.
async function ensureLrpChunk(k) {
  const lrp = state.lrp;
  if (lrp.chunks.has(k) || lrp.pending.has(k) || !lrp.meta) {
    return lrp.pending.get(k);
  }
  const entry = lrp.meta.chunks[k];
  const promise = (async () => {
    const bytes = await fetchWithProgress(
      `${DATA_DIR}${entry.file}?v=${entry.version}`, entry.byte_length, () => {});
    if (bytes.byteLength !== entry.byte_length) {
      throw new Error(
        `LRP chunk ${k} has ${bytes.byteLength} bytes; expected ${entry.byte_length}.`);
    }
    const d = lrp.meta.dimensions;
    const headerLength = d.latitude * 3 * 4;
    const mapLength = d.latitude * d.covariates * d.mascons * 2;
    // typed-array views need their own alignment; copy if the fetch handed
    // back a slice that does not start on a 4-byte boundary
    const buffer = bytes.byteOffset % 4 === 0
      ? bytes.buffer : bytes.slice().buffer;
    const base = bytes.byteOffset % 4 === 0 ? bytes.byteOffset : 0;
    lrp.chunks.set(k, {
      header: new Float32Array(buffer, base, d.latitude * 3),
      maps: new Int16Array(buffer, base + headerLength,
                           d.latitude * d.covariates * d.mascons),
      acct: new Int16Array(buffer, base + headerLength + mapLength,
                           d.latitude * d.terms * d.time),
    });
    lrp.pending.delete(k);
    if (k === state.densityIndex) {
      renderLrp();
    }
  })().catch((error) => {
    lrp.pending.delete(k);
    console.error(error);
    lrp.failedLevels.add(k);
    renderLrp();
  });
  lrp.pending.set(k, promise);
  return promise;
}

// Decode the selected cell out of its chunk: 3 maps and 4 accounting terms.
function lrpCellValues() {
  const lrp = state.lrp;
  const chunk = lrp.chunks.get(state.densityIndex);
  if (!chunk) {
    return null;
  }
  const d = lrp.meta.dimensions;
  const j = state.latitudeIndex;
  const mapScale = chunk.header[j * 3];
  const clim99 = chunk.header[j * 3 + 1];
  const acctScale = chunk.header[j * 3 + 2];

  const maps = [];
  for (let c = 0; c < d.covariates; c += 1) {
    const out = new Float32Array(d.mascons);
    const offset = (j * d.covariates + c) * d.mascons;
    for (let m = 0; m < d.mascons; m += 1) {
      out[m] = chunk.maps[offset + m] * mapScale;
    }
    maps.push(out);
  }
  const terms = [];
  for (let s = 0; s < d.terms; s += 1) {
    const out = new Float32Array(d.time);
    const offset = (j * d.terms + s) * d.time;
    for (let t = 0; t < d.time; t += 1) {
      out[t] = chunk.acct[offset + t] * acctScale;
    }
    terms.push(out);
  }
  return { maps, terms, clim99 };
}

// The three globes in a row with the color bar at the right; on a phone two
// in a row, and the third beside the bar.
function globeLayout(width, f) {
  const head = 1.85 * f;
  const gap = 1.1 * f;
  const bar = 7.2 * f;                     // bar, numbers and title
  const stacked = width < 560;
  const side = stacked ? (width - 3 * gap) / 2
    : Math.min(300, (width - bar - 3 * gap) / 3);
  return { head, gap, bar, stacked, side, height: (stacked ? 2 : 1) * (head + side) + 0.8 * f };
}

// dash-dotted line of the explained latitude, in widths of the line
const TARGET_DASH = [4.5, 1.6, 1.3, 1.6];

function drawLrpMaps(cell) {
  let layout;
  const { ctx, width, f, dpr } = setupPlot(lrpMapsCanvas, (w, size) => {
    layout = globeLayout(w, size);
    return layout.height;
  });
  const theme = pc();
  const meta = state.lrp.meta;
  const { head, gap, stacked } = layout;
  const targetLat = state.data.latitudes[state.latitudeIndex];
  const preset = lrpProjection();
  const spec = meta.projection;
  const scale = relevanceScale(cell.clim99);

  // one raster for all three globes, in the pixels of the screen
  const rasterSize = Math.max(48, Math.round(layout.side * dpr));
  const side = rasterSize / dpr;
  const cache = ensureProjectionCache(preset, rasterSize);
  const raster = document.createElement("canvas");
  raster.width = rasterSize;
  raster.height = rasterSize;
  const rasterCtx = raster.getContext("2d");
  const image = rasterCtx.createImageData(rasterSize, rasterSize);

  const rowWidth = 3 * side + 2 * gap + layout.bar;
  const left = stacked ? gap : Math.max(0.5 * f, (width - rowWidth) / 2);
  const snap = (v) => Math.round(v * dpr) / dpr;
  const place = (c) => (stacked
    ? { x0: snap(left + (c % 2) * (side + gap)), y0: snap(head + Math.floor(c / 2) * (head + side)) }
    : { x0: snap(left + c * (side + gap)), y0: snap(head) });

  for (let c = 0; c < 3; c += 1) {
    const { x0, y0 } = place(c);
    const cx = x0 + side / 2;
    const cy = y0 + side / 2;
    const radius = side / 2;
    const toScreen = (lat, lon) => {
      const p = projectLaea(lat, lon, preset);
      return p === null ? null : [cx + p.x * radius, cy - p.y * radius];
    };

    const values = cell.maps[c];
    const colors = Array.from(values, (v) => classColor(v, scale));
    for (let p = 0, o = 0; p < cache.pixels.length; p += 1, o += 4) {
      const which = cache.pixels[p];
      const rgb = which >= 0 ? colors[which] : which === PX_LAND ? theme.lrpLand : theme.lrpOcean;
      image.data[o] = rgb[0];
      image.data[o + 1] = rgb[1];
      image.data[o + 2] = rgb[2];
      image.data[o + 3] = 255;
    }
    rasterCtx.putImageData(image, 0, 0);

    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, radius - 0.5, 0, 2 * Math.PI);
    ctx.clip();
    ctx.drawImage(raster, x0, y0, side, side);
    const parallel = (lat) => Array.from({ length: 181 }, (_, i) => toScreen(lat, 2 * i - 180));
    ctx.strokeStyle = theme.lrpGrid;
    ctx.lineWidth = Math.max(0.7, 0.05 * f);
    spec.graticule.parallels.forEach((lat) => strokeRuns(ctx, parallel(lat)));
    (preset.meridians || spec.graticule.meridians).forEach((lon) =>
      strokeRuns(ctx, Array.from({ length: 89 }, (_, i) => toScreen(2 * i - 88, lon))));
    // the explained cell's latitude: curved in this projection, so it is
    // projected point by point rather than drawn as a straight rule
    if (currentTheme() === "dark") {       // a light edge, for the dark land
      ctx.strokeStyle = "rgba(255, 255, 255, 0.6)";
      ctx.lineWidth = 0.25 * f;
      strokeRuns(ctx, parallel(targetLat));
    }
    ctx.strokeStyle = PLOT_COLORS.light.ink;   // the input region is pale in both themes
    // on a screen of large pixels a line of one pixel would break into blocks
    // where it lies between two rows
    const rule = Math.max(dpr < 1.5 ? 1.5 : 1, 0.061 * f);
    ctx.lineWidth = rule;
    ctx.setLineDash(TARGET_DASH.map((part) => part * rule));
    strokeRuns(ctx, parallel(targetLat));
    ctx.restore();

    ctx.strokeStyle = theme.ink;
    ctx.lineWidth = 0.103 * f;
    ctx.beginPath();
    ctx.arc(cx, cy, radius - 0.5, 0, 2 * Math.PI);
    ctx.stroke();

    ctx.fillStyle = theme.ink;
    drawLabel(ctx, String.fromCharCode(65 + c), x0, y0 - 0.55 * f, 1.09 * f, "left", "bold");
    drawLabel(ctx, lrpSymbol(c, true), cx, y0 - 0.55 * f, f, "center");
  }

  const unit = relevanceUnit(scale.high);
  const ticks = numberedTicks(0, scale.high, 2 * scale.step, unit.times);
  const last = place(2);
  const barH = 0.86 * side;
  const barX = last.x0 + side + (stacked ? gap + 2.2 * f : 2.0 * f);
  const barY = last.y0 + (side - barH) / 2;
  drawClassBar(ctx, f, barX, barY, barH, scale, ticks, { low: false, high: true });
  ctx.fillStyle = theme.ink;
  const unitTitle = [{ t: "(10" }, { t: unit.power, sup: true }, { t: " Sv per mascon)" }];
  const title = stacked ? ["Mean |relevance|", unitTitle] : [[{ t: "Mean |relevance| " }, ...unitTitle]];
  drawAxisTitle(ctx, title, barX + 4.6 * f, barY + barH / 2, f, side + 1.3 * f);
}

// The inputs' markers, as in the manuscript: a dot, a square and a triangle
function drawMarker(ctx, shape, x, y, size) {
  ctx.beginPath();
  if (shape === 0) {
    ctx.arc(x, y, size / 2, 0, 2 * Math.PI);
  } else if (shape === 1) {
    ctx.rect(x - 0.45 * size, y - 0.45 * size, 0.9 * size, 0.9 * size);
  } else {
    ctx.moveTo(x, y - 0.6 * size);
    ctx.lineTo(x + 0.56 * size, y + 0.42 * size);
    ctx.lineTo(x - 0.56 * size, y + 0.42 * size);
    ctx.closePath();
  }
  ctx.fill();
}

// Legend in one row above a panel, from its left end. A row that would be
// longer than the panel, as on a phone, starts beside the letter and is set
// closer together, and only then smaller.
function drawLegendRow(ctx, f, left, y, entries, width) {
  let x = left;
  let available = width;
  let sample = 1.9;
  let apart = 1.3;
  const length = (px) => entries.reduce((sum, entry) =>
    sum + (sample + 0.4) * px + measureLabel(ctx, entry.label, px), 0) + apart * px * (entries.length - 1);
  if (length(f) > available) {
    x = 1.9 * f;
    available += left - x;
    sample = 1.4;
    apart = 0.8;
  }
  const px = Math.min(f, f * (available / length(f)));
  entries.forEach((entry) => {
    ctx.save();
    ctx.strokeStyle = entry.color;
    ctx.fillStyle = entry.color;
    ctx.lineWidth = entry.width;
    if (entry.dash) {
      ctx.setLineDash(entry.dash);
    }
    ctx.beginPath();
    ctx.moveTo(x, y - 0.33 * px);
    ctx.lineTo(x + sample * px, y - 0.33 * px);
    ctx.stroke();
    if (entry.marker !== undefined) {
      drawMarker(ctx, entry.marker, x + (sample * px) / 2, y - 0.33 * px, 0.42 * f);
    }
    ctx.restore();
    ctx.fillStyle = pc().ink;
    x += (sample + 0.4) * px;
    x += drawLabel(ctx, entry.label, x, y, px) + apart * px;
  });
}

// The two line panels share their frame: axis lines at the left and at the
// bottom, a letter, a legend row, no box and no grid. The left margin has room
// for the title in two lines and for the widest number beside it.
const LINE_PANEL_HEIGHT = (width) => Math.min(330, Math.max(230, 0.5 * width));

function linePanel(canvas, letter, yTitle, yTicks) {
  const { ctx, width, height, f } = setupPlot(canvas, LINE_PANEL_HEIGHT);
  const theme = pc();
  const widest = Math.max(0, ...yTicks.map(({ label }) => measureLabel(ctx, label, f)));
  const x0 = onScreen(Math.max(4.9 * f, 3.15 * f + widest));
  const y0 = onScreen(height - 3.5 * f);
  const top = onScreen(3.1 * f);           // the name of the GRACE gap stands between legend and panel
  ctx.fillStyle = theme.ink;
  drawLabel(ctx, letter, 0.35 * f, 1.35 * f, 1.09 * f, "left", "bold");
  drawAxisTitle(ctx, yTitle, 1.05 * f, (top + y0) / 2, f, y0 - top + 2 * f);
  return { ctx, f, theme, x0, y0, top, w: width - x0 - 0.9 * f, h: y0 - top };
}

function finishLinePanel(panel, { xTicks, xTitle, yTicks, toX, toY }) {
  const { ctx, f, theme, x0, y0, top, w } = panel;
  ctx.strokeStyle = theme.ink;
  ctx.fillStyle = theme.ink;
  const line = hairline();                 // the axes stand just outside the panel
  const axisX = x0 - line / 2;
  const axisY = y0 + line / 2;
  ctx.lineWidth = line;
  crispLine(ctx, axisX, top, axisX, y0 + line);
  crispLine(ctx, x0 - line, axisY, x0 + w, axisY);
  xTicks.forEach(({ value, label }) => {
    crispLine(ctx, toX(value), y0, toX(value), y0 + 0.31 * f);
    if (label) {
      drawLabel(ctx, label, toX(value), y0 + 1.4 * f, f, "center");
    }
  });
  yTicks.forEach(({ value, label }) => {
    crispLine(ctx, x0 - line - 0.31 * f, toY(value), x0 - line, toY(value));
    drawLabel(ctx, label, x0 - 0.55 * f, toY(value) + 0.36 * f, f, "right");
  });
  drawLabel(ctx, xTitle, x0 + w / 2, y0 + 2.85 * f, f, "center");
}

function drawLrpProfile(cell) {
  const meta = state.lrp.meta;
  const bands = meta.bands;
  const nBand = bands.latitude.length;
  // sum within each native latitude band, then divide by its mascon count
  const profiles = cell.maps.map((values) => {
    const sums = new Float64Array(nBand);
    values.forEach((v, m) => { sums[bands.index[m]] += v; });
    return sums.map((sum, b) => sum / bands.count[b]);
  });
  const peak = Math.max(...profiles.map((row) => Math.max(...row))) || 1;
  const yMax = 1.12 * peak;                // above the curves: the name of the explained latitude
  const unit = relevanceUnit(relevanceScale(cell.clim99).high);
  const yTicks = numberedTicks(0, yMax, axisStep(yMax, 6), unit.times);

  const panel = linePanel(lrpProfileCanvas, "D", ["Mean |relevance|",
    [{ t: "(10" }, { t: unit.power, sup: true }, { t: " Sv per mascon)" }]], yTicks);
  const { ctx, f, theme, x0, y0, top, w, h } = panel;
  // as wide as the maps, so that every latitude they offer has its place
  const { latitudes } = state.data;
  const latMin = Math.min(bands.latitude[0], latitudes[0]) - 1;
  const latMax = Math.max(bands.latitude[nBand - 1], latitudes[latitudes.length - 1]) + 1;
  const toX = (lat) => x0 + ((lat - latMin) / (latMax - latMin)) * w;
  const toY = (v) => y0 - (v / yMax) * h;

  // the explained latitude, beneath the curves
  const targetLat = latitudes[state.latitudeIndex];
  ctx.save();
  ctx.strokeStyle = theme.ink;
  const rule = Math.max(1, 0.061 * f);
  ctx.lineWidth = rule;
  ctx.setLineDash(TARGET_DASH.map((part) => part * rule));
  crispLine(ctx, toX(targetLat), top, toX(targetLat), y0);
  ctx.restore();
  const toLeft = targetLat > (latMin + latMax) / 2;
  ctx.fillStyle = theme.ink;
  drawLabel(ctx, formatLatitude(targetLat), toX(targetLat) + (toLeft ? -0.41 : 0.41) * f, top + 1.15 * f, f,
    toLeft ? "right" : "left");

  const size = Math.min(0.42 * f, 0.72 * (w / nBand));
  profiles.forEach((row, c) => {
    const points = Array.from(row, (v, b) => [toX(bands.latitude[b]), toY(v)]);
    ctx.strokeStyle = theme.lrp[c];
    ctx.fillStyle = theme.lrp[c];
    ctx.lineWidth = 0.13 * f;
    ctx.lineJoin = "round";
    strokeRuns(ctx, points);
    points.forEach(([x, y]) => drawMarker(ctx, c, x, y, size));
  });

  const degreeWidth = w / (latMax - latMin);
  const step = [10, 20].find((s) => s * degreeWidth >= 1.25 * measureLabel(ctx, "30°N", f)) || 30;
  finishLinePanel(panel, {
    xTicks: ticksBetween(latMin, latMax, 10).map((lat) => ({
      value: lat, label: Math.abs(lat % step) < 1e-6 ? formatLatitude(lat) : "" })),
    xTitle: "Latitude", yTicks, toX, toY,
  });
  drawLegendRow(ctx, f, x0, 1.35 * f, [0, 1, 2].map((c) => ({
    label: lrpSymbol(c, true), color: theme.lrp[c], width: 0.13 * f, marker: c })), w);
}

function drawLrpAccounting(cell) {
  const d = state.data;
  const nTime = state.lrp.meta.dimensions.time;
  // The attribution is for the DEFAULT combination, so the curve it must
  // account for is the default reconstruction - not whichever product the
  // visitor has selected above. The four terms add up to it exactly (it is
  // demeaned, as they are), while the stored series has steps of 0.005 Sv,
  // which would show as a staircase where the signal is small.
  const target = new Float64Array(nTime);
  for (let t = 0; t < nTime; t += 1) {
    target[t] = cell.terms.reduce((sum, row) => sum + row[t], 0);
  }
  let low = 0;
  let high = 0;
  [...cell.terms, target].forEach((row) => row.forEach((v) => {
    if (Number.isFinite(v)) {
      low = Math.min(low, v);
      high = Math.max(high, v);
    }
  }));
  if (!(high > low)) {
    low = -1;
    high = 1;
  }
  const pad = 0.03 * (high - low);
  low -= pad;
  high += pad;
  const yStep = axisStep(high - low, 6);
  const small = yStep < 0.005;             // counted in 10⁻³ Sv or less
  const unit = small ? relevanceUnit(yStep) : { times: 1 };
  const yTicks = numberedTicks(low, high, yStep, unit.times);

  const panel = linePanel(lrpAccountingCanvas, "E", ["Relevance",
    small ? [{ t: "contribution (10" }, { t: unit.power, sup: true }, { t: " Sv)" }] : "contribution (Sv)"], yTicks);
  const { ctx, f, theme, x0, y0, top, w, h } = panel;
  const years = d.time_years;
  const first = years[0];
  const last = years[nTime - 1];
  const toX = (year) => x0 + ((year - first) / (last - first)) * w;
  const toY = (v) => y0 - ((v - low) / (high - low)) * h;

  if (d.gap_time_range) {
    const [from, to] = d.gap_time_range.map(toX);
    ctx.fillStyle = theme.gap;
    ctx.fillRect(from, top, to - from, h);
    ctx.fillStyle = theme.quiet;           // its name above the panel, where no curve crosses it
    drawLabel(ctx, "GRACE gap", (from + to) / 2, top - 0.35 * f, 0.85 * f, "center");
  }
  ctx.strokeStyle = theme.zero;
  ctx.lineWidth = hairline();
  crispLine(ctx, x0, toY(0), x0 + w, toY(0));
  if (state.timeIndex < nTime - 1) {       // the month chosen on the other tabs
    ctx.save();
    ctx.strokeStyle = theme.cursor;
    ctx.setLineDash([5, 4]);
    crispLine(ctx, toX(years[state.timeIndex]), top, toX(years[state.timeIndex]), y0);
    ctx.restore();
  }

  const drawSeries = (values, color, lineWidth, dash) => {
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = lineWidth * f;
    ctx.lineJoin = "round";
    if (dash) {
      ctx.setLineDash(dash);
    }
    strokeRuns(ctx, Array.from(values, (v, t) => (Number.isFinite(v) ? [toX(years[t]), toY(v)] : null)));
    ctx.restore();
  };
  const dash = [0.35 * f, 0.31 * f];
  cell.terms.slice(0, 3).forEach((row, c) => drawSeries(row, theme.lrp[c], 0.13));
  drawSeries(target, theme.series, 0.18);
  drawSeries(cell.terms[3], theme.lrpResidual, 0.085, dash);

  const yearStep = [2, 4].find((step) => step * (w / (last - first)) >= 3.4 * f) || 8;
  finishLinePanel(panel, {
    xTicks: ticksBetween(first, last, yearStep).map((year) => ({ value: year, label: String(year) })),
    xTitle: "Year", yTicks, toX, toY,
  });
  drawLegendRow(ctx, f, x0, 1.35 * f, [
    { label: "NeuralMOC", color: theme.series, width: 0.18 * f },
    ...[0, 1, 2].map((c) => ({ label: lrpSymbol(c, false), color: theme.lrp[c], width: 0.13 * f })),
    { label: "Residual", color: theme.lrpResidual, width: 0.085 * f, dash },
  ], w);
}

function setLrpStatus(message) {
  if (!controls.lrpStatus) {
    return;
  }

  const hasMessage = Boolean(message);

  // Keep the page height stable while a new density chunk loads. Hiding the
  // tall relevance plots without reserving their space makes the browser
  // clamp the current scroll position and sends the visitor up the page.
  if (hasMessage && controls.lrpBody && !controls.lrpBody.hidden && lrpPanel) {
    const panelHeight = lrpPanel.getBoundingClientRect().height;
    if (panelHeight > 0) {
      lrpPanel.style.minHeight = `${Math.ceil(panelHeight)}px`;
    }
  }

  controls.lrpStatus.textContent = message;
  controls.lrpStatus.hidden = !hasMessage;
  if (controls.lrpBody) {
    controls.lrpBody.hidden = hasMessage;
  }

  if (!hasMessage && lrpPanel) {
    lrpPanel.style.minHeight = "";
  }
}

let lrpDrawnKey = null;

function renderLrp() {
  if (!controls.lrpStatus || !state.data) {
    return;
  }
  const lrp = state.lrp;
  if (controls.lrpSelectedCell) {
    controls.lrpSelectedCell.textContent =
      `${formatLatitude(state.data.latitudes[state.latitudeIndex])}, `
      + `σ₂ = ${formatDensity(state.data.densities[state.densityIndex])}`;
  }
  if (controls.lrpNote) {
    // Input relevance deliberately does not follow the product selection,
    // so say so louder once the visitor has changed it
    controls.lrpNote.classList.toggle("is-emphasised", comboIndex() !== 0);
  }
  // gated on the article, not its canvases: those sit inside a hidden
  // wrapper until the data arrives, so they would never report as visible
  if (!shouldPaint(lrpPanel)) {
    return;
  }
  if (lrp.failed || lrp.failedLevels.has(state.densityIndex)) {
    lrpDrawnKey = null;
    setLrpStatus("The input-relevance data could not be loaded. Reload the page to retry.");
    return;
  }
  if (!lrp.meta) {
    lrpDrawnKey = null;
    setLrpStatus("Loading input relevance…");
    return;
  }
  const cellIndex = state.densityIndex * state.data.dims.nj + state.latitudeIndex;
  if (lrp.meta.unlearnable.has(cellIndex)) {
    lrpDrawnKey = null;
    setLrpStatus("No input explanation is available here: the training simulations had no variability at this location.");
    return;
  }
  const cell = lrpCellValues();
  if (!cell) {
    lrpDrawnKey = null;
    setLrpStatus(`Loading input relevance for ${hovmollerDensityTitle(
      state.data.densities[state.densityIndex])}…`);
    ensureLrpChunk(state.densityIndex);
    return;
  }
  setLrpStatus("");

  // Maps and profile depend only on the cell; the accounting panel also
  // carries the month cursor, so it always redraws. The key has to cover
  // everything setupPlot reads - theme, device pixel ratio and the edges
  // of the box, which can move by part of a pixel - or a zoom, a monitor
  // change or a window resize would leave these two canvases at the old
  // resolution while the accounting panel re-sharpened beside them.
  const edges = (canvas) => {
    const box = canvas.getBoundingClientRect();
    return [box.left, box.right];
  };
  const key = [cellIndex, currentTheme(), window.devicePixelRatio || 1,
               ...edges(lrpMapsCanvas), ...edges(lrpProfileCanvas)].join(":");
  if (key !== lrpDrawnKey) {
    drawLrpMaps(cell);
    drawLrpProfile(cell);
    lrpDrawnKey = key;
  }
  drawLrpAccounting(cell);
}

// the 0.5-degree land mask behind every map, one bit per cell (32 kB)
async function loadLrpLand() {
  const land = state.lrp.meta.land;
  const bytes = await fetchWithProgress(
    `${DATA_DIR}${land.file}?v=${land.version}`, land.byte_length, () => {});
  if (bytes.byteLength !== land.byte_length) {
    throw new Error(
      `Land mask has ${bytes.byteLength} bytes; expected ${land.byte_length}.`);
  }
  const expected = Math.ceil((land.shape[0] * land.shape[1]) / 8);
  if (bytes.byteLength !== expected) {
    throw new Error(
      `Land mask holds ${bytes.byteLength} bytes for a ${land.shape} grid; `
      + `expected ${expected}.`);
  }
  state.lrp.landBits = bytes;
}

async function loadLrp() {
  try {
    state.lrp.meta = await loadLrpMeta();
    await loadLrpLand();
    // renderLrp pulls the density level's 1.4 MB chunk the first time the
    // tab is open, so a visitor who never opens it never pays for it
    renderLrp();
  } catch (error) {
    console.error(error);
    state.lrp.failed = true;
    renderLrp();
  }
}

/* ---------------- paint gating ---------------- */

/* render() repaints every panel, and it runs on each month during
   playback, so a panel on a tab nobody is looking at must not cost time.

   A panel is painted only while its tab is on screen. That is read
   straight from the box - a panel on a hidden tab measures 0 x 0 - so it
   is computed fresh at paint time and depends on no event or observer.
   Gating further, on nearness to the viewport, would save a little more,
   but it needs a scroll signal to know when to repaint what has just been
   revealed, and a missed signal leaves a blank panel. A tab is only a
   screen or two, so it is not worth that risk.                          */

const paintRecords = new Map();          // element -> { visible, dirty }

function registerPaintTarget(element) {
  if (element && !paintRecords.has(element)) {
    paintRecords.set(element, { visible: true, dirty: false });
  }
}

function shouldPaint(element) {
  const record = paintRecords.get(element);
  if (!record) {
    return true;                         // never registered: always paint
  }
  const box = element.getBoundingClientRect();
  record.visible = box.width > 0 || box.height > 0;
  if (!record.visible) {
    record.dirty = true;                 // repaint when its tab comes back
    return false;
  }
  record.dirty = false;
  return true;
}

/* ---------------- section tabs ---------------- */

/* One workspace at a time. Every tab reads the same selection and the same
   loaded data, so switching is a visibility change - no refetch, no reset -
   and a hidden panel costs nothing to keep current because the paint gate
   above skips it. */

const TAB_NAMES = ["reconstruction", "attribution", "evolution", "animation", "method", "about"];
// Panels that live inside a tab, so a link to one can open its tab first.
const TAB_OF_ANCHOR = { about: "about", cite: "about" };

// Below 1024 px the strip scrolls sideways: its right edge fades while more
// tabs lie beyond it, and the open tab is kept in view, also when a link or
// the hero figure opened it.
const tabStrip = document.querySelector(".tab-bar-options");

function markTabOverflow() {
  if (tabStrip) {
    const beyond = tabStrip.scrollWidth - tabStrip.clientWidth - tabStrip.scrollLeft;
    tabStrip.classList.toggle("has-more", beyond > 2);
  }
}

function revealTab(button) {
  if (tabStrip && button && tabStrip.scrollWidth > tabStrip.clientWidth) {
    const strip = tabStrip.getBoundingClientRect();
    const box = button.getBoundingClientRect();
    tabStrip.scrollLeft += (box.left + box.width / 2) - (strip.left + strip.width / 2);
  }
  markTabOverflow();
}

function setTab(name, options) {
  const target = TAB_NAMES.includes(name) ? name : "reconstruction";
  state.tab = target;
  hidePlotHint();
  TAB_NAMES.forEach((tab) => {
    const panel = document.getElementById(`tab-${tab}`);
    const button = document.getElementById(`tab-btn-${tab}`);
    if (panel) {
      panel.hidden = tab !== target;
    }
    if (button) {
      button.classList.toggle("is-active", tab === target);
      button.setAttribute("aria-selected", tab === target ? "true" : "false");
      button.tabIndex = tab === target ? 0 : -1;
    }
  });
  revealTab(document.getElementById(`tab-btn-${target}`));
  if (controls.productPanel) {
    controls.productPanel.hidden = target === "attribution" || target === "method" || target === "about";
  }
  if (controls.cellPicker) {
    controls.cellPicker.hidden = target === "method" || target === "about";
  }
  if (controls.controlRow) {
    controls.controlRow.hidden = target === "method" || target === "about";
  }
  // the newly shown panels have just gained a box, and shouldPaint reads
  // that at paint time, so this render draws them
  if (state.data) {
    render();
  }
  if (options && options.scrollToTop) {
    const dashboard = document.querySelector(".dashboard-layout");
    if (dashboard) {
      dashboard.scrollIntoView({ behavior: preferredScrollBehavior(), block: "start" });
    }
  }
}

function bindTabs() {
  const bar = document.getElementById("tab-bar");
  if (!bar) {
    return;
  }
  if (tabStrip) {
    tabStrip.addEventListener("scroll", markTabOverflow, { passive: true });
    window.addEventListener("resize", markTabOverflow);
  }
  bar.addEventListener("click", (event) => {
    const button = event.target.closest("[data-tab]");
    if (button) {
      setTab(button.dataset.tab, { scrollToTop: true });
      scheduleUrlUpdate();
    }
  });
  bar.addEventListener("keydown", (event) => {
    const current = event.target.closest('[role="tab"]');
    if (!current || !bar.contains(current)) {
      return;
    }
    const tabs = Array.from(bar.querySelectorAll('[role="tab"]'));
    const currentIndex = tabs.indexOf(current);
    let nextIndex = null;
    if (event.key === "ArrowRight") {
      nextIndex = (currentIndex + 1) % tabs.length;
    } else if (event.key === "ArrowLeft") {
      nextIndex = (currentIndex - 1 + tabs.length) % tabs.length;
    } else if (event.key === "Home") {
      nextIndex = 0;
    } else if (event.key === "End") {
      nextIndex = tabs.length - 1;
    }
    if (nextIndex === null) {
      return;
    }
    event.preventDefault();
    const next = tabs[nextIndex];
    setTab(next.dataset.tab);
    next.focus();
    scheduleUrlUpdate();
  });
  // an in-page link to something inside a tab has to open that tab first
  document.querySelectorAll('a[href^="#"]').forEach((link) => {
    const anchor = link.getAttribute("href").slice(1);
    const tab = TAB_OF_ANCHOR[anchor];
    if (!tab) {
      return;
    }
    link.addEventListener("click", (event) => {
      event.preventDefault();
      setTab(tab);
      scheduleUrlUpdate();
      const target = document.getElementById(anchor);
      if (target) {
        target.focus({ preventScroll: true });
        target.scrollIntoView({ behavior: preferredScrollBehavior(), block: "start" });
      }
    });
  });
}

/* ---------------- render ---------------- */

function render() {
  const d = state.data;
  updateTrendBudgetNotice();
  // Root-mean-square of the default reconstruction's monthly sigma over the
  // whole record - the same summary as in fig. S12. A single month
  // would silently follow the Animation tab's slider, a control this card's
  // reader cannot see from the Reconstruction tab.
  let sumSq = 0;
  let nFinite = 0;
  for (let t = 0; t < d.dims.nt; t += 1) {
    const s = stdAt(t, state.densityIndex, state.latitudeIndex);
    if (Number.isFinite(s)) {
      sumSq += s * s;
      nFinite += 1;
    }
  }
  const selectedStd = nFinite ? Math.sqrt(sumSq / nFinite) : NaN;
  const meanState = meanStateYZ();
  const baseValue = meanState[state.densityIndex][state.latitudeIndex];
  const diff = diffActive();
  const anomClim = diff ? Math.max(1, Math.round(state.climAnom / 2)) : state.climAnom;
  const diffSuffix = diff ? ", selected − default" : "";
  const cellDescription = selectedCellDescription();

  syncCellControls();
  document.querySelectorAll("[data-colors]").forEach((el) => {
    el.hidden = (el.dataset.colors === "difference") !== diff;
  });
  controls.timeLabel.textContent = monthName(d.time_labels[state.timeIndex]);
  controls.timeSlider.setAttribute("aria-valuetext", monthName(d.time_labels[state.timeIndex]));
  controls.climLabel.textContent = diff
    ? `±${anomClim} Sv (difference)` : `±${state.climAnom} Sv`;
  controls.climSlider.setAttribute("aria-valuetext", controls.climLabel.textContent);
  controls.selectedLatitude.textContent = formatLatitude(d.latitudes[state.latitudeIndex]);
  controls.selectedDensity.textContent = `σ₂ = ${formatDensity(d.densities[state.densityIndex])} kg m⁻³`;
  if (controls.selectedBaseline) {
    controls.selectedBaseline.textContent = Number.isFinite(baseValue)
      ? `${formatSigned(baseValue, 2)} Sv` : "no data";
  }
  // Reported at BAND_N_SIGMA so this card is the typical half-width of the
  // band drawn above it, not a different multiple of the same sigma.
  controls.selectedStd.textContent = Number.isFinite(selectedStd)
    ? `${(selectedStd * BAND_N_SIGMA).toFixed(2)} Sv` : "no data";

  snapshotCanvas.setAttribute("aria-label",
    `Monthly reconstruction for ${monthName(d.time_labels[state.timeIndex])}; selected location ${cellDescription}.`);
  sectionCanvas.setAttribute("aria-label",
    `Reference circulation; selected location ${cellDescription}.`);
  hovmollerCanvas.setAttribute("aria-label",
    `Latitude–time reconstruction at density σ₂ ${formatDensity(d.densities[state.densityIndex])}; selected latitude ${formatLatitude(d.latitudes[state.latitudeIndex])}.`);
  trendCanvas.setAttribute("aria-label",
    `Trend map; selected location ${cellDescription}. Use the Selected location controls to choose a point without a pointer.`);
  timeseriesSvg.setAttribute("aria-label",
    `${Number.isFinite(selectedStd) ? "Reconstruction over time" : "No data"} at ${cellDescription}.`);
  lrpTrendCanvas.setAttribute("aria-label",
    `Trend map for choosing the location to explain; selected location ${cellDescription}.`);
  lrpMeanCanvas.setAttribute("aria-label",
    `Reference circulation for choosing the location to explain; selected location ${cellDescription}.`);

  // the card of each map names it; on the Input relevance tab two maps share
  // a card, so there each carries its own title
  if (shouldPaint(snapshotCanvas)) {
    registerHover(snapshotCanvas, drawSnapshotMap(snapshotCanvas, anomClim,
      `${monthName(d.time_labels[state.timeIndex])}${diffSuffix}`), "snapshot");
  }
  if (shouldPaint(sectionCanvas)) {
    registerHover(sectionCanvas, drawMeanMap(sectionCanvas), "mean");
  }
  if (shouldPaint(hovmollerCanvas)) {
    registerHover(hovmollerCanvas, drawEvolutionMap(hovmollerCanvas, anomClim,
      [...densityParts(d.densities[state.densityIndex]), { t: diffSuffix }]), "hovmoller");
  }
  if (shouldPaint(trendCanvas)) {
    registerHover(trendCanvas, drawTrendMap(trendCanvas), "trend");
  }
  if (shouldPaint(timeseriesSvg)) {
    drawTimeSeries();
  }
  // The Input relevance tab carries its own copies of two maps so the
  // explained cell can be moved without leaving the tab. Same fields, same
  // click handling; the paint gate keeps them idle while that tab is shut.
  if (shouldPaint(lrpTrendCanvas)) {
    registerHover(lrpTrendCanvas, drawTrendMap(lrpTrendCanvas, "Trend, 2003–2024"), "trend");
  }
  if (shouldPaint(lrpMeanCanvas)) {
    registerHover(lrpMeanCanvas, drawMeanMap(lrpMeanCanvas, "Reference circulation, 2004–2009 mean"), "mean");
  }

  updateTrendReading();
  updatePresetHighlight();
  renderLrp();
  scheduleUrlUpdate();
  if (!controls.tooltip.hidden) {
    showHoverText();
  }
}

// light up the preset button matching the current cell (if any)
function updatePresetHighlight() {
  if (!controls.presetRow) {
    return;
  }
  controls.presetRow.querySelectorAll(".preset-option").forEach((button) => {
    const preset = PRESETS[button.dataset.preset];
    if (!preset) {
      return;
    }
    const { latIdx, densityIdx } = preset();
    const active = latIdx === state.latitudeIndex && densityIdx === state.densityIndex;
    button.classList.toggle("is-active", active);
    if (active) {
      button.setAttribute("aria-current", "location");
    } else {
      button.removeAttribute("aria-current");
    }
  });
}

/* ---------------- interactions ---------------- */

function updateSelectionFromDualBasin(geom, x, y) {
  const hit = locateDualBasin(geom, x, y);
  if (!hit) {
    return false;
  }
  state.latitudeIndex = hit.latIdx;
  state.densityIndex = hit.rowIdx;
  return true;
}

function bindCanvasInteractions() {
  [snapshotCanvas, sectionCanvas, trendCanvas,
   lrpTrendCanvas, lrpMeanCanvas].forEach((canvas) => {
    canvas.addEventListener("click", (event) => {
      const entry = hoverRegistry.get(canvas);
      if (!entry) {
        return;
      }
      const { x, y } = getCanvasPointer(canvas, event);
      if (updateSelectionFromDualBasin(entry.geom, x, y)) {
        render();
        announceSelection();
        showSeriesUpdate();
      }
    });
    bindHover(canvas);
  });

  hovmollerCanvas.addEventListener("click", (event) => {
    const entry = hoverRegistry.get(hovmollerCanvas);
    if (!entry) {
      return;
    }
    const { x, y } = getCanvasPointer(hovmollerCanvas, event);
    const hit = locateDualBasin(entry.geom, x, y);
    if (!hit) {
      return;
    }
    state.latitudeIndex = hit.latIdx;
    state.timeIndex = entry.geom.ny - 1 - hit.rowIdx;
    controls.timeSlider.value = String(state.timeIndex);
    render();
    announceSelection();
  });
  bindHover(hovmollerCanvas);
  // a finger that scrolls on sends no "mouseleave"
  ["scroll", "resize"].forEach((name) => window.addEventListener(name, () => {
    controls.tooltip.hidden = true;
  }, { passive: true }));
}

function nearestLatIndex(target) {
  const lats = state.data.latitudes;
  let best = 0;
  let bestDiff = Number.POSITIVE_INFINITY;
  lats.forEach((value, idx) => {
    const diff = Math.abs(value - target);
    if (diff < bestDiff) {
      bestDiff = diff;
      best = idx;
    }
  });
  return best;
}

function nearestDensityIndex(target) {
  const dens = state.data.densities;
  let best = 0;
  let bestDiff = Number.POSITIVE_INFINITY;
  dens.forEach((value, idx) => {
    const diff = Math.abs(value - target);
    if (diff < bestDiff) {
      bestDiff = diff;
      best = idx;
    }
  });
  return best;
}

// Level of the abyssal cell in the Atlantic: one fixed level, as in Fig. 5E
const ABYSSAL_AMOC_DENSITY = 36.9375;

function coreCell(latitude, cell) {
  const latIdx = nearestLatIndex(latitude);
  return { latIdx, densityIdx: cellCores()[cell][latIdx] };
}

// The locations offered are series of the manuscript, at the same latitudes
// and levels: RAPID's (Fig. 4), the four of Fig. 5, and three of fig. S5.
// All but the last lie on the dashed core lines of the maps.
const PRESETS = {
  rapid: () => coreCell(26.5, "mid"),
  amoc40: () => coreCell(40.5, "mid"),
  amoceq: () => coreCell(0.5, "mid"),
  amoc16s: () => coreCell(-16.5, "mid"),
  amoc30s: () => coreCell(-30.5, "mid"),
  somid: () => coreCell(-45.5, "mid"),
  abyssal: () => coreCell(-60.5, "abyssal"),
  amocabyss: () => ({ latIdx: nearestLatIndex(26.5), densityIdx: nearestDensityIndex(ABYSSAL_AMOC_DENSITY) }),
};

function applyComboIndex(combo) {
  // Mixed radix, not a bit field: index = obp*4 + ssh*2 + wind.
  state.combo = comboParts(combo);
  if (controls.productNote && !state.comboLoadPromise) {
    controls.productNote.hidden = true;        // "could not load ..." no longer concerns the choice
  }
  syncProductControls();
  updateDiffAvailability();
}

function syncProductControls() {
  if (!state.data || !controls.productBar) {
    return;
  }
  const requested = requestedComboIndex();
  const selected = comboParts(requested);
  const applied = comboParts(comboIndex());
  const loading = !state.combosReady && Boolean(state.comboLoadPromise);
  const pending = !state.combosReady && state.pendingCombo !== null;
  controls.productBar.querySelectorAll(".product-option").forEach((item) => {
    const axis = item.dataset.axis;
    const option = Number(item.dataset.option);
    const active = option === selected[axis];
    item.disabled = false;
    item.classList.toggle("is-active", active);
    item.classList.toggle("is-loading", loading && active && option !== applied[axis]);
    item.setAttribute("aria-pressed", active ? "true" : "false");
  });
  controls.productBar.setAttribute("aria-busy", loading ? "true" : "false");
  const suffix = pending ? (loading ? " (loading…)" : " (not loaded)") : "";
  controls.productComboLabel.textContent = comboLabel(requested) + suffix;
}

function syncSigControl() {
  if (!controls.sigControl) {
    return;
  }
  controls.sigControl.querySelectorAll(".sig-option").forEach((button) => {
    const active = (button.dataset.sig === "point") === (state.sigBasis === "point");
    button.classList.toggle("is-active", active);
    button.setAttribute("aria-pressed", active ? "true" : "false");
  });
}

function updateDiffAvailability() {
  if (!controls.diffToggle) {
    return;
  }
  const pendingNonDefault = state.pendingCombo !== null && state.pendingCombo !== 0;
  controls.diffToggle.disabled = comboIndex() === 0 && !pendingNonDefault;
}

function requestComboIndex(combo) {
  if (combo === 0 || state.combosReady) {
    state.pendingCombo = null;
    applyComboIndex(combo);
    render();
    announceViewer(`Input datasets selected: ${comboLabel(combo)}.`);
    return;
  }
  state.pendingCombo = combo;
  syncProductControls();
  updateDiffAvailability();
  scheduleUrlUpdate();
  announceViewer(`Loading the reconstruction from ${comboLabel(combo)}.`);
  void ensureCombosLoaded();
}

function bindControls() {
  controls.timeSlider.addEventListener("input", (event) => {
    state.timeIndex = Number(event.target.value);
    render();
  });

  controls.densitySelect.addEventListener("change", (event) => {
    state.densityIndex = Number(event.target.value);
    render();
    announceSelection();
  });

  controls.latitudeSelect.addEventListener("change", (event) => {
    state.latitudeIndex = Number(event.target.value);
    render();
    announceSelection();
    showSeriesUpdate();
  });

  controls.cellDensitySelect.addEventListener("change", (event) => {
    state.densityIndex = Number(event.target.value);
    render();
    announceSelection();
    showSeriesUpdate();
  });

  controls.climSlider.addEventListener("input", (event) => {
    state.climAnom = Number(event.target.value);
    render();
  });

  controls.playButton.addEventListener("click", () => {
    state.playing = !state.playing;
    restartPlayback();
  });

  controls.speedControl.addEventListener("click", (event) => {
    const button = event.target.closest(".speed-option");
    if (!button) {
      return;
    }
    state.playbackSpeed = button.dataset.speed || "normal";
    controls.speedControl.querySelectorAll(".speed-option").forEach((item) => {
      const active = item === button;
      item.classList.toggle("is-active", active);
      item.setAttribute("aria-pressed", active ? "true" : "false");
    });
    if (state.playing) {
      restartPlayback();
    }
  });

  controls.productBar.addEventListener("click", (event) => {
    const button = event.target.closest(".product-option");
    if (!button || !state.data) {
      return;
    }
    const axis = button.dataset.axis;
    const next = {
      ...comboParts(requestedComboIndex()),
      [axis]: Number(button.dataset.option),
    };
    requestComboIndex(next.obp * 4 + next.ssh * 2 + next.wind);
  });

  if (controls.diffToggle) {
    controls.diffToggle.addEventListener("change", (event) => {
      state.diff = event.target.checked;
      render();
      announceViewer(event.target.checked
        ? "Difference from the default combination enabled."
        : "Difference from the default combination disabled.");
    });
  }

  if (controls.sigControl) {
    controls.sigControl.addEventListener("click", (event) => {
      const button = event.target.closest(".sig-option");
      if (!button || !state.data) {
        return;
      }
      state.sigBasis = button.dataset.sig === "point" ? "point" : "fdr";
      syncSigControl();
      render();
      announceViewer(state.sigBasis === "point"
        ? "Pointwise significance test selected."
        : "Pointwise test with false discovery rate control selected.");
    });
  }

  if (controls.shareView) {
    controls.shareView.addEventListener("click", async () => {
      const hash = buildHash();
      history.replaceState(null, "",
        hash ? `#${hash}` : window.location.pathname + window.location.search);
      // the words sit beside an icon; on phones only the icon shows, and the
      // answer appears above it for a moment (styles.css, .is-flash)
      const label = controls.shareViewLabel || controls.shareView;
      const original = "Copy link";
      let message = "Link copied!";
      try {
        await navigator.clipboard.writeText(window.location.href);
      } catch (error) {
        message = "Copy failed";
      }
      label.textContent = message;
      controls.shareView.classList.add("is-flash");
      announceViewer(message === "Copy failed" ? "The link could not be copied." : "Link to this view copied.");
      window.setTimeout(() => {
        label.textContent = original;
        controls.shareView.classList.remove("is-flash");
      }, 1600);
    });
  }

  // phones: the dataset choice is folded into one line that opens it
  if (controls.productFold && controls.productPanel) {
    controls.productFold.addEventListener("click", () => {
      const open = !controls.productPanel.classList.contains("is-open");
      controls.productPanel.classList.toggle("is-open", open);
      controls.productFold.setAttribute("aria-expanded", open ? "true" : "false");
    });
  }

  // a headline trend under the introduction: go to its location and its plot
  if (controls.findings) {
    controls.findings.addEventListener("click", (event) => {
      const button = event.target.closest(".finding");
      if (!button || !state.data) {
        return;
      }
      const preset = PRESETS[button.dataset.preset];
      if (!preset) {
        return;
      }
      const { latIdx, densityIdx } = preset();
      state.latitudeIndex = latIdx;
      state.densityIndex = densityIdx;
      if (state.tab === "reconstruction") {
        render();
      } else {
        setTab("reconstruction");   // renders
      }
      scheduleUrlUpdate();
      announceSelection();
      hidePlotHint();
      const panel = document.getElementById("timeseries-panel");
      panel.focus({ preventScroll: true });
      panel.scrollIntoView({ behavior: preferredScrollBehavior(), block: "start" });
      flashSeriesPanel();
    });
  }

  if (controls.themeToggle) {
    controls.themeToggle.addEventListener("click", () => {
      applyTheme(currentTheme() === "dark" ? "light" : "dark", true);
    });
  }

  // the animation in the hero opens the tab that shows it at full size,
  // without the hash change that would reset the view; a modified click
  // still opens #v=method in a new browser tab
  const heroFigure = document.getElementById("hero-figure");
  if (heroFigure) {
    heroFigure.addEventListener("click", (event) => {
      if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
        return;
      }
      event.preventDefault();
      setTab("method", { scrollToTop: true });
      scheduleUrlUpdate();
    });
  }

  controls.presetRow.addEventListener("click", (event) => {
    const button = event.target.closest(".preset-option");
    if (!button || !state.data) {
      return;
    }
    const preset = PRESETS[button.dataset.preset];
    if (!preset) {
      return;
    }
    const { latIdx, densityIdx } = preset();
    state.latitudeIndex = latIdx;
    state.densityIndex = densityIdx;
    render();
    announceSelection();
  });

  if (controls.copyBibtex) {
    controls.copyBibtex.addEventListener("click", async () => {
      const text = document.getElementById("bibtex-source").textContent;
      try {
        await navigator.clipboard.writeText(text);
        controls.copyBibtex.textContent = "Copied!";
      } catch (error) {
        controls.copyBibtex.textContent = "Copy failed";
      }
      window.setTimeout(() => {
        controls.copyBibtex.textContent = "Copy BibTeX";
      }, 1600);
    });
  }

  let resizeTimer = null;
  window.addEventListener("resize", () => {
    if (!state.data) {
      return;
    }
    window.clearTimeout(resizeTimer);
    resizeTimer = window.setTimeout(render, 120);
  });
}

/* ---------------- loading ---------------- */

function setLoadingProgress(fraction, message) {
  controls.loadingBarFill.style.width = `${Math.round(fraction * 100)}%`;
  if (message) {
    controls.loadingStatus.textContent = message;
  }
}

async function fetchWithProgress(url, expectedBytes, onProgress) {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`HTTP ${response.status} while fetching ${url}`);
  }
  // Content-Length can be the *compressed* transfer size when the CDN
  // gzips the response, while the stream yields decompressed bytes - so
  // size the buffer from the metadata's decoded byte count and use the
  // header only as a fallback.
  const total = expectedBytes || Number(response.headers.get("Content-Length")) || 0;
  if (!response.body || !total) {
    return new Uint8Array(await response.arrayBuffer());
  }
  const reader = response.body.getReader();
  let buffer = new Uint8Array(total);
  let received = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) {
      break;
    }
    if (received + value.length > buffer.length) {
      const grown = new Uint8Array(Math.max(buffer.length * 2, received + value.length));
      grown.set(buffer.subarray(0, received));
      buffer = grown;
    }
    buffer.set(value, received);
    received += value.length;
    onProgress(Math.min(1, received / total));
  }
  return buffer.subarray(0, received);
}

function decodeCounts(counts, offset, target, targetOffset, n, scale, nanCount) {
  for (let i = 0; i < n; i += 1) {
    const c = counts[offset + i];
    target[targetOffset + i] = c === nanCount ? NaN : c * scale;
  }
}

async function loadData() {
  setLoadingProgress(0.03, "Preparing the maps…");
  const metaResponse = await fetch(META_PATH);
  if (!metaResponse.ok) {
    throw new Error(`HTTP ${metaResponse.status} while fetching metadata`);
  }
  const meta = await metaResponse.json();
  const [nt, nk, nj] = meta.series_core.shape;
  const nCombos = meta.dimensions.combos;
  const { scale_sv: scale, nan_count: nanCount } = meta.series_encoding;
  const nCell = nt * nk * nj;

  // The core file (default combination + envelope) is enough to render;
  // the seven alternatives are downloaded only after one is selected.
  setLoadingProgress(0.06, "Downloading the reconstruction…");
  const bytes = await fetchWithProgress(
    `${DATA_DIR}${meta.series_core.file}?v=${meta.series_core.version}`,
    meta.series_core.byte_length,
    (fraction) => setLoadingProgress(0.06 + 0.86 * fraction, "Downloading the reconstruction…"),
  );
  if (bytes.byteLength !== meta.series_core.byte_length) {
    throw new Error(`Core file has ${bytes.byteLength} bytes; expected ${meta.series_core.byte_length}.`);
  }

  setLoadingProgress(0.95, "Drawing the plots…");
  const counts = new Int16Array(bytes.buffer, bytes.byteOffset, bytes.byteLength / 2);
  const pred = new Float32Array(nCombos * nCell).fill(NaN);
  const std = new Float32Array(nCell);
  decodeCounts(counts, 0, pred, 0, nCell, scale, nanCount);
  decodeCounts(counts, nCell, std, 0, nCell, scale, nanCount);

  meta.dims = { nCombos, nt, nk, nj };
  meta.pred = pred;
  meta.std = std;
  return meta;
}

// Per-combination trend statistics load with the alternative cubes so an
// ordinary visit pays only for the default reconstruction.
async function loadTrendCombos(onProgress = () => {}) {
  const d = state.data;
  const info = d.trend_combos;
  if (!info) {
    onProgress(1);
    return;                       // data predates stage 18; default stands in
  }
  const bytes = await fetchWithProgress(
    `${DATA_DIR}${info.file}?v=${info.version}`, info.byte_length, onProgress);
  if (bytes.byteLength !== info.byte_length) {
    throw new Error(`Trend file has ${bytes.byteLength} bytes; expected ${info.byte_length}.`);
  }
  const [nCombos, nk, nj] = info.shape;
  const n = nCombos * nk * nj;
  const base = bytes.byteOffset;
  d.trendPack = {
    slope: new Float32Array(bytes.buffer, base, n),
    half: new Float32Array(bytes.buffer, base + n * 4, n),
    sig: new Uint8Array(bytes.buffer, base + n * 8, n),
    sigFdr: new Uint8Array(bytes.buffer, base + n * 8 + n, n),
  };
  trendFieldMemo = null;
  onProgress(1);
}

async function loadCombosData(onProgress = () => {}) {
  const d = state.data;
  const info = d.series_combos;
  const trendBytes = d.trend_combos ? d.trend_combos.byte_length : 0;
  const totalBytes = trendBytes + info.byte_length;
  const trendShare = totalBytes ? trendBytes / totalBytes : 0;

  await loadTrendCombos((fraction) => onProgress(trendShare * fraction));
  const bytes = await fetchWithProgress(
    `${DATA_DIR}${info.file}?v=${info.version}`,
    info.byte_length,
    (fraction) => onProgress(trendShare + (1 - trendShare) * fraction),
  );
  if (bytes.byteLength !== info.byte_length) {
    throw new Error(`Combos file has ${bytes.byteLength} bytes; expected ${info.byte_length}.`);
  }
  const counts = new Int16Array(bytes.buffer, bytes.byteOffset, bytes.byteLength / 2);
  const { nt, nk, nj } = d.dims;
  const nCell = nt * nk * nj;
  const { scale_sv: scale, nan_count: nanCount } = d.series_encoding;
  decodeCounts(counts, 0, d.pred, nCell, counts.length, scale, nanCount);
  onProgress(1);
}

function updateComboLoadProgress(fraction) {
  if (!controls.productNote) {
    return;
  }
  const percent = Math.min(100, Math.floor(Math.max(0, fraction) * 4) * 25);
  if (controls.productNote.dataset.progress === String(percent)) {
    return;
  }
  controls.productNote.dataset.progress = String(percent);
  controls.productNote.textContent =
    `Loading the reconstructions from the other datasets… ${percent}%`;
  controls.productNote.hidden = false;
}

function ensureCombosLoaded() {
  if (state.combosReady) {
    return Promise.resolve(true);
  }
  if (state.comboLoadPromise) {
    return state.comboLoadPromise;
  }

  const task = loadCombosData(updateComboLoadProgress)
    .then(() => {
      state.combosReady = true;
      if (controls.productNote) {
        controls.productNote.textContent =
          "All input combinations are ready.";
        controls.productNote.hidden = true;
        delete controls.productNote.dataset.progress;
      }
      const requested = state.pendingCombo;
      if (requested !== null) {
        state.pendingCombo = null;
        applyComboIndex(requested);
      }
      updateDiffAvailability();
      render();          // fixed y-limits now span all eight combinations
      announceViewer("The reconstructions from the other datasets are loaded.");
      return true;
    })
    .catch((error) => {
      console.error(error);
      if (controls.productNote) {
        controls.productNote.textContent = state.pendingCombo !== null
          ? "Could not load the reconstructions from the other datasets. Select the highlighted dataset again to retry."
          : "Could not load the reconstructions from the other datasets. Select one of them to retry.";
        controls.productNote.hidden = false;
        delete controls.productNote.dataset.progress;
      }
      return false;
    })
    .finally(() => {
      if (state.comboLoadPromise === task) {
        state.comboLoadPromise = null;
      }
      syncProductControls();
    });

  state.comboLoadPromise = task;
  updateComboLoadProgress(0);
  syncProductControls();
  return task;
}

async function init() {
  applyTheme(currentTheme(), false);
  state.data = await loadData();
  const rapid = PRESETS.rapid();
  DEFAULT_VIEW = {
    j: rapid.latIdx,
    k: rapid.densityIdx,
    t: state.data.time_labels.length - 1,
  };
  state.timeIndex = DEFAULT_VIEW.t;
  state.latitudeIndex = DEFAULT_VIEW.j;
  state.densityIndex = DEFAULT_VIEW.k;
  applyHashState();

  controls.timeSlider.max = String(state.data.time_labels.length - 1);
  controls.timeSlider.value = String(state.timeIndex);
  controls.climSlider.value = String(state.climAnom);
  if (controls.diffToggle) {
    controls.diffToggle.checked = state.diff;
  }

  state.data.densities.forEach((density, idx) => {
    [controls.densitySelect, controls.cellDensitySelect].forEach((select) => {
      const option = document.createElement("option");
      option.value = String(idx);
      option.textContent = hovmollerDensityTitle(density);
      select.appendChild(option);
    });
  });
  state.data.latitudes.forEach((latitude, idx) => {
    const option = document.createElement("option");
    option.value = String(idx);
    option.textContent = formatLatitude(latitude);
    controls.latitudeSelect.appendChild(option);
  });
  syncCellControls();

  state.data.products.axes.forEach((axis) => {
    const group = document.createElement("div");
    group.className = "product-group";
    const caption = document.createElement("span");
    caption.className = "product-caption";
    caption.textContent = axis.name;
    group.appendChild(caption);
    const buttons = document.createElement("div");
    buttons.className = "product-buttons";
    buttons.setAttribute("role", "group");
    buttons.setAttribute("aria-label", axis.name);
    axis.options.forEach((label, optionIdx) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "product-option" + (optionIdx === 0 ? " is-active" : "");
      button.dataset.axis = axis.key;
      button.dataset.option = String(optionIdx);
      button.textContent = label;
      button.setAttribute("aria-pressed", optionIdx === 0 ? "true" : "false");
      buttons.appendChild(button);
    });
    group.appendChild(buttons);
    controls.productBar.appendChild(group);
  });
  controls.productComboLabel.textContent = comboLabel();
  syncProductControls();
  updateDiffAvailability();
  syncSigControl();
  renderFindings();

  bindControls();
  bindCanvasInteractions();
  bindPlotHint();
  bindTabs();
  [trendCanvas, timeseriesSvg, sectionCanvas, lrpPanel, hovmollerCanvas,
   snapshotCanvas, lrpTrendCanvas, lrpMeanCanvas].forEach(registerPaintTarget);
  setTab(state.tab);                    // renders, and reveals the right tab
  // the first render can measure the SVG box before the flex/grid layout
  // has settled; one more pass on the next frame locks the aspect in
  window.requestAnimationFrame(() => {
    if (state.data) {
      drawTimeSeries();
    }
  });

  setLoadingProgress(1, "Done");
  controls.loadingOverlay.classList.add("is-hidden");
  window.setTimeout(() => {
    controls.loadingOverlay.remove();
  }, 450);

  if (state.pendingCombo !== null) {
    void ensureCombosLoaded();
  }
  loadLrp();
}

init().catch((error) => {
  controls.loadingStatus.textContent = `Failed to load: ${error.message}`;
  controls.loadingBarFill.style.background = "#c0533f";
  console.error(error);
});
