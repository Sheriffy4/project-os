$ErrorActionPreference = "Stop"
Set-Location $PSScriptRoot

$stamp = Get-Date -Format "yyyyMMdd-HHmmss"
if (Test-Path (Join-Path $PSScriptRoot "data\server.lock")) {
  Write-Host "Внимание: сервер запущен. База снимается консистентно, но uploads/vault могут меняться."
  Write-Host "Для полной консистентности остановите сервер: npm run stop"
}
$dir = Join-Path $PSScriptRoot "backups"
New-Item -ItemType Directory -Path $dir -Force | Out-Null
$out = Join-Path $dir "project-os-$stamp.zip"
$snapshot = Join-Path $PSScriptRoot "data\backup-snapshot.db"

try {
  node --no-warnings scripts/backup-db.mjs $snapshot | Out-Null

  $paths = @(
    "data\backup-snapshot.db",
    "data\uploads",
    "projects",
    "exports",
    "lib",
    "scripts",
    "public",
    "server.mjs",
    "cli.mjs",
    "package.json",
    "README.md",
    "THIRD_PARTY_NOTICES.md",
    "start.cmd",
    "start.ps1",
    "project-os.vbs",
    "tray.ps1",
    "tray-start.vbs",
    "stop.cmd",
    "syncthing-hidden.vbs",
    "syncthing-start.cmd",
    "syncthing-stop.cmd",
    "syncthing-restart.cmd",
    "syncthing-status.cmd",
    "syncthing-install.cmd",
    "syncthing-service-install.cmd",
    "syncthing-service-install.ps1",
    "syncthing-service-remove.cmd",
    "syncthing-service-remove.ps1",
    "syncthing-service.vbs"
  ) | Where-Object { Test-Path (Join-Path $PSScriptRoot $_) }

  Compress-Archive -Path ($paths | ForEach-Object { Join-Path $PSScriptRoot $_ }) -DestinationPath $out -Force
  Get-Item $out | Select-Object FullName, Length, LastWriteTime
} finally {
  Remove-Item $snapshot, "$snapshot-wal", "$snapshot-shm" -Force -ErrorAction SilentlyContinue
}
