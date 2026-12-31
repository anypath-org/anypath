// Global hotkeys while a menu of the same program is open, on real macOS
// (macos-hotkeys.test.sh). Registers Command+Shift+9 as the client does.
//   plain   nothing else
//   fixed   with the client's menu_hotkeys.rs
//   press   presses the key
import AppKit
import Carbon
import WebKit

@_silgen_name("watch_menu_hotkeys") func watchMenuHotkeys()

setvbuf(stdout, nil, _IONBF, 0)
let mode = CommandLine.arguments[1]
let app = NSApplication.shared

final class Host: NSObject, WKScriptMessageHandler {
  var item: NSStatusItem!
  var page: WKWebView!
  func run() {
    // The client hands a press to its page; that has to work meanwhile, too.
    let c = WKWebViewConfiguration()
    c.userContentController.add(self, name: "back")
    page = WKWebView(frame: .init(x: 0, y: 0, width: 200, height: 200), configuration: c)
    page.loadHTMLString("<p>page", baseURL: nil)
    item = NSStatusBar.system.statusItem(withLength: NSStatusItem.squareLength)
    item.button!.title = "M"
    let m = NSMenu()
    for t in ["One", "Two", "Three"] { m.addItem(withTitle: t, action: nil, keyEquivalent: "") }
    item.menu = m
    for (name, text) in [(NSMenu.didBeginTrackingNotification, "open"), (NSMenu.didEndTrackingNotification, "closed")] {
      NotificationCenter.default.addObserver(forName: name, object: nil, queue: nil) { _ in print(text) }
    }
    func at(_ s: Double, _ f: @escaping () -> Void) {
      RunLoop.main.add(Timer(timeInterval: s, repeats: false) { _ in f() }, forMode: .common)
    }
    at(4) { self.item.button!.performClick(nil) }
    at(7) { m.cancelTracking() }
  }
  func userContentController(_: WKUserContentController, didReceive _: WKScriptMessage) { print("hotkey") }
}
let host = Host()

if mode == "press" {
  let source = CGEventSource(stateID: .hidSystemState)
  for (k, down, f) in [
    (kVK_Command, true, CGEventFlags.maskCommand), (kVK_Shift, true, [.maskCommand, .maskShift]),
    (kVK_ANSI_9, true, [.maskCommand, .maskShift]), (kVK_ANSI_9, false, [.maskCommand, .maskShift]),
    (kVK_Shift, false, .maskCommand), (kVK_Command, false, []),
  ] {
    let e = CGEvent(keyboardEventSource: source, virtualKey: CGKeyCode(k), keyDown: down)!
    e.flags = f
    e.post(tap: .cghidEventTap)
    usleep(40000)
  }
} else {
  app.setActivationPolicy(.accessory)
  var kind = EventTypeSpec(eventClass: OSType(kEventClassKeyboard), eventKind: UInt32(kEventHotKeyPressed))
  InstallEventHandler(GetApplicationEventTarget(), { _, _, _ in
    host.page.evaluateJavaScript("webkit.messageHandlers.back.postMessage('x')")
    return noErr
  }, 1, &kind, nil, nil)
  var key: EventHotKeyRef?
  RegisterEventHotKey(UInt32(kVK_ANSI_9), UInt32(cmdKey | shiftKey), EventHotKeyID(signature: 1, id: 1), GetApplicationEventTarget(), 0, &key)
  if mode == "fixed" { watchMenuHotkeys() }
  host.run()
  app.run()
}
