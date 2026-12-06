' Starts Project OS and Syncthing without console windows.
' Double-click start.cmd (or this file via wscript.exe) to run in background.
Set fso = CreateObject("Scripting.FileSystemObject")
base = fso.GetParentFolderName(WScript.ScriptFullName)
Set shell = CreateObject("WScript.Shell")
shell.CurrentDirectory = base

If fso.FileExists(base & "\syncthing-start.cmd") Then
  shell.Run """" & base & "\syncthing-start.cmd""", 0, True
End If

shell.Run "cmd /c node --no-warnings server.mjs", 0, False
WScript.Sleep 3000
shell.Run "http://127.0.0.1:4317"
