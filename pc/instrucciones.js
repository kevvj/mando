// Lo que Claude debe saber en los chats de Mando. Claude Code corre esto al abrir, reabrir o compactar un chat y le pasa el texto.
// (--append-system-prompt no sirve al reabrir: el chat se queda con las instrucciones con que nació.)
const enviados = require('./enviar');
const admin = require('./admin');
const cred = require('./credenciales');

const texto = [enviados.aviso(), cred.aviso(), admin.instalado() && admin.aviso()].filter(Boolean).join('\n\n');
process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext: texto } }));
