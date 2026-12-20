# La usa el ayudante: corre una orden ya aprobada como administrador, en la sesion del usuario.
param([string]$Id, [switch]$Quitar)
$ErrorActionPreference = 'Stop'
if ($Id -notmatch '^[0-9a-f]{24}$') { throw 'id' }
$nombre = "MandoAdmin-$Id"
if ($Quitar) {
  Stop-ScheduledTask -TaskName $nombre -ErrorAction SilentlyContinue
  Unregister-ScheduledTask -TaskName $nombre -Confirm:$false -ErrorAction SilentlyContinue
  exit 0
}
$a = Get-Content -LiteralPath "$PSScriptRoot\ajustes.json" -Raw -Encoding UTF8 | ConvertFrom-Json
$ps = Join-Path ([Environment]::SystemDirectory) 'WindowsPowerShell\v1.0\powershell.exe'
$accion = New-ScheduledTaskAction -Execute $ps -Argument "-NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -File `"$PSScriptRoot\corre.ps1`" $Id"
$quien = New-ScheduledTaskPrincipal -UserId $a.usuario -LogonType Interactive -RunLevel $a.nivel
$ajustes = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit (New-TimeSpan -Hours 1)
Register-ScheduledTask -TaskName $nombre -Action $accion -Principal $quien -Settings $ajustes -Force | Out-Null
Start-ScheduledTask -TaskName $nombre
