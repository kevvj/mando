# Deja Mando listo en este PC: dependencias, orden "mando", arranque con Windows y lo inicia.
param([string]$Invitacion)
$ErrorActionPreference = 'Stop'
foreach ($p in 'node', 'claude') { if (-not (Get-Command $p -ErrorAction SilentlyContinue)) { throw "Falta $p en este PC. Instálalo y vuelve a intentarlo." } }
Push-Location $PSScriptRoot
$faltan = -not (Test-Path node_modules)
if (-not $faltan) { cmd /c 'npm ls --omit=dev >nul 2>&1'; $faltan = $LASTEXITCODE -ne 0 }
if ($faltan) { npm install --no-audit --no-fund; if ($LASTEXITCODE -ne 0) { throw 'No se pudieron instalar las dependencias.' } }
Pop-Location
# comun/ lo busca ahí; no hace falta instalar las dependencias de la app.
$nacl = "$PSScriptRoot\..\node_modules\tweetnacl"
if (-not (Test-Path $nacl)) { New-Item -ItemType Directory -Force (Split-Path $nacl) | Out-Null; Copy-Item "$PSScriptRoot\node_modules\tweetnacl" $nacl -Recurse }
# Se usa lo recién instalado, no una versión bajada antes.
Remove-Item "$env:LOCALAPPDATA\Mando\version.json" -ErrorAction SilentlyContinue
$primera = -not (Test-Path "$env:LOCALAPPDATA\Mando\config.json")
if ($Invitacion) { node "$PSScriptRoot\pestana.js" unirse $Invitacion; if ($LASTEXITCODE -ne 0) { throw 'La invitación no sirve.' } }
if ($primera) {
  node "$PSScriptRoot\pestana.js" carpeta $env:USERPROFILE | Out-Null
  Write-Host 'Elige la carpeta de tus proyectos en la ventana que se abrió.'
  node "$PSScriptRoot\pestana.js" carpeta
}
$bin = Join-Path $env:USERPROFILE '.local\bin'
New-Item -ItemType Directory -Force $bin | Out-Null
Set-Content (Join-Path $bin 'mando.cmd') "@node `"$PSScriptRoot\pestana.js`" %*" -Encoding ascii
$ruta = [Environment]::GetEnvironmentVariable('Path', 'User')
if (($ruta -split ';') -notcontains $bin) { [Environment]::SetEnvironmentVariable('Path', "$ruta;$bin".Trim(';'), 'User') }
$vbs = Join-Path $PSScriptRoot 'Mando.vbs'
$lnk = (New-Object -ComObject WScript.Shell).CreateShortcut((Join-Path ([Environment]::GetFolderPath('Startup')) 'Mando.lnk'))
$lnk.TargetPath = "$env:WINDIR\System32\wscript.exe"
$lnk.Arguments = "`"$vbs`""
$lnk.WorkingDirectory = $PSScriptRoot
$lnk.Save()
cmd /c "node `"$PSScriptRoot\pestana.js`" estado >nul 2>&1"
if ($LASTEXITCODE -eq 0) { node "$PSScriptRoot\pestana.js" reiniciar }
else { Start-Process wscript.exe -ArgumentList "`"$vbs`"" }
Write-Host 'Listo. Escribe "mando qr" en una consola nueva para vincular el celular.'
