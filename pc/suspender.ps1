# Suspender el PC sin cargador y despertarlo al conectarlo (Windows con suspensión moderna, S0).
#   mirar PID: cada 30 s escribe «cargador segundos-sin-tocarlo batería», hasta que se cierre ese programa.
#   dormir: apaga la pantalla, que en estos PC es suspender.   despertar: si hay cargador, la prende y sigue despierto.
#   tarea: crea la tarea que despierta el PC cuando Windows anota que llegó el cargador.   quitar: la borra.
# Al volver la luz Windows solo queda despierto unos 6 s y se vuelve a dormir (29-dic): PowerShell no alcanza a arrancar.
# Por eso la tarea corre un .exe chiquito que se compila aquí mismo; «despertar» queda por si no se pudo compilar.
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
$Programa = @'
using System; using System.IO; using System.Runtime.InteropServices; using System.Threading;
static class Despertar {
  [StructLayout(LayoutKind.Sequential)] struct Luz { public byte ac, bat, pct, x; public uint a, b; }
  [DllImport("kernel32.dll")] static extern bool GetSystemPowerStatus(out Luz l);
  [DllImport("kernel32.dll")] static extern uint SetThreadExecutionState(uint f);
  [DllImport("user32.dll")] static extern void mouse_event(uint f, int x, int y, uint d, UIntPtr e);
  static string registro;
  static void Nota(string t) { try { if (registro != null) File.AppendAllText(registro, DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss.fff") + " " + t + "\r\n"); } catch {} }
  static void Main(string[] a) {
    SetThreadExecutionState(0x80000003); // lo primero: que no se vuelva a dormir mientras esto corre
    Luz l; GetSystemPowerStatus(out l);
    if (l.ac != 0) Mover();
    registro = a.Length > 0 ? a[0] : null;
    try { if (registro != null && new FileInfo(registro).Length > 200000) File.Delete(registro); } catch {}
    Nota("cargador " + (l.ac != 0 ? "si" : "no") + ", " + l.pct + " %");
    if (l.ac == 0) { Thread.Sleep(3000); GetSystemPowerStatus(out l); if (l.ac == 0) return; } // la luz parpadea al volver
    for (int i = 0; i < 15; i++) { Mover(); Thread.Sleep(2000); }
    Nota("despierto");
  }
  static void Mover() { mouse_event(1, 1, 0, 0, UIntPtr.Zero); mouse_event(1, -1, 0, 0, UIntPtr.Zero); }
}
'@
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
    $dir = if ($env:MANDO_DIR) { $env:MANDO_DIR } else { Join-Path $env:LOCALAPPDATA 'Mando' }
    if (-not $Registro) { $Registro = Join-Path $dir 'despertar.log' }
    $huella = -join ([Security.Cryptography.SHA256]::Create().ComputeHash([Text.Encoding]::UTF8.GetBytes($Programa))[0..3] | ForEach-Object { $_.ToString('x2') })
    $exe = Join-Path $dir "despertar-$huella.exe"
    try {
      if (-not (Test-Path -LiteralPath $exe)) { Add-Type -TypeDefinition $Programa -OutputAssembly $exe -OutputType WindowsApplication }
    } catch { Remove-Item -LiteralPath $exe -Force -ErrorAction SilentlyContinue }
    $arg = "--headless powershell.exe -NoProfile -ExecutionPolicy Bypass -File `"$PSCommandPath`" -Modo despertar"
    $arg += " -Registro `"$Registro`""
    $listo = Test-Path -LiteralPath $exe
    $accion = if ($listo) { New-ScheduledTaskAction -Execute $exe -Argument "`"$Registro`"" } else { New-ScheduledTaskAction -Execute "$env:WINDIR\System32\conhost.exe" -Argument $arg }
    $t = New-CimInstance -ClientOnly -CimClass (Get-CimClass -Namespace Root/Microsoft/Windows/TaskScheduler -ClassName MSFT_TaskEventTrigger)
    $t.Enabled = $true
    $t.Subscription = '<QueryList><Query Id="0" Path="System"><Select Path="System">*[System[Provider[@Name=''Microsoft-Windows-Kernel-Power''] and EventID=105] and EventData[Data[@Name=''AcOnline'']=''true'']]</Select></Query></QueryList>'
    $a = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit ([TimeSpan]::FromMinutes(5)) -Priority 4 -MultipleInstances IgnoreNew
    Register-ScheduledTask -TaskName $Tarea -Action $accion -Trigger $t -Settings $a -Principal (New-ScheduledTaskPrincipal -UserId $u -LogonType Interactive -RunLevel Limited) -Force | Out-Null
    Write-Output $(if ($listo) { 'tarea lista' } else { 'tarea lista, sin el programa rápido' })
  }
  'quitar' { Unregister-ScheduledTask -TaskName $Tarea -Confirm:$false; Write-Output 'tarea quitada' }
}
