param(
  [string]$StartupPath = [Environment]::GetFolderPath('Startup')
)

$shortcutPath = Join-Path $StartupPath 'Project OS Syncthing.lnk'
if (Test-Path $shortcutPath) {
  Remove-Item $shortcutPath -Force
  Write-Host "Removed startup shortcut: $shortcutPath"
} else {
  Write-Host 'Startup shortcut not found.'
}
