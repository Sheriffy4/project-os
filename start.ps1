param(
  [switch]$Foreground
)

$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot

if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
  Write-Error 'Node.js not found. Install Node.js 22.13+ and try again.'
  exit 1
}

$launcher = Join-Path $PSScriptRoot 'project-os.vbs'
if (-not $Foreground -and (Test-Path $launcher)) {
  Start-Process -FilePath 'wscript.exe' -ArgumentList ('"' + $launcher + '"')
  return
}

if (Test-Path (Join-Path $PSScriptRoot 'syncthing-start.cmd')) {
  & (Join-Path $PSScriptRoot 'syncthing-start.cmd') 2>$null
}
node --no-warnings server.mjs
