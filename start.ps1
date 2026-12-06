Set-Location $PSScriptRoot
if (Test-Path (Join-Path $PSScriptRoot "syncthing-start.cmd")) {
  & (Join-Path $PSScriptRoot "syncthing-start.cmd") 2>$null
}
node --no-warnings server.mjs
