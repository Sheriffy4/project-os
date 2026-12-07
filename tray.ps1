$ErrorActionPreference = 'SilentlyContinue'
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing

$mutex = New-Object System.Threading.Mutex($false, 'ProjectOS.Tray.SingleInstance')
if (-not $mutex.WaitOne(0)) { exit 0 }

$root = $PSScriptRoot
$baseUrl = 'http://127.0.0.1:4317'
$script:lastJobId = ''
$script:lastJobStatus = ''

function Get-TrackerStatus {
  try {
    return Invoke-RestMethod "$baseUrl/api/sync/status" -TimeoutSec 2
  } catch {
    return $null
  }
}

function Start-TrackerHidden {
  $launcher = Join-Path $root 'project-os.vbs'
  if (Test-Path $launcher) {
    Start-Process -FilePath 'wscript.exe' -ArgumentList ('"' + $launcher + '" /nobrowser') -WindowStyle Hidden
  }
}

function Show-Balloon([string]$text, [string]$title = 'Project OS') {
  $icon = [System.Windows.Forms.ToolTipIcon]::Info
  $notify.ShowBalloonTip(3000, $title, $text, $icon)
}

function Invoke-Sync {
  $status = Get-TrackerStatus
  if (-not $status) {
    Start-TrackerHidden
    for ($i = 0; $i -lt 20; $i += 1) {
      Start-Sleep -Milliseconds 500
      $status = Get-TrackerStatus
      if ($status) { break }
    }
  }
  if (-not $status) {
    Show-Balloon 'Трекер не запустился.'
    return
  }
  try {
    $body = @{ direction = 'auto'; force = $false; reopenDb = $true; stopTracker = $false } | ConvertTo-Json
    Invoke-RestMethod "$baseUrl/api/sync/run" -Method Post -ContentType 'application/json' -Body $body -TimeoutSec 5 | Out-Null
    Show-Balloon 'Синхронизация запущена.'
  } catch {
    Show-Balloon $_.Exception.Message
  }
  Update-Tray
}

function Invoke-SyncthingStart {
  try {
    Invoke-RestMethod "$baseUrl/api/sync/syncthing/start" -Method Post -TimeoutSec 30 | Out-Null
    Update-Tray
  } catch {
    Show-Balloon $_.Exception.Message
  }
}

function Invoke-SyncthingStop {
  try {
    Invoke-RestMethod "$baseUrl/api/sync/syncthing/stop" -Method Post -TimeoutSec 20 | Out-Null
    Update-Tray
  } catch {
    Show-Balloon $_.Exception.Message
  }
}

function Update-Tray {
  $status = Get-TrackerStatus
  if (-not $status) {
    $notify.Text = 'Project OS: трекер не запущен'
    $statusItem.Text = 'Трекер не запущен'
    $syncItem.Text = 'Синхронизировать (запустит трекер)'
    $syncItem.Enabled = $true
    $openSyncthingItem.Enabled = $false
    $startSyncthingItem.Enabled = $false
    $stopSyncthingItem.Enabled = $false
    return
  }

  $syncthing = $status.syncthing
  $job = $status.job
  $percentages = @($status.folders | ForEach-Object {
    if ($_.completion -and $null -ne $_.completion.completion) {
      [double]$_.completion.completion
    }
  })
  $percent = if ($percentages.Count -gt 0) {
    [math]::Round(($percentages | Measure-Object -Minimum).Minimum, 1)
  } else {
    0
  }

  $self = $status.control.self
  $remote = @($status.control.remote)[0]
  $selfIdeas = if ($self -and $self.counts) { [int]$self.counts.ideas } else { 0 }
  $remoteIdeas = if ($remote -and $remote.counts) { [int]$remote.counts.ideas } else { 0 }
  $selfAttachments = if ($self -and $self.counts) { [int]$self.counts.attachments } else { 0 }
  $remoteAttachments = if ($remote -and $remote.counts) { [int]$remote.counts.attachments } else { 0 }
  $diverged = [bool]($self -and $remote -and $self.dirty -and $remote.dirty -and (
    ($selfIdeas -ne $remoteIdeas) -or ($selfAttachments -ne $remoteAttachments)
  ))

  if ($job -and $job.status -eq 'running') {
    $percent = [math]::Round([double]$job.progress, 0)
    $notify.Text = "Project OS: синхронизация $percent%"
    $statusItem.Text = "Синхронизация: $percent% · $($job.direction)"
  } elseif ($diverged) {
    $notify.Text = 'Project OS: базы разошлись'
    $statusItem.Text = "Нужно слияние: здесь $selfIdeas/$selfAttachments, на $($remote.device) $remoteIdeas/$remoteAttachments"
    if (-not $script:lastDiverged) {
      Show-Balloon "Базы разошлись: здесь $selfIdeas идей и $selfAttachments вложений, на $($remote.device) — $remoteIdeas и $remoteAttachments. Синхронизация остановлена."
    }
  } elseif ($job -and $job.status -eq 'error') {
    $notify.Text = 'Project OS: ошибка синхронизации'
    $statusItem.Text = "Ошибка: $($job.error)"
  } elseif ($syncthing.running) {
    $notify.Text = "Project OS: Syncthing $percent%"
    $statusItem.Text = "Syncthing работает · папки $percent%"
  } else {
    $notify.Text = 'Project OS: Syncthing остановлен'
    $statusItem.Text = 'Syncthing остановлен'
  }
  $script:lastDiverged = $diverged

  $syncItem.Text = if ($diverged) { 'Нужно слияние' } elseif ($job -and $job.status -eq 'running') { "Синхронизация: $percent%" } else { 'Синхронизировать' }
  $syncItem.Enabled = -not $diverged -and -not ($job -and $job.status -eq 'running')
  $openSyncthingItem.Enabled = [bool]$syncthing.running
  $startSyncthingItem.Enabled = (-not $syncthing.running) -and [bool]$syncthing.installed
  $stopSyncthingItem.Enabled = [bool]$syncthing.running

  if ($job -and $job.id) {
    if ($script:lastJobId -eq $job.id -and $script:lastJobStatus -eq 'running' -and $job.status -ne 'running') {
      if ($job.status -eq 'completed') {
        Show-Balloon 'Синхронизация завершена.'
      } else {
        $message = if ($job.error) { $job.error } else { 'Синхронизация завершилась с ошибкой.' }
        $notify.ShowBalloonTip(4000, 'Project OS', $message, [System.Windows.Forms.ToolTipIcon]::Error)
      }
    }
    $script:lastJobId = $job.id
    $script:lastJobStatus = $job.status
  }
}

