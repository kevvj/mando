// Mete src/vista/pagina.html (la vista previa de lo que se va a mandar) en un texto, para que viaje en el bundle OTA.
const fs = require('fs');
const path = require('path');
const d = path.join(__dirname, '../src/vista');
fs.writeFileSync(path.join(d, 'html.ts'), `// Generado por scripts/genera-vista.js\nexport default ${JSON.stringify(fs.readFileSync(path.join(d, 'pagina.html'), 'utf8').replace(/\r\n/g, '\n'))};\n`);
