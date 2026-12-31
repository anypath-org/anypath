// Global hotkeys while a menu is open, on real macOS (macos-hotkeys.test.sh).
//   menu            shows a menu of a menu bar icon until it is closed
//   listen [menu]   reports hotkeys, menu notifications and key states; with
//                   "menu" it also opens a menu of its own
//   press           presses Command+Shift+9
//   windows         lists windows above ordinary ones
import AppKit
import Carbon

setvbuf(stdout, nil, _IONBF, 0)
let start = Date()
func say(_ s: String) { print(String(format: "%.2f ", Date().timeIntervalSince(start)) + s) }

final class Menu: NSObject, NSApplicationDelegate, NSMenuDelegate {
  var item: NSStatusItem!
  func open() {
    item = NSStatusBar.system.statusItem(withLength: NSStatusItem.squareLength)
    item.button!.title = "M"
    let m = NSMenu()
    m.delegate = self
    for t in ["One", "Two", "Three"] { m.addItem(withTitle: t, action: nil, keyEquivalent: "") }
    item.menu = m
    DispatchQueue.main.asyncAfter(deadline: .now() + 1) { self.item.button!.performClick(nil) }
  }
  func menuWillOpen(_: NSMenu) { say("menu open") }
  func menuDidClose(_: NSMenu) { say("menu closed") }
}

let mode = CommandLine.arguments[1]
let app = NSApplication.shared
let menu = Menu()

func listen() {
  say("listen permission \(CGPreflightListenEventAccess()) accessibility \(AXIsProcessTrusted())")
  var kind = EventTypeSpec(eventClass: OSType(kEventClassKeyboard), eventKind: UInt32(kEventHotKeyPressed))
  InstallEventHandler(GetApplicationEventTarget(), { _, _, _ in say("hotkey"); return noErr }, 1, &kind, nil, nil)
  var ref: EventHotKeyRef?
  let status = RegisterEventHotKey(UInt32(kVK_ANSI_9), UInt32(cmdKey | shiftKey), EventHotKeyID(signature: 1, id: 1), GetApplicationEventTarget(), 0, &ref)
  say("registered \(status)")
  for n in ["begin", "end"] {
    DistributedNotificationCenter.default().addObserver(
      forName: .init("com.apple.HIToolbox.\(n)MenuTrackingNotification"), object: nil, queue: nil
    ) { say("notified \(n) \($0.object ?? "") \($0.userInfo ?? [:])") }
  }
  Thread.detachNewThread {
    var was = false
    while true {
      let on = CGEventSource.keyState(.combinedSessionState, key: CGKeyCode(kVK_ANSI_9))
      if on != was { say("key state \(on) flags \(CGEventSource.flagsState(.combinedSessionState).rawValue)") }
      was = on
      usleep(10000)
    }
  }
}

switch mode {
case "press":
  let source = CGEventSource(stateID: .hidSystemState)
  func send(_ k: Int, _ down: Bool, _ f: CGEventFlags) {
    let e = CGEvent(keyboardEventSource: source, virtualKey: CGKeyCode(k), keyDown: down)!
    e.flags = f
    e.post(tap: .cghidEventTap)
    usleep(40000)
  }
  send(kVK_Command, true, .maskCommand)
  send(kVK_Shift, true, [.maskCommand, .maskShift])
  send(kVK_ANSI_9, true, [.maskCommand, .maskShift])
  send(kVK_ANSI_9, false, [.maskCommand, .maskShift])
  send(kVK_Shift, false, .maskCommand)
  send(kVK_Command, false, [])
case "windows":
  for w in CGWindowListCopyWindowInfo(.optionOnScreenOnly, kCGNullWindowID) as! [[String: Any]] where w["kCGWindowLayer"] as! Int > 0 {
    print(w["kCGWindowOwnerName"] ?? "", w["kCGWindowLayer"]!, w["kCGWindowBounds"]!)
  }
default:
  app.setActivationPolicy(.accessory)
  if mode == "listen" { listen() }
  if mode == "menu" || CommandLine.arguments.count > 2 { menu.open() }
  app.run()
}
