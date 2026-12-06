' Starts Project OS, Syncthing and the tray icon without console windows.
' Usage: wscript.exe project-os.vbs [/nobrowser]
Set fso = CreateObject("Scripting.FileSystemObject")
base = fso.GetParentFolderName(WScript.ScriptFullName)
Set shell = CreateObject("WScript.Shell")
shell.CurrentDirectory = base

Dim openBrowser
openBrowser = True
If WScript.Arguments.Count > 0 Then
  If LCase(WScript.Arguments(0)) = "/nobrowser" Then openBrowser = False
End If

If fso.FileExists(base & "\syncthing-start.cmd") Then
  shell.Run """" & base & "\syncthing-start.cmd""", 0, True
End If

shell.Run "cmd /c node --no-warnings server.mjs", 0, False

If fso.FileExists(base & "\tray-start.vbs") Then
  shell.Run """" & base & "\tray-start.vbs""", 0, False
End If

WScript.Sleep 3000
If openBrowser Then shell.Run "http://127.0.0.1:4317"
