# Mando

Controla Claude Code de tu PC desde el celular: las mismas pestañas de la consola, en vivo en ambos lados.

- `src/`: app Android (Expo). Se actualiza sola desde GitHub Releases.
- `pc/`: programa del PC. Instalar con `powershell -ExecutionPolicy Bypass -File pc/instalar.ps1`, vincular con `mando qr`.
- `rele/`: une PC y celular. Todo va cifrado de extremo a extremo (`comun/cifrado.js`); el relé no puede leerlo.
