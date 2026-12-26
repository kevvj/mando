// Prueba el paso de la carpeta Inicio a la tarea, con acceso, tarea y programa de mentira: node pc/prueba-inicio.js
const fs = require('fs');
const os = require('os');
const path = require('path');
const assert = require('assert');
const { execFileSync } = require('child_process');
const { pasar } = require('./inicio');

const T = fs.mkdtempSync(path.join(os.tmpdir(), 'mando inicio ñ-')), tarea = 'Mando-prueba-' + process.pid;
const ps = (c) => execFileSync('powershell.exe', ['-NoProfile', '-Command', c], { encoding: 'utf8', windowsHide: true, env: { ...process.env, PSModulePath: '', T, TAREA: tarea } }).trim();
const acceso = path.join(T, 'Mando.lnk'), vbs = path.join(T, 'Mando.vbs'), marca = path.join(T, 'abrio.txt');
const crear = () => ps("$l=(New-Object -ComObject WScript.Shell).CreateShortcut(\"$env:T\\Mando.lnk\");$l.TargetPath=\"$env:WINDIR\\System32\\wscript.exe\";$l.Arguments='\"'+$env:T+'\\Mando.vbs\"';$l.Save()");
const existe = () => ps('[bool](Get-ScheduledTask -TaskName $env:TAREA -ErrorAction SilentlyContinue)') === 'True';
let registro = '';
const log = (...a) => { registro += a.join(' ') + '\n'; };
(async () => {
  await pasar(log, acceso, tarea);
  assert(!registro && !existe());
  console.log('✓ sin acceso directo no hace nada');
  crear();
  await pasar(log, acceso, tarea);
  assert(fs.existsSync(acceso) && !existe() && /sigue en la carpeta Inicio/.test(registro), registro);
  console.log('✓ si falla, queda el arranque de siempre');
  fs.writeFileSync(vbs, 'Set f=CreateObject("Scripting.FileSystemObject")\r\nf.CreateTextFile(f.GetParentFolderName(WScript.ScriptFullName) & "\\abrio.txt").Close\r\n');
  await pasar(log, acceso, tarea);
  assert(!fs.existsSync(acceso) && existe(), registro);
  ps('Start-ScheduledTask -TaskName $env:TAREA');
  for (let i = 0; i < 50 && !fs.existsSync(marca); i++) await new Promise((r) => setTimeout(r, 200));
  assert(fs.existsSync(marca), 'la tarea no abrió el programa');
  console.log('✓ pasa a la tarea, quita el acceso directo y abre el mismo programa');
})().catch((e) => { console.error(e); process.exitCode = 1; }).finally(() => {
  ps('Unregister-ScheduledTask -TaskName $env:TAREA -Confirm:$false -ErrorAction SilentlyContinue');
  fs.rmSync(T, { recursive: true, force: true, maxRetries: 5 });
});