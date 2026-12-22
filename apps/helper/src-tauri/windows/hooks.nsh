; TurantPhoto Helper installer hooks (pc-helper-build-spec.md §3). Goal: zero prompts after the single UAC "Yes".
;  - Pre-install: close a running Helper so updates never show "app is running" / "file in use".
;  - Firewall: allow inbound only for the Helper exe and only from the local subnet (same Wi-Fi), on every
;    profile. Windows often marks a new Wi-Fi "Public"; a Private-only rule then silently blocks the phone.
;  - Watchdog: a scheduled task re-launches the Helper (--hidden, no window) every 5 minutes if it is not
;    running; the single-instance guard makes it a no-op when it already runs. Logon start = autostart entry.

!macro NSIS_HOOK_PREINSTALL
  nsExec::Exec 'taskkill /F /T /IM turantphoto-helper.exe'
  Sleep 800
!macroend

!macro NSIS_HOOK_POSTINSTALL
  nsExec::Exec 'netsh advfirewall firewall delete rule name="TurantPhoto Helper"'
  nsExec::Exec 'netsh advfirewall firewall add rule name="TurantPhoto Helper" dir=in action=allow program="$INSTDIR\turantphoto-helper.exe" enable=yes profile=any remoteip=localsubnet protocol=TCP localport=47821-47830'
  nsExec::Exec 'netsh advfirewall firewall add rule name="TurantPhoto Helper" dir=in action=allow program="$INSTDIR\turantphoto-helper.exe" enable=yes profile=any remoteip=localsubnet protocol=UDP localport=5353'
  nsExec::Exec 'schtasks /Delete /TN "TurantPhoto Helper Watchdog" /F'
  nsExec::Exec 'schtasks /Create /TN "TurantPhoto Helper Watchdog" /TR "\"$INSTDIR\turantphoto-helper.exe\" --hidden" /SC MINUTE /MO 5 /RL LIMITED /F'
!macroend

!macro NSIS_HOOK_PREUNINSTALL
  nsExec::Exec 'schtasks /Delete /TN "TurantPhoto Helper Watchdog" /F'
  nsExec::Exec 'taskkill /F /T /IM turantphoto-helper.exe'
  Sleep 800
!macroend

!macro NSIS_HOOK_POSTUNINSTALL
  nsExec::Exec 'netsh advfirewall firewall delete rule name="TurantPhoto Helper"'
  ; Data (%LOCALAPPDATA%\TurantPhotoHelper\data: pairing, logs) is kept so a reinstall stays paired.
!macroend
