param(
    [switch]$RefreshData
)

$ErrorActionPreference = "Stop"

$viewerDir = Split-Path -Parent $MyInvocation.MyCommand.Path

if ($RefreshData) {
    Write-Host "Refreshing viewer data from the pipeline paths configured in prepare_viewer_data.py..."
    Push-Location $viewerDir
    try {
        foreach ($script in "prepare_viewer_data.py", "make_og_image.py") {
            py -3 ".\$script"
            if ($LASTEXITCODE) {
                throw "$script stopped with an error; the viewer was not started."
            }
        }
    }
    finally {
        Pop-Location
    }
}

$required = @(
    "data\neurmoc_meta.json",
    "data\neurmoc_core.bin",
    "data\neurmoc_combos.bin",
    "data\neurmoc_trends.bin",
    "data\neurmoc_lrp.json",
    "data\lrp",
    "data\NeurMOC_data.mat",
    "data\NeurMOC_data.nc"
)
$missing = @($required | Where-Object {
    -not (Test-Path -LiteralPath (Join-Path $viewerDir $_))
})
if ($missing.Count -gt 0) {
    throw "Viewer data are incomplete ($($missing -join ', ')). Run prepare_viewer_data.py (relevance files: prepare_lrp_data.py), or relaunch with -RefreshData."
}

Write-Host "Starting NeuralMOC viewer at http://localhost:8000"
Write-Host "Press Ctrl+C to stop the server."
Push-Location $viewerDir
try {
    py -3 -m http.server 8000
}
finally {
    Pop-Location
}
