; Lets the device program's private network through Windows Firewall
; (openspec/changes/device-direct-path). The client installs per user, so
; adding the rule takes one UAC prompt. It is asked once, at install or the
; next update; declining is remembered. The rule name is checked by
; internal/mesh/firewall_windows.go. Uninstalling leaves the rule: removing
; it would need administrator rights again, and it only names this program.
!macro NSIS_HOOK_POSTINSTALL
  Push $0
  Push $1
  ReadRegStr $0 HKCU "Software\AnyPath" "FirewallAsked"
  ${If} $0 == ""
  ${AndIfNot} ${Silent}
    nsExec::Exec '"$SYSDIR\netsh.exe" advfirewall firewall show rule name=AnyPath-Device-Network'
    Pop $1
    ${If} $1 != 0
      WriteRegStr HKCU "Software\AnyPath" "FirewallAsked" "1"
      ; Rules Windows created when its own prompt was dismissed block the
      ; program, so its inbound rules are replaced.
      ExecShellWait "runas" "$SYSDIR\cmd.exe" '/c netsh advfirewall firewall delete rule name=all dir=in program="$INSTDIR\anypath-agent.exe" & netsh advfirewall firewall add rule name=AnyPath-Device-Network dir=in action=allow program="$INSTDIR\anypath-agent.exe" protocol=udp profile=any enable=yes' SW_HIDE
    ${EndIf}
  ${EndIf}
  Pop $1
  Pop $0
!macroend
