!macro customInstall
  ; Add a Start Menu shortcut for the uninstaller alongside the Lite City launcher.
  !ifndef DO_NOT_CREATE_START_MENU_SHORTCUT
    !ifdef MENU_FILENAME
      IfFileExists "$SMPROGRAMS\${MENU_FILENAME}\*.*" 0 +2
        CreateShortCut "$SMPROGRAMS\${MENU_FILENAME}\Uninstall ${PRODUCT_NAME}.lnk" "$INSTDIR\${UNINSTALL_FILENAME}" "" "$INSTDIR\${UNINSTALL_FILENAME}" 0
    !endif
  !endif
!macroend

!macro customUnInstall
  ; Remove the Start Menu uninstall shortcut so the category folder cleans up completely.
  !ifndef DO_NOT_CREATE_START_MENU_SHORTCUT
    !ifdef MENU_FILENAME
      Delete "$SMPROGRAMS\${MENU_FILENAME}\Uninstall ${PRODUCT_NAME}.lnk"
    !endif
  !endif

  ; During an interactive manual uninstall (never during self-updates or silent runs),
  ; let the player choose whether to also remove saved progress and local settings.
  ${ifNot} ${Silent}
  ${andIfNot} ${isUpdated}
    MessageBox MB_YESNO|MB_ICONQUESTION "Also remove saved Lite City progress and settings?" IDNO skip_user_data_cleanup
      ${if} $installMode == "all"
        SetShellVarContext current
      ${endif}
      RMDir /r "$APPDATA\${APP_FILENAME}"
      !ifdef APP_PRODUCT_FILENAME
        RMDir /r "$APPDATA\${APP_PRODUCT_FILENAME}"
      !endif
      !ifdef APP_PACKAGE_NAME
        RMDir /r "$APPDATA\${APP_PACKAGE_NAME}"
      !endif
      ${if} $installMode == "all"
        SetShellVarContext all
      ${endif}
    skip_user_data_cleanup:
  ${endif}
!macroend
