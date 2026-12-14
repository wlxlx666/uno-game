Option Explicit
Dim sh, ps
Set sh = CreateObject("WScript.Shell")
ps = "powershell -NoProfile -WindowStyle Hidden -Command ""$ids = Get-NetTCPConnection -LocalPort 3000 -State Listen -ErrorAction SilentlyContinue | Select-Object -ExpandProperty OwningProcess -Unique; foreach ($procId in $ids) { Stop-Process -Id $procId -Force -ErrorAction SilentlyContinue }"""
sh.Run ps, 0, False
