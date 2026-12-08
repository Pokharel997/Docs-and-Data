# Installs (or updates) the Docs & Data desktop app on Windows, for the current user (no admin needed):
#   irm https://raw.githubusercontent.com/Pokharel997/Docs-and-Data/main/install.ps1 | iex
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'  # much faster downloads
$base = if ($env:DOCS_DATA_BASE) { $env:DOCS_DATA_BASE } else { 'https://github.com/Pokharel997/Docs-and-Data/releases/latest/download' }
if (-not [Environment]::Is64BitOperatingSystem) { throw 'Docs & Data needs 64-bit Windows' }
$file = Join-Path $env:TEMP 'DocsAndData-setup.exe'
Write-Host 'Downloading Docs & Data...' -ForegroundColor Cyan
Invoke-WebRequest "$base/DocsAndData-windows-x64-setup.exe" -OutFile $file -UseBasicParsing
Write-Host 'Installing...' -ForegroundColor Cyan
Start-Process $file -ArgumentList '/S' -Wait
Remove-Item $file -ErrorAction SilentlyContinue
Write-Host 'Docs & Data is installed. Open it from the Start menu.' -ForegroundColor Green
