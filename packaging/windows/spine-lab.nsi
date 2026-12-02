Unicode true
SetCompressor /SOLID lzma
SetCompressorDictSize 64

!include "MUI2.nsh"
!include "x64.nsh"
!include "FileFunc.nsh"

!ifndef APP_VERSION
  !define APP_VERSION "0.1.0"
!endif
!ifndef STAGE_DIR
  !define STAGE_DIR "dist\SpineLab-windows-x64"
!endif
!ifndef OUTFILE
  !define OUTFILE "dist\SpineLab-${APP_VERSION}-windows-x64-setup.exe"
!endif

!define APP_NAME "Spine Lab"
!define APP_EXE "spine-lab.exe"
!define APP_PUBLISHER "Spine Lab"
!define APP_PROGID "SpineLab.Project"
!define APP_UNINSTALL_KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\SpineLab"
!define WEBVIEW2_CLIENT "{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}"
!define WEBVIEW2_DOWNLOAD "https://developer.microsoft.com/microsoft-edge/webview2/"

Name "${APP_NAME}"
OutFile "${OUTFILE}"
InstallDir "$PROGRAMFILES64\Spine Lab"
InstallDirRegKey HKLM "Software\SpineLab" "InstallDir"
RequestExecutionLevel admin
BrandingText "${APP_NAME} · Windows 安装程序"
ShowInstDetails show
ShowUninstDetails show

VIProductVersion "${APP_VERSION}.0"
VIAddVersionKey /LANG=2052 "ProductName" "${APP_NAME}"
VIAddVersionKey /LANG=2052 "CompanyName" "${APP_PUBLISHER}"
VIAddVersionKey /LANG=2052 "FileDescription" "${APP_NAME} 安装程序"
VIAddVersionKey /LANG=2052 "FileVersion" "${APP_VERSION}"
VIAddVersionKey /LANG=2052 "ProductVersion" "${APP_VERSION}"
VIAddVersionKey /LANG=2052 "LegalCopyright" "Copyright (c) Spine Lab"

!define MUI_ICON "${STAGE_DIR}\icon.ico"
!define MUI_UNICON "${STAGE_DIR}\icon.ico"
!define MUI_WELCOMEFINISHPAGE_BITMAP "${STAGE_DIR}\welcome.bmp"
!define MUI_HEADERIMAGE
!define MUI_HEADERIMAGE_BITMAP "${STAGE_DIR}\header.bmp"
!define MUI_HEADERIMAGE_RIGHT
!define MUI_ABORTWARNING
!define MUI_WELCOMEPAGE_TITLE "安装 Spine Lab"
!define MUI_WELCOMEPAGE_TEXT "Spine Lab 可以把 .spine 工程拖进窗口，直接预览动作、播放速度和皮肤换装。$\r$\n$\r$\n安装程序会创建开始菜单和桌面快捷方式，并可选关联 .spine 工程文件。$\r$\n$\r$\n点击“下一步”继续。"
!define MUI_DIRECTORYPAGE_TEXT_TOP "请选择 Spine Lab 的安装位置。建议保留默认路径。"
!define MUI_FINISHPAGE_TITLE "Spine Lab 安装完成"
!define MUI_FINISHPAGE_TEXT "Spine Lab 已安装，可以从开始菜单或桌面快捷方式启动。$\r$\n$\r$\n首次打开如果 Windows SmartScreen 提示未知发布者，请核对文件来源后选择“仍要运行”。"
!define MUI_FINISHPAGE_SHOWREADME "$INSTDIR\README.txt"
!define MUI_FINISHPAGE_SHOWREADME_TEXT "查看使用说明"
!define MUI_FINISHPAGE_SHOWREADME_NOTCHECKED

!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH

!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_UNPAGE_FINISH

!insertmacro MUI_LANGUAGE "SimpChinese"

Var WebView2Version
Var WebView2Result
Var VCRuntimeResult

Function CheckVCRuntime
  SetRegView 64
  ReadRegDWORD $0 HKLM "SOFTWARE\Microsoft\VisualStudio\14.0\VC\Runtimes\x64" "Installed"
  StrCmp $0 "1" found

  Push "0"
  Return

found:
  Push "1"
FunctionEnd

