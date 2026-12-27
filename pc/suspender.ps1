# Suspender el PC sin cargador y despertarlo al conectarlo (Windows con suspensión moderna, S0).
#   mirar PID: cada 30 s escribe «cargador segundos-sin-tocarlo batería», hasta que se cierre ese programa.
#   dormir: apaga la pantalla, que en estos PC es suspender.   despertar: si hay cargador, la prende y sigue despierto.
#   tarea: crea la tarea que corre «despertar» cuando Windows anota que llegó el cargador.   quitar: la borra.
param([string]$Modo, [int]$Padre, [string]$Registro, [string]$Tarea = 'Mando despertar', [int]$Cada = 30)
$ErrorActionPreference = 'Stop'
if ($Modo -in 'mirar', 'dormir', 'despertar') {
  Add-Type -AssemblyName System.Windows.Forms
  Add-Type -Namespace M -Name W -MemberDefinition @'
[StructLayout(LayoutKind.Sequential)] public struct LI { public uint cb; public uint t; }
[DllImport("user32.dll")] public static extern bool GetLastInputInfo(ref LI l);
[DllImport("user32.dll")] public static extern bool PostMessage(IntPtr h, uint m, IntPtr w, IntPtr l);
[DllImport("user32.dll")] public static extern void mouse_event(uint f, int x, int y, uint d, UIntPtr e);
[DllImport("kernel32.dll")] public static extern uint SetThreadExecutionState(uint f);
public static uint Quieto() { LI l = new LI(); l.cb = 8; GetLastInputInfo(ref l); return ((uint)Environment.TickCount - l.t) / 1000; }
'@
}
function Get-Luz { [Windows.Forms.SystemInformation]::PowerStatus }
function Write-Nota($t) { if ($Registro) { Add-Content -LiteralPath $Registro -Encoding utf8 -Value "$((Get-Date).ToString('HH:mm:ss.fff')) $t" } }
switch ($Modo) {
  'mirar' {
    while (Get-Process -Id $Padre -ErrorAction SilentlyContinue) {
      $p = Get-Luz
      [Console]::Out.WriteLine("$([int]($p.PowerLineStatus -ne 'Offline')) $([M.W]::Quieto()) $([int]($p.BatteryLifePercent * 100))")
      Start-Sleep -Seconds $Cada
    }
  }
  'dormir' { Write-Nota 'a dormir'; [void][M.W]::PostMessage([IntPtr]0xffff, 0x112, [IntPtr]0xF170, [IntPtr]2); Start-Sleep -Seconds 1 }
  'despertar' {
    $p = Get-Luz
    Write-Nota "despertar: cargador $($p.PowerLineStatus), $([int]($p.BatteryLifePercent * 100)) %"
    if ($p.PowerLineStatus -eq 'Offline') { exit 0 }
    [void][M.W]::SetThreadExecutionState([uint32]2147483651) # sistema y pantalla despiertos mientras esto corre
    foreach ($i in 1..10) { [M.W]::mouse_event(1, 1, 0, 0, [UIntPtr]::Zero); [M.W]::mouse_event(1, -1, 0, 0, [UIntPtr]::Zero); Start-Sleep -Seconds 2 }
    Write-Nota 'despierto'
  }
  'tarea' {
    $u = [Security.Principal.WindowsIdentity]::GetCurrent().Name
    $arg = "--headless powershell.exe -NoProfile -ExecutionPolicy Bypass -File `"$PSCommandPath`" -Modo despertar"
    if ($Registro) { $arg += " -Registro `"$Registro`"" }
    $accion = New-ScheduledTaskAction -Execute "$env:WINDIR\System32\conhost.exe" -Argument $arg
    $t = New-CimInstance -ClientOnly -CimClass (Get-CimClass -Namespace Root/Microsoft/Windows/TaskScheduler -ClassName MSFT_TaskEventTrigger)
    $t.Enabled = $true
    $t.Subscription = '<QueryList><Query Id="0" Path="System"><Select Path="System">*[System[Provider[@Name=''Microsoft-Windows-Kernel-Power''] and EventID=105] and EventData[Data[@Name=''AcOnline'']=''true'']]</Select></Query></QueryList>'
    $a = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit ([TimeSpan]::FromMinutes(5)) -Priority 4 -MultipleInstances IgnoreNew
    Register-ScheduledTask -TaskName $Tarea -Action $accion -Trigger $t -Settings $a -Principal (New-ScheduledTaskPrincipal -UserId $u -LogonType Interactive -RunLevel Limited) -Force | Out-Null
    Write-Output 'tarea lista'
  }
  'quitar' { Unregister-ScheduledTask -TaskName $Tarea -Confirm:$false; Write-Output 'tarea quitada' }
}
