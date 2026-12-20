# Deja Mando listo en este PC: dependencias, orden "mando", arranque con Windows y lo inicia.
$ErrorActionPreference = 'Stop'
Push-Location $PSScriptRoot
if (-not (Test-Path node_modules)) { npm install --no-audit --no-fund }
Pop-Location
if (-not (Test-Path "$PSScriptRoot\..\node_modules\tweetnacl")) { Push-Location "$PSScriptRoot\.."; npm install --no-audit --no-fund; Pop-Location }
$bin = Join-Path $env:USERPROFILE '.local\bin'
New-Item -ItemType Directory -Force $bin | Out-Null
Set-Content (Join-Path $bin 'mando.cmd') "@node `"$PSScriptRoot\pestana.js`" %*" -Encoding ascii
$vbs = Join-Path $PSScriptRoot 'Mando.vbs'
$lnk = (New-Object -ComObject WScript.Shell).CreateShortcut((Join-Path ([Environment]::GetFolderPath('Startup')) 'Mando.lnk'))
$lnk.TargetPath = "$env:WINDIR\System32\wscript.exe"
$lnk.Arguments = "`"$vbs`""
$lnk.WorkingDirectory = $PSScriptRoot
$lnk.Save()
Start-Process wscript.exe -ArgumentList "`"$vbs`""
Write-Host 'Listo. Escribe "mando qr" en una consola nueva para vincular el celular.'
