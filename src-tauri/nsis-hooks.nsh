; #179: third-party formats are Open With candidates, never default associations.
!macro OpenDraftRegisterAlternative EXT
  WriteRegStr SHCTX "Software\Classes\OpenDraft.Alternative.${EXT}" "" "${PRODUCTNAME} ${EXT} document"
  WriteRegStr SHCTX "Software\Classes\OpenDraft.Alternative.${EXT}\shell\open\command" "" '$\"$INSTDIR\${MAINBINARYNAME}.exe$\" $\"%1$\"'
  WriteRegStr SHCTX "Software\Classes\.${EXT}\OpenWithProgids" "OpenDraft.Alternative.${EXT}" ""
!macroend

!macro OpenDraftUnregisterAlternative EXT
  Push $R8
  ReadRegStr $R8 SHCTX "Software\Classes\OpenDraft.Alternative.${EXT}\shell\open\command" ""
  ${If} $R8 == '$\"$INSTDIR\${MAINBINARYNAME}.exe$\" $\"%1$\"'
    DeleteRegValue SHCTX "Software\Classes\.${EXT}\OpenWithProgids" "OpenDraft.Alternative.${EXT}"
    DeleteRegKey SHCTX "Software\Classes\OpenDraft.Alternative.${EXT}"
  ${EndIf}
  Pop $R8
!macroend

; The Explorer preview handler (preview/), built by preview/build-windows.ps1.
; preview.wxs makes the same entries for the .msi. The extensions are registered
; under SystemFileAssociations, which Windows reads only when the app that owns
; the file type has no preview of its own.
!define OPENDRAFT_PREVIEW_DLL "${__FILEDIR__}\preview\dist\opendraft_preview.dll"
!define OPENDRAFT_PREVIEW_CLSID "{CFBBF984-DCF2-409A-B2E4-116BA66C01D9}"
!define OPENDRAFT_PREVIEW_NAME "OpenDraft script preview"
!define OPENDRAFT_PREVIEW_HANDLERS "Software\Microsoft\Windows\CurrentVersion\PreviewHandlers"

!macro OpenDraftRegisterPreview EXT
  Push $R8
  ReadRegStr $R8 SHCTX "Software\Classes\SystemFileAssociations\.${EXT}\shellex\{8895b1c6-b41f-4c1c-a562-0d564250836f}" ""
  ${If} $R8 == ""
    WriteRegStr SHCTX "Software\Classes\SystemFileAssociations\.${EXT}\shellex\{8895b1c6-b41f-4c1c-a562-0d564250836f}" "" "${OPENDRAFT_PREVIEW_CLSID}"
  ${EndIf}
  Pop $R8
!macroend

!macro OpenDraftUnregisterPreview EXT
  Push $R8
  ReadRegStr $R8 SHCTX "Software\Classes\SystemFileAssociations\.${EXT}\shellex\{8895b1c6-b41f-4c1c-a562-0d564250836f}" ""
  ${If} $R8 == "${OPENDRAFT_PREVIEW_CLSID}"
    DeleteRegKey SHCTX "Software\Classes\SystemFileAssociations\.${EXT}\shellex\{8895b1c6-b41f-4c1c-a562-0d564250836f}"
    DeleteRegKey /ifempty SHCTX "Software\Classes\SystemFileAssociations\.${EXT}\shellex"
    DeleteRegKey /ifempty SHCTX "Software\Classes\SystemFileAssociations\.${EXT}"
  ${EndIf}
  Pop $R8
!macroend

; Explorer keeps the DLL loaded while a preview is open. A loaded DLL cannot be
; overwritten, but it can be renamed out of the way.
!macro OpenDraftRemovePreviewFile
  Delete "$INSTDIR\opendraft_preview.old"
  ${If} ${FileExists} "$INSTDIR\opendraft_preview.dll"
    Rename "$INSTDIR\opendraft_preview.dll" "$INSTDIR\opendraft_preview.old"
    Delete /REBOOTOK "$INSTDIR\opendraft_preview.old"
  ${EndIf}
!macroend

!macro OpenDraftInstallPreview
  !insertmacro OpenDraftRemovePreviewFile
  File "/oname=$INSTDIR\opendraft_preview.dll" "${OPENDRAFT_PREVIEW_DLL}"
  WriteRegStr SHCTX "Software\Classes\CLSID\${OPENDRAFT_PREVIEW_CLSID}" "" "${OPENDRAFT_PREVIEW_NAME}"
  ; Windows' own host process for 64-bit previews.
  WriteRegStr SHCTX "Software\Classes\CLSID\${OPENDRAFT_PREVIEW_CLSID}" "AppID" "{6d2b5079-2f0b-48dd-ab7f-97cec514d30b}"
  WriteRegStr SHCTX "Software\Classes\CLSID\${OPENDRAFT_PREVIEW_CLSID}\InprocServer32" "" "$INSTDIR\opendraft_preview.dll"
  WriteRegStr SHCTX "Software\Classes\CLSID\${OPENDRAFT_PREVIEW_CLSID}\InprocServer32" "ThreadingModel" "Apartment"
  WriteRegStr SHCTX "${OPENDRAFT_PREVIEW_HANDLERS}" "${OPENDRAFT_PREVIEW_CLSID}" "${OPENDRAFT_PREVIEW_NAME}"
  !insertmacro OpenDraftRegisterPreview odraft
  !insertmacro OpenDraftRegisterPreview fdx
  !insertmacro OpenDraftRegisterPreview fadein
  !insertmacro OpenDraftRegisterPreview fountain
  !insertmacro OpenDraftRegisterPreview osf
  !insertmacro OpenDraftRegisterPreview highland
  !insertmacro OpenDraftRegisterPreview wdz
  !insertmacro OpenDraftRegisterPreview celtx
