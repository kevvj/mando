$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Net.ServicePointManager]::SecurityProtocol = 'Tls12'
$invitacion = '__INVITACION__'
function Ruta { $env:Path = (@([Environment]::GetEnvironmentVariable('Path', 'Machine'), [Environment]::GetEnvironmentVariable('Path', 'User'), "$env:USERPROFILE\.local\bin") -join ';') }
function Falta($n) { -not (Get-Command $n -ErrorAction SilentlyContinue) }
try {
  Ruta
  if (Falta node) {
    Write-Host 'Instalando Node...'
    if (Falta winget) { throw 'Falta Node. Instálalo de https://nodejs.org y vuelve a abrir este archivo.' }
    winget install -e --id OpenJS.NodeJS.LTS --accept-source-agreements --accept-package-agreements
    Ruta
  }
  if (Falta claude) {
    Write-Host 'Instalando Claude Code...'
    Invoke-RestMethod https://claude.ai/install.ps1 | Invoke-Expression
    Ruta
  }
  Write-Host 'Descargando Mando...'
  $destino = "$env:LOCALAPPDATA\Mando\programa"
  $tmp = Join-Path $env:TEMP ('mando-' + [guid]::NewGuid())
  New-Item -ItemType Directory -Force $tmp, $destino | Out-Null
  Invoke-WebRequest -UseBasicParsing '__ZIP__' -OutFile "$tmp\m.zip"
  & "$env:SystemRoot\System32\tar.exe" -xf "$tmp\m.zip" -C $tmp
  if ($LASTEXITCODE -ne 0) { throw 'La descarga llegó dañada. Vuelve a abrir este archivo.' }
  foreach ($d in 'pc', 'comun') { Copy-Item "$tmp\mando-main\$d" $destino -Recurse -Force }
  Remove-Item $tmp -Recurse -Force
  & "$destino\pc\instalar.ps1" $invitacion
  claude auth status *> $null
  if ($LASTEXITCODE -ne 0) { Write-Host 'Entra con tu cuenta de Claude:'; claude auth login }
  # Espera a que Mando termine de abrir.
  for ($i = 0; $i -lt 30; $i++) { node "$destino\pc\pestana.js" estado *> $null; if ($LASTEXITCODE -eq 0) { break }; Start-Sleep -Milliseconds 500 }
  Write-Host "`n1. Instala la app en tu celular: https://github.com/kevvj/mando/releases/latest"
  Write-Host "2. Ábrela y escanea este código:`n"
  node "$destino\pc\pestana.js" qr
} catch { Write-Host "`nNo se pudo terminar: $($_.Exception.Message)" -ForegroundColor Red }