Function EnsureVCRuntime
  Call CheckVCRuntime
  Pop $VCRuntimeResult
  StrCmp $VCRuntimeResult "1" done

  DetailPrint "正在安装 Microsoft Visual C++ 2015-2022 运行库..."
  InitPluginsDir
  File /oname=$PLUGINSDIR\VC_redist.x64.exe "${STAGE_DIR}\VC_redist.x64.exe"
  ExecWait '"$PLUGINSDIR\VC_redist.x64.exe" /install /quiet /norestart' $VCRuntimeResult
  DetailPrint "VC++ 运行库安装程序退出代码：$VCRuntimeResult"

  Call CheckVCRuntime
  Pop $VCRuntimeResult
  StrCmp $VCRuntimeResult "1" done

  MessageBox MB_OK|MB_ICONSTOP "Microsoft Visual C++ 2015-2022 运行库安装失败（退出代码 $VCRuntimeResult）。$\r$\n$\r$\n请先安装 VC_redist.x64.exe，然后重新运行 Spine Lab 安装程序。"
  Abort

done:
FunctionEnd

Function CheckWebView2
  SetRegView 64

  ReadRegStr $WebView2Version HKLM "SOFTWARE\Microsoft\EdgeUpdate\Clients\${WEBVIEW2_CLIENT}" "pv"
  StrCmp $WebView2Version "" 0 found

  ReadRegStr $WebView2Version HKLM "SOFTWARE\WOW6432Node\Microsoft\EdgeUpdate\Clients\${WEBVIEW2_CLIENT}" "pv"
  StrCmp $WebView2Version "" 0 found

  ReadRegStr $WebView2Version HKCU "Software\Microsoft\EdgeUpdate\Clients\${WEBVIEW2_CLIENT}" "pv"
  StrCmp $WebView2Version "" 0 found

  Push "0"
  Return

found:
  Push "1"
FunctionEnd

Function EnsureWebView2
  Call CheckWebView2
  Pop $WebView2Result
  StrCmp $WebView2Result "1" done

  DetailPrint "正在安装 Microsoft Edge WebView2 Runtime..."
  InitPluginsDir
  File /oname=$PLUGINSDIR\MicrosoftEdgeWebView2Setup.exe "${STAGE_DIR}\MicrosoftEdgeWebView2Setup.exe"
  ExecWait '"$PLUGINSDIR\MicrosoftEdgeWebView2Setup.exe" /silent /install' $WebView2Result
  DetailPrint "WebView2 安装程序退出代码：$WebView2Result"

  Call CheckWebView2
  Pop $WebView2Result
  StrCmp $WebView2Result "1" done

  MessageBox MB_OK|MB_ICONEXCLAMATION "Microsoft Edge WebView2 Runtime 未能自动安装。$\r$\n$\r$\nSpine Lab 仍会完成安装，但预览区域可能显示空白。请稍后从以下地址安装 WebView2 Runtime：$\r$\n${WEBVIEW2_DOWNLOAD}"

done:
FunctionEnd

Function .onInit
  ${IfNot} ${RunningX64}
    MessageBox MB_OK|MB_ICONSTOP "Spine Lab 仅支持 64 位 Windows 10/11。"
    Abort
  ${EndIf}

  SetRegView 64
  SetShellVarContext all
FunctionEnd

