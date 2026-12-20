param([string]$Id)
if ($Id -notmatch '^[0-9a-f]{24}$') { exit 1 }
$d = Join-Path $PSScriptRoot "trabajos\$Id"
$codigo = 1
try {
  Set-Location -LiteralPath ([IO.File]::ReadAllText("$d\cwd.txt")) -ErrorAction Stop
  $sys = [Environment]::SystemDirectory
  $linea = "`"`"$sys\WindowsPowerShell\v1.0\powershell.exe`" -NoProfile -NonInteractive -ExecutionPolicy Bypass -File `"$d\orden.ps1`" < nul > `"$d\salida.txt`" 2>&1`""
  $p = Start-Process -FilePath "$sys\cmd.exe" -ArgumentList "/d /s /c $linea" -WorkingDirectory (Get-Location).ProviderPath -NoNewWindow -PassThru
  $null = $p.Handle
  $p.WaitForExit()
  $codigo = $p.ExitCode
} catch { [IO.File]::WriteAllText("$d\salida.txt", $_.Exception.Message) }
[IO.File]::WriteAllText("$d\fin.tmp", "$codigo")
Move-Item -LiteralPath "$d\fin.tmp" -Destination "$d\fin.txt"
