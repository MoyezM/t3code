!include "StrFunc.nsh"
!ifdef BUILD_UNINSTALLER
  ${UnStrRep}
  !define T3StrRep '${UnStrRep}'
!else
  ${StrRep}
  !define T3StrRep '${StrRep}'
  Var t3AppWasRunning
  Var m3OldDesktopLinkRemoved
!endif

# M3 Code fork. Builds up to 0.1.1096 used T3 Code's app id, and so its uninstall entry and install
# folder: on one computer, each app's installer removed the other. This is that shared id's entry.
!define M3_OLD_GUID "e9197887-efb3-55e0-985e-d6d3b5dd594a"
!define M3_OLD_UNINSTALL_KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\${M3_OLD_GUID}"

# The template makes a desktop shortcut on a first install, and for the new id this is one.
!macro customInit
  StrCpy $m3OldDesktopLinkRemoved 0
  Push $0
  ReadRegStr $0 HKCU "${M3_OLD_UNINSTALL_KEY}" "DisplayName"
  StrCpy $0 $0 7
  ${If} $0 == "M3 Code"
  ${AndIfNot} ${FileExists} "$DESKTOP\${SHORTCUT_NAME}.lnk"
    StrCpy $m3OldDesktopLinkRemoved 1
  ${EndIf}
  Pop $0
!macroend

# Removes the copy such a build left. An entry that T3 Code's installer wrote is never touched. When the
# old copy cannot be removed its entry stays, and the next update tries again.
!macro removeOldM3CodeCopy
  Push $0
  Push $1
  Push $2
  Push $3
  Push $4
  ReadRegStr $0 HKCU "${M3_OLD_UNINSTALL_KEY}" "DisplayName"
  StrCpy $0 $0 7
  ReadRegStr $1 HKCU "${M3_OLD_UNINSTALL_KEY}" "UninstallString"
  ReadRegStr $2 HKCU "Software\${M3_OLD_GUID}" "InstallLocation"
  ${If} $0 == "M3 Code"
  ${AndIf} $1 != ""
  ${AndIf} $2 != ""
  ${AndIf} $2 != $INSTDIR
    !insertmacro GetInQuotes $1 "$1"
    # Same-named shortcuts already point at the new copy. Its uninstaller removes any others.
    StrCpy $3 ""
    ReadRegStr $0 HKCU "Software\${M3_OLD_GUID}" "ShortcutName"
    ${If} $0 == "${SHORTCUT_NAME}"
      StrCpy $3 "--keep-shortcuts"
      ${If} ${FileExists} "$QUICKLAUNCH\User Pinned\TaskBar\${SHORTCUT_NAME}.lnk"
        CreateShortCut "$QUICKLAUNCH\User Pinned\TaskBar\${SHORTCUT_NAME}.lnk" "$appExe" "" "$appExe" 0 "" "" "${APP_DESCRIPTION}"
      ${EndIf}
    ${EndIf}
    ${If} $m3OldDesktopLinkRemoved == 1
      Delete "$newDesktopLink"
    ${EndIf}
    # Run a copy: the uninstaller deletes the folder it is in.
    CopyFiles /SILENT "$1" "$PLUGINSDIR\old-m3-code.exe"
    StrCpy $4 0
    ${Do}
      IntOp $4 $4 + 1
      ClearErrors
      StrCpy $0 1
      ExecWait '"$PLUGINSDIR\old-m3-code.exe" /S /KEEP_APP_DATA /currentuser $3 --updated _?=$2' $0
      ${If} $0 == 0
      ${OrIf} $4 >= 5
        ${ExitDo}
      ${EndIf}
      Sleep 1000
    ${Loop}
    ClearErrors
  ${EndIf}
  Pop $4
  Pop $3
  Pop $2
  Pop $1
  Pop $0
!macroend

!macro customAppRunningMessages
  !ifndef BUILD_UNINSTALLER
    StrCpy $t3AppWasRunning 1
  !endif
  Push $0
  Push $1
  ${If} $IsPowerShellAvailable == 0
    System::Call 'kernel32::SetEnvironmentVariable(t "T3CODE_INSTALL_DIR", t "$INSTDIR")'
    nsExec::ExecToStack /TIMEOUT=${POWERSHELL_TIMEOUT_MS} `"$PowerShellPath" -NoProfile -NonInteractive -C "Get-CimInstance -ClassName Win32_Process | Where-Object { $$_.ExecutablePath -and [IO.Path]::GetDirectoryName($$_.ExecutablePath) -eq $$env:T3CODE_INSTALL_DIR } | ForEach-Object { [IO.Path]::GetFileNameWithoutExtension($$_.ExecutablePath) } | Where-Object { $$_ -in 'M3 Code (Alpha)', 'M3 Code (Beta)', 'M3 Code (Nightly)' } | Select-Object -First 1 | ForEach-Object { [Console]::Write($$_) }"`
    Pop $0
    Pop $1
    System::Call 'kernel32::SetEnvironmentVariable(t "T3CODE_INSTALL_DIR", p 0)'
    ${If} $0 == 0
      ${If} $1 == "M3 Code (Alpha)"
      ${OrIf} $1 == "M3 Code (Beta)"
      ${OrIf} $1 == "M3 Code (Nightly)"
        ${T3StrRep} $appRunningMessage $appRunningMessage "${PRODUCT_NAME}" $1
        ${T3StrRep} $appClosingMessage $appClosingMessage "${PRODUCT_NAME}" $1
        ${T3StrRep} $appCannotBeClosedMessage $appCannotBeClosedMessage "${PRODUCT_NAME}" $1
      ${EndIf}
    ${EndIf}
  ${EndIf}
  Pop $1
  Pop $0
!macroend

!macro customInstall
  !insertmacro removeOldM3CodeCopy
  !ifndef DO_NOT_CREATE_START_MENU_SHORTCUT
    ${IfNot} ${FileExists} "$newStartMenuLink"
      !insertmacro createMenuDirectory
      CreateShortCut "$newStartMenuLink" "$appExe" "" "$appExe" 0 "" "" "${APP_DESCRIPTION}"
      ClearErrors
    ${EndIf}
    # The template keeps existing shortcuts as they are. Without the app ID, the taskbar shows the
    # running window apart from its pin. A pin is a copy, so repairing the Start Menu does not reach it.
    WinShell::SetLnkAUMI "$newStartMenuLink" "${APP_ID}"
    ${If} ${FileExists} "$QUICKLAUNCH\User Pinned\TaskBar\${SHORTCUT_NAME}.lnk"
      WinShell::SetLnkAUMI "$QUICKLAUNCH\User Pinned\TaskBar\${SHORTCUT_NAME}.lnk" "${APP_ID}"
    ${EndIf}
  !endif

  # The template relaunches after a silent install only with --force-run, which WinGet does not pass.
  ${If} ${Silent}
  ${AndIfNot} ${isForceRun}
  ${AndIf} $t3AppWasRunning == 1
    HideWindow
    ${StdUtils.ExecShellAsUser} $0 "$launchLink" "open" ""
  ${EndIf}
!macroend