Section "Spine Lab" SecMain
  SetShellVarContext all
  SetRegView 64

  Call EnsureVCRuntime
  Call EnsureWebView2

  SetOutPath "$INSTDIR"
  File "${STAGE_DIR}\${APP_EXE}"
  File /oname=icon.ico "${STAGE_DIR}\icon.ico"
  File /oname=README.txt "${STAGE_DIR}\README.txt"
  WriteUninstaller "$INSTDIR\Uninstall.exe"

  CreateDirectory "$SMPROGRAMS\Spine Lab"
  CreateShortcut "$SMPROGRAMS\Spine Lab\Spine Lab.lnk" "$INSTDIR\${APP_EXE}" "" "$INSTDIR\icon.ico" 0
  CreateShortcut "$SMPROGRAMS\Spine Lab\卸载 Spine Lab.lnk" "$INSTDIR\Uninstall.exe"
  Delete "$DESKTOP\Spine Lab.lnk"
  CreateShortcut "$DESKTOP\Spine Lab.lnk" "$INSTDIR\${APP_EXE}" "" "$INSTDIR\icon.ico" 0

  WriteRegStr HKLM "Software\SpineLab" "InstallDir" "$INSTDIR"
  WriteRegStr HKLM "Software\SpineLab\Capabilities" "ApplicationName" "${APP_NAME}"
  WriteRegStr HKLM "Software\SpineLab\Capabilities" "ApplicationDescription" "Spine 工程动作与换装预览工具"
  WriteRegStr HKLM "Software\SpineLab\Capabilities\FileAssociations" ".spine" "${APP_PROGID}"
  WriteRegStr HKLM "Software\RegisteredApplications" "${APP_NAME}" "Software\SpineLab\Capabilities"

  WriteRegStr HKLM "Software\Classes\${APP_PROGID}" "" "Spine 工程"
  WriteRegStr HKLM "Software\Classes\${APP_PROGID}" "FriendlyTypeName" "Spine 工程"
  WriteRegStr HKLM "Software\Classes\${APP_PROGID}\DefaultIcon" "" "$INSTDIR\icon.ico,0"
  WriteRegStr HKLM "Software\Classes\${APP_PROGID}\shell\open\command" "" '"$INSTDIR\${APP_EXE}" "%1"'
  WriteRegStr HKLM "Software\Classes\.spine\OpenWithProgids" "${APP_PROGID}" ""
  WriteRegStr HKLM "Software\Microsoft\Windows\CurrentVersion\App Paths\${APP_EXE}" "" "$INSTDIR\${APP_EXE}"
  WriteRegStr HKLM "Software\Microsoft\Windows\CurrentVersion\App Paths\${APP_EXE}" "Path" "$INSTDIR"

  ReadRegStr $0 HKLM "Software\Classes\.spine" ""
  StrCmp $0 "" 0 +2
    WriteRegStr HKLM "Software\Classes\.spine" "" "${APP_PROGID}"

  WriteRegStr HKLM "${APP_UNINSTALL_KEY}" "DisplayName" "${APP_NAME}"
  WriteRegStr HKLM "${APP_UNINSTALL_KEY}" "DisplayVersion" "${APP_VERSION}"
  WriteRegStr HKLM "${APP_UNINSTALL_KEY}" "Publisher" "${APP_PUBLISHER}"
  WriteRegStr HKLM "${APP_UNINSTALL_KEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKLM "${APP_UNINSTALL_KEY}" "DisplayIcon" "$INSTDIR\icon.ico,0"
  WriteRegStr HKLM "${APP_UNINSTALL_KEY}" "UninstallString" '"$INSTDIR\Uninstall.exe"'
  WriteRegStr HKLM "${APP_UNINSTALL_KEY}" "QuietUninstallString" '"$INSTDIR\Uninstall.exe" /S'
  WriteRegDWORD HKLM "${APP_UNINSTALL_KEY}" "NoModify" 1
  WriteRegDWORD HKLM "${APP_UNINSTALL_KEY}" "NoRepair" 1

  ${GetSize} "$INSTDIR" "/S=0K" $0 $1 $2
  IntFmt $0 "0x%08X" $0
  WriteRegDWORD HKLM "${APP_UNINSTALL_KEY}" "EstimatedSize" "$0"
SectionEnd

Section "Uninstall"
  SetShellVarContext all
  SetRegView 64

  Delete "$DESKTOP\Spine Lab.lnk"
  Delete "$SMPROGRAMS\Spine Lab\Spine Lab.lnk"
  Delete "$SMPROGRAMS\Spine Lab\卸载 Spine Lab.lnk"
  RMDir "$SMPROGRAMS\Spine Lab"

  DeleteRegValue HKLM "Software\RegisteredApplications" "${APP_NAME}"
  DeleteRegKey HKLM "Software\SpineLab"

  ReadRegStr $0 HKLM "Software\Classes\.spine" ""
  StrCmp $0 "${APP_PROGID}" 0 +2
    DeleteRegValue HKLM "Software\Classes\.spine" ""
  DeleteRegValue HKLM "Software\Classes\.spine\OpenWithProgids" "${APP_PROGID}"
  DeleteRegKey HKLM "Software\Classes\${APP_PROGID}"
  DeleteRegKey HKLM "Software\Microsoft\Windows\CurrentVersion\App Paths\${APP_EXE}"
  DeleteRegKey HKLM "${APP_UNINSTALL_KEY}"

  Delete "$INSTDIR\spine-lab.exe"
  Delete "$INSTDIR\icon.ico"
  Delete "$INSTDIR\README.txt"
  Delete "$INSTDIR\Uninstall.exe"
  RMDir "$INSTDIR"
SectionEnd
