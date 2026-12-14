Option Explicit
Dim sh, fso, dir, nodeExe, p, cand
Set sh = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")
dir = fso.GetParentFolderName(WScript.ScriptFullName)
sh.CurrentDirectory = dir

nodeExe = "node.exe"
For Each p In Split(sh.Environment("PROCESS")("PATH"), ";")
  p = Trim(Replace(p, """", ""))
  If Len(p) > 0 Then
    cand = fso.BuildPath(p, "node.exe")
    If fso.FileExists(cand) Then
      nodeExe = cand
      Exit For
    End If
  End If
Next

sh.Run """" & nodeExe & """ server.js --open", 0, False
