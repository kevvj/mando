# Mando abre con una tarea al iniciar sesión: la carpeta Inicio espera a que abran todos los demás programas (más de 2 min).
# Con -Vbs (instalador) crea la tarea; sin él pasa a tarea el acceso directo que ya había. Si no se puede, queda el acceso directo.
param([string]$Vbs, [string]$Acceso = (Join-Path ([Environment]::GetFolderPath('Startup')) 'Mando.lnk'), [string]$Tarea = 'Mando')
$ErrorActionPreference = 'Stop'
$sh = New-Object -ComObject WScript.Shell
$instalar = [bool]$Vbs
if (-not $instalar) {
  if (-not (Test-Path -LiteralPath $Acceso)) { exit 0 }
  # Quien lo desactivó en el Administrador de tareas no quiere que abra solo.
  $k = Get-Item 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\StartupFolder' -ErrorAction SilentlyContinue
  $v = if ($k) { $k.GetValue((Split-Path $Acceso -Leaf)) }
  if ($v -and ($v[0] -band 1)) { exit 0 }
  $Vbs = $sh.CreateShortcut($Acceso).Arguments.Trim().Trim('"')
}
try {
  if (-not (Test-Path -LiteralPath $Vbs)) { throw "No existe $Vbs" }
  $u = [Security.Principal.WindowsIdentity]::GetCurrent().Name
  $accion = New-ScheduledTaskAction -Execute "$env:WINDIR\System32\wscript.exe" -Argument "`"$Vbs`"" -WorkingDirectory (Split-Path $Vbs)
  $ajustes = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit ([TimeSpan]::Zero) -Priority 4 -MultipleInstances IgnoreNew
  Register-ScheduledTask -TaskName $Tarea -Action $accion -Trigger (New-ScheduledTaskTrigger -AtLogOn -User $u) -Settings $ajustes -Principal (New-ScheduledTaskPrincipal -UserId $u -LogonType Interactive -RunLevel Limited) -Force | Out-Null
  Remove-Item -LiteralPath $Acceso -ErrorAction SilentlyContinue
  Write-Output 'ahora abre con una tarea al iniciar sesión'
} catch {
  if (-not $instalar) { Write-Output "sigue en la carpeta Inicio: $($_.Exception.Message)"; exit 1 }
  $lnk = $sh.CreateShortcut($Acceso)
  $lnk.TargetPath = "$env:WINDIR\System32\wscript.exe"
  $lnk.Arguments = "`"$Vbs`""
  $lnk.WorkingDirectory = Split-Path $Vbs
  $lnk.Save()
}