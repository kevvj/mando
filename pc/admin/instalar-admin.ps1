# Se abre con permiso de administrador (mando admin instalar / mando admin quitar).
param([string]$Celular, [string]$Usuario, [string]$Node, [switch]$Quitar)
$ErrorActionPreference = 'Stop'
$destino = Join-Path ([Environment]::GetFolderPath('ProgramFiles')) 'Mando Admin'
$tarea = 'Mando Admin'
function Detener {
  Stop-ScheduledTask -TaskName $tarea -ErrorAction SilentlyContinue
  Unregister-ScheduledTask -TaskName $tarea -Confirm:$false -ErrorAction SilentlyContinue
  Get-Process node -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq "$destino\node.exe" } | Stop-Process -Force
  Start-Sleep 1
}
try {
  if ($Quitar) {
    Detener
    if (Test-Path $destino) { Remove-Item $destino -Recurse -Force }
    Write-Host 'Listo: el celular ya no puede aprobar nada como administrador.'
    Start-Sleep 3
    exit 0
  }
  if ($Celular -notmatch '^[0-9a-f]{64}$') { throw 'Los datos del celular no son válidos.' }
  if ([Security.Principal.WindowsIdentity]::GetCurrent().Name -ne $Usuario) { throw 'Esto necesita que tu propio usuario de Windows sea administrador.' }
  $bytes = New-Object byte[] 32
  for ($i = 0; $i -lt 32; $i++) { $bytes[$i] = [Convert]::ToByte($Celular.Substring($i * 2, 2), 16) }
  $h = ([BitConverter]::ToString([Security.Cryptography.SHA256]::Create().ComputeHash($bytes)) -replace '-').Substring(0, 12)
  Write-Host "`nCódigo: $($h.Substring(0,4)) $($h.Substring(4,4)) $($h.Substring(8,4))`n" -ForegroundColor Yellow
  Write-Host 'Desde ese celular se podrán aprobar comandos de administrador en este PC.'
  if ((Read-Host '¿Es el mismo código que muestra tu celular? (S/N)') -notmatch '^\s*s') { throw 'Cancelado. No se instaló nada.' }
  Detener
  New-Item -ItemType Directory -Force $destino | Out-Null
  foreach ($f in 'ayudante.js', 'lanza.ps1', 'corre.ps1') { Copy-Item -LiteralPath "$PSScriptRoot\$f" $destino -Force }
  Copy-Item -LiteralPath $Node "$destino\node.exe" -Force
  [IO.File]::WriteAllText("$destino\ajustes.json", (@{ celular = $Celular; usuario = $Usuario; nivel = 'Highest' } | ConvertTo-Json))
  $accion = New-ScheduledTaskAction -Execute "$destino\node.exe" -Argument 'ayudante.js' -WorkingDirectory $destino
  $quien = New-ScheduledTaskPrincipal -UserId 'S-1-5-18' -LogonType ServiceAccount -RunLevel Highest
  $ajustes = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit ([TimeSpan]::Zero) -RestartCount 10 -RestartInterval (New-TimeSpan -Minutes 1)
  Register-ScheduledTask -TaskName $tarea -Action $accion -Principal $quien -Settings $ajustes -Trigger (New-ScheduledTaskTrigger -AtStartup) -Force | Out-Null
  Start-ScheduledTask -TaskName $tarea
  Write-Host 'Listo.' -ForegroundColor Green
  Start-Sleep 2
} catch {
  Write-Host $_.Exception.Message -ForegroundColor Red
  Read-Host 'Enter para cerrar'
  exit 1
}
