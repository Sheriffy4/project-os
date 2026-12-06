param(
  [string]$StartupPath = [Environment]::GetFolderPath('Startup')
)

$ErrorActionPreference = 'Stop'
$root = $PSScriptRoot
$shortcutPath = Join-Path $StartupPath 'Project OS Syncthing.lnk'
$ws = New-Object -ComObject WScript.Shell
$shortcut = $ws.CreateShortcut($shortcutPath)
$shortcut.TargetPath = 'wscript.exe'
$shortcut.Arguments = '"' + (Join-Path $root 'syncthing-service.vbs') + '"'
$shortcut.WorkingDirectory = $root
$shortcut.WindowStyle = 7
$shortcut.Save()
Write-Host "Created startup shortcut: $shortcutPath"
