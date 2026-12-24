; Installe aussi le module de segmentation si ses paquets « Segmentation-*.7z » sont à côté de l'installateur.
!if /FileExists "${BUILD_RESOURCES_DIR}\paquets.nsh"
  !include "${BUILD_RESOURCES_DIR}\paquets.nsh"
  !define AVEC_SEGMENTATION
!endif

!ifndef BUILD_UNINSTALLER
  Var segEtat ; ok | absent | abime
  Var segFichier
  Var segTaille
!endif

!macro verifierPaquet NOM TAILLE
  ${If} $segEtat == "ok"
    ${If} ${FileExists} "$EXEDIR\${NOM}"
      FileOpen $segFichier "$EXEDIR\${NOM}" r
      FileSeek $segFichier 0 END $segTaille
      FileClose $segFichier
      ${If} $segTaille != ${TAILLE}
        StrCpy $segEtat "abime"
      ${EndIf}
    ${Else}
      StrCpy $segEtat "absent"
    ${EndIf}
  ${EndIf}
!macroend
!macro extrairePaquet NOM TAILLE
  DetailPrint "Segmentation des organes : ${NOM}"
  Nsis7z::ExtractWithDetails "$EXEDIR\${NOM}" "Segmentation des organes : %s"
!macroend

!macro customInit
  !ifdef AVEC_SEGMENTATION
    StrCpy $segEtat "ok"
    !insertmacro paquetsSegmentation verifierPaquet
    ${If} $segEtat != "ok"
      MessageBox MB_YESNO|MB_ICONEXCLAMATION "Les cinq fichiers « Segmentation-….7z » sont absents ou incomplets. Ils doivent être dans le même dossier que cet installateur.$\n$\nContinuer sans la segmentation des organes ?" /SD IDYES IDYES +2
      Quit
    ${EndIf}
  !endif
!macroend

!macro customInstall
  ; Pas de mise à jour automatique : on ne garde pas la copie de l'installateur (120 Mo).
  RMDir /r "$LOCALAPPDATA\mouadox-dicom-app-updater"
  !ifdef AVEC_SEGMENTATION
    ${If} $segEtat == "ok"
      ${GetRoot} "$INSTDIR" $R0
      ${DriveSpace} "$R0\" "/D=F /S=M" $R1
      ${If} $R1 < 8000
        MessageBox MB_OK|MB_ICONEXCLAMATION "Il faut 8 Go libres sur $R0 pour la segmentation des organes. L'application est installée sans elle : libère de la place, puis relance l'installateur." /SD IDOK
      ${Else}
        SetOutPath "$INSTDIR\resources"
        !insertmacro paquetsSegmentation extrairePaquet
        SetOutPath "$INSTDIR"
      ${EndIf}
    ${EndIf}
  !endif
!macroend
!macro customUnInstall
  RMDir /r "$LOCALAPPDATA\mouadox-dicom-app-updater"
!macroend
