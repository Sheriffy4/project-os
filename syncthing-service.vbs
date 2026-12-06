Set fso = CreateObject("Scripting.FileSystemObject")
base = fso.GetParentFolderName(WScript.ScriptFullName)
Set shell = CreateObject("WScript.Shell")
shell.Run Chr(34) & base & "\syncthing-start.cmd" & Chr(34), 0, False
