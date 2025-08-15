param(
    [string]$Version = "1.0.0",
    [switch]$Clean
)

# Build script for GP Export Extraction
# Usage examples:
#   powershell -ExecutionPolicy Bypass -File .\build.ps1
#   powershell -ExecutionPolicy Bypass -File .\build.ps1 -Version 1.0.0 -Clean

$ErrorActionPreference = 'Stop'

function Write-Section($msg) {
    Write-Host "`n=== $msg ===" -ForegroundColor Cyan
}

# Resolve important paths
$RepoRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $RepoRoot
$SpecFile = Join-Path $RepoRoot 'GP Export Extraction.spec'
$DistDir  = Join-Path $RepoRoot 'dist'
$BuildDir = Join-Path $RepoRoot 'build'
$ReleaseDir = Join-Path $RepoRoot 'release'

if (!(Test-Path $SpecFile)) {
    throw "Spec file not found: $SpecFile"
}

Write-Section "Preparing directories"
if ($Clean) {
    if (Test-Path $DistDir) { Remove-Item -Recurse -Force $DistDir }
    if (Test-Path $BuildDir) { Remove-Item -Recurse -Force $BuildDir }
}
if (!(Test-Path $ReleaseDir)) { New-Item -ItemType Directory -Path $ReleaseDir | Out-Null }

Write-Section "Locating PyInstaller"
$pyinstallerCmd = Get-Command pyinstaller -ErrorAction SilentlyContinue
if ($null -eq $pyinstallerCmd) {
    Write-Host "'pyinstaller' not found on PATH. Will try 'python -m PyInstaller'." -ForegroundColor Yellow
}

Write-Section "Building executable via PyInstaller"
$buildArgs = @('--clean', '"GP Export Extraction.spec"')
try {
    if ($pyinstallerCmd) {
        & pyinstaller --clean "GP Export Extraction.spec"
    } else {
        & python -m PyInstaller --clean "GP Export Extraction.spec"
    }
} catch {
    throw "PyInstaller build failed: $($_.Exception.Message)"
}

Write-Section "Verifying build output"
$onefileExe = Join-Path $DistDir 'GP Export Extraction.exe'
$onedirDir  = Join-Path $DistDir 'GP Export Extraction'

if (Test-Path $onefileExe) {
    $artifactPath = $onefileExe
    $artifactType = 'onefile'
} elseif (Test-Path $onedirDir) {
    $artifactPath = $onedirDir
    $artifactType = 'onedir'
} else {
    throw "Expected output not found in 'dist'. Neither onefile exe nor onedir folder exists."
}

Write-Host "Detected artifact type: $artifactType at $artifactPath" -ForegroundColor Green

# Create a versioned ZIP for release uploads
$zipName = "GP-Export-Extraction-$Version-win.zip"
$zipPath = Join-Path $ReleaseDir $zipName
if (Test-Path $zipPath) { Remove-Item -Force $zipPath }

Write-Section "Packaging release: $zipName"
if ($artifactType -eq 'onefile') {
    Compress-Archive -Path $artifactPath -DestinationPath $zipPath
} else {
    # Include entire onedir folder contents
    Compress-Archive -Path (Join-Path $artifactPath '*') -DestinationPath $zipPath
}

Write-Section "Build complete"
Write-Host "Executable/Folder: $artifactPath" -ForegroundColor Green
Write-Host "Release ZIP:       $zipPath" -ForegroundColor Green
Write-Host "Next steps:" -ForegroundColor Cyan
Write-Host "  1) Commit changes and push to GitHub." -ForegroundColor Gray
Write-Host "  2) Tag the repo:   git tag v$Version; git push origin v$Version" -ForegroundColor Gray
Write-Host "  3) Create a GitHub Release 'v$Version' and upload: $zipPath" -ForegroundColor Gray
