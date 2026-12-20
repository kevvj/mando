' Arranca Mando sin ventana. Si se cae, lo vuelve a levantar; si ya estaba corriendo, termina.
Set sh = CreateObject("WScript.Shell")
Set fs = CreateObject("Scripting.FileSystemObject")
aqui = fs.GetParentFolderName(WScript.ScriptFullName)
datos = sh.ExpandEnvironmentStrings("%LOCALAPPDATA%") & "\Mando"
If Not fs.FolderExists(datos) Then fs.CreateFolder datos
Do
  r = sh.Run("cmd /c node """ & aqui & "\arranque.js"" > """ & datos & "\mando.log"" 2>&1", 0, True)
  If r = 0 Then Exit Do
  WScript.Sleep 5000
Loop
