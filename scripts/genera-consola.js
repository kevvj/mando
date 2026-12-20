// Mete xterm.js y src/consola/pagina.html en un solo texto, para que la consola viaje en el bundle OTA.
const fs = require('fs');
const path = require('path');
const r = (...p) => fs.readFileSync(path.join(__dirname, '..', ...p), 'utf8');
const js = r('node_modules/@xterm/xterm/lib/xterm.js').replace(/\/\/# sourceMappingURL.*$/m, '').replace(/<\/script/gi, '<\\/script');
const html = r('src/consola/pagina.html')
  .replace('/*XTERM_CSS*/', () => r('node_modules/@xterm/xterm/css/xterm.css'))
  .replace('/*XTERM_JS*/', () => js);
fs.writeFileSync(path.join(__dirname, '../src/consola/html.ts'), `// Generado por scripts/genera-consola.js\nexport default ${JSON.stringify(html)};\n`);
