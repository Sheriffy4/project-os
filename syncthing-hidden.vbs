' Starts a console program with a hidden window.
' Usage: wscript.exe syncthing-hidden.vbs "C:\path\syncthing.exe" serve --home=... --gui-address=... --no-browser
Set shell = CreateObject("WScript.Shell")
If WScript.Arguments.Count = 0 Then WScript.Quit 1
command = ""
For i = 0 To WScript.Arguments.Count - 1
  arg = WScript.Arguments(i)
  If InStr(arg, " ") > 0 Then arg = """" & arg & """"
  command = command & arg & " "
Next
shell.Run command, 0, False
