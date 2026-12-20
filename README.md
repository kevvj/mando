# Mando

Controla Claude Code de tu PC desde el celular: las mismas pestañas de la consola, en vivo en ambos lados.

- `src/`: app Android (Expo). Se actualiza sola desde GitHub Releases.
- `pc/`: programa del PC. Instalar con `powershell -ExecutionPolicy Bypass -File pc/instalar.ps1`, vincular con `mando qr`.
- `rele/`: une PC y celular. Todo va cifrado de extremo a extremo (`comun/cifrado.js`); el relé no puede leerlo.

## Con el servidor de un amigo

El servidor es privado: solo entra quien tenga la invitación. Nadie ve los chats de los demás, porque cada PC tiene su propia clave.

- El dueño escribe `mando invitar` y les manda el archivo que queda en su escritorio, `Instalar Mando.cmd`; sirve para todos. `mando invitar --nueva` anula la invitación anterior.
- El invitado le da doble clic: instala lo que falte, pregunta la carpeta de sus proyectos en una ventana y muestra el QR para la app.
- La carpeta se cambia con `mando carpeta`. En cualquier otra carpeta, `mando` abre un chat que también sale en el celular.
- El programa del PC se actualiza solo con lo que se publica en `main`: comprueba que la versión nueva arranca, espera a que ningún chat trabaje, se reinicia y reabre los chats. Si falla, vuelve a la anterior.

## Permisos de administrador desde el celular (opcional)

En la app, menú de los tres puntos del inicio, «Aprobar cosas de administrador» (o `mando admin instalar` en el PC) autoriza un celular: en la app se crea una clave de 4 números y en el PC se acepta una sola vez el permiso de administrador. Desde ahí, cuando Claude necesita administrador, el comando exacto sale en el celular y se aprueba con la huella o la clave. `mando admin quitar` lo desinstala.

La llave que aprueba solo está en el celular. El ayudante (`pc/admin/ayudante.js`) vive en Archivos de programa y solo ejecuta el comando que venga firmado, una vez.
