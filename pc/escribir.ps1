# Dónde está el cursor y escribir ahí (lo usa credenciales.js). Contesta un renglón en JSON.
#   mirar: programa, sitio (de la página o recuadro donde está el campo) y si es de contraseña.
#   escribir: lee {texto, programa, sitio, clave} en base64 y escribe solo si el cursor sigue en ese programa y sitio.
#   La contraseña solo entra en campos de contraseña, y lo demás nunca en ellos. -Ventana: trae antes esa ventana al frente.
param([string]$Modo, [string]$Ventana)
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object Text.UTF8Encoding $false
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
Add-Type -TypeDefinition @'
using System; using System.Runtime.InteropServices; using System.Text;
public static class T {
  [StructLayout(LayoutKind.Sequential)] struct KI { public ushort vk, scan; public uint flags, time; public IntPtr extra; }
  [StructLayout(LayoutKind.Explicit, Size = 40)] struct IN { [FieldOffset(0)] public uint type; [FieldOffset(8)] public KI ki; }
  [DllImport("user32.dll", SetLastError = true)] static extern uint SendInput(uint n, IN[] i, int size);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr h, int c);
  [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  delegate bool F(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] static extern bool EnumWindows(F f, IntPtr l);
  static IN Tecla(ushort vk, ushort c, uint f) { IN i = new IN(); i.type = 1; i.ki.vk = vk; i.ki.scan = c; i.ki.flags = f; return i; }
  public static string Titulo(IntPtr h) { StringBuilder s = new StringBuilder(300); GetWindowText(h, s, 300); return s.ToString(); }
  // Todo en un solo envío: nada se cuela entre una letra y la otra.
  public static bool Escribir(string t) {
    IN[] a = new IN[t.Length * 2];
    for (int i = 0; i < t.Length; i++) { a[2 * i] = Tecla(0, t[i], 4); a[2 * i + 1] = Tecla(0, t[i], 6); }
    bool ok = SendInput((uint)a.Length, a, 40) == a.Length;
    Array.Clear(a, 0, a.Length);
    return ok;
  }
  public static bool Frente(string parte) {
    IntPtr h = IntPtr.Zero;
    EnumWindows((w, l) => { if (IsWindowVisible(w) && Titulo(w).IndexOf(parte, StringComparison.OrdinalIgnoreCase) >= 0) { h = w; return false; } return true; }, IntPtr.Zero);
    if (h == IntPtr.Zero) return false;
    if (IsIconic(h)) ShowWindow(h, 9);
    for (int i = 0; i < 5 && GetForegroundWindow() != h; i++) {
      SendInput(2, new[] { Tecla(0x87, 0, 0), Tecla(0x87, 0, 2) }, 40); // F24: Windows deja cambiar de ventana a quien acaba de usar el teclado
      SetForegroundWindow(h);
      System.Threading.Thread.Sleep(200);
    }
    return GetForegroundWindow() == h;
  }
}
'@
function Send-Fin($o) { [Console]::Out.WriteLine(($o | ConvertTo-Json -Compress)); exit 0 }
function Get-Sitio($e) {
  $w = [Windows.Automation.TreeWalker]::ControlViewWalker
  for ($i = 0; $e -and $i -lt 200; $i++) {
    if ($e.Current.ControlType -eq [Windows.Automation.ControlType]::Document) {
      $v = $null
      if ($e.TryGetCurrentPattern([Windows.Automation.ValuePattern]::Pattern, [ref]$v) -and $v.Current.Value -match '^(https?|file|chrome|edge|chrome-extension)://') {
        $u = [Uri]$v.Current.Value
        return "$($u.Scheme)://$($u.Authority)"
      }
    }
    $e = $w.GetParent($e)
  }
  ''
}
function Get-Campo {
  $h = [T]::GetForegroundWindow()
  if ($h -eq [IntPtr]::Zero) { return $null }
  # Los navegadores tardan unos segundos (5 o más) en contar qué hay en la página.
  foreach ($i in 1..24) {
    $e = $null; try { $e = [Windows.Automation.AutomationElement]::FocusedElement } catch {}
    if ($e) {
      $c = $e.Current
      $p = (Get-Process -Id $c.ProcessId).ProcessName
      $campo = $c.IsPassword -or $c.ControlType -in [Windows.Automation.ControlType]::Edit, [Windows.Automation.ControlType]::ComboBox
      $nav = $p -in 'chrome', 'msedge', 'brave', 'opera', 'vivaldi', 'firefox'
      $sitio = Get-Sitio $e
      if ($campo -and ($sitio -or -not $nav)) { return @{ programa = $p; sitio = $sitio; titulo = [T]::Titulo($h); campo = $true; clave = [bool]$c.IsPassword } }
      $ultimo = @{ programa = $p; sitio = $sitio; titulo = [T]::Titulo($h); campo = $false; clave = $false; oculta = $nav -and -not $sitio }
    }
    Start-Sleep -Milliseconds 250
  }
  $ultimo
}
try {
  $m = if ($Modo -eq 'escribir') { [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String([Console]::In.ReadLine())) | ConvertFrom-Json }
  if ($Ventana -and -not [T]::Frente($Ventana)) { Send-Fin @{ error = 'No pude poner esa ventana al frente.' } }
  $c = Get-Campo
  if (-not $c) { Send-Fin @{ error = 'No hay ninguna ventana al frente, o el PC está bloqueado.' } }
  if (-not $c.campo -and $c.oculta) { Send-Fin @{ error = "$($c.programa) no deja ver la página, o el cursor no está en ella. Con la tapa cerrada los navegadores la esconden. Se arregla una sola vez, con permiso de administrador, poniendo en 0 el DWORD WindowOcclusionEnabled de HKLM:\SOFTWARE\Policies\Google\Chrome (en Edge, Microsoft\Edge) y cerrando y abriendo el navegador." } }
  if (-not $c.campo) { Send-Fin @{ error = "El cursor no está en un campo donde escribir (al frente: $($c.programa))." } }
  if ($Modo -eq 'mirar') { Send-Fin $c }
  if ($c.programa -ne $m.programa -or $c.sitio -ne $m.sitio) { Send-Fin @{ error = "El cursor está en $($c.programa) $($c.sitio), y se aprobó para $($m.programa) $($m.sitio)." } }
  if ($null -ne $m.clave -and $c.clave -ne $m.clave) { Send-Fin @{ error = $(if ($m.clave) { 'El cursor no está en un campo de contraseña.' } else { 'El cursor está en un campo de contraseña.' }) } }
  if (-not [T]::Escribir($m.texto)) { Send-Fin @{ error = 'Windows no dejó escribir en esa ventana.' } }
  Send-Fin @{ ok = $true }
} catch { Send-Fin @{ error = "$($_.Exception.Message)" } }
