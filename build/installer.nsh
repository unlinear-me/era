!macro customUnInstall
  DetailPrint "Stopping any running era processes..."
  nsExec::Exec 'taskkill /F /IM era.exe /T'
  Sleep 500

  DetailPrint "Cleaning up Windows autostart entries..."
  DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "me.unlinear.era"

  DetailPrint "Cleaning up era temporary cache..."
  SetShellVarContext current
  RMDir /r "$LOCALAPPDATA\era"
  RMDir /r "$LOCALAPPDATA\era-updater"

  IfSilent keepData
  MessageBox MB_YESNO|MB_ICONQUESTION "Do you want to completely delete your era database, activity logs, and settings?" IDNO keepData
  DetailPrint "Purging era user data, databases, and logs..."
  RMDir /r "$APPDATA\era"

keepData:
  DetailPrint "Cleaning up era registry keys..."
  DeleteRegKey HKCU "Software\era"
!macroend
