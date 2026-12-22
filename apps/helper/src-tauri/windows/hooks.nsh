; TurantPhoto Helper installer hooks (pc-helper-build-spec.md §3).
; Firewall: allow inbound ONLY on the Private profile, ONLY for the Helper exe.
; Per-user install may lack admin rights → netsh fails silently and Windows shows its own
; "Allow access" prompt on first launch instead (covered in the Hindi setup guide).

!macro NSIS_HOOK_POSTINSTALL
  nsExec::Exec 'netsh advfirewall firewall delete rule name="TurantPhoto Helper"'
  nsExec::Exec 'netsh advfirewall firewall add rule name="TurantPhoto Helper" dir=in action=allow program="$INSTDIR\turantphoto-helper.exe" profile=private enable=yes'
!macroend

!macro NSIS_HOOK_POSTUNINSTALL
  nsExec::Exec 'netsh advfirewall firewall delete rule name="TurantPhoto Helper"'
  ; Data (%LOCALAPPDATA%\TurantPhotoHelper\data: pairing, logs) is kept so a reinstall stays paired.
!macroend