!macroend

!macro OpenDraftUninstallPreview
  !insertmacro OpenDraftUnregisterPreview odraft
  !insertmacro OpenDraftUnregisterPreview fdx
  !insertmacro OpenDraftUnregisterPreview fadein
  !insertmacro OpenDraftUnregisterPreview fountain
  !insertmacro OpenDraftUnregisterPreview osf
  !insertmacro OpenDraftUnregisterPreview highland
  !insertmacro OpenDraftUnregisterPreview wdz
  !insertmacro OpenDraftUnregisterPreview celtx
  DeleteRegValue SHCTX "${OPENDRAFT_PREVIEW_HANDLERS}" "${OPENDRAFT_PREVIEW_CLSID}"
  DeleteRegKey SHCTX "Software\Classes\CLSID\${OPENDRAFT_PREVIEW_CLSID}"
  !insertmacro OpenDraftRemovePreviewFile
!macroend

; #179: OpenDraft 2.8.0 and earlier registered every supported extension with
; Tauri's APP_ASSOCIATE, under a class named after the extension itself (".txt"
; -> class "txt"), making OpenDraft the default and keeping the previous
; default in "<ext>_backup". An update (/UPDATE, the auto-updater's path) or a
; reinstall that keeps the old version never runs the old uninstaller, so those
; registrations outlived the change that stopped making them. This puts the
; previous default back and removes the old class — only where the class's
; open command is still exactly the one that installer wrote for this copy of
; OpenDraft, so another application's class of the same name is left alone.
!macro OpenDraftRemoveLegacyAssociation EXT WINDOWSDEFAULT
  Push $R0
  Push $R1
  Push $R2
  ReadRegStr $R0 SHCTX "Software\Classes\${EXT}\shell\open\command" ""
  ${If} $R0 == '$INSTDIR\${MAINBINARYNAME}.exe $\"%1$\"'
    ReadRegStr $R1 SHCTX "Software\Classes\.${EXT}" ""
    ${If} $R1 == "${EXT}"
      ReadRegStr $R2 SHCTX "Software\Classes\.${EXT}" "${EXT}_backup"
      ; A reinstall over itself backed up OpenDraft's own class, losing the
      ; real previous default; fall back to Windows' own where it has one.
      ${If} $R2 == "${EXT}"
        StrCpy $R2 ""
      ${EndIf}
      ${If} $R2 == ""
        StrCpy $R2 "${WINDOWSDEFAULT}"
      ${EndIf}
      ${If} $R2 == ""
        DeleteRegValue SHCTX "Software\Classes\.${EXT}" ""
      ${Else}
        WriteRegStr SHCTX "Software\Classes\.${EXT}" "" "$R2"
      ${EndIf}
    ${EndIf}
    DeleteRegValue SHCTX "Software\Classes\.${EXT}" "${EXT}_backup"
    DeleteRegKey SHCTX "Software\Classes\${EXT}"
  ${EndIf}
  Pop $R2
  Pop $R1
  Pop $R0
!macroend

!macro OpenDraftRemoveLegacyAssociations
  !insertmacro OpenDraftRemoveLegacyAssociation fdx ""
  !insertmacro OpenDraftRemoveLegacyAssociation fadein ""
  !insertmacro OpenDraftRemoveLegacyAssociation fountain ""
  !insertmacro OpenDraftRemoveLegacyAssociation osf ""
  !insertmacro OpenDraftRemoveLegacyAssociation highland ""
  !insertmacro OpenDraftRemoveLegacyAssociation wdz ""
  !insertmacro OpenDraftRemoveLegacyAssociation celtx ""
  !insertmacro OpenDraftRemoveLegacyAssociation txt "txtfile"
  ; Tell Explorer the associations changed.
  System::Call "shell32::SHChangeNotify(i,i,i,i) (0x08000000, 0x1000, 0, 0)"
!macroend

!macro NSIS_HOOK_PREINSTALL
!macroend
!macro NSIS_HOOK_POSTINSTALL
  ; Ahead of the cleanup below, which tells Explorer that file types changed.
  ; A release whose preview failed to build has no DLL and goes on without it
  ; (.github/scripts/build-system-preview.mjs).
  !if /FileExists "${OPENDRAFT_PREVIEW_DLL}"
    !insertmacro OpenDraftInstallPreview
  !endif
  !insertmacro OpenDraftRemoveLegacyAssociations
  !insertmacro OpenDraftRegisterAlternative fdx
  !insertmacro OpenDraftRegisterAlternative fadein
  !insertmacro OpenDraftRegisterAlternative fountain
  !insertmacro OpenDraftRegisterAlternative osf
  !insertmacro OpenDraftRegisterAlternative highland
  !insertmacro OpenDraftRegisterAlternative wdz
  !insertmacro OpenDraftRegisterAlternative celtx
!macroend
!macro NSIS_HOOK_PREUNINSTALL
  !insertmacro OpenDraftUninstallPreview
  !insertmacro OpenDraftRemoveLegacyAssociations
  !insertmacro OpenDraftUnregisterAlternative fdx
  !insertmacro OpenDraftUnregisterAlternative fadein
  !insertmacro OpenDraftUnregisterAlternative fountain
  !insertmacro OpenDraftUnregisterAlternative osf
  !insertmacro OpenDraftUnregisterAlternative highland
  !insertmacro OpenDraftUnregisterAlternative wdz
  !insertmacro OpenDraftUnregisterAlternative celtx
!macroend
!macro NSIS_HOOK_POSTUNINSTALL
!macroend