$iconPath = Join-Path $root 'local\syncthing\syncthing.exe'
$icon = $null
if (Test-Path $iconPath) {
  try {
    $icon = [System.Drawing.Icon]::ExtractAssociatedIcon($iconPath)
  } catch {
    $icon = $null
  }
}
if (-not $icon) {
  $icon = [System.Drawing.SystemIcons]::Application
}

$notify = New-Object System.Windows.Forms.NotifyIcon
$notify.Icon = $icon
$notify.Text = 'Project OS'
$notify.Visible = $true
Show-Balloon 'Project OS работает в трее. Правый клик — меню.'

$menu = New-Object System.Windows.Forms.ContextMenuStrip
$statusItem = New-Object System.Windows.Forms.ToolStripMenuItem
$statusItem.Text = 'Project OS: проверка...'
$statusItem.Enabled = $false
[void]$menu.Items.Add($statusItem)
[void]$menu.Items.Add((New-Object System.Windows.Forms.ToolStripSeparator))

$openItem = New-Object System.Windows.Forms.ToolStripMenuItem
$openItem.Text = 'Открыть трекер'
$openItem.add_Click({ Start-Process $baseUrl })
[void]$menu.Items.Add($openItem)

$syncItem = New-Object System.Windows.Forms.ToolStripMenuItem
$syncItem.Text = 'Синхронизировать'
$syncItem.add_Click({ Invoke-Sync })
[void]$menu.Items.Add($syncItem)

$openSyncthingItem = New-Object System.Windows.Forms.ToolStripMenuItem
$openSyncthingItem.Text = 'Открыть Syncthing'
$openSyncthingItem.add_Click({ Start-Process 'http://127.0.0.1:8384' })
[void]$menu.Items.Add($openSyncthingItem)

$startSyncthingItem = New-Object System.Windows.Forms.ToolStripMenuItem
$startSyncthingItem.Text = 'Запустить Syncthing'
$startSyncthingItem.add_Click({ Invoke-SyncthingStart })
[void]$menu.Items.Add($startSyncthingItem)

$stopSyncthingItem = New-Object System.Windows.Forms.ToolStripMenuItem
$stopSyncthingItem.Text = 'Остановить Syncthing'
$stopSyncthingItem.add_Click({ Invoke-SyncthingStop })
[void]$menu.Items.Add($stopSyncthingItem)

[void]$menu.Items.Add((New-Object System.Windows.Forms.ToolStripSeparator))
$exitItem = New-Object System.Windows.Forms.ToolStripMenuItem
$exitItem.Text = 'Выход'
$exitItem.add_Click({
  $notify.Visible = $false
  $notify.Dispose()
  [System.Windows.Forms.Application]::Exit()
})
[void]$menu.Items.Add($exitItem)

$notify.ContextMenuStrip = $menu
$notify.add_DoubleClick({ Start-Process $baseUrl })

$timer = New-Object System.Windows.Forms.Timer
$timer.Interval = 2000
$timer.add_Tick({ Update-Tray })
$timer.Start()
Update-Tray
[System.Windows.Forms.Application]::Run()
$timer.Stop()
$notify.Visible = $false
$notify.Dispose()
$mutex.ReleaseMutex()
